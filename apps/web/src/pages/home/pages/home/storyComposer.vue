<template>
  <section class="storyComposer" aria-label="故事创作">
    <header class="storyHeader">
      <h1>想拍什么故事？</h1>
      <p>{{ subtitle || "写下一句话，先在本机预演。" }}</p>
    </header>
    <div class="paper">
      <textarea ref="editor" v-model="source" aria-label="我的故事" placeholder="例如，一只小狐狸想把湖里的月亮捞回家……"
        :disabled="disabled || importing" @keydown.ctrl.enter.prevent="start" @keydown.meta.enter.prevent="start" />
      <div v-if="summary" class="note" role="status">按原稿导入 · {{ summary }}</div>
      <div v-else-if="(chosenDuration || inferredSeconds || 0) >= 60" class="note">
        {{ smartDuration && smartDuration.seconds <= 25 ? `这段故事用 ${smartDuration.seconds} 秒就能讲完，长片可先试拍一段。` : "长片可先试拍一段，满意后再继续。" }}
      </div>
      <div class="actions">
        <div class="choices">
          <label>
            {{ styleChoices.find(item => item.id === chosenStyle)?.label }}<icon-chevron-down :size="14" />
            <select v-model="chosenStyle" aria-label="画风" :disabled="disabled || importing">
              <option v-for="item in styleChoices" :key="item.id" :value="item.id">{{ item.label }}</option>
            </select>
          </label>
          <label>
            {{ ratioChoices.find(item => item.value === chosenRatio)?.label }}<icon-chevron-down :size="14" />
            <select v-model="chosenRatio" aria-label="画幅" :disabled="disabled || importing">
              <option v-for="item in ratioChoices" :key="item.value" :value="item.value">{{ item.label }} {{ item.value }}</option>
            </select>
          </label>
          <label v-if="!summary">
            {{ chosenDuration ? chosenDuration + ' 秒' : recommendedDurationLabel }}<icon-chevron-down :size="14" />
            <select v-model="chosenDuration" aria-label="时长" :disabled="disabled || importing">
              <option v-for="item in durationChoices" :key="item" :value="item">{{ item ? item + ' 秒' : recommendedDurationLabel }}</option>
            </select>
          </label>
        </div>
        <button type="button" class="start" :disabled="!source.trim() || disabled || importing" @click="start">
          {{ loading ? "正在起稿" : "创建草稿" }}<icon-arrow-right :size="17" />
        </button>
      </div>
    </div>
    <footer class="storyFooter">
      <input ref="filePicker" hidden type="file" accept=".txt,.md,.markdown" @change="importStory" />
      <button type="button" :disabled="disabled || importing" title="导入 TXT 或 Markdown" @click="filePicker?.click()"><icon-file-import :size="16" />导入文本</button>
      <button type="button" :disabled="disabled || importing" @click="exampleVisible = true"><icon-book :size="16" />看示例</button>
      <button v-if="secondary" type="button" :disabled="disabled || importing" @click="emit('secondary')">{{ secondary }}</button>
      <span v-if="cloudStorage">保存到云端工作区</span>
      <button type="button" class="configure" :disabled="disabled || importing" @click="emit('configure')">模型设置<icon-chevron-right :size="14" /></button>
    </footer>
    <div v-if="error" class="saveError" role="alert">
      {{ error }}
      <el-button link type="primary" @click="chooseParent">换个目录保存</el-button>
      <workspacePicker ref="parentPicker" hideTrigger />
    </div>
    <el-dialog v-model="exampleVisible" title="故事示例" width="min(490px, 92vw)" appendToBody>
      <el-radio-group v-model="duckExample" size="small">
        <el-radio-button :value="false">回信 · 短故事</el-radio-button>
        <el-radio-button :value="true">小黄鸭回家了 · 分镜稿</el-radio-button>
      </el-radio-group>
      <div class="sampleText">{{ sample }}</div>
      <template #footer>
        <el-button @click="exampleVisible = false">返回</el-button>
        <el-button v-if="!source.trim()" type="primary" @click="source = sample; exampleVisible = false">使用这个示例</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { hasShotContent, hasShotMarkers, parseStoryIdea, parseStoryInput, recommendStoryDuration, seconds, type StoryProductionConfig, type StoryStartOptions } from "@/pages/workspace/localStory";
import { STORY_STYLE_PRESETS } from "@/pages/workspace/storyStyles";
import { ElMessage } from "element-plus";
import { IconArrowRight, IconBook, IconChevronDown, IconChevronRight, IconFileImport } from "@tabler/icons-vue";
import { cloudStorage } from "@/stores/multiTenant";
import workspacePicker from "@/pages/home/workspacePicker.vue";

