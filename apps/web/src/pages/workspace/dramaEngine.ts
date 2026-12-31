export type ConsistencyAsset = {
  id: string;
  kind: "character" | "scene";
  name: string;
  /** 角色阶段/换装版本（如“成年·雨夜风衣”“童年”）或场景视角（如“夜景全景”“近景边缘”），避免同名跨阶段误配。 */
  stage?: string;
  aliases: string[];
  anchors: string;
  refNodeId?: string;
  /** 角色专属参考音色/音频节点 ID，用于逐镜配音生成时自动连接保持声线一致。 */
  voiceRefNodeId?: string;
};

export type ModelPriceRule = {
  unit: "perSecond" | "perCall";
  price: number;
  currency: string;
  note?: string;
};

export type DramaConsistencyConfig = {
  version: 2;
  globalStyle: string;
  assets: ConsistencyAsset[];
  /** 模型成本单价配置，键为 `providerId::modelId`。 */
  modelPrices: Record<string, ModelPriceRule>;
};

export type ParsedShot = {
  scene: string;
  segment: string;
  segmentNumber: number;
  declaredSeconds: number;
  shotNumber: number;
  visual: string;
  durationSeconds: number;
  shotSize: string;
  cameraMove: string;
  dialogue: string;
  sound: string;
  label: string;
};

export type ShotConsistencyIssue = {
  kind: "missingRefBinding" | "missingRefEdge" | "missingAnchor" | "tooManyRefs";
  assetId?: string;
  assetName?: string;
  message: string;
};

export type ShotConsistencyReport = {
  matchedAssets: ConsistencyAsset[];
  issues: ShotConsistencyIssue[];
  status: "ok" | "warning" | "unmatched";
};

export type OneClickDramaInput = {
  idea: string;
  ratio: "9:16" | "16:9" | "1:1";
  duration: "15" | "30" | "60";
  style: string;
  voiceMode: "tts" | "silent";
};

export type DialoguePerformanceReport = {
  hasDialogue: boolean;
  speechSeconds: number;
  budgetSeconds: number;
  actionReserveSeconds: number;
  overflow: boolean;
  source: "measured" | "estimated";
};

export type ShotPreflightResult = {
  eligible: boolean;
  skipReason?: string;
  warnings: string[];
};

export type SrtTimelineItem = {
  label: string;
  durationSeconds: number;
  dialogue: string;
};

export type DialogueCue = { text: string; start: number; end: number };
export type ExportClipInput = {
  preferCut?: boolean;
  frameMismatch?: boolean;
  dialogueCues?: DialogueCue[];
  nodeId: string;
  label: string;
  videoPath?: string;
  videoDuration?: number;
  videoHasAudio?: boolean;
  audioPath?: string;
  audioDuration?: number;
  tailHoldSeconds?: number;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  dialogue: string;
  plannedSeconds: number;
};

export type ExportFfmpegPackaging = {
  transition?: "cut" | "fade" | "fadeblack";
  transitionDurationSeconds?: number;
  titleOverlayPath?: string;
  titleDurationSeconds?: number;
  subtitleOverlays?: { path: string; startSeconds: number; endSeconds: number }[];
  bgmPath?: string;
  bgmVolume?: number;
  bgmDucking?: boolean;
  loudnorm?: boolean;
};

export type ExportTimelinePlan = {
  readyClips: (ExportClipInput & { effectiveSeconds: number; startSeconds: number; endSeconds: number })[];
  missingLabels: string[];
  totalSeconds: number;
  srtContent: string;
  subtitles: (DialogueCue & { label: string })[];
};

export type ExportResolutionPreset = "1080x1920" | "1920x1080" | "720x1280" | "1280x720" | "1080x1080";
export type ExportAudioMode = "original" | "voiceover" | "mix" | "silent";

export const consistencyFilePath = "dreamLoomAssets.json";
export const defaultMaxRefImages = 9;
const lockStartMarker = "【一致性锁定】";
const lockEndMarker = "【/一致性锁定】";
const silentDialoguePattern = /^(?:无|无台词|无对白|静默|[—–\-…/]+)$/;

export function createEmptyConsistencyConfig(): DramaConsistencyConfig {
  return { version: 2, globalStyle: "", assets: [], modelPrices: {} };
}

