/**
 * URL 友好标识生成工具。
 *
 * 规则：Unicode NFKC 归一化、转小写、空白与下划线转连字符、
 * 移除标点与特殊字符（保留 Unicode 字母与数字）、合并连续连字符并去除首尾连字符。
 * 中文等 Unicode 字母会被保留，不额外做拼音转换。
 */

/**
 * 将任意标题转换为 slug。
 *
 * @param input 原始标题文本。
 * @returns slug 字符串；输入为空或仅含特殊字符时返回空字符串。
 */
export function slugify(input: string): string {
  return input
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}
