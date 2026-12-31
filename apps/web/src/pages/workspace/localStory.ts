import axios from "axios";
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
  autoExpand?: boolean;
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
  autoExpand?: boolean;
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
  const presets: Record<string, string> = {
    cinematic_warm: "电影级真人写实摄影，自然暖调光影，真实光学景深与细腻肌理",
    cinematic_cool: "高质感电影级冷蓝调写实画面，克制光影对比，柔和暗部层次与电影景深",
    anime_2d: "高品质 2D 国漫电影级厚涂质感，通透光影，鲜明角色轮廓与细腻色彩层次",
    pixar_3d: "精致 3D 动画电影质感，柔和体积光与微距材质细节，温暖灵动的角色表现",
    retro_film: "90 年代复古 35mm 胶片质感，细腻颗粒、温润高光与怀旧电影色调",
  };
  let styleId = requestedStyleId && requestedStyleId !== "auto" && presets[requestedStyleId] ? requestedStyleId : "";
  if (!styleId) {
    if (/(小黄鸭|小鸭|鸭子|小猫|小狗|小狐狸|兔子|熊猫|小熊|皮克斯|3D|绒毛|毛绒|童话|绘本|玩具|机器人|动画电影|萌宠|卡通)/i.test(source)) {
      styleId = "pixar_3d";
    } else if (/(国漫|动漫|二次元|仙侠|修仙|武侠|剑客|机甲|魔法|厚涂)/i.test(source)) {
      styleId = "anime_2d";
    } else if (/(雨夜|悬疑|侦探|怀表|犯罪|霓虹|赛博|黑客|末日|太空|科幻|清冷|冷蓝)/i.test(source)) {
      styleId = "cinematic_cool";
    } else if (/(90年代|80年代|复古|胶片|怀旧|老街|旧时光|童年记忆|纪录片)/i.test(source)) {
      styleId = "retro_film";
    } else {
      styleId = "cinematic_warm";
    }
  }
  return { styleId, stylePrompt: presets[styleId] ?? presets.cinematic_warm! };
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

