import {
  adoptedVideoVersion,
  hasShotContent,
  seconds,
  type StoryAsset,
  type StoryProductionConfig,
  type StoryShot,
} from "./localStory";
import { assetPattern, getShotReferences, inspectShotRenderability, sanitizeVideoPromptText } from "./storyProduction";

export type DirectorNoteSeverity = "tip" | "warning";

export type DirectorDiagnostic = {
  id: string;
  category: "opening" | "emotion" | "pacing" | "ending" | "asset" | "renderability";
  severity: DirectorNoteSeverity;
  shotId?: string;
  shotNumber?: number;
  title: string;
  detail: string;
  quickCommand?: string;
};

export type OpeningAlternative = {
  id: string;
  label: string;
  hookType: string;
  visual: string;
  dialogue: string;
  sound: string;
  shotSize: string;
  cameraMove: string;
  whyItWorks: string;
  source: "ai" | "template";
};

export type EndingTrackKey = "warm" | "comedy" | "twist";

export type EndingAlternative = {
  id: string;
  track: EndingTrackKey;
  label: string;
  styleBadge: string;
  visual: string;
  dialogue: string;
  sound: string;
  shotSize: string;
  cameraMove: string;
  tailHoldSeconds: number;
  whyItWorks: string;
  qualityScore: number;
  qualityHints: string[];
  source: "ai" | "template";
};

export const ENDING_TRACKS: readonly {
  key: EndingTrackKey;
  label: string;
  styleBadge: string;
  directive: string;
  defaultHold: number;
}[] = [
  {
    key: "comedy",
    label: "方案 A · 反差笑点收尾",
    styleBadge: "反差喜剧",
    directive: "用出人意料却合情理的小反转或角色反差动作收尾，在笑点落定后留出 0.8~1 秒无台词停顿，切忌强行煽情。",
    defaultHold: 0.8,
  },
  {
    key: "warm",
    label: "方案 B · 细节回味收尾",
    styleBadge: "温情余韵",
    directive: "用前面埋下的道具或习惯细节完成情绪呼应，通过具体手部/眼神小动作让观众自己发现暖意，严禁直接写“很感动/很温馨”等抽象词。",
    defaultHold: 1,
  },
  {
    key: "twist",
    label: "方案 C · 悬念留白收尾",
    styleBadge: "悬念反转",
    directive: "在最后 1 秒通过声音、视线转向或画面角落的新线索抛出悬念，让人忍不住想看下一集，动作干脆收尾定格。",
    defaultHold: 0.6,
  },
];

export type NaturalEditChange = {
  shotId: string;
  shotNumber: number;
  reason: string;
  beforeVisual: string;
  afterVisual: string;
  beforeDialogue: string;
  afterDialogue: string;
  beforeSound: string;
  afterSound: string;
  shotSize?: string;
  cameraMove?: string;
  hasAdoptedVideo: boolean;
  selected: boolean;
};

export type NaturalEditPlan = {
  instruction: string;
  summary: string;
  changes: NaturalEditChange[];
};

const ABSTRACT_EMOTION_REGEX =
  /(很开心|非常开心|很伤心|非常难过|很难过|很感动|非常感动|很珍惜|非常珍惜|很愤怒|非常生气|气氛温馨|充满希望|无比激动|心里很痛|感到绝望|十分欣慰)/g;

const HOOK_ACTION_REGEX =
  /(突然|猛地|一瞬间|推开|滑出|响起|亮起|停住|转身|抬头|掉落|撞上|定格|特写|打破|出现|睁眼|递出|发现)/;

export const QUICK_DIRECTOR_COMMANDS: readonly { label: string; command: string }[] = [
  { label: "开场更有悬念", command: "优化第 1 镜的开场钩子，让前 3 秒更有悬念与画面吸引力，其余镜头不动" },
  { label: "结尾更温暖", command: "把最后一镜改得更温暖走心，用具体小动作替代抽象抒情，前面镜头保持不变" },
  { label: "笑点加反差", command: "加强转折与结尾的反差笑点，给观众留出 1 秒反应停顿" },
  { label: "抽象变具体动作", command: "把画面里偏抽象的情绪描写改写成一眼能看懂的具体动作和特写镜头" },
  { label: "夜景冷光氛围", command: "把关键镜头改成雨夜或清冷蓝调光线，强化电影景深和环境声细节" },
];

