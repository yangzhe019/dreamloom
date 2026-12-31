<template>
  <div class="simpleStudio">
    <nav class="stepNav" aria-label="三步成片进度">
      <button type="button" class="stepPill" :aria-current="activeStep === 'plan' ? 'step' : undefined" @click="manualStep = 'plan'">
        <span class="stepNum">1</span>故事
      </button>
      <span class="stepLine" aria-hidden="true"></span>
      <button type="button" class="stepPill" :aria-current="activeStep === 'produce' ? 'step' : undefined" @click="manualStep = 'produce'">
        <span class="stepNum">2</span>拍摄
        <small v-if="readyOrAdoptedCount && shots.length > 1">{{ readyOrAdoptedCount }}/{{ shots.length }}</small>
      </button>
      <span class="stepLine" aria-hidden="true"></span>
      <button type="button" class="stepPill" :aria-current="activeStep === 'cinema' ? 'step' : undefined"
        :disabled="!adoptedCount && !activeExportInfo" @click="manualStep = 'cinema'">
        <span class="stepNum">3</span>成片
      </button>
    </nav>

    <section v-if="activeStep === 'plan'" class="stagePanel">
      <!-- 自动构思故事中 -->
      <div v-if="planningStory" class="planningCard">
        <div class="bigSpinner"></div>
        <h3>AI 导演正在为你构思完整故事与主角设定…</h3>
        <p>正在使用你的编剧模型安排故事节奏和主角外观，尚未提交视频任务。</p>
      </div>

      <template v-else>
        <article class="heroCard">
          <div class="heroTop">
            <h2>故事草稿<span>{{ totalSeconds }} 秒<template v-if="shots.length > 1"> · {{ shots.length }} 段</template></span></h2>
            <div class="quickTags">
              <label class="pillSelect" title="切换整部短片画风">
                <select aria-label="画风" :value="production.styleId" @change="emit('changeStyle', ($event.target as HTMLSelectElement).value)">
                  <option v-for="preset in STORY_STYLE_PRESETS" :key="preset.id" :value="preset.id">{{ preset.shortLabel }}</option>
                </select>
              </label>
              <label class="pillSelect" title="切换成片横竖屏">
                <select aria-label="画幅" :value="production.ratio" @change="emit('changeRatio', ($event.target as HTMLSelectElement).value as StoryProductionConfig['ratio'])">
                  <option value="9:16">竖屏 9:16</option>
                  <option value="16:9">横屏 16:9</option>
                  <option value="1:1">方形 1:1</option>
                </select>
              </label>
            </div>
          </div>
          <div v-if="targetSeconds && Math.abs(targetSeconds - totalSeconds) >= 2" class="inlineAlert warn">目标时长 {{ targetSeconds }} 秒，当前 {{ totalSeconds }} 秒。</div>
          <ol ref="outline" class="outlineList">
            <li v-for="(shot, idx) in visibleShots" :key="shot.id">
              <button type="button" :aria-label="`修改第 ${idx + 1} 段`" @click="openQuickEdit(shot.id)">
                <span v-if="shots.length > 1" class="idxBadge">{{ String(shot.shotNumber || idx + 1).padStart(2, '0') }}</span>
                <span class="outlineText">
                  {{ formatSimpleShotCaption(shot.visual, '点此补充画面') }}
                  <small v-if="shot.dialogue">{{ shot.dialogue }}</small>
                  <small v-if="shot.userEdited" class="editedBadge" title="更换创意时会默认保留">已手动修改</small>
                </span>
                <span v-if="shots.length > 1" class="secBadge">{{ shot.durationSeconds }} 秒</span>
                <icon-pencil :size="16" aria-hidden="true" />
              </button>
            </li>
          </ol>

          <div class="heroQuickActions">
            <button v-if="shots.length > 3" type="button" class="textAction" :aria-expanded="fullStory" @click="fullStory = !fullStory">
              {{ fullStory ? "收起" : `展开其余 ${shots.length - 3} 段` }}
            </button>
            <button v-if="shots.length === 1 && !languageModels.length" type="button" class="textAction" @click="openQuickEdit(shots[0]!.id)">
              <icon-pencil :size="16" />修改故事
            </button>
            <button v-else type="button" class="textAction" :aria-expanded="adjustingStory" @click="adjustingStory = !adjustingStory">
              <icon-adjustments-horizontal :size="16" />调整故事
            </button>
            <button v-if="!assets.length" type="button" class="textAction" @click="emit('openAssets')">
              <icon-photo :size="16" />添加参考图
            </button>
            <button v-if="selectedVideoModel || hasShootingActivity" type="button" class="textAction" @click="emit('startPreview')">
              <icon-player-play :size="16" />本地预演
            </button>
          </div>

          <div v-if="adjustingStory" class="adjustments">
            <div v-if="languageModels.length" class="writerChoice">
              <label v-if="languageModels.length > 1 || !selectedWriter" class="pillSelect">
                <span>编剧</span>
                <select v-model="selectedTextModelKey" :disabled="planningStory">
                  <option v-if="!selectedWriter" disabled :value="selectedTextModelKey">原模型不可用，请重选</option>
                  <option v-for="m in languageModels" :key="getNodeModelKey(m)" :value="getNodeModelKey(m)">
                    {{ m.providerLabel || m.providerId }} · {{ m.label }}
                  </option>
                </select>
              </label>
              <span v-if="selectedWriter">AI 改稿将使用 {{ selectedWriter.providerLabel || selectedWriter.providerId }} 的模型额度</span>
            </div>
            <div class="sectionBtns">
              <el-button v-if="canTrimToCompactDuration" @click="applyCompactDuration">精简到 {{ recommendedDurationInfo.seconds }} 秒</el-button>
              <template v-if="shots.length >= 2">
                <el-button :disabled="planningStory || (!!languageModels.length && !selectedWriter)" @click="handleQuickSwitchEnding()">
                  {{ languageModels.length ? "AI 换个结尾" : "换个结尾" }}
                </el-button>
                <el-button :disabled="planningStory || (!!languageModels.length && !selectedWriter)" @click="handleQuickSwitchEnding('funnier')">
                  {{ languageModels.length ? "AI 让结尾更有趣" : "让结尾更有趣" }}
                </el-button>
              </template>
              <el-button v-if="languageModels.length" :disabled="!selectedWriter" @click="runAutoExpand">
                <icon-sparkles :size="15" />AI 润色全片
              </el-button>
              <button v-else type="button" class="textAction" @click="emit('openLanguageSettings')">设置 AI 编剧</button>
            </div>
          </div>
          <div v-if="planError" class="inlineAlert warn" role="alert">{{ planError }}</div>

          <!-- 创意调整后的版本保护条（关闭重开项目仍可一键恢复修改前版本） -->
          <div v-if="storyRevisions.length" class="revisionRestoreBar">
            <span>
              已保存「{{ storyRevisions[storyRevisions.length - 1]!.label }}」的草稿
            </span>
            <div class="revBtns">
              <button
                type="button"
                class="tinyBtn primary"
                @click="emit('restoreRevision', storyRevisions[storyRevisions.length - 1]!.id)"
              >
                恢复上一版
              </button>
              <select
                v-if="storyRevisions.length > 1"
                class="revSelect"
                aria-label="选择要恢复的历史版本"
                @change="onPickRevision($event)"
              >
                <option value="">恢复其他历史版本…</option>
                <option v-for="rev in [...storyRevisions].reverse()" :key="rev.id" :value="rev.id">
                  {{ rev.label }}（{{ rev.shots.length }} 段）
                </option>
              </select>
            </div>
          </div>
        </article>

        <details v-if="assets.length" class="referencePanel">
          <summary>
            参考图 · 已添加 {{ assets.length - missingAssets.length }}/{{ assets.length }}
            <span v-if="batchAssetRunning">正在生成…</span>
          </summary>
          <div class="lookbookCard">
            <p v-if="missingAssets.length">
              上传照片可帮助主角保持一致，也可以直接试拍。
              <span v-if="imageModel">AI 生图会使用 {{ imageModel.providerLabel || imageModel.providerId }} 的额度。</span>
            </p>
            <div class="sectionBtns">
              <el-button
                v-if="missingAssets.length && imageModel"
                :loading="batchAssetRunning"
                @click="handleGenerateAllLooks"
              >
                <icon-sparkles :size="15" />{{ batchAssetRunning ? '正在生成定妆照…' : `生成缺少的 ${missingAssets.length} 张` }}
              </el-button>
              <el-button v-else-if="missingAssets.length && !imageModel" @click="emit('openMediaSettings')">
                设置生图模型
              </el-button>
              <button type="button" class="textAction" @click="emit('openAssets')">管理参考图</button>
            </div>
            <div class="lookGrid">
              <div v-for="asset in assets" :key="asset.id" class="lookTile">
                <div class="lookPreview">
                  <button v-if="asset.image" type="button" class="imgBtn" title="点击查看大图" @click="openLightbox(asset)">
                    <img :src="files.thumbnailUrl(asset.image, 512)" :alt="asset.name" />
                  </button>
                  <div v-else class="blankPreview">
                    <div v-if="isAssetBusy(asset.id)" class="miniSpin"></div>
                    <span v-else>{{ Array.from(asset.name)[0] || '角' }}</span>
                    <small>{{ assetStatusLabel(asset.id) }}</small>
                  </div>
                  <span class="kindBadge" :class="asset.kind">{{ ASSET_KIND_LABELS[asset.kind] }}</span>
                </div>
                <div class="lookBody">
                  <strong>{{ asset.name }}</strong>
                  <p>{{ asset.lockedTraits || asset.description || (imageModel ? '可生成或上传参考图' : '可上传参考图') }}</p>
                  <div class="lookBtns">
                    <button
                      v-if="imageModel"
                      type="button"
                      class="tinyBtn"
                      :disabled="isAssetBusy(asset.id) || batchAssetRunning"
                      @click="handleSingleLook(asset)"
                    >
                      {{ isAssetBusy(asset.id) ? '生成中…' : asset.image ? '换个样子' : '生成样子' }}
                    </button>
                    <button
                      type="button"
                      class="tinyBtn"
                      :disabled="isAssetBusy(asset.id) || batchAssetRunning"
                      @click="triggerAssetUpload(asset.id)"
                    >
                      传照片
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </details>

        <footer class="stageActionBar">
          <div class="actionLeft">
            <span v-if="hasShootingActivity">已有拍摄记录，可接着上次的进度继续。</span>
            <span v-else-if="!selectedVideoModel">本地预演不消耗额度。生成新画面需绑定视频模型。</span>
            <span v-else>{{ selectedVideoModel.label }} · 提交前可确认画质和时长</span>
          </div>
          <div class="actionRight">
            <el-button v-if="remainingShotIds.length" :loading="uploading" :title="importHint" @click="emit('importVideos')">导入视频</el-button>
            <el-button v-if="hasShootingActivity || !trialShot" type="primary" size="large" @click="goTrialStep">查看拍摄进度</el-button>
            <template v-else-if="!selectedVideoModel">
              <el-button @click="emit('openMediaSettings')">绑定模型</el-button>
              <el-button type="primary" size="large" @click="emit('startPreview')"><icon-player-play :size="16" />本地预演</el-button>
            </template>
            <el-button v-else type="primary" size="large" @click="startShootTrial">
              <icon-movie :size="17" />{{ trialLabel }}
            </el-button>
          </div>
        </footer>
      </template>
    </section>

    <!-- ==================== 第 2 步：试拍与全片生成 ==================== -->
    <section v-else-if="activeStep === 'produce'" class="stagePanel">
      <div v-if="videoModels.length" class="tierSummaryStrip">
        <label v-if="videoModels.length > 1 || !selectedVideoModel" class="pillSelect">
          <span>视频模型</span>
          <select :value="selectedVideoModel ? getNodeModelKey(selectedVideoModel) : ''" :disabled="!!runningCount || !!queuedCount"
            @change="emit('changeModelKey', ($event.target as HTMLSelectElement).value)">
            <option disabled value="">原模型不可用，请重新选择</option>
            <option v-for="model in videoModels" :key="getNodeModelKey(model)" :value="getNodeModelKey(model)">
              {{ model.providerLabel || model.providerId }} · {{ model.label }}
            </option>
          </select>
        </label>
        <strong v-else>{{ selectedVideoModel.providerLabel || selectedVideoModel.providerId }} · {{ selectedVideoModel.label }}</strong>
        <small>提交前可核对片段和画质，试拍满意可直接用于成片</small>
      </div>

      <!-- 上次关闭前未提交的排队清单安全恢复（完整保留画质与重拍意图；需用户确认，绝不自动扣费） -->
      <div v-if="recoverableQueueItems.length" class="recoverBanner queueRestore">
        <div class="recoverText">
          <strong>检测到上次未完成的待拍清单（共 {{ recoverableQueueItems.length }} 段{{ recoverableQueueSummary }}，尚未提交）</strong>
          <span>已保留原有画质与重拍设置。恢复后先核对模型与拍摄清单，确认才会提交。</span>
        </div>
        <div class="recoverBtns">
          <el-button type="primary" size="small" :disabled="!selectedVideoModel" @click="emit('resumeQueuedShots', [...recoverableQueueItems])">
            确认继续拍摄这 {{ recoverableQueueItems.length }} 段
          </el-button>
          <el-button size="small" @click="emit('clearRecoverableQueue')">清空待拍清单</el-button>
        </div>
      </div>

      <!-- 模型额度不足时的温和保留与本地继续入口 -->
      <div v-if="hasQuotaExhaustedError" class="recoverBanner quotaBanner">
        <div class="recoverText">
          <strong>当前视频模型额度已用完，你的创作进度与已拍好的 {{ readyOrAdoptedCount }} 段画面均已安全保存</strong>
          <span>可以继续修剪、导入视频和合成预览。请到服务商控制台查看额度，或更换模型后再补拍。</span>
        </div>
        <div class="recoverBtns">
          <el-button type="primary" size="small" @click="emit('openMediaSettings')">管理模型 Key</el-button>
          <el-button v-if="remainingShotIds.length" size="small" :loading="uploading" @click="emit('importVideos')">导入本地视频补齐</el-button>
          <el-button v-if="adoptedCount > 0" size="small" @click="manualStep = 'cinema'">先预览已拍 {{ adoptedCount }} 段</el-button>
        </div>
      </div>

      <!-- 存在待核对/未完成任务时的清晰提示（绝不把未提交/待复查误报为全部拍齐） -->
      <div v-if="pendingRecoverIds.length && !runningCount && !queuedCount" class="recoverBanner">
        <div class="recoverText">
          <strong>已完成 {{ adoptedCount }}/{{ shots.length }} 段，另有 {{ pendingRecoverIds.length }} 段待核对原任务</strong>
          <span>上次提交时可能因服务繁忙或网络中断未回传结果。已拍好的画面已完整保留，先复查原任务，不会重新提交。</span>
        </div>
        <div class="recoverBtns">
          <el-button type="primary" size="small" @click="recoverAllPending">一键核对这 {{ pendingRecoverIds.length }} 段</el-button>
          <el-button v-if="adoptedCount > 0" size="small" @click="manualStep = 'cinema'">先看已拍 {{ adoptedCount }} 段预览</el-button>
        </div>
      </div>

      <!-- 拍摄中全局状态条：实时跳秒 + 云端心跳 + 阶段提示，不再死卡 6% -->
      <div v-if="runningCount || queuedCount" class="liveProgressCard">
        <div class="progHead">
          <div>
            <div class="liveTitleRow">
              <span class="pulseDot" :class="{ stale: isHeartbeatStale }"></span>
              <strong>{{ paused ? '已暂停后续拍摄' : isHeartbeatStale ? '正在等待任务状态更新…' : '正在处理拍摄任务' }} · 进行中 {{ runningCount }} 段，排队 {{ queuedCount }} 段</strong>
            </div>
            <p>
              已出片 {{ readyOrAdoptedCount }}/{{ shots.length }} 段。进度按耗时估算，实际状态见下方任务。完成后自动保存。
            </p>
          </div>
          <el-button size="small" @click="emit('togglePause')">
            {{ paused ? '继续排队拍摄' : '暂停后续新任务' }}
          </el-button>
        </div>
        <el-progress :percentage="overallShootPercent" :strokeWidth="10" striped stripedFlow :duration="18" />
        <div v-if="activeTaskRows.length" class="activeTaskList">
          <div v-for="task in activeTaskRows" :key="task.shotId" class="activeTaskRow">
            <span class="taskShotTag">第 {{ task.shotNumber }} 段</span>
            <span class="taskMsg">{{ task.message }}</span>
            <span v-if="task.waiting" class="taskMeta">
              尚未提交
              <el-button link type="primary" @click="emit('cancelShot', task.shotId)">取消排队</el-button>
            </span>
            <span v-else class="taskMeta">
              <template v-if="task.modelShort">{{ task.modelShort }} · </template>
              已耗时 <b>{{ task.elapsedText }}</b>
              <template v-if="task.cloudTaskShort"> · 云端单号 {{ task.cloudTaskShort }}</template>
              <template v-if="task.heartbeatText"> · {{ task.heartbeatText }}</template>
            </span>
          </div>
        </div>
      </div>

      <!-- 代表片段大屏试看区（单段试拍回来时优先放大展示） -->
      <article v-if="spotlightShot && spotlightVersion" class="spotlightCard">
        <div class="spotMedia">
          <videoPlayer
            :key="spotlightVersion.id"
            class="spotVideo"
            :trimStart="canTrimSpotlight ? spotlightShot.trimStartSeconds : undefined"
            :trimEnd="canTrimSpotlight ? spotlightShot.trimEndSeconds : undefined"
            :active="active"
            :src="files.mediaUrl(spotlightVersion.path)"
            :label="`第 ${spotlightNumber} 段视频`"
          />
        </div>
        <div class="spotInfo">
          <div class="spotTags">
            <span class="pill ok">第 {{ spotlightNumber }} 段已出片</span>
            <span v-if="spotlightHasUnreviewedNew" class="pill newTake">刚拍出新版待对比</span>
            <button
              v-if="spotlightVersion.review"
              type="button"
              class="pill pillClickable"
              :class="spotlightVersion.review.verdict"
              title="点击查看审片详情或重试体检"
              @click="emit('openReview')"
            >
              {{
                spotlightVersion.review.verdict === 'pass'
                  ? '技术检查通过'
                  : spotlightVersion.review.verdict === 'incomplete'
                    ? '未完成画面检查 · 点此重检'
                    : spotlightVersion.review.verdict === 'fail'
                      ? `发现 ${spotlightVersion.review.issues.length} 处问题`
                      : `发现 ${spotlightVersion.review.issues.length} 处提醒`
              }}
            </button>
          </div>
          <!-- 重拍出新版本时，清晰展示新旧版本快速对比与一键决定 -->
          <div v-if="spotlightCompareBanner" class="compareBanner">
            <div class="compareText">
              <strong>新拍出版本 {{ spotlightCompareBanner.latestIdx }}（当前成片仍用版本 {{ spotlightCompareBanner.adoptedIdx }}）</strong>
              <span>正在优先播放新版方便对比，可随时切换看旧版再决定用哪一版。</span>
            </div>
            <div class="compareBtns">
              <button
                type="button"
                class="tinyBtn"
                :class="{ primary: spotlightVersion.id === spotlightCompareBanner.adoptedId }"
                @click="viewingVersionId = spotlightCompareBanner.adoptedId"
              >
                看旧版 v{{ spotlightCompareBanner.adoptedIdx }}
              </button>
              <button
                type="button"
                class="tinyBtn"
                :class="{ primary: spotlightVersion.id === spotlightCompareBanner.latestId }"
                @click="viewingVersionId = spotlightCompareBanner.latestId"
              >
                看新版 v{{ spotlightCompareBanner.latestIdx }}
              </button>
              <button
                type="button"
                class="tinyBtn accent"
                @click="adoptComparedVersion(spotlightShot.id, spotlightCompareBanner.latestId)"
              >
                改用新版 v{{ spotlightCompareBanner.latestIdx }}
              </button>
              <button
                type="button"
                class="tinyBtn"
                @click="keepAdoptedVersion(spotlightShot.id, spotlightCompareBanner.adoptedId, spotlightCompareBanner.latestId)"
              >
                保留旧版
              </button>
            </div>
          </div>
          <div v-if="spotlightShot.versions && spotlightShot.versions.length > 1" class="versionPicker">
            <button
              v-for="(version, idx) in spotlightShot.versions"
              :key="version.id"
              type="button"
              class="tinyBtn"
              :class="{ primary: version.id === spotlightVersion.id }"
              :aria-pressed="version.id === spotlightVersion.id"
              @click="viewingVersionId = version.id"
            >
              版本 {{ idx + 1 }}{{ version.id === spotlightShot.adoptedVersionId ? ' · 已选' : idx === spotlightShot.versions.length - 1 ? ' · 最新' : '' }}
            </button>
          </div>
          <h3>{{ spotlightAdopted ? '这段已加入成片' : spotlightShot.adoptedVersionId ? '正在对比新旧版本，成片仍保留已选版本' : '看看这段效果满意吗？' }}</h3>
          <p class="spotDesc">{{ formatSimpleShotCaption(spotlightShot.visual) }}</p>
          <p v-if="spotlightVersion.review?.summary" class="spotReview">{{ spotlightVersion.review.summary }}</p>

          <!-- 零成本首尾裁切（开头空景或结尾动作瑕疵先免费剪掉，不必急着花钱重拍） -->
          <div v-if="canTrimSpotlight" class="trimBox">
            <div class="trimMeta">
              <strong>修剪首尾 · 保留 {{ spotlightUsableSeconds }} 秒</strong>
              <span v-if="spotlightShot.trimStartSeconds || spotlightShot.trimEndSeconds">
                试看范围 {{ spotlightShot.trimStartSeconds || 0 }} – {{ seconds(spotlightRawSeconds - (spotlightShot.trimEndSeconds || 0)) }} 秒，重新合成后生效
              </span>
              <span v-else>剪掉空镜或多余动作，保留原视频，随时可恢复。</span>
            </div>
            <div class="trimBtns">
              <button type="button" class="tinyBtn" :disabled="spotlightUsableSeconds <= 1 || (spotlightShot.trimStartSeconds || 0) >= 15" @click="nudgeSpotlightTrim('start')">剪开头 0.5 秒</button>
              <button type="button" class="tinyBtn" :disabled="spotlightUsableSeconds <= 1 || (spotlightShot.trimEndSeconds || 0) >= 15" @click="nudgeSpotlightTrim('end')">剪结尾 0.5 秒</button>
              <button v-if="spotlightShot.trimStartSeconds || spotlightShot.trimEndSeconds" type="button" class="tinyBtn" @click="resetSpotlightTrim">恢复原长</button>
            </div>
          </div>

          <div class="spotActions">
            <el-button
              v-if="!spotlightAdopted && !canTrimSpotlight"
              type="primary"
              @click="emit('adoptVersion', { shotId: spotlightShot.id, versionId: spotlightVersion.id })"
            >
              选用这个版本
            </el-button>
            <el-button
              v-else-if="!spotlightAdopted && selectedVideoModel && remainingShotIds.length"
              type="primary"
              size="large"
              @click="adoptSpotlightAndShootRest"
            >
              满意！采用这段并拍完剩下 {{ remainingShotIds.length }} 段
            </el-button>
            <el-button
              v-else-if="!spotlightAdopted && pendingRecoverIds.length"
              type="primary"
              size="large"
              @click="adoptSpotlightAndRecoverRest"
            >
              满意！采用这段并核对剩余 {{ pendingRecoverIds.length }} 段
            </el-button>
            <el-button
              v-else-if="!spotlightAdopted && adoptedCount + 1 >= shots.length"
              type="primary"
              size="large"
              @click="adoptSpotlightAndEnterCinema"
            >
              满意！采用这段并进入影院成片
            </el-button>
            <el-button
              v-else-if="!spotlightAdopted"
              type="primary"
              size="large"
              @click="emit('adoptVersion', { shotId: spotlightShot.id, versionId: spotlightVersion.id })"
            >
              满意！采用这段画面
            </el-button>
            <el-button
              v-else-if="remainingShotIds.length && (!selectedVideoModel || spotlightVersion.source === 'uploaded')"
              type="primary"
              :title="importHint"
              :loading="uploading"
              @click="emit('importVideos')"
            >
              继续导入视频
            </el-button>
            <el-button
              v-else-if="remainingShotIds.length"
              type="primary"
              size="large"
              @click="startShootRemaining"
            >
              确认补拍剩余 {{ remainingShotIds.length }} 段
            </el-button>
            <el-button
              v-else-if="pendingRecoverIds.length"
              type="primary"
              size="large"
              @click="recoverAllPending"
            >
              核对剩余 {{ pendingRecoverIds.length }} 段待复查任务
            </el-button>
            <el-button
              v-else-if="pendingChoices.length"
              type="primary"
              size="large"
              @click="adoptAllPending"
            >
              采用其余 {{ pendingChoices.length }} 段已出片画面
            </el-button>
            <el-button
              v-else-if="allAdopted"
              type="primary"
              size="large"
              @click="manualStep = 'cinema'"
            >
              全部拍齐！去影院合成成片 →
            </el-button>
            <el-button
              v-else
              type="primary"
              size="large"
              @click="manualStep = 'cinema'"
            >
              先看已拍 {{ adoptedCount }}/{{ shots.length }} 段预览 →
            </el-button>

            <el-button
              v-if="spotlightAdopted && !allAdopted && (remainingShotIds.length || pendingRecoverIds.length)"
              @click="manualStep = 'cinema'"
            >
              先看已拍 {{ adoptedCount }} 段预览
            </el-button>
            <el-button @click="openQuickEdit(spotlightShot.id)">
              修改这段内容
            </el-button>
            <el-button v-if="selectedVideoModel" @click="emit('requestGenerate', { shotIds: [spotlightShot.id], forceIncludeAdopted: true, quality: effectiveQuality })">
              重拍这一段
            </el-button>
            <el-button v-if="spotlightVersion.review && spotlightVersion.review.verdict !== 'pass'" @click="emit('openReview')">
              {{ spotlightVersion.review.verdict === 'incomplete' ? '重试审片体检' : '查看审片建议' }}
            </el-button>
          </div>
        </div>
      </article>

      <!-- 还没有任何已拍片段时：引导一键试拍 -->
      <article v-else-if="!hasShootingActivity && trialShot" class="emptyShootCard">
        <h3>{{ selectedVideoModel ? '先看一次效果' : '用已有视频做成片' }}</h3>
        <p v-if="selectedVideoModel">{{ trialCaption }}<template v-if="shots.length > 1"> · {{ trialReason }}</template></p>
        <p v-else>{{ importHint }} 也可以先免费预演故事。</p>
        <div class="emptyShootBtns">
          <el-button :type="selectedVideoModel ? 'default' : 'primary'" size="large" :loading="uploading" :title="importHint" @click="emit('importVideos')">导入已有视频</el-button>
          <el-button v-if="!selectedVideoModel" size="large" @click="emit('startPreview')">免费预演</el-button>
          <el-button v-if="selectedVideoModel" type="primary" size="large" @click="startShootTrial">
            <icon-movie :size="17" />{{ trialLabel }}
          </el-button>
          <el-button v-if="selectedVideoModel && remainingShotIds.length > 1" size="large" @click="startShootRemaining">
            拍摄全部 {{ remainingShotIds.length }} 段
          </el-button>
          <el-button v-if="!selectedVideoModel" size="large" @click="emit('openMediaSettings')">
            绑定模型 Key
          </el-button>
        </div>
      </article>

      <!-- 全片各段可视胶片条（可随时点击任意一段播放、采纳或单段补拍/复查） -->
      <article v-if="hasShootingActivity || shots.length > 1" class="filmstripCard">
        <div class="sectionHead">
          <div>
            <h3>拍摄进度 · {{ readyOrAdoptedCount }}/{{ shots.length }}</h3>
            <p v-if="pendingRecoverIds.length">复查只会查询原任务，不会重复提交。</p>
          </div>
          <div class="sectionBtns">
            <el-button
              v-if="pendingChoices.length"
              size="small"
              type="success"
              plain
              @click="adoptAllPending"
            >
              全部采用待选片段 ({{ pendingChoices.length }})
            </el-button>
            <el-button
              v-if="adoptedCount > 0"
              size="small"
              type="primary"
              @click="manualStep = 'cinema'"
            >
              {{ adoptedCount === shots.length ? '去合成 →' : `预览已选 ${adoptedCount} 段 →` }}
            </el-button>
          </div>
        </div>

        <div class="stripGrid">
          <div
            v-for="(shot, idx) in shots"
            :key="shot.id"
            class="stripTile"
            :class="{ selected: spotlightShot?.id === shot.id, adopted: !!adoptedVideoVersion(shot) }"
            @click="showSpotlight(shot)"
          >
            <div class="tileHead">
              <strong>第 {{ shot.shotNumber || idx + 1 }} 段</strong>
              <span class="miniStatus" :class="tileState(shot).tone">{{ tileState(shot).label }}</span>
            </div>
            <p class="tileText">{{ formatSimpleShotCaption(shot.visual) }}</p>
            <p v-if="runtime[shot.id]?.status === 'failed' && runtime[shot.id]?.error" class="tileErr">
              {{ runtime[shot.id]?.error }}
            </p>
            <div class="tileFooter" @click.stop>
              <template v-if="isShotBusy(shot.id)">
                <small class="liveTileStatus">
                  <span class="miniPulse"></span>
                  {{ runtime[shot.id]?.message || '云端渲染中…' }}
                  <b v-if="shotElapsedLabel(shot.id)"> · {{ shotElapsedLabel(shot.id) }}</b>
                </small>
                <button type="button" class="tinyBtn" @click="emit('cancelShot', shot.id)">取消</button>
              </template>
              <template v-else-if="shot.pendingTaskId">
                <button type="button" class="tinyBtn primary" @click="emit('recoverShot', shot.id)">复查原任务</button>
              </template>
              <template v-else-if="latestVersion(shot) && !adoptedVideoVersion(shot)">
                <button type="button" class="tinyBtn primary" @click="emit('adoptVersion', { shotId: shot.id, versionId: latestVersion(shot)!.id })">
                  采用这段
                </button>
                <button v-if="selectedVideoModel" type="button" class="tinyBtn" @click="emit('requestGenerate', { shotIds: [shot.id], forceIncludeAdopted: true, quality: effectiveQuality })">
                  重拍
                </button>
              </template>
              <template v-else-if="adoptedVideoVersion(shot)">
                <small>{{ adoptedVideoVersion(shot)?.durationSeconds ? `${adoptedVideoVersion(shot)!.durationSeconds}s` : '已采纳' }}</small>
                <button v-if="selectedVideoModel" type="button" class="tinyBtn" @click="emit('requestGenerate', { shotIds: [shot.id], forceIncludeAdopted: true, quality: effectiveQuality })">
                  重拍
                </button>
              </template>
              <template v-else>
                <button v-if="selectedVideoModel" type="button" class="tinyBtn primary" @click="emit('requestGenerate', { shotIds: [shot.id], forceIncludeAdopted: false, quality: effectiveQuality })">
                  拍这段
                </button>
                <button type="button" class="tinyBtn" :disabled="uploading" @click="emit('uploadShotVideo', shot.id)">导入视频</button>
              </template>
            </div>
          </div>
        </div>
      </article>
    </section>

    <!-- ==================== 第 3 步：成片影院与一句话修改 ==================== -->
    <section v-else class="stagePanel">
      <!-- 大屏成片影院 -->
      <article class="cinemaCard">
        <div class="cinemaHeader">
          <h2>{{ allAdopted ? '成片预览' : `已选 ${adoptedCount}/${shots.length} 段` }}</h2>
          <div class="cinemaTools">
            <el-button size="small" @click="emit('openReview')">
              <icon-eye-check :size="15" />审片<span v-if="reviewAlertCount" class="inlineBadge">{{ reviewAlertCount }}</span>
            </el-button>
            <el-button size="small" :disabled="autoAssembling || !adoptedCount" @click="emit('openExportDialog')">
              合成设置
            </el-button>
          </div>
        </div>

        <div v-if="!activeExportInfo && singleClip && !autoAssembling" class="cinemaPlayerWrap">
          <videoPlayer :key="singleClip.id" class="cinemaVideo" :active="active" :src="files.mediaUrl(singleClip.path)" label="已选原片" />
        </div>
        <div v-if="assembleError" class="inlineAlert danger" role="alert">{{ assembleError }}</div>
        <div v-if="autoAssembling" class="assemblePrompt" role="status">
          <div class="assemblingState">
            <strong>{{ assembleStage }}</strong>
            <el-progress :percentage="assemblePercent" :strokeWidth="10" />
            <p>请保持作品打开。{{ activeExportInfo ? '上次导出仍可播放。' : '完成后就能在这里播放。' }}</p>
          </div>
        </div>
        <template v-else>
          <label v-if="voiceCandidates.length" class="voiceChoice">
            <input type="checkbox" v-model="addVoice" />
            为 {{ voiceCandidates.length }} 段台词补配音（使用{{ audioModel?.providerLabel || audioModel?.providerId }}的配音额度）。不勾选则沿用现有音轨。
          </label>
          <div v-if="!activeExportInfo || needsUpdate" class="cutNotice" role="status">
            <div>
              <strong>{{ !activeExportInfo ? (singleClip ? '已选原片' : allAdopted ? '已选好全部片段' : '预览已选片段')
                : !activeExportInfo.editKey ? '下方是上次导出，尚未核对剪辑版本' : '剪辑已更新，下方仍是上次导出' }}</strong>
              <p v-if="adoptedCount">
                <template v-if="!allAdopted">另有 {{ shots.length - adoptedCount }} 段未加入。</template>{{ cleanShort ? '不加片头和配乐。' : '自动加片头和配乐。' }}{{ cutSummary }}合成后约 {{ quickTimeline.totalSeconds }} 秒。
              </p>
              <p v-else>先选用一段视频，就能重新合成。</p>
            </div>
            <div class="cutActions">
              <el-button type="primary" :disabled="!adoptedCount" @click="runOneClickAssemble">
                {{ activeExportInfo ? '更新' : '合成' }}{{ allAdopted ? '视频' : '预览' }}
              </el-button>
              <el-button v-if="!singleClip || activeExportInfo" :disabled="!adoptedCount" @click="emit('startPreview', 'cut')">
                <icon-player-play :size="16" />试看当前剪辑
              </el-button>
            </div>
          </div>
        </template>

        <div v-if="activeExportInfo && exportedVideoUrl" class="cinemaPlayerWrap">
          <videoPlayer :key="activeExportInfo.mp4Path" class="cinemaVideo" :active="active && !autoAssembling" :src="exportedVideoUrl" :label="exportLabel" />
          <div class="downloadBar">
            <div class="downloadMeta">
              <img v-if="coverPath" class="coverThumb" :src="files.mediaUrl(coverPath)" alt="作品封面" />
              <div>
                <strong>{{ exportLabel }}</strong>
                <small :title="activeExportInfo.mp4Path">
                  {{ activeExportInfo.measuredDuration ? seconds(activeExportInfo.measuredDuration) + ' 秒' : 'MP4' }}{{ projectCoverPath ? ' · 已选作品封面' : '' }}
                </small>
              </div>
            </div>
            <div class="downloadBtns">
              <el-button :type="needsUpdate ? 'default' : 'primary'" @click="downloadFinalMp4">
                <icon-download :size="16" />{{ needsUpdate ? '下载上次导出' : activeExportInfo.isPreview ? '下载预览 MP4' : '下载视频 MP4' }}
              </el-button>
              <el-button v-if="coverPath" @click="downloadFinalCover">下载封面 PNG</el-button>
              <el-button v-if="!allAdopted" @click="manualStep = 'produce'">返回查看剩余 {{ shots.length - adoptedCount }} 段</el-button>
              <el-button v-if="!needsUpdate" :loading="autoAssembling" @click="runOneClickAssemble">重新合成</el-button>
            </div>
          </div>
        </div>
      </article>

      <!-- 发布级智能封面工坊（6 帧初筛 + 3 版推荐 + 多平台 9:16/3:4/1:1 导出 + 发布文案） -->
      <storyCoverStudioPanel
        v-if="adoptedCount > 0"
        :title="title"
        :ratio="production.ratio"
        :files="files"
        :hasReadyClips="adoptedCount > 0"
        :hasVisionModel="hasVisionLanguageModel"
        :onRecommendCovers="(useVision) => onRecommendCovers({ title, summary: displaySummary, source, useVision })"
        :onSaveProjectCover="onSaveProjectCover"
        :projectCoverPath="projectCoverPath"
      />

      <details v-if="languageModels.length" class="referencePanel">
        <summary>AI 局部改稿</summary>
        <article class="reviseCard">
          <div class="sectionHead">
            <p>改稿使用编剧模型额度，确认重拍前保留原片。</p>
            <label v-if="languageModels.length > 1 || !selectedWriter" class="pillSelect" title="选择用于改片的文本模型">
              <span>编剧模型</span>
              <select v-model="selectedTextModelKey" :disabled="revising">
                <option v-if="!selectedWriter" disabled :value="selectedTextModelKey">原模型不可用，请重选</option>
                <option v-for="m in languageModels" :key="getNodeModelKey(m)" :value="getNodeModelKey(m)">
                  {{ m.providerLabel ? `${m.providerLabel} · ${m.label}` : m.label }}
                </option>
              </select>
            </label>
          </div>

          <div class="reviseChips">
            <button
              v-for="chip in quickReviseChips"
              :key="chip.label"
              type="button"
              class="chipBtn"
              :disabled="revising"
              @click="reviseInput = chip.prompt"
            >
              {{ chip.label }}
            </button>
          </div>

          <div class="reviseInputRow">
            <el-input
              v-model="reviseInput"
              type="textarea"
              :rows="2"
              maxlength="240"
              placeholder="例如，把第 2 段改成雨夜冷光"
              :disabled="revising"
            />
            <el-button
              type="primary"
              size="large"
              :loading="revising"
              :disabled="!reviseInput.trim()"
              @click="submitNaturalRevise"
            >
              {{ revising ? '分析改动中…' : '帮我局部修改' }}
            </el-button>
          </div>

          <div v-if="reviseError" class="inlineAlert danger">{{ reviseError }}</div>

          <!-- 局部修改确认卡 -->
          <div v-if="revisePlan" class="reviseDiffBox">
            <div class="diffHead">
              <strong>{{ revisePlan.summary }}</strong>
              <span class="safePill">仅涉及 {{ revisePlan.changes.length }} 段，其余片段保持不动</span>
            </div>
            <div v-for="chg in revisePlan.changes" :key="chg.shotId" class="diffRow">
              <label class="diffCheck">
                <input v-model="chg.selected" type="checkbox" />
                <strong>第 {{ chg.shotNumber }} 段</strong>
                <span>{{ chg.reason }}</span>
              </label>
              <div class="diffCompare">
                <div class="side old"><span>原来：</span>{{ chg.beforeVisual }}</div>
                <div class="side new"><span>改为：</span>{{ chg.afterVisual }}</div>
              </div>
            </div>
            <div class="diffFooter">
              <el-button @click="revisePlan = undefined">放弃修改</el-button>
              <el-button type="primary" :disabled="!revisePlan.changes.some(c => c.selected)" @click="applyReviseAndOfferReshoot">
                应用修改
              </el-button>
            </div>
          </div>

          <!-- 刚应用局部修改后，一键只重拍被改动的片段 -->
          <div v-if="lastTouchedShotIds.length && selectedVideoModel" class="reshootOffer">
            <span>已更新 {{ lastTouchedShotIds.length }} 段内容。是否只重拍刚改动的这 {{ lastTouchedShotIds.length }} 段？（其余满意片段完全保留）</span>
            <div class="offerBtns">
              <el-button size="small" type="primary" @click="reshootTouched">
                只重拍改动的 {{ lastTouchedShotIds.length }} 段
              </el-button>
              <button type="button" class="textAction" @click="lastTouchedShotIds = []">暂不重拍</button>
            </div>
          </div>
        </article>
      </details>
    </section>

    <!-- 隐藏单资产传图选择器、极简原地修改弹窗 & 大图预览灯箱 -->
    <input ref="assetUploadInput" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="onAssetFilePicked" />
    <el-dialog
      v-model="quickEditOpen"
      :title="shots.length === 1 ? '修改故事' : `修改第 ${quickEditShotNumber} 段`"
      width="min(640px, 94vw)"
      alignCenter
      appendToBody
    >
      <div v-if="quickEditShot" class="quickEditBody">
        <div class="quickEditSection">
          <label class="qeField">
            <span>画面</span>
            <el-input v-model="quickEditVisual" type="textarea" :rows="4" placeholder="写下这段画面里发生的事" :disabled="quickEditAiBusy" />
          </label>
          <div class="reviseChips">
            <button v-for="chip in quickShotEditChips" :key="chip.label" type="button" class="chipBtn"
              :disabled="quickEditAiBusy || quickEditVisual.includes(chip.localSuffix)" @click="applyQuickShotChip(chip)">
              {{ chip.label }}
            </button>
          </div>
          <label class="qeField">
            <span>台词或旁白</span>
            <el-input v-model="quickEditDialogue" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="选填" :disabled="quickEditAiBusy" />
          </label>
        </div>
        <div v-if="selectedWriter" class="quickEditSection">
          <span class="qeLabel">AI 改写会使用 {{ selectedWriter.providerLabel || selectedWriter.providerId }} 的模型额度</span>
          <div class="qePromptRow">
            <el-input v-model="quickEditInstruction" placeholder="例如，让主角的反应更出人意料" :disabled="quickEditAiBusy" />
            <el-button :loading="quickEditAiBusy" :disabled="!quickEditInstruction.trim()" @click="runQuickEditInstruction">AI 改写</el-button>
          </div>
          <p v-if="quickEditError" class="qeErr" role="alert">{{ quickEditError }}</p>
        </div>
        <div v-if="quickEditDiff" class="qeDiffPreview">
          <div class="side old"><span>原来：</span>{{ quickEditDiff.before }}</div>
          <div class="side new"><span>改为：</span>{{ quickEditDiff.after }}</div>
        </div>
      </div>
      <template #footer>
        <div class="qeFooter">
          <label v-if="quickEditShot && !quickEditShot.versions?.length && !quickEditShot.pendingTaskId" class="pillSelect">
            <span>时长</span>
            <select v-model="quickEditDuration" :disabled="quickEditAiBusy">
              <option v-for="value in quickDurations" :key="value" :value="value">{{ value }} 秒</option>
            </select>
          </label>
          <div class="qeBtns">
            <el-button @click="quickEditOpen = false">取消</el-button>
            <el-button type="primary" :disabled="!quickEditVisual.trim() || quickEditAiBusy" @click="saveQuickEdit(false)">
              保存修改
            </el-button>
            <el-button
              v-if="selectedVideoModel && quickEditShot?.versions?.length"
              type="primary"
              plain
              :disabled="!quickEditVisual.trim() || quickEditAiBusy"
              @click="saveQuickEdit(true)"
            >
              保存并只重拍这段
            </el-button>
          </div>
        </div>
      </template>
    </el-dialog>
    <el-dialog v-model="lightboxOpen" :title="lightboxAsset ? `${lightboxAsset.name} · 定妆预览` : '预览'" width="min(840px, 94vw)" alignCenter appendToBody>
      <div v-if="lightboxAsset?.image" class="lightboxBody">
        <img :src="files.mediaUrl(lightboxAsset.image)" :alt="lightboxAsset.name" />
        <p v-if="lightboxAsset.lockedTraits || lightboxAsset.description">{{ lightboxAsset.lockedTraits || lightboxAsset.description }}</p>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import {
  IconAdjustmentsHorizontal, IconDownload, IconEyeCheck, IconMovie, IconPencil, IconPhoto, IconPlayerPlay, IconSparkles,
} from "@tabler/icons-vue";
import { getNodeModelKey, type NodeAiModel, type NodeMediaModel } from "@toonflow/nodes-scaffold/nodeAi";
import saveFile from "@/lib/saveFile";
import videoPlayer from "@/components/videoPlayer.vue";
import storyCoverStudioPanel from "./storyCoverStudioPanel.vue";
import { extractCoverCandidates, type SmartCoverStudioBundle } from "../storyCoverStudio";
import { analyzeKeyframesInBrowser, transitionFramePairs } from "../storyReview";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import {
  adoptedVideoVersion,
  buildLocalDurationDraft,
  isPlainStoryIdea,
  parseStoryInput,
  recommendStoryDuration,
  storyEditKey,
  storyExportClips,
  transformLocalStoryVariation,
  voiceLines,
  formatSimpleShotCaption,
  parseStoryIdea,
  hasShotMarkers,
  hasOriginalShotTiming,
  seconds,
  type QueuedShotIntent,
  type ShotVideoVersion,
  type StoryAsset,
  type StoryDraftRevision,
  type StoryLastExport,
  type StoryProductionConfig,
  type StoryShot,
  type StoryVariationTone,
} from "../localStory";
import {
  ASSET_KIND_LABELS,
  STORY_STYLE_PRESETS,
  matchShotDuration,
  recommendPackagingPreset,
  recommendTrialShot,
  resolutionForRatio,
  type ShotQuality,
  isLikelyVisionModel,
} from "../storyProduction";
import type { AssetRuntimeInfo, ShotRuntimeInfo } from "../useStoryProduction";
import { inferDefaultKickoffSpec, type KickoffSpec, type StoryExpandPlan } from "../storyWriter";
import type { EditTarget, NaturalEditPlan } from "../storyDirector";
import { assembleStoryVideo } from "../dramaExport";
import { buildExportTimeline, type ExportAudioMode } from "../dramaEngine";
import { defaultExportPackaging } from "../storyPackaging";

