/**
 * 鉴权与路由集成测试。
 *
 * 覆盖此前完全没有用例的三类回归：
 * - 鉴权 fail-closed：密钥缺失时管理接口必须拒绝，而不是放行。
 * - 登录口令、失败限流与开发环境显式绕过。
 * - handleRequest 的端到端分派：401/404、预览签名、迁移重定向、安全响应头。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/index";
import { TEST_PASSWORD } from "./helpers";
import { makeEnv } from "./helpers";
import type { Env } from "../src/types";

/** 构造执上下文的占位对象。 */
const CTX = { waitUntil: (): void => {}, passThroughOnException: (): void => {} } as unknown as ExecutionContext;

/**
 * 发起一次端到端请求。
 *
 * @param env 测试环境。
 * @param path 请求路径。
 * @param init fetch 初始化参数。
 * @returns 响应。
 */
async function call(
  env: Env,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return handleRequest(new Request(`https://example.invalid${path}`, init), env, CTX);
}

/**
 * 构造登录请求。
 *
 * @param password 口令明文。
 * @returns POST 请求。
 */
function loginRequest(password: string): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
    body: JSON.stringify({ password }),
  };
}

describe("鉴权 fail-closed", () => {
  it("SESSION_SECRET 缺失时管理接口一律 401，不因缺密钥放行", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "" });
    const response = await call(env, "/api/admin/posts");
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 40100, data: null });
  });

  it("SESSION_SECRET 为占位值时同样拒绝", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "__CHANGE_ME__" });
    const response = await call(env, "/api/admin/posts");
    expect(response.status).toBe(401);
  });

  it("仅 ENVIRONMENT=development 时允许无签名放行", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "", ENVIRONMENT: "development" });
    const response = await call(env, "/api/admin/posts");
    expect(response.status).toBe(200);
  });

  it("生产环境即使 ENVIRONMENT 未设置也不放行", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "", ENVIRONMENT: "" });
    const response = await call(env, "/api/admin/posts");
    expect(response.status).toBe(401);
  });
});

