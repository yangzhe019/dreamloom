<template>
  <el-dialog
    v-model="visible"
    :title="plan ? '方案预览与结构化导入' : dialogTitle"
    width="min(760px, 95vw)"
    alignCenter
    appendToBody
    :closeOnClickModal="!generating"
  >
    <!-- 阶段一：开工确认卡 -->
    <div v-if="!plan" class="kickoffBody">
      <div v-if="spec.mode !== 'polish_shot'" class="modeSwitch">
        <button type="button" :class="{ active: spec.mode === 'expand' }" @click="spec.mode = 'expand'">
          展开全片分镜
        </button>
        <button type="button" :disabled="shots.length < 2" :class="{ active: spec.mode === 'ending_only' }" @click="spec.mode = 'ending_only'">
          只换结尾镜（保前面镜头不动）
        </button>
      </div>

      <section class="cardSection">
        <div class="secHead">
          <strong>01 视觉画风</strong>
          <small>点选即锁定全片色调与材质</small>
        </div>
        <div class="pillGrid">
          <button
            v-for="preset in STORY_STYLE_PRESETS"
            :key="preset.id"
            type="button"
            class="optPill"
            :class="{ active: spec.styleId === preset.id }"
            @click="selectStyle(preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>
        <el-input
          v-if="spec.styleId === 'custom'"
          v-model="spec.stylePrompt"
          placeholder="输入自定义画风描述（如：新中式水墨质感、暖光逆光）"
        />
      </section>

      <section v-if="spec.mode === 'expand'" class="cardSection twoCol">
        <div>
          <div class="secHead"><strong>02 画面比例</strong></div>
          <div class="pillRow">
            <button v-for="r in ratios" :key="r.value" type="button" class="optPill" :class="{ active: spec.ratio === r.value }" @click="spec.ratio = r.value">
              {{ r.label }}
            </button>
          </div>
        </div>
        <div>
          <div class="secHead"><strong>目标全片与单镜时长</strong></div>
          <div class="pillRow">
            <button v-for="t in totalOptions" :key="t" type="button" class="optPill" :class="{ active: spec.targetTotalSeconds === t }" @click="selectTotalSeconds(t)">
              {{ t === originalTiming.targetTotalSeconds && hasOriginalTiming ? "原稿" : "约" }} {{ t }} 秒
            </button>
            <span class="sep">|</span>
            <button v-for="d in shotOptions" :key="d" type="button" class="optPill" :class="{ active: spec.singleShotSeconds === d }" @click="spec.singleShotSeconds = d">
              {{ mixedTiming && spec.targetTotalSeconds === originalTiming.targetTotalSeconds && d === originalTiming.singleShotSeconds ? "按原镜时长" : `单镜 ${d}s` }}
            </button>
          </div>
        </div>
      </section>

      <section class="cardSection">
        <div class="secHead">
          <strong>{{ spec.mode === 'expand' ? '03' : '02' }} 叙事节奏</strong>
          <small>已按原稿语气自动预选，可随时调整</small>
        </div>
        <div class="pillRow">
          <button
            v-for="(label, key) in KICKOFF_PACE_LABELS"
            :key="key"
            type="button"
            class="optPill"
            :class="{ active: spec.pace === key }"
            @click="spec.pace = key"
          >
            {{ label }}
          </button>
        </div>
      </section>

      <section class="cardSection">
        <div class="secHead">
          <strong>{{ spec.mode === 'expand' ? '04' : '03' }} 结尾走向与趣味表现</strong>
          <small>不会擅自篡改你已写好的结局</small>
        </div>
        <div class="pillGrid two">
          <button
            v-for="(item, key) in KICKOFF_ENDING_LABELS"
            :key="key"
            type="button"
            class="optCard"
            :class="{ active: spec.endingTone === key }"
            @click="spec.endingTone = key"
          >
            <strong>{{ item.label }}</strong>
            <small>{{ item.hint }}</small>
          </button>
        </div>
        <div v-if="spec.mode === 'expand'" class="pillGrid two playful">
          <button
            v-for="(item, key) in KICKOFF_PLAYFUL_LABELS"
            :key="key"
            type="button"
            class="optCard"
            :class="{ active: spec.playfulMode === key }"
            @click="spec.playfulMode = key"
          >
            <strong>{{ item.label }}</strong>
            <small>{{ item.hint }}</small>
          </button>
        </div>
      </section>

      <section class="cardSection">
        <div class="secHead">
          <strong>导演补充说明（可选）</strong>
        </div>
        <el-input
          v-model="spec.extraNote"
          placeholder="例如：主角穿旧黄色雨衣，全程无对白靠动作与音效讲故事"
          maxlength="200"
        />
      </section>

      <div v-if="errorText" class="errBanner" role="alert">{{ errorText }}</div>
    </div>

    <!-- 阶段二：结构化导入预览与 Diff 采纳 -->
    <div v-else class="previewBody">
      <div class="summaryStrip">
        <div>
          <strong>
            {{ plan.shots.length }} 个分镜 · {{ plan.assets.length }} 项素材（人物 {{ countKind('character') }} · 场景 {{ countKind('scene') }} · 道具 {{ countKind('prop') }}） · 预计 {{ plan.totalSeconds }} 秒
          </strong>
          <p class="summaryNote">{{ plan.summary }}</p>
        </div>
        <span class="safeTag">仅调用你的编剧模型，不自动生成图片或视频</span>
      </div>

      <!-- 单镜/改结尾时展示改前改后直观 Diff -->
      <section v-if="plan.originalTargetVisual !== undefined && plan.shots[0]" class="diffBox">
        <div class="diffCol before">
          <span class="diffTag">原镜头内容</span>
          <p>{{ plan.originalTargetVisual || '（空）' }}</p>
          <small v-if="plan.originalTargetDialogue">台词：{{ plan.originalTargetDialogue }}</small>
        </div>
        <div class="diffCol after">
          <span class="diffTag">AI 建议改写</span>
          <p>{{ plan.shots[0].visual }}</p>
          <small v-if="plan.shots[0].dialogue">台词：{{ plan.shots[0].dialogue }}</small>
        </div>
      </section>

      <!-- 可勾选的素材清单（展示母图依赖关系） -->
      <section v-if="plan.assets.length" class="previewSection">
        <div class="secHead">
          <strong>自动提取的角色、场景与道具（勾选导入素材库）</strong>
          <small>已存在的同名素材会保留原参考图</small>
        </div>
        <div class="assetPreviewList">
          <label v-for="asset in plan.assets" :key="asset.tempId" class="assetCheckRow">
            <input v-model="asset.selected" type="checkbox" />
            <span class="kindBadge" :class="asset.kind">{{ ASSET_KIND_LABELS[asset.kind] }}</span>
            <div class="assetCheckMeta">
              <div class="assetNameLine">
                <strong>{{ asset.name }}</strong>
                <span v-if="asset.parentAssetName" class="parentBadge">母图：{{ asset.parentAssetName }}</span>
              </div>
              <small v-if="asset.description">{{ asset.description }}</small>
            </div>
          </label>
        </div>
      </section>

      <!-- 可勾选的分镜预览 -->
      <section class="previewSection">
        <div class="secHead">
          <strong>分镜草稿预览（可逐镜勾选）</strong>
          <div v-if="spec.mode === 'expand' && hasAdoptedShots" class="applyPolicy">
            <label>
              <input v-model="applyMode" type="radio" value="preserve_adopted" />
              保留已采纳成片，仅更新未拍镜头
            </label>
            <label>
              <input v-model="applyMode" type="radio" value="replace_all" />
              全部替换
            </label>
          </div>
        </div>
        <div class="shotPreviewList">
          <label v-for="(shot, idx) in plan.shots" :key="shot.tempId" class="shotCheckRow">
            <input v-model="shot.selected" type="checkbox" />
            <span class="shotIdx">{{ String(shot.shotNumber || idx + 1).padStart(2, '0') }}</span>
            <div class="shotCheckMeta">
              <p>{{ shot.visual }}</p>
              <div class="shotTags">
                <span>{{ shot.durationSeconds }} 秒</span>
                <span v-if="shot.shotSize">{{ shot.shotSize }}</span>
                <span v-if="shot.cameraMove">{{ shot.cameraMove }}</span>
                <span v-if="shot.dialogue" class="dlg">台词：{{ shot.dialogue }}</span>
              </div>
            </div>
          </label>
        </div>
      </section>
    </div>

    <template #footer>
      <div class="dialogFooter">
        <template v-if="!plan">
          <div class="modelPicker">
            <template v-if="languageModels.length">
              <span>文本模型</span>
              <select v-model="selectedLangModelKey" :disabled="generating">
                <option v-for="m in languageModels" :key="getNodeModelKey(m)" :value="getNodeModelKey(m)">
                  {{ m.providerLabel ? `${m.providerLabel} · ${m.label}` : m.label }}
                </option>
              </select>
            </template>
            <button v-else type="button" class="configLink" @click="goConfigureLanguageModel">
              尚未配置文本模型 → 去设置（草稿不丢）
            </button>
          </div>
          <div class="footerBtns">
            <el-button :disabled="generating" @click="visible = false">取消</el-button>
            <el-button v-if="!languageModels.length" type="primary" @click="goConfigureLanguageModel">去配置文本模型</el-button>
            <el-button v-else type="primary" :loading="generating" @click="runGenerate">
              {{ generating ? '正在构思分镜…' : '确认并生成方案' }}
            </el-button>
          </div>
        </template>

        <template v-else>
          <el-button @click="plan = undefined">返回修改规格</el-button>
          <div class="footerBtns">
            <el-button :loading="generating" @click="runGenerate">换一版方案</el-button>
            <el-button type="primary" :disabled="!selectedShotCount" @click="confirmApply">
              一键写入分镜（{{ selectedShotCount }} 镜）
            </el-button>
          </div>
        </template>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getNodeModelKey, type NodeAiModel } from "@toonflow/nodes-scaffold/nodeAi";
