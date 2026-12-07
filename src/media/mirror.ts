/**
 * 媒体镜像任务。
 *
 * 从配置的 fallback providers 读取列表，对每个后端：
 * 从源 provider 的公开 URL 拉取字节 → adapter.put 复制 →
 * 写 media_locations(role='mirror', health='healthy')；
 * 失败写 health='unhealthy' 并投递 PUBLISH_QUEUE mirror-media 重试任务。
 */

import type { Env } from "../types";
import { newId } from "../lib/id";
import { readFallbackProviders } from "./fallbacks";
import { getAdapter } from "./factory";
import { toProvider } from "./types";
import type { MediaPutMeta, MediaRef, ProviderName } from "./types";

/** 单次镜像重试的尝试上限。 */
const MAX_MIRROR_ATTEMPTS: number = 5;

/** 拉取源字节的超时（毫秒）。 */
const FETCH_TIMEOUT_MS: number = 10000;

/** media_locations 查询行。 */
interface LocationRow {
  /** 位置 ID。 */
  id: string;
  /** 后端名称。 */
  provider: string;
  /** 对象键。 */
  provider_key: string;
  /** 公开 URL。 */
  public_url: string;
  /** 角色。 */
  role: string;
}

/** media_assets 查询行。 */
interface AssetRow {
  /** 资产 ID。 */
  id: string;
  /** 内容哈希。 */
  hash: string;
  /** MIME 类型。 */
  mime: string;
  /** 字节数。 */
  size: number;
}

/**
 * 从源公开 URL 拉取对象字节。
 *
 * @param sourceUrl 源公开 URL。
 * @returns 字节数组。
 */
async function fetchBytes(sourceUrl: string): Promise<Uint8Array> {
  // 源站挂起会占满 Worker CPU 预算，必须显式超时。
  const response: Response = await fetch(sourceUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Fetch source media failed: ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * 从 D1 读取镜像来源信息（优先 primary location）。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns 源 provider、对象键、公开 URL 与资产元数据。
 */
async function readSource(
  env: Env,
  assetId: string,
): Promise<{ provider: ProviderName; key: string; publicUrl: string; meta: MediaPutMeta }> {
  const asset = await env.DB.prepare(
    "SELECT id, hash, mime, size FROM media_assets WHERE id = ?",
  )
    .bind(assetId)
    .first<AssetRow>();
  if (asset === null) {
    throw new Error(`Media asset not found: ${assetId}`);
  }
  const locations = await env.DB.prepare(
    "SELECT id, provider, provider_key, public_url, role FROM media_locations " +
      "WHERE asset_id = ? ORDER BY CASE role WHEN 'primary' THEN 0 ELSE 1 END",
  )
    .bind(assetId)
    .all<LocationRow>();
  const primary: LocationRow | undefined = locations.results.find(
    (row: LocationRow): boolean => row.role === "primary",
  );
  const source: LocationRow | undefined = primary ?? locations.results[0];
  if (source === undefined) {
    throw new Error(`No location for media asset: ${assetId}`);
  }
  const provider: ProviderName | null = toProvider(source.provider);
  if (provider === null) {
    throw new Error(`Invalid source provider: ${source.provider}`);
  }
  let publicUrl: string = source.public_url;
  if (publicUrl.length === 0) {
    const adapter = getAdapter(env, provider);
    publicUrl = await adapter.getPublicUrl({
      provider,
      key: source.provider_key,
      publicUrl: "",
    });
  }
  return {
    provider,
    key: source.provider_key,
    publicUrl,
    meta: { mime: asset.mime, size: asset.size, ...(asset.hash ? { hash: asset.hash } : {}) },
  };
}

/**
 * 写入或更新镜像位置记录。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @param provider 后端名称。
 * @param key 对象键。
 * @param publicUrl 公开 URL。
 * @param health 健康状态。
 */
async function upsertLocation(
  env: Env,
  assetId: string,
  provider: ProviderName,
  key: string,
  publicUrl: string,
  health: "healthy" | "unhealthy",
): Promise<void> {
  const id: string = `${assetId}-${provider}-mirror`;
  const checkedAt: string = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO media_locations " +
      "(id, asset_id, provider, provider_key, public_url, role, health, last_checked_at) " +
      "VALUES (?, ?, ?, ?, ?, 'mirror', ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET " +
      "provider_key = excluded.provider_key, public_url = excluded.public_url, " +
      "health = excluded.health, last_checked_at = excluded.last_checked_at",
  )
    .bind(id, assetId, provider, key, publicUrl, health, checkedAt)
    .run();
  await env.KV.put(
    `media:health:${provider}`,
    health === "healthy" ? "1" : "0",
    { expirationTtl: 300 },
  );
}

/**
 * 投递镜像重试任务。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @param attempts 已尝试次数。
 */
async function enqueueRetry(env: Env, assetId: string, attempts: number): Promise<void> {
  // 达到上限后停止重投：原先每次失败都恒定写 attempts=1，形成自激队列。
  if (attempts > MAX_MIRROR_ATTEMPTS) {
    return;
  }
  const postId: string = await postIdOf(env, assetId);
  await env.PUBLISH_QUEUE.send({
    id: newId("job"),
    post_id: postId,
    kind: "mirror-media",
    status: "pending",
    payload_json: JSON.stringify({ assetId }),
    attempts,
  });
}

/**
 * 读取资产归属文章，供镜像任务填写合法的 post_id。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns 文章 ID；独立媒体返回空串。
 */
async function postIdOf(env: Env, assetId: string): Promise<string> {
  const row = await env.DB.prepare("SELECT post_id FROM media_assets WHERE id = ?")
    .bind(assetId)
    .first<{ post_id: string | null }>();
  return row?.post_id ?? "";
}

/**
 * 将资产镜像到所有 fallback 后端。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @param sourceRef 可选：显式指定源引用；省略时从 D1 推导。
 * @param attempt 当前已尝试次数，由队列消息透传，用于封顶重投。
 */
export async function mirrorAsset(
  env: Env,
  assetId: string,
  sourceRef?: MediaRef,
  attempt: number = 0,
): Promise<void> {
  const source = sourceRef === undefined
    ? await readSource(env, assetId)
    : {
        provider: sourceRef.provider,
        key: sourceRef.key,
        publicUrl: sourceRef.publicUrl.length > 0
          ? sourceRef.publicUrl
          : await getAdapter(env, sourceRef.provider).getPublicUrl(sourceRef),
        meta: { mime: "application/octet-stream", size: 0 } as MediaPutMeta,
      };
  const bytes: Uint8Array = await fetchBytes(source.publicUrl);
  const meta: MediaPutMeta = {
    mime: source.meta.mime,
    size: bytes.byteLength,
    ...(source.meta.hash === undefined ? {} : { hash: source.meta.hash }),
  };
  const providers: ProviderName[] = await readFallbackProviders(env);

  for (const provider of providers) {
    if (provider === source.provider) {
      continue;
    }
    const key: string = `${assetId}`;
    try {
      const adapter = getAdapter(env, provider);
      const ref: MediaRef = await adapter.put(key, bytes, meta);
      await upsertLocation(env, assetId, provider, ref.key, ref.publicUrl, "healthy");
    } catch {
      try {
        await upsertLocation(env, assetId, provider, key, "", "unhealthy");
      } catch {
        // 位置持久化失败不阻塞重试投递。
      }
      try {
        await enqueueRetry(env, assetId, attempt + 1);
      } catch {
        // 队列不可用时不抛出，避免拖垮主流程。
      }
    }
  }
}
