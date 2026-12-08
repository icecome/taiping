/**
 * 特殊页面服务：独立页面（关于、友链、隐私政策等）的增删改查与导航。
 *
 * 与 posts 的区别：页面不进入文章列表、RSS、sitemap 的文章条目，
 * 也不参与标签与归档；只通过 /p/:slug 访问，可选择性出现在站点导航。
 */

import { newId } from "../lib/id";
import { renderMarkdown } from "../render/markdown";
import type { Env } from "../types";

/** 页面状态。 */
export type PageStatus = "draft" | "published" | "archived";

/** 合法页面状态集合。 */
export const VALID_PAGE_STATUSES: readonly PageStatus[] = ["draft", "published", "archived"];

/** 页面记录。 */
export interface PageRecord {
  id: string;
  slug: string;
  title: string;
  content_md: string;
  rendered_html: string;
  status: PageStatus;
  summary: string;
  show_in_nav: number;
  nav_order: number;
  allow_comments: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 导航项记录。 */
export interface NavItem {
  id: string;
  label: string;
  target: string;
  kind: "page" | "link";
  sort_order: number;
  is_external: number;
  visible: number;
  created_at: string;
}

/** 新建页面输入。 */
export interface CreatePageInput {
  title: string;
  slug?: string;
  summary?: string;
  contentMd?: string;
  showInNav?: boolean;
  navOrder?: number;
  allowComments?: boolean;
}

/** 更新页面输入。 */
export interface UpdatePageInput {
  title?: string;
  slug?: string;
  summary?: string;
  contentMd?: string;
  status?: PageStatus;
  showInNav?: boolean;
  navOrder?: number;
  allowComments?: boolean;
}

/**
 * 把 slug 归一化为 URL 安全形式。
 *
 * 允许中文与字母数字，其余字符折叠为连字符；空结果回退到 id 派生值。
 *
 * @param raw 原始 slug 或标题。
 * @param fallback 归一化后为空时使用的回退值。
 * @returns 归一化后的 slug。
 */
export function normalizePageSlug(raw: string, fallback: string): string {
  const trimmed: string = raw.trim().toLowerCase();
  const collapsed: string = trimmed
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return collapsed.length > 0 ? collapsed.slice(0, 128) : fallback;
}

/** 页面服务，所有方法均为静态方法。 */
export class PageService {
  /**
   * 列出页面，可按状态过滤。
   *
   * @param env Worker 环境绑定。
   * @param status 可选状态过滤。
   * @returns 页面数组，按更新时间倒序。
   */
  static async list(env: Env, status?: PageStatus): Promise<PageRecord[]> {
    const sql: string =
      "SELECT id, slug, title, content_md, rendered_html, status, summary, show_in_nav, nav_order, " +
      "allow_comments, published_at, created_at, updated_at FROM pages" +
      (status === undefined ? "" : " WHERE status = ?") +
      " ORDER BY updated_at DESC";
    const statement = env.DB.prepare(sql);
    const bound = status === undefined ? statement : statement.bind(status);
    const result = await bound.all<PageRecord>();
    return result.results;
  }

  /**
   * 按 slug 读取页面。
   *
   * @param env Worker 环境绑定。
   * @param slug 页面 slug。
   * @returns 页面或 null。
   */
  static async getBySlug(env: Env, slug: string): Promise<PageRecord | null> {
    return await env.DB.prepare(
      "SELECT id, slug, title, content_md, rendered_html, status, summary, show_in_nav, nav_order, " +
        "allow_comments, published_at, created_at, updated_at FROM pages WHERE slug = ?",
    )
      .bind(slug)
      .first<PageRecord>();
  }

  /**
   * 按 id 读取页面。
   *
   * @param env Worker 环境绑定。
   * @param id 页面 ID。
   * @returns 页面或 null。
   */
  static async getById(env: Env, id: string): Promise<PageRecord | null> {
    return await env.DB.prepare(
      "SELECT id, slug, title, content_md, rendered_html, status, summary, show_in_nav, nav_order, " +
        "allow_comments, published_at, created_at, updated_at FROM pages WHERE id = ?",
    )
      .bind(id)
      .first<PageRecord>();
  }

