<template>
  <div class="providerList">
    <section class="officialSection" aria-label="官方推荐平台">
      <div class="sectionHeading">
        <div>
          <strong>官方推荐平台（自带 API Key）</strong>
          <p>选择平台粘贴自己的 API Key，即可自动配置视频、生图、AI 编剧与视觉审片；费用直接与平台结算。</p>
        </div>
      </div>
      <div class="presetGrid">
        <div v-for="entry in officialPresetEntries" :key="entry.preset.key" class="presetCard" :class="{ bound: entry.hasKey }">
          <div class="presetCardTop">
            <div class="presetTitleWrap">
              <strong>{{ entry.preset.title }}</strong>
              <el-tag v-if="entry.hasKey" size="small" type="success" effect="light">已绑定</el-tag>
              <el-tag v-else-if="entry.matched" size="small" type="warning" effect="light">待填写 Key</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">未绑定</el-tag>
            </div>
            <a class="consoleLink" :href="entry.preset.consoleUrl" target="_blank" rel="noopener noreferrer">去控制台 ↗</a>
          </div>
          <p class="presetHint">{{ entry.preset.hint }}</p>
          <p class="presetModels">
            {{ entry.preset.models.map(model => model.label).join(" · ") }}
          </p>
          <div class="presetActions">
            <el-button
              v-if="entry.matched"
              size="small"
              :type="entry.hasKey ? 'default' : 'primary'"
              :icon="IconPencil"
              :disabled="busy || !!entry.matched.loadError"
              @click="editProvider(entry.matched)">
              {{ entry.hasKey ? "管理 Key 和模型" : "填写 API Key" }}
            </el-button>
            <el-button
              v-else
              size="small"
              type="primary"
              :icon="IconPlus"
              :disabled="busy"
              @click="openAdd(entry.preset.key)">
              绑定 API Key
            </el-button>
          </div>
        </div>
      </div>
    </section>

    <div v-if="!visibleProviders.length" class="emptyGuide">
      <div class="emptyText">
        <strong>还没有绑定云端服务商</strong>
        <p class="sub">点击上方「火山引擎 · 方舟」或「阿里云 · 百炼」即可一键绑定；没有 Key 也可以先免费写故事、预演、导入本地视频并导出成片。</p>
      </div>
      <el-button :icon="IconPlus" @click="openAdd('custom')">添加其他自定义接口</el-button>
    </div>
    <template v-else>
      <div class="installedHeading">
        <strong>已添加的服务商（保存在本机）</strong>
        <el-text size="small" type="info">不需要的旧配置或测试接口可直接点击右侧「删除」清理</el-text>
      </div>
      <div class="itemList">
      <el-card v-for="item in visibleProviders" :key="item.fileName" class="providerItem" shadow="never">
        <div class="providerHeader">
          <div v-if="item.icon" class="providerMark" aria-hidden="true">
            <img class="providerLogo" :src="item.icon" alt="" />
          </div>
          <div class="providerInfo">
            <div class="providerHeading">
              <el-text class="providerName" tag="strong">{{ item.label }}</el-text>
              <el-tag v-if="isOfficialProvider(item)" size="small" type="success" effect="plain">官方模板</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">第三方 / 自定义</el-tag>
            </div>
            <el-text class="providerId" size="small" type="info" truncated :title="[item.fileName, item.version].filter(Boolean).join(' · ')">
              {{ item.loadError ? item.fileName : item.models.map(model => model.label || model.id).join(" · ") || "尚未配置模型" }}
            </el-text>
          </div>
          <providerSwitch v-if="!item.loadError" scope="media" :providerId="item.id" :label="item.label" />
        </div>
        <el-alert v-if="item.loadError" :title="item.loadError" type="error" :closable="false" showIcon />
        <div class="providerFooter">
          <div class="providerMeta">
            <el-tag v-if="upgradeVersion(item)" size="small" type="warning" effect="plain">可升级至 v{{ upgradeVersion(item) }}</el-tag>
            <el-text size="small" type="info">{{ item.models.length }} 个模型</el-text>
          </div>
          <el-space class="itemActions" wrap>
            <providerCostSettings v-if="!item.loadError && item.supportsPrice" :key="item.id" :providerId="item.id" :providerLabel="item.label" />
            <el-popconfirm v-if="upgradeVersion(item)" title="升级会用新版代码覆盖此供应商，自行修改的代码和模型不会保留，连接配置保留。确定升级？" width="280" confirmButtonText="升级" cancelButtonText="取消" @confirm="upgradeProvider(item)">
              <template #reference><el-button text type="warning" :icon="IconArrowUp" :loading="upgradingFile === item.fileName" :disabled="busy || !item.revision">升级</el-button></template>
            </el-popconfirm>
            <el-button v-if="item.modelsUrl" text :icon="IconDownload" :loading="fetchingFile === item.fileName" :disabled="busy || !!item.loadError || !item.revision" @click="fetchModels(item)">获取模型</el-button>
            <el-button text :icon="IconPencil" :disabled="busy || !!item.loadError" @click="editProvider(item)">管理 Key 和模型</el-button>
            <el-button text :icon="IconCode" :disabled="busy || !item.revision" @click="editProviderCode(item)">编辑代码</el-button>
            <el-popconfirm title="删除该媒体服务商及其 Key？单独保存的文本模型请到「文本模型」管理。" confirmButtonText="删除" cancelButtonText="取消" @confirm="deleteProvider(item)">
              <template #reference><el-button text type="danger" :icon="IconTrash" :loading="deletingFile === item.fileName" :disabled="busy || !item.revision">删除</el-button></template>
            </el-popconfirm>
          </el-space>
        </div>
      </el-card>
      </div>
      <div class="providerActions">
        <el-button class="addButton" :icon="IconPlus" @click="openAdd('custom')">添加其他自定义服务商</el-button>
      </div>
    </template>
    <component :is="mediaProviderDialog" v-model="providerDialogVisible" :provider="editingSourceProvider" :initialPresetKey="selectedPresetKey" @added="saveProviderItem" @saved="saveProviderItem" />
    <component :is="editProviderDialog" v-model="editorVisible" :provider="editingProvider" @saved="saveProviderItem" />
  </div>