const props = defineProps<{
  directory: string;
  title: string;
  active: boolean;
  uploading: boolean;
  source: string;
  storySummary: string;
  targetSeconds?: number;
  lastExport?: StoryLastExport;
  projectCoverPath?: string;
  onSaveProjectCover: (path: string) => Promise<void>;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
  files: ReturnType<typeof useWorkspaceFiles>;
  videoModels: readonly NodeMediaModel[];
  languageModels: readonly NodeAiModel[];
  selectedVideoModel?: NodeMediaModel;
  imageModel?: NodeMediaModel;
  audioModel?: NodeMediaModel;
  runtime: Readonly<Record<string, ShotRuntimeInfo | undefined>>;
  assetRuntime: Readonly<Record<string, AssetRuntimeInfo | undefined>>;
  batchAssetRunning: boolean;
  runningCount: number;
  queuedCount: number;
  recoverableQueueItems: readonly QueuedShotIntent[];
  storyRevisions: readonly StoryDraftRevision[];
  paused: boolean;
  reviewAlertCount: number;
  isShotBusy: (shotId: string) => boolean;
  onGenerateStoryPlan: (spec: KickoffSpec, modelKey: string) => Promise<StoryExpandPlan>;
  onGenerateAssetImage: (asset: StoryAsset) => Promise<string>;
  onGenerateAllMissingAssets: (onReady: (assetId: string, imagePath: string) => void) => Promise<void>;
  onGenerateDirectorEdit: (instruction: string, modelKey: string, target?: EditTarget) => Promise<NaturalEditPlan>;
  onGenerateMissingVoiceLines: (shotId: string) => Promise<{ generated: number; applied: boolean }>;
  onRecommendCovers: (options: { title: string; summary: string; source: string; useVision: boolean }) => Promise<SmartCoverStudioBundle>;
}>();

