import {
  adoptedVideoVersion,
  voiceLines,
  type StoryAsset,
  type StoryShot,
} from "./localStory";
import { assetPattern, getShotReferences } from "./storyProduction";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/nodeAi";

export type ContinuitySeverity = "warning" | "tip";

export type ContinuityIssue = {
  id: string;
  severity: ContinuitySeverity;
  kind: "missing_ref_image" | "variant_switch" | "unbound_mention" | "missing_seam_frame" | "missing_voice";
  shotId: string;
  shotNumber: number;
  nextShotId?: string;
  nextShotNumber?: number;
  assetIds?: string[];
  message: string;
  actionLabel?: string;
};

export type SeamPair = {
  index: number;
  fromShot: StoryShot;
  fromNumber: number;
  toShot: StoryShot;
  toNumber: number;
  sharedAssets: StoryAsset[];
  variantSwitchNote?: string;
  fromVideoPath?: string;
  toVideoPath?: string;
  fromFallbackImage?: string;
  toFallbackImage?: string;
  seamLinked: boolean;
  issues: ContinuityIssue[];
};

export type StoryContinuityReport = {
  seams: SeamPair[];
  issues: ContinuityIssue[];
  linkedSeamCount: number;
  missingVoiceSpeakers: string[];
};

export type ShotLink = { fromId: string; adoptedVersionId?: string };

/** 已采纳的试拍可以直接续拍。不会自动把用户导入的视频或裁掉的结尾发给模型。 */
export function adoptedLinkSource(shot: StoryShot) {
  const version = adoptedVideoVersion(shot);
  return version?.source === "generated" && !shot.pendingTaskId && !shot.trimEndSeconds ? version : undefined;
}

/** 只连接能确认在同一场景中延续动作的相邻片段。 */
export function planShotLinks(
  shots: readonly StoryShot[],
  assets: readonly StoryAsset[],
  model: NodeMediaModel | undefined,
  targets: readonly string[],
) {
  const links = new Map<string, ShotLink>();
  if (!model?.mode?.includes("endFrameOptional") || !targets.length) return links;
  const selected = new Set(targets);
  for (let i = 1; i < shots.length; i++) {
    const prev = shots[i - 1]!;
    const next = shots[i]!;
    if (!selected.has(next.id) || next.versions?.length) continue;
    const adopted = selected.has(prev.id) ? undefined : adoptedLinkSource(prev);
    if (!adopted && (!selected.has(prev.id) || prev.versions?.length)) continue;
    if (next.startFrame || next.endFrame || next.promptOverride || prev.scene !== next.scene) continue;
    if (/转场|切至|切换到|另一边|与此同时|回忆中|梦醒|次日|翌日|第二天|多年后|小时后|换装|时间跳跃/.test(next.visual)) continue;
    const before = getShotReferences(prev, assets);
    const after = getShotReferences(next, assets);
    if (after.some(ref => ref.image)) continue;
    const identity = (refs: typeof before) => refs.filter(ref => ref.kind === "character" || ref.kind === "scene")
      .map(ref => ref.assetId).sort().join(",");
    if (identity(before) !== identity(after)) continue;

    const sameCast = before.some(ref => ref.kind === "character");
    // 未指定场景的分镜表也会自动写入“场1”，不能据此让同一主角跨地点连拍。
    const sameScene = (!!next.scene.trim() && !/^场\s*1$/.test(next.scene.trim())) || before.some(ref => ref.kind === "scene");
    const continues = /^(?:承接上一段|接上段动作|从上段最后的位置|延续上一镜|接上一镜)/.test(next.continuityNote ?? "");
    if ((sameCast && sameScene) || continues || (next.visual === prev.visual && !!next.visual.trim())) {
      links.set(next.id, { fromId: prev.id, adoptedVersionId: adopted?.id });
    }
  }
  return links;
}

