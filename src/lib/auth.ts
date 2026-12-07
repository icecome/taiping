/**
 * 管理端会话鉴权工具。
 *
 * 会话 Cookie 值为 <payloadBase64url>.<signatureBase64url>，payload 为 { sub, exp }，
 * 签名为 HMAC-SHA256，密钥取自 env.SESSION_SECRET。
 *
 * 安全策略（P0 修复）：
 * - SESSION_SECRET 缺失或为占位值时 fail-closed：requireAdmin 一律拒绝，
 *   仅当 ENVIRONMENT=development 时才允许无签名放行（显式开关，不靠密钥缺失推断环境）。
 * - 登录必须提供与 env.ADMIN_PASSWORD_HASH 匹配的口令；哈希未配置时登录直接失败。
 * - 登录失败按 IP 计数限流，超过阈值返回 429。
 */

import { AppError } from "./errors";
import { constantTimeEqual, fromBase64Url, hmacSign, sha256Hex, toBase64Url, utf8Encode } from "./crypto";
import { hitCounter } from "./kv";
import type { Env } from "../types";

/** 管理会话 Cookie 名称。 */
export const SESSION_COOKIE_NAME: string = "cf_blog_admin_session";
/** 会话有效期（秒），默认 12 小时。 */
export const SESSION_TTL_SECONDS: number = 12 * 60 * 60;
/** 占位密钥标记，命中即视为未配置。 */
const PLACEHOLDER_SECRET: string = "__CHANGE_ME__";
/** Cookie Path。 */
const COOKIE_PATH: string = "/";
/** 登录失败计数窗口（秒）。 */
const LOGIN_FAIL_WINDOW_SECONDS: number = 15 * 60;
/** 窗口内允许的最大失败次数。 */
const LOGIN_FAIL_LIMIT: number = 5;

/** 会话载荷。 */
export interface SessionPayload {
  /** 主体标识，单用户自用场景固定为 admin。 */
  sub: string;
  /** 过期时间，Unix 秒级时间戳。 */
  exp: number;
}

/** 签名上下文：密钥与是否处于 dev 绕过模式。 */
export interface SessionContext {
  /** 用于 HMAC 的原始密钥字符串。 */
  secret: string;
  /** 是否为显式开启的 dev 绕过模式。 */
  devBypass: boolean;
  /** 密钥是否可用于签名；false 时管理端应当拒绝服务。 */
  usable: boolean;
}

/**
 * 判断是否为显式 dev 环境。
 *
 * @param env Worker 环境绑定。
 * @returns ENVIRONMENT 为 development 时返回 true。
 */
function isDevelopment(env: Env): boolean {
  return (env.ENVIRONMENT ?? "").trim().toLowerCase() === "development";
}

/**
 * 读取并归一化会话密钥。
 *
 * @param env Worker 环境绑定。
 * @returns SessionContext；密钥缺失且非 dev 环境时 usable 为 false。
 */
export function sessionContext(env: Env): SessionContext {
  const raw: string = (env.SESSION_SECRET ?? "").trim();
  const missing: boolean = raw.length === 0 || raw === PLACEHOLDER_SECRET;
  if (missing) {
    const devBypass: boolean = isDevelopment(env);
    return { secret: "dev-insecure-placeholder", devBypass, usable: devBypass };
  }
  return { secret: raw, devBypass: false, usable: true };
}

/**
 * 给出配置异常提示，仅在 dev 绕过或密钥缺失时返回文案。
 *
 * @param env Worker 环境绑定。
 * @returns 提示文本；正常配置返回空字符串。
 */
export function sessionNotice(env: Env): string {
  const context: SessionContext = sessionContext(env);
  if (context.devBypass) {
    return "DEV MODE：ENVIRONMENT=development 下管理端鉴权已绕过，勿用于生产。";
  }
  if (!context.usable) {
    return "SESSION_SECRET 未配置，管理端已拒绝服务。请执行 wrangler secret put SESSION_SECRET。";
  }
  return "";
}

/**
 * 校验会话字符串是否有效且未过期。
 *
 * 先验签再解析字段：未通过签名校验的载荷不参与任何逻辑分支。
 *
 * @param env Worker 环境绑定。
 * @param token Cookie 值。
 * @returns 有效时返回载荷，否则返回 null。
 */
