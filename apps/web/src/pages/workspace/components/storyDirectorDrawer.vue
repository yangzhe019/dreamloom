<template>
  <el-drawer v-model="visible" title="智能导演台" size="min(620px, 95vw)" appendToBody>
    <div class="directorDrawer">
      <!-- 模式切换标签 -->
      <nav class="dirTabs" role="tablist">
        <button type="button" role="tab" :class="{ active: activeTab === 'edit' }" @click="activeTab = 'edit'">
          一句话改片
        </button>
        <button type="button" role="tab" :class="{ active: activeTab === 'opening' }" @click="activeTab = 'opening'">
          A/B 开头
        </button>
        <button type="button" role="tab" :class="{ active: activeTab === 'ending' }" @click="activeTab = 'ending'">
          三流派结尾
        </button>
        <button type="button" role="tab" :class="{ active: activeTab === 'diagnose' }" @click="activeTab = 'diagnose'">
          全片诊断
          <span v-if="diagnostics.length" class="tabCount">{{ diagnostics.length }}</span>
        </button>
      </nav>

      <!-- 模型选择条（一句话改片 / AI 开头共用） -->
      <div v-if="activeTab !== 'diagnose'" class="modelRow">
        <template v-if="languageModels.length">
          <span>导演文本模型</span>
          <select v-model="selectedModelKey" :disabled="busy">
            <option v-for="m in languageModels" :key="getNodeModelKey(m)" :value="getNodeModelKey(m)">
              {{ m.providerLabel ? `${m.providerLabel} · ${m.label}` : m.label }}
            </option>
          </select>
        </template>
        <div v-else class="noModelRow">
          <span>尚未配置文本模型（全片诊断与模板开头可离线使用）</span>
          <button type="button" class="linkBtn" @click="emit('openLanguageSettings')">去配置文本模型 →</button>
        </div>
      </div>

      <!-- TAB 1：一句话局部改片 -->
      <section v-if="activeTab === 'edit'" class="panelSection">
        <p class="panelLead">
          直接说出你想调整的地方（例如「把第 2 镜改成雨夜」「让结尾更温暖」）。导演只改动相关镜头，已拍好的其余镜头保持不动。
        </p>

        <div class="quickChips">
          <button
            v-for="item in QUICK_DIRECTOR_COMMANDS"
            :key="item.label"
            type="button"
            class="quickChip"
            :disabled="busy"
            @click="instruction = item.command"
          >
            {{ item.label }}
          </button>
        </div>

        <el-input
          v-model="instruction"
          type="textarea"
          :rows="3"
          maxlength="300"
          placeholder="例如：把第 2 镜的光线改成雨夜冷蓝调，再给主角加一个低头特写动作…"
          :disabled="busy"
        />

        <div class="actionRow">
          <el-button
            v-if="!languageModels.length"
            type="primary"
            @click="emit('openLanguageSettings')"
          >
            去配置文本模型后启用一句话改片
          </el-button>
          <el-button
            v-else
            type="primary"
            :loading="busy"
            :disabled="!instruction.trim() || !shots.length"
            @click="runNaturalEdit"
          >
            {{ busy ? '导演正在定位修改…' : '生成局部修改方案' }}
          </el-button>
          <el-button v-if="editPlan" :disabled="busy" @click="editPlan = undefined">清空方案</el-button>
        </div>

        <div v-if="editError" class="errBanner" role="alert">{{ editError }}</div>

        <!-- 逐镜 Diff 预览 -->
        <div v-if="editPlan" class="diffPlan">
          <div class="planHead">
            <strong>{{ editPlan.summary }}</strong>
            <span class="safeTag">仅修改相关片段 · 重拍前需确认</span>
          </div>

          <article v-for="change in editPlan.changes" :key="change.shotId" class="changeCard">
            <label class="changeHeader">
              <input v-model="change.selected" type="checkbox" />
              <span class="shotNum">第 {{ change.shotNumber }} 镜</span>
              <span class="reason">{{ change.reason }}</span>
              <span v-if="change.hasAdoptedVideo" class="adoptedWarn">已有成片（仅更新文案，保留原视频）</span>
            </label>
            <div class="diffGrid">
              <div class="diffSide before">
                <span class="sideTag">改前</span>
                <p>{{ change.beforeVisual || '（空）' }}</p>
                <small v-if="change.beforeDialogue">台词：{{ change.beforeDialogue }}</small>
                <small v-if="change.beforeSound">声音：{{ change.beforeSound }}</small>
              </div>
              <div class="diffSide after">
                <span class="sideTag">导演建议</span>
                <p>{{ change.afterVisual }}</p>
                <small v-if="change.afterDialogue">台词：{{ change.afterDialogue }}</small>
                <small v-if="change.afterSound">声音：{{ change.afterSound }}</small>
              </div>
            </div>
          </article>

          <div class="applyRow">
            <el-button type="primary" :disabled="!selectedEditCount" @click="confirmNaturalEdit">
              应用选中的 {{ selectedEditCount }} 处修改
            </el-button>
          </div>
        </div>
      </section>

      <!-- TAB 2：A/B 两版开头试看 -->
      <section v-else-if="activeTab === 'opening'" class="panelSection">
        <p class="panelLead">
          前 3 秒决定观众留不留下来。先在这里对比两版不同开场，选定一版后再试拍，只替换第 1 镜、不动后面镜头。
        </p>

        <div v-if="firstShot" class="currentOpeningCard">
          <div class="cardTagRow">
            <span class="sideTag">当前第 1 镜（原稿）</span>
            <small>{{ firstShot.durationSeconds }} 秒</small>
          </div>
          <p>{{ firstShot.visual || '（尚未填写第 1 镜画面）' }}</p>
          <small v-if="firstShot.dialogue">台词：{{ firstShot.dialogue }}</small>
        </div>

        <div class="actionRow">
          <el-button
            v-if="languageModels.length"
            type="primary"
            :loading="busy"
            :disabled="!firstShot"
            @click="runOpeningAlternatives"
          >
            {{ busy ? '导演正在构思两版开头…' : 'AI 生成 A/B 两版开头' }}
          </el-button>
          <el-button :disabled="busy || !firstShot" @click="loadLocalTemplates">
            {{ languageModels.length ? '改用离线开头模板' : '查看两版离线开头模板' }}
          </el-button>
        </div>

        <div v-if="openingError" class="errBanner" role="alert">{{ openingError }}</div>

        <div v-if="openings.length" class="openingList">
          <article v-for="alt in openings" :key="alt.id" class="openingCard">
            <div class="openingHead">
              <strong>{{ alt.label }}</strong>
              <span class="hookBadge">{{ alt.hookType }}</span>
            </div>
            <p class="openingVisual">{{ alt.visual }}</p>
            <div class="openingMeta">
              <span v-if="alt.shotSize">景别：{{ alt.shotSize }}</span>
              <span v-if="alt.cameraMove">运镜：{{ alt.cameraMove }}</span>
              <span v-if="alt.sound">声音：{{ alt.sound }}</span>
            </div>
            <p class="whyLine">导演思路：{{ alt.whyItWorks }}</p>
            <div class="openingFooter">
              <small>{{ alt.source === 'ai' ? 'AI 结合全片故事定制' : '本地结构化模板（套用后可自由微调）' }}</small>
              <el-button size="small" type="primary" @click="applyOpening(alt)">采用这版替换第 1 镜</el-button>
            </div>
          </article>
        </div>
      </section>

      <!-- TAB 3：三流派结尾并发试看 -->
      <section v-else-if="activeTab === 'ending'" class="panelSection">
        <p class="panelLead">
          避免所有短片套路化。同时并发构思「反差喜剧 / 温情余韵 / 悬念反转」3 版结尾，只替换最后一镜，前面已拍好的镜头 0 改动。
        </p>

        <div v-if="lastShot" class="currentOpeningCard">
          <div class="cardTagRow">
            <span class="sideTag">当前最后一镜（第 {{ lastShot.shotNumber || shots.length }} 镜）</span>
            <small>{{ lastShot.durationSeconds }} 秒</small>
          </div>
          <p>{{ lastShot.visual || '（尚未填写最后一镜画面）' }}</p>
          <small v-if="lastShot.dialogue">台词：{{ lastShot.dialogue }}</small>
        </div>

        <div class="actionRow">
          <el-button
            v-if="languageModels.length && props.onGenerateEndings"
            type="primary"
            :loading="busy"
            :disabled="!lastShot"
            @click="runEndingAlternatives"
          >
            {{ busy ? '三路编剧正在并发构思…' : 'AI 并发生成三流派结尾' }}
          </el-button>
          <el-button :disabled="busy || !lastShot" @click="loadLocalEndingTemplates">
            {{ languageModels.length ? '改用离线三流派模板' : '查看离线三流派结尾模板' }}
          </el-button>
        </div>

        <div v-if="endingError" class="errBanner" role="alert">{{ endingError }}</div>

        <div v-if="endings.length" class="openingList">
          <article v-for="alt in endings" :key="alt.id" class="openingCard">
            <div class="openingHead">
              <strong>{{ alt.label }}</strong>
              <div style="display:flex;gap:6px;align-items:center">
                <span class="hookBadge">{{ alt.styleBadge }}</span>
                <span class="scoreBadge">可拍分 {{ alt.qualityScore }}</span>
              </div>
            </div>
            <p class="openingVisual">{{ alt.visual }}</p>
            <div class="openingMeta">
              <span v-if="alt.shotSize">景别：{{ alt.shotSize }}</span>
              <span v-if="alt.cameraMove">运镜：{{ alt.cameraMove }}</span>
              <span v-if="alt.sound">声音：{{ alt.sound }}</span>
              <span v-if="alt.tailHoldSeconds">片尾停留：+{{ alt.tailHoldSeconds }}s</span>
            </div>
            <p class="whyLine">导演思路：{{ alt.whyItWorks }}（{{ alt.qualityHints.join(' · ') }}）</p>
            <div class="openingFooter">
              <small>{{ alt.source === 'ai' ? 'AI 独立流派并发定制' : '本地结构化模板（套用后可自由微调）' }}</small>
              <el-button size="small" type="primary" @click="applyEnding(alt)">采用这版替换最后一镜</el-button>
            </div>
          </article>
        </div>
      </section>

      <!-- TAB 4：全片本地实时导演诊断 -->
      <section v-else class="panelSection">
        <div v-if="trialRecommendation.index >= 0" class="trialTipBox">
          <div>
            <strong>试拍建议 · 优先拍第 {{ shots[trialRecommendation.index]?.shotNumber || trialRecommendation.index + 1 }} 镜</strong>
            <p>{{ trialRecommendation.reason }}</p>
          </div>
          <el-button size="small" @click="jumpToShot(shots[trialRecommendation.index]!.id)">定位该镜</el-button>
        </div>

        <div v-if="!diagnostics.length" class="allGoodBox">
          <strong>当前分镜结构清晰，没有明显导演风险项</strong>
          <p>可以直接试拍推荐镜头，或切到「A/B 开头试看」再打磨黄金前 3 秒。</p>
        </div>

        <div v-else class="diagList">
          <article v-for="note in diagnostics" :key="note.id" class="diagCard" :class="note.severity">
            <div class="diagBody">
              <strong>{{ note.title }}</strong>
              <p>{{ note.detail }}</p>
            </div>
            <div class="diagBtns">
              <button v-if="note.shotId" type="button" class="miniBtn" @click="jumpToShot(note.shotId)">定位</button>
              <button
                v-if="note.quickCommand"
                type="button"
                class="miniBtn primary"
                @click="fillQuickEdit(note.quickCommand)"
              >
                让导演改这处
              </button>
            </div>
          </article>
        </div>
      </section>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { getNodeModelKey, type NodeAiModel } from "@toonflow/nodes-scaffold/nodeAi";