/** 从自然语言创意中提炼干净的作品名，去除「请帮我做一个30秒短片」等口语指令前缀。 */
export function extractCleanStoryTitle(source: string, fallbackVisual = ""): string {
  const named = hasShotMarkers(source) && /^片名[：:][ \t]*(.+)$/m.exec(source)?.[1]?.trim();
  if (named) {
    const cleanNamed = Array.from(named.replace(/[\\/:*?"<>|\u0000-\u001f#.]/g, "").trim()).slice(0, 14).join("");
    if (cleanNamed && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleanNamed)) return cleanNamed;
  }

  const topic = hasShotMarkers(source) ? fallbackVisual : parseStoryIdea(source).text;
  const candidate = (topic || source).trim()
    .replace(/^\d+(?:\.\d+)?\s*[-~～–—至]\s*\d+(?:\.\d+)?\s*秒[：:]\s*/, "")
    .replace(/^(?:一只|一个|一位|一群|一条|一朵|关于)/, "");

  const firstClause = candidate.split(/[。！？\n；;]/)[0]?.split(/[，,]/)[0] || candidate;
  const cleaned = Array.from(firstClause.replace(/[\\/:*?"<>|\u0000-\u001f#.]/g, "").trim()).slice(0, 14).join("");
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

/** 根据故事内容智能推荐合适总时长，避免一句话被强行拉长到 60 秒造成重复动作，同时保住完整起承转合。 */
export function recommendStoryDuration(source: string): { seconds: number; reason: string } {
  const parsed = parseStoryInput(source);
  if (hasOriginalShotTiming(source, parsed.shots)) {
    const total = seconds(parsed.shots.reduce((sum, s) => sum + s.durationSeconds, 0));
    return { seconds: Math.max(5, Math.min(60, Math.round(total || 15))), reason: "按原稿分镜时长保留" };
  }
  const idea = parseStoryIdea(source);
  if (idea.targetSeconds) {
    return { seconds: idea.targetSeconds, reason: "按你在描述中写明的时长" };
  }
  const beats = storyBeats(idea.text, 1);
  if (beats.length <= 1) {
    return { seconds: 20, reason: "一句话创意推荐 20 秒（4 段起承转合，紧凑有变化）" };
  }
  if (beats.length === 2) {
    return { seconds: 15, reason: "两段情节推荐 15 秒（3 段，有转折不拖沓）" };
  }
  if (beats.length === 3) {
    return { seconds: 15, reason: "三段情节推荐 15 秒（每段 5 秒，节奏利落）" };
  }
  if (beats.length <= 6) {
    return { seconds: beats.length * 5, reason: `按 ${beats.length} 个情节点安排，每段约 5 秒` };
  }
  return { seconds: Math.min(60, beats.length * 5), reason: "情节较丰富，建议分段推进" };
}

type WaitingTargetKind = "living_animal" | "living_person" | "vehicle" | "object_or_event";

const VEHICLE_TARGET_REGEX = /(公交车|公交|末班车|班车|校车|大巴|地铁|轻轨|火车|高铁|动车|列车|快车|出租车|网约车|计程车|电车|缆车|渡轮|轮船|船|飞机|航班|电梯)/;
const LIVING_ANIMAL_REGEX = /(鸭|鹅|鸟|猫|狗|兔|狐狸|熊|鹿|鱼|青蛙|海豚|海鸥|小羊|小马|小猪|松鼠|仓鼠|熊猫|狼|狮|虎|宠物)/;
const LIVING_PERSON_REGEX = /(妈妈|爸爸|母亲|父亲|父母|爸妈|家人|亲人|朋友|伙伴|好友|闺蜜|兄弟|姐妹|哥哥|姐姐|弟弟|妹妹|爷爷|奶奶|外公|外婆|老师|同学|同桌|同事|队友|战友|恋人|爱人|伴侣|女友|男友|妻子|丈夫|孩子|女儿|儿子|主人|他|她|故人|那个人|人)/;

function classifyWaitingTarget(target: string | undefined, isWaterOrAnimal: boolean): WaitingTargetKind {
  if (!target) return isWaterOrAnimal ? "living_animal" : "object_or_event";
  if (VEHICLE_TARGET_REGEX.test(target)) return "vehicle";
  if (LIVING_ANIMAL_REGEX.test(target)) return "living_animal";
  if (LIVING_PERSON_REGEX.test(target)) return isWaterOrAnimal ? "living_animal" : "living_person";
  return "object_or_event";
}

function extractProtagonistAndTarget(idea: string): {
  hero: string;
  target?: string;
  targetKind: WaitingTargetKind;
  isWaiting: boolean;
  isWaterOrAnimal: boolean;
} {
  const clean = idea.trim().replace(/[。！？!?]+$/, "");
  const waitingMatch = /^(?:一只|一个|一位|一条|一头)?([\u4e00-\u9fffA-Za-z0-9]{1,8}?)(?:每天|一直|独自|静静|正在|在[^\s，,。]{0,6})?(?:等待|等着|在等|寻找|找|盼着|守候)([\u4e00-\u9fffA-Za-z0-9]{1,8})/.exec(clean);
  if (waitingMatch) {
    const hero = waitingMatch[1]!.replace(/^(?:小)?/, m => m) || "主角";
    const target = waitingMatch[2]!;
    const isWaterOrAnimal = LIVING_ANIMAL_REGEX.test(hero);
    return {
      hero,
      target,
      targetKind: classifyWaitingTarget(target, isWaterOrAnimal),
      isWaiting: true,
      isWaterOrAnimal,
    };
  }
  const leadMatch = /^(?:一只|一个|一位|一条|一头|一群)?([\u4e00-\u9fff]{1,6}?)(?:在|去|把|向|给|想要|决定|发现|走|跑|看|拿|捧|追|坐|站)/.exec(clean);
  const hero = leadMatch?.[1]?.trim() || "主角";
  const isWaterOrAnimal = LIVING_ANIMAL_REGEX.test(hero);
  return {
    hero,
    targetKind: isWaterOrAnimal ? "living_animal" : "object_or_event",
    isWaiting: /(等待|等着|在等|守候|盼着|寻找|找妈妈|找家)/.test(clean),
    isWaterOrAnimal,
  };
}

/** 将一句话简单创意补全为有开场、意外误会、情绪低谷与反转/温暖高潮的起承转合分拍，杜绝重复等待与拟人违和。 */
function expandShortIdeaBeats(idea: string, count: number, tone: StoryVariationTone = "warm"): {
  visual: string;
  shotSize: string;
  cameraMove: string;
  sound: string;
  dialogue?: string;
}[] {
  const { hero, target, targetKind, isWaiting, isWaterOrAnimal } = extractProtagonistAndTarget(idea);
  const cleanIdea = idea.trim().replace(/[，,；;]*$/, "");
  const isDuckOrWater = /(鸭|鹅|青蛙|水|河|湖|池|岸)/.test(cleanIdea);

  if (isWaiting && targetKind === "vehicle") {
    const vehicle = target || "末班车";
    const core = [
      {
        visual: `${cleanIdea.endsWith("。") ? cleanIdea : cleanIdea + "。"}站台暖黄路灯下，${hero}清晰入画，不时望向来车方向，神情专注又带着几分期待。`,
        shotSize: "中景",
        cameraMove: "平稳缓推",
        sound: "城市夜晚柔和的车流声与微风声",
      },
      {
        visual: tone === "funnier"
          ? `远处亮起一束车灯由远及近，${hero}眼睛一亮赶紧收好东西往前跨了一步，结果那辆车开到眼前却只是一辆路过的洒水车，${hero}急忙往后退了半步愣在原地。`
          : `远处拐角亮起两束车灯由远及近，${hero}眼睛一亮连忙往前迈了一步准备招手，车开近才发现是另一路车呼啸而过，只带起一阵微风。`,
        shotSize: "中近景",
        cameraMove: "轻快跟拍",
        sound: "由远及近的引擎声随后呼啸而过",
      },
      {
        visual: `夜风吹过站牌，天色更深了一些，${hero}轻轻叹了口气，低头看了看时间，肩膀微微垂下来。`,
        shotSize: "近景",
        cameraMove: "缓慢推进",
        sound: "街道暂时安静下来，只有轻微风声",
      },
      {
        visual: tone === "funnier"
          ? `正准备认命步行回家时，期待已久的${vehicle}一个漂亮的转弯稳稳停在脚边，车门滑开，里面亮着暖黄的灯，${hero}瞬间精神抖擞小跑着上了车。`
          : tone === "twist"
            ? `${vehicle}还没到，${hero}口袋里的手机忽然亮起一条意料之外的消息，他看着屏幕愣了一秒随即嘴角扬起，转身朝反方向快步跑去。`
            : `就在这时一束温暖的车灯从远处平稳驶来，期待已久的${vehicle}缓缓停在身前，车门滑开透出暖黄灯光，${hero}松了口气笑着踏上车厢。`,
        shotSize: "近景转特写",
        cameraMove: "温和缓推后定格",
        sound: tone === "twist"
          ? "清脆的一声消息提示音，随后是轻快的脚步声"
          : "平稳的刹车声与车门滑开声，暖意融融",
      },
    ];
    if (count <= 3) return [core[0]!, core[1]!, core[3]!];
    if (count === 4) return core;
    const expanded = [
      core[0]!,
      core[1]!,
      {
        visual: `${hero}退回站牌下紧了紧衣领，目光扫过电子站牌上的到站提示，又朝远处望了一眼。`,
        shotSize: "全景",
        cameraMove: "固定机位",
        sound: "轻微的脚步声与远处城市背景声",
      },
      core[2]!,
      {
        visual: `忽然远处路口的红灯变绿，一道熟悉的轮廓和车灯缓缓拐进这条街，${hero}猛地抬起头，眼里重新亮起光。`,
        shotSize: "特写",
        cameraMove: "固定机位",
        sound: "清晰的引擎声由远及近",
      },
      core[3]!,
    ];
    return expanded.slice(0, count);
  }

  if (isWaiting && targetKind === "object_or_event") {
    const thing = target || "期待的回应";
    const core = [
      {
        visual: `${cleanIdea.endsWith("。") ? cleanIdea : cleanIdea + "。"}光线柔和，${hero}清晰入画，专注地留意着周围动静，满心期待着${thing}。`,
        shotSize: "中景",
        cameraMove: "平稳缓推",
        sound: "安静细腻的自然环境声",
      },
      {
        visual: tone === "funnier"
          ? `忽然一阵清脆动静打破安静，${hero}兴奋地立刻起身凑过去查看，结果却只是一场啼笑皆非的小乌龙，${hero}忍不住挠了挠头笑出声。`
          : `忽然传来一阵细微动静，${hero}眼睛一亮立刻上前查看，凑近才发现只是虚惊一场，期待的${thing}还没有真正到来。`,
        shotSize: "中近景",
        cameraMove: "轻快跟拍",
        sound: "突然一声轻响，急促脚步随后停住",
      },
      {
        visual: `光线渐渐沉下来，周围静了几分，${hero}略显失落地停下动作，安静地呼出一口气。`,
        shotSize: "近景",
        cameraMove: "缓慢推进",
        sound: "环境声放轻，留出一拍安静",
      },
      {
        visual: tone === "funnier"
          ? `就在${hero}刚打算放弃转身的那一秒，期待已久的${thing}出人意料地正好出现，${hero}先是一愣，随即开心地扬起嘴角。`
          : tone === "twist"
            ? `镜头微微拉开，原来比${thing}更意想不到的惊喜正悄悄出现在视线角落，${hero}看清后眼神骤然一亮。`
            : `就在这一刻，光线柔和地铺开，期待已久的${thing}终于如约而至，${hero}看着眼前这一幕轻轻扬起嘴角，留出一拍温柔余韵。`,
        shotSize: "近景转特写",
        cameraMove: "温和缓推后定格",
        sound: "清脆温柔的落定声，氛围暖意回升",
      },
    ];
    if (count <= 3) return [core[0]!, core[1]!, core[3]!];
    if (count === 4) return core;
    const expanded = [
      core[0]!,
      core[1]!,
      {
        visual: `${hero}把周围简单整理了一下，又耐心多等了片刻，目光里透着不愿放弃的执着。`,
        shotSize: "全景",
        cameraMove: "固定机位",
        sound: "细碎轻柔的动作与环境声",
      },
      core[2]!,
      {
        visual: `忽然一道细微的光影或声响再次引起注意，${hero}停下准备离开的脚步，重新转过身来。`,
        shotSize: "特写",
        cameraMove: "固定机位",
        sound: "清晰的提示声或光线变化的轻响",
      },
      core[3]!,
    ];
    return expanded.slice(0, count);
  }

  if (isWaiting) {
    const isAnimalStory = targetKind === "living_animal" || isWaterOrAnimal;
    const embraceLine = /(鸭|鹅|鸟)/.test(hero)
      ? `一双温暖的大翅膀从身后轻轻抱住了${hero}，${hero}惊喜地转头蹭进怀里`
      : isAnimalStory
        ? `${target || "家人"}从身后轻轻走近，温柔地依偎着护住${hero}，${hero}惊喜地蹭进怀里`
        : `${target || "熟悉的人"}从身后轻轻走近拍了拍${hero}的肩，温柔地张开双臂拥抱，${hero}惊喜地回头露出笑意`;

    const place = isDuckOrWater ? "水岸边" : "熟悉的路口";
    const decoy = isDuckOrWater
      ? `远处水面忽然泛起一圈波纹，${hero}眼睛一亮，兴奋地小跑过去，凑近一看却只是一片随水漂来的树叶`
      : `远处忽然传来轻响并晃过一道身影，${hero}眼睛一亮兴奋地快步走过去，凑近一看却只是风吹过的一片落叶`;
    const funnyDecoy = isDuckOrWater
      ? `远处水面突然扑腾出大水花，${hero}兴奋地冲过去准备扑进怀里，却和一只同样一脸懵的小青蛙撞了个满怀`
      : `远处拐角晃出一道熟悉的影子，${hero}激动地迎上去挥手，走近一看却是一只刚好路过的大橘猫，双方同时愣住`;
    const lowPoint = isDuckOrWater
      ? `天色渐渐暗下来，晚风吹过${place}，${hero}失落地垂下脑袋，安静地缩成一小团`
      : `天色渐渐暗下来，路灯亮起暖黄的微光，${hero}失落地低下头，肩膀微微垂下`;
    const extraBridge = isDuckOrWater
      ? `${hero}把那片树叶轻轻推回水里，回头看了看空荡荡的岸边，准备独自往回走`
      : `${hero}停住脚步最后回头望了一眼远处，准备独自往回走`;
    const endingByTone: Record<StoryVariationTone, { visual: string; sound: string; dialogue?: string }> = {
      warm: {
        visual: `就在这时身后传来熟悉的轻柔声响，${embraceLine}，暖光洒满整个画面。`,
        sound: "轻柔的脚步与水波声，温暖轻快的一声回应",
      },
      funnier: {
        visual: isAnimalStory
          ? `正准备垂头离开时，${target || "家人"}嘴里叼着一朵小花从旁边的草丛探出头来，原来刚才一直在悄悄找礼物，${hero}先愣住随即开心地原地转圈。`
          : `正准备转身离开时，${target || "老友"}手里藏着一份小惊喜从旁边探出头来，${hero}先愣住随即忍不住笑出声。`,
        sound: isAnimalStory ? "草丛沙沙一响，紧接着一声俏皮轻快的笑声" : "轻快的一声招呼，紧接着爽朗的笑声",
      },
      twist: {
        visual: isDuckOrWater
          ? `忽然水面倒影里多出了一双温柔注视的眼睛——原来${target || "妈妈"}早就悄悄守在身后的暖光里，正轻轻招手示意它回头。`
          : `忽然身后的玻璃橱窗映出一道熟悉的身影——原来${target || "家人"}早就悄悄站在暖光里，正笑着朝${hero}招手。`,
        sound: "环境声短暂停顿半拍，随后响起轻柔温暖的呼唤",
      },
    };

    const core = [
      {
        visual: `${cleanIdea.endsWith("。") ? cleanIdea : cleanIdea + "。"}光线柔和，${hero}清晰入画，神情专注地望着远方，满眼期待。`,
        shotSize: "中景",
        cameraMove: "平稳缓推",
        sound: isDuckOrWater ? "轻柔的微风与细碎水波声" : "安静柔和的环境微风声",
      },
      {
        visual: `${tone === "funnier" ? funnyDecoy : decoy}。`,
        shotSize: "中近景",
        cameraMove: "轻快跟拍",
        sound: isDuckOrWater ? "水面咕咚一响，急促轻快的小跑声随后停住" : "突然一声轻响，急促脚步声戛然而止",
      },
      {
        visual: `${lowPoint}。`,
        shotSize: "近景",
        cameraMove: "缓慢推进",
        sound: "风声放轻，周围安静下来",
      },
      {
        visual: endingByTone[tone].visual,
        shotSize: "近景转特写",
        cameraMove: "温和缓推后定格",
        sound: endingByTone[tone].sound,
      },
    ];

    if (count <= 3) return [core[0]!, core[1]!, core[3]!];
    if (count === 4) return core;

    const expanded = [
      core[0]!,
      core[1]!,
      {
        visual: `${extraBridge}。`,
        shotSize: "全景",
        cameraMove: "固定机位",
        sound: isDuckOrWater ? "轻轻拨水声与暮色虫鸣" : "轻微的脚步声在安静空气里回响",
      },
      core[2]!,
      {
        visual: `忽然一片温暖的光影落到${hero}身前，${hero}听见熟悉的声音猛地抬起头，眼神瞬间亮了起来。`,
        shotSize: "特写",
        cameraMove: "固定机位",
        sound: "一声轻柔熟悉的呼唤由远及近",
      },
      core[3]!,
    ];
    while (expanded.length < count) {
      expanded.splice(2, 0, {
        visual: `${hero}沿着${place}又往前走了一小段，仔细张望每个角落。`,
        shotSize: "中景",
        cameraMove: "侧面平稳跟拍",
        sound: isWaterOrAnimal ? "轻巧的脚步与草叶沙沙声" : "细微的环境声与轻快步声",
      });
    }
    return expanded.slice(0, count);
  }

  // 通用单句创意（非等待型）：构建「建立目标 → 意外小波折 → 专注应对/情绪转折 → 惊喜或温暖落幕」
  const genericEnding: Record<StoryVariationTone, { visual: string; sound: string }> = {
    warm: {
      visual: `${hero}停下动作，看着眼前的成果或回应轻轻扬起嘴角，暖光落在细节上，留出一拍温柔余韵。`,
      sound: "清脆的落定声后，留出柔和温暖的环境余韵",
    },
    funnier: {
      visual: `本以为万无一失，结果一个小意外让画面瞬间出现可爱反差，${hero}呆愣半秒后忍不住得意地晃了晃脑袋。`,
      sound: "噗的一声俏皮反差音效，停顿半拍后轻快收尾",
    },
    twist: {
      visual: `镜头缓缓拉开，角落里浮现出一个让人意想不到的新线索——原来这一切只是更大秘密的开始。`,
      sound: "一声微妙的清脆声响打破安静，留下悬念余韵",
    },
  };

  const generic = [
    {
      visual: `${cleanIdea.endsWith("。") ? cleanIdea : cleanIdea + "。"}开场前两秒${hero}清晰入画，目标与动作一目了然。`,
      shotSize: "中景",
      cameraMove: "平稳缓推",
      sound: "贴合场景的自然环境声与开场动作声",
    },
    {
      visual: `${hero}正兴冲冲往前推进时，眼前忽然冒出一个意想不到的小插曲，${hero}脚步一顿，好奇又紧张地凑近打量。`,
      shotSize: "中近景",
      cameraMove: "轻快跟拍",
      sound: "突然一声轻巧的意外声响",
    },
    {
      visual: `${hero}一时有点犯难地皱起眉，安静想了一秒，忽然灵机一动，换了一种意想不到的方式再次尝试。`,
      shotSize: "近景",
      cameraMove: "固定机位",
      sound: "短暂停顿后响起利落的动作音效",
    },
    {
      visual: genericEnding[tone].visual,
      shotSize: "近景转特写",
      cameraMove: "温和缓推后定格",
      sound: genericEnding[tone].sound,
    },
  ];
  if (count <= 2) return [generic[0]!, generic[3]!];
  if (count === 3) return [generic[0]!, generic[1]!, generic[3]!];
  if (count === 4) return generic;
  const extended = [
    generic[0]!,
    generic[1]!,
    {
      visual: `周围的景物也跟着起了变化，细节特写放大了这个小波折带来的紧张感与趣味。`,
      shotSize: "特写",
      cameraMove: "固定机位",
      sound: "清晰放大的细节音效",
    },
    generic[2]!,
    {
      visual: `新办法果然见效，画面节奏明快起来，${hero}顺势把最关键的一步稳稳完成。`,
      shotSize: "中景",
      cameraMove: "平稳跟拍",
      sound: "流畅明快的动作推进声",
    },
    generic[3]!,
  ];
  return extended.slice(0, count);
}

/** 免费本地切换故事方向（更温暖 / 更有趣 / 换个反转结尾），保留已拍镜头，无需消耗文本模型额度。 */
export function transformLocalStoryVariation(options: {
  source: string;
  shots: readonly StoryShot[];
  tone: StoryVariationTone;
  endingOnly?: boolean;
}): { shots: StoryShot[]; summary: string } {
  const idea = parseStoryIdea(options.source).text || options.shots[0]?.visual || "我的短片";
  const count = Math.max(2, options.shots.length);
  const generated = expandShortIdeaBeats(idea, count, options.tone);

  if (options.endingOnly && options.shots.length >= 2) {
    const lastIdx = options.shots.length - 1;
    const lastBeat = generated.at(-1)!;
    const nextShots = options.shots.map((shot, idx) => {
      if (idx !== lastIdx || shot.pendingTaskId) return shot;
      return {
        ...shot,
        promptOverride: undefined,
        visual: lastBeat.visual,
        shotSize: lastBeat.shotSize,
        cameraMove: lastBeat.cameraMove,
        sound: lastBeat.sound,
      };
    });
    const label = options.tone === "funnier" ? "趣味反差结尾" : options.tone === "twist" ? "悬念反转结尾" : "温暖回甘结尾";
    return { shots: nextShots, summary: `已为你换上「${label}」，前面的画面与已拍片段均保持不变。` };
  }

  const preservedEdited: number[] = [];
  const nextShots = options.shots.map((shot, idx) => {
    if (shot.pendingTaskId || adoptedVideoVersion(shot) || shot.versions?.length) return shot;
    if (shot.userEdited) {
      preservedEdited.push(shot.shotNumber || idx + 1);
      return shot;
    }
    const beat = generated[idx];
    if (!beat) return shot;
    return {
      ...shot,
      promptOverride: undefined,
      visual: beat.visual,
      shotSize: beat.shotSize,
      cameraMove: beat.cameraMove,
      sound: beat.sound,
    };
  });
  const label = options.tone === "funnier" ? "趣味反差版" : options.tone === "twist" ? "悬念反转版" : "温暖治愈版";
  const preservedNote = preservedEdited.length ? `（已保留你手动修改的第 ${preservedEdited.join("、")} 段）` : "";
  return { shots: nextShots, summary: `已切换为「${label}」起承转合方案，共 ${nextShots.length} 段${preservedNote}。` };
}

/** 保留完整原句和结局。用户只写了一句简短想法时，自动构思有误会、转折与落点的起承转合，不再重复同一动作。 */
export function buildLocalDurationDraft(source: string, targetSeconds: number, tone: StoryVariationTone = "warm"): StoryShot[] {
  const idea = parseStoryIdea(source).text;
  const total = Math.max(5, Math.min(60, Math.round(targetSeconds)));
  const minCount = Math.ceil(total / 10);
  const beats = storyBeats(idea, minCount);
  const desiredCount = beats.length <= 1
    ? Math.max(minCount, Math.min(6, Math.max(1, Math.floor(total / 5))))
    : Math.min(Math.floor(total / 5), Math.max(minCount, beats.length));

  // 单句简短创意需要多段时，用完整的起承转合替代单调重复（如“等待/张望/抬头/低头”）。
  if (beats.length <= 1 && desiredCount >= 2) {
    const arcBeats = expandShortIdeaBeats(idea, desiredCount, tone);
    const durations = draftDurations(arcBeats.map(b => b.visual), total);
    return arcBeats.map((beat, i) => {
      const shot = newShot(beat.visual);
      shot.shotNumber = i + 1;
      shot.durationSeconds = durations[i]!;
      shot.shotSize = beat.shotSize;
      shot.cameraMove = beat.cameraMove;
      shot.sound = beat.sound;
      if (beat.dialogue) shot.dialogue = beat.dialogue;
      shot.continuityNote = i === 0
        ? "开头两秒让主角清晰入画并建立期待"
        : i === arcBeats.length - 1
          ? `延续前文主角外观与环境光线，呈现完整情绪落点并停一拍收尾`
          : `延续开场「${idea.slice(0, 40)}」的主角外观与环境，承接上段情绪变化`;
      return shot;
    });
  }

  const count = desiredCount;
  const actions = Array.from({ length: count }, (_, i) => {
    const start = Math.floor(i * beats.length / count);
    const end = Math.max(start + 1, Math.floor((i + 1) * beats.length / count));
    return beats.slice(start, end).join(" ").replace(/[，,；;]$/, "").trim() || idea;
  });
  const durations = draftDurations(actions, total);
  const details = [
    "画面靠近，展现动作引发的第一个具体变化与情绪反应。",
    "顺着主角的视线与动作方向，带出周围景物的呼应变化。",
    "情节出现一点小波折，主角神情微变，紧接着做出新的应对。",
    "动作收束到关键细节上，给下一拍的情绪落点做好铺垫。",
  ];
  return actions.map((action, i) => {
    const beat = Math.floor(i * beats.length / count);
    const first = Math.ceil(beat * count / Math.max(beats.length, 1));
    const continuing = i > first && beats.length < count;
    const continues = Math.floor((i + 1) * beats.length / count) === beat;
    const ending = i === count - 1;
    const detail = details[(i - first - 1) % details.length];
    const end = "动作落定，主角神情有了明确变化，停一拍看清眼前的画面。";
    const shot = newShot(!continuing ? action : continues && detail ? detail : end);
    shot.shotNumber = i + 1;
    shot.durationSeconds = durations[i]!;
    shot.shotSize = i === 0 ? "中景" : ending ? "近景" : i % 2 === 1 ? "特写" : "全景";
    shot.cameraMove = continuing || i % 2 === 1 ? "固定机位" : "平稳缓推";
    const direction = continuing
      ? "承接上一段的动作「" + action + "」，推进新的细节变化，不要重演开头"
      : i > 0 ? "上段已发生「" + actions[i - 1]!.slice(-80) + "」，只表现新的变化" : "开头两秒直接呈现主体与动作";
    const focus = continues ? "只表现这个动作的" + (continuing ? "中间转折" : "起始状态") + "，暂不揭示结果"
      : ending ? "按原文呈现结果，让观众看清最后的画面，停一拍收尾" : "保留动作的落点，给下一段留出衔接";
    const identity = i > 0 && action !== actions[0] ? "延续开场「" + actions[0]!.slice(0, 60) + "」中的主体外观与道具" : "";
    shot.continuityNote = [direction, focus, identity].filter(Boolean).join("。");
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
  // 智能时长根据故事丰富度自动推荐（一句话创意默认 20 秒起承转合，不强行拉长也不缩成单镜）。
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
    autoExpand: opts.autoExpand === true && plainIdea && parsed.shots.length <= 2,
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
