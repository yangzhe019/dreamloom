<template>
  <el-dialog v-model="visible" title="设置" width="min(1080px, calc(100vw - 32px))" alignCenter appendToBody @open="dialogOpen" @close="bindIfEmpty = false">
    <div class="settings" :class="{ memberSettings: publicWeb }">
      <aside class="sidebar" aria-label="设置分类">
        <template v-for="item in settingsPanels" :key="item.id">
          <h3 v-if="item.groupLabel" class="settingsGroupLabel">{{ item.groupLabel }}</h3>
          <button
            class="settingsItem"
            type="button"
            :disabled="item.disabled"
            :title="item.label"
            :aria-label="item.label"
            :aria-pressed="activePanel.id === item.id"
            @click="activePanel = item">
            <span class="panelIcon">
              <el-badge isDot :hidden="item.id !== 'about' || !hasDesktopUpdate">
                <component :is="item.icon" :size="18" aria-hidden="true" />
              </el-badge>
            </span>
            <span class="itemLabel">{{ item.label }}</span>
          </button>
        </template>
      </aside>
      <section class="content" :aria-label="activePanel.label" tabindex="0">
        <h2 class="panelTitle">{{ activePanel.label }}</h2>
        <div ref="panelContent" class="panelContent">
          <keep-alive :include="publicWeb ? [] : 'personalization'">
            <component :is="userAccount" v-if="publicWeb && activePanel.id === 'account'" :request="http" :modules="memberModules" :userName="currentUser?.userName ?? ''" :role="currentUser?.role" :visible="visible" @loggedOut="loggedOut">
              <template #actions>
                <providerCostSettings v-if="balanceFeature && catalogFeature" providerId="multiTenant" :providerLabel="brandName" />
              </template>
            </component>
            <component
              v-else
              :is="activePanel.component"
              :key="activePanel.id"
              v-bind="
                activePanel.id === 'mediaModel' ? { visible, bindIfEmpty }
                  : ['account', 'pluginMarket', 'languageModel', 'personalization', 'deviceLink'].includes(activePanel.id) ? { visible } : {}
              " />
          </keep-alive>
        </div>
      </section>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { translate } from "@toonflow/i18n/vue";
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch, type Component } from "vue";
import { memberModules, tenantWeb } from "@/pages/multiTenant/modules";
import { useTenantFeature, useTenantItems } from "@/pages/multiTenant/tenantUi";
import moduleUnavailable from "@/pages/multiTenant/moduleUnavailable.vue";
import providerCostSettings from "./panels/mediaModel/providerCostSettings.vue";
import { brandName, currentUser, publicWeb } from "@/stores/multiTenant";
import { hasDesktopUpdate } from "@/stores/desktopUpdate";
import http from "@/lib/http";
import {
  IconSettings,
  IconPhotoVideo,
  IconInfoCircle,
  IconSubtitlesAi,
  IconUserCircle,
  IconPuzzle,
} from "@tabler/icons-vue";
import generalPanel from "./panels/general/index.vue";
import languageModelPanel from "./panels/languageModel/index.vue";
import mediaModelPanel from "./panels/mediaModel/index.vue";
import aboutPanel from "./panels/about/index.vue";

const userAccount = computed(() => tenantWeb("memberShell")?.account ?? moduleUnavailable);
const balanceFeature = useTenantFeature("home.balance");
const catalogFeature = useTenantFeature("models.catalog");
const tenantPanels = useTenantItems("settings.panel");
type SettingsPanel = { id: string; label: string; groupLabel?: string; icon: Component; component: Component; disabled?: boolean };
const allSettingsPanels: SettingsPanel[] = [
  { id: "mediaModel", label: "媒体模型", groupLabel: "模型接口", icon: IconPhotoVideo, component: mediaModelPanel },
  { id: "languageModel", label: "文本模型", icon: IconSubtitlesAi, component: languageModelPanel },
  { id: "general", label: "通用设置", groupLabel: "应用", icon: IconSettings, component: generalPanel },
  { id: "about", label: "关于", icon: IconInfoCircle, component: aboutPanel },
];
const publicAccountPanel: SettingsPanel = {
  id: "account",
  get label() { return translate("我的账号"); },
  icon: IconUserCircle,
  component: defineAsyncComponent(() => import("./panels/account/index.vue")),
};
const settingsPanels = computed(() => {
  if (!publicWeb.value) return allSettingsPanels;
  const panels: SettingsPanel[] = [
    publicAccountPanel,
    ...allSettingsPanels.filter(item => ["general", "about"].includes(item.id)),
  ];
  for (const item of tenantPanels.value) {
    if (!item.component || panels.some(panel => panel.id === item.key)) continue;
    panels.push({ id: item.key, label: item.label, icon: IconPuzzle, component: item.component, disabled: item.disabled });
  }
  return panels;
});
const activePanel = shallowRef(settingsPanels.value[0]!);
const visible = defineModel<boolean>({ default: false });
const panelContent = ref<HTMLElement>();
const bindIfEmpty = ref(false);
let revealing: AbortController | undefined;
let openSection = "";