const emit = defineEmits<{
  changeStyle: [styleId: string];
  changeRatio: [ratio: StoryProductionConfig["ratio"]];
  changeModelKey: [modelKey: string];
  applyExpandPlan: [payload: { plan: StoryExpandPlan; spec: KickoffSpec; applyMode: "replace_all" | "preserve_adopted" | "target_only" }];
  applyEditPlan: [plan: NaturalEditPlan];
  updateShotContent: [payload: { shotId: string; visual?: string; dialogue?: string; durationSeconds?: number }];
  replaceLocalShots: [payload: { shots: StoryShot[]; targetSeconds?: number; revisionLabel: string }];
  restoreRevision: [revisionId: string];
  updateAssetImage: [payload: { assetId: string; image: string }];
  updateShotTrim: [payload: { shotId: string; trimStartSeconds?: number; trimEndSeconds?: number }];
  exportReady: [record: StoryLastExport];
  requestGenerate: [payload: { shotIds: string[]; forceIncludeAdopted: boolean; quality: ShotQuality }];
  resumeQueuedShots: [items: QueuedShotIntent[]];
  clearRecoverableQueue: [];
  adoptVersion: [payload: { shotId: string; versionId: string }];
  cancelShot: [shotId: string];
  recoverShot: [shotId: string];
  togglePause: [];
  uploadShotVideo: [shotId: string];
  importVideos: [];
  startPreview: [mode?: "cut"];
  openAssets: [];
  openReview: [];
  openExportDialog: [];
  openMediaSettings: [];
  openLanguageSettings: [];
}>();

