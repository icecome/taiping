/**
 * 管理端 API 路由。
 *
 * 仅处理 /api/admin/* 的业务接口；管理端静态资源由 Vite 构建产物提供，
 * 媒体接口 /api/admin/media/* 复用 src/routes/media.ts，本路由遇到媒体
 * 路径直接返回 null，避免重复实现。所有命中路径先经 requireAdmin 统一校验。
 *
 * 统一响应走 json()/jsonError()，成功 code 为 0、message 为 "ok"；
 * 业务失败按 AppError 的 HTTP 状态码映射为数字业务码。
 */

import { loginWithPassword, requireAdmin, SESSION_COOKIE_NAME, sessionNotice } from "../../lib/auth";
import { json, jsonError, jsonFromError } from "../../lib/response";
import { AppError } from "../../lib/errors";
import { AnalyticsService } from "../../modules/analytics/service";
import { CommentService } from "../../modules/comments/service";
import type { CommentStatus } from "../../types";
import { PublishService } from "../../services/publish";
import { PostService } from "../../services/posts";
import type { CreatePostInput, UpdatePostInput } from "../../services/posts";
import { getSetting, getSettings, normalizeReviewMode, setSetting } from "../../services/settings";
import { VersionService } from "../../services/versions";
import { writeExportToR2, writeBackupToR2 } from "../../services/export";
import { handleDashboard, isDashboardPath } from "./dashboard";
import { handlePages, isPagesPath } from "./pages";
import { CONFIG_KEYS } from "../../types";
import type { Env, PostStatus } from "../../types";

/** 合法留言状态集合。 */
const VALID_COMMENT_STATUSES: readonly CommentStatus[] = ["pending", "approved", "spam", "deleted"];
/** 合法文章状态集合。 */
const VALID_POST_STATUSES: readonly PostStatus[] = ["draft", "published", "archived"];
/** 需要由 media 路由处理的路径前缀。 */
const MEDIA_PREFIX: string = "/api/admin/media/";

/** 编辑保存请求体。 */
interface SaveBody {
  id?: string;
  title?: string;
  summary?: string;
  slug?: string;
  contentMd?: string;
  frontmatter?: Record<string, unknown>;
  tags?: string[];
  changeNote?: string;
}

/** 发布请求体。 */
interface PublishBody {
  id?: string;
  action?: string;
}

/** 预览请求体。 */
interface PreviewBody {
  id?: string;
  slug?: string;
}

/**
 * 读取 JSON 请求体；空体或非对象时抛出 400。
 *
 * @param request 入站请求。
 * @returns 已解析的对象。
 */
async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new AppError("Invalid JSON body", 400, "INVALID_JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AppError("Expected a JSON object", 400, "INVALID_JSON");
  }
  return parsed as Record<string, unknown>;
}

/**
 * 取必填字符串字段。
 *
 * @param body 请求体。
 * @param key 字段名。
 * @returns 非空字符串。
 */
function requireString(body: Record<string, unknown>, key: string): string {
  const value: unknown = body[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new AppError(`Field ${key} is required`, 400, "INVALID_INPUT");
  }
  return value;
}

/**
 * 取可选字符串数组。
 *
 * 缺失返回 undefined 而不是空数组：空数组会覆盖存储中的原值，
 * 使「未提交 tags」与「清空 tags」两种意图无法区分。
 *
 * @param body 请求体。
 * @param key 字段名。
 * @returns 字符串数组；缺失返回 undefined。
 */
function optionalStringArray(body: Record<string, unknown>, key: string): string[] | undefined {
  const value: unknown = body[key];
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item: unknown): item is string => typeof item === "string");
}

/**
 * 从路径中提取文章 ID 与子操作。
 *
 * @param pathname 请求路径。
 * @returns 匹配结果，格式为 { id, action } 或 null。
 */
function matchPostPath(pathname: string): { id: string; action: string } | null {
  const match: RegExpExecArray | null = /^\/api\/admin\/posts\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  if (match === null) {
    return null;
  }
  return { id: decodeURIComponent(match[1]), action: match[2] ?? "" };
}