  /**
   * 创建草稿页面。
   *
   * slug 冲突时追加短后缀，避免覆盖已有页面。
   *
   * @param env Worker 环境绑定。
   * @param input 页面输入。
   * @returns 新建的页面。
   */
  static async create(env: Env, input: CreatePageInput): Promise<PageRecord> {
    const id: string = newId("page");
    const base: string = normalizePageSlug(input.slug ?? input.title, id.slice(-8));
    const slug: string = await PageService.uniqueSlug(env, base, "");
    const now: string = new Date().toISOString();
    const contentMd: string = input.contentMd ?? "";
    await env.DB.prepare(
      "INSERT INTO pages (id, slug, title, content_md, rendered_html, status, summary, show_in_nav, " +
        "nav_order, allow_comments, published_at, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, NULL, ?, ?)",
    )
      .bind(
        id,
        slug,
        input.title,
        contentMd,
        renderMarkdown(contentMd),
        input.summary ?? "",
        input.showInNav === true ? 1 : 0,
        input.navOrder ?? 0,
        input.allowComments === true ? 1 : 0,
        now,
        now,
      )
      .run();
    const created = await PageService.getById(env, id);
    if (created === null) {
      throw new Error("Page create failed");
    }
    return created;
  }

  /**
   * 更新页面。
   *
   * 正文变更时同步重渲染 HTML；切到 published 时补发布时间。
   *
   * @param env Worker 环境绑定。
   * @param id 页面 ID。
   * @param input 更新输入。
   * @returns 更新后的页面。
   */
  static async update(env: Env, id: string, input: UpdatePageInput): Promise<PageRecord> {
    const current = await PageService.getById(env, id);
    if (current === null) {
      throw new Error("Page not found");
    }
    const title: string = input.title ?? current.title;
    const summary: string = input.summary ?? current.summary;
    const contentMd: string = input.contentMd ?? current.content_md;
    const status: PageStatus = input.status ?? current.status;
    let slug: string = current.slug;
    if (typeof input.slug === "string" && input.slug.trim().length > 0) {
      slug = await PageService.uniqueSlug(env, normalizePageSlug(input.slug, current.slug), id);
    }
    const publishedAt: string | null =
      status === "published" ? (current.published_at ?? new Date().toISOString()) : null;
    await env.DB.prepare(
      "UPDATE pages SET slug = ?, title = ?, content_md = ?, rendered_html = ?, status = ?, summary = ?, " +
        "show_in_nav = ?, nav_order = ?, allow_comments = ?, published_at = ?, updated_at = ? WHERE id = ?",
    )
      .bind(
        slug,
        title,
        contentMd,
        renderMarkdown(contentMd),
        status,
        summary,
        input.showInNav === undefined ? current.show_in_nav : input.showInNav ? 1 : 0,
        input.navOrder ?? current.nav_order,
        input.allowComments === undefined ? current.allow_comments : input.allowComments ? 1 : 0,
        publishedAt,
        new Date().toISOString(),
        id,
      )
      .run();
    const updated = await PageService.getById(env, id);
    if (updated === null) {
      throw new Error("Page update failed");
    }
    return updated;
  }

  /**
   * 删除页面。
   *
   * @param env Worker 环境绑定。
   * @param id 页面 ID。
   */
  static async remove(env: Env, id: string): Promise<void> {
    await env.DB.prepare("DELETE FROM pages WHERE id = ?").bind(id).run();
  }

  /**
   * 读取导航项：已发布页面中标记为显示在导航的，加手动导航项。
   *
   * @param env Worker 环境绑定。
   * @returns 按顺序排列的导航项。
   */
  static async navigation(env: Env): Promise<NavItem[]> {
    const manual = await env.DB.prepare(
      "SELECT id, label, target, kind, sort_order, is_external, visible, created_at " +
        "FROM nav_items WHERE visible = 1 ORDER BY sort_order, created_at",
    ).all<NavItem>();
    const pageItems: NavItem[] = (await PageService.list(env, "published"))
      .filter((page: PageRecord): boolean => page.show_in_nav === 1)
      .map(
        (page: PageRecord): NavItem => ({
          id: `page-${page.id}`,
          label: page.title,
          target: `/p/${page.slug}`,
          kind: "page",
          sort_order: page.nav_order,
          is_external: 0,
          visible: 1,
          created_at: page.created_at,
        }),
      );
    return [...manual.results, ...pageItems].sort(
      (left: NavItem, right: NavItem): number => left.sort_order - right.sort_order,
    );
  }

  /**
   * 生成不与既有页面冲突的 slug。
   *
   * @param env Worker 环境绑定。
   * @param base 基础 slug。
   * @param selfId 当前页面 ID；更新时排除自身。
   * @returns 唯一 slug。
   */
  private static async uniqueSlug(env: Env, base: string, selfId: string): Promise<string> {
    let candidate: string = base;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const found = await env.DB.prepare("SELECT id FROM pages WHERE slug = ?").bind(candidate).first<{ id: string }>();
      if (found === null || found.id === selfId) {
        return candidate;
      }
      candidate = `${base}-${attempt + 2}`;
    }
    return `${base}-${Date.now().toString(36)}`;
  }
}
