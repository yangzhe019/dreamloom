<template>
  <el-dialog v-model="visible" title="免切剪映 · 一键成片精包装与导出" width="min(800px, 95vw)" alignCenter appendToBody>
    <div class="exportDialog">
      <div class="summaryGrid">
        <div class="metric">
          <span>已采纳成片</span>
          <strong>{{ readyCount }} / {{ shots.length }} 镜</strong>
        </div>
        <div class="metric">
          <span>预计成片时长{{ pkg.transition === "cut" ? " · 硬切" : " · 含转场" }}</span>
          <strong>{{ exportTimeline.totalSeconds }} 秒</strong>
        </div>
        <div class="metric">
          <span>输出形态</span>
          <strong>MP4 + SRT + 全轨剪映草稿</strong>
        </div>
      </div>

      <el-alert
        v-if="missingLabels.length && readyCount > 0"
        type="warning"
        :closable="false"
        showIcon
        :title="`还有 ${missingLabels.length} 个镜头尚未采纳成片：${missingLabels.join('、')}`"
        description="本次仅拼接已采纳的视频镜头，导出结果将标注为「缺镜片段预览」。齐镜后可再次导出完整成片。"
      />
      <el-alert
        v-else-if="readyCount === 0"
        type="info"
        :closable="false"
        showIcon
        title="当前还没有已采纳的视频镜头"
        description="请先在分镜卡右侧点击「试拍这一镜」生成视频，或点击「导入视频片段」上传本地片段。"
      />

      <el-alert v-if="outdatedLines.length" type="warning" :closable="false" showIcon
        :title="`${outdatedLines.join('、')}的台词或录音已改动，仍在使用旧配音，请回到该镜重新应用逐句配音。`" />
      <el-alert v-if="cutAudioLabels.length" type="warning" :closable="false" showIcon
        :title="`${cutAudioLabels.join('、')}的配音长于画面，结尾会被截断。可返回该镜补片尾停留或更换配音。`" />
      <el-alert v-if="unmeasuredLabels.length" type="info" :closable="false" showIcon
        :title="`${unmeasuredLabels.join('、')}暂按计划时长估计，导出时会再次读取文件。`" />
      <el-alert
        v-if="ratioMismatchNotice"
        type="warning"
        :closable="false"
        showIcon
        :title="ratioMismatchNotice"
        description="原项目素材与原画幅成片会完整保留，不会覆盖；建议导出后抽查画面边缘人脸与字幕是否贴边。"
      />

      <!-- 实时效果预览舞台：与实际 FFmpeg 烧录图层同源渲染，挑样式所见即所得 -->
      <section v-if="pkg.titleStyle !== 'none' || pkg.subtitleBurnStyle !== 'none'" class="liveStylePreview">
        <div class="previewMeta">
          <strong>片头与字幕样式实时预览（所见即所得）</strong>
          <small>与 FFmpeg 实际合成使用同一套渲染图层</small>
        </div>
        <div class="previewStage" :class="stageAspectClass">
          <div class="stageBackdrop"></div>
          <img v-if="titlePreviewUrl" class="overlayLayer" :src="titlePreviewUrl" alt="片头大字实时预览" />
          <img v-if="subtitlePreviewUrl" class="overlayLayer" :src="subtitlePreviewUrl" alt="字幕样式实时预览" />
        </div>
      </section>

      <!-- 影视精包装区：免切剪映，直接加片头大字、烧录字幕、柔和转场、BGM 自动闪避混音 -->
      <section class="packagingGrid">
        <div class="packCard">
          <h4>01 片头大字标题</h4>
          <el-select v-model="pkg.titleStyle" :disabled="exporting">
            <el-option v-for="(label, key) in TITLE_STYLE_LABELS" :key="key" :value="key" :label="label" />
          </el-select>
          <template v-if="pkg.titleStyle !== 'none'">
            <el-input v-model="pkg.titleText" :disabled="exporting" placeholder="片头主标题（如：宣威印象 / 回信）" maxlength="24" />
            <el-input v-model="pkg.subtitleText" :disabled="exporting" placeholder="副标题（可选，如：第 1 集）" maxlength="32" />
          </template>
        </div>

        <div class="packCard">
          <h4>02 字幕与镜头转场</h4>
          <label class="miniLabel">
            <span>画面字幕样式</span>
            <el-select v-model="pkg.subtitleBurnStyle" :disabled="exporting">
              <el-option v-for="(label, key) in SUBTITLE_STYLE_LABELS" :key="key" :value="key" :label="label" />
            </el-select>
          </label>
          <label class="miniLabel">
            <span>镜头衔接转场</span>
            <el-select v-model="pkg.transition" :disabled="exporting">
              <el-option v-for="(label, key) in TRANSITION_LABELS" :key="key" :value="key" :label="label" />
            </el-select>
          </label>
        </div>

        <div class="packCard">
          <h4>03 氛围 BGM 与自动闪避</h4>
          <el-select v-model="pkg.bgmMood" :disabled="exporting">
            <el-option v-for="(label, key) in BGM_MOOD_LABELS" :key="key" :value="key" :label="label" />
          </el-select>
          <div v-if="pkg.bgmMood === 'custom'" class="bgmUploadRow">
            <el-button size="small" :disabled="exporting || uploadingBgm" @click="bgmInput?.click()">
              {{ uploadingBgm ? '上传中…' : pkg.customBgmPath ? '更换音乐' : '选择本地音乐' }}
            </el-button>
            <small class="bgmFile">{{ pkg.customBgmPath ? pkg.customBgmPath.split('/').pop() : '未选择音频' }}</small>
          </div>
          <div v-if="pkg.bgmMood !== 'none'" class="bgmControls">
            <label class="checkRow">
              <input v-model="pkg.bgmDucking" type="checkbox" :disabled="exporting" />
              <span>说话时自动压低背景音乐（闪避）</span>
            </label>
            <label class="volRow">
              <span>背景音量 {{ Math.round(pkg.bgmVolume * 100) }}%</span>
              <input v-model.number="pkg.bgmVolume" type="range" min="0.08" max="0.55" step="0.02" :disabled="exporting" />
            </label>
          </div>
        </div>

        <div class="packCard">
          <h4>04 规格与声音轨道</h4>
          <label class="miniLabel">
            <span>画幅分辨率</span>
            <el-select v-model="resolution" :disabled="exporting">
              <el-option value="1080x1920" label="1080×1920（9:16 竖屏高清）" />
              <el-option value="1920x1080" label="1920×1080（16:9 横屏高清）" />
              <el-option value="1080x1080" label="1080×1080（1:1 方形）" />
              <el-option value="720x1280" label="720×1280（9:16 轻量）" />
              <el-option value="1280x720" label="1280×720（16:9 轻量）" />
            </el-select>
          </label>
          <label class="miniLabel">
            <span>主声音模式</span>
            <el-select v-model="audioMode" :disabled="exporting">
              <el-option value="original" label="保留镜头原声" />
              <el-option value="voiceover" :disabled="!hasDubbing" :label="hasDubbing ? '优先配音，缺配音时保留原声' : '优先配音（暂无配音）'" />
              <el-option value="mix" :disabled="!hasDubbing" :label="hasDubbing ? '原声 + 逐镜配音混音' : '原声 + 逐镜配音混音（暂无配音）'" />
              <el-option value="silent" label="关闭原声与配音" />
            </el-select>
          </label>
          <label class="checkRow">
            <input v-model="pkg.loudnorm" type="checkbox" :disabled="exporting" />
            <span>广播级响度均衡（避免忽大忽小）</span>
          </label>
          <label class="checkRow">
            <input v-model="generateCover" type="checkbox" :disabled="exporting" />
            <span>{{ projectCoverPath ? '沿用已选作品封面（PNG）' : '同时生成封面（PNG）' }}</span>
          </label>
        </div>
      </section>

      <div v-if="exporting" class="progressBox">
        <div class="stageText">{{ progressStage }}（{{ progressPercent }}%）</div>
        <el-progress :percentage="progressPercent" :strokeWidth="8" />
      </div>

      <div v-if="exportError" class="errorBox" role="alert">{{ exportError }}</div>

      <section v-if="result" class="resultCard">
        <div class="resultHeader">
          <div>
            <strong>{{ resultChanged ? '上次导出 · 当前剪辑已变化，请重新合成' : result.plan.missingLabels.length ? '片段预览已生成' : '成片 MP4 已就绪' }}</strong>
            <p class="metaLine">
              共 {{ result.plan.readyClips.length }} 镜 · {{ result.measuredDuration ? '实测总长 ' + seconds(result.measuredDuration) : '时间线总长 ' + result.plan.totalSeconds }} 秒 · {{ result.mp4Path }}
            </p>
          </div>
          <div class="resultActions">
            <el-button size="small" @click="revealOutput(result.mp4Path)">打开成片目录</el-button>
            <el-button v-if="result.coverPath" size="small" @click="downloadCover">下载封面 PNG</el-button>
            <el-button v-if="result.jianyingDirPath" size="small" @click="revealOutput(result.jianyingDirPath)">全轨剪映草稿</el-button>
            <el-button size="small" type="primary" @click="downloadMp4">下载 MP4</el-button>
          </div>
        </div>
        <div v-if="coverPreviewUrl" class="coverStrip">
          <img :src="coverPreviewUrl" alt="发布级封面预览" />
          <div class="coverMeta">
            <strong>发布级封面图已同步生成</strong>
            <small>{{ result.coverPath }}</small>
          </div>
        </div>
        <videoPlayer v-if="visible && resultVideoUrl" class="player" :src="resultVideoUrl" label="导出成片" />
        <p class="subArtifacts">
          同步产出：<code>{{ result.mp4Path }}</code>
          <template v-if="result.coverPath"> · 封面 <code>{{ result.coverPath }}</code></template>
          <template v-if="result.srtPath"> · 外挂字幕 <code>{{ result.srtPath }}</code></template>
          <template v-if="result.jianyingDirPath"> · 全轨道剪映草稿 <code>{{ result.jianyingDirPath }}/draft_content.json</code></template>
        </p>
      </section>
    </div>

    <input ref="bgmInput" type="file" hidden accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.mp3,.wav,.m4a,.ogg" @change="onBgmFileSelected" />

    <template #footer>
      <div class="footerBar">
        <span v-if="missingLabels.length && readyCount > 0" class="footerHint warnHint">
          仅拼接已采纳的 {{ readyCount }}/{{ shots.length }} 段（缺 {{ missingLabels.join('、') }}），导出将标注为「预览」
        </span>
        <span v-else class="footerHint">修改标题、字幕、BGM 或片尾停留均在本地秒级重渲染，0 视频模型费用</span>
        <div class="footerBtns">
          <el-button @click="visible = false">关闭</el-button>
          <el-button type="primary" :loading="exporting" :disabled="readyCount === 0" @click="startExport">
            {{ result ? '重新合成精包装 MP4' : missingLabels.length ? '导出缺镜片段预览 MP4' : '一键合成精包装 MP4' }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import saveFile from "@/lib/saveFile";
import videoPlayer from "@/components/videoPlayer.vue";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import { assembleStoryVideo, type AssembleResult } from "../dramaExport";
import { buildExportTimeline, type ExportAudioMode, type ExportResolutionPreset } from "../dramaEngine";
import { adoptedVideoVersion, storyExportClips, storyEditKey, seconds, voiceLines, voiceMixKey, type StoryLastExport, type StoryProductionConfig, type StoryShot } from "../localStory";
import { resolutionForRatio } from "../storyProduction";
import {
  BGM_MOOD_LABELS,
  SUBTITLE_STYLE_LABELS,
  TITLE_STYLE_LABELS,
  TRANSITION_LABELS,
  defaultExportPackaging,
  renderSubtitleOverlayPng,
  renderTitleOverlayPng,
  type ExportPackagingOptions,
} from "../storyPackaging";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  directory: string;
  title: string;
  projectCoverPath?: string;
  lastExport?: StoryLastExport;
  shots: readonly StoryShot[];
  ratio: StoryProductionConfig["ratio"];
  files: ReturnType<typeof useWorkspaceFiles>;
}>();

