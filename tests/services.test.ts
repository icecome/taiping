/**
 * services 层集成测试：D1 mock 驱动文章/版本/发布/设置/导出/搜索/缓存服务。
 * 覆盖 happy path、状态过滤、版本回退、KV 缓存回源、导出格式与幂等性。
 */
import { describe, expect, it } from "vitest";
import { makeEnv } from "./helpers";
import { getCached, invalidateCache, rebuildCaches } from "../src/services/cache";
import { exportFullJson, exportPostMarkdown, writeBackupToR2, writeExportToR2 } from "../src/services/export";
import { PublishService } from "../src/services/publish";
import { handlePublishJob } from "../src/services/queue";
import { PostService } from "../src/services/posts";
import { searchPosts } from "../src/services/search";
import { getSetting, getSettings, isModuleEnabled, setSetting } from "../src/services/settings";
import { VersionService } from "../src/services/versions";
import { CONFIG_KEYS } from "../src/types";

/** 向 D1 mock 中插入一篇已发布文章及正文。 */
function seedPublishedPost(
  db: ReturnType<typeof makeEnv>["db"],
  overrides: Record<string, unknown> = {},
): { id: string; slug: string } {
  const id = "post_seed";
  const slug = "seed-post";
  db.seed("posts", {
    id,
    slug,
    status: "published",
    title: "种子文章",
    summary: "种子摘要",
    published_at: "2026-12-01T00:00:00Z",
    created_at: "2026-11-30T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    current_version_id: "ver_seed",
    ...overrides,
  });
  db.seed("post_content", {
    post_id: id,
    content_md: "# 标题\n\n正文关键字",
    frontmatter_json: JSON.stringify({ tags: ["seed"] }),
    rendered_html: "<h1>标题</h1><p>正文关键字</p>",
    updated_at: "2026-12-01T00:00:00Z",
  });
  return { id, slug };
}

