/** 管理端 API 封装：统一解析 {code,data,message}，code 非 0 时抛出异常。 */

import type {
  AnalyticsSummary,
  Comment,
  CommentStatus,
  EditorSaveInput,
  MediaListData,
  MediaSettings,
  ModulesSettings,
  Post,
  PostStatus,
  PostVersion,
  PostWithContent,
  PreviewData,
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
  if (!(e instanceof Error)) {
    return fallback;
  }
  return translateMessage(e.message);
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
 * @param path API 路径。
 * @param init fetch 配置。
 * @returns 解析后的 data。
 * @throws code 非 0 或 HTTP 异常时抛出 Error。
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response: Response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });
  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new Error(`Invalid API response (HTTP ${response.status})`);
  }
  if (isUnauthorized(response.status, envelope.code)) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }
  if (envelope.code !== 0) {
    throw new Error(envelope.message || `接口错误（code ${envelope.code}）`);
  }
  if (envelope.data === null) {
    throw new Error(envelope.message || "接口返回空数据");
  }
  return envelope.data;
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
  list(status?: PostStatus): Promise<{ items: Post[]; total: number }> {
    const query: string = status === undefined ? "" : `?status=${encodeURIComponent(status)}`;
    return api(`/api/admin/posts${query}`);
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
  list(): Promise<MediaListData> {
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
};

/** 留言相关接口。 */
export const commentsApi = {
  /**
   * 列出留言。
   *
   * @param status 可选状态筛选。
   * @returns 留言数组。
   */
  list(status?: CommentStatus): Promise<{ items: Comment[] }> {
    const query: string = status === undefined ? "" : `?status=${encodeURIComponent(status)}`;
    return api(`/api/admin/comments${query}`);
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
  summary(): Promise<AnalyticsSummary> {
    return api("/api/admin/analytics");
  },
};

/** 设置相关接口。 */
export const settingsApi = {
  /** 读取模块开关。 */
  modules(): Promise<ModulesSettings> {
    return api("/api/admin/settings/modules");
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

  /** 读取站点信息。 */
  site(): Promise<SiteSettings> {
    return api("/api/admin/settings/site");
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

  /** 读取媒体设置。 */
  media(): Promise<MediaSettings> {
    return api("/api/admin/settings/media");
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