const manualStep = ref<"plan" | "produce" | "cinema" | null>(null);
const planningStory = ref(false);
const planError = ref("");
const spotlightShotId = ref("");
const viewingVersionId = ref("");
const dismissedCompareLatest = ref<Record<string, string>>({});
const localEndingCycle = ref(0);
const nowTick = ref(Date.now());
let tickTimer: ReturnType<typeof setInterval> | undefined;
const lightboxOpen = ref(false);
const lightboxAssetId = ref("");
const assetUploadInput = ref<HTMLInputElement>();
const uploadAssetId = ref("");

// 极简模式全流程原地修改弹窗（绝不强跳专业分镜表）
const quickEditOpen = ref(false);
const quickEditShotId = ref("");
const quickEditVisual = ref("");
const quickEditDialogue = ref("");
const quickEditDuration = ref(5);
const quickEditInstruction = ref("");
const quickEditAiBusy = ref(false);
const quickEditError = ref("");

const quickShotEditChips = [
  { label: "动作自然", localSuffix: "发力、移动和停下自然衔接，保留惯性。" },
  { label: "节奏明快", localSuffix: "动作干脆利落，减少停顿。" },
  { label: "暖色光线", localSuffix: "柔和的暖金色逆光勾出主体轮廓。" },
] as const;

const quickEditShot = computed(() => props.shots.find(s => s.id === quickEditShotId.value));
const quickDurations = computed(() => [...new Set([5, 10, quickEditShot.value?.durationSeconds ?? 5])].sort((a, b) => a - b));
const quickEditShotNumber = computed(() => {
  if (!quickEditShot.value) return 1;
  return quickEditShot.value.shotNumber || props.shots.indexOf(quickEditShot.value) + 1;
});
const quickEditDiff = computed(() => {
  const s = quickEditShot.value;
  if (!s) return undefined;
  const before = s.visual.trim();
  const after = quickEditVisual.value.trim();
  if (!after || before === after) return undefined;
  return { before, after };
});

function openQuickEdit(shotId: string) {
  const shot = props.shots.find(s => s.id === shotId);
  if (!shot) return;
  quickEditShotId.value = shot.id;
  quickEditVisual.value = shot.visual;
  quickEditDuration.value = shot.durationSeconds;
  quickEditDialogue.value = shot.dialogue || "";
  quickEditInstruction.value = "";
  quickEditError.value = "";
  quickEditOpen.value = true;
}

function focusShot(shotId: string) {
  const shot = props.shots.find(s => s.id === shotId);
  if (!shot) return;
  manualStep.value = "produce";
  spotlightShotId.value = shot.id;
  viewingVersionId.value = "";
}

defineExpose({ openQuickEdit, focusShot });

function applyQuickShotChip(chip: (typeof quickShotEditChips)[number]) {
  if (quickEditVisual.value.includes(chip.localSuffix)) return;
  const visual = quickEditVisual.value.trim();
  quickEditVisual.value = visual + (visual && !/[。！？]$/.test(visual) ? "。" : "") + chip.localSuffix;
}

async function runQuickEditInstruction() {
  const shot = quickEditShot.value;
  const text = quickEditInstruction.value.trim();
  if (!shot || !text || quickEditAiBusy.value || !selectedWriter.value) return;
  quickEditAiBusy.value = true;
  quickEditError.value = "";
  try {
    const plan = await props.onGenerateDirectorEdit(text, selectedTextModelKey.value, {
      id: shot.id, visual: quickEditVisual.value.trim(), dialogue: quickEditDialogue.value.trim(), durationSeconds: quickEditDuration.value,
    });
    if (!quickEditOpen.value || quickEditShotId.value !== shot.id) return;
    const matched = plan.changes.find(c => c.shotId === shot.id);
    if (!matched) throw new Error("未生成针对本段的改写结果，可以直接编辑下方文案");
    quickEditVisual.value = matched.afterVisual;
    quickEditDialogue.value = matched.afterDialogue;
  } catch (error) {
    if (!quickEditOpen.value || quickEditShotId.value !== shot.id) return;
    quickEditError.value = error instanceof Error ? error.message : "AI 改写失败，你可以直接编辑下方画面描述";
  } finally {
    quickEditAiBusy.value = false;
  }
}

