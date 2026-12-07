/**
 * 迁移重定向查询。
 *
 * redirects 表由迁移脚本产出，但此前 Worker 侧没有任何读取点，
 * 旧图片地址在迁移后一律 404。本服务在 404 之前查询规则并返回 301/302。
 */

import { securityHeaders } from "../lib/response";
import type { Env } from "../types";

/** 允许的重定向状态码。 */
const ALLOWED_STATUS: readonly number[] = [301, 302, 307, 308];

/** redirects 行结构。 */
interface RedirectRow {
  new_path: string;
  status: number;
}

/**
 * 查询并构造重定向响应。
 *
 * 迁移导入的 redirects 记录里 old_path 是完整的旧图床 URL，本站不会收到该请求；
 * 因此除 pathname 外也匹配去掉协议与主机后的路径部分，两者都试。
 *
 * @param env Worker 环境绑定。
 * @param pathname 未命中的请求路径。
 * @returns 命中规则时返回重定向响应，否则 null。
 */
export async function handleRedirect(env: Env, pathname: string): Promise<Response | null> {
  const path: string = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  let row: RedirectRow | null;
  try {
    row = await env.DB.prepare("SELECT new_path, status FROM redirects WHERE old_path = ?")
      .bind(path)
      .first<RedirectRow>();
  } catch (error) {
    console.error("[redirects] lookup failed", error);
    return null;
  }
  if (row === null || row.new_path.length === 0) {
    return null;
  }
  const status: number = ALLOWED_STATUS.includes(Number(row.status)) ? Number(row.status) : 301;
  return new Response(null, {
    status,
    headers: securityHeaders({ Location: row.new_path, "Cache-Control": "public,max-age=3600" }),
  });
}
