<template>
  <div class="storyEditor" @keydown.esc="exitPreview">
    <header class="editorHeader">
      <div class="project">
        <button type="button" aria-label="返回首页" title="返回首页" @click="router.push('/home')"><icon-arrow-left :size="20" /></button>
        <strong :title="title">{{ title }}</strong>
        <span v-if="episodeNumber > 1" class="episode">第 {{ episodeNumber }} 集</span>
      </div>
      <div class="tools">
        <div v-if="current && !preview" class="viewSwitch" role="tablist" aria-label="创作视图切换">
          <button type="button" role="tab" :aria-selected="viewMode === 'simple'" :class="{ active: viewMode === 'simple' }" @click="setViewMode('simple')">
            极简成片
          </button>
          <button type="button" role="tab" :aria-selected="viewMode === 'storyboard'" :class="{ active: viewMode === 'storyboard' }" @click="setViewMode('storyboard')">
            分镜精修
          </button>
        </div>
        <span v-if="current && !saveError" class="saveState" role="status"><icon-check v-if="!dirty" :size="15" />{{ dirty ? '正在保存…' : '已保存' }}</span>
        <button v-if="!preview && viewMode === 'storyboard'" type="button" aria-label="撤销" title="撤销" :disabled="!undoStack.length" @click="restoreEdit()"><icon-arrow-back-up :size="17" /></button>
        <button v-if="!preview && viewMode === 'storyboard'" type="button" aria-label="重做" title="重做" :disabled="!redoStack.length" @click="restoreEdit(true)"><icon-arrow-forward-up :size="17" /></button>
        <button v-if="!preview && viewMode === 'storyboard' && (selectedVideoModel || adoptedCount || pendingChoices.length)" type="button" @click="startPreview()"><icon-player-play :size="16" />{{ adoptedCount ? '粗剪连播' : '预演我的故事' }}</button>
        <button v-if="preview" type="button" class="primary" @click="exitPreview"><icon-edit :size="16" />{{ viewMode === 'simple' ? '返回编辑' : '返回分镜卡' }}</button>
        <button v-if="!preview && viewMode === 'storyboard' && advanced" type="button" :disabled="creatingSequel" title="新建下一集并自动继承全部角色、场景、音色与画风设置" @click="startNextEpisode">
          <icon-playlist-add :size="16" />{{ creatingSequel ? '创建中…' : '续拍下一集' }}
        </button>
        <button v-if="viewMode === 'storyboard'" type="button" title="查看原稿" :disabled="!source" @click="sourceOpen = true"><icon-file-text :size="16" />原稿</button>
        <button v-if="!preview && viewMode === 'storyboard'" type="button" :aria-expanded="advanced" @click="advanced = !advanced"><icon-settings :size="16" />{{ advanced ? '收起工具' : '更多工具' }}</button>
        <button v-if="advanced && !preview && viewMode === 'storyboard'" type="button" :disabled="uploading" @click="emit('professional')"><icon-layout-grid :size="16" />专业画布</button>
      </div>
    </header>

    <!-- 精简生产控制栏：仅在「分镜精修」视图下展示，默认极简模式保持绝对清爽 -->
    <div v-if="current && !preview && viewMode === 'storyboard'" class="productionBar">
      <div class="barGroup">
        <label class="inlineControl" title="统一全片视觉画风">
          <span>画风</span>
          <select :value="production.styleId" aria-label="画风预设" @change="onStyleChange(($event.target as HTMLSelectElement).value)">
            <option v-for="preset in STORY_STYLE_PRESETS" :key="preset.id" :value="preset.id">{{ preset.shortLabel }}</option>
          </select>
        </label>
        <label class="inlineControl" title="成片画幅比例">
          <span>比例</span>
          <select :value="production.ratio" aria-label="画面比例" @change="patchProduction({ ratio: ($event.target as HTMLSelectElement).value as StoryProductionConfig['ratio'] })">
            <option value="9:16">9:16 竖屏</option>
            <option value="16:9">16:9 横屏</option>
            <option value="1:1">1:1 方形</option>
          </select>
        </label>
        <div v-if="videoModels.length && (advanced || !selectedVideoModel)" class="inlineControl" title="选择用于试拍与批量生成的视频模型">
          <span>视频模型</span>
          <select :value="currentModelKey" aria-label="视频模型" @change="patchProduction({ modelKey: ($event.target as HTMLSelectElement).value })">
            <option v-if="!selectedVideoModel" disabled value="">原模型不可用，请重新选择</option>
            <option v-for="model in videoModels" :key="getNodeModelKey(model)" :value="getNodeModelKey(model)">
              {{ model.providerLabel ? `${model.providerLabel} · ${model.label}` : model.label }}
            </option>
          </select>
        </div>
        <button v-else-if="!videoModels.length" type="button" class="pillBtn muted" @click="openMediaSettings">
          <icon-settings :size="15" />绑定模型 Key
        </button>
        <label v-if="advanced && selectedVideoModel?.audio === 'optional'" class="inlineControl">
          <input type="checkbox" :checked="production.generateAudio" @change="patchProduction({ generateAudio: ($event.target as HTMLInputElement).checked })" />
          生成原声
        </label>
      </div>

      <div class="barGroup">
        <button v-if="advanced || languageModels.length" type="button" class="pillBtn aiPill" @click="openKickoff('expand')">
          <icon-sparkles :size="15" />AI 展开故事
        </button>
        <button type="button" class="pillBtn" title="一句话局部改片、A/B 开头试看与全片导演诊断" @click="directorOpen = true">
          <icon-bulb :size="15" />智能导演<span v-if="directorNoteCount" class="countBadge">{{ directorNoteCount }}</span>
        </button>
        <button type="button" class="pillBtn" @click="assetsDrawerOpen = true">
          <icon-users :size="15" />角色与素材 ({{ assets.length }})
        </button>
        <button v-if="advanced && shots.length >= 2" type="button" class="pillBtn" title="并排对比相邻镜头的尾帧与首帧，检查角色与服装连续性" @click="continuityOpen = true">
          <icon-camera :size="15" />接镜检查<span v-if="continuityIssueCount" class="countBadge">{{ continuityIssueCount }}</span>
        </button>
        <button v-if="advanced" type="button" class="pillBtn" @click="openPreflightCheck()">
          <icon-shield-check :size="15" />分镜质检
        </button>
        <button
          v-if="adoptedCount || pendingChoices.length"
          type="button"
          class="pillBtn"
          title="自动抽帧检查成片规格、黑屏静止与角色一致性，并支持单镜局部返工"
          @click="reviewDialogOpen = true"
        >
          <icon-eye-check :size="15" />导演审片<span v-if="reviewAlertCount" class="countBadge">{{ reviewAlertCount }}</span>
        </button>
        <button
          v-if="!selectedVideoModel && !adoptedCount && !pendingChoices.length"
          type="button" class="pillBtn primary" @click="startPreview()"
        ><icon-player-play :size="15" />预演我的故事</button>
        <button v-else-if="!selectedVideoModel && remainingShotIds.length && !pendingChoices.length"
          type="button" class="pillBtn primary" :disabled="uploading"
          @click="triggerShotVideoUpload(remainingShotIds.includes(current.id) ? current.id : remainingShotIds[0]!)"
        >导入下一段视频</button>
        <button v-else-if="selectedVideoModel && pickedShots.length"
          type="button" class="pillBtn primary" @click="requestGenerateShots(pickedShots, true)"
        >拍选中 {{ pickedShots.length }} 镜</button>
        <button v-else-if="pendingChoices.length" type="button" class="pillBtn primary" @click="locateShot(pendingChoices[0]!.id)">
          查看待选的 {{ pendingChoices.length }} 镜
        </button>
        <button
          v-else-if="selectedVideoModel && recommendedTrialIndex >= 0 && adoptedCount === 0"
          type="button"
          class="pillBtn primary"
          :title="recommendedTrial.reason"
          @click="requestGenerateShots([shots[recommendedTrialIndex]!.id], false)"
        >
          <icon-movie :size="15" />先试拍第 {{ shots[recommendedTrialIndex]?.shotNumber || recommendedTrialIndex + 1 }} 镜
        </button>
        <button
          v-else-if="selectedVideoModel && remainingShotIds.length && adoptedCount > 0"
          type="button"
          class="pillBtn primary"
          @click="requestGenerateShots(remainingShotIds, false)"
        >
          <icon-movie :size="15" />生成剩余 {{ remainingShotIds.length }} 镜
        </button>
        <button
          type="button"
          class="pillBtn"
          v-if="adoptedCount"
          :class="{ primary: adoptedCount === shots.length }"
          @click="exportDialogOpen = true"
        >
          <icon-download :size="15" />导出 MP4<span v-if="adoptedCount" class="countBadge">{{ adoptedCount }}/{{ shots.length }}</span>
        </button>
      </div>
    </div>

    <div v-if="production.styleId === 'custom' && current && !preview && viewMode === 'storyboard'" class="customStyleBar">
      <span>自定义画风描述：</span>
      <input
        type="text"
        :value="production.stylePrompt"
        placeholder="例如：胶片纪实、温暖晨光、柔和自然色调"
        @input="patchProduction({ stylePrompt: ($event.target as HTMLInputElement).value })"
      />
    </div>

    <div v-if="loadError || saveError" class="problem" role="alert">
      {{ loadError || saveError }}
      <button type="button" @click="loadError ? load() : retrySave()">{{ loadError ? '重新读取' : '重试保存' }}</button>
      <button v-if="saveError" type="button" @click="downloadCopy">下载分镜副本</button>
    </div>

    <!-- 动态故事预览 / 粗剪连播模式：有视频按真实时长带声连播，无视频展示故事视觉卡片并支持关键节点快跳 -->
    <section v-if="current && preview" class="previewShell">
      <div
        class="stage"
        :style="{ '--frameRatio': production.ratio.replace(':', ' / ') }"
        :class="[
          { illustrated: !!previewImage || !!adoptedVideoVersion(current), storyCardStage: !adoptedVideoVersion(current) },
          !adoptedVideoVersion(current) ? `theme-${production.styleId}` : '',
        ]"
      >
        <audio v-if="current.audioPath" ref="previewAudioRef" :key="current.id + current.audioPath"
          :src="mediaUrl(current.audioPath)" :muted="previewMuted || !playDubbing" preload="auto" />
        <video
          v-if="adoptedVideoVersion(current)"
          ref="previewVideoRef"
          :key="adoptedVideoVersion(current)!.id"
          class="stageVideo"
          :src="mediaUrl(adoptedVideoVersion(current)!.path)"
          :muted="previewMuted || audioMode === 'silent' || (playDubbing && audioMode === 'voiceover')"
          :volume="playDubbing && audioMode === 'mix' ? 0.35 : 1"
          playsinline
          @loadedmetadata="storeDuration(current.id, adoptedVideoVersion(current)!.id, $event)"
          @waiting="previewAudioRef?.pause()"
          @playing="syncDubbing"
          @error="pause(); ElMessage.warning('这段视频无法播放，请检查格式或更换片段')"
        />
        <img
          v-else-if="previewImage"
          :key="current.id + previewImage"
          class="storyKenBurns"
          :src="files.thumbnailUrl(previewImage, 1024)"
          alt="当前镜头配图"
        />
        <div v-else class="storyCardBackdrop" aria-hidden="true">
          <div class="ambientOrb orbA"></div>
          <div class="ambientOrb orbB"></div>
          <div class="storyCardFrame"></div>
        </div>
        <span v-if="previewShots.length > 1 || !adoptedVideoVersion(current)" class="counter">
          {{ previewShots.length > 1 ? `${previewIndex + 1} / ${previewShots.length}` : "预演" }}
        </span>
        <span v-if="!adoptedVideoVersion(current)" class="styleChipBadge">
          {{ previewStyleLabel }} · {{ production.ratio }}
        </span>
        <div v-if="!adoptedVideoVersion(current) || previewCaption" class="stageText" :class="{ videoOverlay: !!adoptedVideoVersion(current), cardContent: !adoptedVideoVersion(current) }">
          <div v-if="viewMode !== 'simple' && !adoptedVideoVersion(current) && previewShotCharacters.length" class="cardCastRow">
            <span v-for="charName in previewShotCharacters" :key="charName" class="castPill">{{ charName }}</span>
          </div>
          <p v-if="!adoptedVideoVersion(current)" class="storyBeatLine">{{ formatSimpleShotCaption(current.visual) }}</p>
          <div v-if="viewMode !== 'simple' && !adoptedVideoVersion(current) && (current.shotSize || current.cameraMove || current.sound)" class="stageNotes">
            <span v-if="current.shotSize || current.cameraMove">{{ [current.shotSize, current.cameraMove].filter(Boolean).join(' · ') }}</span>
            <span v-if="current.sound">声音氛围 · {{ current.sound.replace(/^(?:音效|环境声|音画同步设计)[：:]\s*/, '') }}</span>
          </div>
          <p v-if="previewCaption" class="caption">{{ previewCaption }}</p>
        </div>
      </div>

      <!-- 关键节点快跳条（开场 / 转折 / 结尾一眼定位） -->
      <div v-if="previewShots.length > 1" class="beatRail" aria-label="故事关键节点快跳">
        <button
          v-for="(shot, idx) in previewShots"
          :key="shot.id"
          type="button"
          class="beatPill"
          :class="{ active: idx === previewIndex, keyBeat: isKeyStoryBeat(idx, previewShots.length) }"
          @click="jump(idx)"
        >
          <strong>{{ String(idx + 1).padStart(2, '0') }}</strong>
          <span>{{ previewBeatRole(idx, previewShots.length) }}</span>
        </button>
      </div>

      <progress class="progress" :value="playPosition" :max="previewTotal" aria-label="故事预览进度" />
      <div class="transport">
        <button v-if="previewShots.length > 1" type="button" aria-label="上一镜" :disabled="previewIndex <= 0" @click="jump(previewIndex - 1)"><icon-player-skip-back :size="19" /></button>
        <button type="button" class="primary" @click="togglePlay">
          <icon-player-pause v-if="playing" :size="17" /><icon-player-play v-else :size="17" />
          {{ playing ? '暂停' : ended ? '重播' : '继续' }}
        </button>
        <button v-if="previewShots.length > 1" type="button" aria-label="下一镜" :disabled="previewIndex >= previewShots.length - 1" @click="jump(previewIndex + 1)"><icon-player-skip-forward :size="19" /></button>
        <button
          v-if="!previewCut && previewShots.length > 1 && hasUnshotPreviewCards"
          type="button"
          class="pillBtn"
          :title="fastStoryPreview ? '当前每张未拍故事卡快速播放 3 秒，点击可切换为按计划时长播放' : '当前按计划时长播放，点击可切换为每段 3 秒快速故事卡片预览'"
          @click="toggleFastStoryPreview"
        >
          {{ fastStoryPreview ? '恢复原时长' : '快速预览' }}
        </button>
        <select v-if="hasDubbing" v-model="audioMode" aria-label="预演和导出音轨">
          <option value="voiceover">优先配音</option><option value="original">原声</option>
          <option value="mix">原声与配音</option><option value="silent">静音</option>
        </select>
        <button v-if="(adoptedCount || hasDubbing) && audioMode !== 'silent'" type="button" class="pillBtn" :title="previewMuted ? '开启声音' : '静音'" @click="previewMuted = !previewMuted">
          <icon-volume-off v-if="previewMuted" :size="16" /><icon-volume v-else :size="16" />
          {{ previewMuted ? '已静音' : '声音开' }}
        </button>
        <button type="button" class="pillBtn" @click="editCurrentFromPreview"><icon-edit :size="15" />{{ viewMode === 'simple' ? '修改这一段' : '定位修改此镜' }}</button>
        <button v-if="!adoptedCount && !previewImage" type="button" class="pillBtn" @click="openAssetsFromPreview">
          <icon-users :size="15" />添加参考图
        </button>
        <span>{{ ended ? Math.round(previewTotal) : Math.floor(playPosition) }} / {{ Math.round(previewTotal) }} 秒</span>
      </div>
      <p v-if="previewCut" class="footnote">只连播已选的 {{ previewShots.length }} 段，按裁切后的时长播放。片头、转场和配乐在合成时加入。</p>
      <p v-else-if="hasUnshotPreviewCards" class="footnote">
        {{ fastStoryPreview && previewShots.length > 1 ? "未拍片段每段快放最多 3 秒。" : "未拍片段用文字和参考图预演节奏。" }}
      </p>
    </section>

    <!-- 默认「极简成片」零分镜 3 步视图（创意定妆 → 试拍全片 → 影院改片下载） -->
    <main v-if="current && viewMode === 'simple'" v-show="!preview" class="simpleMain">
      <storySimpleStudio
        ref="simpleStudioRef"
        :directory="directory"
        :title="title"
        :active="active && !preview && !exportDialogOpen && !reviewDialogOpen"
        :uploading="uploading"
        :source="source"
        :storySummary="storySummary"
        :targetSeconds="targetSeconds"
        :lastExport="lastExport"
        :projectCoverPath="projectCoverPath"
        :onSaveProjectCover="saveProjectCover"
        :shots="shots"
        :assets="assets"
        :production="production"
        :files="files"
        :videoModels="videoModels"
        :languageModels="languageModels"
        :selectedVideoModel="selectedVideoModel"
        :imageModel="selectedImageModel"
        :audioModel="selectedAudioModel"
        :runtime="runtime"
        :assetRuntime="assetRuntime"
        :batchAssetRunning="batchAssetRunning"
        :runningCount="runningCount"
        :queuedCount="queuedCount"
        :recoverableQueueItems="recoverableQueueItems"
        :storyRevisions="storyRevisions"
        :paused="paused"
        :reviewAlertCount="reviewAlertCount"
        :isShotBusy="isShotBusy"
        :onGenerateStoryPlan="(spec, modelKey) => generateStoryPlan({ spec, modelKey, source })"
        :onGenerateAssetImage="generateAssetImage"
        :onGenerateAllMissingAssets="generateAllMissingAssets"
        :onGenerateDirectorEdit="(instruction, modelKey, target) => generateDirectorEdit({ instruction, modelKey, target })"
        :onGenerateMissingVoiceLines="generateMissingVoiceLines"
        :onRecommendCovers="recommendSmartCovers"
        @changeStyle="onStyleChange"
        @changeRatio="patchProduction({ ratio: $event })"
        @changeModelKey="patchProduction({ modelKey: $event })"
        @applyExpandPlan="applyKickoffPlan"
        @applyEditPlan="applyDirectorEditPlan"
        @updateShotContent="handleSimpleShotUpdate"
        @replaceLocalShots="handleSimpleReplaceShots"
        @restoreRevision="handleRestoreStoryRevision"
        @updateAssetImage="updateSingleAssetImage"
        @updateShotTrim="handleShotTrimUpdate"
        @exportReady="setStoryMeta({ lastExport: $event })"
        @requestGenerate="requestGenerateShots($event.shotIds, $event.forceIncludeAdopted, $event.quality)"
        @resumeQueuedShots="handleResumeQueuedShots"
        @clearRecoverableQueue="clearRecoverableQueue"
        @adoptVersion="adoptVersion($event.shotId, $event.versionId)"
        @cancelShot="cancelShot"
        @recoverShot="recoverShot"
        @togglePause="togglePause"
        @uploadShotVideo="triggerShotVideoUpload"
        @importVideos="triggerVideoImport"
        @startPreview="startPreview"
        @openAssets="assetsDrawerOpen = true"
        @openReview="reviewDialogOpen = true"
        @openExportDialog="exportDialogOpen = true"
        @openMediaSettings="openMediaSettings"
        @openLanguageSettings="openLanguageSettings"
      />
    </main>

    <!-- 「分镜精修」工作区：完整三栏式分镜生产卡 -->
    <main v-else-if="current && !preview" class="boardMain">
      <div class="boardContainer">
        <div v-if="!advanced" class="storyGuide">
          <strong>{{ shots.length }} 镜 · 计划 {{ total }} 秒{{ adoptedCount && previewTotal !== total ? ' · 当前预演 ' + previewTotal + ' 秒' : '' }}</strong>
          <span v-if="pendingChoices.length">先看候选视频，点「用这版」后才会加入成片。</span>
          <span v-else-if="runningCount || queuedCount">拍摄中，可继续编辑其他镜头。</span>
          <span v-else-if="adoptedCount === shots.length">全部镜头已采纳。先看粗剪，再导出 MP4。</span>
          <span v-else-if="!selectedVideoModel">先预演画面和节奏。导入自己的视频也能剪成片，无需配置模型。</span>
          <span v-else-if="adoptedCount">已采纳 {{ adoptedCount }} 镜。可以连播检查节奏，再补拍空缺。</span>
          <span v-else-if="recommendedTrialIndex >= 0">先试一镜，满意再拍其余镜头。确认前不会提交。</span>
          <span v-else>请检查分镜内容和待核对的任务。</span>
        </div>
        <article
          v-for="(shot, index) in shots"
          :id="`story-shot-${shot.id}`"
          :key="shot.id"
          class="shotRow"
          :class="{ selected: shot.id === selected, adopted: !!adoptedVideoVersion(shot) }"
          @click="select(shot.id)"
        >
          <!-- 卡片顶栏：镜号、状态、时长、基础编排 -->
          <div class="rowHeader">
            <div class="rowIdentity">
              <label v-if="advanced && selectedVideoModel" title="只拍勾选的镜头，已采纳的镜头会新增版本" @click.stop>
                <input v-model="pickedIds" type="checkbox" :value="shot.id" :disabled="isShotBusy(shot.id) || !!shot.pendingTaskId" :aria-label="`选择第 ${index + 1} 镜拍摄`" />
              </label>
              <span class="shotBadge">{{ numberText(shot.shotNumber || index + 1) }}</span>
              <span class="statusPill" :class="shotStatusBadge(shot).tone">{{ shotStatusBadge(shot).label }}</span>
              <span v-if="selectedVideoModel && index === recommendedTrialIndex && adoptedCount === 0" class="recommendTag" :title="recommendedTrial.reason">推荐试拍 · {{ recommendedTrial.reason }}</span>
              <label class="durationBox" @click.stop>
                <span>计划</span>
                <input
                  type="number"
                  aria-label="镜头时长"
                  min="0.001"
                  step="any"
                  :value="shot.durationSeconds"
                  @change="setShotDuration(shot, $event)"
                />
                <span>秒</span>
              </label>
              <span v-if="adoptedVideoVersion(shot)?.durationSeconds" class="actualTime">
                实际 {{ baseDuration(shot) }} 秒{{ shot.tailHoldSeconds ? ' + 停留 ' + shot.tailHoldSeconds + ' 秒' : '' }}
              </span>
            </div>
            <div v-if="advanced" class="rowActions" @click.stop>
              <button type="button" title="让 AI 润色本镜动作与画面感" @click="openKickoff('polish_shot', shot.id)"><icon-sparkles :size="15" />AI 润色</button>
              <button type="button" :disabled="index === 0" title="上移" aria-label="上移" @click="moveShot(index, -1)"><icon-arrow-up :size="15" /></button>
              <button type="button" :disabled="index === shots.length - 1" title="下移" aria-label="下移" @click="moveShot(index, 1)"><icon-arrow-down :size="15" /></button>
              <button type="button" title="在画面文字光标处拆成两镜" @click="splitShotAt(index)"><icon-scissors :size="15" />拆分</button>
              <button type="button" :disabled="!shots[index + 1]" title="与下一镜合并" @click="mergeShotNext(index)"><icon-arrows-join :size="15" />合并下镜</button>
              <button type="button" title="在后面插入一镜" @click="insertShot(index + 1)"><icon-plus :size="15" />后插</button>
              <button type="button" :disabled="shots.length === 1" title="移除此镜（可撤销）" aria-label="移除此镜" @click="removeShotAt(index)"><icon-trash :size="15" /></button>
            </div>
          </div>

          <!-- 三栏主体：左参考素材 | 中画面与@资产绑定 | 右试拍与内嵌播放 -->
          <div class="rowGrid" :class="{ simpleGrid: !advanced && !shotReferences(shot).some(ref => ref.image) }">
            <!-- 左栏：参考素材（图1、图2… 自动编号） -->
            <section v-if="advanced || shotReferences(shot).some(ref => ref.image)" class="colRefs" @click.stop="select(shot.id)">
              <div class="colTitle">
                <span>参考素材 ({{ shotReferences(shot).length }})</span>
                <div class="colMiniActions">
                  <el-popover placement="bottom-start" :width="240" trigger="click">
                    <template #reference>
                      <button type="button" class="linkBtn">+ 关联</button>
                    </template>
                    <div class="bindPopover">
                      <div v-if="!assets.length" class="bindEmpty">
                        <p>还没有项目素材</p>
                        <button type="button" class="linkBtn" @click="assetsDrawerOpen = true">去添加角色/场景</button>
                      </div>
                      <template v-else>
                        <button
                          v-for="asset in assets"
                          :key="asset.id"
                          type="button"
                          class="bindOption"
                          :class="{ active: isAssetBound(shot, asset.id) }"
                          @click="toggleShotAsset(shot.id, asset.id)"
                        >
                          <span class="dot" :class="asset.kind"></span>
                          <span class="name">{{ asset.name }}</span>
                          <small>{{ isAssetBound(shot, asset.id) ? '已关联' : asset.image ? '关联' : '缺照' }}</small>
                        </button>
                        <button type="button" class="linkBtn manageLink" @click="assetsDrawerOpen = true">管理素材库…</button>
                      </template>
                    </div>
                  </el-popover>
                  <button type="button" class="linkBtn" :disabled="uploading" @click="triggerShotImageUpload(shot.id)">
                    {{ shot.image ? '换图' : '+ 配图' }}
                  </button>
                </div>
              </div>

              <div v-if="shotReferences(shot).length" class="refGrid">
                <div v-for="item in shotReferences(shot)" :key="`${item.source}-${item.assetId || item.slot}`" class="refTile" :class="{ missing: item.missingImage }">
                  <span class="slotBadge">{{ item.missingImage ? '缺图' : shot.startFrame || shot.endFrame ? '备用' : '图' + item.slot }}</span>
                  <button
                    type="button"
                    class="removeRef"
                    title="移除该参考"
                    @click.stop="removeShotRef(shot.id, item)"
                  >×</button>
                  <img v-if="item.image" :src="files.thumbnailUrl(item.image, 256)" :alt="item.name" class="clickableThumb" title="点击查看大图" @click.stop="openRefLightbox(item)" />
                  <button v-else type="button" class="missingPlaceholder" @click.stop="assetsDrawerOpen = true">
                    <span>待补图片</span>
                  </button>
                  <div class="refLabel">
                    <span class="dot" :class="item.kind"></span>
                    <span class="refName" :title="item.name">{{ item.name }}</span>
                  </div>
                </div>
              </div>
              <div v-else class="refEmpty">
                <p>暂无参考图</p>
                <small>可直接文生视频，或关联角色/场景图保一致性</small>
              </div>
            </section>

            <!-- 中栏：画面文案 + 彩色 @资产 绑定胶囊 + 台词 + 可展开提示词 -->
            <section class="colPrompt" @click.stop="select(shot.id)">
              <div class="colTitle">
                <span>画面描述与台词</span>
                <div class="colMiniActions">
                  <button v-if="!advanced && !shotReferences(shot).some(ref => ref.image)" type="button" class="linkBtn" :disabled="uploading" @click="triggerShotImageUpload(shot.id)">+ 配图</button>
                  <el-popover v-if="assets.length && advanced" placement="bottom-end" :width="220" trigger="click">
                    <template #reference>
                      <button type="button" class="linkBtn">@ 插入素材</button>
                    </template>
                    <div class="bindPopover">
                      <button
                        v-for="asset in assets"
                        :key="asset.id"
                        type="button"
                        class="bindOption"
                        @click="insertAssetMention(shot, asset)"
                      >
                        <span class="dot" :class="asset.kind"></span>
                        <span class="name">@{{ asset.name }}</span>
                        <small>{{ asset.image ? '有图' : '缺照' }}</small>
                      </button>
                    </div>
                  </el-popover>
                  <button v-if="advanced || shot.promptOverride" type="button" class="linkBtn" @click="togglePromptPreview(shot.id)">
                    {{ expandedPromptIds[shot.id] ? '收起生成词' : '查看生成词' }}
                  </button>
                </div>
              </div>

              <textarea
                :ref="el => setVisualRef(shot.id, el as HTMLTextAreaElement | null)"
                class="visualArea"
                :value="shot.visual"
                rows="3"
                placeholder="这一镜里发生了什么？可用 @素材名 锁定角色与道具"
                @input="updateShot(shot.id, { userEdited: true, visual: ($event.target as HTMLTextAreaElement).value }, 'visual')"
                @blur="finishEdit"
              />

              <!-- 内联 @资产 可视化绑定条（缺照/图N 一眼可见） -->
              <div v-if="advanced && inlineMentions(shot).length" class="mentionStrip">
                <button
                  v-for="seg in inlineMentions(shot)"
                  :key="seg.assetId"
                  type="button"
                  class="mentionChip"
                  :class="[seg.kind, { missing: seg.missingImage }]"
                  :title="seg.missingImage ? '点击去素材库补充参考图' : shot.startFrame || shot.endFrame ? '指定帧优先，仅发送文字描述' : `已绑定为 图${seg.slot}`"
                  @click="assetsDrawerOpen = true"
                >
                  <span class="dot" :class="seg.kind"></span>
                  <span>{{ seg.name }}</span>
                  <strong v-if="seg.slot && !seg.missingImage">{{ shot.startFrame || shot.endFrame ? '备用' : '图' + seg.slot }}</strong>
                  <em v-else>缺照</em>
                </button>
              </div>

              <div class="dialogueRow">
                <span class="fieldTag">台词</span>
                <textarea
                  :rows="Math.min(5, shot.dialogue.split('\n').length)"
                  :value="shot.dialogue"
                  placeholder="没有对白可以留空"
                  title="每行一句，可写作「人物名：台词」。按回车换行。"
                  @input="updateShot(shot.id, { userEdited: true, dialogue: ($event.target as HTMLTextAreaElement).value }, 'dialogue')"
                  @blur="finishEdit"
                />
              </div>

              <!-- 可折叠的完整生成提示词（小白默认不打扰，专业用户可微调） -->
              <div v-if="(advanced || shot.promptOverride) && expandedPromptIds[shot.id]" class="advancedPromptBox">
                <div class="advHead">
                  <span>提交给视频模型的完整提示词（已自动融合画风、素材与镜头）</span>
                  <button v-if="shot.promptOverride" type="button" class="linkBtn" @click="updateShot(shot.id, { promptOverride: undefined })">恢复自动拼接</button>
                </div>
                <textarea
                  class="advArea"
                  rows="4"
                  :value="shot.promptOverride ?? compiledPrompt(shot)"
                  @input="updateShot(shot.id, { promptOverride: ($event.target as HTMLTextAreaElement).value }, 'promptOverride')"
                  @blur="finishEdit"
                />
              </div>
            </section>

            <!-- 右栏：单镜试拍、内嵌播放、版本采纳、截当前帧、上传本地视频 -->
            <section class="colOutput" @click.stop="select(shot.id)">
              <div class="colTitle">
                <span>成片与版本</span>
                <div class="colMiniActions">
                  <button
                    v-if="displayVersion(shot)"
                    type="button"
                    class="linkBtn"
                    title="截取当前画面作为下一镜首帧"
                    @click="captureFrameToNext(shot, index)"
                  >
                    <icon-camera :size="13" />截当前帧
                  </button>
                  <button v-if="displayVersion(shot) && !shot.pendingTaskId && !isShotBusy(shot.id)" type="button" class="linkBtn" :disabled="uploading" @click="triggerShotVideoUpload(shot.id)">导入新版本</button>
                </div>
              </div>

              <!-- 进行中 / 排队中 / 复查中状态 -->
              <div v-if="isShotBusy(shot.id)" class="outputBusy">
                <div class="spinner"></div>
                <strong>{{ runtime[shot.id]?.message || '正在生成视频…' }}</strong>
                <small v-if="runtime[shot.id]?.startedAt">已用 {{ elapsedLabel(runtime[shot.id]!.startedAt!) }}</small>
                <button type="button" class="miniActionBtn" @click="cancelShot(shot.id)">{{ runtime[shot.id]?.status === "recovering" ? "停止复查" : "取消任务" }}</button>
              </div>

              <!-- 存在上次中断未核对的在途任务 -->
              <div v-else-if="shot.pendingTaskId" class="outputRecover">
                <strong>检测到未核对的在途任务</strong>
                <small>{{ runtime[shot.id]?.error || '先复查结果，避免重复提交。' }}</small>
                <small :title="shot.pendingTaskId">{{ shot.pendingTaskModel }} · {{ shot.pendingTaskId.slice(0, 8) }}</small>
                <div class="recoverBtns">
                  <button type="button" class="miniActionBtn primary" @click="recoverShot(shot.id)">复查原任务</button>
                  <button type="button" class="miniActionBtn" @click="cancelShot(shot.id)">请求取消</button>
                </div>
              </div>

              <!-- 已有视频版本：内嵌播放器 + 版本切换 + 采用这版 + 重拍 -->
              <div v-else-if="displayVersion(shot)" class="outputReady">
                <videoPlayer
                  :key="displayVersion(shot)!.id"
                  class="shotVideo"
                  :active="active && !exportDialogOpen"
                  :src="mediaUrl(displayVersion(shot)!.path)"
                  :label="`第 ${index + 1} 镜视频`"
                  @loadedmetadata.capture="storeDuration(shot.id, displayVersion(shot)!.id, $event)"
                />
                <div v-if="shot.adoptedVersionId && shot.versions?.at(-1)?.source === 'generated' && shot.adoptedVersionId !== shot.versions.at(-1)?.id" class="versionFacts">
                  正在使用 v{{ shot.versions.findIndex(v => v.id === shot.adoptedVersionId) + 1 }}，可切换至 v{{ shot.versions.length }} 查看最新结果。
                </div>
                <div class="versionBar">
                  <div class="versionTabs">
                    <button
                      v-for="(ver, vIdx) in shot.versions || []"
                      :key="ver.id"
                      type="button"
                      class="verChip"
                      :class="{ viewing: displayVersion(shot)?.id === ver.id, adopted: shot.adoptedVersionId === ver.id }"
                      @click="activeVersionId[shot.id] = ver.id"
                    >
                      v{{ vIdx + 1 }}<span v-if="shot.adoptedVersionId === ver.id"> ✓</span>
                    </button>
                  </div>
                  <div class="takeActions">
                    <button
                      v-if="displayVersion(shot)!.id !== shot.adoptedVersionId"
                      type="button"
                      class="miniActionBtn primary"
                      @click="adoptVersion(shot.id, displayVersion(shot)!.id)"
                    >
                      用这版
                    </button>
                    <button v-else-if="advanced" type="button" class="miniActionBtn" title="保留所有版本，暂时移出粗剪与导出" @click="unpickVersion(shot.id)">取消采纳</button>
                    <button v-if="selectedVideoModel" type="button" class="miniActionBtn" @click="requestGenerateShots([shot.id], true)">重拍</button>
                  </div>
                </div>
                <div v-for="facts in versionFacts(shot)" :key="facts.measured" class="versionFacts">
                  <div v-if="facts.measured">实测 {{ facts.measured }}</div>
                  <div v-if="facts.requested">申请 {{ facts.requested }}</div>
                  <strong v-if="facts.warning">{{ facts.warning }}</strong>
                  <div v-if="facts.reviewLabel" class="reviewLine">
                    <span :class="['reviewTag', facts.reviewVerdict]">{{ facts.reviewLabel }}</span>
                    <button type="button" class="linkBtn" @click.stop="reviewDialogOpen = true">审片详情</button>
                  </div>
                  <div v-if="!adoptedVideoVersion(shot)">点「用这版」后加入粗剪和导出。</div>
                </div>
                <p v-if="runtime[shot.id]?.status === 'failed' && runtime[shot.id]?.error" class="inlineError">
                  上次重拍失败：{{ runtime[shot.id]?.error }}（已保留当前可用版本）
                </p>
              </div>

              <!-- 尚无视频：引导试拍或上传 -->
              <div v-else class="outputEmpty">
                <p v-if="runtime[shot.id]?.status === 'failed' && runtime[shot.id]?.error" class="inlineError">
                  {{ runtime[shot.id]?.error }}
                </p>
                <p v-else class="emptyTip">{{ selectedVideoModel ? '尚未生成视频' : '可以直接预演，也能用自己的视频成片' }}</p>
                <div class="emptyActions">
                  <button v-if="selectedVideoModel" type="button" class="miniActionBtn primary" @click="requestGenerateShots([shot.id], true)">
                    <icon-movie :size="14" />{{ runtime[shot.id]?.status === 'failed' ? '重试这一镜' : '试拍这一镜' }}
                  </button>
                  <button type="button" class="miniActionBtn" :class="{ primary: !selectedVideoModel }" :disabled="uploading" @click="triggerShotVideoUpload(shot.id)">导入视频片段</button>
                </div>
              </div>
            </section>
          </div>

          <!-- 卡底折叠栏：画面与节奏辅助（首尾帧 · 配音 · 片尾停留） -->
          <div class="cardFooter" @click.stop>
            <button type="button" class="footerToggle" @click="framesOpen[shot.id] = !framesOpen[shot.id]">
              <span>画面与节奏辅助 · 首尾帧 / 配音 / 片尾停留</span>
              <span v-if="shot.startFrame || shot.endFrame || shot.audioPath || (shot.tailHoldSeconds && shot.tailHoldSeconds > 0)" class="readyDot">
                {{ [
                  shot.startFrame || shot.endFrame ? '首尾帧' : '',
                  shot.audioPath ? (shot.audioDuration ? `配音 ${shot.audioDuration}s` : '已配音') : '',
                  shot.tailHoldSeconds ? `停留 +${shot.tailHoldSeconds}s` : '',
                ].filter(Boolean).join(' · ') }}
              </span>
              <span v-else class="mutedDot">可选</span>
              <icon-chevron-down :size="14" :class="{ rotated: framesOpen[shot.id] }" />
            </button>
            <div v-if="framesOpen[shot.id]" class="framesPanel">
              <div class="frameSlot">
                <span class="slotName">首帧</span>
                <img v-if="shot.startFrame" :src="files.thumbnailUrl(shot.startFrame, 256)" alt="首帧" />
                <span v-else class="frameBlank">未设置</span>
                <div class="frameBtns">
                  <button type="button" class="linkBtn" @click="triggerFrameUpload(shot.id, 'startFrame')">{{ shot.startFrame ? '更换' : '上传' }}</button>
                  <button v-if="shot.startFrame" type="button" class="linkBtn" @click="updateShot(shot.id, { startFrame: undefined })">清除</button>
                </div>
              </div>
              <div class="frameSlot">
                <span class="slotName">尾帧</span>
                <img v-if="shot.endFrame" :src="files.thumbnailUrl(shot.endFrame, 256)" alt="尾帧" />
                <span v-else class="frameBlank">未设置</span>
                <div class="frameBtns">
                  <button type="button" class="linkBtn" @click="triggerFrameUpload(shot.id, 'endFrame')">{{ shot.endFrame ? '更换' : '上传' }}</button>
                  <button v-if="shot.endFrame" type="button" class="linkBtn" @click="updateShot(shot.id, { endFrame: undefined })">清除</button>
                </div>
              </div>
              <div class="frameSlot audioSlot">
                <span class="slotName">逐镜配音</span>
                <audio v-if="shot.audioPath" :src="mediaUrl(shot.audioPath)" controls preload="metadata" class="miniAudio" />
                <span v-else class="frameBlank">默认原声/无配音</span>
                <div class="frameBtns">
                  <button type="button" class="linkBtn" :disabled="!!dubbingShotId || uploading" @click="handleGenerateAudio(shot)">
                    {{ dubbingShotId === shot.id ? '生成中…' : selectedAudioModel ? 'AI 配音' : '配音设置' }}
                  </button>
                  <button type="button" class="linkBtn" :disabled="!!dubbingShotId || uploading" @click="triggerShotAudioUpload(shot.id)">{{ shot.audioPath ? '换音频' : '上传配音' }}</button>
                  <button v-if="shot.audioPath" type="button" class="linkBtn" @click="updateShot(shot.id, { audioPath: undefined, audioDuration: undefined, appliedVoices: undefined })">清除</button>
                </div>
                <div v-if="shot.audioDuration && shot.audioDuration > playLength(shot) + 0.03" class="audioOverflowHint">
                  <span>配音多出 {{ seconds(shot.audioDuration - playLength(shot)) }} 秒，尾句会被截断</span>
                  <button v-if="!adoptedVideoVersion(shot)" type="button" class="linkBtn" @click="updateShot(shot.id, { durationSeconds: seconds(shot.audioDuration + 0.4) })">延长计划时长</button>
                  <button v-else-if="shot.audioDuration - baseDuration(shot) <= 5" type="button" class="linkBtn"
                    @click="updateShot(shot.id, { tailHoldSeconds: seconds(Math.min(5, shot.audioDuration - baseDuration(shot) + 0.2)) })">补足片尾停留</button>
                  <span v-else>最多可停留 5 秒，请缩短配音或更换片段</span>
                </div>
              </div>
              <div class="frameSlot holdSlot">
                <span class="slotName" title="无需重新生成视频，导出时自动定格最后一帧留出情绪停顿">片尾停留</span>
                <div class="holdBtns">
                  <button
                    v-for="hold in [0, 0.5, 1, 2]"
                    :key="hold"
                    type="button"
                    class="holdChip"
                    :class="{ active: (shot.tailHoldSeconds || 0) === hold }"
                    @click="updateShot(shot.id, { tailHoldSeconds: hold || undefined })"
                  >
                    {{ hold === 0 ? '无' : `+${hold}s` }}
                  </button>
                </div>
              </div>
              <div class="frameSlot stateSlot">
                <span class="slotName" title="记录从本镜起延续的剧情状态，避免跨镜衣服变干或道具丢失">剧情状态</span>
                <input
                  type="text"
                  class="continuityInput"
                  :value="shot.continuityNote || ''"
                  placeholder="可选，如：红围巾已淋湿 / 手里已拿着纸飞机"
                  @change="updateShot(shot.id, { userEdited: true, continuityNote: ($event.target as HTMLInputElement).value.trim() || undefined })"
                />
              </div>
              <details v-if="voiceLines(shot).length" class="lineVoices">
                <summary>逐句配音 · {{ voiceLines(shot).length }} 句{{ shot.appliedVoices ? shot.appliedVoices === voiceMixKey(voiceLines(shot)) ? ' · 已应用' : ' · 录音或台词有变，请重新应用' : '' }}</summary>
                <p>每行台词可单独试听或替换。按角色名使用素材库中选择的音色，全部就绪后在本地合并。</p>
                <div v-for="(line, n) in voiceLines(shot)" :key="line.key" class="voiceRow">
                  <span>{{ n + 1 }} · {{ line.speaker || '台词' }}<small v-if="line.speaker" class="voiceTag">{{ speakerVoiceLabel(line.speaker) }}</small>　{{ line.text }}</span>
                  <small v-if="line.take">{{ line.start }} – {{ line.end }} 秒</small>
                  <audio v-if="line.take" :src="mediaUrl(line.take.path)" controls preload="metadata" />
                  <button type="button" class="linkBtn" :disabled="!!dubbingShotId || uploading" @click="triggerShotAudioUpload(shot.id, line)">{{ line.take ? '换录音' : '上传这句' }}</button>
                  <button v-if="selectedAudioModel" type="button" class="linkBtn" :disabled="!!dubbingShotId || uploading || !line.text" @click="handleGenerateAudio(shot, line)">AI 配这句</button>
                </div>
                <div class="voiceBatchBar">
                  <button
                    v-if="selectedAudioModel && voiceLines(shot).some(line => !line.take)"
                    type="button"
                    class="miniActionBtn"
                    :disabled="!!dubbingShotId || uploading"
                    @click="handleGenerateAllLines(shot)"
                  >
                    {{ dubbingShotId === shot.id ? '正在逐句配音…' : '一键按角色音色配齐本镜' }}
                  </button>
                  <button type="button" class="miniActionBtn primary" :disabled="!!dubbingShotId || uploading || voiceLines(shot).some(line => !line.take) || shot.appliedVoices === voiceMixKey(voiceLines(shot))"
                    @click="applyDubbing(shot)">应用逐句配音</button>
                </div>
              </details>
            </div>
          </div>
        </article>

        <!-- 底部新增镜头 & 单镜「想想接下来」 -->
        <div class="boardBottomActions">
          <button type="button" class="addShotWide" @click="insertShot(shots.length)"><icon-plus :size="17" />新增镜头</button>
        </div>

        <div v-if="shots.length === 1 || ideasOpen || surprise || response" class="ideas">
          <div class="ideasHeader">
            <button type="button" :aria-expanded="ideasOpen" @click="ideasOpen = !ideasOpen"><icon-bulb :size="18" />想想接下来<icon-chevron-down :size="15" /></button>
            <button v-if="advanced || languageModels.length" type="button" class="miniActionBtn primary" @click="openKickoff('expand')"><icon-sparkles :size="14" />让 AI 帮我展开成多镜</button>
            <span v-if="ideasOpen" class="ideaHint">手动补写无需模型，加入分镜后保存</span>
          </div>
          <div v-if="ideasOpen" class="ideaFields">
            <label>突然发生了什么？<textarea v-model="surprise" rows="2" /></label>
            <label>主角怎么回应？<textarea v-model="response" rows="2" /></label>
            <button type="button" class="primary" :disabled="!surprise.trim() && !response.trim()" @click="appendIdeas">加入分镜</button>
          </div>
        </div>
      </div>
    </main>

    <!-- 底部全局心跳状态栏：仅分镜精修视图显示 -->
    <footer v-if="current && !preview && viewMode === 'storyboard'" class="statusFooter">
      <div class="stats">
        <span>分镜 {{ shots.length }}</span>
        <span>已采纳 {{ adoptedCount }}/{{ shots.length }}</span>
        <span>素材 {{ assets.length }}</span>
        <span>计划时长 {{ total }} 秒</span>
      </div>
      <div class="queueControls">
        <span v-if="runningCount || queuedCount" class="queuePill" :class="{ paused }">
          并发 {{ production.concurrency }} · 运行 {{ runningCount }} · 排队 {{ queuedCount }}
        </span>
        <button v-if="runningCount || queuedCount" type="button" class="miniFooterBtn" @click="togglePause">
          {{ paused ? '继续队列' : '暂停新任务' }}
        </button>
        <div class="progressWrap">
          <span>完成度 {{ completionPercent }}%</span>
          <div class="bar"><div class="fill" :style="{ width: `${completionPercent}%` }"></div></div>
        </div>
      </div>
    </footer>

    <!-- 隐藏文件选择器 -->
    <input ref="imagePicker" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="onShotImageSelected" />
    <input ref="framePicker" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="onFrameSelected" />
    <input ref="videoPicker" type="file" hidden accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v" @change="onShotVideoSelected" />
    <input ref="audioPicker" type="file" hidden accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.mp3,.wav,.m4a,.ogg" @change="onShotAudioSelected" />

    <!-- 原稿对话框 -->
    <el-dialog v-model="sourceOpen" title="创作原稿" width="min(640px, 92vw)" appendToBody>
      <div class="original">{{ source }}</div>
      <template v-if="current" #footer>
        <el-button title="导出编辑后的文字和时长，不含配图" @click="downloadCopy">下载当前分镜表 (.md)</el-button>
      </template>
    </el-dialog>

    <!-- 分镜质检 & 提交前确认弹窗 -->
    <el-dialog v-model="preflightOpen" :title="preflightMode === 'confirm' ? '确认生成视频' : '分镜质检'" width="min(650px, 94vw)" alignCenter appendToBody>
      <div v-if="preflightReport" class="preflightBody">
        <div class="preflightSummary">
          <div>
            <strong v-if="preflightMode === 'check'">全片 {{ shots.length }} 镜 · 计划 {{ total }} 秒</strong>
            <strong v-else>本次拍摄 {{ preflightReport.estimatedCalls }} 段 · 共 {{ submissionSeconds }} 秒</strong>
            <p v-if="preflightMode === 'confirm' && reshootLabels.length" class="subLine">第 {{ reshootLabels.join('、') }} 段将重拍，会产生新调用，保留已有版本。</p>
            <p v-if="selectedVideoModel" class="subLine">
              使用模型：{{ selectedVideoModel.providerLabel ? `${selectedVideoModel.providerLabel} · ` : '' }}{{ selectedVideoModel.label }}
            </p>
            <p v-else class="subLine">本地检查画面描述与素材，预演和导入片段无需配置模型。</p>
          </div>
          <span v-if="preflightReport.durationChanged" class="durationDelta">
            总时长 {{ preflightReport.totalPlannedSeconds }}s → {{ preflightReport.totalAdjustedSeconds }}s
          </span>
        </div>

        <section v-if="preflightMode === 'confirm' && preflightReport.specs.length" class="specReview">
          <div v-if="simpleBatch" class="batchSpec">{{ batchSpec }}</div>
          <div v-if="preflightReport.specs.some(row => row.canUpgrade)" class="qualitySwitch">
            <el-button-group>
              <el-button :type="reviewQuality === 'standard' ? 'primary' : 'default'" @click="chooseQuality('standard')">标准画质</el-button>
              <el-button :type="reviewQuality === 'high' ? 'primary' : 'default'" @click="chooseQuality('high')">高清画质</el-button>
            </el-button-group>
            <span>高清可能增加费用</span>
          </div>
          <label v-if="preflightReport.canProceed && shotLinks.size" class="chainOption">
            <input v-model="chainSeamMode" type="checkbox" />
            <span><strong>自动接上动作</strong> · {{ shotLinks.size }} 处可用上一段的结尾画面接着拍。{{ chainSeamMode ? '需按顺序拍摄，图生视频的价格可能不同。' : '已关闭，各段将独立拍摄。' }}</span>
          </label>
          <div v-if="simpleBatch" class="reviewActions">
            <button type="button" class="detailToggle" :aria-expanded="showShotSpecs" @click="showShotSpecs = !showShotSpecs">
              {{ showShotSpecs ? '收起逐段详情' : '查看每段画面和规格' }}
            </button>
          </div>
          <div v-if="!simpleBatch || showShotSpecs">
            <div v-for="row in preflightReport.specs" :key="row.shotId" class="specLine">
              <b>{{ row.shotLabel }}</b>
              <div>
                {{ describeVideoSpec(row.spec) }} · {{ chainSeamMode && shotLinks.has(row.shotId) ? "沿用上一段的结尾画面" : row.references }}
                <div v-if="simpleBatch || preflightReport.specs.length === 1" class="specVisual">{{ row.visual }}</div>
                <details v-else><summary>查看画面</summary>{{ row.visual }}</details>
              </div>
            </div>
          </div>
        </section>

        <div v-if="preflightReport.skippedShots.length" class="preflightBlock">
          <h4>自动跳过（防重复提交）</h4>
          <ul>
            <li v-for="item in preflightReport.skippedShots" :key="item.shotId">
              <span>{{ item.shotLabel }}：{{ item.reason }}</span>
            </li>
          </ul>
        </div>

        <div v-if="preflightReport.issues.length" class="preflightBlock">
          <h4>检查项（{{ preflightReport.issues.length }}）</h4>
          <div v-for="(issue, idx) in preflightReport.issues" :key="idx" class="issueRow" :class="issue.severity">
            <div class="issueText">
              <strong>{{ issue.shotLabel }}</strong>
              <span>{{ issue.message }}</span>
            </div>
            <button v-if="issue.shotId" type="button" class="locateBtn" @click="locateShot(issue.shotId, issue.timing)">{{ issue.timing ? '调整时长或拆分' : '定位' }}</button>
          </div>
        </div>

        <el-alert
          v-else-if="preflightMode === 'check' || (viewMode !== 'simple' && preflightReport.canProceed)"
          type="success"
          :closable="false"
          showIcon
          :title="preflightMode === 'check' ? '未发现需要调整的分镜' : '检查通过，可以提交生成'"
        />
      </div>

      <template #footer>
        <p v-if="preflightMode === 'confirm' && preflightReport?.canProceed" class="providerNotice">
          确认后将用你的 API Key 提交给{{ selectedVideoModel?.providerLabel || '所选服务商' }}。费用以该服务商账单为准，织梦工坊不另收费。
        </p>
        <div class="dialogFooter">
          <el-button :type="preflightMode === 'check' ? 'primary' : 'default'" @click="preflightOpen = false">{{ preflightMode === 'check' ? '完成' : '取消' }}</el-button>
          <el-button v-if="preflightMode === 'confirm' && preflightReport?.missingModel" type="primary" @click="openMediaSettingsFromModal">绑定模型 Key</el-button>
          <el-button
            v-else-if="preflightMode === 'confirm' && preflightReport?.canProceed"
            type="primary"
            @click="confirmQueuedGeneration"
          >
            确认生成（{{ preflightReport.estimatedCalls }} 段）
          </el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 素材库抽屉 -->
    <storyAssetsDrawer
      v-model="assetsDrawerOpen"
      :directory="directory"
      :assets="assets"
      :production="production"
      :files="files"
      :currentShotId="current?.id"
      :currentShotAssetIds="current ? shotReferences(current).flatMap(item => item.assetId ? [item.assetId] : []) : []"
      :shots="shots"
      @importing="uploading = $event"
      :hasImageModel="!!selectedImageModel"
      :voices="selectedAudioModel?.voices"
      :assetRuntime="assetRuntime"
      :batchRunning="batchAssetRunning"
      :onGenerateImage="generateAssetImage"
      :onGenerateAllMissing="generateAllMissingAssets"
      @updateAssets="setAssets"
      @updateVisualBible="patchProduction({ visualBible: $event })"
      @toggleBind="current && toggleShotAsset(current.id, $event)"
      @openMediaSettings="openMediaSettings"
    />

    <!-- AI 导演审片与局部返工室 -->
    <storyReviewDialog
      v-model="reviewDialogOpen"
      :shots="shots"
      :assets="assets"
      :files="files"
      :languageModels="languageModels"
      :hasVideoModel="!!selectedVideoModel"
      :onReviewShotLocal="reviewShotLocal"
      :onReviewShotVision="reviewShotVision"
      @fixLocalHold="handleReviewFixHold"
      @fixLocalBind="handleReviewFixBind"
      @fixLocalSeam="handleReviewFixSeam"
      @fixLocalTrim="handleShotTrimUpdate"
      @reshootShots="handleReviewReshoot"
      @locateShot="locateShot"
      @openLanguageSettings="openLanguageSettings"
    />

    <!-- 分镜卡参考图快捷大图预览灯箱 -->
    <el-dialog v-model="refLightboxOpen" :title="refLightboxTitle" width="min(880px, 94vw)" alignCenter appendToBody>
      <div v-if="refLightboxImage" class="refLightboxBody">
        <img :src="mediaUrl(refLightboxImage)" :alt="refLightboxTitle" />
      </div>
    </el-dialog>

    <!-- 开工确认卡 & AI 展开结构化导入窗 -->
    <storyKickoffDialog
      v-model="kickoffOpen"
      :source="source"
      :shots="shots"
      :production="production"
      :languageModels="languageModels"
      :initialMode="kickoffMode"
      :targetShotId="kickoffTargetShotId"
      :onGenerate="runStoryKickoff"
      @apply="applyKickoffPlan"
      @openLanguageSettings="openLanguageSettings"
    />

    <!-- 智能导演抽屉（一句话改片 · A/B 开头 · 三流派结尾 · 全片诊断） -->
    <storyDirectorDrawer
      v-model="directorOpen"
      :source="source"
      :shots="shots"
      :assets="assets"
      :production="production"
      :languageModels="languageModels"
      :onGenerateOpenings="runDirectorOpenings"
      :onGenerateEndings="runDirectorEndings"
      :onGenerateEdit="runDirectorEdit"
      @applyEditPlan="applyDirectorEditPlan"
      @applyOpening="applyDirectorOpening"
      @applyEnding="applyDirectorEnding"
      @locateShot="locateShot"
      @openLanguageSettings="openLanguageSettings"
    />

    <!-- 镜头连续性与接镜对照台 -->
    <storyContinuityDialog
      v-model="continuityOpen"
      :directory="directory"
      :shots="shots"
      :assets="assets"
      :files="files"
      @setStartFrame="applySeamStartFrame"
      @autoBindAll="autoBindAllMentions"
      @locateShot="locateShot"
      @openAssets="assetsDrawerOpen = true"
    />

    <!-- 成片导出弹窗 -->
    <storyExportDialog
      v-model="exportDialogOpen"
      v-model:audioMode="audioMode"
      :directory="directory"
      :title="title"
      :shots="shots"
      :ratio="production.ratio"
      :projectCoverPath="projectCoverPath"
      :lastExport="lastExport"
      :files="files"
      @exportReady="setStoryMeta({ lastExport: $event })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onScopeDispose, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import videoPlayer from "@/components/videoPlayer.vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { getNodeModelKey } from "@toonflow/nodes-scaffold/nodeAi";
