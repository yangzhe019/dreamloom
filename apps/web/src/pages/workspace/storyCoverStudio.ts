import { createBrowserFfmpeg } from "@toonflow/nodes-scaffold/nodeFfmpeg";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { adoptedVideoVersion, formatSimpleShotCaption, voiceLines, type StoryShot } from "./localStory";
import { cachedVideoFrame, probeMediaWithFactory } from "./dramaExport";
import { composeContactSheetBlob } from "./storyReview";
import type { CoverTextPlacement, TitleCardStyle } from "./storyPackaging";

export type CoverCandidateFrame = {
  index: number;
  shotId: string;
  shotNumber: number;
  timestampSec: number;
  path: string;
  /** 综合画面质量分（亮度适中 + 细节清晰度） */
  score: number;
  /** 画面色彩丰富度（0-40），辅助评选“视觉效果最好” */
  colorfulness?: number;
  /** 左右双主体构图均衡度（0-25），辅助识别双角色对视/互动等“故事感最强”构图 */
  dualSubjectBalance?: number;
  /** 根据上下半区像素复杂度推荐的安全放字区域（哪边干净放哪边） */
  recommendedPlacement: CoverTextPlacement;
  meanLuma: number;
};

export type SmartCoverOption = {
  id: string;
  badge: string;
  frameIndex: number;
  framePath: string;
  headline: string;
  subline: string;
  placement: CoverTextPlacement;
  style: Exclude<TitleCardStyle, "none">;
  reason: string;
};

export type PublishCopyPack = {
  publishTitle: string;
  publishDescription: string;
  hashtags: string[];
};

export type SmartCoverStudioBundle = {
  candidates: CoverCandidateFrame[];
  options: SmartCoverOption[];
  publishCopy: PublishCopyPack;
  source: "local" | "vision";
};

async function scoreFrameInBrowser(url: string): Promise<{
  score: number;
  meanLuma: number;
  colorfulness: number;
  dualSubjectBalance: number;
  recommendedPlacement: CoverTextPlacement;
} | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return null;
  }
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const scale = Math.min(1, 384 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(3, Math.round(img.naturalWidth * scale));
        const h = Math.max(3, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const luma = new Float32Array(w * h);
        let sum = 0;
        let satSum = 0;
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          const r = data[i]!;
          const g = data[i + 1]!;
          const b = data[i + 2]!;
          const y = 0.299 * r + 0.587 * g + 0.114 * b;
          luma[p] = y;
          sum += y;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          satSum += maxC > 10 ? (maxC - minC) / maxC : 0;
        }
        const meanLuma = sum / luma.length;
        const colorfulness = Math.round(Math.min(40, (satSum / luma.length) * 65));

        // 用中部的高频细节与边缘强度之比评估对焦，同时测算左右主体的对称细节分布以识别双人/双角色互动画面。
        let focusEdge = 0;
        let focusDetail = 0;
        let focusPixels = 0;
        let leftFocusEdge = 0;
        let rightFocusEdge = 0;
        let topEdge = 0;
        let bottomEdge = 0;
        const topCut = Math.floor(h * 0.30);
        const bottomCut = Math.floor(h * 0.70);
        const midX = w * 0.5;

        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            const gx = Math.abs(luma[idx + 1]! - luma[idx - 1]!);
            const gy = Math.abs(luma[idx + w]! - luma[idx - w]!);
            const grad = gx + gy;
            if (x >= w * 0.18 && x < w * 0.82 && y >= h * 0.18 && y < h * 0.82) {
              const detail = Math.abs(4 * luma[idx]! - luma[idx + 1]! - luma[idx - 1]! - luma[idx + w]! - luma[idx - w]!);
              const capped = Math.min(grad, 80);
              focusEdge += capped;
              focusDetail += Math.min(detail, 40);
              focusPixels++;
              if (x < midX) leftFocusEdge += capped;
              else rightFocusEdge += capped;
            }
            if (y < topCut) topEdge += grad;
            else if (y >= bottomCut) bottomEdge += grad;
          }
        }

        const contrast = focusEdge / Math.max(1, focusPixels);
        const sharpness = Math.min(1, focusDetail / Math.max(focusEdge, focusPixels * 4));
        const lumaPenalty = Math.abs(meanLuma - 128) * 0.12 + Math.max(0, 55 - meanLuma, meanLuma - 205) * 1.6;
        const score = Math.max(1, Math.round(sharpness * 80 + Math.min(20, contrast) - lumaPenalty));
        const sideRatio = Math.min(leftFocusEdge, rightFocusEdge) / Math.max(1, Math.max(leftFocusEdge, rightFocusEdge));
        const dualSubjectBalance = contrast >= 8 ? Math.round(sideRatio * 25) : 0;
        // 哪半区边缘纹理更干净、空白更多，就把标题放哪边，避免遮挡主体
        const recommendedPlacement: CoverTextPlacement = topEdge < bottomEdge * 0.92 ? "top" : "bottom";
        resolve({ score, meanLuma: Math.round(meanLuma), colorfulness, dualSubjectBalance, recommendedPlacement });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * 按段落分配六次取样，保留首尾两段，短片段也只从剪辑保留区间取帧。
 */
