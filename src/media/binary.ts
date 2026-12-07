/**
 * 媒体层工具：对象键规范化与公开 URL 拼接。
 *
 * base64 编解码与 SHA-256 摘要已收敛到 lib/crypto 与 lib/base64，这里只保留
 * 媒体特有的键处理，避免同一算法在两处各有一份实现。
 */

export { base64ToBytes, bytesToBase64 } from "../lib/base64";
export { sha256Hex } from "../lib/crypto";

/**
 * 拼接后端公开 URL 前缀与对象键，消除重复斜杠。
 *
 * @param baseUrl 公开 URL 前缀。
 * @param key 对象键。
 * @returns 规范化后的绝对 URL。
 */
export function joinPublicUrl(baseUrl: string, key: string): string {
  const trimmedBase: string = baseUrl.replace(/\/+$/g, "");
  const trimmedKey: string = key.replace(/^\/+/g, "");
  return `${trimmedBase}/${trimmedKey}`;
}

/**
 * 规范化对象键，去掉前导斜杠并校验非空。
 *
 * @param key 原始对象键。
 * @returns 规范化后的对象键。
 */
export function normalizeKey(key: string): string {
  const normalized: string = key.replace(/^\/+/g, "");
  if (normalized.length === 0) {
    throw new Error("Media object key must not be empty");
  }
  return normalized;
}
