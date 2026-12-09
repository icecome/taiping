/**
 * 管理端特殊页面与导航路由。
 *
 * - GET    /api/admin/pages              列出页面（可选 ?status=）
 * - POST   /api/admin/pages              新建草稿页面
 * - GET    /api/admin/pages/:id          读取单个页面
 * - PUT    /api/admin/pages/:id          更新页面
 * - DELETE /api/admin/pages/:id          删除页面
 * - GET    /api/admin/nav                读取导航项
 * - PUT    /api/admin/nav                整体替换导航项
 */

import { AppError } from "../../lib/errors";
import { json, jsonError } from "../../lib/response";
import { PageService, VALID_PAGE_STATUSES, type PageStatus } from "../../services/pages";
import type { PageRecord } from "../../services/pages";
import type { Env } from "../../types";

/** 路径前缀。 */
const PAGES_PREFIX = "/api/admin/pages";
/** 导航路径。 */
const NAV_PATH = "/api/admin/nav";

/**
 * 安全读取 JSON 对象请求体。
 *
 * @param request 入站请求。
 * @returns 解析后的对象；非法输入抛出 400。
 */
async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new AppError("Invalid JSON body", 400, "INVALID_BODY");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AppError("Invalid JSON body", 400, "INVALID_BODY");
  }
  return parsed as Record<string, unknown>;
}

/**
 * 判断请求路径是否属于本路由。
 *
 * @param pathname 请求路径。
 * @returns 属于本路由时返回 true。
 */
export function isPagesPath(pathname: string): boolean {
  return pathname === PAGES_PREFIX || pathname.startsWith(`${PAGES_PREFIX}/`) || pathname === NAV_PATH;
}

/**
 * 处理页面与导航请求。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response；未命中返回 null。
 */
export async function handlePages(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  const path: string = url.pathname;

  if (path === NAV_PATH) {
    if (request.method === "GET") {
      return json({ items: await PageService.navigation(env) });
    }
    if (request.method === "PUT" || request.method === "POST") {
      const body = await readJsonObject(request);
      const raw: unknown = body.items;
      if (!Array.isArray(raw)) {
        return jsonError("items must be an array", 400, 40000);
      }
      // 先校验全部条目再落库：非法项直接 400，替代此前静默跳过仍返回成功的行为。
      const entries: Array<{ label: string; target: string; kind: "page" | "link" }> = [];
      for (const entry of raw) {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
          return jsonError("each nav item must be an object", 400, 40000);
        }
        const item = entry as Record<string, unknown>;
        const label: string = typeof item.label === "string" ? item.label.trim() : "";
        const target: string = typeof item.target === "string" ? item.target.trim() : "";
        if (label.length === 0 || target.length === 0) {
          return jsonError("nav item label and target are required", 400, 40000);
        }
        entries.push({ label, target, kind: item.kind === "page" ? "page" : "link" });
      }
      // 删除与全部插入放进一个 batch：任一步失败整批回滚，
      // 避免「已清空、只写入前半部分」的破损导航。
      const now: string = new Date().toISOString();
      const statements: Array<ReturnType<typeof env.DB.prepare>> = [env.DB.prepare("DELETE FROM nav_items")];
      entries.forEach((entry, index: number): void => {
        statements.push(
          env.DB.prepare(
            "INSERT INTO nav_items (id, label, target, kind, sort_order, is_external, visible, created_at) " +
              "VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
          ).bind(
            `nav_${now.replace(/\D/g, "").slice(-10)}${index}`,
            entry.label,
            entry.target,
            entry.kind,
            index,
            entry.target.startsWith("http://") || entry.target.startsWith("https://") ? 1 : 0,
            now,
          ),
        );
      });
      await env.DB.batch(statements);
      return json({ updated: true });
    }
    return jsonError("Method not allowed", 405, 40500);
  }

  if (path === PAGES_PREFIX) {
    if (request.method === "GET") {
      const rawStatus: string | null = url.searchParams.get("status");
      const status: PageStatus | undefined =
        rawStatus !== null && VALID_PAGE_STATUSES.includes(rawStatus as PageStatus)
          ? (rawStatus as PageStatus)
          : undefined;
      const items: PageRecord[] = await PageService.list(env, status);
      return json({ items });
    }
    if (request.method === "POST") {
      const body = await readJsonObject(request);
      const title: string = typeof body.title === "string" ? body.title.trim() : "";
      if (title.length === 0) {
        return jsonError("title is required", 400, 40000);
      }
      const created = await PageService.create(env, {
        title,
        slug: typeof body.slug === "string" ? body.slug : undefined,
        summary: typeof body.summary === "string" ? body.summary : undefined,
        contentMd: typeof body.contentMd === "string" ? body.contentMd : undefined,
        showInNav: body.showInNav === true,
        navOrder: typeof body.navOrder === "number" ? body.navOrder : undefined,
        allowComments: body.allowComments === true,
      });
      return json(created, 201);
    }
    return jsonError("Method not allowed", 405, 40500);
  }

  const match: RegExpExecArray | null = /^\/api\/admin\/pages\/([^/]+)\/?$/.exec(path);
  if (match === null) {
    return null;
  }
  const id: string = decodeURIComponent(match[1]);

  if (request.method === "GET") {
    const found = await PageService.getById(env, id);
    if (found === null) {
      throw new AppError("Page not found", 404, "PAGE_NOT_FOUND");
    }
    return json(found);
  }
  if (request.method === "PUT" || request.method === "PATCH") {
    const body = await readJsonObject(request);
    const status: PageStatus | undefined =
      typeof body.status === "string" && VALID_PAGE_STATUSES.includes(body.status as PageStatus)
        ? (body.status as PageStatus)
        : undefined;
    const updated = await PageService.update(env, id, {
      title: typeof body.title === "string" ? body.title : undefined,
      slug: typeof body.slug === "string" ? body.slug : undefined,
      summary: typeof body.summary === "string" ? body.summary : undefined,
      contentMd: typeof body.contentMd === "string" ? body.contentMd : undefined,
      status,
      showInNav: typeof body.showInNav === "boolean" ? body.showInNav : undefined,
      navOrder: typeof body.navOrder === "number" ? body.navOrder : undefined,
      allowComments: typeof body.allowComments === "boolean" ? body.allowComments : undefined,
    });
    return json(updated);
  }
  if (request.method === "DELETE") {
    await PageService.remove(env, id);
    return json({ deleted: true });
  }
  return jsonError("Method not allowed", 405, 40500);
}