export async function extractCoverCandidates(options: {
  directory: string;
  shots: readonly StoryShot[];
  signal?: AbortSignal;
}): Promise<CoverCandidateFrame[]> {
  const ready = options.shots
    .map((shot, idx) => ({ shot, shotNumber: shot.shotNumber || idx + 1, version: adoptedVideoVersion(shot) }))
    .filter((item): item is { shot: StoryShot; shotNumber: number; version: NonNullable<ReturnType<typeof adoptedVideoVersion>> } => !!item.version?.path);

  if (!ready.length) return [];

  const files = useWorkspaceFiles(options.directory);
  await files.mkdir("exports").catch(() => {});
  const ffmpeg = await createBrowserFfmpeg(options.directory, options.signal);

  // 为每段构建时间采样点（总计最多 6 张候选帧，优先覆盖不同段落的中段与高光时刻）
  const targets: { shot: StoryShot; shotNumber: number; videoPath: string; versionId: string; timestampSec: number }[] = [];
  const sampled = ready.length <= 6 ? ready : Array.from({ length: 6 }, (_, i) =>
    ready[Math.round(i * (ready.length - 1) / 5)]!);
  for (const [index, item] of sampled.entries()) {
    options.signal?.throwIfAborted();
    const count = Math.round((index + 1) * 6 / sampled.length) - Math.round(index * 6 / sampled.length);
    const measured = item.version.durationSeconds
      || await probeMediaWithFactory(ffmpeg, item.version.path).then(p => p.duration).catch(() => 0);
    const duration = measured || item.shot.durationSeconds || 5;
    const start = Math.min(item.shot.trimStartSeconds || 0, Math.max(0, duration - 0.5));
    const end = Math.min(duration, Math.max(start + 0.5, duration - (item.shot.trimEndSeconds || 0)));
    for (let i = 0; i < count; i++) {
      const fraction = count === 1 ? 0.5 : 0.16 + 0.68 * i / (count - 1);
      const timestampSec = Math.round((start + (end - start) * fraction) * 1000) / 1000;
      targets.push({ shot: item.shot, shotNumber: item.shotNumber, videoPath: item.version.path, versionId: item.version.id, timestampSec });
    }
  }

  const { entries } = await files.list("exports", options.signal);
  const cached = new Set(entries.map(entry => entry.path));
  const candidates: CoverCandidateFrame[] = [];
  for (let i = 0; i < targets.length; i++) {
    options.signal?.throwIfAborted();
    const t = targets[i]!;
    const outPath = await cachedVideoFrame(ffmpeg, cached, { ...t, purpose: "coverFrame" }).catch(() => undefined);
    options.signal?.throwIfAborted();
    if (!outPath) continue;
    const metrics = await scoreFrameInBrowser(files.thumbnailUrl(outPath, 512));
    if (!metrics) continue;
    candidates.push({
      index: candidates.length + 1,
      shotId: t.shot.id,
      shotNumber: t.shotNumber,
      timestampSec: t.timestampSec,
      path: outPath,
      score: metrics.score,
      meanLuma: metrics.meanLuma,
      colorfulness: metrics.colorfulness,
      dualSubjectBalance: metrics.dualSubjectBalance,
      recommendedPlacement: metrics.recommendedPlacement,
    });
  }

  return candidates;
}