const emit = defineEmits<{
  exportReady: [record: StoryLastExport];
}>();

const resolution = ref<ExportResolutionPreset>(resolutionForRatio(props.ratio));
const audioMode = defineModel<ExportAudioMode>("audioMode", { required: true });
const pkg = ref<ExportPackagingOptions>(defaultExportPackaging(props.title));
const bgmInput = ref<HTMLInputElement>();
const uploadingBgm = ref(false);
const exporting = ref(false);
const progressPercent = ref(0);
const progressStage = ref("");
const exportError = ref("");
const result = ref<AssembleResult>();
const resultVideoUrl = ref("");
const generateCover = ref(true);
const coverPreviewUrl = ref("");
const titlePreviewUrl = ref("");
const subtitlePreviewUrl = ref("");
let previewRenderSeq = 0;

// 一键合成已更新作品时，不再把上一次手动导出的旧文件标为当前成片。
watch(() => props.lastExport?.mp4Path, path => {
  if (result.value && path !== result.value.mp4Path) {
    result.value = undefined;
    resultVideoUrl.value = "";
    coverPreviewUrl.value = "";
  }
});

const ratioMismatchNotice = computed(() => {
  const [w, h] = resolution.value.split("x").map(Number);
  const targetRatio: StoryProductionConfig["ratio"] = (w || 0) > (h || 0) ? "16:9" : (w || 0) === (h || 0) ? "1:1" : "9:16";
  if (targetRatio === props.ratio) return "";
  return `画幅适配提醒：当前项目设定为 ${props.ratio}，即将按 ${targetRatio}（${resolution.value}）输出多版本成片`;
});

