<template>
  <el-dialog v-model="visible" title="镜头连续性与接镜对照台" width="min(880px, 95vw)" alignCenter appendToBody>
    <div class="continuityDialog">
      <!-- 顶部连续性总览 -->
      <div class="summaryStrip">
        <div class="metric">
          <span>镜头接缝</span>
          <strong>{{ report.seams.length }} 处</strong>
        </div>
        <div class="metric">
          <span>已设衔接首帧</span>
          <strong>{{ report.linkedSeamCount }} / {{ report.seams.length }}</strong>
        </div>
        <div class="metric">
          <span>待关注风险</span>
          <strong :class="{ warn: report.issues.length > 0 }">{{ report.issues.length }} 项</strong>
        </div>
      </div>

      <!-- 多角色音色一致性提醒 -->
      <el-alert
        v-if="report.missingVoiceSpeakers.length"
        type="info"
        :closable="false"
        showIcon
        :title="`多角色音色提醒：「${report.missingVoiceSpeakers.join('、')}」尚未在素材库设置专属音色`"
      >
        <template #default>
          <div class="alertInline">
            <span>给不同角色指定各自音色后，逐句配音和续集都会自动防串音。</span>
            <button type="button" class="linkBtn" @click="openAssets">去素材库设音色 →</button>
          </div>
        </template>
      </el-alert>

      <!-- 一键补绑漏写 @ 的素材 -->
      <div v-if="unboundIssues.length" class="unboundBar">
        <span>检测到 {{ unboundIssues.length }} 个镜头正文提到了已有素材但未绑定参考图，跨镜容易走样。</span>
        <el-button size="small" type="primary" @click="emit('autoBindAll')">一键全部补绑 @素材</el-button>
      </div>

      <div v-if="!report.seams.length" class="emptyBox">
        <p>当前只有 1 个镜头，添加 2 个以上镜头后即可使用相邻镜头「前镜尾帧 ↔ 后镜首帧」并排对照。</p>
      </div>

      <!-- 逐对相邻镜头并排对照 -->
      <div v-else class="seamList">
        <article v-for="seam in report.seams" :key="`${seam.fromShot.id}-${seam.toShot.id}`" class="seamCard">
          <header class="seamHeader">
            <div class="seamTitle">
              <strong>第 {{ seam.fromNumber }} 镜 → 第 {{ seam.toNumber }} 镜</strong>
              <span v-if="seam.seamLinked" class="badge ok">已设下镜首帧</span>
              <span v-else-if="seam.fromVideoPath" class="badge pending">可一键尾帧接戏</span>
              <span v-if="seam.variantSwitchNote" class="badge warn">{{ seam.variantSwitchNote }}</span>
            </div>
            <div class="seamShared" v-if="seam.sharedAssets.length">
              <span>连续出场：</span>
              <span
                v-for="asset in seam.sharedAssets"
                :key="asset.id"
                class="assetPill"
                :class="{ missing: !asset.image }"
              >
                {{ asset.name }}{{ asset.image ? '' : '（缺图）' }}
              </span>
            </div>
          </header>

          <!-- 并排视觉对照：左 前镜尾帧 | 右 下镜首帧 -->
          <div class="compareGrid">
            <div class="frameBox">
              <div class="frameHead">
                <span>第 {{ seam.fromNumber }} 镜 · 尾帧参考</span>
                <small>{{ seam.fromVideoPath ? (extractedFrames[fromKey(seam)] ? '成片实抽尾帧' : '已出片') : seam.fromShot.endFrame ? '指定尾帧' : '配图/素材' }}</small>
              </div>
              <div class="frameThumb">
                <img
                  v-if="resolveFromPreview(seam)"
                  :src="files.thumbnailUrl(resolveFromPreview(seam)!, 512)"
                  :alt="`第 ${seam.fromNumber} 镜尾帧`"
                />
                <div v-else class="frameEmpty">
                  <span>{{ extractingKey === fromKey(seam) ? '正在抽取尾帧…' : '暂无画面预览' }}</span>
                </div>
              </div>
              <p class="shotSnippet">{{ seam.fromShot.visual || '（无画面描述）' }}</p>
            </div>

            <div class="arrowCol" aria-hidden="true">→</div>

            <div class="frameBox">
              <div class="frameHead">
                <span>第 {{ seam.toNumber }} 镜 · 首帧参考</span>
                <small>{{ seam.toShot.startFrame ? '已锁定首帧' : seam.toVideoPath ? (extractedFrames[toKey(seam)] ? '成片实抽首帧' : '已出片') : '配图/素材' }}</small>
              </div>
              <div class="frameThumb">
                <img
                  v-if="resolveToPreview(seam)"
                  :src="files.thumbnailUrl(resolveToPreview(seam)!, 512)"
                  :alt="`第 ${seam.toNumber} 镜首帧`"
                />
                <div v-else class="frameEmpty">
                  <span>{{ extractingKey === toKey(seam) ? '正在抽取首帧…' : '尚未设置首帧' }}</span>
                </div>
              </div>
              <p class="shotSnippet">{{ seam.toShot.visual || '（无画面描述）' }}</p>
            </div>
          </div>

          <ul v-if="seam.issues.length" class="seamIssueList">
            <li v-for="issue in seam.issues" :key="issue.id" :class="issue.severity">
              {{ issue.message }}
            </li>
          </ul>

          <footer class="seamActions">
            <button
              v-if="seam.fromVideoPath"
              type="button"
              class="miniAction primary"
              :disabled="linkingSeamIndex === seam.index"
              @click="linkLastFrameToNext(seam)"
            >
              {{ linkingSeamIndex === seam.index ? '正在提取尾帧…' : seam.seamLinked ? '重新用前镜尾帧更新下镜首帧' : '用前镜尾帧设为下镜首帧' }}
            </button>
            <button
              v-else-if="seam.fromShot.endFrame && !seam.seamLinked"
              type="button"
              class="miniAction primary"
              @click="emit('setStartFrame', { shotId: seam.toShot.id, path: seam.fromShot.endFrame })"
            >
              沿用前镜尾帧作下镜首帧
            </button>
            <button type="button" class="miniAction" @click="locate(seam.fromShot.id)">定位第 {{ seam.fromNumber }} 镜</button>
            <button type="button" class="miniAction" @click="locate(seam.toShot.id)">定位第 {{ seam.toNumber }} 镜</button>
          </footer>
        </article>
      </div>
    </div>

    <template #footer>
      <div class="dialogFooter">
        <span class="footerHint">目视对比服装、道具与人物朝向；「尾帧接下镜首帧」无需重拍前镜</span>
        <el-button type="primary" @click="visible = false">完成检查</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import type { StoryAsset, StoryShot } from "../localStory";
