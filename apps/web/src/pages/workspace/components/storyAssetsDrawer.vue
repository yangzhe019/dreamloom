<template>
  <el-drawer v-model="visible" title="角色、场景与道具" size="min(540px, 95vw)" appendToBody>
    <div class="assetDrawer">
      <!-- 顶部批量补图工具条 -->
      <div class="drawerToolbar">
        <span class="summaryText">共 {{ assets.length }} 项 · 缺照 {{ missingCount }} 项</span>
        <input ref="batchInput" type="file" hidden multiple accept="image/png,image/jpeg,image/webp" @change="matchFiles" />
        <el-button size="small" type="primary" :disabled="!assets.length || batchRunning || !!uploadingId" :loading="matching" @click="batchInput?.click()">按文件名批量配图</el-button>
        <el-button
          v-if="hasImageModel"
          size="small"
          :loading="batchRunning"
          :disabled="missingCount === 0 || matching"
          @click="handleBatchGenerate"
        >
          {{ batchRunning ? '按母图顺序生图中…' : hasImageModel ? `一键补齐缺照 (${missingCount})` : '配置生图模型后一键补图' }}
        </el-button>
      </div>

      <!-- 全片视觉圣经（折叠展开，默认按画风预设自动填充） -->
      <details class="bibleCard">
        <summary>
          <span>全片视觉风格圣经（统一全片色调、光线、材质与运镜）</span>
          <small>{{ hasCustomBible ? '已自定义锁定' : '沿用画风预设' }}</small>
        </summary>
        <div class="bibleGrid">
          <label>
            <span>主色调</span>
            <input type="text" :value="resolvedBible.palette || ''" placeholder="如：暮蓝水面与暖黄灯光对比"
              @change="updateBibleField('palette', ($event.target as HTMLInputElement).value)" />
          </label>
          <label>
            <span>主光线</span>
            <input type="text" :value="resolvedBible.lighting || ''" placeholder="如：柔和逆光、真实水面反光"
              @change="updateBibleField('lighting', ($event.target as HTMLInputElement).value)" />
          </label>
          <label>
            <span>材质细节</span>
            <input type="text" :value="resolvedBible.texture || ''" placeholder="如：精致绒毛、针织围巾与水珠"
              @change="updateBibleField('texture', ($event.target as HTMLInputElement).value)" />
          </label>
          <label>
            <span>镜头语言</span>
            <input type="text" :value="resolvedBible.cameraStyle || ''" placeholder="如：低机位贴水、浅景深缓推"
              @change="updateBibleField('cameraStyle', ($event.target as HTMLInputElement).value)" />
          </label>
          <label class="wide">
            <span>情绪色温弧线</span>
            <input type="text" :value="resolvedBible.moodArc || ''" placeholder="如：微凉孤单 → 紧张逆流 → 暖灯治愈"
              @change="updateBibleField('moodArc', ($event.target as HTMLInputElement).value)" />
          </label>
        </div>
        <div v-if="hasCustomBible" class="bibleFooter">
          <button type="button" class="miniBtn" @click="emit('updateVisualBible', undefined)">恢复画风默认圣经</button>
        </div>
      </details>

      <div v-if="assets.length" class="matchNote">
        <span>文件名与素材同名即可，如「{{ assets[0]?.name }}.jpg」。只补缺图，已有图片会保留。</span>
        <div v-if="matchResult" role="status">{{ matchResult }}</div>
        <details v-if="matchIssues.length"><summary>查看未匹配原因（{{ matchIssues.length }}）</summary>
          <div v-for="(issue, index) in matchIssues" :key="index">{{ issue }}</div>
        </details>
        <label v-if="missingCount"><input v-model="onlyMissing" type="checkbox" /> 只看缺图</label>
      </div>
      <section class="newAssetCard">
        <div class="row">
          <el-input v-model="draftName" placeholder="素材名称（如：邮差机器人、蓝纸飞机）" maxlength="32" @keyup.enter="addAsset" />
          <el-select v-model="draftKind" style="width: 108px">
            <el-option value="character" label="人物" />
            <el-option value="scene" label="场景" />
            <el-option value="prop" label="道具" />
          </el-select>
        </div>
        <el-input
          v-model="draftDescription"
          type="textarea"
          :rows="2"
          placeholder="外貌、服装、材质或主光特征（自动融入三视图定妆板与视频提示词）"
        />
        <div class="row actions">
          <span class="hint">添加后可在分镜中用 <code>@名称</code> 绑定；同角色换装/Q版可挂定妆母图。</span>
          <el-button type="primary" :disabled="!draftName.trim()" @click="addAsset">添加素材</el-button>
        </div>
      </section>

      <div v-if="!assets.length" class="emptyState">
        <p>还没有角色、场景或道具卡片。</p>
        <p class="sub">先添加主角或关键道具，或点顶部「AI 展开故事」自动提取全套素材。</p>
      </div>

      <div v-else class="assetList">
        <article v-for="asset in shownAssets" :key="asset.id" class="assetItem" :data-kind="asset.kind">
          <div class="thumb">
            <button v-if="asset.image" type="button" class="thumbBtn" title="点击查看大图" @click="openLightbox(asset)">
              <img :src="files.thumbnailUrl(asset.image, 256)" :alt="asset.name" />
              <span class="zoomHint">查看大图</span>
            </button>
            <div v-else class="missingThumb">
              <span>{{ Array.from(asset.name)[0] || '素' }}</span>
              <small>缺照</small>
            </div>
            <span class="kindTag" :class="asset.kind">{{ ASSET_KIND_LABELS[asset.kind] }}</span>
          </div>

          <div class="meta">
            <div class="titleRow">
              <strong>{{ asset.name }}</strong>
              <button
                v-if="currentShotId"
                type="button"
                class="miniBtn"
                :class="{ bound: isBoundToCurrent(asset.id) }"
                @click="emit('toggleBind', asset.id)"
              >
                {{ isBoundToCurrent(asset.id) ? '已关联当前镜' : '+ 关联当前镜' }}
              </button>
            </div>

            <!-- 人物定妆母图依赖 + 身份板模式 -->
            <small v-if="usedBy[asset.id]?.length">用于第 {{ usedBy[asset.id]?.join('、') }} 镜</small>
            <div class="configRow">
              <label class="inlineField">
                <span>类型</span>
                <select :value="asset.kind" :disabled="isBusy(asset.id)" @change="changeKind(asset, ($event.target as HTMLSelectElement).value as StoryAssetKind)">
                  <option v-for="(label, kind) in ASSET_KIND_LABELS" :key="kind" :value="kind">{{ label }}</option>
                </select>
              </label>
              <label v-if="asset.kind === 'character'" class="inlineField">
                <span>定妆母图</span>
                <select
                  :value="asset.parentAssetId || ''"
                  @change="updateAsset(asset.id, { parentAssetId: ($event.target as HTMLSelectElement).value || undefined })"
                >
                  <option value="">自动 · 本卡为母图</option>
                  <option v-for="candidate in parentCandidates(asset)" :key="candidate.id" :value="candidate.id">
                    继承「{{ candidate.name }}」{{ candidate.image ? '' : '（待生成）' }}
                  </option>
                </select>
              </label>
              <label class="inlineField">
                <span>模板</span>
                <select
                  :value="asset.sheetMode || 'turnaround'"
                  @change="updateAsset(asset.id, { sheetMode: ($event.target as HTMLSelectElement).value as StoryAssetSheetMode })"
                >
                  <option value="turnaround">{{ asset.kind === 'scene' ? '场景身份板' : '三视图定妆板' }}</option>
                  <option value="single">单视角参考图</option>
                </select>
              </label>
            </div>

            <!-- 实时母图等待 / 生成状态条 -->
            <div v-if="assetRuntime[asset.id]?.status && assetRuntime[asset.id]?.status !== 'idle'" class="runtimePill" :class="assetRuntime[asset.id]?.status">
              {{ assetRuntime[asset.id]?.error || assetRuntime[asset.id]?.message }}
            </div>

            <input
              type="text"
              class="lockInput"
              :value="asset.lockedTraits || ''"
              placeholder="🔒 不可变外观锁（如：亮黄绒毛、鲜红针织围巾、橘色扁嘴；跨镜严禁改变）"
              @change="updateAsset(asset.id, { lockedTraits: ($event.target as HTMLInputElement).value.trim() || undefined })"
            />
            <textarea
              class="descInput"
              :value="asset.description || ''"
              rows="2"
              placeholder="补充外貌/服饰/光影锚点，跨镜自动保持一致"
              @change="updateAsset(asset.id, { description: ($event.target as HTMLTextAreaElement).value.trim() || undefined })"
            />
            <input
              v-if="asset.kind === 'character'"
              type="text"
              class="voiceInput"
              :value="asset.voiceHint || ''"
              placeholder="角色专属音色备注（如：沉稳醇厚中老年男声，续集自动沿用）"
              @change="updateAsset(asset.id, { voiceHint: ($event.target as HTMLInputElement).value.trim() || undefined })"
            />
            <select v-if="asset.kind === 'character' && voices?.length" class="voiceInput" :value="asset.voiceId || ''"
              :aria-label="asset.name + '的配音音色'" @change="updateAsset(asset.id, { voiceId: ($event.target as HTMLSelectElement).value || undefined })">
              <option value="">使用模型默认音色</option>
              <option v-for="voice in voices" :key="voice.voice" :value="voice.voice">{{ voice.title }}</option>
            </select>
            <div class="btnBar">
              <button type="button" class="miniBtn" :disabled="isBusy(asset.id)" @click="triggerUpload(asset.id)">
                {{ asset.image ? '换参考图' : '上传参考图' }}
              </button>
              <button
                type="button"
                class="miniBtn accent"
                :disabled="isBusy(asset.id)"
                @click="handleAiImage(asset)"
              >
                {{ isBusy(asset.id) ? '生成中…' : hasImageModel ? 'AI 生成身份板' : '配置生图模型' }}
              </button>
              <button
                v-if="asset.kind === 'character' && !asset.parentAssetId"
                type="button"
                class="miniBtn"
                title="创建一个绑定本卡为母图的换装或 Q 版状态"
                @click="createVariant(asset)"
              >
                + 生成换装/Q版状态
              </button>
              <button v-if="asset.image" type="button" class="miniBtn" @click="updateAsset(asset.id, { image: undefined })">
                清图
              </button>
              <button type="button" class="miniBtn danger" @click="removeAsset(asset.id)">删除</button>
            </div>
          </div>
        </article>
      </div>

      <input ref="fileInput" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="onFileSelected" />

      <!-- 高清大图灯箱预览：检查三视图细节并支持灯箱内直接重抽/换图 -->
      <el-dialog
        v-model="lightboxOpen"
        :title="lightboxAsset ? `${lightboxAsset.name} · 大图预览` : '大图预览'"
        width="min(920px, 95vw)"
        alignCenter
        appendToBody
      >
        <div v-if="lightboxAsset && lightboxAsset.image" class="lightboxBody">
          <img class="lightboxImg" :src="files.mediaUrl(lightboxAsset.image)" :alt="lightboxAsset.name" />
          <div class="lightboxMeta">
            <span class="kindTag inline" :class="lightboxAsset.kind">{{ ASSET_KIND_LABELS[lightboxAsset.kind] }}</span>
            <p v-if="lightboxAsset.description">{{ lightboxAsset.description }}</p>
            <p v-else class="muted">暂无文字描述</p>
          </div>
        </div>
        <template v-if="lightboxAsset" #footer>
          <div class="lightboxFooter">
            <el-button @click="triggerUpload(lightboxAsset.id)">更换参考图</el-button>
            <el-button
              type="primary"
              :loading="isBusy(lightboxAsset.id)"
              @click="handleAiImage(lightboxAsset)"
            >
              {{ hasImageModel ? '重新生成身份板' : '配置生图模型' }}
            </el-button>
            <el-button @click="lightboxOpen = false">关闭</el-button>
          </div>
        </template>
      </el-dialog>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import type { StoryAsset, StoryAssetKind, StoryAssetSheetMode, StoryProductionConfig, StoryShot, StoryVisualBible } from "../localStory";