const stageAspectClass = computed(() => {
  const [w, h] = resolution.value.split("x").map(Number);
  if ((w || 0) > (h || 0)) return "landscape";
  if ((w || 0) === (h || 0)) return "square";
  return "portrait";
});

const sampleSubtitleText = computed(() => {
  const firstDlg = props.shots
    .map(shot => shot.dialogue?.trim())
    .find(text => text && !/^(?:无|无台词|无对白|静默)$/.test(text));
  return firstDlg || "这是一句烧录字幕的实时样式预览";
});

function revokePreviewUrls() {
  if (titlePreviewUrl.value) URL.revokeObjectURL(titlePreviewUrl.value);
  if (subtitlePreviewUrl.value) URL.revokeObjectURL(subtitlePreviewUrl.value);
  titlePreviewUrl.value = "";
  subtitlePreviewUrl.value = "";
}

async function refreshStylePreview() {
  if (!visible.value) return;
  const seq = ++previewRenderSeq;
  try {
    let nextTitle = "";
    let nextSub = "";
    if (pkg.value.titleStyle !== "none") {
      const blob = await renderTitleOverlayPng({
        resolution: resolution.value,
        style: pkg.value.titleStyle,
        title: pkg.value.titleText.trim() || props.title || "织梦短片",
        subtitle: pkg.value.subtitleText,
      });
      if (seq !== previewRenderSeq) return;
      nextTitle = URL.createObjectURL(blob);
    }
    if (pkg.value.subtitleBurnStyle !== "none") {
      const blob = await renderSubtitleOverlayPng({
        resolution: resolution.value,
        style: pkg.value.subtitleBurnStyle,
        text: sampleSubtitleText.value,
      });
      if (seq !== previewRenderSeq) {
        if (nextTitle) URL.revokeObjectURL(nextTitle);
        return;
      }
      nextSub = URL.createObjectURL(blob);
    }
    revokePreviewUrls();
    titlePreviewUrl.value = nextTitle;
    subtitlePreviewUrl.value = nextSub;
  } catch {
    // 忽略预览渲染异常
  }
}

