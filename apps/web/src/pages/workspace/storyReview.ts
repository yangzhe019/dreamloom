import { createBrowserFfmpeg } from "@toonflow/nodes-scaffold/nodeFfmpeg";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import {
  adoptedVideoVersion,
  seconds,
  type ShotReviewIssue,
  type ShotVersionReview,
  type ShotVideoVersion,
  type StoryAsset,
  type StoryProductionConfig,
  type StoryShot,
} from "./localStory";
import {
  assetPattern,
  formatVisualBibleCompact,
  getShotReferences,
  inspectVideoVersion,
  resolveVisualBible,
} from "./storyProduction";
import { cachedVideoFrame, probeMediaWithFactory } from "./dramaExport";

export type KeyframeSignalReport = {
  keyframes: string[];
  meanLumas: number[];
  frameDiffs: number[];
  blackFrameIndexes: number[];
  whiteFrameIndexes: number[];
  isLikelyFrozen: boolean;
  hasBrightnessJump: boolean;
};

const STATIC_OK_REGEX = /(静止|定格|固定空镜|静静停着|一动不动|字幕页|片尾停留)/;
const SCENE_CUT_REGEX = /(切镜|闪烁|闪电|打雷|开灯|关灯|亮起|熄灭|转场)/;

export const REVIEW_KEYFRAME_FRACTIONS = [0.12, 0.28, 0.44, 0.60, 0.76, 0.90] as const;

/** 只比较相邻已选版本的审片缩略图，不重新解码视频，也不用被裁掉的画面。 */
export function transitionFramePairs(shots: readonly StoryShot[]) {
  const pairs: { shotId: string; frames: string[] }[] = [];
  let previousEnd: string | undefined;
  for (const shot of shots) {
    const version = adoptedVideoVersion(shot);
    if (!version) continue;
    const frames = version.review?.keyframes;
    const duration = version.durationSeconds;
    if (!duration || frames?.length !== REVIEW_KEYFRAME_FRACTIONS.length) {
      previousEnd = undefined;
      continue;
    }
    const keptFrame = (index: number) => {
      const time = duration * REVIEW_KEYFRAME_FRACTIONS[index]!;
      return time >= (shot.trimStartSeconds ?? 0) && time < duration - (shot.trimEndSeconds ?? 0) ? frames[index] : undefined;
    };
    const start = keptFrame(0);
    if (previousEnd && start) pairs.push({ shotId: shot.id, frames: [previousEnd, start] });
    previousEnd = keptFrame(frames.length - 1);
  }
  return pairs;
}

/** 从工作区视频等距抽取 6 张关键帧（12%～90%），覆盖中后段动作异常并供 2×3 拼图视觉审片共用。 */
export async function extractReviewKeyframes(options: {
  directory: string;
  versionId: string;
  videoPath: string;
  durationSeconds?: number;
  signal?: AbortSignal;
}): Promise<string[]> {
  const files = useWorkspaceFiles(options.directory);
  await files.mkdir("exports").catch(() => {});
  const ffmpeg = await createBrowserFfmpeg(options.directory, options.signal);

  let dur = options.durationSeconds ?? 0;
  if (!dur || dur <= 0) {
    try {
      const probed = await probeMediaWithFactory(ffmpeg, options.videoPath);
      dur = probed.duration;
    } catch {
      dur = 0;
    }
  }

  const { entries } = await files.list("exports", options.signal);
  const cached = new Set(entries.map(entry => entry.path));
  const paths: string[] = [];
  for (const fraction of REVIEW_KEYFRAME_FRACTIONS) {
    options.signal?.throwIfAborted();
    const timestampSec = dur > 0.3 ? Math.max(0, Math.min(dur - 0.08, Math.round(dur * fraction * 1000) / 1000)) : 0;
    paths.push(await cachedVideoFrame(ffmpeg, cached, {
      purpose: "review",
      versionId: options.versionId,
      videoPath: options.videoPath,
      timestampSec,
    }));
  }
  return paths;
}

