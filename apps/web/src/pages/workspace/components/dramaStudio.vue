<template>
  <el-drawer
    v-model="visible"
    title="织梦工坊 · 短剧导演台"
    direction="rtl"
    size="min(600px, 95vw)"
    :appendToBody="true"
    class="dramaStudioDrawer">
    <div class="studioBody">
      <div class="studioToolbar">
        <span class="studioMeta">
          分镜 {{ storyboardNodes.length }} · 镜头 {{ shotItems.length }}（成片 {{ readyShotCount }}） · 配音 {{ readyAudioCount }}/{{ shotItems.length }} · 设定 {{ config.assets.length }}
        </span>
        <el-button size="small" :icon="IconRefresh" :loading="refreshing" @click="refreshWorkspace">刷新画布</el-button>
      </div>

      <el-alert
        v-if="!canvasReady"
        type="info"
        :closable="false"
        showIcon
        title="请先在画布中打开一个工作画布，导演台会自动读取分镜、资产、配音与镜头节点。" />

      <el-tabs v-model="activeTab" class="studioTabs">
        <!-- Tab 1: 一键短剧 -->
        <el-tab-pane label="一键短剧" name="oneClick">
          <section class="studioSection">
            <header v-if="localStoryMode" class="sectionHead">
              <h4>用自己的故事做分镜</h4>
              <span class="sectionSub">先检查原文，再创建独立项目。按句拆分、编辑和预演都无需模型。</span>
            </header>
            <header v-else class="sectionHead">
              <h4>从一句话创意启动 AI 完整短剧</h4>
              <span class="sectionSub">4 关口流式推进：剧本与角色阶段锁定卡 → 标准七列分镜 → 镜头画布 → 可控生成</span>
            </header>
            <el-input
              v-model="ideaForm.idea"
              type="textarea"
              :autosize="{ minRows: 3, maxRows: 6 }"
              placeholder="输入你的短剧创意、反转梗概或一段故事，例如：暴雨夜外卖员捡到一枚能回溯 10 秒的旧怀表，意外卷入豪门继承权阴谋…" />
            <div v-if="!localStoryMode" class="optionGrid">
              <div class="optionField">
                <label>画幅</label>
                <el-select v-model="ideaForm.ratio" size="small">
                  <el-option label="竖屏 9:16（短剧主流）" value="9:16" />
                  <el-option label="横屏 16:9（电影感）" value="16:9" />
                  <el-option label="方形 1:1" value="1:1" />
                </el-select>
              </div>
              <div class="optionField">
                <label>目标时长</label>
                <el-select v-model="ideaForm.duration" size="small">
                  <el-option label="约 15 秒（预告/单场）" value="15" />
                  <el-option label="约 30 秒（快节奏短剧）" value="30" />
                  <el-option label="约 60 秒（完整单集）" value="60" />
                </el-select>
              </div>
              <div class="optionField">
                <label>美术风格</label>
                <el-select v-model="ideaForm.style" size="small" filterable allowCreate defaultFirstOption>
                  <el-option v-for="preset in stylePresets" :key="preset" :label="preset" :value="preset" />
                </el-select>
              </div>
              <div class="optionField">
                <label>声音模式</label>
                <el-select v-model="ideaForm.voiceMode" size="small">
                  <el-option label="对白配音 + 字幕节奏" value="tts" />
                  <el-option label="纯画面与音效叙事" value="silent" />
                </el-select>
              </div>
            </div>
            <div v-if="localStoryMode" class="actionRow">
              <el-button type="primary" :icon="IconMovie" @click="emit('compose', ideaForm.idea.trim())">
                用文字做分镜
              </el-button>
              <el-button text @click="openSettingsPanel?.('languageModel')">设置 AI 助手（可选）</el-button>
            </div>
            <div v-else class="actionRow">
              <el-button type="primary" :icon="IconSparkles" :disabled="!ideaForm.idea.trim()" @click="launchOneClickDrama">
                填入 AI 一键短剧指令
              </el-button>
              <span class="actionHint">唤起 AI 搭档并填入结构化指令，确认后再发送</span>
            </div>
          </section>

          <section class="studioSection">
            <header class="sectionHead">
              <h4>分镜表一键生成画布镜头流</h4>
              <span class="sectionSub">按七列分镜自动建视频节点、校验表演时间预算、注入角色/场景锁定词并连线参考图</span>
            </header>
            <el-empty v-if="!storyboardNodes.length" description="当前画布还没有七列分镜表，可在文本节点点击「新建分镜表」" :imageSize="56" />
            <template v-else>
              <div class="storyboardPicker">
                <el-select v-model="selectedStoryboardId" size="small" placeholder="选择分镜表节点">
                  <el-option
                    v-for="item in storyboardNodes"
                    :key="item.id"
                    :label="`${item.label}（${item.shots.length} 镜 · ${item.totalSeconds} 秒）`"
                    :value="item.id" />
                </el-select>
                <el-button size="small" :icon="IconFocus2" :disabled="!selectedStoryboard" @click="focusNode(selectedStoryboard!.id)">定位</el-button>
              </div>
              <div v-if="selectedStoryboard" class="storyboardSummary">
                <div class="shotPreviewList">
                  <div v-for="shot in selectedStoryboard.shots" :key="shot.label" class="shotPreviewItem">
                    <div class="shotPreviewHead">
                      <strong>{{ shot.label }}</strong>
                      <span>{{ shot.durationSeconds }} 秒</span>
                      <el-tag
                        v-if="estimateDialoguePerformance(shot.dialogue, shot.durationSeconds).overflow"
                        size="small"
                        type="warning">
                        台词偏满
                      </el-tag>
                      <el-tag v-if="existingVideoLabels.has(shot.label)" size="small" type="success">已在画布</el-tag>
                      <el-tag v-else size="small" type="info">待创建</el-tag>
                    </div>
                    <p>{{ shot.visual }}</p>
                  </div>
                </div>
                <div class="actionRow">
                  <el-button type="primary" :icon="IconWand" :loading="buildingPipeline" :disabled="!canvasReady" @click="buildStoryboardPipeline">
                    一键生成分镜画布
                  </el-button>
                  <span class="actionHint">已存在同名镜头自动跳过，不覆盖已有视频</span>
                </div>
              </div>
            </template>
          </section>
        </el-tab-pane>

        <!-- Tab 2: 角色场景锁定 -->
        <el-tab-pane :label="`角色场景 (${config.assets.length})`" name="consistency">
          <section class="studioSection">
            <header class="sectionHead">
              <h4>全局画风与多阶段/多视角锁定</h4>
              <span class="sectionSub">支持同一角色区分年龄/换装阶段、同一场景区分视角，并绑定参考图与角色参考音色</span>
            </header>
            <el-input
              v-model="config.globalStyle"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder="全局画风锁定词，例如：电影级写实光影，冷蓝夜景与暖琥珀逆光对比，35mm 胶片颗粒，浅景深"
              @blur="saveConsistencyConfig()" />
            <div class="actionRow wrapActions">
              <el-button size="small" :icon="IconFileImport" :loading="importingAssets" @click="importFromCanvasCards">从画布设定卡导入</el-button>
              <el-button size="small" :icon="IconPlus" @click="addAsset('character')">添加角色</el-button>
              <el-button size="small" :icon="IconPlus" @click="addAsset('scene')">添加场景</el-button>
              <el-button size="small" type="primary" :icon="IconLink" :loading="syncingAll" :disabled="!shotItems.length" @click="syncAllShotsConsistency">
                一键同步到全部镜头 ({{ consistencyIssueCount }})
              </el-button>
            </div>
          </section>

          <section class="studioSection">
            <el-empty v-if="!config.assets.length" description="尚未登记角色或场景设定卡，可手动添加或从画布「角色场景设定卡」文本一键导入" :imageSize="56" />
            <div v-else class="assetCardList">
              <div v-for="(asset, index) in config.assets" :key="asset.id" class="assetCard">
                <div class="assetCardHead">
                  <el-select v-model="asset.kind" size="small" class="kindSelect" @change="saveConsistencyConfig()">
                    <el-option label="角色" value="character" />
                    <el-option label="场景" value="scene" />
                  </el-select>
                  <el-input v-model="asset.name" size="small" placeholder="名称，如：林晚 / 雨夜天台" @blur="saveConsistencyConfig()" />
                  <el-input v-model="asset.stage" size="small" placeholder="阶段/换装或视角（选填）" @blur="saveConsistencyConfig()" />
                  <el-button size="small" text type="danger" :icon="IconTrash" aria-label="删除设定" @click="removeAsset(index)" />
                </div>
                <el-input
                  :modelValue="asset.aliases.join('、')"
                  size="small"
                  placeholder="别名/称呼（顿号或逗号分隔，用于自动识别镜头出场）"
                  @update:modelValue="updateAliases(asset, $event)"
                  @blur="saveConsistencyConfig()" />
                <el-input
                  v-model="asset.anchors"
                  type="textarea"
                  :autosize="{ minRows: 2, maxRows: 4 }"
                  placeholder="外貌/服饰或空间/光影固定锚点，如：25岁女性，齐耳黑短发，米白风衣配银色耳钉"
                  @blur="saveConsistencyConfig()" />
                <div class="refBindingRow">
                  <el-select v-model="asset.refNodeId" size="small" clearable placeholder="绑定画布视觉参考图节点（防变脸/场景漂移）" @change="saveConsistencyConfig()">
                    <el-option v-for="image in imageNodes" :key="image.id" :label="image.label" :value="image.id" />
                  </el-select>
                  <el-button v-if="asset.refNodeId" size="small" :icon="IconFocus2" @click="focusNode(asset.refNodeId)">定位</el-button>
                </div>
                <div v-if="asset.kind === 'character'" class="refBindingRow">
                  <el-select v-model="asset.voiceRefNodeId" size="small" clearable placeholder="绑定角色参考音色节点（可选，用于逐镜配音克隆/保持声线）" @change="saveConsistencyConfig()">
                    <el-option v-for="audio in audioNodes" :key="audio.id" :label="audio.label" :value="audio.id" />
                  </el-select>
                  <el-button v-if="asset.voiceRefNodeId" size="small" :icon="IconFocus2" @click="focusNode(asset.voiceRefNodeId)">定位</el-button>
                </div>
              </div>
            </div>
          </section>
        </el-tab-pane>

        <!-- Tab 3: 逐镜与多模型对比 -->
        <el-tab-pane :label="`逐镜与对比 (${shotItems.length})`" name="shots">
          <section class="studioSection">
            <header class="sectionHead">
              <h4>批量防重提交 · 单镜返工 · 多模型 AB 对比</h4>
              <span class="sectionSub">批量生成自动跳过已有视频和空提示词镜头；支持单镜微调重拍与同镜多模型效果/成本对比</span>
            </header>
            <div class="actionRow wrapActions" v-if="shotItems.length">
              <el-button
                size="small"
                type="primary"
                :icon="IconPlayerTrackNext"
                :loading="batchGenerating"
                :disabled="!eligibleBatchShots.length"
                @click="runBatchPendingShots">
                批量生成待完成镜头 ({{ eligibleBatchShots.length }})
              </el-button>
              <span class="actionHint" v-if="batchCostSummary">预计 {{ batchCostSummary }}</span>
              <span class="actionHint" v-else-if="shotItems.length - eligibleBatchShots.length > 0">
                已自动跳过 {{ shotItems.length - eligibleBatchShots.length }} 个已有成片/空提示词镜头
              </span>
            </div>

            <el-empty v-if="!shotItems.length" description="当前画布还没有视频生成节点，可先在「一键短剧」从分镜表一键生成" :imageSize="56" />
            <div v-else class="shotCardList">
              <div v-for="shot in shotItems" :key="shot.id" class="shotCard">
                <div class="shotCardHead">
                  <div class="shotTitle">
                    <strong>{{ shot.label }}</strong>
                    <el-tag size="small" :type="shot.hasVideo ? 'success' : 'info'">{{ shot.hasVideo ? "已有视频" : "待生成" }}</el-tag>
                    <el-tag v-if="shot.report.status === 'ok'" size="small" type="success">一致性已锁</el-tag>
                    <el-tag v-else-if="shot.report.status === 'warning'" size="small" type="warning">待修复 {{ shot.report.issues.length }}</el-tag>
                    <el-tag v-if="shot.cost" size="small" type="info">{{ shot.cost.formatted }}</el-tag>
                  </div>
                  <div class="shotHeadActions">
                    <el-button size="small" text :icon="IconFocus2" @click="focusNode(shot.id)">定位</el-button>
                    <el-button size="small" text :icon="IconScale" @click="toggleComparePanel(shot)">AB对比</el-button>
                    <el-button size="small" text type="primary" @click="toggleShotEditor(shot)">
                      {{ expandedShotId === shot.id ? "收起" : "单镜调优" }}
                    </el-button>
                  </div>
                </div>

                <div class="shotMetaLine">
                  <span>参考图：{{ shot.connectedRefCount }}</span>
                  <span v-if="shot.duration">时长：{{ shot.duration }}s</span>
                  <span v-if="shot.ratio">比例：{{ shot.ratio }}</span>
                  <span v-if="shot.modelLabel">模型：{{ shot.modelLabel }}</span>
                  <span v-if="shot.report.matchedAssets.length">出场：{{ shot.report.matchedAssets.map(assetDisplayName).join("、") }}</span>
                </div>

                <p class="shotPromptPreview">{{ shot.prompt || "暂无提示词" }}</p>

                <ul v-if="shot.report.issues.length || shot.performance.overflow" class="issueList">
                  <li v-if="shot.performance.overflow">
                    <icon-alert-triangle :size="13" aria-hidden="true" />
                    <span>台词{{ shot.performance.source === "measured" ? "实测" : "估读" }} {{ shot.performance.speechSeconds }}s，超出预留 {{ shot.performance.actionReserveSeconds }}s 表演后的预算 {{ shot.performance.budgetSeconds }}s</span>
                  </li>
                  <li v-for="(issue, idx) in shot.report.issues" :key="idx">
                    <icon-alert-triangle :size="13" aria-hidden="true" />
                    <span>{{ issue.message }}</span>
                  </li>
                </ul>

                <div class="shotCardActions">
                  <el-button
                    v-if="shot.report.issues.some(item => item.kind !== 'missingRefBinding' && item.kind !== 'tooManyRefs')"
                    size="small"
                    :icon="IconCheck"
                    :loading="busyShotId === shot.id"
                    @click="fixSingleShotConsistency(shot)">
                    补齐一致性
                  </el-button>
                  <el-button
                    size="small"
                    type="primary"
                    :icon="IconPlayerPlay"
                    :loading="busyShotId === shot.id"
                    @click="regenerateSingleShot(shot)">
                    仅重生成此镜
                  </el-button>
                </div>

                <!-- 多模型 AB 对比展开区 -->
                <div v-if="compareShotId === shot.id" class="shotEditorBox">
                  <div class="editorRow" v-if="shotConfigLoading">正在读取可选视频模型…</div>
                  <template v-else-if="shotConfig && shotConfig.models.length">
                    <div class="compareHead">
                      <strong>多模型效果与成本 AB 对比</strong>
                      <span>勾选要对比的模型，将在画布旁克隆同提示词 + 同参考图连线的对照节点</span>
                    </div>
                    <div class="compareModelList">
                      <label v-for="model in shotConfig.models" :key="`${model.providerId}::${model.modelId}`" class="compareModelRow">
                        <input
                          type="checkbox"
                          :value="`${model.providerId}::${model.modelId}`"
                          v-model="compareSelectedModels" />
                        <span class="compareModelName">{{ model.label }} <small>({{ model.providerId }})</small></span>
                        <span class="compareModelPrice">
                          <el-input
                            :modelValue="getPriceInput(`${model.providerId}::${model.modelId}`)"
                            size="small"
                            class="priceInput"
                            placeholder="单价/秒"
                            @update:modelValue="updateModelPrice(`${model.providerId}::${model.modelId}`, $event)"
                            @blur="saveConsistencyConfig()" />
                          <small>{{ estimateCompareTag(shot.duration, `${model.providerId}::${model.modelId}`) }}</small>
                        </span>
                      </label>
                    </div>
                    <div class="actionRow">
                      <el-button
                        size="small"
                        type="primary"
                        :icon="IconCopy"
                        :loading="creatingCompare"
                        :disabled="!compareSelectedModels.length"
                        @click="createAbCompareNodes(shot)">
                        生成 {{ compareSelectedModels.length }} 个对照节点
                      </el-button>
                      <span class="actionHint">仅建节点并同步参数与参考图，不提交生成任务</span>
                    </div>
                  </template>
                  <div class="editorRow" v-else>请先在设置中配置视频模型，即可在此做多模型对比与成本测算。</div>
                </div>

                <!-- 单镜调优展开区 -->
                <div v-if="expandedShotId === shot.id" class="shotEditorBox">
                  <div class="editorRow" v-if="shotConfigLoading">正在读取该镜头可用视频模型…</div>
                  <template v-else-if="shotConfig">
                    <div class="optionGrid">
                      <div class="optionField">
                        <label>视频模型</label>
                        <el-select v-model="shotDraft.modelKey" size="small" placeholder="选择模型" filterable>
                          <el-option
                            v-for="model in shotConfig.models"
                            :key="`${model.providerId}::${model.modelId}`"
                            :label="`${model.label} (${model.providerId})`"
                            :value="`${model.providerId}::${model.modelId}`" />
                        </el-select>
                      </div>
                      <div class="optionField">
                        <label>时长 / 比例</label>
                        <div class="inlinePair">
                          <el-input v-model="shotDraft.duration" size="small" placeholder="秒数，如 5" />
                          <el-select v-if="shotConfig.ratios.length" v-model="shotDraft.ratio" size="small" placeholder="比例">
                            <el-option v-for="ratio in shotConfig.ratios" :key="ratio" :label="ratio" :value="ratio" />
                          </el-select>
                        </div>
                      </div>
                    </div>
                  </template>
                  <el-input
                    v-model="shotDraft.prompt"
                    type="textarea"
                    :autosize="{ minRows: 3, maxRows: 7 }"
                    placeholder="编辑此镜视频提示词" />
                  <div class="actionRow">
                    <el-button size="small" :loading="busyShotId === shot.id" @click="saveSingleShotDraft(shot)">保存此镜改动</el-button>
                    <el-button size="small" type="primary" :icon="IconPlayerPlay" :loading="busyShotId === shot.id" @click="saveAndRegenerateShot(shot)">
                      保存并仅重生成此镜
                    </el-button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </el-tab-pane>

        <!-- Tab 4: 配音与字幕同步 (P1-1) -->
        <el-tab-pane :label="`配音字幕 (${readyAudioCount})`" name="voice">
          <section class="studioSection">
            <header class="sectionHead">
              <h4>逐镜自动配音、参考音色连线与 SRT 实测校准</h4>
              <span class="sectionSub">打通「角色音色 → 逐镜配音节点 → 镜头连线 → FFprobe 实测时长校准字幕」闭环</span>
            </header>
            <div class="actionRow wrapActions">
              <el-button size="small" type="primary" :icon="IconMicrophone" :loading="buildingVoiceNodes" :disabled="!dialogueShotCount" @click="createVoiceoverNodes">
                一键创建逐镜配音节点 ({{ dialogueShotCount }})
              </el-button>
              <el-button size="small" :icon="IconPlayerTrackNext" :loading="batchGeneratingAudio" :disabled="!pendingAudioNodes.length" @click="runBatchPendingAudio">
                批量生成待配音 ({{ pendingAudioNodes.length }})
              </el-button>
              <el-button size="small" :icon="IconDownload" :loading="calibratingSrt" :disabled="!shotItems.length" @click="calibrateAndExportSrt">
                实测校准并导出 SRT
              </el-button>
            </div>
            <el-empty v-if="!shotItems.length" description="请先创建镜头节点或导入分镜表" :imageSize="56" />
            <div v-else class="shotCardList">
              <div v-for="shot in shotItems" :key="shot.id" class="shotCard">
                <div class="shotCardHead">
                  <div class="shotTitle">
                    <strong>{{ shot.label }}</strong>
                    <el-tag v-if="!shot.speakerInfo.hasDialogue" size="small" type="info">静默/无台词</el-tag>
                    <el-tag v-else-if="shot.audioFileUrl" size="small" type="success">已配音</el-tag>
                    <el-tag v-else-if="shot.audioNodeId" size="small" type="warning">待生成配音</el-tag>
                    <el-tag v-else size="small" type="info">未建配音节点</el-tag>
                  </div>
                  <div class="shotHeadActions">
                    <el-button v-if="shot.audioNodeId" size="small" text :icon="IconFocus2" @click="focusNode(shot.audioNodeId)">定位配音</el-button>
                    <el-button
                      v-if="shot.audioNodeId"
                      size="small"
                      text
                      type="primary"
                      :icon="IconPlayerPlay"
                      :loading="busyShotId === shot.audioNodeId"
                      @click="generateSingleAudio(shot.audioNodeId, shot.label)">
                      生成配音
                    </el-button>
                  </div>
                </div>
                <div class="shotMetaLine">
                  <span v-if="shot.speakerInfo.speaker">说话人：{{ shot.speakerInfo.speaker }}</span>
                  <span v-if="shot.matchedVoiceRefName">音色参考：{{ shot.matchedVoiceRefName }}</span>
                  <span>
                    时长预算：{{ shot.performance.speechSeconds }}s / {{ shot.performance.budgetSeconds }}s
                    （{{ shot.performance.source === "measured" ? "实测" : "预估" }}）
                  </span>
                </div>
                <p class="shotPromptPreview">{{ shot.dialogue || "无台词（导出字幕时自动按镜头时长留白）" }}</p>
              </div>
            </div>
          </section>
        </el-tab-pane>

        <!-- Tab 5: 一键成片导出 (P1-2) -->
        <el-tab-pane label="成片导出" name="export">
          <section class="studioSection">
            <header class="sectionHead">
              <h4>全片顺序拼接、配音混音与一键导出 MP4</h4>
              <span class="sectionSub">自动用本机 FFprobe 实测各镜时长与音轨、统一分辨率帧率，缺镜显式提醒不崩溃，同步输出 SRT 与剪映工程清单</span>
            </header>

            <el-alert
              v-if="exportPlan.missingLabels.length"
              type="warning"
              :closable="false"
              showIcon
              :title="`检测到 ${exportPlan.missingLabels.length} 个镜头尚未生成视频：${exportPlan.missingLabels.join('、')}`"
              description="导出时会自动跳过缺失镜头，仅拼接已完成镜头；建议先在「逐镜与对比」补齐后再导出完整版。" />

            <div class="optionGrid">
              <div class="optionField">
                <label>成片名称</label>
                <el-input v-model="exportForm.title" size="small" placeholder="输入成片文件名" />
              </div>
              <div class="optionField">
                <label>输出分辨率</label>
                <el-select v-model="exportForm.resolution" size="small">
                  <el-option label="竖屏 1080×1920（高清短剧）" value="1080x1920" />
                  <el-option label="横屏 1920×1080（高清宽屏）" value="1920x1080" />
                  <el-option label="竖屏 720×1280（快速预览）" value="720x1280" />
                  <el-option label="横屏 1280×720（快速预览）" value="1280x720" />
                  <el-option label="方形 1080×1080" value="1080x1080" />
                </el-select>
              </div>
              <div class="optionField">
                <label>音轨合成方式</label>
                <el-select v-model="exportForm.audioMode" size="small">
                  <el-option label="视频原声压低 + 逐镜配音混音" value="mix" />
                  <el-option label="仅使用逐镜配音轨（无配音时保留原声）" value="voiceover" />
                  <el-option label="仅保留视频原声（无声视频自动补静音轨）" value="original" />
                </el-select>
              </div>
              <div class="optionField">
                <label>字幕说话人前缀</label>
                <el-select v-model="exportForm.keepSpeaker" size="small">
                  <el-option label="纯净对白（适合正式成片）" :value="false" />
                  <el-option label="保留说话人（适合审片）" :value="true" />
                </el-select>
              </div>
            </div>

            <div class="exportSummaryBar">
              <span>可拼接镜头：<strong>{{ exportPlan.readyClips.length }}</strong> / {{ shotItems.length }}</span>
              <span>预计成片时长：<strong>{{ exportPlan.totalSeconds }} 秒</strong></span>
              <span>已挂配音：<strong>{{ exportPlan.readyClips.filter(item => item.audioPath).length }}</strong> 镜</span>
            </div>

            <div class="actionRow">
              <el-button
                type="primary"
                :icon="IconDownload"
                :loading="exportingVideo"
                :disabled="!exportPlan.readyClips.length || !directory"
                @click="runAssembleExport">
                一键合成成片 MP4 + 字幕 + 剪映清单
              </el-button>
            </div>

            <div v-if="exportingVideo || exportStage" class="exportProgressBox">
              <el-progress :percentage="exportPercent" :status="exportPercent >= 100 ? 'success' : undefined" />
              <small>{{ exportStage }}</small>
            </div>

            <div v-if="lastExportResult" class="exportResultCard">
              <div class="resultHead">
                <strong>成片已输出到项目 exports/ 目录</strong>
                <el-button size="small" :icon="IconFolderOpen" @click="revealExportFile(lastExportResult.mp4Path)">在访达中查看</el-button>
              </div>
              <ul class="resultFileList">
                <li>成片视频：<code>{{ lastExportResult.mp4Path }}</code>（{{ lastExportResult.plan.readyClips.length }} 镜 · {{ lastExportResult.plan.totalSeconds }}s）</li>
                <li v-if="lastExportResult.srtPath">同步字幕：<code>{{ lastExportResult.srtPath }}</code></li>
                <li>剪映工程清单：<code>{{ lastExportResult.draftPath }}</code></li>
              </ul>
              <div v-if="exportPreviewUrl" class="exportPlayerWrap">
                <videoPlayer :src="exportPreviewUrl" :label="exportForm.title || '织梦成片'" />
              </div>
            </div>
          </section>
        </el-tab-pane>
      </el-tabs>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, watch } from "vue";