</template>

<script setup lang="ts">
import { translate } from "@toonflow/i18n/vue";
import axios from "axios";
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, shallowRef, watch, type Component } from "vue";
import { ElMessage } from "element-plus";
import { IconPlus, IconPencil, IconTrash, IconDownload, IconCode, IconArrowUp } from "@tabler/icons-vue";
import type { MediaProvider } from "@toonflow/provider-web/types";
import { saveSettings, settings } from "@/stores/settings";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { getBuiltinSource, useBuiltinUpgrades } from "@/lib/builtinProviders";
import { withTerminalConfirm } from "@/lib/pluginInstallConfirmation";
import { mediaProviderPresets, normalizeBaseUrl, type MediaProviderPreset } from "./quickProviderGenerator";
import providerCostSettings from "./providerCostSettings.vue";
import providerSwitch from "../../providerSwitch.vue";

const props = defineProps<{ visible?: boolean; bindIfEmpty?: boolean }>();
const upgradeVersion = useBuiltinUpgrades("media");
const mediaProviderDialog = shallowRef<Component>();
const editProviderDialog = shallowRef<Component>();
const providers = ref<MediaProvider[]>([]);
const visibleProviders = computed(() => providers.value.filter(item => item.id !== "toonflow"));
const providerDialogVisible = ref(false);
const editorVisible = ref(false);
const editingProvider = ref<MediaProvider>();
const editingSourceProvider = ref<MediaProvider>();
const selectedPresetKey = ref<MediaProviderPreset["key"] | "custom">("volcengineArk");
const deletingFile = ref("");
const fetchingFile = ref("");
const upgradingFile = ref("");
const busy = computed(() => !!fetchingFile.value || !!deletingFile.value || !!upgradingFile.value);
let loadRequest = 0;

