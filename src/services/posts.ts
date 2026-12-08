/**
 * 文章领域服务：草稿创建、正文读写、版本快照、状态流转与分页查询。
 *
 * 所有 SQL 均通过 D1 prepared statement 的 bind().all()/bind().run() 执行，
 * 时间字段统一使用 new Date().toISOString() 生成的 ISO 8601 UTC 字符串。
 * 每次内容更新都会向 post_versions 写入一条快照并推进 current_version_id。
 */

import { AppError } from "../lib/errors";
import { newId } from "../lib/id";
import { parseFrontmatter } from "../lib/frontmatter";
import { slugify } from "../lib/slug";
import { renderMarkdown } from "../render/markdown";
import type { Env, Post, PostContent, PostStatus } from "../types";

/** 创建草稿时的输入。 */
export interface CreatePostInput {
  /** 显式指定的 slug；省略时由标题生成。 */
  slug?: string;
  /** 文章标题。 */
  title: string;
  /** 文章摘要。 */
  summary?: string;
  /** Markdown 原文，内容真源。 */
  contentMd: string;
  /** 结构化 frontmatter 数据。 */
  frontmatter?: Record<string, unknown>;
  /** 标签列表，写入 frontmatter 的 tags 字段。 */
  tags?: string[];
}

/** 更新文章时的输入；未提供的字段保持原值。 */
export interface UpdatePostInput {
  /** 新的 slug。 */
  slug?: string;
  /** 新的标题。 */
  title?: string;
  /** 新的摘要。 */
  summary?: string;
  /** 新的 Markdown 原文。 */
  contentMd?: string;
  /** 新的 frontmatter 数据；省略时沿用现有值。 */
  frontmatter?: Record<string, unknown>;
  /** 新的标签列表；提供时覆盖现有 tags。 */
  tags?: string[];
  /** 本次变更说明，写入版本快照。 */
  changeNote?: string;
}

/** 文章列表查询条件。 */
export interface ListPostsOptions {
  /** 按状态过滤；省略时返回全部状态。 */
  status?: PostStatus;
  /** 页码，从 1 开始。 */
  page: number;
  /** 每页条数。 */
  pageSize: number;
  /** 关键词，匹配标题、摘要与 slug。 */
  keyword?: string;
  /** 标签，匹配 frontmatter 中的 tags 数组。 */
  tag?: string;
  /** 排序方式：默认按发布时间，updated 按更新时间。 */
  sort?: "published" | "updated";
}

/** 带标签的已发布文章，用于标签/归档页在内存中分组。 */
export interface TaggedPost {
  /** 文章主记录。 */
  post: Post;
  /** 文章标签（来自 frontmatter.tags）。 */
  tags: string[];
}

/** 文章及其当前正文的组合。 */
export interface PostWithContent {
  /** 文章主记录。 */
  post: Post;
  /** 文章当前正文。 */
  content: PostContent;
}

/** D1 posts 行结构。 */
export interface PostRow {
  id: string;
  slug: string;
  status: string;
  title: string;
  summary: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  current_version_id: string | null;
}

/** D1 post_content 行结构。 */
interface PostContentRow {
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  rendered_html: string;
  updated_at: string;
}

/** 允许的状态集合，用于运行时校验。 */
const VALID_STATUSES: readonly string[] = ["draft", "published", "archived"];

/**
 * 将 D1 posts 行转换为领域对象。
 *
 * @param row D1 行。
 * @returns Post 对象。
 */
export function postFromRow(row: PostRow): Post {
  return {
    id: row.id,
    slug: row.slug,
    status: row.status as PostStatus,
    title: row.title,
    summary: row.summary,
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    current_version_id: row.current_version_id,
  };
}

/**
 * 将 D1 post_content 行转换为领域对象。
 *
 * @param row D1 行。
 * @returns PostContent 对象。
 */
function contentFromRow(row: PostContentRow): PostContent {
  return {
    post_id: row.post_id,
    content_md: row.content_md,
    frontmatter_json: row.frontmatter_json,
    rendered_html: row.rendered_html,
    updated_at: row.updated_at,
  };
}

/**
 * 合并 frontmatter 与标签，生成 frontmatter_json。
 *
 * @param existing 现有 frontmatter JSON 字符串。
 * @param frontmatter 显式提供的数据；提供时作为合并起点。
 * @param tags 标签列表；提供时覆盖 tags 字段。
 * @returns 序列化后的 JSON 字符串。
 */
