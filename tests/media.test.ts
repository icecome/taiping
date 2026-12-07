/**
 * media 层单元测试：二进制工具、适配器（GitHub/R2/S3，fetch/R2 mock）、
 * 工厂、稳定 URL 选择 + KV 缓存、镜像重试与健康检查。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { base64ToBytes, bytesToBase64, joinPublicUrl, normalizeKey, sha256Hex } from "../src/media/binary";
import { GithubAdapter } from "../src/media/adapters/github";
import { R2Adapter } from "../src/media/adapters/r2";
import { S3Adapter } from "../src/media/adapters/s3";
import { getAdapter } from "../src/media/factory";
import { healthKey, isProviderHealthyFromKv } from "../src/media/health";
import { mirrorAsset } from "../src/media/mirror";
import { resolveStableUrl } from "../src/media/stable-url";
import type { MediaRef } from "../src/media/types";
import { CONFIG_KEYS } from "../src/types";
import { makeEnv } from "./helpers";

/** 每个测试前替换全局 fetch，结束后恢复。 */
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("binary 工具", () => {
  it("bytesToBase64/base64ToBytes 往返一致", () => {
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const encoded = bytesToBase64(bytes);
    expect(encoded).toBe("AAEC/f7/");
    expect(Array.from(base64ToBytes(encoded))).toEqual(Array.from(bytes));
  });

  it("大数组分块编码正确（超过 0x8000 字节）", () => {
    const bytes = new Uint8Array(70000).fill(65);
    const decoded = base64ToBytes(bytesToBase64(bytes));
    expect(decoded.byteLength).toBe(70000);
    expect(decoded[69999]).toBe(65);
  });

  it("sha256Hex 对空串与 'abc' 返回标准摘要", async () => {
    expect(await sha256Hex(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("joinPublicUrl 消除重复斜杠；normalizeKey 去前导斜杠并拒绝空键", () => {
    expect(joinPublicUrl("https://cdn.example.invalid/", "/a/b.png")).toBe("https://cdn.example.invalid/a/b.png");
    expect(normalizeKey("///a/b")).toBe("a/b");
    expect(() => normalizeKey("///")).toThrow("Media object key must not be empty");
  });
});

describe("媒体适配器", () => {
  it("GithubAdapter.put 以 base64 调用 Contents API，返回公开 URL", async () => {
    const { env } = makeEnv();
    const fetchMock = vi.mocked(globalThis.fetch);
    const adapter = new GithubAdapter(env);
    const bytes = new TextEncoder().encode("hello");
    const ref = await adapter.put("/a.png", bytes, { mime: "image/png", size: bytes.byteLength });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/owner/repo/contents/media%2Fa.png");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
    expect(JSON.parse(String(init.body)).content).toBe(bytesToBase64(bytes));
    expect(ref).toEqual({
      provider: "github",
      key: "/a.png",
      publicUrl: "https://cdn.example.invalid/media/a.png",
    });
  });

  it("GithubAdapter 配置缺失或被占位时抛错", async () => {
    const { env } = makeEnv({ GITHUB_TOKEN: "__CHANGE_ME__" });
    await expect(new GithubAdapter(env).put("a.png", new Uint8Array(), { mime: "x", size: 0 })).rejects.toMatchObject({
      code: "MEDIA_CONFIG_ERROR",
    });
  });

  it("GithubAdapter.put 网络失败时抛 AppError", async () => {
    const { env } = makeEnv();
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("boom", { status: 500 }));
    await expect(new GithubAdapter(env).put("a.png", new Uint8Array(), { mime: "x", size: 0 })).rejects.toMatchObject({
      code: "MEDIA_PUT_FAILED",
      status: 502,
    });
  });

  it("R2Adapter.put 写入 BUCKET 并返回公开 URL，exists 用 head", async () => {
    const { env, bucket } = makeEnv();
    const adapter = new R2Adapter(env);
    const ref = await adapter.put("/p.png", new Uint8Array([1, 2]), { mime: "image/png", size: 2, hash: "abc" });
    expect(ref.publicUrl).toBe("https://r2.example.invalid/p.png");
    expect(bucket.objects.has("p.png")).toBe(true);
    const ref2: MediaRef = { provider: "r2", key: "p.png", publicUrl: "" };
    expect(await adapter.exists(ref2)).toBe(true);
    expect(await adapter.exists({ provider: "r2", key: "missing", publicUrl: "" })).toBe(false);
    await adapter.delete(ref2);
    expect(bucket.objects.has("p.png")).toBe(false);
  });

  it("R2Adapter 公开 URL 缺失时抛错", async () => {
    const { env } = makeEnv({ R2_PUBLIC_BASE_URL: "__CHANGE_ME__", R2_PUBLIC_URL: "" });
    await expect(new R2Adapter(env).getPublicUrl({ provider: "r2", key: "x", publicUrl: "" })).rejects.toMatchObject({
      code: "MEDIA_CONFIG_ERROR",
    });
  });

  it("S3Adapter.put 生成 SigV4 签名头并完成写入", async () => {
    const { env } = makeEnv();
    const fetchMock = vi.mocked(globalThis.fetch);
    const adapter = new S3Adapter(env);
    const ref = await adapter.put("dir/a.png", new Uint8Array([1]), { mime: "image/png", size: 1 });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get("Authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=test-access-key\/.*Signature=[0-9a-f]{64}$/);
    expect(headers.get("x-amz-content-sha256")).toMatch(/^[0-9a-f]{64}$/);
    expect(ref.publicUrl).toBe("https://s3.example.invalid/test-bucket/dir/a.png");
  });

  it("S3Adapter.exists 对 404 返回 false，其他错误抛 AppError", async () => {
    const { env } = makeEnv();
    const adapter = new S3Adapter(env);
    const ref: MediaRef = { provider: "s3", key: "x", publicUrl: "" };
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await adapter.exists(ref)).toBe(false);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("oops", { status: 500 }));
    await expect(adapter.exists(ref)).rejects.toMatchObject({ code: "MEDIA_HEAD_FAILED" });
  });

  it("getAdapter 按名称返回适配器，未知 provider 抛错", () => {
    const { env } = makeEnv();
    expect(getAdapter(env, "github")).toBeInstanceOf(GithubAdapter);
    expect(getAdapter(env, "r2")).toBeInstanceOf(R2Adapter);
    expect(getAdapter(env, "s3")).toBeInstanceOf(S3Adapter);
    expect(() => getAdapter(env, "unknown" as "github")).toThrow("Unknown media provider");
  });
});

describe("stable-url", () => {
  it("KV 命中时直接返回缓存 URL，不查询 D1", async () => {
    const { env, kv, db } = makeEnv();
    kv.store.set("media:url:asset1", "https://cached.example.invalid/a.png");
    const url = await resolveStableUrl(env, "asset1");
    expect(url).toBe("https://cached.example.invalid/a.png");
    expect(db.calls.length).toBe(0);
  });

  it("按默认 provider→fallback 顺序选择健康的 location 并写 KV", async () => {
    const { env, db, kv } = makeEnv();
    db.seed("media_assets", { id: "asset1" });
    db.seed("media_locations", { asset_id: "asset1", provider: "github", provider_key: "g.png", public_url: "https://github.example.invalid/g.png", role: "primary" });
    db.seed("media_locations", { asset_id: "asset1", provider: "r2", provider_key: "r.png", public_url: "https://r2.example.invalid/r.png", role: "mirror" });
    kv.store.set(healthKey("github"), "0");
    kv.store.set(healthKey("r2"), "1");
    kv.store.set("settings:all", JSON.stringify({
      [CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER]: "github",
      [CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS]: ["r2", "s3"],
    }));
    const url = await resolveStableUrl(env, "asset1");
    expect(url).toBe("https://r2.example.invalid/r.png");
    expect(kv.store.get("media:url:asset1")).toBe("https://r2.example.invalid/r.png");
  });

  it("全部 provider 不健康 / 资产不存在时返回 null", async () => {
    const { env, db, kv } = makeEnv();
    db.seed("media_assets", { id: "asset1" });
    db.seed("media_locations", { asset_id: "asset1", provider: "github", provider_key: "g.png", public_url: "https://github.example.invalid/g.png", role: "primary" });
    kv.store.set(healthKey("github"), "0");
    expect(await resolveStableUrl(env, "asset1")).toBeNull();
    expect(await resolveStableUrl(env, "missing")).toBeNull();
  });

  it("public_url 为空时通过适配器生成 URL", async () => {
    const { env, db, kv } = makeEnv();
    db.seed("media_assets", { id: "asset1" });
    db.seed("media_locations", { asset_id: "asset1", provider: "r2", provider_key: "r.png", public_url: "", role: "primary" });
    kv.store.set(healthKey("r2"), "1");
    kv.store.set("settings:all", JSON.stringify({ [CONFIG_KEYS.MEDIA_DEFAULT_PROVIDER]: "r2" }));
    expect(await resolveStableUrl(env, "asset1")).toBe("https://r2.example.invalid/r.png");
  });
});

describe("health 与 mirror", () => {
  it("isProviderHealthyFromKv 仅值 '1' 判为健康", async () => {
    const { env, kv } = makeEnv();
    expect(await isProviderHealthyFromKv(env, "github")).toBe(false);
    kv.store.set("media:health:github", "1");
    expect(await isProviderHealthyFromKv(env, "github")).toBe(true);
    kv.store.set("media:health:github", "0");
    expect(await isProviderHealthyFromKv(env, "github")).toBe(false);
  });

  it("mirrorAsset 成功镜像到 fallback，并写 mirror location 与健康缓存", async () => {
    const { env, db, kv, bucket } = makeEnv();
    const fetchMock = vi.mocked(globalThis.fetch);
    db.seed("media_assets", { id: "asset1", hash: "h", mime: "image/png", size: 3 });
    db.seed("media_locations", { id: "loc1", asset_id: "asset1", provider: "github", provider_key: "g.png", public_url: "https://github.example.invalid/g.png", role: "primary" });
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    kv.store.set("settings:all", JSON.stringify({ [CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS]: ["r2"] }));
    await mirrorAsset(env, "asset1");
    // 拉取源字节必须带超时信号，避免源站挂起占满 CPU 预算。
    expect(fetchMock).toHaveBeenCalledWith("https://github.example.invalid/g.png", {
      signal: expect.any(AbortSignal),
    });
    expect(bucket.objects.has("asset1")).toBe(true);
    expect(kv.store.get("media:health:r2")).toBe("1");
    const locations = db.tables.get("media_locations") ?? [];
    expect(locations.some((loc) => loc.provider === "r2" && loc.role === "mirror" && loc.health === "healthy")).toBe(true);
  });

  it("mirrorAsset 在 adapter.put 失败时写 unhealthy 位置并投递重试任务", async () => {
    const { env, db, kv, queue } = makeEnv();
    db.seed("media_assets", { id: "asset1", hash: "h", mime: "image/png", size: 3 });
    db.seed("media_locations", { id: "loc1", asset_id: "asset1", provider: "github", provider_key: "g.png", public_url: "https://github.example.invalid/g.png", role: "primary" });
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }));
    kv.store.set("settings:all", JSON.stringify({ [CONFIG_KEYS.MEDIA_FALLBACK_PROVIDERS]: ["s3"] }));
    // 令 S3 配置缺失，从而 put 抛错。
    (env as unknown as Record<string, unknown>).S3_ENDPOINT = "__CHANGE_ME__";
    await mirrorAsset(env, "asset1");
    expect(kv.store.get("media:health:s3")).toBe("0");
    expect(queue.messages.length).toBe(1);
    expect((queue.messages[0] as { kind: string }).kind).toBe("mirror-media");
    expect(db.tables.get("media_locations")?.some((loc) => loc.health === "unhealthy")).toBe(true);
  });

  it("mirrorAsset 源资产不存在时抛错", async () => {
    const { env } = makeEnv();
    await expect(mirrorAsset(env, "missing")).rejects.toThrow("Media asset not found");
  });
});

/** 写 KV 的辅助函数。 */
function kvSet(env: ReturnType<typeof makeEnv>["env"], key: string, value: string): void {
  const kv = env.KV as unknown as { store: Map<string, string> };
  kv.store.set(key, value);
}

/** 通过 settings 表写配置的辅助函数。 */
async function setConfig(env: ReturnType<typeof makeEnv>["env"], key: string, value: unknown): Promise<void> {
  const db = env.DB as unknown as { seed(table: string, row: Record<string, unknown>): void };
  db.seed("settings", { key, value_json: JSON.stringify(value) });
}
