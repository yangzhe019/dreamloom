export type QuickMediaProtocol = "openai-ark" | "openai" | "ark" | "dashscope";

export type QuickMediaModelDraft = {
  id: string;
  label: string;
  type: "video" | "image" | "audio";
};

export type QuickMediaProviderInput = {
  id?: string;
  label: string;
  baseUrl: string;
  protocol: QuickMediaProtocol;
  models: QuickMediaModelDraft[];
};

export type MediaProviderPreset = {
  key: "volcengineArk" | "aliyunDashScope";
  title: string;
  consoleUrl: string;
  hint: string;
  label: string;
  baseUrl: string;
  textSyncBaseUrl: string;
  protocol: QuickMediaProtocol;
  models: QuickMediaModelDraft[];
  fallbackTextModels: { id: string; label: string }[];
};

/** 官方模板只提供本地配置，实际可用模型由用户在服务商处开通。 */
export const mediaProviderPresets: readonly MediaProviderPreset[] = [
  {
    key: "volcengineArk",
    title: "火山引擎 · 方舟",
    consoleUrl: "https://console.volcengine.com/ark/",
    hint: "Seedance 视频 · Seedream 生图",
    label: "火山方舟官方",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    textSyncBaseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    protocol: "ark",
    models: [
      { type: "video", id: "doubao-seedance-2-6-flash-261215", label: "Seedance 2.6 Flash" },
      { type: "video", id: "doubao-seedance-2-6-261215", label: "Seedance 2.6" },
      { type: "image", id: "doubao-seedream-5-5-261028", label: "主角定妆 · Seedream 5.5" },
    ],
    fallbackTextModels: [
      { id: "doubao-seed-2-0-lite-260428", label: "Doubao Seed 2.0 Lite（编剧与看图）" },
    ],
  },
  {
    key: "aliyunDashScope",
    title: "阿里云 · 百炼",
    consoleUrl: "https://bailian.console.aliyun.com/",
    hint: "通义万相视频与生图 · 北京地域",
    label: "阿里云百炼官方",
    baseUrl: "https://dashscope.aliyuncs.com",
    textSyncBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    protocol: "dashscope",
    models: [
      { type: "video", id: "wan2.6-t2v", label: "通义万相 2.6 · 文生视频" },
      { type: "video", id: "wan2.6-i2v", label: "通义万相 2.6 · 图生视频" },
      { type: "image", id: "wanx2.1-t2i-turbo", label: "主角定妆 · 通义万相生图" },
    ],
    fallbackTextModels: [
      { id: "qwen-plus", label: "qwen-plus（中文编剧推荐）" },
      { id: "qwen3-vl-plus", label: "qwen3-vl-plus（视觉审片推荐）" },
    ],
  },
];

export function resolveTextSyncBaseUrl(baseUrl: string, protocol: QuickMediaProtocol): string {
  const clean = normalizeBaseUrl(baseUrl);
  if (protocol === "dashscope") {
    if (/\/compatible-mode\/v1$/i.test(clean)) return clean;
    return new URL(clean).origin + "/compatible-mode/v1";
  }
  return clean;
}

/** 从供应商名或域名生成合法的小驼峰供应商 ID（满足 ^[a-z][a-zA-Z0-9]*$ 且非系统保留名）。 */
export function buildQuickProviderId(label: string, baseUrl: string): string {
  const fromUrl = (() => {
    try {
      const host = new URL(baseUrl.trim()).hostname.toLowerCase();
      const tokens = host.split(/[^a-z0-9]+/).filter(Boolean).filter(t => !["www", "api", "com", "cn", "net", "org", "ai", "io"].includes(t));
      return tokens.map((t, i) => (i === 0 ? t : t[0]!.toUpperCase() + t.slice(1))).join("");
    } catch {
      return "";
    }
  })();
  const fromLabel = label
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t, i) => (i === 0 ? t.toLowerCase() : t[0]!.toUpperCase() + t.slice(1).toLowerCase()))
    .join("");
  let raw = (fromLabel || fromUrl || "customMedia").replace(/^[^a-zA-Z]+/, "");
  if (!raw) raw = "customMedia";
  raw = raw[0]!.toLowerCase() + raw.slice(1);
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(raw) || raw.toLowerCase() === "toonflow") {
    raw = `${raw}Media`;
  }
  return raw.slice(0, 64);
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function validateQuickConnection(input: { baseUrl: string; apiKey: string }) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (!/^https?:\/\/.+/i.test(baseUrl)) throw new Error("请填写正确的 API 地址");
  const target = new URL(baseUrl);
  if (target.username || target.password || target.search || target.hash) throw new Error("接口地址中不能包含账号、密钥或查询参数");
  const apiKey = input.apiKey.trim();
  if (!apiKey || /\s/.test(apiKey) || apiKey.length > 8192) throw new Error("请填写该地址对应的 API Key，不含空格或换行");
  return { baseUrl, apiKey };
}

