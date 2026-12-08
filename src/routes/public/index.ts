/**
 * 公开路由处理器：Worker SSR 首页、详情、标签、归档与 feeds。
 *
 * 只读取 status=published 的文章，草稿与归档文章不进入任何公开入口。
 * HTML 页面通过 html() 响应（Content-Type: text/html; charset=utf-8），
 * RSS/sitemap/robots 使用各自的 MIME 类型；未匹配的路径返回 null，
 * 由入口层决定是否回退到 404。
 */

import { html, securityHeaders } from "../../lib/response";
import { SearchPage } from "../../render/SearchPage";
import { ArticlePage } from "../../render/ArticlePage";
import { buildRss } from "../../render/Feed";
import type { FeedItem } from "../../render/Feed";
import { ListPage } from "../../render/ListPage";
import type { ArchiveGroup } from "../../render/ListPage";
import { buildSitemap, robots } from "../../render/Sitemap";
import { escapeHtml, getSite, layout, notFoundHtml } from "../../render/shared";
import { injectAnalyticsTag, injectCommentsHtml } from "../../modules/console/embed";
import { CommentService } from "../../modules/comments/service";
import { isModuleEnabled } from "../../services/settings";
import type { Site } from "../../render/shared";
import { getCached, feedCacheKey } from "../../services/cache";
import { PublishService } from "../../services/publish";
import { PostService } from "../../services/posts";
import { searchPosts } from "../../services/search";
import { PageService } from "../../services/pages";
import type { PostWithContent } from "../../services/posts";
import type { Env, Post } from "../../types";

/** RSS 输出的最大文章数。 */
const RSS_LIMIT: number = 20;
/** sitemap 收录的最大文章数。 */
const SITEMAP_LIMIT: number = 10000;
/** feed 缓存有效期（秒）；发布后由 refresh_feeds job 清理。 */
const FEED_CACHE_TTL_SECONDS: number = 300;

/**
 * 解析 URL 查询参数中的页码，非法值回退到 1。
 *
 * @param url 请求 URL。
 * @returns 正整数页码。
 */
function parsePage(url: URL): number {
  const raw: string | null = url.searchParams.get("page");
  if (raw === null) {
    return 1;
  }
  const parsed: number = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * 从环境变量读取每页条数，非法值回退到 10。
 *
 * @param env Worker 环境绑定。
 * @returns 每页条数。
 */
function pageSizeOf(env: Env): number {
  const parsed: number = Number(env.POSTS_PER_PAGE);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
}

/**
 * 安全解码 URL 路径段。
 *
 * 畸形百分号编码（如 /tags/%E0%A4%A）会让 decodeURIComponent 抛 URIError，
 * 未捕获时表现为 Worker 500；这里统一退化为空串，由调用方返回 404。
 *
 * @param segment 原始路径段。
 * @returns 解码后的文本；畸形编码返回空字符串。
 */
function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}

/**
 * 从 frontmatter_json 解析标签数组。
 *
 * @param frontmatterJson frontmatter JSON 字符串。
 * @returns 标签数组；解析失败返回空数组。
 */