import type { StoryAsset, StoryProductionConfig, StoryShot } from "../localStory";
import { recommendTrialShot } from "../storyProduction";
import {
  QUICK_DIRECTOR_COMMANDS,
  analyzeStoryDirection,
  buildLocalEndingTemplates,
  buildLocalOpeningTemplates,
  type EndingAlternative,
  type NaturalEditPlan,
  type OpeningAlternative,
} from "../storyDirector";

const visible = defineModel<boolean>({ required: true });

const props = defineProps<{
  source: string;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
  languageModels: readonly NodeAiModel[];
  onGenerateOpenings: (modelKey: string, signal: AbortSignal) => Promise<OpeningAlternative[]>;
  onGenerateEndings?: (modelKey: string, signal: AbortSignal) => Promise<EndingAlternative[]>;
  onGenerateEdit: (instruction: string, modelKey: string, signal: AbortSignal) => Promise<NaturalEditPlan>;
}>();

const emit = defineEmits<{
  applyEditPlan: [plan: NaturalEditPlan];
  applyOpening: [alternative: OpeningAlternative];
  applyEnding: [alternative: EndingAlternative];
  locateShot: [shotId: string];
  openLanguageSettings: [];
}>();

const activeTab = ref<"edit" | "opening" | "ending" | "diagnose">("edit");
const selectedModelKey = ref("");
const instruction = ref("");
const busy = ref(false);
const editError = ref("");
const openingError = ref("");
const endingError = ref("");
const editPlan = ref<NaturalEditPlan>();
const openings = ref<OpeningAlternative[]>([]);
const endings = ref<EndingAlternative[]>([]);
let abortController: AbortController | undefined;