import { ElAlert, ElButton, ElDrawer, ElEmpty, ElInput, ElMessage, ElMessageBox, ElOption, ElProgress, ElSelect, ElTabPane, ElTabs, ElTag } from "element-plus";
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconDownload,
  IconFileImport,
  IconFocus2,
  IconFolderOpen,
  IconLink,
  IconMicrophone,
  IconMovie,
  IconPlayerPlay,
  IconPlayerTrackNext,
  IconPlus,
  IconRefresh,
  IconScale,
  IconSparkles,
  IconTrash,
  IconWand,
} from "@tabler/icons-vue";
import type { CanvasContext } from "@toonflow/tool-canvas/runtime";
import videoPlayer from "@/components/videoPlayer.vue";
import { publicWeb } from "@/stores/multiTenant";
import { modelChoices } from "@/stores/settings";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import {
  analyzeShotConsistency,
  applyConsistencyLockToPrompt,
  assetDisplayName,
  buildExportTimeline,
  buildOneClickDramaPrompt,
  buildSyncedSrt,
  composeShotPrompt,
  consistencyFilePath,
  createEmptyConsistencyConfig,
  estimateDialoguePerformance,
  estimateShotCost,
  extractDialogueFromPrompt,
  extractShotSpeaker,
  normalizeConsistencyConfig,
  parseAssetCardMarkdown,
  parseStoryboardDocument,
  preflightShotSubmission,
  type ConsistencyAsset,
  type DialoguePerformanceReport,
  type DramaConsistencyConfig,
  type ExportAudioMode,
  type ExportClipInput,
  type ExportResolutionPreset,
  type OneClickDramaInput,
  type ParsedShot,
  type ShotConsistencyReport,
} from "../dramaEngine";
import { assembleFinalVideo, probeWorkspaceMediaPaths, type AssembleResult, type MediaProbeInfo } from "../dramaExport";