function resolveProviderBaseUrl(item: MediaProvider): string {
  const configs = settings.value.mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined;
  const saved = configs?.[item.id]?.baseUrl;
  if (typeof saved === "string" && saved.trim()) return normalizeBaseUrl(saved);
  const rule = item.rules?.find(entry => entry.field === "baseUrl");
  return typeof rule?.value === "string" && rule.value.trim() ? normalizeBaseUrl(rule.value) : "";
}

function isOfficialProvider(item: MediaProvider): boolean {
  const url = resolveProviderBaseUrl(item);
  return mediaProviderPresets.some(preset => (url && normalizeBaseUrl(preset.baseUrl) === url) || item.label === preset.label);
}

const officialPresetEntries = computed(() => {
  const configs = settings.value.mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined;
  return mediaProviderPresets.map(preset => {
    const targetUrl = normalizeBaseUrl(preset.baseUrl);
    const matched = visibleProviders.value.find(item => resolveProviderBaseUrl(item) === targetUrl || item.label === preset.label);
    const apiKey = matched ? configs?.[matched.id]?.apiKey : undefined;
    const hasKey = typeof apiKey === "string" && apiKey.trim().length > 0;
    return { preset, matched, hasKey };
  });
});

function refreshInstalled(event: WindowEventMap["toonflow:plugin-installed"]) {
  if (event.detail.type === "provider") void loadProviders();
}
watch(() => props.bindIfEmpty, requested => {
  if (requested) void loadProviders(true);
});
onMounted(() => {
  void loadProviders(props.bindIfEmpty);
  window.addEventListener("toonflow:plugin-installed", refreshInstalled);
});
onBeforeUnmount(() => {
  loadRequest++;
  window.removeEventListener("toonflow:plugin-installed", refreshInstalled);
});

async function loadProviders(bindIfEmpty = false) {
  const request = ++loadRequest;
  try {
    const { data } = await axios.get<{ data: MediaProvider[] }>("/api/providers/media/list");
    if (request !== loadRequest) return;
    providers.value = data.data;
    if (bindIfEmpty && props.bindIfEmpty && !visibleProviders.value.length) openAdd("volcengineArk");
  } catch (error) {
    if (request === loadRequest) ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : "读取媒体供应商失败");
  }
}

function openAdd(presetKey: MediaProviderPreset["key"] | "custom" = "volcengineArk") {
  mediaProviderDialog.value ??= defineAsyncComponent(() => import("./addCustomProviderDialog.vue"));
  selectedPresetKey.value = presetKey;
  editingSourceProvider.value = undefined;
  providerDialogVisible.value = true;
}

function editProviderCode(provider: MediaProvider) {
  if (provider.id === "toonflow" || busy.value || !provider.revision) return;
  openAdd("custom");
  editingSourceProvider.value = provider;
}

function editProvider(provider: MediaProvider) {
  if (provider.id === "toonflow" || busy.value || provider.loadError) return;
  editProviderDialog.value ??= defineAsyncComponent(() => import("./editProviderDialog.vue"));
  editingProvider.value = provider;
  editorVisible.value = true;
}

async function fetchModels(provider: MediaProvider) {
  if (provider.id === "toonflow" || busy.value || !provider.modelsUrl || !provider.revision || provider.loadError) return;
  fetchingFile.value = provider.fileName;
  try {
    const { data } = await axios.post<{ code: number; data: MediaProvider; message: string }>("/api/providers/media/models", {
      fileName: provider.fileName, revision: provider.revision,
    }, { timeout: 35000 });
    if (data.code !== 200 || !data.data) throw new Error(data.message || "获取模型失败");
    saveProviderItem(data.data);
    invalidateNodeModels("media");
    ElMessage.success("模型列表已更新");
  } catch (error) {
    ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "获取模型失败，请重试");
  } finally { fetchingFile.value = ""; }
}

