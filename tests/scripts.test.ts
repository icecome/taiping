/**
 * 迁移脚本测试：用子进程运行 import-markdown / import-bloath，
 * 断言 JSON 输出结构、frontmatter 解析、GitHub URL → /m/:assetId 替换与 redirects 生成。
 * 脚本不依赖网络；输入为临时目录中的 Markdown 文件。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";

/** 临时目录。 */
let tempDir: string;

/** 导入载荷的通用结构。 */
interface ImportPayload {
  posts: Array<Record<string, unknown>>;
  contents: Array<Record<string, unknown>>;
  versions: Array<Record<string, unknown>>;
  redirects?: Array<{ old_path: string; new_path: string; status: number }>;
  media_assets?: Array<Record<string, unknown>>;
  media_locations?: Array<Record<string, unknown>>;
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "cf-blog-import-"));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

/** 运行导入脚本并解析 stdout JSON。 */
function runScript(script: string, dir: string): ImportPayload {
  // Node 原生 strip-types 不解析无扩展名的相对导入，先用 esbuild 打成单文件 ESM。
  // 直接调用本地 esbuild 二进制，不依赖 npx（Windows 下 npx 为 .cmd，execFileSync 无法解析）。
  const bundled = join(tempDir, `${script}.mjs`);
  const esbuildBin = join(process.cwd(), "node_modules", "@esbuild", `${process.platform}-${process.arch}`, process.platform === "win32" ? "esbuild.exe" : "bin/esbuild");
  execFileSync(esbuildBin, [join(process.cwd(), "scripts", script), "--bundle", "--platform=node", "--format=esm", `--outfile=${bundled}`], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  const stdout = execFileSync("node", [bundled, "--dir", dir], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  // 跳过脚本可能输出的非 JSON 行，定位首个 '{'。
  const start = stdout.indexOf("{");
  if (start < 0) throw new Error(`脚本未输出 JSON: ${stdout}`);
  return JSON.parse(stdout.slice(start)) as ImportPayload;
}

/** 写入 Markdown 文件。 */
function writeMarkdown(relativePath: string, content: string): string {
  const full = join(tempDir, relativePath);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content, "utf8");
  return full;
}

describe("import-markdown", () => {
  it("解析 frontmatter、生成 posts/contents/versions 三张表数据", () => {
    // Arrange
    writeMarkdown(
      "post.md",
      [
        "---",
        "title: 测试文章",
        "slug: My Custom Slug",
        "date: 2026-12-07",
        "published_at: 2026-12-07",
        "summary: 摘要",
        "tags: [a, b]",
        "---",
        "# 标题",
        "",
        "正文内容",
      ].join("\n"),
    );
    // Act
    const payload = runScript("import-markdown.ts", tempDir);
    // Assert
    expect(payload.posts.length).toBe(1);
    expect(payload.contents.length).toBe(1);
    expect(payload.versions.length).toBe(1);
    const post = payload.posts[0];
    expect(post.title).toBe("测试文章");
    expect(post.slug).toBe("my-custom-slug");
    expect(post.status).toBe("published");
    expect(post.published_at).toMatch(/^2026-12-07T00:00:00/);
    expect(post.current_version_id).toBe(post.id.replace("post_", "ver_"));
    expect(payload.contents[0].content_md).toContain("# 标题");
    expect(JSON.parse(String(payload.contents[0].frontmatter_json))).toMatchObject({
      title: "测试文章",
      slug: "my-custom-slug",
      tags: ["a", "b"],
    });
    expect(payload.versions[0].change_note).toBe("Imported from Markdown");
  });

  it("无 frontmatter 时使用文件名作为标题并推断 draft 状态", () => {
    writeMarkdown("sub/hello-world.md", "# 正文\n\n无头部");
    const payload = runScript("import-markdown.ts", join(tempDir, "sub"));
    const post = payload.posts[0];
    expect(post.title).toBe("hello-world.md");
    expect(post.slug).toBe("hello-worldmd");
    expect(post.status).toBe("draft");
    expect(post.published_at).toBeNull();
  });

  it("递归读取多个 .md 并生成稳定序号 ID", () => {
    writeMarkdown("a.md", "---\ntitle: A\n---\nA");
    writeMarkdown("nested/b.md", "---\ntitle: B\n---\nB");
    writeFileSync(join(tempDir, "ignore.txt"), "not markdown");
    const payload = runScript("import-markdown.ts", tempDir);
    expect(payload.posts.length).toBe(2);
    expect(payload.posts.map((post) => post.id)).toEqual(["post_0000000000", "post_0000000001"]);
  });
});

describe("import-bloath", () => {
  it("将 GitHub raw / imgur 图片 URL 替换为 /m/:assetId 并生成 redirects 与媒体表", () => {
    // Arrange
    const rawUrl = "https://raw.githubusercontent.com/owner/repo/main/media/pic.png";
    const imgurUrl = "https://i.imgur.com/abc.png";
    writeMarkdown(
      "legacy.md",
      [
        "---",
        "title: 旧文章",
        "date: 2026-11-01",
        "---",
        `![图一](${rawUrl})`,
        "",
        `<img src="${imgurUrl}" alt="图二"/>`,
        "",
        "正常链接 [站点](https://example.com) 不被替换",
      ].join("\n"),
    );
    // Act
    const payload = runScript("import-bloath.ts", tempDir);
    // Assert
    const expectedRawId = createHash("sha256").update(rawUrl).digest("hex").slice(0, 16);
    const expectedImgurId = createHash("sha256").update(imgurUrl).digest("hex").slice(0, 16);
    const content = String(payload.contents[0].content_md);
    expect(content).toContain(`![图一](/m/${expectedRawId})`);
    expect(content).toContain(`<img src="/m/${expectedImgurId}" alt="图二"/>`);
    expect(content).toContain("https://example.com");
    expect(content).not.toContain(rawUrl);
    expect(content).not.toContain(imgurUrl);

    expect(payload.redirects?.length).toBe(2);
    expect(payload.redirects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ old_path: rawUrl, new_path: `/m/${expectedRawId}`, status: 301 }),
        expect.objectContaining({ old_path: imgurUrl, new_path: `/m/${expectedImgurId}`, status: 301 }),
      ]),
    );
    expect(payload.media_assets?.map((asset) => asset.id).sort()).toEqual([expectedImgurId, expectedRawId].sort());
    expect(payload.media_locations?.length).toBe(2);
    expect(payload.media_locations?.[0]).toMatchObject({ provider: "r2", role: "mirror", health: "unknown" });
  });

  it("同一 URL 多次出现只生成一条 redirect（幂等去重）", () => {
    const url = "https://images.githubusercontent.com/u/1.png";
    writeMarkdown("dup.md", `![a](${url})\n\n![b](${url})`);
    const payload = runScript("import-bloath.ts", tempDir);
    expect(payload.redirects?.length).toBe(1);
    expect(payload.media_assets?.length).toBe(1);
    expect((String(payload.contents[0].content_md).match(/\/m\/[0-9a-f]{16}/g) ?? []).length).toBe(2);
  });

  it("非图床 URL 不被替换", () => {
    writeMarkdown("plain.md", "![站点](https://example.com/pic.png)");
    const payload = runScript("import-bloath.ts", tempDir);
    expect(String(payload.contents[0].content_md)).toContain("https://example.com/pic.png");
    expect(payload.redirects).toEqual([]);
  });

  it("三个输出数组保持一一对应", () => {
    writeMarkdown("a.md", "---\ntitle: A\n---\nA");
    writeMarkdown("b.md", "---\ntitle: B\n---\nB");
    const payload = runScript("import-bloath.ts", tempDir);
    expect(payload.posts.length).toBe(2);
    expect(payload.contents.map((content) => content.post_id)).toEqual(payload.posts.map((post) => post.id));
    expect(payload.versions.map((version) => version.post_id)).toEqual(payload.posts.map((post) => post.id));
    expect(payload.versions.every((version) => version.change_note === "Imported from bloath-cms")).toBe(true);
  });
});