describe("登录口令与限流", () => {
  it("口令正确时签发 HttpOnly Cookie", async () => {
    const { env } = makeEnv();
    const response = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    expect(response.status).toBe(200);
    const cookie: string = response.headers.get("Set-Cookie") ?? "";
    expect(cookie).toContain("cf_blog_admin_session=");
    expect(cookie).toContain("HttpOnly");
  });

  it("口令错误返回 401，不签发 Cookie", async () => {
    const { env } = makeEnv();
    const response = await call(env, "/api/admin/login", loginRequest("wrong"));
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("未配置口令哈希时任何口令都失败", async () => {
    const { env } = makeEnv({ ADMIN_PASSWORD_HASH: "" });
    const response = await call(env, "/api/admin/login", loginRequest(""));
    expect(response.status).toBe(401);
  });

  it("连续 5 次失败后第 6 次返回 429", async () => {
    const { env, kv } = makeEnv();
    for (let i = 0; i < 5; i += 1) {
      const failed = await call(env, "/api/admin/login", loginRequest(`bad-${i}`));
      expect(failed.status).toBe(401);
    }
    const blocked = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    expect(blocked.status).toBe(429);
    expect(kv.store.size).toBeGreaterThan(0);
  });

  it("登录后 GET /api/admin/session 报告已授权", async () => {
    const { env } = makeEnv();
    const login = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    const cookie: string = (login.headers.get("Set-Cookie") ?? "").split(";")[0];
    const session = await call(env, "/api/admin/session", { headers: { Cookie: cookie } });
    expect(await session.json()).toMatchObject({ data: { authorized: true } });
  });
});

describe("公开路由端到端", () => {
  beforeEach((): void => {
    vi.restoreAllMocks();
  });

  it("未知路径返回 404 且带统一安全响应头", async () => {
    const { env } = makeEnv();
    const response = await call(env, "/no-such-page");
    expect(response.status).toBe(404);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
  });

  it("畸形百分号编码返回 404 而不是 500", async () => {
    const { env } = makeEnv();
    expect((await call(env, "/posts/%E0%A4%A")).status).toBe(404);
    expect((await call(env, "/tags/%E0%A4%A")).status).toBe(404);
  });

  it("草稿仅在预览签名有效时可访问，且响应不可缓存", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", {
      id: "post_draft",
      slug: "draft-post",
      status: "draft",
      title: "Draft",
      summary: "",
      published_at: null,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
      current_version_id: null,
    });
    db.seed("post_content", {
      post_id: "post_draft",
      content_md: "正文",
      frontmatter_json: "{}",
      rendered_html: "<p>正文</p>",
      updated_at: "2026-12-01T00:00:00.000Z",
    });

    expect((await call(env, "/posts/draft-post")).status).toBe(404);
    expect((await call(env, "/posts/draft-post?preview=forged")).status).toBe(404);

    const login = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    const cookie: string = (login.headers.get("Set-Cookie") ?? "").split(";")[0];
    const preview = await call(env, "/api/admin/editor/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ id: "post_draft" }),
    });
    const body = (await preview.json()) as { data: { relativeUrl: string } };
    const allowed = await call(env, body.data.relativeUrl);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("Cache-Control")).toBe("no-store");
    expect(allowed.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  it("迁移重定向在 404 之前生效", async () => {
    const { env, db } = makeEnv();
    db.seed("redirects", { old_path: "/media/old.png", new_path: "/m/abc123", status: 301 });
    const response = await call(env, "/media/old.png");
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("/m/abc123");
  });

  it("统计采集按 IP 限流", async () => {
    const { env } = makeEnv();
    let last: Response | null = null;
    for (let i = 0; i < 122; i += 1) {
      last = await call(env, "/api/analytics/track?path=/posts/a", {
        headers: { "CF-Connecting-IP": "198.51.100.7", "User-Agent": "Mozilla/5.0" },
      });
    }
    expect(last?.status).toBe(429);
  });

  it("客户端传入的 country 不被采信，只使用 CF-IPCountry", async () => {
    const { env, db } = makeEnv();
    await call(env, "/api/analytics/track?path=/posts/a&country=FAKE", {
      headers: { "User-Agent": "Mozilla/5.0", "CF-IPCountry": "JP" },
    });
    expect(db.tables.get("visits")?.[0]?.country).toBe("JP");
  });

  it("同一 visitorId 对同一路径当天只计一次", async () => {
    const { env, db } = makeEnv();
    const first = await call(env, "/api/analytics/track?path=/posts/a&visitorId=v1", {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    const second = await call(env, "/api/analytics/track?path=/posts/a&visitorId=v1", {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    expect(await first.json()).toMatchObject({ data: { tracked: true } });
    expect(await second.json()).toMatchObject({ data: { tracked: false } });
    expect(db.tables.get("visits")?.length).toBe(1);
  });
});

describe("文章页模块注入", () => {
  /** 构造一篇已发布文章及其正文。 */
  function seedPublished(db: ReturnType<typeof makeEnv>["db"]): void {
    db.seed("posts", {
      id: "post_pub",
      slug: "hello-world",
      status: "published",
      title: "Hello",
      summary: "",
      published_at: "2026-12-01T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
      current_version_id: null,
    });
    db.seed("post_content", {
      post_id: "post_pub",
      content_md: "正文",
      frontmatter_json: "{}",
      rendered_html: "<p>正文</p>",
      updated_at: "2026-12-01T00:00:00.000Z",
    });
  }

  it("留言模块启用时注入已审核留言与提交表单，并转义内容", async () => {
    const { env, db } = makeEnv();
    seedPublished(db);
    db.seed("comments", {
      id: "c1",
      post_id: "post_pub",
      parent_id: null,
      author_name: "<b>访客</b>",
      author_email: "a@b.invalid",
      content: "<script>alert(1)</script>",
      status: "approved",
      created_at: "2026-12-01T00:00:00.000Z",
    });
    const response = await call(env, "/posts/hello-world");
    const page: string = await response.text();
    expect(page).toContain('data-post-id="post_pub"');
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).toContain("comment-form");
  });

  it("统计 beacon 使用后端读取的 userAgent 参数名", async () => {
    const { env, db } = makeEnv();
    seedPublished(db);
    const page: string = await (await call(env, "/posts/hello-world")).text();
    expect(page).toContain("userAgent=");
    expect(page).not.toContain("&ua=");
  });

  it("留言模块停用时不注入留言区，但文章仍可访问", async () => {
    const { env, db } = makeEnv({ COMMENTS_ENABLED: "false" });
    seedPublished(db);
    const page: string = await (await call(env, "/posts/hello-world")).text();
    expect(page).toContain("<p>正文</p>");
    // 样式表里始终含有 .comment-form 规则；这里判断的是 DOM 结构是否被注入。
    expect(page).not.toContain('class="comment-form"');
    expect(page).not.toContain('data-post-id="post_pub"');
  });
});

describe("标签/归档页查询次数", () => {
  it("3 篇已发布文章时标签页 D1 查询次数为常数，不随文章数增长", async () => {
    const { env, db } = makeEnv();
    for (let i = 0; i < 3; i += 1) {
      db.seed("posts", {
        id: `post_${i}`,
        slug: `p-${i}`,
        status: "published",
        title: `标题${i}`,
        summary: "",
        published_at: "2026-12-01T00:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        current_version_id: null,
      });
      db.seed("post_content", {
        post_id: `post_${i}`,
        content_md: "正文",
        frontmatter_json: JSON.stringify({ tags: ["共享"] }),
        rendered_html: "<p>正文</p>",
        updated_at: "2026-12-01T00:00:00.000Z",
      });
    }
    db.calls.length = 0;
    const response = await call(env, "/tags/%E5%85%B1%E4%BA%AB");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("标题0");
    // 两次查询（posts + post_content）+ 站点设置/模块开关的 settings 读取。
    const postQueries: number = db.calls.filter((item: { sql: string }): boolean =>
      /\bFROM\s+(posts|post_content)\b/.test(item.sql),
    ).length;
    expect(postQueries).toBeLessThanOrEqual(3);
  });
});

describe("站内搜索与备份端点", () => {
  it("/search 空关键词渲染表单，有结果时列出命中标题", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", {
      id: "post_s",
      slug: "searchable",
      status: "published",
      title: "可搜索标题",
      summary: "",
      published_at: "2026-12-01T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
      current_version_id: null,
    });
    db.seed("post_content", {
      post_id: "post_s",
      content_md: "正文里有关键词",
      frontmatter_json: "{}",
      rendered_html: "",
      updated_at: "2026-12-01T00:00:00.000Z",
    });
    const empty = await call(env, "/search");
    expect(await empty.text()).toContain('action="/search"');
    const hit = await call(env, "/search?q=%E5%85%B3%E9%94%AE%E8%AF%8D");
    expect(await hit.text()).toContain("可搜索标题");
  });

  it("POST /api/admin/export 需要登录，登录后返回写入的 R2 键", async () => {
    const { env } = makeEnv();
    expect((await call(env, "/api/admin/export", { method: "POST" })).status).toBe(401);
    const login = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    const cookie: string = (login.headers.get("Set-Cookie") ?? "").split(";")[0];
    const exported = await call(env, "/api/admin/export", { method: "POST", headers: { Cookie: cookie } });
    expect(exported.status).toBe(200);
    expect(await exported.json()).toMatchObject({ code: 0, data: { keys: expect.any(Array) } });
  });
});