import { ASSET_KIND_LABELS, getShotReferences, resolveVisualBible } from "../storyProduction";
import type { AssetRuntimeInfo } from "../useStoryProduction";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  directory: string;
  assets: readonly StoryAsset[];
  shots: readonly StoryShot[];
  production: StoryProductionConfig;
  files: ReturnType<typeof useWorkspaceFiles>;
  currentShotId?: string;
  currentShotAssetIds?: readonly string[];
  hasImageModel: boolean;
  voices?: readonly { title: string; voice: string }[];
  assetRuntime: Readonly<Record<string, AssetRuntimeInfo | undefined>>;
  batchRunning: boolean;
  onGenerateImage: (asset: StoryAsset) => Promise<string>;
  onGenerateAllMissing: (onReady: (assetId: string, imagePath: string) => void) => Promise<void>;
}>();

const emit = defineEmits<{
  updateAssets: [assets: StoryAsset[]];
  updateVisualBible: [bible: StoryVisualBible | undefined];
  importing: [active: boolean];
  toggleBind: [assetId: string];
  openMediaSettings: [];
}>();

const resolvedBible = computed(() => resolveVisualBible(props.production));
const hasCustomBible = computed(() => !!(props.production.visualBible && Object.values(props.production.visualBible).some(Boolean)));

