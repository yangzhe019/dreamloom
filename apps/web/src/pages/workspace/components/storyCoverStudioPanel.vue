<template>
  <article ref="coverPanel" class="coverStudioCard">
    <div class="studioHead">
      <div>
        <h3>作品封面</h3>
        <p v-if="projectCoverPath">已保存，重新合成时会保留。</p>
      </div>
      <div class="studioActions">
        <el-button v-if="bundle" size="small" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? "收起" : "编辑封面" }}</el-button>
        <el-button v-if="!bundle || expanded" size="small" :loading="loadingLocal" :disabled="busy || !hasReadyClips" @click="generateBundle(false)">
          <icon-photo :size="15" />{{ loadingLocal ? '正在挑选画面…' : bundle ? '重新选帧' : '挑选封面' }}
        </el-button>
        <el-button
          v-if="hasVisionModel && expanded"
          size="small"
          type="primary"
          plain
          :loading="loadingVision"
          :disabled="busy || !hasReadyClips"
          @click="generateBundle(true)"
        >
          <icon-sparkles :size="15" />AI 选图与文案（使用额度）
        </el-button>
      </div>
    </div>

    <div v-if="studioError" class="inlineWarn">{{ studioError }}</div>

    <div v-if="expanded && bundle && activeOption" class="studioBody">
      <div class="editorRow">
        <div class="coverStage">
          <img v-if="activePreview" :src="activePreview.url" :alt="activeOption.headline || '无字封面'" @load="revealCover" />
          <span v-else role="status">{{ previewErrors[activeOption.id] || '正在预览…' }}</span>
        </div>

        <div class="editFields">
          <div class="optionGrid">
            <button
              v-for="(opt, idx) in bundle.options"
              :key="opt.id"
              type="button"
              class="coverOptionCard"
              :aria-pressed="idx === selectedIndex"
              :title="opt.reason"
              @click="selectedIndex = idx"
            >
              <img v-if="previews[opt.id]" :src="previews[opt.id]!.url" alt="" />
              <span>{{ opt.badge }}</span>
            </button>
          </div>
          <div class="fieldGroup">
            <label>封面标题
              <input v-model="activeOption.headline" type="text" maxlength="18" placeholder="留空生成无字封面" />
            </label>
          </div>
          <details class="coverAdjustments">
            <summary>换画面、比例或排版</summary>
            <div class="controlPills">
              <div class="pillGroup">
                <span>比例</span>
                <button
                  v-for="(size, aspect) in COVER_ASPECT_DIMENSIONS"
                  :key="aspect"
                  type="button"
                  class="miniChip"
                  :title="size.platformHint"
                  :aria-pressed="selectedAspect === aspect"
                  @click="selectedAspect = aspect"
                >{{ size.label }}</button>
                <label class="fitChoice"><input type="checkbox" v-model="keepWholeFrame" />保留完整画面</label>
              </div>
            </div>
            <div v-if="activeOption.headline.trim()" class="fieldGroup">
              <label>副标题（可选）
                <input v-model="activeOption.subline" type="text" maxlength="22" placeholder="补充一句话" />
              </label>
            </div>
            <div v-if="activeOption.headline.trim()" class="controlPills">
              <div class="pillGroup">
                <span>位置</span>
                <button v-for="(label, key) in placements" :key="key" type="button" class="miniChip"
                  :aria-pressed="activeOption.placement === key" @click="activeOption.placement = key">{{ label }}</button>
              </div>
              <div class="pillGroup">
                <span>字色</span>
                <button v-for="(label, key) in styles" :key="key" type="button" class="miniChip"
                  :aria-pressed="activeOption.style === key" @click="activeOption.style = key">{{ label }}</button>
              </div>
            </div>
            <div class="framePicker">
              <span>换一张底图</span>
              <div class="frameThumbRow">
                <button v-for="cand in bundle.candidates" :key="cand.index" type="button" class="candThumb"
                  :aria-pressed="activeOption.framePath === cand.path"
                  :title="`第 ${cand.shotNumber} 段 · ${cand.timestampSec} 秒`"
                  @click="pickCandidateFrame(cand)">
                  <img :src="files.thumbnailUrl(cand.path, 256)" alt="" />
                  <small>第{{ cand.shotNumber }}段 {{ cand.timestampSec.toFixed(1) }}s</small>
                </button>
              </div>
            </div>
          </details>
          <div class="exportControls">
            <el-button type="primary" :loading="savingCover" :disabled="!activePreview || refreshing || busy || applied" @click="applyAsProjectCover">
              <icon-check :size="15" />{{ applied ? '已设为作品封面' : '设为作品封面' }}
            </el-button>
            <el-button :loading="downloading" :disabled="!activePreview || refreshing || busy" @click="downloadCover">
              <icon-download :size="15" />下载 {{ selectedAspect }} PNG
            </el-button>
            <small>{{ dimensions.width }} × {{ dimensions.height }}</small>
          </div>
        </div>
      </div>

      <details class="coverAdjustments">
        <summary>发布文案</summary>
        <div class="publishCopyBox">
          <div class="copyHead">
            <strong>发布标题与简介</strong>
            <el-button size="small" @click="copyPublishText">
              <icon-copy :size="14" />复制文案
            </el-button>
          </div>
          <input v-model="bundle.publishCopy.publishTitle" aria-label="发布标题" />
          <textarea v-model="bundle.publishCopy.publishDescription" rows="2" aria-label="发布简介"></textarea>
          <div class="tagRow">
            <span v-for="tag in bundle.publishCopy.hashtags" :key="tag" class="hashTag">#{{ tag }}</span>
          </div>
        </div>
      </details>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, reactive, ref, shallowReactive, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconCheck, IconCopy, IconDownload, IconPhoto, IconSparkles } from "@tabler/icons-vue";
