/** 管理端 API 封装：统一解析 {code,data,message}，code 非 0 时抛出异常。 */

import type {
  AnalyticsSummary,
  Comment,
  CommentStatus,
  DashboardData,
  EditorSaveInput,
  MediaAssetRow,
  MediaListResult,
  MediaSettings,
  ModulesSettings,
  NavItem,
  Paged,
  PageRecord,
  PageStatus,
  Post,
  PostStatus,
  PostVersion,
  PostWithContent,
  PreflightResult,
  PreviewData,
  PublishJob,
  SiteSettings,
} from "./types";

/** 统一响应包络。 */
interface ApiEnvelope<T> {
  code: number;
  data: T | null;
  message: string;
}

/** 未授权时派发的事件名；App 监听后切回登录视图。 */
export const UNAUTHORIZED_EVENT: string = "cf-blog:unauthorized";

/** 请求默认超时（毫秒）。后端为 Worker，正常响应在数百毫秒内。 */
const DEFAULT_TIMEOUT_MS: number = 15000;

/**
 * 列表接口默认每页条数。
 *
 * 与后端 `PostService.listPosts` 的默认值（50）和 `CommentService` 的默认值（20）对齐：
 * 前端显式传 20，让两类列表的分页体验一致，也不依赖后端默认值。
 */
export const DEFAULT_PAGE_SIZE: number = 20;

/** 发布任务的单次拉取上限；后端 jobs 接口无分页，只做截断。 */
export const DEFAULT_JOB_LIMIT: number = 100;

/**
 * 接口错误分类。
 *
 * 后端响应包络里的 code 恒为数字（字符串业务码在 `jsonFromError` 里已折算成 HTTP×100），
 * 因此前端只需要按数字码与 HTTP 状态分流，不必维护第二套字符串码表。
 */
export type ApiErrorKind =
  /** 网络不可达 / DNS 失败 / 被 CSP 拦截。 */
  | "network"
  /** 请求超时（AbortSignal.timeout）。 */
  | "timeout"
  /** 主动取消（组件卸载），不应展示给用户。 */
  | "aborted"
  /** HTTP 200 但响应体不是合法 JSON。 */
  | "malformed"
  /** 业务失败（code 非 0）。 */
  | "business";

/** 携带分类与业务码的错误类型，便于调用方按需分支。 */
export class ApiError extends Error {
  /** 错误分类。 */
  public readonly kind: ApiErrorKind;
  /** HTTP 状态码；网络/超时时为 0。 */
  public readonly status: number;
  /** 业务码；非业务错误时为 0。 */
  public readonly code: number;

  /**
   * @param kind 错误分类。
   * @param message 已完成中文化的可展示文案。
   * @param status HTTP 状态码。
   * @param code 业务码。
   */
  public constructor(kind: ApiErrorKind, message: string, status: number = 0, code: number = 0) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }

  /** 是否值得让用户点「重试」（取消类不算）。 */
  public get retryable(): boolean {
    return this.kind !== "aborted";
  }
}

/** 后端英文错误文案到中文提示的映射，未命中时保留原文便于排查。 */
const MESSAGE_ZH: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Unauthorized$/i, "未授权，请重新登录"],
  [/^Invalid credentials$/i, "口令错误"],
  [/^Too many failed attempts, retry later$/i, "失败次数过多，请稍后再试"],
  [/^Too many requests$/i, "请求过于频繁，请稍后再试"],
  [/^Field (\w+) is required$/i, "必填项缺失：$1"],
  [/^Article not found$/i, "文章不存在"],
  [/^Comment not found$/i, "留言不存在"],
  [/^Unsupported media type/i, "不支持的文件类型，仅接受 png/jpeg/gif/webp"],
  [/^File content does not match declared media type$/i, "文件内容与声明的类型不符"],
  [/^File too large/i, "文件超过 10 MiB 上限"],
  [/^Upload to (\w+) failed$/i, "上传到 $1 失败，请检查后端配置"],
  [/^Content-Length|x-Post-Id/i, "归属文章不存在"],
  [/^Invalid JSON body$/i, "请求体不是合法 JSON"],
  [/^Comments module is disabled$/i, "留言模块已停用"],
  [/^Analytics module is disabled$/i, "统计模块已停用"],
  [/^PREVIEW_SIGNING_SECRET/i, "预览签名密钥未配置，无法生成预览链接"],
];