/** 将多张关键帧拼成 1 张带序号标签的 3×2 网格拼图 PNG，一次视觉调用即可覆盖全片 6 帧。 */
export async function composeContactSheetBlob(
  imageUrls: readonly string[],
  labels?: readonly string[],
): Promise<Blob | null> {
  if (typeof document === "undefined" || !imageUrls.length) return null;
  const loaded: HTMLImageElement[] = [];
  for (const url of imageUrls.slice(0, 8)) {
    const img = await new Promise<HTMLImageElement | null>(resolve => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = url;
    });
    if (img) loaded.push(img);
  }
  if (!loaded.length) return null;

  const cols = loaded.length <= 4 ? 2 : 3;
  const rows = Math.ceil(loaded.length / cols);
  const first = loaded[0]!;
  const isPortrait = first.naturalHeight > first.naturalWidth;
  const cellW = isPortrait ? 320 : 420;
  const cellH = isPortrait ? 480 : 260;
  const gap = 10;
  const canvas = document.createElement("canvas");
  canvas.width = cols * cellW + (cols + 1) * gap;
  canvas.height = rows * cellH + (rows + 1) * gap;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#11161a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  loaded.forEach((img, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = gap + col * (cellW + gap);
    const y = gap + row * (cellH + gap);

    const scale = Math.max(cellW / img.naturalWidth, cellH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cellW, cellH);
    ctx.clip();
    ctx.drawImage(img, x + (cellW - drawW) / 2, y + (cellH - drawH) / 2, drawW, drawH);
    ctx.restore();

    const tag = labels?.[idx] || `#${idx + 1}`;
    ctx.font = '700 20px "PingFang SC", system-ui, sans-serif';
    const textW = ctx.measureText(tag).width;
    ctx.fillStyle = "rgba(8, 12, 16, 0.78)";
    ctx.beginPath();
    ctx.roundRect(x + 10, y + 10, textW + 20, 32, 8);
    ctx.fill();
    ctx.fillStyle = "#ffe680";
    ctx.textBaseline = "middle";
    ctx.fillText(tag, x + 20, y + 26);
  });

  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(blob), "image/png");
  });
}

/** 抽取视频末尾清晰关键帧（距结尾约 0.12s）存为指定输出路径，用于连贯接龙自动衔接下镜首帧。 */
export async function extractTailFrameForSeam(options: {
  directory: string;
  videoPath: string;
  outputPath: string;
  durationSeconds?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const ffmpeg = await createBrowserFfmpeg(options.directory, options.signal);
  let dur = options.durationSeconds ?? 0;
  if (!dur || dur <= 0) {
    try {
      const probed = await probeMediaWithFactory(ffmpeg, options.videoPath);
      dur = probed.duration;
    } catch {
      dur = 0;
    }
  }
  const ts = dur > 0.25 ? Math.max(0, Math.round((dur - 0.12) * 1000) / 1000) : 0;
  await new Promise<void>((resolve, reject) => {
    const command = ffmpeg().input(options.videoPath);
    if (ts > 0) command.inputOptions(["-ss", String(ts)]);
    command
      .outputOptions(["-frames:v", "1", "-q:v", "2"])
      .output(options.outputPath)
      .on("error", (err: unknown) => reject(err instanceof Error ? err : new Error(String(err))))
      .on("end", () => resolve())
      .run();
  });
  return options.outputPath;
}

/** 浏览器端离屏 Canvas 读取关键帧缩略像素，快速计算黑屏、过曝、静止帧与亮度跳变（纯本地零成本）。 */
async function sampleImagePixels(url: string): Promise<{ luma: number; pixels: Uint8Array } | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const pixels = new Uint8Array(size * size);
        let sum = 0;
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          const y = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
          pixels[p] = y;
          sum += y;
        }
        resolve({ luma: sum / pixels.length, pixels });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function analyzeLuminanceSamples(samples: readonly { luma: number; pixels: Uint8Array }[]): Omit<KeyframeSignalReport, "keyframes"> {
  const meanLumas = samples.map(s => Math.round(s.luma * 10) / 10);
  const blackFrameIndexes: number[] = [];
  const whiteFrameIndexes: number[] = [];
  const frameDiffs: number[] = [];

  for (let i = 0; i < samples.length; i++) {
    if (samples[i]!.luma < 14) blackFrameIndexes.push(i);
    if (samples[i]!.luma > 246) whiteFrameIndexes.push(i);
    if (i > 0) {
      const prev = samples[i - 1]!.pixels;
      const cur = samples[i]!.pixels;
      const len = Math.min(prev.length, cur.length);
      let diffSum = 0;
      for (let p = 0; p < len; p++) diffSum += Math.abs(cur[p]! - prev[p]!);
      frameDiffs.push(Math.round((diffSum / Math.max(1, len)) * 100) / 100);
    }
  }

  const isLikelyFrozen = frameDiffs.length >= 2 && frameDiffs.every(d => d < 2.2);
  const hasBrightnessJump = meanLumas.some((l, idx) => idx > 0 && Math.abs(l - meanLumas[idx - 1]!) > 88);

  return { meanLumas, frameDiffs, blackFrameIndexes, whiteFrameIndexes, isLikelyFrozen, hasBrightnessJump };
}

