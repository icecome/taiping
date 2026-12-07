/**
 * KV 缓存通用工具：带 TTL 的 JSON 序列化缓存读取、单键失效与前缀批量重建。
 *
 * 缓存约定：
 * - settings:all 由 settings 服务维护（TTL 300s）。
 * - media:health:{provider} 由 health 服务维护（TTL 300s）。
 * - media:url:{assetId} 由 stable-url 服务维护（TTL 60s）。
 * - feed:{key} 由公开路由 feed 缓存维护（TTL 300s）。
 *
 * 本模块只负责「读缓存/失效/重建」，不覆盖上述服务的写入语义。
 */

import type { Env } from "../types";
import { loadSettingsFromDb, writeSettingsCache } from "./settings";

/**
 * 需要重建的前缀集合。
 *
 * feed: 不在其中：feed 缓存的唯一失效方是 queue 的 refresh_feeds 任务，
 * 放在这里会让重建与任务失效两处互相覆盖。
 */
export const CACHE_PREFIXES: readonly string[] = [
  "settings:",
  "media:health:",
  "media:url:",
] as const;

/** KV list 每次分页大小。Workers KV list 单次最多返回 1000 个键。 */
const LIST_PAGE_SIZE: number = 1000;

/**
 * 生成 feed 缓存键。
 *
 * @param name feed 名称，例如 rss 或 sitemap。
 * @returns KV 键。
 */
export function feedCacheKey(name: string): string {
  return `feed:${name}`;
}

/**
 * 读取缓存；未命中、反序列化失败或类型不符时调用 fetcher 回填。
 *
 * @param env Worker 环境绑定。
 * @param key KV 键。
 * @param ttl 过期时间（秒）。
 * @param fetcher 未命中时生成数据的函数。
 * @returns 缓存或新生成的数据。
 */
export async function getCached<T>(
  env: Env,
  key: string,
  ttl: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const raw: string | null = await env.KV.get(key);
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && parsed !== undefined) {
        return parsed as T;
      }
    } catch {
      // 非法缓存视为未命中，下面重新生成并覆盖。
    }
  }
  const fresh: T = await fetcher();
  await env.KV.put(key, JSON.stringify(fresh) ?? "null", { expirationTtl: ttl });
  return fresh;
}

/**
 * 删除单个缓存键。
 *
 * @param env Worker 环境绑定。
 * @param key KV 键。
 */
export async function invalidateCache(env: Env, key: string): Promise<void> {
  await env.KV.delete(key);
}

/**
 * 列出命名空间中所有键（分页遍历）。
 *
 * Workers KV list API：{ keys, list_complete, cursor }；
 * 当 list_complete=false 时携带 cursor 继续翻页。
 *
 * @param env Worker 环境绑定。
 * @returns 全部键名数组。
 */
async function listAllKeys(env: Env): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  while (true) {
    const page = await env.KV.list(cursor === undefined ? {} : { cursor, limit: LIST_PAGE_SIZE });
    for (const entry of page.keys) {
      keys.push(entry.name);
    }
    if (page.list_complete || page.cursor === undefined || page.cursor === cursor) {
      break;
    }
    cursor = page.cursor;
  }
  return keys;
}

/**
 * 重建缓存：清空已知前缀下的全部键，然后重新读取并回填 settings:all。
 *
 * media:health:* 只清理不回填，由 cronJobs 中随后的 checkAllProviders 重写。
 *
 * 注意：K2 命名空间无法保证跨地域强一致；清空后短时间内可能读到旧值，
 * 但设置服务与健康检查会在下次读取时按 TTL 自动刷新。
 *
 * @param env Worker 环境绑定。
 * @returns 已删除的键数量。
 */
export async function rebuildCaches(env: Env): Promise<number> {
  const allKeys: string[] = await listAllKeys(env);
  const targets: string[] = allKeys.filter((key: string): boolean =>
    CACHE_PREFIXES.some((prefix: string): boolean => key.startsWith(prefix)),
  );

  // 先读 D1 再删缓存：回填数据在删除前就已取到，避免出现「缓存已删、D1 又不可用」
  // 的窗口——那种情况下后续步骤会读到空的 settings。
  const backfill: Record<string, unknown> | null = await loadSettingsFromDb(env).catch((error: unknown) => {
    console.error("[rebuildCaches] load settings failed", error);
    return null;
  });

  for (const key of targets) {
    await env.KV.delete(key);
  }

  // 立即回填设置缓存，避免依赖方读到缺失值后集中打到 D1。
  // 回填复用 settings 服务的唯一实现，不在此重复一份 D1 读取与 TTL。
  // 注意：回填失败必须继续抛出——被吞掉会让 media:health:* 在整轮 cron 中缺失，
  // 使 /m/* 全部退化为 503；宁可整步失败并记入 cronJobs.errors。
  if (backfill !== null) {
    await writeSettingsCache(env, backfill);
  }

  // 媒体健康缓存由 cronJobs 的 checkAllProviders 重建；此处仅确保键被清理。
  return targets.length;
}
