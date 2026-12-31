import type { ExportResolutionPreset, ExportTimelinePlan } from "./dramaEngine";

export type TitleCardStyle = "none" | "cinema_gold" | "minimal_white" | "warm_story";
export type SubtitleBurnStyle = "none" | "cinema_clean" | "douyin_pop" | "soft_pill";
export type TransitionStyle = "cut" | "fade" | "fadeblack";
export type BgmMoodPreset = "none" | "warm_healing" | "cinematic_mood" | "light_comedy" | "custom";

export type ExportPackagingOptions = {
  titleStyle: TitleCardStyle;
  titleText: string;
  subtitleText: string;
  titleDurationSeconds: number;
  subtitleBurnStyle: SubtitleBurnStyle;
  smartCuts?: boolean;
  transition: TransitionStyle;
  transitionDurationSeconds: number;
  bgmMood: BgmMoodPreset;
  customBgmPath?: string;
  bgmVolume: number;
  bgmDucking: boolean;
  loudnorm: boolean;
};

export const defaultExportPackaging = (title = ""): ExportPackagingOptions => ({
  titleStyle: "cinema_gold",
  titleText: title.trim() || "织梦短片",
  subtitleText: "",
  titleDurationSeconds: 2.6,
  subtitleBurnStyle: "cinema_clean",
  transition: "fade",
  transitionDurationSeconds: 0.45,
  bgmMood: "warm_healing",
  bgmVolume: 0.22,
  bgmDucking: true,
  loudnorm: true,
});

export const TITLE_STYLE_LABELS: Record<TitleCardStyle, string> = {
  none: "不加片头大字",
  cinema_gold: "黑金电影大字",
  minimal_white: "极简白字大片",
  warm_story: "治愈暖调标题卡",
};

export const SUBTITLE_STYLE_LABELS: Record<SubtitleBurnStyle, string> = {
  none: "仅外挂 .srt（画面无字）",
  cinema_clean: "电影白字黑描边（烧录）",
  douyin_pop: "爆款亮黄描边（烧录）",
  soft_pill: "半透明黑底胶囊（烧录）",
};

export const TRANSITION_LABELS: Record<TransitionStyle, string> = {
  cut: "硬切（干净利落）",
  fade: "柔和叠化（推荐）",
  fadeblack: "黑场淡入淡出",
};

export const BGM_MOOD_LABELS: Record<BgmMoodPreset, string> = {
  none: "不加背景音乐",
  warm_healing: "内置 · 治愈暖调氛围",
  cinematic_mood: "内置 · 电影深邃氛围",
  light_comedy: "内置 · 轻快趣味节奏",
  custom: "上传本地音乐 (.mp3/.wav)",
};

const CJK_FONT_STACK = `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`;

function parseResolution(resolution: ExportResolutionPreset): [number, number] {
  const [w, h] = resolution.split("x").map(Number);
  return [w || 1080, h || 1920];
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n").map(line => line.trim()).filter(Boolean);
  const lines: string[] = [];
  for (const para of paragraphs) {
    let current = "";
    for (const ch of Array.from(para)) {
      const next = current + ch;
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

// 双行标题优先按词换行，避免第二行只剩一两个字。手动换行按原样保留。
function balanceTitle(ctx: CanvasRenderingContext2D, text: string, lines: string[], maxWidth: number) {
  if (lines.length !== 2 || text.includes("\n") || !Intl.Segmenter) return lines;
  let best = lines;
  let difference = Infinity;
  for (const { index } of new Intl.Segmenter("zh", { granularity: "word" }).segment(text)) {
    const first = text.slice(0, index).trim();
    const last = text.slice(index).trim();
    if (!first || !last || /^[，。！？、；：,.!?”」》]/.test(last) || /[“「《]$/.test(first)) continue;
    const a = ctx.measureText(first).width;
    const b = ctx.measureText(last).width;
    if (Math.max(a, b) > maxWidth || Math.abs(a - b) >= difference) continue;
    difference = Math.abs(a - b);
    best = [first, last];
  }
  return best;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) reject(new Error("无法生成叠加层 PNG"));
      else resolve(blob);
    }, "image/png");
  });
}

