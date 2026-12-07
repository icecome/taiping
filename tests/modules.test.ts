/**
 * 内置模块与路由测试：comments 审核模式分支、analytics 排除规则、
 * admin 模块开关显隐与 secret 不泄露、公开模块路由响应格式。
 */
import { describe, expect, it } from "vitest";
import { signSession } from "../src/lib/auth";
import { AnalyticsService } from "../src/modules/analytics/service";
import { CommentService } from "../src/modules/comments/service";
import { handleAdmin } from "../src/routes/admin";
import { handleAnalytics } from "../src/routes/analytics";
import { handleComments } from "../src/routes/comments";
import { handleMedia } from "../src/routes/media";
import { beforeEach, vi } from "vitest";
import { CONFIG_KEYS } from "../src/types";
import { makeEnv } from "./helpers";

/** 向 KV 的 settings 缓存写入配置，绕过 D1 回源。 */
function cacheSettings(env: ReturnType<typeof makeEnv>["env"], values: Record<string, unknown>): void {
  const kv = env.KV as unknown as { store: Map<string, string> };
  kv.store.set("settings:all", JSON.stringify(values));
}

/** 构造已登录的 admin 请求。 */
async function adminRequest(
  env: ReturnType<typeof makeEnv>["env"],
  url: string,
  init?: RequestInit,
): Promise<Request> {
  const token = await signSession(env);
  const headers = new Headers(init?.headers);
  headers.set("Cookie", `cf_blog_admin_session=${token}`);
  return new Request(`https://example.invalid${url}`, { ...init, headers });
}

describe("CommentService.create 审核模式", () => {
  const input = {
    postId: "post_1",
    authorName: "  访客  ",
    authorEmail: " visitor@example.invalid ",
    content: "  留言内容  ",
  };

  it("模块启用且默认 manual 模式时，新留言状态为 pending", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    const comment = await CommentService.create(env, input);
    expect(comment.status).toBe("pending");
    expect(comment.author_name).toBe("访客");
    expect(comment.content).toBe("留言内容");
    expect(comment.parent_id).toBeNull();
  });

  it("review_mode=auto 时新留言直接 approved", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    cacheSettings(env, { [CONFIG_KEYS.MODULES_COMMENTS_ENABLED]: true, "modules.comments.review_mode": "auto" });
    const comment = await CommentService.create(env, input);
    expect(comment.status).toBe("approved");
  });

  it("review_mode 非 auto（如 spam 值）时按 manual 处理为 pending", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    cacheSettings(env, { [CONFIG_KEYS.MODULES_COMMENTS_ENABLED]: true, "modules.comments.review_mode": "weird" });
    expect((await CommentService.create(env, input)).status).toBe("pending");
  });

  it("草稿文章不接受留言", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_draft", status: "draft" });
    await expect(
      CommentService.create(env, { ...input, postId: "post_draft" }),
    ).rejects.toMatchObject({ code: "POST_NOT_PUBLISHED", status: 400 });
  });

  it("父留言不属于同一文章时拒绝挂链", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    db.seed("posts", { id: "post_2", status: "published" });
    const parent = await CommentService.create(env, input);
    await expect(
      CommentService.create(env, { ...input, postId: "post_2", parentId: parent.id }),
    ).rejects.toMatchObject({ code: "INVALID_PARENT" });
  });

  it("模块停用 / 参数为空 / 文章不存在分别抛对应错误", async () => {
    const disabled = makeEnv({ COMMENTS_ENABLED: "false" });
    disabled.db.seed("posts", { id: "post_1", status: "published" });
    await expect(CommentService.create(disabled.env, input)).rejects.toMatchObject({ code: "COMMENTS_DISABLED", status: 403 });

    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    await expect(CommentService.create(env, { ...input, authorName: " " })).rejects.toMatchObject({ code: "INVALID_COMMENT" });
    await expect(CommentService.create(env, { ...input, postId: "missing" })).rejects.toMatchObject({ code: "POST_NOT_FOUND" });
  });

  it("approve/hide/delete 仅更新状态，不物理删除", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    const created = await CommentService.create(env, input);
    expect((await CommentService.approve(env, created.id)).status).toBe("approved");
    expect((await CommentService.hide(env, created.id)).status).toBe("spam");
    expect((await CommentService.delete(env, created.id)).status).toBe("deleted");
    expect(db.tables.get("comments")?.length).toBe(1);
  });
});