import { useWorkspaceStore } from "@/stores/workspace";
import {
  IconArrowBackUp, IconArrowDown, IconArrowForwardUp, IconArrowLeft, IconArrowUp, IconArrowsJoin, IconBulb,
  IconCamera, IconCheck, IconChevronDown, IconDownload, IconEdit, IconEyeCheck, IconFileText, IconLayoutGrid, IconMovie,
  IconPlayerPause, IconPlayerPlay, IconPlayerSkipBack, IconPlayerSkipForward, IconPlaylistAdd, IconPlus, IconScissors,
  IconSettings, IconShieldCheck, IconSparkles, IconTrash, IconUsers, IconVolume, IconVolumeOff,
} from "@tabler/icons-vue";
import {
  adoptedVideoVersion,
  createNextEpisode,
  dialogueCues,
  formatSimpleShotCaption,
  voiceLines,
  voiceMixKey,
  type VoiceLine,
  newShot,
  seconds,
  validDuration,
  type QueuedShotIntent,
  type ShotVideoVersion,
  type StoryAsset,
  type StoryProductionConfig,
  type StoryShot,
} from "../localStory";
import type { ExportAudioMode } from "../dramaEngine";
import { useStoryDraft, type SaveStoryNode } from "../useStoryDraft";
import {
  STORY_STYLE_PRESETS,
  assetPattern,
  buildShotVideoPrompt,
  planVideoSpec,
  captureVideoFrameBlob,
  extractInlineAssetSegments,
  getShotReferences,
  recommendTrialShot,
  runStoryPreflight,
  describeVideoSpec,
  inspectVideoVersion,
  type ShotQuality,
  type ResolvedShotReference,
  type StoryPreflightReport,
} from "../storyProduction";
import { useStoryProduction } from "../useStoryProduction";
import { applyStoryExpandPlan, type KickoffSpec, type StoryExpandPlan } from "../storyWriter";
import {
  analyzeStoryDirection,
  applyNaturalEditPlan,
  type EndingAlternative,
  type NaturalEditPlan,
  type OpeningAlternative,
} from "../storyDirector";
import { analyzeStoryContinuity, autoBindMentionedAssets, planShotLinks } from "../storyContinuity";

