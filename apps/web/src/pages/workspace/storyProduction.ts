import type { NodeMediaModel, NodeVideoRequest } from "@toonflow/nodes-scaffold/nodeAi";
import { getVideoRatios } from "@toonflow/providers";
import type { ExportResolutionPreset } from "./dramaEngine";
import { adoptedVideoVersion, hasShotContent, seconds, type ShotVideoSpec, type ShotVideoVersion, type StoryAsset, type StoryAssetKind, type StoryProductionConfig, type StoryShot, type StoryVisualBible } from "./localStory";

export function isLikelyVisionModel(model: { modelId: string }) {
  return /vl|vision|gemini|gpt-4|gpt-5|gpt-6|claude|omni|doubao-seed-2-0-lite-260428/i.test(model.modelId);
}

export type StylePreset = {
  id: string;
  label: string;
  shortLabel: string;
  prompt: string;
  visualBible?: StoryVisualBible;
};

export const STORY_STYLE_PRESETS: readonly StylePreset[] = [
  {
    id: "cinematic_warm",
    label: "电影写实 · 暖调烟火",
    shortLabel: "暖调写实",
    prompt: "电影级真人写实摄影，自然暖调光影，真实光学景深与细腻肌理",
    visualBible: {
      palette: "暖琥珀高光与柔和大地中性色",
      lighting: "自然侧逆光、真实窗光与温暖环境反射",
      texture: "真实皮肤与织物肌理、轻微空气尘埃感",
      cameraStyle: "35mm 电影镜头、浅景深、平稳推进",
      moodArc: "生活日常 → 情绪升温 → 暖调余韵",
    },
  },
  {
    id: "cinematic_cool",
    label: "电影写实 · 都市清冷",
    shortLabel: "清冷电影",
    prompt: "高质感电影级冷蓝调写实画面，克制光影对比，柔和暗部层次与电影景深",
    visualBible: {
      palette: "深青蓝暗部与微弱暖黄点光源对比",
      lighting: "雨夜霓虹反射、柔和顶光与明暗轮廓光",
      texture: "潮湿反光表面、细腻服饰纹理与冷色调层次",
      cameraStyle: "中长焦电影构图、克制固定机位与慢移跟拍",
      moodArc: "清冷悬疑 → 节奏收紧 → 光源破局",
    },
  },
  {
    id: "anime_2d",
    label: "精致国漫 · 厚涂动画",
    shortLabel: "精致国漫",
    prompt: "高品质 2D 国漫电影级厚涂质感，通透光影，鲜明角色轮廓与细腻色彩层次",
    visualBible: {
      palette: "通透高质感电影配色，主角色色彩鲜明不淹没于背景",
      lighting: "丁达尔体积光、干净边缘高光与通透暗部",
      texture: "手绘厚涂笔触、精致发丝与衣袂动态",
      cameraStyle: "戏剧性透视构图、灵动跟拍与精准特写",
      moodArc: "明朗入画 → 冲突张力 → 情绪绽放",
    },
  },
  {
    id: "pixar_3d",
    label: "治愈 3D · 动画电影",
    shortLabel: "3D 动画",
    prompt: "精致 3D 动画电影质感，柔和体积光与微距材质细节，温暖灵动的角色表现",
    visualBible: {
      palette: "低饱和暮蓝环境衬托温暖明黄与鲜亮主角点缀色",
      lighting: "柔和体积光、水面微光反射与温暖轮廓背光",
      texture: "精致绒毛、编织针织纹理与清透湿润水珠",
      cameraStyle: "低机位贴近主角视线、浅景深与温和缓推",
      moodArc: "安静微凉 → 紧张波折 → 暖光治愈",
    },
  },
  {
    id: "retro_film",
    label: "复古胶片 · 怀旧纪实",
    shortLabel: "复古胶片",
    prompt: "90 年代复古 35mm 胶片质感，细腻颗粒、温润高光与怀旧电影色调",
    visualBible: {
      palette: "温润米黄、复古青绿与柔和褪色红",
      lighting: "斜射日落余晖与柔和漫反射",
      texture: "35mm 细腻胶片颗粒、柔和晕光与自然做旧质感",
      cameraStyle: "手持轻微呼吸感、纪实中景与留白构图",
      moodArc: "怀旧开篇 → 细节触动 → 温柔定格",
    },
  },
  { id: "custom", label: "自定义风格", shortLabel: "自定义", prompt: "" },
];

/** 根据故事原稿关键词自动匹配最贴合的画风，避免动画/治愈故事默认落入真人写实。 */
export function inferStoryStyleId(source: string): string {
  const text = source.trim();
  if (!text) return "cinematic_warm";
  if (/(小黄鸭|小鸭|鸭子|小猫|小狗|小狐狸|兔子|熊猫|小熊|皮克斯|3D|绒毛|毛绒|童话|绘本|玩具|机器人|动画电影|萌宠|卡通)/i.test(text)) {
    return "pixar_3d";
  }
  if (/(国漫|动漫|二次元|仙侠|修仙|武侠|剑客|机甲|魔法|少年漫|奇幻大陆|御剑|厚涂)/i.test(text)) {
    return "anime_2d";
  }
  if (/(雨夜|悬疑|侦探|怀表|犯罪|霓虹|赛博|黑客|末日|太空|科幻|清冷|都市职场|冷蓝)/i.test(text)) {
    return "cinematic_cool";
  }
  if (/(90年代|80年代|复古|胶片|怀旧|老街|旧时光|童年记忆|纪录片|老照片)/i.test(text)) {
    return "retro_film";
  }
  return "cinematic_warm";
}