export function normalizeConsistencyConfig(raw: unknown): DramaConsistencyConfig {
  if (!raw || typeof raw !== "object") return createEmptyConsistencyConfig();
  const data = raw as Partial<DramaConsistencyConfig> & { assets?: unknown; modelPrices?: unknown };
  const rawAssets: unknown[] = Array.isArray(data.assets) ? data.assets : [];
  const assets = rawAssets
    .filter((item): item is Partial<ConsistencyAsset> => !!item && typeof item === "object")
    .map(item => ({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : crypto.randomUUID(),
      kind: item.kind === "scene" ? "scene" as const : "character" as const,
      name: typeof item.name === "string" ? item.name.trim() : "",
      stage: typeof item.stage === "string" && item.stage.trim() ? item.stage.trim() : undefined,
      aliases: Array.isArray(item.aliases) ? item.aliases.map(alias => String(alias).trim()).filter(Boolean) : [],
      anchors: typeof item.anchors === "string" ? item.anchors.trim() : "",
      refNodeId: typeof item.refNodeId === "string" && item.refNodeId.trim() ? item.refNodeId.trim() : undefined,
      voiceRefNodeId: typeof item.voiceRefNodeId === "string" && item.voiceRefNodeId.trim() ? item.voiceRefNodeId.trim() : undefined,
    }))
    .filter(item => item.name);

  const modelPrices: Record<string, ModelPriceRule> = {};
  if (data.modelPrices && typeof data.modelPrices === "object" && !Array.isArray(data.modelPrices)) {
    for (const [key, value] of Object.entries(data.modelPrices as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const rule = value as Partial<ModelPriceRule>;
      const price = Number(rule.price);
      if (!Number.isFinite(price) || price < 0) continue;
      modelPrices[key] = {
        unit: rule.unit === "perCall" ? "perCall" : "perSecond",
        price,
        currency: typeof rule.currency === "string" && rule.currency.trim() ? rule.currency.trim() : "¥",
        note: typeof rule.note === "string" && rule.note.trim() ? rule.note.trim() : undefined,
      };
    }
  }

  return {
    version: 2,
    globalStyle: typeof data.globalStyle === "string" ? data.globalStyle.trim() : "",
    assets,
    modelPrices,
  };
}

export function assetDisplayName(asset: Pick<ConsistencyAsset, "name" | "stage">) {
  return asset.stage ? `${asset.name}（${asset.stage}）` : asset.name;
}

export function buildOneClickDramaPrompt(input: OneClickDramaInput) {
  const voiceText = input.voiceMode === "tts"
    ? "需要保留清晰角色台词并预留表演动作与配音节奏（10秒段对白不超过7秒，15秒段不超过11秒）"
    : "以画面叙事与音效为主，尽量精简对白";
  return [
    `/skill:dreamDrama 请启动「织梦工坊一键短剧」流程。`,
    `- 画幅比例：${input.ratio}`,
    `- 目标单集时长：约 ${input.duration} 秒`,
    `- 美术风格：${input.style}`,
    `- 声音模式：${voiceText}`,
    `- 推进要求：先完成关口 1（在画布写入「剧本定稿」与「角色场景设定卡」节点，角色区分阶段/换装、场景区分视角并锁定外貌服饰与光影锚点）并等我确认；随后按标准七列表输出「分镜表」节点，暂不消耗算力生成图片或视频。`,
    "",
    `故事创意：${input.idea.trim()}`,
  ].join("\n");
}

function parseSeconds(text: string) {
  const match = /(\d+(?:\.\d{1,3})?)\s*(?:s|秒)?/i.exec(text.trim());
  const value = match ? Number(match[1]) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function splitMarkdownCells(line: string) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map(cell => cell.replace(/<br\s*\/?>/gi, "\n").replace(/\\\||&#124;/g, "|")
    .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&").trim());
}

function isSeparatorRow(cells: string[]) {
  return cells.length > 0 && cells.every(cell => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, "")));
}

export type StoryboardTable = { start: number; end: number; columns: string[] };

export function parseStoryboardDocument(markdown: string, options?: { keepEmpty?: boolean; tables?: StoryboardTable[] }): ParsedShot[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const shots: ParsedShot[] = [];
  let scene = "";
  let segment = "";
  let segmentNumber = 0;
  let declaredSeconds = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!.trim();
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
    if (headingMatch) {
      const title = headingMatch[1]!.trim();
      if (/^场\s*\d/.test(title)) {
        scene = title;
        segment = "";
        segmentNumber = 0;
        declaredSeconds = 0;
      }
      const sectionMatch = /^片段\s*(\d+)/.exec(title);
      if (sectionMatch) {
        segmentNumber = Number(sectionMatch[1]);
        segment = title.split(/[(（]/)[0]!.trim();
        const declaredMatch = /[（(]\s*约?\s*([\d.]+\s*(?:秒|s))\s*[）)]/i.exec(title);
        declaredSeconds = declaredMatch ? parseSeconds(declaredMatch[1]!) : 0;
      }
      continue;
    }

    if (!line.startsWith("|") || index + 1 >= lines.length) continue;
    const headerCells = splitMarkdownCells(line);
    const separatorCells = splitMarkdownCells(lines[index + 1]!);
    if (!isSeparatorRow(separatorCells)) continue;
    if (!headerCells.includes("画面描述") && !(headerCells.includes("序号") && headerCells.includes("台词"))) continue;

    const start = index;
    index += 2;
    while (index < lines.length && lines[index]!.trim().startsWith("|")) {
      const rowCells = splitMarkdownCells(lines[index]!);
      index++;
      const read = (column: string) => {
        const position = headerCells.indexOf(column);
        return position >= 0 ? (rowCells[position] ?? "").trim() : "";
      };
      const visual = read("画面描述");
      const rawNumber = read("序号");
      const shotNumber = /^\d+$/.test(rawNumber) ? Number(rawNumber) : shots.length + 1;
      if (!options?.keepEmpty && !visual && !read("台词")) continue;
      const durationSeconds = parseSeconds(read("时长")) || 5;
      const currentSegment = segment || `片段${segmentNumber || 1}`;
      shots.push({
        scene,
        segment: currentSegment,
        segmentNumber: segmentNumber || 1,
        declaredSeconds,
        shotNumber,
        visual,
        durationSeconds,
        shotSize: read("景别"),
        cameraMove: read("运镜"),
        dialogue: read("台词"),
        sound: read("音效"),
        label: `${currentSegment}-镜${shotNumber}`,
      });
    }
    options?.tables?.push({ start, end: index, columns: headerCells });
    index--;
  }

  return shots;
}

export function parseAssetCardMarkdown(markdown: string): Pick<DramaConsistencyConfig, "globalStyle" | "assets"> {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let section: "none" | "style" | "character" | "scene" = "none";
  const styleLines: string[] = [];
  const assets: ConsistencyAsset[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^#{1,6}\s+(.+)$/.exec(line)?.[1]?.trim();
    if (heading) {
      if (/画风|风格/.test(heading)) section = "style";
      else if (/角色|人物/.test(heading)) section = "character";
      else if (/场景|环境/.test(heading)) section = "scene";
      else section = "none";
      continue;
    }

    if (section === "style") {
      styleLines.push(line.replace(/^[-*]\s*/, ""));
      continue;
    }

    if (section === "character" || section === "scene") {
      const itemMatch = /^[-*]\s*([^：:]+)[：:]\s*(.+)$/.exec(line);
      if (!itemMatch) continue;
      const rawName = itemMatch[1]!.replace(/\*\*/g, "").trim();
      const anchors = itemMatch[2]!.trim();
      if (!rawName || !anchors) continue;
      const stageMatch = /^([^（()）]+?)[（(]([^）)]+)[）)]$/.exec(rawName);
      if (stageMatch) {
        const name = stageMatch[1]!.trim();
        const detail = stageMatch[2]!.trim();
        const isStageLike = /成年|童年|少年|老年|换装|战损|雨夜|居家|校服|礼服|风衣|全景|近景|特写|日景|夜景|室内|室外|视角|形态/.test(detail);
        assets.push({
          id: crypto.randomUUID(),
          kind: section,
          name,
          stage: isStageLike ? detail : undefined,
          aliases: isStageLike ? [] : detail.split(/[\/、,，]+/).map(part => part.trim()).filter(Boolean),
          anchors,
        });
      } else {
        const nameParts = rawName.split(/[\/、]/).map(part => part.trim()).filter(Boolean);
        assets.push({
          id: crypto.randomUUID(),
          kind: section,
          name: nameParts[0]!,
          aliases: nameParts.slice(1),
          anchors,
        });
      }
    }
  }

  return {
    globalStyle: styleLines.join(" ").trim(),
    assets,
  };
}

