/** P0 验收：密钥缺失时端到端分派必须拒绝，而不是放行。 */
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/index";
import { makeEnv } from "./helpers";

const CTX = { waitUntil: (): void => {}, passThroughOnException: (): void => {} } as unknown as ExecutionContext;

describe("P0 验收：无密钥环境下整站管理面关闭", () => {
  it("admin API / media API / login 三者全部拒绝", async () => {
    const { env } = makeEnv({ SESSION_SECRET: "", ADMIN_PASSWORD_HASH: "", ENVIRONMENT: "production" });
    const posts = await handleRequest(new Request("https://example.invalid/api/admin/posts"), env, CTX);
    const media = await handleRequest(new Request("https://example.invalid/api/admin/media/list"), env, CTX);
    const login = await handleRequest(
      new Request("https://example.invalid/api/admin/login", { method: "POST", body: '{"password":"x"}' }),
      env,
      CTX,
    );
    expect(posts.status).toBe(401);
    expect(media.status).toBe(401);
    expect(login.status).toBe(401);
  });
});
