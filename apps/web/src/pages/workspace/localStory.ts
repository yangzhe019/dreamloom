import axios from "axios";
import { inferStoryStyleId, STORY_STYLE_PRESETS, stylePromptForId } from "./storyStyles";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { parseStoryboardDocument, type ExportClipInput, type ParsedShot, type StoryboardTable } from "./dramaEngine";

export const storyFile = "dreamStory.json";
export const storyCanvas = "第1集.json";

export type StoryAssetKind = "character" | "scene" | "prop";

export type StoryAssetSheetMode = "turnaround" | "single";

export type StoryVisualBible = {
  /** 全片主色调 */
  palette?: string;
  /** 主光线与氛围 */
  lighting?: string;
  /** 核心材质与画面质感 */
  texture?: string;
  /** 统一镜头语言与构图习惯 */
  cameraStyle?: string;
  /** 情绪与色彩起伏弧线 */
  moodArc?: string;
};

export type StoryAsset = {
  id: string;
  name: string;
  kind: StoryAssetKind;
  image?: string;
  description?: string;
  /** 跨镜头不可变外观特征锁（如发色、红围巾、标志性物件），严禁随镜头飘移。 */
  lockedTraits?: string;
  /** 定妆母图 ID：同角色换装、不同年龄或 Q 版形态绑定母图，先等母图完成再以其为参考生成。 */
  parentAssetId?: string;
  /** 生图模板模式：turnaround 默认生成人物三视图/场景身份板/道具三视图；single 生成单图。 */
  sheetMode?: StoryAssetSheetMode;
  /** 角色专属音色/声线备注，续集与配音时自动沿用保持不串音。 */
  voiceHint?: string;
  voiceId?: string;
};

export type VoiceTake = { key: string; path: string; duration: number };
export type VoiceLine = { key: string; speaker: string; text: string; start: number; end?: number; take?: VoiceTake };

export type ShotVideoSpec = { duration: number; ratio: string; resolution?: string; generateAudio: boolean };

export type ShotReviewIssue = {
  id: string;
  category: "spec" | "visual" | "consistency" | "audio" | "seam";
  severity: "fail" | "warn";
  title: string;
  detail: string;
  fixKind: "local_hold" | "local_seam" | "local_bind" | "local_trim" | "reshoot";
  fixLabel?: string;
  suggestedPromptHint?: string;
  suggestedTrimStart?: number;
  suggestedTrimEnd?: number;
};

export type ShotVersionReview = {
  verdict: "pass" | "warn" | "fail" | "incomplete";
  checkedAt: string;
  mode: "local" | "vision";
  summary: string;
  framesChecked?: number;
  keyframes?: string[];
  issues: ShotReviewIssue[];
};

export type ShotVideoVersion = {
  requested?: ShotVideoSpec;
  seamFromVersionId?: string;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  review?: ShotVersionReview;
  id: string;
  path: string;
  mimeType: string;
  createdAt: string;
  source: "generated" | "uploaded";
  modelLabel?: string;
  prompt?: string;
  durationSeconds?: number;
};

export type StoryShot = Pick<ParsedShot, "visual" | "durationSeconds" | "dialogue" | "scene" | "segment" | "shotSize" | "cameraMove" | "sound"> & {
  id: string;
  shotNumber?: number;
  image?: string;
  assetIds?: string[];
  /** 剧情状态延续备忘（如：围巾已淋湿、手里拿着蓝纸飞机），防止跨镜状态回滚。 */
  continuityNote?: string;
  promptOverride?: string;
  startFrame?: string;
  endFrame?: string;
  audioPath?: string;
  audioDuration?: number;
  voiceTakes?: VoiceTake[];
  appliedVoices?: string;
  tailHoldSeconds?: number;
  /** 零成本首尾裁切（秒）：去掉开头空白或结尾动作瑕疵，无需重拍。 */
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  versions?: ShotVideoVersion[];
  adoptedVersionId?: string;
  pendingTaskId?: string;
  pendingTaskModel?: string;
  pendingTaskStartedAt?: number;
  pendingSpec?: ShotVideoSpec;
  /** 用户手动编辑过该段内容时为 true，创意方向切换（如「再有趣一点」）默认保留人工修改。 */
  userEdited?: boolean;
};

export type StoryOrderEntry = {
  id: string;
  visual: string;
  dialogue?: string;
  image?: string;
  assetIds?: string[];
  continuityNote?: string;
  promptOverride?: string;
  startFrame?: string;
  endFrame?: string;
  audioPath?: string;
  audioDuration?: number;
  voiceTakes?: VoiceTake[];
  appliedVoices?: string;
  tailHoldSeconds?: number;
  /** 零成本首尾裁切（秒）：去掉开头空白或结尾动作瑕疵，无需重拍。 */
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  versions?: ShotVideoVersion[];
  adoptedVersionId?: string;
  pendingTaskId?: string;
  pendingTaskModel?: string;
  pendingTaskStartedAt?: number;
  pendingSpec?: ShotVideoSpec;
  userEdited?: boolean;
};

export type QueuedShotIntent = {
  shotId: string;
  quality: "standard" | "high";
  forceIncludeAdopted: boolean;
  modelKey?: string;
};

export type StoryDraftRevisionShot = {
  id: string;
  visual: string;
  dialogue: string;
  durationSeconds: number;
  shotSize: string;
  cameraMove: string;
  sound: string;
  promptOverride?: string;
  continuityNote?: string;
  userEdited?: boolean;
};

export type StoryDraftRevision = {
  id: string;
  label: string;
  savedAt: string;
  summary?: string;
  targetSeconds?: number;
  shots: StoryDraftRevisionShot[];
};

export type StoryProductionConfig = {
  styleId: string;
  stylePrompt: string;
  visualBible?: StoryVisualBible;
  ratio: "9:16" | "16:9" | "1:1";
  modelKey: string;
  generateAudio: boolean;
  concurrency: number;
};

export type StoryViewMode = "simple" | "storyboard";

export type StoryStartOptions = {
  parent?: string;
  styleId?: string;
  ratio?: StoryProductionConfig["ratio"];
  targetSeconds?: number;
};

export type StoryLastExport = {
  mp4Path: string;
  coverPath?: string;
  srtPath?: string;
  jianyingDirPath?: string;
  exportedAt: string;
  measuredDuration?: number;
  readyCount: number;
  totalShots: number;
  isPreview: boolean;
  editKey?: string;
};

export type StoryInfo = {
  nodeId: string;
  source: string;
  selected: string;
  episodeNumber?: number;
  viewMode?: StoryViewMode;
  summary?: string;
  targetSeconds?: number;
  lastExport?: StoryLastExport;
  projectCoverPath?: string;
  queuedShotIds?: string[];
  queuedShots?: QueuedShotIntent[];
  storyRevisions?: StoryDraftRevision[];
  order: StoryOrderEntry[];
  assets?: StoryAsset[];
  production?: Partial<StoryProductionConfig>;
};

export const defaultProductionConfig = (): StoryProductionConfig => ({
  styleId: "cinematic_warm",
  stylePrompt: "电影级写实质感，自然暖调光影，细腻构图与真实景深",
  ratio: "9:16",
  modelKey: "",
  generateAudio: true,
  concurrency: 1,
});

export function normalizeVisualBible(raw?: Partial<StoryVisualBible> | null): StoryVisualBible | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const pick = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const bible: StoryVisualBible = {
    palette: pick(raw.palette),
    lighting: pick(raw.lighting),
    texture: pick(raw.texture),
    cameraStyle: pick(raw.cameraStyle),
    moodArc: pick(raw.moodArc),
  };
  return Object.values(bible).some(Boolean) ? bible : undefined;
}

export function normalizeProductionConfig(raw?: Partial<StoryProductionConfig> | null): StoryProductionConfig {
  const base = defaultProductionConfig();
  if (!raw || typeof raw !== "object") return base;
  const ratio = raw.ratio === "16:9" || raw.ratio === "1:1" || raw.ratio === "9:16" ? raw.ratio : base.ratio;
  const concurrency = typeof raw.concurrency === "number" && Number.isFinite(raw.concurrency)
    ? Math.max(1, Math.min(6, Math.round(raw.concurrency)))
    : base.concurrency;
  return {
    styleId: typeof raw.styleId === "string" && raw.styleId.trim() ? raw.styleId.trim() : base.styleId,
    stylePrompt: typeof raw.stylePrompt === "string" ? raw.stylePrompt : base.stylePrompt,
    visualBible: normalizeVisualBible(raw.visualBible),
    ratio,
    modelKey: typeof raw.modelKey === "string" ? raw.modelKey : "",
    generateAudio: typeof raw.generateAudio === "boolean" ? raw.generateAudio : base.generateAudio,
    concurrency,
  };
}

export function isValidWorkspaceMediaPath(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  if (value.includes("..") || value.startsWith("/") || value.includes("\\")) return false;
  return /^assets\/[a-z0-9._/-]+\.(png|jpe?g|webp|mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg)$/i.test(value);
}

