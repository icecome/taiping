/**
 * fallback provider 列表解析。
 *
 * stable-url（选路）与 mirror（复制）原先各有一份逐字相同的实现，
 * 任何 provider 增删都要改两处；这里收敛为唯一实现。
 */

import { CONFIG_KEYS } from "../types";
import type { Env } from "../types";
import { getSetting } from "../services/settings";
import { DEFAULT_FALLBACKS, toProvider } from "./types";
import type { ProviderName } from "./types";

/**
 * 读取并归一化 fallback provider 列表。
 *
 * 配置值允许数组或逗号分隔字符串；非法项丢弃、重复项去重；结果为空时回退默认值。
 *
 * @param env Worker 环境绑定。
 * @returns provider 数组。
 */
export async function readFallbackProviders(env: Env): Promise<ProviderName[]> {
  const stored: unknown = await getSetting<unknown>(
    env,
    CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS,
    [...DEFAULT_FALLBACKS],
  );
  const candidates: unknown[] = Array.isArray(stored)
    ? stored
    : typeof stored === "string"
      ? stored.split(",")
      : [];
  const providers: ProviderName[] = [];
  for (const candidate of candidates) {
    const provider: ProviderName | null = toProvider(
      typeof candidate === "string" ? candidate.trim() : candidate,
    );
    if (provider !== null && !providers.includes(provider)) {
      providers.push(provider);
    }
  }
  return providers.length > 0 ? providers : [...DEFAULT_FALLBACKS];
}
