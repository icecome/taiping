/**
 * 媒体路由：稳定媒体 URL 跳转、管理端上传与列表。
 *
 * - GET  /m/:assetId                  → 302 到健康 provider（KV 缓存 60s），失败返回占位图/503。
 * - POST /api/admin/media/upload     → multipart/form-data 上传，写主 provider（GitHub）与 D1，
 *                                      投递镜像队列，返回 {code,data,message}。
 * - GET  /api/admin/media/list       → 列出 media_assets 与 media_locations。
 *
 * /api/admin/media/* 由本文件自行鉴权：admin 路由对该前缀直接让位，
 * 若此处不校验，上传与列表将对匿名请求开放。
 * 未匹配的路径返回 null，交由入口继续分派。
 */

import { CONFIG_KEYS } from "../types";
import type { Env } from "../types";
import { AppError } from "../lib/errors";
import { newId } from "../lib/id";
import { json, jsonError, jsonFromError, securityHeaders } from "../lib/response";
import { requireAdmin } from "../lib/auth";
import { getSetting } from "../services/settings";
import { getAdapter } from "../media/factory";
import { allProviders, healthKey } from "../media/health";
import { base64ToBytes } from "../lib/base64";
import { sha256Hex } from "../lib/crypto";
import { resolveStableUrl } from "../media/stable-url";
import { DEFAULT_PROVIDER, toProvider } from "../media/types";
import type { MediaRef, ProviderName } from "../media/types";

/** 1x1 透明 PNG（base64），稳定 URL 解析失败时的占位内容。 */
const PLACEHOLDER_PNG_BASE64: string =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

/** 缓存控制头：公开缓存 60 秒。 */
const CACHE_CONTROL: string = "public,max-age=60";

/** 管理端媒体端点前缀。 */
const MEDIA_PREFIX: string = "/api/admin/media/";

/** 上传字节上限（10 MiB）。 */
const MAX_UPLOAD_BYTES: number = 10 * 1024 * 1024;

/**
 * 允许上传的 MIME 类型与对应魔数校验。
 *
 * 不信任客户端 file.type：先按声明的 MIME 收窄，再用文件头字节复核；
 * SVG 可内嵌脚本，不纳入白名单。
 */