function mergeFrontmatter(
  existing: string,
  frontmatter?: Record<string, unknown>,
  tags?: string[],
): string {
  let data: Record<string, unknown> = {};
  if (frontmatter !== undefined) {
    data = { ...frontmatter };
  } else {
    try {
      const parsed: unknown = JSON.parse(existing);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = {};
    }
  }
  if (tags !== undefined) {
    data.tags = tags;
  }
  return JSON.stringify(data);
}

/**
 * 根据 Markdown 原文生成缓存的 rendered_html。
 *
 * @param contentMd Markdown 原文。
 * @returns HTML 字符串。
 */
function renderBody(contentMd: string): string {
  return renderMarkdown(parseFrontmatter(contentMd).content);
}

/**
 * 为文章分配唯一 slug；冲突时依次追加 -2、-3。
 *
 * @param env Worker 环境绑定。
 * @param desired 期望的 slug 或标题。
 * @param fallback desired 归一化后为空时的兜底文本，通常是标题。
 * @param excludeId 需要排除的文章 ID，用于更新场景。
 * @returns 未被占用的 slug。
 */
async function ensureUniqueSlug(env: Env, desired: string, fallback?: string, excludeId?: string): Promise<string> {
  // desired 为空时先退回标题再退回随机后缀：空 slug 不应悄悄变成不可读的 post-xxxxxxxx。
  const base: string = slugify(desired) || slugify(fallback ?? "") || `post-${crypto.randomUUID().slice(0, 8)}`;
  let candidate: string = base;
  let suffix: number = 2;
  while (true) {
    const result = await env.DB.prepare("SELECT id FROM posts WHERE slug = ?")
      .bind(candidate)
      .all<{ id: string }>();
    const conflict: boolean = result.results.some((row: { id: string }): boolean => row.id !== excludeId);
    if (!conflict) {
      return candidate;
    }
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

/**
 * 判断 D1 错误是否为 slug 唯一约束冲突。
 *
 * 两个并发请求可能同时通过 ensureUniqueSlug 的查重，随后撞上 idx_posts_slug；
 * 这种情况下重新分配 slug 重试即可，不应把 500 抛给用户。
 *
 * @param error 抛出值。
 * @returns 是唯一约束冲突时返回 true。
 */
function isSlugConflict(error: unknown): boolean {
  const message: string = error instanceof Error ? error.message : String(error);
  return /UNIQUE constraint failed: posts\.slug/i.test(message);
}

/** 文章领域服务对象，所有方法均为静态方法。 */
export class PostService {
  /**
   * 创建草稿，并同步写入正文与首版快照。
   *
   * @param env Worker 环境绑定。
   * @param input 创建输入。
   * @returns 新建的文章。
   */
  static async createDraft(env: Env, input: CreatePostInput): Promise<Post> {
    const now: string = new Date().toISOString();
    const id: string = newId("post");
    let slug: string = await ensureUniqueSlug(env, input.slug ?? input.title, input.title);
    const frontmatterJson: string = mergeFrontmatter("{}", input.frontmatter, input.tags);
    const renderedHtml: string = renderBody(input.contentMd);

    const versionId: string = newId("ver");
    // 三次写入必须原子完成：任一步失败都会留下 current_version_id 悬空的半成品。
    // slug 唯一约束可能与并发请求冲突，此时换一个后缀重试，而不是把 500 抛给用户。
    for (let attempt: number = 1; ; attempt += 1) {
      try {
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO posts (id, slug, status, title, summary, published_at, created_at, updated_at, current_version_id) " +
              "VALUES (?, ?, 'draft', ?, ?, NULL, ?, ?, ?)",
          ).bind(id, slug, input.title, input.summary ?? "", now, now, versionId),
          env.DB.prepare(
            "INSERT INTO post_content (post_id, content_md, frontmatter_json, rendered_html, updated_at) VALUES (?, ?, ?, ?, ?)",
          ).bind(id, input.contentMd, frontmatterJson, renderedHtml, now),
          env.DB.prepare(
            "INSERT INTO post_versions (id, post_id, content_md, frontmatter_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          ).bind(versionId, id, input.contentMd, frontmatterJson, "Initial draft", now),
        ]);
        break;
      } catch (error) {
        if (!isSlugConflict(error) || attempt >= 5) {
          throw error;
        }
        slug = `${slug}-${attempt + 1}`;
      }
    }

    const created: PostWithContent | null = await PostService.getById(env, id);
    if (created === null) {
      throw new AppError("Failed to create draft", 500, "CREATE_FAILED");
    }
    return created.post;
  }

  /**
   * 按 slug 查询文章及正文。
   *
   * @param env Worker 环境绑定。
   * @param slug URL 友好标识。
   * @returns 文章与正文；不存在时返回 null。
   */
  static async getBySlug(env: Env, slug: string): Promise<PostWithContent | null> {
    const result = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).all<PostRow>();
    if (result.results.length === 0) {
      return null;
    }
    const post: Post = postFromRow(result.results[0]);
    return PostService.loadContent(env, post);
  }

  /**
   * 按 ID 查询文章及正文。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @returns 文章与正文；不存在时返回 null。
   */
  static async getById(env: Env, id: string): Promise<PostWithContent | null> {
    const result = await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).all<PostRow>();
    if (result.results.length === 0) {
      return null;
    }
    const post: Post = postFromRow(result.results[0]);
    return PostService.loadContent(env, post);
  }

  /**
   * 分页查询文章列表。
   *
   * @param env Worker 环境绑定。
   * @param options 查询条件。
   * @returns 文章数组与总数。
   */
  /**
   * 一次查询取回全部已发布文章及其正文，供标签页/归档页在内存中过滤与分组。
   *
   * 原先每篇文章再单独 getById 一次，N 篇文章产生 N+1 次 D1 往返；
   * Workers 单请求子请求上限会直接击穿。
   *
   * @param env Worker 环境绑定。
   * @returns 文章与正文组合数组，按发布时间倒序。
   */
  static async listPublishedWithContent(env: Env): Promise<PostWithContent[]> {
    const posts = await env.DB.prepare(
      "SELECT * FROM posts WHERE status = 'published' ORDER BY published_at DESC, created_at DESC",
    ).all<PostRow>();
    const contents = await env.DB.prepare(
      "SELECT post_id, content_md, frontmatter_json, rendered_html, updated_at FROM post_content",
    ).all<PostContentRow>();
    const byPostId: Map<string, PostContentRow> = new Map();
    for (const row of contents.results) {
      byPostId.set(row.post_id, row);
    }
    return posts.results.map((row: PostRow): PostWithContent => {
      const post: Post = postFromRow(row);
      const contentRow: PostContentRow | undefined = byPostId.get(post.id);
      const content: PostContent = contentRow === undefined
        ? { post_id: post.id, content_md: "", frontmatter_json: "{}", rendered_html: "", updated_at: post.created_at }
        : contentFromRow(contentRow);
      return { post, content };
    });
  }

  static async listPosts(env: Env, options: ListPostsOptions): Promise<{ items: Post[]; total: number }> {
    const page: number = Math.max(1, Math.floor(options.page));
    const pageSize: number = Math.min(10000, Math.max(1, Math.floor(options.pageSize)));
    const offset: number = (page - 1) * pageSize;

    // 动态拼装 WHERE：状态、关键词、标签三个条件可任意组合。
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (options.status !== undefined) {
      conditions.push("status = ?");
      params.push(options.status);
    }
    const keyword: string = (options.keyword ?? "").trim();
    if (keyword.length > 0) {
      // 标题、摘要、slug 任一命中即可；LIKE 通配符由参数值承载。
      conditions.push("(title LIKE ? OR summary LIKE ? OR slug LIKE ?)");
      const pattern: string = `%${keyword}%`;
      params.push(pattern, pattern, pattern);
    }
    if (options.tag !== undefined && options.tag.trim().length > 0) {
      // 标签存在 frontmatter_json 中，用 JSON 路径匹配，避免额外关联表。
      conditions.push("id IN (SELECT post_id FROM post_content WHERE frontmatter_json LIKE ?)");
      params.push(`%"${options.tag.trim()}"%`);
    }
    const where: string = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;

    const countResult = await env.DB.prepare(`SELECT COUNT(*) AS total FROM posts${where}`)
      .bind(...params)
      .all<{ total: number }>();
    const total: number = countResult.results[0]?.total ?? 0;

    const order: string = options.sort === "updated"
      ? "updated_at DESC"
      : "published_at DESC, created_at DESC";
    const listResult = await env.DB.prepare(
      `SELECT * FROM posts${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
      .bind(...params, pageSize, offset)
      .all<PostRow>();

    return { items: listResult.results.map(postFromRow), total };
  }

  /**
   * 更新文章正文或元数据，并写入一条新的版本快照。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @param input 更新输入。
   * @returns 更新后的文章。
   */
  static async updatePost(env: Env, id: string, input: UpdatePostInput): Promise<Post> {
    const existing: PostWithContent | null = await PostService.getById(env, id);
    if (existing === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }

    const now: string = new Date().toISOString();
    const slug: string = input.slug === undefined
      ? existing.post.slug
      : await ensureUniqueSlug(env, input.slug, input.title ?? existing.post.title, id);
    const title: string = input.title ?? existing.post.title;
    const summary: string = input.summary ?? existing.post.summary;
    const contentMd: string = input.contentMd ?? existing.content.content_md;
    const frontmatterJson: string = mergeFrontmatter(
      existing.content.frontmatter_json,
      input.frontmatter,
      input.tags,
    );
    const renderedHtml: string = renderBody(contentMd);

    // 内容与元数据都没变时不写版本：编辑器的保存/预览/发布都会调用本方法，
    // 无条件写快照会让版本历史被无意义的重复项淹没。
    const unchanged: boolean =
      contentMd === existing.content.content_md && frontmatterJson === existing.content.frontmatter_json;
    const versionId: string | null = unchanged ? null : newId("ver");

    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        "UPDATE posts SET slug = ?, title = ?, summary = ?, updated_at = ?" +
          (versionId === null ? "" : ", current_version_id = ?") +
          " WHERE id = ?",
      ).bind(
        ...(versionId === null
          ? [slug, title, summary, now, id]
          : [slug, title, summary, now, versionId, id]),
      ),
      env.DB.prepare(
        "UPDATE post_content SET content_md = ?, frontmatter_json = ?, rendered_html = ?, updated_at = ? WHERE post_id = ?",
      ).bind(contentMd, frontmatterJson, renderedHtml, now, id),
    ];
    if (versionId !== null) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO post_versions (id, post_id, content_md, frontmatter_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(versionId, id, contentMd, frontmatterJson, input.changeNote ?? "", now),
      );
    }
    await env.DB.batch(statements);

    const updated: PostWithContent | null = await PostService.getById(env, id);
    if (updated === null) {
      throw new AppError("Failed to update article", 500, "UPDATE_FAILED");
    }
    return updated.post;
  }

  /**
   * 删除文章及其正文、版本快照等从属数据。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   */
  static async deletePost(env: Env, id: string): Promise<void> {
    const existing: PostWithContent | null = await PostService.getById(env, id);
    if (existing === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM post_versions WHERE post_id = ?").bind(id),
      env.DB.prepare("DELETE FROM post_content WHERE post_id = ?").bind(id),
      env.DB.prepare("DELETE FROM comments WHERE post_id = ?").bind(id),
      env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id),
    ]);
  }

  /**
   * 变更文章生命周期状态；首次发布时写入 published_at。
   *
   * @param env Worker 环境绑定。
   * @param id 文章 ID。
   * @param status 目标状态。
   * @returns 更新后的文章。
   */
  static async setStatus(env: Env, id: string, status: PostStatus): Promise<Post> {
    const existing: PostWithContent | null = await PostService.getById(env, id);
    if (existing === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    if (!VALID_STATUSES.includes(status)) {
      throw new AppError("Invalid post status", 400, "INVALID_STATUS");
    }

    const now: string = new Date().toISOString();
    let publishedAt: string | null = existing.post.published_at;
    if (status === "published" && publishedAt === null) {
      publishedAt = now;
    }
    if (status === "draft") {
      publishedAt = null;
    }

    await env.DB.prepare("UPDATE posts SET status = ?, published_at = ?, updated_at = ? WHERE id = ?")
      .bind(status, publishedAt, now, id)
      .run();

    const updated: PostWithContent | null = await PostService.getById(env, id);
    if (updated === null) {
      throw new AppError("Failed to update status", 500, "STATUS_UPDATE_FAILED");
    }
    return updated.post;
  }

  /**
   * 读取文章正文，缺失时返回结构完整的空正文。
   *
   * @param env Worker 环境绑定。
   * @param post 文章主记录。
   * @returns 文章与正文组合。
   */
  private static async loadContent(env: Env, post: Post): Promise<PostWithContent> {
    const result = await env.DB.prepare(
      "SELECT post_id, content_md, frontmatter_json, rendered_html, updated_at FROM post_content WHERE post_id = ?",
    )
      .bind(post.id)
      .all<PostContentRow>();

    const content: PostContent = result.results.length > 0
      ? contentFromRow(result.results[0])
      : { post_id: post.id, content_md: "", frontmatter_json: "{}", rendered_html: "", updated_at: post.created_at };

    return { post, content };
  }
}
