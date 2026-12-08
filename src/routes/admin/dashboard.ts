/**
 * 管理端仪表盘与发布任务路由。
 *
 * - GET  /api/admin/dashboard   站点运行概览（文章、留言、媒体、任务、备份）
 * - GET  /api/admin/jobs        发布任务列表（可选 ?status= & ?limit=）
 * - POST /api/admin/jobs/retry  重投一条失败任务
 * - POST /api/admin/preflight   发布前检查
 */

import { AppError } from "../../lib/errors";
import { json, jsonError } from "../../lib/response";
import { PostService } from "../../services/posts";
import type { Env } from "../../types";

/** 仪表盘路径。 */
const DASHBOARD_PATH = "/api/admin/dashboard";
/** 任务列表路径。 */
const JOBS_PATH = "/api/admin/jobs";
/** 任务重投路径。 */
const JOBS_RETRY_PATH = "/api/admin/jobs/retry";
/** 发布预检路径。 */
const PREFLIGHT_PATH = "/api/admin/preflight";

/** 发布任务种类。 */
export type PublishJobKind = "render_cache" | "export_markdown" | "refresh_feeds" | "mirror_media";

/** 任务状态。 */
export type PublishJobStatus = "pending" | "processing" | "completed" | "failed";

/** 仪表盘返回结构。 */
export interface DashboardData {
  posts: { draft: number; published: number; archived: number };
  comments: { pending: number; approved: number };
  media: { total: number };
  pages: { draft: number; published: number };
  jobs: Array<{ status: PublishJobStatus; total: number }>;
  backups: Array<{ id: string; r2_key: string; kind: string; created_at: string }>;
  providers: Array<{ provider: string; healthy: boolean }>;
  recentPosts: Array<{ id: string; title: string; status: string; updated_at: string }>;
  recentComments: Array<{ id: string; author_name: string; content: string; status: string; created_at: string }>;
}

/**
 * 判断路径是否属于本路由。
 *
 * @param pathname 请求路径。
 * @returns 属于本路由时返回 true。
 */
export function isDashboardPath(pathname: string): boolean {
  return (
    pathname === DASHBOARD_PATH ||
    pathname === JOBS_PATH ||
    pathname === JOBS_RETRY_PATH ||
    pathname === PREFLIGHT_PATH
  );
}

/**
 * 计数查询，表不存在或出错时返回 0。
 *
 * @param env Worker 环境绑定。
 * @param sql SQL 语句。
 * @returns 计数值。
 */
async function count(env: Env, sql: string): Promise<number> {
  try {
    const row = await env.DB.prepare(sql).first<{ total: number }>();
    return row?.total ?? 0;
  } catch {
    return 0;
  }
}

/**
 * 读取仪表盘汇总。
 *
 * @param env Worker 环境绑定。
 * @returns 汇总数据。
 */
async function buildDashboard(env: Env): Promise<DashboardData> {
  const [draft, published, archived, pendingComments, approvedComments, mediaTotal, draftPages, publishedPages] =
    await Promise.all([
      count(env, "SELECT COUNT(*) AS total FROM posts WHERE status = 'draft'"),
      count(env, "SELECT COUNT(*) AS total FROM posts WHERE status = 'published'"),
      count(env, "SELECT COUNT(*) AS total FROM posts WHERE status = 'archived'"),
      count(env, "SELECT COUNT(*) AS total FROM comments WHERE status = 'pending'"),
      count(env, "SELECT COUNT(*) AS total FROM comments WHERE status = 'approved'"),
      count(env, "SELECT COUNT(*) AS total FROM media_assets"),
      count(env, "SELECT COUNT(*) AS total FROM pages WHERE status = 'draft'"),
      count(env, "SELECT COUNT(*) AS total FROM pages WHERE status = 'published'"),
    ]);

  const jobRows = await env.DB.prepare(
    "SELECT status, COUNT(*) AS total FROM publish_jobs GROUP BY status",
  ).all<{ status: PublishJobStatus; total: number }>();

  const backupRows = await env.DB.prepare(
    "SELECT id, r2_key, kind, created_at FROM backups ORDER BY created_at DESC LIMIT 5",
  ).all<{ id: string; r2_key: string; kind: string; created_at: string }>();

  const healthKeys = await env.KV.list({ prefix: "media:health:" });
  const providers: Array<{ provider: string; healthy: boolean }> = [];
  for (const key of healthKeys.keys) {
    const provider: string = key.name.replace("media:health:", "");
    const flag: string | null = await env.KV.get(key.name);
    providers.push({ provider, healthy: flag === "1" });
  }

  const recent = await PostService.listPosts(env, { page: 1, pageSize: 5 });

  const recentComments = await env.DB.prepare(
    "SELECT id, author_name, content, status, created_at FROM comments ORDER BY created_at DESC LIMIT 5",
  ).all<{ id: string; author_name: string; content: string; status: string; created_at: string }>();

  return {
    posts: { draft, published, archived },
    comments: { pending: pendingComments, approved: approvedComments },
    media: { total: mediaTotal },
    pages: { draft: draftPages, published: publishedPages },
    jobs: jobRows.results,
    backups: backupRows.results,
    providers,
    recentPosts: recent.items.map((post) => ({
      id: post.id,
      title: post.title,
      status: post.status,
      updated_at: post.updated_at,
    })),
    recentComments: recentComments.results,
  };
}

