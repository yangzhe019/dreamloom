import { computed, onMounted, onScopeDispose, reactive, ref, shallowReactive, shallowRef, type Ref } from "vue";
import { ElMessage } from "element-plus";
import {
  findNodeModel,
  getNodeModelIdentity,
  getNodeModelKey,
  useNodeAi,
  type NodeAiModel,
  type NodeMediaModel,
  type NodeVideoRequest,
} from "@toonflow/nodes-scaffold/nodeAi";
import type useWorkspaceFiles from "@/lib/workspaceFiles";
import { adoptedLinkSource, type ShotLink } from "./storyContinuity";
import {
  type QueuedShotIntent,
  type ShotVideoSpec,
  type ShotVersionReview,
  hasShotContent,
  adoptedVideoVersion,
  voiceLines,
  voiceMixKey,
  type VoiceLine,
  type ShotVideoVersion,
  type StoryAsset,
  type StoryProductionConfig,
  type StoryShot,
} from "./localStory";
import {
  buildShotVideoPrompt,
  planVideoSpec,
  resolveVisualBible,
  type ShotQuality,
  getShotReferences,
  mimeTypeForPath,
  selectVideoMode,
  type ActiveShotStatus,
  isLikelyVisionModel,
} from "./storyProduction";
import {
  REVIEW_KEYFRAME_FRACTIONS,
  analyzeKeyframesInBrowser,
  buildLocalShotReview,
  buildVisionReviewPrompts,
  composeContactSheetBlob,
  extractReviewKeyframes,
  extractTailFrameForSeam,
  mergeVisionReviewResult,
} from "./storyReview";
import {
  buildAssetSheetPrompt,
  buildStoryWriterPrompts,
  parseStoryExpandPlan,
  planAssetGenerationOrder,
  type KickoffSpec,
  type StoryExpandPlan,
} from "./storyWriter";
import {
  ENDING_TRACKS,
  buildNaturalEditPrompts,
  buildOpeningAlternativesPrompts,
  buildSingleEndingPrompt,
  parseNaturalEditPlan,
  parseOpeningAlternatives,
  parseSingleEndingAlternative,
  type EndingAlternative,
  type EditTarget,
  type NaturalEditPlan,
  type OpeningAlternative,
} from "./storyDirector";
import { composeVoiceTrack, probeWorkspaceMediaPaths } from "./dramaExport";
import {
  buildCoverContactSheet,
  buildLocalCoverBundle,
  buildVisionCoverPrompts,
  extractCoverCandidates,
  parseVisionCoverBundle,
  type SmartCoverStudioBundle,
} from "./storyCoverStudio";

type ApprovedShot = {
  quality: ShotQuality;
  forceIncludeAdopted: boolean;
  modelKey: string;
  signature: string;
  link?: ShotLink;
  seam?: { path: string; versionId: string; sourceSignature?: string };
};

export type ShotRuntimeInfo = {
  status: ActiveShotStatus;
  message?: string;
  startedAt?: number;
  lastHeartbeatAt?: number;
  cloudTaskId?: string;
  cloudStatus?: string;
  modelLabel?: string;
  error?: string;
};

export type AssetRuntimeInfo = {
  status: "idle" | "waiting_parent" | "generating" | "done" | "failed";
  message?: string;
  error?: string;
};