export function stylePromptForId(styleId: string): string {
  return STORY_STYLE_PRESETS.find(item => item.id === styleId)?.prompt || STORY_STYLE_PRESETS[0]!.prompt;
}

/** 根据故事画风与内容智能选择默认成片包装情绪（片头 / 字幕 / BGM），减少导出配置门槛。 */
export function recommendPackagingPreset(styleId: string, source: string): {
  titleStyle: "cinema_gold" | "minimal_white" | "warm_story";
  subtitleBurnStyle: "cinema_clean" | "douyin_pop" | "soft_pill";
  bgmMood: "warm_healing" | "cinematic_mood" | "light_comedy";
} {
  if (/(搞笑|喜剧|吐槽|沙雕|反差萌|爆笑|整活|逗趣)/.test(source)) {
    return { titleStyle: "warm_story", subtitleBurnStyle: "douyin_pop", bgmMood: "light_comedy" };
  }
  if (/(温暖|治愈|回家|妈妈|童年|回忆|感人)/.test(source)) {
    return { titleStyle: "warm_story", subtitleBurnStyle: "soft_pill", bgmMood: "warm_healing" };
  }
  if (styleId === "cinematic_cool" || /(悬疑|雨夜|反转|惊悚|科幻|都市)/.test(source)) {
    return { titleStyle: "cinema_gold", subtitleBurnStyle: "cinema_clean", bgmMood: "cinematic_mood" };
  }
  if (styleId === "pixar_3d" || styleId === "retro_film") {
    return { titleStyle: "warm_story", subtitleBurnStyle: "soft_pill", bgmMood: "warm_healing" };
  }
  return { titleStyle: "minimal_white", subtitleBurnStyle: "cinema_clean", bgmMood: "warm_healing" };
}

/** 合并画风预设默认视觉圣经与项目自定义覆写，让每镜共享统一色调/光线/材质/运镜语言。 */
export function resolveVisualBible(config: StoryProductionConfig): StoryVisualBible {
  const preset = STORY_STYLE_PRESETS.find(item => item.id === config.styleId)?.visualBible;
  const custom = config.visualBible;
  return {
    palette: custom?.palette || preset?.palette,
    lighting: custom?.lighting || preset?.lighting,
    texture: custom?.texture || preset?.texture,
    cameraStyle: custom?.cameraStyle || preset?.cameraStyle,
    moodArc: custom?.moodArc || preset?.moodArc,
  };
}

export function formatVisualBibleCompact(bible?: StoryVisualBible): string {
  if (!bible) return "";
  return [
    bible.palette && `主色调：${bible.palette}`,
    bible.lighting && `光线：${bible.lighting}`,
    bible.texture && `材质：${bible.texture}`,
    bible.cameraStyle && `镜头：${bible.cameraStyle}`,
  ].filter(Boolean).join("；");
}

export const ASSET_KIND_LABELS: Record<StoryAssetKind, string> = {
  character: "人物",
  scene: "场景",
  prop: "道具",
};

export type ResolvedShotReference = {
  slot: number;
  kind: StoryAssetKind | "illustration";
  assetId?: string;
  name: string;
  image?: string;
  description?: string;
  lockedTraits?: string;
  missingImage: boolean;
  source: "asset" | "mention" | "illustration";
};

export type InlinePromptSegment =
  | { type: "text"; text: string }
  | { type: "mention"; name: string; kind: StoryAssetKind; slot?: number; missingImage: boolean; assetId: string };

export function mimeTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  return "video/mp4";
}

export function resolutionForRatio(ratio: StoryProductionConfig["ratio"]): ExportResolutionPreset {
  if (ratio === "16:9") return "1920x1080";
  if (ratio === "1:1") return "1080x1080";
  return "1080x1920";
}

// 同名开头的形象按最长名称一次匹配，避免把变体再算作母角色。
export function assetPattern(names: readonly string[], explicit = true) {
  const escaped = names.filter(Boolean).sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp((explicit ? "@" : "@?") + "(" + (escaped.join("|") || "(?!)") + ")", "g");
}

/** 收集当前镜头引用的所有资产（显式绑定 + 正文 `@资产名` + 旧版单张配图），并按 `图1/图2` 编号。 */
export function getShotReferences(shot: StoryShot, projectAssets: readonly StoryAsset[]): ResolvedShotReference[] {
  const byId = new Map(projectAssets.map(asset => [asset.id, asset]));
  const result: ResolvedShotReference[] = [];
  const seenAssetIds = new Set<string>();
  let slot = 0;

  const pushAsset = (asset: StoryAsset, source: "asset" | "mention") => {
    if (seenAssetIds.has(asset.id)) return;
    seenAssetIds.add(asset.id);
    result.push({
      slot: asset.image ? ++slot : 0,
      kind: asset.kind,
      assetId: asset.id,
      name: asset.name,
      image: asset.image,
      description: asset.description,
      lockedTraits: asset.lockedTraits,
      missingImage: !asset.image,
      source,
    });
  };

  for (const id of shot.assetIds ?? []) {
    const asset = byId.get(id);
    if (asset) pushAsset(asset, "asset");
  }

  const textPool = `${shot.visual}\n${shot.promptOverride ?? ""}`;
  const byName = new Map(projectAssets.map(asset => [asset.name, asset]));
  for (const match of textPool.matchAll(assetPattern([...byName.keys()]))) {
    pushAsset(byName.get(match[1]!)!, "mention");
  }

  if (shot.image) {
    const alreadyHasSameImage = result.some(item => item.image === shot.image);
    if (!alreadyHasSameImage) {
      result.push({
        slot: ++slot,
        kind: "illustration",
        name: "分镜参考图",
        image: shot.image,
        missingImage: false,
        source: "illustration",
      });
    }
  }

  return result;
}