function updateBibleField(field: keyof StoryVisualBible, value: string) {
  const next: StoryVisualBible = { ...(props.production.visualBible ?? {}) };
  if (value.trim()) next[field] = value.trim();
  else delete next[field];
  emit("updateVisualBible", Object.values(next).some(Boolean) ? next : undefined);
}

const draftName = ref("");
const draftKind = ref<StoryAssetKind>("character");
const draftDescription = ref("");
const fileInput = ref<HTMLInputElement>();
const batchInput = ref<HTMLInputElement>();
const matching = ref(false);
const onlyMissing = ref(false);
const matchResult = ref("");
const matchIssues = ref<string[]>([]);
const shownAssets = computed(() => onlyMissing.value && missingCount.value ? props.assets.filter(asset => !asset.image) : props.assets);
const usedBy = computed(() => {
  const map: Record<string, number[]> = Object.create(null);
  props.shots.forEach((shot, index) => {
    for (const ref of getShotReferences(shot, props.assets)) {
      if (ref.assetId) (map[ref.assetId] ??= []).push(shot.shotNumber || index + 1);
    }
  });
  return map;
});
const uploadTargetId = ref("");
const uploadingId = ref("");
const lightboxOpen = ref(false);
const lightboxAssetId = ref("");

const missingCount = computed(() => props.assets.filter(item => !item.image).length);
const lightboxAsset = computed(() => props.assets.find(item => item.id === lightboxAssetId.value));