import { adoptedVideoVersion, type StoryAssetKind, type StoryProductionConfig, type StoryShot } from "../localStory";
import { ASSET_KIND_LABELS, STORY_STYLE_PRESETS } from "../storyProduction";
import {
  KICKOFF_ENDING_LABELS,
  KICKOFF_PACE_LABELS,
  KICKOFF_PLAYFUL_LABELS,
  inferDefaultKickoffSpec,
  type KickoffSpec,
  type StoryExpandPlan,
} from "../storyWriter";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  source: string;
  shots: readonly StoryShot[];
  production: StoryProductionConfig;
  languageModels: readonly NodeAiModel[];
  initialMode: KickoffSpec["mode"];
  targetShotId?: string;
  onGenerate: (spec: KickoffSpec, modelKey: string, signal: AbortSignal) => Promise<StoryExpandPlan>;
}>();

const emit = defineEmits<{
  apply: [payload: { plan: StoryExpandPlan; spec: KickoffSpec; applyMode: "replace_all" | "preserve_adopted" | "target_only" }];
  openLanguageSettings: [];
}>();

const ratios: { value: StoryProductionConfig["ratio"]; label: string }[] = [
  { value: "9:16", label: "9:16 竖屏" },
  { value: "16:9", label: "16:9 横屏" },
  { value: "1:1", label: "1:1 方形" },
];

