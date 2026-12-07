/**
 * render 层单元测试：Markdown 渲染（含 XSS 防护）、RSS 2.0、sitemap、
 * ArticlePage/ListPage SSR 锚点与共享工具。
 */
import { describe, expect, it } from "vitest";
import { buildRss } from "../src/render/Feed";
import { ArticlePage } from "../src/render/ArticlePage";
import { ListPage } from "../src/render/ListPage";
import { buildSitemap, robots } from "../src/render/Sitemap";
import { renderMarkdown } from "../src/render/markdown";
import { absoluteUrl, cdata, escapeHtml, formatDate, normalizeOrigin } from "../src/render/shared";
import type { Post, PostContent, Site } from "../src/types";

/** 固定站点视图。 */
const SITE: Site = {
  origin: "https://example.invalid",
  name: "测试 & 博客",
  description: "描述 <test>",
};

/** 构造文章主记录。 */
function makePost(overrides: Partial<Post> = {}): Post {
  return {
    id: "post_1",
    slug: "hello-world",
    status: "published",
    title: "Hello & <World>",
    summary: "摘要",
    published_at: "2026-12-07T00:00:00Z",
    created_at: "2026-12-06T00:00:00Z",
    updated_at: "2026-12-07T00:00:00Z",
    current_version_id: "ver_1",
    ...overrides,
  };
}

/** 构造正文记录。 */
function makeContent(overrides: Partial<PostContent> = {}): PostContent {
  return {
    post_id: "post_1",
    content_md: "# 标题\n\n正文",
    frontmatter_json: JSON.stringify({ tags: ["tag1", "tag2"] }),
    rendered_html: "<h1>标题</h1><p>正文</p>",
    updated_at: "2026-12-07T00:00:00Z",
    ...overrides,
  };
}