type NodeBrief = { id: string; label: string; type: string; position?: { x: number; y: number } };
type NodeDetail = NodeBrief & { data?: Record<string, unknown>; outputs?: Record<string, unknown> };
type EdgeBrief = { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null };
type StoryboardNodeItem = { id: string; label: string; markdown: string; shots: ParsedShot[]; totalSeconds: number };
type VideoNodeConfig = {
  config: { providerId?: string; modelId?: string; duration?: number; ratio?: string; resolution?: string };
  models: { providerId: string; modelId: string; label: string }[];
  ratios: string[];
};
type ShotListItem = {
  id: string;
  label: string;
  position: { x: number; y: number };
  prompt: string;
  dialogue: string;
  speakerInfo: { speaker: string; speechText: string; hasDialogue: boolean };
  duration?: number;
  ratio?: string;
  modelKey?: string;
  modelLabel?: string;
  videoFileUrl?: string;
  hasVideo: boolean;
  audioNodeId?: string;
  audioFileUrl?: string;
  matchedVoiceRefId?: string;
  matchedVoiceRefName?: string;
  connectedSourceIds: string[];
  connectedRefCount: number;
  report: ShotConsistencyReport;
  performance: DialoguePerformanceReport;
  cost?: { amount: number; currency: string; formatted: string };
};