import saveFile from "@/lib/saveFile";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import type { StoryProductionConfig } from "../localStory";
import {
  COVER_ASPECT_DIMENSIONS,
  renderSmartCoverPng,
  type CoverAspectPreset,
} from "../storyPackaging";
import type { CoverCandidateFrame, SmartCoverOption, SmartCoverStudioBundle } from "../storyCoverStudio";

const props = defineProps<{
  title: string;
  ratio: StoryProductionConfig["ratio"];
  files: ReturnType<typeof useWorkspaceFiles>;
  hasReadyClips: boolean;
  projectCoverPath?: string;
  onSaveProjectCover: (path: string) => Promise<void>;
  hasVisionModel: boolean;
  onRecommendCovers: (useVision: boolean) => Promise<SmartCoverStudioBundle>;
}>();

const placements = { top: "上方", bottom: "下方", upper_left: "左上" };
const styles = { cinema_gold: "电影金", warm_story: "暖白", minimal_white: "纯白" };
const bundle = ref<SmartCoverStudioBundle>();
const selectedIndex = ref(0);
const expanded = ref(false);
const coverPanel = ref<HTMLElement>();
let revealOnLoad = false;
watch(expanded, open => { revealOnLoad = open; });

function revealCover() {
  if (!revealOnLoad) return;
  revealOnLoad = false;
  coverPanel.value?.scrollIntoView({ block: "nearest" });
}

const loadingLocal = ref(false);
const loadingVision = ref(false);
const savingCover = ref(false);
const downloading = ref(false);
const studioError = ref("");
const busy = computed(() => loadingLocal.value || loadingVision.value);
const selectedAspect = ref<CoverAspectPreset>(props.ratio);
const dimensions = computed(() => COVER_ASPECT_DIMENSIONS[selectedAspect.value]);
const keepWholeFrame = ref(false);
watch([selectedAspect, () => props.ratio], ([aspect, ratio]) => {
  keepWholeFrame.value = (aspect === "16:9" && ratio === "9:16") || (aspect === "9:16" && ratio === "16:9");
});
const activeOption = computed(() => bundle.value?.options[selectedIndex.value]);
const previews = shallowReactive<Record<string, { url: string; blob: Blob } | undefined>>({});
const previewErrors = reactive<Record<string, string>>({});
const activePreview = computed(() => activeOption.value && previews[activeOption.value.id]);
const pending = reactive(new Set<string>());
const refreshing = computed(() => !!activeOption.value && pending.has(activeOption.value.id));
const savedUrl = ref("");
const applied = computed(() => !refreshing.value && !!activePreview.value && savedUrl.value === activePreview.value.url);
let disposed = false;

watch(() => props.ratio, ratio => { selectedAspect.value = ratio; });

// 输入时保留上一张预览直到新图就绪，过渡期间禁止下载和应用旧图。
function releasePreview(id: string) {
  const previous = previews[id];
  if (previous) URL.revokeObjectURL(previous.url);
  delete previews[id];
  pending.delete(id);
}

