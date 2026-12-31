import { computed, onMounted, onScopeDispose, ref, shallowRef } from "vue";
import saveFile from "@/lib/saveFile";
import useWorkspaceFiles, { type TextSnapshot } from "@/lib/workspaceFiles";
import {
  defaultProductionConfig,
  isValidWorkspaceImagePath,
  normalizeLastExport,
  normalizeProjectCover,
  normalizeProductionConfig,
  normalizeQueuedShots,
  normalizeStoryAssets,
  normalizeStoryRevisions,
  readShots,
  shotOrder,
  storyCanvas,
  storyFile,
  storyMarkdown,
  storyNotes,
  type QueuedShotIntent,
  type StoryAsset,
  type StoryDraftRevision,
  type StoryInfo,
  type StoryLastExport,
  type StoryProductionConfig,
  type StoryShot,
  type StoryViewMode,
} from "./localStory";
import type { StoryboardTable } from "./dramaEngine";

export type SaveStoryNode = (directory: string, canvasPath: string, nodeId: string, handleId: string, text: string, expectedText: string) => Promise<void>;

export function useStoryDraft(directory: string, saveNode?: SaveStoryNode) {
  const files = useWorkspaceFiles(directory);
  const source = ref("");
  const episodeNumber = ref(1);
  const viewMode = ref<StoryViewMode>("simple");
  const storySummary = ref("");
  const targetSeconds = ref<number | undefined>();
  const autoExpand = ref(false);
  const lastExport = ref<StoryLastExport | undefined>();
  const projectCoverPath = ref<string>();
  const persistedQueueItems = ref<QueuedShotIntent[]>([]);
  const storyRevisions = ref<StoryDraftRevision[]>([]);
  const shots = shallowRef<StoryShot[]>([]);
  const assets = shallowRef<StoryAsset[]>([]);
  const production = ref<StoryProductionConfig>(defaultProductionConfig());
  const selected = ref("");
  const activeIndex = computed(() => Math.max(0, shots.value.findIndex(item => item.id === selected.value)));
  const current = computed(() => shots.value[activeIndex.value]);
  const loadError = ref("");
  const saveError = ref("");
  const dirty = ref(false);
  let meta: TextSnapshot;
  let board: TextSnapshot;
  let textPath: string;
  let nodeId: string;
  let savedRows: string;
  let notes: string[];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> | undefined;
  let cancelled = false;
  let version = 0;

  async function load() {
    loadError.value = "";
    try {
      meta = await files.readTextSnapshot(storyFile);
      const info: StoryInfo = JSON.parse(meta.text);
      if (typeof info.source !== "string" || !Array.isArray(info.order) || typeof info.nodeId !== "string" || !/^[a-z0-9-]+$/i.test(info.nodeId)
        || info.order.some(item => !item || typeof item.id !== "string" || !item.id || typeof item.visual !== "string"
          || (item.image != null && !isValidWorkspaceImagePath(item.image)))
        || new Set(info.order.map(item => item.id)).size !== info.order.length) throw new Error("分镜项目资料不完整");
      source.value = info.source;
      episodeNumber.value = typeof info.episodeNumber === "number" && info.episodeNumber >= 1 ? Math.round(info.episodeNumber) : 1;
      viewMode.value = info.viewMode === "storyboard" ? "storyboard" : "simple";
      storySummary.value = typeof info.summary === "string" ? info.summary : "";
      targetSeconds.value = typeof info.targetSeconds === "number" && info.targetSeconds > 0 ? info.targetSeconds : undefined;
      autoExpand.value = info.autoExpand === true;
      lastExport.value = normalizeLastExport(info.lastExport);
      const oldCover = lastExport.value?.coverPath;
      projectCoverPath.value = normalizeProjectCover(info.projectCoverPath)
        ?? (oldCover && /_smart_\d+_cover\.png$/i.test(oldCover) ? oldCover : undefined);
      nodeId = info.nodeId;
      textPath = `assets/${nodeId}/content.md`;
      board = await files.readTextSnapshot(textPath);
      const tables: StoryboardTable[] = [];
      const rows = readShots(board.text, info.order, tables);
      if (!rows.length) throw new Error("没有找到可编辑的分镜表。请到专业画布检查第 1 集的分镜表。");
      const validRowIds = new Set(rows.filter(r => !r.pendingTaskId).map(r => r.id));
      persistedQueueItems.value = normalizeQueuedShots(info.queuedShots, info.queuedShotIds, validRowIds);
      storyRevisions.value = normalizeStoryRevisions(info.storyRevisions);
      notes = storyNotes(board.text, tables);
      savedRows = storyMarkdown(rows, notes);
      assets.value = normalizeStoryAssets(info.assets);
      production.value = normalizeProductionConfig(info.production);
      selected.value = rows.find(item => item.id === info.selected)?.id ?? rows[0]!.id;
      shots.value = rows;
    } catch (error) { loadError.value = error instanceof Error ? error.message : "无法读取草稿"; }
  }

  async function downloadDraft(title: string) {
    const text = storyMarkdown(shots.value, notes);
    return saveFile(new Blob([text], { type: "text/markdown;charset=utf-8" }), `${title} · 分镜表.md`);
  }

  // 保存期间的后续输入留给下一轮。画布已打开时通过节点写入，让文本编辑器同步更新。
  async function drain() {
    while (dirty.value && !cancelled) {
      const revision = version;
      const rows = shots.value;
      const text = storyMarkdown(rows, notes);
      const next = JSON.stringify({
        source: source.value,
        nodeId,
        selected: selected.value,
        episodeNumber: episodeNumber.value,
        viewMode: viewMode.value,
        summary: storySummary.value || undefined,
        targetSeconds: targetSeconds.value,
        autoExpand: autoExpand.value || undefined,
        lastExport: lastExport.value,
        projectCoverPath: projectCoverPath.value,
        queuedShots: persistedQueueItems.value.length ? persistedQueueItems.value : undefined,
        storyRevisions: storyRevisions.value.length ? storyRevisions.value : undefined,
        order: shotOrder(rows),
        assets: assets.value,
        production: production.value,
      } satisfies StoryInfo, null, 2) + "\n";
      if (text !== savedRows) {
        if (saveNode) await saveNode(directory, storyCanvas, nodeId, "text", text, board.text);
        else board.revision = await files.writeTextSnapshot(textPath, text, board);
        board.text = text;
        savedRows = text;
      }
      if (next !== meta.text) {
        meta.revision = await files.writeTextSnapshot(storyFile, next, meta);
        meta.text = next;
      }
      dirty.value = revision !== version;
      saveError.value = "";
    }
  }

  async function flushSave() {
    clearTimeout(timer);
    if (!pending && dirty.value) {
      pending = drain().catch(error => {
        saveError.value = error instanceof Error ? error.message : "草稿保存失败";
        throw error;
      }).finally(() => { pending = undefined; });
    }
    await pending;
  }

  function saveSoon() {
    dirty.value = true;
    version++;
    clearTimeout(timer);
    timer = setTimeout(() => void flushSave().catch(() => {}), 250);
  }

  function cancelSave() {
    clearTimeout(timer);
    cancelled = true;
    dirty.value = false;
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    if (!dirty.value) return;
    event.preventDefault();
    event.returnValue = true;
    void flushSave().catch(() => {});
  }
  onMounted(() => {
    window.addEventListener("beforeunload", beforeUnload);
    void load();
  });
  onScopeDispose(() => {
    window.removeEventListener("beforeunload", beforeUnload);
    void flushSave().catch(() => {});
  });

  // 不修改已有镜头对象，历史记录只保留引用。一次连续输入算一次撤销。
  type Edit = { rows: StoryShot[]; selected: string };
  const undoStack = shallowRef<Edit[]>([]);
  const redoStack = shallowRef<Edit[]>([]);
  let editing = "";
  function finishEdit() { editing = ""; }
  function snapshot() { return { rows: shots.value, selected: selected.value }; }
  function select(id: string) {
    if (selected.value === id) return;
    finishEdit();
    selected.value = id;
    saveSoon();
  }
  function replace(rows: StoryShot[], id: string, field = "") {
    if (!field || field !== editing) undoStack.value = [...undoStack.value.slice(-39), snapshot()];
    editing = field;
    redoStack.value = [];
    // 普通改字沿用来稿编号。用户调整镜头顺序或数量时才重新排号。
    const reindex = rows.length !== shots.value.length || rows.some((row, index) => row.id !== shots.value[index]?.id);
    shots.value = reindex ? rows.map((row, index) => ({ ...row, shotNumber: index + 1 })) : rows;
    selected.value = id;
    saveSoon();
  }
  function update(patch: Partial<StoryShot>, field = "") {
    const item = current.value;
    if (!item) return;
    replace(shots.value.map(row => row === item ? { ...row, ...patch } : row), item.id, field);
  }
  function updateShot(shotId: string, patch: Partial<StoryShot>, field = "") {
    const target = shots.value.find(row => row.id === shotId);
    if (!target) return;
    replace(shots.value.map(row => row.id === shotId ? { ...row, ...patch } : row), shotId, field ? `${shotId}:${field}` : "");
  }
  // 生成任务状态、版本落盘等后台更新直接落盘，不污染文字撤销栈。
  function patchShotSystem(shotId: string, updater: (shot: StoryShot) => StoryShot) {
    const before = shots.value.find(row => row.id === shotId);
    if (!before) return;
    const after = updater(before);
    // 只向同一镜的历史快照同步后台发生变化的字段，避免撤销文字时回滚刚写入的版本或任务号。
    const keys = Object.keys({ ...before, ...after }) as (keyof StoryShot)[];
    const changed = keys.filter(key => before[key] !== after[key]);
    if (!changed.length) return;
    const patch = Object.fromEntries(changed.map(key => [key, after[key]]));
    // 旧版本的裁切可能只存在于撤销历史，换片后不能再套用到新素材。
    if (after.adoptedVersionId && before.adoptedVersionId !== after.adoptedVersionId) {
      patch.trimStartSeconds = after.trimStartSeconds;
      patch.trimEndSeconds = after.trimEndSeconds;
    }
    for (const stack of [undoStack, redoStack]) {
      for (const edit of stack.value) {
        edit.rows = edit.rows.map(row => row.id === shotId ? { ...row, ...patch } : row);
      }
    }
    shots.value = shots.value.map(row => row.id === shotId ? after : row);
    saveSoon();
  }
  function setAssets(next: StoryAsset[]) {
    assets.value = next;
    saveSoon();
  }
  function setViewMode(mode: StoryViewMode) {
    if (viewMode.value === mode) return;
    viewMode.value = mode;
    saveSoon();
  }
  function setStoryMeta(patch: { summary?: string; targetSeconds?: number; autoExpand?: boolean; lastExport?: StoryLastExport }) {
    if ("summary" in patch) storySummary.value = patch.summary ?? "";
    if ("targetSeconds" in patch) targetSeconds.value = patch.targetSeconds;
    if ("autoExpand" in patch) autoExpand.value = !!patch.autoExpand;
    if ("lastExport" in patch) lastExport.value = normalizeLastExport(patch.lastExport);
    saveSoon();
  }
  async function saveProjectCover(path: string) {
    const cover = normalizeProjectCover(path);
    if (!cover) throw new Error("封面路径无效，请重新选择画面");
    const previous = projectCoverPath.value;
    projectCoverPath.value = cover;
    saveSoon();
    try {
      await flushSave();
    } catch (error) {
      if (projectCoverPath.value === cover) projectCoverPath.value = previous;
      throw error;
    }
  }
  function setPersistedQueueItems(items: readonly QueuedShotIntent[]) {
    const valid = new Set(shots.value.map(s => s.id));
    const seen = new Set<string>();
    const next: QueuedShotIntent[] = [];
    for (const item of items) {
      if (!valid.has(item.shotId) || seen.has(item.shotId)) continue;
      seen.add(item.shotId);
      next.push({
        shotId: item.shotId,
        quality: item.quality === "high" ? "high" : "standard",
        forceIncludeAdopted: item.forceIncludeAdopted === true,
        modelKey: item.modelKey || undefined,
      });
    }
    if (JSON.stringify(next) === JSON.stringify(persistedQueueItems.value)) return;
    persistedQueueItems.value = next;
    saveSoon();
  }
  /** 批量创意调整前持久化一份草稿快照，关闭重开项目也能在极简模式一键恢复。 */
  function saveStoryRevision(label: string) {
    if (!shots.value.length) return;
    const rev: StoryDraftRevision = {
      id: crypto.randomUUID(),
      label,
      savedAt: new Date().toISOString(),
      summary: storySummary.value || undefined,
      targetSeconds: targetSeconds.value,
      shots: shots.value.map(s => ({
        id: s.id,
        visual: s.visual,
        dialogue: s.dialogue,
        durationSeconds: s.durationSeconds,
        shotSize: s.shotSize,
        cameraMove: s.cameraMove,
        sound: s.sound,
        userEdited: s.userEdited ? true : undefined,
      })),
    };
    storyRevisions.value = [...storyRevisions.value.slice(-5), rev];
    saveSoon();
  }
  function restoreStoryRevision(revisionId: string): boolean {
    const rev = storyRevisions.value.find(item => item.id === revisionId);
    if (!rev) return false;
    if (shots.value.some(shot => shot.pendingTaskId && !rev.shots.some(s => s.id === shot.id))) return false;
    const currentById = new Map(shots.value.map(s => [s.id, s]));
    const restored: StoryShot[] = rev.shots.map((snap, idx) => {
      const existing = currentById.get(snap.id);
      if (existing) {
        return {
          ...existing,
          shotNumber: idx + 1,
          visual: snap.visual,
          dialogue: snap.dialogue,
          durationSeconds: snap.durationSeconds,
          shotSize: snap.shotSize,
          cameraMove: snap.cameraMove,
          sound: snap.sound,
          userEdited: snap.userEdited,
          promptOverride: undefined,
        };
      }
      return {
        id: snap.id,
        shotNumber: idx + 1,
        visual: snap.visual,
        dialogue: snap.dialogue,
        durationSeconds: snap.durationSeconds,
        shotSize: snap.shotSize,
        cameraMove: snap.cameraMove,
        sound: snap.sound,
        scene: "",
        segment: "",
        userEdited: snap.userEdited,
      };
    });
    storySummary.value = rev.summary ?? "";
    targetSeconds.value = rev.targetSeconds;
    replace(restored, restored[0]?.id ?? selected.value);
    storyRevisions.value = storyRevisions.value.filter(item => item.id !== revisionId);
    saveSoon();
    return true;
  }
  function patchProduction(patch: Partial<StoryProductionConfig>) {
    production.value = normalizeProductionConfig({ ...production.value, ...patch });
    saveSoon();
  }
  function undo(redo = false) {
    const from = redo ? redoStack : undoStack;
    const to = redo ? undoStack : redoStack;
    const last = from.value.at(-1);
    if (!last || shots.value.some(shot => shot.pendingTaskId && !last.rows.some(row => row.id === shot.id))) return;
    finishEdit();
    to.value = [...to.value, snapshot()];
    from.value = from.value.slice(0, -1);
    shots.value = last.rows;
    selected.value = last.selected;
    saveSoon();
  }
  return {
    files, source, episodeNumber, viewMode, storySummary, targetSeconds, autoExpand, lastExport, projectCoverPath, saveProjectCover,
    persistedQueueItems, setPersistedQueueItems, storyRevisions, saveStoryRevision, restoreStoryRevision,
    shots, assets, production, selected, current, activeIndex, dirty, loadError, saveError,
    load, downloadDraft, flushSave, cancelSave, finishEdit, select, replace, update, updateShot, patchShotSystem,
    setAssets, setViewMode, setStoryMeta, patchProduction, undo, undoStack, redoStack,
  };
}
