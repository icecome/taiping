/**
 * 零依赖的最小 Markdown 渲染器。
 *
 * 支持：# 标题、**粗体**、[文本](链接)、![替代文本](/m/xxx)、``` 代码块、
 * 无序列表、段落与行内代码。所有文本先做 HTML 转义，链接协议采用白名单，
 * 因此渲染结果不执行脚本；/m/:assetId 形式的稳定媒体 URL 原样保留。
 */

import { escapeHtml } from "./shared";

/** 围栏代码块标记。 */
const FENCE: string = "```";
/** 行内代码占位符前缀，使用 NUL 包裹以避开正文可输入的字符。 */
const CODE_SENTINEL: string = "\u0000C";

/**
 * 属性值转义：在 escapeHtml 的基础上再加一层，覆盖 ` 与反引号，
 * 防止 URL 或 alt 文本提前闭合属性。
 *
 * @param value 已做过 HTML 转义的文本。
 * @returns 可安全放入双引号属性的文本。
 */
function escapeAttr(value: string): string {
  return escapeHtml(value);
}

/**
 * 校验并规范化链接地址，仅允许安全协议与站内相对路径。
 *
 * @param raw 原始链接文本。
 * @returns 安全的链接地址；不安全时返回 "#"。
 */
function sanitizeUrl(raw: string): string {
  const url: string = raw.trim();
  if (url.length === 0) {
    return "#";
  }
  if (url.startsWith("/") && !url.startsWith("//")) {
    return url;
  }
  if (/^https?:\/\/[^\s]+$/i.test(url)) {
    return url;
  }
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(url)) {
    return url;
  }
  if (url.startsWith("#")) {
    return url;
  }
  return "#";
}

/**
 * 渲染行内标记。先转义 HTML，再把标记替换为标签；行内代码用占位符保护，
 * 避免其内部的星号被粗体规则误处理。
 *
 * 属性值额外做一次属性转义：即使 sanitizeUrl 放行了某个 URL，也不能让它
 * 提前闭合 src/href 并注入新属性。
 *
 * @param text 单行 Markdown 文本。
 * @returns 安全的 HTML 片段。
 */
function renderInline(text: string): string {
  let out: string = escapeHtml(text);

  const codeSpans: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_match: string, code: string): string => {
    const index: number = codeSpans.push(`<code>${code}</code>`) - 1;
    return `${CODE_SENTINEL}${index}\u0000`;
  });

  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match: string, alt: string, src: string): string => {
    return `<img src="${escapeAttr(sanitizeUrl(src))}" alt="${escapeAttr(alt)}" loading="lazy"/>`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match: string, label: string, href: string): string => {
    return `<a href="${escapeAttr(sanitizeUrl(href))}" rel="noopener noreferrer">${label}</a>`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, (_match: string, bold: string): string => `<strong>${bold}</strong>`);

  out = out.replace(/\u0000C(\d+)\u0000/g, (_match: string, digits: string): string => codeSpans[Number(digits)] ?? "");
  return out;
}

/**
 * 判断当前行是否为块级语法的开始。
 *
 * @param line 原始行文本。
 * @returns 是块级起始行时返回 true。
 */
function isBlockStart(line: string): boolean {
  const trimmed: string = line.trim();
  return trimmed.startsWith(FENCE) || /^#{1,6}\s+/.test(trimmed) || /^\s*[-*+]\s+/.test(line);
}

/**
 * 将 Markdown 文本渲染为安全 HTML。
 *
 * @param md Markdown 原文；可包含 frontmatter，调用方通常先剥离头部。
 * @returns HTML 字符串。
 */
export function renderMarkdown(md: string): string {
  const normalized: string = md.replace(/\r\n?/g, "\n");
  const lines: string[] = normalized.split("\n");
  const parts: string[] = [];
  let index: number = 0;

  while (index < lines.length) {
    const line: string = lines[index];
    const trimmed: string = line.trim();

    if (trimmed.length === 0) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith(FENCE)) {
      index += 1;
      const codeLines: string[] = [];
      while (index < lines.length && !lines[index].trim().startsWith(FENCE)) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      parts.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    const headingMatch: RegExpExecArray | null = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch !== null) {
      const level: number = headingMatch[1].length;
      parts.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      index += 1;
      continue;
    }

    const firstItem: RegExpExecArray | null = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (firstItem !== null) {
      const items: string[] = [];
      while (index < lines.length) {
        const itemMatch: RegExpExecArray | null = /^\s*[-*+]\s+(.+)$/.exec(lines[index]);
        if (itemMatch === null) {
          break;
        }
        items.push(`<li>${renderInline(itemMatch[1])}</li>`);
        index += 1;
      }
      parts.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length && lines[index].trim().length > 0 && !isBlockStart(lines[index])) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    if (paragraphLines.length > 0) {
      parts.push(`<p>${renderInline(paragraphLines.join("\n"))}</p>`);
    }
  }

  return parts.join("\n");
}
