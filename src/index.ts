/**
 * cf-blog Worker 入口。
 *
 * 分派顺序：
 * 1. 管理端静态资源与 SPA 回退（/admin 下非 API 路径），由 assets 绑定提供；
 * 2. /health；
 * 3. handleAdmin → handleComments → handleAnalytics → handleMedia → handlePublic；
 * 4. 404。
 * 管理端、媒体与内置模块路由未命中时返回 null，由入口继续向下分派。
 * 同时导出 queue（Queues 消费者）与 scheduled（Cron 触发器）入口。
 */

import { adminAssetHeaders, json, jsonError } from "./lib/response";
import { handleAdmin } from "./routes/admin";
import { handleAnalytics } from "./routes/analytics";
import { handleComments } from "./routes/comments";
import { handleMedia } from "./routes/media";
import { handlePublic } from "./routes/public/index";
import { handleRedirect } from "./services/redirects";
import { cronJobs, handlePublishJob } from "./services/queue";
import type { Env, PublishJob } from "./types";

/**
 * 依次尝试各路由处理器，返回首个非 null 响应。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param handlers 路由处理器列表。
 * @returns 命中时返回 Response，全部未命中返回 null。
 */
/**
 * 托管管理端静态资源。
 *
 * /admin 及其子路径交给 assets 绑定；非 /api/admin/ 的未命中路径回退到
 * index.html，保证 hash 路由刷新后仍能加载 SPA。不带 [assets] 绑定的本地
 * 测试环境（无 ASSETS）返回 null，交由后续路由处理。
 *
 * 注意：wrangler 4 的 assets 路由把目录内的 index.html 映射到 "/"，且
 * run_worker_first 的 "/admin" 形态不一定生效。因此这里不依赖目录内的
 * admin/index.html 是否被映射到 "/admin"：直接取根 index.html，命中即
 * 作为管理端入口返回。仓库内的 admin/index.html 与 dist/admin/index.html
 * 是同一份 Vite 产物，管理端 API 全部走 /api/admin/* 绝对路径，不受影响。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param url 请求 URL。
 * @returns 命中时返回 Response，否则 null。
 */
async function serveAdminAsset(request: Request, env: Env, url: URL): Promise<Response | null> {
  const assets = env.ASSETS;
  if (assets === undefined || request.method !== "GET" && request.method !== "HEAD") {
    return null;
  }
  const isAdminPath: boolean = url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  if (!isAdminPath) {
    return null;
  }
  if (url.pathname.startsWith("/api/admin/")) {
    return null;
  }
  // 先按原路径找资源（/admin/assets/*.js 等）。
  const direct: Response = await assets.fetch(new Request(new URL(url.pathname, url.origin).toString(), request));
  if (direct.status !== 404 && url.pathname !== "/admin") {
    return withAdminHeaders(direct);
  }
  // Vite 产物在 assets 绑定里的实际路径是 /assets/*，而非 /admin/assets/*。
  // SPA 的 <script src="./assets/..."> 在 /admin/#/... 下解析为 /admin/assets/*，
  // 必须去掉 /admin 前缀再取一次，否则静态资源会回退成 index.html（JS 不执行、页面成空壳）。
  if (url.pathname.startsWith("/admin/")) {
    const stripped: string = url.pathname.slice("/admin".length);
    const fromRoot: Response = await assets.fetch(new Request(new URL(stripped, url.origin).toString(), request));
    if (fromRoot.status !== 404) {
      return withAdminHeaders(fromRoot);
    }
  }
  for (const entry of ["/index.html", "/admin/index.html"]) {
    const fallback: Response = await assets.fetch(new Request(new URL(entry, url.origin).toString(), request));
    if (fallback.status === 404) {
      continue;
    }
    return new Response(fallback.body, {
      status: 200,
      headers: adminAssetHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }),
    });
  }
  return null;
}

/**
 * 为管理端静态资源响应追加安全头，保留原有 Content-Type 与缓存头。
 *
 * @param response assets 绑定返回的响应。
 * @returns 追加安全头后的响应。
 */
function withAdminHeaders(response: Response): Response {
  const headers: Headers = adminAssetHeaders({ "Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream" });
  const cacheControl: string | null = response.headers.get("Cache-Control");
  if (cacheControl !== null) {
    headers.set("Cache-Control", cacheControl);
  }
  return new Response(response.body, { status: response.status, headers });
}

async function firstMatch(
  request: Request,
  env: Env,
  handlers: ReadonlyArray<(request: Request, env: Env) => Promise<Response | null>>,
): Promise<Response | null> {
  for (const handler of handlers) {
    const response: Response | null = await handler(request, env);
    if (response !== null) {
      return response;
    }
  }
  return null;
}

/**
 * 统一请求处理器。
 *
 * @param request 入站请求。
 * @param env Worker 环境绑定。
 * @param ctx Worker 执行上下文；预留给 waitUntil 异步任务。
 * @returns HTTP 响应。
 */
export async function handleRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  void ctx;
  const url: URL = new URL(request.url);

  const adminAsset: Response | null = await serveAdminAsset(request, env, url);
  if (adminAsset !== null) {
    return adminAsset;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    return json({ status: "ok" });
  }

  const response: Response | null = await firstMatch(request, env, [
    handleAdmin,
    handleComments,
    handleAnalytics,
    handleMedia,
    handlePublic,
  ]);
  if (response !== null) {
    return response;
  }

  // 迁移产生的旧路径 301/302 在 404 之前生效。
  const redirected: Response | null = await handleRedirect(env, url.pathname);
  if (redirected !== null) {
    return redirected;
  }

  return jsonError("Not found", 404);
}

/** Worker 默认导出对象。 */
const worker = {
  /**
   * Cloudflare Workers fetch 入口。
   *
   * @param request 入站请求。
   * @param env Worker 环境绑定。
   * @param ctx Worker 执行上下文。
   * @returns HTTP 响应。
   */
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleRequest(request, env, ctx);
  },

  /**
   * Cloudflare Workers Queue 消费者入口。
   *
   * 批量处理发布任务；单条失败会让整批重试，Queue 按策略重新投递。
   *
   * @param batch 消息批次。
   * @param env Worker 环境绑定。
   * @param ctx Worker 执行上下文。
   */
  async queue(batch: MessageBatch<PublishJob>, env: Env, ctx: ExecutionContext): Promise<void> {
    void ctx;
    for (const message of batch.messages) {
      try {
        await handlePublishJob(env, message.body);
        message.ack();
      } catch (error) {
        // 逐条 ack/retry：一条失败不能中断整批，也不能让已成功的消息被重投。
        console.error(`[queue] job ${message.body.id} failed`, error);
        message.retry({ delaySeconds: Math.min(300, 10 * (message.attempts ?? 1)) });
      }
    }
  },

  /**
   * Cloudflare Workers Cron 入口。
   *
   * @param controller Cron 触发器，含 scheduledTime 与 cron 表达式。
   * @param env Worker 环境绑定。
   * @param ctx Worker 执行上下文。
   */
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const summary = await cronJobs(env);
    console.info(
      `[scheduled] ${controller.cron} at ${new Date(controller.scheduledTime).toISOString()}`,
      summary,
    );
    void ctx;
  },
};

/**
 * 独立 scheduled 导出，兼容按具名导出注册 Cron 的部署方式。
 *
 * @param controller Cron 触发器。
 * @param env Worker 环境绑定。
 * @param ctx Worker 执行上下文。
 */
export async function scheduled(
  controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  await worker.scheduled(controller, env, ctx);
}

export default worker;
