<template>
  <span ref="element" class="projectCover" aria-hidden="true">
    <template v-if="coverUrl && !failed">
      <img v-if="isPoster" class="backdrop" :src="coverUrl" alt="" draggable="false" decoding="async" />
      <img :class="{ poster: isPoster }" :src="coverUrl" alt="" draggable="false" decoding="async" @error="failed = true" />
    </template>
    <icon-folder v-else :size="36" />
  </span>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from "vue";
import { IconFolder } from "@tabler/icons-vue";
import { isThumbnailName } from "@toonflow/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { normalizeProjectCover } from "@/pages/workspace/localStory";

const props = defineProps<{ directory: string }>();
const element = ref<HTMLElement>();
const visible = ref(false);
const coverUrl = ref("");
const failed = ref(false);
const isPoster = ref(false);
let observer: IntersectionObserver | undefined;

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    visible.value = true;
    observer?.disconnect();
  }, { rootMargin: "200px" });
  if (element.value) observer.observe(element.value);
});
onBeforeUnmount(() => observer?.disconnect());
// 首页和项目页共用卡片，回到首页后只重新加载当前显示的那一份。
onDeactivated(() => {
  observer?.disconnect();
  visible.value = false;
});
onActivated(() => { if (element.value) observer?.observe(element.value); });

watch([visible, () => props.directory], async ([visible, directory], _previous, onCleanup) => {
  coverUrl.value = "";
  failed.value = false;
  isPoster.value = false;
  if (!visible || !directory) return;
  const controller = new AbortController();
  let release = () => {};
  onCleanup(() => { controller.abort(); release(); });
  const files = useWorkspaceFiles(directory);
  const directories = ["assets"];
  try {
    const root = await files.list("", controller.signal);
    const loadCoverPath = async (path: string) => {
      const preview = files.acquireUrl(path);
      release = preview.release;
      const url = await preview.url;
      if (!controller.signal.aborted) {
        isPoster.value = path.startsWith("exports/");
        coverUrl.value = url;
      }
    };

    // 1. 织梦作品优先展示最近导出保存的真实封面图
    if (root.entries.some(entry => entry.type === "file" && entry.name === "dreamStory.json")) {
      try {
        const raw = await files.readText("dreamStory.json", 512 * 1024);
        const parsed = JSON.parse(raw) as { projectCoverPath?: string; lastExport?: { coverPath?: string } };
        const coverPath = normalizeProjectCover(parsed?.projectCoverPath) ?? normalizeProjectCover(parsed?.lastExport?.coverPath);
        if (coverPath) {
          await loadCoverPath(coverPath);
          return;
        }
      } catch {
        // 忽略读取异常，回退扫描 exports 与 assets
      }
    }

    // 2. 兼容旧作品：优先在 exports/ 目录找最新生成的 *_cover.png
    if (root.entries.some(entry => entry.type === "directory" && entry.path === "exports")) {
      const { entries: exportEntries } = await files.list("exports", controller.signal).catch(() => ({ entries: [] }));
      if (controller.signal.aborted) return;
      const latestCover = exportEntries
        .filter(entry => entry.type === "file" && /_cover\.(png|jpe?g|webp)$/i.test(entry.name) && !entry.name.startsWith("."))
        .sort((a, b) => b.name.localeCompare(a.name))[0];
      if (latestCover) {
        await loadCoverPath(latestCover.path);
        return;
      }
    }

    if (!root.entries.some(entry => entry.type === "directory" && entry.path === directories[0])) return;
    // 3. 回退按目录层级和文件名查找首张参考/定妆图
    for (let index = 0; index < directories.length && !controller.signal.aborted; index++) {
      const { entries } = await files.list(directories[index]!, controller.signal).catch(() => ({ entries: [] }));
      if (controller.signal.aborted) return;
      const image = entries.find(entry => entry.type === "file" && /\.(avif|apng|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(entry.name) && !isThumbnailName(entry.name));
      if (image) {
        await loadCoverPath(image.path);
        return;
      }
      directories.push(...entries.filter(entry => entry.type === "directory").map(entry => entry.path));
    }
  } catch {
    // 封面读取失败不影响打开项目，继续显示文件夹图标。
  }
});
</script>

<style lang="scss" scoped>
.projectCover {
  position: relative;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 100%;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  color: var(--el-text-color-secondary);

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
    &.backdrop { transform: scale(1.2); filter: blur(12px) brightness(0.5); }
    &.poster { object-fit: contain; }
  }
}
</style>
