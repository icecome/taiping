/**
 * 公开留言路由。
 *
 * - POST /api/comments        访客提交留言（模块停用时返回 403）。
 * - GET  /api/comments?postId=... 仅返回 status=approved 的留言。
 * 未匹配路径返回 null，交由入口继续分派。响应格式遵循 {code,data,message}。
 */

import { clientKey } from "../lib/auth";
import { AppError } from "../lib/errors";
import { hitCounter } from "../lib/kv";
import { json, jsonError, jsonFromError } from "../lib/response";
import { CommentService, publicComment } from "../modules/comments/service";
import type { CreateCommentInput } from "../modules/comments/service";
import { isModuleEnabled } from "../services/settings";
import type { Env } from "../types";

/** 单 IP 每窗口允许提交的留言数。 */
const COMMENT_LIMIT_PER_WINDOW: number = 5;
/** 留言限流窗口（秒）。 */
const COMMENT_WINDOW_SECONDS: number = 10 * 60;

/**
 * 校验并归一化访客输入的字段长度。
 *
 * 上限取值参考常见留言板：昵称 64、邮箱 254（RFC 5321 上限）、正文 5000。
 * 超限返回 400 而不是截断，避免用户提交后内容被静默改写。
 *
 * @param field 字段名，用于错误提示。
 * @param value 已裁剪空白的值。
 * @param max 最大长度。
 * @returns 校验通过时返回原值。
 * @throws AppError 400 超出长度限制。
 */
function limitLength(field: string, value: string, max: number): string {
  if (value.length > max) {
    throw new AppError(`${field} exceeds ${max} characters`, 400, "INVALID_INPUT");
  }
  return value;
}

/**
 * 公开留言路由分派入口。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 命中时返回 Response，未命中返回 null。
 */
export async function handleComments(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  const path: string = url.pathname;
  if (path !== "/api/comments") {
    return null;
  }
  if (request.method !== "POST" && request.method !== "GET") {
    return jsonError("Method not allowed", 405, 40500);
  }

  try {
    if (request.method === "POST") {
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = await request.json();
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new Error("Invalid body");
        }
        body = parsed as Record<string, unknown>;
      } catch {
        return jsonError("Invalid JSON body", 400, 40000);
      }
      const postId: unknown = body.postId;
      const authorName: unknown = body.authorName;
      const content: unknown = body.content;
      if (typeof postId !== "string" || typeof authorName !== "string" || typeof content !== "string") {
        return jsonError("postId, authorName and content are required", 400, 40000);
      }
      const input: CreateCommentInput = {
        postId: limitLength("postId", postId, 128),
        authorName: limitLength("authorName", authorName.trim(), 64),
        authorEmail: limitLength(
          "authorEmail",
          typeof body.authorEmail === "string" ? body.authorEmail.trim() : "",
          254,
        ),
        content: limitLength("content", content.trim(), 5000),
        parentId:
          typeof body.parentId === "string" && body.parentId.trim().length > 0
            ? limitLength("parentId", body.parentId.trim(), 128)
            : null,
      };
      if (!(await isModuleEnabled(env, "comments"))) {
        return jsonError("Comments module is disabled", 403, 40300);
      }
      const hits: number = await hitCounter(env, `rl:comment:${clientKey(request)}`, COMMENT_WINDOW_SECONDS);
      if (hits > COMMENT_LIMIT_PER_WINDOW) {
        return jsonError("Too many requests", 429, 42900);
      }
      const created = await CommentService.create(env, input);
      return json(publicComment(created), 201);
    }

    if (!(await isModuleEnabled(env, "comments"))) {
      return jsonError("Comments module is disabled", 403, 40300);
    }
    const postId: string | null = url.searchParams.get("postId");
    if (postId === null || postId.length === 0) {
      return jsonError("postId is required", 400, 40000);
    }
    const approved = await CommentService.listByPost(env, postId, { status: "approved" });
    return json(approved.map(publicComment));
  } catch (error) {
    return jsonFromError(error);
  }
}