import { extractWorkspaceVideoFrame } from "../dramaExport";
import storyAssetsDrawer from "./storyAssetsDrawer.vue";
import storyContinuityDialog from "./storyContinuityDialog.vue";
import storyDirectorDrawer from "./storyDirectorDrawer.vue";
import storyExportDialog from "./storyExportDialog.vue";
import storyKickoffDialog from "./storyKickoffDialog.vue";
import storyReviewDialog from "./storyReviewDialog.vue";
import storySimpleStudio from "./storySimpleStudio.vue";

const props = defineProps<{ directory: string; title: string; active: boolean; saveNode?: SaveStoryNode }>();
const emit = defineEmits<{ professional: [] }>();
const router = useRouter();
const workspaceStore = useWorkspaceStore();
const openSettingsPanel = inject<((id: string) => void) | undefined>("openSettingsPanel", undefined);

const {
  files, source, episodeNumber, viewMode, storySummary, targetSeconds, lastExport, projectCoverPath, saveProjectCover,
  persistedQueueItems, setPersistedQueueItems, storyRevisions, saveStoryRevision, restoreStoryRevision,
  shots, assets, production, selected, current, dirty, loadError, saveError,
  load, downloadDraft, flushSave, cancelSave, finishEdit, select, replace, updateShot, patchShotSystem,
  setAssets, setViewMode, setStoryMeta, patchProduction, undo, undoStack, redoStack,
} = useStoryDraft(props.directory, props.saveNode);

