<template>
  <section class="storyComposer" aria-label="故事创作">
    <header class="storyHeader">
      <div class="headerText">
        <h1>今天，想拍个什么故事？</h1>
        <p>{{ subtitle || "写下一句话，先免费预演。也可以导入自己的视频，直接剪成短片。" }}</p>
      </div>
      <svg viewBox="0 0 380 136" class="nightFlight" aria-hidden="true">
        <circle cx="260" cy="104" r="88" fill="#f8dfa5" opacity=".12"/>
        <circle cx="260" cy="104" r="65" fill="#ffe1a0"/>
        <path d="M0 136Q96 68 194 106T380 65V136" fill="#6fa9a5"/>
        <path d="M22 136Q130 90 242 119Q306 78 380 93V136" fill="#377677"/>
        <path d="M105 136Q274 123 380 108V136" fill="#185058"/>
        <path d="M2 112C56 34 155 100 146 66S74 73 140 86Q173 93 213 54" fill="none" stroke="#fff4d9" stroke-width="1.5" stroke-dasharray="5 6"/>
        <path d="M184 43 255 12 212 61 210 48Z" fill="#fffcf7"/>
        <path d="m210 48 45-36-36 40-7 9Z" fill="#a2c4be"/>
        <path d="M219 52 255 12 242 68Z" fill="#fffcf7"/>
        <path d="m78 22 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm246 8 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#ffe8ad"/>
      </svg>
    </header>
    <div class="paper">
      <textarea ref="editor" v-model="source" aria-label="我的故事" placeholder="写下你的故事，或把剧本粘贴到这里…" :disabled="disabled || importing"
        @keydown.ctrl.enter.prevent="start()" @keydown.meta.enter.prevent="start()" />
      <div v-if="summary" class="importSummary" role="status">
        <strong>按原稿导入</strong>
        <span>{{ summary }}</span>
      </div>
      <!-- 零门槛 3 项一步定调：默认智能选画风，新手不用懂分镜与参数 -->
      <div class="quickSetup" aria-label="快捷创作设置">
        <div class="setupGroup">
          <span class="groupLabel">画风</span>
          <button
            v-for="item in styleChoices"
            :key="item.id"
            type="button"
            class="chipBtn"
            :class="{ active: chosenStyle === item.id }"
            :disabled="disabled || importing"
            @click="chosenStyle = item.id"
          >{{ item.label }}</button>
        </div>
        <div class="setupGroup">
          <span class="groupLabel">画幅</span>
          <button
            v-for="item in ratioChoices"
            :key="item.value"
            type="button"
            class="chipBtn"
            :class="{ active: chosenRatio === item.value }"
            :disabled="disabled || importing"
            @click="chosenRatio = item.value"
          >{{ item.label }}</button>
        </div>
        <div v-if="!summary" class="setupGroup">
          <span class="groupLabel">时长</span>
          <button
            v-for="item in durationChoices"
            :key="item.value"
            type="button"
            class="chipBtn"
            :class="{ active: chosenDuration === item.value }"
            :disabled="disabled || importing"
            @click="chosenDuration = item.value"
          >{{ !item.value && recommendedDurationLabel ? recommendedDurationLabel : item.label }}</button>
        </div>
      </div>
      <div v-if="!summary && (chosenDuration || inferredSeconds || 0) >= 60" class="durationTip">
        <template v-if="smartDuration && smartDuration.seconds <= 25">
          这句话更适合拍成 {{ smartDuration.seconds }} 秒紧凑短片（60 秒容易拖长重复）；也可以继续按 60 秒展开，先试拍 1 段满意后再继续。
        </template>
        <template v-else>
          60 秒短片可能需要拍摄多段画面。第一次可以先拍一段，满意后再继续。
        </template>
      </div>
      <div class="actions">
        <input ref="filePicker" hidden type="file" accept=".txt,.md,.markdown" @change="importStory" />
        <button type="button" :disabled="disabled || importing" title="导入 TXT 或 Markdown" @click="filePicker?.click()"><icon-file-import :size="17" />导入文本</button>
        <button type="button" @click="exampleVisible = true"><icon-book :size="17" />看示例</button>
        <button v-if="!source.trim()" type="button" :disabled="disabled || importing" @click="source = duckStory">小黄鸭回家了 · 30 秒</button>
        <button v-if="canExpand" type="button" class="localStart" :disabled="disabled || importing" @click="start()">免费起稿</button>
        <button type="button" class="start" :disabled="!source.trim() || disabled || importing" @click="start(canExpand)">
          {{ loading ? '正在准备方案' : canExpand ? 'AI 帮我创作' : '帮我创作' }}<icon-arrow-right :size="18" />
        </button>
      </div>
    </div>
    <div class="storyFooter">
      <span><icon-device-floppy :size="15" />{{ cloudStorage ? "保存到已配置的云端工作区" : "本地保存" }} · {{ canExpand ? "本地起稿无需 Key，AI 扩写使用你的编剧模型额度" : "起稿、预演和导出无需 Key" }}</span>
      <span>
        <button v-if="secondary" type="button" :disabled="disabled || importing" @click="emit('secondary')">{{ secondary }}</button>
        <button type="button" :disabled="disabled || importing" @click="emit('configure')">{{ hasMedia ? "管理模型 Key" : "绑定模型 Key" }}<icon-chevron-right :size="15" /></button>
      </span>
    </div>
    <div v-if="error" class="saveError" role="alert">
      {{ error }}
      <el-button link type="primary" @click="chooseParent">换个目录保存</el-button>
      <workspacePicker ref="parentPicker" hideTrigger />
    </div>
    <el-dialog v-model="exampleVisible" title="示例 · 回信" width="min(480px, 92vw)" appendToBody>
      <p v-for="(line, index) in example" :key="index" class="sampleLine"><b>0{{ index + 1 }}</b>{{ line }}</p>
      <template #footer>
        <el-button @click="exampleVisible = false">回到我的故事</el-button>
        <el-button v-if="!source.trim()" type="primary" @click="source = example.join('\n'); exampleVisible = false">用示例练习</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import { hasShotContent, hasShotMarkers, isPlainStoryIdea, parseStoryIdea, parseStoryInput, recommendStoryDuration, seconds, type StoryProductionConfig, type StoryStartOptions } from "@/pages/workspace/localStory";