export async function analyzeKeyframesInBrowser(
  directory: string,
  keyframes: readonly string[],
): Promise<KeyframeSignalReport> {
  const files = useWorkspaceFiles(directory);
  const samples: { luma: number; pixels: Uint8Array }[] = [];
  for (const path of keyframes) {
    const sampled = await sampleImagePixels(files.thumbnailUrl(path, 256));
    if (sampled) samples.push(sampled);
  }
  if (!samples.length) {
    return {
      keyframes: [...keyframes],
      meanLumas: [],
      frameDiffs: [],
      blackFrameIndexes: [],
      whiteFrameIndexes: [],
      isLikelyFrozen: false,
      hasBrightnessJump: false,
    };
  }
  return {
    keyframes: [...keyframes],
    ...analyzeLuminanceSamples(samples),
  };
}

/** 汇总单镜本地技术体检（规格对齐 + 画面黑屏/静止/闪烁 + 配音时长截断 + 漏绑素材 + 接镜首帧建议）。 */
export function buildLocalShotReview(options: {
  shot: StoryShot;
  shotIndex: number;
  allShots: readonly StoryShot[];
  version: ShotVideoVersion;
  assets: readonly StoryAsset[];
  signals?: KeyframeSignalReport;
}): ShotVersionReview {
  const { shot, shotIndex, allShots, version, assets, signals } = options;
  const num = shot.shotNumber || shotIndex + 1;
  const issues: ShotReviewIssue[] = [];

  // 1. 规格核对（时长/画幅/分辨率/音轨）
  const specWarnings = inspectVideoVersion(version);
  if (specWarnings.length) {
    const fatal = specWarnings.some(w => w.includes("画幅不符") || w.includes("清晰度低于请求"));
    issues.push({
      id: `spec-${version.id}`,
      category: "spec",
      severity: fatal ? "fail" : "warn",
      title: `成片规格与申请有偏差：${specWarnings.join("、")}`,
      detail: "建议核对当前视频模型的时长、画幅与音轨支持情况；如影响成片观感可单镜重拍。",
      fixKind: "reshoot",
      fixLabel: "调整规格后重拍此镜",
    });
  }

  // 2. 关键帧信号分析（区分抽帧未完成 vs 黑屏/过曝/静止卡顿/亮度闪烁，边界瑕疵优先给零成本首尾裁切）
  const framesChecked = signals?.meanLumas.length ?? 0;
  const frameCheckIncomplete = !signals || framesChecked === 0;
  const dur = version.durationSeconds || shot.durationSeconds || 5;
  const frameTimeLabel = (idx: number) => {
    const frac = REVIEW_KEYFRAME_FRACTIONS[idx] ?? ((idx + 1) / Math.max(1, framesChecked + 1));
    return `${(dur * frac).toFixed(1)}s`;
  };

  if (frameCheckIncomplete) {
    issues.push({
      id: `incomplete-${version.id}`,
      category: "visual",
      severity: "warn",
      title: "画面抽帧检查未完成，尚未检测黑屏、静止或动作异常",
      detail: "仅核对了视频基础规格，未能完成关键帧抽样。建议点击「重检」重试，或直接播放确认画面正常。",
      fixKind: "reshoot",
      fixLabel: "如有异常可重拍此镜",
    });
  } else {
    if (signals.blackFrameIndexes.length) {
      const onlyStart = signals.blackFrameIndexes.every(i => i === 0);
      const onlyEnd = signals.blackFrameIndexes.every(i => i === framesChecked - 1);
      const timeDesc = signals.blackFrameIndexes.map(i => `#${i + 1}（约 ${frameTimeLabel(i)}）`).join("、");
      if ((onlyStart || onlyEnd) && dur >= 2.5) {
        const trimSec = Math.min(2.5, Math.max(0.8, Math.round(dur * 0.16 * 10) / 10));
        issues.push({
          id: `black-${version.id}`,
          category: "visual",
          severity: "warn",
          title: `检测到${onlyStart ? "片头" : "片尾"}疑似暗场/黑帧（${timeDesc}）`,
          detail: `中间画面正常，优先用免费首尾裁切直接剪掉${onlyStart ? "开头" : "结尾"}约 ${trimSec} 秒即可，无需花钱重拍。`,
          fixKind: "local_trim",
          fixLabel: `零成本裁掉${onlyStart ? "开头" : "结尾"} ${trimSec}s（免费）`,
          suggestedTrimStart: onlyStart ? trimSec : undefined,
          suggestedTrimEnd: onlyEnd ? trimSec : undefined,
        });
      } else {
        issues.push({
          id: `black-${version.id}`,
          category: "visual",
          severity: "fail",
          title: `检测到疑似黑屏或极暗帧（${timeDesc}）`,
          detail: "视频片段中段出现极低亮度画面，容易造成黑场断片，建议重拍并明确光线描述。",
          fixKind: "reshoot",
          fixLabel: "补足光线描述并重拍",
          suggestedPromptHint: "画面主体保持清晰可见与自然柔和补光，避免黑屏或全暗画面",
        });
      }
    }
    if (signals.whiteFrameIndexes.length) {
      const onlyStart = signals.whiteFrameIndexes.every(i => i === 0);
      const onlyEnd = signals.whiteFrameIndexes.every(i => i === framesChecked - 1);
      const timeDesc = signals.whiteFrameIndexes.map(i => `#${i + 1}（约 ${frameTimeLabel(i)}）`).join("、");
      if ((onlyStart || onlyEnd) && dur >= 2.5) {
        const trimSec = Math.min(2.5, Math.max(0.8, Math.round(dur * 0.16 * 10) / 10));
        issues.push({
          id: `white-${version.id}`,
          category: "visual",
          severity: "warn",
          title: `检测到${onlyStart ? "片头" : "片尾"}过曝白屏风险（${timeDesc}）`,
          detail: `优先尝试免费裁切掉${onlyStart ? "开头" : "结尾"} ${trimSec} 秒，不必急着重拍。`,
          fixKind: "local_trim",
          fixLabel: `零成本裁掉${onlyStart ? "开头" : "结尾"} ${trimSec}s（免费）`,
          suggestedTrimStart: onlyStart ? trimSec : undefined,
          suggestedTrimEnd: onlyEnd ? trimSec : undefined,
        });
      } else {
        issues.push({
          id: `white-${version.id}`,
          category: "visual",
          severity: "warn",
          title: `检测到局部过曝白屏风险（${timeDesc}）`,
          detail: "采样帧整体亮度偏白，建议播放确认高光是否过曝。",
          fixKind: "reshoot",
          fixLabel: "优化光影后重拍",
          suggestedPromptHint: "控制高光不过曝，保持柔和层次与自然曝光",
        });
      }
    }
    if (signals.isLikelyFrozen && !STATIC_OK_REGEX.test(shot.visual)) {
      issues.push({
        id: `frozen-${version.id}`,
        category: "visual",
        severity: "fail",
        title: "画面前中后几乎静止，可能未完成剧本动作",
        detail: "多处关键帧画面差异极小，视频可能变成了静态图。建议加强动作动词或运镜后重拍。",
        fixKind: "reshoot",
        fixLabel: "强化动作后重拍此镜",
        suggestedPromptHint: "镜头内主体动作明确连贯且有清晰位移与微表情变化，避免画面静止不动",
      });
    }
    if (signals.hasBrightnessJump && !SCENE_CUT_REGEX.test(shot.visual)) {
      issues.push({
        id: `flicker-${version.id}`,
        category: "visual",
        severity: "warn",
        title: "镜内亮度大幅跳变，存在闪烁或误切镜风险",
        detail: "建议回放确认是否存在光影闪烁或画面突然跳切。",
        fixKind: "reshoot",
        fixLabel: "稳定光影重拍此镜",
        suggestedPromptHint: "单镜头一镜到底，光线和曝光全程平稳一致，禁止中途闪烁或切镜",
      });
    }
  }

  // 3. 配音超长截断检查 → 优先给零成本本地修复「延长片尾停留」
  const actualDuration = version.durationSeconds || shot.durationSeconds;
  const totalPlayLen = seconds(actualDuration + (shot.tailHoldSeconds || 0));
  if (shot.audioDuration && shot.audioDuration > totalPlayLen + 0.05) {
    const overflow = seconds(shot.audioDuration - totalPlayLen);
    const neededHold = seconds(shot.audioDuration - actualDuration + 0.2);
    const canFixLocally = neededHold <= 5;
    issues.push({
      id: `audio-overflow-${version.id}`,
      category: "audio",
      severity: "warn",
      title: `配音比画面多出 ${overflow} 秒，尾句会被截断`,
      detail: canFixLocally
        ? `无需重拍视频！直接把片尾停留延长至 +${neededHold} 秒即可零成本完整播完配音。`
        : "配音超出较多（超过 5 秒停留上限），建议精简台词或调快配音语速。",
      fixKind: canFixLocally ? "local_hold" : "reshoot",
      fixLabel: canFixLocally ? `一键补足片尾停留 (+${neededHold}s · 免费)` : "缩短台词或重拍",
    });
  }

  // 4. 正文提及素材却未绑定参考图
  const assetNames = assets.map(a => a.name).filter(Boolean);
  if (assetNames.length) {
    const boundIds = new Set(getShotReferences(shot, assets).map(r => r.assetId).filter(Boolean));
    const unboundNames = [...new Set(Array.from(shot.visual.matchAll(assetPattern(assetNames, false)), m => m[1]!))]
      .filter(name => {
        const asset = assets.find(a => a.name === name);
        return asset && !boundIds.has(asset.id);
      });
    if (unboundNames.length) {
      issues.push({
        id: `unbound-${version.id}`,
        category: "consistency",
        severity: "warn",
        title: `本镜提到「${unboundNames.join("、")}」但未绑定参考图`,
        detail: "未绑定角色/道具参考图容易造成跨镜换脸或饰品丢失，补绑后再重拍即可锁定外观。",
        fixKind: "local_bind",
        fixLabel: "一键补绑 @素材（免费）",
      });
    }
  }

  // 5. 与上一镜衔接检查
  if (shotIndex > 0) {
    const prev = allShots[shotIndex - 1]!;
    const previousVersion = adoptedVideoVersion(prev);
    if (previousVersion && version.seamFromVersionId !== previousVersion.id && !shot.startFrame) {
      const prevRefs = new Set(getShotReferences(prev, assets).map(r => r.assetId).filter(Boolean));
      const curRefs = getShotReferences(shot, assets).filter(r => r.assetId && prevRefs.has(r.assetId));
      if (curRefs.length) {
        issues.push({
          id: `seam-${version.id}`,
          category: "seam",
          severity: "warn",
          title: `与第 ${prev.shotNumber || shotIndex} 镜连续出现「${curRefs.map(r => r.name).join("、")}」，未用前镜尾帧接戏`,
          detail: "如果播放时觉得衔接略生硬，可一键提取前镜尾帧设为本镜首帧后再局部重拍。",
          fixKind: "local_seam",
          fixLabel: "提取前镜尾帧作本镜首帧（免费）",
        });
      }
    }
  }

  const hasFail = issues.some(i => i.severity === "fail");
  const hasRealWarn = issues.some(i => i.id !== `incomplete-${version.id}`);
  const verdict: ShotVersionReview["verdict"] = hasFail
    ? "fail"
    : frameCheckIncomplete
      ? "incomplete"
      : hasRealWarn
        ? "warn"
        : "pass";
  const summary = verdict === "pass"
    ? `第 ${num} 镜技术体检通过（已检 ${framesChecked} 帧无黑屏/静止、规格对齐；动作自然度可点「AI 看帧审片」复核）`
    : verdict === "incomplete"
      ? `第 ${num} 镜未完成画面抽帧检查（仅核对基础规格），请点「重检」或人工播放确认`
      : hasFail
        ? `第 ${num} 镜发现 ${issues.filter(i => i.severity === "fail").length} 项关键缺陷，建议先看是否可裁切或局部返工`
        : `第 ${num} 镜基本可用，另有 ${issues.length} 项可优化提醒`;

  return {
    verdict,
    checkedAt: new Date().toISOString(),
    mode: "local",
    summary,
    framesChecked,
    keyframes: signals?.keyframes,
    issues,
  };
}