/**
 * 角色/场景跨镜头匹配：若同名角色存在多个阶段/换装版本（或同场景多视角），优先匹配镜头文本中命中的特定阶段/视角，
 * 避免把成年/常规造型误套进童年或换装镜头（借鉴实战连续性策略）。
 */
export function matchConsistencyAssets(text: string, assets: readonly ConsistencyAsset[]): ConsistencyAsset[] {
  const normalized = text.toLowerCase();
  const byGroup = new Map<string, ConsistencyAsset[]>();
  for (const asset of assets) {
    const key = `${asset.kind}:${asset.name.toLowerCase()}`;
    const list = byGroup.get(key) ?? [];
    list.push(asset);
    byGroup.set(key, list);
  }

  const matched: ConsistencyAsset[] = [];
  for (const group of byGroup.values()) {
    const candidates = group.filter(asset => {
      const keywords = [asset.name, ...asset.aliases].map(item => item.trim()).filter(Boolean);
      return keywords.some(keyword => normalized.includes(keyword.toLowerCase()));
    });
    if (!candidates.length) continue;
    if (candidates.length === 1) {
      matched.push(candidates[0]!);
      continue;
    }
    // 同名多造型：按 stage 及 anchors 中的关键词与中文双字词片段命中打分，选最契合的造型；无显式命中时保留无 stage 的默认基础版。
    const scored = candidates.map(asset => {
      const stageTokens = (asset.stage ?? "")
        .split(/[·•\s\/、,，\-—|｜]+/)
        .map(token => token.trim().toLowerCase())
        .filter(Boolean);
      let score = asset.stage ? 0 : 1;
      for (const token of stageTokens) {
        if (normalized.includes(token)) {
          score += 12;
          continue;
        }
        // 兼容无分隔符的复合中文阶段名，例如“童年校服”在句中以“童年…校服”出现。
        const hanChunks = token.match(/[\p{Script=Han}]{2,}/gu) ?? [];
        for (const chunk of hanChunks) {
          for (let i = 0; i <= chunk.length - 2; i++) {
            const bigram = chunk.slice(i, i + 2);
            if (normalized.includes(bigram)) score += 4;
          }
        }
      }
      return { asset, score };
    }).sort((left, right) => right.score - left.score);
    matched.push(scored[0]!.asset);
  }
  return matched;
}

