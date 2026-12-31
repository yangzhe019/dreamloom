import {
  adoptedVideoVersion,
  hasOriginalShotTiming,
  normalizeVisualBible,
  recommendStoryDuration,
  seconds,
  type StoryAsset,
  type StoryAssetKind,
  type StoryProductionConfig,
  type StoryShot,
  type StoryVisualBible,
} from "./localStory";
import { assetPattern, formatVisualBibleCompact, STORY_STYLE_PRESETS } from "./storyProduction";

export type KickoffPace = "fast" | "balanced" | "slow";
export type KickoffEndingTone = "preserve" | "warmer" | "funnier" | "twist";
export type KickoffPlayfulMode = "none" | "chibi_sidekick" | "system_hud" | "both";

export type KickoffSpec = {
  mode: "expand" | "ending_only" | "polish_shot";
  targetShotId?: string;
  styleId: string;
  stylePrompt: string;
  ratio: StoryProductionConfig["ratio"];
  targetTotalSeconds: number;
  singleShotSeconds: number;
  pace: KickoffPace;
  endingTone: KickoffEndingTone;
  playfulMode: KickoffPlayfulMode;
  extraNote: string;
};

export type PlannedAssetDraft = {
  tempId: string;
  name: string;
  kind: StoryAssetKind;
  description: string;
  lockedTraits?: string;
  parentAssetName?: string;
  selected: boolean;
};

export type PlannedShotDraft = {
  tempId: string;
  shotNumber: number;
  visual: string;
  dialogue: string;
  durationSeconds: number;
  shotSize: string;
  cameraMove: string;
  sound: string;
  continuityNote?: string;
  assetNames: string[];
  selected: boolean;
};

export type StoryExpandPlan = {
  summary: string;
  visualBible?: StoryVisualBible;
  assets: PlannedAssetDraft[];
  shots: PlannedShotDraft[];
  totalSeconds: number;
  /** 单镜润色/改结尾时记录原始文案用于直观 Diff 对比 */
  originalTargetVisual?: string;
  originalTargetDialogue?: string;
  targetShotId?: string;
};

export const KICKOFF_PACE_LABELS: Record<KickoffPace, string> = {
  fast: "快节奏紧凑",
  balanced: "标准均衡",
  slow: "慢节奏舒缓",
};

export const KICKOFF_ENDING_LABELS: Record<KickoffEndingTone, { label: string; hint: string }> = {
  preserve: { label: "尊重原稿结局", hint: "保留作者写好的走向，不强加反转" },
  warmer: { label: "更温暖走心", hint: "用具体小动作传递情绪回甘" },
  funnier: { label: "更好笑有反差", hint: "留出笑点后的停顿与反差动作" },
  twist: { label: "留点悬念反转", hint: "用最后一镜改写观众对前面的理解" },
};

export const KICKOFF_PLAYFUL_LABELS: Record<KickoffPlayfulMode, { label: string; hint: string }> = {
  none: { label: "纯正剧无 Q 版", hint: "保持纯粹影视质感（默认）" },
  chibi_sidekick: { label: "启用 Q 版吐槽小人", hint: "自动为主角生成绑定母图的 Q 版吐槽小人资产" },
  system_hud: { label: "启用悬浮系统光幕", hint: "增加趣味半透明提示框道具增强节奏感" },
  both: { label: "两者同时启用", hint: "Q 版小人 + 悬浮光幕组合出梗" },
};

