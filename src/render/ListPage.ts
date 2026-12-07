/**
 * 列表页 SSR 组件，首页、标签页与归档页共用。
 *
 * 纯函数渲染，但不依赖 React JSX 运行时，函数直接返回 HTML 字符串。
 * 支持分页链接；归档场景可通过 archiveGroups 传入按年月分组的文章。
 */

import type { Post } from "../types";
import { escapeHtml, formatDate, layout } from "./shared";
import type { Site } from "./shared";

/** 归档分组：键为 YYYY-MM，值为该月文章列表。 */
export interface ArchiveGroup {
  /** 年月标签，格式 YYYY-MM。 */
  label: string;
  /** 该分组下的文章。 */
  posts: Post[];
}

/** 列表页输入。 */
export interface ListPageOptions {
  /** 当前页文章列表。 */
  posts: Post[];
  /** 站点视图模型。 */
  site: Site;
  /** 当前页码，从 1 开始。 */
  page: number;
  /** 文章总数。 */
  total: number;
  /** 每页条数。 */
  pageSize: number;
  /** 页面标题；省略时使用站点名称。 */
  title?: string;
  /** 分页链接的基准路径，例如 /tags/foo；省略时使用 /。 */
  basePath?: string;
  /** 归档分组；提供时按分组渲染而非平铺列表。 */
  archiveGroups?: ArchiveGroup[];
}

/**
 * 生成分页导航 HTML。
 *
 * @param page 当前页。
 * @param totalPages 总页数。
 * @param basePath 分页链接基准路径。
 * @returns 分页 HTML 片段。
 */
function renderPagination(page: number, totalPages: number, basePath: string): string {
  if (totalPages <= 1) {
    return "";
  }
  const prefix: string = basePath === "/" ? "" : basePath.replace(/\/$/, "");
  const link = (target: number, label: string): string =>
    `<a href="${prefix}?page=${target}">${label}</a>`;
  const parts: string[] = [];
  if (page > 1) {
    parts.push(link(page - 1, "上一页"));
  }
  parts.push(`<span class="current">第 ${page} / ${totalPages} 页</span>`);
  if (page < totalPages) {
    parts.push(link(page + 1, "下一页"));
  }
  return `<nav class="pagination">${parts.join("")}</nav>`;
}

/**
 * 渲染单个文章条目。
 *
 * @param post 文章主记录。
 * @returns 条目 HTML 片段。
 */
function renderItem(post: Post): string {
  const date: string = formatDate(post.published_at ?? post.created_at);
  return `<li>
<h2><a href="/posts/${encodeURIComponent(post.slug)}">${escapeHtml(post.title)}</a></h2>
<p class="meta">${escapeHtml(date)}</p>
${post.summary.length > 0 ? `<p class="summary">${escapeHtml(post.summary)}</p>` : ""}
</li>`;
}

/**
 * 渲染列表页 HTML。
 *
 * @param options 列表页输入。
 * @returns 完整 HTML 文档字符串。
 */
export function ListPage(options: ListPageOptions): string {
  const { posts, site, page, total, pageSize, archiveGroups } = options;
  const title: string = options.title ?? site.name;
  const basePath: string = options.basePath ?? "/";
  const totalPages: number = Math.max(1, Math.ceil(total / pageSize));

  let contentHtml: string;
  if (archiveGroups !== undefined && archiveGroups.length > 0) {
    contentHtml = archiveGroups
      .map((group: ArchiveGroup): string => `<section class="archive-group"><h2>${escapeHtml(group.label)}</h2><ul class="post-list">${group.posts.map(renderItem).join("")}</ul></section>`)
      .join("");
  } else if (posts.length > 0) {
    contentHtml = `<ul class="post-list">${posts.map(renderItem).join("")}</ul>`;
  } else {
    contentHtml = '<section class="empty"><p>暂无文章。</p></section>';
  }

  const paginationHtml: string = renderPagination(page, totalPages, basePath);
  return layout(site, {
    title: `${title} - ${site.name}`,
    description: site.description,
    body: `<h1>${escapeHtml(title)}</h1>${contentHtml}${paginationHtml}`,
  });
}
