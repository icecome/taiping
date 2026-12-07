/**
 * 发布服务：驱动文章状态流转、投递发布后任务、生成草稿预览 URL。
 *
 * 发布动作先通过 PostService.setStatus 把文章置为 published，再向 D1
 * publish_jobs 写入三类任务（render_cache / export_markdown / refresh_feeds），
 * 并逐一投递到 env.PUBLISH_QUEUE。下架与归档沿用同一状态服务，不投递任务。
 * 预览 URL 使用 HMAC 签名参数，签名密钥来自 env.PREVIEW_SIGNING_SECRET；
 * 密钥缺失时拒绝签发，校验由公开路由调用 verifyPreview 完成。
 */

import { constantTimeEqual, hmacSign } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { newId } from "../lib/id";
import { PostService } from "./posts";
import { CONFIG_KEYS } from "../types";
import { getSetting } from "./settings";
import type { Env, Post, PublishJob } from "../types";

/** 发布后任务类型。 */
export type PublishJobKind = "render_cache" | "export_markdown" | "refresh_feeds";

/** 全部发布后任务类型，顺序即投递顺序。 */
const PUBLISH_JOB_KINDS: readonly PublishJobKind[] = ["render_cache", "export_markdown", "refresh_feeds"];
/** 预览签名占位密钥标记。 */
const PLACEHOLDER_SECRET: string = "__CHANGE_ME__";

/**
 * 读取预览签名密钥。
 *
 * 密钥缺失或为占位值时不再降级为 `preview=dev` 常量签名（那等于把草稿公开），
 * 而是标记 usable=false，由调用方拒绝签发与校验。
 *
 * @param env Worker 环境绑定。
 * @returns 密钥与可用性标记。
 */
function previewSecret(env: Env): { secret: string; usable: boolean } {
  const raw: string = (env.PREVIEW_SIGNING_SECRET ?? "").trim();
  const usable: boolean = raw.length > 0 && raw !== PLACEHOLDER_SECRET;
  return { secret: usable ? raw : "", usable };
}

/**
 * 在 D1 写入一条发布任务记录，再投递到队列。
 *
 * @param env Worker 环境绑定。
 * @param postId 文章 ID。
 * @param kind 任务类型。
 */
async function enqueueJob(env: Env, postId: string, kind: PublishJobKind): Promise<void> {
  const now: string = new Date().toISOString();
  const job: PublishJob = {
    id: newId("job"),
    post_id: postId,
    kind,
    status: "pending",
    payload_json: JSON.stringify({ postId, kind }),
    attempts: 0,
  };
  await env.DB.prepare(
    "INSERT INTO publish_jobs (id, post_id, kind, status, payload_json, attempts, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(job.id, job.post_id, job.kind, job.status, job.payload_json, job.attempts, now, now)
    .run();
  await env.PUBLISH_QUEUE.send(job);
}

/** 发布服务，所有方法均为静态方法。 */
export class PublishService {
  /**
   * 发布文章：置为 published 并投递三类发布后任务。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @returns 发布后的文章。
   */
  static async publishPost(env: Env, id: string): Promise<Post> {
    const post: Post = await PostService.setStatus(env, id, "published");
    for (const kind of PUBLISH_JOB_KINDS) {
      await enqueueJob(env, id, kind);
    }
    return post;
  }

  /**
   * 下架文章：置回草稿，不投递发布任务。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @returns 下架后的文章。
   */
  static async unpublishPost(env: Env, id: string): Promise<Post> {
    return PostService.setStatus(env, id, "draft");
  }

  /**
   * 归档文章：置为 archived，不投递发布任务。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @returns 归档后的文章。
   */
  static async archivePost(env: Env, id: string): Promise<Post> {
    return PostService.setStatus(env, id, "archived");
  }

  /**
   * 生成草稿预览 URL（相对路径，形如 /posts/<slug>?preview=<signature>）。
   *
   * @param env Worker 环境绑定。
   * @param slug 文章 slug。
   * @returns 预览相对 URL。
   */
  static async previewUrl(env: Env, slug: string): Promise<string> {
    const context: { secret: string; usable: boolean } = previewSecret(env);
    if (!context.usable) {
      throw new AppError("PREVIEW_SIGNING_SECRET 未配置，无法生成预览链接", 503, "PREVIEW_NOT_CONFIGURED");
    }
    const signature: string = await hmacSign(context.secret, slug);
    return `/posts/${encodeURIComponent(slug)}?preview=${encodeURIComponent(signature)}`;
  }

  /**
   * 返回站点公开原点，供预览 URL 拼接绝对地址。
   *
   * @param env Worker 环境绑定。
   * @returns 公开原点字符串，末尾不含斜杠。
   */
  static async origin(env: Env): Promise<string> {
    const configured: string = await getSetting<string>(env, CONFIG_KEYS.SITE_ORIGIN, env.SITE_ORIGIN ?? "");
    const raw: string = configured.length > 0 ? configured : "https://example.invalid";
    return raw.replace(/\/+$/, "");
  }

  /**
   * 校验预览签名是否与 slug 匹配。
   *
   * @param env Worker 环境绑定。
   * @param slug 文章 slug。
   * @param preview 请求中的 preview 参数。
   * @returns 有效返回 true，否则 false。
   */
  static async verifyPreview(env: Env, slug: string, preview: string): Promise<boolean> {
    const context: { secret: string; usable: boolean } = previewSecret(env);
    if (!context.usable || preview.length === 0) {
      return false;
    }
    const expected: string = await hmacSign(context.secret, slug);
    return constantTimeEqual(expected, preview);
  }

  /**
   * 按 slug 读取文章，不存在时抛出 404 应用异常。
   *
   * @param env Worker 环境绑定。
   * @param slug 文章 slug。
   * @returns 文章与正文组合中的文章记录。
   */
  static async requirePostBySlug(env: Env, slug: string): Promise<Post> {
    const found = await PostService.getBySlug(env, slug);
    if (found === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    return found.post;
  }
}
