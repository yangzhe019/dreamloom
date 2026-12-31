<template>
  <div class="modelLoginGuide">
    <span>{{ guideMessage }}</span>
    <el-button type="primary" size="small" @click.stop="openConfig">{{ buttonText }}</el-button>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from "vue";
import type { ModelKind } from "@toonflow/nodes-scaffold/nodeAi";

const props = withDefaults(defineProps<{ modelType?: ModelKind }>(), { modelType: "text" });
const emit = defineEmits<{ login: [] }>();
const openSettingsPanel = inject<(id: string) => void>("openSettingsPanel");

const isMedia = computed(() => props.modelType !== "text");
const guideMessage = computed(() => isMedia.value
  ? "用自己的 API Key 调用视频、图片或配音模型，费用由服务商收取。"
  : "AI 编剧需要文本模型。请使用你在服务商处创建的 API Key。");
const buttonText = computed(() => isMedia.value ? "绑定模型 Key" : "设置文本模型");

function openConfig() {
  emit("login");
  openSettingsPanel?.(isMedia.value ? "mediaModel" : "languageModel");
}
</script>

<style lang="scss" scoped>
.modelLoginGuide {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 16px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
  white-space: normal;
}
</style>
