/**
 * 渲染层共享工具：站点配置加载、HTML/XML 转义、日期格式化与统一页面骨架。
 *
 * 站点信息以 D1 settings 的 site.* 配置键为真源，环境变量仅作为回退值；
 * 所有绝对链接统一基于 site.origin 拼接，保证页面、RSS 与 sitemap 域名一致。
 * 展示时区固定为 Asia/Shanghai（UTC+8），存储层始终保持 ISO 8601 UTC。
 */

import { getSetting } from "../services/settings";
import { CONFIG_KEYS } from "../types";
import { PageService } from "../services/pages";
import type { Env } from "../types";

/** 渲染层使用的站点视图模型。 */
export interface Site {
  /** 站点公开原点，不带结尾斜杠。 */
  origin: string;
  /** 站点名称。 */
  name: string;
  /** 站点描述。 */
  description: string;
  /** 导航项；由 getSite 一并读出，页面骨架统一渲染。 */
  nav: ReadonlyArray<{ label: string; target: string; is_external: number }>;
}

/** 共享页面骨架的内联样式。 */
const LAYOUT_STYLE: string = `:root{color-scheme:light dark;--fg:#1f2328;--bg:#ffffff;--muted:#57606a;--line:#d8dee4;--accent:#0969da;--code:#f6f8fa}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.site-header{max-width:760px;margin:0 auto;padding:28px 20px 16px;border-bottom:1px solid var(--line)}
.site-header a{font-size:20px;font-weight:700;color:var(--fg)}
main{max-width:760px;margin:0 auto;padding:28px 20px 48px;min-height:55vh}
.site-footer{max-width:760px;margin:0 auto;padding:20px;border-top:1px solid var(--line);color:var(--muted);font-size:13px}
.post-list{list-style:none;margin:0;padding:0}
.post-list li{padding:18px 0;border-bottom:1px solid var(--line)}
.post-list h2{margin:0 0 6px;font-size:20px;line-height:1.4}
.post-list h2 a{color:var(--fg)}
.meta{color:var(--muted);font-size:13px}
.summary{margin:6px 0 0;color:var(--muted)}
.article h1{margin:0 0 8px;font-size:30px;line-height:1.3}
.article .summary{font-size:17px;margin:0 0 24px}
.article .content h1,.article .content h2,.article .content h3{margin:28px 0 12px;line-height:1.35}
.article .content h1{font-size:26px}
.article .content h2{font-size:22px}
.article .content h3{font-size:19px}
.article .content p{margin:12px 0}
.article .content img{max-width:100%;height:auto;border-radius:6px}
.article .content pre{background:var(--code);overflow:auto;padding:14px;border-radius:6px}
.article .content code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:14px}
.article .content blockquote{margin:16px 0;padding:4px 16px;border-left:3px solid var(--line);color:var(--muted)}
.tags{margin:20px 0 0;font-size:14px}
.tags a{margin-right:10px}
.pagination{display:flex;gap:16px;margin-top:32px;font-size:14px}
.pagination .current{color:var(--muted)}
.archive-group{margin:24px 0}
.archive-group h2{font-size:18px;color:var(--muted);border-bottom:1px solid var(--line);padding-bottom:6px}
.empty{text-align:center;padding:60px 0;color:var(--muted)}
#comments{margin-top:40px;border-top:1px solid var(--line);padding-top:24px}
.comment-list{list-style:none;padding:0;margin:0 0 20px}
.comment{padding:12px 0;border-bottom:1px solid var(--line)}
.comment strong{margin-right:8px}
.comment time{color:var(--muted);font-size:12px}
.comment p{margin:6px 0 0}
.comment-form label{display:block;margin:10px 0 4px;color:var(--muted);font-size:13px}
.comment-form input,.comment-form textarea{width:100%;padding:8px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:6px}
.comment-form textarea{min-height:96px}
.comment-form button{margin-top:10px;padding:6px 14px;font:inherit;color:var(--bg);background:var(--fg);border:0;border-radius:6px;cursor:pointer}
.form-status{min-height:18px;color:var(--muted);font-size:13px}
@media(prefers-color-scheme:dark){:root{--fg:#e6edf3;--bg:#0d1117;--muted:#8b949e;--line:#30363d;--accent:#58a6ff;--code:#161b22}}`;

