/**
 * 留言领域服务：列表查询、访客提交、审核通过、隐藏与删除。
 *
 * 是否启用由 settings 的 modules.comments.enabled 决定，审核模式由
 * modules.comments.review_mode 决定："auto" 时新留言直接 approved，其余
 * （含默认 manual）均为 pending。所有状态流转只更新 comments.status，
 * 历史记录不物理删除，delete 操作落为 status='deleted'。
 */

import { AppError } from "../../lib/errors";
import { newId } from "../../lib/id";
import { getSetting, isModuleEnabled } from "../../services/settings";
import type { Comment, CommentStatus, Env } from "../../types";

/** 审核模式配置键。 */
const REVIEW_MODE_KEY: string = "modules.comments.review_mode";
/** 自动通过模式取值。 */
const REVIEW_MODE_AUTO: string = "auto";

/** 留言列表查询条件。 */
export interface ListCommentsOptions {
  /** 按状态过滤；省略时返回全部状态。 */
  status?: CommentStatus;
  /** 按所属文章过滤。 */
  postId?: string;
  /** 关键词，匹配作者名与正文。 */
  keyword?: string;
  /** 每页条数；省略时不限，保持既有调用方行为。 */
  limit?: number;
  /** 偏移量；与 limit 配合分页。 */
  offset?: number;
}

/** 访客提交留言的输入。 */
export interface CreateCommentInput {
  /** 所属文章 ID。 */
  postId: string;
  /** 父评论 ID；顶层留言为 null。 */
  parentId?: string | null;
  /** 评论者名称。 */
  authorName: string;
  /** 评论者邮箱。 */
  authorEmail: string;
  /** 评论正文。 */
  content: string;
}

/** D1 comments 行结构。 */
interface CommentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  author_name: string;
  author_email: string;
  content: string;
  status: string;
  created_at: string;
}

/** 允许的状态集合。 */
const VALID_STATUSES: readonly CommentStatus[] = ["pending", "approved", "spam", "deleted"];

/**
 * 将 D1 comments 行转换为领域对象。
 *
 * @param row D1 行。
 * @returns Comment 对象。
 */
/**
 * 对外（公开 API、前台渲染）用的留言视图：不包含作者邮箱。
 *
 * author_email 只在管理端列表中保留；公开端点原先原样返回，属隐私泄露。
 *
 * @param comment 完整留言对象。
 * @returns 去掉 author_email 的副本。
 */
export function publicComment(comment: Comment): Omit<Comment, "author_email"> {
  const { author_email: _authorEmail, ...rest } = comment;
  return rest;
}

function commentFromRow(row: CommentRow): Comment {
  return {
    id: row.id,
    post_id: row.post_id,
    parent_id: row.parent_id,
    author_name: row.author_name,
    author_email: row.author_email,
    content: row.content,
    status: row.status as CommentStatus,
    created_at: row.created_at,
  };
}

/** 留言领域服务对象，所有方法均为静态方法。 */
export class CommentService {
  /**
   * 按文章列出留言，可按状态过滤。
   *
   * @param env Worker 环境绑定。
   * @param postId 文章 ID。
   * @param options 查询条件。
   * @returns 留言数组，按创建时间倒序。
   */
  static async listByPost(
    env: Env,
    postId: string,
    options: ListCommentsOptions = {},
  ): Promise<Comment[]> {
    let sql: string =
      "SELECT id, post_id, parent_id, author_name, author_email, content, status, created_at " +
      "FROM comments WHERE post_id = ?";
    const params: (string | number)[] = [postId];
    if (options.status !== undefined) {
      sql += " AND status = ?";
      params.push(options.status);
    }
    sql += " ORDER BY created_at DESC, rowid DESC";
    const result = await env.DB.prepare(sql).bind(...params).all<CommentRow>();
    return result.results.map(commentFromRow);
  }

