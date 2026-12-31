<template>
  <el-dialog v-model="visible" title="AI 导演审片与局部返工" width="min(920px, 95vw)" alignCenter appendToBody>
    <div class="reviewDialog">
      <!-- 顶部审片总览 -->
      <div class="summaryStrip">
        <div class="metric">
          <span>有视频镜头</span>
          <strong>{{ reviewTargets.length }} / {{ shots.length }}</strong>
        </div>
        <div class="metric ok">
          <span>检查通过</span>
          <strong>{{ passCount }}</strong>
        </div>
        <div class="metric warn">
          <span>可局部修复</span>
          <strong>{{ warnCount }}</strong>
        </div>
        <div class="metric fail">
          <span>建议返工</span>
          <strong>{{ failCount }}</strong>
        </div>
        <div class="metric incomplete">
          <span>未完成检查</span>
          <strong>{{ incompleteCount }}</strong>
        </div>
      </div>

      <!-- 审片操作栏 -->
      <div class="reviewToolbar">
        <div class="toolbarLeft">
          <el-button size="small" :loading="busyLocal" :disabled="busy || !reviewTargets.length" @click="runAllLocal">
            {{ busyLocal ? '正在本地体检…' : '一键全部本地体检（免费）' }}
          </el-button>
          <template v-if="languageModels.length">
            <select v-model="selectedModelKey" class="modelSelect" :disabled="busy" aria-label="视觉审片模型">
              <option v-for="m in languageModels" :key="getNodeModelKey(m)" :value="getNodeModelKey(m)">
                {{ m.providerLabel ? `${m.providerLabel} · ${m.label}` : m.label }}
              </option>
            </select>
            <el-button size="small" type="primary" :loading="busyVision" :disabled="busy || !reviewTargets.length" @click="runAllVision">
              {{ busyVision ? 'AI 视觉审片中…' : 'AI 视觉深度审片' }}
            </el-button>
          </template>
          <button v-else type="button" class="linkBtn" @click="openLanguageSettings">
            配置支持看图的文本模型后可启用 AI 视觉一致性审片 →
          </button>
        </div>
        <span v-if="progressText" class="progressNote">{{ progressText }}</span>
      </div>

      <div v-if="reviewError" class="errBanner" role="alert">{{ reviewError }}</div>

      <div v-if="!reviewTargets.length" class="emptyBox">
        <p>目前还没有已生成或导入的视频片段。</p>
        <p class="sub">先试拍 1 个镜头或导入视频后，系统会自动体检规格、黑屏、静止与角色一致性。</p>
      </div>

      <!-- 逐镜审片卡片 -->
      <div v-else class="shotReviewList">
        <article v-for="item in reviewTargets" :key="item.shot.id" class="reviewCard" :class="item.review?.verdict || 'pending'">
          <header class="cardHead">
            <div class="headTitle">
              <strong>第 {{ item.shotNumber }} 镜</strong>
              <span v-if="item.review" class="verdictPill" :class="item.review.verdict">
                {{
                  item.review.verdict === 'pass'
                    ? '检查通过'
                    : item.review.verdict === 'fail'
                      ? '建议返工'
                      : item.review.verdict === 'incomplete'
                        ? '未完成检查'
                        : '有优化项'
                }}
              </span>
              <span v-else class="verdictPill pending">待体检</span>
              <span v-if="item.review?.mode === 'vision'" class="modeTag">AI 视觉已审</span>
              <span v-else-if="item.review" class="modeTag">本地体检</span>
              <span v-if="!item.isAdopted" class="unadoptedTag">候选版（未采纳）</span>
            </div>
            <div class="headActions">
              <button type="button" class="miniBtn" :disabled="busy" @click="runSingleLocal(item.shot.id, item.version.id)">重检</button>
              <button
                v-if="languageModels.length"
                type="button"
                class="miniBtn accent"
                :disabled="busy"
                @click="runSingleVision(item.shot.id, item.version.id)"
              >
                AI 看帧审片
              </button>
              <button type="button" class="miniBtn" @click="locate(item.shot.id)">定位此镜</button>
            </div>
          </header>

          <p class="reviewSummary">
            {{ item.review?.summary || item.shot.visual || '尚未运行体检' }}
          </p>

          <!-- 关键帧（前/中/后）与角色参考图并排直观对照 -->
          <div v-if="item.review?.keyframes?.length || item.refAssets.length" class="visualStrip">
            <div v-if="item.refAssets.length" class="stripGroup refGroup">
              <span class="groupLabel">角色/素材锚点</span>
              <div class="thumbRow">
                <div v-for="ref in item.refAssets" :key="ref.assetId || ref.name" class="miniThumb">
                  <img :src="files.thumbnailUrl(ref.image!, 256)" :alt="ref.name" />
                  <small>{{ ref.name }}</small>
                </div>
              </div>
            </div>
            <div v-if="item.review?.keyframes?.length" class="stripGroup frameGroup">
              <span class="groupLabel">成片等距抽帧（共 {{ item.review.keyframes.length }} 帧 · 覆盖动作全过程）</span>
              <div class="thumbRow">
                <div v-for="(frame, fIdx) in item.review.keyframes" :key="frame" class="miniThumb">
                  <img :src="files.thumbnailUrl(frame, 512)" :alt="`第 ${item.shotNumber} 镜关键帧 ${fIdx + 1}`" />
                  <small>#{{ fIdx + 1 }}</small>
                </div>
              </div>
            </div>
          </div>

          <!-- 问题清单与一键修复按钮 -->
          <div v-if="item.review?.issues.length" class="issueList">
            <div v-for="issue in item.review.issues" :key="issue.id" class="issueItem" :class="issue.severity">
              <div class="issueBody">
                <strong>{{ issue.title }}</strong>
                <p>{{ issue.detail }}</p>
                <p v-if="issue.suggestedPromptHint" class="hintPrompt">纠偏提示：{{ issue.suggestedPromptHint }}</p>
              </div>
              <div class="issueAction">
                <button
                  v-if="issue.fixKind === 'local_hold'"
                  type="button"
                  class="miniBtn primary"
                  @click="emit('fixLocalHold', item.shot.id)"
                >
                  {{ issue.fixLabel || '延长片尾停留（免费）' }}
                </button>
                <button
                  v-else-if="issue.fixKind === 'local_bind'"
                  type="button"
                  class="miniBtn primary"
                  @click="emit('fixLocalBind', item.shot.id)"
                >
                  {{ issue.fixLabel || '补绑 @素材（免费）' }}
                </button>
                <button
                  v-else-if="issue.fixKind === 'local_seam'"
                  type="button"
                  class="miniBtn primary"
                  @click="emit('fixLocalSeam', item.shot.id)"
                >
                  {{ issue.fixLabel || '用前镜尾帧设首帧（免费）' }}
                </button>
                <button
                  v-else-if="issue.fixKind === 'local_trim'"
                  type="button"
                  class="miniBtn primary"
                  @click="emit('fixLocalTrim', { shotId: item.shot.id, trimStartSeconds: issue.suggestedTrimStart, trimEndSeconds: issue.suggestedTrimEnd })"
                >
                  {{ issue.fixLabel || '零成本首尾裁切（免费）' }}
                </button>
                <button
                  v-else-if="hasVideoModel"
                  type="button"
                  class="miniBtn danger"
                  @click="requestTargetedReshoot(item.shot.id, issue.suggestedPromptHint)"
                >
                  {{ issue.fixLabel || '局部重拍此镜' }}
                </button>
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>

    <template #footer>
      <div class="dialogFooter">
        <span class="footerHint">优先本地修复。确认后只重拍选中片段，保留原版本</span>
        <div class="footerBtns">
          <el-button
            v-if="hasVideoModel && failingShotIds.length"
            type="warning"
            @click="requestBatchRework"
          >
            只重拍不合格的 {{ failingShotIds.length }} 镜
          </el-button>
          <el-button type="primary" @click="visible = false">完成审片</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { getNodeModelKey, type NodeAiModel } from "@toonflow/nodes-scaffold/nodeAi";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import { adoptedVideoVersion, type ShotVersionReview, type ShotVideoVersion, type StoryAsset, type StoryShot } from "../localStory";