watch(
  () => [
    visible.value,
    resolution.value,
    pkg.value.titleStyle,
    pkg.value.titleText,
    pkg.value.subtitleText,
    pkg.value.subtitleBurnStyle,
    sampleSubtitleText.value,
  ],
  () => {
    void refreshStylePreview();
  },
);

onScopeDispose(revokePreviewUrls);

watch(
  () => [visible.value, props.ratio, props.title] as const,
  ([open, ratio, title]) => {
    if (open && !exporting.value) {
      resolution.value = resolutionForRatio(ratio);
      if (!pkg.value.titleText.trim()) pkg.value.titleText = title.trim() || "织梦短片";
      exportError.value = "";
    }
  },
);

const clipInputs = computed(() => storyExportClips(props.shots));
const lastResultKey = ref("");
const resultChanged = computed(() => lastResultKey.value !== storyEditKey(props.title, props.ratio, clipInputs.value));

const readyCount = computed(() => clipInputs.value.filter(item => !!item.videoPath).length);
const hasDubbing = computed(() => clipInputs.value.some(item => !!item.audioPath));
const missingLabels = computed(() => clipInputs.value.filter(item => !item.videoPath).map(item => item.label));
const exportTimeline = computed(() => buildExportTimeline(clipInputs.value, false, {
  transitionOverlapSeconds: pkg.value.transition === "cut" ? 0 : pkg.value.transitionDurationSeconds,
}));
const outdatedLines = computed(() => audioMode.value === "voiceover" || audioMode.value === "mix"
  ? props.shots.flatMap((shot, index) => adoptedVideoVersion(shot) && shot.audioPath && shot.appliedVoices && shot.appliedVoices !== voiceMixKey(voiceLines(shot)) ? [`第${index + 1}镜`] : [])
  : []);