export function useStoryProduction(options: {
  directory: string;
  files: ReturnType<typeof useWorkspaceFiles>;
  shots: Ref<StoryShot[]>;
  assets: Ref<StoryAsset[]>;
  production: Ref<StoryProductionConfig>;
  persistedQueueItems?: Ref<QueuedShotIntent[]>;
  setPersistedQueueItems?: (items: readonly QueuedShotIntent[]) => void;
  patchShotSystem: (shotId: string, updater: (shot: StoryShot) => StoryShot) => void;
  patchProduction: (patch: Partial<StoryProductionConfig>) => void;
  flushSave: () => Promise<void>;
}) {
  const { directory, files, shots, assets, production, persistedQueueItems, setPersistedQueueItems, patchShotSystem, patchProduction, flushSave } = options;

  const videoModels = shallowRef<NodeMediaModel[]>([]);
  const imageModels = shallowRef<NodeMediaModel[]>([]);
  const audioModels = shallowRef<NodeMediaModel[]>([]);
  const languageModels = shallowRef<NodeAiModel[]>([]);
  const modelsLoaded = ref(false);
  const modelsLoading = ref(false);
  const paused = ref(false);
  const runtime = reactive<Record<string, ShotRuntimeInfo>>({});
  const assetRuntime = reactive<Record<string, AssetRuntimeInfo>>({});
  const batchAssetRunning = ref(false);
  const controllers = new Map<string, AbortController>();
  const runningSet = new Set<string>();
  // 一份已确认的请求对应一个排队位置，包括等待前段、暂停和限流延时。
  const queuedRequests = shallowReactive(new Map<string, ApprovedShot>());
  const rateLimitRetries = new Map<string, number>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let dynamicConcurrencyCap = 6;
  let disposed = false;

  const ai = useNodeAi({
    onModelsChanged: () => {
      if (!disposed) void loadModels();
    },
  });

  const selectedVideoModel = computed<NodeMediaModel | undefined>(() => {
    if (production.value.modelKey) return findNodeModel(videoModels.value, production.value.modelKey);
    return videoModels.value[0];
  });

  function preferredMediaModel(models: NodeMediaModel[]) {
    return models.find(model => model.providerId === selectedVideoModel.value?.providerId) ?? models[0];
  }
  const selectedImageModel = computed(() => preferredMediaModel(imageModels.value));
  const selectedAudioModel = computed(() => preferredMediaModel(audioModels.value));

  const runningCount = computed(() =>
    Object.values(runtime).filter(item =>
      item.status === "submitting" || item.status === "running" || item.status === "recovering",
    ).length,
  );
  const queuedCount = computed(() => queuedRequests.size);

  /** 上次关闭客户端前尚未提交的排队清单（完整保留画质与重拍意图；排除在途、待核对或已入队镜头，且非重拍任务遇到已出片时自动跳过避免重复消费）。 */
  const recoverableQueueItems = computed<QueuedShotIntent[]>(() => {
    const saved = persistedQueueItems?.value ?? [];
    if (!saved.length) return [];
    const byId = new Map(shots.value.map(s => [s.id, s]));
    return saved.filter(item => {
      const shot = byId.get(item.shotId);
      if (!shot || shot.pendingTaskId) return false;
      if (runningSet.has(item.shotId) || queuedRequests.has(item.shotId) || isShotBusy(item.shotId)) return false;
      if (!item.forceIncludeAdopted && shot.versions?.length) return false;
      return true;
    });
  });

  function upsertPersistedQueue(items: Iterable<QueuedShotIntent>) {
    if (disposed || !setPersistedQueueItems) return;
    const byId = new Map((persistedQueueItems?.value ?? []).map(item => [item.shotId, item]));
    for (const item of items) byId.set(item.shotId, item);
    setPersistedQueueItems([...byId.values()]);
  }

  function removeFromPersistedQueue(shotId: string) {
    if (disposed || !setPersistedQueueItems) return;
    const current = persistedQueueItems?.value ?? [];
    if (!current.some(item => item.shotId === shotId)) return;
    setPersistedQueueItems(current.filter(item => item.shotId !== shotId));
  }

  function clearRecoverableQueue() {
    setPersistedQueueItems?.(
      [...queuedRequests.entries()].map(([shotId, approved]) => ({
        shotId,
        quality: approved.quality,
        forceIncludeAdopted: approved.forceIncludeAdopted,
        modelKey: approved.modelKey,
      })),
    );
  }

  const runtimeStatusMap = computed<Record<string, ActiveShotStatus | undefined>>(() => {
    const map: Record<string, ActiveShotStatus | undefined> = {};
    for (const [id, info] of Object.entries(runtime)) map[id] = info.status;
    return map;
  });

  async function loadModels() {
    if (modelsLoading.value || disposed) return;
    modelsLoading.value = true;
    try {
      const [allMedia, allLang] = await Promise.all([
        ai.getMediaModels().catch(() => [] as NodeMediaModel[]),
        ai.getModels().catch(() => [] as NodeAiModel[]),
      ]);
      if (disposed) return;
      videoModels.value = allMedia.filter(item => item.type === "video");
      imageModels.value = allMedia.filter(item => item.type === "image");
      audioModels.value = allMedia.filter(item => item.type === "audio");
      languageModels.value = allLang;
      modelsLoaded.value = true;
      if (!production.value.modelKey && videoModels.value[0]) {
        patchProduction({ modelKey: getNodeModelKey(videoModels.value[0]) });
      }
    } catch {
      modelsLoaded.value = true;
    } finally {
      modelsLoading.value = false;
    }
  }

  function refreshFromEvent(event?: Event) {
    if (event?.type === "toonflow:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
    void loadModels();
  }

  onMounted(() => {
    window.addEventListener("toonflow:plugin-installed", refreshFromEvent);
    window.addEventListener("toonflow:provider-config-changed", refreshFromEvent);
    void loadModels();
  });

  onScopeDispose(() => {
    disposed = true;
    window.removeEventListener("toonflow:plugin-installed", refreshFromEvent);
    window.removeEventListener("toonflow:provider-config-changed", refreshFromEvent);
    queuedRequests.clear();
    for (const timer of retryTimers.values()) clearTimeout(timer);
    retryTimers.clear();
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
  });

  function setShotRuntime(shotId: string, info: ShotRuntimeInfo) {
    runtime[shotId] = info;
  }

  function isShotBusy(shotId: string): boolean {
    const status = runtime[shotId]?.status;
    return status === "queued" || status === "submitting" || status === "running" || status === "recovering";
  }

  function buildRequestForShot(shot: StoryShot, model: NodeMediaModel, quality: ShotQuality): { request: NodeVideoRequest; spec: ShotVideoSpec } {
    const config = production.value;
    const refs = getShotReferences(shot, assets.value);
    const readyImages = refs.filter(item => !!item.image);
    const hasStartFrame = !!shot.startFrame;
    const hasEndFrame = !!shot.endFrame;
    const modeCheck = selectVideoMode(model, {
      images: hasStartFrame || hasEndFrame ? 0 : readyImages.length,
      hasStartFrame,
      hasEndFrame,
    });
    if (modeCheck.error) throw new Error(modeCheck.error);

    const { spec, supported } = planVideoSpec(shot, model, config, quality);
    if (!supported) throw new Error("当前时长与画幅不兼容，请重新确认拍摄规格。");

    const images = modeCheck.useStartEnd
      ? undefined
      : shot.startFrame ? [{ path: shot.startFrame, mimeType: mimeTypeForPath(shot.startFrame) }]
      : readyImages.map(item => ({ path: item.image!, mimeType: mimeTypeForPath(item.image!) }));

    let firstFrame: { path: string; mimeType: string } | undefined;
    let lastFrame: { path: string; mimeType: string } | undefined;
    if (modeCheck.useStartEnd) {
      if (shot.startFrame) firstFrame = { path: shot.startFrame, mimeType: mimeTypeForPath(shot.startFrame) };
      else if (!shot.endFrame && readyImages[0]?.image) firstFrame = { path: readyImages[0].image, mimeType: mimeTypeForPath(readyImages[0].image) };
      if (shot.endFrame) lastFrame = { path: shot.endFrame, mimeType: mimeTypeForPath(shot.endFrame) };
    }

    const prompt = buildShotVideoPrompt(shot, assets.value, { ...config, generateAudio: spec.generateAudio }, shots.value);
    if (!hasShotContent(shot)) throw new Error("请先填写画面描述再生成视频");

    const referenceOrder: NonNullable<NodeVideoRequest["referenceOrder"]> = modeCheck.useStartEnd
      ? [
          ...(firstFrame ? [{ type: "firstFrame" as const }] : []),
          ...(lastFrame ? [{ type: "lastFrame" as const }] : []),
        ]
      : (images ?? []).map((_img, index) => ({ type: "image" as const, index }));

    return {
      spec,
      request: {
        ...getNodeModelIdentity(model),
        directory,
        outputDirectory: `assets/shots/${shot.id}`,
        prompt,
        mode: modeCheck.mode,
        ...spec,
        images: images?.length ? images : undefined,
        firstFrame,
        lastFrame,
        referenceOrder: referenceOrder.length ? referenceOrder : undefined,
      },
    };
  }

  function requestSignature(shot: StoryShot, model: NodeMediaModel, quality: ShotQuality) {
    return JSON.stringify([shot.scene, shot.adoptedVersionId, shot.versions?.map(v => v.id) ?? [], buildRequestForShot(shot, model, quality).request]);
  }

  async function measureMedia(path: string) {
    const probes = await probeWorkspaceMediaPaths(directory, [path]).catch(() => undefined);
    const info = probes?.[path];
    const duration = info?.duration;
    const durationSeconds = duration && Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) / 1000 : undefined;
    return { durationSeconds, width: info?.width, height: info?.height, hasAudio: info?.hasAudio };
  }

  function ownsTask(shotId: string, taskId: string) {
    return !disposed && shots.value.some(shot => shot.id === shotId && shot.pendingTaskId === taskId);
  }

  function clearTask(shotId: string, taskId: string) {
    if (!ownsTask(shotId, taskId)) return;
    patchShotSystem(shotId, shot => ({
      ...shot, pendingTaskId: undefined, pendingTaskModel: undefined, pendingTaskStartedAt: undefined, pendingSpec: undefined,
    }));
  }

  async function recordShotVersion(shotId: string, taskId: string, version: ShotVideoVersion) {
    if (!ownsTask(shotId, taskId)) return;
    const measured = await measureMedia(version.path);
    if (!ownsTask(shotId, taskId)) return;
    patchShotSystem(shotId, shot => {
      const existing = shot.versions ?? [];
      return {
        ...shot,
        // 保留原采纳版本。云端新结果先供创作者查看，明确选用后再进入成片。
        versions: [...existing, { ...version, ...measured, requested: shot.pendingSpec }],
        pendingSpec: undefined,
        pendingTaskId: undefined,
        pendingTaskModel: undefined,
        pendingTaskStartedAt: undefined,
      };
    });
    try {
      await flushSave();
      if (!disposed) {
        setShotRuntime(shotId, { status: "succeeded", message: "视频已保存" });
        void reviewShotLocal(shotId, version.id).catch(() => {});
        return { ...version, ...measured };
      }
    } catch {
      setShotRuntime(shotId, { status: "failed", error: "视频已返回，草稿保存失败，请重试保存，无需重新生成。" });
    }
  }

  function releaseWaiting(shotId: string) {
    const timer = retryTimers.get(shotId);
    if (timer !== undefined) clearTimeout(timer);
    retryTimers.delete(shotId);
    rateLimitRetries.delete(shotId);
    if (queuedRequests.delete(shotId)) {
      setShotRuntime(shotId, { status: "idle" });
      removeFromPersistedQueue(shotId);
    }
  }

  function releaseFollowups(fromId: string) {
    let released = 0;
    // 按故事顺序入队。仅释放依赖这次拍摄的片段，独立场景不受影响。
    for (const [id, queued] of queuedRequests) {
      if (queued.link?.fromId !== fromId) continue;
      releaseWaiting(id);
      released++;
      fromId = id;
    }
    if (released && !disposed) ElMessage.info(`已停止后续 ${released} 段连拍，这些片段尚未提交。`);
  }

  function checkLink(shotId: string, approved: ApprovedShot, versionId: string, sourceSignature?: string) {
    const index = shots.value.findIndex(item => item.id === shotId);
    const prev = shots.value[index - 1];
    const model = selectedVideoModel.value;
    const link = approved.link;
    if (!model?.mode?.includes("endFrameOptional") || !link || !prev || prev.id !== link.fromId) {
      throw new Error("前一段、顺序或模型已变化，请重新确认拍摄。");
    }
    if (link.adoptedVersionId) {
      if (link.adoptedVersionId !== versionId || adoptedLinkSource(prev)?.id !== versionId) {
        throw new Error("上一段选用的画面已变化，请重新确认拍摄。");
      }
      return;
    }
    // 首次连拍只允许上一段增加本次成功返回的那个版本。
    if (prev.versions?.length !== 1 || prev.versions[0]?.id !== versionId ||
        requestSignature({ ...prev, versions: undefined, adoptedVersionId: undefined }, model, approved.quality) !== sourceSignature) {
      throw new Error("前一段已变化，请重新确认拍摄。");
    }
  }

  async function advanceChainedFollowup(fromId: string, version: ShotVideoVersion, sourceSignature?: string) {
    const entry = [...queuedRequests].find(([, queued]) => queued.link?.fromId === fromId);
    if (!entry || disposed) return;
    const [nextId, approved] = entry;
    const stillWaiting = () => !disposed && queuedRequests.get(nextId) === approved;
    const checkNext = () => {
      checkLink(nextId, approved, version.id, sourceSignature);
      const next = shots.value.find(item => item.id === nextId);
      const model = selectedVideoModel.value;
      if (!next || !model || next.pendingTaskId || next.startFrame ||
          requestSignature(next, model, approved.quality) !== approved.signature) {
        throw new Error("下一段内容已变化，请重新确认拍摄。");
      }
    };
    try {
      checkNext();
      setShotRuntime(nextId, { status: "queued", message: "正在提取上一段的结尾画面…" });
      await files.mkdir(`assets/shots/${nextId}`).catch(() => {});
      if (!stillWaiting()) return;
      const path = await extractTailFrameForSeam({
        directory,
        videoPath: version.path,
        outputPath: `assets/shots/${nextId}/seam${version.id}.png`,
        durationSeconds: version.durationSeconds,
      });
      if (!stillWaiting()) return;
      checkNext();
      // 尾帧只用于这一份已确认的请求，之后单独重拍仍保留原有素材和手选首帧。
      queuedRequests.set(nextId, { ...approved, seam: { path, versionId: version.id, sourceSignature } });
      setShotRuntime(nextId, { status: "queued", message: "衔接画面已就绪，等待拍摄…" });
    } catch (error) {
      if (!stillWaiting()) return;
      releaseWaiting(nextId);
      releaseFollowups(nextId);
      const reason = error instanceof Error && error.message.includes("重新确认") ? error.message : "无法提取上一段的结尾画面，可单独拍摄这一段。";
      setShotRuntime(nextId, { status: "failed", error: `${reason} 本段未提交。` });
    }
  }

  function formatCloudProgress(providerData: unknown, fallbackMessage: string) {
    const data = providerData && typeof providerData === "object" ? (providerData as Record<string, unknown>) : undefined;
    const cloudTaskId = typeof data?.taskId === "string" && data.taskId ? data.taskId : undefined;
    const cloudStatus = typeof data?.cloudStatus === "string" && data.cloudStatus ? data.cloudStatus : undefined;
    const modelLabel = typeof data?.model === "string" && data.model ? data.model : undefined;
    let message = fallbackMessage;
    if (cloudStatus === "queued" || cloudStatus === "pending") message = "云端已受理，排队等待渲染…";
    else if (cloudStatus === "processing" || cloudStatus === "running") message = "云端正在渲染画面…";
    else if (cloudStatus === "downloading") message = "云端渲染完成，正在下载成片…";
    else if (cloudTaskId) message = "云端正在渲染画面…";
    return { cloudTaskId, cloudStatus, modelLabel, message };
  }

  async function executeShot(shotId: string) {
    const shot = shots.value.find(item => item.id === shotId);
    const model = selectedVideoModel.value;
    const approved = queuedRequests.get(shotId);
    queuedRequests.delete(shotId);
    removeFromPersistedQueue(shotId);
    if (!shot || !model || shot.pendingTaskId || !approved) {
      runningSet.delete(shotId);
      rateLimitRetries.delete(shotId);
      releaseFollowups(shotId);
      const error = !model ? "未配置视频模型" : shot?.pendingTaskId ? "存在未核对的在途任务，请先复查原任务" : "镜头已变化，请重新确认。";
      setShotRuntime(shotId, { status: "failed", error });
      return;
    }

    const controller = new AbortController();
    controllers.set(shotId, controller);
    const taskId = crypto.randomUUID();
    const startedAt = Date.now();
    const modelLabel = `${model.providerLabel ? `${model.providerLabel} · ` : ""}${model.label}`;

    let submitted = false;
    let terminal = false;
    let cloudAccepted = false;
    setShotRuntime(shotId, { status: "submitting", startedAt, message: "正在保存任务…" });

    try {
      const input = approved.seam ? { ...shot, startFrame: approved.seam.path } : shot;
      const { request, spec } = buildRequestForShot(input, model, approved.quality);
      const checkApproved = () => {
        controller.signal.throwIfAborted();
        if (approved.link) {
          if (!approved.seam) throw new Error("前一段尚未准备好，请重新确认。");
          checkLink(shotId, approved, approved.seam.versionId, approved.seam.sourceSignature);
        }
        const latest = shots.value.find(item => item.id === shotId);
        const latestModel = selectedVideoModel.value;
        if (!latest || !latestModel || requestSignature(latest, latestModel, approved.quality) !== approved.signature) {
          throw new Error("排队期间镜头内容、模型或版本已变化，请重新确认后再生成。");
        }
      };
      checkApproved();
      await files.mkdir("assets").catch(() => {});
      await files.mkdir("assets/shots").catch(() => {});
      await files.mkdir(`assets/shots/${shot.id}`).catch(() => {});
      checkApproved();
      patchShotSystem(shotId, current => ({
        ...current, pendingTaskId: taskId, pendingTaskModel: modelLabel, pendingTaskStartedAt: startedAt, pendingSpec: spec,
      }));
      await flushSave();
      checkApproved();
      if (!ownsTask(shotId, taskId)) return;
      submitted = true;
      setShotRuntime(shotId, { status: "submitting", startedAt, message: "正在提交视频生成任务…" });
      const results = await ai.generateVideo(request, controller.signal, {
        taskId,
        onStatus(status) {
          if (!ownsTask(shotId, taskId)) return;
          terminal = status.state === "failed" || status.state === "cancelled";
          const cloud = formatCloudProgress(status.providerData, "正在云端渲染视频…");
          if (cloud.cloudTaskId) cloudAccepted = true;
          if (status.state === "running") {
            setShotRuntime(shotId, {
              status: "running",
              startedAt: status.elapsed ? Date.now() - status.elapsed : startedAt,
              lastHeartbeatAt: Date.now(),
              cloudTaskId: cloud.cloudTaskId,
              cloudStatus: cloud.cloudStatus,
              modelLabel: cloud.modelLabel || modelLabel,
              message: cloud.message,
            });
          }
        },
      });
      if (!ownsTask(shotId, taskId)) return;
      const video = results.find(item => item.mediaType === "video");
      if (!video?.path) throw new Error("模型未返回视频文件");
      setShotRuntime(shotId, { status: "running", startedAt, message: "视频已返回，正在保存版本…" });
      rateLimitRetries.delete(shotId);
      const saved = await recordShotVersion(shotId, taskId, {
        id: crypto.randomUUID(), path: video.path, mimeType: video.mimeType || "video/mp4",
        createdAt: new Date().toISOString(), source: "generated", modelLabel, prompt: request.prompt,
        seamFromVersionId: approved.seam?.versionId,
      });
      if (saved && !controller.signal.aborted) await advanceChainedFollowup(shotId, saved, approved.signature);
    } catch (error) {
      if (submitted && !ownsTask(shotId, taskId)) return;
      const rejected = !!(error as { mediaTaskRejected?: boolean } | null)?.mediaTaskRejected;
      const uncertain = submitted && !rejected && !terminal;
      if (!uncertain) clearTask(shotId, taskId);
      if (disposed) return;
      const detail = error instanceof Error ? error.message : "生成失败";
      const isQuotaError = /insufficient_quota|quota exceeded|已达额度|额度上限|额度已用尽|余额不足/i.test(detail);
      // 本地任务受理后，供应商仍可能在创建云端任务时拒绝。只有明确未创建，才允许重新提交。
      const providerRejected = terminal && /提交视频任务失败（HTTP\s*429）[\s\S]*本次未创建云端任务/.test(detail);
      const isConcurrencyLimit = submitted && (rejected || providerRejected) && !cloudAccepted && !controller.signal.aborted && !isQuotaError
        && /(HTTP\s*429|并发|concurrency|rate.?limit|too many requests|请求过于频繁)/i.test(detail);

      // 明确被云端并发上限拒绝（未创建云端任务）：自动降为单并发排队，等待在途任务结束后顺延重试，避免新手手动重拍
      if (isConcurrencyLimit) {
        dynamicConcurrencyCap = 1;
        if ((production.value.concurrency || 1) > 1) patchProduction({ concurrency: 1 });
        const retries = rateLimitRetries.get(shotId) ?? 0;
        if (retries < 4) {
          rateLimitRetries.set(shotId, retries + 1);
          queuedRequests.set(shotId, approved);
          upsertPersistedQueue([{
            shotId,
            quality: approved.quality,
            forceIncludeAdopted: approved.forceIncludeAdopted,
            modelKey: approved.modelKey,
          }]);
          setShotRuntime(shotId, {
            status: "queued",
            message: "云端并发受限，已自动转为逐段排队（等待前一段完成后继续）…",
          });
          const delayMs = 5000 + retries * 3000;
          const timer = setTimeout(() => {
            if (disposed || retryTimers.get(shotId) !== timer || queuedRequests.get(shotId) !== approved) return;
            retryTimers.delete(shotId);
            pumpQueue();
          }, delayMs);
          retryTimers.set(shotId, timer);
          return;
        }
      }

      const friendlyError = isQuotaError
        ? "视频模型额度已用尽。已保留拍好的画面，请到服务商控制台查看额度，或在「设置 → 媒体模型」更换 Key。"
        : isConcurrencyLimit
          ? "视频服务并发繁忙，多次排队仍受限（本次未创建云端任务）。请等待当前在途镜头完成后再确认补拍。"
          : detail;
      setShotRuntime(shotId, controller.signal.aborted && !uncertain ? { status: "idle" } : {
        status: "failed",
        error: uncertain ? "结果尚未确认，已保留任务号，请先复查原任务。" : friendlyError,
      });
    } finally {
      controllers.delete(shotId);
      runningSet.delete(shotId);
      if (!disposed && !queuedRequests.has(shotId)) {
        rateLimitRetries.delete(shotId);
        if (isShotBusy(shotId)) setShotRuntime(shotId, { status: "idle" });
        if (runtime[shotId]?.status !== "succeeded") releaseFollowups(shotId);
      }
      pumpQueue();
    }
  }

  function pumpQueue() {
    if (paused.value || disposed) return;
    const limit = Math.max(1, Math.min(dynamicConcurrencyCap, 6, production.value.concurrency || 1));
    for (const [id, approved] of queuedRequests) {
      if (runningSet.size >= limit) break;
      if (runningSet.has(id) || retryTimers.has(id) || (approved.link && !approved.seam)) continue;
      runningSet.add(id);
      void executeShot(id);
    }
  }

  function enqueueShots(shotIds: readonly string[], forceIncludeAdopted: boolean, quality: ShotQuality, links?: ReadonlyMap<string, ShotLink>): number {
    const model = selectedVideoModel.value;
    if (!model || disposed) return 0;
    const batch = new Map<string, ApprovedShot>();
    const adoptedSources = new Map<string, ShotVideoVersion>();
    for (const [index, shot] of shots.value.entries()) {
      const id = shot.id;
      if (!shotIds.includes(id) || isShotBusy(id) || runningSet.has(id) || shot.pendingTaskId || (!forceIncludeAdopted && shot.versions?.length)) continue;
      const link = links?.get(id);
      try {
        if (link?.adoptedVersionId) {
          const prev = shots.value[index - 1];
          const version = prev && adoptedLinkSource(prev);
          if (!prev || prev.id !== link.fromId || version?.id !== link.adoptedVersionId || isShotBusy(prev.id)) {
            throw new Error("上一段选用的画面已变化，请重新确认。");
          }
          adoptedSources.set(prev.id, version);
        } else if (link && !batch.has(link.fromId)) {
          throw new Error("前一段的拍摄状态已变化，请重新确认。");
        }
        batch.set(id, {
          signature: requestSignature(shot, model, quality),
          quality,
          forceIncludeAdopted,
          modelKey: getNodeModelKey(model),
          link,
        });
      } catch (error) {
        setShotRuntime(id, { status: "failed", error: error instanceof Error ? error.message : "请重新检查镜头" });
        return 0;
      }
    }
    for (const [id, approved] of batch) {
      queuedRequests.set(id, approved);
      setShotRuntime(id, { status: "queued", message: approved.link ? "等待上一段完成后衔接…" : "等待拍摄…" });
    }
    if (batch.size) {
      upsertPersistedQueue(
        [...batch.entries()].map(([shotId, approved]) => ({
          shotId,
          quality: approved.quality,
          forceIncludeAdopted: approved.forceIncludeAdopted,
          modelKey: approved.modelKey,
        })),
      );
      void flushSave().catch(() => {});
    }
    for (const [id, version] of adoptedSources) {
      void advanceChainedFollowup(id, version).finally(pumpQueue);
    }
    pumpQueue();
    return batch.size;
  }

  async function recoverShot(shotId: string) {
    const shot = shots.value.find(item => item.id === shotId);
    if (!shot?.pendingTaskId || isShotBusy(shotId)) return;
    const taskId = shot.pendingTaskId;
    const controller = new AbortController();
    controllers.set(shotId, controller);
    setShotRuntime(shotId, { status: "recovering", startedAt: shot.pendingTaskStartedAt ?? Date.now(), message: "正在复查原任务结果…" });

    let terminal = false;
    let sawUnresumable = false;
    try {
      const results = await ai.resumeMedia(directory, taskId, controller.signal, {
        onStatus(status) {
          if (!ownsTask(shotId, taskId)) return;
          terminal = status.state === "failed" || status.state === "cancelled";
          if (status.state === "interrupted" && status.resumable === false) sawUnresumable = true;
          if (status.state === "running") {
            const cloud = formatCloudProgress(status.providerData, "云端仍在渲染原任务…");
            setShotRuntime(shotId, {
              status: "recovering",
              startedAt: status.elapsed ? Date.now() - status.elapsed : (shot.pendingTaskStartedAt ?? Date.now()),
              lastHeartbeatAt: Date.now(),
              cloudTaskId: cloud.cloudTaskId,
              cloudStatus: cloud.cloudStatus,
              modelLabel: cloud.modelLabel || shot.pendingTaskModel,
              message: cloud.message,
            });
          }
        },
      });
      if (!ownsTask(shotId, taskId)) return;
      const video = results.find(item => item.mediaType === "video");
      if (!video?.path) throw new Error("原任务未返回视频结果");
      await recordShotVersion(shotId, taskId, {
        id: crypto.randomUUID(), path: video.path, mimeType: video.mimeType || "video/mp4",
        createdAt: new Date().toISOString(), source: "generated", modelLabel: shot.pendingTaskModel,
      });
      if (!disposed && runtime[shotId]?.status === "succeeded") ElMessage.success("已找回并保存原任务视频");
    } catch (error) {
      if (!ownsTask(shotId, taskId)) return;
      const detail = error instanceof Error ? error.message : "复查未成功";
      // 若旧任务在提交阶段就被上游 HTTP 4xx（如并发上限 429 / 额度不足 / 参数拒收）明确拒收且无云端单号，安全释放待复查标记
      const definitePreSubmitReject = sawUnresumable
        && /(提交视频任务失败（HTTP\s*4\d\d）|并发|concurrency|insufficient_quota|已达额度|余额不足|HTTP\s*429)/i.test(detail);
      if (terminal || definitePreSubmitReject) clearTask(shotId, taskId);
      const isQuota = /insufficient_quota|已达额度|余额不足/i.test(detail);
      const isConcurrency = /(HTTP\s*429|并发|concurrency)/i.test(detail) && !isQuota;
      const message = definitePreSubmitReject
        ? (isConcurrency
            ? "核查确认：该段上次因服务并发繁忙未成功提交，已为你解除锁定，确认后可直接补拍。"
            : isQuota
              ? "核查确认：该段上次因接口额度已满未成功提交，已解除锁定。请到模型服务商控制台查看额度后再补拍。"
              : `核查确认：上次提交未成功（${detail}），已解除锁定，可重新补拍。`)
        : terminal
          ? detail
          : "原任务仍待核对，已保留任务号。" + (controller.signal.aborted ? "" : detail);
      setShotRuntime(shotId, { status: "failed", error: message });
      if (!controller.signal.aborted) ElMessage.warning(message);
    } finally {
      controllers.delete(shotId);
    }
  }

  async function cancelShot(shotId: string) {
    releaseFollowups(shotId);
    if (queuedRequests.has(shotId)) {
      releaseWaiting(shotId);
      pumpQueue();
      return;
    }
    const shot = shots.value.find(item => item.id === shotId);
    const taskId = shot?.pendingTaskId;
    const checking = runtime[shotId]?.status === "recovering";
    controllers.get(shotId)?.abort();
    if (!taskId || checking) return;
    // 取消接口只是请求停止，已完成的任务也可能返回成功，保留原号直到复查确认终态。
    try {
      await ai.cancelMedia(directory, taskId);
      if (ownsTask(shotId, taskId)) ElMessage.info("取消请求已送达，请复查原任务确认最终结果。");
    } catch {
      if (ownsTask(shotId, taskId)) ElMessage.warning("未能确认取消，请复查原任务。");
    }
  }

  function togglePause() {
    paused.value = !paused.value;
    if (!paused.value) pumpQueue();
  }

  async function uploadShotVideo(shotId: string, file: File) {
    const lower = file.name.toLowerCase();
    const ext = lower.endsWith(".webm") ? "webm" : lower.endsWith(".mov") ? "mov" : "mp4";
    if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov|m4v)$/i.test(lower)) {
      throw new Error("请选择 MP4、WebM 或 MOV 视频文件");
    }
    if (!file.size || file.size > 200 * 1024 * 1024) {
      throw new Error("视频文件不能为空且不能超过 200 MB");
    }
    await files.mkdir("assets").catch(() => {});
    await files.mkdir("assets/shots").catch(() => {});
    await files.mkdir(`assets/shots/${shotId}`).catch(() => {});
    const path = `assets/shots/${shotId}/${crypto.randomUUID()}.${ext}`;
    await files.write(path, file, true);
    const version: ShotVideoVersion = {
      id: crypto.randomUUID(),
      path,
      mimeType: file.type || mimeTypeForPath(path),
      createdAt: new Date().toISOString(),
      source: "uploaded",
      ...await measureMedia(path),
      modelLabel: "本地导入片段",
    };
    patchShotSystem(shotId, shot => ({
      ...shot,
      versions: [...(shot.versions ?? []), version],
      adoptedVersionId: version.id,
      trimStartSeconds: undefined,
      trimEndSeconds: undefined,
    }));
    await flushSave();
    setShotRuntime(shotId, { status: "succeeded", message: "已导入视频片段" });
    void reviewShotLocal(shotId, version.id).catch(() => {});
    return version;
  }

  function saveVersionReview(shotId: string, versionId: string, review: ShotVersionReview) {
    if (disposed) return;
    patchShotSystem(shotId, shot => ({
      ...shot,
      versions: shot.versions?.map(v => (v.id === versionId ? { ...v, review } : v)),
    }));
  }

  /** 对单个视频版本执行本地自动体检：抽 6 帧检测黑屏/静止/闪烁 + 规格核对 + 配音截断 + 漏绑素材 + 接镜首帧。 */
  async function reviewShotLocal(shotId: string, versionId: string, signal?: AbortSignal): Promise<ShotVersionReview | undefined> {
    const shotIndex = shots.value.findIndex(item => item.id === shotId);
    const shot = shots.value[shotIndex];
    const version = shot?.versions?.find(v => v.id === versionId);
    if (!shot || !version) return undefined;

    let signals;
    try {
      const keyframes = await extractReviewKeyframes({
        directory,
        versionId: version.id,
        videoPath: version.path,
        durationSeconds: version.durationSeconds,
        signal,
      });
      signals = await analyzeKeyframesInBrowser(directory, keyframes);
    } catch {
      signals = undefined;
    }
    if (disposed || signal?.aborted) return undefined;

    const latestIndex = shots.value.findIndex(item => item.id === shotId);
    const latestShot = shots.value[latestIndex];
    const latestVersion = latestShot?.versions?.find(v => v.id === versionId);
    if (!latestShot || !latestVersion) return undefined;

    const review = buildLocalShotReview({
      shot: latestShot,
      shotIndex: latestIndex,
      allShots: shots.value,
      version: latestVersion,
      assets: assets.value,
      signals,
    });
    saveVersionReview(shotId, versionId, review);
    await flushSave().catch(() => {});
    return review;
  }

  /** 调用多模态视觉导演模型，将 3 张关键帧与角色参考图并排送检，排查换脸、丢饰品、动作未完成和畸变。 */
  async function reviewShotVision(
    shotId: string,
    versionId: string,
    modelKey: string,
    signal?: AbortSignal,
  ): Promise<ShotVersionReview | undefined> {
    const chosen = modelKey ? findNodeModel(languageModels.value, modelKey) : languageModels.value[0];
    if (!chosen) throw new Error("尚未配置文本/视觉模型，请先前往「设置 → 文本模型」配置");

    const localReview = await reviewShotLocal(shotId, versionId, signal);
    if (!localReview || disposed || signal?.aborted) return undefined;

    const shotIndex = shots.value.findIndex(item => item.id === shotId);
    const shot = shots.value[shotIndex];
    if (!shot) return undefined;

    const keyframes = localReview.keyframes ?? [];
    if (!keyframes.length) throw new Error("未能从该视频抽取关键帧，请检查视频文件格式");

    const boundImgRefs = getShotReferences(shot, assets.value)
      .filter(ref => !!ref.image)
      .slice(0, 2);

    // 优先将 6 张关键帧拼成 1 张 3×2 网格拼图：单次视觉调用覆盖全片 12%～90% 时刻，省成本且能捕捉中后段肢体畸变
    let contactSheetPath: string | undefined;
    try {
      const ver = shot.versions?.find(v => v.id === versionId);
      const dur = ver?.durationSeconds || shot.durationSeconds || 5;
      const labels = keyframes.map((_, idx) => {
        const frac = REVIEW_KEYFRAME_FRACTIONS[idx] ?? ((idx + 1) / (keyframes.length + 1));
        return `#${idx + 1} ${(dur * frac).toFixed(1)}s`;
      });
      const blob = await composeContactSheetBlob(
        keyframes.map(p => files.thumbnailUrl(p, 512)),
        labels,
      );
      if (blob) {
        const sheetPath = `exports/.review_sheet_${shot.id.slice(0, 8)}_${versionId.slice(0, 8)}.png`;
        await files.write(sheetPath, blob, true);
        contactSheetPath = sheetPath;
      }
    } catch {
      contactSheetPath = undefined;
    }

    const references = [
      ...(contactSheetPath
        ? [{ dataType: "IMAGE" as const, value: { url: contactSheetPath, mimeType: "image/png" } }]
        : keyframes.slice(0, 3).map(path => ({
            dataType: "IMAGE" as const,
            value: { url: path, mimeType: mimeTypeForPath(path) },
          }))),
      ...boundImgRefs.map(ref => ({
        dataType: "IMAGE" as const,
        value: { url: ref.image!, mimeType: mimeTypeForPath(ref.image!) },
      })),
    ];

    const { systemPrompt, userPrompt } = buildVisionReviewPrompts({
      shot,
      shotIndex,
      assets: assets.value,
      production: production.value,
      keyframeCount: keyframes.length,
      refLabels: boundImgRefs.map(r => r.name),
      contactSheetMode: !!contactSheetPath,
    });

    const identity = getNodeModelIdentity(chosen);
    const result = await ai.generate({
      providerId: identity.providerId,
      modelId: identity.modelId,
      directory,
      systemPrompt,
      prompt: userPrompt,
      references,
      signal,
    });
    if (disposed || signal?.aborted) return undefined;

    const merged = mergeVisionReviewResult(result.text, localReview);
    saveVersionReview(shotId, versionId, merged);
    await flushSave().catch(() => {});
    return merged;
  }

  async function generateAssetImage(asset: StoryAsset, assetPool?: readonly StoryAsset[]): Promise<string> {
    const model = selectedImageModel.value;
    if (!model) throw new Error("尚未配置图片模型，可点击「上传参考图」或先去设置配置媒体模型");
    const pool = assetPool ?? assets.value;
    const parentAsset = asset.parentAssetId ? pool.find(item => item.id === asset.parentAssetId) : undefined;
    if (parentAsset && !parentAsset.image) {
      throw new Error(`请先生成定妆母图「${parentAsset.name}」，再生成本变体以保持人物一致`);
    }

    const prompt = buildAssetSheetPrompt(asset, production.value.stylePrompt, parentAsset, resolveVisualBible(production.value));
    const parentImages = parentAsset?.image
      ? [{ path: parentAsset.image, mimeType: mimeTypeForPath(parentAsset.image) }]
      : undefined;

    assetRuntime[asset.id] = {
      status: "generating",
      message: parentAsset ? `参考母图「${parentAsset.name}」生成中…` : "正在生成身份定妆图…",
    };

    try {
      await files.mkdir("assets").catch(() => {});
      await files.mkdir("assets/refs").catch(() => {});
      const results = await ai.generateImage({
        ...getNodeModelIdentity(model),
        directory,
        outputDirectory: "assets/refs",
        prompt,
        ratio: asset.sheetMode === "single" ? production.value.ratio : "16:9",
        images: parentImages,
      });
      const image = results.find(item => item.mediaType === "image");
      if (!image?.path) throw new Error("图片模型未返回图片");
      assetRuntime[asset.id] = { status: "done", message: "已生成并自动绑定" };
      return image.path;
    } catch (error) {
      assetRuntime[asset.id] = {
        status: "failed",
        error: error instanceof Error ? error.message : "生图失败",
      };
      throw error;
    }
  }

  /** 按定妆母图依赖顺序批量补齐所有缺图资产：母图先出，子变体自动以母图为参考图接着生成。 */
  async function generateAllMissingAssets(onAssetImageReady: (assetId: string, imagePath: string) => void) {
    if (batchAssetRunning.value) return;
    if (!selectedImageModel.value) {
      throw new Error("尚未配置图片模型，请先前往「设置 → 媒体模型」配置生图接口");
    }
    const { orderedIds, parentMap } = planAssetGenerationOrder(assets.value);
    if (!orderedIds.length) {
      ElMessage.info("所有素材都已有参考图，无需补图");
      return;
    }

    batchAssetRunning.value = true;
    const localSnapshot = assets.value.map(item => ({ ...item }));
    const byId = new Map(localSnapshot.map(item => [item.id, item]));

    for (const id of orderedIds) {
      const parentId = parentMap[id];
      const parent = parentId ? byId.get(parentId) : undefined;
      assetRuntime[id] = parent && !parent.image
        ? { status: "waiting_parent", message: `等待母图定妆 · ${parent.name}` }
        : { status: "waiting_parent", message: "排队等待生成…" };
    }

    let succeeded = 0;
    let failed = 0;
    try {
      for (const id of orderedIds) {
        if (disposed) break;
        const currentAsset = byId.get(id);
        if (!currentAsset || currentAsset.image) continue;
        const parentId = parentMap[id];
        const parent = parentId ? byId.get(parentId) : undefined;
        if (parent && !parent.image) {
          assetRuntime[id] = { status: "failed", error: `母图「${parent.name}」未生成成功，已跳过本变体` };
          failed++;
          continue;
        }
        try {
          const path = await generateAssetImage(currentAsset, localSnapshot);
          currentAsset.image = path;
          onAssetImageReady(id, path);
          succeeded++;
        } catch {
          failed++;
        }
      }
    } finally {
      batchAssetRunning.value = false;
    }

    if (succeeded > 0 && failed === 0) ElMessage.success(`已完成全部 ${succeeded} 项素材定妆图并自动回填到分镜`);
    else if (succeeded > 0) ElMessage.warning(`已补齐 ${succeeded} 项素材图，另有 ${failed} 项失败可单独重试`);
    else if (failed > 0) ElMessage.error("批量生图失败，请检查生图模型配置");
  }

  // ACT: 用户自带 Key，只把创作内容交给本次选定的服务商。
  async function generateStoryText(options: {
    modelKey: string;
    systemPrompt: string;
    prompt: string;
    signal?: AbortSignal;
  }) {
    const model = findNodeModel(languageModels.value, options.modelKey);
    if (!model) throw new Error("所选文本模型不可用，请重新选择或在「设置 → 文本模型」绑定 Key。");
    try {
      return await ai.generate({
        ...getNodeModelIdentity(model),
        directory,
        systemPrompt: options.systemPrompt,
        prompt: options.prompt,
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error ?? "");
      const provider = model.providerLabel || model.providerId;
      if (/insufficient_quota|quota.?exceeded|额度(不足|上限|已用尽)|已达额度|余额不足|\b402\b/i.test(message)) {
        throw new Error(provider + " 的模型额度不足。请到服务商控制台查看额度，或手动更换文本模型。");
      }
      if (/\b429\b|rate.?limit|too many requests|限流/i.test(message)) {
        throw new Error(provider + " 暂时限制了请求频率，请稍后重试。");
      }
      if (/\b40[13]\b|invalid.?api.?key/i.test(message)) {
        throw new Error(provider + " 未授权本次请求，请检查 API Key 和模型开通状态。");
      }
      throw error;
    }
  }

  async function generateStoryPlan(options: {
    spec: KickoffSpec;
    modelKey: string;
    source: string;
    signal?: AbortSignal;
  }): Promise<StoryExpandPlan> {
    const targetShot = options.spec.mode === "ending_only"
      ? shots.value.at(-1)
      : options.spec.mode === "polish_shot" && options.spec.targetShotId
        ? shots.value.find(item => item.id === options.spec.targetShotId)
        : undefined;
    const { systemPrompt, userPrompt, originalDurations, rejectRepetition } = buildStoryWriterPrompts({
      source: options.source,
      shots: shots.value,
      existingAssets: assets.value,
      spec: options.spec,
    });
    const result = await generateStoryText({
      modelKey: options.modelKey,
      systemPrompt,
      prompt: userPrompt,
      signal: options.signal,
    });
    return parseStoryExpandPlan(result.text, {
      targetShot,
      originalDurations,
      rejectRepetition,
      defaultDuration: options.spec.singleShotSeconds,
    });
  }

  async function generateDirectorOpenings(options: {
    modelKey: string;
    source: string;
    signal?: AbortSignal;
  }): Promise<OpeningAlternative[]> {
    const firstShot = shots.value[0];
    if (!firstShot) throw new Error("当前还没有第 1 镜");
    const { systemPrompt, userPrompt } = buildOpeningAlternativesPrompts({
      source: options.source,
      shots: shots.value,
      assets: assets.value,
      production: production.value,
    });
    const result = await generateStoryText({
      modelKey: options.modelKey,
      systemPrompt,
      prompt: userPrompt,
      signal: options.signal,
    });
    return parseOpeningAlternatives(result.text, firstShot);
  }

  /** 三流派并发结尾试看（Promise.allSettled Fan-out：反差喜剧 / 温情余韵 / 悬念反转三路并行）。 */
  async function generateDirectorEndings(options: {
    modelKey: string;
    source: string;
    signal?: AbortSignal;
  }): Promise<EndingAlternative[]> {
    const lastShot = shots.value.at(-1);
    if (!lastShot) throw new Error("请先至少保留 1 个镜头再构思结尾");
    const tasks = ENDING_TRACKS.map(async track => {
      const { systemPrompt, userPrompt } = buildSingleEndingPrompt(track, {
        source: options.source,
        shots: shots.value,
        assets: assets.value,
        production: production.value,
      });
      const result = await generateStoryText({
        modelKey: options.modelKey,
        systemPrompt,
        prompt: userPrompt,
        signal: options.signal,
      });
      return parseSingleEndingAlternative(result.text, track, lastShot);
    });
    const settled = await Promise.allSettled(tasks);
    const items = settled
      .filter((r): r is PromiseFulfilledResult<EndingAlternative> => r.status === "fulfilled")
      .map(r => r.value)
      .sort((a, b) => b.qualityScore - a.qualityScore);
    if (!items.length) {
      const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
      throw (firstErr?.reason instanceof Error ? firstErr.reason : new Error("三流派结尾生成失败，请重试。"));
    }
    return items;
  }

  async function generateDirectorEdit(options: {
    target?: EditTarget;
    instruction: string;
    modelKey: string;
    signal?: AbortSignal;
  }): Promise<NaturalEditPlan> {
    if (!options.instruction.trim()) throw new Error("请输入想修改的内容");
    const { target } = options;
    const draft = shots.value.map((shot, i) => target?.id === shot.id
      ? { ...shot, ...target, shotNumber: shot.shotNumber || i + 1 } : shot);
    const { systemPrompt, userPrompt } = buildNaturalEditPrompts({
      instruction: options.instruction,
      target,
      shots: shots.value,
      assets: assets.value,
      production: production.value,
    });
    const result = await generateStoryText({
      modelKey: options.modelKey,
      systemPrompt,
      prompt: userPrompt,
      signal: options.signal,
    });
    return parseNaturalEditPlan(result.text, options.instruction, draft, target?.id);
  }

  async function storeVoice(shotId: string, path: string, line?: VoiceLine) {
    const { durationSeconds: audioDuration } = await measureMedia(path);
    if (disposed || !shots.value.some(shot => shot.id === shotId)) throw new Error("原镜头已关闭");
    if (line) {
      if (!audioDuration) throw new Error("未能读取这句录音的时长，请检查文件格式");
      patchShotSystem(shotId, shot => ({
        ...shot,
        voiceTakes: [...(shot.voiceTakes ?? []).filter(take => take.key !== line.key), { key: line.key, path, duration: audioDuration }],
      }));
    } else {
      patchShotSystem(shotId, shot => ({ ...shot, audioPath: path, audioDuration, appliedVoices: undefined }));
    }
    await flushSave();
    return { path, audioDuration };
  }

  async function applyVoiceLines(shot: StoryShot) {
    const lines = voiceLines(shot);
    if (!lines.length || lines.some(line => !line.take)) throw new Error("请先补齐每句配音");
    if (lines.some((line, index) => (line.end ?? 0) > 3600 || (index && line.start < lines[index - 1]!.end!))) {
      throw new Error("逐句录音超出时间范围或相互重叠，请调整录音长度。");
    }
    const key = voiceMixKey(lines);
    const path = lines.length === 1 && lines[0]!.start === 0 ? lines[0]!.take!.path
      : await composeVoiceTrack(directory, lines.map(line => ({ path: line.take!.path, start: line.start })));
    const { durationSeconds: audioDuration } = await measureMedia(path);
    const current = shots.value.find(item => item.id === shot.id);
    if (!current || disposed || voiceMixKey(voiceLines(current)) !== key) throw new Error("台词或录音已变化，请重新应用。");
    patchShotSystem(shot.id, item => ({ ...item, audioPath: path, audioDuration, appliedVoices: key }));
    await flushSave();
  }

  async function uploadShotAudio(shotId: string, file: File, line?: VoiceLine) {
    const lower = file.name.toLowerCase();
    const ext = lower.endsWith(".wav") ? "wav" : lower.endsWith(".m4a") ? "m4a" : lower.endsWith(".ogg") ? "ogg" : "mp3";
    if (!file.type.startsWith("audio/") && !/\.(mp3|wav|m4a|aac|ogg)$/i.test(lower)) {
      throw new Error("请选择 MP3、WAV、M4A 或 OGG 音频文件");
    }
    if (!file.size || file.size > 50 * 1024 * 1024) {
      throw new Error("音频文件不能为空且不能超过 50 MB");
    }
    await files.mkdir("assets").catch(() => {});
    await files.mkdir("assets/audio").catch(() => {});
    const path = `assets/audio/${crypto.randomUUID()}.${ext}`;
    await files.write(path, file, true);
    return storeVoice(shotId, path, line);
  }

  async function generateShotAudio(shot: StoryShot, line?: VoiceLine) {
    const model = selectedAudioModel.value;
    if (!model) throw new Error("尚未配置配音模型，也可上传本地录音");
    const lines = voiceLines(shot);
    const cleanText = line?.text ?? lines.map(item => item.text).join(" ").trim();
    if (!cleanText) throw new Error("请先填写台词再生成配音");
    const speaker = line?.speaker ?? (lines.length === 1 ? lines[0]?.speaker : undefined);
    const voiceId = speaker && assets.value.find(asset => asset.kind === "character" && asset.name === speaker)?.voiceId;
    const voice = model.voices?.find(item => item.voice === voiceId)?.voice;
    await files.mkdir("assets").catch(() => {});
    await files.mkdir("assets/audio").catch(() => {});
    const results = await ai.generateAudio({
      ...getNodeModelIdentity(model),
      directory,
      outputDirectory: "assets/audio",
      prompt: cleanText,
      voice,
    });
    const audio = results.find(item => item.mediaType === "audio");
    if (!audio?.path) throw new Error("语音模型未返回音频文件");
    return storeVoice(shot.id, audio.path, line);
  }

  /** 按角色音色一键补齐当前镜头所有尚未配音的句子，并自动合并应用为本镜配音轨。 */
  async function generateMissingVoiceLines(shotId: string): Promise<{ generated: number; applied: boolean }> {
    if (!selectedAudioModel.value) throw new Error("尚未配置配音模型，也可逐句上传本地录音");
    const currentShot = shots.value.find(item => item.id === shotId);
    if (!currentShot) throw new Error("镜头不存在");
    const lines = voiceLines(currentShot);
    if (!lines.length) throw new Error("本镜没有台词可配音");

    let generated = 0;
    for (const line of lines) {
      if (disposed) break;
      if (line.take || !line.text) continue;
      const latestShot = shots.value.find(item => item.id === shotId);
      if (!latestShot) break;
      await generateShotAudio(latestShot, line);
      generated++;
    }

    const updatedShot = shots.value.find(item => item.id === shotId);
    let applied = false;
    if (updatedShot && voiceLines(updatedShot).every(item => !!item.take)) {
      await applyVoiceLines(updatedShot);
      applied = true;
    }
    return { generated, applied };
  }

  /** 智能封面工坊：从已采纳视频中抽取 6 张候选帧并生成 3 版推荐封面与发布文案（可选 1 次拼图视觉精选）。 */
  async function recommendSmartCovers(options: {
    title: string;
    summary: string;
    source: string;
    useVision?: boolean;
    modelKey?: string;
    signal?: AbortSignal;
  }): Promise<SmartCoverStudioBundle> {
    const selectedShots = shots.value;
    const candidates = await extractCoverCandidates({
      directory,
      shots: selectedShots,
      signal: options.signal,
    });
    if (!candidates.length) throw new Error("请先至少采纳 1 段视频后再生成封面推荐");

    const localBundle = buildLocalCoverBundle({
      title: options.title,
      summary: options.summary,
      source: options.source,
      shots: selectedShots,
      candidates,
    });

    if (!options.useVision) return localBundle;

    const visionModel = options.modelKey ? findNodeModel(languageModels.value, options.modelKey)
      : languageModels.value.find(isLikelyVisionModel);
    if (!visionModel) return localBundle;

    const sheetPath = await buildCoverContactSheet(directory, candidates);
    if (!sheetPath) return localBundle;

    const { systemPrompt, userPrompt } = buildVisionCoverPrompts({
      title: options.title,
      summary: options.summary,
      source: options.source,
      candidateCount: candidates.length,
      isPreview: selectedShots.some(shot => !adoptedVideoVersion(shot)),
    });
    const identity = getNodeModelIdentity(visionModel);
    const res = await ai.generate({
      providerId: identity.providerId,
      modelId: identity.modelId,
      directory,
      systemPrompt,
      prompt: userPrompt,
      references: [{ dataType: "IMAGE", value: { url: sheetPath, mimeType: "image/png" } }],
      signal: options.signal,
    });
    return parseVisionCoverBundle(res.text, candidates, localBundle);
  }

  return {
    videoModels,
    imageModels,
    audioModels,
    languageModels,
    modelsLoaded,
    modelsLoading,
    selectedVideoModel,
    selectedImageModel,
    selectedAudioModel,
    runtime,
    assetRuntime,
    batchAssetRunning,
    runtimeStatusMap,
    runningCount,
    queuedCount,
    recoverableQueueItems,
    clearRecoverableQueue,
    paused,
    loadModels,
    isShotBusy,
    requestSignature,
    enqueueShots,
    recoverShot,
    cancelShot,
    togglePause,
    uploadShotVideo,
    uploadShotAudio,
    applyVoiceLines,
    generateShotAudio,
    generateMissingVoiceLines,
    generateAssetImage,
    generateAllMissingAssets,
    generateStoryPlan,
    generateDirectorOpenings,
    generateDirectorEndings,
    generateDirectorEdit,
    reviewShotLocal,
    reviewShotVision,
    recommendSmartCovers,
  };
}