import { getShotReferences, isLikelyVisionModel } from "../storyProduction";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  files: ReturnType<typeof useWorkspaceFiles>;
  languageModels: readonly NodeAiModel[];
  hasVideoModel: boolean;
  onReviewShotLocal: (shotId: string, versionId: string) => Promise<ShotVersionReview | undefined>;
  onReviewShotVision: (shotId: string, versionId: string, modelKey: string, signal?: AbortSignal) => Promise<ShotVersionReview | undefined>;
}>();

const emit = defineEmits<{
  fixLocalHold: [shotId: string];
  fixLocalBind: [shotId: string];
  fixLocalSeam: [shotId: string];
  fixLocalTrim: [payload: { shotId: string; trimStartSeconds?: number; trimEndSeconds?: number }];
  reshootShots: [payload: { shotIds: string[]; promptHints?: Record<string, string> }];
  locateShot: [shotId: string];
  openLanguageSettings: [];
}>();

const selectedModelKey = ref("");
const busyLocal = ref(false);
const busyVision = ref(false);
const progressText = ref("");
const reviewError = ref("");
let abortController: AbortController | undefined;

const busy = computed(() => busyLocal.value || busyVision.value);

type ReviewRow = {
  shot: StoryShot;
  shotNumber: number;
  version: ShotVideoVersion;
  isAdopted: boolean;
  review?: ShotVersionReview;
  refAssets: ReturnType<typeof getShotReferences>;
};