/**
 * 发布前检查：标题、正文、slug 冲突。
 *
 * @param env Worker 环境绑定。
 * @param id 文章 ID。
 * @returns 检查结果。
 */
async function preflight(env: Env, id: string): Promise<{ ok: boolean; issues: string[] }> {
  const found = await PostService.getById(env, id);
  if (found === null) {
    return { ok: false, issues: ["文章不存在"] };
  }
  const issues: string[] = [];
  if (found.post.title.trim().length === 0) {
    issues.push("标题为空");
  }
  if (found.content.content_md.trim().length === 0) {
    issues.push("正文为空");
  }
  if (found.content.content_md.trim().length > 0 && found.content.content_md.trim().length < 20) {
    issues.push("正文少于 20 字，建议补充内容后再发布");
  }
  const conflict = await env.DB.prepare(
    "SELECT id FROM posts WHERE slug = ? AND id <> ?",
  )
    .bind(found.post.slug, id)
    .first<{ id: string }>();
  if (conflict !== null) {
    issues.push(`slug ${found.post.slug} 已被其他文章占用`);
  }
  return { ok: issues.length === 0, issues };
}

/**
 * 处理仪表盘与任务请求。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response；未命中返回 null。
 */
export async function handleDashboard(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  const path: string = url.pathname;

  if (path === DASHBOARD_PATH && request.method === "GET") {
    return json(await buildDashboard(env));
  }

  if (path === JOBS_PATH && request.method === "GET") {
    const rawStatus: string | null = url.searchParams.get("status");
    const limit: number = Math.min(Math.max(Number(url.searchParams.get("limit") ?? "50") || 50, 1), 200);
    const sql: string =
      "SELECT j.id, j.post_id, j.kind, j.status, j.attempts, j.created_at, j.updated_at, p.title " +
      "FROM publish_jobs j LEFT JOIN posts p ON p.id = j.post_id" +
      (rawStatus === null ? "" : " WHERE j.status = ?") +
      " ORDER BY j.created_at DESC LIMIT ?";
    const statement = env.DB.prepare(sql);
    const rows =
      rawStatus === null
        ? await statement.bind(limit).all()
        : await statement.bind(rawStatus, limit).all();
    return json({ items: rows.results });
  }

  if (path === JOBS_RETRY_PATH && request.method === "POST") {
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
    const jobId: string = typeof body.id === "string" ? body.id : "";
    if (jobId.length === 0) {
      return jsonError("id is required", 400, 40000);
    }
    const job = await env.DB.prepare(
      "SELECT id, post_id, kind, payload_json FROM publish_jobs WHERE id = ?",
    )
      .bind(jobId)
      .first<{ id: string; post_id: string; kind: string; payload_json: string }>();
    if (job === null) {
      throw new AppError("Job not found", 404, "JOB_NOT_FOUND");
    }
    await env.DB.prepare(
      "UPDATE publish_jobs SET status = 'pending', attempts = 0, updated_at = ? WHERE id = ?",
    )
      .bind(new Date().toISOString(), jobId)
      .run();
    await env.PUBLISH_QUEUE.send({
      id: job.id,
      post_id: job.post_id,
      kind: job.kind,
      status: "pending",
      payload_json: job.payload_json,
      attempts: 0,
    });
    return json({ retried: true });
  }

  if (path === PREFLIGHT_PATH && request.method === "POST") {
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
    const id: string = typeof body.id === "string" ? body.id : "";
    if (id.length === 0) {
      return jsonError("id is required", 400, 40000);
    }
    return json(await preflight(env, id));
  }

  return null;
}