/** 在画面上方绘制透明片头，给中央的主体和底部字幕留出空间。 */
export async function renderTitleOverlayPng(options: {
  resolution: ExportResolutionPreset;
  style: Exclude<TitleCardStyle, "none">;
  title: string;
  subtitle?: string;
}): Promise<Blob> {
  const [width, height] = parseResolution(options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建片头标题画布");

  ctx.clearRect(0, 0, width, height);
  const isVertical = height > width;
  const centerX = width / 2;
  const centerY = height * (isVertical ? 0.19 : 0.21);
  const title = options.title.trim().replace(/\s+/g, " ") || "织梦短片";
  const maxWidth = width * 0.82;
  let baseSize = Math.round(isVertical ? width * 0.078 : height * 0.08);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${baseSize}px ${CJK_FONT_STACK}`;
  let titleLines = wrapTextLines(ctx, title, maxWidth);
  while (titleLines.length > 2 && baseSize > 12) {
    baseSize -= 2;
    ctx.font = `700 ${baseSize}px ${CJK_FONT_STACK}`;
    titleLines = wrapTextLines(ctx, title, maxWidth);
  }
  titleLines = balanceTitle(ctx, title, titleLines, maxWidth);
  const lineHeight = baseSize * 1.24;
  const startY = centerY - ((titleLines.length - 1) * lineHeight) / 2;

  const shade = ctx.createLinearGradient(0, 0, 0, height * (isVertical ? 0.39 : 0.48));
  shade.addColorStop(0, "rgba(12, 10, 8, 0.45)");
  shade.addColorStop(0.48, "rgba(12, 10, 8, 0.32)");
  shade.addColorStop(1, "rgba(12, 10, 8, 0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  if (options.style === "cinema_gold") {
    const grad = ctx.createLinearGradient(0, startY - baseSize * 0.6, 0, startY + titleLines.length * lineHeight);
    grad.addColorStop(0, "#fff5cc");
    grad.addColorStop(0.48, "#f2c66d");
    grad.addColorStop(1, "#b87a24");
    ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    ctx.lineWidth = Math.max(4, Math.round(baseSize * 0.06));
    ctx.strokeStyle = "rgba(42, 24, 6, 0.78)";
    ctx.fillStyle = grad;
    titleLines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.strokeText(line, centerX, y);
      ctx.fillText(line, centerX, y);
    });
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    // 装饰金细线
    const lineY = startY + (titleLines.length - 0.5) * lineHeight + baseSize * 0.25;
    ctx.fillStyle = "rgba(242, 198, 109, 0.85)";
    ctx.fillRect(centerX - width * 0.14, lineY, width * 0.28, 3);
  } else {
    const warm = options.style === "warm_story";
    ctx.shadowColor = warm ? "rgba(50, 26, 6, 0.8)" : "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = baseSize * 0.18;
    ctx.shadowOffsetY = baseSize * 0.05;
    ctx.fillStyle = warm ? "#fff3d5" : "#ffffff";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, baseSize * 0.032);
    ctx.strokeStyle = warm ? "rgba(82, 45, 12, 0.58)" : "rgba(0, 0, 0, 0.4)";
    titleLines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.strokeText(line, centerX, y);
      ctx.fillText(line, centerX, y);
    });
  }

  if (options.subtitle?.trim()) {
    const subSize = Math.round(baseSize * 0.42);
    ctx.font = `500 ${subSize}px ${CJK_FONT_STACK}`;
    ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
    ctx.shadowBlur = subSize * 0.2;
    ctx.shadowOffsetY = subSize * 0.08;
    ctx.fillStyle = "#fff";
    const subY = startY + (titleLines.length - 0.5) * lineHeight + baseSize * (options.style === "cinema_gold" ? 0.75 : 0.38);
    ctx.fillText(options.subtitle.trim(), centerX, subY, maxWidth);
  }

  return canvasToPngBlob(canvas);
}

/** 在浏览器 Canvas 绘制单句烧录字幕透明 PNG（支持电影白字/爆款亮黄/黑底胶囊）。 */
export async function renderSubtitleOverlayPng(options: {
  resolution: ExportResolutionPreset;
  style: Exclude<SubtitleBurnStyle, "none">;
  text: string;
}): Promise<Blob> {
  const [width, height] = parseResolution(options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建字幕画布");

  ctx.clearRect(0, 0, width, height);
  const isVertical = height > width;
  const fontSize = isVertical ? Math.round(width * 0.044) : Math.round(height * 0.046);
  ctx.font = `600 ${fontSize}px ${CJK_FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapTextLines(ctx, options.text, width * 0.84).slice(0, 3);
  const lineHeight = fontSize * 1.32;
  const bottomMargin = isVertical ? height * 0.14 : height * 0.095;
  const blockHeight = lines.length * lineHeight;
  const startY = height - bottomMargin - blockHeight + lineHeight / 2;
  const centerX = width / 2;

  if (options.style === "soft_pill") {
    const maxW = Math.max(...lines.map(line => ctx.measureText(line).width));
    const padX = Math.round(fontSize * 0.6);
    const padY = Math.round(fontSize * 0.34);
    const boxW = Math.min(width * 0.9, maxW + padX * 2);
    const boxH = blockHeight + padY * 2;
    ctx.fillStyle = "rgba(10, 14, 18, 0.72)";
    ctx.beginPath();
    ctx.roundRect(centerX - boxW / 2, startY - lineHeight / 2 - padY, boxW, boxH, 14);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    lines.forEach((line, idx) => ctx.fillText(line, centerX, startY + idx * lineHeight));
  } else if (options.style === "douyin_pop") {
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(6, Math.round(fontSize * 0.16));
    ctx.strokeStyle = "#111111";
    ctx.fillStyle = "#ffe44d";
    ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.strokeText(line, centerX, y);
      ctx.fillText(line, centerX, y);
    });
  } else {
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.11));
    ctx.strokeStyle = "rgba(0, 0, 0, 0.82)";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.strokeText(line, centerX, y);
      ctx.fillText(line, centerX, y);
    });
  }

  return canvasToPngBlob(canvas);
}