/** 从聚合网关返回的模型列表中自动挑选最适合织梦「AI 编剧 + 多模态视觉审片」的模型组合。 */
export function pickRecommendedGatewayTextModels(availableIds: readonly string[]): { id: string; label: string }[] {
  const unique = [...new Set(availableIds.map(s => s.trim()).filter(Boolean))];
  const preferred: { match: RegExp; labelSuffix: string }[] = [
    { match: /^qwen3-vl-plus$/i, labelSuffix: "（编剧 + 视觉审片推荐）" },
    { match: /^gemini-2\.5-pro$/i, labelSuffix: "（深度导演 + 看图）" },
    { match: /^doubao-seed-2\.1-pro$/i, labelSuffix: "（中文编剧）" },
    { match: /^qwen.*vl/i, labelSuffix: "（视觉审片）" },
    { match: /^gpt-(4o|5|6)/i, labelSuffix: "（通用 + 视觉）" },
    { match: /^gemini-(2\.5|3)/i, labelSuffix: "（多模态）" },
    { match: /^claude-(3\.5|3\.7|4)/i, labelSuffix: "（长文本编剧）" },
    { match: /^doubao-seed-2/i, labelSuffix: "（编剧）" },
  ];
  const picked: { id: string; label: string }[] = [];
  const used = new Set<string>();
  for (const rule of preferred) {
    if (picked.length >= 4) break;
    const found = unique.find(id => !used.has(id) && rule.match.test(id) && !/(image|video|tts|speech|audio|embed|rerank)/i.test(id));
    if (found) {
      used.add(found);
      picked.push({ id: found, label: `${found}${rule.labelSuffix}` });
    }
  }
  return picked;
}

function buildModelEntry(item: QuickMediaModelDraft, protocol: QuickMediaProtocol): Record<string, unknown> {
  const id = item.id.trim();
  const label = item.label.trim() || id;
  if (item.type === "video") {
    const isDashScope = protocol === "dashscope";
    const isWan26 = isDashScope && /^wan2\.6-[it]2v/.test(id);
    const isSeedance26 = protocol === "ark" && /^doubao-seedance-2-6-/.test(id);
    const mode = isWan26 ? (id.includes("-i2v") ? ["singleImage"] : ["text"])
      : isDashScope ? ["text", "singleImage", "endFrameOptional", "startEndRequired"]
      : ["text", "singleImage", "endFrameOptional", "startEndRequired", ["imageReference:4"]];
    return {
      id,
      label,
      type: "video",
      mode,
      audio: "optional",
      durationResolutionMap: [{
        duration: isWan26 ? [5, 10, 15] : isDashScope ? [5, 10] : isSeedance26 ? Array.from({ length: 27 }, (_, i) => i + 4) : [4, 5, 8, 10, 12],
        resolution: isDashScope && !isWan26 ? ["480p", "720p", "1080p"] : ["720p", "1080p"],
        ratio: ["9:16", "16:9", "1:1"],
      }],
    };
  }
  if (item.type === "image") {
    return {
      id,
      label,
      type: "image",
      mode: protocol === "dashscope" ? ["text"] : ["text", "singleImage", "multiReference"],
      imageSizes: ["1024x1024", "1024x1536", "1536x1024", "1K", "2K"],
      imageRatios: ["1:1", "9:16", "16:9", "3:4", "4:3"],
    };
  }
  return {
    id,
    label,
    type: "audio",
    voices: [
      { title: "默认清晰女声 (alloy)", voice: "alloy" },
      { title: "温和叙述男声 (echo)", voice: "echo" },
      { title: "清亮活力女声 (nova)", voice: "nova" },
      { title: "沉稳纪录男声 (onyx)", voice: "onyx" },
      { title: "温柔治愈女声 (shimmer)", voice: "shimmer" },
    ],
  };
}

/**
 * 生成符合织梦工坊 / Toonflow 服务端严格校验规范的独立媒体供应商 `.ts` 源码。
 * 密钥与接口地址均通过配置表单保存，绝不硬编码真实 API Key。
 */