async function upgradeProvider(provider: MediaProvider) {
  if (provider.id === "toonflow" || busy.value || !provider.revision || !upgradeVersion(provider)) return;
  upgradingFile.value = provider.fileName;
  try {
    const { source } = await getBuiltinSource<MediaProvider>("media", provider.id);
    // ACT: 沿用「编辑代码」的保存接口，按 revision 防止覆盖其他地方的修改；连接配置在 settings 中，不受影响。
    const response = await withTerminalConfirm(allowTerminal => axios.put<{ code: number; data: MediaProvider; message?: string }>("/api/providers/media/save", {
      fileName: provider.fileName, revision: provider.revision, source, allowTerminal,
    }, { headers: { "x-toonflow-workspace": "1" } }));
    if (!response) return;
    const { data } = response;
    if (data.code !== 200 || !data.data) throw new Error(data.message || "升级失败，请重试");
    saveProviderItem(data.data);
    invalidateNodeModels("media");
    ElMessage.success(`${data.data.label}已更新`);
  } catch (error) {
    ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "升级失败，请重试");
  } finally { upgradingFile.value = ""; }
}

async function deleteProvider(provider: MediaProvider) {
  if (provider.id === "toonflow" || busy.value || !provider.revision) return;
  deletingFile.value = provider.fileName;
  let deleted = false;
  try {
    await axios.delete("/api/providers/media/delete", { data: { fileName: provider.fileName, revision: provider.revision } });
    deleted = true;
    loadRequest++;
    invalidateNodeModels("media");
    providers.value = providers.value.filter(item => item.fileName !== provider.fileName);
    await saveSettings(settings => {
      const configs = settings.mediaProviderConfigs;
      if (!configs || typeof configs !== "object" || Array.isArray(configs) || !Object.hasOwn(configs, provider.id)) return;
      const current = { ...configs } as Record<string, unknown>;
      delete current[provider.id];
      return { mediaProviderConfigs: current };
    });
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : translate("删除失败，请重试");
    ElMessage.error(deleted ? `供应商已删除，但相关连接配置清理失败：${message}` : message);
  } finally { deletingFile.value = ""; }
}

function saveProviderItem(provider: MediaProvider) {
  loadRequest++;
  const index = providers.value.findIndex(item => item.fileName === provider.fileName);
  if (index < 0) providers.value.push(provider);
  else providers.value.splice(index, 1, provider);
}
</script>

<style lang="scss" scoped src="@toonflow/provider-web/providerList.scss"></style>
<style lang="scss" scoped>
.officialSection {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 18px;
  .sectionHeading {
    strong {
      display: block;
      font-size: 14px;
      color: var(--el-text-color-primary);
    }
    p {
      margin: 4px 0 0;
      font-size: 12px;
      line-height: 1.6;
      color: var(--el-text-color-secondary);
    }
  }
  .presetGrid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
    gap: 12px;
  }
  .presetCard {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid var(--el-border-color);
    background: var(--el-fill-color-extra-light);
    transition: border-color 0.2s ease, background-color 0.2s ease;
    &:hover {
      border-color: color-mix(in srgb, #14695e 60%, var(--el-border-color));
    }
    &.bound {
      border-color: color-mix(in srgb, var(--el-color-success) 55%, var(--el-border-color));
      background: color-mix(in srgb, var(--el-color-success) 6%, var(--el-bg-color-overlay));
    }
    .presetCardTop {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .presetTitleWrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      strong {
        font-size: 14px;
        color: var(--el-text-color-primary);
      }
    }
    .consoleLink {
      font-size: 12px;
      color: var(--el-color-primary);
      text-decoration: none;
      white-space: nowrap;
      &:hover { text-decoration: underline; }
    }
    .presetHint {
      margin: 0;
      font-size: 12px;
      line-height: 1.5;
      color: var(--el-text-color-regular);
    }
    .presetModels {
      margin: 0;
      font-size: 11px;
      line-height: 1.5;
      color: var(--el-text-color-secondary);
    }
    .presetActions {
      margin-top: auto;
      padding-top: 4px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
  }
}

.installedHeading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
  strong {
    font-size: 13px;
    color: var(--el-text-color-primary);
  }
}

.emptyGuide {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 20px;
  border-radius: 12px;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-lighter);
  .emptyText {
    display: flex;
    flex-direction: column;
    gap: 4px;
    strong { font-size: 14px; color: var(--el-text-color-primary); }
    p { margin: 0; font-size: 12px; line-height: 1.65; color: var(--el-text-color-secondary); }
  }
}
</style>