const props = defineProps<{
  directory?: string;
  canvasReady?: boolean;
  getCanvasContext: () => CanvasContext | undefined;
}>();
const emit = defineEmits<{ fillAgentPrompt: [prompt: string]; compose: [text: string] }>();
const localStoryMode = computed(() => !publicWeb.value && !modelChoices.value.length);
const openSettingsPanel = inject<(id: string) => void>("openSettingsPanel");
const visible = defineModel<boolean>({ default: false });

const activeTab = ref<"oneClick" | "consistency" | "shots" | "voice" | "export">("oneClick");
const refreshing = ref(false);
const buildingPipeline = ref(false);
const importingAssets = ref(false);
const syncingAll = ref(false);
const batchGenerating = ref(false);
const buildingVoiceNodes = ref(false);
const batchGeneratingAudio = ref(false);
const calibratingSrt = ref(false);
const creatingCompare = ref(false);
const exportingVideo = ref(false);
const busyShotId = ref("");

const stylePresets = [
  "电影级写实光影，35mm 胶片质感，浅景深",
  "国漫厚涂质感，高对比戏剧光影，精致面部刻画",
  "赛博朋克霓虹雨夜，青橙反差色调，动态运镜",
  "东方古风唯美水墨与工笔光影，柔焦氛围",
  "治愈系日漫手绘色彩，明朗通透自然光",
];

const ideaForm = reactive<OneClickDramaInput>({
  idea: "",
  ratio: "9:16",
  duration: "30",
  style: stylePresets[0]!,
  voiceMode: "tts",
});

const exportForm = reactive<{
  title: string;
  resolution: ExportResolutionPreset;
  audioMode: ExportAudioMode;
  keepSpeaker: boolean;
}>({
  title: "织梦短剧成片",
  resolution: "1080x1920",
  audioMode: "mix",
  keepSpeaker: false,
});

const exportPercent = ref(0);
const exportStage = ref("");
const lastExportResult = ref<AssembleResult>();
const exportPreviewUrl = ref("");
let releasePreviewUrl: (() => void) | undefined;

const config = ref<DramaConsistencyConfig>(createEmptyConsistencyConfig());
const nodes = ref<NodeDetail[]>([]);
const edges = ref<EdgeBrief[]>([]);
const textContents = ref<Record<string, string>>({});
const probedMedia = ref<Record<string, MediaProbeInfo>>({});
const selectedStoryboardId = ref("");

const expandedShotId = ref("");
const compareShotId = ref("");
const compareSelectedModels = ref<string[]>([]);
const shotConfigLoading = ref(false);
const shotConfig = ref<VideoNodeConfig>();
const shotDraft = reactive({ prompt: "", modelKey: "", duration: "", ratio: "" });

const imageNodes = computed(() =>
  nodes.value.filter(node => node.type === "remote-imageNode" || node.type === "remote-imageGenerationNode"),
);
const audioNodes = computed(() =>
  nodes.value.filter(node => node.type === "remote-audioNode" || node.type === "remote-audioGenerationNode"),
);
const availableRefNodeIds = computed(() => new Set(imageNodes.value.map(node => node.id)));
const audioNodeMap = computed(() => new Map(audioNodes.value.map(node => [node.id, node])));

const storyboardNodes = computed<StoryboardNodeItem[]>(() => {
  const result: StoryboardNodeItem[] = [];
  for (const node of nodes.value) {
    if (node.type !== "remote-textNode") continue;
    const markdown = textContents.value[node.id] ?? "";
    if (!markdown.trim()) continue;
    const shots = parseStoryboardDocument(markdown);
    if (!shots.length) continue;
    const totalSeconds = Math.round(shots.reduce((sum, item) => sum + item.durationSeconds, 0) * 10) / 10;
    result.push({ id: node.id, label: node.label || "分镜表", markdown, shots, totalSeconds });
  }
  return result;
});

const selectedStoryboard = computed(() =>
  storyboardNodes.value.find(item => item.id === selectedStoryboardId.value) ?? storyboardNodes.value[0],
);

const storyboardShotByLabel = computed(() => {
  const map = new Map<string, ParsedShot>();
  for (const board of storyboardNodes.value) {
    for (const shot of board.shots) {
      if (!map.has(shot.label)) map.set(shot.label, shot);
    }
  }
  return map;
});

const existingVideoLabels = computed(() =>
  new Set(nodes.value.filter(node => node.type === "remote-videoGenerationNode").map(node => node.label)),
);

function parseModelKeyFromNode(data?: Record<string, unknown>) {
  const raw = typeof data?.model === "string" ? data.model.trim() : "";
  if (!raw) return { modelKey: undefined, modelLabel: undefined };
  try {
    const parsed = JSON.parse(raw) as { providerId?: string; modelId?: string };
    if (parsed?.providerId && parsed?.modelId) {
      return {
        modelKey: `${parsed.providerId}::${parsed.modelId}`,
        modelLabel: `${parsed.modelId}`,
      };
    }
  } catch {
    if (raw.includes("::")) return { modelKey: raw, modelLabel: raw.split("::")[1] };
  }
  return { modelKey: raw, modelLabel: raw };
}

function getAudioOutputUrl(node?: NodeDetail) {
  const output = node?.outputs?.audio as { value?: { url?: string } } | undefined;
  return typeof output?.value?.url === "string" && output.value.url.trim() ? output.value.url.trim() : undefined;
}

