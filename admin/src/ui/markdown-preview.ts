/**
 * 编辑器实时预览的轻量 Markdown 转换。
 *
 * 只做最小转义与常用标记（标题/粗体/行内代码/链接/图片/列表），
 * 用于编辑时即时反馈；最终渲染始终以服务端 renderMarkdown 为准。
 */

/**
 * 把 Markdown 转成可内嵌预览的 HTML 片段。
 *
 * @param md Markdown 原文。
 * @returns 已做基础转义的 HTML。
 */
export function previewHtml(md: string): string {
  const escaped: string = md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((block: string): string => {
      const heading = /^(#{1,6})\s+(.*)$/.exec(block.trim());
      if (heading !== null) {
        const level: number = heading[1].length;
        return `<h${level}>${heading[2]}</h${level}>`;
      }
      if (/^[-\d]/.test(block.trim())) {
        const items: string[] = block
          .split("\n")
          .map((line: string): string => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").trim())
          .filter((line: string): boolean => line.length > 0);
        return `<ul>${items.map((item: string): string => `<li>${item}</li>`).join("")}</ul>`;
      }
      return `<p>${block.replace(/\n/g, "<br/>")}</p>`;
    })
    .join("")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img alt="$1" src="$2" style="max-width:100%"/>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