const reviewTargets = computed<ReviewRow[]>(() => {
  const rows: ReviewRow[] = [];
  props.shots.forEach((shot, index) => {
    const adopted = adoptedVideoVersion(shot);
    const version = adopted ?? shot.versions?.at(-1);
    if (!version) return;
    rows.push({
      shot,
      shotNumber: shot.shotNumber || index + 1,
      version,
      isAdopted: !!adopted,
      review: version.review,
      refAssets: getShotReferences(shot, props.assets).filter(r => !!r.image).slice(0, 3),
    });
  });
  return rows;
});

const passCount = computed(() => reviewTargets.value.filter(r => r.review?.verdict === "pass").length);
const warnCount = computed(() => reviewTargets.value.filter(r => r.review?.verdict === "warn").length);
const failCount = computed(() => reviewTargets.value.filter(r => r.review?.verdict === "fail").length);
const incompleteCount = computed(() => reviewTargets.value.filter(r => !r.review || r.review.verdict === "incomplete").length);
const failingShotIds = computed(() => reviewTargets.value.filter(r => r.review?.verdict === "fail").map(r => r.shot.id));

watch(
  () => [visible.value, props.languageModels.length],
  ([open]) => {
    if (!open) {
      abortController?.abort();
      busyLocal.value = false;
      busyVision.value = false;
      progressText.value = "";
      return;
    }
    if (!selectedModelKey.value && props.languageModels[0]) {
      const visionPreferred = props.languageModels.find(isLikelyVisionModel)
        ?? props.languageModels[0];
      selectedModelKey.value = getNodeModelKey(visionPreferred);
    }
  },
  { immediate: true },
);

async function runSingleLocal(shotId: string, versionId: string) {
  if (busy.value) return;
  reviewError.value = "";
  busyLocal.value = true;
  progressText.value = "正在抽帧并体检画面与规格…";
  try {
    await props.onReviewShotLocal(shotId, versionId);
  } catch (error) {
    reviewError.value = error instanceof Error ? error.message : "本地体检失败";
  } finally {
    busyLocal.value = false;
    progressText.value = "";
  }
}

