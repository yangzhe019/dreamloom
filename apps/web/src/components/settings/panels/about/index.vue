<template>
  <div class="about">
    <div class="brand">
      <div class="brandMark"><img class="brandLogo" :src="logoUrl" alt="织梦工坊 Logo" /></div>
      <div class="brandInfo">
        <div class="brandTitleRow">
          <h3>织梦工坊 · DreamLoom</h3>
          <span class="versionTag" dir="ltr">v{{ currentVersion }}</span>
        </div>
        <p class="tagline">从一句话灵感，到精美可分享的原创短片。</p>
      </div>
    </div>

    <el-card class="infoCard updateCard" shadow="never">
      <div class="cardHeader updateHeader">
        <div class="updateLead">
          <div class="cardLabel">
            <icon-refresh :size="18" aria-hidden="true" />
            <span>软件更新</span>
            <el-tag v-if="statusTag" :type="statusTag.type" size="small" effect="light" round>{{ statusTag.text }}</el-tag>
          </div>
          <p class="updateSubtext">{{ statusDescription }}</p>
        </div>

        <div class="updateActions">
          <template v-if="isLocalDesktop">
            <el-button
              v-if="updateReady"
              type="primary"
              size="small"
              :icon="IconRefresh"
              :loading="isApplying"
              :disabled="isBusy && !isApplying"
              @click="handleApply">
              {{ snapshot?.usesSystemInstaller ? "打开安装程序" : "立即重启更新" }}
            </el-button>
            <el-button
              v-else-if="updateAvailable && canUpdate"
              type="primary"
              size="small"
              :icon="IconDownload"
              :loading="isDownloading"
              :disabled="isBusy && !isDownloading"
              @click="handleDownload">
              {{ isDownloading ? "正在下载" : `下载 v${snapshot?.latestVersion}` }}
            </el-button>
            <el-button
              v-else-if="updateAvailable && !canUpdate"
              tag="a"
              type="primary"
              size="small"
              :icon="IconExternalLink"
              :href="releasesPageUrl"
              target="_blank"
              rel="noopener noreferrer">
              前往下载页
            </el-button>
            <el-button
              v-else
              size="small"
              :loading="isChecking || isReading"
              :disabled="isBusy || snapshot?.channel === 'dev'"
              @click="handleCheck">
              检查更新
            </el-button>
          </template>
          <el-button
            v-else
            tag="a"
            size="small"
            :icon="IconExternalLink"
            :href="releasesPageUrl"
            target="_blank"
            rel="noopener noreferrer">
            查看版本
          </el-button>
        </div>
      </div>

      <div v-if="isLocalDesktop && isDownloading" class="progressBox">
        <el-progress
          :percentage="progressPercentage ?? 100"
          :indeterminate="progressPercentage === undefined"
          :showText="false"
          :strokeWidth="6" />
        <div class="progressMeta">
          <span>{{ progressPhaseText }}</span>
          <span v-if="progressSizeText" dir="ltr">{{ progressSizeText }}</span>
        </div>
      </div>

      <div v-if="isLocalDesktop && displayError" class="updateError" role="alert">
        <span>{{ displayError }}</span>
        <el-link
          type="primary"
          :href="snapshot?.installFailure?.downloadUrl || releasesPageUrl"
          target="_blank"
          rel="noopener noreferrer">
          前往下载页
        </el-link>
      </div>

      <div v-if="isLocalDesktop && snapshot?.channel !== 'dev'" class="autoUpdateRow">
        <div class="autoUpdateCopy">
          <span>自动检查并在后台下载更新</span>
          <span v-if="desktopUpdateSource === 'custom'" class="customSourceHint">当前使用自定义更新源</span>
        </div>
        <el-switch
          :modelValue="desktopAutoUpdate"
          :loading="savingAutoUpdate"
          aria-label="自动检查并在后台下载更新"
          @change="toggleAutoUpdate" />
      </div>
    </el-card>

    <el-card class="infoCard" shadow="never">
      <div class="featureGrid">
        <div>
          <strong>本地优先创作</strong>
          <p>剧本、分镜、素材与导出成片默认全部保存在本机工作区，不依赖第三方云端账号。</p>
        </div>
        <div>
          <strong>一次买断，自带模型 Key</strong>
          <p>买断版本包含全部创作功能。云端模型由你自行开通，费用直接与服务商结算。</p>
        </div>
        <div>
          <strong>一键成片精包装</strong>
          <p>内置本机 FFmpeg 合成，支持片头大字、字幕烧录、转场与免版权 BGM 闪避混音，免切剪映直出 MP4。</p>
        </div>
      </div>
    </el-card>

    <el-card class="infoCard" shadow="never">
      <div class="cardHeader">
        <div class="cardLabel">
          <icon-shield-lock :size="18" aria-hidden="true" />
          <span>隐私与本地数据说明</span>
        </div>
        <el-button size="small" aria-haspopup="dialog" @click="privacyVisible = true">查看</el-button>
      </div>
    </el-card>

    <el-dialog v-model="privacyVisible" title="隐私说明" width="min(680px, calc(100vw - 32px))" alignCenter appendToBody>
      <privacy />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { IconDownload, IconExternalLink, IconRefresh, IconShieldLock } from "@tabler/icons-vue";
