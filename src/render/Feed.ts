/**
 * RSS 2.0 生成器。
 *
 * 使用 site.origin/site.name/site.description 构造合法 RSS 文档，
 * item 链接统一使用 /posts/:slug 绝对 URL，正文摘要以 CDATA 包裹，
 * 并且只包含已发布文章（由调用方保证）。
 */

import { parseFrontmatter } from "../lib/frontmatter";
import type { Post } from "../types";
import { absoluteUrl, cdata, escapeHtml } from "./shared";
import type { Site } from "./shared";

/** 文章与正文的组合类型。 */
export interface FeedItem {
  /** 文章主记录。 */
  post: Post;
  /** 文章正文。 */
  content: { content_md: string; rendered_html: string };
}

/**
 * 生成用于 RSS 描述的纯文本摘要。
 *
 * @param item 文章与正文组合。
 * @returns 摘要文本。
 */
function summaryOf(item: FeedItem): string {
  if (item.post.summary.length > 0) {
    return item.post.summary;
  }
  const body: string = parseFrontmatter(item.content.content_md).content;
  const plain: string = body
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[#*\[\]()!>`_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 300 ? `${plain.slice(0, 300)}…` : plain;
}

/**
 * 由 ISO 8601 UTC 时间转换出 RFC 822 日期字符串。
 *
 * @param iso ISO 8601 UTC 字符串，允许为 null。
 * @returns RFC 822 日期字符串。
 */
function rfc822Date(iso: string | null): string {
  const date: Date = iso === null || iso.length === 0 ? new Date() : new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return new Date().toUTCString();
  }
  return date.toUTCString();
}

/**
 * 构造 RSS 2.0 XML。
 *
 * @param posts 已发布文章及正文数组。
 * @param site 站点视图模型。
 * @returns RSS XML 字符串。
 */
export function buildRss(posts: FeedItem[], site: Site): string {
  const activeSite: Site = site;
  const channelLink: string = absoluteUrl(activeSite, "/");
  const feedUrl: string = absoluteUrl(activeSite, "/rss");
  const lastBuildDate: string = rfc822Date(posts.length > 0 ? posts[0].post.published_at : null);

  const itemsXml: string = posts
    .map((item: FeedItem): string => {
      const link: string = absoluteUrl(activeSite, `/posts/${encodeURIComponent(item.post.slug)}`);
      const title: string = escapeHtml(item.post.title);
      const pubDate: string = rfc822Date(item.post.published_at ?? item.post.created_at);
      const guid: string = escapeHtml(`${link}#${item.post.id}`);
      return `    <item>
      <title>${title}</title>
      <link>${escapeHtml(link)}</link>
      <guid isPermaLink="false">${guid}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${cdata(summaryOf(item))}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeHtml(activeSite.name)}</title>
    <link>${escapeHtml(channelLink)}</link>
    <description>${escapeHtml(activeSite.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="${escapeHtml(feedUrl)}" rel="self" type="application/rss+xml"/>
${itemsXml}
  </channel>
</rss>`;
}