const {
  videoModels, languageModels, selectedVideoModel, selectedImageModel, selectedAudioModel, runtime, assetRuntime, batchAssetRunning,
  runtimeStatusMap, runningCount, queuedCount, recoverableQueueItems, clearRecoverableQueue, paused, isShotBusy, requestSignature, enqueueShots, recoverShot, cancelShot, togglePause,
  uploadShotVideo, uploadShotAudio, generateShotAudio, generateMissingVoiceLines, applyVoiceLines, generateAssetImage, generateAllMissingAssets,
  generateStoryPlan, generateDirectorOpenings, generateDirectorEndings, generateDirectorEdit, reviewShotLocal, reviewShotVision, recommendSmartCovers,
} = useStoryProduction({
  directory: props.directory,
  files,
  shots,
  assets,
  production,
  persistedQueueItems,
  setPersistedQueueItems,
  patchShotSystem,
  patchProduction,
  flushSave,
});

const simpleStudioRef = ref<InstanceType<typeof storySimpleStudio>>();

const advanced = ref(false);
const reviewQuality = ref<ShotQuality>("standard");
const chainSeamMode = ref(true);
const sourceOpen = ref(false);
const assetsDrawerOpen = ref(false);
const exportDialogOpen = ref(false);
const directorOpen = ref(false);
const continuityOpen = ref(false);
const reviewDialogOpen = ref(false);
const kickoffOpen = ref(false);
const kickoffMode = ref<KickoffSpec["mode"]>("expand");
const kickoffTargetShotId = ref<string | undefined>();
const preflightOpen = ref(false);
const refLightboxOpen = ref(false);
const refLightboxImage = ref("");
const refLightboxTitle = ref("");
const preflightMode = ref<"check" | "confirm">("check");
const preflightReport = ref<StoryPreflightReport>();
const showShotSpecs = ref(false);
const simpleBatch = computed(() => viewMode.value === "simple" && (preflightReport.value?.specs.length ?? 0) > 1);
const submissionSeconds = computed(() => seconds(preflightReport.value?.specs.reduce((sum, row) => sum + row.spec.duration, 0) ?? 0));
const batchSpec = computed(() => {
  const specs = preflightReport.value?.specs ?? [];
  const first = specs[0]?.spec;
  if (!first) return "";
  const resolutions = [...new Set(specs.map(row => row.spec.resolution || "默认分辨率"))];
  const sound = first.generateAudio ? "生成原声" : "不生成原声";
  const duration = specs.every(row => row.spec.duration === first.duration) ? `每段 ${first.duration} 秒` : "按内容分配时长";
  return [duration, first.ratio, resolutions.join(" / "), sound].join(" · ");
});
const shotLinks = computed(() => planShotLinks(shots.value, assets.value, selectedVideoModel.value, preflightReport.value?.readyShotIds ?? []));
const pickedIds = ref<string[]>([]);
const pickedShots = computed(() => shots.value.filter(shot => pickedIds.value.includes(shot.id) && !protectedShot(shot)).map(shot => shot.id));
watch(advanced, enabled => { if (!enabled) pickedIds.value = []; });
const reshootLabels = computed(() => shots.value.flatMap((shot, index) => shot.versions?.length && preflightReport.value?.readyShotIds.includes(shot.id) ? [shot.shotNumber || index + 1] : []));

const visualRefs = new Map<string, HTMLTextAreaElement>();
const mediaUrl = files.mediaUrl;
const imagePicker = ref<HTMLInputElement>();
const framePicker = ref<HTMLInputElement>();
const videoPicker = ref<HTMLInputElement>();
const audioPicker = ref<HTMLInputElement>();
const pendingUploadShotId = ref("");
const pendingFrameField = ref<"startFrame" | "endFrame">("startFrame");
const uploading = ref(false);
const dubbingShotId = ref("");
const creatingSequel = ref(false);

const expandedPromptIds = reactive<Record<string, boolean>>({});
const framesOpen = reactive<Record<string, boolean>>({});
const activeVersionId = reactive<Record<string, string>>({});

const ideasOpen = ref(false);
const surprise = ref("");
const response = ref("");
const now = ref(Date.now());
let clockTimer: ReturnType<typeof setInterval> | undefined;

const total = computed(() => seconds(shots.value.reduce((sum, row) => sum + row.durationSeconds, 0)));
const adoptedCount = computed(() => shots.value.filter(shot => !!adoptedVideoVersion(shot)).length);
const pendingChoices = computed(() => shots.value.filter(shot => shot.versions?.length && !adoptedVideoVersion(shot) && !protectedShot(shot)));
const remainingShotIds = computed(() => shots.value.filter(shot => !shot.versions?.length && !protectedShot(shot)).map(shot => shot.id));
const completionPercent = computed(() => (shots.value.length ? Math.round((adoptedCount.value / shots.value.length) * 100) : 0));
const recommendedTrial = computed(() => {
  const available = shots.value.filter(shot => !protectedShot(shot));
  const rec = recommendTrialShot(available, assets.value);
  return {
    index: rec.index < 0 ? -1 : shots.value.indexOf(available[rec.index]!),
    reason: rec.reason,
  };
});
const recommendedTrialIndex = computed(() => recommendedTrial.value.index);
const directorNoteCount = computed(() => analyzeStoryDirection(shots.value, assets.value, production.value).length);
const continuityIssueCount = computed(() => analyzeStoryContinuity(shots.value, assets.value).issues.length);
const reviewAlertCount = computed(() =>
  shots.value.filter(shot => {
    const ver = adoptedVideoVersion(shot) ?? shot.versions?.at(-1);
    return ver?.review && ver.review.verdict !== "pass";
  }).length,
);
const currentModelKey = computed(() => selectedVideoModel.value ? getNodeModelKey(selectedVideoModel.value) : "");
const numberText = (value: number) => String(value).padStart(2, "0");

defineExpose({
  flushSave: async () => {
    if (uploading.value) throw new Error("素材正在导入，请稍等");
    await flushSave();
  },
  cancelSave,
});

function setVisualRef(id: string, el: HTMLTextAreaElement | null) {
  if (el) visualRefs.set(id, el);
  else visualRefs.delete(id);
}

function openMediaSettings() {
  if (openSettingsPanel) openSettingsPanel("mediaModel");
  else ElMessage.info("请在右上角「设置 → 媒体模型」中配置可用模型接口");
}

function openLanguageSettings() {
  if (openSettingsPanel) openSettingsPanel("languageModel");
  else ElMessage.info("请在右上角「设置 → 文本模型」中配置任意语言模型");
}

function openKickoff(mode: KickoffSpec["mode"], targetShotId?: string) {
  kickoffMode.value = mode;
  kickoffTargetShotId.value = targetShotId;
  kickoffOpen.value = true;
}

function runStoryKickoff(spec: KickoffSpec, modelKey: string, signal: AbortSignal) {
  return generateStoryPlan({ spec, modelKey, source: source.value, signal });
}

function runDirectorOpenings(modelKey: string, signal: AbortSignal) {
  return generateDirectorOpenings({ modelKey, source: source.value, signal });
}

function runDirectorEndings(modelKey: string, signal: AbortSignal) {
  return generateDirectorEndings({ modelKey, source: source.value, signal });
}

function runDirectorEdit(instruction: string, modelKey: string, signal: AbortSignal) {
  return generateDirectorEdit({ instruction, modelKey, signal });
}

function applyDirectorEditPlan(plan: NaturalEditPlan) {
  const res = applyNaturalEditPlan({ plan, shots: shots.value, assets: assets.value });
  if (!res.appliedCount) {
    return ElMessage.info(res.skippedBusyCount ? "所选镜头正在处理中，已跳过" : "没有需要应用的修改");
  }
  replace(res.shots, res.touchedShotIds[0] ?? selected.value);
  const busyHint = res.skippedBusyCount ? `（跳过 ${res.skippedBusyCount} 个在途镜头）` : "";
  ElMessage.success(`已精准更新 ${res.appliedCount} 个镜头，其余镜头与已采纳成片保持不变${busyHint}`);
}

function applyDirectorOpening(alt: OpeningAlternative) {
  const first = shots.value[0];
  if (!first) return;
  if (protectedShot(first)) return ElMessage.info("第 1 镜正在处理中，请稍后再替换开头");
  updateShot(first.id, {
    promptOverride: undefined,
    visual: alt.visual,
    dialogue: alt.dialogue,
    sound: alt.sound,
    shotSize: alt.shotSize || first.shotSize,
    cameraMove: alt.cameraMove || first.cameraMove,
  });
  ElMessage.success(`已采用「${alt.label}」更新第 1 镜，后续镜头保持不变`);
}