export function isValidWorkspaceImagePath(value: unknown): value is string {
  if (!isValidWorkspaceMediaPath(value)) return false;
  return /\.(png|jpe?g|webp)$/i.test(value);
}

export function isValidWorkspaceAudioPath(value: unknown): value is string {
  if (!isValidWorkspaceMediaPath(value)) return false;
  return /\.(mp3|wav|m4a|aac|ogg)$/i.test(value);
}

export function isValidWorkspaceExportPath(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  if (value.includes("..") || value.startsWith("/") || value.includes("\\")) return false;
  return /^exports\/[^/\u0000-\u001f]+(?:\/[^/\u0000-\u001f]+)*$/i.test(value);
}

export function normalizeProjectCover(path: unknown) {
  return isValidWorkspaceExportPath(path) && /\.(png|jpe?g|webp)$/i.test(path) ? path : undefined;
}

export function normalizeQueuedShots(rawShots: unknown, legacyIds: unknown, validShotIds: ReadonlySet<string>): QueuedShotIntent[] {
  const seen = new Set<string>();
  const result: QueuedShotIntent[] = [];
  if (Array.isArray(rawShots)) {
    for (const item of rawShots) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<QueuedShotIntent>;
      if (typeof entry.shotId !== "string" || !validShotIds.has(entry.shotId) || seen.has(entry.shotId)) continue;
      seen.add(entry.shotId);
      result.push({
        shotId: entry.shotId,
        quality: entry.quality === "high" ? "high" : "standard",
        forceIncludeAdopted: entry.forceIncludeAdopted === true,
        modelKey: typeof entry.modelKey === "string" && entry.modelKey.trim() ? entry.modelKey.trim() : undefined,
      });
    }
  }
  if (Array.isArray(legacyIds)) {
    for (const id of legacyIds) {
      if (typeof id !== "string" || !validShotIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      result.push({ shotId: id, quality: "standard", forceIncludeAdopted: false });
    }
  }
  return result;
}

export function normalizeStoryRevisions(raw: unknown): StoryDraftRevision[] {
  if (!Array.isArray(raw)) return [];
  const result: StoryDraftRevision[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rev = item as Partial<StoryDraftRevision>;
    if (typeof rev.id !== "string" || !rev.id || seen.has(rev.id) || !Array.isArray(rev.shots) || !rev.shots.length) continue;
    const rawShots: unknown[] = rev.shots;
    const shots: StoryDraftRevisionShot[] = rawShots
      .filter((s): s is Partial<StoryDraftRevisionShot> => !!s && typeof s === "object" && typeof (s as Partial<StoryDraftRevisionShot>).id === "string" && typeof (s as Partial<StoryDraftRevisionShot>).visual === "string")
      .map(s => ({
        id: s.id!,
        visual: s.visual!,
        dialogue: typeof s.dialogue === "string" ? s.dialogue : "",
        durationSeconds: typeof s.durationSeconds === "number" && validDuration(s.durationSeconds) ? s.durationSeconds : 5,
        shotSize: typeof s.shotSize === "string" ? s.shotSize : "",
        cameraMove: typeof s.cameraMove === "string" ? s.cameraMove : "",
        sound: typeof s.sound === "string" ? s.sound : "",
        promptOverride: typeof s.promptOverride === "string" ? s.promptOverride : undefined,
        continuityNote: typeof s.continuityNote === "string" ? s.continuityNote : undefined,
        userEdited: s.userEdited === true ? true : undefined,
      }));
    if (!shots.length) continue;
    seen.add(rev.id);
    result.push({
      id: rev.id,
      label: typeof rev.label === "string" && rev.label.trim() ? rev.label.trim() : "修改前版本",
      savedAt: typeof rev.savedAt === "string" && rev.savedAt ? rev.savedAt : new Date().toISOString(),
      summary: typeof rev.summary === "string" && rev.summary.trim() ? rev.summary.trim() : undefined,
      targetSeconds: typeof rev.targetSeconds === "number" && rev.targetSeconds > 0 ? rev.targetSeconds : undefined,
      shots,
    });
  }
  return result.slice(-6);
}

export function normalizeLastExport(raw: unknown): StoryLastExport | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const item = raw as Partial<StoryLastExport>;
  if (!isValidWorkspaceExportPath(item.mp4Path) || !/\.mp4$/i.test(item.mp4Path)) return undefined;
  return {
    mp4Path: item.mp4Path,
    coverPath: normalizeProjectCover(item.coverPath),
    editKey: typeof item.editKey === "string" ? item.editKey : undefined,
    srtPath: isValidWorkspaceExportPath(item.srtPath) ? item.srtPath : undefined,
    jianyingDirPath: isValidWorkspaceExportPath(item.jianyingDirPath) ? item.jianyingDirPath : undefined,
    exportedAt: typeof item.exportedAt === "string" && item.exportedAt ? item.exportedAt : new Date().toISOString(),
    measuredDuration: typeof item.measuredDuration === "number" && Number.isFinite(item.measuredDuration) && item.measuredDuration > 0
      ? seconds(item.measuredDuration)
      : undefined,
    readyCount: typeof item.readyCount === "number" && item.readyCount > 0 ? Math.round(item.readyCount) : 1,
    totalShots: typeof item.totalShots === "number" && item.totalShots > 0 ? Math.round(item.totalShots) : 1,
    isPreview: item.isPreview === true || Number(item.readyCount) < Number(item.totalShots),
  };
}

export function normalizeStoryAssets(raw: unknown): StoryAsset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: StoryAsset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<StoryAsset>;
    const id = typeof candidate.id === "string" && candidate.id.trim() ? candidate.id.trim() : crypto.randomUUID();
    const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
    if (!name || seen.has(id)) continue;
    seen.add(id);
    const kind: StoryAssetKind = candidate.kind === "scene" || candidate.kind === "prop" ? candidate.kind : "character";
    result.push({
      id,
      name,
      kind,
      image: isValidWorkspaceImagePath(candidate.image) ? candidate.image : undefined,
      description: typeof candidate.description === "string" && candidate.description.trim() ? candidate.description.trim() : undefined,
      lockedTraits: typeof candidate.lockedTraits === "string" && candidate.lockedTraits.trim() ? candidate.lockedTraits.trim() : undefined,
      parentAssetId: typeof candidate.parentAssetId === "string" && candidate.parentAssetId.trim() && candidate.parentAssetId.trim() !== id
        ? candidate.parentAssetId.trim()
        : undefined,
      sheetMode: candidate.sheetMode === "single" ? "single" : "turnaround",
      voiceId: typeof candidate.voiceId === "string" ? candidate.voiceId : undefined,
      voiceHint: typeof candidate.voiceHint === "string" && candidate.voiceHint.trim() ? candidate.voiceHint.trim() : undefined,
    });
  }
  const validIds = new Set(result.map(item => item.id));
  for (const item of result) {
    if (item.parentAssetId && !validIds.has(item.parentAssetId)) item.parentAssetId = undefined;
  }
  return result;
}

function readVideoSpec(spec?: ShotVideoSpec) {
  if (!spec || !Number.isFinite(spec.duration) || spec.duration <= 0 || typeof spec.ratio !== "string"
    || typeof spec.generateAudio !== "boolean") return;
  return { duration: spec.duration, ratio: spec.ratio, generateAudio: spec.generateAudio,
    resolution: typeof spec.resolution === "string" ? spec.resolution : undefined };
}

function readVersionReview(raw: unknown): ShotVersionReview | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<ShotVersionReview>;
  const verdict = r.verdict === "pass" || r.verdict === "warn" || r.verdict === "fail" || r.verdict === "incomplete"
    ? r.verdict
    : undefined;
  if (!verdict || typeof r.summary !== "string") return undefined;
  const issues: ShotReviewIssue[] = Array.isArray(r.issues)
    ? r.issues.filter((item): item is ShotReviewIssue =>
        !!item && typeof item === "object"
        && typeof (item as ShotReviewIssue).id === "string"
        && typeof (item as ShotReviewIssue).title === "string"
        && typeof (item as ShotReviewIssue).detail === "string",
      )
    : [];
  const keyframes = Array.isArray(r.keyframes)
    ? r.keyframes.filter((p): p is string => typeof p === "string" && !p.includes("..") && !p.startsWith("/"))
    : undefined;
  const framesChecked = typeof r.framesChecked === "number" && Number.isFinite(r.framesChecked) && r.framesChecked >= 0
    ? Math.round(r.framesChecked)
    : undefined;
  return {
    verdict,
    checkedAt: typeof r.checkedAt === "string" && r.checkedAt ? r.checkedAt : new Date().toISOString(),
    mode: r.mode === "vision" ? "vision" : "local",
    summary: r.summary,
    framesChecked,
    keyframes: keyframes?.length ? keyframes : undefined,
    issues,
  };
}