function openLightbox(asset: StoryAsset) {
  if (!asset.image) return;
  lightboxAssetId.value = asset.id;
  lightboxOpen.value = true;
}

function isBoundToCurrent(assetId: string) {
  return !!props.currentShotAssetIds?.includes(assetId);
}

function isBusy(assetId: string) {
  const status = props.assetRuntime[assetId]?.status;
  return matching.value || uploadingId.value === assetId || status === "generating" || status === "waiting_parent";
}

function parentCandidates(asset: StoryAsset) {
  return props.assets.filter(item => item.kind === "character" && item.id !== asset.id && item.parentAssetId !== asset.id);
}

function addAsset() {
  const name = draftName.value.trim();
  if (!name) return;
  if (props.assets.some(item => item.name === name)) {
    return ElMessage.warning(`已有同名素材「${name}」，请换个区分名称`);
  }
  const created: StoryAsset = {
    id: crypto.randomUUID(),
    name,
    kind: draftKind.value,
    description: draftDescription.value.trim() || undefined,
    sheetMode: "turnaround",
  };
  emit("updateAssets", [...props.assets, created]);
  draftName.value = "";
  draftDescription.value = "";
  ElMessage.success(`已添加${ASSET_KIND_LABELS[created.kind]}「${created.name}」`);
}