import { ElMessage } from "element-plus";
import { IconArrowRight, IconBook, IconChevronRight, IconDeviceFloppy, IconFileImport } from "@tabler/icons-vue";
import { cloudStorage } from "@/stores/multiTenant";
import workspacePicker from "@/pages/home/workspacePicker.vue";

const props = defineProps<{ disabled: boolean; loading: boolean; error: string; subtitle?: string; secondary?: string }>();
const emit = defineEmits<{ start: [options?: StoryStartOptions]; secondary: []; configure: [] }>();
const source = defineModel<string>({ required: true });

const hasWriter = ref(false);
const hasMedia = ref(false);
const writer = useNodeAi({ onModelsChanged: checkWriter });
async function checkWriter() {
  const [text, media] = await Promise.all([writer.getModels().catch(() => []), writer.getMediaModels().catch(() => [])]);
  hasWriter.value = text.length > 0;
  hasMedia.value = media.some(model => model.type === "video");
}
onMounted(checkWriter);
const canExpand = computed(() => {
  if (!hasWriter.value || !source.value.trim() || hasShotMarkers(source.value)) return false;
  const parsed = parseStoryInput(source.value);
  return parsed.shots.length <= 2 && isPlainStoryIdea(source.value, parsed);
});

const styleChoices = [
  { id: "auto", label: "智能推荐" },
  { id: "pixar_3d", label: "治愈 3D" },
  { id: "cinematic_warm", label: "电影写实" },
  { id: "anime_2d", label: "精致国漫" },
  { id: "retro_film", label: "复古胶片" },
] as const;
const ratioChoices: readonly { value: StoryProductionConfig["ratio"]; label: string }[] = [
  { value: "9:16", label: "竖屏" },
  { value: "16:9", label: "横屏" },
];
const durationChoices = [
  { value: 0, label: "智能" },
  { value: 15, label: "15秒" },
  { value: 30, label: "30秒" },
  { value: 60, label: "60秒" },
] as const;

