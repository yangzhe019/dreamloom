<template>
  <div class="general">
    <siteOverrides v-if="!draft && memberDefaults" />
    <ui v-model="draft" />
    <section class="settingSection" aria-labelledby="agentNotificationsTitle">
      <div class="settingHeader">
        <div class="settingInfo">
          <h3 id="agentNotificationsTitle">任务完成通知</h3>
          <p class="description">
            窗口未激活时，生成或 AI 展开完成时发送系统通知。
            <template v-if="!draft && !actualPlatform.isDesktop && generalSettings.agentNotificationsEnabled">
              <template v-if="notificationPermission === 'default'">
                浏览器需授权，<el-button class="permissionAction" link type="primary" :loading="requestingPermission" @click="authorizeNotifications">点击授权</el-button>。
              </template>
              <template v-else-if="notificationPermission === 'granted'">浏览器已授权。</template>
              <template v-else-if="notificationPermission === 'denied'">请在浏览器的网站设置中允许通知。</template>
            </template>
          </p>
        </div>
        <el-switch
          :modelValue="generalSettings.agentNotificationsEnabled"
          aria-label="任务完成通知"
          @change="(value) => updateGeneralSettings({ agentNotificationsEnabled: value === true })" />
      </div>
    </section>

    <details v-if="!draft" class="advancedCanvasGroup">
      <summary>专业画布高级选项（仅专业画布模式生效）</summary>
      <div class="advancedCanvasBody">
        <section class="settingSection" aria-labelledby="canvasCompositingTitle">
          <div class="settingHeader">
            <div class="settingInfo">
              <h3 id="canvasCompositingTitle">画布合成优化</h3>
              <p class="description">优化大量节点时的平移和缩放，可能增加显存占用。</p>
            </div>
            <el-switch
              :modelValue="generalSettings.canvasCompositingEnabled"
              aria-label="画布合成优化"
              @change="(value) => updateGeneralSettings({ canvasCompositingEnabled: value === true })" />
          </div>
        </section>
        <section class="settingSection" aria-labelledby="canvasEdgeAnimationTitle">
          <div class="settingHeader">
            <div class="settingInfo">
              <h3 id="canvasEdgeAnimationTitle">节点连线动画</h3>
              <p class="description">选中或拖动节点时，相连线条显示流动动画。</p>
            </div>
            <el-switch
              :modelValue="generalSettings.canvasEdgeAnimationEnabled"
              aria-label="节点连线动画"
              @change="(value) => updateGeneralSettings({ canvasEdgeAnimationEnabled: value === true })" />
          </div>
        </section>
        <canvasShortcuts />
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import type { SiteDefaults } from "@toonflow/multi-tenant-scaffold/admin/types";
import { memberDefaults } from "@/stores/settings";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/notification";
import { actualPlatform } from "@/lib/platform";
import ui from "./ui.vue";
import { useSettingsEditor } from "./editor";
import siteOverrides from "./siteOverrides.vue";
import canvasShortcuts from "./canvasShortcuts.vue";

const draft = defineModel<SiteDefaults>();
const { generalSettings, updateGeneralSettings } = useSettingsEditor(draft);
const notificationPermission = ref(getNotificationPermission());
const requestingPermission = ref(false);

function refreshNotificationPermission() {
  notificationPermission.value = getNotificationPermission();
}

async function authorizeNotifications() {
  requestingPermission.value = true;
  try {
    notificationPermission.value = await requestNotificationPermission();
    if (notificationPermission.value === "denied") ElMessage.warning("浏览器已拒绝通知权限，请在浏览器设置中开启");
  } finally {
    requestingPermission.value = false;
  }
}

onMounted(() => window.addEventListener("focus", refreshNotificationPermission));
onBeforeUnmount(() => window.removeEventListener("focus", refreshNotificationPermission));
</script>

<style lang="scss" scoped>
.general {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.settingSection {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.settingHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.settingInfo {
  display: flex;
  flex-direction: column;
  gap: 4px;
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }
  .description {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
  }
}

.advancedCanvasGroup {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 16px;
  summary {
    cursor: pointer;
    font-size: 13px;
    color: var(--el-text-color-secondary);
    user-select: none;
  }
  .advancedCanvasBody {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding-top: 16px;
  }
}
</style>
