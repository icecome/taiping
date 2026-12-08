/**
 * 访问统计领域服务：采集 PV 并按天聚合。
 *
 * recordVisit 先检查 modules.analytics.enabled 与排除规则：/admin、/m/、
 * 预览参数（preview=）、爬虫 UA 一律不计；有效访问写入 visits 明细，
 * 并以 (day,path,country,device) 为主键 upsert visit_daily 汇总。
 * aggregate 从 visit_daily 聚合出按天趋势、热门页面、来源与设备分布。
 */

import { AppError } from "../../lib/errors";
import { isModuleEnabled } from "../../services/settings";
import type { Env } from "../../types";

/** 排除路径前缀集合。 */
const EXCLUDED_PREFIXES: readonly string[] = ["/admin", "/m/"];
/** 排除路径中的子串集合。 */
const EXCLUDED_SUBSTRINGS: readonly string[] = ["/api/"];
/** 爬虫 UA 关键字（小写）。 */
const BOT_TOKENS: readonly string[] = [
  "bot",
  "crawler",
  "spider",
  "slurp",
  "curl",
  "wget",
  "python-requests",
  "headlesschrome",
  "bingpreview",
];
/** 访客去重标记保留时长（秒）。 */
const UV_DEDUPE_TTL_SECONDS: number = 26 * 60 * 60;
/** 聚合窗口天数。 */
const AGGREGATE_DAYS: number = 30;
/** 热门页面与来源的返回上限。 */
const TOP_LIMIT: number = 10;

/** 采集访问的输入。 */
export interface RecordVisitInput {
  /** 访问路径，须以 / 开头。 */
  path: string;
  /** 来源页面，省略为空字符串。 */
  referer?: string;
  /** User-Agent，用于设备归类与爬虫排除。 */
  userAgent?: string;
  /** 国家代码，省略为空字符串。 */
  country?: string;
  /** 匿名访客标识；提供时同一访客在同一路径同一天只计一次。 */
  visitorId?: string;
}

/** 按天趋势项。 */
export interface DailyCount {
  /** 日期，格式 YYYY-MM-DD。 */
  day: string;
  /** 当日访问次数。 */
  count: number;
}

/** 聚合结果。 */
export interface AnalyticsSummary {
  /** 按天访问趋势。 */
  days: DailyCount[];
  /** 热门页面。 */
  topPaths: Array<{ path: string; count: number }>;
  /** 来源分布。 */
  referers: Array<{ referer: string; count: number }>;
  /** 设备分布。 */
  devices: Array<{ device: string; count: number }>;
  /** 地域分布。 */
  countries: Array<{ country: string; count: number }>;
  /** 按天 UV 趋势。 */
  uv: DailyCount[];
  /** 统计窗口天数。 */
  rangeDays: number;
  /** 汇总指标。 */
  totals: { pv: number; uv: number; days: number };
}

/** visit_daily 聚合行结构。 */
interface DailyRow {
  day: string;
  path: string;
  country: string;
  device: string;
  count: number;
}

/** 计数行结构。 */
interface CountRow {
  referer: string;
  total: number;
}

/**
 * 判断 UA 是否为爬虫。
 *
 * @param userAgent User-Agent 字符串，可为空。
 * @returns 是爬虫返回 true。
 */
function isBot(userAgent: string): boolean {
  const lower: string = userAgent.toLowerCase();
  return BOT_TOKENS.some((token: string): boolean => lower.includes(token));
}

/**
 * 根据 UA 推断设备类型。
 *
 * @param userAgent User-Agent 字符串，可为空。
 * @returns 设备类型：mobile / tablet / desktop / unknown。
 */
function detectDevice(userAgent: string): string {
  const lower: string = userAgent.toLowerCase();
  if (lower.includes("ipad") || lower.includes("tablet")) {
    return "tablet";
  }
  if (lower.includes("mobile") || lower.includes("iphone") || lower.includes("android")) {
    return "mobile";
  }
  if (lower.length === 0) {
    return "unknown";
  }
  return "desktop";
}

/**
 * 判断路径是否应被统计排除。
 *
 * @param path 访问路径。
 * @returns 应排除返回 true。
 */