const cutAudioLabels = computed(() => audioMode.value === "voiceover" || audioMode.value === "mix"
  ? exportTimeline.value.readyClips.filter(clip => clip.audioPath && (clip.audioDuration ?? 0) > clip.effectiveSeconds + 0.03).map(clip => clip.label)
  : []);
const unmeasuredLabels = computed(() => exportTimeline.value.readyClips.filter(clip => !clip.videoDuration).map(clip => clip.label));

async function onBgmFileSelected() {
  const file = bgmInput.value?.files?.[0];
  if (bgmInput.value) bgmInput.value.value = "";
  if (!file) return;
  const lower = file.name.toLowerCase();
  const ext = lower.endsWith(".wav") ? "wav" : lower.endsWith(".m4a") ? "m4a" : lower.endsWith(".ogg") ? "ogg" : "mp3";
  uploadingBgm.value = true;
  try {
    await props.files.mkdir("assets").catch(() => {});
    await props.files.mkdir("assets/audio").catch(() => {});
    const path = `assets/audio/bgm_${crypto.randomUUID()}.${ext}`;
    await props.files.write(path, file, true);
    pkg.value.customBgmPath = path;
    ElMessage.success("本地背景音乐已加载");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "上传背景音乐失败");
  } finally {
    uploadingBgm.value = false;
  }
}

async function startExport() {
  if (exporting.value || readyCount.value === 0) return;
  if (pkg.value.bgmMood === "custom" && !pkg.value.customBgmPath) {
    return ElMessage.warning("请先选择一个本地音频文件，或切换为内置氛围背景音乐");
  }
  exporting.value = true;
  exportError.value = "";
  progressPercent.value = 4;
  progressStage.value = "正在启动本机 FFmpeg 精包装引擎…";
  try {
    const { output, record } = await assembleStoryVideo({
      ratio: props.ratio,
      projectCoverPath: props.projectCoverPath,
      generateCover: generateCover.value,
      directory: props.directory,
      title: props.title || "织梦短片",
      clips: clipInputs.value,
      resolution: resolution.value,
      audioMode: audioMode.value,
      keepSpeaker: false,
      packaging: { ...pkg.value },
      onProgress(percent, stage) {
        progressPercent.value = percent;
        progressStage.value = stage;
      },
    });
    result.value = output;
    lastResultKey.value = record.editKey!;
    resultVideoUrl.value = props.files.mediaUrl(output.mp4Path);
    coverPreviewUrl.value = output.coverPath ? props.files.mediaUrl(output.coverPath) : "";
    emit("exportReady", record);
    if (generateCover.value && !output.coverPath) ElMessage.warning("视频已导出，自动封面生成失败，可在影院重新选图");
    else ElMessage.success(record.isPreview ? "片段预览已生成" : "成片 MP4 导出完成");
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : "成片合成失败";
  } finally {
    exporting.value = false;
  }
}

async function revealOutput(path: string) {
  try {
    await props.files.reveal(path);
  } catch (error) {
    ElMessage.warning(error instanceof Error ? error.message : "无法打开文件夹");
  }
}