const shotItems = computed<ShotListItem[]>(() => {
  const videoNodes = nodes.value
    .filter(node => node.type === "remote-videoGenerationNode")
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN", { numeric: true }));

  return videoNodes.map(node => {
    const label = node.label || "未命名镜头";
    const prompt = typeof node.data?.prompt === "string" ? node.data.prompt : "";
    const duration = typeof node.data?.duration === "number" ? node.data.duration : storyboardShotByLabel.value.get(label)?.durationSeconds;
    const ratio = typeof node.data?.ratio === "string" ? node.data.ratio : undefined;
    const { modelKey, modelLabel } = parseModelKeyFromNode(node.data);
    const videoOutput = node.outputs?.video as { value?: { url?: string } } | undefined;
    const videoFileUrl = typeof videoOutput?.value?.url === "string" && videoOutput.value.url.trim() ? videoOutput.value.url.trim() : undefined;
    const hasVideo = !!videoFileUrl;

    const connectedSourceIds = edges.value.filter(edge => edge.target === node.id).map(edge => edge.source);
    const connectedRefCount = connectedSourceIds.filter(sourceId => availableRefNodeIds.value.has(sourceId)).length;

    // 匹配关联的配音节点：优先已连入本镜头的音频节点，其次按 `<镜头名>-配音` 命名匹配。
    const connectedAudioNode = connectedSourceIds
      .map(sourceId => audioNodeMap.value.get(sourceId))
      .find((item): item is NodeDetail => !!item);
    const namedAudioNode = audioNodes.value.find(item => item.label === `${label}-配音`);
    const audioNode = connectedAudioNode ?? namedAudioNode;
    const audioFileUrl = getAudioOutputUrl(audioNode);

    const storyboardShot = storyboardShotByLabel.value.get(label);
    const dialogue = storyboardShot?.dialogue || extractDialogueFromPrompt(prompt);
    const speakerInfo = extractShotSpeaker(dialogue);
    const matchedSpeakerAsset = speakerInfo.speaker
      ? config.value.assets.find(asset =>
          asset.kind === "character" && (asset.name === speakerInfo.speaker || asset.aliases.includes(speakerInfo.speaker)),
        )
      : undefined;
    const matchedVoiceRefNode = matchedSpeakerAsset?.voiceRefNodeId ? audioNodeMap.value.get(matchedSpeakerAsset.voiceRefNodeId) : undefined;

    const report = analyzeShotConsistency({
      searchText: label,
      prompt,
      connectedSourceIds,
      availableRefNodeIds: availableRefNodeIds.value,
      config: config.value,
    });
    const measuredAudioDuration = audioFileUrl ? probedMedia.value[audioFileUrl]?.duration : undefined;
    const performance = estimateDialoguePerformance(dialogue, duration ?? 5, measuredAudioDuration);
    const cost = estimateShotCost(duration, modelKey, config.value.modelPrices);

    return {
      id: node.id,
      label,
      position: node.position ?? { x: 120, y: 120 },
      prompt,
      dialogue,
      speakerInfo,
      duration,
      ratio,
      modelKey,
      modelLabel,
      videoFileUrl,
      hasVideo,
      audioNodeId: audioNode?.id,
      audioFileUrl,
      matchedVoiceRefId: matchedVoiceRefNode?.id,
      matchedVoiceRefName: matchedVoiceRefNode?.label,
      connectedSourceIds,
      connectedRefCount,
      report,
      performance,
      cost,
    };
  });
});

const readyShotCount = computed(() => shotItems.value.filter(item => item.hasVideo).length);
const readyAudioCount = computed(() => shotItems.value.filter(item => !!item.audioFileUrl).length);
const dialogueShotCount = computed(() => shotItems.value.filter(item => item.speakerInfo.hasDialogue && !item.audioNodeId).length);
const pendingAudioNodes = computed(() => shotItems.value.filter(item => item.audioNodeId && !item.audioFileUrl));

const eligibleBatchShots = computed(() =>
  shotItems.value.filter(shot => preflightShotSubmission({
    prompt: shot.prompt,
    hasVideo: shot.hasVideo,
    connectedRefCount: shot.connectedRefCount,
  }).eligible),
);

const batchCostSummary = computed(() => {
  const priced = eligibleBatchShots.value.map(item => item.cost).filter((cost): cost is NonNullable<ShotListItem["cost"]> => !!cost);
  if (!priced.length) return "";
  const currency = priced[0]!.currency;
  const total = Math.round(priced.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  return `${currency}${total.toFixed(2)}（已计价 ${priced.length}/${eligibleBatchShots.value.length} 镜）`;
});

const consistencyIssueCount = computed(() =>
  shotItems.value.reduce((sum, item) => sum + item.report.issues.length, 0),
);

const exportClips = computed<ExportClipInput[]>(() =>
  shotItems.value.map(shot => ({
    nodeId: shot.id,
    label: shot.label,
    videoPath: shot.videoFileUrl,
    videoDuration: shot.videoFileUrl ? probedMedia.value[shot.videoFileUrl]?.duration : undefined,
    videoHasAudio: shot.videoFileUrl ? probedMedia.value[shot.videoFileUrl]?.hasAudio : undefined,
    audioPath: shot.audioFileUrl,
    audioDuration: shot.audioFileUrl ? probedMedia.value[shot.audioFileUrl]?.duration : undefined,
    dialogue: shot.dialogue,
    plannedSeconds: shot.duration ?? 5,
  })),
);

const exportPlan = computed(() => buildExportTimeline(exportClips.value, exportForm.keepSpeaker));

watch(visible, open => {
  if (open) void refreshWorkspace();
});

watch(storyboardNodes, list => {
  if (!list.length) selectedStoryboardId.value = "";
  else if (!list.some(item => item.id === selectedStoryboardId.value)) selectedStoryboardId.value = list[0]!.id;
}, { immediate: true });

onBeforeUnmount(() => {
  releasePreviewUrl?.();
  releasePreviewUrl = undefined;
});

function extractTextFromNode(node: NodeDetail) {
  const output = node.outputs?.text as { value?: unknown } | undefined;
  if (typeof output?.value === "string" && output.value.trim()) return output.value;
  if (typeof node.data?.textSnapshot === "string" && node.data.textSnapshot.trim()) return node.data.textSnapshot;
  return "";
}

async function loadConsistencyConfig() {
  if (!props.directory) {
    config.value = createEmptyConsistencyConfig();
    return;
  }
  try {
    const raw = await useWorkspaceFiles(props.directory).readJson(consistencyFilePath);
    config.value = normalizeConsistencyConfig(raw);
  } catch {
    config.value = createEmptyConsistencyConfig();
  }
}

async function saveConsistencyConfig(notify = false) {
  if (!props.directory) return;
  try {
    await useWorkspaceFiles(props.directory).writeJson(consistencyFilePath, config.value);
    if (notify) ElMessage.success("设定与单价配置已保存");
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "保存设定失败");
  }
}

async function readAllCanvasNodes(context: CanvasContext): Promise<NodeDetail[]> {
  const briefs: NodeBrief[] = [];
  let cursor: string | undefined;
  do {
    const page = await context.call({ name: "findCanvasNodes", args: { limit: 100, ...(cursor ? { cursor } : {}) } }) as {
      nodes?: NodeBrief[];
      hasMore?: boolean;
      nextCursor?: string;
    };
    if (Array.isArray(page?.nodes)) briefs.push(...page.nodes);
    cursor = page?.hasMore ? page.nextCursor : undefined;
  } while (cursor);

  const details: NodeDetail[] = [];
  for (let start = 0; start < briefs.length; start += 20) {
    const chunk = briefs.slice(start, start + 20).map(item => item.id);
    const response = await context.call({
      name: "getCanvasNodes",
      args: { nodeIds: chunk, fields: ["label", "type", "position", "data", "outputs"], textLimit: 4000 },
    }) as { nodes?: NodeDetail[] };
    if (Array.isArray(response?.nodes)) details.push(...response.nodes);
  }
  return details;
}

async function readAllCanvasEdges(context: CanvasContext): Promise<EdgeBrief[]> {
  const list: EdgeBrief[] = [];
  let cursor: string | undefined;
  do {
    const page = await context.call({ name: "getCanvasEdges", args: { limit: 200, ...(cursor ? { cursor } : {}) } }) as {
      edges?: EdgeBrief[];
      hasMore?: boolean;
      nextCursor?: string;
    };
    if (Array.isArray(page?.edges)) list.push(...page.edges);
    cursor = page?.hasMore ? page.nextCursor : undefined;
  } while (cursor);
  return list;
}

async function refreshWorkspace() {
  refreshing.value = true;
  try {
    await loadConsistencyConfig();
    const context = props.getCanvasContext();
    if (!context || !props.canvasReady) {
      nodes.value = [];
      edges.value = [];
      textContents.value = {};
      return;
    }
    const [loadedNodes, loadedEdges] = await Promise.all([
      readAllCanvasNodes(context),
      readAllCanvasEdges(context),
    ]);
    nodes.value = loadedNodes;
    edges.value = loadedEdges;

    const nextTexts: Record<string, string> = {};
    const workspaceFiles = props.directory ? useWorkspaceFiles(props.directory) : undefined;
    for (const node of loadedNodes) {
      if (node.type !== "remote-textNode") continue;
      const textPath = typeof node.data?.textPath === "string" ? node.data.textPath : "";
      if (workspaceFiles && textPath) {
        try {
          nextTexts[node.id] = await workspaceFiles.readText(textPath, 200000);
          continue;
        } catch {
          // 回退读取内存字段。
        }
      }
      nextTexts[node.id] = extractTextFromNode(node);
    }
    textContents.value = nextTexts;
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "读取画布失败");
  } finally {
    refreshing.value = false;
  }
}