/** 本地零模型实时导演诊断：检查开场钩子、抽象情绪词、节奏变化、结尾落点与素材绑定。 */
export function analyzeStoryDirection(
  shots: readonly StoryShot[],
  assets: readonly StoryAsset[],
  _production?: StoryProductionConfig,
): DirectorDiagnostic[] {
  const notes: DirectorDiagnostic[] = [];
  if (!shots.length) return notes;

  // 1. 开场第 1 镜钩子强度
  const first = shots[0]!;
  const firstNum = first.shotNumber || 1;
  if (hasShotContent(first)) {
    const trimmed = first.visual.trim();
    if (trimmed.length < 14) {
      notes.push({
        id: `opening-short-${first.id}`,
        category: "opening",
        severity: "warning",
        shotId: first.id,
        shotNumber: firstNum,
        title: `第 ${firstNum} 镜开场画面偏简略`,
        detail: "黄金前 3 秒建议交代清晰主体、具体动作和光线氛围，可用「A/B 开头试看」比较两种开场。",
        quickCommand: `丰富第 ${firstNum} 镜的开场画面细节，交代主角动作、光线和第一眼悬念`,
      });
    } else if (!HOOK_ACTION_REGEX.test(trimmed) && shots.length >= 2) {
      notes.push({
        id: `opening-hook-${first.id}`,
        category: "opening",
        severity: "tip",
        shotId: first.id,
        shotNumber: firstNum,
        title: `第 ${firstNum} 镜可尝试增强开场钩子`,
        detail: "开场如果加入一个反常细节、声音或瞬间动作，观众更容易留下来看完后续。",
        quickCommand: `强化第 ${firstNum} 镜的开场悬念或视觉钩子，不改动后续剧情走向`,
      });
    }
  }

  // 2. 抽象情绪词检测（视频模型拍不出“它很珍惜”，需要具体动作）
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i]!;
    const num = shot.shotNumber || i + 1;
    const matches = [...new Set(Array.from(shot.visual.matchAll(ABSTRACT_EMOTION_REGEX), m => m[1]!))];
    if (matches.length) {
      notes.push({
        id: `emotion-${shot.id}`,
        category: "emotion",
        severity: "warning",
        shotId: shot.id,
        shotNumber: num,
        title: `第 ${num} 镜含抽象情绪词：${matches.join("、")}`,
        detail: "视频模型更擅长拍具体动作和神态。建议改成手部动作、眼神变化或特写道具细节。",
        quickCommand: `把第 ${num} 镜里的「${matches.join("、")}」改写成具体可拍的动作与眼神特写`,
      });
    }

    // 2b. 确定性视频可拍性体检（渲染黑名单 / 单镜多运镜冲突 / 台词超速）
    if (hasShotContent(shot)) {
      const renderability = inspectShotRenderability(shot, _production);
      if (renderability.bannedTerms.length) {
        notes.push({
          id: `render-banned-${shot.id}`,
          category: "renderability",
          severity: "warning",
          shotId: shot.id,
          shotNumber: num,
          title: `第 ${num} 镜含易出塑料感的空洞词：${renderability.bannedTerms.join("、")}`,
          detail: "空洞夸赞词和相机型号名会干扰视频模型（提交时会自动净化），建议换成具体焦段与光源。",
          quickCommand: `去掉第 ${num} 镜的空洞词（${renderability.bannedTerms.join("、")}），改用具体景别、光线与动作描写`,
        });
      }
      if (renderability.conflictingMoves.length) {
        notes.push({
          id: `render-moves-${shot.id}`,
          category: "renderability",
          severity: "warning",
          shotId: shot.id,
          shotNumber: num,
          title: `第 ${num} 镜含多种互斥运镜：${renderability.conflictingMoves.join(" + ")}`,
          detail: "一镜只执行 1 个平稳主运镜最不容易画面果冻或人物变形。",
          quickCommand: `精简第 ${num} 镜运镜，只保留 1 个最贴合动作的主运镜`,
        });
      }
      if (renderability.dialogueTooLong) {
        notes.push({
          id: `render-speech-${shot.id}`,
          category: "renderability",
          severity: "warning",
          shotId: shot.id,
          shotNumber: num,
          title: `第 ${num} 镜台词偏长（约需 ${renderability.estimatedSpeechSeconds} 秒 / 镜头 ${shot.durationSeconds} 秒）`,
          detail: "台词超过镜头时长容易截音或语速过急，建议精简字数或拉长本镜秒数。",
          quickCommand: `把第 ${num} 镜的台词精简到 ${Math.max(6, Math.floor(shot.durationSeconds * 3))} 字以内，保持自然口语感`,
        });
      }
    }
  }

  // 3. 节奏与时长起伏
  if (shots.length >= 4) {
    const uniqueDurations = new Set(shots.map(s => s.durationSeconds));
    if (uniqueDurations.size === 1) {
      notes.push({
        id: "pacing-flat",
        category: "pacing",
        severity: "tip",
        title: `全片 ${shots.length} 镜均为 ${shots[0]!.durationSeconds} 秒，节奏偏平`,
        detail: "可在高潮或反转镜前后做长短错落，或在结尾镜使用「片尾停留 +1s」零成本留白。",
      });
    }
  }

  // 4. 结尾镜头情绪/动作落点
  if (shots.length >= 2) {
    const last = shots.at(-1)!;
    const lastNum = last.shotNumber || shots.length;
    if (hasShotContent(last) && !last.tailHoldSeconds && !last.sound?.trim()) {
      notes.push({
        id: `ending-beat-${last.id}`,
        category: "ending",
        severity: "tip",
        shotId: last.id,
        shotNumber: lastNum,
        title: `第 ${lastNum} 镜（结尾）可增加环境声或片尾停留`,
        detail: "结尾留出 0.5–1 秒定格停顿或轻微环境余韵，能让笑点或感动更有回味（不增加视频生成费）。",
        quickCommand: `优化最后一镜（第 ${lastNum} 镜）的收尾画面与环境声余韵，其余镜头不变`,
      });
    }
  }

  // 5. 正文写了已有资产名却漏了 @ 绑定
  const assetNames = assets.map(a => a.name).filter(Boolean);
  if (assetNames.length) {
    const barePattern = assetPattern(assetNames, false);
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i]!;
      const num = shot.shotNumber || i + 1;
      const boundNames = new Set(getShotReferences(shot, assets).map(r => r.name));
      const unbound = [...new Set(Array.from(shot.visual.matchAll(barePattern), m => m[1]!))]
        .filter(name => !boundNames.has(name));
      if (unbound.length) {
        notes.push({
          id: `unbound-asset-${shot.id}`,
          category: "asset",
          severity: "warning",
          shotId: shot.id,
          shotNumber: num,
          title: `第 ${num} 镜提到「${unbound.join("、")}」但未关联素材`,
          detail: "关联素材后才能在生成视频时带上参考图，避免跨镜换脸或道具走样。",
        });
      }
    }
  }

  return notes;
}