/**
 * 把后端错误文案转成界面可读的中文。
 *
 * @param message 后端返回的 message。
 * @returns 中文提示；未命中映射时返回原文。
 */
export function translateMessage(message: string): string {
  for (const [pattern, replacement] of MESSAGE_ZH) {
    const match: RegExpExecArray | null = pattern.exec(message);
    if (match !== null) {
      return replacement.replace(/\$(\d)/g, (_all: string, index: string): string => match[Number(index)] ?? "");
    }
  }
  return message;
}

/** 把任意异常转成可展示文案。 */
export function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    // 取消不是错误，交给调用方忽略；这里返回空串表示「不要展示」。
    if (e.kind === "aborted") return "";
    return e.message;
  }
  if (e instanceof Error) {
    return translateMessage(e.message);
  }
  return fallback;
}

/**
 * 判断响应是否表示「当前管理员未授权」。
 *
 * 封面上传在设计外密钥缺失时会返回 503 配置错误，不应被误判为登录失效。
 *
 * @param status HTTP 状态码。
 * @param code 业务码。
 * @returns 需要切回登录视图时返回 true。
 */
function isUnauthorized(status: number, code: number): boolean {
  return status === 401 || code === 40100;
}

/**
 * 通用请求封装。
 *
 * 统一承担四件事，调用方不必重复：
 * 1. 中文错误文案（经 `translateMessage`）；
 * 2. 401 → 派发 `UNAUTHORIZED_EVENT` 切回登录视图；
 * 3. 超时（默认 15s）与组件卸载取消（透传 `init.signal`）；
 * 4. 把各种失败归类成 `ApiError.kind`，便于界面区分「加载失败/重试」与「静默取消」。
 *
 * @param path API 路径。
 * @param init fetch 配置；可传 `signal` 以支持取消。
 * @returns 解析后的 data。
 * @throws ApiError 请求失败、超时、被取消或 code 非 0 时。
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const callerSignal: AbortSignal | null = init?.signal ?? null;
  const timeoutSignal: AbortSignal = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  // 合并调用方的取消信号与超时信号：任一触发都应中止请求。
  const signal: AbortSignal =
    callerSignal === null ? timeoutSignal : AbortSignal.any([callerSignal, timeoutSignal]);

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      signal,
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(init?.headers ?? {}),
      },
    });
  } catch (e: unknown) {
    if (callerSignal?.aborted === true) {
      throw new ApiError("aborted", "请求已取消");
    }
    if (timeoutSignal.aborted) {
      throw new ApiError("timeout", `请求超时（${DEFAULT_TIMEOUT_MS / 1000} 秒），请检查网络后重试`);
    }
    throw new ApiError("network", "无法连接服务器，请检查网络后重试");
  }

  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError("malformed", `服务端响应格式异常（HTTP ${response.status}）`, response.status);
  }

  if (isUnauthorized(response.status, envelope.code)) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }
  if (envelope.code !== 0) {
    const raw: string = envelope.message || `接口错误（code ${envelope.code}）`;
    throw new ApiError("business", translateMessage(raw), response.status, envelope.code);
  }
  if (envelope.data === null) {
    // 后端成功码但空数据：按异常处理，避免调用方拿到 null 继续渲染。
    throw new ApiError("malformed", "接口返回空数据", response.status);
  }
  return envelope.data;
}

/**
 * 构造查询串，跳过空值。
 *
 * 后端对 posts / comments / jobs 三类列表的查询参数命名一致（status / page / pageSize / q），
 * 这里统一构建，避免各 API 方法各写一遍 `new URLSearchParams`。
 *
 * @param params 参数表；值为 undefined、null 或空串时忽略。
 * @returns 以 `?` 开头的查询串；无有效参数时返回空串。
 */
