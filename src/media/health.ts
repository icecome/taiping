/**
 * 媒体后端健康检查。
 *
 * github：对公开 URL 发 HEAD；r2：使用 binding.head；s3：使用适配器 exists。
 * 结果写回 media_locations.health 与 KV（键 media:health:{provider}，TTL 300s）。
 * 受 D1 CHECK 约束，健康值使用 healthy/unhealthy/unknown。
 */

import type { Env, MediaProvider } from "../types";
import { getAdapter } from "./factory";
import { PROVIDER_NAMES } from "./types";
import type { ProviderName } from "./types";

/** KV 健康键前缀。 */
const HEALTH_KEY_PREFIX: string = "media:health:";

/** KV 健康缓存 TTL（秒）。 */
const HEALTH_TTL_SECONDS: number = 300;

/** KV 中值为 1 表示健康。 */
const HEALTHY_FLAG: string = "1";

/** KV 中值为 0 表示不健康。 */
const UNHEALTHY_FLAG: string = "0";

/**
 * 返回所有受支持的 provider。
 *
 * @returns provider 列表。
 */
export function allProviders(): ProviderName[] {
  return [...PROVIDER_NAMES];
}

/**
 * 返回 KV 健康键。
 *
 * @param provider 后端名称。
 * @returns KV 键。
 */
export function healthKey(provider: ProviderName): string {
  return `${HEALTH_KEY_PREFIX}${provider}`;
}

/**
 * 从 KV 读取健康状态。
 *
 * @param env Worker 环境绑定。
 * @param provider 后端名称。
 * @returns 健康时 true，不健康/缺失时 false。
 */
export async function isProviderHealthyFromKv(env: Env, provider: ProviderName): Promise<boolean> {
  const value: string | null = await env.KV.get(healthKey(provider));
  return value === HEALTHY_FLAG;
}

/**
 * 对一个 provider 做实际探测并持久化结果。
 *
 * @param env Worker 环境绑定。
 * @param provider 后端名称。
 * @returns 健康时返回 true。
 */
export async function checkProviderHealth(env: Env, provider: ProviderName): Promise<boolean> {
  let healthy: boolean = false;
  try {
    const adapter = getAdapter(env, provider);
    if (provider === "github") {
      const probeRef = {
        provider,
        key: "__healthcheck__",
        publicUrl: "",
      };
      const url: string = await adapter.getPublicUrl(probeRef);
      const response: Response = await fetch(url, { method: "HEAD" });
      healthy = response.ok || response.status === 404;
    } else {
      // r2/s3 的 exists 对不存在对象返回 false；探测只要调用未抛异常即视为后端可达。
      await adapter.exists({
        provider,
        key: "__healthcheck__",
        publicUrl: "",
      });
      healthy = true;
    }
  } catch {
    healthy = false;
  }

  const health: "healthy" | "unhealthy" = healthy ? "healthy" : "unhealthy";
  const checkedAt: string = new Date().toISOString();
  try {
    await env.DB.prepare(
      "UPDATE media_locations SET health = ?, last_checked_at = ? WHERE provider = ?",
    )
      .bind(health, checkedAt, provider)
      .run();
  } catch {
    // D1 不可用时仍保留 KV 结果，供稳定 URL 解析使用。
  }
  await env.KV.put(healthKey(provider), healthy ? HEALTHY_FLAG : UNHEALTHY_FLAG, {
    expirationTtl: HEALTH_TTL_SECONDS,
  });
  return healthy;
}

/**
 * 检查全部 provider 的健康状态。
 *
 * @param env Worker 环境绑定。
 * @returns 以 provider 名为键的健康映射。
 */
export async function checkAllProviders(env: Env): Promise<Record<ProviderName, boolean>> {
  const result: Record<ProviderName, boolean> = {
    github: false,
    r2: false,
    s3: false,
  };
  const providers: ProviderName[] = allProviders();
  const checks: Promise<boolean>[] = providers.map((provider: ProviderName): Promise<boolean> =>
    checkProviderHealth(env, provider),
  );
  const outcomes: boolean[] = await Promise.all(checks);
  providers.forEach((provider: ProviderName, index: number): void => {
    result[provider] = outcomes[index] === true;
  });
  return result;
}

/** 保留供 route 层使用的 provider 类型重导出。 */
export type { MediaProvider };