function saveQuickEdit(reshootAfter: boolean) {
  const shot = quickEditShot.value;
  if (!shot || !quickEditVisual.value.trim() || quickEditAiBusy.value) return;
  const durationChanged = !shot.versions?.length && quickEditDuration.value !== shot.durationSeconds;
  if (durationChanged || quickEditVisual.value.trim() !== shot.visual || quickEditDialogue.value.trim() !== shot.dialogue) {
    emit("updateShotContent", {
      shotId: shot.id,
      visual: quickEditVisual.value.trim(),
      dialogue: quickEditDialogue.value.trim(),
      durationSeconds: durationChanged ? quickEditDuration.value : undefined,
    });
  }
  quickEditOpen.value = false;
  if (reshootAfter && props.selectedVideoModel) {
    manualStep.value = "produce";
    spotlightShotId.value = shot.id;
    emit("requestGenerate", { shotIds: [shot.id], forceIncludeAdopted: true, quality: effectiveQuality.value });
  }
}

// 一键成片状态
const autoAssembling = ref(false);
const assemblePercent = ref(0);
const assembleStage = ref("");
const assembleError = ref("");
const addVoice = ref(false);
const voiceCandidates = computed(() => props.audioModel
  ? props.shots.filter(shot => adoptedVideoVersion(shot) && !shot.audioPath && voiceLines(shot).length)
  : []);

// 一句话局部改片状态
const reviseInput = ref("");
const revising = ref(false);
const reviseError = ref("");
const revisePlan = ref<NaturalEditPlan>();
const lastTouchedShotIds = ref<string[]>([]);
const selectedTextModelKey = ref("");

const quickReviseChips = [
  { label: "结尾再感人一点", prompt: "把最后一镜改得更温暖感人，用具体动作收尾，前面片段不动" },
  { label: "开头更有悬念", prompt: "加强第 1 镜的开场视觉悬念，让前 3 秒更抓人，其余片段不动" },
  { label: "节奏更紧凑", prompt: "把动作偏慢的片段改成更有推动力的镜头动作，保留故事原意" },
  { label: "雨夜电影冷光", prompt: "把关键转折镜改成雨夜冷蓝调光影，增强电影氛围感" },
] as const;

const totalSeconds = computed(() => seconds(props.shots.reduce((sum, s) => sum + s.durationSeconds, 0)));
const adoptedCount = computed(() => props.shots.filter(s => !!adoptedVideoVersion(s)).length);
const singleShot = computed(() => adoptedCount.value === 1 ? props.shots.find(shot => adoptedVideoVersion(shot)) : undefined);
const singleClip = computed(() => singleShot.value && adoptedVideoVersion(singleShot.value));
const cleanShort = computed(() => !!singleShot.value && (singleClip.value?.durationSeconds ?? singleShot.value.durationSeconds) <= 10);
const allAdopted = computed(() => props.shots.length > 0 && adoptedCount.value === props.shots.length);
const pendingChoices = computed(() => props.shots.filter(s => s.versions?.length && !adoptedVideoVersion(s) && !s.pendingTaskId && !props.isShotBusy(s.id)));
const pendingRecoverIds = computed(() => props.shots.filter(s => !!s.pendingTaskId && !props.isShotBusy(s.id)).map(s => s.id));
const readyOrAdoptedCount = computed(() => props.shots.filter(s => !!s.versions?.length).length);
const remainingShotIds = computed(() => props.shots.filter(s => !s.versions?.length && !s.pendingTaskId && !props.isShotBusy(s.id)).map(s => s.id));
const hasQuotaExhaustedError = computed(() =>
  Object.values(props.runtime).some(info => info?.status === "failed" && /(额度已用尽|额度上限|余额不足|insufficient_quota)/i.test(info.error || "")),
);
const recommendedDurationInfo = computed(() => recommendStoryDuration(props.source));
const canTrimToCompactDuration = computed(() => {
  if (readyOrAdoptedCount.value > 0 || props.runningCount > 0 || props.queuedCount > 0) return false;
  if (totalSeconds.value < 40 || hasShotMarkers(props.source)) return false;
  if (props.shots.some(shot => shot.userEdited || shot.pendingTaskId || shot.promptOverride || shot.startFrame || shot.endFrame ||
    shot.image || shot.audioPath || shot.voiceTakes?.length || shot.assetIds?.length)) return false;
  const parsed = parseStoryInput(props.source);
  return isPlainStoryIdea(props.source, parsed) && recommendedDurationInfo.value.seconds <= 25 && recommendedDurationInfo.value.seconds < totalSeconds.value - 10;
});
const missingAssets = computed(() => props.assets.filter(a => !a.image));
const fullStory = ref(false);
const outline = ref<HTMLOListElement>();
const visibleShots = computed(() => fullStory.value ? props.shots : props.shots.slice(0, 3));
const adjustingStory = ref(false);
const hasShootingActivity = computed(() => !!(readyOrAdoptedCount.value || props.runningCount || props.queuedCount ||
  props.recoverableQueueItems.length || props.shots.some(shot => shot.pendingTaskId || props.runtime[shot.id]?.status === "failed")));

const restoredExport = ref<StoryLastExport>();
const activeExportInfo = computed(() => props.lastExport ?? restoredExport.value);
const coverPath = computed(() => props.projectCoverPath ?? activeExportInfo.value?.coverPath);
const exportedVideoUrl = computed(() => activeExportInfo.value ? props.files.mediaUrl(activeExportInfo.value.mp4Path) : "");
const quickPackaging = computed(() => {
  const preset = recommendPackagingPreset(props.production.styleId, props.source);
  return {
    ...defaultExportPackaging(props.title),
    ...preset,
    ...(cleanShort.value ? { titleStyle: "none" as const, bgmMood: "none" as const } : {}),
    smartCuts: true,
    transitionDurationSeconds: preset.bgmMood === "light_comedy" ? 0 : preset.bgmMood === "warm_healing" ? 0.3 : 0.2,
  };
});
// 仅在极简成片中根据已缓存的审片帧判断转场。分析结果不改变原稿或手动导出的剪辑设置。
const frameCuts = ref(new Set<string>());
const framePairs = computed(() => quickPackaging.value.transitionDurationSeconds ? transitionFramePairs(props.shots) : []);
watch(() => JSON.stringify(framePairs.value), async (_, __, onCleanup) => {
  let stale = false;
  onCleanup(() => { stale = true; });
  const cuts = new Set<string>();
  frameCuts.value = new Set();
  for (const pair of framePairs.value) {
    const signals = await analyzeKeyframesInBrowser(props.directory, pair.frames).catch(() => undefined);
    if (stale) return;
    // 48×48 灰度图的平均像素变化接近全量程的五分之一时，叠化容易留下明显双影。
    if ((signals?.frameDiffs[0] ?? 0) >= 48) cuts.add(pair.shotId);
  }
  frameCuts.value = cuts;
}, { immediate: true });
const clipInputs = computed(() => storyExportClips(props.shots).map(clip =>
  frameCuts.value.has(clip.nodeId) ? { ...clip, frameMismatch: true } : clip,
));
const quickTimeline = computed(() => buildExportTimeline(clipInputs.value, false, {
  transitionOverlapSeconds: quickPackaging.value.transitionDurationSeconds,
  smartCuts: true,
}));
const cutSummary = computed(() => {
  const clips = quickTimeline.value.readyClips;
  if (clips.length < 2) return "";
  const fades = clips.filter((clip, i) => i > 0 && clip.startSeconds < clips[i - 1]!.endSeconds).length;
  if (!fades) return "片段直接衔接，保留完整节奏。";
  return fades === clips.length - 1 ? "画面之间轻柔过渡。" : "相近的画面轻柔过渡，其余片段直接衔接。";
});
const needsUpdate = computed(() => !!activeExportInfo.value
  && activeExportInfo.value.editKey !== storyEditKey(props.title, props.production.ratio, clipInputs.value));
const exportLabel = computed(() => {
  const info = activeExportInfo.value;
  if (!info?.totalShots) return "上次导出";
  const label = info.isPreview ? `片段预览（${info.readyCount}/${info.totalShots} 段）` : "完整成片";
  return needsUpdate.value ? `上次导出 · ${label}` : label;
});

const activeStep = computed<"plan" | "produce" | "cinema">(() => {
  if (manualStep.value) {
    if (manualStep.value === "cinema" && !adoptedCount.value && !activeExportInfo.value) return "produce";
    return manualStep.value;
  }
  if (props.shots.length > 0 && adoptedCount.value === props.shots.length) return "cinema";
  if (props.runningCount > 0 || props.queuedCount > 0 || props.recoverableQueueItems.length > 0 || readyOrAdoptedCount.value > 0) return "produce";
  return "plan";
});

const displaySummary = computed(() => {
  if (props.storySummary.trim()) return props.storySummary.trim();
  const raw = hasShotMarkers(props.source) ? props.source : parseStoryIdea(props.source).text;
  const cleanSource = raw.trim().replace(/\s+/g, " ");
  if (cleanSource.length <= 120) return cleanSource;
  return `${cleanSource.slice(0, 118)}…`;
});

const trialRec = computed(() => recommendTrialShot(props.shots, props.assets));
const trialShot = computed(() => props.shots[trialRec.value.index]);
const trialCaption = computed(() => formatSimpleShotCaption(trialShot.value?.visual || ""));
const importHint = computed(() => remainingShotIds.value.length <= 1
  ? "选择一个视频填入当前段落。" : `最多选择 ${remainingShotIds.value.length} 个视频，按顺序填入空白段落。`);
const trialShotNumber = computed(() => trialShot.value?.shotNumber || (trialRec.value.index >= 0 ? trialRec.value.index + 1 : 1));
const trialLabel = computed(() => {
  const shot = trialShot.value;
  if (!shot) return "试拍";
  const duration = matchShotDuration(shot.durationSeconds, props.selectedVideoModel).submitDuration;
  return (props.shots.length > 1 ? `试拍第 ${trialShotNumber.value} 段` : "试拍") + ` · ${duration} 秒`;
});
const trialReason = computed(() => trialRec.value.reason);
const recoverableQueueSummary = computed(() => {
  if (!props.recoverableQueueItems.length) return "";
  const parts: string[] = [];
  if (props.recoverableQueueItems.some(item => item.quality === "high")) parts.push("含高清画质");
  if (props.recoverableQueueItems.some(item => item.forceIncludeAdopted)) parts.push("含重拍任务");
  return parts.length ? ` · ${parts.join(" / ")}` : "";
});
function onPickRevision(event: Event) {
  const el = event.target as HTMLSelectElement;
  if (!el.value) return;
  emit("restoreRevision", el.value);
  el.value = "";
}

const effectiveQuality = computed<ShotQuality>(() => "standard");

function formatDurationClock(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(secs / 60);
  const rem = secs % 60;
  return min > 0 ? `${min}分${String(rem).padStart(2, "0")}秒` : `${rem}秒`;
}

function shotElapsedLabel(shotId: string): string {
  const started = props.runtime[shotId]?.startedAt ?? props.shots.find(s => s.id === shotId)?.pendingTaskStartedAt;
  if (!started) return "";
  return formatDurationClock(nowTick.value - started);
}

const activeTaskRows = computed(() =>
  props.shots
    .map((shot, idx) => ({ shot, idx, info: props.runtime[shot.id] }))
    .filter(({ shot }) => props.isShotBusy(shot.id))
    .map(({ shot, idx, info }) => {
      const started = info?.startedAt ?? shot.pendingTaskStartedAt ?? nowTick.value;
      const hbAge = info?.lastHeartbeatAt ? Math.max(0, Math.floor((nowTick.value - info.lastHeartbeatAt) / 1000)) : undefined;
      const rawModel = info?.modelLabel || shot.pendingTaskModel || "";
      const modelShort = rawModel.includes("·") ? rawModel.split("·").pop()!.split("（")[0]!.trim() : rawModel.split("（")[0]!.trim();
      return {
        shotId: shot.id,
        shotNumber: shot.shotNumber || idx + 1,
        waiting: info?.status === "queued",
        message: props.paused && info?.status === "queued" ? "已暂停，继续后再拍" : info?.message || "正在连接云端…",
        elapsedText: formatDurationClock(nowTick.value - started),
        modelShort,
        cloudTaskShort: info?.cloudTaskId ? info.cloudTaskId.slice(0, 14) : "",
        heartbeatText: hbAge === undefined ? "等待首次回传" : hbAge <= 5 ? "刚刚更新" : `${hbAge} 秒前更新`,
      };
    }),
);

const isHeartbeatStale = computed(() => {
  const activeInfos = props.shots.filter(s => props.isShotBusy(s.id)).map(s => props.runtime[s.id]);
  if (!activeInfos.length) return false;
  return activeInfos.some(info => info && info.status !== "queued" && nowTick.value - (info.lastHeartbeatAt ?? info.startedAt ?? nowTick.value) > 20000);
});

// 按真实已耗时估算在途镜头进度（单段从 8% 平滑爬升至 92%），避免进度条死卡在 6%
const overallShootPercent = computed(() => {
  if (!props.shots.length) return 0;
  let score = 0;
  for (const shot of props.shots) {
    if (!props.isShotBusy(shot.id)) {
      if (shot.versions?.length) score += 1;
    } else {
      const info = props.runtime[shot.id];
      if (info?.status === "queued") continue;
      if (info?.cloudStatus === "downloading") {
        score += 0.94;
      } else {
        const started = info?.startedAt ?? shot.pendingTaskStartedAt ?? nowTick.value;
        const elapsedSec = Math.max(0, (nowTick.value - started) / 1000);
        const expectedSec = (info?.modelLabel || shot.pendingTaskModel || "").includes("fast") ? 150 : 360;
        const frac = 0.08 + 0.82 * (1 - Math.exp(-elapsedSec / expectedSec));
        score += frac;
      }
    }
  }
  return Math.min(99, Math.round((score / props.shots.length) * 100));
});