/** 自动从原稿正文预判默认叙事节奏与推荐总时长（借鉴简单AI 6.0.4 开工确认卡自动回填）。 */
export function inferDefaultKickoffSpec(options: {
  source: string;
  shots: readonly StoryShot[];
  production: StoryProductionConfig;
  mode?: KickoffSpec["mode"];
  targetShotId?: string;
}): KickoffSpec {
  const text = `${options.source}\n${options.shots.map(s => s.visual).join("\n")}`;
  let pace: KickoffPace = "balanced";
  if (/舒缓|安静|慢慢|温暖|治愈|清晨|空街|微风|静静|诗意|怀旧/.test(text)) pace = "slow";
  else if (/紧凑|反转|爽剧|追逐|爆发|突然|紧张|爆笑|快节奏|一秒/.test(text)) pace = "fast";

  const currentTotal = seconds(options.shots.reduce((sum, s) => sum + s.durationSeconds, 0));
  const preserveTiming = hasOriginalShotTiming(options.source, options.shots) || options.shots.some(s => s.durationSeconds !== 5);
  const recommendedTotal = recommendStoryDuration(options.source).seconds;
  const targetTotalSeconds = preserveTiming && currentTotal > 0 ? currentTotal : options.shots.length <= 1 ? recommendedTotal : currentTotal;
  const singleShotSeconds = preserveTiming && options.shots.length ? seconds(currentTotal / options.shots.length) : 5;
  const preset = STORY_STYLE_PRESETS.find(item => item.id === options.production.styleId);

  return {
    mode: options.mode ?? "expand",
    targetShotId: options.targetShotId,
    styleId: options.production.styleId,
    stylePrompt: options.production.stylePrompt || preset?.prompt || "",
    ratio: options.production.ratio,
    targetTotalSeconds,
    singleShotSeconds,
    pace,
    endingTone: options.mode === "ending_only" ? "twist" : "preserve",
    playfulMode: "none",
    extraNote: "",
  };
}