describe("PostService", () => {
  it("createDraft 创建草稿、正文与首版快照，并生成唯一 slug", async () => {
    // Arrange
    const { env, db } = makeEnv();
    db.seed("posts", { id: "post_existing", slug: "hello-world", status: "published" });
    // Act
    const post = await PostService.createDraft(env, {
      title: "Hello World",
      summary: "摘要",
      contentMd: "# 新文章\n\n内容",
      tags: ["tag1"],
    });
    // Assert
    expect(post.status).toBe("draft");
    expect(post.slug).toBe("hello-world-2");
    expect(post.current_version_id).toMatch(/^ver_/);
    expect(post.published_at).toBeNull();
    expect(db.tables.get("post_content")?.length).toBe(1);
    expect(db.tables.get("post_versions")?.length).toBe(1);
    const content = db.tables.get("post_content")?.[0];
    expect(JSON.parse(String(content?.frontmatter_json))).toEqual({ tags: ["tag1"] });
    expect(String(content?.rendered_html)).toContain("<h1>新文章</h1>");
  });

  it("createDraft 在 slug 为空标题时生成 post- 前缀兜底 slug", async () => {
    const { env } = makeEnv();
    const post = await PostService.createDraft(env, { title: "!!!", contentMd: "" });
    expect(post.slug).toMatch(/^post-[0-9a-f]{8}$/);
  });

  it("getBySlug 返回文章与正文；不存在返回 null", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    const found = await PostService.getBySlug(env, "seed-post");
    expect(found?.post.title).toBe("种子文章");
    expect(found?.content.content_md).toContain("正文关键字");
    expect(await PostService.getBySlug(env, "missing")).toBeNull();
  });

  it("listPosts 只返回指定状态并正确分页", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    db.seed("posts", {
      id: "post_draft",
      slug: "draft-post",
      status: "draft",
      title: "草稿",
      summary: "",
      published_at: null,
      created_at: "2026-12-05T00:00:00Z",
      updated_at: "2026-12-05T00:00:00Z",
      current_version_id: null,
    });
    const published = await PostService.listPosts(env, { status: "published", page: 1, pageSize: 10 });
    expect(published.total).toBe(1);
    expect(published.items.map((item) => item.slug)).toEqual(["seed-post"]);
    const drafts = await PostService.listPosts(env, { status: "draft", page: 1, pageSize: 10 });
    expect(drafts.items.map((item) => item.slug)).toEqual(["draft-post"]);
    const all = await PostService.listPosts(env, { page: 1, pageSize: 10 });
    expect(all.total).toBe(2);
  });

  it("listPosts 修正非法页码与过大 pageSize", async () => {
    const { env, db } = makeEnv();
    await PostService.listPosts(env, { page: -1, pageSize: 999999 });
    const listCall = db.calls.filter((call) => /ORDER BY/.test(call.sql)).at(-1);
    expect(listCall?.params).toEqual([10000, 0]);
  });

  it("未提交 tags 时保留原标签，不覆盖为空数组", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    // fake D1 的 seed 是追加而非覆盖，这里直接改写现有正文行的 frontmatter。
    const contentRow = db.tables.get("post_content")?.[0];
    if (contentRow === undefined) {
      throw new Error("seed 未创建 post_content");
    }
    contentRow.frontmatter_json = JSON.stringify({ tags: ["keep-me"] });
    await PostService.updatePost(env, "post_seed", { contentMd: "# 正文改" });
    const frontmatter = JSON.parse(String(db.tables.get("post_content")?.[0]?.frontmatter_json)) as { tags: string[] };
    expect(frontmatter.tags).toEqual(["keep-me"]);
  });

  it("内容未变化时不写入新的版本快照", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    const before: number = db.tables.get("post_versions")?.length ?? 0;
    await PostService.updatePost(env, "post_seed", {});
    expect(db.tables.get("post_versions")?.length ?? 0).toBe(before);
  });

  it("slug 为空时退回标题生成，不产生不可读的随机 slug", async () => {
    const { env } = makeEnv();
    const post = await PostService.createDraft(env, { title: "中文标题", contentMd: "正文" });
    expect(post.slug).toBe("中文标题");
  });

  it("updatePost 生成新版本并推进 current_version_id", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    const versionsBefore = db.tables.get("post_versions")?.length ?? 0;
    const updated = await PostService.updatePost(env, "post_seed", {
      title: "新标题",
      contentMd: "# 新正文",
      changeNote: "修改说明",
      tags: ["new-tag"],
    });
    expect(updated.title).toBe("新标题");
    expect(updated.current_version_id).not.toBe("ver_seed");
    expect(db.tables.get("post_versions")?.length).toBe(versionsBefore + 1);
    expect(db.tables.get("post_versions")?.at(-1)?.change_note).toBe("修改说明");
  });

  it("setStatus 首次发布写入 published_at，切回 draft 清空", async () => {
    const { env, db } = makeEnv();
    db.seed("posts", {
      id: "post_d",
      slug: "d",
      status: "draft",
      title: "草稿",
      summary: "",
      published_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      current_version_id: null,
    });
    const published = await PostService.setStatus(env, "post_d", "published");
    expect(published.status).toBe("published");
    expect(published.published_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const draft = await PostService.setStatus(env, "post_d", "draft");
    expect(draft.published_at).toBeNull();
  });

  it("对不存在的文章执行 update/delete 抛 404 应用异常", async () => {
    const { env } = makeEnv();
    await expect(PostService.updatePost(env, "missing", {})).rejects.toMatchObject({
      code: "POST_NOT_FOUND",
      status: 404,
    });
    await expect(PostService.deletePost(env, "missing")).rejects.toMatchObject({ status: 404 });
  });

  it("deletePost 清理正文与版本记录", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    db.seed("post_versions", { id: "ver_seed", post_id: "post_seed", content_md: "x" });
    await PostService.deletePost(env, "post_seed");
    expect(db.tables.get("posts")?.length).toBe(0);
    expect(db.tables.get("post_content")?.length).toBe(0);
    expect(db.tables.get("post_versions")?.length).toBe(0);
  });
});

