/**
 * 站内搜索服务：用 D1 LIKE 在已发布文章的标题、摘要与正文 Markdown 上做模糊匹配。
 *
 * 仅查询 status=published；结果按发布时间倒序，最多 20 条。
 * 查询词首尾空白裁剪，空查询返回空数组；LIKE 中的 % 与 _ 被转义，
 * 通过 ESCAPE '\' 保证用户输入按字面量匹配。
 */

import { parseFrontmatter } from "../lib/frontmatter";
import type { Env, Post } from "../types";
import { postFromRow } from "./posts";

/** 搜索结果上限。 */
const SEARCH_LIMIT: number = 20;

/** 单条搜索结果：文章与匹配的正文摘要。 */
export interface SearchResult {
  /** 命中的文章。 */
  post: Post;
  /** 由正文 Markdown 生成的纯文本摘要（最多 200 字符）。 */
  summary: string;
}

/** 搜索 JOIN 查询返回的行。 */
interface SearchRow {
  /** 文章 ID。 */
  id: string;
  /** URL 友好标识。 */
  slug: string;
  /** 生命周期状态。 */
  status: string;
  /** 标题。 */
  title: string;
  /** 摘要。 */
  summary: string;
  /** 发布时间。 */
  published_at: string | null;
  /** 创建时间。 */
  created_at: string;
  /** 更新时间。 */
  updated_at: string;
  /** 当前版本 ID。 */
  current_version_id: string | null;
  /** 命中的正文 Markdown。 */
  content_md: string;
}

/**
 * 转义 LIKE 查询中的特殊字符。
 *
 * @param input 原始查询词。
 * @returns 转义后的查询词。
 */
function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (character: string): string => `\\${character}`);
}

/**
 * 从 Markdown 生成简短纯文本摘要。
 *
 * @param markdown 正文 Markdown。
 * @param fallback 文章结构化摘要；当正文为空时使用。
 * @returns 最多 200 字符的摘要。
 */
function buildSummary(markdown: string, fallback: string): string {
  const body: string = parseFrontmatter(markdown).content;
  const text: string = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const source: string = text.length > 0 ? text : fallback;
  return source.slice(0, 200);
}

/**
 * 搜索已发布文章。
 *
 * @param env Worker 环境绑定。
 * @param query 搜索关键词。
 * @returns 命中结果数组，最多 20 条。
 */
export async function searchPosts(env: Env, query: string): Promise<SearchResult[]> {
  const keyword: string = query.trim();
  if (keyword.length === 0) {
    return [];
  }
  const pattern: string = `%${escapeLike(keyword)}%`;
  const rows = await env.DB.prepare(
    "SELECT p.id, p.slug, p.status, p.title, p.summary, p.published_at, p.created_at, " +
      "p.updated_at, p.current_version_id, c.content_md " +
      "FROM posts p INNER JOIN post_content c ON c.post_id = p.id " +
      "WHERE p.status = 'published' AND (p.title LIKE ? ESCAPE '\\' " +
      "OR p.summary LIKE ? ESCAPE '\\' OR c.content_md LIKE ? ESCAPE '\\') " +
      "ORDER BY p.published_at DESC, p.created_at DESC LIMIT ?",
  )
    .bind(pattern, pattern, pattern, SEARCH_LIMIT)
    .all<SearchRow>();

  return rows.results.map((row: SearchRow): SearchResult => ({
    post: postFromRow(row),
    summary: buildSummary(row.content_md, row.summary),
  }));
}
