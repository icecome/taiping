/**
 * 站点设置服务。
 *
 * D1 settings 表为真源；KV 以 "settings:all" 为键缓存全部配置，TTL 300 秒。
 * 写操作在更新 D1 后同步刷新 KV 缓存，避免读到旧值。
 */

import { CONFIG_KEYS } from "../types";
import type { ConfigKey, Env } from "../types";

/** KV 缓存键。 */
export const SETTINGS_CACHE_KEY: string = "settings:all";
/** KV 缓存有效期（秒）。 */
export const SETTINGS_CACHE_TTL_SECONDS: number = 300;

/** D1 settings 行结构。 */
interface SettingsRow {
  key: string;
  value_json: string;
}

/**
 * 读取 D1 settings 表并构造配置对象。
 *
 * @param env Worker 环境绑定。
 * @returns 完整配置映射。
 */
export async function loadSettingsFromDb(env: Env): Promise<Record<string, unknown>> {
  const result = await env.DB.prepare("SELECT key, value_json FROM settings").all<SettingsRow>();
  const settings: Record<string, unknown> = {};
  for (const row of result.results) {
    settings[row.key] = parseJson(row.value_json);
  }
  return settings;
}

/**
 * 解析 value_json；非法 JSON 时退化为原始字符串。
 *
 * @param raw value_json 列值。
 * @returns 解析后的值。
 */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * 判断 KV 缓存值是否为可用的配置对象。
 *
 * @param value 从 KV 读取的未知值。
 * @returns 是配置对象时返回 true。
 */
function isSettingsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 读取全部设置：优先 KV 缓存，未命中时查 D1 并回写缓存。
 *
 * @param env Worker 环境绑定。
 * @returns 完整配置映射。
 */
export async function getSettings(env: Env): Promise<Record<string, unknown>> {
  const cached: unknown = await env.KV.get(SETTINGS_CACHE_KEY, "json");
  if (isSettingsObject(cached)) {
    return cached;
  }
  const settings: Record<string, unknown> = await loadSettingsFromDb(env);
  await writeSettingsCache(env, settings);
  return settings;
}

/**
 * 写入 settings:all 缓存。
 *
 * cache.rebuildCaches 与 setSetting 需写入同一份缓存，统一走本函数，
 * 避免 TTL 与键名在两处各自硬编码。
 *
 * @param env Worker 环境绑定。
 * @param settings 完整配置映射。
 */
export async function writeSettingsCache(env: Env, settings: Record<string, unknown>): Promise<void> {
  await env.KV.put(SETTINGS_CACHE_KEY, JSON.stringify(settings), { expirationTtl: SETTINGS_CACHE_TTL_SECONDS });
}

/**
 * 归一化留言审核模式：仅 auto 视为自动通过，其余一律 manual。
 *
 * 该规则原先在 admin 路由与 CommentService 各写一遍，集中到此处。
 *
 * @param raw 原始配置值。
 * @returns "auto" 或 "manual"。
 */
export function normalizeReviewMode(raw: string): string {
  return raw === "auto" ? "auto" : "manual";
}

/**
 * 读取单个配置项。
 *
 * @param env Worker 环境绑定。
 * @param key 配置键，建议使用 CONFIG_KEYS 常量。
 * @param fallback 配置缺失时返回的默认值。
 * @returns 配置值或默认值。
 */
export async function getSetting<T>(env: Env, key: ConfigKey | string, fallback: T): Promise<T> {
  const settings: Record<string, unknown> = await getSettings(env);
  const value: unknown = settings[key];
  if (value === undefined) {
    return fallback;
  }
  return value as T;
}

/**
 * 写入单个配置项，并刷新 KV 缓存。
 *
 * @param env Worker 环境绑定。
 * @param key 配置键。
 * @param value 任意可 JSON 序列化的值。
 */
export async function setSetting(env: Env, key: ConfigKey | string, value: unknown): Promise<void> {
  // JSON.stringify(undefined) 返回 undefined；显式落成 "null" 才能保持列非空。
  const serialized: string | undefined = JSON.stringify(value);
  const valueJson: string = serialized === undefined ? "null" : serialized;
  await env.DB.prepare(
    "INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
  )
    .bind(key, valueJson, new Date().toISOString())
    .run();

  await env.KV.delete(SETTINGS_CACHE_KEY);
  await writeSettingsCache(env, await loadSettingsFromDb(env));
}

/**
 * 判断内置模块是否启用。
 *
 * @param env Worker 环境绑定。
 * @param module 模块名，comments 或 analytics。
 * @returns 模块启用时返回 true。
 */
export async function isModuleEnabled(env: Env, module: "comments" | "analytics"): Promise<boolean> {
  if (module === "comments") {
    const fallback: boolean = env.COMMENTS_ENABLED !== "false";
    return (await getSetting<boolean>(env, CONFIG_KEYS.MODULES_COMMENTS_ENABLED, fallback)) === true;
  }
  const fallback: boolean = env.ANALYTICS_ENABLED !== "false";
  return (await getSetting<boolean>(env, CONFIG_KEYS.MODULES_ANALYTICS_ENABLED, fallback)) === true;
}