function launchOneClickDrama() {
  if (!ideaForm.idea.trim()) return;
  const prompt = buildOneClickDramaPrompt(ideaForm);
  emit("fillAgentPrompt", prompt);
  visible.value = false;
  ElMessage.success("已填入一键短剧指令到 AI 助手，请检查后发送");
}

async function buildStoryboardPipeline() {
  const storyboard = selectedStoryboard.value;
  const context = props.getCanvasContext();
  if (!storyboard || !context) return;
  buildingPipeline.value = true;
  try {
    const createdIds: string[] = [];
    const pendingConnections: { source: string; sourceHandle: string; target: string; targetHandle: string }[] = [];
    const existing = new Set(existingVideoLabels.value);
    const baseX = 120;
    const baseY = 120;
    let column = 0;

    for (const shot of storyboard.shots) {
      if (existing.has(shot.label)) continue;
      const position = { x: baseX + (column % 3) * 440, y: baseY + Math.floor(column / 3) * 360 };
      column++;
      const added = await context.call({
        name: "addNode",
        args: { type: "remote-videoGenerationNode", position, label: shot.label },
      }) as { node?: { id: string } };
      const nodeId = added?.node?.id;
      if (!nodeId) continue;
      createdIds.push(nodeId);
      existing.add(shot.label);

      const { prompt, matchedAssets } = composeShotPrompt(shot, config.value);
      await context.call({
        name: "nodeTools",
        args: { nodeId, name: "node:setPrompt", args: { prompt } },
      });

      for (const asset of matchedAssets) {
        if (asset.refNodeId && availableRefNodeIds.value.has(asset.refNodeId)) {
          pendingConnections.push({
            source: asset.refNodeId,
            sourceHandle: "image",
            target: nodeId,
            targetHandle: "in",
          });
        }
      }
    }

    for (let start = 0; start < pendingConnections.length; start += 50) {
      await context.call({
        name: "connectNodes",
        args: { connections: pendingConnections.slice(start, start + 50) },
      });
    }

    if (createdIds.length) {
      await context.call({ name: "fitCanvas", args: { nodeIds: createdIds } });
      await refreshWorkspace();
      activeTab.value = "shots";
      ElMessage.success(`已创建 ${createdIds.length} 个镜头节点，自动连接 ${pendingConnections.length} 条参考图连线`);
    } else {
      ElMessage.info("分镜中的所有镜头节点已存在于画布中，未重复创建");
    }
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "生成分镜画布失败");
  } finally {
    buildingPipeline.value = false;
  }
}

function addAsset(kind: "character" | "scene") {
  config.value.assets.push({
    id: crypto.randomUUID(),
    kind,
    name: kind === "character" ? `角色${config.value.assets.length + 1}` : `场景${config.value.assets.length + 1}`,
    aliases: [],
    anchors: "",
  });
  void saveConsistencyConfig();
}

function removeAsset(index: number) {
  config.value.assets.splice(index, 1);
  void saveConsistencyConfig();
}

function updateAliases(asset: ConsistencyAsset, value: string) {
  asset.aliases = value.split(/[、,，\s]+/).map(item => item.trim()).filter(Boolean);
}

async function importFromCanvasCards() {
  importingAssets.value = true;
  try {
    await refreshWorkspace();
    let importedCount = 0;
    let updatedStyle = false;

    for (const node of nodes.value) {
      if (node.type !== "remote-textNode") continue;
      const content = textContents.value[node.id] ?? "";
      if (!content.trim()) continue;
      const parsed = parseAssetCardMarkdown(content);
      if (parsed.globalStyle && !config.value.globalStyle) {
        config.value.globalStyle = parsed.globalStyle;
        updatedStyle = true;
      }
      for (const item of parsed.assets) {
        const existing = config.value.assets.find(
          asset => asset.name === item.name && asset.kind === item.kind && (asset.stage ?? "") === (item.stage ?? ""),
        );
        const matchingImage = imageNodes.value.find(
          img => img.label.includes(item.name) && (!item.stage || img.label.includes(item.stage)),
        ) ?? imageNodes.value.find(img => img.label.includes(item.name));
        if (existing) {
          if (!existing.anchors && item.anchors) existing.anchors = item.anchors;
          if (!existing.refNodeId && matchingImage) existing.refNodeId = matchingImage.id;
        } else {
          config.value.assets.push({ ...item, refNodeId: matchingImage?.id });
          importedCount++;
        }
      }
    }

    if (importedCount || updatedStyle) {
      await saveConsistencyConfig();
      ElMessage.success(`已导入 ${importedCount} 条角色/场景设定${updatedStyle ? "并同步全局画风" : ""}`);
    } else {
      ElMessage.info("未在画布文本节点中发现新的「角色设定 / 场景设定」段落");
    }
  } finally {
    importingAssets.value = false;
  }
}

async function fixSingleShotConsistency(shot: ShotListItem, silent = false) {
  const context = props.getCanvasContext();
  if (!context) return false;
  busyShotId.value = shot.id;
  try {
    const connected = new Set(shot.connectedSourceIds);
    const connections = shot.report.matchedAssets
      .filter(asset => asset.refNodeId && availableRefNodeIds.value.has(asset.refNodeId) && !connected.has(asset.refNodeId))
      .map(asset => ({
        source: asset.refNodeId!,
        sourceHandle: "image",
        target: shot.id,
        targetHandle: "in",
      }));
    if (connections.length) {
      await context.call({ name: "connectNodes", args: { connections } });
    }

    const nextPrompt = applyConsistencyLockToPrompt(shot.prompt, config.value, shot.report.matchedAssets);
    if (nextPrompt !== shot.prompt) {
      await context.call({
        name: "nodeTools",
        args: { nodeId: shot.id, name: "node:setPrompt", args: { prompt: nextPrompt } },
      });
    }
    if (!silent) {
      await refreshWorkspace();
      ElMessage.success(`已同步「${shot.label}」的参考图与一致性锁定词`);
    }
    return connections.length > 0 || nextPrompt !== shot.prompt;
  } catch (cause) {
    if (!silent) ElMessage.error(cause instanceof Error ? cause.message : "同步一致性失败");
    return false;
  } finally {
    if (busyShotId.value === shot.id) busyShotId.value = "";
  }
}

async function syncAllShotsConsistency() {
  syncingAll.value = true;
  try {
    let fixedCount = 0;
    for (const shot of shotItems.value) {
      if (await fixSingleShotConsistency(shot, true)) fixedCount++;
    }
    await refreshWorkspace();
    ElMessage.success(fixedCount ? `已为 ${fixedCount} 个镜头同步参考图与锁定词` : "全部镜头均已保持一致，无需更新");
  } finally {
    syncingAll.value = false;
  }
}

async function focusNode(nodeId: string) {
  const context = props.getCanvasContext();
  if (!context) return;
  try {
    await context.call({ name: "selectNodes", args: { nodeIds: [nodeId] } });
    await context.call({ name: "fitCanvas", args: { nodeIds: [nodeId] } });
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "无法定位节点");
  }
}

async function loadVideoNodeConfig(nodeId: string) {
  const context = props.getCanvasContext();
  if (!context) return;
  shotConfigLoading.value = true;
  shotConfig.value = undefined;
  try {
    const result = await context.call({
      name: "nodeTools",
      args: { nodeId, name: "node:getConfig", args: {} },
    }) as VideoNodeConfig;
    shotConfig.value = result;
  } catch {
    shotConfig.value = undefined;
  } finally {
    shotConfigLoading.value = false;
  }
}

async function toggleShotEditor(shot: ShotListItem) {
  if (expandedShotId.value === shot.id) {
    expandedShotId.value = "";
    return;
  }
  compareShotId.value = "";
  expandedShotId.value = shot.id;
  shotDraft.prompt = shot.prompt;
  shotDraft.duration = shot.duration ? String(shot.duration) : "";
  shotDraft.ratio = shot.ratio ?? "";
  shotDraft.modelKey = "";
  await loadVideoNodeConfig(shot.id);
  if (shotConfig.value?.config?.providerId && shotConfig.value?.config?.modelId) {
    shotDraft.modelKey = `${shotConfig.value.config.providerId}::${shotConfig.value.config.modelId}`;
  }
  if (shotConfig.value?.config?.duration) shotDraft.duration = String(shotConfig.value.config.duration);
  if (shotConfig.value?.config?.ratio) shotDraft.ratio = shotConfig.value.config.ratio;
}

async function toggleComparePanel(shot: ShotListItem) {
  if (compareShotId.value === shot.id) {
    compareShotId.value = "";
    return;
  }
  expandedShotId.value = "";
  compareShotId.value = shot.id;
  compareSelectedModels.value = [];
  await loadVideoNodeConfig(shot.id);
}

function getPriceInput(modelKey: string) {
  const rule = config.value.modelPrices[modelKey];
  return rule ? String(rule.price) : "";
}

