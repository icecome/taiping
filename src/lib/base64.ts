/**
 * base64 编解码（标准字母表）。
 *
 * 分块编码避免大文件时 String.fromCharCode 参数过多导致栈溢出；
 * 解码逐字节构造 Uint8Array，供上传、GitHub Contents API 与测试共用。
 */

/**
 * 将字节数组编码为 base64 字符串。
 *
 * @param bytes 原始字节。
 * @returns base64 文本。
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary: string = "";
  const chunkSize: number = 0x8000;
  for (let i: number = 0; i < bytes.length; i += chunkSize) {
    const chunk: Uint8Array = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * 将 base64 字符串解码为字节数组。
 *
 * @param encoded base64 文本。
 * @returns 解码后的字节数组；非法输入抛出 SyntaxError。
 */
export function base64ToBytes(encoded: string): Uint8Array {
  const binary: string = atob(encoded);
  const bytes: Uint8Array = new Uint8Array(binary.length);
  for (let i: number = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