import logoUrl from "@toonflow/assets/logo.svg";
import { actualPlatform } from "@/lib/platform";
import { saveSettings } from "@/stores/settings";
import {
  desktopAutoUpdate,
  desktopUpdateAction,
  desktopUpdateError,
  desktopUpdateSnapshot,
  desktopUpdateSource,
  runDesktopUpdate,
} from "@/stores/desktopUpdate";
import privacy from "./privacy.vue";

const releasesPageUrl = "https://github.com/yangzhe019/dreamloom/releases/latest";
const isLocalDesktop = actualPlatform.isLocalDesktop;
const privacyVisible = ref(false);
const savingAutoUpdate = ref(false);
const checkedUpToDate = ref(false);

const snapshot = computed(() => desktopUpdateSnapshot.value);
const currentVersion = computed(() => snapshot.value?.version || import.meta.env.appVersion || "1.1.0");
const isReading = computed(() => desktopUpdateAction.value === "read");
const isChecking = computed(() => desktopUpdateAction.value === "check");
const isApplying = computed(() => desktopUpdateAction.value === "apply");
const isDownloading = computed(() => desktopUpdateAction.value === "download"
  || (!!snapshot.value?.updating && !snapshot.value.updateReady && desktopUpdateAction.value !== "apply"));
const isBusy = computed(() => isReading.value || isChecking.value || isDownloading.value || isApplying.value || !!snapshot.value?.updating);
const updateAvailable = computed(() => snapshot.value?.channel !== "dev" && !!snapshot.value?.updateAvailable);
const updateReady = computed(() => snapshot.value?.channel !== "dev" && !!snapshot.value?.updateReady);
const canUpdate = computed(() => snapshot.value?.canUpdate !== false);
const displayError = computed(() => snapshot.value?.installFailure?.message || desktopUpdateError.value || snapshot.value?.error || "");

const progressPercentage = computed(() => {
  const progress = snapshot.value?.updateProgress;
  if (!progress) return undefined;
  if (progress.phase === "preparing") return 100;
  return progress.total ? Math.min(100, Math.floor(progress.received / progress.total * 100)) : undefined;
});

const progressPhaseText = computed(() => {
  const progress = snapshot.value?.updateProgress;
  if (progress?.phase === "preparing") return "正在校验并准备更新包…";
  if (progressPercentage.value !== undefined) return `正在下载更新包（${progressPercentage.value}%）`;
  return "正在连接更新源并下载…";
});

const progressSizeText = computed(() => {
  const progress = snapshot.value?.updateProgress;
  if (!progress || progress.phase === "preparing") return "";
  if (progress.total) return `${formatBytes(progress.received)} / ${formatBytes(progress.total)}`;
  return progress.received > 0 ? formatBytes(progress.received) : "";
});

const statusTag = computed<{ type: "primary" | "success" | "info"; text: string } | null>(() => {
  if (!isLocalDesktop) return null;
  if (snapshot.value?.channel === "dev") return { type: "info", text: "开发版" };
  if (updateReady.value) return { type: "success", text: `v${snapshot.value?.latestVersion} 已就绪` };
  if (updateAvailable.value) return { type: "primary", text: `发现 v${snapshot.value?.latestVersion}` };
  if (checkedUpToDate.value && !displayError.value) return { type: "success", text: "已是最新" };
  return null;
});