function updateModelPrice(modelKey: string, value: string) {
  const num = Number(value.trim());
  if (!value.trim() || !Number.isFinite(num) || num < 0) {
    delete config.value.modelPrices[modelKey];
    return;
  }
  config.value.modelPrices[modelKey] = {
    unit: "perSecond",
    price: num,
    currency: "¥",
  };
}

function estimateCompareTag(duration: number | undefined, modelKey: string) {
  const estimate = estimateShotCost(duration, modelKey, config.value.modelPrices);
  return estimate ? `≈ ${estimate.formatted}` : "未设单价";
}

async function createAbCompareNodes(shot: ShotListItem) {
  const context = props.getCanvasContext();
  if (!context || !compareSelectedModels.value.length) return;
  creatingCompare.value = true;
  try {
    const createdIds: string[] = [];
    for (let index = 0; index < compareSelectedModels.value.length; index++) {
      const modelKey = compareSelectedModels.value[index]!;
      const [providerId, modelId] = modelKey.split("::");
      if (!providerId || !modelId) continue;
      const modelMeta = shotConfig.value?.models.find(item => item.providerId === providerId && item.modelId === modelId);
      const label = `${shot.label}·对比(${modelMeta?.label || modelId})`;
      const position = { x: shot.position.x + 420 * (index + 1), y: shot.position.y + 40 * index };
      const added = await context.call({
        name: "addNode",
        args: { type: "remote-videoGenerationNode", position, label },
      }) as { node?: { id: string } };
      const targetId = added?.node?.id;
      if (!targetId) continue;
      createdIds.push(targetId);

      // 复制相同的参考图连线，确保多模型对比严格控制变量。
      const refConnections = shot.connectedSourceIds
        .filter(sourceId => availableRefNodeIds.value.has(sourceId))
        .map(sourceId => ({
          source: sourceId,
          sourceHandle: "image",
          target: targetId,
          targetHandle: "in",
        }));
      if (refConnections.length) {
        await context.call({ name: "connectNodes", args: { connections: refConnections } });
      }
      await context.call({
        name: "nodeTools",
        args: { nodeId: targetId, name: "node:setPrompt", args: { prompt: shot.prompt } },
      });
      await context.call({
        name: "nodeTools",
        args: { nodeId: targetId, name: "node:setConfig", args: { providerId, modelId } },
      }).catch(() => {});
    }

    if (createdIds.length) {
      await context.call({ name: "fitCanvas", args: { nodeIds: [shot.id, ...createdIds] } });
      await refreshWorkspace();
      compareShotId.value = "";
      ElMessage.success(`已为「${shot.label}」创建 ${createdIds.length} 个多模型对照节点，可按需触发生成对比`);
    }
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "创建多模型对照节点失败");
  } finally {
    creatingCompare.value = false;
  }
}

async function saveSingleShotDraft(shot: ShotListItem, silent = false) {
  const context = props.getCanvasContext();
  if (!context) return false;
  busyShotId.value = shot.id;
  try {
    await context.call({
      name: "nodeTools",
      args: { nodeId: shot.id, name: "node:setPrompt", args: { prompt: shotDraft.prompt } },
    });
    if (shotConfig.value && shotDraft.modelKey.includes("::")) {
      const [providerId, modelId] = shotDraft.modelKey.split("::");
      const durationNum = Number(shotDraft.duration);
      const args: Record<string, unknown> = { providerId, modelId };
      if (Number.isFinite(durationNum) && durationNum > 0) args.duration = durationNum;
      if (shotDraft.ratio) args.ratio = shotDraft.ratio;
      await context.call({
        name: "nodeTools",
        args: { nodeId: shot.id, name: "node:setConfig", args },
      });
    }
    await refreshWorkspace();
    if (!silent) ElMessage.success(`已保存「${shot.label}」的提示词与参数`);
    return true;
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "保存单镜参数失败");
    return false;
  } finally {
    if (busyShotId.value === shot.id) busyShotId.value = "";
  }
}

async function regenerateSingleShot(shot: ShotListItem) {
  const context = props.getCanvasContext();
  if (!context) return;
  try {
    await ElMessageBox.confirm(
      `即将仅重新生成「${shot.label}」（参考图 ${shot.connectedRefCount} 张${shot.duration ? `，时长 ${shot.duration}s` : ""}${shot.cost ? `，估价 ${shot.cost.formatted}` : ""}），不影响其他已完成镜头。此操作会消耗所选视频模型算力，确认继续吗？`,
      "确认单镜头重生成",
      { confirmButtonText: "开始重生成", cancelButtonText: "取消", type: "warning" },
    );
  } catch {
    return;
  }
  busyShotId.value = shot.id;
  try {
    await context.call({
      name: "nodeTools",
      args: { nodeId: shot.id, name: "node:generateVideo", args: {} },
    });
    await focusNode(shot.id);
    ElMessage.success(`已启动「${shot.label}」单镜头重生成`);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "启动单镜重生成失败，请先在该节点配置视频模型");
  } finally {
    if (busyShotId.value === shot.id) busyShotId.value = "";
  }
}

async function saveAndRegenerateShot(shot: ShotListItem) {
  const saved = await saveSingleShotDraft(shot, true);
  if (!saved) return;
  const refreshed = shotItems.value.find(item => item.id === shot.id) ?? shot;
  await regenerateSingleShot(refreshed);
}

async function runBatchPendingShots() {
  const context = props.getCanvasContext();
  const targets = eligibleBatchShots.value;
  if (!context || !targets.length) return;

  const listText = targets.map(item => `· ${item.label}${item.cost ? `（${item.cost.formatted}）` : ""}`).join("\n");
  try {
    await ElMessageBox.confirm(
      `共 ${targets.length} 个待完成镜头将被按序提交（已有成品视频的镜头已自动跳过）${batchCostSummary.value ? `，${batchCostSummary.value}` : ""}：\n${listText}\n\n确认消耗算力提交吗？`,
      "确认批量生成待完成镜头",
      { confirmButtonText: "确认提交", cancelButtonText: "取消", type: "warning" },
    );
  } catch {
    return;
  }

  batchGenerating.value = true;
  let started = 0;
  const failed: string[] = [];
  try {
    for (const shot of targets) {
      try {
        await context.call({
          name: "nodeTools",
          args: { nodeId: shot.id, name: "node:generateVideo", args: {} },
        });
        started++;
      } catch (cause) {
        failed.push(`${shot.label}（${cause instanceof Error ? cause.message : "提交失败"}）`);
      }
    }
    if (failed.length) {
      ElMessage.warning(`已启动 ${started} 镜，${failed.length} 镜未能提交：${failed.slice(0, 2).join("；")}`);
    } else {
      ElMessage.success(`已按序启动 ${started} 个待完成镜头的视频生成`);
    }
  } finally {
    batchGenerating.value = false;
  }
}

async function createVoiceoverNodes() {
  const context = props.getCanvasContext();
  if (!context) return;
  buildingVoiceNodes.value = true;
  try {
    let created = 0;
    const connections: { source: string; sourceHandle: string; target: string; targetHandle: string }[] = [];
    for (const shot of shotItems.value) {
      if (!shot.speakerInfo.hasDialogue || shot.audioNodeId) continue;
      const added = await context.call({
        name: "addNode",
        args: {
          type: "remote-audioGenerationNode",
          position: { x: shot.position.x, y: shot.position.y - 240 },
          label: `${shot.label}-配音`,
        },
      }) as { node?: { id: string } };
      const audioId = added?.node?.id;
      if (!audioId) continue;
      created++;
      await context.call({
        name: "nodeTools",
        args: { nodeId: audioId, name: "node:setPrompt", args: { prompt: shot.speakerInfo.speechText } },
      });
      if (shot.matchedVoiceRefId) {
        connections.push({
          source: shot.matchedVoiceRefId,
          sourceHandle: "audio",
          target: audioId,
          targetHandle: "in",
        });
      }
      connections.push({
        source: audioId,
        sourceHandle: "audio",
        target: shot.id,
        targetHandle: "in",
      });
    }

    for (let start = 0; start < connections.length; start += 50) {
      await context.call({ name: "connectNodes", args: { connections: connections.slice(start, start + 50) } });
    }
    await refreshWorkspace();
    ElMessage.success(created ? `已创建 ${created} 个逐镜配音节点并自动连线镜头与角色音色` : "所有带台词镜头均已存在配音节点");
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "创建逐镜配音节点失败");
  } finally {
    buildingVoiceNodes.value = false;
  }
}

async function generateSingleAudio(audioNodeId: string, shotLabel: string) {
  const context = props.getCanvasContext();
  if (!context) return;
  busyShotId.value = audioNodeId;
  try {
    await context.call({
      name: "nodeTools",
      args: { nodeId: audioNodeId, name: "node:generateAudio", args: {} },
    });
    ElMessage.success(`已启动「${shotLabel}」配音生成`);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "启动配音生成失败，请先在音频节点选择模型");
  } finally {
    if (busyShotId.value === audioNodeId) busyShotId.value = "";
  }
}

