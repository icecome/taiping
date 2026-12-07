/**
 * 稳定媒体 URL 解析。
 *
 * 查询 media_assets + media_locations + KV 健康（media:health:{provider}），
 * 按 media.default_provider → fallback 顺序选择健康 location；
 * 结果在 KV 缓存 60s（键 media:url:{assetId}）；任何异常返回 null。
 */

import { CONFIG_KEYS } from "../types";
import type { Env, MediaProvider } from "../types";
import { getSetting } from "../services/settings";
import { readFallbackProviders } from "./fallbacks";
import { getAdapter } from "./factory";
import { isProviderHealthyFromKv } from "./health";
import { DEFAULT_PROVIDER, toProvider } from "./types";
import type { ProviderName } from "./types";

/** KV 稳定 URL 缓存键前缀。 */
const URL_CACHE_PREFIX: string = "media:url:";

/** KV 稳定 URL 缓存 TTL（秒）。 */
const URL_CACHE_TTL_SECONDS: number = 60;

/** media_locations 查询行。 */
interface LocationRow {
  /** 后端名称。 */
  provider: string;
  /** 后端内部对象键。 */
  provider_key: string;
  /** 已存公开 URL。 */
  public_url: string;
  /** 角色。 */
  role: string;
}

/**
 * 解析资产稳定 URL；任何异常返回 null。
 *
 * @param env Worker 环境绑定。
 * @param assetId 稳定媒体 ID。
 * @returns 公开绝对 URL 或 null。
 */
export async function resolveStableUrl(env: Env, assetId: string): Promise<string | null> {
  try {
    const cacheKey: string = `${URL_CACHE_PREFIX}${assetId}`;
    const cached: string | null = await env.KV.get(cacheKey);
    if (cached !== null && cached.length > 0) {
      return cached;
    }

    const result = await env.DB.prepare("SELECT id FROM media_assets WHERE id = ?")
      .bind(assetId)
      .first<{ id: string }>();
    if (result === null) {
      return null;
    }
    const rows = await env.DB.prepare(
      "SELECT provider, provider_key, public_url, role FROM media_locations WHERE asset_id = ?",
    )
      .bind(assetId)
      .all<LocationRow>();
    const locations: Map<ProviderName, LocationRow> = new Map();
    for (const row of rows.results) {
      const provider: ProviderName | null = toProvider(row.provider);
      if (provider !== null && !locations.has(provider)) {
        locations.set(provider, row);
      }
    }
    if (locations.size === 0) {
      return null;
    }

    const configuredDefault: unknown = await getSetting<unknown>(
      env,
      CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER,
      env.DEFAULT_PROVIDER || DEFAULT_PROVIDER,
    );
    const defaultProvider: ProviderName =
      toProvider(configuredDefault) ?? DEFAULT_PROVIDER;
    const fallbacks: ProviderName[] = await readFallbackProviders(env);
    const order: ProviderName[] = [defaultProvider];
    for (const provider of fallbacks) {
      if (!order.includes(provider)) {
        order.push(provider);
      }
    }
    for (const provider of order) {
      const location: LocationRow | undefined = locations.get(provider);
      if (location === undefined) {
        continue;
      }
      const healthy: boolean = await isProviderHealthyFromKv(env, provider);
      if (!healthy) {
        continue;
      }
      let publicUrl: string = location.public_url;
      if (publicUrl.length === 0) {
        const adapter = getAdapter(env, provider);
        publicUrl = await adapter.getPublicUrl({
          provider,
          key: location.provider_key,
          publicUrl: "",
        });
      }
      await env.KV.put(cacheKey, publicUrl, { expirationTtl: URL_CACHE_TTL_SECONDS });
      return publicUrl;
    }
    return null;
  } catch {
    return null;
  }
}

/** 保留供外部使用的 provider 类型重导出。 */
export type { MediaProvider };