/** 生成免版权柔和氛围 BGM（纯 PCM WAV 合成，零外部下载与版权风险，支持治愈暖调/电影深邃/轻快趣味）。 */
export function synthesizeAmbientBgmWav(
  mood: Exclude<BgmMoodPreset, "none" | "custom">,
  durationSeconds: number,
  sampleRate = 22050,
): Uint8Array {
  const totalSec = Math.max(4, Math.min(240, Math.ceil(durationSeconds) + 2));
  const numSamples = totalSec * sampleRate;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono (FFmpeg upmixes cleanly to stereo)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  // 和弦进行频率表（Hz）
  const progressions: Record<typeof mood, { chordSec: number; chords: number[][]; pulseHz: number }> = {
    warm_healing: {
      chordSec: 4,
      pulseHz: 0.5,
      chords: [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G
      ],
    },
    cinematic_mood: {
      chordSec: 5,
      pulseHz: 0.25,
      chords: [
        [146.83, 220.0, 261.63, 329.63], // Dm9
        [116.54, 174.61, 220.0, 293.66], // Bbmaj7
        [130.81, 196.0, 246.94, 329.63], // Cmaj7
        [110.0, 164.81, 220.0, 261.63], // Am
      ],
    },
    light_comedy: {
      chordSec: 2,
      pulseHz: 2.0,
      chords: [
        [261.63, 329.63, 392.0], // C
        [293.66, 349.23, 440.0], // Dm
        [196.0, 246.94, 293.66], // G
        [261.63, 329.63, 392.0], // C
      ],
    },
  };

  const preset = progressions[mood];
  const fadeInSec = Math.min(1.5, totalSec * 0.2);
  const fadeOutSec = Math.min(2.0, totalSec * 0.25);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / preset.chordSec) % preset.chords.length;
    const localT = t % preset.chordSec;
    const chord = preset.chords[chordIdx]!;

    // 和弦切换包络，平滑无爆音
    const chordEnv = Math.min(1, localT / 0.35) * Math.min(1, (preset.chordSec - localT) / 0.35);
    const pulse = mood === "light_comedy"
      ? 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * preset.pulseHz * t)), 2)
      : 0.8 + 0.2 * Math.sin(2 * Math.PI * preset.pulseHz * t);

    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const f = chord[n]!;
      const weight = n === 0 ? 0.34 : 0.22;
      sample += Math.sin(2 * Math.PI * f * t) * weight;
      sample += Math.sin(2 * Math.PI * f * 2 * t) * weight * 0.16;
    }

    const masterEnv = Math.min(1, t / fadeInSec) * Math.min(1, (totalSec - t) / fadeOutSec);
    const clamped = Math.max(-0.92, Math.min(0.92, sample * chordEnv * pulse * masterEnv * 0.55));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return new Uint8Array(buffer);
}