async function runBatchPendingAudio() {
  const context = props.getCanvasContext();
  const targets = pendingAudioNodes.value;
  if (!context || !targets.length) return;
  try {
    await ElMessageBox.confirm(
      `即将批量生成 ${targets.length} 个尚未出声的配音节点（已有音频的自动跳过），确认继续吗？`,
      "确认批量生成配音",
      { confirmButtonText: "开始配音", cancelButtonText: "取消", type: "warning" },
    );
  } catch {
    return;
  }
  batchGeneratingAudio.value = true;
  let started = 0;
  try {
    for (const shot of targets) {
      if (!shot.audioNodeId) continue;
      try {
        await context.call({
          name: "nodeTools",
          args: { nodeId: shot.audioNodeId, name: "node:generateAudio", args: {} },
        });
        started++;
      } catch {
        // 单条失败继续提交其余配音。
      }
    }
    ElMessage.success(`已启动 ${started}/${targets.length} 个配音节点生成`);
  } finally {
    batchGeneratingAudio.value = false;
  }
}

async function calibrateAndExportSrt() {
  if (!props.directory) return;
  calibratingSrt.value = true;
  try {
    const mediaPaths = [
      ...shotItems.value.map(item => item.videoFileUrl),
      ...shotItems.value.map(item => item.audioFileUrl),
    ].filter((path): path is string => !!path);
    if (mediaPaths.length) {
      const probed = await probeWorkspaceMediaPaths(props.directory, mediaPaths);
      probedMedia.value = { ...probedMedia.value, ...probed };
    }
    const timelineItems = shotItems.value.map(shot => {
      const videoDur = shot.videoFileUrl ? probedMedia.value[shot.videoFileUrl]?.duration : undefined;
      const audioDur = shot.audioFileUrl ? probedMedia.value[shot.audioFileUrl]?.duration : undefined;
      return {
        label: shot.label,
        durationSeconds: videoDur || audioDur || shot.duration || 5,
        dialogue: shot.dialogue,
      };
    });
    const srt = buildSyncedSrt(timelineItems, exportForm.keepSpeaker);
    if (!srt) {
      ElMessage.info("当前镜头均无台词，无需导出字幕");
      return;
    }
    const files = useWorkspaceFiles(props.directory);
    await files.mkdir("exports").catch(() => {});
    const targetPath = "exports/字幕校准稿.srt";
    await files.write(targetPath, srt);
    ElMessage.success(`已按实测时长校准并保存到 ${targetPath}`);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "字幕校准导出失败");
  } finally {
    calibratingSrt.value = false;
  }
}

async function runAssembleExport() {
  if (!props.directory) return;
  exportingVideo.value = true;
  exportPercent.value = 0;
  exportStage.value = "准备开始…";
  try {
    const result = await assembleFinalVideo({
      directory: props.directory,
      title: exportForm.title,
      clips: exportClips.value,
      resolution: exportForm.resolution,
      audioMode: exportForm.audioMode,
      keepSpeaker: exportForm.keepSpeaker,
      onProgress: (percent, stage) => {
        exportPercent.value = percent;
        exportStage.value = stage;
      },
    });
    lastExportResult.value = result;
    releasePreviewUrl?.();
    releasePreviewUrl = undefined;
    exportPreviewUrl.value = "";
    try {
      const acquired = useWorkspaceFiles(props.directory).acquireUrl(result.mp4Path);
      releasePreviewUrl = acquired.release;
      exportPreviewUrl.value = await acquired.url;
    } catch {
      // 预览地址获取失败不影响已落盘文件。
    }
    ElMessage.success(`成片已导出：${result.mp4Path}`);
  } catch (cause) {
    exportStage.value = cause instanceof Error ? cause.message : "成片导出失败";
    ElMessage.error(exportStage.value);
  } finally {
    exportingVideo.value = false;
  }
}

async function revealExportFile(path: string) {
  if (!props.directory) return;
  try {
    await useWorkspaceFiles(props.directory).reveal(path);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "无法在文件管理器中定位");
  }
}
</script>

<style scoped lang="scss">
.studioBody {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;

  .studioToolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--el-fill-color-light);

    .studioMeta {
      font-size: 12px;
      color: var(--el-text-color-secondary);
    }
  }

  .studioTabs {
    flex: 1;
    min-height: 0;
  }

  .studioSection {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 18px;

    .sectionHead {
      display: flex;
      flex-direction: column;
      gap: 2px;

      h4 {
        margin: 0;
        font-size: 14px;
        font-weight: 600;
        color: var(--el-text-color-primary);
      }

      .sectionSub {
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }
  }

  .optionGrid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;

    .optionField {
      display: flex;
      flex-direction: column;
      gap: 4px;

      label {
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }

      .inlinePair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
    }
  }

  .actionRow {
    display: flex;
    align-items: center;
    gap: 8px;

    &.wrapActions {
      flex-wrap: wrap;
    }

    .actionHint {
      font-size: 12px;
      color: var(--el-text-color-secondary);
    }
  }

  .storyboardPicker {
    display: flex;
    gap: 8px;

    > :first-child {
      flex: 1;
    }
  }

  .storyboardSummary {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .shotPreviewList {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 220px;
      overflow: auto;
      padding-right: 4px;

      .shotPreviewItem {
        padding: 8px 10px;
        border: 1px solid var(--el-border-color-lighter);
        border-radius: 8px;
        background: var(--el-bg-color-page);

        .shotPreviewHead {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          margin-bottom: 4px;

          strong {
            color: var(--el-text-color-primary);
          }

          span {
            color: var(--el-text-color-secondary);
            margin-right: auto;
          }
        }

        p {
          margin: 0;
          font-size: 12px;
          line-height: 1.5;
          color: var(--el-text-color-regular);
        }
      }
    }
  }

  .assetCardList,
  .shotCardList {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .assetCard,
  .shotCard {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 10px;
    background: var(--el-bg-color-page);
  }

  .assetCard {
    .assetCardHead {
      display: flex;
      align-items: center;
      gap: 6px;

      .kindSelect {
        width: 78px;
        flex: none;
      }
    }

    .refBindingRow {
      display: flex;
      align-items: center;
      gap: 6px;

      > :first-child {
        flex: 1;
      }
    }
  }

  .shotCard {
    .shotCardHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;

      .shotTitle {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;

        strong {
          font-size: 13px;
          color: var(--el-text-color-primary);
        }
      }

      .shotHeadActions {
        display: flex;
        align-items: center;
        gap: 2px;
      }
    }

    .shotMetaLine {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 12px;
      font-size: 12px;
      color: var(--el-text-color-secondary);
    }

    .shotPromptPreview {
      margin: 0;
      font-size: 12px;
      line-height: 1.55;
      color: var(--el-text-color-regular);
      white-space: pre-wrap;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .issueList {
      margin: 0;
      padding: 6px 8px;
      list-style: none;
      border-radius: 6px;
      background: var(--el-color-warning-light-9);
      color: var(--el-color-warning-dark-2);
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;

      li {
        display: flex;
        align-items: center;
        gap: 5px;
      }
    }

    .shotCardActions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .shotEditorBox {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px dashed var(--el-border-color);

      .editorRow {
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }

      .compareHead {
        display: flex;
        flex-direction: column;
        gap: 2px;

        strong {
          font-size: 12px;
          color: var(--el-text-color-primary);
        }

        span {
          font-size: 12px;
          color: var(--el-text-color-secondary);
        }
      }

      .compareModelList {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 180px;
        overflow: auto;

        .compareModelRow {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          padding: 4px 6px;
          border-radius: 6px;
          background: var(--el-fill-color-lighter);

          .compareModelName {
            flex: 1;
            min-width: 0;
            color: var(--el-text-color-primary);

            small {
              color: var(--el-text-color-secondary);
            }
          }

          .compareModelPrice {
            display: flex;
            align-items: center;
            gap: 6px;

            .priceInput {
              width: 78px;
            }

            small {
              min-width: 58px;
              text-align: right;
              color: var(--el-text-color-secondary);
            }
          }
        }
      }
    }
  }

  .exportSummaryBar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--el-fill-color-light);
    font-size: 12px;
    color: var(--el-text-color-regular);
  }

  .exportProgressBox {
    display: flex;
    flex-direction: column;
    gap: 4px;

    small {
      font-size: 12px;
      color: var(--el-text-color-secondary);
    }
  }

  .exportResultCard {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--el-color-success-light-5);
    border-radius: 10px;
    background: var(--el-color-success-light-9);

    .resultHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;

      strong {
        font-size: 13px;
        color: var(--el-text-color-primary);
      }
    }

    .resultFileList {
      margin: 0;
      padding-left: 18px;
      font-size: 12px;
      line-height: 1.7;
      color: var(--el-text-color-regular);
    }

    .exportPlayerWrap {
      border-radius: 8px;
      overflow: hidden;
      background: #000;
      max-height: 260px;
    }
  }
}
</style>