import { analyzeStoryContinuity, type SeamPair } from "../storyContinuity";
import { extractWorkspaceVideoFrame } from "../dramaExport";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  directory: string;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  files: ReturnType<typeof useWorkspaceFiles>;
}>();

const emit = defineEmits<{
  setStartFrame: [payload: { shotId: string; path: string }];
  autoBindAll: [];
  locateShot: [shotId: string];
  openAssets: [];
}>();

const report = computed(() => analyzeStoryContinuity(props.shots, props.assets));
const unboundIssues = computed(() => report.value.issues.filter(i => i.kind === "unbound_mention"));

const extractedFrames = reactive<Record<string, string>>({});
const extractingKey = ref("");
const linkingSeamIndex = ref<number | null>(null);
let previewAbort: AbortController | undefined;

const fromKey = (seam: SeamPair) => `last:${seam.fromVideoPath || ""}`;
const toKey = (seam: SeamPair) => `first:${seam.toVideoPath || ""}`;

function resolveFromPreview(seam: SeamPair): string | undefined {
  if (seam.fromVideoPath && extractedFrames[fromKey(seam)]) return extractedFrames[fromKey(seam)];
  return seam.fromFallbackImage;
}

function resolveToPreview(seam: SeamPair): string | undefined {
  if (seam.toShot.startFrame) return seam.toShot.startFrame;
  if (seam.toVideoPath && extractedFrames[toKey(seam)]) return extractedFrames[toKey(seam)];
  return seam.toFallbackImage;
}

async function prefetchSeamFrames() {
  previewAbort?.abort();
  previewAbort = new AbortController();
  const signal = previewAbort.signal;

  for (const seam of report.value.seams) {
    if (signal.aborted) return;
    if (seam.fromVideoPath && !extractedFrames[fromKey(seam)]) {
      const key = fromKey(seam);
      extractingKey.value = key;
      try {
        const path = await extractWorkspaceVideoFrame({
          directory: props.directory,
          videoPath: seam.fromVideoPath,
          position: "last",
          outputPath: `exports/.seam_${seam.fromShot.id.slice(0, 8)}_last.png`,
          signal,
        });
        if (!signal.aborted) extractedFrames[key] = path;
      } catch {
        // 抽帧失败不影响页面展示，保留回退图
      }
    }
    if (!seam.toShot.startFrame && seam.toVideoPath && !extractedFrames[toKey(seam)]) {
      const key = toKey(seam);
      extractingKey.value = key;
      try {
        const path = await extractWorkspaceVideoFrame({
          directory: props.directory,
          videoPath: seam.toVideoPath,
          position: "first",
          outputPath: `exports/.seam_${seam.toShot.id.slice(0, 8)}_first.png`,
          signal,
        });
        if (!signal.aborted) extractedFrames[key] = path;
      } catch {
        // 忽略单镜预览抽帧异常
      }
    }
  }
  extractingKey.value = "";
}