export function estimateDialoguePerformance(
  dialogue: string,
  plannedSeconds: number,
  measuredAudioSeconds?: number,
): DialoguePerformanceReport {
  const cleaned = dialogue.trim();
  const safePlanned = Math.max(1, plannedSeconds || 5);
  const actionReserveSeconds = safePlanned >= 15 ? 4 : safePlanned >= 10 ? 3 : Math.max(1, Math.round(safePlanned * 0.25 * 10) / 10);
  const budgetSeconds = Math.max(0.8, Math.round((safePlanned - actionReserveSeconds) * 10) / 10);

  if (!cleaned || silentDialoguePattern.test(cleaned)) {
    return { hasDialogue: false, speechSeconds: 0, budgetSeconds, actionReserveSeconds, overflow: false, source: "estimated" };
  }

  if (measuredAudioSeconds !== undefined && Number.isFinite(measuredAudioSeconds) && measuredAudioSeconds > 0) {
    const rounded = Math.round(measuredAudioSeconds * 10) / 10;
    return {
      hasDialogue: true,
      speechSeconds: rounded,
      budgetSeconds,
      actionReserveSeconds,
      overflow: rounded > budgetSeconds,
      source: "measured",
    };
  }

  const lines = cleaned.split(/\n+/).map(line => line.replace(/^[^：:]{1,12}[：:]/, "").trim()).filter(Boolean);
  let totalSeconds = 0;
  for (const line of lines) {
    const hanAndDigits = line.match(/[\p{Script=Han}\d]/gu)?.length ?? 0;
    const words = line.match(/[a-z]+/gi)?.length ?? 0;
    const minorPauses = line.match(/[，,、；;]/g)?.length ?? 0;
    const majorPauses = line.match(/[。！？!?…]+/g)?.length ?? 0;
    totalSeconds += hanAndDigits * 0.24 + words * 0.35 + minorPauses * 0.22 + majorPauses * 0.38;
  }
  totalSeconds += Math.max(0, lines.length - 1) * 0.35;
  const speechSeconds = Math.round(totalSeconds * 10) / 10;
  return {
    hasDialogue: true,
    speechSeconds,
    budgetSeconds,
    actionReserveSeconds,
    overflow: speechSeconds > budgetSeconds,
    source: "estimated",
  };
}

export function extractShotSpeaker(dialogue: string): { speaker: string; speechText: string; hasDialogue: boolean } {
  const cleaned = dialogue.trim();
  if (!cleaned || silentDialoguePattern.test(cleaned)) {
    return { speaker: "", speechText: "", hasDialogue: false };
  }
  const lines = cleaned.split(/\n+/).map(line => line.trim()).filter(Boolean);
  const firstMatch = /^([^：:]{1,12})[：:]\s*(.*)$/.exec(lines[0]!);
  const speaker = firstMatch ? firstMatch[1]!.trim() : "";
  const speechText = lines.map(line => line.replace(/^[^：:]{1,12}[：:]\s*/, "").trim()).filter(Boolean).join("\n");
  return { speaker, speechText, hasDialogue: !!speechText };
}

export function extractDialogueFromPrompt(prompt: string) {
  const stripped = prompt.replace(new RegExp(`${lockStartMarker}[\\s\\S]*?${lockEndMarker}`, "g"), "").trim();
  const match = /(?:^|\n)台词[：:]\s*([^\n]+(?:\n(?!音效[：:]|画风[：:])[^\n]+)*)/.exec(stripped);
  return match ? match[1]!.trim() : "";
}

function buildConsistencyLockBlock(config: DramaConsistencyConfig, matchedAssets: readonly ConsistencyAsset[]) {
  const lines: string[] = [];
  if (config.globalStyle.trim()) lines.push(`画风：${config.globalStyle.trim()}`);
  for (const asset of matchedAssets) {
    if (!asset.anchors.trim()) continue;
    const prefix = asset.kind === "character" ? "角色" : "场景";
    lines.push(`${prefix}-${assetDisplayName(asset)}：${asset.anchors.trim()}`);
  }
  if (!lines.length) return "";
  return `${lockStartMarker}\n${lines.join("\n")}\n${lockEndMarker}`;
}

export function applyConsistencyLockToPrompt(
  prompt: string,
  config: DramaConsistencyConfig,
  matchedAssets: readonly ConsistencyAsset[],
) {
  const lockBlock = buildConsistencyLockBlock(config, matchedAssets);
  const existingPattern = new RegExp(`${lockStartMarker}[\\s\\S]*?${lockEndMarker}`, "g");
  const stripped = prompt.replace(existingPattern, "").trim();
  if (!lockBlock) return stripped;
  return stripped ? `${stripped}\n\n${lockBlock}` : lockBlock;
}

export function composeShotPrompt(shot: ParsedShot, config: DramaConsistencyConfig) {
  const searchSource = [shot.scene, shot.visual, shot.dialogue].filter(Boolean).join("\n");
  const matchedAssets = matchConsistencyAssets(searchSource, config.assets);
  const parts: string[] = [];
  const meta = [shot.shotSize, shot.cameraMove].filter(Boolean).join("，");
  parts.push(meta ? `${meta}。${shot.visual}` : shot.visual);
  if (shot.dialogue && !silentDialoguePattern.test(shot.dialogue.trim())) {
    parts.push(`台词：${shot.dialogue}`);
  }
  if (shot.sound && !/^(?:无|[—–\-…/]+)$/.test(shot.sound.trim())) {
    parts.push(`音效：${shot.sound}`);
  }
  const basePrompt = parts.filter(Boolean).join("\n");
  return {
    prompt: applyConsistencyLockToPrompt(basePrompt, config, matchedAssets),
    matchedAssets,
  };
}