async function runAllLocal() {
  if (busy.value || !reviewTargets.value.length) return;
  reviewError.value = "";
  busyLocal.value = true;
  try {
    for (let i = 0; i < reviewTargets.value.length; i++) {
      const row = reviewTargets.value[i]!;
      progressText.value = `正在体检第 ${row.shotNumber} 镜（${i + 1}/${reviewTargets.value.length}）…`;
      await props.onReviewShotLocal(row.shot.id, row.version.id);
    }
    ElMessage.success(`已完成 ${reviewTargets.value.length} 个镜头的本地抽帧体检`);
  } catch (error) {
    reviewError.value = error instanceof Error ? error.message : "批量体检失败";
  } finally {
    busyLocal.value = false;
    progressText.value = "";
  }
}

async function runSingleVision(shotId: string, versionId: string) {
  if (busy.value) return;
  reviewError.value = "";
  busyVision.value = true;
  abortController?.abort();
  abortController = new AbortController();
  progressText.value = "AI 导演正在逐帧比对角色参考图与剧本…";
  try {
    await props.onReviewShotVision(shotId, versionId, selectedModelKey.value, abortController.signal);
    ElMessage.success("AI 视觉审片完成");
  } catch (error) {
    if (!abortController.signal.aborted) {
      reviewError.value = error instanceof Error ? error.message : "AI 视觉审片失败（请确认所选模型支持看图）";
    }
  } finally {
    busyVision.value = false;
    progressText.value = "";
  }
}

async function runAllVision() {
  if (busy.value || !reviewTargets.value.length) return;
  reviewError.value = "";
  busyVision.value = true;
  abortController?.abort();
  abortController = new AbortController();
  try {
    let ok = 0;
    for (let i = 0; i < reviewTargets.value.length; i++) {
      if (abortController.signal.aborted) break;
      const row = reviewTargets.value[i]!;
      progressText.value = `AI 导演正在审第 ${row.shotNumber} 镜（${i + 1}/${reviewTargets.value.length}）…`;
      await props.onReviewShotVision(row.shot.id, row.version.id, selectedModelKey.value, abortController.signal);
      ok++;
    }
    if (ok) ElMessage.success(`已完成 ${ok} 个镜头的 AI 视觉深度审片`);
  } catch (error) {
    if (!abortController.signal.aborted) {
      reviewError.value = error instanceof Error ? error.message : "AI 视觉审片失败（请确认所选模型支持图片理解）";
    }
  } finally {
    busyVision.value = false;
    progressText.value = "";
  }
}

function requestTargetedReshoot(shotId: string, hint?: string) {
  visible.value = false;
  emit("reshootShots", {
    shotIds: [shotId],
    promptHints: hint ? { [shotId]: hint } : undefined,
  });
}

function requestBatchRework() {
  const promptHints: Record<string, string> = {};
  for (const row of reviewTargets.value) {
    if (row.review?.verdict !== "fail") continue;
    const hints = row.review.issues.map(i => i.suggestedPromptHint).filter((h): h is string => !!h);
    if (hints.length) promptHints[row.shot.id] = hints.join("；");
  }
  visible.value = false;
  emit("reshootShots", {
    shotIds: failingShotIds.value,
    promptHints: Object.keys(promptHints).length ? promptHints : undefined,
  });
}

function locate(shotId: string) {
  visible.value = false;
  emit("locateShot", shotId);
}

function openLanguageSettings() {
  visible.value = false;
  emit("openLanguageSettings");
}
</script>

<style scoped lang="scss">
.reviewDialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 72vh;
  overflow-y: auto;
  padding-right: 4px;
}