const props = defineProps<{ disabled: boolean; loading: boolean; error: string; subtitle?: string; secondary?: string }>();
const emit = defineEmits<{ start: [options?: StoryStartOptions]; secondary: []; configure: [] }>();
const source = defineModel<string>({ required: true });

const styleChoices = [
  { id: "auto", label: "自动画风" },
  ...STORY_STYLE_PRESETS.filter(item => item.prompt).map(item => ({ id: item.id, label: item.shortLabel })),
] as const;
const ratioChoices: readonly { value: StoryProductionConfig["ratio"]; label: string }[] = [
  { value: "9:16", label: "竖屏" },
  { value: "16:9", label: "横屏" },
];
const durationChoices = [0, 5, 10, 15, 30, 60];

const chosenStyle = ref<string>("auto");
const chosenRatio = ref<StoryProductionConfig["ratio"]>("9:16");
const chosenDuration = ref<number>(0);
const inferredSeconds = computed(() => parseStoryIdea(source.value).targetSeconds);
const smartDuration = computed(() => source.value.trim() && !hasShotMarkers(source.value) ? recommendStoryDuration(source.value) : undefined);
const recommendedDurationLabel = computed(() => {
  const duration = inferredSeconds.value || smartDuration.value?.seconds;
  return duration ? `自动 · ${duration} 秒` : "自动时长";
});
const summary = computed(() => {
  if (!hasShotMarkers(source.value)) return "";
  const { shots, assets } = parseStoryInput(source.value);
  const total = seconds(shots.reduce((n, shot) => n + shot.durationSeconds, 0));
  const lines = shots.reduce((n, shot) => n + (shot.dialogue ? shot.dialogue.split("\n").length : 0), 0);
  const empty = shots.filter(shot => !hasShotContent(shot)).length;
  return [shots.length + " 镜", total + " 秒", lines && lines + " 行台词", assets.length && assets.length + " 项素材待确认", empty && empty + " 镜待补画面"].filter(Boolean).join(" · ");
});
const editor = ref<HTMLTextAreaElement>();
defineExpose({ focus: () => editor.value?.focus({ preventScroll: true }) });
const example = [
  "空城里，小机器人踮起脚，把蓝信封推进门上的铜信口。",
  "一架蓝纸飞机从信口滑出，恰好卡在它的邮包肩带上。",
  "它把纸飞机放进胸前的小格子，里面已经排满了旧纸飞机。",
];
const duckStory = `片名：小黄鸭回家了

### 分镜 01 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：暮蓝的河湾，一滴雨在水面砸碎一盏金色的倒影。系着红围巾的小黄鸭从左侧探出橘色小嘴，啄了个空。
景别：特写
运镜：贴水固定，焦点从涟漪移向鸭嘴
音效：雨滴落水，清脆一声哒

### 分镜 02 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：系红围巾的小黄鸭面向右侧，奋力追着金色倒影逆流划水。岸边一根弯芦苇却一直停在它鼻尖旁。
景别：中景
运镜：侧面固定，让水流从右往左掠过
音效：急促的扑水声

### 分镜 03 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：弯芦苇旁，系红围巾的小黄鸭被水推得向左直退，一屁股坐进一片打转的圆荷叶里。橘色小嘴愣愣张开。
景别：近景
运镜：轻轻向左跟拍，落座时停住
音效：噗的一声，水声短暂停顿

### 分镜 04 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：圆荷叶打了半圈，系红围巾的小黄鸭抬头看向右岸。顺着它的视线，芦苇间露出一扇亮着暖黄灯光的圆窗。
景别：过肩中景
运镜：从鸭背缓缓上摇至圆窗
音效：右岸传来两声轻柔的鸭叫

### 分镜 05 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：圆荷叶贴近右岸的缓流，系红围巾的小黄鸭用橘色脚蹼一蹬，滑向圆窗下的木台阶。围巾尾巴向左飘。
景别：全景
运镜：侧面平稳向右跟拍，台阶留在画面右侧
音效：划水声渐缓，荷叶轻碰木阶

### 分镜 06 时长 5 秒
关联资产：小黄鸭、红围巾、河湾
画面：圆窗下的木阶边，系红围巾的小黄鸭钻进白鸭妈妈的翅膀。一滴雨从翅尖落下，它又探出橘色小嘴，稳稳接住。
景别：近景
运镜：缓推至鸭嘴，接住雨滴后停一拍
音效：雨滴轻响，满足的短叫`;
const exampleVisible = ref(false);
const duckExample = ref(false);
const sample = computed(() => duckExample.value ? duckStory : example.join("\n"));
const filePicker = ref<HTMLInputElement>();
const parentPicker = ref<InstanceType<typeof workspacePicker>>();
const importing = ref(false);
function buildStartOptions(parent?: string): StoryStartOptions {
  return {
    parent,
    styleId: chosenStyle.value,
    ratio: chosenRatio.value,
    targetSeconds: chosenDuration.value > 0 ? chosenDuration.value : undefined,
  };
}