/** 无文本模型时，也提供两套结构化 A/B 开头改写模板，方便新手先对比开头再试拍。 */
export function buildLocalOpeningTemplates(firstShot: StoryShot, assets: readonly StoryAsset[]): OpeningAlternative[] {
  const base = firstShot.visual.trim() || "主角出现在画面中央，做出第一个关键动作。";
  const mainChar = assets.find(a => a.kind === "character");
  const mention = mainChar && !base.includes(`@${mainChar.name}`) ? `@${mainChar.name}` : "";
  return [
    {
      id: "tpl-suspense",
      label: "方案 A · 细节悬念起手",
      hookType: "先给局部特写，再揭示全貌",
      visual: `特写先切入关键细节与声音：${mention ? `${mention}的动作在光影中定格，` : ""}${base} 镜头缓慢拉远，留下一个让观众好奇的异常细节。`,
      dialogue: firstShot.dialogue,
      sound: firstShot.sound || "轻柔环境底噪叠加一声清晰的动作触发音效",
      shotSize: "特写转中景",
      cameraMove: "缓慢拉远",
      whyItWorks: "前 2 秒用特写和清晰声响抓住注意力，让观众好奇接下来会发生什么。",
      source: "template",
    },
    {
      id: "tpl-contrast",
      label: "方案 B · 强氛围全景切入",
      hookType: "大环境反差衬托主角登场",
      visual: `电影感全景开场，环境光线与主色调层次分明。${mention ? `${mention}从画面一侧走入，` : ""}${base}`,
      dialogue: firstShot.dialogue,
      sound: firstShot.sound || "开阔的空间环境声由远及近",
      shotSize: "全景转近景",
      cameraMove: "平稳缓推",
      whyItWorks: "先建立高级画面质感与世界观，适合治愈、文旅或电影感短片。",
      source: "template",
    },
  ];
}

