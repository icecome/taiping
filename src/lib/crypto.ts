/**
 * 编码与签名工具：UTF-8 编码、base64url 编解码、HMAC-SHA256、常量时间比较。
 *
 * auth（会话签名）与 publish（预览签名）共用本实现，避免两份实现漂移导致
 * 签名互不兼容。
 */

/**
 * 将文本编码为 UTF-8 字节数组。
 *
 * @param text 输入文本。
 * @returns UTF-8 字节数组。
 */
export function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * 将字节数组编码为 base64url（无填充）。
 *
 * @param bytes 输入字节。
 * @returns base64url 字符串。
 */
export function toBase64Url(bytes: Uint8Array): string {
  let binary: string = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * 将 base64url 字符串解码为字节数组。
 *
 * @param text base64url 字符串。
 * @returns 字节数组；非法输入返回 null。
 */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) {
    return null;
  }
  try {
    const padded: string = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
    const binary: string = atob(padded);
    const bytes: Uint8Array = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * 计算 HMAC-SHA256 签名。
 *
 * @param secret 原始密钥。
 * @param data 待签名文本。
 * @returns base64url 签名串。
 */
export async function hmacSign(secret: string, data: string): Promise<string> {
  const key: CryptoKey = await crypto.subtle.importKey(
    "raw",
    utf8Encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature: ArrayBuffer = await crypto.subtle.sign("HMAC", key, utf8Encode(data));
  return toBase64Url(new Uint8Array(signature));
}

/**
 * 常量时间字符串比较。
 *
 * 逐字节异或累积，长度不同也走完整循环，避免长度与内容通过时间泄露。
 *
 * @param left 待比较字符串。
 * @param right 基准字符串。
 * @returns 完全相等时返回 true。
 */
export function constantTimeEqual(left: string, right: string): boolean {
  const a: Uint8Array = utf8Encode(left);
  const b: Uint8Array = utf8Encode(right);
  const length: number = Math.max(a.length, b.length);
  let diff: number = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/**
 * 计算 SHA-256 摘要并返回小写十六进制串。
 *
 * @param bytes 输入字节。
 * @returns 64 位十六进制摘要。
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * 将字节数组转为小写十六进制串。
 *
 * @param bytes 输入字节。
 * @returns 十六进制字符串。
 */
export function bytesToHex(bytes: Uint8Array): string {
  let hex: string = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}