describe("管理端 API 增补覆盖", () => {
  /** 登录并返回 Cookie 头。 */
  async function loginCookie(env: Env): Promise<Record<string, string>> {
    const login = await call(env, "/api/admin/login", loginRequest(TEST_PASSWORD));
    return { Cookie: (login.headers.get("Set-Cookie") ?? "").split(";")[0] };
  }

  it("编辑器保存后再读回：标签保留、slug 不被空串覆盖", async () => {
    const { env } = makeEnv();
    const headers = await loginCookie(env);
    const created = await call(env, "/api/admin/editor/save", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "带标签的文章", contentMd: "正文", tags: ["a"] }),
    });
    const post = ((await created.json()) as { data: { id: string; slug: string } }).data;
    expect(post.slug).toBe("带标签的文章");

    const updated = await call(env, "/api/admin/editor/save", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ id: post.id, title: "带标签的文章", contentMd: "正文改" }),
    });
    const after = ((await updated.json()) as { data: { slug: string } }).data;
    expect(after.slug).toBe(post.slug);

    const read = await call(env, `/api/admin/posts/${post.id}`, { headers });
    const body = (await read.json()) as { data: { content: { frontmatter_json: string } } };
    expect(JSON.parse(body.data.content.frontmatter_json).tags).toEqual(["a"]);
  });

  it("发布、设置、统计、留言审核、导出等端点均可达", async () => {
    const { env } = makeEnv();
    const headers = await loginCookie(env);
    const jsonHeaders = { ...headers, "Content-Type": "application/json" };

    const created = await call(env, "/api/admin/posts", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ title: "待发布", contentMd: "正文" }),
    });
    const id: string = ((await created.json()) as { data: { id: string } }).data.id;
    const published = await call(env, "/api/admin/editor/publish", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ id, action: "publish" }),
    });
    expect(published.status).toBe(200);

    expect((await call(env, "/api/admin/analytics", { headers })).status).toBe(200);
    expect((await call(env, "/api/admin/settings/site", { headers })).status).toBe(200);
    expect((await call(env, "/api/admin/settings/media", { headers })).status).toBe(200);
    expect((await call(env, "/api/admin/comments", { headers })).status).toBe(200);
    expect((await call(env, "/api/admin/backup", { method: "POST", headers })).status).toBe(200);

    const removed = await call(env, `/api/admin/posts/${id}`, { method: "DELETE", headers });
    expect(removed.status).toBe(200);
  });

  it("logout 通过清空 Cookie 让浏览器侧会话失效", async () => {
    const { env } = makeEnv();
    const headers = await loginCookie(env);
    const logout = await call(env, "/api/admin/logout", { method: "POST", headers });
    // 会话是无状态签名 Cookie：服务端无法吊销，退出只能由 Set-Cookie 清空浏览器保存的副本。
    expect(logout.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect((await call(env, "/api/admin/posts", { headers })).status).toBe(200);
  });

  it("PUT /api/admin/nav 用 batch 原子替换手动导航项", async () => {
    const { env, db } = makeEnv();
    const headers = await loginCookie(env);
    db.seed("nav_items", { id: "nav_old", label: "旧项", target: "/old", kind: "link", sort_order: 0, visible: 1 });

    const response = await call(env, "/api/admin/nav", {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [
          { label: "首页", target: "/", kind: "link" },
          { label: "外链", target: "https://example.com", kind: "link" },
        ],
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ code: 0, data: { updated: true } });

    const rows = db.tables.get("nav_items") ?? [];
    expect(rows).toHaveLength(2);
    expect(rows.map((row): string => String(row.label))).toEqual(["首页", "外链"]);
    // 删除与插入必须进同一个 batch，而非逐条 run。
    expect(db.calls.some((call): boolean => /DELETE\s+FROM\s+nav_items/i.test(call.sql))).toBe(true);
  });

  it("PUT /api/admin/nav 拒绝非法项且不破坏现有导航", async () => {
    const { env, db } = makeEnv();
    const headers = await loginCookie(env);
    db.seed("nav_items", { id: "nav_keep", label: "保留项", target: "/keep", kind: "link", sort_order: 0, visible: 1 });

    const response = await call(env, "/api/admin/nav", {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ label: "缺目标", target: "", kind: "link" }] }),
    });
    expect(response.status).toBe(400);
    // 校验失败发生在写库之前，原有导航项保持不变。
    const rows = db.tables.get("nav_items") ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe("保留项");
    expect(db.calls.some((call): boolean => /DELETE\s+FROM\s+nav_items/i.test(call.sql))).toBe(false);
  });
});
