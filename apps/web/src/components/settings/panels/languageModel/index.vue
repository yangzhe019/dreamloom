<template>
  <div class="providerList">
    <div v-if="!visibleProviders.length" class="emptyGuide">
      <div class="emptyText">
        <strong>还没有配置文本模型</strong>
        <p>添加任意 1 家语言模型供应商（如 DeepSeek、通义千问、豆包或任意 OpenAI 兼容接口），即可使用「AI 展开故事」「单镜 AI 润色」与「只换结尾」。</p>
        <p class="sub">Key 保存在本机。云端扩写、改稿与看图审片会使用你在所选服务商的额度。</p>
      </div>
      <el-button type="primary" :icon="IconPlus" @click="openProvider()">添加文本供应商</el-button>
      <el-button v-for="item in linkablePresets" :key="item.id" :disabled="busy" @click="useMediaKey(item.id)">
        复用{{ item.preset.title }}的 Key
      </el-button>
    </div>
    <div v-else class="itemList">
      <el-card v-for="item in visibleProviders" :key="item.id" class="providerItem" shadow="never">
        <div class="providerHeader">
          <div v-if="item.icon" class="providerMark" aria-hidden="true">
            <img class="providerLogo" :src="item.icon" alt="" />
          </div>
          <div class="providerInfo">
            <div class="providerHeading">
              <el-text class="providerName" tag="strong">{{ item.label }}</el-text>
              <el-tag size="small" type="info" effect="plain">第三方</el-tag>
            </div>
            <el-text class="providerId" size="small" type="info" :title="item.id">{{ item.id }}</el-text>
          </div>
          <providerSwitch scope="text" :providerId="item.id" :label="item.label" />
        </div>
        <div class="providerFooter">
          <div class="providerMeta">
            <el-tag v-if="getProviderVersion(item)" size="small" type="info" effect="plain">v{{ getProviderVersion(item) }}</el-tag>
            <el-tag v-if="upgradeVersion(item)" size="small" type="warning" effect="plain">可升级至 v{{ upgradeVersion(item) }}</el-tag>
            <el-text size="small" type="info">{{ item.models.length }} 个模型</el-text>
          </div>
          <el-space class="itemActions" wrap>
            <el-popconfirm v-if="upgradeVersion(item)" title="升级会用新版替换此供应商的地址、请求头和模型列表，API Key 保留。确定升级？" width="280" confirmButtonText="升级" cancelButtonText="取消" @confirm="upgradeProvider(item)">
              <template #reference><el-button text type="warning" :icon="IconArrowUp" :loading="upgradingId === item.id" :disabled="busy">升级</el-button></template>
            </el-popconfirm>
            <el-button text :icon="IconPencil" :disabled="busy" @click="openProvider(item)">编辑</el-button>
            <el-popconfirm title="确定删除此供应商及其模型？" confirmButtonText="删除" cancelButtonText="取消" @confirm="deleteProvider(item.id)">
              <template #reference><el-button text type="danger" :icon="IconTrash" :loading="deletingId === item.id" :disabled="busy">删除</el-button></template>
            </el-popconfirm>
          </el-space>
        </div>
      </el-card>
    </div>
    <div v-if="visibleProviders.length" class="providerActions">
      <el-button class="addButton" :icon="IconPlus" @click="openProvider()">添加文本供应商</el-button>
      <el-button v-for="item in linkablePresets" :key="item.id" :disabled="busy" @click="useMediaKey(item.id)">
        复用{{ item.preset.title }}的 Key
      </el-button>
    </div>
    <component :is="addCustomProviderDialog" v-model="providerDialogVisible" :provider="editingProvider" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, type Component } from "vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { customProviders, saveSettings, settings, type CustomProvider } from "@/stores/settings";
import { IconPlus, IconPencil, IconTrash, IconArrowUp } from "@tabler/icons-vue";
import { getBuiltinSource, useBuiltinUpgrades, type BuiltinLanguageProvider } from "@/lib/builtinProviders";
import { mediaProviderPresets, normalizeBaseUrl } from "../mediaModel/quickProviderGenerator";
import providerSwitch from "../../providerSwitch.vue";

defineProps<{ visible?: boolean }>();
const upgradeVersion = useBuiltinUpgrades("language");
const addCustomProviderDialog = shallowRef<Component>();
const providerDialogVisible = ref(false);
const editingProvider = ref<CustomProvider>();
const deletingId = ref("");
const upgradingId = ref("");
const syncingGateway = ref(false);
const busy = computed(() => !!deletingId.value || !!upgradingId.value || syncingGateway.value);
const visibleProviders = computed(() => customProviders.value.filter(item => item.id.toLowerCase() !== "toonflow"));