function updateAsset(id: string, patch: Partial<StoryAsset>) {
  emit(
    "updateAssets",
    props.assets.map(item => (item.id === id ? { ...item, ...patch } : item)),
  );
}

function removeAsset(id: string) {
  emit(
    "updateAssets",
    props.assets
      .filter(item => item.id !== id)
      .map(item => (item.parentAssetId === id ? { ...item, parentAssetId: undefined } : item)),
  );
}

async function createVariant(parent: StoryAsset) {
  try {
    const { value } = await ElMessageBox.prompt(
      `为「${parent.name}」新建换装、年龄阶段或 Q 版变体，会自动绑定其定妆母图以保持面部一致：`,
      "新建人物状态",
      {
        inputPlaceholder: "例如：雨夜风衣版、Q版吐槽小人",
        confirmButtonText: "创建变体卡",
        cancelButtonText: "取消",
      },
    );
    const suffix = value.trim();
    if (!suffix) return;
    const variantName = `${parent.name}·${suffix}`;
    if (props.assets.some(item => item.name === variantName)) {
      return ElMessage.warning(`已存在「${variantName}」`);
    }
    const child: StoryAsset = {
      id: crypto.randomUUID(),
      name: variantName,
      kind: "character",
      parentAssetId: parent.id,
      sheetMode: "turnaround",
      description: parent.description ? `${parent.description}；本状态变化：${suffix}` : `角色状态：${suffix}`,
    };
    emit("updateAssets", [...props.assets, child]);
    ElMessage.success(`已创建「${variantName}」，并绑定母图「${parent.name}」`);
  } catch {
    // 取消输入
  }
}

function triggerUpload(id: string) {
  uploadTargetId.value = id;
  fileInput.value?.click();
}

function changeKind(asset: StoryAsset, kind: StoryAssetKind) {
  emit("updateAssets", props.assets.map(item => {
    if (item.id === asset.id) return { ...item, kind, parentAssetId: undefined };
    return item.parentAssetId === asset.id ? { ...item, parentAssetId: undefined } : item;
  }));
}

const imageExtensions = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);

async function writeReference(file: File) {
  const ext = imageExtensions.get(file.type);
  if (!ext || !file.size) throw new Error("请选择有效的 PNG、JPG 或 WebP 图片");
  const path = `assets/refs/${crypto.randomUUID()}.${ext}`;
  await props.files.write(path, file, true);
  return path;
}