/** 构造 AI 视觉导演审片提示词：把 6 帧拼图（或关键帧）与角色参考图一起送给多模态模型核对一致性、动作与画面缺陷。 */
export function buildVisionReviewPrompts(options: {
  shot: StoryShot;
  shotIndex: number;
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
  keyframeCount: number;
  refLabels: readonly string[];
  contactSheetMode?: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const { shot, shotIndex, assets, production, keyframeCount, refLabels, contactSheetMode } = options;
  const num = shot.shotNumber || shotIndex + 1;
  const refs = getShotReferences(shot, assets).filter(r => r.assetId);
  const bible = formatVisualBibleCompact(resolveVisualBible(production));

  const lockLines = refs.map(r => {
    const bits = [r.lockedTraits && `不可变特征：${r.lockedTraits}`, r.description].filter(Boolean).join("；");
    return `- ${r.name}${bits ? `（${bits}）` : ""}`;
  });

  const systemPrompt = [
    "你是织梦工坊的资深成片审片导演。你将收到一段 AI 生成视频的 6 帧等距关键帧拼图（按时间顺序标号 #1～#6），以及对应的角色/道具参考图（如有）。",
    "请严格、客观地对照分镜剧本和不可变外观特征逐帧审片，重点排查：",
    "1. 【角色与道具一致性】对比参考图和不可变特征锁，主角长相、毛色/服饰、标志性饰品是否保持一致，有没有丢失、变色或换脸。",
    "2. 【动作自然度与肢体畸变】逐帧检查 #1～#6，尤其留意手部、动物翅膀/脚掌、接触物体处（如扶栏杆、拿东西）有没有多肢体、翅膀变脚掌、穿模或五官扭曲。",
    "3. 【开头有效性与节奏】#1 是否为空景/遮挡导致主角迟迟不出场；若是片头或片尾局部瑕疵，优先建议用零成本首尾裁切（trimStart/trimEnd）修剪，而不是直接重拍。",
    "4. 【视觉画风统一】色调、光影、材质是否符合全片视觉规范。",
    "仅输出纯 JSON，不要附加任何解释或前后缀：",
    `{
  "verdict": "pass|warn|fail",
  "summary": "一句直白总结这镜拍得怎么样（35字内）",
  "issues": [
    {
      "category": "consistency|visual|seam",
      "severity": "fail|warn",
      "title": "问题简述（写明帧号如：#5 帧横木上出现疑似畸变脚掌）",
      "detail": "具体观察与优先处理建议（能剪掉首尾优先建议裁切）",
      "suggestedTrimStart": 0,
      "suggestedTrimEnd": 0,
      "suggestedPromptHint": "如确需重拍，给出一句可直接追加进视频提示词的针对性纠偏指令（否则为空字符串）"
    }
  ]
}`,
    "判断标准：无明显穿帮且角色/动作自然判 pass；仅开头空白或轻微瑕疵可裁切修掉判 warn；出现主角换脸、标志饰品消失、动作未完成或明显肢体畸变判 fail。",
  ].join("\n");

  const refMapping: string[] = [];
  if (contactSheetMode) {
    refMapping.push(`{{ref 1}} = 本镜 ${keyframeCount} 帧时间序列拼图（左上起按 #1～#${keyframeCount} 对应视频 12%～90% 时刻）`);
    refLabels.forEach((label, idx) => {
      refMapping.push(`{{ref ${2 + idx}}} = 角色/素材参考图「${label}」`);
    });
  } else {
    for (let i = 0; i < keyframeCount; i++) {
      refMapping.push(`{{ref ${i + 1}}} = 视频采样帧 #${i + 1}`);
    }
    refLabels.forEach((label, idx) => {
      refMapping.push(`{{ref ${keyframeCount + idx + 1}}} = 角色/素材参考图「${label}」`);
    });
  }

  const userPrompt = [
    `正在审片：第 ${num} 镜（计划 ${shot.durationSeconds} 秒）`,
    `画风要求：${production.stylePrompt || "自然写实"}`,
    bible ? `全片视觉圣经：${bible}` : "",
    `剧本画面要求：${shot.visual}`,
    shot.shotSize || shot.cameraMove ? `景别与运镜：${[shot.shotSize, shot.cameraMove].filter(Boolean).join(" · ")}` : "",
    shot.continuityNote ? `本镜剧情状态要求：${shot.continuityNote}` : "",
    lockLines.length ? `核心主体与不可变特征锁：\n${lockLines.join("\n")}` : "",
    "",
    "【随附图片说明】",
    ...refMapping,
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt };
}

function extractJsonObject(raw: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced ? fenced[1]! : raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) return candidate.slice(start, end + 1);
  return candidate;
}