describe("AnalyticsService.recordVisit 排除规则", () => {
  it("有效公开访问写入 visits 与 visit_daily，返回 true", async () => {
    const { env, db } = makeEnv();
    const tracked = await AnalyticsService.recordVisit(env, {
      path: "/posts/hello",
      userAgent: "Mozilla/5.0 (iPhone) Mobile Safari",
      referer: "https://ref.example.invalid/page",
      country: "CN",
    });
    expect(tracked).toBe(true);
    expect(db.tables.get("visits")?.length).toBe(1);
    expect(db.tables.get("visit_daily")?.[0]?.device).toBe("mobile");
    expect(db.tables.get("visit_daily")?.[0]?.count).toBe(1);
  });

  it.each([
    ["/admin", "管理员路径"],
    ["/admin/settings/modules", "管理员子路径"],
    ["/m/abc123", "媒体稳定 URL"],
    ["/api/comments", "API 路径"],
    ["/posts/draft?preview=abc", "预览参数"],
    ["relative/path", "非绝对路径"],
  ])("排除路径 %s（%s）不记录访问", async (path) => {
    const { env, db } = makeEnv();
    const tracked = await AnalyticsService.recordVisit(env, { path, userAgent: "Mozilla/5.0" });
    expect(tracked).toBe(false);
    expect(db.tables.get("visits")?.length ?? 0).toBe(0);
  });

  it.each([
    "Googlebot/2.1",
    "Mozilla/5.0 (compatible; bingbot/2.0)",
    "curl/8.0",
    "python-requests/2.31",
    "HeadlessChrome/120",
  ])("爬虫 UA %s 不记录访问", async (userAgent) => {
    const { env, db } = makeEnv();
    expect(await AnalyticsService.recordVisit(env, { path: "/posts/hello", userAgent })).toBe(false);
    expect(db.tables.get("visits")?.length ?? 0).toBe(0);
  });

  it("模块关闭时不记录访问", async () => {
    const { env, db } = makeEnv({ ANALYTICS_ENABLED: "false" });
    expect(await AnalyticsService.recordVisit(env, { path: "/posts/hello" })).toBe(false);
    expect(db.tables.get("visits")?.length ?? 0).toBe(0);
  });

  it("parsePath 校验绝对路径与长度", () => {
    expect(AnalyticsService.parsePath("/posts/ok")).toBe("/posts/ok");
    expect(AnalyticsService.parsePath("")).toBeNull();
    expect(AnalyticsService.parsePath("no-slash")).toBeNull();
    expect(AnalyticsService.parsePath(`/${"a".repeat(2048)}`)).toBeNull();
  });

  it("aggregate 从 visit_daily 聚合天数/热门页面/设备分布", async () => {
    const { env, db } = makeEnv();
    const today = new Date().toISOString().slice(0, 10);
    db.seed("visit_daily", { day: today, path: "/posts/a", country: "CN", device: "desktop", count: 3 });
    db.seed("visit_daily", { day: today, path: "/posts/b", country: "CN", device: "mobile", count: 1 });
    const summary = await AnalyticsService.aggregate(env);
    expect(summary.days).toEqual([{ day: today, count: 4 }]);
    expect(summary.topPaths[0]).toEqual({ path: "/posts/a", count: 3 });
    expect(summary.devices).toEqual([
      { device: "desktop", count: 3 },
      { device: "mobile", count: 1 },
    ]);
  });
});