/** 根据开工确认卡构造严格结构化 JSON 提示词：把抽象情绪转为可拍动作、明确母图依赖、单镜一个主动作。 */
export function buildStoryWriterPrompts(options: {
  source: string;
  shots: readonly StoryShot[];
  existingAssets: readonly StoryAsset[];
  spec: KickoffSpec;
}) {
  const { source, shots, existingAssets, spec } = options;
  const originalTiming = hasOriginalShotTiming(source, shots);
  const keepTiming = shots.length > 0 && (originalTiming || shots.some(shot => shot.durationSeconds !== 5)) &&
    spec.targetTotalSeconds === seconds(shots.reduce((n, shot) => n + shot.durationSeconds, 0)) &&
    spec.singleShotSeconds === seconds(spec.targetTotalSeconds / shots.length);
  const targetCount = keepTiming ? shots.length : Math.max(1, Math.min(
    Math.floor(spec.targetTotalSeconds / 5), Math.round(spec.targetTotalSeconds / spec.singleShotSeconds),
  ));
  const originalDurations = spec.mode !== "expand" ? undefined : keepTiming
    ? shots.map(shot => shot.durationSeconds)
    : Array.from({ length: targetCount }, (_, i) => {
      // 相邻边界相减，非整除的时长也能精确分配到最后一段。
      const boundary = (n: number) => Math.round(n * spec.targetTotalSeconds / targetCount);
      return boundary(i + 1) - boundary(i);
    });

  const systemPrompt = [
    "你是织梦工坊（DreamLoom）的资深短片导演兼分镜编剧。你的目标不是堆砌华丽形容词，而是写出画面精美、动作具体、情绪或笑点成立、能直接交给视频模型拍摄的分镜脚本。",
    "",
    "核心创作准则：",
    "1. 【把抽象情绪变成具体动作】绝不写“它很珍惜/她很难过/气氛很温馨”，而要写成“它把纸飞机放进胸前小格子，镜头拉近里面整齐排着许多旧纸飞机”。",
    "2. 【每镜只保留一个主要动作】连续的小动作可合并；若单镜时长 >= 10 秒，可在画面描述内用「0-5秒：… 5-10秒：…」分拍写清镜头衔接。",
    "3. 【尊重作者原意】若用户选择了“尊重原稿结局”，必须保留原文已写明的结局，绝不擅自强加煽情或反转。",
    "4. 【跨镜一致性与母图依赖】提取核心人物、场景、道具作为资产；画面描述中引用资产时使用 `@资产名`（例如 `@邮差机器人`、`@蓝纸飞机`）。如果同一角色有换装、Q 版吐槽小人或不同状态，必须在 `parentAssetName` 字段填上其基础人物的名称，便于系统先生成母图定妆照再生成变体。",
    "5. 【接戏】单镜画面写清动作从哪里开始、停在哪里。同一场景相邻两镜沿用人物朝向、视线、服饰、持物手与光源位置，动作变化写出原因。横移保持同一方向，换轴时给出过渡。每镜都应能单独拍摄，避免只写‘同上’。",
    "6. 【节奏、故事变化与黄金前 2 秒】第 1 镜前 1～2 秒必须让主角清晰入画并展示可见目标或悬念（避免先拍空景或遮挡主角）；中段必须设计具体的意外、误会或阻力与情绪起伏（绝不为了凑时长反复写“继续等待/再次抬头/张望”）；结尾用具体动作或物件回应开场形成回甘或反转。景别随信息变化，给关键反应留出停顿。保留作者已写明的完整情节和节奏。",
    "7. 【AI 视频物理与动作自然度防畸变】禁止描写违背生物解剖或极易导致画面穿帮的肢体动作（例如让动物翅膀去抓握栏杆/工具、让爪子操作复杂精细物件、多人手臂交错遮挡）。改写为贴合真实形态的自然动作（例如双脚稳立地面、伸长脖子把下巴轻靠在横木上、自然转身或低头对视）。",
    "8. 【全片视觉圣经与外观锁定】在 visualBible 中给出全片统一的主色调、光线、材质、镜头语言和情绪弧线；每个核心资产的 lockedTraits 写清跨镜绝不可变的特征（如服饰颜色、标志道具、毛发/发型）；若某镜有剧情状态变化（如衣服淋湿、拿到某物件），写在 continuityNote 中。",
    "9. 【严格输出纯 JSON】不要输出任何解释或前后缀，仅输出符合下方结构的 JSON 对象：",
    `{
  "summary": "一句简短说明本版构思或改动亮点",
  "visualBible": {
    "palette": "全片主色调",
    "lighting": "主光线与光影关系",
    "texture": "画面材质与细节",
    "cameraStyle": "统一镜头语言",
    "moodArc": "开场→转折→结尾的色彩情绪变化"
  },
  "assets": [
    { "name": "资产名称", "kind": "character|scene|prop", "description": "具体外貌/服饰/材质/光影锚点，30-80字", "lockedTraits": "跨镜不可变特征，如：亮黄色绒毛、鲜红针织围巾", "parentAssetName": "可选，若为某人物的换装或Q版变体则填母人物名称" }
  ],
  "shots": [
    { "shotNumber": 1, "visual": "具体可拍的画面与动作，引用资产用 @资产名", "dialogue": "对白或旁白，无对白填 空字符串", "durationSeconds": 5, "shotSize": "全景|中景|近景|特写", "cameraMove": "固定|缓推|跟拍|拉近等", "sound": "具体环境声或音效", "continuityNote": "可选，本镜起需要延续的状态变化如：围巾已淋湿" }
  ]
}`,
  ].join("\n");

  const existingShotLines = shots.map((shot, idx) =>
    `第${shot.shotNumber || idx + 1}镜（${shot.durationSeconds}秒）：画面=${shot.visual || "空"} | 台词=${shot.dialogue || "无"} | 声音=${shot.sound || "无"}`,
  ).join("\n");

  const existingAssetLines = existingAssets.length
    ? existingAssets.map(a => `- [${a.kind}] ${a.name}${a.description ? `：${a.description}` : ""}`).join("\n")
    : "暂无";

  const playfulInstruction = spec.playfulMode === "none"
    ? "纯正剧风格，不添加 Q 版角色或系统弹窗。"
    : spec.playfulMode === "chibi_sidekick"
      ? "请在资产中为主角新增一个 Q 版吐槽小人（设置 parentAssetName 指向主角），并在合适镜头让它出场制造趣味反差。"
      : spec.playfulMode === "system_hud"
        ? "请在资产中新增一个半透明悬浮系统光幕道具（kind=prop），在关键转折镜头弹出趣味文字提示。"
        : "同时启用 Q 版吐槽小人（绑定主角母图）与悬浮系统光幕道具，增强喜剧节奏。";

  let taskBlock = "";
  if (spec.mode === "ending_only") {
    const last = shots.at(-1);
    taskBlock = [
      `任务模式：只改写最后一镜（第 ${last?.shotNumber || shots.length} 镜），前面 ${Math.max(0, shots.length - 1)} 镜保持原意不改。`,
      `结尾调整方向：${KICKOFF_ENDING_LABELS[spec.endingTone].label}（${KICKOFF_ENDING_LABELS[spec.endingTone].hint}）。`,
      `请只输出 1 条 shots（即改写后的最后一镜），如需新增关键道具可列在 assets 中。`,
    ].join("\n");
  } else if (spec.mode === "polish_shot" && spec.targetShotId) {
    const idx = Math.max(0, shots.findIndex(s => s.id === spec.targetShotId));
    const target = shots[idx]!;
    taskBlock = [
      `任务模式：仅润色第 ${target.shotNumber || idx + 1} 镜，使动作更具体、更有画面感且衔接上下文，不改动其他镜头。`,
      `当前该镜内容：画面="${target.visual}"，台词="${target.dialogue}"，时长=${target.durationSeconds}秒。`,
      `请只输出 1 条 shots（即润色后的该镜）。`,
    ].join("\n");
  } else {
    taskBlock = [
      `任务模式：根据创意与开工规格，展开为一套完整可拍的分镜方案。`,
      keepTiming ? `逐镜保留原稿的 ${targetCount} 个镜头、顺序、各镜时长、分拍和对白时间点，合计 ${spec.targetTotalSeconds} 秒。`
        : `严格按顺序输出 ${targetCount} 镜，各镜时长（秒）依次为 ${originalDurations?.join("、")}，总计 ${spec.targetTotalSeconds} 秒。`,
      !keepTiming && targetCount >= 3
        ? `第 1 镜让观众看见主角想做的事。第 ${Math.ceil(targetCount / 2)} 镜给出一次可见的变化，最后一镜拍出结果。相邻两镜不要重演同一个动作。` : "",
      `结尾方向：${KICKOFF_ENDING_LABELS[spec.endingTone].label}（${KICKOFF_ENDING_LABELS[spec.endingTone].hint}）。`,
    ].join("\n");
  }

  const userPrompt = [
    taskBlock,
    `视觉画风：${spec.stylePrompt || "自然写实"}`,
    `画面比例：${spec.ratio}`,
    `叙事节奏：${KICKOFF_PACE_LABELS[spec.pace]}`,
    `趣味表现：${playfulInstruction}`,
    spec.extraNote.trim() ? `作者补充要求：${spec.extraNote.trim()}` : "",
    "",
    "【创作原稿】",
    source.trim() || existingShotLines,
    "",
    "【当前分镜草稿】",
    existingShotLines,
    "",
    "【已有项目素材】",
    existingAssetLines,
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt, originalDurations, rejectRepetition: spec.mode === "expand" && !originalTiming };
}