/** 根据故事内容零成本生成可直接粘贴发布的标题、简介和话题标签。 */
export function buildLocalPublishCopy(options: {
  title: string;
  summary: string;
  source: string;
  shots: readonly StoryShot[];
}): PublishCopyPack {
  const title = options.title.trim() || "我的短片";
  const selected = options.shots.filter(shot => adoptedVideoVersion(shot));
  const partial = selected.length < options.shots.length;
  const first = selected[0];
  const line = first && voiceLines(first)[0]?.text;
  // 发布简介只摘取已选开场的短句，不粘贴包含结局、运镜或模型指令的整段梗概。
  const opening = formatSimpleShotCaption(first?.visual || "", "")
    .replace(/^(?:开场主角直接入画|开场|起笔)[：:]\s*/, "")
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "$1")
    .split(/(?:最后|最终|结局|原来|终于|通过近景|[\n])/)[0]!
    .split(/[。；;！？]/)
    .map(text => text.trim().replace(/[，,]$/, ""))
    .filter(text => text.length >= 6 && text.length <= 52 && !/机位|构图|镜头|画幅|[摄运]影|焦距|画面|分镜|提示词|主角|帮我|生成|[：:「」]|\d+秒/.test(text));
  const lead = opening.find(text => text.includes(title.slice(0, 2))) ?? opening[0];
  const tags = new Set<string>(["AI短片"]);
  const pool = `${title} ${lead ?? ""} ${options.source.slice(0, 100)}`;
  if (/(鸭|猫|狗|狐狸|兔|动物|萌宠)/.test(pool)) tags.add("动物故事");
  if (/(妈妈|回家|成长|童年|温暖|治愈)/.test(pool)) tags.add("暖心故事");
  if (/(悬疑|反转|秘密)/.test(pool)) tags.add("悬疑短片");
  if (/(国漫|仙侠|武侠|古风)/.test(pool)) tags.add("国风");
  const titleTag = title.replace(/[^\p{L}\p{N}]/gu, "");
  if (titleTag && titleTag.length <= 12) tags.add(titleTag);

  return {
    publishTitle: partial ? `${title}｜片段先看` : title,
    publishDescription: lead ? `${lead}。` : line ? `“${line}”` : `《${title}》${partial ? "片段" : ""}，你最喜欢哪个瞬间？`,
    hashtags: [...tags].slice(0, 5),
  };
}

const STORY_RELATION_REGEX = /(妈妈|爸爸|对视|相望|隔着|栅栏|围栏|拥抱|牵手|回头|相遇|重逢|靠近|注视|互动|眼神|翅膀|怀里|低头|安慰|告别|笑|泪|温暖)/;
const SUSPENSE_HOOK_REGEX = /(等|找|突然|忽然|发现|波纹|树叶|远处|背影|阴影|门口|窗|望向|转身|微光|悄悄|好奇|芦苇|草丛|倒影|是谁|哪儿|迷路)/;