const spec = ref<KickoffSpec>(
  inferDefaultKickoffSpec({ source: props.source, shots: props.shots, production: props.production }),
);
const originalTiming = computed(() => inferDefaultKickoffSpec({ source: props.source, shots: props.shots, production: props.production }));
const hasOriginalTiming = computed(() => props.shots.length > 1 || props.shots[0]?.durationSeconds === originalTiming.value.targetTotalSeconds);
const mixedTiming = computed(() => props.shots.some(s => s.durationSeconds !== originalTiming.value.singleShotSeconds));
const totalOptions = computed(() => [...new Set([originalTiming.value.targetTotalSeconds, 15, 30, 60])]);
const shotOptions = computed(() => {
  const original = originalTiming.value;
  const presets = [5, 10, 15];
  if (mixedTiming.value && spec.value.targetTotalSeconds !== original.targetTotalSeconds) return presets;
  return [...new Set([original.singleShotSeconds, ...presets])];
});
const selectedLangModelKey = ref("");
const generating = ref(false);
const errorText = ref("");
const plan = ref<StoryExpandPlan>();
const applyMode = ref<"replace_all" | "preserve_adopted">("preserve_adopted");
let abortController: AbortController | undefined;

const hasAdoptedShots = computed(() => props.shots.some(shot => !!adoptedVideoVersion(shot)));
const selectedShotCount = computed(() => plan.value?.shots.filter(s => s.selected).length ?? 0);