export type CoverAspectPreset = "9:16" | "3:4" | "1:1" | "16:9";
export type CoverTextPlacement = "top" | "bottom" | "upper_left";

export const COVER_ASPECT_DIMENSIONS: Record<CoverAspectPreset, { width: number; height: number; label: string; platformHint: string }> = {
  "9:16": { width: 1080, height: 1920, label: "9:16 竖屏", platformHint: "抖音 / 视频号 / 快手" },
  "3:4": { width: 1080, height: 1440, label: "3:4 信息流", platformHint: "小红书 / 推荐流卡片" },
  "1:1": { width: 1080, height: 1080, label: "1:1 方图", platformHint: "合集封面 / 分享缩略图" },
  "16:9": { width: 1920, height: 1080, label: "16:9 横屏", platformHint: "B站 / YouTube" },
};

/**
 * 发布级智能封面渲染：按目标发布比例（9:16 / 3:4 / 1:1 / 16:9）独立重排版，
 * 标题按选择的位置排版。横竖画面相差过大时默认保留全图，用柔焦背景填充空白。
 */
export async function renderSmartCoverPng(options: {
  aspect: CoverAspectPreset;
  titleStyle: Exclude<TitleCardStyle, "none">;
  headline: string;
  subline?: string;
  placement?: CoverTextPlacement;
  keepWholeFrame?: boolean;
  backgroundUrl?: string;
}): Promise<Blob> {
  const { width, height } = COVER_ASPECT_DIMENSIONS[options.aspect];
  const placement: CoverTextPlacement = options.placement ?? "bottom";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建封面画布");

  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, "#10232b");
  bgGrad.addColorStop(0.55, "#1b3a44");
  bgGrad.addColorStop(1, "#0d161b");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  if (options.backgroundUrl) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("封面底图加载失败，请换一张画面或重新选帧"));
      el.src = options.backgroundUrl!;
    });
    const scaleX = width / img.naturalWidth;
    const scaleY = height / img.naturalHeight;
    const fillScale = Math.max(scaleX, scaleY);
    const fitScale = Math.min(scaleX, scaleY);
    const keepWholeFrame = options.keepWholeFrame ?? (fillScale / fitScale > 1.8);
    const scale = keepWholeFrame ? fitScale : fillScale;
    if (keepWholeFrame && fillScale > fitScale) {
      const backdropW = img.naturalWidth * fillScale * 1.15;
      const backdropH = img.naturalHeight * fillScale * 1.15;
      ctx.save();
      ctx.filter = "blur(38px) brightness(0.64)";
      ctx.drawImage(img, (width - backdropW) / 2, (height - backdropH) / 2, backdropW, backdropH);
      ctx.restore();
    }
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const verticalBias = keepWholeFrame ? 0.5 : 0.42;
    ctx.drawImage(img, (width - drawW) / 2, (height - drawH) * verticalBias, drawW, drawH);
  }

  const headline = options.headline.trim();
  if (!headline) return canvasToPngBlob(canvas);

  // 根据排字区域绘制柔和方向性暗角，确保标题高对比可读且画面主体通透
  const scrim = ctx.createLinearGradient(0, 0, 0, height);
  if (placement === "top" || placement === "upper_left") {
    scrim.addColorStop(0, "rgba(8, 12, 16, 0.58)");
    scrim.addColorStop(0.38, "rgba(8, 12, 16, 0.16)");
    scrim.addColorStop(0.75, "rgba(8, 12, 16, 0.05)");
    scrim.addColorStop(1, "rgba(8, 12, 16, 0.28)");
  } else {
    scrim.addColorStop(0, "rgba(8, 12, 16, 0.16)");
    scrim.addColorStop(0.55, "rgba(8, 12, 16, 0.08)");
    scrim.addColorStop(0.78, "rgba(8, 12, 16, 0.45)");
    scrim.addColorStop(1, "rgba(8, 12, 16, 0.72)");
  }
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);

  const isSquare = options.aspect === "1:1";
  const isLandscape = options.aspect === "16:9";
  let baseSize = isLandscape
    ? Math.round(height * 0.105)
    : isSquare
      ? Math.round(width * 0.092)
      : Math.round(width * 0.098);

  ctx.font = `700 ${baseSize}px ${CJK_FONT_STACK}`;
  const maxTextWidth = placement === "upper_left" ? width * 0.72 : width * 0.84;
  // 长标题按比例缩小到两行，避免丢掉最后几个字。
  let lines = wrapTextLines(ctx, headline, maxTextWidth);
  while (lines.length > 2 && baseSize > 32) {
    baseSize -= 2;
    ctx.font = `700 ${baseSize}px ${CJK_FONT_STACK}`;
    lines = wrapTextLines(ctx, headline, maxTextWidth);
  }
  lines = balanceTitle(ctx, headline, lines, maxTextWidth);
  const lineHeight = baseSize * 1.25;

  const anchorX = placement === "upper_left" ? Math.round(width * 0.09) : width / 2;
  ctx.textAlign = placement === "upper_left" ? "left" : "center";
  ctx.textBaseline = "middle";

  // 针对不同比例留出平台安全区（避开顶部状态栏与底部操作区）
  let startY: number;
  if (placement === "top" || placement === "upper_left") {
    const topRatio = options.aspect === "9:16" ? 0.16 : 0.15;
    startY = height * topRatio + baseSize * 0.5;
  } else {
    const bottomRatio = options.aspect === "9:16" ? 0.79 : options.aspect === "3:4" ? 0.80 : 0.79;
    const bottomLimit = height * 0.94 - (lines.length - 1) * lineHeight - (options.subline?.trim() ? baseSize * 1.6 : baseSize * 0.6);
    startY = Math.min(height * bottomRatio - ((lines.length - 1) * lineHeight) / 2, bottomLimit);
  }

  // 精致排字：使用细腻描边+柔和投影（不用厚重白框挡住画面）
  ctx.save();
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(0, 0, 0, 0.46)";
  ctx.shadowBlur = Math.round(baseSize * 0.2);
  ctx.shadowOffsetY = Math.round(baseSize * 0.06);

  if (options.titleStyle === "cinema_gold") {
    const grad = ctx.createLinearGradient(0, startY - baseSize * 0.6, 0, startY + lines.length * lineHeight);
    grad.addColorStop(0, "#fff8dc");
    grad.addColorStop(0.5, "#f5cc74");
    grad.addColorStop(1, "#cf8f2e");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "rgba(18, 12, 6, 0.82)";
    ctx.lineWidth = Math.max(5, Math.round(baseSize * 0.075));
  } else if (options.titleStyle === "warm_story") {
    ctx.fillStyle = "#fff4df";
    ctx.strokeStyle = "rgba(56, 32, 16, 0.86)";
    ctx.lineWidth = Math.max(2, Math.round(baseSize * 0.034));
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(10, 14, 18, 0.75)";
    ctx.lineWidth = Math.max(2, Math.round(baseSize * 0.026));
  }

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;
    ctx.strokeText(line, anchorX, y);
    ctx.fillText(line, anchorX, y);
  });

  const subline = options.subline?.trim();
  if (subline) {
    const subSize = Math.round(baseSize * 0.36);
    ctx.font = `600 ${subSize}px ${CJK_FONT_STACK}`;
    ctx.lineWidth = Math.max(3, Math.round(subSize * 0.1));
    ctx.strokeStyle = "rgba(10, 14, 18, 0.75)";
    ctx.fillStyle = options.titleStyle === "cinema_gold" ? "#f7e5bc" : "rgba(255, 255, 255, 0.94)";
    const subY = startY + lines.length * lineHeight + subSize * 0.35;
    ctx.strokeText(subline, anchorX, subY, maxTextWidth);
    ctx.fillText(subline, anchorX, subY, maxTextWidth);
  }
  ctx.restore();

  return canvasToPngBlob(canvas);
}