/** 将文案中的 `@资产名` 解析为可视化片段，供镜头卡中栏高亮显示 `● 人物 xxx 图1` / `缺照`。 */
export function extractInlineAssetSegments(
  text: string,
  shot: StoryShot,
  projectAssets: readonly StoryAsset[],
): InlinePromptSegment[] {
  if (!text) return [];
  const refs = getShotReferences(shot, projectAssets);
  const byName = new Map(projectAssets.map(asset => [asset.name, asset]));
  const pattern = assetPattern([...byName.keys()]);
  const segments: InlinePromptSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    const name = match[1]!;
    if (index > cursor) segments.push({ type: "text", text: text.slice(cursor, index) });
    const asset = byName.get(name)!;
    const ref = refs.find(item => item.assetId === asset.id);
    segments.push({
      type: "mention",
      name,
      kind: asset.kind,
      slot: ref?.slot,
      missingImage: !asset.image,
      assetId: asset.id,
    });
    cursor = index + match[0].length;
  }

  if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
  return segments;
}

const BANNED_HYPE_ZH = [
  "氛围感拉满",
  "电影级质感拉满",
  "史诗感",
  "超高清",
  "大片质感",
  "震撼",
  "唯美",
] as const;

const BANNED_HYPE_EN = [
  "ultra-realistic",
  "award-winning",
  "masterpiece",
  "stunning",
  "amazing",
  "beautiful",
  "epic",
  "8k",
] as const;

const BANNED_CAMERA_BRANDS = [
  "red v-raptor",
  "red komodo",
  "canon c300",
  "sony fx",
  "alexa",
  "arri",
] as const;

const CAMERA_MOVE_FAMILIES: readonly { label: string; pattern: RegExp }[] = [
  { label: "推拉", pattern: /(缓推|推进|推镜|拉远|拉镜|zoom\s*in|zoom\s*out|push[- ]?in|pull[- ]?back)/i },
  { label: "横移摇镜", pattern: /(横移|摇镜|左摇|右摇|pan\s+left|pan\s+right|lateral\s+tracking)/i },
  { label: "环绕旋转", pattern: /(环绕|绕拍|旋转运镜|360度|orbit)/i },
  { label: "升降俯仰", pattern: /(升镜|降镜|升降|俯冲|拉升|crane|tilt\s+up|tilt\s+down)/i },
  { label: "甩镜", pattern: /(甩镜|whip\s*pan)/i },
  { label: "固定机位", pattern: /(固定机位|固定镜头|静止机位|locked[- ]?off)/i },
];

export type ShotRenderabilityReport = {
  bannedTerms: string[];
  conflictingMoves: string[];
  dialogueTooLong: boolean;
  estimatedSpeechSeconds: number;
  warnings: { code: "banned_terms" | "multi_camera_move" | "dialogue_budget"; message: string }[];
};

/** 清理易诱发视频模型过曝/塑料感/穿帮的空洞修饰词与相机品牌名（保留作者剧情原意）。 */
export function sanitizeVideoPromptText(text: string): string {
  if (!text) return "";
  let cleaned = text;
  for (const term of BANNED_HYPE_ZH) {
    cleaned = cleaned.replace(new RegExp(term, "g"), "");
  }
  for (const term of [...BANNED_HYPE_EN, ...BANNED_CAMERA_BRANDS]) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "gi"), "");
  }
  return cleaned
    .replace(/([，,、；;])\s*\1+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s，,、；;]+|[\s，,、；;]+$/g, "")
    .trim();
}

/**
 * 确定性视频可拍性体检（借鉴 DeerFlow preflight.py 经验）：
 * 1. 检查空洞夸赞词与相机品牌名；
 * 2. 检查单镜多运镜冲突（一镜建议只保留 1 个主运镜，避免果冻/变形）；
 * 3. 检查开启原声时的台词时长预算，避免读不完被截断。
 */