  /**
   * 列出全部留言，可按状态过滤，供管理端使用。
   *
   * @param env Worker 环境绑定。
   * @param options 查询条件。
   * @returns 留言数组，按创建时间倒序。
   */
  static async listAll(env: Env, options: ListCommentsOptions = {}): Promise<Comment[]> {
    let sql: string =
      "SELECT id, post_id, parent_id, author_name, author_email, content, status, created_at FROM comments";
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (options.status !== undefined) {
      conditions.push("status = ?");
      params.push(options.status);
    }
    if (options.postId !== undefined && options.postId.trim().length > 0) {
      conditions.push("post_id = ?");
      params.push(options.postId.trim());
    }
    const keyword: string = (options.keyword ?? "").trim();
    if (keyword.length > 0) {
      conditions.push("(author_name LIKE ? OR content LIKE ?)");
      const pattern: string = `%${keyword}%`;
      params.push(pattern, pattern);
    }
    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(" AND ")}`;
    }
    sql += " ORDER BY created_at DESC, rowid DESC";
    if (options.limit !== undefined) {
      sql += " LIMIT ? OFFSET ?";
      params.push(Math.max(1, Math.floor(options.limit)), Math.max(0, Math.floor(options.offset ?? 0)));
    }
    const result = await env.DB.prepare(sql).bind(...params).all<CommentRow>();
    return result.results.map(commentFromRow);
  }

  /**
   * 统计留言数量，条件与 listAll 一致。
   *
   * @param env Worker 环境绑定。
   * @param options 查询条件；limit/offset 会被忽略。
   * @returns 总条数。
   */
  static async count(env: Env, options: ListCommentsOptions = {}): Promise<number> {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (options.status !== undefined) {
      conditions.push("status = ?");
      params.push(options.status);
    }
    if (options.postId !== undefined && options.postId.trim().length > 0) {
      conditions.push("post_id = ?");
      params.push(options.postId.trim());
    }
    const keyword: string = (options.keyword ?? "").trim();
    if (keyword.length > 0) {
      conditions.push("(author_name LIKE ? OR content LIKE ?)");
      const pattern: string = `%${keyword}%`;
      params.push(pattern, pattern);
    }
    const where: string = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
    const row = await env.DB.prepare(`SELECT COUNT(*) AS total FROM comments${where}`)
      .bind(...params)
      .first<{ total: number }>();
    return row?.total ?? 0;
  }

  /**
   * 访客提交留言：模块停用返回 403，按审核模式决定初始状态。
   *
   * @param env Worker 环境绑定。
   * @param input 提交输入。
   * @returns 新建的留言。
   */
  static async create(env: Env, input: CreateCommentInput): Promise<Comment> {
    const enabled: boolean = await isModuleEnabled(env, "comments");
    if (!enabled) {
      throw new AppError("Comments module is disabled", 403, "COMMENTS_DISABLED");
    }
    const authorName: string = input.authorName.trim();
    const content: string = input.content.trim();
    if (authorName.length === 0 || content.length === 0) {
      throw new AppError("Author name and content are required", 400, "INVALID_COMMENT");
    }
    if (input.postId.length === 0) {
      throw new AppError("Post id is required", 400, "INVALID_POST_ID");
    }
    const post = await env.DB.prepare("SELECT id, status FROM posts WHERE id = ?")
      .bind(input.postId)
      .all<{ id: string; status: string }>();
    const postRow = post.results[0];
    if (postRow === undefined) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    // 草稿与归档文章的留言永远展示不出来，接受提交只会制造不可见记录与存在性预言机。
    if (postRow.status !== "published") {
      throw new AppError("Comments are only accepted on published articles", 400, "POST_NOT_PUBLISHED");
    }
    const parentId: string | null = input.parentId ?? null;
    if (parentId !== null) {
      const parent = await env.DB.prepare("SELECT post_id FROM comments WHERE id = ?")
        .bind(parentId)
        .all<{ post_id: string }>();
      if (parent.results[0]?.post_id !== input.postId) {
        throw new AppError("Parent comment does not belong to this article", 400, "INVALID_PARENT");
      }
    }
    const reviewMode: string = await getSetting<string>(env, REVIEW_MODE_KEY, "manual");
    const status: CommentStatus = reviewMode === REVIEW_MODE_AUTO ? "approved" : "pending";
    const now: string = new Date().toISOString();
    const id: string = newId("cmt");
    await env.DB.prepare(
      "INSERT INTO comments (id, post_id, parent_id, author_name, author_email, content, status, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        id,
        input.postId,
        parentId,
        authorName,
        input.authorEmail.trim(),
        content,
        status,
        now,
      )
      .run();
    const result = await env.DB.prepare(
      "SELECT id, post_id, parent_id, author_name, author_email, content, status, created_at FROM comments WHERE id = ?",
    )
      .bind(id)
      .all<CommentRow>();
    return commentFromRow(result.results[0]);
  }

  /**
   * 将指定留言置为 approved。
   *
   * @param env Worker 环境绑定。
   * @param id 留言 ID。
   * @returns 更新后的留言。
   */
  static async approve(env: Env, id: string): Promise<Comment> {
    return CommentService.setStatus(env, id, "approved");
  }

  /**
   * 将指定留言隐藏（置为 spam，公开列表不再返回）。
   *
   * @param env Worker 环境绑定。
   * @param id 留言 ID。
   * @returns 更新后的留言。
   */
  static async hide(env: Env, id: string): Promise<Comment> {
    return CommentService.setStatus(env, id, "spam");
  }

  /**
   * 将指定留言标记为已删除。
   *
   * @param env Worker 环境绑定。
   * @param id 留言 ID。
   * @returns 更新后的留言。
   */
  static async delete(env: Env, id: string): Promise<Comment> {
    return CommentService.setStatus(env, id, "deleted");
  }

  /**
   * 变更留言状态并回读。
   *
   * @param env Worker 环境绑定。
   * @param id 留言 ID。
   * @param status 目标状态。
   * @returns 更新后的留言。
   */
  private static async setStatus(env: Env, id: string, status: CommentStatus): Promise<Comment> {
    if (!VALID_STATUSES.includes(status)) {
      throw new AppError("Invalid comment status", 400, "INVALID_STATUS");
    }
    const result = await env.DB.prepare(
      "SELECT id FROM comments WHERE id = ?",
    )
      .bind(id)
      .all<{ id: string }>();
    if (result.results.length === 0) {
      throw new AppError("Comment not found", 404, "COMMENT_NOT_FOUND");
    }
    await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
    const updated = await env.DB.prepare(
      "SELECT id, post_id, parent_id, author_name, author_email, content, status, created_at FROM comments WHERE id = ?",
    )
      .bind(id)
      .all<CommentRow>();
    return commentFromRow(updated.results[0]);
  }
}
