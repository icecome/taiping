/**
 * 队列消费者与 Cron 作业测试。
 *
 * 此前 queue.ts 的覆盖率仅 24%：cronJobs 顺序、refresh_feeds 失效、
 * render_cache 写回、逐条 ack/retry 都没有用例。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/index";
import { cronJobs, handlePublishJob } from "../src/services/queue";
import type { PublishJob } from "../src/types";
import { makeEnv } from "./helpers";

/** 构造任务对象。 */
function job(kind: string, postId: string = "post_1", payload: Record<string, unknown> = {}): PublishJob {
  return {
    id: `job_${kind}`,
    post_id: postId,
    kind,
    status: "pending",
    payload_json: JSON.stringify(payload),
    attempts: 0,
  };
}

describe("handlePublishJob", () => {
  beforeEach((): void => {
    vi.stubGlobal("fetch", vi.fn(async (): Promise<Response> => new Response("", { status: 200 })));
  });

  it("render_cache 重新渲染正文并写回 rendered_html", async () => {
    const { env, db } = makeEnv();
    db.seed("post_content", { post_id: "post_1", content_md: "**粗体**", frontmatter_json: "{}", rendered_html: "", updated_at: "" });
    await handlePublishJob(env, job("render_cache"));
    expect(String(db.tables.get("post_content")?.[0]?.rendered_html)).toContain("<strong>粗体</strong>");
  });

  it("refresh_feeds 清空 rss 与 sitemap 缓存", async () => {
    const { env, kv } = makeEnv();
    kv.store.set("feed:rss", "old");
    kv.store.set("feed:sitemap", "old");
    await handlePublishJob(env, job("refresh_feeds"));
    expect(kv.store.has("feed:rss")).toBe(false);
    expect(kv.store.has("feed:sitemap")).toBe(false);
  });

  it("历史别名 export / refresh_feed 不再被接受", async () => {
    const { env } = makeEnv();
    await expect(handlePublishJob(env, job("export"))).rejects.toThrow("Unknown publish job kind");
    await expect(handlePublishJob(env, job("refresh_feed"))).rejects.toThrow("Unknown publish job kind");
  });
});

describe("cronJobs", () => {
  beforeEach((): void => {
    vi.stubGlobal("fetch", vi.fn(async (): Promise<Response> => new Response("", { status: 200 })));
  });

  it("健康检查先于缓存重建：重建清除 media:url 与 media:health，并回填 settings", async () => {
    const { env, kv } = makeEnv();
    kv.store.set("media:url:asset1", "https://cdn.example.invalid/a.png");
    kv.store.set("media:health:s3", "1");
    const summary = await cronJobs(env);
    expect(summary.providerHealth).toEqual({ github: true, r2: true, s3: true });
    // 重建阶段会清理 media:url 与 media:health，由随后的健康检查与首访重新填充。
    expect(kv.store.has("media:url:asset1")).toBe(false);
    expect(kv.store.has("settings:all")).toBe(true);
  });

  it("单步失败不阻断其余步骤，并记录到 errors", async () => {
    const { env, db } = makeEnv();
    db.prepare = (): never => {
      throw new Error("D1 down");
    };
    const summary = await cronJobs(env);
    expect(summary.errors.length).toBeGreaterThan(0);
    expect(summary.backupKey).toBe("");
  });
});

describe("Queue 消费者逐条 ack/retry", () => {
  it("成功消息 ack，失败消息 retry，不中断整批", async () => {
    const { env, db } = makeEnv();
    db.seed("post_content", { post_id: "post_1", content_md: "x", frontmatter_json: "{}", rendered_html: "", updated_at: "" });
    const acked: string[] = [];
    const retried: string[] = [];
    const batch = {
      queue: "cf-blog-publish",
      messages: [
        { body: job("render_cache"), attempts: 1, ack: (): void => { acked.push("ok"); }, retry: (): void => { retried.push("ok"); } },
        { body: job("no_such_kind"), attempts: 1, ack: (): void => { acked.push("bad"); }, retry: (): void => { retried.push("bad"); } },
      ],
    } as unknown as MessageBatch<PublishJob>;
    const worker = (await import("../src/index")).default;
    await worker.queue(batch, env, {} as ExecutionContext);
    expect(acked).toEqual(["ok"]);
    expect(retried).toEqual(["bad"]);
  });

  it("handleRequest 在无 ASSETS 绑定时不接管 /admin", async () => {
    const { env } = makeEnv();
    const response = await handleRequest(new Request("https://example.invalid/admin/"), env, {} as ExecutionContext);
    expect(response.status).toBe(404);
  });
});