/** 解析 AI 视觉审片 JSON 并与本地技术体检问题合并，输出完整可操作审片结论。 */
export function mergeVisionReviewResult(
  rawText: string,
  localReview: ShotVersionReview,
): ShotVersionReview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(rawText));
  } catch {
    throw new Error("视觉审片模型返回格式异常，请确认所选模型支持图片理解后重试。");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("视觉审片结果为空");
  }
  const obj = parsed as { verdict?: unknown; summary?: unknown; issues?: unknown };
  const rawIssues = Array.isArray(obj.issues) ? obj.issues : [];
  const visionIssues: ShotReviewIssue[] = [];

  for (let i = 0; i < rawIssues.length; i++) {
    const item = rawIssues[i];
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.trim() : "";
    if (!title) continue;
    const category = o.category === "consistency" || o.category === "seam" ? o.category : "visual";
    const severity = o.severity === "fail" ? "fail" : "warn";
    const suggestedPromptHint = typeof o.suggestedPromptHint === "string" && o.suggestedPromptHint.trim()
      ? o.suggestedPromptHint.trim()
      : undefined;
    const rawTrimStart = typeof o.suggestedTrimStart === "number" && Number.isFinite(o.suggestedTrimStart) && o.suggestedTrimStart > 0
      ? Math.min(4, Math.round(o.suggestedTrimStart * 10) / 10)
      : undefined;
    const rawTrimEnd = typeof o.suggestedTrimEnd === "number" && Number.isFinite(o.suggestedTrimEnd) && o.suggestedTrimEnd > 0
      ? Math.min(4, Math.round(o.suggestedTrimEnd * 10) / 10)
      : undefined;
    const canLocalTrim = !!(rawTrimStart || rawTrimEnd);
    visionIssues.push({
      id: `vision-${i}-${crypto.randomUUID().slice(0, 6)}`,
      category,
      severity,
      title,
      detail: typeof o.detail === "string" && o.detail.trim() ? o.detail.trim() : "建议先看能否免费首尾裁切，或结合参考图局部重拍此镜。",
      fixKind: canLocalTrim ? "local_trim" : "reshoot",
      fixLabel: canLocalTrim
        ? `零成本裁切（${[rawTrimStart && `开头-${rawTrimStart}s`, rawTrimEnd && `结尾-${rawTrimEnd}s`].filter(Boolean).join(" / ")} · 免费）`
        : suggestedPromptHint
          ? "按导演建议重拍此镜"
          : "局部重拍此镜",
      suggestedPromptHint,
      suggestedTrimStart: rawTrimStart,
      suggestedTrimEnd: rawTrimEnd,
    });
  }

  // 合并：过滤掉已由视觉模型完成抽帧检查覆盖的 incomplete 提醒，保留其余规格/配音/绑图/接镜问题 + 视觉发现
  const retainedLocal = localReview.issues.filter(item => !item.id.startsWith("incomplete-"));
  const mergedIssues = [...visionIssues, ...retainedLocal];
  const aiVerdict = obj.verdict === "fail" || obj.verdict === "warn" || obj.verdict === "pass" ? obj.verdict : "pass";
  const hasFail = aiVerdict === "fail" || mergedIssues.some(item => item.severity === "fail");
  const hasWarn = aiVerdict === "warn" || mergedIssues.length > 0;
  const verdict: ShotVersionReview["verdict"] = hasFail ? "fail" : hasWarn ? "warn" : "pass";

  return {
    verdict,
    checkedAt: new Date().toISOString(),
    mode: "vision",
    summary: typeof obj.summary === "string" && obj.summary.trim() ? obj.summary.trim() : localReview.summary,
    framesChecked: localReview.keyframes?.length ?? localReview.framesChecked,
    keyframes: localReview.keyframes,
    issues: mergedIssues,
  };
}