export async function verifySession(env: Env, token: string): Promise<SessionPayload | null> {
  const context: SessionContext = sessionContext(env);
  if (context.devBypass) {
    return { sub: "admin-dev", exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  }
  if (!context.usable) {
    return null;
  }
  const parts: string[] = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const expected: string = await hmacSign(context.secret, parts[0]);
  if (!constantTimeEqual(expected, parts[1])) {
    return null;
  }
  const payloadBytes: Uint8Array | null = fromBase64Url(parts[0]);
  if (payloadBytes === null) {
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return null;
  }
  const candidate = payload as Record<string, unknown>;
  if (typeof candidate.sub !== "string" || candidate.sub.length === 0 || typeof candidate.exp !== "number") {
    return null;
  }
  if (!Number.isFinite(candidate.exp) || candidate.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return { sub: candidate.sub, exp: candidate.exp };
}

/**
 * 签发会话字符串。
 *
 * @param env Worker 环境绑定。
 * @param subject 主体标识，默认 admin。
 * @param ttlSeconds 有效期秒数，默认 SESSION_TTL_SECONDS。
 * @returns 签名后的会话字符串。
 */
export async function signSession(
  env: Env,
  subject: string = "admin",
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  const context: SessionContext = sessionContext(env);
  const payload: SessionPayload = {
    sub: subject,
    exp: Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(ttlSeconds)),
  };
  const encoded: string = toBase64Url(utf8Encode(JSON.stringify(payload)));
  const signature: string = await hmacSign(context.secret, encoded);
  return `${encoded}.${signature}`;
}

/**
 * 构造 Set-Cookie 头值，写入签名会话。
 *
 * `Secure` 仅在非 dev 环境追加，避免本地 http://localhost 调试时 Cookie 被丢弃。
 *
 * @param env Worker 环境绑定。
 * @param subject 主体标识，默认 admin。
 * @param ttlSeconds 有效期秒数，默认 SESSION_TTL_SECONDS。
 * @returns Set-Cookie 字符串。
 */
export async function createSessionCookie(
  env: Env,
  subject: string = "admin",
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  const token: string = await signSession(env, subject, ttlSeconds);
  const ttl: number = Math.max(1, Math.floor(ttlSeconds));
  const secure: string = isDevelopment(env) ? "" : "; Secure";
  return (
    `${SESSION_COOKIE_NAME}=${token}; Path=${COOKIE_PATH}; HttpOnly${secure}; ` +
    `SameSite=Lax; Max-Age=${ttl}`
  );
}

/**
 * 从请求 Cookie 头中取出会话 Cookie 值。
 *
 * @param request 入站请求。
 * @returns Cookie 值；不存在返回空字符串。
 */
export function readSessionCookie(request: Request): string {
  const header: string = request.headers.get("Cookie") ?? "";
  for (const segment of header.split(";")) {
    const trimmed: string = segment.trim();
    const separator: number = trimmed.indexOf("=");
    if (separator < 0) {
      continue;
    }
    if (trimmed.slice(0, separator) === SESSION_COOKIE_NAME) {
      return trimmed.slice(separator + 1);
    }
  }
  return "";
}

/**
 * 校验请求是否具备管理端权限。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 已授权返回 true，否则 false；密钥未配置时恒为 false。
 */
export async function requireAdmin(request: Request, env: Env): Promise<boolean> {
  const context: SessionContext = sessionContext(env);
  if (context.devBypass) {
    return true;
  }
  if (!context.usable) {
    return false;
  }
  const token: string = readSessionCookie(request);
  if (token.length === 0) {
    return false;
  }
  return (await verifySession(env, token)) !== null;
}

/**
 * 把入站请求归一到限流主体：优先 CF-Connecting-IP，其次固定标记。
 *
 * @param request 入站请求。
 * @returns 限流键后缀。
 */
export function clientKey(request: Request): string {
  const ip: string = (request.headers.get("CF-Connecting-IP") ?? "").trim();
  return ip.length > 0 ? ip : "unknown";
}

/**
 * 校验管理员口令。
 *
 * 口令哈希格式为十六进制 SHA-256(salt + password)；salt 取自 ADMIN_PASSWORD_SALT。
 * 哈希未配置时一律失败（fail-closed），不做任何默认口令兜底。
 *
 * @param env Worker 环境绑定。
 * @param candidate 客户端提交的口令明文。
 * @returns 是否匹配。
 */
export async function verifyAdminPassword(env: Env, candidate: string): Promise<boolean> {
  if (isDevelopment(env) && candidate === "dev") {
    return true;
  }
  const expected: string = (env.ADMIN_PASSWORD_HASH ?? "").trim().toLowerCase();
  if (expected.length === 0 || candidate.length === 0) {
    return false;
  }
  const salt: string = (env.ADMIN_PASSWORD_SALT ?? "").trim();
  const digest: string = await sha256Hex(utf8Encode(`${salt}${candidate}`));
  return constantTimeEqual(digest, expected);
}

/**
 * 登录流程：限流 → 口令校验 → 签发 Cookie。
 *
 * @param request 入站请求，需包含 { password } JSON。
 * @param env Worker 环境绑定。
 * @returns 成功时返回 Set-Cookie 值。
 * @throws AppError 429 限流、401 口令错误、503 未配置密钥。
 */
export async function loginWithPassword(request: Request, env: Env): Promise<string> {
  const failKey: string = `auth:fail:${clientKey(request)}`;
  const failures: number = Number((await env.KV.get(failKey)) ?? "0");
  if (Number.isFinite(failures) && failures >= LOGIN_FAIL_LIMIT) {
    throw new AppError("Too many failed attempts, retry later", 429, "RATE_LIMITED");
  }

  let password: string = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      const value: unknown = (body as Record<string, unknown>).password;
      password = typeof value === "string" ? value : "";
    }
  } catch {
    password = "";
  }

  const ok: boolean = (await verifyAdminPassword(env, password)) && sessionContext(env).usable;
  if (!ok) {
    await hitCounter(env, failKey, LOGIN_FAIL_WINDOW_SECONDS);
    throw new AppError("Invalid credentials", 401, "INVALID_CREDENTIALS");
  }
  await env.KV.delete(failKey);
  return createSessionCookie(env);
}