const statusDescription = computed(() => {
  if (!isLocalDesktop) return "当前运行在浏览器模式；使用桌面客户端可自动检查更新并一键远端升级。";
  if (snapshot.value?.channel === "dev") return "当前为开发运行环境，不执行正式渠道的自动更新。";
  if (isApplying.value) return "正在交接更新助手并重启应用，请稍候…";
  if (isDownloading.value) return "下载完成后不会打断当前创作，由你决定何时重启生效。";
  if (updateReady.value) return "重启更新仅替换程序文件，你的作品、设置与 API Key 均会完整保留。";
  if (updateAvailable.value) return canUpdate.value ? "支持应用内增量升级，无需重新下载完整安装程序。" : "当前安装方式不支持应用内替换，请前往下载页覆盖安装。";
  if (isChecking.value) return "正在连接 GitHub Releases 检查最新版本…";
  return "支持应用内自动检查与静默下载更新，升级过程不丢失本地作品与配置。";
});

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

async function handleCheck() {
  checkedUpToDate.value = false;
  try {
    const next = await runDesktopUpdate("check");
    if (!next.error && !next.installFailure && !next.updateAvailable && !next.updateReady) {
      checkedUpToDate.value = true;
    }
  } catch {
    // 错误已写入 desktopUpdateError 并在卡片内展示。
  }
}

async function handleDownload() {
  try {
    await runDesktopUpdate("download");
  } catch {
    // 错误已写入 desktopUpdateError 并在卡片内展示。
  }
}

async function handleApply() {
  try {
    await runDesktopUpdate("apply");
  } catch {
    // 取消重启或错误已由 desktopUpdateError 承接。
  }
}

async function toggleAutoUpdate(nextValue: string | number | boolean) {
  const enabled = Boolean(nextValue);
  if (savingAutoUpdate.value) return;
  savingAutoUpdate.value = true;
  try {
    await saveSettings(() => ({ desktopAutoUpdate: enabled }));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存自动更新设置失败");
  } finally {
    savingAutoUpdate.value = false;
  }
}

onMounted(() => {
  if (isLocalDesktop && !snapshot.value) {
    void runDesktopUpdate("read").catch(() => {});
  }
});
</script>

<style lang="scss" scoped>
.about {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 6px 2px;
  .brandMark {
    width: 56px;
    height: 56px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--el-color-primary) 12%, var(--el-fill-color-lighter));
    .brandLogo {
      width: 36px;
      height: 36px;
      object-fit: contain;
    }
  }
  .brandInfo {
    .brandTitleRow {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    h3 { margin: 0; font-size: 18px; color: var(--el-text-color-primary); }
    .versionTag {
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--el-fill-color-light);
      color: var(--el-text-color-secondary);
      font-size: 12px;
      font-weight: 500;
    }
    .tagline { margin: 4px 0 0; font-size: 13px; color: var(--el-text-color-secondary); }
  }
}
.infoCard {
  border-radius: 12px;
  .cardHeader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .cardLabel {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 14px;
    font-weight: 500;
  }
}
.updateCard {
  .updateHeader {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .updateLead {
    flex: 1;
    min-width: 220px;
  }
  .updateSubtext {
    margin: 6px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
  }
  .updateActions {
    flex-shrink: 0;
  }
  .progressBox {
    margin-top: 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .progressMeta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    font-variant-numeric: tabular-nums;
  }
  .updateError {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
    font-size: 12px;
    line-height: 1.6;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  .autoUpdateRow {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
    color: var(--el-text-color-regular);
  }
  .autoUpdateCopy {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .customSourceHint {
    font-size: 11px;
    color: var(--el-text-color-secondary);
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--el-fill-color-light);
  }
}
.featureGrid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
  strong { display: block; font-size: 14px; margin-bottom: 6px; color: var(--el-text-color-primary); }
  p { margin: 0; font-size: 12px; line-height: 1.65; color: var(--el-text-color-secondary); }
}
</style>