export function inspectShotRenderability(
  shot: StoryShot,
  config?: Pick<StoryProductionConfig, "generateAudio">,
): ShotRenderabilityReport {
  const pool = `${shot.promptOverride?.trim() || shot.visual || ""}\n${shot.cameraMove || ""}`;
  const bannedTerms: string[] = [];
  for (const term of BANNED_HYPE_ZH) {
    if (pool.includes(term)) bannedTerms.push(term);
  }
  for (const term of [...BANNED_HYPE_EN, ...BANNED_CAMERA_BRANDS]) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i").test(pool)) {
      bannedTerms.push(term);
    }
  }

  const matchedFamilies = CAMERA_MOVE_FAMILIES
    .filter(family => family.pattern.test(pool))
    .map(family => family.label);
  // 「固定机位」与任何运动镜头同时出现，或同时出现 >= 2 种互斥运动族
  const conflictingMoves = matchedFamilies.length >= 2 ? matchedFamilies : [];

  const dialogue = shot.dialogue?.trim() || "";
  let dialogueTooLong = false;
  let estimatedSpeechSeconds = 0;
  if (dialogue && dialogue !== "无") {
    const cleanedDialogue = dialogue.replace(/^[^：:\n]{1,10}[：:]\s*/gm, "").replace(/[（(][^）)]*[）)]/g, "");
    const cjkCount = (cleanedDialogue.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const enWords = (cleanedDialogue.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? []).length;
    estimatedSpeechSeconds = Math.round((cjkCount / 3.8 + enWords / 2.6) * 10) / 10;
    const budget = Math.max(1, shot.durationSeconds || 5);
    if ((config?.generateAudio ?? true) && estimatedSpeechSeconds > budget * 0.95) {
      dialogueTooLong = true;
    }
  }

  const warnings: ShotRenderabilityReport["warnings"] = [];
  if (bannedTerms.length) {
    warnings.push({
      code: "banned_terms",
      message: `含空洞词或相机品牌（${bannedTerms.join("、")}），易诱发塑料感或画面抽搐；发往模型时将自动净化，建议改用具体焦段与光源描述。`,
    });
  }
  if (conflictingMoves.length) {
    warnings.push({
      code: "multi_camera_move",
      message: `单镜同时包含多种运镜（${conflictingMoves.join(" + ")}），建议每镜只保留 1 个主运镜以防画面果冻或主体变形。`,
    });
  }
  if (dialogueTooLong) {
    warnings.push({
      code: "dialogue_budget",
      message: `本镜台词预计需约 ${estimatedSpeechSeconds} 秒，接近或超出当前 ${shot.durationSeconds} 秒镜头时长，建议精简台词或加长镜头避免截音。`,
    });
  }

  return { bannedTerms, conflictingMoves, dialogueTooLong, estimatedSpeechSeconds, warnings };
}

/** 构造真正提交给视频模型的提示词：融合全局画风、角色/场景锚点、`图N` 参考职责映射、景别运镜与零对白约束。 */
export function buildShotVideoPrompt(
  shot: StoryShot,
  projectAssets: readonly StoryAsset[],
  config: StoryProductionConfig,
): string {
  const refs = getShotReferences(shot, projectAssets);
  const byName = new Map(refs.filter(r => r.assetId).map(r => [r.name, r]));
  const rawBaseText = (shot.promptOverride?.trim() || shot.visual.trim());
  const baseText = shot.promptOverride?.trim() ? rawBaseText : (sanitizeVideoPromptText(rawBaseText) || rawBaseText);

  const numbered = !shot.startFrame && !shot.endFrame;
  const resolvedBody = baseText.replace(assetPattern([...byName.keys()]), (_, name: string) => {
    const ref = byName.get(name);
    return numbered && ref?.image ? `${name}（参考图${ref.slot}）` : name;
  });

  const lines: string[] = [];
  if (config.stylePrompt.trim()) lines.push(`画风要求：${config.stylePrompt.trim()}`);
  const bibleLine = formatVisualBibleCompact(resolveVisualBible(config));
  if (bibleLine && !shot.promptOverride?.trim()) lines.push(`全片视觉统一：${bibleLine}`);
  if (resolvedBody) lines.push(resolvedBody);

  if (shot.startFrame && !shot.promptOverride?.trim()) {
    lines.push("从给定的开场画面直接开始动作，保持主体朝向、持物位置与光线，不重复入场。");
  }

  const cameraHints = [shot.shotSize?.trim(), shot.cameraMove?.trim()].filter(Boolean).join("，");
  if (cameraHints) lines.push(`镜头语言（单镜只执行一个平稳主运镜）：${cameraHints}`);

  if (!shot.promptOverride?.trim()) {
    const composition = config.ratio === "9:16" ? "竖构图，关键动作和表情留在画面安全区"
      : config.ratio === "16:9" ? "横构图，沿主体运动方向留出空间" : "方构图，突出主体与动作落点";
    lines.push(`构图与动作：${composition}。按描述的顺序和分拍表现动作，保持外形、视线和道具位置连贯，动作收尾清晰。`);
  }

  // 结构化参考图职责映射（REFERENCE MAP）：防止多图参考时背景互相串场
  const mappedRefs = numbered ? refs.filter(ref => ref.image && ref.slot > 0) : [];
  if (mappedRefs.length) {
    const mapDesc = mappedRefs.map(ref => {
      const role = ref.kind === "character" ? "人物外观与服装参考"
        : ref.kind === "prop" ? "关键道具形状与材质参考"
        : ref.kind === "scene" ? "场景空间与色调参考"
        : "构图与画面氛围参考";
      return `图${ref.slot}=${ref.name}（${role}）`;
    }).join("；");
    lines.push(`参考图职责映射（仅参考标注主体与材质，忽略参考图无关背景与模糊边缘）：${mapDesc}`);
  }

  const anchorDetails = refs
    .filter(ref => ref.assetId && (ref.description || ref.lockedTraits || ref.image))
    .map(ref => {
      const label = `${ASSET_KIND_LABELS[ref.kind as StoryAssetKind]}「${ref.name}」${numbered && ref.image ? `（图${ref.slot}）` : ""}`;
      const traits = [
        ref.lockedTraits ? `不可变特征：${ref.lockedTraits}` : "",
        ref.description || "",
      ].filter(Boolean).join("；");
      return traits ? `${label}：${traits}` : label;
    });
  if (anchorDetails.length) lines.push(`主体与场景锁定（跨镜保持一致，禁止改变外形或遗失关键饰品）：${anchorDetails.join("；")}`);

  if (shot.continuityNote?.trim()) {
    lines.push(`剧情状态衔接：${shot.continuityNote.trim()}`);
  }

  const dialogue = shot.dialogue?.trim();
  if (config.generateAudio) {
    if (dialogue && dialogue !== "无") {
      lines.push(`对白/旁白：${dialogue}`);
    } else {
      lines.push("语音约束：本镜无人物开口台词与旁白（禁止人物无故张嘴说话），仅保留自然环境声与动作音效。");
    }
  }
  if (shot.sound?.trim() && shot.sound.trim() !== "无") {
    lines.push(`环境与音效：${shot.sound.trim()}`);
  }
  return lines.join("\n");
}