for (let index = 0; index < 3; index++) {
  watch(() => {
    const option = bundle.value?.options[index];
    if (!option) return;
    return { ...option, aspect: selectedAspect.value, keepWholeFrame: keepWholeFrame.value };
  }, (opt, old, onCleanup) => {
    if (old && old.id !== opt?.id) releasePreview(old.id);
    if (!opt) return;
    pending.add(opt.id);
    let cancelled = false;
    previewErrors[opt.id] = "";
    const timer = setTimeout(async () => {
      try {
        const blob = await renderSmartCoverPng({
          aspect: opt.aspect,
          titleStyle: opt.style,
          headline: opt.headline,
          subline: opt.subline,
          placement: opt.placement,
          keepWholeFrame: opt.keepWholeFrame,
          backgroundUrl: props.files.mediaUrl(opt.framePath),
        });
        if (cancelled) return;
        releasePreview(opt.id);
        previews[opt.id] = { blob, url: URL.createObjectURL(blob) };
      } catch (error) {
        if (cancelled) return;
        releasePreview(opt.id);
        previewErrors[opt.id] = error instanceof Error ? error.message : "预览失败，请换一张底图";
      }
    }, 100);
    onCleanup(() => {
      cancelled = true;
      clearTimeout(timer);
    });
  });
}

onScopeDispose(() => {
  disposed = true;
  Object.keys(previews).forEach(releasePreview);
});

function pickCandidateFrame(cand: CoverCandidateFrame) {
  const option = activeOption.value;
  if (!option) return;
  option.framePath = cand.path;
  option.frameIndex = cand.index;
  option.placement = cand.recommendedPlacement;
}

async function generateBundle(useVision: boolean) {
  if (busy.value || !props.hasReadyClips) return;
  if (useVision) loadingVision.value = true;
  else loadingLocal.value = true;
  studioError.value = "";
  try {
    const result = await props.onRecommendCovers(useVision);
    if (disposed) return;
    if (!result.options.length) throw new Error("没有找到可用封面，请重新选帧");
    bundle.value = result;
    expanded.value = true;
    selectedIndex.value = 0;
    if (useVision && result.source === "local") ElMessage.info("视觉精选暂不可用，已改用本地推荐");
  } catch (error) {
    studioError.value = error instanceof Error ? error.message : "生成封面推荐失败";
  } finally {
    loadingLocal.value = false;
    loadingVision.value = false;
  }
}