const dialogTitle = computed(() => {
  if (spec.value.mode === "polish_shot") return "开工确认卡 · 单镜 AI 润色";
  if (spec.value.mode === "ending_only") return "开工确认卡 · 换一个更好的结尾";
  return "开工确认卡 · AI 展开分镜与素材";
});

watch(
  () => visible.value,
  open => {
    if (open) {
      spec.value = inferDefaultKickoffSpec({
        source: props.source,
        shots: props.shots,
        production: props.production,
        mode: props.initialMode,
        targetShotId: props.targetShotId,
      });
      plan.value = undefined;
      errorText.value = "";
      applyMode.value = hasAdoptedShots.value ? "preserve_adopted" : "replace_all";
      if (!selectedLangModelKey.value && props.languageModels[0]) {
        selectedLangModelKey.value = getNodeModelKey(props.languageModels[0]);
      }
    } else {
      abortController?.abort();
      abortController = undefined;
      generating.value = false;
    }
  },
);

watch(
  () => props.languageModels,
  models => {
    if (!selectedLangModelKey.value && models[0]) {
      selectedLangModelKey.value = getNodeModelKey(models[0]);
    }
  },
  { immediate: true },
);

function selectStyle(styleId: string) {
  spec.value.styleId = styleId;
  const preset = STORY_STYLE_PRESETS.find(item => item.id === styleId);
  if (preset && styleId !== "custom") spec.value.stylePrompt = preset.prompt;
}

function selectTotalSeconds(total: number) {
  spec.value.targetTotalSeconds = total;
  spec.value.singleShotSeconds = total === originalTiming.value.targetTotalSeconds ? originalTiming.value.singleShotSeconds : total > 30 ? 10 : 5;
}

function countKind(kind: StoryAssetKind) {
  return plan.value?.assets.filter(a => a.kind === kind).length ?? 0;
}

function goConfigureLanguageModel() {
  visible.value = false;
  emit("openLanguageSettings");
}

async function runGenerate() {
  if (generating.value) return;
  errorText.value = "";
  generating.value = true;
  abortController?.abort();
  abortController = new AbortController();
  try {
    plan.value = await props.onGenerate({ ...spec.value }, selectedLangModelKey.value, abortController.signal);
  } catch (error) {
    if (!abortController.signal.aborted) {
      errorText.value = error instanceof Error ? error.message : "生成分镜方案失败，请重试";
    }
  } finally {
    generating.value = false;
  }
}

function confirmApply() {
  if (!plan.value) return;
  const resolvedMode = spec.value.mode === "expand" ? applyMode.value : "target_only";
  emit("apply", { plan: plan.value, spec: { ...spec.value }, applyMode: resolvedMode });
  visible.value = false;
}
</script>

