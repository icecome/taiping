/**
 * GitHub Contents API 媒体适配器。
 *
 * 使用 GitHub Contents API 以 base64 写入文件，公开 URL 由
 * GITHUB_PUBLIC_BASE_URL + '/' + key 拼成。所有配置缺失时抛出 AppError，
 * 不做静默降级；网络实现仅使用 fetch，不依赖外部库。
 */

import { AppError } from "../../lib/errors";
import type { Env } from "../../types";
import { bytesToBase64, joinPublicUrl, normalizeKey } from "../binary";
import type { MediaPutMeta, MediaRef, MediaStorageAdapter, ProviderName } from "../types";

/** 占位值，出现时视为配置缺失。 */
const PLACEHOLDER: string = "__CHANGE_ME__";

/** 默认的 GitHub 分支。 */
const DEFAULT_BRANCH: string = "main";

/** 默认的仓库内路径前缀。 */
const DEFAULT_PATH_PREFIX: string = "media";

/** GitHub API 根地址。 */
const API_BASE: string = "https://api.github.com";

/**
 * 基于 GitHub Contents API 的媒体存储适配器。
 */
export class GithubAdapter implements MediaStorageAdapter {
  /** 后端名称。 */
  public readonly provider: ProviderName = "github";

  /** Worker 环境绑定。 */
  private readonly env: Env;

  /**
   * 创建适配器。
   *
   * @param env Worker 环境绑定。
   */
  constructor(env: Env) {
    this.env = env;
  }

  /**
   * 读取并校验必需配置。
   *
   * @returns 仓库、分支、路径前缀与公开 URL 前缀。
   */
  private config(): { repo: string; branch: string; prefix: string; publicBase: string; token: string } {
    const repo: string = (this.env.GITHUB_REPO ?? "").trim();
    const token: string = (this.env.GITHUB_TOKEN ?? "").trim();
    const publicBase: string = (this.env.GITHUB_PUBLIC_BASE_URL ?? "").trim();
    if (repo.length === 0 || repo === PLACEHOLDER || repo.startsWith(`${PLACEHOLDER}/`)) {
      throw new AppError("GITHUB_REPO is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      throw new AppError("GITHUB_REPO must be in owner/repo format", 500, "MEDIA_CONFIG_ERROR");
    }
    if (token.length === 0 || token === PLACEHOLDER) {
      throw new AppError("GITHUB_TOKEN is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (publicBase.length === 0 || publicBase.includes(PLACEHOLDER)) {
      throw new AppError("GITHUB_PUBLIC_BASE_URL is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    const branch: string = (this.env.GITHUB_BRANCH ?? "").trim() || DEFAULT_BRANCH;
    const prefix: string = (this.env.GITHUB_PATH_PREFIX ?? "").trim() || DEFAULT_PATH_PREFIX;
    return { repo, branch, prefix, publicBase, token };
  }

  /**
   * 拼接仓库内完整路径（prefix/key）。
   *
   * @param key 对象键。
   * @returns 带前缀的路径。
   */
  private repoPath(key: string): string {
    const cfg = this.config();
    const normalizedKey: string = normalizeKey(key);
    const prefix: string = cfg.prefix.replace(/^\/+|\/+$/g, "");
    return prefix.length === 0 ? normalizedKey : `${prefix}/${normalizedKey}`;
  }

  /**
   * 构造 GitHub API 请求头。
   *
   * @param token 访问令牌。
   * @returns 请求头对象。
   */
  private headers(token: string): HeadersInit {
    return {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "cf-blog-media-adapter",
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  /**
   * 写入文件到 GitHub 仓库。
   *
   * @param key 对象键。
   * @param data 文件内容。
   * @param meta 写入元数据。
   * @returns 写入后的 MediaRef。
   */
  public async put(key: string, data: Uint8Array, meta: MediaPutMeta): Promise<MediaRef> {
    const cfg = this.config();
    const path: string = this.repoPath(key);
    void meta;
    const body: string = JSON.stringify({
      message: `chore(media): put ${path}`,
      content: bytesToBase64(data),
      branch: cfg.branch,
    });
    const response: Response = await fetch(
      `${API_BASE}/repos/${cfg.repo}/contents/${encodeURIComponent(path)}`,
      {
        method: "PUT",
        headers: {
          ...this.headers(cfg.token),
          "Content-Type": "application/json",
        },
        body,
      },
    );
    if (!response.ok) {
      throw new AppError(
        `GitHub put failed: ${response.status} ${await response.text()}`,
        502,
        "MEDIA_PUT_FAILED",
      );
    }
    return {
      provider: this.provider,
      key,
      publicUrl: joinPublicUrl(cfg.publicBase, key),
    };
  }

  /**
   * 通过 Contents API 读取 sha 后删除文件。
   *
   * @param ref 待删除对象引用。
   */
  public async delete(ref: MediaRef): Promise<void> {
    const cfg = this.config();
    const path: string = this.repoPath(ref.key);
    const apiUrl: string = `${API_BASE}/repos/${cfg.repo}/contents/${encodeURIComponent(path)}`;
    const lookup: Response = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}`, {
      method: "GET",
      headers: this.headers(cfg.token),
    });
    if (lookup.status === 404) {
      return;
    }
    if (!lookup.ok) {
      throw new AppError(
        `GitHub lookup before delete failed: ${lookup.status} ${await lookup.text()}`,
        502,
        "MEDIA_DELETE_FAILED",
      );
    }
    const payload = (await lookup.json()) as { sha?: string };
    if (typeof payload.sha !== "string" || payload.sha.length === 0) {
      throw new AppError("GitHub lookup returned no sha", 502, "MEDIA_DELETE_FAILED");
    }
    const response: Response = await fetch(apiUrl, {
      method: "DELETE",
      headers: {
        ...this.headers(cfg.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: `chore(media): delete ${path}`,
        sha: payload.sha,
        branch: cfg.branch,
      }),
    });
    if (!response.ok && response.status !== 404) {
      throw new AppError(
        `GitHub delete failed: ${response.status} ${await response.text()}`,
        502,
        "MEDIA_DELETE_FAILED",
      );
    }
  }

  /**
   * 返回公开 URL（不做网络请求）。
   *
   * @param ref 对象引用。
   * @returns 公开 URL。
   */
  public async getPublicUrl(ref: MediaRef): Promise<string> {
    const cfg = this.config();
    return joinPublicUrl(cfg.publicBase, ref.key);
  }

  /**
   * 通过公开 URL 的 HEAD 请求判断对象是否存在。
   *
   * @param ref 对象引用。
   * @returns 存在时返回 true。
   */
  public async exists(ref: MediaRef): Promise<boolean> {
    const url: string = await this.getPublicUrl(ref);
    const response: Response = await fetch(url, { method: "HEAD" });
    return response.ok;
  }
}