function normalizeVersions(raw: unknown): ShotVideoVersion[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const list: ShotVideoVersion[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const v = item as Partial<ShotVideoVersion>;
    if (typeof v.id !== "string" || !v.id || seen.has(v.id)) continue;
    if (!isValidWorkspaceMediaPath(v.path)) continue;
    seen.add(v.id);
    list.push({
      id: v.id,
      path: v.path,
      mimeType: typeof v.mimeType === "string" && v.mimeType ? v.mimeType : "video/mp4",
      createdAt: typeof v.createdAt === "string" && v.createdAt ? v.createdAt : new Date().toISOString(),
      source: v.source === "uploaded" ? "uploaded" : "generated",
      requested: readVideoSpec(v.requested),
      seamFromVersionId: typeof v.seamFromVersionId === "string" ? v.seamFromVersionId : undefined,
      width: Number.isSafeInteger(v.width) && v.width! > 0 ? v.width : undefined,
      height: Number.isSafeInteger(v.height) && v.height! > 0 ? v.height : undefined,
      hasAudio: typeof v.hasAudio === "boolean" ? v.hasAudio : undefined,
      review: readVersionReview(v.review),
      modelLabel: typeof v.modelLabel === "string" && v.modelLabel ? v.modelLabel : undefined,
      prompt: typeof v.prompt === "string" && v.prompt ? v.prompt : undefined,
      durationSeconds: typeof v.durationSeconds === "number" && v.durationSeconds > 0 ? v.durationSeconds : undefined,
    });
  }
  return list.length ? list : undefined;
}

export function adoptedVideoVersion(shot: Pick<StoryShot, "versions" | "adoptedVersionId">): ShotVideoVersion | undefined {
  const versions = shot.versions;
  if (!versions?.length) return undefined;
  if (shot.adoptedVersionId) {
    const found = versions.find(item => item.id === shot.adoptedVersionId);
    if (found) return found;
  }
  return undefined;
}

// 按台词和它第几次出现来关联录音，修改一句时不会把其他录音移到错误位置。
export function voiceLines(shot: StoryShot): VoiceLine[] {
  const lines = shot.dialogue.split(/\n+/).map(line => line.trim()).filter(line => line && !/^(无|无对白|无台词|静默)$/.test(line));
  const ranges = [...shot.sound.matchAll(/(?:旁白|对白|台词)\s*第?(\d+(?:\.\d+)?)\s*秒?\s*(?:至|到|[-~～–—])\s*(\d+(?:\.\d+)?)\s*秒/g)];
  const occurrences = new Map<string, number>();
  let cursor = 0;
  return lines.map((line, index) => {
    const count = (occurrences.get(line) ?? 0) + 1;
    occurrences.set(line, count);
    const key = count + "/" + line;
    const take = shot.voiceTakes?.find(item => item.key === key);
    const speaker = /^([^：:]{1,32})[：:]\s*/.exec(line);
    const range = ranges.length === lines.length ? ranges[index] : undefined;
    const start = range && Number(range[2]) > Number(range[1]) ? Number(range[1]) : cursor;
    const end = take ? seconds(start + take.duration) : range && Number(range[2]) > start ? Number(range[2]) : undefined;
    cursor = seconds((end ?? start) + 0.12);
    return { key, speaker: speaker?.[1]?.trim() || "", text: line.slice(speaker?.[0].length ?? 0).trim(), start, end, take };
  });
}

export function voiceMixKey(lines: readonly VoiceLine[]) {
  return JSON.stringify(lines.map(line => [line.key, line.take?.path, line.start]));
}

export function dialogueCues(shot: StoryShot) {
  const lines = voiceLines(shot);
  if (!lines.length) return;
  const applied = shot.appliedVoices && shot.appliedVoices === voiceMixKey(lines);
  const timed = applied ? lines : voiceLines({ ...shot, voiceTakes: undefined });
  if (!timed.every(line => line.end !== undefined)) return;
  return timed.map(line => ({ text: (line.speaker ? line.speaker + "：" : "") + line.text, start: line.start, end: line.end! }));
}

// 两个导出入口共用同一份时间线。只记录影响成片的内容，审片结果、模型设置和独立封面不触发重合成。
export function storyExportClips(shots: readonly StoryShot[]): ExportClipInput[] {
  return shots.map((shot, index) => {
    const video = adoptedVideoVersion(shot);
    const previous = index > 0 ? adoptedVideoVersion(shots[index - 1]!) : undefined;
    const joined = !!previous && video?.seamFromVersionId === previous.id;
    const fastAction = /追逐|冲出|冲向|飞奔|疾驰|猛地|急转|跃起|跳下|突然|撞上|快速|甩镜/.test(shot.visual + shot.cameraMove);
    return {
      preferCut: joined || fastAction,
      nodeId: shot.id,
      label: `第${shot.shotNumber || index + 1}段`,
      videoPath: video?.path,
      videoDuration: video?.durationSeconds,
      videoHasAudio: video?.hasAudio,
      audioPath: shot.audioPath,
      audioDuration: shot.audioDuration,
      tailHoldSeconds: shot.tailHoldSeconds,
      trimStartSeconds: shot.trimStartSeconds,
      trimEndSeconds: shot.trimEndSeconds,
      dialogue: shot.dialogue || "",
      dialogueCues: dialogueCues(shot),
      plannedSeconds: shot.durationSeconds,
    };
  });
}

export function storyEditKey(title: string, ratio: StoryProductionConfig["ratio"], clips: readonly ExportClipInput[]) {
  return JSON.stringify([title, ratio, clips.map(c => c.videoPath
    ? [c.nodeId, c.videoPath, c.trimStartSeconds, c.trimEndSeconds, c.tailHoldSeconds, c.audioPath, c.dialogue, c.dialogueCues, ...(c.preferCut ? ["cut"] : [])]
    : null)]);
}

export function newShot(visual = ""): StoryShot {
  return { id: crypto.randomUUID(), visual, durationSeconds: 5, dialogue: "", scene: "", segment: "", shotSize: "", cameraMove: "", sound: "" };
}

function sentences(text: string, splitClauses = false) {
  const closing = new Map([["“", "”"], ["「", "」"], ["『", "』"], ["‘", "’"], ['"', '"']]);
  const stack: string[] = [];
  const parts: string[] = [];
  let part = "";
  let ended = false;
  const punctuation = splitClauses ? /[。！？!?…，,；;]/ : /[。！？!?…]/;
  const characters = Array.from(text);
  for (const [index, char] of characters.entries()) {
    if (!stack.length && (char === "\n" || (ended && !punctuation.test(char)) || (char === " " && part.endsWith(".")))) {
      parts.push(part.trim());
      part = "";
      ended = false;
      if (!char.trim()) continue;
    }
    if (stack.at(-1) === char) stack.pop();
    else {
      if (closing.has(char)) stack.push(closing.get(char)!);
      const numberSeparator = char === "," && /\d$/.test(part) && /\d/.test(characters[index + 1] ?? "");
      ended = punctuation.test(char) && !numberSeparator;
    }
    part += char;
  }
  parts.push(part.trim());
  return parts.filter(Boolean);
}

