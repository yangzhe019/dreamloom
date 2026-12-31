<template>
  <section class="nodeMarkdownEditor">
    <div class="editorToolbar" role="toolbar" aria-label="Markdown 编辑工具">
      <div class="toolbarGroup">
        <el-button class="toolButton" :class="{ active: editor?.isActive('heading') }" text :disabled="locked || sourceMode || !ready" title="标题" aria-label="标题" :aria-pressed="!!editor?.isActive('heading')" @mousedown.prevent @click="run('heading')"><icon-heading :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('bold') }" text :disabled="locked || sourceMode || !ready" title="加粗" aria-label="加粗" :aria-pressed="!!editor?.isActive('bold')" @mousedown.prevent @click="run('bold')"><icon-bold :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('italic') }" text :disabled="locked || sourceMode || !ready" title="斜体" aria-label="斜体" :aria-pressed="!!editor?.isActive('italic')" @mousedown.prevent @click="run('italic')"><icon-italic :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('bulletList') }" text :disabled="locked || sourceMode || !ready" title="列表" aria-label="列表" :aria-pressed="!!editor?.isActive('bulletList')" @mousedown.prevent @click="run('list')"><icon-list :size="17" /></el-button>
      </div>
      <div class="toolbarGroup">
        <el-button class="toolButton" text :disabled="locked || sourceMode || !editor?.can().undo()" title="撤销" aria-label="撤销" @mousedown.prevent @click="run('undo')"><icon-arrow-back-up :size="17" /></el-button>
        <el-button class="toolButton" text :disabled="locked || sourceMode || !editor?.can().redo()" title="重做" aria-label="重做" @mousedown.prevent @click="run('redo')"><icon-arrow-forward-up :size="17" /></el-button>
      </div>
      <span class="toolbarSpacer" />
      <el-button v-if="!modelValue.trim()" text size="small" :disabled="locked" @click="insertStoryboard">新建分镜表</el-button>
      <el-button text size="small" :aria-pressed="reviewing" :type="reviewing ? 'primary' : 'default'" @click="reviewing = !reviewing">分镜检查</el-button>
      <div class="toolbarGroup">
        <el-button class="toolButton" text title="复制正文" aria-label="复制正文" @click="copyText"><icon-copy :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: sourceMode }" text :title="sourceMode ? '富文本' : '原文'" :aria-label="sourceMode ? '切换到富文本' : '切换到原文'" :aria-pressed="sourceMode" @click="sourceMode = !sourceMode"><component :is="sourceMode ? IconFileText : IconFileCode" :size="17" /></el-button>
      </div>
    </div>
    <section v-if="review" class="storyboardReview" aria-label="分镜检查结果">
      <template v-if="review.sections || review.errors.length">
        <div class="summary">
          <strong>{{ review.sections }} 段 · {{ review.shots }} 镜 · {{ review.seconds }} 秒</strong>
          <span v-if="review.errors.length" class="blocking">{{ review.errors.length }} 项待修正</span>
          <span v-else>{{ review.warnings.length ? '请复核提示' : '镜号与时长检查通过' }}</span>
          <el-button size="small" :disabled="!review.subtitles || disabled" @click="downloadSubtitles">导出 SRT 草稿</el-button>
        </div>
        <ul v-if="review.errors.length || review.warnings.length" aria-live="polite">
          <li v-for="(issue, i) in review.errors" :key="'error' + i" class="blocking">{{ issue }}</li>
          <li v-for="(issue, i) in review.warnings" :key="'warn' + i">{{ issue }}</li>
        </ul>
        <small v-if="!review.errors.length && !review.subtitles">填写台词后可导出字幕。空镜只累计时间。</small>
        <small v-else>按镜头顺序累计时间，空对白留白。字幕还需按实际音轨校准。</small>
      </template>
      <span v-else>请使用分集流程的七列表（序号、画面描述、时长、景别、运镜、台词、音效）。每段一张表，镜号全篇连续。</span>
    </section>
    <p v-if="error" class="editorError" role="alert">{{ error }}</p>
    <textarea v-if="sourceMode" class="sourceEditor" :value="modelValue" :readonly="readonly" :disabled="disabled" :aria-label="ariaLabel || '编辑 Markdown 原文'" spellcheck="false" @input="updateSource" />
    <editor-content v-if="editor && !sourceMode" :editor="editor" class="richHost" />
    <p class="editorHint">富文本会规范化 Markdown；保留原始 HTML 写法请使用原文。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { Editor, EditorContent } from "@tiptap/vue-3";
import { ElButton } from "element-plus";
import { IconHeading, IconBold, IconItalic, IconList, IconArrowBackUp, IconArrowForwardUp, IconCopy, IconFileCode, IconFileText } from "@tabler/icons-vue";
import { reviewStoryboard, storyboardTemplate } from "./storyboardReview";
import type { MarkdownProps } from "./markdownContent";
import markdownExtensions, { parseMarkdownContent, serializeMarkdown } from "./markdownExtensions";

const props = withDefaults(defineProps<MarkdownProps>(), { active: true });
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const sourceMode = ref(false);
const editor = shallowRef<Editor>();
const ready = computed(() => !!editor.value);
const error = ref("");
const locked = computed(() => !!(props.disabled || props.readonly));
let lastMarkdown = "";
const reviewing = ref(false);
const review = computed(() => props.active && reviewing.value ? reviewStoryboard(props.modelValue) : undefined);

