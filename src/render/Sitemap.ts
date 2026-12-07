/**
 * Sitemap 与 robots.txt 生成器。
 *
 * sitemap 仅接受已发布文章的 slug；所有 URL 基于 site.origin 构造绝对地址。
 * robots.txt 指向 sitemap 并允许所有抓取器访问公开页面。
 */

import { absoluteUrl, escapeHtml } from "./shared";
import type { Site } from "./shared";

/**
 * 构造 sitemap.xml。
 *
 * @param slugs 已发布文章的 slug 数组。
 * @param site 站点视图模型。
 * @returns sitemap XML 字符串。
 */
export function buildSitemap(slugs: string[], site: Site): string {
  const urls: string = slugs
    .map((slug: string): string => `  <url><loc>${escapeHtml(absoluteUrl(site, `/posts/${encodeURIComponent(slug)}`))}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${escapeHtml(absoluteUrl(site, "/"))}</loc></url>
${urls}
</urlset>`;
}

/**
 * 构造 robots.txt。
 *
 * @param site 站点视图模型。
 * @returns robots.txt 文本。
 */
export function robots(site: Site): string {
  return `User-agent: *
Allow: /
Sitemap: ${absoluteUrl(site, "/sitemap.xml")}
`;
}