async function matchFiles() {
  const files = Array.from(batchInput.value?.files ?? []);
  if (batchInput.value) batchInput.value.value = "";
  if (!files.length || matching.value || props.batchRunning) return;
  const normalize = (name: string) => name.normalize("NFC").trim().toLowerCase();
  const names = files.map(file => normalize(file.name.replace(/\.[^.]+$/, "")));
  const issues: string[] = [];
  const paths = new Map<string, string>();
  matching.value = true;
  emit("importing", true);
  try {
    await props.files.mkdir("assets").catch(() => {});
    await props.files.mkdir("assets/refs").catch(() => {});
    for (const [index, file] of files.entries()) {
      const name = names[index]!;
      const candidates = props.assets.filter(asset => normalize(asset.name) === name);
      const asset = candidates[0];
      if (!asset) issues.push(file.name + " · 没有同名素材");
      else if (candidates.length > 1 || names.indexOf(name) !== names.lastIndexOf(name)) issues.push(file.name + " · 有重名，请单独选择");
      else if (asset.image) issues.push(file.name + " · 已有图片");
      else if (["generating", "waiting_parent"].includes(props.assetRuntime[asset.id]?.status ?? "")) issues.push(file.name + " · 正在生图");
      else {
        try { paths.set(asset.id, await writeReference(file)); }
        catch (error) { issues.push(file.name + " · " + (error instanceof Error ? error.message : "导入失败")); }
      }
    }
    let count = 0;
    const next = props.assets.map(asset => {
      const image = paths.get(asset.id);
      if (!image || asset.image) return asset;
      count++;
      return { ...asset, image };
    });
    if (count) emit("updateAssets", next);
    matchResult.value = `已配图 ${count} 项，跳过 ${files.length - count} 个文件`;
    matchIssues.value = issues;
  } finally {
    matching.value = false;
    emit("importing", false);
  }
}

async function onFileSelected() {
  const file = fileInput.value?.files?.[0];
  const id = uploadTargetId.value;
  if (fileInput.value) fileInput.value.value = "";
  if (!file || !id) return;
  uploadingId.value = id;
  try {
    await props.files.mkdir("assets").catch(() => {});
    await props.files.mkdir("assets/refs").catch(() => {});
    const path = await writeReference(file);
    updateAsset(id, { image: path });
    ElMessage.success("参考图已保存并自动同步到引用镜头");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "上传参考图失败");
  } finally {
    uploadingId.value = "";
  }
}

async function handleAiImage(asset: StoryAsset) {
  if (!props.hasImageModel) {
    emit("openMediaSettings");
    return;
  }
  try {
    const path = await props.onGenerateImage(asset);
    updateAsset(asset.id, { image: path });
    ElMessage.success(`已为「${asset.name}」生成定妆图并自动回填到分镜`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "生成参考图失败");
  }
}

async function handleBatchGenerate() {
  if (!props.hasImageModel) {
    emit("openMediaSettings");
    return;
  }
  try {
    await props.onGenerateAllMissing((assetId, imagePath) => {
      updateAsset(assetId, { image: imagePath });
    });
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "批量补图失败");
  }
}
</script>

