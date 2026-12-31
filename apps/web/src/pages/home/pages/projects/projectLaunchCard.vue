<template>
  <el-card class="projectLaunchCard" shadow="never" :bodyStyle="{ padding: '0', height: '100%' }">
    <button class="projectLaunch" type="button" :disabled="disabled || loading" :aria-busy="loading" aria-label="新建项目" @click="publicWeb ? emit('create') : emit('compose')">
      <span class="launchIcon">
        <icon-loader-2 v-if="loading" class="isLoading" :size="24" aria-hidden="true" />
        <icon-plus v-else :size="24" aria-hidden="true" />
      </span>
      <span class="launchText">
        <span class="launchTitle">新建项目</span>
        <span v-if="!publicWeb" class="launchDescription">写故事，自动拆分镜头</span>
      </span>
    </button>
    <button v-if="!publicWeb" class="openFolder" type="button" :disabled="disabled || loading" title="打开已有项目，也可选择空文件夹" @click="emit('create')">
      <icon-folder-open :size="16" aria-hidden="true" />打开项目文件夹
    </button>
  </el-card>
</template>

<script setup lang="ts">
import { IconFolderOpen } from "@tabler/icons-vue";
import { publicWeb } from "@/stores/multiTenant";

defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: []; compose: [] }>();
</script>

<style lang="scss" scoped>
.projectLaunchCard {
  position: relative;
  border-radius: calc(var(--ui-radius) * 2.5);
  border-color: var(--el-border-color-lighter);
  background: color-mix(in srgb, var(--el-bg-color-overlay) 70%, transparent);
  box-shadow: var(--el-box-shadow-lighter);

  &:focus-within {
    border-color: var(--el-color-primary-light-5);
  }

  .openFolder {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: inline-flex;
    gap: 6px;
    align-items: center;
    white-space: nowrap;
    background: transparent;
    border: 0;
    padding: 7px;
    font: inherit;
    font-size: 13px;
    color: var(--el-text-color-regular);
    cursor: pointer;
    &:hover { color: var(--el-color-primary); }
  }

  .projectLaunch {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    width: 100%;
    height: 100%;
    min-height: 240px;
    padding: 20px;
    &:has(+ .openFolder) { padding-bottom: 58px; }
    border: 0;
    border-radius: calc(var(--ui-radius) * 2.5);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: center;
    cursor: pointer;

    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
    &:disabled { cursor: wait; opacity: 0.6; }
    .launchIcon {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: var(--el-color-primary);
      color: var(--el-color-white);

      .isLoading { animation: launchSpin 1.5s linear infinite; }

      @media (prefers-reduced-motion: reduce) {
        .isLoading { animation: none; }
      }
    }

    .launchText {
      display: flex;
      flex-direction: column;
      gap: 6px;

      .launchTitle { font-size: 15px; font-weight: 500; line-height: 1.8; }
      .launchDescription { color: var(--el-text-color-regular); font-size: 13px; line-height: 1.6; }
    }
  }
}
@keyframes launchSpin {
  to { transform: rotate(360deg); }
}
</style>