function start() {
  if (props.disabled || importing.value || !source.value.trim()) return;
  emit("start", buildStartOptions());
}

async function chooseParent() {
  const parent = await parentPicker.value?.chooseDirectory();
  if (parent && source.value.trim()) emit("start", buildStartOptions(parent));
}

async function importStory() {
  const file = filePicker.value?.files?.[0];
  if (!file || !filePicker.value) return;
  filePicker.value.value = "";
  if (!/\.(txt|md|markdown)$/i.test(file.name)) return ElMessage.warning("请选择 TXT 或 Markdown 文件");
  importing.value = true;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (!text.trim()) return ElMessage.warning("文件中没有文字");
    source.value = source.value.trim() ? `${source.value}\n\n${text}` : text;
  } catch {
    ElMessage.error("无法读取，请使用 UTF-8 文本，或直接粘贴内容");
  } finally { importing.value = false; }
}
</script>

<style scoped lang="scss">
.storyComposer {
  --accent: light-dark(#09695f, #8de0c8);
  margin: 0 auto 42px;
  container-type: inline-size;

  .storyHeader {
    padding: 0 clamp(24px, 4cqw, 44px);
    min-height: clamp(146px, 19cqw, 184px);
    display: flex;
    flex-direction: column;
    justify-content: center;
    background: #102a35 url("./moonLake.svg") right center / auto 100% no-repeat;
    border-radius: 18px 18px 0 0;
    color: #fff7e7;

    h1 { margin: 0; font: 600 clamp(26px, 3.8cqw, 38px)/1.4 "Songti SC", "STSong", "Noto Serif SC", SimSun, serif; letter-spacing: .06em; }
    p { margin: 9px 0 0; max-width: 56%; color: #d0e0df; font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
  }

  button, label {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: none;
    color: inherit;
    font: inherit;
    border: 0;
    gap: 6px;
    cursor: pointer;
    &:hover { color: var(--accent); }
    &:focus-visible, &:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
    &:disabled { opacity: .56; cursor: default; }
  }

  .paper {
    padding: 20px 24px 17px;
    border: 1px solid var(--el-border-color);
    border-top: 0;
    border-radius: 0 0 18px 18px;
    background: var(--el-bg-color-overlay);
    box-shadow: 0 8px 28px rgb(17 40 44 / 5%);

    &:focus-within { border-color: color-mix(in srgb, var(--accent) 55%, var(--el-border-color)); }
    textarea {
      display: block;
      width: 100%;
      min-height: 100px;
      max-height: 46vh;
      resize: vertical;
      field-sizing: content;
      padding: 0;
      border: 0;
      outline: none;
      background: none;
      font: inherit;
      font-size: 16px;
      line-height: 1.85;
      color: var(--el-text-color-primary);
      &::placeholder { color: var(--el-text-color-secondary); }
    }
    .note { font-size: 13px; margin: 8px 0; color: var(--el-text-color-regular); }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 12px;
      padding-top: 15px;
      border-top: 1px solid var(--el-border-color-lighter);
      .choices {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-left: -8px;
        label {
          position: relative;
          font-size: 13px;
          padding: 8px;
          border-radius: 7px;
          &:hover { background: var(--el-fill-color-light); }
          svg { color: var(--el-text-color-secondary); }
          select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
        }
      }
      .start {
        min-height: 41px;
        padding: 0 20px;
        gap: 12px;
        border-radius: 10px;
        font-size: 14px;
        font-weight: 600;
        background: var(--accent);
        color: light-dark(#fff, #0b312f);
        &:hover:enabled { filter: brightness(1.08); }
      }
    }
  }

  .storyFooter {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 20px;
    font-size: 13px;
    color: var(--el-text-color-regular);
    padding: 10px 5px 0;
    button { padding: 6px 0; }
    .configure { margin-left: auto; }
  }
  .saveError { margin-top: 10px; color: var(--el-color-danger); }

  @container (max-width: 670px) {
    .storyHeader { background-image: linear-gradient(90deg, #102a35, transparent 74%), url("./moonLake.svg"); background-size: cover, auto 100%; background-position: center, right -65px center; }
    .paper { padding: 16px; }
  }
  @container (max-width: 460px) {
    .storyHeader { padding: 18px; background-position: center, right -104px center; background-size: cover, auto 126px; min-height: 126px; }
    .paper .actions .start { width: 100%; }
    .storyFooter { gap: 4px 12px; }
  }
}
.sampleText { margin-top: 16px; max-height: 42vh; overflow: auto; font-size: 15px; line-height: 2; white-space: pre-wrap; }
</style>