/** 把一帧底图（或电影暗底）与片头大字风格合成为 1080p 发布级封面图 PNG（横/竖/方全支持）。 */
export async function renderCoverImagePng(options: {
  resolution: ExportResolutionPreset;
  titleStyle: TitleCardStyle;
  title: string;
  subtitle?: string;
  placement?: CoverTextPlacement;
  backgroundUrl?: string;
}): Promise<Blob> {
  const [width, height] = parseResolution(options.resolution);
  const aspect: CoverAspectPreset = width > height ? "16:9" : width === height ? "1:1" : "9:16";
  return renderSmartCoverPng({
    aspect,
    titleStyle: options.titleStyle === "none" ? "minimal_white" : options.titleStyle,
    headline: options.title,
    subline: options.subtitle,
    placement: options.placement ?? "bottom",
    backgroundUrl: options.backgroundUrl,
  });
}

/** 生成兼容剪映草稿（pyJianYingDraft / JianyingPro）结构的全轨道 draft_content.json 与 draft_meta_info.json。 */
export function buildFullJianYingDraftPackage(options: {
  title: string;
  plan: ExportTimelinePlan;
  resolution: ExportResolutionPreset;
  bgmPath?: string;
  titleText?: string;
  titleDurationSeconds?: number;
}) {
  const [width, height] = parseResolution(options.resolution);
  const toUs = (sec: number) => Math.max(0, Math.round(sec * 1_000_000));
  const draftId = crypto.randomUUID().toUpperCase();
  const totalUs = toUs(options.plan.totalSeconds);

  const videoMaterials: Record<string, unknown>[] = [];
  const audioMaterials: Record<string, unknown>[] = [];
  const textMaterials: Record<string, unknown>[] = [];
  const videoSegments: Record<string, unknown>[] = [];
  const voiceSegments: Record<string, unknown>[] = [];
  const bgmSegments: Record<string, unknown>[] = [];
  const textSegments: Record<string, unknown>[] = [];

  for (let i = 0; i < options.plan.readyClips.length; i++) {
    const clip = options.plan.readyClips[i]!;
    const vMatId = crypto.randomUUID().toUpperCase();
    const startUs = toUs(clip.startSeconds);
    const durUs = toUs(clip.effectiveSeconds);

    videoMaterials.push({
      id: vMatId,
      type: "video",
      path: clip.videoPath,
      material_name: clip.label,
      duration: toUs(clip.videoDuration || clip.effectiveSeconds),
      width,
      height,
    });
    videoSegments.push({
      id: crypto.randomUUID().toUpperCase(),
      material_id: vMatId,
      source_timerange: { start: toUs(clip.trimStartSeconds || 0), duration: toUs(clip.effectiveSeconds - (clip.tailHoldSeconds || 0)) },
      target_timerange: { start: startUs, duration: durUs },
      volume: 1.0,
      visible: true,
    });

    if (clip.audioPath) {
      const aMatId = crypto.randomUUID().toUpperCase();
      const aDurUs = toUs(clip.audioDuration || clip.effectiveSeconds);
      audioMaterials.push({
        id: aMatId,
        type: "extract_music",
        path: clip.audioPath,
        name: `${clip.label}-配音`,
        duration: aDurUs,
      });
      voiceSegments.push({
        id: crypto.randomUUID().toUpperCase(),
        material_id: aMatId,
        source_timerange: { start: 0, duration: aDurUs },
        target_timerange: { start: startUs, duration: Math.min(durUs, aDurUs) },
        volume: 1.0,
        visible: true,
      });
    }

  }

  for (const cue of options.plan.subtitles) {
    const tMatId = crypto.randomUUID().toUpperCase();
    textMaterials.push({
      id: tMatId, type: "subtitle", content: JSON.stringify({ text: cue.text }),
    });
    textSegments.push({
      id: crypto.randomUUID().toUpperCase(), material_id: tMatId,
      target_timerange: { start: toUs(cue.start), duration: toUs(cue.end - cue.start) },
      visible: true,
    });
  }

  if (options.titleText?.trim() && (options.titleDurationSeconds ?? 0) > 0) {
    const titleMatId = crypto.randomUUID().toUpperCase();
    textMaterials.push({
      id: titleMatId,
      type: "text",
      content: JSON.stringify({ text: options.titleText.trim() }),
    });
    textSegments.unshift({
      id: crypto.randomUUID().toUpperCase(),
      material_id: titleMatId,
      target_timerange: { start: 0, duration: Math.min(totalUs, toUs(options.titleDurationSeconds!)) },
      visible: true,
    });
  }

  if (options.bgmPath) {
    const bgmMatId = crypto.randomUUID().toUpperCase();
    audioMaterials.push({
      id: bgmMatId,
      type: "music",
      path: options.bgmPath,
      name: "背景音乐 BGM",
      duration: totalUs,
    });
    bgmSegments.push({
      id: crypto.randomUUID().toUpperCase(),
      material_id: bgmMatId,
      source_timerange: { start: 0, duration: totalUs },
      target_timerange: { start: 0, duration: totalUs },
      volume: 0.25,
      visible: true,
    });
  }

  const tracks: Record<string, unknown>[] = [
    { id: crypto.randomUUID().toUpperCase(), type: "video", segments: videoSegments },
  ];
  if (voiceSegments.length) {
    tracks.push({ id: crypto.randomUUID().toUpperCase(), type: "audio", name: "配音轨", segments: voiceSegments });
  }
  if (bgmSegments.length) {
    tracks.push({ id: crypto.randomUUID().toUpperCase(), type: "audio", name: "BGM轨", segments: bgmSegments });
  }
  if (textSegments.length) {
    tracks.push({ id: crypto.randomUUID().toUpperCase(), type: "text", name: "标题与字幕轨", segments: textSegments });
  }

  const draftContent = {
    id: draftId,
    name: options.title,
    generator: "DreamLoom 织梦工坊",
    version: 360000,
    fps: 30,
    duration: totalUs,
    canvas_config: { width, height, ratio: "original" },
    materials: {
      videos: videoMaterials,
      audios: audioMaterials,
      texts: textMaterials,
    },
    tracks,
    missingShots: options.plan.missingLabels,
  };

  const nowUs = Date.now() * 1000;
  const draftMeta = {
    draft_id: draftId,
    draft_name: options.title,
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_duration: totalUs,
    draft_fold_path: "",
    draft_root_path: "",
    draft_removable_storage_device: "",
  };

  return { draftContent, draftMeta };
}