<style scoped lang="scss">
.assetDrawer {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.bibleCard {
  border: 1px solid var(--el-border-color-light);
  border-radius: 11px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    small { font-weight: 400; font-size: 11px; color: #14695e; }
  }
  .bibleGrid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 10px;
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
      color: var(--el-text-color-secondary);
      &.wide { grid-column: 1 / -1; }
      input {
        padding: 5px 8px;
        border-radius: 7px;
        border: 1px solid var(--el-border-color-light);
        background: var(--el-bg-color);
        color: var(--el-text-color-primary);
        font: inherit;
        font-size: 12px;
        &:focus { outline: none; border-color: #14695e; }
      }
    }
  }
  .bibleFooter {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
  }
}
.matchNote {
  font-size: 12px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  color: var(--el-text-color-regular);
  summary, label { cursor: pointer; color: var(--el-color-primary); }
}
.drawerToolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, #14695e 8%, transparent);
  border: 1px solid color-mix(in srgb, #14695e 25%, transparent);
  .summaryText {
    font-size: 13px;
    font-weight: 500;
    color: var(--el-text-color-primary);
  }
}
.newAssetCard {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .actions { justify-content: space-between; }
  .hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    code { padding: 1px 5px; border-radius: 4px; background: var(--el-fill-color); }
  }
}
.emptyState {
  padding: 36px 16px;
  text-align: center;
  color: var(--el-text-color-regular);
  p { margin: 0; }
  .sub { margin-top: 8px; font-size: 13px; color: var(--el-text-color-secondary); }
}
.assetList {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.assetItem {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 12px;
  padding: 12px;
  border-radius: 12px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  .thumb {
    position: relative;
    width: 96px;
    height: 96px;
    border-radius: 10px;
    overflow: hidden;
    background: var(--el-fill-color);
    img { width: 100%; height: 100%; object-fit: cover; }
    .thumbBtn {
      display: block;
      width: 100%;
      height: 100%;
      padding: 0;
      border: none;
      background: transparent;
      cursor: zoom-in;
      position: relative;
      .zoomHint {
        position: absolute;
        inset: auto 0 0 0;
        padding: 3px 0;
        font-size: 10px;
        text-align: center;
        color: #fff;
        background: rgba(0, 0, 0, 0.58);
        opacity: 0;
        transition: opacity 0.15s;
      }
      &:hover .zoomHint { opacity: 1; }
    }
    .missingThumb {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: var(--el-text-color-secondary);
      span { font-size: 26px; font-weight: 600; }
      small { font-size: 11px; margin-top: 2px; }
    }
    .kindTag {
      position: absolute;
      left: 6px;
      top: 6px;
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 999px;
      color: #fff;
      &.character { background: #7c3aed; }
      &.scene { background: #0f766e; }
      &.prop { background: #b45309; }
    }
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
    .titleRow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      strong { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .configRow {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      .inlineField {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        color: var(--el-text-color-secondary);
        select {
          padding: 2px 6px;
          border-radius: 6px;
          border: 1px solid var(--el-border-color-light);
          background: var(--el-bg-color);
          color: var(--el-text-color-primary);
          font: inherit;
          font-size: 11px;
          max-width: 165px;
        }
      }
    }
    .runtimePill {
      font-size: 11px;
      padding: 4px 8px;
      border-radius: 7px;
      &.waiting_parent { background: #ede9fe; color: #6d28d9; }
      &.generating { background: #fef3c7; color: #b45309; }
      &.done { background: #dcfce7; color: #15803d; }
      &.failed { background: var(--el-color-danger-light-9); color: var(--el-color-danger); }
    }
    .lockInput {
      width: 100%;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, #14695e 40%, var(--el-border-color-light));
      background: color-mix(in srgb, #14695e 5%, var(--el-bg-color));
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 12px;
      &:focus { outline: none; border-color: #14695e; }
    }
    .descInput, .voiceInput {
      width: 100%;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--el-border-color-light);
      background: var(--el-bg-color);
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 12px;
      resize: vertical;
      &:focus { outline: none; border-color: #14695e; }
    }
    .btnBar { display: flex; flex-wrap: wrap; gap: 6px; }
  }
}
.miniBtn {
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  border-radius: 7px;
  padding: 4px 8px;
  font-size: 12px;
  cursor: pointer;
  &:hover:not(:disabled) { border-color: #14695e; color: var(--el-text-color-primary); }
  &:disabled { opacity: 0.45; cursor: default; }
  &.bound {
    background: color-mix(in srgb, #14695e 14%, transparent);
    border-color: #14695e;
    color: #14695e;
    font-weight: 500;
  }
  &.accent { border-color: #14695e; color: #14695e; }
  &.danger:hover:not(:disabled) { border-color: var(--el-color-danger); color: var(--el-color-danger); }
}
.lightboxBody {
  display: flex;
  flex-direction: column;
  gap: 12px;
  .lightboxImg {
    width: 100%;
    max-height: 68vh;
    object-fit: contain;
    border-radius: 10px;
    background: #0d1213;
  }
  .lightboxMeta {
    display: flex;
    align-items: center;
    gap: 10px;
    p { margin: 0; font-size: 13px; color: var(--el-text-color-regular); line-height: 1.5; }
    .muted { color: var(--el-text-color-secondary); }
  }
  .kindTag.inline {
    position: static;
    flex: none;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    color: #fff;
    &.character { background: #7c3aed; }
    &.scene { background: #0f766e; }
    &.prop { background: #b45309; }
  }
}
.lightboxFooter {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