/** 零成本本地推荐 3 版不同方向的封面方案（故事感最强 / 视觉效果最好 / 最有悬念），综合画面质量与人物关系/故事张力。 */
export function buildLocalCoverBundle(options: {
  title: string;
  summary: string;
  source: string;
  shots: readonly StoryShot[];
  candidates: readonly CoverCandidateFrame[];
}): SmartCoverStudioBundle {
  const shotById = new Map(options.shots.map((shot, idx) => [shot.id, { shot, idx }]));
  const totalShots = options.shots.length;

  const evaluate = (frame: CoverCandidateFrame) => {
    const entry = shotById.get(frame.shotId);
    const shot = entry?.shot;
    const shotIdx = entry?.idx ?? 0;
    const text = `${shot?.visual || ""} ${shot?.dialogue || ""}`;
    const hasRelation = STORY_RELATION_REGEX.test(text);
    const hasSuspense = SUSPENSE_HOOK_REGEX.test(text);
    const hasDialogue = !!(shot?.dialogue && shot.dialogue.trim() && shot.dialogue.trim() !== "无");
    const multiAssets = (shot?.assetIds?.length ?? 0) >= 2;
    const isEnding = totalShots >= 3 && shotIdx === totalShots - 1;
    const isMidStory = totalShots >= 2 && shotIdx >= 1;
    const dualBonus = frame.dualSubjectBalance ?? 0;
    const colorBonus = frame.colorfulness ?? 0;

    const storyScore =
      frame.score * 0.45 +
      (hasRelation ? 28 : 0) +
      (multiAssets ? 12 : 0) +
      (hasDialogue ? 8 : 0) +
      (isMidStory ? 6 : 0) +
      dualBonus * 0.7;

    const visualScore =
      frame.score * 0.78 +
      colorBonus * 0.55 +
      (frame.meanLuma >= 85 && frame.meanLuma <= 185 ? 8 : 0);

    const suspenseScore =
      frame.score * 0.45 +
      (hasSuspense ? 24 : 0) +
      (!isEnding ? 10 : -12) +
      (frame.timestampSec <= 4.5 ? 6 : 0) +
      (shotIdx === 0 || shotIdx === 1 ? 6 : 0);

    return { frame, storyScore, visualScore, suspenseScore, hasRelation, hasSuspense };
  };

  const evaluated = options.candidates.map(evaluate);
  const usedFrames = new Set<string>();
  const usedShots = new Set<string>();

  const pickBest = (
    metric: "storyScore" | "visualScore" | "suspenseScore",
    preferDistinctShot: boolean,
  ): (typeof evaluated)[number] | undefined => {
    const ranked = [...evaluated].sort((a, b) => b[metric] - a[metric]);
    if (preferDistinctShot) {
      const distinct = ranked.find(item => !usedFrames.has(item.frame.path) && !usedShots.has(item.frame.shotId));
      if (distinct) return distinct;
    }
    return ranked.find(item => !usedFrames.has(item.frame.path)) ?? ranked[0];
  };

  const storyPick = pickBest("storyScore", true);
  if (storyPick) { usedFrames.add(storyPick.frame.path); usedShots.add(storyPick.frame.shotId); }
  const visualPick = pickBest("visualScore", true);
  if (visualPick) { usedFrames.add(visualPick.frame.path); usedShots.add(visualPick.frame.shotId); }
  const suspensePick = pickBest("suspenseScore", false);
  if (suspensePick) { usedFrames.add(suspensePick.frame.path); usedShots.add(suspensePick.frame.shotId); }

  const picked = [storyPick, visualPick, suspensePick].filter((item): item is NonNullable<typeof item> => !!item);

  const cleanTitle = options.title.trim() || "织梦短片";
  const opening = options.shots.find(shot => adoptedVideoVersion(shot));
  const line = opening && voiceLines(opening).find(v => v.text.length <= 14)?.text;
  const lookingFor = /^.{1,8}找(?:不到|寻)?([^，。！？]{1,5})$/.exec(cleanTitle)?.[1];
  const hookLine = line || (lookingFor ? `${lookingFor}，你在哪儿？` : cleanTitle);

  const specs: {
    badge: string;
    style: Exclude<TitleCardStyle, "none">;
    headline: string;
    subline: string;
    reason: string;
    placementOverride?: CoverTextPlacement;
  }[] = [
    {
      badge: "暖白故事",
      style: "warm_story",
      headline: cleanTitle,
      subline: "",
      reason: storyPick?.hasRelation
        ? "突出人物互动与情绪张力，一眼看懂故事关系"
        : "构图关系完整，最容易传达这一段的情感与故事",
    },
    {
      badge: "电影金",
      style: "cinema_gold",
      headline: cleanTitle,
      subline: "",
      reason: "画面最清晰通透、色彩层次突出，缩小到信息流依然抓眼",
    },
    {
      badge: hookLine === cleanTitle ? "无字画面" : "故事对白",
      style: "minimal_white",
      headline: hookLine === cleanTitle ? "" : hookLine,
      subline: hookLine === cleanTitle ? "" : cleanTitle,
      reason: hookLine === cleanTitle ? "保留画面原色，不叠加文字" : "用一句对白引出故事",
      placementOverride: "upper_left",
    },
  ];

  const coverOptions: SmartCoverOption[] = picked.map((entry, idx) => {
    const tpl = specs[idx] ?? specs[0]!;
    return {
      id: `local-cover-${idx + 1}`,
      badge: tpl.badge,
      frameIndex: entry.frame.index,
      framePath: entry.frame.path,
      headline: tpl.headline,
      subline: tpl.subline,
      placement: tpl.placementOverride ?? entry.frame.recommendedPlacement,
      style: tpl.style,
      reason: tpl.reason,
    };
  });

  return {
    candidates: [...options.candidates],
    options: coverOptions,
    publishCopy: buildLocalPublishCopy(options),
    source: "local",
  };
}

/** 将 6 张候选封面帧拼成 1 张带编号的拼图 PNG 并写入工作区，供单次 AI 视觉选封面调用。 */
export async function buildCoverContactSheet(
  directory: string,
  candidates: readonly CoverCandidateFrame[],
): Promise<string | undefined> {
  if (!candidates.length) return undefined;
  const files = useWorkspaceFiles(directory);
  const blob = await composeContactSheetBlob(
    candidates.map(c => files.thumbnailUrl(c.path, 512)),
    candidates.map(c => `#${c.index} 第${c.shotNumber}段 ${c.timestampSec.toFixed(1)}s`),
  );
  if (!blob) return undefined;
  const path = `exports/.cover_sheet_${Date.now().toString(36).slice(-5)}.png`;
  await files.write(path, blob, true);
  return path;
}