/**
 * 处理文章列表与创建。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handlePosts(request: Request, env: Env): Promise<Response> {
  const url: URL = new URL(request.url);
  if (request.method === "GET") {
    const rawStatus: string | null = url.searchParams.get("status");
    const status: PostStatus | undefined =
      rawStatus !== null && VALID_POST_STATUSES.includes(rawStatus as PostStatus)
        ? (rawStatus as PostStatus)
        : undefined;
    const page: number = Number(url.searchParams.get("page") ?? "1");
    const pageSize: number = Number(url.searchParams.get("pageSize") ?? "50");
    const result = await PostService.listPosts(env, {
      status,
      page: Number.isInteger(page) && page > 0 ? page : 1,
      pageSize: Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 50,
      keyword: url.searchParams.get("q") ?? undefined,
      tag: url.searchParams.get("tag") ?? undefined,
      sort: url.searchParams.get("sort") === "updated" ? "updated" : undefined,
    });
    return json(result);
  }
  if (request.method === "POST") {
    const body: Record<string, unknown> = await readJsonObject(request);
    const input: CreatePostInput = {
      title: requireString(body, "title"),
      summary: typeof body.summary === "string" ? body.summary : "",
      contentMd: typeof body.contentMd === "string" ? body.contentMd : "",
      slug: typeof body.slug === "string" && body.slug.length > 0 ? body.slug : undefined,
      frontmatter: typeof body.frontmatter === "object" && body.frontmatter !== null && !Array.isArray(body.frontmatter)
        ? (body.frontmatter as Record<string, unknown>)
        : undefined,
      tags: optionalStringArray(body, "tags") ?? [],
    };
    return json(await PostService.createDraft(env, input), 201);
  }
  return jsonError("Method not allowed", 405, 40500);
}

/**
 * 处理单篇文章的读取、更新、删除及版本子路由。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param id 文章 ID。
 * @param action 子操作，可取 versions / restore。
 * @returns Response；无匹配子操作时交给后续处理。
 */