<style scoped lang="scss">
.kickoffBody, .previewBody {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 68vh;
  overflow: auto;
  padding-right: 4px;
}
.modeSwitch {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px;
  border-radius: 10px;
  background: var(--el-fill-color);
  gap: 4px;
  button {
    border: none;
    background: transparent;
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    color: var(--el-text-color-regular);
    &.active {
      background: var(--el-bg-color-overlay);
      color: #14695e;
      font-weight: 600;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
    }
    &:disabled { opacity: 0.4; cursor: default; }
  }
}
.cardSection {
  display: flex;
  flex-direction: column;
  gap: 8px;
  &.twoCol {
    display: grid;
    grid-template-columns: 1fr 1.35fr;
    gap: 12px;
  }
}
.secHead {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  strong { font-size: 13px; color: var(--el-text-color-primary); }
  small { font-size: 12px; color: var(--el-text-color-secondary); }
}
.pillGrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  &.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  &.playful { margin-top: 4px; }
}
.pillRow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  .sep { color: var(--el-border-color); }
}
.optPill {
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  border-radius: 9px;
  padding: 7px 11px;
  font-size: 13px;
  cursor: pointer;
  text-align: center;
  &:hover { border-color: #14695e; }
  &.active {
    border-color: #14695e;
    background: color-mix(in srgb, #14695e 12%, transparent);
    color: #14695e;
    font-weight: 600;
  }
}
.optCard {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  cursor: pointer;
  text-align: left;
  strong { font-size: 13px; color: var(--el-text-color-primary); }
  small { font-size: 11px; color: var(--el-text-color-secondary); line-height: 1.4; }
  &:hover { border-color: #14695e; }
  &.active {
    border-color: #14695e;
    background: color-mix(in srgb, #14695e 10%, transparent);
    strong { color: #14695e; }
  }
}
.errBanner {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
  font-size: 13px;
}
.summaryStrip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  .summaryNote { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
  .safeTag {
    flex: none;
    font-size: 11px;
    font-weight: 600;
    padding: 4px 9px;
    border-radius: 999px;
    background: #dcfce7;
    color: #15803d;
  }
}
.diffBox {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  .diffCol {
    padding: 12px;
    border-radius: 10px;
    border: 1px solid var(--el-border-color-lighter);
    &.before { background: var(--el-fill-color-lighter); }
    &.after { background: color-mix(in srgb, #14695e 8%, transparent); border-color: color-mix(in srgb, #14695e 35%, transparent); }
    .diffTag { display: inline-block; font-size: 11px; font-weight: 600; margin-bottom: 6px; color: var(--el-text-color-secondary); }
    p { margin: 0; font-size: 13px; line-height: 1.6; }
    small { display: block; margin-top: 6px; font-size: 12px; color: var(--el-text-color-secondary); }
  }
}
.previewSection {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.assetPreviewList, .shotPreviewList {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.assetCheckRow, .shotCheckRow {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  cursor: pointer;
  input { margin-top: 3px; }
}
.kindBadge {
  flex: none;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  color: #fff;
  &.character { background: #7c3aed; }
  &.scene { background: #0f766e; }
  &.prop { background: #b45309; }
}
.assetCheckMeta {
  min-width: 0;
  .assetNameLine {
    display: flex;
    align-items: center;
    gap: 8px;
    strong { font-size: 13px; }
    .parentBadge {
      font-size: 11px;
      padding: 1px 7px;
      border-radius: 999px;
      background: #ede9fe;
      color: #6d28d9;
    }
  }
  small { display: block; margin-top: 3px; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; }
}
.shotIdx {
  flex: none;
  min-width: 28px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: #14695e;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
}
.shotCheckMeta {
  min-width: 0;
  p { margin: 0; font-size: 13px; line-height: 1.55; }
  .shotTags {
    margin-top: 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    span {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--el-fill-color);
      color: var(--el-text-color-secondary);
      &.dlg { background: #fef3c7; color: #92400e; }
    }
  }
}
.applyPolicy {
  display: flex;
  gap: 12px;
  font-size: 12px;
  label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
}
.dialogFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  .modelPicker {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    select {
      padding: 5px 8px;
      border-radius: 8px;
      border: 1px solid var(--el-border-color);
      background: var(--el-bg-color);
      color: var(--el-text-color-primary);
      font: inherit;
    }
    .configLink {
      border: none;
      background: transparent;
      color: #14695e;
      font-size: 12px;
      cursor: pointer;
      padding: 0;
      text-decoration: underline;
    }
  }
  .footerBtns { display: flex; gap: 8px; }
}
@media (max-width: 680px) {
  .cardSection.twoCol, .pillGrid, .diffBox { grid-template-columns: 1fr; }
}
</style>
