/**
 * 统一 HTTP 响应构造工具。
 *
 * 所有服务层返回统一结构：{ code, data, message }。
 * json() 用于成功响应，jsonError() 用于失败响应，html() 用于 SSR 页面，
 * jsonFromError() 把异常统一映射为失败响应。
 */

import { fromUnknown } from "./errors";
import type { AppError } from "./errors";

/** 统一响应体结构。 */
export interface ApiResponse<T> {
  /** 机器可读业务码：0 表示成功，非 0 表示业务失败。 */
  code: number;
  /** 成功时为业务数据，失败时固定为 null。 */
  data: T | null;
  /** 人类可读信息。 */
  message: string;
}

/** 成功响应的固定 code。 */
const SUCCESS_CODE = 0;
/** 成功响应的固定 message。 */
const SUCCESS_MESSAGE = "ok";

/**
 * 根据 HTTP 状态码推导默认业务错误码。
 *
 * 约定：业务码前两位取 HTTP 状态码，后两位补 00，例如 404 → 40400。
 *
 * @param status HTTP 状态码。
 * @returns 默认业务错误码。
 */
function defaultErrorCode(status: number): number {
  return status * 100;
}

/**
 * 把任意抛出值映射为统一错误响应。
 *
 * 五处路由（admin / comments / analytics / media / public）原先各有一份
 * 逐字相同的实现，收敛到这里，同时保证业务码推导只有一处。
 *
 * @param error 未知异常。
 * @returns Response 实例。
 */
export function jsonFromError(error: unknown): Response {
  const appError: AppError = fromUnknown(error);
  const numeric: number = /^\d+$/.test(appError.code) ? Number(appError.code) : defaultErrorCode(appError.status);
  return jsonError(appError.message, appError.status, numeric);
}

/**
 * 构造统一 JSON 成功响应。
 *
 * @param data 要序列化的业务数据。
 * @param status HTTP 状态码，默认 200。
 * @param headers 额外的响应头；未指定 Content-Type 时自动补全。
 * @returns Response 实例。
 */
export function json<T>(data: T, status: number = 200, headers: HeadersInit = {}): Response {
  const merged: Headers = securityHeaders();
  new Headers(headers).forEach((value: string, key: string): void => {
    merged.set(key, value);
  });
  if (!merged.has("Content-Type")) {
    merged.set("Content-Type", "application/json; charset=utf-8");
  }
  const body: ApiResponse<T> = {
    code: SUCCESS_CODE,
    data,
    message: SUCCESS_MESSAGE,
  };
  return new Response(JSON.stringify(body), { status, headers: merged });
}

/**
 * 构造统一 JSON 错误响应。
 *
 * @param message 人类可读的错误信息。
 * @param status HTTP 状态码，默认 400。
 * @param code 业务错误码（非 0）；省略时按 status 推导。
 * @returns Response 实例。
 */
export function jsonError(message: string, status: number = 400, code?: number): Response {
  const merged: Headers = securityHeaders();
  merged.set("Content-Type", "application/json; charset=utf-8");
  const body: ApiResponse<never> = {
    code: code ?? defaultErrorCode(status),
    data: null,
    message,
  };
  return new Response(JSON.stringify(body), { status, headers: merged });
}

/**
 * 构造 HTML 响应，用于 Worker SSR 页面。
 *
 * @param body HTML 文本。
 * @param status HTTP 状态码，默认 200。
 * @param headers 额外的响应头；未指定 Content-Type 时自动补全。
 * @returns Response 实例。
 */
export function html(body: string, status: number = 200, headers: HeadersInit = {}): Response {
  const merged: Headers = securityHeaders();
  new Headers(headers).forEach((value: string, key: string): void => {
    merged.set(key, value);
  });
  if (!merged.has("Content-Type")) {
    merged.set("Content-Type", "text/html; charset=utf-8");
  }
  return new Response(body, { status, headers: merged });
}

/**
 * 前台 SSR 页面的安全响应头。
 *
 * 文章页会内联注入统计 beacon 与留言表单脚本，因此 script-src 需要
 * 'unsafe-inline'；这是已知折中，改用 external + nonce 需同步改模板块。
 *
 * @param overrides 需要覆盖的响应头。
 * @returns 已合并安全头的 Headers。
 */
export function securityHeaders(overrides: Record<string, string> = {}): Headers {
  const headers: Headers = new Headers();
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  );
  for (const [key, value] of Object.entries(overrides)) {
    headers.set(key, value);
  }
  return headers;
}

/**
 * 管理端静态资源的响应头。
 *
 * 管理端资源全部为外链（Vite 产物），不需要 'unsafe-inline'。
 * 若误用前台策略，破坏内联的 modules 清单会拖慢首屏。
 *
 * @param overrides 需要覆盖的响应头。
 * @returns 已合并安全头的 Headers。
 */
export function adminAssetHeaders(overrides: Record<string, string> = {}): Headers {
  const headers: Headers = new Headers();
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  for (const [key, value] of Object.entries(overrides)) {
    headers.set(key, value);
  }
  return headers;
}