function extractJsonText(raw: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced ? fenced[1]! : raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) return candidate.slice(start, end + 1);
  return candidate;
}

/** 构造 A/B 两版开头对比的 AI 导演提示词。 */
export function buildOpeningAlternativesPrompts(options: {
  source: string;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
}): { systemPrompt: string; userPrompt: string } {
  const first = options.shots[0];
  const systemPrompt = [
    "你是织梦工坊的资深短视频与短剧导演。请在不改变后续剧情和结局的前提下，为本片第 1 镜设计 2 个截然不同、极具吸引力的开头方案，供创作者对比选择。",
    "要求：",
    "1. 方案 A（悬念钩子版）：前 3 秒抛出视觉悬念、意外细节或异常声响，吸引观众继续看。",
    "2. 方案 B（反差氛围/微距特写版）：用极强电影感或轻反差动作抓人眼球。",
    "3. 两个方案都必须可直接拍摄，无抽象情绪词；如引用已有素材请保留 `@资产名` 格式。",
    "4. 仅输出纯 JSON，不要附加解释：",
    `{
  "alternatives": [
    {
      "label": "方案 A · 悬念钩子开场",
      "hookType": "悬念钩子",
      "visual": "第 1 镜完整可拍画面描述",
      "dialogue": "可选台词，无则为空字符串",
      "sound": "具体环境声与音效",
      "shotSize": "景别",
      "cameraMove": "运镜",
      "whyItWorks": "一句简短说明为什么这个开头更抓人"
    }
  ]
}`,
  ].join("\n");

  const shotList = options.shots.map((s, idx) =>
    `第${s.shotNumber || idx + 1}镜（${s.durationSeconds}秒）：${s.visual || "空"}${s.dialogue ? ` | 台词：${s.dialogue}` : ""}`,
  ).join("\n");

  const assetList = options.assets.length
    ? options.assets.map(a => `@${a.name}（${a.kind}${a.description ? `：${a.description}` : ""}）`).join("；")
    : "暂无";

  const userPrompt = [
    `画风：${options.production.stylePrompt || "自然写实"}`,
    `画幅：${options.production.ratio}`,
    `当前第 1 镜时长：${first?.durationSeconds ?? 5} 秒`,
    `已有素材：${assetList}`,
    "",
    "【当前全片分镜】",
    shotList,
    options.source.trim() ? `\n【创作原稿】\n${options.source.trim()}` : "",
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt };
}

export function parseOpeningAlternatives(rawText: string, firstShot: StoryShot): OpeningAlternative[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(rawText));
  } catch {
    throw new Error("导演模型返回格式异常，请重试。");
  }
  const list = Array.isArray((parsed as { alternatives?: unknown })?.alternatives)
    ? (parsed as { alternatives: unknown[] }).alternatives
    : [];
  const results: OpeningAlternative[] = [];
  for (let i = 0; i < list.length && results.length < 3; i++) {
    const item = list[i];
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const visual = typeof o.visual === "string" ? o.visual.trim() : "";
    if (!visual) continue;
    results.push({
      id: crypto.randomUUID(),
      label: typeof o.label === "string" && o.label.trim() ? o.label.trim() : `方案 ${String.fromCharCode(65 + results.length)}`,
      hookType: typeof o.hookType === "string" && o.hookType.trim() ? o.hookType.trim() : "导演推荐",
      visual,
      dialogue: typeof o.dialogue === "string" && o.dialogue.trim() !== "无" ? o.dialogue.trim() : firstShot.dialogue,
      sound: typeof o.sound === "string" ? o.sound.trim() : firstShot.sound,
      shotSize: typeof o.shotSize === "string" ? o.shotSize.trim() : firstShot.shotSize,
      cameraMove: typeof o.cameraMove === "string" ? o.cameraMove.trim() : firstShot.cameraMove,
      whyItWorks: typeof o.whyItWorks === "string" && o.whyItWorks.trim() ? o.whyItWorks.trim() : "强化开场前 3 秒视觉吸引力",
      source: "ai",
    });
  }
  if (!results.length) throw new Error("未解析出有效的开头方案，请重试。");
  return results;
}