describe("VersionService", () => {
  it("restoreVersion 把历史正文写回当前内容，并新增回退版本", async () => {
    // Arrange
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    db.seed("post_versions", {
      id: "ver_old",
      post_id: "post_seed",
      content_md: "旧版正文",
      frontmatter_json: '{"tags":["old"]}',
      change_note: "初始",
      created_at: "2026-11-30T00:00:00Z",
    });
    // Act
    const restored = await VersionService.restoreVersion(env, "ver_old");
    // Assert
    expect(restored.current_version_id).not.toBe("ver_seed");
    const content = db.tables.get("post_content")?.[0];
    expect(content?.content_md).toBe("旧版正文");
    expect(content?.rendered_html).toContain("旧版正文");
    const versions = db.tables.get("post_versions") ?? [];
    expect(versions.length).toBe(2);
    expect(String(versions.at(-1)?.change_note)).toContain("回退自版本 ver_old");
  });

  it("listVersions/getVersion 正确读取；不存在版本回退抛 404", async () => {
    const { env, db } = makeEnv();
    db.seed("post_versions", {
      id: "ver_x",
      post_id: "post_x",
      content_md: "x",
      frontmatter_json: "{}",
      change_note: "",
      created_at: "2026-12-01T00:00:00Z",
    });
    expect((await VersionService.listVersions(env, "post_x")).map((v) => v.id)).toEqual(["ver_x"]);
    expect((await VersionService.getVersion(env, "ver_x"))?.content_md).toBe("x");
    expect(await VersionService.getVersion(env, "missing")).toBeNull();
    await expect(VersionService.restoreVersion(env, "missing")).rejects.toMatchObject({ status: 404 });
  });
});

describe("PublishService", () => {
  it("publishPost 状态置为 published，写三条 publish_jobs 并投递队列", async () => {
    // Arrange
    const { env, db, queue } = makeEnv();
    seedPublishedPost(db, { status: "draft", published_at: null });
    // Act
    const post = await PublishService.publishPost(env, "post_seed");
    // Assert
    expect(post.status).toBe("published");
    const jobs = db.tables.get("publish_jobs") ?? [];
    expect(jobs.map((job) => job.kind)).toEqual(["render_cache", "export_markdown", "refresh_feeds"]);
    expect(jobs.every((job) => job.status === "pending" && job.attempts === 0)).toBe(true);
    expect(queue.messages.length).toBe(3);
    expect((queue.messages[0] as { kind: string }).kind).toBe("render_cache");
  });

  it("unpublish/archive 不投递任务", async () => {
    const { env, db, queue } = makeEnv();
    seedPublishedPost(db);
    expect((await PublishService.unpublishPost(env, "post_seed")).status).toBe("draft");
    expect((await PublishService.archivePost(env, "post_seed")).status).toBe("archived");
    expect(db.tables.get("publish_jobs")?.length ?? 0).toBe(0);
    expect(queue.messages.length).toBe(0);
  });

  it("预览密钥缺失时拒绝签发，且任何常量签名都不被接受", async () => {
    const { env } = makeEnv({ PREVIEW_SIGNING_SECRET: "__CHANGE_ME__" });
    await expect(PublishService.previewUrl(env, "hello world")).rejects.toMatchObject({
      code: "PREVIEW_NOT_CONFIGURED",
      status: 503,
    });
    expect(await PublishService.verifyPreview(env, "hello world", "dev")).toBe(false);
    expect(await PublishService.verifyPreview(env, "hello world", "")).toBe(false);
  });

  it("真实密钥下 previewUrl 为 HMAC 签名，verifyPreview 正确校验", async () => {
    const { env } = makeEnv();
    const url = await PublishService.previewUrl(env, "hello-world");
    const signature = new URL(`https://example.invalid${url}`).searchParams.get("preview");
    expect(signature).not.toBe("dev");
    expect(await PublishService.verifyPreview(env, "hello-world", signature ?? "")).toBe(true);
    expect(await PublishService.verifyPreview(env, "other", signature ?? "")).toBe(false);
  });

  it("origin 从 settings 读取并去除结尾斜杠", async () => {
    const { env } = makeEnv();
    await setSetting(env, CONFIG_KEYS.SITE_ORIGIN, "https://blog.example.invalid/");
    expect(await PublishService.origin(env)).toBe("https://blog.example.invalid");
  });
});