/** 扫描全片相邻镜头的角色/服装/道具/首尾帧衔接与多角色音色连续性。 */
export function analyzeStoryContinuity(
  shots: readonly StoryShot[],
  assets: readonly StoryAsset[],
): StoryContinuityReport {
  const byId = new Map(assets.map(a => [a.id, a]));
  const assetNames = assets.map(a => a.name).filter(Boolean);
  const barePattern = assetPattern(assetNames, false);
  const byName = new Map(assets.map(a => [a.name, a]));

  const issues: ContinuityIssue[] = [];
  const seams: SeamPair[] = [];
  let linkedSeamCount = 0;

  // 1. 单镜检查：正文提到已有素材名却未加 @ 绑定
  const shotUnboundMap = new Map<string, StoryAsset[]>();
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i]!;
    const num = shot.shotNumber || i + 1;
    const boundIds = new Set(getShotReferences(shot, assets).map(r => r.assetId).filter(Boolean));
    const unboundAssets: StoryAsset[] = [];
    const seen = new Set<string>();
    for (const match of shot.visual.matchAll(barePattern)) {
      const found = byName.get(match[1]!);
      if (found && !boundIds.has(found.id) && !seen.has(found.id)) {
        seen.add(found.id);
        unboundAssets.push(found);
      }
    }
    if (unboundAssets.length) {
      shotUnboundMap.set(shot.id, unboundAssets);
      issues.push({
        id: `unbound-${shot.id}`,
        severity: "warning",
        kind: "unbound_mention",
        shotId: shot.id,
        shotNumber: num,
        assetIds: unboundAssets.map(a => a.id),
        message: `第 ${num} 镜提到了「${unboundAssets.map(a => a.name).join("、")}」但尚未绑定参考图，跨镜容易走样。`,
        actionLabel: "一键补绑素材",
      });
    }
  }

  // 2. 相邻镜头接缝检查
  for (let i = 0; i < shots.length - 1; i++) {
    const fromShot = shots[i]!;
    const toShot = shots[i + 1]!;
    const fromNumber = fromShot.shotNumber || i + 1;
    const toNumber = toShot.shotNumber || i + 2;

    const fromRefs = getShotReferences(fromShot, assets);
    const toRefs = getShotReferences(toShot, assets);
    const fromAssetIds = new Set(fromRefs.map(r => r.assetId).filter((id): id is string => !!id));
    const toAssetIds = new Set(toRefs.map(r => r.assetId).filter((id): id is string => !!id));

    const sharedAssets = [...fromAssetIds]
      .filter(id => toAssetIds.has(id))
      .map(id => byId.get(id)!)
      .filter(Boolean);

    const pairIssues: ContinuityIssue[] = [];

    // 2a. 共同出场角色/道具缺少参考图
    const sharedMissingImg = sharedAssets.filter(a => !a.image);
    if (sharedMissingImg.length) {
      const issue: ContinuityIssue = {
        id: `shared-missing-${fromShot.id}-${toShot.id}`,
        severity: "warning",
        kind: "missing_ref_image",
        shotId: toShot.id,
        shotNumber: toNumber,
        nextShotId: toShot.id,
        nextShotNumber: toNumber,
        assetIds: sharedMissingImg.map(a => a.id),
        message: `第 ${fromNumber} → ${toNumber} 镜连续出现「${sharedMissingImg.map(a => a.name).join("、")}」，尚无参考图，易发生换脸或道具跳变。`,
      };
      pairIssues.push(issue);
      issues.push(issue);
    }

    // 2b. 母角色与换装/Q版变体在相邻镜切换
    let variantSwitchNote: string | undefined;
    for (const fId of fromAssetIds) {
      const fa = byId.get(fId);
      if (!fa || fa.kind !== "character") continue;
      for (const tId of toAssetIds) {
        if (tId === fId) continue;
        const ta = byId.get(tId);
        if (!ta || ta.kind !== "character") continue;
        const sameFamily =
          ta.parentAssetId === fa.id ||
          fa.parentAssetId === ta.id ||
          (fa.parentAssetId && fa.parentAssetId === ta.parentAssetId);
        if (sameFamily) {
          variantSwitchNote = `造型从「${fa.name}」切换为「${ta.name}」`;
          const issue: ContinuityIssue = {
            id: `variant-${fromShot.id}-${toShot.id}`,
            severity: "tip",
            kind: "variant_switch",
            shotId: toShot.id,
            shotNumber: toNumber,
            message: `第 ${fromNumber} → ${toNumber} 镜角色造型变化（${variantSwitchNote}），请确认换装或 Q 版过渡是否符合剧情。`,
          };
          pairIssues.push(issue);
          issues.push(issue);
          break;
        }
      }
      if (variantSwitchNote) break;
    }

    // 2c. 成片与首尾帧接镜状态
    const fromVideo = adoptedVideoVersion(fromShot);
    const toVideo = adoptedVideoVersion(toShot);
    const seamLinked = !!toShot.startFrame || (!!fromVideo && toVideo?.seamFromVersionId === fromVideo.id);
    if (seamLinked) linkedSeamCount++;

    if (fromVideo && !seamLinked) {
      const issue: ContinuityIssue = {
        id: `seam-${fromShot.id}-${toShot.id}`,
        severity: toVideo ? "tip" : "warning",
        kind: "missing_seam_frame",
        shotId: fromShot.id,
        shotNumber: fromNumber,
        nextShotId: toShot.id,
        nextShotNumber: toNumber,
        message: toVideo
          ? `第 ${fromNumber} 与第 ${toNumber} 镜均已出片，可并排核对尾帧与首帧是否跳轴或换装。`
          : `第 ${fromNumber} 镜已有成片，可一键提取其最后一帧作为第 ${toNumber} 镜首帧，动作更丝滑。`,
        actionLabel: "尾帧接下镜首帧",
      };
      pairIssues.push(issue);
      issues.push(issue);
    }

    const fromFallbackImage = fromShot.endFrame || fromShot.image || fromRefs.find(r => r.image)?.image;
    const toFallbackImage = toShot.startFrame || toShot.image || toRefs.find(r => r.image)?.image;

    seams.push({
      index: i,
      fromShot,
      fromNumber,
      toShot,
      toNumber,
      sharedAssets,
      variantSwitchNote,
      fromVideoPath: fromVideo?.path,
      toVideoPath: toVideo?.path,
      fromFallbackImage,
      toFallbackImage,
      seamLinked,
      issues: pairIssues,
    });
  }

  // 3. 多角色台词音色一致性检查
  const speakerSet = new Set<string>();
  for (const shot of shots) {
    for (const line of voiceLines(shot)) {
      if (line.speaker && !/^(旁白|画外音|字幕)$/.test(line.speaker)) {
        speakerSet.add(line.speaker);
      }
    }
  }
  const missingVoiceSpeakers: string[] = [];
  if (speakerSet.size >= 2) {
    for (const speaker of speakerSet) {
      const charAsset = assets.find(a => a.kind === "character" && a.name === speaker);
      if (!charAsset?.voiceId && !charAsset?.voiceHint) {
        missingVoiceSpeakers.push(speaker);
      }
    }
    if (missingVoiceSpeakers.length) {
      issues.push({
        id: "missing-multi-voice",
        severity: "tip",
        kind: "missing_voice",
        shotId: shots[0]?.id ?? "",
        shotNumber: shots[0]?.shotNumber || 1,
        message: `全片有 ${speakerSet.size} 位角色台词，其中「${missingVoiceSpeakers.join("、")}」尚未在素材库设置专属音色，配音时可能串音。`,
      });
    }
  }

  return { seams, issues, linkedSeamCount, missingVoiceSpeakers };
}

/** 一键把正文里提到的已知素材补绑到 assetIds，并尽量规范为 @资产名。 */
export function autoBindMentionedAssets(shot: StoryShot, assets: readonly StoryAsset[]): StoryShot {
  const names = assets.map(a => a.name).filter(Boolean);
  if (!names.length) return shot;
  const byName = new Map(assets.map(a => [a.name, a]));
  const nextIds = new Set(shot.assetIds ?? []);
  const nextVisual = shot.visual.replace(assetPattern(names, false), (full, name: string) => {
    const asset = byName.get(name);
    if (asset) nextIds.add(asset.id);
    return full.startsWith("@") ? full : `@${name}`;
  });
  return {
    ...shot,
    visual: nextVisual,
    assetIds: nextIds.size ? [...nextIds] : shot.assetIds,
  };
}