function extractJsonObjectText(raw: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced ? fenced[1]! : raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) return candidate.slice(start, end + 1);
  return candidate;
}

/** 宽容解析 AI 输出的 JSON 分镜方案，并校验字段、自动提取 `@资产名` 引用。 */
export function parseStoryExpandPlan(
  rawText: string,
  options?: { targetShot?: StoryShot; defaultDuration?: number; originalDurations?: readonly number[]; rejectRepetition?: boolean },
): StoryExpandPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObjectText(rawText));
  } catch {
    throw new Error("模型返回的内容不是有效分镜结构，请重试或换一个语言模型。");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("分镜方案结构为空，请重试。");
  }
  const obj = parsed as { summary?: unknown; visualBible?: unknown; assets?: unknown; shots?: unknown };
  const visualBible = normalizeVisualBible(obj.visualBible as Partial<StoryVisualBible> | undefined);
  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const rawShots = Array.isArray(obj.shots) ? obj.shots : [];
  if (!rawShots.length) {
    throw new Error("模型未返回任何分镜条目，请重试。");
  }

  const seenAssetNames = new Set<string>();
  const assets: PlannedAssetDraft[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const name = typeof a.name === "string" ? a.name.trim().replace(/^@+/, "") : "";
    if (!name || seenAssetNames.has(name)) continue;
    seenAssetNames.add(name);
    const kind: StoryAssetKind = a.kind === "scene" || a.kind === "prop" ? a.kind : "character";
    const description = typeof a.description === "string" ? a.description.trim() : "";
    const lockedTraits = typeof a.lockedTraits === "string" && a.lockedTraits.trim() ? a.lockedTraits.trim() : undefined;
    const parentAssetName = typeof a.parentAssetName === "string" && a.parentAssetName.trim() && a.parentAssetName.trim() !== name
      ? a.parentAssetName.trim().replace(/^@+/, "")
      : undefined;
    assets.push({
      tempId: crypto.randomUUID(),
      name,
      kind,
      description,
      lockedTraits,
      parentAssetName,
      selected: true,
    });
  }

  const allAssetNames = assets.map(a => a.name);
  const fallbackDur = options?.defaultDuration && options.defaultDuration > 0 ? options.defaultDuration : 5;
  const originalDurations = options?.targetShot ? [options.targetShot.durationSeconds] : options?.originalDurations;
  const shots: PlannedShotDraft[] = [];

  for (let i = 0; i < rawShots.length; i++) {
    const item = rawShots[i];
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const visual = typeof s.visual === "string" ? s.visual.trim() : "";
    const dialogue = typeof s.dialogue === "string" ? s.dialogue.trim() : "";
    if (!visual || /^(?:无|待补充|同上|略)$/.test(visual)) continue;
    const previous = shots.at(-1);
    const action = (value: string) => value.replace(/[\s@\p{P}]/gu, "");
    if (options?.rejectRepetition && previous && action(previous.visual) === action(visual) && previous.dialogue === (dialogue === "无" ? "" : dialogue)) {
      throw new Error(`第 ${i}、${i + 1} 段画面和台词重复，已保留当前故事，可直接从原稿继续。`);
    }
    const durNum = Number(s.durationSeconds);
    const durationSeconds = originalDurations?.[i] ?? (Number.isFinite(durNum) && durNum >= 1 && durNum <= 30 ? seconds(durNum) : fallbackDur);
    const mentioned = [...new Set(Array.from(visual.matchAll(assetPattern(allAssetNames, false)), match => match[1]!))];
    const continuityNote = typeof s.continuityNote === "string" && s.continuityNote.trim() && s.continuityNote.trim() !== "无"
      ? s.continuityNote.trim()
      : undefined;
    shots.push({
      tempId: crypto.randomUUID(),
      shotNumber: typeof s.shotNumber === "number" && s.shotNumber > 0 ? Math.round(s.shotNumber) : shots.length + 1,
      visual,
      dialogue: dialogue === "无" ? "" : dialogue,
      durationSeconds,
      shotSize: typeof s.shotSize === "string" ? s.shotSize.trim() : "",
      cameraMove: typeof s.cameraMove === "string" ? s.cameraMove.trim() : "",
      sound: typeof s.sound === "string" ? s.sound.trim() : "",
      continuityNote,
      assetNames: mentioned,
      selected: true,
    });
  }

  if (!shots.length) throw new Error("解析出的分镜内容为空，请重试。");
  if (originalDurations && (rawShots.length !== originalDurations.length || shots.length !== originalDurations.length)) {
    throw new Error(`本次需要 ${originalDurations.length} 镜，模型返回 ${rawShots.length} 镜，其中 ${shots.length} 镜有效。已保留原稿，请核对后再试。`);
  }

  return {
    summary: typeof obj.summary === "string" && obj.summary.trim() ? obj.summary.trim() : `已整理 ${shots.length} 个分镜与 ${assets.length} 项素材`,
    visualBible,
    assets,
    shots,
    totalSeconds: seconds(shots.reduce((sum, s) => sum + s.durationSeconds, 0)),
    originalTargetVisual: options?.targetShot?.visual,
    originalTargetDialogue: options?.targetShot?.dialogue,
    targetShotId: options?.targetShot?.id,
  };
}

