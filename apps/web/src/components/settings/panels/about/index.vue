<template>
  <div class="about">
    <div class="brand">
      <div class="brandMark"><img class="brandLogo" :src="logoUrl" alt="织梦工坊 Logo" /></div>
      <div class="brandInfo">
        <h3>织梦工坊 · DreamLoom</h3>
        <p class="tagline">从一句话灵感，到精美可分享的原创短片。</p>
      </div>
    </div>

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
import { ref } from "vue";
import { IconShieldLock } from "@tabler/icons-vue";
import logoUrl from "@toonflow/assets/logo.svg";
import privacy from "./privacy.vue";

const privacyVisible = ref(false);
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
    h3 { margin: 0; font-size: 18px; color: var(--el-text-color-primary); }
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
    gap: 8px;
    font-size: 14px;
    font-weight: 500;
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