/** 局部改写使用当前编辑框的内容，包括尚未保存的改动。 */
export type EditTarget = Pick<StoryShot, "id" | "visual" | "dialogue" | "durationSeconds">;

export function buildNaturalEditPrompts(options: {
  target?: EditTarget;
  instruction: string;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
}): { systemPrompt: string; userPrompt: string } {
  const { target, shots, assets, production, instruction } = options;
  const index = target ? shots.findIndex(shot => shot.id === target.id) : -1;
  if (target && index < 0) throw new Error("片段已变化，请重新选择。");
  const systemPrompt = [
    "你是短片导演。按要求只改必要片段，保留编号、@素材名和未要求变化的细节。用可拍动作描述画面，保持前后状态一致。已采纳的片段仅在指定时修改。",
    target ? "只改目标段的画面或台词。相邻段只供参考。" : "只列改动的段落。",
    "只输出 JSON，不变的字段省略。删除台词填空字符串。",
    target ? `{"changes":[{"shotNumber":${shots[index]!.shotNumber || index + 1},"visual":"画面","dialogue":"对白"}]}`
      : '{"summary":"修改摘要","changes":[{"shotNumber":1,"reason":"简短原因","visual":"画面","dialogue":"对白","sound":"音效","shotSize":"景别","cameraMove":"运镜"}]}',
  ].join("\n");

  // 明确选中单段时，采用输入框里的最新文字，前后各一段只用于连续性。全片自由指令仍可定位任意段落。
  const names = new Set<string>();
  const context = shots.flatMap((shot, i) => {
    if (target && Math.abs(i - index) > 1) return [];
    const row = i === index ? { ...shot, ...target } : shot;
    if (target) getShotReferences(row, assets).forEach(ref => names.add(ref.name));
    return [[
      `${i === index ? "目标" : ""}第${row.shotNumber || i + 1}段 ${row.durationSeconds}秒`,
      adoptedVideoVersion(shot) && "已采纳",
      row.visual,
      row.dialogue && `台词 ${row.dialogue}`,
      !target && row.sound && `声音 ${row.sound}`,
    ].filter(Boolean).join(" | ")];
  });
  const tags = assets.filter(a => !target || names.has(a.name) || instruction.includes(a.name))
    .map(a => `@${a.name}（${a.kind}）`);
  const userPrompt = [
    instruction.trim(),
    production.stylePrompt,
    tags.length && `可用素材 ${tags.join("、")}`,
    ...context,
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt };
}

export function parseNaturalEditPlan(
  rawText: string,
  instruction: string,
  shots: readonly StoryShot[],
  targetId?: string,
): NaturalEditPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(rawText));
  } catch {
    throw new Error("导演模型返回的修改方案格式无效，请重试。");
  }
  const obj = parsed as { summary?: unknown; changes?: unknown };
  const rawChanges = Array.isArray(obj.changes) ? obj.changes : [];
  const changes: NaturalEditChange[] = [];
  const seenShotIds = new Set<string>();

  for (const item of rawChanges) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const num = Number(c.shotNumber);
    if (!Number.isFinite(num) || num < 1) continue;
    const target = targetId
      ? shots.find((s, idx) => s.id === targetId && (s.shotNumber || idx + 1) === num)
      : shots.find((s, idx) => (s.shotNumber || idx + 1) === Math.round(num)) ?? shots[Math.round(num) - 1];
    if (!target || seenShotIds.has(target.id)) continue;
    const afterVisual = typeof c.visual === "string" && c.visual.trim() ? c.visual.trim() : target.visual;
    const afterDialogue = typeof c.dialogue === "string"
      ? (c.dialogue.trim() === "无" ? "" : c.dialogue.trim())
      : target.dialogue;
    const afterSound = typeof c.sound === "string"
      ? (c.sound.trim() === "无" ? "" : c.sound.trim())
      : target.sound;
    if (afterVisual === target.visual && afterDialogue === target.dialogue && afterSound === target.sound) {
      continue;
    }
    seenShotIds.add(target.id);
    changes.push({
      shotId: target.id,
      shotNumber: target.shotNumber || shots.indexOf(target) + 1,
      reason: typeof c.reason === "string" && c.reason.trim() ? c.reason.trim() : "按指令微调本镜",
      beforeVisual: target.visual,
      afterVisual,
      beforeDialogue: target.dialogue,
      afterDialogue,
      beforeSound: target.sound,
      afterSound,
      shotSize: typeof c.shotSize === "string" && c.shotSize.trim() ? c.shotSize.trim() : undefined,
      cameraMove: typeof c.cameraMove === "string" && c.cameraMove.trim() ? c.cameraMove.trim() : undefined,
      hasAdoptedVideo: !!adoptedVideoVersion(target),
      selected: true,
    });
  }

  if (!changes.length) {
    throw new Error("未检测到需要改动的镜头内容，请尝试更具体地描述想修改哪一镜。");
  }

  return {
    instruction,
    summary: typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim()
      : `共定位 ${changes.length} 处局部修改，其余镜头保持不变`,
    changes,
  };
}