/** 合并采纳 AI 方案中的资产（自动解析母图依赖，不覆盖已有参考图）与分镜（保护已采纳成片）。 */
export function applyStoryExpandPlan(options: {
  plan: StoryExpandPlan;
  existingShots: readonly StoryShot[];
  existingAssets: readonly StoryAsset[];
  applyMode: "replace_all" | "preserve_adopted" | "target_only";
}): { shots: StoryShot[]; assets: StoryAsset[]; preservedCount: number } {
  const { plan, existingShots, existingAssets, applyMode } = options;

  // 1. 合并资产（同名复用原 ID 与已生成图片，补全描述与母图关系）
  const nextAssets: StoryAsset[] = existingAssets.map(item => ({ ...item }));
  const byName = new Map(nextAssets.map(item => [item.name, item]));
  const selectedDraftAssets = plan.assets.filter(a => a.selected);

  for (const draft of selectedDraftAssets) {
    const existing = byName.get(draft.name);
    if (existing) {
      if (!existing.description && draft.description) existing.description = draft.description;
      if (!existing.lockedTraits && draft.lockedTraits) existing.lockedTraits = draft.lockedTraits;
    } else {
      const created: StoryAsset = {
        id: crypto.randomUUID(),
        name: draft.name,
        kind: draft.kind,
        description: draft.description || undefined,
        lockedTraits: draft.lockedTraits || undefined,
        sheetMode: "turnaround",
      };
      nextAssets.push(created);
      byName.set(created.name, created);
    }
  }

  // 二次绑定 parentAssetId（母图依赖）
  for (const draft of selectedDraftAssets) {
    if (!draft.parentAssetName) continue;
    const child = byName.get(draft.name);
    const parent = byName.get(draft.parentAssetName);
    if (child && parent && child.id !== parent.id && !child.parentAssetId) {
      child.parentAssetId = parent.id;
    }
  }

  const resolveAssetIds = (draft: PlannedShotDraft): string[] => {
    const ids = new Set<string>();
    for (const name of draft.assetNames) {
      const found = byName.get(name);
      if (found) ids.add(found.id);
    }
    for (const match of draft.visual.matchAll(assetPattern([...byName.keys()]))) {
      ids.add(byName.get(match[1]!)!.id);
    }
    return [...ids];
  };

  const selectedShots = plan.shots.filter(s => s.selected);
  if (!selectedShots.length) {
    return { shots: [...existingShots], assets: nextAssets, preservedCount: 0 };
  }

  // 2. 单镜/改结尾模式：只更新目标镜，绝对不动前面镜头与已采纳成片
  if (applyMode === "target_only" && plan.targetShotId) {
    const draft = selectedShots[0]!;
    const boundIds = resolveAssetIds(draft);
    const shots = existingShots.map(shot => {
      if (shot.id !== plan.targetShotId || shot.pendingTaskId) return shot;
      return {
        ...shot,
        promptOverride: undefined,
        visual: draft.visual,
        dialogue: draft.dialogue,
        durationSeconds: draft.durationSeconds,
        shotSize: draft.shotSize || shot.shotSize,
        cameraMove: draft.cameraMove || shot.cameraMove,
        sound: draft.sound || shot.sound,
        continuityNote: draft.continuityNote ?? shot.continuityNote,
        assetIds: boundIds.length ? Array.from(new Set([...(shot.assetIds ?? []), ...boundIds])) : shot.assetIds,
      };
    });
    return { shots, assets: nextAssets, preservedCount: existingShots.length - 1 };
  }

  // 3. 整集展开模式：支持保护已采纳成片，避免把已经花钱拍好的镜头误覆盖
  let preservedCount = 0;
  const nextShots: StoryShot[] = [];
  // 局部勾选保留计划的原始位置和未勾选镜头，避免后续镜头的素材整体前移。
  const partial = selectedShots.length !== plan.shots.length;
  const totalLen = Math.max(plan.shots.length, existingShots.length);
  for (let index = 0; index < totalLen; index++) {
    const prev = existingShots[index];
    const draft = plan.shots[index];
    if (prev && (prev.pendingTaskId || (partial && !draft?.selected)
      || (applyMode === "preserve_adopted" && (!!adoptedVideoVersion(prev) || !!prev.versions?.length)))) {
      preservedCount++;
      nextShots.push({ ...prev, shotNumber: nextShots.length + 1 });
      continue;
    }
    if (!draft?.selected) continue;
    const boundIds = resolveAssetIds(draft);
    nextShots.push({
      ...prev,
      id: prev?.id ?? crypto.randomUUID(),
      promptOverride: undefined,
      shotNumber: nextShots.length + 1,
      visual: draft.visual,
      dialogue: draft.dialogue,
      durationSeconds: draft.durationSeconds,
      shotSize: draft.shotSize,
      cameraMove: draft.cameraMove,
      sound: draft.sound,
      continuityNote: draft.continuityNote ?? prev?.continuityNote,
      scene: prev?.scene || "场1",
      segment: prev?.segment || "",
      image: prev?.image,
      assetIds: boundIds.length ? boundIds : undefined,
      versions: prev?.versions,
      adoptedVersionId: applyMode === "replace_all" ? undefined : prev?.adoptedVersionId,
    });
  }

  return { shots: nextShots, assets: nextAssets, preservedCount };
}