.summaryStrip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  @media (max-width: 680px) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric {
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--el-fill-color-light);
    span { display: block; font-size: 12px; color: var(--el-text-color-secondary); }
    strong { font-size: 18px; }
    &.ok strong { color: var(--el-color-success); }
    &.warn strong { color: var(--el-color-warning-dark-2, #b88230); }
    &.fail strong { color: var(--el-color-danger); }
    &.incomplete strong { color: #6366f1; }
  }
}

.reviewToolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  .toolbarLeft {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .modelSelect {
    padding: 5px 8px;
    border-radius: 7px;
    border: 1px solid var(--el-border-color);
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font: inherit;
    font-size: 12px;
    max-width: 240px;
  }
  .progressNote {
    font-size: 12px;
    color: var(--el-color-primary);
  }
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

.errBanner {
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 13px;
  background: color-mix(in srgb, var(--el-color-danger) 10%, transparent);
  color: var(--el-color-danger);
}

.emptyBox {
  padding: 28px;
  text-align: center;
  color: var(--el-text-color-regular);
  p { margin: 0; }
  .sub { margin-top: 6px; font-size: 13px; color: var(--el-text-color-secondary); }
}

.shotReviewList {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.reviewCard {
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  &.pass { border-left: 4px solid var(--el-color-success); }
  &.warn { border-left: 4px solid var(--el-color-warning); }
  &.fail { border-left: 4px solid var(--el-color-danger); }
  &.incomplete { border-left: 4px solid #6366f1; }
}

.cardHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  .headTitle {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    strong { font-size: 14px; }
  }
  .headActions { display: flex; gap: 6px; flex-wrap: wrap; }
}

.verdictPill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 99px;
  &.pass { background: color-mix(in srgb, var(--el-color-success) 15%, transparent); color: var(--el-color-success); }
  &.warn { background: color-mix(in srgb, var(--el-color-warning) 18%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
  &.fail { background: color-mix(in srgb, var(--el-color-danger) 15%, transparent); color: var(--el-color-danger); }
  &.incomplete { background: color-mix(in srgb, #6366f1 14%, transparent); color: #4f46e5; }
  &.pending { background: var(--el-fill-color); color: var(--el-text-color-secondary); }
}

.modeTag, .unadoptedTag {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 6px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}

.reviewSummary {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 1.55;
}

.visualStrip {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  .stripGroup {
    display: flex;
    flex-direction: column;
    gap: 6px;
    .groupLabel { font-size: 11px; color: var(--el-text-color-secondary); }
  }
  .thumbRow {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .miniThumb {
    width: 88px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    img {
      width: 88px;
      height: 88px;
      object-fit: cover;
      border-radius: 8px;
      background: #101619;
      border: 1px solid var(--el-border-color-lighter);
    }
    small {
      font-size: 11px;
      color: var(--el-text-color-secondary);
      text-align: center;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}

.issueList {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.issueItem {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--el-fill-color-lighter);
  &.fail { background: color-mix(in srgb, var(--el-color-danger) 7%, transparent); }
  .issueBody {
    flex: 1;
    min-width: 0;
    strong { display: block; font-size: 13px; }
    p { margin: 3px 0 0; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.5; }
    .hintPrompt { color: #14695e; }
  }
  .issueAction { flex-shrink: 0; }
}

.miniBtn {
  border: 1px solid var(--el-border-color);
  border-radius: 7px;
  padding: 4px 10px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  &:hover:not(:disabled) { border-color: #14695e; color: #14695e; }
  &:disabled { opacity: 0.55; cursor: default; }
  &.accent { border-color: #14695e; color: #14695e; }
  &.primary {
    background: #14695e;
    border-color: #14695e;
    color: #fff;
    &:hover:not(:disabled) { opacity: 0.92; color: #fff; }
  }
  &.danger {
    border-color: var(--el-color-danger);
    color: var(--el-color-danger);
    &:hover:not(:disabled) { background: var(--el-color-danger); color: #fff; }
  }
}

.dialogFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  flex-wrap: wrap;
  .footerHint { font-size: 12px; color: var(--el-text-color-secondary); }
  .footerBtns { display: flex; gap: 8px; }
}
</style>
