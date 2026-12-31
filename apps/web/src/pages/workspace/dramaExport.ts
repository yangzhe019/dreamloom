import { createBrowserFfmpeg, type BrowserFfmpegFactory, type FfprobeData } from "@toonflow/nodes-scaffold/nodeFfmpeg";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { storyEditKey, type StoryLastExport, type StoryProductionConfig } from "./localStory";
import {
  buildExportTimeline,
  buildFfmpegAssembleSpec,
  buildJianYingDraftManifest,
  type ExportAudioMode,
  type ExportClipInput,
  type ExportFfmpegPackaging,
  type ExportResolutionPreset,
  type ExportTimelinePlan,
} from "./dramaEngine";
import {
  buildFullJianYingDraftPackage,
  renderCoverImagePng,
  renderSubtitleOverlayPng,
  renderTitleOverlayPng,
  synthesizeAmbientBgmWav,
  type CoverTextPlacement,
  type ExportPackagingOptions,
} from "./storyPackaging";

export type MediaProbeInfo = {
  duration: number;
  hasAudio: boolean;
  width?: number;
  height?: number;
};

export type AssembleResult = {
  mp4Path: string;
  srtPath?: string;
  draftPath: string;
  jianyingDirPath?: string;
  coverPath?: string;
  plan: ExportTimelinePlan;
  measuredDuration?: number;
};

export function probeMediaWithFactory(ffmpeg: BrowserFfmpegFactory, path: string): Promise<MediaProbeInfo> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(path, (error: unknown, data?: FfprobeData) => {
      if (error) return reject(error instanceof Error ? error : new Error(String(error)));
      const streams = Array.isArray(data?.streams) ? data.streams : [];
      const videoStream = streams.find(stream => stream.codec_type === "video");
      const hasAudio = streams.some(stream => stream.codec_type === "audio");
      const formatDuration = Number(data?.format?.duration);
      const streamDuration = Number(videoStream?.duration ?? streams[0]?.duration);
      const duration = Number.isFinite(formatDuration) && formatDuration > 0
        ? formatDuration
        : Number.isFinite(streamDuration) && streamDuration > 0
          ? streamDuration
          : 0;
      resolve({
        duration,
        hasAudio,
        width: typeof videoStream?.width === "number" ? videoStream.width : undefined,
        height: typeof videoStream?.height === "number" ? videoStream.height : undefined,
      });
    });
  });
}

