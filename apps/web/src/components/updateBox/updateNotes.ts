import { markMessages } from "@toonflow/i18n";

type ReleaseSection = {
  title?: string;
  text?: string;
  images?: { src: string; alt: string }[];
  items?: string[];
};

type ReleaseCategory = { title: string; sections: ReleaseSection[] };

export const releaseIntro = markMessages("织梦工坊（DreamLoom）现在支持应用内远端自动更新，并全面精简了创作界面与视频提示词消耗，帮助你用更少的模型额度做出更自然、连贯的原创短片。");

export const releaseCategories = markMessages<ReleaseCategory[]>([
  {
    title: "核心更新",
    sections: [
      {
        title: "支持应用内远端自动更新",
        text: "后续版本发布后，客户端会在后台自动检查并下载更新包（支持小体积增量补丁），无需每次手动重新下载安装程序。",
        items: [
          "可在「设置 → 关于」随时查看当前版本、手动检查更新或开启/关闭自动下载。",
          "更新前完整校验文件签名与摘要，启动异常自动回滚；你的作品、设置与 API Key 均保留在本地数据目录中不受影响。",
        ],
      },
      {
        title: "更纯粹的「故事 → 拍摄 → 成片」创作体验",
        text: "重新收拢了首页与创作工作区，隐藏低频复杂参数，把注意力留给故事本身。",
        items: [
          "根据输入故事自动推荐画风、画幅与镜头段数，短创意优先从 5 秒单段起拍，降低试错成本。",
          "支持不绑定 Key 免费起稿、本地预演、导入自有视频剪辑合成与封面挑选，确认满意后再调用云端模型。",
          "10 秒以内的单段短片默认不额外叠加片头大字和配乐，保留干净自然的开场画面。",
        ],
      },
      {
        title: "更省 Token、更连贯的镜头编排",
        text: "优化了本地分段、角色服装跨镜联动与提示词精简策略，在保持同等画面描述的前提下显著减少无效文本消耗。",
        items: [
          "精简重复提示词与无效模板转折，同规格视频提示词平均 Token 消耗下降约 37%–40%。",
          "修改开场人物特征后，后续相关镜头提示词自动同步更新，空镜不再误加人物。",
          "「换结尾」与局部修改只作用于目标段落并保护手写内容，支持重新打开项目后恢复上一版草稿。",
        ],
      },
    ],
  },
]);