watch(settingsPanels, panels => {
  const panel = panels.find(item => item.id === activePanel.value.id && !item.disabled);
  activePanel.value = panel ?? panels[0]!;
  if (!panel) {
    openSection = "";
    void nextTick(() => placeContent(""));
  }
});
watch([visible, activePanel], () => revealing?.abort());

function loggedOut() { window.location.reload(); }

// section 是面板里某个区块的元素 id（例如账号页的 mySubmissions），打开后把它滚到顶部。
function openPanel(id: string, section = "") {
  const panel = settingsPanels.value.find(item => item.id === id && !item.disabled);
  if (!panel) return false;
  bindIfEmpty.value = id === "mediaModel";
  activePanel.value = panel;
  if (visible.value) void nextTick(() => placeContent(section));
  else {
    openSection = section;
    visible.value = true;
  }
  return true;
}

// 弹窗关闭不销毁内容，会留着上次的滚动位置（包括定位区块时滚到的位置），所以每次打开都重新放：不带 section 回到顶部。
// openPanel 只记下要定位的区块，统一在弹窗的 open 事件里放，这时内容已经渲染并显示出来。
function dialogOpen() {
  placeContent(openSection);
  openSection = "";
}

function placeContent(section: string) {
  revealing?.abort();
  if (section) revealSection(section);
  else if (panelContent.value) panelContent.value.scrollTop = 0;
}

// 区块和它上面的内容要等各自的数据读完才出现或变高，所以在用户自己滚动、点按或按键之前，面板内容每次变化都重新对齐一次。
function revealSection(section: string) {
  const container = panelContent.value;
  if (!container) return;
  const controller = new AbortController();
  revealing = controller;
  const reveal = () => {
    const target = container.querySelector(`#${CSS.escape(section)}`);
    if (target) container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  };
  const observer = new MutationObserver(reveal);
  observer.observe(container, { childList: true, subtree: true });
  controller.signal.addEventListener("abort", () => observer.disconnect());
  for (const name of ["wheel", "touchstart", "pointerdown", "keydown"]) container.addEventListener(name, () => controller.abort(), { passive: true, signal: controller.signal });
  reveal();
}

defineExpose({ openPanel });
</script>

<style lang="scss" scoped>
.settings {
  display: grid;
  grid-template-columns: fit-content(32%) minmax(0, 1fr);
  height: min(72vh, calc(100dvh - 140px));
  overflow: hidden;

  .sidebar {
    min-width: 160px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: 2px;

    .settingsGroupLabel {
      margin: 14px 12px 6px;
      color: var(--el-text-color-secondary);
      font-size: 12px;
      font-weight: 400;
      line-height: 1.5;
    }

    .settingsItem {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 10px 12px;
      margin-bottom: 4px;
      border: 0;
      border-radius: var(--el-border-radius-base);
      background: transparent;
      color: var(--el-text-color-regular);
      font: inherit;
      text-align: start;
      cursor: pointer;

      .panelIcon {
        display: inline-flex;
        flex-shrink: 0;
        :deep(.el-badge) { display: flex; }
      }

      .itemLabel {
        min-width: 0;
        overflow-wrap: break-word;
      }

      &:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }

      &:hover:not(:disabled) {
        background: var(--el-fill-color-light);
      }

      &[aria-pressed="true"] {
        background: var(--el-color-primary-light-9);
        color: var(--el-color-primary);
      }

      &:focus-visible {
        outline: 2px solid var(--el-color-primary);
      }
    }
  }

  .content {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 0 20px;
    overflow: hidden;

    .panelTitle {
      flex-shrink: 0;
      margin: 0 0 20px;
      font-size: 18px;
    }

    .panelContent {
      flex: 1;
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding-left: 5px;
      padding-right: 5px;
      padding-bottom: 50px;
    }
  }

  @media (max-width: 700px) {
    grid-template-columns: 44px minmax(0, 1fr);

    .sidebar {
      min-width: 0;
      scrollbar-gutter: auto;

      .settingsGroupLabel, .settingsItem .itemLabel {
        display: none;
      }

      .settingsGroupLabel + .settingsItem {
        margin-top: 12px;
      }

      .settingsItem {
        justify-content: center;
        padding: 12px 0;
      }
    }

    .content {
      padding-inline: 16px 8px;
    }

    &.memberSettings {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      gap: 12px;

      .sidebar {
        display: flex;
        overflow-x: auto;

        .settingsItem {
          flex: 1 0 auto;
          width: auto;
          margin: 0;
          gap: 6px;
          padding: 9px 6px;

          .itemLabel { display: inline; white-space: nowrap; }
        }
      }

      .content {
        padding: 0;

        .panelTitle { display: none; }
      }
    }
  }
}
</style>