function insertStoryboard() {
  if (locked.value || props.modelValue.trim()) return;
  emit("update:modelValue", storyboardTemplate);
  reviewing.value = true;
}

function downloadSubtitles() {
  const content = review.value?.subtitles;
  if (!content || props.disabled) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "application/x-subrip;charset=utf-8" }));
  link.download = "分镜字幕草稿.srt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function destroyEditor() {
  editor.value?.destroy();
  editor.value = undefined;
}
function rebuild() {
  destroyEditor();
  if (!props.active || sourceMode.value) return;
  error.value = "";
  try {
    lastMarkdown = props.modelValue;
    editor.value = new Editor({
      extensions: markdownExtensions({ files: props.files, resource: { path: props.path || "" } }),
      content: parseMarkdownContent(props.modelValue),
      editable: !locked.value,
      editorProps: {
        attributes: { class: "textNodeMarkdown", "aria-label": props.ariaLabel || "编辑文本内容", role: "textbox", "aria-multiline": "true" },
        transformPastedHTML: parseMarkdownContent,
        handlePaste(_view, event) {
          const current = editor.value;
          const clipboard = event.clipboardData;
          if (!current || locked.value || current.isActive("codeBlock") || clipboard?.getData("text/html")) return false;
          const text = clipboard?.getData("text/markdown") || clipboard?.getData("text/plain");
          return !!text && current.commands.insertContent(parseMarkdownContent(text));
        },
      },
      onUpdate({ editor: current }) {
        if (!props.active || sourceMode.value) return;
        lastMarkdown = serializeMarkdown(current);
        // 同步更新节点输出，关闭弹窗或保存画布时不等待防抖回调。
        emit("update:modelValue", lastMarkdown);
      },
    });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "编辑器加载失败，可切换原文继续编辑";
  }
}

watch([() => props.active, sourceMode, () => props.files, () => props.path], rebuild, { immediate: true, flush: "post" });
watch(() => props.modelValue, value => {
  if (!editor.value || !props.active || value === lastMarkdown) return;
  try {
    editor.value.commands.setContent(parseMarkdownContent(value), { emitUpdate: false });
    lastMarkdown = value;
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "正文更新失败"; }
});
watch(locked, value => editor.value?.setEditable(!value, false));
onBeforeUnmount(destroyEditor);

function run(action: "heading" | "bold" | "italic" | "list" | "undo" | "redo") {
  if (!editor.value || locked.value || !props.active) return;
  const chain = editor.value.chain().focus();
  if (action === "heading") chain.toggleHeading({ level: 2 }).run();
  else if (action === "bold") chain.toggleBold().run();
  else if (action === "italic") chain.toggleItalic().run();
  else if (action === "list") chain.toggleBulletList().run();
  else if (action === "undo") chain.undo().run();
  else chain.redo().run();
}
function updateSource(event: Event) {
  if (!locked.value && props.active) emit("update:modelValue", (event.target as HTMLTextAreaElement).value);
}
async function copyText() {
  try {
    if (props.writeClipboardText) await props.writeClipboardText(props.modelValue);
    else await navigator.clipboard.writeText(props.modelValue);
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "复制失败，请在原文中选择并复制"; }
}
</script>

<style scoped lang="scss">
.nodeMarkdownEditor {
  display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden;
  .editorToolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 0 8px; flex-shrink: 0;
    .toolbarGroup { display: flex; align-items: center; gap: 2px;
      + .toolbarGroup { margin-left: 4px; padding-left: 8px; border-left: 1px solid var(--el-border-color-lighter); }
      .toolButton { width: 30px; height: 30px; margin-left: 0; padding: 0; border-radius: 6px;
        &.active { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
      }
    }
    .toolbarSpacer { flex: 1; }
  }
  .storyboardReview {
    flex: none; max-height: 34%; overflow: auto; padding: 9px 12px; margin-bottom: 8px;
    border-radius: 8px; background: var(--el-fill-color-light); color: var(--el-text-color-regular);
    font-size: 13px; line-height: 1.6;
    .summary { display: flex; align-items: center; gap: 6px 12px; flex-wrap: wrap;
      strong { color: var(--el-text-color-primary); }
      button { margin-left: auto; }
    }
    .blocking { color: var(--el-color-danger); }
    ul { margin: 4px 0; padding-left: 18px; }
    small { color: var(--el-text-color-secondary); }
  }
  .editorError { flex-shrink: 0; margin: 0 0 6px; color: var(--el-color-danger); }
  .sourceEditor { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; resize: none; padding: 12px; border: 1px solid var(--el-border-color); color: var(--el-text-color-primary); background: var(--el-bg-color); font: 14px/1.8 Consolas, monospace; }
  .richHost { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--el-border-color); overscroll-behavior: contain;
    :deep(.ProseMirror) { min-height: 180px; padding: 12px 16px; outline: none; white-space: pre-wrap; word-break: break-word; }
    :deep(.ProseMirror-selectednode) { outline: 2px solid var(--el-color-primary); }
  }
  .editorHint { flex-shrink: 0; margin: 6px 0 0; color: var(--el-text-color-secondary); font-size: 11px; }
}
</style>