watch(
  () => props.runningCount + props.queuedCount,
  activeCount => {
    if (activeCount > 0 && !tickTimer) {
      nowTick.value = Date.now();
      tickTimer = setInterval(() => { nowTick.value = Date.now(); }, 1000);
    } else if (activeCount === 0 && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = undefined;
    }
  },
  { immediate: true },
);

onScopeDispose(() => {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = undefined;
  }
});

function hasUnreviewedNewVersion(shot: StoryShot): boolean {
  if (!shot.adoptedVersionId || !shot.versions || shot.versions.length < 2) return false;
  const latest = shot.versions.at(-1);
  if (!latest || latest.id === shot.adoptedVersionId) return false;
  return dismissedCompareLatest.value[shot.id] !== latest.id;
}

const spotlightShot = computed(() => {
  if (spotlightShotId.value) {
    const found = props.shots.find(s => s.id === spotlightShotId.value);
    if (found && latestVersion(found)) return found;
  }
  const withNewReshoot = props.shots.find(s => hasUnreviewedNewVersion(s));
  if (withNewReshoot) return withNewReshoot;
  return pendingChoices.value[0] ?? props.shots.find(s => !!latestVersion(s));
});
const spotlightNumber = computed(() => {
  if (!spotlightShot.value) return 1;
  return spotlightShot.value.shotNumber || props.shots.indexOf(spotlightShot.value) + 1;
});
const spotlightVersion = computed(() => {
  const shot = spotlightShot.value;
  if (!shot) return undefined;
  if (viewingVersionId.value) {
    const picked = shot.versions?.find(v => v.id === viewingVersionId.value);
    if (picked) return picked;
  }
  // 重拍返回了更新版本时，默认优先展示最新拍出的结果方便直接对比，而不是藏在旧版本后面
  if (hasUnreviewedNewVersion(shot)) return shot.versions?.at(-1);
  return latestVersion(shot);
});
const spotlightHasUnreviewedNew = computed(() => !!spotlightShot.value && hasUnreviewedNewVersion(spotlightShot.value));
const spotlightCompareBanner = computed(() => {
  const shot = spotlightShot.value;
  if (!shot?.versions || shot.versions.length < 2 || !shot.adoptedVersionId) return undefined;
  const latest = shot.versions.at(-1)!;
  if (latest.id === shot.adoptedVersionId) return undefined;
  if (dismissedCompareLatest.value[shot.id] === latest.id && viewingVersionId.value !== latest.id) return undefined;
  const adoptedIdx = shot.versions.findIndex(v => v.id === shot.adoptedVersionId) + 1;
  if (adoptedIdx <= 0) return undefined;
  return {
    adoptedId: shot.adoptedVersionId,
    adoptedIdx,
    latestId: latest.id,
    latestIdx: shot.versions.length,
  };
});
const spotlightAdopted = computed(() => !!spotlightVersion.value && spotlightShot.value?.adoptedVersionId === spotlightVersion.value.id);
const canTrimSpotlight = computed(() => spotlightAdopted.value || (!spotlightShot.value?.adoptedVersionId && spotlightShot.value?.versions?.length === 1));

// 监听任意镜头版本数增加（如重拍完成），自动切到该镜的新版本便于立即查看与对比
const knownVersionCounts = new Map<string, number>();
watch(
  () => props.shots.map(s => `${s.id}:${s.versions?.length ?? 0}:${s.versions?.at(-1)?.id ?? ""}`).join("|"),
  () => {
    for (const shot of props.shots) {
      const count = shot.versions?.length ?? 0;
      const prev = knownVersionCounts.get(shot.id);
      if (prev !== undefined && count > prev && shot.versions?.at(-1)) {
        const newest = shot.versions.at(-1)!;
        spotlightShotId.value = shot.id;
        viewingVersionId.value = newest.id;
        if (dismissedCompareLatest.value[shot.id] === newest.id) {
          const next = { ...dismissedCompareLatest.value };
          delete next[shot.id];
          dismissedCompareLatest.value = next;
        }
      }
      knownVersionCounts.set(shot.id, count);
    }
  },
  { immediate: true },
);

function adoptComparedVersion(shotId: string, versionId: string) {
  emit("adoptVersion", { shotId, versionId });
  viewingVersionId.value = versionId;
}

function keepAdoptedVersion(shotId: string, adoptedId: string, latestId: string) {
  dismissedCompareLatest.value = { ...dismissedCompareLatest.value, [shotId]: latestId };
  viewingVersionId.value = adoptedId;
  ElMessage.info("已继续保留原版本，新版本仍保存在历史版本里可随时切换");
}

function showSpotlight(shot: StoryShot) {
  if (!shot.versions?.length) return;
  spotlightShotId.value = shot.id;
  viewingVersionId.value = "";
}

const spotlightRawSeconds = computed(() => spotlightVersion.value?.durationSeconds || spotlightShot.value?.durationSeconds || 5);
const spotlightUsableSeconds = computed(() => {
  const s = spotlightShot.value;
  if (!s) return 0;
  const start = s.trimStartSeconds || 0;
  const end = s.trimEndSeconds || 0;
  return Math.max(0.5, seconds(spotlightRawSeconds.value - start - end));
});

function nudgeSpotlightTrim(side: "start" | "end") {
  const s = spotlightShot.value;
  if (!s) return;
  const raw = spotlightRawSeconds.value;
  const curStart = s.trimStartSeconds || 0;
  const curEnd = s.trimEndSeconds || 0;
  const maxAdd = Math.max(0, seconds(raw - curStart - curEnd - 1));
  const add = Math.min(0.5, maxAdd, 15 - (side === "start" ? curStart : curEnd));
  if (add <= 0.05) return ElMessage.info("至少需要保留 1 秒画面");
  emit("updateShotTrim", {
    shotId: s.id,
    trimStartSeconds: side === "start" ? seconds(curStart + add) : (curStart || undefined),
    trimEndSeconds: side === "end" ? seconds(curEnd + add) : (curEnd || undefined),
  });

}

function resetSpotlightTrim() {
  const s = spotlightShot.value;
  if (!s) return;
  emit("updateShotTrim", { shotId: s.id, trimStartSeconds: undefined, trimEndSeconds: undefined });
  ElMessage.info("已恢复该段完整原长");
}

const lightboxAsset = computed(() => props.assets.find(a => a.id === lightboxAssetId.value));

const hasVisionLanguageModel = computed(() =>
  props.languageModels.some(isLikelyVisionModel),
);
const selectedWriter = computed(() => props.languageModels.find(model => getNodeModelKey(model) === selectedTextModelKey.value));

watch(
  () => props.languageModels,
  models => {
    if (!selectedTextModelKey.value && models[0]) selectedTextModelKey.value = getNodeModelKey(models[0]);
  },
  { immediate: true },
);

function latestVersion(shot: StoryShot): ShotVideoVersion | undefined {
  return adoptedVideoVersion(shot) ?? shot.versions?.at(-1);
}

function isAssetBusy(assetId: string) {
  const st = props.assetRuntime[assetId]?.status;
  return st === "generating" || st === "waiting_parent";
}

function assetStatusLabel(assetId: string) {
  const info = props.assetRuntime[assetId];
  if (info?.status === "generating") return "正在画定妆照…";
  if (info?.status === "waiting_parent") return "等待母图…";
  if (info?.status === "failed") return "生成失败";
  return "待定妆";
}

function tileState(shot: StoryShot): { label: string; tone: string } {
  const st = props.runtime[shot.id]?.status;
  if (st === "queued") return { label: "排队中", tone: "info" };
  if (st === "submitting" || st === "running" || st === "recovering") return { label: "拍摄中", tone: "running" };
  if (shot.pendingTaskId) return { label: "待复查", tone: "warn" };
  if (adoptedVideoVersion(shot)) return { label: (shot.versions?.length ?? 0) > 1 ? "已采用 · 可对比" : "已采用", tone: "done" };
  if (shot.versions?.length) return { label: "待确认", tone: "warn" };
  if (st === "failed") return { label: "需重试", tone: "danger" };
  return { label: "待拍", tone: "idle" };
}

function openLightbox(asset: StoryAsset) {
  if (!asset.image) return;
  lightboxAssetId.value = asset.id;
  lightboxOpen.value = true;
}

async function runAutoExpand() {
  if (planningStory.value || !props.languageModels.length) return;
  planningStory.value = true;
  planError.value = "";
  try {
    const base = inferDefaultKickoffSpec({
      source: props.source,
      shots: props.shots,
      production: props.production,
      mode: "expand",
    });
    const keepTiming = hasOriginalShotTiming(props.source, props.shots) || props.shots.some(shot => shot.userEdited);
    const total = keepTiming ? totalSeconds.value : props.targetSeconds || base.targetTotalSeconds;
    const spec: KickoffSpec = {
      ...base,
      targetTotalSeconds: total,
      singleShotSeconds: keepTiming || (total === totalSeconds.value && props.shots.length) ? seconds(total / props.shots.length) : 5,
    };
    const plan = await props.onGenerateStoryPlan(spec, selectedTextModelKey.value);
    emit("applyExpandPlan", {
      plan,
      spec,
      applyMode: readyOrAdoptedCount.value > 0 ? "preserve_adopted" : "replace_all",
    });
    ElMessage.success(`已为你策划 ${plan.shots.length} 段画面与 ${plan.assets.length} 项主角设定`);
  } catch (error) {
    planError.value = error instanceof Error ? error.message : "自动构思方案失败，请稍后重试";
  } finally {
    planningStory.value = false;
  }
}

async function handleQuickSwitchEnding(requested?: StoryVariationTone) {
  const previous = props.shots.at(-1)?.visual;
  const tone = requested || (localEndingCycle.value % 2 ? "warm" : "twist");
  if (props.languageModels.length) {
    await runQuickEnding(tone === "warm" ? "warmer" : tone);
  } else {
    const result = transformLocalStoryVariation({ source: props.source, shots: props.shots, tone });
    if ("message" in result) return ElMessage.info(result.message);
    emit("replaceLocalShots", { shots: result.shots, revisionLabel: "换个结尾前" });
  }
  await nextTick();
  if (previous === props.shots.at(-1)?.visual) return;
  if (!requested) localEndingCycle.value++;
  fullStory.value = true;
  await nextTick();
  outline.value?.lastElementChild?.scrollIntoView({ block: "nearest" });
}

function applyCompactDuration() {
  if (!canTrimToCompactDuration.value) return;
  const target = recommendedDurationInfo.value.seconds;
  emit("replaceLocalShots", {
    shots: buildLocalDurationDraft(props.source, target),
    targetSeconds: target,
    revisionLabel: "精简时长前",
  });
}

async function runQuickEnding(tone: KickoffSpec["endingTone"]) {
  if (planningStory.value || !props.languageModels.length || props.shots.length < 2) return;
  planningStory.value = true;
  planError.value = "";
  try {
    const spec = inferDefaultKickoffSpec({
      source: props.source,
      shots: props.shots,
      production: props.production,
      mode: "ending_only",
    });
    spec.endingTone = tone;
    const plan = await props.onGenerateStoryPlan(spec, selectedTextModelKey.value);
    emit("applyExpandPlan", { plan, spec, applyMode: "target_only" });
  } catch (error) {
    planError.value = error instanceof Error ? error.message : "换结尾失败";
  } finally {
    planningStory.value = false;
  }
}

async function hydrateLastExport() {
  if (props.lastExport) return;
  // 旧项目以导出当时的清单为准，不能用当前已拍数量反推历史视频。
  try {
    const { entries } = await props.files.list("exports");
    const timestamp = (name: string) => /_(\d{14})\.mp4$/i.exec(name)?.[1] ?? "";
    const latest = entries.filter(e => e.type === "file" && /\.mp4$/i.test(e.name) && !e.name.startsWith("."))
      .sort((a, b) => timestamp(b.name).localeCompare(timestamp(a.name)) || b.name.localeCompare(a.name))[0];
    if (!latest) return;
    const base = latest.path.replace(/\.mp4$/i, "");
    const coverPath = entries.find(e => e.path === base + "_cover.png")?.path;
    const manifestPath = base + ".jianyingDraft.json";
    const manifest = entries.some(e => e.path === manifestPath)
      ? await props.files.readJson<{ duration?: number; missingShots?: string[]; tracks?: { type: string; segments: unknown[] }[] }>(manifestPath).catch(() => undefined)
      : undefined;
    const readyCount = manifest?.tracks?.find(track => track.type === "video")?.segments?.length ?? 0;
    const missingCount = manifest?.missingShots?.length;
    restoredExport.value = {
      mp4Path: latest.path,
      coverPath,
      exportedAt: "",
      measuredDuration: manifest?.duration ? manifest.duration / 1_000_000 : undefined,
      readyCount,
      totalShots: readyCount && missingCount != null ? readyCount + missingCount : 0,
      isPreview: !!missingCount || /_预览/.test(latest.name),
    };
  } catch {
    // 新作品还没有 exports 目录。
  }
}

onMounted(() => {
  void hydrateLastExport();
});

async function handleSingleLook(asset: StoryAsset) {
  try {
    const path = await props.onGenerateAssetImage(asset);
    emit("updateAssetImage", { assetId: asset.id, image: path });
    ElMessage.success(`「${asset.name}」定妆照已生成`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "生成定妆照失败");
  }
}