function isExcludedPath(path: string): boolean {
  if (!path.startsWith("/")) {
    return true;
  }
  if (EXCLUDED_PREFIXES.some((prefix: string): boolean => path === prefix || path.startsWith(prefix))) {
    return true;
  }
  return EXCLUDED_SUBSTRINGS.some((substring: string): boolean => path.includes(substring));
}

/**
 * 将来源归一化为域名或 "direct"。
 *
 * @param referer 来源 URL，可为空。
 * @returns 归一化来源。
 */
function normalizeReferer(referer: string): string {
  const raw: string = referer.trim();
  if (raw.length === 0) {
    return "direct";
  }
  try {
    return new URL(raw).hostname;
  } catch {
    return "direct";
  }
}

/** 访问统计领域服务对象，所有方法均为静态方法。 */
export class AnalyticsService {
  /**
   * 采集一次有效 PV。统计模块关闭或不满足排除规则时静默跳过。
   *
   * @param env Worker 环境绑定。
   * @param input 采集输入。
   * @returns 是否实际写入了一条访问记录。
   */
  static async recordVisit(env: Env, input: RecordVisitInput): Promise<boolean> {
    const enabled: boolean = await isModuleEnabled(env, "analytics");
    if (!enabled) {
      return false;
    }
    const path: string = input.path;
    const userAgent: string = input.userAgent ?? "";
    if (isExcludedPath(path) || path.includes("preview=") || isBot(userAgent)) {
      return false;
    }
    const now: string = new Date().toISOString();
    const day: string = now.slice(0, 10);
    const country: string = input.country ?? "";
    const device: string = detectDevice(userAgent);
    const referer: string = input.referer ?? "";

    // visitorId 去重：同一访客对同一路径同一天只记一次 PV。
    // 原先该字段被直接丢弃（void），UV 永远等于 PV。
    const visitorId: string = (input.visitorId ?? "").trim();
    if (visitorId.length > 0) {
      const dedupeKey: string = `uv:${day}:${visitorId}:${path}`;
      const seen: string | null = await env.KV.get(dedupeKey);
      if (seen !== null) {
        return false;
      }
      await env.KV.put(dedupeKey, "1", { expirationTtl: UV_DEDUPE_TTL_SECONDS });
    }

    await env.DB.prepare(
      "INSERT INTO visits (path, country, referer, device, visited_at, visitor_hash) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(path, country, referer, device, now, visitorId.length > 0 ? visitorId : null)
      .run();

    await env.DB.prepare(
      "INSERT INTO visit_daily (day, path, country, device, count) VALUES (?, ?, ?, ?, 1) " +
        "ON CONFLICT(day, path, country, device) DO UPDATE SET count = count + 1",
    )
      .bind(day, path, country, device)
      .run();
    return true;
  }

  /**
   * 从 visit_daily 聚合指定天数窗口内的访问概览。
   *
   * @param env Worker 环境绑定。
   * @param rangeDays 统计窗口天数，默认 30；调用方负责限制上限。
   * @returns 按天趋势、热门页面、来源、设备、地域、UV 与汇总指标。
   */
  static async aggregate(env: Env, rangeDays: number = AGGREGATE_DAYS): Promise<AnalyticsSummary> {
    const window: number = Math.max(1, Math.min(365, Math.floor(rangeDays)));
    const cutoff: string = new Date(Date.now() - window * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const rows = await env.DB.prepare(
      "SELECT day, path, country, device, count FROM visit_daily WHERE day >= ?",
    )
      .bind(cutoff)
      .all<DailyRow>();
    const records: DailyRow[] = rows.results;

    const dayBuckets: Map<string, number> = new Map();
    const pathBuckets: Map<string, number> = new Map();
    const refererBuckets: Map<string, number> = new Map();
    const deviceBuckets: Map<string, number> = new Map();
    const countryBuckets: Map<string, number> = new Map();
    for (const row of records) {
      dayBuckets.set(row.day, (dayBuckets.get(row.day) ?? 0) + row.count);
      pathBuckets.set(row.path, (pathBuckets.get(row.path) ?? 0) + row.count);
      deviceBuckets.set(row.device, (deviceBuckets.get(row.device) ?? 0) + row.count);
      const country: string = (row.country ?? "").trim();
      countryBuckets.set(country, (countryBuckets.get(country) ?? 0) + row.count);
    }

    const refererRows = await env.DB.prepare(
      // visits 无 count 列，聚合计数的别名不能与列名同名，否则 ORDER BY 解析到不存在的列。
      "SELECT referer, COUNT(*) AS total FROM visits WHERE visited_at >= ? " +
        "GROUP BY referer ORDER BY total DESC LIMIT ?",
    )
      .bind(`${cutoff}T00:00:00.000Z`, TOP_LIMIT)
      .all<CountRow>();
    for (const row of refererRows.results) {
      // 直接用 referer 列名，不做别名：别名在部分 D1 实现下会被聚合逻辑覆盖。
      const referer: string = normalizeReferer(typeof row.referer === "string" ? row.referer : "");
      refererBuckets.set(referer, (refererBuckets.get(referer) ?? 0) + (row.total ?? 0));
    }

    const uvRows = await env.DB.prepare(
      "SELECT substr(visited_at, 1, 10) AS day, COUNT(DISTINCT visitor_hash) AS total " +
        "FROM visits WHERE visited_at >= ? AND visitor_hash IS NOT NULL GROUP BY day",
    )
      .bind(`${cutoff}T00:00:00.000Z`)
      .all<{ day: string; total: number }>();
    const uv: DailyCount[] = uvRows.results
      .map((row): DailyCount => ({ day: row.day, count: row.total ?? 0 }))
      .sort((left: DailyCount, right: DailyCount): number => left.day.localeCompare(right.day));

    const days: DailyCount[] = Array.from(dayBuckets.entries())
      .map(([day, count]: [string, number]): DailyCount => ({ day, count }))
      .sort((left: DailyCount, right: DailyCount): number => left.day.localeCompare(right.day));
    const topPaths = Array.from(pathBuckets.entries())
      .map(([path, count]: [string, number]): { path: string; count: number } => ({ path, count }))
      .sort((left: { count: number }, right: { count: number }): number => right.count - left.count)
      .slice(0, TOP_LIMIT);
    const topReferers = Array.from(refererBuckets.entries())
      .map(([referer, count]: [string, number]): { referer: string; count: number } => ({ referer, count }))
      .sort((left: { count: number }, right: { count: number }): number => right.count - left.count)
      .slice(0, TOP_LIMIT);
    const devices = Array.from(deviceBuckets.entries())
      .map(([device, count]: [string, number]): { device: string; count: number } => ({ device, count }))
      .sort((left: { count: number }, right: { count: number }): number => right.count - left.count)
      .slice(0, TOP_LIMIT);
    const countries = Array.from(countryBuckets.entries())
      .map(([country, count]: [string, number]): { country: string; count: number } => ({
        country: country.length === 0 ? "未知" : country,
        count,
      }))
      .sort((left: { count: number }, right: { count: number }): number => right.count - left.count)
      .slice(0, TOP_LIMIT);

    const pv: number = days.reduce((sum: number, item: DailyCount): number => sum + item.count, 0);
    const uvTotal: number = uv.reduce((sum: number, item: DailyCount): number => sum + item.count, 0);

    return {
      days,
      topPaths,
      referers: topReferers,
      devices,
      countries,
      uv,
      rangeDays: window,
      totals: { pv, uv: uvTotal, days: days.length },
    };
  }

  /**
   * 校验采集请求的 path 参数。
   *
   * @param value 未知输入值。
   * @returns 合法路径或 null。
   */
  static parsePath(value: unknown): string | null {
    if (typeof value !== "string" || value.length === 0 || !value.startsWith("/") || value.length > 2048) {
      return null;
    }
    return value;
  }

  /**
   * 抛出模块停用异常，供路由层统一转换。
   *
   * @returns 永不正常返回。
   */
  static disabledError(): never {
    throw new AppError("Analytics module is disabled", 403, "ANALYTICS_DISABLED");
  }
}