export function generateQuickMediaProviderSource(input: QuickMediaProviderInput): { id: string; source: string } {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const label = input.label.trim() || "自定义媒体接口";
  const id = input.id?.trim() || buildQuickProviderId(label, baseUrl);
  const cleanModels = input.models
    .filter(m => m.id.trim())
    .map(m => buildModelEntry(m, input.protocol));
  if (!cleanModels.length) throw new Error("请至少填写 1 个模型 ID");

  const hasVideo = input.models.some(m => m.id.trim() && m.type === "video");
  const hasImage = input.models.some(m => m.id.trim() && m.type === "image");
  const hasAudio = input.models.some(m => m.id.trim() && m.type === "audio");

  const rules = [
    {
      type: "input",
      field: "baseUrl",
      title: "API Base URL",
      value: baseUrl,
      props: { placeholder: "填写服务商提供的 API 地址" },
    },
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off", placeholder: "填入接口密钥，仅保存在本机" },
    },
  ];

  const readme = input.protocol === "ark"
    ? `火山方舟 Ark 原生媒体接口（默认地址：${baseUrl}）。视频走 /contents/generations/tasks，图片走 /images/generations。`
    : input.protocol === "dashscope"
      ? `阿里云百炼 DashScope 原生异步媒体接口（默认地址：${baseUrl}）。视频走 /api/v1/services/aigc/video-generation/video-synthesis，图片走 /api/v1/services/aigc/text2image/image-synthesis，轮询 /api/v1/tasks/{task_id}。`
      : input.protocol === "openai-ark"
        ? `自定义网关 / OpenAI 路由 + 豆包方舟 content 格式（默认地址：${baseUrl}）。视频走 /videos（Ark content 结构）+ /videos/{id} 轮询，图片走 /images/generations，配音走 /audio/speech。`
        : `OpenAI 兼容媒体接口（默认地址：${baseUrl}）。视频走 /videos，图片走 /images/generations，配音走 /audio/speech。可在「编辑代码」微调字段映射。`;

  const videoMethod = hasVideo
    ? input.protocol === "dashscope"
      ? `
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "").replace(/\\/compatible-mode\\/v1$/i, "");
    if (!apiKey) throw new Error("请先填写阿里云百炼 API Key");
    if (!request.prompt?.trim()) throw new Error("请填写视频画面描述");

    const inputObj: Record<string, unknown> = { prompt: request.prompt.trim() };
    if (request.firstFrame) inputObj.img_url = toDataUrl(request.firstFrame);
    else if (request.images?.[0]) inputObj.img_url = toDataUrl(request.images[0]);
    if (request.lastFrame) {
      inputObj.first_frame_url = inputObj.img_url;
      inputObj.last_frame_url = toDataUrl(request.lastFrame);
      delete inputObj.img_url;
    }

    const parameters: Record<string, unknown> = {
      prompt_extend: true,
      watermark: typeof request.watermark === "boolean" ? request.watermark : false,
    };
    if (request.duration) parameters.duration = request.duration;
    if (typeof request.generateAudio === "boolean") parameters.audio = request.generateAudio;
    if (inputObj.img_url || inputObj.first_frame_url) {
      parameters.resolution = (request.resolution || "720p").toUpperCase();
    } else {
      parameters.size = mapDashScopeVideoSize(request.ratio, request.resolution);
    }

    const endpoint = inputObj.first_frame_url && inputObj.last_frame_url
      ? "/api/v1/services/aigc/image2video/video-synthesis"
      : "/api/v1/services/aigc/video-generation/video-synthesis";

    const createRes = await this.tool.fetch(baseUrl + endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({ model: request.model, input: inputObj, parameters }),
      signal: withTimeout(this.signal, 120000),
    });
    const createJson = await parseJsonSafe(createRes);
    if (!createRes.ok) {
      const reason = this.tool.errorMessage(createJson) || createRes.statusText;
      const err = new Error("提交百炼视频任务失败（HTTP " + createRes.status + "）：" + reason);
      if (createRes.status >= 400 && createRes.status < 500) Object.assign(err, { code: "MEDIA_TASK_FAILED" });
      throw err;
    }
    const output = (createJson as { output?: Record<string, unknown> } | null)?.output;
    const taskId = typeof output?.task_id === "string" ? output.task_id : extractTaskId(createJson);
    const directUrl = extractVideoUrl(createJson);
    if (directUrl) return [{ mediaType: "video", type: "url", url: directUrl }];
    if (!taskId) throw new Error("百炼接口未返回视频任务 ID");
    await this.saveTaskData?.({ kind: "dashscopeVideo", taskId, baseUrl, model: request.model });
    return await pollDashScopeTask(this, baseUrl, apiKey, taskId, "video", request.model);
  },
  async resumeTask(this: Context, data: Record<string, unknown>): Promise<MediaAsset[]> {
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请先填写阿里云百炼 API Key");
    const taskId = typeof data.taskId === "string" ? data.taskId : "";
    const baseUrl = (typeof data.baseUrl === "string" && data.baseUrl ? data.baseUrl : (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)})).replace(/\\/+$/, "").replace(/\\/compatible-mode\\/v1$/i, "");
    if (!taskId) throw new Error("缺少原任务 ID，无法恢复");
    return await pollDashScopeTask(this, baseUrl, apiKey, taskId, "video", typeof data.model === "string" ? data.model : undefined);
  },`
    : input.protocol === "ark" || input.protocol === "openai-ark"
      ? `
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "");
    if (!apiKey) throw new Error("请先填写 API Key");
    if (!request.prompt?.trim()) throw new Error("请填写视频画面描述");

    const content: Record<string, unknown>[] = [{ type: "text", text: request.prompt.trim() }];
    const pushImage = (item: MediaInput | undefined, role?: string) => {
      if (!item) return;
      const url = toDataUrl(item);
      const entry: Record<string, unknown> = { type: "image_url", image_url: { url } };
      if (role) entry.role = role;
      content.push(entry);
    };
    if (request.firstFrame) pushImage(request.firstFrame, "first_frame");
    if (request.lastFrame) pushImage(request.lastFrame, "last_frame");
    if (!request.firstFrame && !request.lastFrame && request.images?.length) {
      const reference = Array.isArray(request.mode) || request.images.length > 1;
      for (const img of request.images) pushImage(img, reference ? "reference_image" : "first_frame");
    }

    const body: Record<string, unknown> = {
      model: request.model,
      content,
    };
    if (request.duration) body.duration = request.duration;
    if (request.ratio) body.ratio = request.ratio;
    if (request.resolution) body.resolution = request.resolution;
    if (typeof request.generateAudio === "boolean") body.generate_audio = request.generateAudio;
    if (typeof request.watermark === "boolean") body.watermark = request.watermark;

    const createPath = ${input.protocol === "openai-ark" ? '"/videos"' : '"/contents/generations/tasks"'};
    const createRes = await this.tool.fetch(baseUrl + createPath, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(this.signal, 120000),
    });
    const createJson = await parseJsonSafe(createRes);
    if (!createRes.ok) {
      const error = (createJson as { error?: { type?: string; code?: string; message?: string } } | null)?.error;
      const reason = error?.message || error?.type || this.tool.errorMessage(createJson) || createRes.statusText;
      const isClientReject = createRes.status >= 400 && createRes.status < 500;
      const isQuota = createRes.status === 429 && /insufficient_quota|quota|已达额度|余额不足/i.test(String(error?.code || error?.type || reason));
      const isConcurrency = createRes.status === 429 && !isQuota;
      const hint = createRes.status === 400
        ? "。请核对接口地址、时长、画幅与参考图模式。未更改参数或重发。"
        : isQuota
          ? "。服务商额度已用尽，请在服务商控制台查看额度或更换密钥（本次未创建云端任务）。"
          : isConcurrency
            ? "。当前账号并发数受限，系统将自动改为逐段排队生成（本次未创建云端任务）。"
            : "";
      const err = new Error("提交视频任务失败（HTTP " + createRes.status + "）：" + reason + hint);
      if (isClientReject) Object.assign(err, { code: "MEDIA_TASK_FAILED" });
      throw err;
    }
    const taskId = extractTaskId(createJson);
    const directUrl = extractVideoUrl(createJson);
    if (directUrl) return [{ mediaType: "video", type: "url", url: directUrl }];
    if (!taskId) throw new Error("接口未返回视频任务 ID");
    await this.saveTaskData?.({ kind: ${JSON.stringify(input.protocol === "openai-ark" ? "openaiVideo" : "arkVideo")}, taskId, baseUrl, model: request.model });
    return await ${input.protocol === "openai-ark" ? "pollOpenAiVideo" : "pollArkVideo"}(this, baseUrl, apiKey, taskId);
  },
  async resumeTask(this: Context, data: Record<string, unknown>): Promise<MediaAsset[]> {
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请先填写 API Key");
    const taskId = typeof data.taskId === "string" ? data.taskId : "";
    const baseUrl = (typeof data.baseUrl === "string" && data.baseUrl ? data.baseUrl : (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)})).replace(/\\/+$/, "");
    if (!taskId) throw new Error("缺少原任务 ID，无法恢复");
    return await ${input.protocol === "openai-ark" ? "pollOpenAiVideo" : "pollArkVideo"}(this, baseUrl, apiKey, taskId);
  },`
      : `
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "");
    if (!apiKey) throw new Error("请先填写 API Key");
    if (!request.prompt?.trim()) throw new Error("请填写视频画面描述");

    const size = mapVideoSize(request.ratio, request.resolution);
    const body: Record<string, unknown> = {
      model: request.model,
      prompt: request.prompt.trim(),
      seconds: String(request.duration || 5),
      size,
    };
    if (request.ratio) body.aspect_ratio = request.ratio;
    if (request.resolution) body.resolution = request.resolution;
    if (typeof request.generateAudio === "boolean") body.generate_audio = request.generateAudio;
    const refImgs: { image_url: string }[] = [];
    if (request.firstFrame) refImgs.push({ image_url: toDataUrl(request.firstFrame) });
    else if (request.images?.length) {
      for (const img of request.images) refImgs.push({ image_url: toDataUrl(img) });
    }
    if (refImgs.length) body.input_reference = refImgs;
    if (request.lastFrame) body.last_frame = { image_url: toDataUrl(request.lastFrame) };

    const createRes = await this.tool.fetch(baseUrl + "/videos", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(this.signal, 120000),
    });
    const createJson = await parseJsonSafe(createRes);
    if (!createRes.ok) {
      const reason = this.tool.errorMessage(createJson) || createRes.statusText;
      const err = new Error("提交视频任务失败（HTTP " + createRes.status + "）：" + reason);
      if (createRes.status >= 400 && createRes.status < 500) Object.assign(err, { code: "MEDIA_TASK_FAILED" });
      throw err;
    }
    const directUrl = extractVideoUrl(createJson);
    if (directUrl) return [{ mediaType: "video", type: "url", url: directUrl }];
    const taskId = extractTaskId(createJson);
    if (!taskId) throw new Error("接口未返回视频任务 ID");
    await this.saveTaskData?.({ kind: "openaiVideo", taskId, baseUrl, model: request.model });
    return await pollOpenAiVideo(this, baseUrl, apiKey, taskId);
  },
  async resumeTask(this: Context, data: Record<string, unknown>): Promise<MediaAsset[]> {
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请先填写 API Key");
    const taskId = typeof data.taskId === "string" ? data.taskId : "";
    const baseUrl = (typeof data.baseUrl === "string" && data.baseUrl ? data.baseUrl : (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)})).replace(/\\/+$/, "");
    if (!taskId) throw new Error("缺少原任务 ID，无法恢复");
    return await pollOpenAiVideo(this, baseUrl, apiKey, taskId);
  },`
    : "";

  const imageMethod = hasImage
    ? input.protocol === "dashscope"
      ? `
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "").replace(/\\/compatible-mode\\/v1$/i, "");
    if (!apiKey) throw new Error("请先填写阿里云百炼 API Key");
    if (!request.prompt?.trim()) throw new Error("请填写生图提示词");

    const size = mapImageSize(request.size, request.ratio).replace("x", "*");
    const createRes = await this.tool.fetch(baseUrl + "/api/v1/services/aigc/text2image/image-synthesis", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: request.model,
        input: { prompt: request.prompt.trim() },
        parameters: { size, n: request.n || 1, watermark: false },
      }),
      signal: withTimeout(this.signal, 120000),
    });
    const createJson = await parseJsonSafe(createRes);
    if (!createRes.ok) {
      throw new Error("百炼生图请求失败（HTTP " + createRes.status + "）：" + (this.tool.errorMessage(createJson) || createRes.statusText));
    }
    const output = (createJson as { output?: Record<string, unknown> } | null)?.output;
    const taskId = typeof output?.task_id === "string" ? output.task_id : extractTaskId(createJson);
    if (!taskId) throw new Error("百炼生图接口未返回任务 ID");
    return await pollDashScopeTask(this, baseUrl, apiKey, taskId, "image", request.model);
  },`
      : `
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "");
    if (!apiKey) throw new Error("请先填写 API Key");
    if (!request.prompt?.trim()) throw new Error("请填写生图提示词");

    const size = mapImageSize(request.size, request.ratio);
    const body: Record<string, unknown> = {
      model: request.model,
      prompt: request.prompt.trim(),
      ${input.protocol === "ark" ? "" : "n: request.n || 1,"}
      size,
    };
    if (request.images?.length) {
      body.image = request.images.length === 1 ? toDataUrl(request.images[0]!) : request.images.map(toDataUrl);
    }

    const res = await this.tool.fetch(baseUrl + "/images/generations", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(this.signal, 180000),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      throw new Error("生图请求失败（HTTP " + res.status + "）：" + (this.tool.errorMessage(json) || res.statusText));
    }
    const items = Array.isArray((json as { data?: unknown })?.data) ? (json as { data: Record<string, unknown>[] }).data : [];
    const assets: MediaAsset[] = [];
    for (const item of items) {
      if (typeof item.url === "string" && item.url) {
        assets.push({ mediaType: "image", type: "url", url: item.url });
      } else if (typeof item.b64_json === "string" && item.b64_json) {
        assets.push({ mediaType: "image", type: "base64", data: item.b64_json, mimeType: "image/png" });
      }
    }
    if (!assets.length) throw new Error("接口未返回有效图片结果");
    return assets;
  },`
    : "";

  const audioMethod = hasAudio
    ? `
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    const baseUrl = (this.config.baseUrl?.trim() || ${JSON.stringify(baseUrl)}).replace(/\\/+$/, "");
    if (!apiKey) throw new Error("请先填写 API Key");
    const text = (request.text || request.prompt || "").trim();
    if (!text) throw new Error("请填写配音文本");

    const res = await this.tool.fetch(baseUrl + "/audio/speech", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: request.model,
        input: text,
        voice: request.voice || "alloy",
        response_format: request.format || "mp3",
      }),
      signal: withTimeout(this.signal, 120000),
    });
    if (!res.ok) {
      const errBody = await parseJsonSafe(res);
      throw new Error("配音请求失败（HTTP " + res.status + "）：" + (this.tool.errorMessage(errBody) || res.statusText));
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length) throw new Error("配音接口返回空音频");
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim() || "audio/mpeg";
    return [{ mediaType: "audio", type: "binary", data: bytes, mimeType: contentType }];
  },`
    : "";

  const source = `type MediaInput =
  | { type: "url"; url: string; mimeType?: string }
  | { type: "base64"; data: string; mimeType: string }
  | { type: "binary"; data: Uint8Array; mimeType: string };

type MediaAsset =
  | { mediaType: "image" | "video" | "audio"; type: "url"; url: string }
  | { mediaType: "image" | "video" | "audio"; type: "base64"; data: string; mimeType: string }
  | { mediaType: "image" | "video" | "audio"; type: "binary"; data: Uint8Array; mimeType: string };

type VideoRequest = {
  model: string;
  mode?: string | string[];
  prompt: string;
  images?: MediaInput[];
  firstFrame?: MediaInput;
  lastFrame?: MediaInput;
  duration?: number;
  ratio?: string;
  resolution?: string;
  generateAudio?: boolean;
  watermark?: boolean;
};

type ImageRequest = {
  model: string;
  prompt: string;
  images?: MediaInput[];
  n?: number;
  ratio?: string;
  size?: string;
};

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  voice?: string;
  format?: string;
};

type Context = {
  config: { baseUrl?: string; apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: Record<string, unknown>) => Promise<void>;
  tool: {
    fetch: typeof fetch;
    errorMessage(value: unknown): string;
  };
};

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new Error("已取消"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason || new Error("已取消"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function toDataUrl(item: MediaInput): string {
  if (item.type === "url") return item.url;
  if (item.type === "base64") return "data:" + (item.mimeType || "image/png") + ";base64," + item.data;
  return "data:" + (item.mimeType || "image/png") + ";base64," + Buffer.from(item.data).toString("base64");
}

function mapVideoSize(ratio?: string, resolution?: string): string {
  const isHd = resolution === "1080p";
  if (ratio === "16:9") return isHd ? "1920x1080" : "1280x720";
  if (ratio === "1:1") return isHd ? "1080x1080" : "720x720";
  return isHd ? "1080x1920" : "720x1280";
}

function mapDashScopeVideoSize(ratio?: string, resolution?: string): string {
  const res = (resolution || "720p").toLowerCase();
  if (res === "480p") {
    if (ratio === "16:9") return "832*480";
    if (ratio === "1:1") return "624*624";
    return "480*832";
  }
  if (res === "1080p") {
    if (ratio === "16:9") return "1920*1080";
    if (ratio === "1:1") return "1440*1440";
    return "1080*1920";
  }
  if (ratio === "16:9") return "1280*720";
  if (ratio === "1:1") return "960*960";
  return "720*1280";
}

function mapImageSize(size?: string, ratio?: string): string {
  if (size && /^\\d+x\\d+$/.test(size)) return size;
  if (ratio === "9:16" || ratio === "3:4") return "1024x1536";
  if (ratio === "16:9" || ratio === "4:3") return "1536x1024";
  return "1024x1024";
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { return text; }
}

function extractTaskId(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const o = payload as Record<string, unknown>;
  if (typeof o.id === "string" && o.id) return o.id;
  if (typeof o.task_id === "string" && o.task_id) return o.task_id;
  if (o.data && typeof o.data === "object") {
    const d = o.data as Record<string, unknown>;
    if (typeof d.id === "string" && d.id) return d.id;
    if (typeof d.task_id === "string" && d.task_id) return d.task_id;
  }
  return "";
}

function extractVideoUrl(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const o = payload as Record<string, unknown>;
  const candidates = [
    o.videoUrl,
    o.video_url,
    o.url,
    (o.content as Record<string, unknown> | undefined)?.videoUrl,
    (o.content as Record<string, unknown> | undefined)?.video_url,
    (o.output as Record<string, unknown> | undefined)?.videoUrl,
    (o.output as Record<string, unknown> | undefined)?.video_url,
    (o.data as Record<string, unknown> | undefined)?.videoUrl,
    (o.data as Record<string, unknown> | undefined)?.video_url,
    (o.data as Record<string, unknown> | undefined)?.url,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && /^https?:\\/\\//i.test(c)) return c;
  }
  if (Array.isArray(o.data) && o.data[0] && typeof o.data[0] === "object") {
    const first = o.data[0] as Record<string, unknown>;
    if (typeof first.videoUrl === "string" && /^https?:\\/\\//i.test(first.videoUrl)) return first.videoUrl;
    if (typeof first.url === "string" && /^https?:\\/\\//i.test(first.url)) return first.url;
  }
  return "";
}

async function pollOpenAiVideo(ctx: Context, baseUrl: string, apiKey: string, taskId: string, model?: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + 30 * 60 * 1000;
  let lastReportedStatus = "";
  let lastReportedAt = 0;
  while (Date.now() < deadline) {
    ctx.signal?.throwIfAborted();
    const res = await ctx.tool.fetch(baseUrl + "/videos/" + encodeURIComponent(taskId), {
      headers: { Authorization: "Bearer " + apiKey },
      signal: withTimeout(ctx.signal, 60000),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw Object.assign(new Error("查询视频任务失败（HTTP " + res.status + "）：" + (ctx.tool.errorMessage(json) || res.statusText)), { code: "MEDIA_TASK_FAILED" });
      }
      await sleep(4000, ctx.signal);
      continue;
    }
    const status = String((json as Record<string, unknown>)?.status || "").toLowerCase();
    const directUrl = extractVideoUrl(json);
    if (status === "failed" || status === "cancelled" || status === "canceled" || status === "expired" || status === "error") {
      throw Object.assign(new Error("视频生成失败：" + (ctx.tool.errorMessage(json) || status)), { code: "MEDIA_TASK_FAILED" });
    }
    if (status === "completed" || status === "succeeded" || status === "success" || directUrl) {
      await ctx.saveTaskData?.({ kind: "openaiVideo", taskId, baseUrl, model, cloudStatus: "downloading", lastPolledAt: Date.now() }).catch(() => {});
      if (directUrl) return [{ mediaType: "video", type: "url", url: directUrl }];
      const contentRes = await ctx.tool.fetch(baseUrl + "/videos/" + encodeURIComponent(taskId) + "/content", {
        headers: { Authorization: "Bearer " + apiKey },
        redirect: "manual",
        signal: withTimeout(ctx.signal, 180000),
      });
      const redirected = contentRes.headers.get("location");
      if (contentRes.status >= 300 && contentRes.status < 400 && redirected && /^https?:\\/\\//i.test(redirected)) {
        return [{ mediaType: "video", type: "url", url: redirected }];
      }
      if (!contentRes.ok) {
        const err = await parseJsonSafe(contentRes);
        throw new Error("下载成片失败（HTTP " + contentRes.status + "）：" + (ctx.tool.errorMessage(err) || contentRes.statusText));
      }
      const bytes = new Uint8Array(await contentRes.arrayBuffer());
      if (!bytes.length) throw new Error("下载到的视频内容为空");
      const mimeType = contentRes.headers.get("content-type")?.split(";")[0]?.trim() || "video/mp4";
      return [{ mediaType: "video", type: "binary", data: bytes, mimeType }];
    }
    const normalizedStatus = status || "processing";
    if (normalizedStatus !== lastReportedStatus || Date.now() - lastReportedAt >= 12000) {
      lastReportedStatus = normalizedStatus;
      lastReportedAt = Date.now();
      await ctx.saveTaskData?.({ kind: "openaiVideo", taskId, baseUrl, model, cloudStatus: normalizedStatus, lastPolledAt: lastReportedAt }).catch(() => {});
    }
    await sleep(4000, ctx.signal);
  }
  throw new Error("等待视频生成超时（30 分钟），可在分镜卡点击「复查原任务」继续获取结果");
}

async function pollArkVideo(ctx: Context, baseUrl: string, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + 15 * 60 * 1000;
  let lastStatus = "";
  let lastReportedAt = 0;
  while (Date.now() < deadline) {
    ctx.signal?.throwIfAborted();
    const res = await ctx.tool.fetch(baseUrl + "/contents/generations/tasks/" + encodeURIComponent(taskId), {
      headers: { Authorization: "Bearer " + apiKey },
      signal: withTimeout(ctx.signal, 60000),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw Object.assign(new Error("查询视频任务失败（HTTP " + res.status + "）：" + (ctx.tool.errorMessage(json) || res.statusText)), { code: "MEDIA_TASK_FAILED" });
      }
      await sleep(4000, ctx.signal);
      continue;
    }
    const status = String((json as Record<string, unknown>)?.status || "").toLowerCase();
    const url = extractVideoUrl(json);
    if (status === "failed" || status === "cancelled" || status === "canceled" || status === "expired") {
      throw Object.assign(new Error("视频生成失败：" + (ctx.tool.errorMessage(json) || status)), { code: "MEDIA_TASK_FAILED" });
    }
    if ((status === "succeeded" || status === "completed") && url) {
      return [{ mediaType: "video", type: "url", url }];
    }
    const norm = status || "running";
    if (norm !== lastStatus || Date.now() - lastReportedAt >= 12000) {
      lastStatus = norm;
      lastReportedAt = Date.now();
      await ctx.saveTaskData?.({ kind: "arkVideo", taskId, baseUrl, cloudStatus: norm, lastPolledAt: lastReportedAt }).catch(() => {});
    }
    await sleep(4000, ctx.signal);
  }
  throw new Error("等待视频生成超时（15 分钟），可在分镜卡点击「复查原任务」继续获取结果");
}

async function pollDashScopeTask(ctx: Context, baseUrl: string, apiKey: string, taskId: string, mediaType: "video" | "image", model?: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + 20 * 60 * 1000;
  let lastStatus = "";
  let lastReportedAt = 0;
  while (Date.now() < deadline) {
    ctx.signal?.throwIfAborted();
    const res = await ctx.tool.fetch(baseUrl + "/api/v1/tasks/" + encodeURIComponent(taskId), {
      headers: { Authorization: "Bearer " + apiKey },
      signal: withTimeout(ctx.signal, 60000),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw Object.assign(new Error("查询百炼任务失败（HTTP " + res.status + "）：" + (ctx.tool.errorMessage(json) || res.statusText)), { code: "MEDIA_TASK_FAILED" });
      }
      await sleep(4000, ctx.signal);
      continue;
    }
    const output = (json as { output?: Record<string, unknown> } | null)?.output ?? {};
    const status = String(output.task_status || "").toUpperCase();
    if (status === "FAILED" || status === "CANCELED" || status === "UNKNOWN") {
      throw Object.assign(new Error("百炼生成失败：" + (ctx.tool.errorMessage(json) || status)), { code: "MEDIA_TASK_FAILED" });
    }
    if (status === "SUCCEEDED") {
      if (mediaType === "video") {
        const videoUrl = typeof output.video_url === "string" ? output.video_url : extractVideoUrl(json);
        if (!videoUrl) throw new Error("百炼视频任务已完成，但未返回视频地址");
        return [{ mediaType: "video", type: "url", url: videoUrl }];
      }
      const results = Array.isArray(output.results) ? (output.results as Record<string, unknown>[]) : [];
      const assets: MediaAsset[] = [];
      for (const item of results) {
        if (typeof item.url === "string" && /^https?:\\/\\//i.test(item.url)) {
          assets.push({ mediaType: "image", type: "url", url: item.url });
        }
      }
      if (!assets.length) throw new Error("百炼生图任务已完成，但未返回图片地址");
      return assets;
    }
    const norm = status === "PENDING" ? "queued" : "running";
    if (norm !== lastStatus || Date.now() - lastReportedAt >= 12000) {
      lastStatus = norm;
      lastReportedAt = Date.now();
      await ctx.saveTaskData?.({ kind: "dashscopeVideo", taskId, baseUrl, model, cloudStatus: norm, lastPolledAt: lastReportedAt }).catch(() => {});
    }
    await sleep(4000, ctx.signal);
  }
  throw new Error("等待百炼任务超时（20 分钟），可在分镜卡点击「复查原任务」继续获取结果");
}

export default {
  id: ${JSON.stringify(id)},
  label: ${JSON.stringify(label)},
  version: "2.0.1",
  readme: ${JSON.stringify(readme)},
  rules: ${JSON.stringify(rules, null, 2)},
  models: ${JSON.stringify(cleanModels, null, 2)},${videoMethod}${imageMethod}${audioMethod}
};
`;

  return { id, source };
}