const linkablePresets = computed(() => {
  const configs = settings.value.mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined;
  return Object.entries(configs ?? {}).flatMap(([id, config]) => {
    const preset = mediaProviderPresets.find(item => item.baseUrl === config?.baseUrl);
    if (!preset || !config.apiKey || visibleProviders.value.some(item =>
      item.id === id + "Text" || normalizeBaseUrl(item.apiUrl) === preset.textSyncBaseUrl)) return [];
    return [{ id, preset }];
  });
});

async function useMediaKey(id: string) {
  const preset = linkablePresets.value.find(item => item.id === id)?.preset;
  if (!preset || busy.value) return;
  syncingGateway.value = true;
  try {
    await saveSettings(current => {
      const config = (current.mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined)?.[id];
      const list = Array.isArray(current.customProviders) ? current.customProviders as CustomProvider[] : [];
      if (config?.baseUrl !== preset.baseUrl || typeof config.apiKey !== "string" || !config.apiKey || list.some(item => item.id === id + "Text")) {
        throw new Error("当前配置已变化，请重新选择服务商");
      }
      const provider: CustomProvider = {
        id: id + "Text", label: preset.label + "（编剧与视觉审片）", apiUrl: preset.textSyncBaseUrl,
        apiKey: config.apiKey, protocol: "openai-completions", models: preset.fallbackTextModels,
      };
      return { customProviders: [...list, provider] };
    });
    invalidateNodeModels("language");
    ElMessage.success("已保存文本模型配置，可用模型以服务商开通情况为准。");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存文本模型失败");
  } finally {
    syncingGateway.value = false;
  }
}

function getProviderVersion(provider: CustomProvider) {
  const version = provider.version;
  return typeof version === "string" ? version.trim() : "";
}

function openProvider(provider?: CustomProvider) {
  if (provider?.id.toLowerCase() === "toonflow") return;
  addCustomProviderDialog.value ??= defineAsyncComponent(() => import("./addCustomProviderDialog.vue"));
  editingProvider.value = provider;
  providerDialogVisible.value = true;
}

async function upgradeProvider(provider: CustomProvider) {
  if (provider.id.toLowerCase() === "toonflow" || busy.value || !upgradeVersion(provider)) return;
  upgradingId.value = provider.id;
  try {
    const { provider: latest } = await getBuiltinSource<BuiltinLanguageProvider>("language", provider.id);
    // ACT: 在线定义带空 apiKey，只取供应商字段；新版没有内置模型（需按 API Key 获取）时保留当前模型列表。
    const upgraded = {
      label: latest.label, icon: latest.icon, version: latest.version, apiUrl: latest.apiUrl, protocol: latest.protocol, headers: latest.headers,
      maxRequestImageBytes: latest.maxRequestImageBytes, maxRequestBytes: latest.maxRequestBytes,
      ...(latest.models.length ? { models: latest.models.map(model => ({ ...model })) } : {}),
    };
    await saveSettings(settings => {
      const current = settings.customProviders;
      if (!Array.isArray(current)) throw new Error("配置格式错误");
      if (!current.some(item => item?.id === provider.id)) throw new Error("供应商已不存在");
      return { customProviders: current.map(item => item?.id === provider.id ? { ...item, ...upgraded } : item) };
    });
    ElMessage.success(`${latest.label}已更新`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "升级失败，请重试");
  } finally { upgradingId.value = ""; }
}

async function deleteProvider(id: string) {
  if (id.toLowerCase() === "toonflow" || busy.value) return;
  deletingId.value = id;
  try {
    await saveSettings(settings => {
      const current = settings.customProviders;
      if (!Array.isArray(current)) throw new Error("配置格式错误");
      return { customProviders: current.filter(item => item?.id !== id) };
    });
  } catch { ElMessage.error("删除失败，请重试"); }
  finally { deletingId.value = ""; }
}
</script>

<style lang="scss" scoped src="@toonflow/provider-web/providerList.scss"></style>
<style lang="scss" scoped>
.emptyGuide {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
  padding: 24px;
  border-radius: 14px;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-lighter);
  .emptyText {
    display: flex;
    flex-direction: column;
    gap: 6px;
    strong { font-size: 15px; color: var(--el-text-color-primary); }
    p { margin: 0; font-size: 13px; line-height: 1.65; color: var(--el-text-color-regular); }
    .sub { color: var(--el-text-color-secondary); font-size: 12px; }
  }
}
</style>