watch(visible, open => {
  if (open) void prefetchSeamFrames();
  else {
    previewAbort?.abort();
    extractingKey.value = "";
  }
});

async function linkLastFrameToNext(seam: SeamPair) {
  if (!seam.fromVideoPath || linkingSeamIndex.value !== null) return;
  linkingSeamIndex.value = seam.index;
  try {
    const savedPath = await extractWorkspaceVideoFrame({
      directory: props.directory,
      videoPath: seam.fromVideoPath,
      position: "last",
    });
    extractedFrames[fromKey(seam)] = savedPath;
    emit("setStartFrame", { shotId: seam.toShot.id, path: savedPath });
    ElMessage.success(`已提取第 ${seam.fromNumber} 镜最后一帧，并设为第 ${seam.toNumber} 镜首帧`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "提取尾帧失败");
  } finally {
    linkingSeamIndex.value = null;
  }
}

function locate(shotId: string) {
  visible.value = false;
  emit("locateShot", shotId);
}

function openAssets() {
  visible.value = false;
  emit("openAssets");
}
</script>

<style scoped lang="scss">
.continuityDialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 70vh;
  overflow-y: auto;
  padding-right: 4px;
}

.summaryStrip {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;

  .metric {
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--el-fill-color-light);
    span { display: block; font-size: 12px; color: var(--el-text-color-secondary); }
    strong { font-size: 18px; &.warn { color: var(--el-color-warning-dark-2, #b88230); } }
  }
}

.alertInline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.linkBtn {
  border: 0;
  background: transparent;
  color: var(--el-color-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
  &:hover { text-decoration: underline; }
}

.unboundBar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  background: color-mix(in srgb, var(--el-color-warning) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-warning) 30%, transparent);
}

.emptyBox {
  padding: 24px;
  text-align: center;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.seamList {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.seamCard {
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.seamHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.seamTitle {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  strong { font-size: 14px; }
}

.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 99px;
  &.ok { background: color-mix(in srgb, var(--el-color-success) 15%, transparent); color: var(--el-color-success); }
  &.pending { background: color-mix(in srgb, var(--el-color-primary) 13%, transparent); color: var(--el-color-primary); }
  &.warn { background: color-mix(in srgb, var(--el-color-warning) 16%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
}

.seamShared {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);

  .assetPill {
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--el-fill-color);
    color: var(--el-text-color-primary);
    &.missing {
      background: color-mix(in srgb, var(--el-color-warning) 16%, transparent);
      color: var(--el-color-warning-dark-2, #b88230);
    }
  }
}

.compareGrid {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 10px;
  align-items: center;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
    .arrowCol { display: none; }
  }
}

.arrowCol {
  font-size: 20px;
  font-weight: 700;
  color: var(--el-text-color-secondary);
}

.frameBox {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.frameHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  small { color: var(--el-text-color-secondary); }
}

.frameThumb {
  height: 156px;
  border-radius: 9px;
  overflow: hidden;
  background: #121b20;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .frameEmpty {
    color: rgba(255, 255, 255, 0.65);
    font-size: 12px;
  }
}

.shotSnippet {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.seamIssueList {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.6;
  li.warning { color: var(--el-color-warning-dark-2, #b88230); }
  li.tip { color: var(--el-text-color-secondary); }
}

.seamActions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.miniAction {
  border: 1px solid var(--el-border-color);
  border-radius: 7px;
  padding: 5px 10px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;

  &:hover:not(:disabled) { border-color: var(--el-color-primary); color: var(--el-color-primary); }
  &:disabled { opacity: 0.6; cursor: default; }

  &.primary {
    background: var(--el-color-primary);
    border-color: var(--el-color-primary);
    color: #fff;
    &:hover:not(:disabled) { opacity: 0.92; color: #fff; }
  }
}

.dialogFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  .footerHint { font-size: 12px; color: var(--el-text-color-secondary); }
}
</style>