async function handleGenerateAllLooks() {
  try {
    await props.onGenerateAllMissingAssets((assetId, imagePath) => {
      emit("updateAssetImage", { assetId, image: imagePath });
    });
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "批量生成定妆照失败");
  }
}

function triggerAssetUpload(assetId: string) {
  uploadAssetId.value = assetId;
  assetUploadInput.value?.click();
}

async function onAssetFilePicked() {
  const file = assetUploadInput.value?.files?.[0];
  const id = uploadAssetId.value;
  if (assetUploadInput.value) assetUploadInput.value.value = "";
  if (!file || !id) return;
  const ext = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]).get(file.type);
  if (!ext) return ElMessage.warning("请选择 PNG、JPG 或 WebP 图片");
  try {
    await props.files.mkdir("assets").catch(() => {});
    await props.files.mkdir("assets/refs").catch(() => {});
    const path = `assets/refs/${crypto.randomUUID()}.${ext}`;
    await props.files.write(path, file, true);
    emit("updateAssetImage", { assetId: id, image: path });
    ElMessage.success("照片已上传并绑定为定妆图");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "上传照片失败");
  }
}

function goTrialStep() {
  manualStep.value = "produce";
}

function startShootTrial() {
  const target = trialShot.value;
  if (!target || !remainingShotIds.value.includes(target.id)) return;
  manualStep.value = "produce";
  spotlightShotId.value = target.id;
  emit("requestGenerate", { shotIds: [target.id], forceIncludeAdopted: false, quality: effectiveQuality.value });
}

function startShootRemaining() {
  if (!remainingShotIds.value.length) return;
  emit("requestGenerate", { shotIds: remainingShotIds.value, forceIncludeAdopted: false, quality: effectiveQuality.value });
}

function adoptSpotlightAndShootRest() {
  if (spotlightShot.value && spotlightVersion.value && !spotlightAdopted.value) {
    emit("adoptVersion", { shotId: spotlightShot.value.id, versionId: spotlightVersion.value.id });
  }
  const rest = props.shots
    .filter(s => s.id !== spotlightShot.value?.id && !s.versions?.length && !s.pendingTaskId && !props.isShotBusy(s.id))
    .map(s => s.id);
  if (rest.length) {
    emit("requestGenerate", { shotIds: rest, forceIncludeAdopted: false, quality: effectiveQuality.value });
  }
}

function recoverAllPending() {
  for (const id of pendingRecoverIds.value) {
    emit("recoverShot", id);
  }
}

function adoptSpotlightAndRecoverRest() {
  if (spotlightShot.value && spotlightVersion.value && !spotlightAdopted.value) {
    emit("adoptVersion", { shotId: spotlightShot.value.id, versionId: spotlightVersion.value.id });
  }
  recoverAllPending();
}

function adoptSpotlightAndEnterCinema() {
  if (spotlightShot.value && spotlightVersion.value) {
    emit("adoptVersion", { shotId: spotlightShot.value.id, versionId: spotlightVersion.value.id });
  }
  manualStep.value = "cinema";
}

function adoptAllPending() {
  for (const shot of pendingChoices.value) {
    const latest = shot.versions?.at(-1);
    if (latest) emit("adoptVersion", { shotId: shot.id, versionId: latest.id });
  }
  ElMessage.success(`已采用全部 ${pendingChoices.value.length} 段成片`);
  if (adoptedCount.value + pendingChoices.value.length >= props.shots.length) {
    manualStep.value = "cinema";
  }
}

async function runOneClickAssemble() {
  if (autoAssembling.value || adoptedCount.value === 0) return;
  autoAssembling.value = true;
  assembleError.value = "";
  assemblePercent.value = 1;
  assembleStage.value = "正在检查画面和配音…";

  try {
    const toVoice = addVoice.value ? voiceCandidates.value : [];
    addVoice.value = false;
    for (const [index, shot] of toVoice.entries()) {
      assembleStage.value = `正在补齐配音（${index + 1}/${toVoice.length}）…`;
      try {
        await props.onGenerateMissingVoiceLines(shot.id);
      } catch (error) {
        throw new Error(`配音未完成。可以直接用现有音轨合成，已生成的配音会保留。${error instanceof Error ? error.message : ""}`);
      }
    }

    const clips = clipInputs.value;
    const coverShots = props.shots.slice();
    const directory = props.directory;
    const hasDubbing = clips.some(c => c.videoPath && c.audioPath);
    const hasOriginalAudio = clips.some(c => c.videoPath && c.videoHasAudio !== false);
    const audioMode: ExportAudioMode = hasDubbing ? (hasOriginalAudio ? "mix" : "voiceover") : "original";
    const resolution = resolutionForRatio(props.production.ratio);
    const { record } = await assembleStoryVideo({
      ratio: props.production.ratio,
      projectCoverPath: props.projectCoverPath,
      generateCover: true,
      directory,
      async pickCover() {
        const candidates = await extractCoverCandidates({ directory, shots: coverShots });
        return candidates.sort((a, b) => b.score - a.score)[0];
      },
      title: props.title || "织梦短片",
      clips,
      resolution,
      audioMode,
      keepSpeaker: false,
      packaging: quickPackaging.value,
      onProgress(percent, stage) {
        assemblePercent.value = percent;
        assembleStage.value = stage;
      },
    });

    emit("exportReady", record);
    if (!record.coverPath) ElMessage.warning("视频已导出，自动封面生成失败，可在下方重新选图");
    else ElMessage.success(record.isPreview ? "片段预览已更新" : "完整成片已合成");
  } catch (error) {
    assembleError.value = error instanceof Error ? error.message : "智能成片合成失败";
  } finally {
    autoAssembling.value = false;
  }
}

async function downloadFinalMp4() {
  const info = activeExportInfo.value;
  if (!info) return;
  try {
    const buffer = await props.files.read(info.mp4Path);
    const filename = info.mp4Path.split("/").pop() || `${props.title || "织梦短片"}.mp4`;
    await saveFile(new Blob([buffer], { type: "video/mp4" }), filename);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载 MP4 失败");
  }
}

async function downloadFinalCover() {
  const path = coverPath.value;
  if (!path) return;
  try {
    const buffer = await props.files.read(path);
    const filename = path.split("/").pop() || `${props.title || "织梦短片"}_cover.png`;
    await saveFile(new Blob([buffer], { type: "image/png" }), filename);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "下载封面失败");
  }
}

async function submitNaturalRevise() {
  if (!reviseInput.value.trim() || revising.value) return;
  revising.value = true;
  reviseError.value = "";
  revisePlan.value = undefined;
  try {
    revisePlan.value = await props.onGenerateDirectorEdit(reviseInput.value.trim(), selectedTextModelKey.value);
  } catch (error) {
    reviseError.value = error instanceof Error ? error.message : "局部修改分析失败";
  } finally {
    revising.value = false;
  }
}

function applyReviseAndOfferReshoot() {
  if (!revisePlan.value) return;
  const touched = revisePlan.value.changes.filter(c => c.selected).map(c => c.shotId);
  emit("applyEditPlan", revisePlan.value);
  lastTouchedShotIds.value = touched;
  revisePlan.value = undefined;
  reviseInput.value = "";
}

function reshootTouched() {
  if (!lastTouchedShotIds.value.length) return;
  const ids = [...lastTouchedShotIds.value];
  lastTouchedShotIds.value = [];
  manualStep.value = "produce";
  emit("requestGenerate", { shotIds: ids, forceIncludeAdopted: true, quality: effectiveQuality.value });
}
</script>

<style scoped lang="scss">
.simpleStudio {
  --accent: light-dark(#0c6a5f, #8de0c8);
  --onAccent: light-dark(#fff, #0b312f);
  max-width: 980px;
  width: 100%;
  margin: 0 auto;
  padding: 20px 20px 44px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.stepNav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 8px 0;
  .stepLine { width: clamp(14px, 5vw, 64px); height: 1px; background: var(--el-border-color); }
  .stepPill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border: 0;
    background: transparent;
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
    .stepNum {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      font-weight: 600;
      background: var(--el-fill-color);
    }
    small { font-size: 12px; color: var(--el-text-color-secondary); }
    &[aria-current], &:hover:enabled {
      color: var(--accent);
      .stepNum { background: var(--accent); color: var(--onAccent); }
    }
    &:disabled { opacity: .5; cursor: default; }
  }
  @media (max-width: 480px) {
    gap: 0;
    .stepPill { padding-inline: 4px; gap: 4px; }
  }
}

.writerChoice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tierSummaryStrip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 16px;
  border-radius: 12px;
  font-size: 13px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  small { color: var(--el-text-color-secondary); }
}

.recoverBanner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--el-color-warning) 10%, var(--el-bg-color-overlay));
  border: 1px solid color-mix(in srgb, var(--el-color-warning) 35%, transparent);
  .recoverText {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 13px;
    strong { color: var(--el-text-color-primary); }
    span { font-size: 12px; color: var(--el-text-color-secondary); }
  }
  .recoverBtns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
}

.tileErr {
  margin: 4px 0 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--el-color-danger);
}

.trimBox {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  .trimMeta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    strong { color: var(--el-text-color-primary); }
    span { color: var(--el-text-color-secondary); }
  }
  .trimBtns {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
}

.stagePanel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.planningCard, .emptyShootCard {
  padding: 40px 24px;
  text-align: center;
  border-radius: 18px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color-overlay);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  h3 { margin: 0; font-size: 18px; }
  p { margin: 0; max-width: 520px; font-size: 14px; line-height: 1.7; color: var(--el-text-color-secondary); }
  .emptyShootBtns { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
}

.bigSpinner {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 3px solid var(--el-border-color);
  border-top-color: #14695e;
  animation: spin 0.9s linear infinite;
}
.miniSpin {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid var(--el-border-color);
  border-top-color: #14695e;
  animation: spin 0.9s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.heroCard, .lookbookCard, .filmstripCard, .cinemaCard, .reviseCard, .spotlightCard, .liveProgressCard {
  padding: 18px 20px;
  border-radius: 16px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color-overlay);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.heroCard {
  padding: clamp(18px, 2.6vw, 32px);
  gap: 0;
  .heroTop {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    h2 {
      margin: 0;
      font-size: 19px;
      font-weight: 600;
      span { margin-left: 14px; font-size: 13px; font-weight: 400; color: var(--el-text-color-secondary); }
    }
    .quickTags {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      .pillSelect {
        padding: 5px 2px;
        border: none;
        background: transparent;
        select { font-size: 13px; font-weight: 400; color: var(--el-text-color-regular); }
        &:focus-within { outline: 2px solid var(--accent); }
      }
    }
  }
  .outlineList {
    list-style: none;
    margin: 14px 0 10px;
    padding: 0;
    li {
      border-top: 1px solid var(--el-border-color-lighter);
      &:last-child { border-bottom: 1px solid var(--el-border-color-lighter); }
      button {
        width: 100%;
        display: flex;
        align-items: baseline;
        text-align: left;
        padding: 16px 0;
        gap: 16px;
        font: inherit;
        background: transparent;
        border: 0;
        cursor: pointer;
        color: var(--el-text-color-secondary);
        &:hover, &:focus-visible { color: var(--accent); .outlineText { color: var(--accent); } }
        .idxBadge { color: var(--accent); font-size: 13px; font-variant-numeric: tabular-nums; }
        .outlineText {
          flex: 1;
          color: var(--el-text-color-primary);
          line-height: 1.85;
          font-size: 16px;
          overflow-wrap: anywhere;
          white-space: pre-wrap;
          small { display: block; margin-top: 4px; font-size: 14px; color: var(--el-text-color-regular); }
          .editedBadge { display: inline-block; font-size: 12px; color: var(--accent); }
        }
        .secBadge { font-size: 13px; }
        svg { flex-shrink: 0; align-self: center; }
      }
      &:only-child button { padding: 34px 0; .outlineText { font-size: 19px; } }
    }
  }
  .heroQuickActions {
    display: flex;
    align-items: center;
    gap: 8px 20px;
    flex-wrap: wrap;
    .textAction {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      padding-inline: 0;
      color: var(--el-text-color-regular);
      &:hover, &[aria-expanded="true"] { color: var(--accent); text-decoration: none; }
    }
  }
  .adjustments {
    margin-top: 12px;
    padding: 14px;
    border-radius: 10px;
    background: var(--el-fill-color-light);
    .writerChoice { margin-bottom: 10px; }
  }
  .revisionRestoreBar { margin-top: 12px; }
}

.referencePanel {
  summary { cursor: pointer; padding: 8px 4px; font-size: 14px; color: var(--el-text-color-regular); }
  .lookbookCard {
    margin-top: 8px;
    p { margin: 0; line-height: 1.6; color: var(--el-text-color-regular); font-size: 13px; }
  }
}
.sectionBtns { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.simpleStudio :deep(.el-button + .el-button) { margin-left: 0; }
.simpleStudio :deep(.el-button--primary:not(.is-plain):not(.is-link):not(.is-text)) {
  --el-button-bg-color: var(--accent);
  --el-button-border-color: var(--accent);
  --el-button-text-color: var(--onAccent);
  --el-button-hover-bg-color: color-mix(in srgb, var(--accent), white 12%);
  --el-button-hover-border-color: var(--el-button-hover-bg-color);
  --el-button-hover-text-color: var(--onAccent);
  --el-button-active-bg-color: var(--accent);
  --el-button-active-border-color: var(--accent);
  --el-button-active-text-color: var(--onAccent);
  border-radius: 9px;
  gap: 6px;
}

.pillSelect {
  max-width: 100%;
  > span { flex: none; }
  > select { min-width: 0; text-overflow: ellipsis; }
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 99px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  font-size: 12px;
  color: var(--el-text-color-secondary);
  select {
    border: 0;
    background: transparent;
    color: var(--el-text-color-primary);
    font: inherit;
    font-weight: 600;
    outline: 0;
    cursor: pointer;
  }
}

.sectionHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  h3 { margin: 0; font-size: 16px; }
  p {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--el-text-color-secondary);
    line-height: 1.55;
    &.readyHint { color: #15803d; font-weight: 500; }
  }
}

.lookGrid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 12px;
}