export function getModelDurations(choice?: NodeMediaModel): number[] {
  if (!choice) return [];
  return [...new Set((choice.durationResolutionMap ?? []).flatMap(item => item.duration))]
    .filter(value => typeof value === "number" && Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
}

export function getModelResolutions(choice: NodeMediaModel | undefined, duration?: number): string[] {
  if (!choice) return [];
  const rows = duration === undefined
    ? (choice.durationResolutionMap ?? [])
    : (choice.durationResolutionMap ?? []).filter(item => item.duration.includes(duration));
  return [...new Set(rows.flatMap(item => item.resolution))]
    .sort((left, right) => (Number.parseFloat(left) || Infinity) - (Number.parseFloat(right) || Infinity));
}

export function getModelRatios(choice: NodeMediaModel | undefined, duration?: number, resolution?: string): string[] {
  if (!choice) return [];
  return getVideoRatios(choice.durationResolutionMap, duration, resolution);
}

export function matchShotDuration(plannedSeconds: number, choice?: NodeMediaModel) {
  const rounded = Math.max(1, Math.round(plannedSeconds || 5));
  const supportedList = getModelDurations(choice);
  if (!supportedList.length || supportedList.includes(rounded)) {
    return { supported: plannedSeconds === rounded, submitDuration: rounded, deltaSeconds: seconds(rounded - plannedSeconds),
      note: plannedSeconds === rounded ? undefined : `本次按整秒提交，${plannedSeconds} 秒将改为 ${rounded} 秒。` };
  }
  const nearest = supportedList.reduce((best, item) =>
    Math.abs(item - plannedSeconds) < Math.abs(best - plannedSeconds) ? item : best,
    supportedList[0]!,
  );
  return {
    supported: false,
    submitDuration: nearest,
    deltaSeconds: seconds(nearest - plannedSeconds),
    note: `模型不支持 ${plannedSeconds} 秒，将调整为 ${nearest} 秒`,
  };
}

export type ShotQuality = "standard" | "high";

export function planVideoSpec(shot: StoryShot, model: NodeMediaModel, config: StoryProductionConfig, quality: ShotQuality) {
  const duration = matchShotDuration(shot.durationSeconds, model).submitDuration;
  const available = getModelResolutions(model, duration);
  const resolutions = available.filter(value => getModelRatios(model, duration, value).includes(config.ratio));
  const resolution = quality === "high" ? resolutions.at(-1) : resolutions[0];
  const supported = !!resolution || (!available.length && getModelRatios(model, duration).includes(config.ratio));
  const spec: ShotVideoSpec = { duration, resolution, ratio: config.ratio,
    generateAudio: model.audio === "optional" ? config.generateAudio : model.audio === true };
  return { spec, supported, canUpgrade: resolutions.length > 1 };
}

export function describeVideoSpec(spec: ShotVideoSpec) {
  return [spec.duration + " 秒", spec.ratio, spec.resolution || "默认分辨率", spec.generateAudio ? "生成原声" : "不生成原声"].join(" · ");
}

export function inspectVideoVersion(version: ShotVideoVersion) {
  const { requested, width, height, durationSeconds, hasAudio } = version;
  const issues: string[] = [];
  if (!requested) return issues;
  if (!durationSeconds || !width || !height) issues.push("规格未完整读取");
  if (durationSeconds && Math.abs(durationSeconds - requested.duration) > 0.1) issues.push("时长有偏差");
  if (width && height) {
    const [w, h] = requested.ratio.split(":").map(Number);
    if (w && h && Math.abs(width * h / (height * w) - 1) > 0.02) issues.push("画幅不符");
    const pixels = /^(\d+)p$/i.exec(requested.resolution ?? "");
    if (pixels && Math.min(width, height) < Number(pixels[1])) issues.push("清晰度低于请求");
  }
  if (hasAudio == null) issues.push("音轨未核实");
  if (hasAudio === false && requested.generateAudio) issues.push("缺少音轨");
  if (hasAudio && !requested.generateAudio) issues.push("含额外音轨");
  return issues;
}

export function selectVideoMode(
  choice: NodeMediaModel | undefined,
  counts: { images: number; hasStartFrame: boolean; hasEndFrame: boolean },
): { mode: NodeVideoRequest["mode"]; useStartEnd: boolean; error?: string; maxImages?: number } {
  const modes = choice?.mode ?? [];
  const useFrames = counts.hasStartFrame || counts.hasEndFrame;

  if (!modes.length) {
    return { mode: undefined, useStartEnd: useFrames };
  }

  if (counts.hasStartFrame && counts.hasEndFrame) {
    const match = modes.find(m => m === "startEndRequired" || m === "endFrameOptional" || m === "startFrameOptional");
    if (match) return { mode: match as NodeVideoRequest["mode"], useStartEnd: true };
    return { mode: undefined, useStartEnd: true, error: "当前视频模型不支持同时指定首尾帧，请移除尾帧或更换模型" };
  }

  if (counts.hasStartFrame) {
    const match = modes.find(m => m === "endFrameOptional") ?? modes.find(m => m === "singleImage");
    if (match) return { mode: match as NodeVideoRequest["mode"], useStartEnd: match !== "singleImage" };
    return { mode: undefined, useStartEnd: true, error: "当前视频模型不支持单独指定首帧，请更换模型或调整首尾帧" };
  }

  if (counts.hasEndFrame) {
    const match = modes.find(m => m === "startFrameOptional");
    if (match) return { mode: match as NodeVideoRequest["mode"], useStartEnd: true };
    return { mode: undefined, useStartEnd: true, error: "当前视频模型不支持单独使用尾帧，请补充首帧或更换模型" };
  }

  if (counts.images === 0) {
    const textMode = modes.find(m => m === "text");
    if (textMode) return { mode: textMode as NodeVideoRequest["mode"], useStartEnd: false };
    return { mode: undefined, useStartEnd: false, error: "当前模型需要至少 1 张参考图或首帧，请先为本镜添加配图或更换支持文生视频的模型" };
  }

  const refArrayMode = modes.find(m => Array.isArray(m) && m.some(item => item.startsWith("imageReference:")));
  if (Array.isArray(refArrayMode)) {
    const maxImages = Number(refArrayMode.find(item => item.startsWith("imageReference:"))?.split(":")[1] ?? 0);
    if (counts.images <= maxImages) return { mode: refArrayMode as NodeVideoRequest["mode"], useStartEnd: false, maxImages };
    return { mode: undefined, useStartEnd: false, maxImages, error: `本镜绑定了 ${counts.images} 张参考图，超出当前模型上限（最多 ${maxImages} 张）` };
  }

  if (counts.images === 1) {
    const single = modes.find(m => m === "singleImage" || m === "endFrameOptional");
    if (single) return { mode: single as NodeVideoRequest["mode"], useStartEnd: single !== "singleImage", maxImages: 1 };
  }

  // 普通定妆图只作参考，不能让第二张人物或场景图变成结尾画面。
  if (counts.images > 1 && modes.some(mode => mode === "startEndRequired" || mode === "endFrameOptional" || mode === "startFrameOptional")) {
    return { mode: undefined, useStartEnd: false, error: "当前模型只支持按首尾帧使用这组图片。请指定开场和结束画面，或换用支持多图参考的模型。" };
  }

  const textFallback = modes.find(m => m === "text");
  return {
    mode: textFallback as NodeVideoRequest["mode"],
    useStartEnd: false,
    maxImages: textFallback ? 0 : 1,
    error: counts.images === 1 && textFallback ? "当前模型仅支持文生视频，请切换到图生视频模型，或移除本段参考图。" : `当前模型不支持同时传入 ${counts.images} 张参考图，请精简本镜素材或更换支持多图参考的模型`,
  };
}

const CORE_ACTION_REGEX = /(推开|滑出|递出|亮起|转身|取下|放进|按掉|拉开|跃起|停住|碰撞|打开|冲出|举起|展示|变成|送给|钻出|跳下|跑向|小跑|奔向|跑过去|扑过去|追着|接住|抱住|蹭进|撞了|竖起耳朵|探出|划水|飞奔)/;
const EMOTION_TURN_REGEX = /(兴奋|惊喜|却发现|却只是|突然|忽然|愣住|失落|惊讶|开心|原来|竟然|笑|泪|波纹|树叶|微光|转圈|眼睛一亮|犯难|灵机一动)/;
const PASSIVE_REPEAT_REGEX = /(再次抬头|继续等|依然|仍停在|等了一会儿|安静地等|望向刚才|视线慢慢垂下|同上)/;
const PROTAGONIST_HINT_REGEX = /(小鸭|小黄鸭|丑小鸭|小猫|小狗|小狐狸|兔子|熊猫|小熊|机器人|女孩|男孩|少年|少女|老人|主角|妈妈|爸爸|青蛙|小鸟)/;

export type TrialShotRecommendation = {
  index: number;
  reason: string;
};

/** 智能推荐最适合先试拍的一镜：优先主角清晰、有代表性动作与情绪变化、可独立看懂且能直接复用到成片的转折段落。 */
export function recommendTrialShot(shots: readonly StoryShot[], projectAssets: readonly StoryAsset[]): TrialShotRecommendation {
  const pool = shots
    .map((shot, index) => ({ shot, index }))
    .filter(({ shot }) => hasShotContent(shot) && !shot.pendingTaskId && !shot.versions?.length);
  if (!pool.length) return { index: -1, reason: "" };
  if (pool.length === 1) return { index: pool[0]!.index, reason: "仅剩这一段未拍，试拍后即可直接用于成片" };

  let bestIndex = pool[0]!.index;
  let bestScore = -Infinity;
  let bestReason = "主角与动作清晰，一次试拍即可验清画风与效果";

  for (const { shot, index } of pool) {
    const visual = shot.visual.trim();
    const refs = getShotReferences(shot, projectAssets);
    const readyRefs = refs.filter(item => !item.missingImage);
    const hasChar = refs.some(item => item.kind === "character") || PROTAGONIST_HINT_REGEX.test(visual);
    const hasPropOrScene = refs.some(item => item.kind === "prop" || item.kind === "scene");
    const hasAction = CORE_ACTION_REGEX.test(visual);
    const hasEmotionTurn = EMOTION_TURN_REGEX.test(visual);
    const isPassiveRepeat = PASSIVE_REPEAT_REGEX.test(visual);
    const cleanLen = visual.replace(/[\p{P}\s]/gu, "").length;
    const lacksContext = cleanLen <= 12 && !hasChar && !hasAction;
    const isTurningPosition = shots.length >= 3 && index >= 1 && index <= Math.min(shots.length - 2, 2);
    const isFinale = shots.length >= 4 && index === shots.length - 1;
    const richness = Math.min(3, Math.floor(cleanLen / 18));

    const score =
      readyRefs.length * 3 +
      (hasChar ? 3 : 0) +
      (hasChar && hasPropOrScene ? 2 : 0) +
      (hasAction ? 3 : 0) +
      (hasEmotionTurn ? 3 : 0) +
      (isTurningPosition ? 2 : index === 0 ? 1 : 0) +
      richness -
      (lacksContext ? 4 : 0) -
      (isPassiveRepeat ? 6 : 0) -
      (isFinale ? 1 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
      if (hasChar && hasAction && hasEmotionTurn) {
        bestReason = "主角清晰且包含关键动作与情绪转折，先试拍它能一次验清画风、角色与表演，满意可直接复用进成片";
      } else if (hasChar && hasPropOrScene && hasAction) {
        bestReason = "主角与关键道具/场景同框且有核心动作，先拍它一次验清画风与一致性";
      } else if (hasChar && readyRefs.length) {
        bestReason = "已绑定主角参考图且画面完整，最适合先看人物长相与画风是否满意";
      } else if (hasAction || hasEmotionTurn) {
        bestReason = "有明确动作与情绪变化，可独立看懂，适合先验画风与自然度";
      } else {
        bestReason = "画面信息较完整，适合先试拍确认画风";
      }
    }
  }
  return { index: bestIndex, reason: bestReason };
}

/** 推荐最适合先试拍的一镜：优先中间有画面和素材绑定的核心镜头（如三镜故事的第 2 镜）。 */
export function recommendedTrialShotIndex(shots: readonly StoryShot[], projectAssets: readonly StoryAsset[]): number {
  return recommendTrialShot(shots, projectAssets).index;
}

export type PreflightIssue = {
  shotId?: string;
  shotIndex?: number;
  shotLabel: string;
  timing?: boolean;
  severity: "error" | "warning";
  message: string;
};

export type StoryPreflightReport = {
  readyShotIds: string[];
  specs: { shotLabel: string; shotId: string; visual: string; spec: ShotVideoSpec; references: string; canUpgrade: boolean }[];
  skippedShots: { shotId: string; shotLabel: string; reason: string }[];
  issues: PreflightIssue[];
  estimatedCalls: number;
  totalPlannedSeconds: number;
  totalAdjustedSeconds: number;
  durationChanged: boolean;
  missingModel: boolean;
  canProceed: boolean;
};

export type ActiveShotStatus = "idle" | "queued" | "submitting" | "running" | "recovering" | "succeeded" | "failed";

export function runStoryPreflight(options: {
  shots: readonly StoryShot[];
  targetShotIds?: readonly string[];
  projectAssets: readonly StoryAsset[];
  config: StoryProductionConfig;
  model?: NodeMediaModel;
  runtimeStatus: Readonly<Record<string, ActiveShotStatus | undefined>>;
  forceIncludeAdopted?: boolean;
  quality?: ShotQuality;
  checkOnly?: boolean;
}): StoryPreflightReport {
  const { shots, projectAssets, config, model, runtimeStatus, forceIncludeAdopted } = options;
  const targetSet = options.targetShotIds ? new Set(options.targetShotIds) : undefined;
  const issues: PreflightIssue[] = [];
  const readyShotIds: string[] = [];
  const specs: StoryPreflightReport["specs"] = [];
  const skippedShots: StoryPreflightReport["skippedShots"] = [];
  let totalPlannedSeconds = 0;
  let totalAdjustedSeconds = 0;

  if (!model && !options.checkOnly) {
    issues.push({
      shotLabel: "全局视频模型",
      severity: "error",
      message: "尚未配置可用视频模型。点「去配置视频模型」填入任意视频接口后，回来即可继续当前镜头，草稿不会丢失。",
    });
  }

  for (let index = 0; index < shots.length; index++) {
    const shot = shots[index]!;
    if (targetSet && !targetSet.has(shot.id)) continue;
    const shotLabel = `第 ${shot.shotNumber || index + 1} 镜`;
    const status = runtimeStatus[shot.id] ?? "idle";

    if (status === "queued" || status === "submitting" || status === "running" || status === "recovering") {
      skippedShots.push({ shotId: shot.id, shotLabel, reason: "正在生成或排队中，自动防重跳过" });
      continue;
    }
    if (shot.pendingTaskId) {
      skippedShots.push({ shotId: shot.id, shotLabel, reason: "有未核对的在途任务，请先点「复查原任务」避免重复提交" });
      issues.push({
        shotId: shot.id,
        shotIndex: index,
        shotLabel,
        severity: "warning",
        message: "存在上次中断的在途任务，请先点击该镜的「复查原任务」确认结果，不会重复提交。",
      });
      continue;
    }
    if (!options.checkOnly && !forceIncludeAdopted && shot.versions?.length) {
      skippedShots.push({ shotId: shot.id, shotLabel, reason: adoptedVideoVersion(shot) ? "已采用成片，跳过不重复生成" : "已有候选视频，请先查看" });
      continue;
    }

    let shotBlocked = false;
    if (!hasShotContent(shot)) {
      shotBlocked = true;
      issues.push({
        shotId: shot.id,
        shotIndex: index,
        shotLabel,
        severity: "error",
        message: "画面描述为空，请先补充这一镜要拍什么。",
      });
    } else {
      const renderability = inspectShotRenderability(shot, config);
      for (const warn of renderability.warnings) {
        issues.push({
          shotId: shot.id,
          shotIndex: index,
          shotLabel,
          severity: "warning",
          message: warn.message,
        });
      }
    }

    const refs = getShotReferences(shot, projectAssets);
    const missingAssets = refs.filter(item => item.missingImage);
    if (missingAssets.length) {
      issues.push({
        shotId: shot.id,
        shotIndex: index,
        shotLabel,
        severity: "warning",
        message: `引用的素材尚未配图：${missingAssets.map(item => item.name).join("、")}（可直接先拍或补图提升一致性）。`,
      });
    }

    const readyImages = refs.filter(item => !!item.image);
    if ((shot.startFrame || shot.endFrame) && readyImages.length) {
      issues.push({ shotId: shot.id, shotIndex: index, shotLabel, severity: "warning",
        message: "已指定首帧或尾帧，本镜仅发送指定帧，普通参考图只保留文字描述。" });
    }
    const modeCheck = selectVideoMode(model, {
      images: shot.startFrame || shot.endFrame ? 0 : readyImages.length,
      hasStartFrame: !!shot.startFrame,
      hasEndFrame: !!shot.endFrame,
    });
    if (model && modeCheck.error) {
      shotBlocked = true;
      issues.push({
        shotId: shot.id,
        shotIndex: index,
        shotLabel,
        severity: "error",
        message: modeCheck.error,
      });
    }

    const durationMatch = matchShotDuration(shot.durationSeconds, model);
    totalPlannedSeconds = seconds(totalPlannedSeconds + shot.durationSeconds);
    totalAdjustedSeconds = seconds(totalAdjustedSeconds + durationMatch.submitDuration);
    if (model && !durationMatch.supported && durationMatch.note) {
      issues.push({
        shotId: shot.id,
        shotIndex: index,
        shotLabel,
        severity: "warning",
        timing: true,
        message: durationMatch.note,
      });
    }

    if (model) {
      const { spec, supported, canUpgrade } = planVideoSpec(shot, model, config, options.quality ?? "standard");
      if (!supported) {
        issues.push({ shotId: shot.id, shotIndex: index, shotLabel, severity: "error",
          message: `此模型在 ${spec.duration} 秒下不支持 ${config.ratio}，请调整比例、时长或更换模型。` });
        continue;
      }
      if (shotBlocked) continue;
      const frames = [shot.startFrame && "首帧", shot.endFrame && "尾帧"].filter(Boolean);
      const references = frames.length ? frames.join(" + ") : !readyImages.length ? "文字生成"
        : modeCheck.useStartEnd || modeCheck.mode === "singleImage" ? (readyImages.length === 2 ? "首帧 + 尾帧" : "首帧")
        : `${readyImages.length} 张参考图`;
      specs.push({ shotLabel, shotId: shot.id, visual: shot.promptOverride?.trim() || shot.visual, spec, references, canUpgrade });
      readyShotIds.push(shot.id);
    }
  }

  return {
    readyShotIds,
    specs,
    skippedShots,
    issues,
    estimatedCalls: readyShotIds.length,
    totalPlannedSeconds,
    totalAdjustedSeconds,
    durationChanged: totalAdjustedSeconds !== totalPlannedSeconds,
    missingModel: !model,
    canProceed: !!model && readyShotIds.length > 0 && !issues.some(item => item.severity === "error"),
  };
}

/** 从正在预览的 `<video>` 元素截取当前帧为 PNG Blob，用于衔接下一镜首帧或参考图。 */
export function captureVideoFrameBlob(video: HTMLVideoElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!video.videoWidth || !video.videoHeight) {
      reject(new Error("视频尚未加载出画面，请稍等后再截帧"));
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      reject(new Error("无法创建画布截取视频帧"));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) reject(new Error("截帧导出失败"));
      else resolve(blob);
    }, "image/png");
  });
}