async function handlePostById(
  request: Request,
  env: Env,
  id: string,
  action: string,
): Promise<Response> {
  if (action === "versions" && request.method === "GET") {
    return json(await VersionService.listVersions(env, id));
  }
  if (action === "restore" && request.method === "POST") {
    const body: Record<string, unknown> = await readJsonObject(request);
    return json(await VersionService.restoreVersion(env, requireString(body, "versionId"), id));
  }
  if (action.length > 0) {
    return jsonError("Unknown admin post action", 404, 40400);
  }
  if (request.method === "GET") {
    const found = await PostService.getById(env, id);
    if (found === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    return json(found);
  }
  if (request.method === "PUT" || request.method === "PATCH") {
    const body: Record<string, unknown> = await readJsonObject(request);
    const input: UpdatePostInput = {};
    if (typeof body.title === "string") input.title = body.title;
    if (typeof body.summary === "string") input.summary = body.summary;
    if (typeof body.slug === "string") input.slug = body.slug;
    if (typeof body.contentMd === "string") input.contentMd = body.contentMd;
    if (typeof body.changeNote === "string") input.changeNote = body.changeNote;
    if (typeof body.frontmatter === "object" && body.frontmatter !== null && !Array.isArray(body.frontmatter)) {
      input.frontmatter = body.frontmatter as Record<string, unknown>;
    }
    if (Array.isArray(body.tags)) input.tags = optionalStringArray(body, "tags");
    return json(await PostService.updatePost(env, id, input));
  }
  if (request.method === "DELETE") {
    await PostService.deletePost(env, id);
    return json({ deleted: true });
  }
  return jsonError("Method not allowed", 405, 40500);
}

/**
 * 处理编辑器保存：新建草稿或更新正文与元数据。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleEditorSave(request: Request, env: Env): Promise<Response> {
  const body: SaveBody = (await readJsonObject(request)) as SaveBody;
  const frontmatter: Record<string, unknown> | undefined =
    typeof body.frontmatter === "object" && body.frontmatter !== null && !Array.isArray(body.frontmatter)
      ? body.frontmatter
      : undefined;
  const tags: string[] | undefined = Array.isArray(body.tags)
    ? body.tags.filter((t: unknown): t is string => typeof t === "string")
    : undefined;
  if (body.id !== undefined && body.id.length > 0) {
    const input: UpdatePostInput = {
      title: body.title,
      summary: body.summary,
      slug: body.slug?.trim() === "" ? undefined : body.slug,
      contentMd: body.contentMd,
      frontmatter,
      tags,
      changeNote: body.changeNote ?? "",
    };
    return json(await PostService.updatePost(env, body.id, input));
  }
  const input: CreatePostInput = {
    title: body.title ?? "",
    summary: body.summary ?? "",
    slug: body.slug,
    contentMd: body.contentMd ?? "",
    frontmatter,
    tags: tags ?? [],
  };
  return json(await PostService.createDraft(env, input), 201);
}

/**
 * 处理发布/下架/归档。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleEditorPublish(request: Request, env: Env): Promise<Response> {
  const body: PublishBody = (await readJsonObject(request)) as PublishBody;
  const id: string = requireString(body as Record<string, unknown>, "id");
  const action: string = body.action ?? "publish";
  if (action === "publish") {
    return json({ post: await PublishService.publishPost(env, id), jobs: ["render_cache", "export_markdown", "refresh_feeds"] });
  }
  if (action === "unpublish") {
    return json(await PublishService.unpublishPost(env, id));
  }
  if (action === "archive") {
    return json(await PublishService.archivePost(env, id));
  }
  throw new AppError("Unknown publish action", 400, "INVALID_ACTION");
}

/**
 * 处理预览 URL 生成。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleEditorPreview(request: Request, env: Env): Promise<Response> {
  const body: PreviewBody = (await readJsonObject(request)) as PreviewBody;
  let slug: string = body.slug ?? "";
  if (slug.length === 0 && body.id !== undefined && body.id.length > 0) {
    const found = await PostService.getById(env, body.id);
    if (found === null) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }
    slug = found.post.slug;
  }
  if (slug.length === 0) {
    throw new AppError("slug or id is required", 400, "INVALID_INPUT");
  }
  const relative: string = await PublishService.previewUrl(env, slug);
  const origin: string = await PublishService.origin(env);
  return json({ relativeUrl: relative, url: `${origin}${relative}` });
}

/**
 * 处理留言列表与审核动作。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param action 子操作，如 approve / hide / delete。
 * @param id 留言 ID。
 * @returns Response。
 */
async function handleComments(
  request: Request,
  env: Env,
  action: string,
  id: string,
): Promise<Response> {
  if (action.length === 0 && request.method === "GET") {
    const search: URLSearchParams = new URL(request.url).searchParams;
    const rawStatus: string | null = search.get("status");
    const status: CommentStatus | undefined =
      rawStatus !== null && VALID_COMMENT_STATUSES.includes(rawStatus as CommentStatus)
        ? (rawStatus as CommentStatus)
        : undefined;
    const postId: string | undefined = search.get("postId") ?? undefined;
    const keyword: string | undefined = search.get("q") ?? undefined;
    const rawPage: number = Number(search.get("page") ?? "1");
    const rawPageSize: number = Number(search.get("pageSize") ?? "20");
    const page: number = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize: number = Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 20;
    const options = { status, postId, keyword };
    const [items, total] = await Promise.all([
      CommentService.listAll(env, { ...options, limit: pageSize, offset: (page - 1) * pageSize }),
      CommentService.count(env, options),
    ]);
    return json({ items, total, page, pageSize });
  }
  if (action === "reply" && id.length > 0 && request.method === "POST") {
    // 管理员回复：以当前管理员身份写入一条 approved 留言，挂到目标留言下。
    const body: Record<string, unknown> = await readJsonObject(request);
    const content: string = typeof body.content === "string" ? body.content.trim() : "";
    if (content.length === 0) {
      return jsonError("content is required", 400, 40000);
    }
    const parent = await CommentService.listAll(env, {});
    const target = parent.find((item): boolean => item.id === id);
    if (target === undefined) {
      throw new AppError("Comment not found", 404, "COMMENT_NOT_FOUND");
    }
    const created = await CommentService.create(env, {
      postId: target.post_id,
      authorName: typeof body.authorName === "string" && body.authorName.trim().length > 0
        ? body.authorName.trim()
        : "管理员",
      authorEmail: "",
      content,
      parentId: id,
    });
    return json(await CommentService.approve(env, created.id), 201);
  }
  if (action.length === 0 || id.length === 0) {
    return jsonError("Unknown comment action", 404, 40400);
  }
  if (request.method !== "POST") {
    return jsonError("Method not allowed", 405, 40500);
  }
  if (action === "approve") return json(await CommentService.approve(env, id));
  if (action === "hide") return json(await CommentService.hide(env, id));
  if (action === "delete") return json(await CommentService.delete(env, id));
  return jsonError("Unknown comment action", 404, 40400);
}

/**
 * 处理统计概览。
 *
 * @param env Worker 环境绑定。
 * @param rangeDays 统计窗口天数。
 * @returns Response。
 */
async function handleAnalytics(env: Env, rangeDays: number): Promise<Response> {
  return json(await AnalyticsService.aggregate(env, rangeDays));
}

/**
 * 处理模块开关设置。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleSettingsModules(request: Request, env: Env): Promise<Response> {
  if (request.method === "GET") {
    return json({
      comments: {
        enabled: await getSetting<boolean>(env, CONFIG_KEYS.MODULES_COMMENTS_ENABLED, true),
        reviewMode: await getSetting<string>(env, CONFIG_KEYS.MODULES_COMMENTS_REVIEW_MODE, "manual"),
      },
      analytics: {
        enabled: await getSetting<boolean>(env, CONFIG_KEYS.MODULES_ANALYTICS_ENABLED, true),
      },
    });
  }
  if (request.method === "PUT" || request.method === "POST") {
    const body: Record<string, unknown> = await readJsonObject(request);
    const comments = body.comments;
    const analytics = body.analytics;
    if (typeof comments === "object" && comments !== null && !Array.isArray(comments)) {
      const value = comments as Record<string, unknown>;
      if (typeof value.enabled === "boolean") {
        await setSetting(env, CONFIG_KEYS.MODULES_COMMENTS_ENABLED, value.enabled);
      }
      if (typeof value.reviewMode === "string") {
        await setSetting(env, CONFIG_KEYS.MODULES_COMMENTS_REVIEW_MODE, normalizeReviewMode(value.reviewMode));
      }
    }
    if (typeof analytics === "object" && analytics !== null && !Array.isArray(analytics)) {
      const value = analytics as Record<string, unknown>;
      if (typeof value.enabled === "boolean") {
        await setSetting(env, CONFIG_KEYS.MODULES_ANALYTICS_ENABLED, value.enabled);
      }
    }
    return json({ updated: true });
  }
  return jsonError("Method not allowed", 405, 40500);
}

/**
 * 处理站点信息设置。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleSettingsSite(request: Request, env: Env): Promise<Response> {
  if (request.method === "GET") {
    const settings: Record<string, unknown> = await getSettings(env);
    return json({
      name: settings[CONFIG_KEYS.SITE_NAME] ?? env.SITE_NAME ?? "",
      description: settings[CONFIG_KEYS.SITE_DESCRIPTION] ?? env.SITE_DESCRIPTION ?? "",
      origin: settings[CONFIG_KEYS.SITE_ORIGIN] ?? env.SITE_ORIGIN ?? "",
    });
  }
  if (request.method === "PUT" || request.method === "POST") {
    const body: Record<string, unknown> = await readJsonObject(request);
    if (typeof body.name === "string") await setSetting(env, CONFIG_KEYS.SITE_NAME, body.name);
    if (typeof body.description === "string") await setSetting(env, CONFIG_KEYS.SITE_DESCRIPTION, body.description);
    if (typeof body.origin === "string") await setSetting(env, CONFIG_KEYS.SITE_ORIGIN, body.origin);
    return json({ updated: true });
  }
  return jsonError("Method not allowed", 405, 40500);
}

/**
 * 判断某个 secret 是否已注入环境。
 *
 * @param value 环境变量值。
 * @returns 已配置或未配置占位文案。
 */
function secretStatus(value: string | undefined): string {
  const raw: string = (value ?? "").trim();
  return raw.length === 0 || raw === "__CHANGE_ME__" ? "未配置" : "已配置";
}

/**
 * 处理媒体后端设置：provider 顺序写入 D1 + KV，secret 仅展示占位状态。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns Response。
 */
async function handleSettingsMedia(request: Request, env: Env): Promise<Response> {
  if (request.method === "GET") {
    return json({
      defaultProvider: await getSetting<string>(env, CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER, env.DEFAULT_PROVIDER || "github"),
      fallbackProviders: await getSetting<string[]>(env, CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS, ["r2", "s3"]),
      secrets: {
        GITHUB_TOKEN: secretStatus(env.GITHUB_TOKEN),
        R2_PUBLIC_URL: secretStatus(env.R2_PUBLIC_URL || env.R2_PUBLIC_BASE_URL),
        S3_ACCESS_KEY_ID: secretStatus(env.S3_ACCESS_KEY_ID),
        S3_SECRET_ACCESS_KEY: secretStatus(env.S3_SECRET_ACCESS_KEY),
      },
      note: "密钥类字段仅显示配置状态，明文需通过 wrangler secret put 注入。",
    });
  }
  if (request.method === "PUT" || request.method === "POST") {
    const body: Record<string, unknown> = await readJsonObject(request);
    if (typeof body.defaultProvider === "string") {
      await setSetting(env, CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER, body.defaultProvider);
    }
    if (Array.isArray(body.fallbackProviders)) {
      const providers: string[] = body.fallbackProviders.filter(
        (item: unknown): item is string => typeof item === "string",
      );
      await setSetting(env, CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS, providers);
    }
    return json({ updated: true, secretsIgnored: true });
  }
  return jsonError("Method not allowed", 405, 40500);
}

/**
 * 管理端路由分派入口。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @returns 命中时返回 Response；未命中返回 null。
 */
export async function handleAdmin(request: Request, env: Env): Promise<Response | null> {
  const url: URL = new URL(request.url);
  const path: string = url.pathname;

  if (!path.startsWith("/api/admin/")) {
    return null;
  }
  if (path.startsWith(MEDIA_PREFIX)) {
    return null;
  }

  if (request.method === "POST" && path === "/api/admin/login") {
    try {
      const cookie: string = await loginWithPassword(request, env);
      return json({ loggedIn: true, notice: sessionNotice(env) || null }, 200, { "Set-Cookie": cookie });
    } catch (error) {
      return jsonFromError(error);
    }
  }
  if (request.method === "POST" && path === "/api/admin/logout") {
    return json(
      { loggedIn: false },
      200,
      { "Set-Cookie": `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
    );
  }
  if (request.method === "GET" && path === "/api/admin/session") {
    const authorized: boolean = await requireAdmin(request, env);
    return json({ authorized, notice: sessionNotice(env) || null });
  }

  if (!(await requireAdmin(request, env))) {
    return jsonError("Unauthorized", 401, 40100);
  }

  try {
    if (isPagesPath(path)) {
      return await handlePages(request, env);
    }
    if (isDashboardPath(path)) {
      return await handleDashboard(request, env);
    }
    if (path === "/api/admin/posts") {
      return await handlePosts(request, env);
    }
    const postMatch: { id: string; action: string } | null = matchPostPath(path);
    if (postMatch !== null) {
      return await handlePostById(request, env, postMatch.id, postMatch.action);
    }
    if (path === "/api/admin/editor/save" && request.method === "POST") {
      return await handleEditorSave(request, env);
    }
    if (path === "/api/admin/editor/publish" && request.method === "POST") {
      return await handleEditorPublish(request, env);
    }
    if (path === "/api/admin/editor/preview" && request.method === "POST") {
      return await handleEditorPreview(request, env);
    }
    if (path === "/api/admin/comments" || path.startsWith("/api/admin/comments/")) {
      const match: RegExpExecArray | null = /^\/api\/admin\/comments(?:\/([^/]+))?(?:\/([^/]+))?\/?$/.exec(path);
      if (match === null) {
        return jsonError("Unknown comment action", 404, 40400);
      }
      const action: string = match[1] ?? "";
      const commentId: string = match[2] ?? "";
      const hasAction: boolean = ["approve", "hide", "delete", "reply"].includes(action);
      if (hasAction && commentId.length === 0) {
        return jsonError("Comment id is required", 400, 40000);
      }
      return await handleComments(request, env, hasAction ? action : "", hasAction ? commentId : "");
    }
    if (path === "/api/admin/analytics" && request.method === "GET") {
      const rawDays: number = Number(url.searchParams.get("days") ?? "30");
      const rangeDays: number = Number.isInteger(rawDays) && rawDays > 0 && rawDays <= 365 ? rawDays : 30;
      return await handleAnalytics(env, rangeDays);
    }
    if (path === "/api/admin/export" && request.method === "POST") {
      // scripts/export.ts 与 scripts/backup.ts 的指南都依赖该端点，此前只在文档中存在。
      const keys: string[] = await writeExportToR2(env);
      return json({ keys });
    }
    if (path === "/api/admin/backup" && request.method === "POST") {
      return json(await writeBackupToR2(env));
    }
    if (path === "/api/admin/settings/modules") {
      return await handleSettingsModules(request, env);
    }
    if (path === "/api/admin/settings/site") {
      return await handleSettingsSite(request, env);
    }
    if (path === "/api/admin/settings/media") {
      return await handleSettingsMedia(request, env);
    }
    return null;
  } catch (error) {
    return jsonFromError(error);
  }
}