async function downloadMp4() {
  if (!result.value) return;
  try {
    const buffer = await props.files.read(result.value.mp4Path);
    const filename = result.value.mp4Path.split("/").pop() || `${props.title || "织梦短片"}.mp4`;
    await saveFile(new Blob([buffer], { type: "video/mp4" }), filename);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载 MP4 失败");
  }
}

async function downloadCover() {
  if (!result.value?.coverPath) return;
  try {
    const buffer = await props.files.read(result.value.coverPath);
    const filename = result.value.coverPath.split("/").pop() || `${props.title || "织梦短片"}_cover.png`;
    await saveFile(new Blob([buffer], { type: "image/png" }), filename);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载封面失败");
  }
}
</script>

<style scoped lang="scss">
.exportDialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 70vh;
  overflow: auto;
  padding-right: 4px;
  > *, :deep(.el-alert) {
    flex-shrink: 0;
  }
}
.warnHint {
  color: var(--el-color-warning) !important;
  font-weight: 500;
}
.summaryGrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  .metric {
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--el-fill-color-lighter);
    border: 1px solid var(--el-border-color-lighter);
    span { display: block; font-size: 12px; color: var(--el-text-color-secondary); }
    strong { display: block; margin-top: 3px; font-size: 15px; }
  }
}
.liveStylePreview {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  .previewMeta {
    width: 100%;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    strong { font-size: 13px; }
    small { font-size: 11px; color: var(--el-text-color-secondary); }
  }
  .previewStage {
    position: relative;
    border-radius: 10px;
    overflow: hidden;
    background: #101820;
    border: 1px solid var(--el-border-color);
    &.portrait { width: 138px; aspect-ratio: 9 / 16; }
    &.landscape { width: 320px; aspect-ratio: 16 / 9; }
    &.square { width: 196px; aspect-ratio: 1 / 1; }
    .stageBackdrop {
      position: absolute;
      inset: 0;
      background:
        radial-gradient(circle at 30% 28%, rgba(235, 175, 92, 0.35), transparent 52%),
        linear-gradient(160deg, #1b2f45 0%, #2a2433 55%, #12171d 100%);
    }
    .overlayLayer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  }
}
.packagingGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.packCard {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  h4 { margin: 0; font-size: 13px; color: var(--el-text-color-primary); }
  .miniLabel {
    display: flex;
    flex-direction: column;
    gap: 4px;
    span { font-size: 12px; color: var(--el-text-color-secondary); }
  }
  .bgmUploadRow {
    display: flex;
    align-items: center;
    gap: 8px;
    .bgmFile { font-size: 12px; color: var(--el-text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
  .bgmControls {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .checkRow {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--el-text-color-regular);
    cursor: pointer;
  }
  .volRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    input[type="range"] { width: 120px; accent-color: #14695e; }
  }
}
.progressBox {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
  .stageText { font-size: 13px; margin-bottom: 8px; }
}
.errorBox {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
  font-size: 13px;
}
.resultCard {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-light);
  .resultHeader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    .metaLine { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
    .resultActions { display: flex; flex-wrap: wrap; gap: 6px; }
  }
  .coverStrip {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--el-bg-color-overlay);
    border: 1px solid var(--el-border-color-lighter);
    img {
      width: 68px;
      height: 68px;
      object-fit: cover;
      border-radius: 8px;
      background: #0c1112;
      flex-shrink: 0;
    }
    .coverMeta {
      min-width: 0;
      strong { display: block; font-size: 13px; }
      small { display: block; margin-top: 3px; font-size: 11px; color: var(--el-text-color-secondary); word-break: break-all; }
    }
  }
  .player { width: 100%; height: min(360px, 40dvh); border-radius: 10px; background: #0c1112; }
  .subArtifacts {
    margin: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    word-break: break-all;
    code { padding: 1px 4px; border-radius: 4px; background: var(--el-fill-color); }
  }
}
.footerBar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  .footerHint { font-size: 12px; color: var(--el-text-color-secondary); }
  .footerBtns { display: flex; gap: 8px; }
}
@media (max-width: 680px) {
  .packagingGrid, .summaryGrid { grid-template-columns: 1fr; }
}
</style>