describe("settings 与 KV 缓存", () => {
  it("getSettings 首次回源 D1 并写 KV，二次读取命中 KV 不再查询 D1", async () => {
    // Arrange
    const { env, db, kv } = makeEnv();
    db.seed("settings", { key: CONFIG_KEYS.SITE_NAME, value_json: '"缓存博客"' });
    // Act
    const first = await getSettings(env);
    const d1CallsAfterFirst = db.calls.length;
    const second = await getSettings(env);
    // Assert
    expect(first[CONFIG_KEYS.SITE_NAME]).toBe("缓存博客");
    expect(second).toEqual(first);
    expect(db.calls.length).toBe(d1CallsAfterFirst);
    expect(kv.store.has("settings:all")).toBe(true);
  });

  it("getSetting 缺失时返回 fallback，支持非法 JSON 退化为字符串", async () => {
    const { env, db } = makeEnv();
    db.seed("settings", { key: "raw.key", value_json: "not-json" });
    expect(await getSetting(env, "raw.key", "fallback")).toBe("not-json");
    expect(await getSetting(env, "missing", 42)).toBe(42);
  });

  it("setSetting 更新 D1 后刷新 KV", async () => {
    const { env, db, kv } = makeEnv();
    db.seed("settings", { key: CONFIG_KEYS.SITE_NAME, value_json: '"旧"' });
    await getSettings(env);
    await setSetting(env, CONFIG_KEYS.SITE_NAME, "新");
    expect((await getSettings(env))[CONFIG_KEYS.SITE_NAME]).toBe("新");
    expect(db.tables.get("settings")?.[0]?.value_json).toBe('"新"');
    expect(kv.store.has("settings:all")).toBe(true);
  });

  it("isModuleEnabled 默认开启，env 为 false 时关闭", async () => {
    const enabled = makeEnv();
    expect(await isModuleEnabled(enabled.env, "comments")).toBe(true);
    expect(await isModuleEnabled(enabled.env, "analytics")).toBe(true);
    const disabled = makeEnv({ COMMENTS_ENABLED: "false", ANALYTICS_ENABLED: "false" });
    expect(await isModuleEnabled(disabled.env, "comments")).toBe(false);
    expect(await isModuleEnabled(disabled.env, "analytics")).toBe(false);
  });
});

describe("export 与 search", () => {
  it("exportPostMarkdown 输出含 title/slug 的 frontmatter 与正文", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    const markdown = await exportPostMarkdown(env, "seed-post");
    expect(markdown).toContain("title: 种子文章");
    expect(markdown).toContain("slug: seed-post");
    expect(markdown).toContain("# 标题");
  });

  it("exportPostMarkdown 文章不存在时抛错", async () => {
    const { env } = makeEnv();
    await expect(exportPostMarkdown(env, "missing")).rejects.toThrow("Post not found for export");
  });

  it("exportFullJson 包含 schema_version 与四张表数据", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    db.seed("post_versions", {
      id: "ver_seed",
      post_id: "post_seed",
      content_md: "x",
      frontmatter_json: "{}",
      change_note: "",
      created_at: "2026-12-01T00:00:00Z",
    });
    db.seed("settings", { key: "k", value_json: "1" });
    const payload = JSON.parse(await exportFullJson(env)) as Record<string, unknown>;
    expect(payload.schema_version).toBe("1.0");
    expect((payload.posts as unknown[]).length).toBe(1);
    expect((payload.contents as unknown[]).length).toBe(1);
    expect((payload.versions as unknown[]).length).toBe(1);
    expect((payload.settings as unknown[]).length).toBe(1);
  });

  it("writeExportToR2 与 writeBackupToR2 写入 R2 且键符合约定", async () => {
    const { env, bucket, db } = makeEnv();
    seedPublishedPost(db);
    const keys = await writeExportToR2(env);
    expect(keys.some((key) => /^exports\/posts\/seed-post\/.*\.md$/.test(key))).toBe(true);
    expect(keys.some((key) => /^exports\/full\/.*\.json$/.test(key))).toBe(true);
    const backup = await writeBackupToR2(env);
    expect(backup.r2_key).toMatch(/^backups\/d1\/\d{4}-\d{2}-\d{2}\/data\.json$/);
    expect(bucket.objects.has(backup.r2_key)).toBe(true);
    expect(db.tables.get("backups")?.length).toBe(1);
  });

  it("searchPosts 空查询返回空；命中已发布文章的标题/摘要/正文", async () => {
    const { env, db } = makeEnv();
    seedPublishedPost(db);
    db.seed("posts", {
      id: "post_draft",
      slug: "draft",
      status: "draft",
      title: "关键字草稿",
      summary: "",
      published_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      current_version_id: null,
    });
    db.seed("post_content", {
      post_id: "post_draft",
      content_md: "关键字",
      frontmatter_json: "{}",
      rendered_html: "",
      updated_at: "2026-12-01T00:00:00Z",
    });
    expect(await searchPosts(env, "  ")).toEqual([]);
    const results = await searchPosts(env, "关键字");
    expect(results.length).toBe(1);
    expect(results[0].post.slug).toBe("seed-post");
    expect(results[0].summary).toContain("正文关键字");
  });
});