export function analyzeShotConsistency(options: {
  searchText: string;
  prompt: string;
  connectedSourceIds: readonly string[];
  availableRefNodeIds: ReadonlySet<string>;
  config: DramaConsistencyConfig;
  maxRefs?: number;
}): ShotConsistencyReport {
  const { searchText, prompt, connectedSourceIds, availableRefNodeIds, config, maxRefs = defaultMaxRefImages } = options;
  const matchedAssets = matchConsistencyAssets(`${searchText}\n${prompt}`, config.assets);
  const issues: ShotConsistencyIssue[] = [];
  const connected = new Set(connectedSourceIds);
  const connectedRefCount = connectedSourceIds.filter(id => availableRefNodeIds.has(id)).length;

  if (connectedRefCount > maxRefs) {
    issues.push({
      kind: "tooManyRefs",
      message: `已连接 ${connectedRefCount} 张参考图，超出常见模型上限（${maxRefs} 张），提交前建议精简`,
    });
  }

  if (config.globalStyle.trim() && !prompt.includes(config.globalStyle.trim())) {
    issues.push({
      kind: "missingAnchor",
      message: "提示词尚未写入全局画风锁定词",
    });
  }

  for (const asset of matchedAssets) {
    const kindLabel = asset.kind === "character" ? "角色" : "场景";
    const display = assetDisplayName(asset);
    if (!asset.refNodeId) {
      issues.push({
        kind: "missingRefBinding",
        assetId: asset.id,
        assetName: display,
        message: `${kindLabel}「${display}」未绑定画布参考图节点`,
      });
    } else if (!availableRefNodeIds.has(asset.refNodeId)) {
      issues.push({
        kind: "missingRefBinding",
        assetId: asset.id,
        assetName: display,
        message: `${kindLabel}「${display}」绑定的参考图节点不在当前画布`,
      });
    } else if (!connected.has(asset.refNodeId)) {
      issues.push({
        kind: "missingRefEdge",
        assetId: asset.id,
        assetName: display,
        message: `未连接${kindLabel}「${display}」的参考图`,
      });
    }

    if (asset.anchors.trim() && !prompt.includes(asset.anchors.trim())) {
      issues.push({
        kind: "missingAnchor",
        assetId: asset.id,
        assetName: display,
        message: `提示词缺少${kindLabel}「${display}」的外貌/光影锁定词`,
      });
    }
  }

  const status = !matchedAssets.length && !config.globalStyle.trim()
    ? "unmatched"
    : issues.length
      ? "warning"
      : "ok";
  return { matchedAssets, issues, status };
}

/** 借鉴实战批量提交防重规则：已有视频、正在生成、缺少提示词或超参考上限时自动跳过或拦截。 */
export function preflightShotSubmission(options: {
  prompt: string;
  hasVideo: boolean;
  generating?: boolean;
  connectedRefCount: number;
  maxRefs?: number;
  includeCompleted?: boolean;
}): ShotPreflightResult {
  const warnings: string[] = [];
  if (options.generating) return { eligible: false, skipReason: "正在生成中，自动跳过避免重复提交", warnings };
  if (options.hasVideo && !options.includeCompleted) return { eligible: false, skipReason: "已有成品视频，批量提交自动跳过", warnings };
  if (!options.prompt.trim()) return { eligible: false, skipReason: "提示词为空，请先补全画面描述", warnings };
  const limit = options.maxRefs ?? defaultMaxRefImages;
  if (options.connectedRefCount > limit) {
    warnings.push(`参考图 ${options.connectedRefCount} 张超出建议上限 ${limit} 张`);
  }
  return { eligible: true, warnings };
}

export function estimateShotCost(
  durationSeconds: number | undefined,
  modelKey: string | undefined,
  modelPrices: Record<string, ModelPriceRule>,
): { amount: number; currency: string; formatted: string } | undefined {
  if (!modelKey) return undefined;
  const rule = modelPrices[modelKey];
  if (!rule) return undefined;
  const seconds = Math.max(1, durationSeconds || 5);
  const amount = Math.round((rule.unit === "perCall" ? rule.price : rule.price * seconds) * 100) / 100;
  return { amount, currency: rule.currency, formatted: `${rule.currency}${amount.toFixed(2)}` };
}