const chosenStyle = ref<string>("auto");
const chosenRatio = ref<StoryProductionConfig["ratio"]>("9:16");
const chosenDuration = ref<number>(0);
const inferredSeconds = computed(() => parseStoryIdea(source.value).targetSeconds);
const smartDuration = computed(() => source.value.trim() && !hasShotMarkers(source.value) ? recommendStoryDuration(source.value) : undefined);
const recommendedDurationLabel = computed(() => {
  if (inferredSeconds.value) return `智能 · ${inferredSeconds.value}秒`;
  if (smartDuration.value) return `智能 · 推荐${smartDuration.value.seconds}秒`;
  return "";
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
const filePicker = ref<HTMLInputElement>();
const parentPicker = ref<InstanceType<typeof workspacePicker>>();
const importing = ref(false);
const requestedExpansion = ref(false);
function buildStartOptions(parent?: string): StoryStartOptions {
  return {
    parent,
    autoExpand: requestedExpansion.value && canExpand.value,
    styleId: chosenStyle.value,
    ratio: chosenRatio.value,
    targetSeconds: chosenDuration.value > 0 ? chosenDuration.value : undefined,
  };
}

function start(expand = false) {
  if (props.disabled || importing.value || !source.value.trim()) return;
  // 只有明确点选 AI 扩写才会调用编剧，快捷键和普通起稿都可离线完成。
  requestedExpansion.value = expand;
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
  margin-bottom: 38px;
  color: var(--el-text-color-primary);
  button {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    font: inherit; font-size: 14px; cursor: pointer; border: 0; border-radius: 9px;
    padding: 9px 12px; color: var(--el-text-color-regular); background: transparent;
    &:hover:not(:disabled) { background: var(--el-fill-color); color: var(--el-text-color-primary); }
    &:disabled { cursor: default; opacity: .65; }
  }
  .storyHeader {
    position: relative; background: linear-gradient(105deg, #14363e, #286061 80%, #43837e);
    padding: 34px clamp(20px, 3.5vw, 42px) 49px; color: #fffdf6;
    border-radius: 20px 20px 0 0; overflow: hidden;
    .headerText {
      position: relative; z-index: 1;
      h1 { font-size: clamp(23px, 2.5vw, 32px); line-height: 1.4; font-weight: 600; margin: 0; }
      p { font-size: 14px; color: #d2e8e4; margin: 10px 0 0; line-height: 1.6; }
    }
    .nightFlight { position: absolute; right: 0; bottom: 17px; width: min(46%, 380px); }
  }
  .paper {
    position: relative; margin-top: -19px; padding: 18px 22px 15px;
    background: var(--el-bg-color-overlay); border-radius: 20px;
    border: 1px solid var(--el-border-color-light); box-shadow: 0 8px 26px #0826250b;
    &:focus-within { border-color: #4d9990; }
    textarea {
      display: block; box-sizing: border-box; width: 100%; padding: 2px 3px; min-height: 110px; max-height: 38vh;
      color: inherit; font: inherit; font-size: 16px; line-height: 1.8; resize: vertical;
      border: 0; background: transparent; outline: 0;
      &::placeholder { color: var(--el-text-color-secondary); }
    }
    .importSummary {
      display: flex; gap: 6px 12px; flex-wrap: wrap; align-items: center; padding: 10px 12px; margin: 8px 0;
      border-radius: 9px; background: var(--el-fill-color-light); font-size: 13px; line-height: 1.55;
      strong { color: var(--el-color-success); }
    }
    .quickSetup {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px;
      margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--el-border-color-extra-light);
      .setupGroup {
        display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px;
        .groupLabel { font-size: 12px; color: var(--el-text-color-secondary); margin-right: 2px; }
        .chipBtn {
          padding: 4px 10px; font-size: 12px; border-radius: 99px;
          border: 1px solid var(--el-border-color-light); background: var(--el-bg-color);
          color: var(--el-text-color-regular);
          &:hover:not(:disabled) { border-color: #419a8d; }
          &.active {
            border-color: #14695e; background: #14695e;
            color: #fff; font-weight: 600;
          }
        }
      }
    }
    .durationTip {
      margin-top: 8px;
      padding: 6px 10px;
      border-radius: 8px;
      font-size: 12px;
      color: var(--el-color-warning-dark-2, #b45309);
      background: color-mix(in srgb, var(--el-color-warning) 10%, transparent);
    }
    .actions {
      display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-top: 12px;
      .localStart, .start { margin-left: auto; }
      .localStart + .start { margin-left: 4px; }
      .start {
        background: #14695e; color: white; padding: 12px 22px;
        font-weight: 600; gap: 12px; border-radius: 12px;
        &:hover:not(:disabled) { background: #0a554d; }
      }
    }
  }
  .storyFooter {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px; margin: 6px 4px;
    > span, button { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--el-text-color-regular); }
  }
  .saveError { color: var(--el-color-danger); font-size: 14px; }
  @media (max-width: 760px) {
    .storyHeader .nightFlight { right: -9%; opacity: .36; }
    .paper {
      padding: 12px;
      .actions button { padding: 8px 5px; font-size: 13px; }
      .actions .start { padding: 10px; gap: 4px; }
    }
  }
}
.sampleLine { display: flex; gap: 16px; line-height: 1.8; b { color: #48998a; } }
</style>