const firstShot = computed(() => props.shots[0]);
const lastShot = computed(() => props.shots.at(-1));
const diagnostics = computed(() => analyzeStoryDirection(props.shots, props.assets, props.production));
const trialRecommendation = computed(() => recommendTrialShot(props.shots, props.assets));
const selectedEditCount = computed(() => editPlan.value?.changes.filter(c => c.selected).length ?? 0);

watch(
  () => [visible.value, props.languageModels.length],
  ([open]) => {
    if (!open) {
      abortController?.abort();
      busy.value = false;
      return;
    }
    if (!selectedModelKey.value && props.languageModels[0]) {
      selectedModelKey.value = getNodeModelKey(props.languageModels[0]);
    }
  },
  { immediate: true },
);

async function runNaturalEdit() {
  if (!instruction.value.trim() || busy.value) return;
  editError.value = "";
  busy.value = true;
  abortController?.abort();
  abortController = new AbortController();
  try {
    editPlan.value = await props.onGenerateEdit(instruction.value.trim(), selectedModelKey.value, abortController.signal);
  } catch (error) {
    if (!abortController.signal.aborted) {
      editError.value = error instanceof Error ? error.message : "生成局部修改失败";
    }
  } finally {
    busy.value = false;
  }
}

function confirmNaturalEdit() {
  if (!editPlan.value || !selectedEditCount.value) return;
  emit("applyEditPlan", editPlan.value);
  editPlan.value = undefined;
  instruction.value = "";
  visible.value = false;
}