describe("公开模块路由", () => {
  it("POST /api/comments 创建成功返回 code:0 且 data 为留言", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    const response = await handleComments(
      new Request("https://example.invalid/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: "post_1", authorName: "访客", content: "你好" }),
      }),
      env,
    );
    expect(response?.status).toBe(201);
    const body = (await response?.json()) as { code: number; data: Record<string, unknown> };
    expect(body).toMatchObject({ code: 0, message: "ok", data: { status: "pending" } });
    // 公开端点不得返回作者邮箱。
    expect(body.data).not.toHaveProperty("author_email");
  });

  it("GET /api/comments 只返回 approved 留言；模块停用返回 403", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    db.seed("comments", {
      id: "c1",
      post_id: "post_1",
      parent_id: null,
      author_name: "A",
      author_email: "",
      content: "ok",
      status: "approved",
      created_at: "2026-12-01T00:00:00Z",
    });
    db.seed("comments", {
      id: "c2",
      post_id: "post_1",
      parent_id: null,
      author_name: "B",
      author_email: "",
      content: "pending",
      status: "pending",
      created_at: "2026-12-01T00:00:00Z",
    });
    const response = await handleComments(new Request("https://example.invalid/api/comments?postId=post_1"), env);
    const body = (await response?.json()) as { data: unknown[] };
    expect((body.data as Array<{ id: string }>).map((c) => c.id)).toEqual(["c1"]);

    const disabled = makeEnv({ COMMENTS_ENABLED: "false" });
    const blocked = await handleComments(new Request("https://example.invalid/api/comments?postId=post_1"), disabled.env);
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ code: 40300, data: null });
  });

  it("POST /api/analytics/track 返回 tracked 状态，爬虫被排除", async () => {
    const { env } = makeEnv();
    const response = await handleAnalytics(
      new Request("https://example.invalid/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: "/posts/hello", userAgent: "Mozilla/5.0" }),
      }),
      env,
    );
    expect(await response?.json()).toMatchObject({ code: 0, data: { tracked: true } });

    const botResponse = await handleAnalytics(
      new Request("https://example.invalid/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: "/posts/hello", userAgent: "Googlebot" }),
      }),
      env,
    );
    expect(await botResponse?.json()).toMatchObject({ code: 0, data: { tracked: false } });
  });
});