function formatSrtTimecode(totalMs: number) {
  const ms = Math.max(0, Math.round(totalMs));
  const pad = (value: number) => String(Math.floor(value)).padStart(2, "0");
  return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`;
}

export function buildSyncedSrt(items: readonly SrtTimelineItem[], keepSpeaker = true) {
  const cues: string[] = [];
  let cursorMs = 0;
  for (const item of items) {
    const durationMs = Math.max(500, Math.round((item.durationSeconds || 5) * 1000));
    const dialogue = item.dialogue.trim();
    if (dialogue && !silentDialoguePattern.test(dialogue)) {
      const lines = dialogue
        .split(/\n+/)
        .map(line => keepSpeaker ? line.trim() : line.replace(/^[^：:]{1,12}[：:]\s*/, "").trim())
        .filter(Boolean);
      if (lines.length) {
        cues.push([
          cues.length + 1,
          `${formatSrtTimecode(cursorMs)} --> ${formatSrtTimecode(cursorMs + durationMs)}`,
          ...lines,
        ].join("\r\n"));
      }
    }
    cursorMs += durationMs;
  }
  return cues.join("\r\n\r\n");
}

/** 借鉴实战导出边界：缺镜不导致整片崩溃，必须显式列出缺失镜头清单，仅用已就绪视频构建时间线。 */
export function buildExportTimeline(
  clips: readonly ExportClipInput[],
  keepSpeaker = true,
  options?: { transitionOverlapSeconds?: number; smartCuts?: boolean },
): ExportTimelinePlan {
  const readyClips: ExportTimelinePlan["readyClips"] = [];
  const missingLabels: string[] = [];
  const overlap = Math.max(0, options?.transitionOverlapSeconds ?? 0);
  const hasSpeech = (item: ExportClipInput) => !!item.audioPath || !!item.dialogueCues?.length
    || (!!item.dialogue.trim() && !silentDialoguePattern.test(item.dialogue.trim()));
  let cursor = 0;

  for (const clip of clips) {
    if (!clip.videoPath) {
      missingLabels.push(clip.label);
      continue;
    }
    const baseSeconds = clip.videoDuration && clip.videoDuration > 0 ? clip.videoDuration : clip.plannedSeconds || 5;
    const trimStart = clip.trimStartSeconds && clip.trimStartSeconds > 0
      ? Math.min(Math.max(0, baseSeconds - 0.5), clip.trimStartSeconds)
      : 0;
    const trimEnd = clip.trimEndSeconds && clip.trimEndSeconds > 0
      ? Math.min(Math.max(0, baseSeconds - trimStart - 0.5), clip.trimEndSeconds)
      : 0;
    const trimmedBase = Math.max(0.5, Math.round((baseSeconds - trimStart - trimEnd) * 1000) / 1000);
    const hold = clip.tailHoldSeconds && clip.tailHoldSeconds > 0 ? Math.min(5, clip.tailHoldSeconds) : 0;
    const effectiveSeconds = Math.max(0.5, Math.round((trimmedBase + hold) * 1000) / 1000);
    const previous = readyClips.at(-1);
    // 画面差异明显、动作或台词交界处保留完整时长，避免叠影和两句对白撞在一起。
    const cut = options?.smartCuts && previous && (clip.preferCut || clip.frameMismatch || hasSpeech(clip) || hasSpeech(previous)
      || Math.min(previous.effectiveSeconds, effectiveSeconds) < 1.5);
    const appliedOverlap = previous && !cut && overlap > 0
      ? Math.min(overlap, effectiveSeconds * 0.4, previous.effectiveSeconds * 0.4)
      : 0;
    const startSeconds = Math.max(0, Math.round((cursor - appliedOverlap) * 1000) / 1000);
    const endSeconds = Math.round((startSeconds + effectiveSeconds) * 1000) / 1000;
    readyClips.push({
      ...clip,
      tailHoldSeconds: hold || undefined,
      trimStartSeconds: trimStart > 0 ? Math.round(trimStart * 1000) / 1000 : undefined,
      trimEndSeconds: trimEnd > 0 ? Math.round(trimEnd * 1000) / 1000 : undefined,
      effectiveSeconds,
      startSeconds,
      endSeconds,
    });
    cursor = endSeconds;
  }

  const subtitles: ExportTimelinePlan["subtitles"] = [];
  readyClips.forEach((clip, index) => {
    const cut = readyClips[index + 1]?.startSeconds ?? clip.endSeconds;
    const cues = clip.dialogueCues ?? [{ start: 0, end: clip.effectiveSeconds, text: clip.dialogue }];
    for (const cue of cues) {
      const text = cue.text.split(/\n+/).map(line => keepSpeaker ? line.trim() : line.replace(/^[^：:]{1,32}[：:]\s*/, "").trim())
        .filter(line => line && !silentDialoguePattern.test(line)).join("\n");
      const trimmed = clip.dialogueCues && !clip.audioPath ? clip.trimStartSeconds ?? 0 : 0;
      const start = clip.startSeconds + Math.max(0, cue.start - trimmed);
      const end = Math.min(cut, clip.startSeconds + cue.end - trimmed);
      if (text && end > start) subtitles.push({ text, start, end, label: clip.label });
    }
  });
  const srtContent = subtitles.map((cue, index) => [
    index + 1,
    formatSrtTimecode(cue.start * 1000) + " --> " + formatSrtTimecode(cue.end * 1000),
    cue.text.replace(/\n/g, "\r\n"),
  ].join("\r\n")).join("\r\n\r\n");
  return {
    readyClips,
    missingLabels,
    totalSeconds: Math.round(cursor * 1000) / 1000,
    srtContent,
    subtitles,
  };
}

export function buildFfmpegAssembleSpec(options: {
  clips: ExportTimelinePlan["readyClips"];
  resolution: ExportResolutionPreset;
  audioMode: ExportAudioMode;
  outputPath: string;
  packaging?: ExportFfmpegPackaging;
}) {
  const [width, height] = options.resolution.split("x").map(Number) as [number, number];
  const pkg = options.packaging;
  const inputs: string[] = [];
  const filters: string[] = [];
  const videoLabels: string[] = [];
  const audioLabels: string[] = [];
  // 用绝对时间线边界取整，避免每段不足一帧的误差在长片里累加。
  const frameAt = (seconds: number) => Math.round(seconds * 30);

  for (let index = 0; index < options.clips.length; index++) {
    const clip = options.clips[index]!;
    const videoInputIdx = inputs.length;
    inputs.push(clip.videoPath!);

    let externalAudioIdx = -1;
    if ((options.audioMode === "voiceover" || options.audioMode === "mix") && clip.audioPath) {
      externalAudioIdx = inputs.length;
      inputs.push(clip.audioPath);
    }

    const dur = clip.effectiveSeconds.toFixed(3);
    const hold = clip.tailHoldSeconds && clip.tailHoldSeconds > 0 ? Math.min(5, clip.tailHoldSeconds) : 0;
    const trimStart = clip.trimStartSeconds && clip.trimStartSeconds > 0 ? clip.trimStartSeconds : 0;
    const usableVideoDur = Math.max(0.5, Math.round((clip.effectiveSeconds - hold) * 1000) / 1000);
    const videoPreTrim = trimStart > 0 || clip.trimEndSeconds || hold > 0
      ? `,trim=start=${trimStart.toFixed(3)}:duration=${usableVideoDur.toFixed(3)},setpts=PTS-STARTPTS`
      : "";
    const audioPreTrim = trimStart > 0 || clip.trimEndSeconds
      ? `,atrim=start=${trimStart.toFixed(3)}:duration=${usableVideoDur.toFixed(3)},asetpts=PTS-STARTPTS`
      : "";
    // 音轨偶尔比画面长几帧。先裁去不要的部分，再用保留的最后一帧补足停留和音画差额。
    const frames = frameAt(clip.endSeconds) - frameAt(clip.startSeconds);
    filters.push(
      `[${videoInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30${videoPreTrim},tpad=stop_mode=clone:stop=${frames},trim=end_frame=${frames},setpts=PTS-STARTPTS,format=yuv420p[v${index}]`,
    );

    if (options.audioMode === "silent") {
      filters.push(`anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:${dur},asetpts=PTS-STARTPTS[a${index}]`);
    } else if (options.audioMode === "voiceover" && externalAudioIdx >= 0) {
      filters.push(
        `[${externalAudioIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[a${index}]`,
      );
    } else if (options.audioMode === "mix" && externalAudioIdx >= 0 && clip.videoHasAudio) {
      filters.push(
        `[${videoInputIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${audioPreTrim},volume=0.35,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[ao${index}]`,
      );
      filters.push(
        `[${externalAudioIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=1.0,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[av${index}]`,
      );
      filters.push(`[ao${index}][av${index}]amix=inputs=2:duration=first:normalize=0,asetpts=PTS-STARTPTS[a${index}]`);
    } else if (externalAudioIdx >= 0) {
      filters.push(
        `[${externalAudioIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[a${index}]`,
      );
    } else if (clip.videoHasAudio) {
      filters.push(
        `[${videoInputIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${audioPreTrim},apad=whole_dur=${dur},atrim=0:${dur},asetpts=PTS-STARTPTS[a${index}]`,
      );
    } else {
      filters.push(`anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:${dur},asetpts=PTS-STARTPTS[a${index}]`);
    }

    videoLabels.push(`[v${index}]`);
    audioLabels.push(`[a${index}]`);
  }

  // 1. 镜头衔接：支持硬切（concat）或柔和叠化/黑场淡入淡出（xfade + acrossfade）
  const transition = pkg?.transition ?? "cut";
  const totalTimeline = options.clips.at(-1)?.endSeconds ?? 0;
  let currentVideo = "";
  let currentAudio = "";

  if (options.clips.length === 1) {
    currentVideo = videoLabels[0]!;
    currentAudio = audioLabels[0]!;
  } else if (transition !== "cut" && options.clips.some((clip, i) => i > 0 && clip.startSeconds < options.clips[i - 1]!.endSeconds)) {
    let prevV = videoLabels[0]!;
    let prevA = audioLabels[0]!;

    for (let i = 1; i < options.clips.length; i++) {
      // 使用预演、字幕共用的时间线，短镜头前后的转场都受该镜头时长限制。
      const offset = options.clips[i]!.startSeconds;
      const overlap = options.clips[i - 1]!.endSeconds - offset;
      const nextV = `[vx${i}]`;
      const nextA = `[ax${i}]`;
      if (overlap > 0) {
        filters.push(`${prevV}${videoLabels[i]}xfade=transition=${transition}:duration=${overlap.toFixed(3)}:offset=${offset.toFixed(3)}${nextV}`);
        filters.push(`${prevA}${audioLabels[i]}acrossfade=d=${overlap.toFixed(3)}:c1=tri:c2=tri${nextA}`);
      } else {
        // concat 输出微秒时间基，接下一次 xfade 前恢复与各输入相同的 30 fps。
        filters.push(`${prevV}${videoLabels[i]}concat=n=2:v=1:a=0,fps=30${nextV}`);
        filters.push(`${prevA}${audioLabels[i]}concat=n=2:v=0:a=1${nextA}`);
      }
      prevV = nextV;
      prevA = nextA;
    }
    currentVideo = prevV;
    currentAudio = prevA;
  } else {
    // 分开拼接，避免 concat 按较长的轨道逐段给音频补静音。
    filters.push(`${videoLabels.join("")}concat=n=${options.clips.length}:v=1:a=0,fps=30[vc]`);
    filters.push(`${audioLabels.join("")}concat=n=${options.clips.length}:v=0:a=1[ac]`);
    currentVideo = "[vc]";
    currentAudio = "[ac]";
  }

  // 2. 片头大字标题 PNG 透明叠层（自带平滑淡入淡出）
  if (pkg?.titleOverlayPath && (pkg.titleDurationSeconds ?? 0) > 0.3) {
    const titleIdx = inputs.length;
    inputs.push(pkg.titleOverlayPath);
    const titleDur = Math.min(totalTimeline, pkg.titleDurationSeconds!);
    const fadeOutStart = Math.max(0.2, titleDur - 0.55);
    filters.push(
      `[${titleIdx}:v]loop=-1:size=1:start=0,fps=30,format=rgba,trim=0:${titleDur.toFixed(3)},fade=t=in:st=0:d=0.45:alpha=1,fade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.5:alpha=1[titleOv]`,
    );
    filters.push(`${currentVideo}[titleOv]overlay=0:0:eof_action=pass:shortest=0[vtitle]`);
    currentVideo = "[vtitle]";
  }

  // 3. 烧录字幕 PNG 透明叠层（逐句精确时间窗显示）
  if (pkg?.subtitleOverlays?.length) {
    for (let i = 0; i < pkg.subtitleOverlays.length; i++) {
      const sub = pkg.subtitleOverlays[i]!;
      const subIdx = inputs.length;
      inputs.push(sub.path);
      const nextV = `[vsub${i}]`;
      filters.push(
        `${currentVideo}[${subIdx}:v]overlay=0:0:enable='between(t,${sub.startSeconds.toFixed(3)},${sub.endSeconds.toFixed(3)})'${nextV}`,
      );
      currentVideo = nextV;
    }
  }

  // 混用叠化与直接剪切时也保持同一帧率与片尾边界。
  filters.push(`${currentVideo}fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame=${frameAt(totalTimeline)},format=yuv420p[outv]`);

  // 4. BGM 混音（支持说话自动闪避 sidechaincompress + 淡入淡出）与响度均衡（loudnorm）
  const hasVoiceContent = options.audioMode !== "silent" && options.clips.some(c => c.videoHasAudio || !!c.audioPath);
  if (pkg?.bgmPath) {
    const bgmIdx = inputs.length;
    inputs.push(pkg.bgmPath);
    const bgmVol = Math.max(0.05, Math.min(0.8, pkg.bgmVolume ?? 0.22));
    const fadeOutStart = Math.max(0, totalTimeline - 1.8);
    filters.push(
      `[${bgmIdx}:a]aloop=loop=-1:size=2e+09,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,atrim=0:${totalTimeline.toFixed(3)},afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=1.8,volume=${bgmVol.toFixed(2)}[bgm_bed]`,
    );
    if (pkg.bgmDucking !== false && hasVoiceContent) {
      filters.push(`${currentAudio}asplit=2[vmain][vsc]`);
      filters.push(`[bgm_bed][vsc]sidechaincompress=threshold=0.03:ratio=6:attack=80:release=450[bgm_duck]`);
      filters.push(`[vmain][bgm_duck]amix=inputs=2:duration=first:normalize=0[amixed]`);
    } else {
      filters.push(`${currentAudio}[bgm_bed]amix=inputs=2:duration=first:normalize=0[amixed]`);
    }
    currentAudio = "[amixed]";
  }

  // 响度均衡可能引入尾部补帧，重采样后按项目时长补齐或裁切。
  const normalize = pkg?.loudnorm && (hasVoiceContent || pkg.bgmPath) ? "loudnorm=I=-16:TP=-1.5:LRA=11," : "";
  const length = totalTimeline.toFixed(3);
  filters.push(`${currentAudio}${normalize}aresample=44100,apad=whole_dur=${length},atrim=0:${length},asetpts=PTS-STARTPTS[outa]`);

  return {
    inputs,
    complexFilter: filters.join(";"),
    outputOptions: [
      "-map", "[outv]",
      "-map", "[outa]",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "20",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "192k",
      "-movflags", "+faststart",
    ],
    outputPath: options.outputPath,
  };
}

/** 生成与剪映草稿时间线对齐的微秒级工程清单（视频轨 + 独立配音轨 + 字幕轨）。 */
export function buildJianYingDraftManifest(
  title: string,
  plan: ExportTimelinePlan,
  resolution: ExportResolutionPreset,
) {
  const [width, height] = resolution.split("x").map(Number) as [number, number];
  const toUs = (seconds: number) => Math.round(seconds * 1_000_000);
  return {
    generator: "DreamLoom 织梦工坊",
    schemaVersion: 1,
    name: title,
    canvas_config: { width, height, ratio: `${width}:${height}` },
    duration: toUs(plan.totalSeconds),
    missingShots: plan.missingLabels,
    tracks: [
      {
        type: "video",
        segments: plan.readyClips.map((clip, index) => ({
          id: `v_${index + 1}`,
          label: clip.label,
          materialPath: clip.videoPath,
          source_timerange: { start: toUs(clip.trimStartSeconds || 0), duration: toUs(clip.effectiveSeconds - (clip.tailHoldSeconds || 0)) },
          target_timerange: { start: toUs(clip.startSeconds), duration: toUs(clip.effectiveSeconds) },
        })),
      },
      {
        type: "audio",
        segments: plan.readyClips
          .filter(clip => clip.audioPath)
          .map((clip, index) => ({
            id: `a_${index + 1}`,
            label: `${clip.label}-配音`,
            materialPath: clip.audioPath,
            target_timerange: {
              start: toUs(clip.startSeconds),
              duration: toUs(clip.audioDuration || clip.effectiveSeconds),
            },
          })),
      },
      {
        type: "text",
        segments: plan.subtitles.map((cue, index) => ({
          id: `t_${index + 1}`,
          label: cue.label,
          content: cue.text,
          target_timerange: { start: toUs(cue.start), duration: toUs(cue.end - cue.start) },
        })),
      },
    ],
  };
}