function tagsOf(frontmatterJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(frontmatterJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return [];
    }
    const tags: unknown = (parsed as Record<string, unknown>).tags;
    if (!Array.isArray(tags)) {
      return [];
    }
    return tags.filter((item: unknown): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/**
 * 一次查询取回全部已发布文章及正文。
 *
 * 标签页与归档页共用，避免对每篇文章再单独查询（N+1）。
 *
 * @param env Worker 环境绑定。
 * @returns 文章与正文组合数组。
 */
async function allPublishedWithContent(env: Env): Promise<PostWithContent[]> {
  return PostService.listPublishedWithContent(env);
}

/**
 * 按年月对已发布文章分组。
 *
 * @param posts 已发布文章数组。
 * @returns 归档分组数组，按年月倒序。
 */
function groupByMonth(posts: Post[]): ArchiveGroup[] {
  const buckets: Map<string, Post[]> = new Map();
  for (const post of posts) {
    const iso: string = post.published_at ?? post.created_at;
    const label: string = iso.length >= 7 ? iso.slice(0, 7) : "未知";
    const bucket: Post[] = buckets.get(label) ?? [];
    bucket.push(post);
    buckets.set(label, bucket);
  }
  const groups: ArchiveGroup[] = [];
  for (const [label, items] of buckets.entries()) {
    groups.push({ label, posts: items });
  }
  groups.sort((a: ArchiveGroup, b: ArchiveGroup): number => b.label.localeCompare(a.label));
  return groups;
}

/**
 * 渲染文章页并按模块开关注入留言区与统计 beacon。
 *
 * 模块停用时跳过注入，锚点保持为空：文章可读，但不产生空列表与标记。
 *
 * @param env Worker 环境绑定。
 * @param found 文章与正文。
 * @param site 站点视图模型。
 * @returns 完整 HTML。
 */
async function renderArticle(env: Env, found: PostWithContent, site: Site): Promise<string> {
  const page: string = ArticlePage(found.post, found.content, site);
  const withComments: boolean = await isModuleEnabled(env, "comments");
  if (!withComments) {
    return page;
  }
  const comments = await CommentService.listByPost(env, found.post.id, { status: "approved" });
  const withList: string = injectCommentsHtml(found.post.id, comments, page);
  const analytics: boolean = await isModuleEnabled(env, "analytics");
  return analytics ? injectAnalyticsTag(withList) : withList;
}

/**
 * 处理公开路由。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 命中路由时返回 Response；未命中返回 null。
 */
export async function handlePublic(request: Request, env: Env): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return null;
  }

  const url: URL = new URL(request.url);
  const path: string = url.pathname;
  const site: Site = await getSite(env);

  if (path === "/") {
    const page: number = parsePage(url);
    const pageSize: number = pageSizeOf(env);
    const result = await PostService.listPosts(env, { status: "published", page, pageSize });
    return html(ListPage({ posts: result.items, site, page, total: result.total, pageSize }));
  }

  const postMatch: RegExpExecArray | null = /^\/posts\/([^/]+)\/?$/.exec(path);
  if (postMatch !== null) {
    const slug: string = decodePathSegment(postMatch[1]);
    if (slug.length === 0) {
      return html(notFoundHtml(site), 404);
    }
    const found: PostWithContent | null = await PostService.getBySlug(env, slug);
    if (found === null) {
      return html(notFoundHtml(site), 404);
    }
    if (found.post.status !== "published") {
      // 草稿/归档只允许持有有效签名链接的人预览；不读 preview 参数曾使预览必然 404。
      const preview: string = url.searchParams.get("preview") ?? "";
      const allowed: boolean = preview.length > 0 && (await PublishService.verifyPreview(env, slug, preview));
      if (!allowed) {
        return html(notFoundHtml(site), 404);
      }
      return html(ArticlePage(found.post, found.content, site), 200, {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      });
    }
    return html(await renderArticle(env, found, site));
  }

  const tagMatch: RegExpExecArray | null = /^\/tags\/([^/]+)\/?$/.exec(path);
  if (tagMatch !== null) {
    const tag: string = decodePathSegment(tagMatch[1]);
    if (tag.length === 0) {
      return html(notFoundHtml(site), 404);
    }
    const lower: string = tag.toLowerCase();
    const matched: Post[] = (await allPublishedWithContent(env))
      .filter((item: PostWithContent): boolean =>
        tagsOf(item.content.frontmatter_json).some((value: string): boolean => value.toLowerCase() === lower),
      )
      .map((item: PostWithContent): Post => item.post);
    const page: number = parsePage(url);
    const pageSize: number = pageSizeOf(env);
    const start: number = (page - 1) * pageSize;
    const items: Post[] = matched.slice(start, start + pageSize);
    return html(
      ListPage({
        posts: items,
        site,
        page,
        total: matched.length,
        pageSize,
        title: `标签：${tag}`,
        basePath: `/tags/${encodeURIComponent(tag)}`,
      }),
    );
  }

  // 特殊页面：/p/:slug，只返回已发布页；草稿与归档页一律 404。
  const pageMatch: RegExpExecArray | null = /^\/p\/([^/]+)\/?$/.exec(path);
  if (pageMatch !== null) {
    const pageSlug: string = decodePathSegment(pageMatch[1]);
    if (pageSlug.length === 0) {
      return html(notFoundHtml(site), 404);
    }
    const found = await PageService.getBySlug(env, pageSlug);
    if (found === null || found.status !== "published") {
      return html(notFoundHtml(site), 404);
    }
    return html(
      layout(site, {
        title: `${found.title} - ${site.name}`,
        description: found.summary.length > 0 ? found.summary : site.description,
        body: `<article class="page"><h1>${escapeHtml(found.title)}</h1>${found.rendered_html}</article>`,
      }),
    );
  }

  if (path === "/archives" || path === "/archives/") {
    const all: Post[] = (await allPublishedWithContent(env)).map((item: PostWithContent): Post => item.post);
    return html(
      ListPage({
        posts: all,
        site,
        page: 1,
        total: all.length,
        pageSize: Math.max(all.length, 1),
        title: "归档",
        archiveGroups: groupByMonth(all),
      }),
    );
  }

  if (path === "/rss" || path === "/rss/") {
    const xml: string = await getCached(env, feedCacheKey("rss"), FEED_CACHE_TTL_SECONDS, async (): Promise<string> => {
      const items: FeedItem[] = (await allPublishedWithContent(env))
        .slice(0, RSS_LIMIT)
        .map((item: PostWithContent): FeedItem => ({ post: item.post, content: item.content }));
      return buildRss(items, site);
    });
    return new Response(xml, {
      status: 200,
      headers: securityHeaders({ "Content-Type": "application/rss+xml; charset=utf-8" }),
    });
  }

  if (path === "/sitemap.xml") {
    const xml: string = await getCached(env, feedCacheKey("sitemap"), FEED_CACHE_TTL_SECONDS, async (): Promise<string> => {
      const items: PostWithContent[] = (await allPublishedWithContent(env)).slice(0, SITEMAP_LIMIT);
      return buildSitemap(items.map((item: PostWithContent): string => item.post.slug), site);
    });
    return new Response(xml, {
      status: 200,
      headers: securityHeaders({ "Content-Type": "application/xml; charset=utf-8" }),
    });
  }

  if (path === "/search" || path === "/search/") {
    const keyword: string = (url.searchParams.get("q") ?? "").trim();
    if (keyword.length === 0) {
      return html(SearchPage({ keyword, results: [], site }));
    }
    const results = await searchPosts(env, keyword);
    return html(
      SearchPage({
        keyword,
        results: results.map((item): { slug: string; title: string; summary: string } => ({
          slug: item.post.slug,
          title: item.post.title,
          summary: item.summary,
        })),
        site,
      }),
    );
  }

  if (path === "/robots.txt") {
    return new Response(robots(site), {
      status: 200,
      headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
    });
  }

  return null;
}