function applyDirectorEnding(alt: EndingAlternative) {
  const last = shots.value.at(-1);
  if (!last) return;
  if (protectedShot(last)) return ElMessage.info("最后一镜正在处理中，请稍后再替换结尾");
  updateShot(last.id, {
    promptOverride: undefined,
    visual: alt.visual,
    dialogue: alt.dialogue,
    sound: alt.sound,
    shotSize: alt.shotSize || last.shotSize,
    cameraMove: alt.cameraMove || last.cameraMove,
    tailHoldSeconds: alt.tailHoldSeconds,
  });
  ElMessage.success(`已采用「${alt.label}」更新最后一镜（片尾停留 +${alt.tailHoldSeconds}s），前面镜头保持不变`);
}

function applySeamStartFrame(payload: { shotId: string; path: string }) {
  updateShot(payload.shotId, { startFrame: payload.path });
  framesOpen[payload.shotId] = true;
}

function autoBindAllMentions() {
  let updated = 0;
  const nextShots = shots.value.map(shot => {
    const bound = autoBindMentionedAssets(shot, assets.value);
    if (bound.visual !== shot.visual || (bound.assetIds?.length ?? 0) !== (shot.assetIds?.length ?? 0)) {
      updated++;
      return bound;
    }
    return shot;
  });
  if (!updated) return ElMessage.info("所有提及的素材都已绑定");
  replace(nextShots, selected.value);
  ElMessage.success(`已为 ${updated} 个镜头自动补齐 @素材 绑定`);
}

function speakerVoiceLabel(speaker: string): string {
  const charAsset = assets.value.find(a => a.kind === "character" && a.name === speaker);
  if (!charAsset) return "未建角色卡";
  if (charAsset.voiceId) {
    const voiceTitle = selectedAudioModel.value?.voices?.find(v => v.voice === charAsset.voiceId)?.title;
    return voiceTitle ? `音色：${voiceTitle}` : "已设专属音色";
  }
  if (charAsset.voiceHint) return `备注：${charAsset.voiceHint.slice(0, 10)}`;
  return "默认音色";
}

async function handleGenerateAllLines(shot: StoryShot) {
  if (!selectedAudioModel.value) {
    openMediaSettings();
    return;
  }
  dubbingShotId.value = shot.id;
  try {
    const res = await generateMissingVoiceLines(shot.id);
    framesOpen[shot.id] = true;
    if (res.applied) {
      audioMode.value = "voiceover";
      ElMessage.success(`已按角色音色补齐 ${res.generated} 句并自动合并为本镜配音`);
    } else {
      ElMessage.success(`已生成 ${res.generated} 句配音`);
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "一键逐句配音失败");
  } finally {
    dubbingShotId.value = "";
  }
}

function handleShotTrimUpdate(payload: { shotId: string; trimStartSeconds?: number; trimEndSeconds?: number }) {
  updateShot(payload.shotId, {
    trimStartSeconds: payload.trimStartSeconds && payload.trimStartSeconds > 0 ? seconds(payload.trimStartSeconds) : undefined,
    trimEndSeconds: payload.trimEndSeconds && payload.trimEndSeconds > 0 ? seconds(payload.trimEndSeconds) : undefined,
  });
}

function handleReviewFixHold(shotId: string) {
  const shot = shots.value.find(item => item.id === shotId);
  if (!shot?.audioDuration) return;
  const needed = seconds(Math.min(5, Math.max(0.5, shot.audioDuration - baseDuration(shot) + 0.2)));
  updateShot(shotId, { tailHoldSeconds: needed });
  framesOpen[shotId] = true;
  ElMessage.success(`已零成本延长本镜片尾停留至 +${needed} 秒，无需重拍`);
  const ver = adoptedVideoVersion(shot) ?? shot.versions?.at(-1);
  if (ver) void reviewShotLocal(shotId, ver.id).catch(() => {});
}

function handleReviewFixBind(shotId: string) {
  const shot = shots.value.find(item => item.id === shotId);
  if (!shot) return;
  const bound = autoBindMentionedAssets(shot, assets.value);
  updateShot(shotId, { visual: bound.visual, assetIds: bound.assetIds });
  ElMessage.success("已为该镜自动补绑 @素材 参考图");
  const ver = adoptedVideoVersion(shot) ?? shot.versions?.at(-1);
  if (ver) void reviewShotLocal(shotId, ver.id).catch(() => {});
}

async function handleReviewFixSeam(shotId: string) {
  const idx = shots.value.findIndex(item => item.id === shotId);
  const prev = idx > 0 ? shots.value[idx - 1] : undefined;
  const prevVideo = prev ? adoptedVideoVersion(prev) : undefined;
  if (!prev || !prevVideo) return ElMessage.warning("上一镜尚无已采纳成片，无法提取尾帧");
  try {
    const framePath = await extractWorkspaceVideoFrame({
      directory: props.directory,
      videoPath: prevVideo.path,
      position: "last",
    });
    updateShot(shotId, { startFrame: framePath });
    framesOpen[shotId] = true;
    ElMessage.success(`已提取第 ${prev.shotNumber || idx} 镜尾帧并锁定为本镜首帧`);
    const cur = shots.value[idx];
    const ver = cur ? (adoptedVideoVersion(cur) ?? cur.versions?.at(-1)) : undefined;
    if (ver) void reviewShotLocal(shotId, ver.id).catch(() => {});
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "提取前镜尾帧失败");
  }
}

function handleReviewReshoot(payload: { shotIds: string[]; promptHints?: Record<string, string> }) {
  if (!payload.shotIds.length) return;
  if (payload.promptHints) {
    for (const [shotId, hint] of Object.entries(payload.promptHints)) {
      const shot = shots.value.find(item => item.id === shotId);
      if (!shot || !hint.trim()) continue;
      const base = shot.promptOverride?.trim() || compiledPrompt(shot);
      if (!base.includes(hint.trim())) {
        updateShot(shotId, { promptOverride: `${base}\n审片纠偏要求：${hint.trim()}` });
      }
    }
  }
  requestGenerateShots(payload.shotIds, true);
}

function handleSimpleShotUpdate(payload: { shotId: string; visual?: string; dialogue?: string; durationSeconds?: number }) {
  const shot = shots.value.find(item => item.id === payload.shotId);
  if (!shot || protectedShot(shot)) return ElMessage.info("该段正在拍摄中，请等待完成或核对后再改");
  const patch: Partial<StoryShot> = { promptOverride: undefined, userEdited: true };
  if (payload.visual !== undefined) patch.visual = payload.visual;
  if (payload.dialogue !== undefined) patch.dialogue = payload.dialogue;
  if (payload.durationSeconds !== undefined && validDuration(payload.durationSeconds)) {
    patch.durationSeconds = seconds(payload.durationSeconds);
    if (targetSeconds.value !== undefined) setStoryMeta({ targetSeconds: undefined });
  }
  updateShot(payload.shotId, patch);
  ElMessage.success("已更新该段内容并开启改稿保护，其他段落保持不变");
}

function handleSimpleReplaceShots(payload: { shots: StoryShot[]; targetSeconds?: number; revisionLabel: string }) {
  if (shots.value.some(shot => protectedShot(shot))) {
    return ElMessage.warning("请先等待或核对正在拍摄的段落，再调整故事方案");
  }
  saveStoryRevision(payload.revisionLabel);
  if (payload.targetSeconds !== undefined) setStoryMeta({ targetSeconds: payload.targetSeconds });
  const focus = payload.targetSeconds ? payload.shots[0] : payload.shots.at(-1);
  replace(payload.shots, focus?.id ?? selected.value);
  ElMessage.success(payload.targetSeconds ? `已精简到 ${payload.targetSeconds} 秒` : "已换好结尾，前面的画面保持不变");
}

function handleRestoreStoryRevision(revisionId: string) {
  if (shots.value.some(shot => protectedShot(shot))) {
    return ElMessage.warning("请先等待或核对正在拍摄的段落，再恢复历史版本");
  }
  if (restoreStoryRevision(revisionId)) {
    ElMessage.success("已恢复修改前的故事草稿（已生成的视频不受影响）");
  } else {
    ElMessage.warning("该历史版本已不可恢复");
  }
}

function handleResumeQueuedShots(items: QueuedShotIntent[]) {
  if (!items.length) return;
  const preferredModelKey = items.find(item => item.modelKey)?.modelKey;
  if (preferredModelKey && videoModels.value.some(m => getNodeModelKey(m) === preferredModelKey) && production.value.modelKey !== preferredModelKey) {
    patchProduction({ modelKey: preferredModelKey });
  }
  const hasHigh = items.some(item => item.quality === "high");
  const hasRetake = items.some(item => item.forceIncludeAdopted);
  requestGenerateShots(
    items.map(item => item.shotId),
    hasRetake,
    hasHigh ? "high" : "standard",
  );
}

function updateSingleAssetImage(payload: { assetId: string; image: string }) {
  setAssets(assets.value.map(item => (item.id === payload.assetId ? { ...item, image: payload.image } : item)));
}

function applyKickoffPlan(payload: {
  plan: StoryExpandPlan;
  spec: KickoffSpec;
  applyMode: "replace_all" | "preserve_adopted" | "target_only";
}) {
  if (shots.value.some(shot => (payload.applyMode !== "target_only" || shot.id === payload.plan.targetShotId) && protectedShot(shot))) {
    return ElMessage.warning("请先核对正在拍摄的镜头，再替换分镜。");
  }
  saveStoryRevision(payload.applyMode === "target_only" ? "AI 改结尾前" : "AI 重新构思前");
  const result = applyStoryExpandPlan({
    plan: payload.plan,
    existingShots: shots.value,
    existingAssets: assets.value,
    applyMode: payload.applyMode,
  });
  patchProduction({
    styleId: payload.spec.styleId,
    stylePrompt: payload.spec.stylePrompt,
    ratio: payload.spec.ratio,
    ...(payload.plan.visualBible ? { visualBible: payload.plan.visualBible } : {}),
  });
  if (payload.plan.summary) setStoryMeta({ summary: payload.plan.summary });
  setAssets(result.assets);
  const nextSelected = payload.applyMode === "target_only" && payload.plan.targetShotId
    ? payload.plan.targetShotId
    : result.shots[0]?.id ?? selected.value;
  replace(result.shots, nextSelected);
  if (payload.applyMode === "target_only") {
    ElMessage.success("已更新目标镜头，其余镜头与已采纳成片保持不变");
  } else if (result.preservedCount > 0) {
    ElMessage.success(`已写入 ${result.shots.length} 镜与 ${result.assets.length} 项素材（已保护 ${result.preservedCount} 个原有镜头）`);
  } else {
    ElMessage.success(`已写入 ${result.shots.length} 镜与 ${result.assets.length} 项素材`);
  }
}

function openMediaSettingsFromModal() {
  preflightOpen.value = false;
  openMediaSettings();
}

function onStyleChange(styleId: string) {
  const preset = STORY_STYLE_PRESETS.find(item => item.id === styleId);
  if (!preset) return;
  patchProduction({
    styleId,
    stylePrompt: styleId === "custom" ? production.value.stylePrompt : preset.prompt,
  });
}

function shotReferences(shot: StoryShot) {
  return getShotReferences(shot, assets.value);
}

function inlineMentions(shot: StoryShot) {
  const segments = extractInlineAssetSegments(shot.visual, shot, assets.value);
  const seen = new Set<string>();
  return segments.filter((seg): seg is Extract<typeof seg, { type: "mention" }> => {
    if (seg.type !== "mention" || seen.has(seg.assetId)) return false;
    seen.add(seg.assetId);
    return true;
  });
}

function compiledPrompt(shot: StoryShot) {
  const model = selectedVideoModel.value;
  const config = production.value;
  const generateAudio = model ? planVideoSpec(shot, model, config, reviewQuality.value).spec.generateAudio : config.generateAudio;
  return buildShotVideoPrompt(shot, assets.value, { ...config, generateAudio }, shots.value);
}

function togglePromptPreview(shotId: string) {
  expandedPromptIds[shotId] = !expandedPromptIds[shotId];
}

function isAssetBound(shot: StoryShot, assetId: string) {
  return !!(shot.assetIds?.includes(assetId) || shotReferences(shot).some(ref => ref.assetId === assetId));
}

function toggleShotAsset(shotId: string, assetId: string) {
  const shot = shots.value.find(item => item.id === shotId);
  if (!shot) return;
  const bound = shotReferences(shot).find(item => item.assetId === assetId);
  if (bound) return removeShotRef(shotId, bound);
  updateShot(shotId, { assetIds: [...(shot.assetIds ?? []), assetId] });
}

function openRefLightbox(item: ResolvedShotReference) {
  if (!item.image) return;
  refLightboxImage.value = item.image;
  refLightboxTitle.value = `图${item.slot} · ${item.name}`;
  refLightboxOpen.value = true;
}

function removeShotRef(shotId: string, refItem: ResolvedShotReference) {
  const shot = shots.value.find(item => item.id === shotId);
  if (!shot) return;
  if (refItem.source === "illustration") {
    updateShot(shotId, { image: undefined });
    return;
  }
  if (refItem.assetId) {
    const nextIds = (shot.assetIds ?? []).filter(id => id !== refItem.assetId);
    const pattern = assetPattern(assets.value.map(asset => asset.name));
    const unbind = (text: string) => text.replace(pattern, (full, name) => name === refItem.name ? name : full);
    updateShot(shotId, { assetIds: nextIds, visual: unbind(shot.visual), promptOverride: shot.promptOverride && unbind(shot.promptOverride) });
  }
}

function insertAssetMention(shot: StoryShot, asset: StoryAsset) {
  const mention = `@${asset.name}`;
  const input = visualRefs.get(shot.id);
  const start = input?.selectionStart ?? shot.visual.length;
  const end = input?.selectionEnd ?? shot.visual.length;
  const nextVisual = `${shot.visual.slice(0, start)}${mention}${shot.visual.slice(end)}`;
  updateShot(shot.id, { visual: nextVisual });
  void nextTick(() => input?.focus());
}

function displayVersion(shot: StoryShot): ShotVideoVersion | undefined {
  const versions = shot.versions;
  if (!versions?.length) return undefined;
  const picked = activeVersionId[shot.id];
  if (picked) {
    const found = versions.find(item => item.id === picked);
    if (found) return found;
  }
  return adoptedVideoVersion(shot) ?? versions.at(-1);
}

function versionFacts(shot: StoryShot) {
  const version = displayVersion(shot);
  if (!version) return [];
  const { durationSeconds, width, height, hasAudio, requested, review } = version;
  const measured = [durationSeconds && durationSeconds + " 秒", width && height && width + " × " + height,
    hasAudio == null ? undefined : hasAudio ? "有音轨" : "无音轨"].filter(Boolean).join(" · ");
  const reviewLabel = review
    ? review.verdict === "pass"
      ? (review.mode === "vision" ? "AI 审片通过" : "体检通过")
      : review.verdict === "incomplete"
        ? "未完成画面检查"
        : `审片发现 ${review.issues.length} 处${review.verdict === "fail" ? "待返工" : "可优化"}`
    : undefined;
  return [{
    measured,
    requested: requested && describeVideoSpec(requested),
    warning: inspectVideoVersion(version).join("、"),
    reviewLabel,
    reviewVerdict: review?.verdict,
  }];
}

function unpickVersion(shotId: string) {
  patchShotSystem(shotId, shot => ({ ...shot, adoptedVersionId: undefined }));
  ElMessage.info("已移出粗剪，视频仍保存在本镜。随时可以重新选用。");
}

function adoptVersion(shotId: string, versionId: string) {
  patchShotSystem(shotId, shot => {
    const previous = adoptedVideoVersion(shot) ?? shot.versions?.at(-1);
    const resetTrim = previous?.id === versionId ? {} : { trimStartSeconds: undefined, trimEndSeconds: undefined };
    return { ...shot, ...resetTrim, adoptedVersionId: versionId };
  });
  activeVersionId[shotId] = versionId;
  ElMessage.success("已采纳该版本，批量生成时会自动跳过此镜");
}

function shotStatusBadge(shot: StoryShot): { label: string; tone: string } {
  const state = runtime[shot.id]?.status;
  if (state === "queued") return { label: "排队中", tone: "info" };
  if (state === "submitting" || state === "running") return { label: "生成中", tone: "running" };
  if (state === "recovering") return { label: "复查原任务", tone: "running" };
  if (shot.pendingTaskId) return { label: "待核对任务", tone: "warn" };
  if (adoptedVideoVersion(shot)) {
    const viewing = displayVersion(shot);
    if (viewing && viewing.id !== shot.adoptedVersionId) return { label: "对比新版本", tone: "warn" };
    return { label: "已采纳", tone: "done" };
  }
  if (shot.versions?.length) return { label: "待采纳", tone: "warn" };
  if (state === "failed") return { label: "失败可重试", tone: "danger" };
  return { label: "待拍摄", tone: "idle" };
}

function elapsedLabel(startedAt: number) {
  const secs = Math.max(0, Math.floor((now.value - startedAt) / 1000));
  const min = Math.floor(secs / 60);
  return min > 0 ? `${min}分${secs % 60}秒` : `${secs}秒`;
}