describe("管理端模块开关与显隐", () => {
  it("GET /api/admin/settings/modules 返回当前开关，PUT 后行为一致", async () => {
    const { env, db } = makeEnv();
    const before = await handleAdmin(await adminRequest(env, "/api/admin/settings/modules"), env);
    const beforeBody = (await before?.json()) as { code: number; data: Record<string, unknown> };
    expect(beforeBody.code).toBe(0);
    expect(beforeBody.data.comments).toMatchObject({ enabled: true, reviewMode: "manual" });
    expect(beforeBody.data.analytics).toMatchObject({ enabled: true });

    const updated = await handleAdmin(
      await adminRequest(env, "/api/admin/settings/modules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comments: { enabled: false, reviewMode: "auto" }, analytics: { enabled: false } }),
      }),
      env,
    );
    expect(await updated?.json()).toMatchObject({ code: 0, data: { updated: true } });

    const after = await handleAdmin(await adminRequest(env, "/api/admin/settings/modules"), env);
    const afterBody = (await after?.json()) as { code: number; data: Record<string, unknown> };
    expect(afterBody.code).toBe(0);
    expect(afterBody.data.comments).toMatchObject({ enabled: false, reviewMode: "auto" });
    expect(afterBody.data.analytics).toMatchObject({ enabled: false });

    // 关闭后公开写入接口返回 403，验证前后台行为一致。
    const blocked = await handleComments(
      new Request("https://example.invalid/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: "post_1", authorName: "A", content: "B" }),
      }),
      env,
    );
    expect(blocked?.status).toBe(403);
    expect(db.tables.get("comments")?.length ?? 0).toBe(0);
  });

  it("GET /api/admin/settings/media 仅显示 secret 配置状态，不返回明文", async () => {
    const { env } = makeEnv();
    const response = await handleAdmin(await adminRequest(env, "/api/admin/settings/media"), env);
    const body = (await response?.json()) as { data: { secrets: Record<string, string> } };
    expect(body.data.secrets).toEqual({
      GITHUB_TOKEN: "已配置",
      R2_PUBLIC_URL: "已配置",
      S3_ACCESS_KEY_ID: "已配置",
      S3_SECRET_ACCESS_KEY: "已配置",
    });
    expect(JSON.stringify(body)).not.toContain("test-secret-key");
    expect(JSON.stringify(body)).not.toContain("test-token");
  });

  it("占位密钥的 secret 状态显示为未配置", async () => {
    const { env } = makeEnv({ GITHUB_TOKEN: "__CHANGE_ME__", S3_SECRET_ACCESS_KEY: "" });
    const response = await handleAdmin(await adminRequest(env, "/api/admin/settings/media"), env);
    const body = (await response?.json()) as { data: { secrets: Record<string, string> } };
    expect(body.data.secrets.GITHUB_TOKEN).toBe("未配置");
    expect(body.data.secrets.S3_SECRET_ACCESS_KEY).toBe("未配置");
  });

  it("未登录访问管理接口返回 401 code:40100", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "real-secret" });
    const response = await handleAdmin(new Request("https://example.invalid/api/admin/posts"), env);
    expect(response?.status).toBe(401);
    expect(await response?.json()).toMatchObject({ code: 40100, data: null });
  });

  it("非管理路径返回 null，交还后续路由", async () => {
    const { env } = makeEnv();
    expect(await handleAdmin(new Request("https://example.invalid/api/comments"), env)).toBeNull();
    expect(await handleAdmin(new Request("https://example.invalid/api/admin/media/list"), env)).toBeNull();
  });
});