.lookTile {
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  display: flex;
  flex-direction: column;
  .lookPreview {
    position: relative;
    aspect-ratio: 16 / 10;
    background: var(--el-fill-color-light);
    .imgBtn {
      display: block;
      width: 100%;
      height: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: zoom-in;
      img { width: 100%; height: 100%; object-fit: cover; }
    }
    .blankPreview {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      color: var(--el-text-color-secondary);
      span { font-size: 26px; font-weight: 600; }
      small { font-size: 11px; }
    }
    .kindBadge {
      position: absolute;
      left: 8px;
      top: 8px;
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 99px;
      color: #fff;
      &.character { background: #7c3aed; }
      &.scene { background: #0f766e; }
      &.prop { background: #b45309; }
    }
  }
  .lookBody {
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    strong { font-size: 14px; }
    p {
      margin: 0;
      font-size: 12px;
      line-height: 1.5;
      color: var(--el-text-color-secondary);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .lookBtns { display: flex; gap: 6px; margin-top: 2px; }
  }
}

.queueRestore {
  background: color-mix(in srgb, #14695e 10%, var(--el-bg-color-overlay));
  border-color: color-mix(in srgb, #14695e 36%, transparent);
}
.quotaBanner {
  background: color-mix(in srgb, #f59e0b 11%, var(--el-bg-color-overlay));
  border-color: color-mix(in srgb, #f59e0b 38%, transparent);
}

.pillClickable {
  border: 0;
  font: inherit;
  cursor: pointer;
  &.incomplete {
    background: color-mix(in srgb, #6366f1 15%, transparent);
    color: #4f46e5;
  }
}
.pill.newTake {
  background: color-mix(in srgb, #7c3aed 16%, transparent);
  color: #6d28d9;
}

.compareBanner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, #7c3aed 8%, var(--el-fill-color-lighter));
  border: 1px solid color-mix(in srgb, #7c3aed 26%, transparent);
  .compareText {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    strong { color: var(--el-text-color-primary); }
    span { color: var(--el-text-color-secondary); }
  }
  .compareBtns {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    .tinyBtn.accent {
      background: #14695e;
      border-color: #14695e;
      color: #fff;
      font-weight: 600;
    }
  }
}

.quickEditBody {
  display: flex;
  flex-direction: column;
  gap: 14px;
  .quickEditSection {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .qeLabel {
    font-size: 12px;
    font-weight: 600;
    color: var(--el-text-color-secondary);
  }
  .qePromptRow {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .qeField {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
  .qeErr {
    margin: 0;
    font-size: 12px;
    color: var(--el-color-danger);
  }
  .qeDiffPreview {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 10px;
    border-radius: 10px;
    background: var(--el-fill-color-lighter);
    font-size: 12px;
    line-height: 1.55;
    @media (max-width: 580px) { grid-template-columns: 1fr; }
    .side {
      padding: 8px 10px;
      border-radius: 8px;
      span { font-weight: 600; }
      &.old { background: color-mix(in srgb, var(--el-color-danger) 7%, transparent); color: var(--el-text-color-secondary); }
      &.new { background: color-mix(in srgb, var(--el-color-success) 9%, transparent); color: var(--el-text-color-primary); }
    }
  }
}
.qeFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  .qeBtns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-left: auto;
    :deep(.el-button--primary:not(.is-plain)) {
      --el-button-bg-color: #14695e;
      --el-button-border-color: #14695e;
      --el-button-hover-bg-color: #197f71;
      --el-button-hover-border-color: #197f71;
    }
  }
}

.stageActionBar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 14px 18px;
  border-radius: 14px;
  background: var(--el-fill-color-light);
  :deep(.el-button) { min-height: 40px; border-radius: 9px; }
  .actionLeft {
    flex: 1 1 270px;
    min-width: 0;
    font-size: 13px;
    color: var(--el-text-color-regular);
    strong { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 4px; color: var(--el-text-color-primary); line-height: 1.6; }
  }
  .actionRight { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
}

.liveProgressCard {
  .progHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    .liveTitleRow {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    strong { font-size: 14px; }
    p { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
  }
  .pulseDot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #22c55e;
    box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.22);
    animation: pulseGlow 1.6s ease-in-out infinite;
    flex-shrink: 0;
    &.stale {
      background: #f59e0b;
      box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.22);
    }
  }
  .activeTaskList {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 2px;
  }
  .activeTaskRow {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 10px;
    padding: 7px 10px;
    border-radius: 9px;
    background: var(--el-fill-color-lighter);
    font-size: 12px;
    .taskShotTag {
      font-weight: 700;
      color: #14695e;
    }
    .taskMsg { color: var(--el-text-color-primary); font-weight: 500; }
    .taskMeta {
      margin-left: auto;
      color: var(--el-text-color-secondary);
      b { color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; }
    }
  }
}

.liveTileStatus {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--el-color-primary) !important;
  b { font-variant-numeric: tabular-nums; }
}
.miniPulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #22c55e;
  animation: pulseGlow 1.6s ease-in-out infinite;
  flex-shrink: 0;
}
@keyframes pulseGlow {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.85); }
}

.spotlightCard {
  display: grid;
  grid-template-columns: minmax(220px, 340px) minmax(0, 1fr);
  gap: 18px;
  align-items: center;
  @media (max-width: 720px) { grid-template-columns: 1fr; }
  .spotVideo {
    width: 100%;
    height: min(360px, 46vh);
    border-radius: 12px;
    background: #0d1213;
  }
  .spotInfo {
    display: flex;
    flex-direction: column;
    gap: 10px;
    h3 { margin: 0; font-size: 18px; }
    .spotDesc { margin: 0; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: 14px; line-height: 1.65; color: var(--el-text-color-regular); }
    .spotReview { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); }
    .versionPicker { display: flex; gap: 6px; flex-wrap: wrap; }
    .spotTags { display: flex; gap: 6px; flex-wrap: wrap; }
    .spotActions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
  }
}

.pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: 99px;
  &.ok, &.pass { background: color-mix(in srgb, var(--el-color-success) 15%, transparent); color: var(--el-color-success); }
  &.warn { background: color-mix(in srgb, var(--el-color-warning) 18%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
  &.fail { background: color-mix(in srgb, var(--el-color-danger) 15%, transparent); color: var(--el-color-danger); }
}

.stripGrid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}

.stripTile {
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
  &.selected { border-color: #14695e; box-shadow: 0 0 0 2px color-mix(in srgb, #14695e 18%, transparent); }
  &.adopted { background: color-mix(in srgb, #14695e 4%, var(--el-bg-color)); }
  .tileHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    strong { font-size: 13px; }
  }
  .miniStatus {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 99px;
    &.done { background: color-mix(in srgb, var(--el-color-success) 15%, transparent); color: var(--el-color-success); }
    &.running, &.info { background: color-mix(in srgb, var(--el-color-primary) 15%, transparent); color: var(--el-color-primary); }
    &.warn { background: color-mix(in srgb, var(--el-color-warning) 18%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
    &.danger { background: color-mix(in srgb, var(--el-color-danger) 15%, transparent); color: var(--el-color-danger); }
    &.idle { background: var(--el-fill-color); color: var(--el-text-color-secondary); }
  }
  .tileText {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .tileFooter {
    margin-top: auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    small { font-size: 11px; color: var(--el-text-color-secondary); }
  }
}

.cinemaHeader {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  h2 { margin: 2px 0 0; font-size: 20px; }
  .cinemaTools { display: flex; gap: 8px; flex-wrap: wrap; }
  .inlineBadge {
    margin-left: 5px;
    padding: 0 6px;
    border-radius: 99px;
    font-size: 11px;
    background: color-mix(in srgb, var(--el-color-warning) 24%, transparent);
    color: var(--el-color-warning-dark-2, #b88230);
  }
}

.voiceChoice { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.cutNotice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--el-color-primary) 9%, transparent);
  strong { font-size: 14px; }
  p { margin: 4px 0 0; font-size: 13px; color: var(--el-text-color-regular); }
  .cutActions { display: flex; gap: 8px; flex-wrap: wrap; }
  .el-button { margin: 0; }
}
.cinemaPlayerWrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
  .cinemaVideo {
    width: 100%;
    height: min(460px, 43vh);
    border-radius: 14px;
    background: #0c1112;
  }
  .downloadBar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--el-fill-color-lighter);
    .downloadMeta {
      display: flex;
      align-items: center;
      gap: 12px;
      .coverThumb { width: 50px; height: 60px; border-radius: 5px; object-fit: contain; }
      strong { display: block; font-size: 14px; }
      small { display: block; margin-top: 2px; font-size: 12px; color: var(--el-text-color-secondary); }
    }
    .downloadBtns { display: flex; gap: 8px; flex-wrap: wrap; .el-button { margin: 0; } }
  }
}

.assemblePrompt {
  padding: 24px 16px;
  text-align: center;
  border-radius: 14px;
  background: var(--el-fill-color-lighter);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  .assembleDesc { margin: 0; max-width: 600px; font-size: 14px; line-height: 1.7; color: var(--el-text-color-regular); }
  .assembleBtns { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .assemblingState {
    width: min(520px, 100%);
    display: flex;
    flex-direction: column;
    gap: 10px;
    p { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); }
  }
}

.reviseChips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  .chipBtn {
    border: 1px solid var(--el-border-color);
    border-radius: 99px;
    padding: 5px 12px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    &:hover:not(:disabled) { border-color: #14695e; color: #14695e; }
  }
}

.reviseInputRow {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  @media (max-width: 640px) { flex-direction: column; align-items: stretch; }
}

.reviseDiffBox {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
  .diffHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    .safePill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 99px;
      background: color-mix(in srgb, var(--el-color-success) 15%, transparent);
      color: var(--el-color-success);
    }
  }
  .diffRow {
    padding: 10px;
    border-radius: 9px;
    background: var(--el-bg-color-overlay);
    display: flex;
    flex-direction: column;
    gap: 6px;
    .diffCheck { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
    .diffCompare {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      @media (max-width: 600px) { grid-template-columns: 1fr; }
      .side {
        padding: 7px 9px;
        border-radius: 7px;
        font-size: 12px;
        line-height: 1.55;
        span { font-weight: 600; }
        &.old { background: var(--el-fill-color-light); }
        &.new { background: color-mix(in srgb, var(--el-color-success) 9%, transparent); }
      }
    }
  }
  .diffFooter { display: flex; justify-content: flex-end; gap: 8px; }
}

.reshootOffer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  background: color-mix(in srgb, #14695e 10%, var(--el-bg-color));
  border: 1px solid color-mix(in srgb, #14695e 28%, transparent);
  .offerBtns { display: flex; align-items: center; gap: 10px; }
}

.inlineAlert {
  padding: 9px 12px;
  border-radius: 9px;
  font-size: 13px;
  &.warn { background: color-mix(in srgb, var(--el-color-warning) 14%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
  &.danger { background: color-mix(in srgb, var(--el-color-danger) 10%, transparent); color: var(--el-color-danger); }
}

.tinyBtn {
  border: 1px solid var(--el-border-color);
  border-radius: 7px;
  padding: 3px 9px;
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  &:hover:not(:disabled) { border-color: #14695e; color: #14695e; }
  &:disabled { opacity: 0.5; cursor: default; }
  &.primary {
    border-color: #14695e;
    background: #14695e;
    color: #fff;
    &:hover:not(:disabled) { opacity: 0.92; color: #fff; }
  }
}

.textAction {
  border: 0;
  background: transparent;
  color: var(--el-text-color-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  padding: 4px 6px;
  &:hover { color: #14695e; text-decoration: underline; }
}

.lightboxBody {
  display: flex;
  flex-direction: column;
  gap: 10px;
  img { width: 100%; max-height: 68vh; object-fit: contain; border-radius: 10px; background: #0d1213; }
  p { margin: 0; font-size: 13px; color: var(--el-text-color-regular); line-height: 1.55; }
}

.revisionRestoreBar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 12px;
  background: color-mix(in srgb, #14695e 8%, var(--el-fill-color-lighter));
  border: 1px solid color-mix(in srgb, #14695e 24%, transparent);
  color: var(--el-text-color-regular);
  .revBtns {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .revSelect {
    font: inherit;
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 7px;
    border: 1px solid var(--el-border-color);
    background: var(--el-bg-color-overlay);
    color: var(--el-text-color-primary);
  }
}

.editedBadge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 99px;
  font-size: 11px;
  background: color-mix(in srgb, #14695e 14%, transparent);
  color: #14695e;
  vertical-align: middle;
}

@media (max-height: 760px) {
  .simpleStudio { padding-top: 10px; gap: 10px; }
  .heroCard .outlineList li button { padding-block: 10px; }
  .stepNav { margin: 0; }
}
</style>