function openPreflightCheck() {
  preflightMode.value = "check";
  const base = runStoryPreflight({
    checkOnly: true,
    shots: shots.value,
    projectAssets: assets.value,
    config: production.value,
    model: selectedVideoModel.value,
    runtimeStatus: runtimeStatusMap.value,
  });
  const continuity = analyzeStoryContinuity(shots.value, assets.value);
  const extraIssues = continuity.issues
    .filter(item => item.kind === "unbound_mention" || item.kind === "missing_voice")
    .map(item => ({
      shotId: item.shotId || undefined,
      shotLabel: item.kind === "missing_voice" ? "多角色音色" : `第 ${item.shotNumber} 镜`,
      severity: "warning" as const,
      message: item.message,
    }));
  preflightReport.value = {
    ...base,
    issues: [...base.issues, ...extraIssues],
  };
  preflightOpen.value = true;
}

let generationReview: { ids: string[]; forceIncludeAdopted: boolean; signature: string } | undefined;

function reviewGeneration(targetShotIds: string[], forceIncludeAdopted: boolean) {
  const model = selectedVideoModel.value;
  const report = runStoryPreflight({
    shots: shots.value,
    targetShotIds,
    projectAssets: assets.value,
    config: production.value,
    model,
    runtimeStatus: runtimeStatusMap.value,
    forceIncludeAdopted,
    quality: reviewQuality.value,
  });
  const requests = model && report.canProceed
    ? shots.value.filter(shot => report.readyShotIds.includes(shot.id)).map(shot => requestSignature(shot, model, reviewQuality.value))
    : [];
  const links = planShotLinks(shots.value, assets.value, model, report.readyShotIds);
  return { report, links, signature: JSON.stringify([report, requests, [...links]]) };
}

function chooseQuality(quality: ShotQuality) {
  if (generationReview) requestGenerateShots(generationReview.ids, generationReview.forceIncludeAdopted, quality);
}

function requestGenerateShots(ids: string[], forceIncludeAdopted: boolean, quality: ShotQuality = "standard") {
  if (uploading.value || dubbingShotId.value) return ElMessage.info("请等素材或配音保存完成，再确认拍摄。");
  reviewQuality.value = quality;
  const { report, signature } = reviewGeneration(ids, forceIncludeAdopted);
  generationReview = { ids, forceIncludeAdopted, signature };
  preflightMode.value = "confirm";
  if (!preflightOpen.value) showShotSpecs.value = false;
  preflightReport.value = report;
  preflightOpen.value = true;
}

function confirmQueuedGeneration() {
  if (!generationReview || !preflightReport.value?.canProceed) return;
  const { ids, forceIncludeAdopted, signature } = generationReview;
  const latest = reviewGeneration(ids, forceIncludeAdopted);
  if (signature !== latest.signature) {
    preflightReport.value = latest.report;
    generationReview.signature = latest.signature;
    return ElMessage.info("镜头、素材或模型已变化，请核对更新后的内容。本次未提交。");
  }
  generationReview = undefined;
  const report = latest.report;
  const links = chainSeamMode.value ? latest.links : undefined;
  const count = enqueueShots(report.readyShotIds, forceIncludeAdopted, reviewQuality.value, links);
  if (count) pickedIds.value = pickedIds.value.filter(id => !report.readyShotIds.includes(id));
  preflightOpen.value = false;
  if (count > 0) {
    ElMessage.success(`已加入 ${count} 段${links?.size ? `，其中 ${links.size} 处将自动衔接` : ""}`);
  } else {
    ElMessage.info("拍摄状态已变化，请核对后再试。本次未提交。");
  }
}