/**
 * 转义 HTML/XML 特殊字符，防止文本被当作标记执行。
 *
 * @param value 原始文本。
 * @returns 转义后的文本。
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 去除站点原点的结尾斜杠，保证拼接绝对 URL 时不产生双斜杠。
 *
 * @param value 原始原点字符串。
 * @returns 规范化后的原点。
 */
export function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/**
 * 基于站点原点拼接绝对 URL。
 *
 * @param site 站点视图模型。
 * @param path 以 / 开头的路径；缺少前导斜杠时自动补齐。
 * @returns 绝对 URL。
 */
export function absoluteUrl(site: Site, path: string): string {
  const suffix: string = path.startsWith("/") ? path : `/${path}`;
  return `${normalizeOrigin(site.origin)}${suffix}`;
}

/**
 * 读取站点配置：优先 D1 settings 的 site.* 键，缺失时回退到环境变量。
 *
 * @param env Worker 环境绑定。
 * @returns 站点视图模型。
 */
export async function getSite(env: Env): Promise<Site> {
  const origin: string = await getSetting<string>(env, CONFIG_KEYS.SITE_ORIGIN, env.SITE_ORIGIN);
  const name: string = await getSetting<string>(env, CONFIG_KEYS.SITE_NAME, env.SITE_NAME);
  const description: string = await getSetting<string>(env, CONFIG_KEYS.SITE_DESCRIPTION, env.SITE_DESCRIPTION);
  // 导航读取失败（如迁移尚未执行）不应让整站 500，降级为空导航。
  let nav: ReadonlyArray<{ label: string; target: string; is_external: number }> = [];
  try {
    nav = await PageService.navigation(env);
  } catch {
    nav = [];
  }
  return { origin: normalizeOrigin(origin), name, description, nav };
}

/**
 * 将 ISO 8601 UTC 时间格式化为站点展示日期（Asia/Shanghai）。
 *
 * @param iso ISO 8601 UTC 字符串，允许为 null。
 * @returns YYYY-MM-DD 格式的日期；输入无效时返回空字符串。
 */
export function formatDate(iso: string | null): string {
  if (iso === null || iso.length === 0) {
    return "";
  }
  const date: Date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const shifted: Date = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const month: string = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day: string = String(shifted.getUTCDate()).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${month}-${day}`;
}

/**
 * 将文本包成 XML CDATA，并安全处理内嵌的 CDATA 结束标记。
 *
 * @param value 原始文本。
 * @returns CDATA 片段。
 */
export function cdata(value: string): string {
  return `<![CDATA[${value.replace(/\]\]>/g, "]]]]><![CDATA[>")}]]>`;
}

/**
 * 生成完整 HTML 页面骨架。
 *
 * @param site 站点视图模型。
 * @param options 页面选项，包含标题、描述与正文 HTML。
 * @returns 完整 HTML 文档字符串。
 */
export function layout(site: Site, options: {
  title: string;
  description?: string;
  body: string;
}): string {
  const description: string = options.description ?? site.description;
  const navLinks: string = (site.nav ?? [])
    .map((item): string => {
      const attrs: string = item.is_external === 1 ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${escapeHtml(item.target)}"${attrs}>${escapeHtml(item.label)}</a>`;
    })
    .join("");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(options.title)}</title>
<meta name="description" content="${escapeHtml(description)}"/>
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(site.name)}" href="/rss"/>
<link rel="sitemap" type="application/xml" href="/sitemap.xml"/>
<style>${LAYOUT_STYLE}</style>
</head>
<body>
<header class="site-header"><a href="/">${escapeHtml(site.name)}</a>${navLinks}</header>
<main>${options.body}</main>
<footer class="site-footer">${escapeHtml(site.description)} · <a href="/archives">归档</a> · <a href="/rss">RSS</a></footer>
</body>
</html>`;
}

/**
 * 生成统一的 404 页面。
 *
 * @param site 站点视图模型。
 * @returns HTML 字符串。
 */
export function notFoundHtml(site: Site): string {
  const body: string = '<section class="empty"><h1>404</h1><p>页面不存在或文章未发布。</p><p><a href="/">返回首页</a></p></section>';
  return layout(site, { title: `404 - ${site.name}`, body });
}
