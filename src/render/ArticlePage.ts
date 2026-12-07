/**
 * 文章详情页 SSR 组件。
 *
 * 纯函数渲染：不依赖 React JSX 运行时，直接返回 HTML 字符串，Worker 侧零框架依赖。
 * 含标题、摘要、正文、标签、发布日期，以及留言区与统计的注入锚点。
 */

import { parseFrontmatter } from "../lib/frontmatter";
import type { Post, PostContent } from "../types";
import { escapeHtml, formatDate, layout } from "./shared";
import type { Site } from "./shared";

/**
 * 从 frontmatter_json 中解析标签数组。
 *
 * @param frontmatterJson frontmatter JSON 字符串。
 * @returns 标签字符串数组。
 */
function extractTags(frontmatterJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(frontmatterJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return [];
    }
    const data: Record<string, unknown> = parsed as Record<string, unknown>;
    const raw: unknown = data.tags;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item: unknown): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

/**
 * 渲染文章详情 HTML。
 *
 * @param post 文章主记录。
 * @param content 文章正文记录。
 * @param site 站点视图模型。
 * @returns 完整 HTML 文档字符串。
 */
export function ArticlePage(post: Post, content: PostContent, site: Site): string {
  const tags: string[] = extractTags(content.frontmatter_json);
  const date: string = formatDate(post.published_at ?? post.created_at);
  const summaryHtml: string = post.summary.length > 0
    ? `<p class="summary">${escapeHtml(post.summary)}</p>`
    : "";
  const tagsHtml: string = tags.length > 0
    ? `<div class="tags">${tags
        .map((tag: string): string => `<a href="/tags/${encodeURIComponent(tag)}">#${escapeHtml(tag)}</a>`)
        .join("")}</div>`
    : "";
  const bodyHtml: string = content.rendered_html.length > 0
    ? content.rendered_html
    : parseFrontmatter(content.content_md).content;

  const articleHtml: string = `<article class="article">
<h1>${escapeHtml(post.title)}</h1>
<p class="meta">${escapeHtml(date)}</p>
${summaryHtml}
<div class="content">${bodyHtml}</div>
${tagsHtml}
</article>
<div id="comments"></div>
<span data-analytics></span>`;

  return layout(site, {
    title: `${post.title} - ${site.name}`,
    description: post.summary.length > 0 ? post.summary : site.description,
    body: articleHtml,
  });
}