async function runOpeningAlternatives() {
  if (!firstShot.value || busy.value) return;
  openingError.value = "";
  busy.value = true;
  abortController?.abort();
  abortController = new AbortController();
  try {
    openings.value = await props.onGenerateOpenings(selectedModelKey.value, abortController.signal);
  } catch (error) {
    if (!abortController.signal.aborted) {
      openingError.value = error instanceof Error ? error.message : "生成开头方案失败";
    }
  } finally {
    busy.value = false;
  }
}

function loadLocalTemplates() {
  if (!firstShot.value) return;
  openingError.value = "";
  openings.value = buildLocalOpeningTemplates(firstShot.value, props.assets);
  ElMessage.success("已生成 2 版离线开头模板，采用后可继续自由微调");
}

function applyOpening(alt: OpeningAlternative) {
  emit("applyOpening", alt);
  visible.value = false;
}

async function runEndingAlternatives() {
  if (!lastShot.value || !props.onGenerateEndings || busy.value) return;
  endingError.value = "";
  busy.value = true;
  abortController?.abort();
  abortController = new AbortController();
  try {
    endings.value = await props.onGenerateEndings(selectedModelKey.value, abortController.signal);
  } catch (error) {
    if (!abortController.signal.aborted) {
      endingError.value = error instanceof Error ? error.message : "生成三流派结尾失败";
    }
  } finally {
    busy.value = false;
  }
}

function loadLocalEndingTemplates() {
  if (!lastShot.value) return;
  endingError.value = "";
  endings.value = buildLocalEndingTemplates(lastShot.value, props.assets);
  ElMessage.success("已生成 3 版离线流派结尾模板，采用后可继续自由微调");
}

function applyEnding(alt: EndingAlternative) {
  emit("applyEnding", alt);
  visible.value = false;
}

function jumpToShot(shotId: string) {
  visible.value = false;
  emit("locateShot", shotId);
}

function fillQuickEdit(command: string) {
  instruction.value = command;
  activeTab.value = "edit";
}
</script>