/** 仅把选中的局部修改写入对应镜头；未涉及镜头及在途任务完全不动，并自动同步新提到的 `@资产`。 */
export function applyNaturalEditPlan(options: {
  plan: NaturalEditPlan;
  shots: readonly StoryShot[];
  assets: readonly StoryAsset[];
}): { shots: StoryShot[]; appliedCount: number; skippedBusyCount: number; touchedShotIds: string[] } {
  const byId = new Map(options.plan.changes.filter(c => c.selected).map(c => [c.shotId, c]));
  const assetByName = new Map(options.assets.map(a => [a.name, a]));
  const pattern = assetPattern([...assetByName.keys()]);
  let appliedCount = 0;
  let skippedBusyCount = 0;
  const touchedShotIds: string[] = [];

  const nextShots = options.shots.map(shot => {
    const change = byId.get(shot.id);
    if (!change) return shot;
    if (shot.pendingTaskId) {
      skippedBusyCount++;
      return shot;
    }
    const mentionedIds = [...new Set(
      Array.from(change.afterVisual.matchAll(pattern), m => assetByName.get(m[1]!)?.id).filter((id): id is string => !!id),
    )];
    const mergedAssets = mentionedIds.length
      ? Array.from(new Set([...(shot.assetIds ?? []), ...mentionedIds]))
      : shot.assetIds;
    appliedCount++;
    touchedShotIds.push(shot.id);
    return {
      ...shot,
      promptOverride: undefined,
      visual: change.afterVisual,
      dialogue: change.afterDialogue,
      sound: change.afterSound,
      shotSize: change.shotSize ?? shot.shotSize,
      cameraMove: change.cameraMove ?? shot.cameraMove,
      assetIds: mergedAssets,
    };
  });

  return { shots: nextShots, appliedCount, skippedBusyCount, touchedShotIds };
}

/** 对候选分镜草稿进行本地零模型可拍性打分（0–100），供多流派并发方案排序与质检展示。 */
export function scoreDraftAlternative(
  alt: Pick<EndingAlternative, "visual" | "dialogue" | "sound" | "cameraMove">,
  durationSeconds = 5,
): { score: number; hints: string[] } {
  let score = 100;
  const hints: string[] = [];
  const fakeShot: StoryShot = {
    id: "score-preview",
    shotNumber: 1,
    segment: "",
    scene: "",
    durationSeconds,
    visual: alt.visual,
    dialogue: alt.dialogue,
    sound: alt.sound,
    shotSize: "",
    cameraMove: alt.cameraMove,
  };
  if (ABSTRACT_EMOTION_REGEX.test(alt.visual)) {
    score -= 22;
    hints.push("含抽象情绪词");
  }
  ABSTRACT_EMOTION_REGEX.lastIndex = 0;
  const render = inspectShotRenderability(fakeShot, { generateAudio: true });
  if (render.bannedTerms.length) {
    score -= 18;
    hints.push(`含空洞词(${render.bannedTerms[0]})`);
  }
  if (render.conflictingMoves.length) {
    score -= 16;
    hints.push("运镜冲突");
  }
  if (render.dialogueTooLong) {
    score -= 14;
    hints.push("台词偏长");
  }
  if (!HOOK_ACTION_REGEX.test(alt.visual) && alt.visual.trim().length < 22) {
    score -= 12;
    hints.push("动作细节略简");
  }
  if (!alt.sound.trim()) {
    score -= 8;
    hints.push("建议补环境声");
  }
  if (!hints.length) hints.push("动作具体 · 单运镜清晰 · 易出片");
  return { score: Math.max(40, Math.min(100, score)), hints };
}

