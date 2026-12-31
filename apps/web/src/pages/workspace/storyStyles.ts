import type { StoryVisualBible } from "./localStory";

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

/** 明确指定的画风优先，其次看场景，最后才根据主角推断。 */
export function inferStoryStyleId(source: string): string {
  const avoidAnimation = /(?:不要|避免|不用|去掉|拒绝|非)\s*(?:3D|卡通|动画)/i.test(source);
  const text = source.replace(/(?:不要|避免|不用|去掉|拒绝|非)\s*(?:的)?(?:3D|2D|真人|写实|卡通|动画|国漫|复古|胶片)(?:风格|电影|动画|风)?/gi, "");
  if (/(国漫|二次元|手绘动画|2D\s*动画|厚涂)/i.test(text)) return "anime_2d";
  if (/(3D|三维动画|动画电影|卡通|绘本|毛绒动画)/i.test(text)) return "pixar_3d";
  if (/(复古|胶片|怀旧|老照片)/.test(text)) return "retro_film";
  if (/(暖调|暖色写实|温暖写实)/.test(text)) return "cinematic_warm";
  if (/(清冷|冷蓝|冷调|冷色系)/.test(text)) return "cinematic_cool";
  const coolScene = /(雨夜|悬疑|侦探|怀表|犯罪|霓虹|赛博|黑客|末日|太空|科幻|都市职场)/.test(text);
  if (avoidAnimation || /(真人|写实|实拍|纪录片|摄影)/.test(text)) return coolScene ? "cinematic_cool" : "cinematic_warm";
  if (/(动漫|仙侠|修仙|武侠|剑客|机甲|魔法|少年漫|奇幻大陆|御剑)/.test(text)) return "anime_2d";
  if (/(童话|玩具|萌宠)/.test(text)) return "pixar_3d";
  if (coolScene) return "cinematic_cool";
  if (/(90年代|80年代|老街|旧时光|童年记忆)/.test(text)) return "retro_film";
  if (/(小黄鸭|小鸭|鸭子|小猫|小狗|小狐狸|兔子|熊猫|小熊|绒毛|毛绒|机器人)/.test(text)) return "pixar_3d";
  return "cinematic_warm";
}

export function stylePromptForId(styleId: string): string {
  return STORY_STYLE_PRESETS.find(item => item.id === styleId)?.prompt || STORY_STYLE_PRESETS[0]!.prompt;
}
