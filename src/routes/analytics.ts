/**
 * 公开统计采集路由。
 *
 * - POST /api/analytics/track  浏览器 beacon / Image 调用，采集一次 PV。
 * - GET  /api/analytics/track  便于 <img src> 无 JS 场景采集，同样受排除规则约束。
 * 未匹配路径返回 null；成功响应 code 为 0，data 为 { tracked: boolean }。
 */

import { clientKey } from "../lib/auth";
import { hitCounter } from "../lib/kv";
import { json, jsonError, jsonFromError } from "../lib/response";
import { AnalyticsService } from "../modules/analytics/service";
import type { RecordVisitInput } from "../modules/analytics/service";
import { isModuleEnabled } from "../services/settings";
import type { Env } from "../types";

/** 单 IP 每窗口允许的采集次数。 */
const TRACK_LIMIT_PER_WINDOW: number = 120;
/** 采集限流窗口（秒）。 */
const TRACK_WINDOW_SECONDS: number = 60;

/**
 * 读取国家代码。
 *
 * 只信任边缘注入的 CF-IPCountry；客户端 query 可伪造国家，不参与采集。
 *
 * @param request 入站请求。
 * @returns 两位大写国家代码或空字符串。
 */
function countryOf(request: Request): string {
  const raw: string = (request.headers.get("CF-IPCountry") ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : "";
}

/**
 * 公开统计采集路由分派入口。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 命中时返回 Response，未命中返回 null。
 */
export async function handleAnalytics(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  if (url.pathname !== "/api/analytics/track") {
    return null;
  }
  if (request.method !== "POST" && request.method !== "GET") {
    return jsonError("Method not allowed", 405, 40500);
  }

  try {
    if (!(await isModuleEnabled(env, "analytics"))) {
      return jsonError("Analytics module is disabled", 403, 40300);
    }
    const hits: number = await hitCounter(env, `rl:track:${clientKey(request)}`, TRACK_WINDOW_SECONDS);
    if (hits > TRACK_LIMIT_PER_WINDOW) {
      return jsonError("Too many requests", 429, 42900);
    }
    let query: URLSearchParams = url.searchParams;
    if (request.method === "POST") {
      const parsed: unknown = await request.json().catch((): Record<string, unknown> => ({}));
      const body: Record<string, unknown> =
        typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      query = new URLSearchParams();
      for (const key of ["path", "referer", "userAgent", "visitorId"]) {
        const value: unknown = body[key];
        if (typeof value === "string") {
          query.set(key, value);
        }
      }
    }
    const path: string | null = AnalyticsService.parsePath(
      query.get("path") ?? request.headers.get("Referer") ?? "",
    );
    if (path === null) {
      return jsonError("Invalid path", 400, 40000);
    }
    const input: RecordVisitInput = {
      path,
      referer: query.get("referer") ?? request.headers.get("Referer") ?? "",
      userAgent: query.get("userAgent") ?? request.headers.get("User-Agent") ?? "",
      country: countryOf(request),
      visitorId: query.get("visitorId") ?? "",
    };
    const tracked: boolean = await AnalyticsService.recordVisit(env, input);
    return json({ tracked });
  } catch (error) {
    return jsonFromError(error);
  }
}