export async function probeWorkspaceMediaPaths(
  directory: string,
  paths: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, MediaProbeInfo>> {
  const uniquePaths = [...new Set(paths.map(path => path.trim()).filter(Boolean))];
  if (!uniquePaths.length) return {};
  const ffmpeg = await createBrowserFfmpeg(directory, signal);
  const result: Record<string, MediaProbeInfo> = {};
  for (const path of uniquePaths) {
    signal?.throwIfAborted();
    try {
      result[path] = await probeMediaWithFactory(ffmpeg, path);
    } catch {
      // 单个文件探测失败不阻断其余文件，调用方会回退到规划时长。
    }
  }
  return result;
}

function writeVideoFrame(ffmpeg: BrowserFfmpegFactory, source: string, at: number, target: string, review = false) {
  return new Promise<void>((resolve, reject) => {
    const command = ffmpeg().input(source);
    if (at > 0) command.inputOptions(["-ss", String(at)]);
    // 审片只需缩略图，封面和接镜则保留原分辨率。
    const scale = review ? ["-vf", "scale=768:768:force_original_aspect_ratio=decrease"] : [];
    command
      .outputOptions(["-frames:v", "1", ...scale, "-q:v", review ? "3" : "2"])
      .output(target)
      .on("error", (err: unknown) => reject(err instanceof Error ? err : new Error(String(err))))
      .on("end", () => resolve())
      .run();
  });
}

// 同一视频版本的素材不可变。按用途与毫秒位置复用抽帧，避免反复审片、选封面时重复写盘。
export async function cachedVideoFrame(ffmpeg: BrowserFfmpegFactory, cached: Set<string>, options: {
  purpose: "review" | "coverFrame";
  versionId: string;
  videoPath: string;
  timestampSec: number;
}) {
  const key = /^[a-z0-9-]{16,64}$/i.test(options.versionId) ? options.versionId : crypto.randomUUID();
  const target = `exports/.${options.purpose}_${key}_${Math.round(options.timestampSec * 1000)}.jpg`;
  if (!cached.has(target)) {
    await writeVideoFrame(ffmpeg, options.videoPath, options.timestampSec, target, options.purpose === "review");
    cached.add(target);
  }
  return target;
}

// 从工作区视频精准抽取首帧、中段帧或尾帧（默认 PNG），用于接镜对照、一键接下镜首帧与封面生成。
export async function extractWorkspaceVideoFrame(options: {
  directory: string;
  videoPath: string;
  position: "first" | "middle" | "last" | number;
  outputPath?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const files = useWorkspaceFiles(options.directory);
  const outputPath = options.outputPath || `assets/frames/${crypto.randomUUID()}.png`;
  const folder = outputPath.includes("/") ? outputPath.slice(0, outputPath.lastIndexOf("/")) : "";
  if (folder) {
    const parts = folder.split("/").filter(Boolean);
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      await files.mkdir(acc).catch(() => {});
    }
  }
  const ffmpeg = await createBrowserFfmpeg(options.directory, options.signal);
  let seekSeconds = typeof options.position === "number" ? Math.max(0, options.position) : 0;
  if (options.position === "last" || options.position === "middle") {
    try {
      const info = await probeMediaWithFactory(ffmpeg, options.videoPath);
      if (options.position === "last" && info.duration > 0.12) {
        seekSeconds = Math.max(0, Math.round((info.duration - 0.08) * 1000) / 1000);
      } else if (options.position === "middle" && info.duration > 0.6) {
        seekSeconds = Math.max(0.4, Math.round(info.duration * 0.48 * 1000) / 1000);
      }
    } catch {
      seekSeconds = 0;
    }
  }
  await writeVideoFrame(ffmpeg, options.videoPath, seekSeconds, outputPath);
  return outputPath;
}

// 各句录音保留在项目内，仅在用户采用时混成一条可供预演和导出共用的本地音轨。
export async function composeVoiceTrack(directory: string, lines: readonly { path: string; start: number }[]) {
  const ffmpeg = await createBrowserFfmpeg(directory);
  const output = `assets/audio/${crypto.randomUUID()}.wav`;
  const filters = lines.map((line, i) =>
    `[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,adelay=${Math.round(line.start * 1000)}:all=1[voice${i}]`);
  filters.push(lines.map((_, i) => `[voice${i}]`).join("") + `amix=inputs=${lines.length}:duration=longest:normalize=0[out]`);
  await new Promise<void>((resolve, reject) => {
    const command = ffmpeg();
    for (const line of lines) command.input(line.path);
    command.complexFilter(filters.join(";")).outputOptions(["-map", "[out]", "-c:a", "pcm_s16le"]).output(output)
      .on("error", reject).on("end", () => resolve()).run();
  });
  return output;
}

function sanitizeExportName(name: string) {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
  return cleaned || "织梦成片";
}

// 合成时冻结输入，避免任务结束前的二次编辑被误记为已导出。
export async function assembleStoryVideo(options: Parameters<typeof assembleFinalVideo>[0] & {
  ratio: StoryProductionConfig["ratio"];
  packaging: ExportPackagingOptions;
  projectCoverPath?: string;
  generateCover: boolean;
  pickCover?: () => Promise<{ path: string; recommendedPlacement: CoverTextPlacement } | undefined>;
}) {
  const { title, ratio, clips, resolution, packaging, directory, onProgress } = options;
  const editKey = storyEditKey(title, ratio, clips);
  const output = await assembleFinalVideo({
    ...options,
    onProgress: (percent, stage) => {
      if (percent < 100) onProgress?.(percent, stage);
    },
  });
  const { readyClips, missingLabels } = output.plan;
  if (options.generateCover && options.projectCoverPath) {
    output.coverPath = options.projectCoverPath;
  } else if (options.generateCover) {
    onProgress?.(96, "正在从保留的画面生成封面…");
    try {
      const files = useWorkspaceFiles(directory);
      const clip = readyClips[1] ?? readyClips[0]!;
      const best = await options.pickCover?.().catch(() => undefined);
      const framePath = best?.path ?? await extractWorkspaceVideoFrame({
        directory,
        videoPath: clip.videoPath!,
        position: (clip.trimStartSeconds ?? 0) + (clip.effectiveSeconds - (clip.tailHoldSeconds ?? 0)) * 0.48,
        outputPath: output.mp4Path.replace(/\.mp4$/i, "_frame.jpg"),
      });
      const blob = await renderCoverImagePng({
        resolution,
        titleStyle: packaging.titleStyle,
        title: packaging.titleText.trim() || title,
        subtitle: packaging.subtitleText,
        placement: best?.recommendedPlacement,
        backgroundUrl: files.mediaUrl(framePath),
      });
      const path = output.mp4Path.replace(/\.mp4$/i, "_cover.png");
      await files.write(path, blob, true);
      output.coverPath = path;
    } catch {
      // MP4 已落盘，封面可在影院重新选择。
    }
  }

  const record: StoryLastExport = {
    mp4Path: output.mp4Path,
    coverPath: output.coverPath,
    srtPath: output.srtPath,
    jianyingDirPath: output.jianyingDirPath,
    exportedAt: new Date().toISOString(),
    measuredDuration: output.measuredDuration ?? output.plan.totalSeconds,
    readyCount: readyClips.length,
    totalShots: clips.length,
    isPreview: missingLabels.length > 0,
    editKey,
  };
  onProgress?.(100, "合成完成");
  return { output, record };
}

export async function assembleFinalVideo(options: {
  directory: string;
  title: string;
  clips: ExportClipInput[];
  resolution: ExportResolutionPreset;
  audioMode: ExportAudioMode;
  keepSpeaker: boolean;
  packaging?: ExportPackagingOptions;
  onProgress?: (percent: number, stage: string) => void;
  signal?: AbortSignal;
}): Promise<AssembleResult> {
  const { directory, resolution, audioMode, keepSpeaker, packaging, onProgress, signal } = options;
  const safeName = sanitizeExportName(options.title);
  const files = useWorkspaceFiles(directory);

  onProgress?.(4, "正在准备合成…");
  await files.mkdir("exports").catch(() => {});
  const ffmpeg = await createBrowserFfmpeg(directory, signal);

  onProgress?.(10, "正在检查视频时长和声音…");
  const enrichedClips: ExportClipInput[] = [];
  for (let index = 0; index < options.clips.length; index++) {
    signal?.throwIfAborted();
    const clip = options.clips[index]!;
    let videoDuration = clip.videoDuration;
    let videoHasAudio = clip.videoHasAudio;
    let audioDuration = clip.audioDuration;

    if (clip.videoPath) {
      try {
        const videoProbe = await probeMediaWithFactory(ffmpeg, clip.videoPath);
        if (videoProbe.duration > 0) videoDuration = videoProbe.duration;
        videoHasAudio = videoProbe.hasAudio;
      } catch {
        // 保留已有或规划时长。
      }
    }
    if (clip.audioPath) {
      try {
        const audioProbe = await probeMediaWithFactory(ffmpeg, clip.audioPath);
        if (audioProbe.duration > 0) audioDuration = audioProbe.duration;
      } catch {
        // 忽略探测异常。
      }
    }
    enrichedClips.push({ ...clip, videoDuration, videoHasAudio, audioDuration });
    onProgress?.(10 + Math.round(((index + 1) / Math.max(1, options.clips.length)) * 14), `已检查 ${index + 1}/${options.clips.length} 段…`);
  }

  const transitionOverlap = packaging && packaging.transition !== "cut" ? packaging.transitionDurationSeconds : 0;
  const plan = buildExportTimeline(enrichedClips, keepSpeaker, { transitionOverlapSeconds: transitionOverlap, smartCuts: packaging?.smartCuts });
  if (!plan.readyClips.length) {
    throw new Error("当前没有已生成的成品视频镜头，无法拼接导出");
  }

  const timestamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const previewSuffix = plan.missingLabels.length ? "_预览" : "";
  const basePath = `exports/${safeName}${previewSuffix}_${timestamp}`;
  const mp4Path = `${basePath}.mp4`;
  const srtPath = plan.srtContent ? `${basePath}.srt` : undefined;
  const draftPath = `${basePath}.jianyingDraft.json`;

  // 准备影视精包装素材（片头大字 PNG / 字幕烧录 PNG / 内置氛围 BGM WAV）
  const ffmpegPackaging: ExportFfmpegPackaging | undefined = packaging
    ? {
        transition: packaging.transition,
        transitionDurationSeconds: packaging.transitionDurationSeconds,
        bgmVolume: packaging.bgmVolume,
        bgmDucking: packaging.bgmDucking,
        loudnorm: packaging.loudnorm,
      }
    : undefined;

  let pkgDir = "";
  const ensurePkgDir = async () => {
    if (!pkgDir) {
      pkgDir = `exports/.pkg_${timestamp}`;
      await files.mkdir(pkgDir).catch(() => {});
    }
    return pkgDir;
  };

  if (packaging && ffmpegPackaging) {
    if (packaging.titleStyle !== "none" && packaging.titleText.trim()) {
      onProgress?.(26, "正在制作片头…");
      const dir = await ensurePkgDir();
      const titleBlob = await renderTitleOverlayPng({
        resolution,
        style: packaging.titleStyle,
        title: packaging.titleText,
        subtitle: packaging.subtitleText,
      });
      const titlePath = `${dir}/title.png`;
      await files.write(titlePath, titleBlob, true);
      ffmpegPackaging.titleOverlayPath = titlePath;
      ffmpegPackaging.titleDurationSeconds = packaging.titleDurationSeconds;
    }

    if (packaging.subtitleBurnStyle !== "none") {
      onProgress?.(30, "正在排版字幕…");
      const overlays: NonNullable<ExportFfmpegPackaging["subtitleOverlays"]> = [];
      for (const [i, cue] of plan.subtitles.entries()) {
        const dir = await ensurePkgDir();
        const subBlob = await renderSubtitleOverlayPng({
          resolution,
          style: packaging.subtitleBurnStyle,
          text: cue.text,
        });
        const subPath = `${dir}/sub_${i + 1}.png`;
        await files.write(subPath, subBlob, true);
        overlays.push({ path: subPath, startSeconds: cue.start, endSeconds: cue.end });
      }
      if (overlays.length) ffmpegPackaging.subtitleOverlays = overlays;
    }

    if (packaging.bgmMood === "custom" && packaging.customBgmPath) {
      ffmpegPackaging.bgmPath = packaging.customBgmPath;
    } else if (packaging.bgmMood !== "none" && packaging.bgmMood !== "custom") {
      onProgress?.(33, "正在准备配乐…");
      const dir = await ensurePkgDir();
      const wavBytes = synthesizeAmbientBgmWav(packaging.bgmMood, plan.totalSeconds);
      const bgmPath = `${dir}/bgm_${packaging.bgmMood}.wav`;
      await files.write(bgmPath, new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" }), true);
      ffmpegPackaging.bgmPath = bgmPath;
    }
  }

  const spec = buildFfmpegAssembleSpec({
    clips: plan.readyClips,
    resolution,
    audioMode,
    outputPath: mp4Path,
    packaging: ffmpegPackaging,
  });

  let renderProgress = 38;
  const renderStage = `正在合成 ${plan.readyClips.length} 段画面与声音…`;
  onProgress?.(renderProgress, renderStage);
  await new Promise<void>((resolve, reject) => {
    const command = ffmpeg();
    for (const input of spec.inputs) command.input(input);
    command
      .complexFilter(spec.complexFilter)
      .outputOptions(spec.outputOptions)
      .output(spec.outputPath)
      .on("progress", (progress: { percent?: number }) => {
        if (typeof progress?.percent === "number" && Number.isFinite(progress.percent)) {
          const clamped = Math.max(0, Math.min(100, progress.percent));
          const overall = 38 + Math.round(clamped * 0.52);
          if (overall > renderProgress) {
            renderProgress = overall;
            onProgress?.(overall, renderStage);
          }
        }
      })
      .on("error", (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))))
      .on("end", () => resolve())
      .run();
  });

  onProgress?.(93, "正在保存视频和剪映草稿…");
  if (srtPath && plan.srtContent) {
    await files.write(srtPath, plan.srtContent);
  }
  const draftManifest = buildJianYingDraftManifest(options.title || safeName, plan, resolution);
  await files.writeJson(draftPath, draftManifest);

  // 同时输出完整剪映草稿目录（draft_content.json + draft_meta_info.json），包含视频/配音/BGM/标题与字幕全轨道
  const jianyingDirPath = `${basePath}_jianyingDraft`;
  await files.mkdir(jianyingDirPath).catch(() => {});
  const fullDraft = buildFullJianYingDraftPackage({
    title: options.title || safeName,
    plan,
    resolution,
    bgmPath: ffmpegPackaging?.bgmPath,
    titleText: packaging?.titleStyle !== "none" ? packaging?.titleText : undefined,
    titleDurationSeconds: packaging?.titleDurationSeconds,
  });
  await files.writeJson(`${jianyingDirPath}/draft_content.json`, fullDraft.draftContent);
  await files.writeJson(`${jianyingDirPath}/draft_meta_info.json`, fullDraft.draftMeta);

  onProgress?.(100, "成片已保存");
  const measuredDuration = await probeMediaWithFactory(ffmpeg, mp4Path).then(info => info.duration).catch(() => undefined);
  return { mp4Path, srtPath, draftPath, jianyingDirPath, plan, measuredDuration };
}
