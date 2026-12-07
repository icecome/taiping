/**
 * 站内搜索结果页。
 *
 * searchPosts 此前没有任何入口，站内搜索实际不可用；本页提供最小可用的
 * 结果列表与查询表单，并把命中数明确写给用户。
 */

import { escapeHtml, layout } from "./shared";
import type { Site } from "./shared";

/** 搜索命中的展示条目。 */
export interface SearchHit {
  /** 文章 slug。 */
  slug: string;
  /** 文章标题。 */
  title: string;
  /** 正文摘要。 */
  summary: string;
}

/**
 * 构造并渲染搜索结果页。
 *
 * @param props 查询词、命中结果与站点视图模型。
 * @returns 完整 HTML 文档字符串。
 */
export function SearchPage(props: {
  keyword: string;
  results: SearchHit[];
  site: Site;
}): string {
  const { keyword, results, site } = props;
  const list: string = results.length === 0
    ? `<p class="empty">${keyword.length === 0 ? "输入关键词开始搜索。" : "没有匹配的文章。"}</p>`
    : `<ul class="search-results">${results
        .map(
          (hit: SearchHit): string =>
            `<li><a href="/posts/${encodeURIComponent(hit.slug)}">${escapeHtml(hit.title)}</a>` +
            `<p>${escapeHtml(hit.summary)}</p></li>`,
        )
        .join("")}</ul>`;

  const body: string =
    `<h1>搜索</h1>` +
    '<form action="/search" method="get" role="search">' +
    '<label for="q">关键词</label>' +
    `<input id="q" name="q" type="search" value="${escapeHtml(keyword)}" required/>` +
    '<button type="submit">搜索</button>' +
    "</form>" +
    (keyword.length > 0 ? `<p class="result-count">${results.length} 条结果</p>` : "") +
    list;

  return layout(site, { title: `搜索：${keyword} - ${site.name}`, body });
}