/** 构造单次视觉模型选封面 + 写发布文案的提示词。 */
export function buildVisionCoverPrompts(options: {
  title: string;
  summary: string;
  source: string;
  candidateCount: number;
  isPreview: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    "为短片挑三张封面，依次突出人物互动、构图光影、故事悬念。尽量用不同帧，避开遮挡、闭眼、模糊和畸变。文字放在留白处，别挡主体。",
    options.isPreview ? "仅描述拼图可见内容，发布标题标注片段，不得声称完整或透露结局。" : "忠实于作品，不剧透。",
    "只输出 JSON。options 含三项，标题限 10 字，副标题可省略。发布标题限 25 字，简介限 60 字。",
    '{"options":[{"frameIndex":1,"headline":"标题","subline":"","placement":"top|bottom|upper_left","style":"warm_story|cinema_gold|minimal_white"}],"publishTitle":"","publishDescription":"","hashtags":["话题"]}',
  ].join("\n");
  const context = options.summary.trim() || options.source.trim();
  const userPrompt = [
    `作品《${options.title}》`,
    context !== options.title && !options.isPreview ? context.slice(0, 260) : "",
    `从 {{ref 1}} 中按编号 1 到 ${options.candidateCount} 选帧。`,
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt };
}

export function parseVisionCoverBundle(
  rawText: string,
  candidates: readonly CoverCandidateFrame[],
  fallback: SmartCoverStudioBundle,
): SmartCoverStudioBundle {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
  const candidateText = (fenced ? fenced[1]! : rawText).trim();
  const start = candidateText.indexOf("{");
  const end = candidateText.lastIndexOf("}");
  if (start < 0 || end <= start) return fallback;

  try {
    const parsed = JSON.parse(candidateText.slice(start, end + 1)) as Record<string, unknown>;
    const rawOptions = Array.isArray(parsed.options) ? parsed.options : [];
    const options: SmartCoverOption[] = [];
    for (let i = 0; i < rawOptions.length && options.length < 3; i++) {
      const o = rawOptions[i] as Record<string, unknown>;
      const idx = typeof o?.frameIndex === "number" ? Math.round(o.frameIndex) : 0;
      const frame = candidates.find(c => c.index === idx) ?? candidates[Math.min(i, candidates.length - 1)];
      if (!frame) continue;
      const placement: CoverTextPlacement = o.placement === "top" || o.placement === "upper_left" || o.placement === "bottom"
        ? o.placement
        : frame.recommendedPlacement;
      const style: Exclude<TitleCardStyle, "none"> = o.style === "warm_story" || o.style === "minimal_white" || o.style === "cinema_gold"
        ? o.style
        : "cinema_gold";
      options.push({
        id: `vision-cover-${i + 1}`,
        badge: ["人物", "光影", "悬念"][options.length]!,
        frameIndex: frame.index,
        framePath: frame.path,
        headline: typeof o.headline === "string" && o.headline.trim() ? o.headline.trim().slice(0, 16) : fallback.options[0]?.headline || "织梦短片",
        subline: typeof o.subline === "string" ? o.subline.trim().slice(0, 18) : "",
        placement,
        style,
        reason: `第 ${frame.shotNumber} 段 · ${frame.timestampSec.toFixed(1)} 秒`,
      });
    }
    if (!options.length) return fallback;

    const hashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags.map(h => String(h).replace(/^#/, "").trim()).filter(Boolean).slice(0, 5)
      : fallback.publishCopy.hashtags;

    return {
      candidates: [...candidates],
      options,
      publishCopy: {
        publishTitle: typeof parsed.publishTitle === "string" && parsed.publishTitle.trim()
          ? parsed.publishTitle.trim()
          : fallback.publishCopy.publishTitle,
        publishDescription: typeof parsed.publishDescription === "string" && parsed.publishDescription.trim()
          ? parsed.publishDescription.trim()
          : fallback.publishCopy.publishDescription,
        hashtags: hashtags.length ? hashtags : fallback.publishCopy.hashtags,
      },
      source: "vision",
    };
  } catch {
    return fallback;
  }
}