/** 离线零模型三流派结尾模板（反差喜剧 / 温情余韵 / 悬念反转），不依赖语言模型即可对比挑选。 */
export function buildLocalEndingTemplates(
  lastShot: StoryShot,
  assets: readonly StoryAsset[],
): EndingAlternative[] {
  const lead = assets.find(a => a.kind === "character");
  const prop = assets.find(a => a.kind === "prop");
  const leadTag = lead ? `@${lead.name}` : "主角";
  const propTag = prop ? `@${prop.name}` : "手里的关键道具";
  const baseVisual = sanitizeVideoPromptText(lastShot.visual.trim()) || `${leadTag}完成了最后一个动作`;

  const drafts: Omit<EndingAlternative, "id" | "qualityScore" | "qualityHints">[] = [
    {
      track: "comedy",
      label: "方案 A · 反差笑点收尾",
      styleBadge: "反差喜剧",
      visual: `${baseVisual}；动作刚落定，${leadTag}面无表情停顿半秒，随即利落伸手按下开关把一切恢复原状，镜头静静定格一拍。`,
      dialogue: "",
      sound: "清脆一声开关轻响，随后半秒安静留白",
      shotSize: "中近景",
      cameraMove: "固定机位",
      tailHoldSeconds: 0.8,
      whyItWorks: "利用干脆的动作反差与半秒静默留白，把笑点留给观众自己反应。",
      source: "template",
    },
    {
      track: "warm",
      label: "方案 B · 细节回味收尾",
      styleBadge: "温情余韵",
      visual: `特写${leadTag}轻轻收好${propTag}，镜头缓推掠过旁边整齐排列的旧痕迹，柔和暖光落在手部细节上，画面温柔停顿一拍。`,
      dialogue: lastShot.dialogue,
      sound: "轻微纸张/物体摩擦声，暖调环境余韵缓缓淡出",
      shotSize: "特写",
      cameraMove: "缓推",
      tailHoldSeconds: 1,
      whyItWorks: "不直接抒情，而是用呼应前文的实物细节让观众自己恍然大悟。",
      source: "template",
    },
    {
      track: "twist",
      label: "方案 C · 悬念留白收尾",
      styleBadge: "悬念反转",
      visual: `${baseVisual}；就在一切看似结束时，画面角落突然闪过一道微弱光点，${leadTag}猛地停住动作回头看向画外，镜头瞬间定格。`,
      dialogue: "",
      sound: "远处突兀的一声轻响，环境音骤然收紧",
      shotSize: "近景",
      cameraMove: "固定机位",
      tailHoldSeconds: 0.6,
      whyItWorks: "最后 1 秒用画外音与回头视线制造“接下来会怎样”的续集钩子。",
      source: "template",
    },
  ];

  return drafts.map(d => {
    const scored = scoreDraftAlternative(d, lastShot.durationSeconds);
    return {
      ...d,
      id: crypto.randomUUID(),
      qualityScore: scored.score,
      qualityHints: scored.hints,
    };
  });
}