const safeName = computed(() => (props.title || "织梦短片").trim().replace(/[\\/:*?"<>|\s]+/g, "_"));

async function applyAsProjectCover() {
  const image = activePreview.value;
  if (!image || refreshing.value || savingCover.value) return;
  savingCover.value = true;
  try {
    await props.files.mkdir("exports").catch(() => {});
    const coverPath = `exports/${safeName.value}_smart_${Date.now()}_cover.png`;
    await props.files.write(coverPath, image.blob, true);
    await props.onSaveProjectCover(coverPath);
    savedUrl.value = image.url;
    ElMessage.success("作品封面已保存，重新合成也会保留");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存封面失败");
  } finally {
    savingCover.value = false;
  }
}

async function downloadCover() {
  const image = activePreview.value;
  if (!image || refreshing.value || downloading.value) return;
  downloading.value = true;
  try {
    await saveFile(image.blob, `${safeName.value}_封面_${selectedAspect.value.replace(":", "x")}.png`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出封面失败");
  } finally {
    downloading.value = false;
  }
}

async function copyPublishText() {
  const copy = bundle.value?.publishCopy;
  if (!copy) return;
  const full = `${copy.publishTitle}\n\n${copy.publishDescription}\n${copy.hashtags.map(t => `#${t}`).join(" ")}`;
  try {
    await navigator.clipboard.writeText(full);
    ElMessage.success("已复制发布标题、简介与话题标签");
  } catch {
    ElMessage.info("请手动选中下方文案复制");
  }
}

</script>

<style scoped lang="scss">
.coverStudioCard {
  padding: 20px;
  border-radius: 18px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color-overlay);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.studioHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  h3 { margin: 2px 0 4px; font-size: 17px; }
  p { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); }
  .studioActions { display: flex; gap: 8px; flex-wrap: wrap; }
  .studioActions .el-button { margin: 0; }
}

.inlineWarn {
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--el-color-danger);
  background: color-mix(in srgb, var(--el-color-danger) 10%, transparent);
}

.studioBody {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.editorRow {
  display: grid;
  grid-template-columns: minmax(230px, 1fr) minmax(0, 1.7fr);
  align-items: center;
  gap: 20px;
  @media (max-width: 800px) { grid-template-columns: minmax(0, 1fr); }
  .coverStage {
    display: grid;
    place-items: center;
    min-height: 180px;
    border-radius: 12px;
    overflow: hidden;
    background: #10161a;
    color: #d1dedc;
    img { display: block; width: 100%; object-fit: contain; max-height: min(55vh, 465px); }
    span { padding: 12px; font-size: 13px; }
  }
  .editFields { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
}

.optionGrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  .coverOptionCard {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 62px;
    gap: 10px;
    border-radius: 10px;
    border: 1px solid var(--el-border-color);
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-lighter);
    cursor: pointer;
    font-size: 13px;
    &[aria-pressed=true], &:hover { border-color: var(--accent, var(--el-color-primary)); background: color-mix(in srgb, var(--accent, var(--el-color-primary)) 8%, transparent); }
    img { width: 48px; height: 72px; object-fit: contain; }
    @media (max-width: 950px) { flex-direction: column; gap: 3px; padding: 5px; }
  }
}

.coverAdjustments {
  summary { cursor: pointer; padding-block: 6px; font-size: 13px; color: var(--el-text-color-regular); }
  .fieldGroup, .publishCopyBox { margin-top: 12px; }
}

.fieldGroup {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  label {
    display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--el-text-color-secondary);
    input {
      padding: 7px 10px; border-radius: 8px; font: inherit; font-size: 13px;
      border: 1px solid var(--el-border-color); background: var(--el-bg-color-overlay); color: var(--el-text-color-primary);
    }
  }
}

.controlPills {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-top: 8px;
  .pillGroup {
    display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--el-text-color-secondary);
  }
  .fitChoice {
    display: inline-flex; align-items: center; gap: 4px; cursor: pointer;
    color: var(--el-text-color-regular);
    input { accent-color: #14695e; margin: 0; }
  }
  .miniChip {
    padding: 3px 10px; border-radius: 99px; font: inherit; font-size: 12px; cursor: pointer;
    border: 1px solid var(--el-border-color); background: var(--el-bg-color-overlay); color: var(--el-text-color-regular);
    &[aria-pressed=true] {
      border-color: var(--el-color-primary); color: var(--el-text-color-primary); font-weight: 600;
      background: color-mix(in srgb, #14695e 12%, transparent);
    }
  }
}

.framePicker {
  margin-top: 10px;
  display: flex; flex-direction: column; gap: 6px;
  > span { font-size: 12px; color: var(--el-text-color-secondary); }
  .frameThumbRow {
    display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px;
  }
  .candThumb {
    flex: 1 0 76px; min-width: 0; padding: 3px; border-radius: 8px; cursor: pointer;
    border: 2px solid transparent; background: var(--el-bg-color-overlay);
    display: flex; flex-direction: column; align-items: center; gap: 3px;
    &[aria-pressed=true] { border-color: var(--el-color-primary); }
    img { width: 100%; height: 64px; object-fit: contain; background: #13171b; border-radius: 5px; display: block; }
    small { font-size: 10px; color: var(--el-text-color-secondary); white-space: nowrap; }
  }
}

.exportControls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);
  .el-button { margin: 0; }
  small { font-size: 12px; color: var(--el-text-color-secondary); }
}

.publishCopyBox {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  display: flex;
  flex-direction: column;
  gap: 6px;
  .copyHead {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    strong { font-size: 13px; }
  }
  input, textarea {
    padding: 6px 8px;
    font: inherit;
    font-size: 13px;
    border-radius: 6px;
    border: 1px solid var(--el-border-color);
    color: var(--el-text-color-primary);
    background: var(--el-bg-color-overlay);
    resize: vertical;
  }
  .tagRow {
    display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px;
    .hashTag {
      font-size: 11px; padding: 2px 8px; border-radius: 99px;
      background: color-mix(in srgb, #14695e 12%, transparent);
      color: var(--el-text-color-regular); font-weight: 500;
    }
  }
}
</style>