function query(params: Record<string, string | number | undefined | null>): string {
  const search: URLSearchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const text: string = String(value).trim();
    if (text.length === 0) continue;
    search.set(key, text);
  }
  const text: string = search.toString();
  return text.length === 0 ? "" : `?${text}`;
}

/** 会话相关接口。 */
export const authApi = {
  /**
   * 查询当前会话是否已授权。
   *
   * @returns 授权状态与配置提示。
   */
  session(): Promise<{ authorized: boolean; notice: string | null }> {
    return api("/api/admin/session");
  },

  /**
   * 提交口令登录。
   *
   * @param password 口令明文。
   * @returns 登录结果。
   */
  login(password: string): Promise<{ loggedIn: boolean; notice: string | null }> {
    return api("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) });
  },

  /**
   * 退出登录。
   *
   * @returns 退出结果。
   */
  logout(): Promise<{ loggedIn: boolean }> {
    return api("/api/admin/logout", { method: "POST" });
  },
};

/** 文章相关接口。 */
export const postsApi = {
  /**
   * 列出文章。
   *
   * @param status 可选状态筛选。
   * @returns 文章数组与总数。
   */
  list(
    status?: PostStatus,
    options: { page?: number; pageSize?: number; keyword?: string; tag?: string; sort?: "published" | "updated" } = {},
    signal?: AbortSignal,
  ): Promise<{ items: Post[]; total: number }> {
    const search: string = query({
      status,
      page: options.page ?? 1,
      pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
      q: options.keyword,
      tag: options.tag,
      sort: options.sort,
    });
    return api(`/api/admin/posts${search}`, { signal });
  },

  /**
   * 读取单篇文章及正文。
   *
   * @param id 文章 ID。
   * @returns 文章与正文。
   */
  get(id: string): Promise<PostWithContent> {
    return api(`/api/admin/posts/${encodeURIComponent(id)}`);
  },

  /**
   * 删除文章。
   *
   * @param id 文章 ID。
   * @returns 删除结果标记。
   */
  remove(id: string): Promise<{ deleted: boolean }> {
    return api(`/api/admin/posts/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /**
   * 列出版本。
   *
   * @param id 文章 ID。
   * @returns 版本数组。
   */
  versions(id: string): Promise<PostVersion[]> {
    return api(`/api/admin/posts/${encodeURIComponent(id)}/versions`);
  },

  /**
   * 回退版本。
   *
   * @param id 文章 ID。
   * @param versionId 版本 ID。
   * @returns 回退后的文章。
   */
  restore(id: string, versionId: string): Promise<Post> {
    return api(`/api/admin/posts/${encodeURIComponent(id)}/restore`, {
      method: "POST",
      body: JSON.stringify({ versionId }),
    });
  },
};

/** 编辑器相关接口。 */
export const editorApi = {
  /**
   * 保存草稿或更新正文。
   *
   * @param input 保存输入。
   * @returns 保存后的文章。
   */
  save(input: EditorSaveInput): Promise<Post> {
    return api("/api/admin/editor/save", { method: "POST", body: JSON.stringify(input) });
  },

  /**
   * 发布、下架或归档。
   *
   * @param id 文章 ID。
   * @param action 动作：publish / unpublish / archive。
   * @returns 发布结果。
   */
  publish(id: string, action: "publish" | "unpublish" | "archive" = "publish"): Promise<unknown> {
    return api("/api/admin/editor/publish", {
      method: "POST",
      body: JSON.stringify({ id, action }),
    });
  },

  /**
   * 获取签名预览 URL。
   *
   * @param id 文章 ID。
   * @param slug 可选 slug。
   * @returns 预览 URL。
   */
  preview(id: string, slug?: string): Promise<PreviewData> {
    return api("/api/admin/editor/preview", {
      method: "POST",
      body: JSON.stringify({ id, slug }),
    });
  },
};

/** 媒体相关接口。 */
export const mediaApi = {
  /**
   * 列出媒体资产与位置。
   *
   * @returns 媒体列表。
   */
  list(): Promise<MediaListResult> {
    return api("/api/admin/media/list");
  },

  /**
   * 上传文件；可选归属文章 ID 以 X-Post-Id 头声明，供镜像任务关联。
   *
   * @param file 待上传文件。
   * @param postId 归属文章 ID；省略表示独立媒体。
   * @returns 上传结果，含稳定 URL。
   */
  async upload(file: File, postId?: string): Promise<{ assetId: string; url: string }> {
    const form: FormData = new FormData();
    form.append("file", file);
    const headers: Record<string, string> = postId === undefined || postId.length === 0 ? {} : { "X-Post-Id": postId };
    return api("/api/admin/media/upload", { method: "POST", body: form, headers });
  },

  /** 读取 provider 健康状态。 */
  health(): Promise<{ items: Array<{ provider: string; healthy: boolean }> }> {
    return api("/api/admin/media/health");
  },

  /** 更新 alt 与 caption。 */
  updateAsset(id: string, patch: { alt?: string; caption?: string }): Promise<MediaAssetRow> {
    return api(`/api/admin/media/assets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  /** 删除媒体资产。 */
  remove(id: string): Promise<{ deleted: boolean; providerFailures: string[] }> {
    return api(`/api/admin/media/assets/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /** 重新投递镜像任务。 */
  remirror(id: string): Promise<{ queued: boolean }> {
    return api(`/api/admin/media/assets/${encodeURIComponent(id)}/mirror`, { method: "POST" });
  },
};

/** 留言相关接口。 */
export const commentsApi = {
  /**
   * 列出留言。
   *
   * @param status 可选状态筛选。
   * @returns 留言数组。
   */
  list(
    status?: CommentStatus,
    options: { page?: number; pageSize?: number; postId?: string; keyword?: string } = {},
    signal?: AbortSignal,
  ): Promise<Paged<Comment>> {
    const search: string = query({
      status,
      page: options.page ?? 1,
      pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
      postId: options.postId,
      q: options.keyword,
    });
    return api(`/api/admin/comments${search}`, { signal });
  },

  /** 管理员回复一条留言。 */
  reply(id: string, content: string): Promise<Comment> {
    return api(`/api/admin/comments/reply/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  },

  /**
   * 审核动作。
   *
   * @param action approve / hide / delete。
   * @param id 留言 ID。
   * @returns 更新后的留言。
   */
  act(action: "approve" | "hide" | "delete", id: string): Promise<Comment> {
    return api(`/api/admin/comments/${action}/${encodeURIComponent(id)}`, { method: "POST" });
  },
};

/** 统计相关接口。 */
export const analyticsApi = {
  /**
   * 读取统计概览。
   *
   * @returns 聚合结果。
   */
  summary(days: number = 30, signal?: AbortSignal): Promise<AnalyticsSummary> {
    // 后端 `handleAnalytics` 从 `days` 读取时间窗，取值范围由前端限制为 7/30/90。
    return api(`/api/admin/analytics${query({ days })}`, { signal });
  },
};

/** 设置相关接口。 */
export const settingsApi = {
  /**
   * 读取模块开关。
   *
   * @param signal 取消信号。
   * @returns 模块设置。
   */
  modules(signal?: AbortSignal): Promise<ModulesSettings> {
    return api("/api/admin/settings/modules", { signal });
  },

  /**
   * 保存模块开关。
   *
   * @param value 模块设置。
   * @returns 更新标记。
   */
  saveModules(value: ModulesSettings): Promise<{ updated: boolean }> {
    return api("/api/admin/settings/modules", { method: "PUT", body: JSON.stringify(value) });
  },

  /**
   * 读取站点信息。
   *
   * @param signal 取消信号。
   * @returns 站点设置。
   */
  site(signal?: AbortSignal): Promise<SiteSettings> {
    return api("/api/admin/settings/site", { signal });
  },

  /**
   * 保存站点信息。
   *
   * @param value 站点设置。
   * @returns 更新标记。
   */
  saveSite(value: SiteSettings): Promise<{ updated: boolean }> {
    return api("/api/admin/settings/site", { method: "PUT", body: JSON.stringify(value) });
  },

  /**
   * 读取媒体设置。
   *
   * @param signal 取消信号。
   * @returns 媒体设置（含密钥状态占位）。
   */
  media(signal?: AbortSignal): Promise<MediaSettings> {
    return api("/api/admin/settings/media", { signal });
  },

  /**
   * 保存媒体 provider 配置；密钥字段忽略。
   *
   * @param value 媒体设置。
   * @returns 更新标记。
   */
  saveMedia(value: Pick<MediaSettings, "defaultProvider" | "fallbackProviders">): Promise<{ updated: boolean }> {
    return api("/api/admin/settings/media", { method: "PUT", body: JSON.stringify(value) });
  },
};

/** 仪表盘接口。 */
export const dashboardApi = {
  /**
   * 读取站点运行概览。
   *
   * @param signal 取消信号；组件卸载时中止请求。
   * @returns 聚合结果。
   */
  summary(signal?: AbortSignal): Promise<DashboardData> {
    return api("/api/admin/dashboard", { signal });
  },
};

/** 特殊页面接口。 */
export const pagesApi = {
  /** 列出页面。 */
  list(status?: PageStatus): Promise<{ items: PageRecord[] }> {
    const query: string = status === undefined ? "" : `?status=${encodeURIComponent(status)}`;
    return api(`/api/admin/pages${query}`);
  },

  /** 读取单个页面。 */
  get(id: string): Promise<PageRecord> {
    return api(`/api/admin/pages/${encodeURIComponent(id)}`);
  },

  /** 新建页面。 */
  create(input: { title: string; slug?: string; summary?: string; contentMd?: string }): Promise<PageRecord> {
    return api("/api/admin/pages", { method: "POST", body: JSON.stringify(input) });
  },

  /** 更新页面。 */
  update(
    id: string,
    input: {
      title?: string;
      slug?: string;
      summary?: string;
      contentMd?: string;
      status?: PageStatus;
      showInNav?: boolean;
      navOrder?: number;
      allowComments?: boolean;
    },
  ): Promise<PageRecord> {
    return api(`/api/admin/pages/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) });
  },

  /** 删除页面。 */
  remove(id: string): Promise<{ deleted: boolean }> {
    return api(`/api/admin/pages/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /** 读取导航项。 */
  nav(): Promise<{ items: NavItem[] }> {
    return api("/api/admin/nav");
  },

  /** 整体替换导航项。 */
  saveNav(items: Array<{ label: string; target: string; kind?: "page" | "link" }>): Promise<{ updated: boolean }> {
    return api("/api/admin/nav", { method: "PUT", body: JSON.stringify({ items }) });
  },
};

/** 发布任务接口。 */
export const jobsApi = {
  /** 列出发布任务。 */
  list(status: string | undefined, limit: number = DEFAULT_JOB_LIMIT, signal?: AbortSignal): Promise<{ items: PublishJob[] }> {
    // jobs 后端只支持 limit 上限截断，没有分页；调用方必须显式给 limit，避免默认值漂移。
    const search: string = query({ status, limit });
    return api(`/api/admin/jobs${search}`, { signal });
  },

  /** 重投失败任务。 */
  retry(id: string): Promise<{ retried: boolean }> {
    return api("/api/admin/jobs/retry", { method: "POST", body: JSON.stringify({ id }) });
  },

  /** 发布前检查。 */
  preflight(id: string): Promise<PreflightResult> {
    return api("/api/admin/preflight", { method: "POST", body: JSON.stringify({ id }) });
  },
};