/** 为单条结尾流派构造独立并发编剧提示词（借鉴 DeerFlow Fan-out 并发多视角，Promise.all 三路并行）。 */
export function buildSingleEndingPrompt(
  track: (typeof ENDING_TRACKS)[number],
  options: {
    source: string;
    shots: readonly StoryShot[];
    assets: readonly StoryAsset[];
    production: StoryProductionConfig;
  },
): { systemPrompt: string; userPrompt: string } {
  const last = options.shots.at(-1);
  const lastNum = last?.shotNumber || options.shots.length || 1;
  const systemPrompt = [
    `你是织梦工坊的「${track.styleBadge}」专项编剧导演。你的唯一任务是重写最后一镜（第 ${lastNum} 镜），绝不修改前面任何镜头。`,
    `流派要求：${track.directive}`,
    "硬性出片规范：",
    "1. 只写具体可拍的动作、眼神、道具与光源，禁用“唯美/震撼/史诗感/8K/很开心/很感动”等空洞或抽象词，禁用相机品牌名。",
    "2. 每镜只给 1 个平稳主运镜（如固定机位、缓推、缓慢拉远），避免冲突运镜。",
    "3. 保留前文已出现的 `@资产名` 引用；尽量保持无对白或极短口语，配上具体环境声。",
    "4. 仅输出纯 JSON，不要额外解释：",
    `{
  "visual": "最后一镜完整可拍画面描述",
  "dialogue": "可选简短台词，无则为空字符串",
  "sound": "具体环境声与音效",
  "shotSize": "景别",
  "cameraMove": "唯一主运镜",
  "tailHoldSeconds": ${track.defaultHold},
  "whyItWorks": "一句简短说明这个收尾为什么让人记住"
}`,
  ].join("\n");

  const shotList = options.shots.map((s, idx) =>
    `第${s.shotNumber || idx + 1}镜（${s.durationSeconds}秒）：${s.visual || "空"}${s.dialogue ? ` | 台词：${s.dialogue}` : ""}`,
  ).join("\n");

  const assetList = options.assets.length
    ? options.assets.map(a => `@${a.name}（${a.kind}${a.description ? `：${a.description}` : ""}）`).join("；")
    : "暂无";

  const userPrompt = [
    `画风：${options.production.stylePrompt || "自然写实"}`,
    `画幅：${options.production.ratio}`,
    `最后一镜时长：${last?.durationSeconds ?? 5} 秒`,
    `已有素材：${assetList}`,
    "",
    "【当前全片分镜】",
    shotList,
    options.source.trim() ? `\n【创作原稿】\n${options.source.trim()}` : "",
  ].filter(Boolean).join("\n");

  return { systemPrompt, userPrompt };
}

export function parseSingleEndingAlternative(
  rawText: string,
  track: (typeof ENDING_TRACKS)[number],
  lastShot: StoryShot,
): EndingAlternative {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(rawText));
  } catch {
    throw new Error(`${track.styleBadge}方案格式无效`);
  }
  const o = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const visual = typeof o.visual === "string" ? o.visual.trim() : "";
  if (!visual) throw new Error(`${track.styleBadge}方案未返回有效画面`);
  const dialogue = typeof o.dialogue === "string" && o.dialogue.trim() !== "无" ? o.dialogue.trim() : "";
  const sound = typeof o.sound === "string" && o.sound.trim() !== "无" ? o.sound.trim() : lastShot.sound;
  const shotSize = typeof o.shotSize === "string" && o.shotSize.trim() ? o.shotSize.trim() : lastShot.shotSize;
  const cameraMove = typeof o.cameraMove === "string" && o.cameraMove.trim() ? o.cameraMove.trim() : lastShot.cameraMove;
  const rawHold = Number(o.tailHoldSeconds);
  const tailHoldSeconds = Number.isFinite(rawHold) && rawHold >= 0 && rawHold <= 3 ? Math.round(rawHold * 10) / 10 : track.defaultHold;
  const scored = scoreDraftAlternative({ visual, dialogue, sound, cameraMove }, lastShot.durationSeconds);
  return {
    id: crypto.randomUUID(),
    track: track.key,
    label: track.label,
    styleBadge: track.styleBadge,
    visual,
    dialogue,
    sound,
    shotSize,
    cameraMove,
    tailHoldSeconds,
    whyItWorks: typeof o.whyItWorks === "string" && o.whyItWorks.trim() ? o.whyItWorks.trim() : track.directive,
    qualityScore: scored.score,
    qualityHints: scored.hints,
    source: "ai",
  };
}

/** 计算单镜建议总时长摘要（供诊断或提示使用）。 */
export function totalStorySeconds(shots: readonly StoryShot[]): number {
  return seconds(shots.reduce((sum, s) => sum + s.durationSeconds, 0));
}