describe("cache.getCached / rebuildCaches", () => {
  it("getCached 未命中时回填并设置 TTL，命中时不再调用 fetcher", async () => {
    const { env, kv } = makeEnv();
    let fetches = 0;
    const fetcher = async () => {
      fetches += 1;
      return { value: fetches };
    };
    const first = await getCached(env, "feed:rss", 300, fetcher);
    const second = await getCached(env, "feed:rss", 300, fetcher);
    expect(first).toEqual({ value: 1 });
    expect(second).toEqual({ value: 1 });
    expect(fetches).toBe(1);
    expect(kv.store.get("feed:rss")).toBe('{"value":1}');
  });

  it("getCached 遇到非法缓存 JSON 时重新生成", async () => {
    const { env, kv } = makeEnv();
    kv.store.set("broken", "{invalid");
    const result = await getCached(env, "broken", 60, async () => "fresh");
    expect(result).toBe("fresh");
    expect(kv.store.get("broken")).toBe('"fresh"');
  });

  it("invalidateCache 删除指定键", async () => {
    const { env, kv } = makeEnv();
    kv.store.set("x", "1");
    await invalidateCache(env, "x");
    expect(kv.store.has("x")).toBe(false);
  });

  it("rebuildCaches 清除已知前缀的键并回填 settings:all", async () => {
    const { env, db, kv } = makeEnv();
    kv.store.set("settings:all", "{}");
    kv.store.set("media:health:github", "1");
    kv.store.set("feed:rss", "old");
    kv.store.set("unrelated", "keep");
    db.seed("settings", { key: "k", value_json: "true" });
    const deleted = await rebuildCaches(env);
    // feed: 不参与重建：它的唯一失效方是 refresh_feeds 任务，放进重建会互相覆盖。
    expect(deleted).toBe(2);
    expect(kv.store.get("feed:rss")).toBe("old");
    expect(kv.store.has("unrelated")).toBe(true);
    expect(kv.store.has("media:health:github")).toBe(false);
    expect(JSON.parse(String(kv.store.get("settings:all")))).toEqual({ k: true });
  });
});

/** 读取最后一次 D1 调用（用于断言参数）。 */
function makeLastCall(env: ReturnType<typeof makeEnv>["env"]): { sql: string; params: unknown[] } {
  const db = env.DB as unknown as { calls: Array<{ sql: string; params: unknown[] }> };
  return db.calls[db.calls.length - 1];
}

describe("并发与原子性", () => {
  it("slug 唯一约束冲突时换后缀重试，不向调用方抛 500", async () => {
    const { env, db } = makeEnv();
    let injected: boolean = false;
    const originalBatch = db.batch.bind(db);
    db.batch = async (statements: Parameters<typeof originalBatch>[0]) => {
      if (!injected) {
        injected = true;
        throw new Error("UNIQUE constraint failed: posts.slug");
      }
      return originalBatch(statements);
    };
    const post = await PostService.createDraft(env, { title: "并发标题", contentMd: "正文" });
    expect(post.slug).toBe("并发标题-2");
  });
});

describe("队列任务语义", () => {
  it("未知 kind 抛错而不是静默丢弃", async () => {
    const { env } = makeEnv();
    await expect(
      handlePublishJob(env, {
        id: "job_x",
        post_id: "",
        kind: "no-such-kind",
        status: "pending",
        payload_json: "{}",
        attempts: 0,
      }),
    ).rejects.toThrow("Unknown publish job kind");
  });

  it("mirror_media 缺少 assetId 时抛错", async () => {
    const { env } = makeEnv();
    await expect(
      handlePublishJob(env, {
        id: "job_y",
        post_id: "post_1",
        kind: "mirror_media",
        status: "pending",
        payload_json: "{}",
        attempts: 0,
      }),
    ).rejects.toThrow("missing assetId");
  });
});