describe("renderMarkdown", () => {
  it("渲染标题、粗体、行内代码、链接与图片", () => {
    const md = [
      "# 一级标题",
      "## 二级标题",
      "",
      "这是 **粗体** 与 `code` 与 [链接](https://example.com)。",
      "",
      "![替代文本](/m/abc123)",
    ].join("\n");
    const html = renderMarkdown(md);
    expect(html).toContain("<h1>一级标题</h1>");
    expect(html).toContain("<h2>二级标题</h2>");
    expect(html).toContain("<strong>粗体</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">链接</a>');
    expect(html).toContain('<img src="/m/abc123" alt="替代文本" loading="lazy"/>');
  });

  it("保留 /m/:assetId 稳定媒体 URL，不改写为外部地址", () => {
    const html = renderMarkdown("![图](/m/a1b2c3d4e5f6)");
    expect(html).toContain('src="/m/a1b2c3d4e5f6"');
    expect(html).not.toContain("github");
  });

  it("渲染围栏代码块，块内 HTML 被转义", () => {
    const html = renderMarkdown("```js\nconst x = '<b>';\n```");
    expect(html).toContain("<pre><code>const x = &#39;&lt;b&gt;&#39;;</code></pre>");
  });

  it("渲染无序列表（支持 -、*、+）", () => {
    const html = renderMarkdown("- 一\n* 二\n+ 三");
    expect(html).toContain("<ul><li>一</li><li>二</li><li>三</li></ul>");
  });

  it("内联 HTML 与脚本被转义，不执行 XSS", () => {
    const html = renderMarkdown('<script>alert("xss")</script> [点击](javascript:alert(1))');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="#"');
  });

  it("危险协议链接被替换为 #，安全协议与站内路径保留", () => {
    const html = renderMarkdown([
      "[js](javascript:alert(1))",
      "[data](data:text/html;base64,AA)",
      "[mailto](mailto:a@b.com)",
      "[anchor](#section)",
      "[relative](/posts/foo)",
      "[protocol-relative](//evil.com)",
    ].join("\n"));
    expect(html).toContain('href="mailto:a@b.com"');
    expect(html).toContain('href="#section"');
    expect(html).toContain('href="/posts/foo"');
    expect((html.match(/href="#"/g) ?? []).length).toBe(3);
  });

  it("行内代码内的星号不被粗体规则误处理", () => {
    const html = renderMarkdown("`**not bold**` 与 **bold**");
    expect(html).toContain("<code>**not bold**</code>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).not.toContain("<strong>**not bold**</strong>");
  });

  it("空输入返回空字符串，CRLF 规范化", () => {
    expect(renderMarkdown("")).toBe("");
    expect(renderMarkdown("# 标题\r\n\r\n正文")).toContain("<p>正文</p>");
  });
});

describe("共享工具", () => {
  it("escapeHtml 转义五种字符", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("normalizeOrigin 去除结尾斜杠，absoluteUrl 拼接绝对路径", () => {
    expect(normalizeOrigin("https://example.com///")).toBe("https://example.com");
    expect(absoluteUrl(SITE, "/rss")).toBe("https://example.invalid/rss");
    expect(absoluteUrl(SITE, "rss")).toBe("https://example.invalid/rss");
  });

  it("formatDate 按 Asia/Shanghai 展示日期", () => {
    expect(formatDate("2026-12-06T16:30:00Z")).toBe("2026-12-07");
    expect(formatDate(null)).toBe("");
    expect(formatDate("invalid")).toBe("");
  });

  it("cdata 安全拆分内嵌的 CDATA 结束标记", () => {
    const wrapped = cdata("a]]>b");
    expect(wrapped).toBe("<![CDATA[a]]]]><![CDATA[>b]]>");
    expect(wrapped.replace(/\]\]>\]\]<\[CDATA\[/g, "")).toContain("]]>");
  });
});

describe("RSS 2.0 与 sitemap", () => {
  it("buildRss 生成合法 RSS 2.0 频道与 item", () => {
    const post = makePost();
    const xml = buildRss([{ post, content: { content_md: "正文", rendered_html: "<p>正文</p>" } }], SITE);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<rss version="2.0">');
    expect(xml).toContain("<channel>");
    expect(xml).toContain("<title>测试 &amp; 博客</title>");
    expect(xml).toContain("<link>https://example.invalid/posts/hello-world</link>");
    expect(xml).toContain('<guid isPermaLink="false">https://example.invalid/posts/hello-world#post_1</guid>');
    expect(xml).toContain("<description><![CDATA[摘要]]></description>");
    expect(xml).toContain('<atom:link xmlns:atom="http://www.w3.org/2005/Atom"');
    expect(xml).toContain("</channel>");
    expect(xml).toContain("</rss>");
  });

  it("RSS 从正文生成摘要并转义标题中的 XML 特殊字符", () => {
    const post = makePost({ summary: "", title: "A & B <C>" });
    const xml = buildRss([{ post, content: { content_md: "## 标题\n\n**粗体** 内容", rendered_html: "" } }], SITE);
    expect(xml).toContain("<title>A &amp; B &lt;C&gt;</title>");
    expect(xml).toContain("<description><![CDATA[标题 粗体 内容]]></description>");
  });

  it("空文章列表仍生成合法 RSS，lastBuildDate 存在", () => {
    const xml = buildRss([], SITE);
    expect(xml).toContain("<lastBuildDate>");
    expect(xml).not.toContain("<item>");
  });

  it("buildSitemap 包含首页与已发布 slug 的绝对 URL", () => {
    const xml = buildSitemap(["hello-world", "a&b"], SITE);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://example.invalid/</loc>");
    expect(xml).toContain("<loc>https://example.invalid/posts/hello-world</loc>");
    expect(xml).toContain("https://example.invalid/posts/a%26b");
    expect(xml).toContain("</urlset>");
  });

  it("robots.txt 指向 sitemap 绝对地址", () => {
    expect(robots(SITE)).toContain("Sitemap: https://example.invalid/sitemap.xml");
  });
});

describe("SSR 页面", () => {
  it("ArticlePage 包含 #comments 与 [data-analytics] 锚点，并转义标题", () => {
    const html = ArticlePage(makePost(), makeContent(), SITE);
    expect(html).toContain('<div id="comments"></div>');
    expect(html).toContain("<span data-analytics></span>");
    expect(html).toContain("Hello &amp; &lt;World&gt;");
    expect(html).toContain('<div class="content"><h1>标题</h1><p>正文</p></div>');
    expect(html).toContain('<a href="/tags/tag1">#tag1</a>');
    expect(html).toContain("<title>Hello &amp; &lt;World&gt; - 测试 &amp; 博客</title>");
  });

  it("ArticlePage 正文为空时回退解析 content_md", () => {
    const html = ArticlePage(makePost(), makeContent({ rendered_html: "", content_md: "# 回退正文" }), SITE);
    expect(html).toContain("<div class=\"content\"># 回退正文</div>");
  });

  it("ListPage 渲染文章列表与分页链接", () => {
    const posts = Array.from({ length: 12 }, (_, index) => makePost({ id: `p${index}`, slug: `post-${index}`, title: `第 ${index} 篇` }));
    const html = ListPage({ posts: posts.slice(0, 10), site: SITE, page: 1, total: 12, pageSize: 10 });
    expect(html).toContain('<a href="/posts/post-0">第 0 篇</a>');
    expect(html).toContain('<nav class="pagination">');
    expect(html).toContain('<a href="?page=2">下一页</a>');
    expect(html).toContain("第 1 / 2 页");
  });

  it("ListPage 空列表显示占位，归档模式按分组渲染", () => {
    const emptyHtml = ListPage({ posts: [], site: SITE, page: 1, total: 0, pageSize: 10 });
    expect(emptyHtml).toContain("暂无文章。");
    const archiveHtml = ListPage({
      posts: [],
      site: SITE,
      page: 1,
      total: 1,
      pageSize: 10,
      archiveGroups: [{ label: "2026-12", posts: [makePost()] }],
    });
    expect(archiveHtml).toContain('<section class="archive-group"><h2>2026-12</h2>');
  });
});