const ALLOWED_MIME: ReadonlyMap<string, (bytes: Uint8Array) => boolean> = new Map([
  ["image/png", (b: Uint8Array): boolean => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ["image/jpeg", (b: Uint8Array): boolean => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/gif", (b: Uint8Array): boolean => b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38],
  [
    "image/webp",
    (b: Uint8Array): boolean =>
      b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  ],
]);

/** media_locations 列表行。 */
interface LocationRow {
  /** 位置 ID。 */
  id: string;
  /** 资产 ID。 */
  asset_id: string;
  /** 后端。 */
  provider: string;
  /** 对象键。 */
  provider_key: string;
  /** 公开 URL。 */
  public_url: string;
  /** 角色。 */
  role: string;
  /** 健康状态。 */
  health: string;
  /** 最近检查时间。 */
  last_checked_at: string | null;
}

/** media_assets 列表行。 */
interface AssetRow {
  /** 资产 ID。 */
  id: string;
  /** 内容哈希。 */
  hash: string;
  /** MIME 类型。 */
  mime: string;
  /** 字节数。 */
  size: number;
  /** 图片宽度。 */
  width: number | null;
  /** 图片高度。 */
  height: number | null;
  /** 替代文本。 */
  alt: string;
  /** 说明。 */
  caption: string;
  /** 创建时间。 */
  created_at: string;
}

/**
 * 返回占位 PNG 响应。
 *
 * @param status HTTP 状态码。
 * @returns Response 实例。
 */
function placeholder(status: number = 503): Response {
  const bytes: Uint8Array = base64ToBytes(PLACEHOLDER_PNG_BASE64);
  return new Response(bytes, {
    status,
    headers: securityHeaders({ "Content-Type": "image/png", "Cache-Control": "no-store" }),
  });
}

/**
 * 处理 GET /m/:assetId。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns HTTP 响应。
 */
async function handleStableMedia(env: Env, assetId: string): Promise<Response> {
  const url: string | null = await resolveStableUrl(env, assetId);
  if (url === null) {
    return placeholder(503);
  }
  // Response.redirect() 返回的响应头是 immutable，必须一次性构造带缓存头的响应。
  return new Response(null, {
    status: 302,
    headers: securityHeaders({ Location: url, "Cache-Control": CACHE_CONTROL }),
  });
}

/**
 * 读取 multipart 中的文件字段并做大小与类型校验。
 *
 * @param request 入站请求。
 * @returns 文件字节、声明 MIME 与原始文件名。
 * @throws AppError 400/413 输入不合法或超限。
 */
async function readUpload(
  request: Request,
): Promise<{ bytes: Uint8Array; mime: string; filename: string }> {
  const contentType: string = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    throw new AppError("Expected multipart/form-data", 400, "INVALID_CONTENT_TYPE");
  }
  const declaredLength: number = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES + 8192) {
    throw new AppError(`File too large, limit is ${MAX_UPLOAD_BYTES} bytes`, 413, "FILE_TOO_LARGE");
  }

  const form: FormData = await request.formData();
  const file: unknown = form.get("file");
  if (
    file === null ||
    typeof file === "string" ||
    typeof (file as { arrayBuffer?: unknown }).arrayBuffer !== "function"
  ) {
    throw new AppError("Missing file field", 400, "INVALID_INPUT");
  }
  const uploaded = file as { arrayBuffer(): Promise<ArrayBuffer>; name?: string; type?: string };
  const bytes: Uint8Array = new Uint8Array(await uploaded.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new AppError("Empty file", 400, "INVALID_INPUT");
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new AppError(`File too large, limit is ${MAX_UPLOAD_BYTES} bytes`, 413, "FILE_TOO_LARGE");
  }

  const mime: string = (uploaded.type ?? "").split(";")[0].trim().toLowerCase();
  const magicCheck = ALLOWED_MIME.get(mime);
  if (magicCheck === undefined) {
    throw new AppError(
      `Unsupported media type: ${mime.length > 0 ? mime : "unknown"}, allowed: ${[...ALLOWED_MIME.keys()].join(", ")}`,
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  }
  if (!magicCheck(bytes)) {
    throw new AppError("File content does not match declared media type", 415, "MAGIC_MISMATCH");
  }
  return { bytes, mime, filename: (uploaded.name ?? "").trim() };
}

/**
 * 读取 provider 健康状态：KV 中 media:health:* 与最近一次检查时间。
 *
 * @param env Worker 环境绑定。
 * @returns 每个 provider 的健康标记。
 */
async function handleHealth(env: Env): Promise<Response> {
  const providers = allProviders();
  const items: Array<{ provider: string; healthy: boolean }> = [];
  for (const provider of providers) {
    const flag: string | null = await env.KV.get(healthKey(provider));
    items.push({ provider, healthy: flag === "1" });
  }
  return json({ items });
}

/**
 * 更新媒体资产的 alt 与 caption。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns 更新后的资产行。
 */
async function handleUpdateAsset(request: Request, env: Env, assetId: string): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("invalid");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Invalid JSON body", 400, 40000);
  }
  const existing = await env.DB.prepare("SELECT id FROM media_assets WHERE id = ?")
    .bind(assetId)
    .first<{ id: string }>();
  if (existing === null) {
    throw new AppError("Media asset not found", 404, "MEDIA_NOT_FOUND");
  }
  const sets: string[] = [];
  const params: Array<string | number> = [];
  if (typeof body.alt === "string") {
    sets.push("alt = ?");
    params.push(body.alt.slice(0, 256));
  }
  if (typeof body.caption === "string") {
    sets.push("caption = ?");
    params.push(body.caption.slice(0, 512));
  }
  if (sets.length === 0) {
    return jsonError("alt or caption is required", 400, 40000);
  }
  params.push(assetId);
  await env.DB.prepare(`UPDATE media_assets SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...params)
    .run();
  const row = await env.DB.prepare(
    "SELECT id, hash, mime, size, width, height, alt, caption, created_at FROM media_assets WHERE id = ?",
  )
    .bind(assetId)
    .first();
  return json(row);
}

/**
 * 删除媒体资产：先尽力删各 provider 上的对象，再删 D1 记录。
 *
 * provider 删除失败不阻断流程：元数据删除后对象成为孤儿，
 * 比让用户卡在「删不掉」的状态更符合运维需要，孤儿由 Cron 清理。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns 删除结果与失败的 provider 列表。
 */
async function handleDeleteAsset(env: Env, assetId: string): Promise<Response> {
  const locations = await env.DB.prepare(
    "SELECT provider, provider_key FROM media_locations WHERE asset_id = ?",
  )
    .bind(assetId)
    .all<{ provider: string; provider_key: string }>();
  const failed: string[] = [];
  for (const location of locations.results) {
    const provider: ProviderName | null = toProvider(location.provider);
    if (provider === null) {
      continue;
    }
    try {
      await getAdapter(env, provider).delete({ key: location.provider_key, publicUrl: "", provider });
    } catch (error) {
      console.error(`[media.delete] provider=${provider} asset=${assetId}`, error);
      failed.push(provider);
    }
  }
  await env.DB.prepare("DELETE FROM media_assets WHERE id = ?").bind(assetId).run();
  await env.KV.delete(`media:url:${assetId}`).catch((): void => undefined);
  return json({ deleted: true, providerFailures: failed });
}

/**
 * 重新把资产镜像到所有备用 provider。
 *
 * @param env Worker 环境绑定。
 * @param assetId 资产 ID。
 * @returns 投递结果。
 */
async function handleRemirror(env: Env, assetId: string): Promise<Response> {
  const asset = await env.DB.prepare("SELECT id FROM media_assets WHERE id = ?")
    .bind(assetId)
    .first<{ id: string }>();
  if (asset === null) {
    throw new AppError("Media asset not found", 404, "MEDIA_NOT_FOUND");
  }
  await env.PUBLISH_QUEUE.send({
    id: newId("job"),
    post_id: "",
    kind: "mirror_media",
    status: "pending",
    payload_json: JSON.stringify({ assetId }),
    attempts: 0,
  });
  return json({ queued: true });
}

/**
 * 处理 multipart 上传请求。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns HTTP 响应。
 */
async function handleUpload(request: Request, env: Env): Promise<Response> {
  try {
    const { bytes, mime, filename } = await readUpload(request);
    const hash: string = await sha256Hex(bytes);
    const assetId: string = hash.slice(0, 16);
    const postId: string = await resolveUploadPostId(request, env);
    // 空串不等于 NULL：media_assets.post_id 有外键约束，空串会触发
    // FOREIGN KEY constraint failed。独立媒体必须以 NULL 落库。
    const postIdValue: string | null = postId.length === 0 ? null : postId;

    const configuredProvider: unknown = await getSetting<unknown>(
      env,
      CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER,
      env.DEFAULT_PROVIDER || DEFAULT_PROVIDER,
    );
    const provider: ProviderName = toProvider(configuredProvider) ?? DEFAULT_PROVIDER;

    let ref: MediaRef;
    try {
      ref = await getAdapter(env, provider).put(assetId, bytes, { mime, size: bytes.byteLength, hash });
    } catch (error) {
      // 上游错误细节只进日志，不回传客户端：GitHub/S3 的错误体含账号与桶信息。
      console.error(`[media.upload] provider=${provider} error`, error);
      throw new AppError(`Upload to ${provider} failed`, 502, "STORAGE_UNAVAILABLE");
    }

    const now: string = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO media_assets (id, hash, mime, size, width, height, alt, caption, post_id, created_at) " +
        "VALUES (?, ?, ?, ?, NULL, NULL, ?, '', ?, ?) " +
        "ON CONFLICT(id) DO NOTHING",
    )
      .bind(assetId, hash, mime, bytes.byteLength, filename, postIdValue, now)
      .run();
    await env.DB.prepare(
      "INSERT INTO media_locations " +
        "(id, asset_id, provider, provider_key, public_url, role, health, last_checked_at) " +
        "VALUES (?, ?, ?, ?, ?, 'primary', 'healthy', ?) " +
        "ON CONFLICT(id) DO UPDATE SET " +
        "provider_key = excluded.provider_key, public_url = excluded.public_url, " +
        "health = excluded.health, last_checked_at = excluded.last_checked_at",
    )
      .bind(`${assetId}-${provider}-primary`, assetId, provider, ref.key, ref.publicUrl, now)
      .run();
    await env.KV.put(`media:health:${provider}`, "1", { expirationTtl: 300 });

    await env.PUBLISH_QUEUE.send({
      id: newId("job"),
      post_id: postId === "" ? "" : postId,
      kind: "mirror_media",
      status: "pending",
      payload_json: JSON.stringify({ assetId }),
      attempts: 0,
    });

    return json({ assetId, url: `/m/${assetId}` }, 201);
  } catch (error) {
    return jsonFromError(error);
  }
}

/**
 * 解析上传请求声明的归属文章；文章不存在时拒绝上传。
 *
 * 镜像任务投递到 Queue 时需要一个语义正确的 post_id，不能让调用方伪装成
 * 任意文章 ID。未提供时返回空串（表示独立媒体）。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 文章 ID 或空串。
 */
async function resolveUploadPostId(request: Request, env: Env): Promise<string> {
  const raw: string | null = request.headers.get("X-Post-Id");
  const postId: string = (raw ?? "").trim();
  if (postId.length === 0) {
    return "";
  }
  const found = await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(postId).first<{ id: string }>();
  if (found === null) {
    throw new AppError("X-Post-Id does not reference an existing article", 400, "INVALID_POST_ID");
  }
  return postId;
}

/**
 * 处理 GET /api/admin/media/list。
 *
 * @param env Worker 环境绑定。
 * @returns HTTP 响应。
 */
async function handleList(env: Env): Promise<Response> {
  const assets = await env.DB.prepare(
    "SELECT id, hash, mime, size, width, height, alt, caption, created_at " +
      "FROM media_assets ORDER BY created_at DESC",
  ).all<AssetRow>();
  const locations = await env.DB.prepare(
    "SELECT id, asset_id, provider, provider_key, public_url, role, health, last_checked_at " +
      "FROM media_locations ORDER BY asset_id, role",
  ).all<LocationRow>();
  return json({ assets: assets.results, locations: locations.results });
}

/**
 * 媒体路由分派入口。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 命中时返回 Response，未命中返回 null。
 */
export async function handleMedia(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  const pathname: string = url.pathname;

  if (request.method === "GET" || request.method === "HEAD") {
    const match = pathname.match(/^\/m\/([^/]+)$/);
    if (match !== null) {
      let assetId: string;
      try {
        assetId = decodeURIComponent(match[1]);
      } catch {
        return placeholder(404);
      }
      return handleStableMedia(env, assetId);
    }
  }

  if (!pathname.startsWith(MEDIA_PREFIX)) {
    return null;
  }
  // 管理端媒体端点必须在路由层先鉴权，不能依赖调用方。
  if (!(await requireAdmin(request, env))) {
    return jsonError("Unauthorized", 401, 40100);
  }

  try {
    if (request.method === "GET" && pathname === `${MEDIA_PREFIX}list`) {
      return await handleList(env);
    }
    if (request.method === "POST" && pathname === `${MEDIA_PREFIX}upload`) {
      return await handleUpload(request, env);
    }
    if (request.method === "GET" && pathname === `${MEDIA_PREFIX}health`) {
      return await handleHealth(env);
    }
    const metaMatch: RegExpExecArray | null = /^\/api\/admin\/media\/assets\/([^/]+)$/.exec(pathname);
    if (metaMatch !== null) {
      const assetId: string = decodeURIComponent(metaMatch[1]);
      if (request.method === "PATCH" || request.method === "PUT") {
        return await handleUpdateAsset(request, env, assetId);
      }
      if (request.method === "DELETE") {
        return await handleDeleteAsset(env, assetId);
      }
    }
    const mirrorMatch: RegExpExecArray | null = /^\/api\/admin\/media\/assets\/([^/]+)\/mirror$/.exec(pathname);
    if (mirrorMatch !== null && request.method === "POST") {
      return await handleRemirror(env, decodeURIComponent(mirrorMatch[1]));
    }
    return jsonError("Media endpoint not found", 404, 40400);
  } catch (error) {
    return jsonFromError(error);
  }
}