function locateShot(shotId: string, timing = false) {
  preflightOpen.value = false;
  select(shotId);
  if (viewMode.value === "simple" && !timing) {
    const shot = shots.value.find(item => item.id === shotId);
    if (shot?.versions?.length) simpleStudioRef.value?.focusShot(shotId);
    else simpleStudioRef.value?.openQuickEdit(shotId);
    return;
  }
  if (viewMode.value === "simple") setViewMode("storyboard");
  if (timing) advanced.value = true;
  void nextTick(() => {
    document.getElementById(`story-shot-${shotId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

async function captureFrameToNext(shot: StoryShot, index: number) {
  const video = document.getElementById(`story-shot-${shot.id}`)?.querySelector<HTMLVideoElement>(".shotVideo video");
  if (!video) return ElMessage.warning("请先加载当前镜头视频后再截帧");
  try {
    const blob = await captureVideoFrameBlob(video);
    await files.mkdir("assets").catch(() => {});
    await files.mkdir("assets/frames").catch(() => {});
    const path = `assets/frames/${crypto.randomUUID()}.png`;
    await files.write(path, blob, true);
    const nextShot = shots.value[index + 1];
    if (nextShot) {
      updateShot(nextShot.id, { startFrame: path });
      framesOpen[nextShot.id] = true;
      ElMessage.success(`已截取当前帧，并设为第 ${nextShot.shotNumber || index + 2} 镜首帧`);
    } else {
      updateShot(shot.id, { endFrame: path });
      framesOpen[shot.id] = true;
      ElMessage.success("已截取当前帧并保存为本镜尾帧");
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "截帧失败");
  }
}

function triggerShotImageUpload(shotId: string) {
  pendingUploadShotId.value = shotId;
  imagePicker.value?.click();
}

async function onShotImageSelected() {
  const id = pendingUploadShotId.value;
  const file = imagePicker.value?.files?.[0];
  if (imagePicker.value) imagePicker.value.value = "";
  if (!file || !id) return;
  const extension = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]).get(file.type);
  if (!extension) return ElMessage.warning("请选择 PNG、JPG 或 WebP 图片");
  uploading.value = true;
  try {
    const image = `assets/${crypto.randomUUID()}.${extension}`;
    await files.write(image, file, true);
    if (shots.value.some(row => row.id === id)) {
      replace(shots.value.map(row => row.id === id ? { ...row, image } : row), selected.value);
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入配图失败");
  } finally {
    uploading.value = false;
  }
}

function triggerFrameUpload(shotId: string, field: "startFrame" | "endFrame") {
  pendingUploadShotId.value = shotId;
  pendingFrameField.value = field;
  framePicker.value?.click();
}

async function onFrameSelected() {
  const id = pendingUploadShotId.value;
  const field = pendingFrameField.value;
  const file = framePicker.value?.files?.[0];
  if (framePicker.value) framePicker.value.value = "";
  if (!file || !id) return;
  const extension = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]).get(file.type);
  if (!extension) return ElMessage.warning("请选择 PNG、JPG 或 WebP 图片");
  uploading.value = true;
  try {
    await files.mkdir("assets").catch(() => {});
    await files.mkdir("assets/frames").catch(() => {});
    const path = `assets/frames/${crypto.randomUUID()}.${extension}`;
    await files.write(path, file, true);
    updateShot(id, { [field]: path });
    framesOpen[id] = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入首尾帧失败");
  } finally {
    uploading.value = false;
  }
}

let importTargets: string[] = [];

function triggerShotVideoUpload(shotId: string) {
  if (!videoPicker.value || uploading.value) return;
  importTargets = [shotId];
  videoPicker.value.multiple = false;
  videoPicker.value.click();
}

function triggerVideoImport() {
  if (!videoPicker.value || uploading.value || !remainingShotIds.value.length) return;
  importTargets = [...remainingShotIds.value];
  videoPicker.value.multiple = true;
  videoPicker.value.click();
}

async function onShotVideoSelected() {
  const picker = videoPicker.value;
  if (!picker || uploading.value) return;
  const batch = picker.multiple;
  const files = Array.from(picker.files ?? []);
  const ids = importTargets;
  picker.value = "";
  if (!files.length || !ids.length) return;
  if (files.length > ids.length) return ElMessage.warning(`还剩 ${ids.length} 段没有视频，请最多选择 ${ids.length} 个文件。已选画面不会被替换。`);
  let imported = 0;
  uploading.value = true;
  try {
    for (const [index, file] of files.entries()) {
      const id = ids[index]!;
      const shot = shots.value.find(item => item.id === id);
      if (!shot || shot.pendingTaskId || isShotBusy(id) || (batch && shot.versions?.length)) {
        throw new Error("这段画面已有变化，请重新选择空白段落导入");
      }
      pendingUploadShotId.value = id;
      const ver = await uploadShotVideo(id, file);
      activeVersionId[id] = ver.id;
      imported++;
    }
    ElMessage.success(`已导入并选用 ${imported} 段视频`);
  } catch (error) {
    const prefix = imported ? `前 ${imported} 段已保留。` : "";
    ElMessage.error(prefix + (error instanceof Error ? error.message : "导入视频失败"));
  } finally {
    uploading.value = false;
  }
}

let selectedLine: VoiceLine | undefined;
function triggerShotAudioUpload(shotId: string, line?: VoiceLine) {
  selectedLine = line;
  pendingUploadShotId.value = shotId;
  audioPicker.value?.click();
}

async function onShotAudioSelected() {
  const id = pendingUploadShotId.value;
  const file = audioPicker.value?.files?.[0];
  if (audioPicker.value) audioPicker.value.value = "";
  if (!file || !id) return;
  uploading.value = true;
  try {
    const line = selectedLine;
    const res = await uploadShotAudio(id, file, line);
    framesOpen[id] = true;
    ElMessage.success(line ? "已保存这句录音，补齐后可应用逐句配音" : res.audioDuration ? `配音已导入（实测 ${res.audioDuration} 秒）` : "配音已导入");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入配音失败");
  } finally {
    uploading.value = false;
  }
}

async function applyDubbing(shot: StoryShot) {
  dubbingShotId.value = shot.id;
  try {
    await applyVoiceLines(shot);
    audioMode.value = "voiceover";
    ElMessage.success("已应用逐句配音，可连播试听。");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "配音合并失败");
  } finally {
    dubbingShotId.value = "";
  }
}

async function handleGenerateAudio(shot: StoryShot, line?: VoiceLine) {
  if (!selectedAudioModel.value) {
    openMediaSettings();
    return;
  }
  dubbingShotId.value = shot.id;
  try {
    const res = await generateShotAudio(shot, line);
    framesOpen[shot.id] = true;
    ElMessage.success(line ? "这句配音已就绪" : res.audioDuration ? `AI 配音已生成（实测 ${res.audioDuration} 秒）` : "AI 配音已生成");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "生成配音失败");
  } finally {
    dubbingShotId.value = "";
  }
}

async function startNextEpisode() {
  if (creatingSequel.value) return;
  try {
    const { value } = await ElMessageBox.prompt(
      `将新建第 ${episodeNumber.value + 1} 集，自动继承本集全部 ${assets.value.length} 项角色/场景/道具（含参考图、母图依赖与音色）及画风和模型设置。可先写一句新剧集开场：`,
      `续拍第 ${episodeNumber.value + 1} 集`,
      {
        inputPlaceholder: "留空则先用默认开场占位，进入后可随时改写或 AI 展开",
        confirmButtonText: `创建第 ${episodeNumber.value + 1} 集`,
        cancelButtonText: "取消",
      },
    );
    creatingSequel.value = true;
    await flushSave().catch(() => {});
    const created = await createNextEpisode({
      sourceDirectory: props.directory,
      baseTitle: props.title,
      episodeNumber: episodeNumber.value,
      assets: assets.value,
      production: production.value,
      openingIdea: value,
    });
    await workspaceStore.openProject(created.directory, created.title);
    ElMessage.success(`已创建并打开「${created.title}」，角色与画风已继承`);
  } catch (error) {
    if (error !== "cancel" && error !== "close") {
      ElMessage.error(error instanceof Error ? error.message : "创建下一集失败");
    }
  } finally {
    creatingSequel.value = false;
  }
}

function editCurrentFromPreview() {
  const id = current.value?.id;
  exitPreview();
  if (!id) return;
  if (viewMode.value === "simple") {
    simpleStudioRef.value?.openQuickEdit(id);
    return;
  }
  locateShot(id);
}

function openAssetsFromPreview() {
  exitPreview();
  assetsDrawerOpen.value = true;
}

function retrySave() {
  void flushSave().catch(() => {});
}

async function downloadCopy() {
  try {
    await downloadDraft(props.title);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "分镜表下载失败");
  }
}

function insertShot(index: number) {
  const rows = shots.value.slice();
  const shot = newShot();
  const previous = rows[index - 1];
  shot.scene = previous?.scene ?? "";
  shot.segment = previous?.segment ?? "";
  rows.splice(index, 0, shot);
  replace(rows, shot.id);
  void nextTick(() => {
    document.getElementById(`story-shot-${shot.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    visualRefs.get(shot.id)?.focus();
  });
}

function protectedShot(shot: StoryShot) {
  return shot.pendingTaskId || isShotBusy(shot.id) || (uploading.value && pendingUploadShotId.value === shot.id) || dubbingShotId.value === shot.id;
}

function restoreEdit(redo = false) {
  const previous = (redo ? redoStack : undoStack).value.at(-1);
  if (!previous) return;
  if (shots.value.some(shot => protectedShot(shot) && !previous.rows.some(row => row.id === shot.id))) {
    return ElMessage.info("这次操作会移除正在处理的镜头，请等它完成或先核对原任务。");
  }
  undo(redo);
}

function removeShotAt(index: number) {
  if (protectedShot(shots.value[index]!)) return ElMessage.info("请等待这镜处理完成或先核对原任务。");
  if (shots.value.length < 2) return;
  const rows = shots.value.slice();
  rows.splice(index, 1);
  replace(rows, rows[Math.min(index, rows.length - 1)]!.id);
}

function moveShot(index: number, offset: number) {
  const rows = shots.value.slice();
  const target = index + offset;
  if (!rows[target]) return;
  const [item] = rows.splice(index, 1);
  rows.splice(target, 0, item!);
  replace(rows, item!.id);
}

function setShotDuration(shot: StoryShot, event: Event) {
  const input = event.target as HTMLInputElement;
  const durationSeconds = seconds(input.valueAsNumber);
  if (!validDuration(durationSeconds)) {
    input.value = String(shot.durationSeconds);
    return ElMessage.warning("请输入有效时长，最短 0.001 秒");
  }
  input.value = String(durationSeconds);
  if (durationSeconds !== shot.durationSeconds) updateShot(shot.id, { durationSeconds, userEdited: true });
}

function splitShotAt(index: number) {
  const item = shots.value[index];
  const input = item ? visualRefs.get(item.id) : undefined;
  if (!item || !input) return;
  if (protectedShot(item)) return ElMessage.info("请先核对原任务再拆分。");
  const cursor = input.selectionStart;
  const first = item.visual.slice(0, cursor).trim();
  const second = item.visual.slice(cursor).trim();
  if (!first || !second) {
    input.focus();
    return ElMessage.info("先把光标放到画面文字中间想拆开的位置");
  }
  if (item.durationSeconds < 0.002) return ElMessage.info("请先增加镜头时长");
  const durationSeconds = seconds(item.durationSeconds / 2);
  const next = { ...newShot(second), scene: item.scene, segment: item.segment, durationSeconds: seconds(item.durationSeconds - durationSeconds) };
  const rows = shots.value.slice();
  rows.splice(index, 1, { ...item, visual: first, durationSeconds }, next);
  replace(rows, next.id);
}

function mergeShotNext(index: number) {
  const item = shots.value[index];
  const next = shots.value[index + 1];
  if (!item || !next) return;
  if (protectedShot(item) || protectedShot(next)) return ElMessage.info("请先核对两镜任务再合并。");
  if (next.versions?.length || next.audioPath || next.startFrame || next.endFrame) return ElMessage.info("下一镜已有视频、配音或指定帧，请保留独立镜头。");
  if (item.image && next.image) return ElMessage.info("每镜保留一张配图，请先移除其中一张");
  const join = (a: string, b: string) => [a, b].filter(Boolean).join("\n");
  const mergedAssets = Array.from(new Set([...(item.assetIds ?? []), ...(next.assetIds ?? [])]));
  const rows = shots.value.slice();
  rows.splice(index, 2, {
    ...item,
    visual: join(item.visual, next.visual),
    dialogue: join(item.dialogue, next.dialogue),
    sound: join(item.sound, next.sound),
    shotSize: join(item.shotSize, next.shotSize),
    cameraMove: join(item.cameraMove, next.cameraMove),
    image: item.image || next.image,
    assetIds: mergedAssets.length ? mergedAssets : undefined,
    durationSeconds: seconds(item.durationSeconds + next.durationSeconds),
  });
  replace(rows, item.id);
}

function appendIdeas() {
  const added = [surprise.value.trim(), response.value.trim()].filter(Boolean).map(text => newShot(text));
  if (!added.length) return;
  replace([...shots.value, ...added], added[0]!.id);
  surprise.value = response.value = "";
  ideasOpen.value = false;
}

// 分镜预演 & 动态故事卡片 & 带声粗剪连播控制
const preview = ref(false);
const previewCut = ref(false);
const fastStoryPreview = ref(false);
const previewShots = computed(() => previewCut.value ? shots.value.filter(shot => adoptedVideoVersion(shot)) : shots.value);
const previewIndex = computed(() => previewShots.value.findIndex(shot => shot.id === current.value?.id));
const hasUnshotPreviewCards = computed(() => previewShots.value.some(shot => !adoptedVideoVersion(shot) && !shot.audioPath));
const previewStyleLabel = computed(() => STORY_STYLE_PRESETS.find(item => item.id === production.value.styleId)?.shortLabel || "故事画风");
const previewShotCharacters = computed(() => {
  const shot = current.value;
  if (!shot) return [] as string[];
  const refs = shotReferences(shot).filter(item => item.kind === "character" || item.kind === "prop").map(item => item.name);
  return [...new Set(refs)].slice(0, 4);
});
function previewBeatRole(index: number, totalCount: number): string {
  if (totalCount <= 1) return "完整故事";
  if (index === 0) return "开场";
  if (index === totalCount - 1) return "结尾";
  if (totalCount === 3) return "转折";
  if (index === 1) return "转折";
  if (index === totalCount - 2) return "高潮";
  return "推进";
}
function isKeyStoryBeat(index: number, totalCount: number): boolean {
  if (index === 0 || index === totalCount - 1) return true;
  if (totalCount >= 3 && index === 1) return true;
  return false;
}
function toggleFastStoryPreview() {
  const idx = Math.max(0, previewIndex.value);
  fastStoryPreview.value = !fastStoryPreview.value;
  playPosition.value = shotStartOffset(idx);
}
const playing = ref(false);
const ended = ref(false);
const previewMuted = ref(false);
const playPosition = ref(0);
const previewVideoRef = ref<HTMLVideoElement>();
const previewAudioRef = ref<HTMLAudioElement>();
const hasDubbing = computed(() => shots.value.some(shot => !!shot.audioPath));
const hasOriginalVideoAudio = computed(() => shots.value.some(shot => {
  const ver = adoptedVideoVersion(shot);
  return !!ver && ver.hasAudio !== false;
}));
const chosenAudioMode = ref<ExportAudioMode>();
const audioMode = computed<ExportAudioMode>({
  get() {
    const mode = chosenAudioMode.value;
    if (!hasDubbing.value && (mode === "mix" || mode === "voiceover")) return "original";
    return mode ?? (hasDubbing.value ? (hasOriginalVideoAudio.value ? "mix" : "voiceover") : "original");
  },
  set(mode) { chosenAudioMode.value = mode; },
});
const playDubbing = computed(() => !!current.value?.audioPath && (audioMode.value === "mix" || audioMode.value === "voiceover"));
const previewImage = computed(() => {
  const shot = current.value;
  return shot && (shot.startFrame || shot.image || shotReferences(shot).find(item => !!item.image)?.image || shot.endFrame);
});
const previewTotal = computed(() => shotStartOffset(previewShots.value.length));
let frame = 0;
let previousTime = 0;

function storeDuration(shotId: string, versionId: string, event: Event) {
  const video = event.target as HTMLVideoElement;
  const duration = seconds(video.duration);
  if (!Number.isFinite(duration) || duration <= 0) return;
  patchShotSystem(shotId, shot => {
    const target = shot.versions?.find(version => version.id === versionId);
    if (!target) return shot;
    const width = target.width || video.videoWidth || undefined;
    const height = target.height || video.videoHeight || undefined;
    if (target.durationSeconds && target.width === width && target.height === height) return shot;
    const measured = { ...target, durationSeconds: target.durationSeconds || duration, width, height };
    return { ...shot, versions: shot.versions?.map(version => version === target ? measured : version) };
  });
}

function baseDuration(shot: StoryShot) {
  const raw = adoptedVideoVersion(shot)?.durationSeconds || shot.durationSeconds;
  const trimStart = shot.trimStartSeconds || 0;
  const trimEnd = shot.trimEndSeconds || 0;
  return Math.max(0.5, seconds(raw - trimStart - trimEnd));
}

function playLength(shot: StoryShot) {
  if (!adoptedVideoVersion(shot) && !shot.audioPath && fastStoryPreview.value && previewShots.value.length > 1 && !previewCut.value) {
    return Math.min(3, Math.max(2, shot.durationSeconds));
  }
  return Math.max(adoptedVideoVersion(shot) ? 0.5 : 0, seconds(baseDuration(shot) + (shot.tailHoldSeconds || 0)));
}

function shotStartOffset(index: number) {
  return seconds(previewShots.value.slice(0, index).reduce((sum, row) => sum + playLength(row), 0));
}

const currentStart = computed(() => shotStartOffset(previewIndex.value));
const currentCues = computed(() => current.value && dialogueCues(current.value));
const previewCaption = computed(() => {
  const local = playPosition.value - currentStart.value;
  if (currentCues.value) return currentCues.value.find(cue => local >= cue.start && local < cue.end)?.text.replace(/^[^：:]{1,32}[：:]\s*/, "") ?? "";
  const text = current.value?.dialogue || "";
  return text === "无" ? "" : text;
});

function advanceToNextShot() {
  if (previewIndex.value + 1 < previewShots.value.length) jump(previewIndex.value + 1);
  else {
    pause();
    playPosition.value = previewTotal.value;
    ended.value = true;
  }
}

function syncDubbing() {
  const audio = previewAudioRef.value;
  if (!audio) return;
  const video = previewVideoRef.value;
  if (!playing.value || !playDubbing.value || (video && video.paused && !video.ended)) return audio.pause();
  const offset = Math.max(0, video && !video.ended
    ? video.currentTime - (current.value?.trimStartSeconds || 0)
    : playPosition.value - currentStart.value);
  if (offset >= audio.duration) return;
  if (Math.abs(audio.currentTime - offset) > 0.1) audio.currentTime = offset;
  void audio.play().catch(() => {
    if (playing.value && audio === previewAudioRef.value && playDubbing.value && !audio.ended) {
      ElMessage.warning("配音未能播放，请检查音频文件或浏览器的声音权限。");
    }
  });
}
watch(playDubbing, syncDubbing);

function startCurrentPlayback() {
  void nextTick(() => {
    if (!preview.value || !playing.value || !current.value) return;
    cancelAnimationFrame(frame);
    const video = previewVideoRef.value;
    const local = playPosition.value - currentStart.value;
    const trimStart = current.value.trimStartSeconds || 0;
    if (video && local < baseDuration(current.value)) {
      const targetVideoTime = Math.max(0, trimStart + local);
      if (Math.abs(video.currentTime - targetVideoTime) > 0.1) video.currentTime = targetVideoTime;
      void video.play().catch(error => {
        if (!playing.value || video !== previewVideoRef.value || error.name === "AbortError") return;
        if (error.name === "NotAllowedError") {
          previewMuted.value = true;
          video.muted = true;
          void video.play().catch(() => pause());
        } else pause();
      });
    } else syncDubbing();
    previousTime = performance.now();
    frame = requestAnimationFrame(advance);
  });
}

function jump(index: number) {
  const item = previewShots.value[index];
  if (!item) return;
  cancelAnimationFrame(frame);
  previewVideoRef.value?.pause();
  previewAudioRef.value?.pause();
  select(item.id);
  if (!preview.value) return;
  ended.value = false;
  playPosition.value = shotStartOffset(index);
  if (playing.value) startCurrentPlayback();
}

function pause() {
  playing.value = false;
  cancelAnimationFrame(frame);
  previewVideoRef.value?.pause();
  previewAudioRef.value?.pause();
}

function advance(time: number) {
  const shot = current.value;
  if (!playing.value || !shot) return;
  const video = previewVideoRef.value;
  const start = currentStart.value;
  const end = start + playLength(shot);
  // 播放中直接跟随媒体时钟（自动扣除开头裁切偏移）。无片段或已进入末帧停留时才用本地计时。
  const trimStart = shot.trimStartSeconds || 0;
  const clipEndInMedia = trimStart + baseDuration(shot);
  if (video && !video.ended && video.currentTime < clipEndInMedia - 0.02) {
    playPosition.value = start + Math.max(0, video.currentTime - trimStart);
  } else {
    if (video && !video.paused && video.currentTime >= clipEndInMedia - 0.02) video.pause();
    const tick = Math.max(0, time - previousTime) / 1000;
    playPosition.value = Math.max(playPosition.value + tick, video ? start + baseDuration(shot) : start);
  }
  previousTime = time;
  if (playPosition.value >= end - 0.0001 && (!video || video.ended || video.currentTime >= clipEndInMedia - 0.04)) return advanceToNextShot();
  frame = requestAnimationFrame(advance);
}

function togglePlay() {
  if (playing.value) return pause();
  if (ended.value) jump(0);
  playing.value = true;
  startCurrentPlayback();
}

function startPreview(mode?: "cut") {
  previewCut.value = mode === "cut";
  if (!previewShots.value.length) {
    previewCut.value = false;
    return;
  }
  preview.value = true;
  ended.value = false;
  playing.value = false;
  jump(0);
  playing.value = true;
  startCurrentPlayback();
}

function exitPreview() {
  pause();
  preview.value = false;
  previewCut.value = false;
}

function pauseHidden() {
  if (document.hidden) pause();
}

watch(() => props.active, active => { if (!active) pause(); });
watch(runningCount, count => {
  if (count > 0 && !clockTimer) {
    now.value = Date.now();
    clockTimer = setInterval(() => { now.value = Date.now(); }, 1000);
  } else if (count === 0 && clockTimer) {
    clearInterval(clockTimer);
    clockTimer = undefined;
  }
});

onMounted(() => document.addEventListener("visibilitychange", pauseHidden));
onScopeDispose(() => {
  document.removeEventListener("visibilitychange", pauseHidden);
  if (clockTimer) clearInterval(clockTimer);
  pause();
});
</script>

<style scoped lang="scss">
.storyEditor {
  --accent: #14695e;
  --accent-hover: #0d534a;
  --accent-text: var(--accent);
  --ai-text: #6d28d9;
  html.dark & {
    --accent-text: #68cfbc;
    --ai-text: #c1a2fb;
  }
  --tint: color-mix(in srgb, #54b7a9 10%, var(--el-bg-color-overlay));
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--el-text-color-primary);
  background: linear-gradient(155deg, var(--tint), var(--el-bg-color-page) 45%);
  * { box-sizing: border-box; }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 7px 10px;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    font: inherit;
    font-size: 13px;
    line-height: 1.3;
    color: var(--el-text-color-regular);
    background: transparent;
    &:disabled { opacity: 0.4; cursor: default; }
    &:hover:not(:disabled) { background: var(--el-fill-color); color: var(--el-text-color-primary); }
    &.primary {
      background: var(--accent);
      color: #fff;
      font-weight: 550;
      padding: 8px 14px;
      &:hover:not(:disabled) { background: var(--accent-hover); color: #fff; }
    }
  }
}

.editorHeader {
  flex: none;
  min-height: 58px;
  padding: 8px 24px;
  background: var(--el-bg-color-overlay);
  border-bottom: 1px solid var(--el-border-color-light);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  .project {
    min-width: 0;
    display: flex;
    gap: 10px;
    align-items: center;
    strong { font-size: 16px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .episode { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--el-fill-color); color: var(--el-text-color-regular); white-space: nowrap; }
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    .viewSwitch {
      display: inline-flex;
      padding: 3px;
      margin-right: 8px;
      border-radius: 10px;
      background: var(--el-fill-color);
      gap: 2px;
      button {
        padding: 5px 12px;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 500;
        color: var(--el-text-color-regular);
        &.active {
          background: var(--el-bg-color-overlay);
          color: var(--accent-text);
          font-weight: 600;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
        }
      }
    }
    .saveState { display: inline-flex; align-items: center; gap: 4px; margin-right: 8px; color: var(--el-text-color-secondary); font-size: 12px; }
  }
}

.simpleMain {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.productionBar {
  flex: none;
  padding: 10px 24px;
  background: color-mix(in srgb, var(--el-bg-color-overlay) 92%, transparent);
  border-bottom: 1px solid var(--el-border-color-lighter);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  .barGroup {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .inlineControl {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-light);
    background: var(--el-bg-color);
    font-size: 12px;
    color: var(--el-text-color-secondary);
    max-width: 100%;
    select {
      min-width: 0;
      max-width: min(500px, 56vw);
      border: none;
      background: transparent;
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      outline: none;
      cursor: pointer;
    }
  }
  .pillBtn {
    border: 1px solid var(--el-border-color-light);
    background: var(--el-bg-color);
    padding: 7px 12px;
    border-radius: 9px;
    font-size: 13px;
    &.muted {
      border-style: dashed;
      color: var(--accent-text);
      border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    }
    &.primary {
      border-color: transparent;
      background: var(--accent);
      color: #fff;
    }
    &.aiPill {
      border-color: color-mix(in srgb, #7c3aed 42%, transparent);
      color: var(--ai-text);
      background: color-mix(in srgb, #7c3aed 8%, var(--el-bg-color));
      font-weight: 550;
    }
    .countBadge {
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
  }
}

.customStyleBar {
  flex: none;
  padding: 8px 24px;
  background: var(--el-fill-color-lighter);
  border-bottom: 1px solid var(--el-border-color-lighter);
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  input {
    flex: 1;
    max-width: 680px;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-light);
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font: inherit;
  }
}

.problem {
  flex: none;
  color: var(--el-color-danger);
  padding: 10px 24px;
  text-align: center;
  background: var(--el-color-danger-light-9);
}

.boardMain {
  flex: 1;
  overflow: auto;
  padding: 20px 24px 36px;
}

.boardContainer {
  width: min(1320px, 100%);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.shotRow {
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 16px;
  overflow: hidden;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  &.selected {
    border-color: #398579;
    box-shadow: 0 6px 24px -14px rgba(20, 105, 94, 0.35);
  }
  &.adopted {
    border-color: color-mix(in srgb, #14695e 45%, var(--el-border-color-lighter));
  }
}

.rowHeader {
  padding: 10px 16px;
  border-bottom: 1px solid var(--el-border-color-extra-light);
  background: color-mix(in srgb, var(--el-fill-color-lighter) 65%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  .rowIdentity, .rowActions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .shotBadge {
    display: inline-grid;
    place-items: center;
    min-width: 34px;
    height: 26px;
    padding: 0 8px;
    border-radius: 8px;
    background: var(--accent);
    color: #fff;
    font-weight: 650;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .statusPill {
    font-size: 12px;
    padding: 2px 9px;
    border-radius: 999px;
    font-weight: 500;
    &.idle { background: var(--el-fill-color); color: var(--el-text-color-secondary); }
    &.info { background: #e0f2fe; color: #0369a1; }
    &.running { background: #fef3c7; color: #b45309; }
    &.done { background: #dcfce7; color: #15803d; }
    &.warn { background: #ffedd5; color: #c2410c; }
    &.danger { background: #fee2e2; color: #b91c1c; }
  }
  .recommendTag {
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent-text);
    font-weight: 600;
  }
  .actualTime { font-size: 12px; color: var(--el-color-primary); }
  .durationBox {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    input {
      width: 54px;
      padding: 3px 6px;
      border-radius: 6px;
      border: 1px solid var(--el-border-color-light);
      background: var(--el-bg-color);
      color: var(--el-text-color-primary);
      text-align: center;
      font: inherit;
    }
  }
  .rowActions button {
    padding: 5px 8px;
    font-size: 12px;
  }
}

.storyGuide, .versionFacts {
  font-size: 12px;
  line-height: 1.65;
  color: var(--el-text-color-regular);
}
.storyGuide {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  strong { color: var(--accent-text); }
}
.versionFacts strong { color: var(--el-color-warning-dark-2); }
.versionFacts .reviewLine {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 2px;
}
.versionFacts .reviewTag {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 99px;
  &.pass { background: color-mix(in srgb, var(--el-color-success) 15%, transparent); color: var(--el-color-success); }
  &.warn { background: color-mix(in srgb, var(--el-color-warning) 18%, transparent); color: var(--el-color-warning-dark-2, #b88230); }
  &.fail { background: color-mix(in srgb, var(--el-color-danger) 15%, transparent); color: var(--el-color-danger); }
  &.incomplete { background: color-mix(in srgb, #6366f1 14%, transparent); color: #4f46e5; }
}
@media (min-width: 1041px) {
  .rowGrid.simpleGrid { grid-template-columns: minmax(0, 1fr) 292px; }
}
.rowGrid {
  display: grid;
  grid-template-columns: 224px minmax(0, 1fr) 292px;
  gap: 0;
  > section {
    padding: 14px 16px;
    min-width: 0;
  }
  .colRefs { border-right: 1px solid var(--el-border-color-extra-light); }
  .colPrompt { border-right: 1px solid var(--el-border-color-extra-light); display: flex; flex-direction: column; gap: 10px; }
  .colOutput { display: flex; flex-direction: column; gap: 10px; }
}

.colTitle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  .colMiniActions { display: flex; align-items: center; gap: 4px; }
}

.linkBtn {
  padding: 2px 6px !important;
  font-size: 12px !important;
  color: var(--accent-text) !important;
  &:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 12%, transparent) !important; }
}

.refGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.refTile {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
  &.missing { border-style: dashed; }
  img {
    display: block;
    width: 100%;
    height: 76px;
    object-fit: cover;
    &.clickableThumb { cursor: zoom-in; }
  }
  .missingPlaceholder {
    width: 100%;
    height: 76px;
    font-size: 11px;
    color: var(--el-text-color-secondary);
    background: var(--el-fill-color-lighter);
    border-radius: 0;
  }
  .slotBadge {
    position: absolute;
    left: 5px;
    top: 5px;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 5px;
    background: rgba(0, 0, 0, 0.72);
    color: #fff;
  }
  .removeRef {
    position: absolute;
    right: 4px;
    top: 4px;
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.62);
    color: #fff;
    font-size: 12px;
    opacity: 0;
    transition: opacity 0.15s;
  }
  &:hover .removeRef { opacity: 1; }
  .refLabel {
    padding: 4px 6px;
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    background: var(--el-bg-color-overlay);
    .refName { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  }
}

.refEmpty {
  padding: 18px 10px;
  border-radius: 10px;
  border: 1px dashed var(--el-border-color);
  text-align: center;
  p { margin: 0; font-size: 12px; color: var(--el-text-color-regular); }
  small { display: block; margin-top: 4px; font-size: 11px; color: var(--el-text-color-secondary); line-height: 1.45; }
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: none;
  &.character { background: #8b5cf6; }
  &.scene { background: #10b981; }
  &.prop { background: #f59e0b; }
  &.illustration { background: #0ea5e9; }
}

.visualArea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
  resize: vertical;
  &:focus { outline: none; border-color: var(--accent-text); }
}

.mentionStrip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mentionChip {
  padding: 3px 8px !important;
  border-radius: 999px !important;
  font-size: 12px !important;
  border: 1px solid var(--el-border-color-light) !important;
  background: var(--el-fill-color-lighter) !important;
  strong { color: var(--accent-text); margin-left: 2px; }
  em { font-style: normal; color: #c2410c; margin-left: 2px; }
  &.missing { border-style: dashed !important; border-color: #f59e0b !important; }
}

.dialogueRow {
  display: flex;
  align-items: center;
  gap: 8px;
  .fieldTag {
    flex: none;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--el-fill-color);
  }
  textarea {
    resize: vertical;
    line-height: 1.45;
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-light);
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font: inherit;
    font-size: 13px;
    &:focus { outline: none; border-color: var(--accent-text); }
  }
}

.advancedPromptBox {
  padding: 10px;
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  .advHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: var(--el-text-color-secondary);
    margin-bottom: 6px;
  }
  .advArea {
    width: 100%;
    padding: 8px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-light);
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font: inherit;
    font-size: 12px;
    line-height: 1.5;
    resize: vertical;
  }
}

.outputEmpty, .outputBusy, .outputRecover {
  flex: 1;
  min-height: 152px;
  border-radius: 12px;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-lighter);
  padding: 16px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  .emptyTip { margin: 0; font-size: 13px; color: var(--el-text-color-secondary); }
  small { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; }
  .emptyActions, .recoverBtns { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
}

.spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2.5px solid var(--el-border-color);
  border-top-color: var(--accent-text);
  animation: spin 0.9s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

.outputReady {
  display: flex;
  flex-direction: column;
  gap: 8px;
  .shotVideo {
    width: 100%;
    height: 152px;
    object-fit: contain;
    border-radius: 10px;
    background: #0d1213;
  }
  .versionBar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    .versionTabs, .takeActions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .verChip {
      padding: 3px 7px;
      font-size: 11px;
      border-radius: 6px;
      border: 1px solid var(--el-border-color-light);
      &.viewing { border-color: var(--accent-text); color: var(--accent-text); font-weight: 600; }
      &.adopted { background: color-mix(in srgb, #14695e 14%, transparent); }
    }
  }
}

.miniActionBtn {
  padding: 5px 10px !important;
  font-size: 12px !important;
  border: 1px solid var(--el-border-color) !important;
  background: var(--el-bg-color) !important;
  &.primary {
    border-color: transparent !important;
    background: var(--accent) !important;
    color: #fff !important;
  }
}

.inlineError {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger);
  line-height: 1.4;
}

.cardFooter {
  border-top: 1px solid var(--el-border-color-extra-light);
  padding: 6px 16px;
  background: color-mix(in srgb, var(--el-fill-color-lighter) 40%, transparent);
  .footerToggle {
    padding: 4px 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    .readyDot { color: #15803d; font-weight: 600; }
    .mutedDot { color: var(--el-text-color-placeholder); }
    .rotated { transform: rotate(180deg); }
  }
  .framesPanel {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    padding: 8px 4px 6px;
    .lineVoices {
      width: 100%;
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--el-bg-color);
      font-size: 13px;
      summary { cursor: pointer; font-weight: 500; }
      p { color: var(--el-text-color-secondary); font-size: 12px; }
      .voiceRow {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding-bottom: 10px;
        span { flex: 1 1 160px; overflow-wrap: anywhere; }
        audio { height: 30px; max-width: min(240px, 100%); }
      }
    }
    .frameSlot {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 10px;
      border-radius: 10px;
      border: 1px solid var(--el-border-color-light);
      background: var(--el-bg-color);
      .slotName { font-size: 12px; font-weight: 600; color: var(--el-text-color-regular); white-space: nowrap; }
      &.stateSlot {
        flex: 1 1 260px;
        .continuityInput {
          flex: 1;
          min-width: 140px;
          padding: 4px 8px;
          border-radius: 7px;
          border: 1px solid var(--el-border-color-light);
          background: var(--el-bg-color-overlay);
          color: var(--el-text-color-primary);
          font: inherit;
          font-size: 12px;
          &:focus { outline: none; border-color: var(--accent-text); }
        }
      }
      img { width: 64px; height: 40px; object-fit: cover; border-radius: 6px; }
      .frameBlank { font-size: 12px; color: var(--el-text-color-placeholder); }
      .frameBtns { display: flex; gap: 4px; }
      &.audioSlot { flex-wrap: wrap; }
      .miniAudio { height: 28px; max-width: 190px; }
      .audioOverflowHint {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: #c2410c;
        background: #ffedd5;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .holdBtns { display: inline-flex; gap: 4px; }
      .holdChip {
        padding: 3px 8px;
        font-size: 11px;
        border-radius: 6px;
        border: 1px solid var(--el-border-color-light);
        &.active {
          border-color: var(--accent-text);
          background: color-mix(in srgb, var(--accent) 14%, transparent);
          color: var(--accent-text);
          font-weight: 600;
        }
      }
    }
  }
}

.boardBottomActions {
  display: flex;
  justify-content: center;
  .addShotWide {
    width: 100%;
    padding: 13px;
    border: 1px dashed var(--el-border-color);
    border-radius: 14px;
    background: color-mix(in srgb, var(--el-bg-color-overlay) 70%, transparent);
    &:hover { border-color: var(--accent-text); color: var(--accent-text); }
  }
}

.ideas {
  margin-top: 4px;
  padding: 12px 16px;
  border-radius: 14px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  .ideasHeader {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }
  .ideaHint { font-size: 12px; color: var(--el-text-color-secondary); }
  .ideaFields {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 10px;
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 13px;
      textarea {
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--el-border-color-light);
        background: var(--el-bg-color);
        color: var(--el-text-color-primary);
        font: inherit;
      }
    }
    button.primary { align-self: flex-start; }
  }
}

.statusFooter {
  flex: none;
  padding: 8px 24px;
  background: var(--el-bg-color-overlay);
  border-top: 1px solid var(--el-border-color-light);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  .stats, .queueControls { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .queuePill {
    padding: 2px 10px;
    border-radius: 999px;
    background: color-mix(in srgb, #14695e 14%, transparent);
    color: var(--accent-text);
    font-weight: 500;
    &.paused { background: #ffedd5; color: #c2410c; }
  }
  .miniFooterBtn {
    padding: 3px 9px;
    font-size: 12px;
    border: 1px solid var(--el-border-color);
  }
  .progressWrap {
    display: flex;
    align-items: center;
    gap: 8px;
    .bar {
      width: 110px;
      height: 6px;
      border-radius: 999px;
      background: var(--el-fill-color);
      overflow: hidden;
      .fill {
        height: 100%;
        background: var(--accent);
        transition: width 0.2s ease;
      }
    }
  }
}

.bindPopover {
  display: flex;
  flex-direction: column;
  gap: 4px;
  .bindEmpty {
    text-align: center;
    padding: 8px 4px;
    p { margin: 0 0 6px; font-size: 12px; color: var(--el-text-color-secondary); }
  }
  .bindOption {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    border: none;
    background: transparent;
    cursor: pointer;
    font-size: 13px;
    color: var(--el-text-color-primary);
    &:hover { background: var(--el-fill-color); }
    &.active { background: color-mix(in srgb, #14695e 12%, transparent); }
    .name { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    small { font-size: 11px; color: var(--el-text-color-secondary); }
  }
  .manageLink { align-self: flex-start; margin-top: 4px; }
}

.preflightBody {
  max-height: 60vh;
  overflow-y: auto;
  > * { flex: none; }
  .specReview {
    font-size: 13px;
    line-height: 1.7;
    display: grid;
    gap: 8px;
    color: var(--el-text-color-regular);
    .qualitySwitch, .specLine, .reviewActions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .reviewActions:empty { display: none; }
    .batchSpec { color: var(--el-text-color-primary); }
    .chainOption {
      display: flex;
      gap: 8px;
      padding: 9px 12px;
      border-radius: 8px;
      background: var(--el-fill-color-light);
      cursor: pointer;
      input { margin: 4px 0 0; align-self: flex-start; accent-color: var(--el-color-primary); }
    }
    .detailToggle {
      border: none;
      background: none;
      padding: 0;
      font: inherit;
      color: var(--el-color-primary);
      cursor: pointer;
    }
    .specVisual { margin-top: 4px; color: var(--el-text-color-regular); line-height: 1.6; }
    .specLine {
      align-items: start;
      > div { flex: 1; min-width: 0; }
      padding: 6px 0;
      border-bottom: 1px solid var(--el-border-color-lighter);
      div { overflow-wrap: anywhere; }
      summary { cursor: pointer; color: var(--el-color-primary); }
    }
  }
  display: flex;
  flex-direction: column;
  gap: 14px;
  .preflightSummary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--el-fill-color-lighter);
    flex-wrap: wrap;
    .subLine { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-regular); overflow-wrap: anywhere; }
    .durationDelta {
      flex: none;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 9px;
      border-radius: 999px;
      background: #fef3c7;
      color: #b45309;
    }
  }
  .preflightBlock {
    h4 { margin: 0 0 8px; font-size: 13px; color: var(--el-text-color-regular); }
    ul { margin: 0; padding-left: 18px; font-size: 13px; color: var(--el-text-color-secondary); line-height: 1.7; }
  }
  .issueRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    margin-bottom: 8px;
    font-size: 13px;
    &.error { background: var(--el-color-danger-light-9); color: var(--el-color-danger); }
    &.warning { background: #fffbeb; color: #b45309; }
    .issueText {
      display: flex;
      flex-direction: column;
      gap: 2px;
      strong { font-size: 12px; }
    }
    .locateBtn {
      flex: none;
      padding: 4px 10px;
      border-radius: 7px;
      border: 1px solid currentColor;
      background: transparent;
      color: inherit;
      font-size: 12px;
      cursor: pointer;
    }
  }
}

.providerNotice {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 1.6;
  text-align: left;
}

.dialogFooter {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.previewShell {
  flex: 1;
  overflow: auto;
  width: min(860px, 92%);
  margin: 0 auto;
  padding: 28px 0 40px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  .stage {
    position: relative;
    box-sizing: border-box;
    flex: none;
    align-self: center;
    width: min(100%, calc(clamp(336px, 100dvh - 325px, 760px) * var(--frameRatio)));
    aspect-ratio: var(--frameRatio);
    min-height: 0;
    border-radius: 18px;
    padding: 44px 12px 22px;
    container-type: inline-size;
    background: var(--el-bg-color-overlay);
    border: 1px solid var(--el-border-color-lighter);
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    overflow: hidden;
    &.illustrated { background: #101718; color: #fff; }
    &.storyCardStage:not(.illustrated) {
      color: #fffef9;
      background: linear-gradient(135deg, #1b3644 0%, #2a535e 52%, #1d2a3a 100%);
      &.theme-pixar_3d { background: linear-gradient(135deg, #1c3d5a 0%, #2d6278 48%, #5b4d6e 100%); }
      &.theme-cinematic_warm { background: linear-gradient(135deg, #2b211a 0%, #5a3c29 52%, #241e21 100%); }
      &.theme-cinematic_cool { background: linear-gradient(135deg, #0f1b2d 0%, #1d3557 54%, #111827 100%); }
      &.theme-anime_2d { background: linear-gradient(135deg, #262359 0%, #3d4b8a 52%, #1e425e 100%); }
      &.theme-retro_film { background: linear-gradient(135deg, #2d261e 0%, #4d4031 52%, #232b28 100%); }
    }
    .storyCardBackdrop {
      position: absolute;
      inset: 0;
      pointer-events: none;
      .ambientOrb {
        position: absolute;
        border-radius: 50%;
        filter: blur(42px);
        opacity: 0.36;
        animation: cardFloat 8s ease-in-out infinite alternate;
      }
      .orbA { width: 260px; height: 260px; top: -60px; right: -40px; background: #fbbf24; }
      .orbB { width: 220px; height: 220px; bottom: -70px; left: -30px; background: #38bdf8; animation-delay: 1.8s; }
      .storyCardFrame {
        position: absolute;
        inset: 14px;
        border-radius: 14px;
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
    }
    img, .stageVideo {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: #0d1213;
    }
    img.storyKenBurns {
      object-fit: cover;
      animation: storyKenBurnsZoom 9s ease-out forwards;
      filter: brightness(0.76);
    }
    .counter {
      position: absolute;
      top: 14px;
      left: 16px;
      z-index: 2;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 11px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.56);
      backdrop-filter: blur(6px);
      color: #fff;
    }
    .styleChipBadge {
      position: absolute;
      top: 14px;
      right: 16px;
      z-index: 2;
      font-size: 11px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      backdrop-filter: blur(6px);
      color: #fffdf5;
    }
    .stageText {
      position: relative;
      z-index: 2;
      max-width: min(680px, 100%);
      max-height: 100%;
      overflow: auto;
      overflow-wrap: anywhere;
      padding: clamp(10px, 4cqw, 22px);
      border-radius: 16px;
      background: rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(6px);
      color: #fff;
      &.cardContent {
        background: rgba(8, 15, 22, 0.34);
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
      .cardCastRow {
        display: flex;
        justify-content: center;
        gap: 6px;
        flex-wrap: wrap;
        margin-bottom: 12px;
        .castPill {
          font-size: 12px;
          padding: 2px 10px;
          border-radius: 999px;
          background: rgba(251, 191, 36, 0.24);
          border: 1px solid rgba(251, 191, 36, 0.45);
          color: #fef3c7;
        }
      }
      p { margin: 0; font-size: clamp(14px, 6cqw, 20px); line-height: 1.72; }
      .storyBeatLine { font-weight: 500; letter-spacing: 0.01em; text-shadow: 0 2px 12px rgba(0, 0, 0, 0.35); }
      .stageNotes {
        display: flex;
        justify-content: center;
        flex-wrap: wrap;
        gap: 8px 16px;
        font-size: 13px;
        margin-top: 16px;
        color: rgba(255, 255, 255, 0.8);
      }
      .caption { margin-top: 12px; font-size: 16px; color: #fde68a; opacity: 0.96; }
      &.videoOverlay {
        position: absolute;
        bottom: 16px;
        left: 50%;
        transform: translateX(-50%);
        padding: 8px 16px;
        .caption { margin-top: 0; font-size: 15px; color: #fff; }
      }
    }
  }
  .beatRail {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding: 2px 0;
    justify-content: center;
    flex-wrap: wrap;
    .beatPill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 999px;
      border: 1px solid var(--el-border-color);
      background: var(--el-bg-color-overlay);
      color: var(--el-text-color-regular);
      font-size: 12px;
      strong { color: var(--accent-text); font-variant-numeric: tabular-nums; }
      &.keyBeat { border-color: color-mix(in srgb, #14695e 40%, var(--el-border-color)); }
      &.active {
        background: #14695e;
        border-color: #14695e;
        color: #fff;
        strong { color: #fde68a; }
      }
    }
  }
  @keyframes storyKenBurnsZoom {
    from { transform: scale(1); }
    to { transform: scale(1.08); }
  }
  @keyframes cardFloat {
    from { transform: translate(0, 0) scale(1); }
    to { transform: translate(-18px, 14px) scale(1.12); }
  }
  .progress { width: 100%; height: 5px; accent-color: var(--accent-text); }
  @container (max-width: 215px) {
    .stage .counter { left: 10px; padding: 4px 7px; }
    .stage .styleChipBadge { right: 10px; padding-inline: 6px; }
  }
  .transport {
    display: flex;
    flex-wrap: wrap;
    select { color: var(--el-text-color-primary); background: var(--el-bg-color); padding: 5px; border: 1px solid var(--el-border-color); border-radius: 6px; }
    align-items: center;
    justify-content: center;
    gap: 12px;
  }
  .footnote {
    margin: 0;
    text-align: center;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.original {
  white-space: pre-wrap;
  line-height: 1.75;
  max-height: 60vh;
  overflow: auto;
}
.refLightboxBody {
  display: flex;
  justify-content: center;
  img {
    max-width: 100%;
    max-height: 74vh;
    object-fit: contain;
    border-radius: 10px;
    background: #0d1213;
  }
}

.voiceTag {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 11px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}
.voiceBatchBar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}

@media (max-width: 1040px) {
  .rowGrid {
    grid-template-columns: 1fr;
    .colRefs, .colPrompt {
      border-right: none;
      border-bottom: 1px solid var(--el-border-color-extra-light);
    }
  }
}
</style>
