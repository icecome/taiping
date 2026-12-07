/**
 * 唯一 ID 生成：统一前缀格式，全项目复用同一实现。
 */

/**
 * 生成带前缀的稳定唯一 ID。
 *
 * @param prefix ID 前缀，例如 post、ver、job。
 * @returns 形如 `${prefix}_${去掉连字符的 UUID}`。
 */
export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}
