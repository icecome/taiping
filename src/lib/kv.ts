/**
 * KV 计数器：用于失败登录与公开接口的固定窗口限流。
 *
 * KV 非强一致，计数为近似值；限流只需量级正确，不要求精确。
 */

import type { Env } from "../types";

/**
 * 在固定窗口内自增计数并返回自增后的值。
 *
 * @param env Worker 环境绑定。
 * @param key KV 键。
 * @param ttlSeconds 窗口长度（秒），首次写入时生效。
 * @returns 自增后的计数值。
 */
export async function hitCounter(env: Env, key: string, ttlSeconds: number): Promise<number> {
  const raw: string | null = await env.KV.get(key);
  const current: number = raw === null ? 0 : Number(raw);
  const next: number = Number.isFinite(current) ? current + 1 : 1;
  await env.KV.put(key, String(next), { expirationTtl: Math.max(60, Math.floor(ttlSeconds)) });
  return next;
}