<style scoped lang="scss">
.directorDrawer {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dirTabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  background: var(--el-fill-color-light);

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 0;
    border-radius: 8px;
    padding: 8px 10px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;

    &.active {
      background: var(--el-bg-color-overlay);
      color: var(--el-text-color-primary);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
    }
  }

  .tabCount {
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 11px;
    background: color-mix(in srgb, var(--el-color-warning) 20%, transparent);
    color: var(--el-color-warning-dark-2, #b88230);
  }
}

.modelRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid var(--el-border-color-lighter);
  font-size: 13px;

  select {
    flex: 1;
    max-width: 340px;
    border: 1px solid var(--el-border-color);
    border-radius: 7px;
    padding: 4px 8px;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font: inherit;
  }

  .noModelRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    gap: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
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

.panelSection {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.panelLead {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--el-text-color-secondary);
}

.quickChips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quickChip {
  border: 1px solid var(--el-border-color);
  border-radius: 99px;
  padding: 5px 11px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  &:hover:not(:disabled) {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
  }
}

.actionRow {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.errBanner {
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 13px;
  background: color-mix(in srgb, var(--el-color-danger) 10%, transparent);
  color: var(--el-color-danger);
}

.diffPlan {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.planHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;

  .safeTag {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--el-color-success) 14%, transparent);
    color: var(--el-color-success);
  }
}

.changeCard {
  border: 1px solid var(--el-border-color-light);
  border-radius: 11px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.changeHeader {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;
  cursor: pointer;

  .shotNum { font-weight: 700; }
  .reason { color: var(--el-text-color-regular); }
  .adoptedWarn {
    margin-left: auto;
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--el-color-warning) 16%, transparent);
    color: var(--el-color-warning-dark-2, #b88230);
  }
}

.diffGrid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  @media (max-width: 560px) { grid-template-columns: 1fr; }
}

.diffSide {
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  p { margin: 4px 0; }
  small { display: block; color: var(--el-text-color-secondary); }
  &.before { background: var(--el-fill-color-light); }
  &.after { background: color-mix(in srgb, var(--el-color-success) 8%, transparent); border: 1px solid color-mix(in srgb, var(--el-color-success) 25%, transparent); }
}

.sideTag {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.applyRow {
  display: flex;
  justify-content: flex-end;
}

.currentOpeningCard {
  border: 1px dashed var(--el-border-color);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  font-size: 13px;
  line-height: 1.6;
  p { margin: 4px 0; }
  .cardTagRow { display: flex; justify-content: space-between; align-items: center; }
}

.openingList {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.openingCard {
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;

  .openingHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    strong { font-size: 14px; }
  }
  .hookBadge {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
    color: var(--el-color-primary);
  }
  .scoreBadge {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--el-color-success) 14%, transparent);
    color: var(--el-color-success);
    font-weight: 600;
  }
  .openingVisual { margin: 0; font-size: 13px; line-height: 1.65; }
  .openingMeta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
  .whyLine {
    margin: 0;
    font-size: 12px;
    color: var(--el-color-success);
  }
  .openingFooter {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    small { color: var(--el-text-color-secondary); font-size: 11px; }
  }
}

.trialTipBox {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--el-color-primary) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 22%, transparent);
  strong { font-size: 13px; }
  p { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-regular); line-height: 1.5; }
}

.allGoodBox {
  padding: 18px;
  text-align: center;
  border-radius: 11px;
  background: color-mix(in srgb, var(--el-color-success) 8%, transparent);
  strong { font-size: 14px; color: var(--el-color-success); }
  p { margin: 6px 0 0; font-size: 13px; color: var(--el-text-color-regular); }
}

.diagList {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.diagCard {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);

  &.warning {
    border-left: 3px solid var(--el-color-warning);
  }
  &.tip {
    border-left: 3px solid var(--el-color-primary);
  }

  .diagBody {
    flex: 1;
    min-width: 0;
    strong { display: block; font-size: 13px; }
    p { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.55; }
  }

  .diagBtns {
    display: flex;
    flex-direction: column;
    gap: 5px;
    flex-shrink: 0;
  }
}

.miniBtn {
  border: 1px solid var(--el-border-color);
  border-radius: 7px;
  padding: 4px 9px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;

  &.primary {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
  }
}
</style>