const shotMarker = /^[ \t]*(?:#{1,6}[ \t]*)?(?:第[ \t]*[0-9一二三四五六七八九十百]+[ \t]*(?:段|分镜|镜头?)|(?:分镜|镜头|片段)[ \t]*\d+|\d+[、.](?!\d))(?!\d)[ \t]*[：:、.]?[ \t]*/gm;
const shotDuration = /^(?:[（(]\s*|时长\s*[：:]?\s*)约?\s*(\d+(?:\.\d{1,3})?)\s*(?:秒|s)\s*[）)]?\s*[：:]?\s*/i;

export function hasShotMarkers(source: string) {
  return source.search(shotMarker) >= 0 || /^\s*\|.*画面描述.*\|/m.test(source);
}

// 首页摘要、试拍和提交都看实际画面，不能把只有标题、时长或声音说明的行当成可以拍的内容。
export function hasShotContent(shot: StoryShot) {
  const body = shot.promptOverride?.trim() || shot.visual;
  return body.split("\n").some(raw => {
    const line = raw.trim();
    if (!line || /^#{1,6}(?:\s|$)/.test(line)) return false;
    if (/^(?:片名|标题|画风|视觉风格|画面风格|风格|音画同步设计|音效|环境声|旁白|对白|台词|关联资产|关联素材|参考素材)\s*[：:]/.test(line)) return false;
    const content = line.replace(shotMarker, "").replace(shotDuration, "").replace(/^(?:画面描述|画面)\s*[：:]\s*/, "");
    return !!content.trim() && !/^(?:无|待补充|待填写|暂无|[-—…]+)$/.test(content.trim());
  });
}

function bindAsset(label: string, assets: StoryAsset[]) {
  const name = label.trim().replace(/^@/, "");
  if (!name || name === "无") return;
  const found = assets.find(asset => asset.name === name);
  if (found) return found.id;
  const kind = /(?:场景|街|村|屋|院|车间|作坊|室|海边|河湾|山谷|森林|广场|餐厅|清晨|白天|夜晚|黄昏)$/.test(name)
    ? "scene" : /(?:道具|蜻蜓|怀表|手表|信封|灯|灯笼|围巾|杯|盒|碗|伞|刀|盘|筛|飞机|背包|礼盒|相机)$/.test(name) ? "prop" : "character";
  const id = crypto.randomUUID();
  assets.push({ id, name, kind });
  return id;
}

function splitStory(source: string, assets: StoryAsset[]) {
  const normalized = source.trim().replace(/\r\n?/g, "\n");
  const markers = Array.from(normalized.matchAll(shotMarker));
  // 有明确镜号时，镜内的时间段、对白和空行都不能再触发拆镜。片名前言保留在原稿里。
  const parts = markers.length
    ? markers.map((match, i) => normalized.slice(match.index + match[0].length, markers[i + 1]?.index).trim())
    : sentences(normalized.replace(/[━─]{3,}/g, "\n"));
  return (parts.length ? parts : [normalized]).map(part => {
    const duration = shotDuration.exec(part);
    const shot = newShot();
    if (duration && validDuration(Number(duration[1]))) shot.durationSeconds = Number(duration[1]);
    const lines = part.slice(duration?.[0].length ?? 0).trim().split("\n");
    const visuals: string[] = [];
    const dialogue: string[] = [];
    const sounds: string[] = [];
    const ids = new Set<string>();
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const field = markers.length && /^(关联资产|关联素材|参考素材|音画同步设计|音效|环境声|旁白|台词|对白|画面描述|画面|景别|运镜)\s*[：:]\s*(.*)$/.exec(line);
      if (field) {
        const key = field[1];
        const value = field[2]!.trim();
        if (/资产|素材/.test(key!)) {
          for (const label of value.split(/[、，,；;]/)) {
            const id = bindAsset(label, assets);
            if (id) ids.add(id);
          }
        } else if (key === "景别") shot.shotSize = value;
        else if (key === "运镜") shot.cameraMove = value;
        else if (key === "画面描述" || key === "画面") visuals.push(value);
        else if (key === "台词" || key === "旁白" || key === "对白") {
          if (value && value !== "无") dialogue.push((key === "旁白" ? "旁白：" : "") + value.replace(/^[“「『‘"](.+)[”」』’"]$/, "$1"));
        } else sounds.push(line);
        continue;
      }
      const speech = /^(?:([^，。！？：:\n]{1,10})[：:]\s*)?[“「『‘"](.+)[”」』’"]$/.exec(line);
      if (speech) {
        dialogue.push(speech[1] ? speech[1] + "：" + speech[2] : speech[2]!);
        if (lines.length === 1 && speech[1] && speech[1] !== "旁白") visuals.push(speech[1] + "说话");
      } else visuals.push(line);
    }
    shot.visual = visuals.join("\n");
    shot.dialogue = dialogue.join("\n");
    shot.sound = sounds.join("\n");
    if (ids.size) shot.assetIds = [...ids];
    return shot;
  });
}

export function parseStoryInput(source: string, assets: StoryAsset[] = []) {
  const tables: StoryboardTable[] = [];
  const existing = readShots(source, [], tables);
  const shots = existing.length ? existing : splitStory(source, assets);
  return { shots, assets, notes: existing.length ? storyNotes(source, tables, true) : [] };
}

// 专业画布的七列表是镜头正文的唯一来源。画布内重排后优先按画面找回配图、素材绑定、视频版本和原有标识。
export function readShots(text: string, order: StoryInfo["order"] = [], tables?: StoryboardTable[]): StoryShot[] {
  const rows = parseStoryboardDocument(text, { keepEmpty: true, tables });
  const byVisual = new Map<string, StoryInfo["order"]>();
  for (const item of order) {
    const key = item.visual.trim();
    if (!byVisual.has(key)) byVisual.set(key, []);
    byVisual.get(key)!.push(item);
  }
  const matches = rows.map(row => {
    const group = byVisual.get(row.visual);
    if (!group?.length) return;
    const index = group.length === 1 ? 0 : group.findIndex(item => (item.dialogue || "") === row.dialogue);
    return group.splice(Math.max(0, index), 1)[0];
  });
  const used = new Set(matches.map(item => item?.id));
  return rows.map(({ visual, durationSeconds, dialogue, scene, segment, shotNumber, shotSize, cameraMove, sound }, index) => {
    const previous = matches[index] ?? (order.length === rows.length && !used.has(order[index]?.id) ? order[index] : undefined);
    const versions = normalizeVersions(previous?.versions);
    const adoptedVersionId = previous?.adoptedVersionId && versions?.some(v => v.id === previous.adoptedVersionId)
      ? previous.adoptedVersionId
      : undefined;
    return {
      id: previous?.id ?? crypto.randomUUID(),
      image: isValidWorkspaceImagePath(previous?.image) ? previous.image : undefined,
      assetIds: Array.isArray(previous?.assetIds) ? previous.assetIds.filter((id): id is string => typeof id === "string" && !!id) : undefined,
      continuityNote: typeof previous?.continuityNote === "string" && previous.continuityNote.trim() ? previous.continuityNote.trim() : undefined,
      promptOverride: typeof previous?.promptOverride === "string" && previous.promptOverride.trim() ? previous.promptOverride : undefined,
      startFrame: isValidWorkspaceImagePath(previous?.startFrame) ? previous.startFrame : undefined,
      endFrame: isValidWorkspaceImagePath(previous?.endFrame) ? previous.endFrame : undefined,
      voiceTakes: Array.isArray(previous?.voiceTakes) ? previous.voiceTakes.filter(take => take && typeof take.key === "string"
        && isValidWorkspaceAudioPath(take.path) && Number.isFinite(take.duration) && take.duration > 0) : undefined,
      appliedVoices: typeof previous?.appliedVoices === "string" ? previous.appliedVoices : undefined,
      audioPath: isValidWorkspaceAudioPath(previous?.audioPath) ? previous.audioPath : undefined,
      audioDuration: typeof previous?.audioDuration === "number" && previous.audioDuration > 0 ? previous.audioDuration : undefined,
      tailHoldSeconds: typeof previous?.tailHoldSeconds === "number" && previous.tailHoldSeconds >= 0 && previous.tailHoldSeconds <= 5 ? previous.tailHoldSeconds : undefined,
      trimStartSeconds: typeof previous?.trimStartSeconds === "number" && Number.isFinite(previous.trimStartSeconds) && previous.trimStartSeconds > 0 && previous.trimStartSeconds <= 15
        ? seconds(previous.trimStartSeconds)
        : undefined,
      trimEndSeconds: typeof previous?.trimEndSeconds === "number" && Number.isFinite(previous.trimEndSeconds) && previous.trimEndSeconds > 0 && previous.trimEndSeconds <= 15
        ? seconds(previous.trimEndSeconds)
        : undefined,
      versions,
      adoptedVersionId,
      pendingSpec: readVideoSpec(previous?.pendingSpec),
      pendingTaskId: typeof previous?.pendingTaskId === "string" && previous.pendingTaskId ? previous.pendingTaskId : undefined,
      pendingTaskModel: typeof previous?.pendingTaskModel === "string" && previous.pendingTaskModel ? previous.pendingTaskModel : undefined,
      pendingTaskStartedAt: typeof previous?.pendingTaskStartedAt === "number" && Number.isFinite(previous.pendingTaskStartedAt) ? previous.pendingTaskStartedAt : undefined,
      userEdited: previous?.userEdited === true ? true : undefined,
      visual,
      durationSeconds,
      dialogue,
      scene,
      segment,
      shotNumber,
      shotSize,
      cameraMove,
      sound,
    };
  });
}

export function shotOrder(shots: readonly StoryShot[]): StoryOrderEntry[] {
  return shots.map(({
    id, visual, dialogue, image, assetIds, continuityNote, promptOverride, startFrame, endFrame,
    audioPath, audioDuration, voiceTakes, appliedVoices, tailHoldSeconds, trimStartSeconds, trimEndSeconds,
    versions, adoptedVersionId, pendingTaskId, pendingTaskModel, pendingTaskStartedAt, pendingSpec, userEdited,
  }) => ({
    id,
    visual,
    dialogue: dialogue || undefined,
    image,
    assetIds: assetIds?.length ? assetIds : undefined,
    continuityNote: continuityNote?.trim() ? continuityNote.trim() : undefined,
    promptOverride: promptOverride?.trim() ? promptOverride : undefined,
    startFrame,
    endFrame,
    audioPath,
    audioDuration,
    voiceTakes: voiceTakes?.length ? voiceTakes : undefined,
    appliedVoices,
    tailHoldSeconds: tailHoldSeconds && tailHoldSeconds > 0 ? tailHoldSeconds : undefined,
    trimStartSeconds: trimStartSeconds && trimStartSeconds > 0 ? seconds(trimStartSeconds) : undefined,
    trimEndSeconds: trimEndSeconds && trimEndSeconds > 0 ? seconds(trimEndSeconds) : undefined,
    versions: versions?.length ? versions : undefined,
    adoptedVersionId: adoptedVersionId || undefined,
    pendingSpec: pendingTaskId ? pendingSpec : undefined,
    pendingTaskId: pendingTaskId || undefined,
    pendingTaskModel: pendingTaskModel || undefined,
    pendingTaskStartedAt: pendingTaskStartedAt || undefined,
    userEdited: userEdited === true ? true : undefined,
  }));
}

export function seconds(value: number) {
  return Math.round(value * 1000) / 1000;
}

export function validDuration(value: number) {
  return value >= 0.001 && Number.isSafeInteger(Math.round(value * 1000));
}

function tableCell(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("|", "&#124;").replace(/\r?\n/g, "<br>");
}

const columns = ["序号", "画面描述", "时长", "景别", "运镜", "台词", "音效"];

// 只替换分镜和自动生成的场次、片段标题。专业画布上写的说明保留在相邻表格前后。
export function storyNotes(text: string, tables: StoryboardTable[], importing = false) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let end = 0;
  const notes = tables.map(table => {
    if (!importing && (table.columns.length !== columns.length || !columns.every(column => table.columns.includes(column)))) {
      throw new Error("分镜表的列有变动，请在专业画布继续编辑，或恢复七列后再打开分镜卡。");
    }
    const note = lines.slice(end, table.start).filter(line => !/^#{1,6}\s+(场|片段)\s*\d/.test(line.trim())).join("\n").trim();
    end = table.end;
    return note;
  });
  notes.push(lines.slice(end).join("\n").trim());
  return notes;
}

export function storyMarkdown(shots: readonly StoryShot[], notes: string[] = []) {
  const lines: string[] = [];
  let scene = "";
  let segmentNumber = 0;
  let table = 0;
  for (let start = 0; start < shots.length;) {
    if (table < notes.length - 1 && notes[table]) lines.push(notes[table]!, "");
    table++;
    const shot = shots[start]!;
    const title = shot.scene || "场1";
    if (title !== scene) {
      lines.push(`## ${title}`, "");
      scene = title;
      segmentNumber = 0;
    }
    let total = shot.durationSeconds;
    let end = start + 1;
    while (end < shots.length) {
      const next = shots[end]!;
      if ((next.scene || "场1") !== scene || next.segment !== shot.segment || (!shot.segment && total + next.durationSeconds > 15)) break;
      total += next.durationSeconds;
      end++;
    }
    const original = Number(/^片段\s*(\d+)/.exec(shot.segment)?.[1]);
    const label = original > segmentNumber ? shot.segment : `片段${segmentNumber + 1}`;
    segmentNumber = original > segmentNumber ? original : segmentNumber + 1;
    lines.push(`### ${label}（约${seconds(total)}秒）`, "",
      `| ${columns.join(" | ")} |`, "| --- | --- | --- | --- | --- | --- | --- |");
    for (let index = start; index < end; index++) {
      const item = shots[index]!;
      const cells = [String(item.shotNumber || index + 1), item.visual, `${item.durationSeconds}秒`, item.shotSize, item.cameraMove, item.dialogue, item.sound];
      lines.push(`| ${cells.map(tableCell).join(" | ")} |`);
    }
    lines.push("");
    start = end;
  }
  const remaining = notes.slice(Math.min(table, notes.length - 1));
  for (const note of remaining) if (note) lines.push(note, "");
  return lines.join("\n");
}

async function newDirectory(parent: string, name: string) {
  const root = useWorkspaceFiles(parent);
  const { entries, directory } = await root.list();
  const taken = new Set(entries.map(item => item.name));
  for (let index = 1; ; index++) {
    const title = index === 1 ? name : `${name} ${index}`;
    if (taken.has(title)) continue;
    try {
      await root.mkdir(title);
      return `${directory.replace(/[\\/]$/, "")}/${title}`;
    } catch (error) {
      if (!axios.isAxiosError(error) || error.response?.data?.data?.code !== "EEXIST") throw error;
    }
  }
}

// 只识别旧入口新建的空画布。已有节点、其他项目文件或未知格式都留在专业画布。
export async function isBlankProject(directory: string, entries: { name: string; type: string }[]) {
  const content = entries.filter(item => item.name !== ".toonflowPresence" && item.name !== ".DS_Store");
  if (content.length !== 1 || content[0]?.name !== "画布1.json" || content[0].type !== "file") return false;
  const files = useWorkspaceFiles(directory);
  try {
    const canvas = JSON.parse(await files.readText("画布1.json", 4096));
    return canvas?.toonflowCanvas === true && Array.isArray(canvas.nodes) && !canvas.nodes.length && Array.isArray(canvas.edges) && !canvas.edges.length;
  } catch { return false; }
}

function inferInitialStyle(source: string, requestedStyleId?: string): { styleId: string; stylePrompt: string } {
  const chosen = STORY_STYLE_PRESETS.find(item => item.id === requestedStyleId && item.prompt);
  const styleId = chosen?.id ?? inferStoryStyleId(source);
  return { styleId, stylePrompt: stylePromptForId(styleId) };
}

/** 只识别创作请求开头的时长。故事里的“等了 30 秒”属于情节。 */
export function parseStoryIdea(source: string) {
  const raw = source.trim();
  const request = /^(?:请|麻烦)?(?:帮我|给我|我想|我要|能否)?(?:制作|创作|生成|做|拍|写)(?:一个|一段|一部|一条|个|段|部|条)?\s*/.exec(raw);
  const rest = raw.slice(request?.[0].length ?? 0);
  const duration = /^(半|一|\d+(?:\.\d+)?)\s*(秒|分钟)(?:钟)?的?\s*/.exec(rest);
  const afterDuration = rest.slice(duration?.[0].length ?? 0);
  const kind = /^(?:(?:电影感|治愈系?|温馨|温暖|搞笑|可爱|有趣|浪漫|悬疑|奇幻|科幻|励志|唯美|古风|国风|动漫|动画|卡通|纪实|旅行|[23]D)的?\s*)*?(?:微电影|短视频|动画短片|动画片|短片|视频|动画|故事|大片|片子)/i.exec(afterDuration);
  if (!request && !(duration && kind)) return { text: raw };
  if (!kind && !duration && request && /^(?:做|拍|写)$/.test(request[0].trim())) return { text: raw };
  const text = afterDuration.slice(kind?.[0].length ?? 0)
    .replace(/^[，,：:。\s]*(?:主要)?(?:讲的是|讲述|讲|关于|拍的是|内容是)?[，,：:\s]*/, "").trim();
  const amount = duration?.[1] === "半" ? 0.5 : duration?.[1] === "一" ? 1 : Number(duration?.[1]);
  const seconds = Math.round(amount * (duration?.[2] === "分钟" ? 60 : 1));
  return { text: text || raw, targetSeconds: seconds >= 5 && seconds <= 60 ? seconds : undefined };
}

// 只提取独立的开头指令。比如「镜头固定在门框上」仍是原文的一部分。
function readSceneDirection(source: string) {
  const idea = parseStoryIdea(source);
  let text = idea.text;
  let cameraMove = "";
  let angle = "";
  let size = "";
  while (text) {
    const match = /^(?:全程)?(?:(镜头固定|固定镜头|机位固定|固定机位|静止机位)|(低机位|高机位|平视机位)|(特写|近景|中近景|中景|全景|远景))\s*[，,、。:：；;\n]+\s*(?=\S)/.exec(text);
    if (!match) break;
    if (match[1]) cameraMove = "固定机位";
    if (match[2]) angle = match[2];
    if (match[3]) size = match[3];
    text = text.slice(match[0].length);
  }
  return { text, targetSeconds: idea.targetSeconds, cameraMove, shotSize: [angle, size].filter(Boolean).join("，") };
}

/** 从自然语言创意中提炼干净的作品名，去除「请帮我做一个30秒短片」等口语指令前缀。 */
export function extractCleanStoryTitle(source: string, fallbackVisual = ""): string {
  const named = hasShotMarkers(source) && /^片名[：:][ \t]*(.+)$/m.exec(source)?.[1]?.trim();
  if (named) {
    const cleanNamed = Array.from(named.replace(/[\\/:*?"<>|\u0000-\u001f#.]/g, "").trim()).slice(0, 18).join("");
    if (cleanNamed && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleanNamed)) return cleanNamed;
  }

  const topic = hasShotMarkers(source) ? fallbackVisual : readSceneDirection(source).text;
  const candidate = (topic || source).trim()
    .replace(/^\d+(?:\.\d+)?\s*[-~～–—至]\s*\d+(?:\.\d+)?\s*秒[：:]\s*/, "")
    .replace(/^(?:一只|一个|一位|一群|一条|一朵|关于)/, "");

  const firstClause = candidate.split(/[。！？\n；;]/)[0]?.split(/[，,]/)[0] || candidate;
  const clause = firstClause.replace(/[\\/:*?"<>|\u0000-\u001f#.]/g, "").trim();
  // 封面可排两行。较长的叙述优先用完整的主语作标题，避免截到半个动作。
  const subject = /^([\p{Script=Han}]{2,9}?)(?:正在|站在|坐在|走在|沿着|顺着|望着|看着|穿过|躲在|突然|在|从|向)/u.exec(clause)?.[1];
  const chars = Array.from(clause);
  const cleaned = chars.length <= 18 ? clause : subject || chars.slice(0, 17).join("").trimEnd() + "…";
  if (!cleaned || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) return "我的短片";
  return cleaned;
}

/** 极简模式展示用的自然语言镜头摘要：去掉 @资产、画幅构图、时间切片等技术提示词标记。 */
export function formatSimpleShotCaption(visual: string, fallback = "画面待补充"): string {
  const raw = visual.trim();
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/^\s*(?:9:16|16:9|1:1)?\s*(?:竖构图|横构图|方构图|竖屏构图|横屏构图|低机位|高机位|平视机位|特写|近景|中景|全景|远景|过肩中景)[，,、。\s]*/g, "")
    .replace(/\d+(?:\.\d+)?\s*[-~～–—至]\s*\d+(?:\.\d+)?\s*秒[：:]\s*/g, "")
    .replace(/@([\u4e00-\u9fa5A-Za-z0-9_-]+)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function isShortBridge(text: string) {
  return /^(?:雨停|天亮|天黑|夜幕降临|风停|雪停|灯亮|灯灭|天晴|片刻后|不久后|转眼间|忽然|突然|这时|随后|终于)了?$/.test(text.replace(/[\p{P}\s]/gu, ""));
}

// 短过渡尽量和后面的动作一起拍。实在需要拆段时，先让变化发生，再揭晓结果。
function storyBeats(idea: string, minCount: number) {
  const lines = sentences(idea);
  const beats = lines.length < minCount ? sentences(idea, true) : lines;
  for (let i = beats.length - 2; i >= 0; i--) {
    const bridge = beats[i]!;
    if (!isShortBridge(bridge)) continue;
    const next = beats[i + 1]!;
    if (beats.length > minCount) {
      beats.splice(i, 2, bridge + next);
    } else {
      const change = /^([^，,。！？]{1,10}?)(?:变成|化作|变作)/.exec(next);
      if (change) beats[i] = bridge.replace(/[，,。；;]*$/, "") + "，" + change[1] + "的轮廓开始变化。";
    }
  }
  return beats;
}

function draftDurations(actions: string[], total: number) {
  const weights = actions.map(action => isShortBridge(action) ? 1 : Math.min(5, 2 + Math.floor(action.length / 8)));
  const durations = actions.map(() => 5);
  for (let remaining = total - actions.length * 5; remaining > 0; remaining--) {
    let best = -1;
    for (let i = 0; i < durations.length; i++) {
      if (durations[i]! >= 10) continue;
      if (best < 0 || (durations[i]! - 4) / weights[i]! < (durations[best]! - 4) / weights[best]!) best = i;
    }
    if (best < 0) break;
    durations[best]!++;
  }
  return durations;
}

export type StoryVariationTone = "warm" | "funnier" | "twist";

// 短动作一次拍完。只在长句里按独立动作切段，避免把「一只小鸭，游过河面」拆成两镜。
function localBeats(text: string) {
  const beats = storyBeats(text, 1);
  if (beats.length !== 1) return beats;
  const change = /^\s*(?:突然|忽然|随后|接着|紧接着|转眼|这时|最后|却|但|可是|没想到|直到|原来|结果|终于|然后)/;
  const clauses = storyBeats(text, 2);
  if (text.length <= 30 && !clauses.slice(1).some(clause => change.test(clause))) return beats;
  const actions: string[] = [];
  for (const clause of clauses) {
    const previous = actions.at(-1);
    if (previous && !change.test(clause) && (previous.length < 8 || clause.length < 6)) actions[actions.length - 1] += clause;
    else actions.push(clause);
  }
  return actions;
}

export function recommendStoryDuration(source: string): { seconds: number; reason: string } {
  const parsed = parseStoryInput(source);
  if (hasOriginalShotTiming(source, parsed.shots)) {
    const total = seconds(parsed.shots.reduce((sum, s) => sum + s.durationSeconds, 0));
    return { seconds: Math.max(5, Math.min(60, Math.round(total || 15))), reason: "按原稿分镜时长保留" };
  }
  const { text, targetSeconds } = readSceneDirection(source);
  if (targetSeconds) {
    return { seconds: targetSeconds, reason: "按你在描述中写明的时长" };
  }
  const beats = localBeats(text);
  if (beats.length <= 1) {
    return text.length <= 30
      ? { seconds: 5, reason: "一个动作，先拍一段" }
      : { seconds: 10, reason: "保留完整动作和收尾时间" };
  }
  return { seconds: Math.min(60, beats.length * 5), reason: `按 ${beats.length} 个情节点安排节奏` };
}

type LocalBeat = { visual: string; shotSize?: string; cameraMove?: string; sound?: string; continues?: boolean };

// 只给未写结果的等待、寻找类短句补结局。已有下一步动作、明确否定或具体时间的，按原稿处理。
function waitingStory(idea: string) {
  const clean = idea.trim().replace(/[。！？!?]+$/, "");
  const match = /^(?:一只|一个|一位|一条|一头)?([\u4e00-\u9fffA-Za-z0-9]{1,12}?)(?:每天|一直|独自|静静|正在|站在[^\s，,。]{1,8}?|在[^\s，,。]{1,8}?)?(?:等待|等着|在等|等候|等|寻找|找|盼着|守候)([\u4e00-\u9fffA-Za-z0-9]{1,10})$/.exec(clean);
  if (!match || /不等|没等|等到|等了|等等|等于|不再|没能|不到|找到了?|分钟|小时|秒钟?/.test(clean)) return;
  const hero = match[1]!;
  const target = match[2]!;
  if (/^[了到]|回来|出现|离开|走了|开走|却|最后|结果|直到|但|然后/.test(target)) return;
  const aquatic = /鸭|鹅|青蛙|鱼/.test(hero) && !/街|路口|车站|屋里/.test(clean);
  const opening = { visual: clean + "。", shotSize: "中景", cameraMove: "平稳缓推" };
  let middle: LocalBeat[];
  let endings: Record<StoryVariationTone, LocalBeat>;
  if (/公交|末班车|班车|校车|大巴|出租车|网约车|巴士/.test(target)) {
    middle = [
      { visual: `两束车灯拐过街角，${hero}向站牌前挪了一步。`, sound: "引擎声由远及近" },
      { visual: `车没停。风卷起站牌下的一片落叶，擦过${hero}的鞋尖。`, sound: "汽车掠过的风声" },
      { visual: `${hero}退回站牌下，望向空下来的车道。`, sound: "车流声渐远" },
      { visual: `路口再次亮起车灯，这次灯光在${hero}面前停住。`, sound: "引擎减速声" },
    ];
    endings = {
      warm: { visual: `${target}停靠，车门打开，暖光落在${hero}迈上台阶的脚尖。`, sound: "车门滑开，脚步踏上台阶" },
      funnier: { visual: `${hero}刚转身要走，${target}在背后停下。迈出去的那只脚在半空拐了个弯，踏上车。`, sound: "气刹声，紧接着两声轻快的脚步" },
      twist: { visual: `${target}停在面前，车门打开。车里每个座位上都坐着一个一模一样的${hero}。`, sound: "开门声后短暂安静" },
    };
  } else if (/妈妈|爸爸|母亲|父亲|爸妈|家人|朋友|伙伴|哥哥|姐姐|弟弟|妹妹|爷爷|奶奶|主人|猫|鸭|鹅|狗|兔|狐狸|小熊|小鹿|小鸟/.test(target)) {
    middle = aquatic ? [
      { visual: `远处水面泛起波纹，${hero}循着涟漪靠近，却只有一片树叶漂来。`, sound: "水波轻响" },
      { visual: `${hero}轻碰树叶，叶子在水面转了半圈。`, sound: "细碎的拨水声" },
      { visual: `${hero}停在岸边，低下头看着自己的倒影。`, sound: "水声渐轻" },
      { visual: `一阵熟悉的呼唤从背后传来，${hero}抬起头。`, sound: "由远及近的一声呼唤" },
    ] : [
      { visual: `风吹起一片落叶，${hero}闻声转头，身后空空的。`, sound: "枯叶沙沙声" },
      { visual: `落叶打了个旋，停在${hero}脚边。` },
      { visual: `${hero}垂下头，影子被斜阳拉长。` },
      { visual: `另一道影子慢慢靠近，停在${hero}身旁。`, sound: "脚步声渐近" },
    ];
    endings = {
      warm: { visual: `${target}从身后靠近，${hero}一回头，刚好依偎进怀里。`, sound: aquatic ? "轻柔水声和一声回应" : "轻轻的衣料摩擦声" },
      funnier: { visual: `${hero}和${target}同时从两边探出头，鼻尖碰在一起，又一齐缩了回去。`, sound: "轻轻碰了一下" },
      twist: { visual: aquatic ? `${hero}的倒影旁多了一个倒影，原来${target}一直就在身后。` : `${hero}猛地回头，${target}也正背对着${hero}，朝相反的方向张望。` },
    };
  } else return;
  return { opening, middle, endings };
}

function expandShortIdeaBeats(idea: string, count: number, minCount: number, tone: StoryVariationTone): LocalBeat[] {
  const story = waitingStory(idea);
  if (!story) return actionCoverage(idea, count, minCount);
  const middle = story.middle.slice(0, count - 2).map((part, i) => ({
    ...part,
    shotSize: i % 2 ? "特写" : "中近景",
    cameraMove: "固定机位",
  }));
  return [story.opening, ...middle, { ...story.endings[tone], shotSize: "近景", cameraMove: "固定机位" }];
}

// 同一动作需要分段时，按顺序取起势、变化和落点，保留两端。明确的结果只在最后出现。
function actionCoverage(text: string, count: number, minCount = count): LocalBeat[] {
  const action = text.trim().replace(/[，,。；;]+$/, "");
  const bloom = /^(.{1,28}?(?:花|花苞|花朵|花蕾|芙蓉|玫瑰|百合|牡丹|郁金香))([^，。]{0,15}?)(?:缓缓|慢慢|逐渐|悄然)?(?:绽放|盛开|开放|开花)$/.exec(action);
  const steam = /^(.{1,28}?)，?(?:正|不停地|不断)?(?:冒出|冒着|冒起|升起|飘出|冒)(?:一缕缕?|袅袅|阵阵|白色的?)?(?:蒸汽|水汽|热气|白气)$/.exec(action);
  const water = /(?<!旅)游(?!客|戏|玩|乐|行|园|览|艇)|漂流|漂浮|划船|泛舟/.test(action) && /水|河|池|湖|海|溪|鸭|鱼|鹅|舟|船/.test(action);
  const drift = /^(.{1,18}?(?:叶|羽毛|花瓣|雪花|蒲公英|纸片|纸飞机|气球|花絮|柳絮))(飘过|飘向|飘落在|落在|飞过)([^，。]+)$/.exec(action);
  let phases: string[];
  let sound = "";
  if (bloom) {
    const subject = bloom[1]! + bloom[2]!;
    phases = [
      `${subject}含苞待放，外层花瓣慢慢舒展。`,
      `${subject}最外层的花瓣向外翻展。`,
      `${subject}一层层绽开，内侧花瓣仍合拢。`,
      `${subject}内层花瓣舒展，花心若隐若现。`,
      `${subject}花蕊间透进细细的光。`,
      `${subject}展开最后几片花瓣，露出花心。`,
    ];
  } else if (steam) {
    const opening = steam[1]!.replace(/[，,]$/, "");
    const subject = opening.replace(/^(?:一个|一只|一把|一杯|一碗)/, "").replace(/在[^在]+$/, "") || opening;
    phases = [
      `${opening}，第一缕热气升起。`,
      `${subject}上方的水汽连成一线。`,
      `${subject}上方的热气卷成小旋涡。`,
      `${subject}，两股水汽交汇，短暂遮住轮廓。`,
      `${subject}，热气向两侧散开，轮廓重新清晰。`,
      `${opening}，热气逐渐变薄，在上方散开。`,
    ];
  } else if (water) {
    const moving = action.replace(/游回家$/, "游");
    const reflected = /月亮|月光|月影|倒影|灯影/.test(action);
    const reflection = /月亮|月影/.test(action) ? "碎光在身后重新合成一轮月亮。" : "身后的碎光重新合成完整的倒影。";
    const who = /^(?:一只|一条|一艘|一尾|一群)?([^，,。]{0,12}?(?:鸭子?|鹅|鱼|青蛙|船|舟|天鹅|海豚|水獭|小熊|小狗|小猫))(?=在|沿|顺|向|往|追|游|漂|，|,)/.exec(moving)?.[1];
    const direction = /向[左右前东南西北]|顺流|逆流/.exec(moving)?.[0] || "";
    const medium = /雨/.test(action) ? "雨中，" : "";
    const motion = /游/.test(moving) ? "游" : "漂";
    const subject = who ? medium + who + direction + motion + "过水面" : moving;
    const finish = who && /游回家$/.test(action) ? medium + who + direction + "游回家" : action;
    phases = [
      `${moving}，身后划出一道细纹。`,
      `${subject}，两侧漾开细密的涟漪。`,
      `${subject}，` + (reflected ? "水波把倒影打碎成一片片亮光。" : "身后拖出一道渐宽的水痕。"),
      `${subject}，水波一圈圈向外推开。`,
      `${subject}，身后的水痕渐渐变浅。`,
      `${finish}，` + (reflected ? reflection : "尾波散开，水面慢慢平静。"),
    ];
    sound = /雨/.test(action) ? "细雨声和轻轻的拨水声" : "轻柔的水波声";
  } else if (drift) {
    const subject = drift[1]!;
    const destination = drift[3]!;
    const falling = drift[2]!.includes("落");
    phases = [
      `${subject}刚从画面` + (falling ? "上方" : "一侧") + `飘入，远处是${destination}。`,
      `${subject}朝${destination}飘去，在风里微微倾斜。`,
      `${subject}在风中轻轻翻转，背景是${destination}。`,
      `${subject}顺风向前，${destination}渐渐清晰。`,
      `${subject}靠近${destination}，移动渐缓。`,
      `${action}，` + (falling ? "轻颤两下，停住。" : "沿原方向飘出画面。"),
    ];
  } else {
    // ACT: 动作不明确时用最少的段数，不猜测人物、表情或新的剧情。
    count = minCount;
    const sentence = /[！？!?]$/.test(action) ? action : action + "。";
    phases = ["从动作将起时开始，交代位置。", "动作刚开始，突出轮廓变化。", "动作进行中，细节清晰。", "保持原来的动作方向。", "接近动作终点，速度放缓。", "动作完成，停留一拍。"]
      .map(focus => sentence + focus);
  }
  return Array.from({ length: count }, (_, i) => ({
    visual: phases[Math.floor(i * (phases.length - 1) / (count - 1))]!,
    shotSize: i === 0 ? "中景" : i === count - 1 ? "中近景" : i % 2 ? "特写" : "近景",
    cameraMove: water || drift ? "平稳跟拍" : "固定机位",
    sound,
    continues: i > 0,
  }));
}

// 局部改结尾只取本段已有物象。再次切换时替换上一次补的动作，避免越改越长。
function endingAccents(visual: string): Record<StoryVariationTone, string> {
  if (/水波|倒影|水面|尾波|涟漪|游回家|向[左右]游/.test(visual)) return {
    warm: "最后一圈涟漪映着微光，慢慢散开。",
    funnier: "水面刚静下来，一串小气泡又接连冒头。",
    twist: "水面静下来，倒影里却多了一圈逆向扩散的波纹。",
  };
  if (/绽放|花瓣|花蕊/.test(visual)) return {
    warm: "光线透过花瓣，细密的纹理渐渐亮起。",
    funnier: "一滴露珠沿花瓣滑下，弹到下一片花瓣上。",
    twist: "焦点落在花瓣的露珠上，里面倒映着整朵花。",
  };
  if (/水汽|热气|蒸汽/.test(visual)) return {
    warm: "最后一缕水汽在暖光里淡去。",
    funnier: "刚安静一瞬，又噗地冒出一个小气圈。",
    twist: "水汽散去，背后的影子还在缓缓升腾。",
  };
  if (/纸飞机|信封|画册|书页|信纸/.test(visual)) return {
    warm: "一道暖光慢慢移过纸边。",
    funnier: "纸角被风掀起，刚落下又悄悄翘了一次。",
    twist: "纸面透光，背面隐约显出另一幅小画。",
  };
  return {
    warm: "动作放缓，暖光勾出轮廓，静静停住。",
    funnier: "故意停半拍，最后的小动作又快又轻地补了一下。",
    twist: "焦点向后移，刚才的一幕竟是玻璃上的映像。",
  };
}

export function transformLocalStoryVariation(options: {
  source: string;
  shots: readonly StoryShot[];
  tone: StoryVariationTone;
}): { shots: StoryShot[] } | { message: string } {
  const { shots, tone } = options;
  const last = shots.at(-1);
  if (!last || shots.length < 2) return { message: "直接点击画面即可修改这一段" };
  if (last.pendingTaskId || last.versions?.length || last.adoptedVersionId) {
    return { message: "结尾已拍摄或正在拍摄，已保留原片段" };
  }
  if (last.userEdited || last.promptOverride?.trim()) {
    return { message: "结尾已手动修改，点击最后一段可继续编辑" };
  }

  const waiting = waitingStory(readSceneDirection(options.source).text);
  let visual: string;
  let sound = last.sound;
  if (waiting && Object.values(waiting.endings).some(ending => ending.visual === last.visual)) {
    visual = waiting.endings[tone].visual;
    sound = waiting.endings[tone].sound || "";
  } else {
    const accents = endingAccents(last.visual);
    const previous = Object.values(accents).find(accent => last.visual.endsWith(accent));
    const base = previous ? last.visual.slice(0, -previous.length) : last.visual.trim().replace(/[，,；;]+$/, "");
    visual = base + (/[。！？!?]$/.test(base) ? "" : "。") + accents[tone];
  }
  if (visual === last.visual) return { message: "当前已是这个结尾" };
  return { shots: [...shots.slice(0, -1), { ...last, visual, sound }] };
}

/** 优先保留作者写下的完整动作，只有指定时长超过一段的上限时才延展短创意。 */
export function buildLocalDurationDraft(source: string, targetSeconds: number, tone: StoryVariationTone = "warm"): StoryShot[] {
  const { text, cameraMove, shotSize } = readSceneDirection(source);
  const total = Number.isFinite(targetSeconds) ? Math.max(5, Math.min(60, Math.round(targetSeconds))) : 5;
  const minCount = Math.ceil(total / 10);
  const beats = localBeats(text);
  const parts: LocalBeat[] = [];
  if (beats.length <= 1 && minCount > 1) {
    const count = cameraMove ? minCount : Math.min(6, Math.floor(total / 5));
    parts.push(...expandShortIdeaBeats(text, count, minCount, tone));
  } else if (beats.length > 1 && beats.length < minCount) {
    // 够用的原句不拆。只延展需要多占一段的动作，结尾仍留在最后。
    beats.forEach((action, i) => {
      const count = Math.ceil((i + 1) * minCount / beats.length) - Math.ceil(i * minCount / beats.length);
      if (count > 1) parts.push(...actionCoverage(action, count));
      else parts.push({ visual: action });
    });
  } else {
    const count = Math.max(1, Math.min(Math.floor(total / 5), beats.length));
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * beats.length / count);
      const end = Math.floor((i + 1) * beats.length / count);
      const visual = beats.slice(start, end).join(" ").replace(/[，,；;]$/, "").trim() || text;
      parts.push({ visual });
    }
  }
  const durations = draftDurations(parts.map(part => part.visual), total);
  return parts.map((part, i) => {
    const shot = newShot(part.visual);
    shot.shotNumber = i + 1;
    shot.durationSeconds = durations[i]!;
    shot.shotSize = shotSize || (cameraMove ? "" : part.shotSize || "");
    shot.cameraMove = cameraMove || part.cameraMove || "";
    shot.sound = part.sound || "";
    if (parts.length === 1) shot.continuityNote = "开场直接入画，动作自然连贯，末尾停一拍";
    else if (part.continues) shot.continuityNote = "承接上一段的动作";
    else if (i === parts.length - 1) shot.continuityNote = "最后的画面停一拍";
    return shot;
  });
}

export function hasOriginalShotTiming(source: string, shots: readonly StoryShot[]) {
  return hasShotMarkers(source) || source.split("\n").some(line => shotDuration.test(line.trim()))
    || shots.some(shot => shot.dialogue.trim() || shot.versions?.length);
}

/** 保留明确的分镜、对白和时间安排，只有普通故事可以自动调整节奏。 */
export function isPlainStoryIdea(source: string, parsed: ReturnType<typeof parseStoryInput>) {
  return !parsed.notes.length && !hasOriginalShotTiming(source, parsed.shots);
}

export async function createLocalStory(
  source: string,
  optionsOrParent?: string | StoryStartOptions,
  currentDirectory?: string,
) {
  if (!source.trim()) throw new Error("先写下你想拍的故事");
  const opts: StoryStartOptions = typeof optionsOrParent === "string"
    ? { parent: optionsOrParent }
    : (optionsOrParent ?? {});
  const parent = opts.parent;
  const parsed = parseStoryInput(source);
  const { assets, notes } = parsed;
  const plainIdea = isPlainStoryIdea(source, parsed);
  const idea = plainIdea ? parseStoryIdea(source) : undefined;
  const targetSeconds = idea ? opts.targetSeconds || idea.targetSeconds : undefined;
  // 仅新建普通故事时推荐时长，原稿、对白和手选时长优先。
  const smartSeconds = idea && !targetSeconds && parsed.shots.length <= 12
    ? recommendStoryDuration(source).seconds : undefined;
  const draftSeconds = targetSeconds ?? smartSeconds;
  const shots = idea && draftSeconds
    ? buildLocalDurationDraft(source, draftSeconds)
    : idea && idea.text !== source.trim() ? parseStoryInput(idea.text).shots : parsed.shots;
  const markdown = storyMarkdown(shots, notes);
  let directory = currentDirectory;
  if (directory) {
    const { entries } = await useWorkspaceFiles(directory).list();
    if (!await isBlankProject(directory, entries)) throw new Error("项目内容已变化，原稿仍在。请换个目录保存新作品。");
  } else {
    const title = extractCleanStoryTitle(source, parsed.shots[0]?.visual);
    const root = parent || (await axios.get<{ data: { absolutePath: string } }>("/api/workspaces/list")).data.data.absolutePath;
    directory = await newDirectory(root, title);
  }
  const files = useWorkspaceFiles(directory);
  const nodeId = crypto.randomUUID();
  const textPath = `assets/${nodeId}/content.md`;
  const style = inferInitialStyle(source, opts.styleId);
  const production: StoryProductionConfig = {
    ...defaultProductionConfig(),
    styleId: style.styleId,
    stylePrompt: style.stylePrompt,
    ratio: opts.ratio ?? "9:16",
  };
  const info: StoryInfo = {
    source,
    nodeId,
    selected: shots[0]!.id,
    viewMode: "simple",
    targetSeconds,
    order: shotOrder(shots),
    assets,
    production,
  };
  await files.write(textPath, markdown, true);
  await files.writeJson(storyCanvas, {
    toonflowCanvas: true,
    nodes: [{
      id: nodeId, type: "remote-textNode", position: { x: 80, y: 90 }, style: { width: "720px", height: "430px" },
      data: { label: "第1集 · 分镜表", textPath, outputs: {}, handles: [
        { id: "in", type: "target", dataType: ["VIDEO", "IMAGE", "STRING", "FILE"], label: "视频、图片、文本、文件输入" },
        { id: "text", type: "source", dataType: "STRING", label: "文本输出" },
      ] },
    }],
    edges: [], viewport: { x: 0, y: 0, zoom: 1 },
  }, true);
  // 两份正文都写好才标记为分镜项目。已有的画布文件始终保留。
  await files.writeJson(storyFile, info, true);
  return directory;
}

/** 续作继承：创建下一集独立项目，完整继承本集角色/场景/道具资产（含参考图、母图依赖、音色备注）及画风、比例、模型设置。 */
export async function createNextEpisode(options: {
  sourceDirectory: string;
  baseTitle: string;
  episodeNumber: number;
  assets: readonly StoryAsset[];
  production: StoryProductionConfig;
  openingIdea?: string;
}) {
  const nextEpisode = Math.max(2, Math.round(options.episodeNumber) + 1);
  const cleanBase = options.baseTitle.replace(/\s*[·・\-]\s*第\s*\d+\s*集\s*$/, "").trim() || "我的短片";
  const folderLabel = `${cleanBase} · 第${nextEpisode}集`;
  const parentRoot = (await axios.get<{ data: { absolutePath: string } }>("/api/workspaces/list")).data.data.absolutePath;
  const targetDir = await newDirectory(parentRoot, folderLabel);

  const srcFiles = useWorkspaceFiles(options.sourceDirectory);
  const dstFiles = useWorkspaceFiles(targetDir);
  await dstFiles.mkdir("assets").catch(() => {});
  await dstFiles.mkdir("assets/refs").catch(() => {});

  const inheritedAssets: StoryAsset[] = [];
  for (const asset of options.assets) {
    let copiedImage: string | undefined;
    if (asset.image) {
      try {
        const buf = await srcFiles.read(asset.image);
        const ext = asset.image.split(".").pop()?.toLowerCase() || "png";
        const newPath = `assets/refs/${crypto.randomUUID()}.${ext}`;
        await dstFiles.write(newPath, buf, true);
        copiedImage = newPath;
      } catch {
        copiedImage = undefined;
      }
    }
    inheritedAssets.push({ ...asset, image: copiedImage });
  }

  const starterText = options.openingIdea?.trim() || `${cleanBase} 第 ${nextEpisode} 集开场：承接上一集的故事继续展开。`;
  const { shots, notes } = parseStoryInput(starterText, inheritedAssets);
  const markdown = storyMarkdown(shots, notes);
  const nodeId = crypto.randomUUID();
  const textPath = `assets/${nodeId}/content.md`;
  const info: StoryInfo = {
    source: starterText,
    nodeId,
    selected: shots[0]!.id,
    episodeNumber: nextEpisode,
    order: shotOrder(shots),
    assets: inheritedAssets,
    production: options.production,
  };
  await dstFiles.write(textPath, markdown, true);
  await dstFiles.writeJson(storyCanvas, {
    toonflowCanvas: true,
    nodes: [{
      id: nodeId, type: "remote-textNode", position: { x: 80, y: 90 }, style: { width: "720px", height: "430px" },
      data: { label: `第${nextEpisode}集 · 分镜表`, textPath, outputs: {}, handles: [
        { id: "in", type: "target", dataType: ["VIDEO", "IMAGE", "STRING", "FILE"], label: "视频、图片、文本、文件输入" },
        { id: "text", type: "source", dataType: "STRING", label: "文本输出" },
      ] },
    }],
    edges: [], viewport: { x: 0, y: 0, zoom: 1 },
  }, true);
  await dstFiles.writeJson(storyFile, info, true);
  return { directory: targetDir, episodeNumber: nextEpisode, title: folderLabel };
}