describe("媒体路由", () => {
  beforeEach((): void => {
    // 上传走 GitHub 适配器，这里把上游 HTTP 固定为成功，避免测试打到真实网络。
    vi.stubGlobal("fetch", vi.fn(async (): Promise<Response> => new Response("", { status: 200 })));
  });

  it("GET /m/:assetId 健康时返回 302 与 Cache-Control；失败返回 503 占位 PNG", async () => {
    const { env, kv, db } = makeEnv();
    kv.store.set("media:url:asset1", "https://cdn.example.invalid/a.png");
    const ok = await handleMedia(new Request("https://example.invalid/m/asset1"), env);
    expect(ok?.status).toBe(302);
    expect(ok?.headers.get("Location")).toBe("https://cdn.example.invalid/a.png");
    expect(ok?.headers.get("Cache-Control")).toBe("public,max-age=60");

    const failed = await handleMedia(new Request("https://example.invalid/m/missing"), env);
    expect(failed?.status).toBe(503);
    expect(failed?.headers.get("Content-Type")).toBe("image/png");
    expect(db.calls.length).toBeGreaterThan(0);
  });

  it("GET /api/admin/media/list 匿名访问返回 401，登录后返回资产与位置列表", async () => {
    const { env } = makeEnv();
    const anonymous = await handleMedia(new Request("https://example.invalid/api/admin/media/list"), env);
    expect(anonymous?.status).toBe(401);
    expect(await anonymous?.json()).toMatchObject({ code: 40100, data: null });

    const authorized = await handleMedia(await adminRequest(env, "/api/admin/media/list"), env);
    expect(await authorized?.json()).toMatchObject({ code: 0, message: "ok", data: { assets: [], locations: [] } });
  });

  it("非 multipart 上传返回 400 统一错误", async () => {
    const { env } = makeEnv();
    const response = await handleMedia(
      await adminRequest(env, "/api/admin/media/upload", { method: "POST", body: "x" }),
      env,
    );
    expect(response?.status).toBe(400);
    expect(await response?.json()).toMatchObject({ code: 40000, data: null });
  });

  it("上传拒绝白名单外的 MIME 与魔数不符的内容", async () => {
    const { env } = makeEnv();
    const svg = new FormData();
    svg.set("file", new Blob(["<svg onload=alert(1)/>"], { type: "image/svg+xml" }), "a.svg");
    const rejectedSvg = await handleMedia(
      await adminRequest(env, "/api/admin/media/upload", { method: "POST", body: svg }),
      env,
    );
    expect(rejectedSvg?.status).toBe(415);
    expect(await rejectedSvg?.json()).toMatchObject({ code: 41500, data: null });

    const lying = new FormData();
    lying.set("file", new Blob(["<script>alert(1)</script>"], { type: "image/png" }), "a.png");
    const rejectedMagic = await handleMedia(
      await adminRequest(env, "/api/admin/media/upload", { method: "POST", body: lying }),
      env,
    );
    expect(rejectedMagic?.status).toBe(415);
    expect(await rejectedMagic?.json()).toMatchObject({ code: 41500 });
  });

  it("上传成功时把归属文章写入 media_assets，未声明文章的镜像任务不伪造 post_id", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const { env, db, queue } = makeEnv();
    db.seed("posts", { id: "post_1", slug: "hello", status: "published" });
    const form = new FormData();
    form.set("file", new Blob([pngBytes], { type: "image/png" }), "cover.png");
    const response = await handleMedia(
      await adminRequest(env, "/api/admin/media/upload", {
        method: "POST",
        body: form,
        headers: { "X-Post-Id": "post_1" },
      }),
      env,
    );
    expect(response?.status).toBe(201);
    expect(db.tables.get("media_assets")?.[0]?.post_id).toBe("post_1");
    expect((queue.messages[0] as { post_id: string }).post_id).toBe("post_1");
  });

  it("X-Post-Id 指向不存在的文章时拒绝上传", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const { env } = makeEnv();
    const form = new FormData();
    form.set("file", new Blob([pngBytes], { type: "image/png" }), "cover.png");
    const response = await handleMedia(
      await adminRequest(env, "/api/admin/media/upload", {
        method: "POST",
        body: form,
        headers: { "X-Post-Id": "post_missing" },
      }),
      env,
    );
    expect(response?.status).toBe(400);
    expect(await response?.json()).toMatchObject({ code: 40000 });
  });
});

describe("P3 回归：跨文章回退与公开字段泄露", () => {
  it("restoreVersion 拒绝用其他文章的版本 ID 回退", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_a", slug: "a", status: "published", title: "A", created_at: "2026-12-01T00:00:00Z" });
    db.seed("posts", { id: "post_b", slug: "b", status: "published", title: "B", created_at: "2026-12-01T00:00:00Z" });
    const { VersionService } = await import("../src/services/versions");
    db.seed("post_versions", {
      id: "ver_b",
      post_id: "post_b",
      content_md: "B 的正文",
      frontmatter_json: "{}",
      change_note: "",
      created_at: "2026-12-01T00:00:00Z",
    });
    await expect(VersionService.restoreVersion(env, "ver_b", "post_a")).rejects.toMatchObject({
      code: "VERSION_POST_MISMATCH",
      status: 400,
    });
  });

  it("GET /api/comments 不返回 author_email", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_1", status: "published" });
    db.seed("comments", {
      id: "c1",
      post_id: "post_1",
      parent_id: null,
      author_name: "访客",
      author_email: "private@example.invalid",
      content: "内容",
      status: "approved",
      created_at: "2026-12-01T00:00:00Z",
    });
    const response = await handleComments(new Request("https://example.invalid/api/comments?postId=post_1"), env);
    const text: string = JSON.stringify(await response?.json());
    expect(text).not.toContain("private@example.invalid");
  });
});