/** 生成三视图身份板生图提示词（融入全片视觉圣经与不可变外观锁，且保持干净无杂字便于视频模型直接参考）。 */
export function buildAssetSheetPrompt(
  asset: StoryAsset,
  stylePrompt: string,
  parentAsset?: StoryAsset,
  visualBible?: StoryVisualBible,
): string {
  const mode = asset.sheetMode ?? "turnaround";
  const parts: string[] = [];
  if (stylePrompt.trim()) parts.push(stylePrompt.trim());
  const bibleText = formatVisualBibleCompact(visualBible);
  if (bibleText) parts.push(`全片视觉规范：${bibleText}`);

  if (mode === "turnaround") {
    if (asset.kind === "character") {
      parts.push(
        `专业影视人物定妆身份板（Character Sheet），干净纯浅灰背景、画面不加文字标题与水印，同画面整齐排布：全身正面、侧面、背面三视图，以及清晰面部表情特写与服饰材质细节`,
      );
    } else if (asset.kind === "prop") {
      parts.push(
        `专业影视道具三视图（Prop Turnaround Sheet），棚拍微距静物摄影，纯色干净背景、无文字水印，同画面清晰展示正面、侧面与局部材质特写`,
      );
    } else {
      parts.push(
        `专业影视场景身份板（Environment Concept Sheet），清晰空间透视、主光方向、色彩氛围与关键建筑/陈设细节，画面中不出现人物与文字`,
      );
    }
  } else {
    parts.push(
      asset.kind === "character"
        ? "清晰人物定妆肖像照，构图居中，面部与服装细节完整，无文字水印"
        : asset.kind === "prop"
          ? "道具静物特写，清晰还原材质与造型，无文字水印"
          : "电影感空镜场景设定图，空间层次分明，无人物与文字",
    );
  }

  parts.push(`主体名称：${asset.name}`);
  if (parentAsset) {
    const inheritedLock = parentAsset.lockedTraits ? `（保留母图核心特征：${parentAsset.lockedTraits}）` : "";
    parts.push(
      `基于定妆母图「${parentAsset.name}」保持面部五官与核心身份特征高度一致${inheritedLock}，在此基础上呈现本状态的服装或形态变化`,
    );
  }
  if (asset.lockedTraits?.trim()) {
    parts.push(`不可变标志性特征（必须清晰准确呈现）：${asset.lockedTraits.trim()}`);
  }
  if (asset.description?.trim()) {
    parts.push(`核心特征：${asset.description.trim()}`);
  }
  return parts.join("。");
}

/** 按定妆母图依赖对缺图资产做拓扑排序，确保母图始终先于子变体生成，且环路安全降级。 */
export function planAssetGenerationOrder(assets: readonly StoryAsset[]): {
  orderedIds: string[];
  parentMap: Record<string, string | undefined>;
} {
  const missing = assets.filter(item => !item.image);
  const byId = new Map(assets.map(item => [item.id, item]));
  const missingSet = new Set(missing.map(item => item.id));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const orderedIds: string[] = [];
  const parentMap: Record<string, string | undefined> = {};

  const visit = (id: string) => {
    if (visited.has(id) || visiting.has(id)) return;
    visiting.add(id);
    const asset = byId.get(id);
    if (asset?.parentAssetId && byId.has(asset.parentAssetId)) {
      parentMap[id] = asset.parentAssetId;
      if (missingSet.has(asset.parentAssetId)) {
        visit(asset.parentAssetId);
      }
    }
    visiting.delete(id);
    visited.add(id);
    orderedIds.push(id);
  };

  for (const item of missing) visit(item.id);
  return { orderedIds, parentMap };
}
