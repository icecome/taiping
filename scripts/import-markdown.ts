/**
 * Markdown 批量导入脚本（Node/TS）。
 *
 * 读取目录中的 .md（含 front matter），复用 src/lib/frontmatter 与 slug.ts，
 * 生成可导入 D1 的 JSON：posts / contents / versions 三个数组。
 * 输出到 stdout 或 --out 指定的文件；不直接连接 D1。
 *
 * 运行：npx tsx scripts/import-markdown.ts --dir ./content --out ./import.json
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrontmatter } from "../src/lib/frontmatter";
import { slugify } from "../src/lib/slug";

/** 导入 JSON 结构。 */
interface ImportPayload {
  /** 文章主表记录。 */
  posts: Array<{
    id: string;
    slug: string;
    status: string;
    title: string;
    summary: string;
    published_at: string | null;
    created_at: string;
    updated_at: string;
    current_version_id: string;
  }>;
  /** 正文记录。 */
  contents: Array<{
    post_id: string;
    content_md: string;
    frontmatter_json: string;
    rendered_html: string;
    updated_at: string;
  }>;
  /** 版本快照记录。 */
  versions: Array<{
    id: string;
    post_id: string;
    content_md: string;
    frontmatter_json: string;
    change_note: string;
    created_at: string;
  }>;
}

/** CLI 参数。 */
interface ImportArgs {
  /** Markdown 源目录。 */
  dir: string;
  /** 输出文件；为空时写 stdout。 */
  out: string;
}

/**
 * 解析命令行参数。
 *
 * @param argv process.argv.slice(2)。
 * @returns 解析后的参数。
 */
function parseArgs(argv: string[]): ImportArgs {
  let dir: string = "";
  let out: string = "";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--dir" && index + 1 < argv.length) {
      dir = argv[index + 1];
      index += 1;
    } else if (argv[index] === "--out" && index + 1 < argv.length) {
      out = argv[index + 1];
      index += 1;
    }
  }
  if (dir.length === 0) {
    dir = "content";
  }
  return { dir, out };
}

/**
 * 从 frontmatter 中读取字符串字段。
 *
 * @param data frontmatter 映射。
 * @param key 字段名。
 * @param fallback 缺失时的默认值。
 * @returns 字符串值。
 */
function stringField(data: Record<string, unknown>, key: string, fallback: string): string {
  const value: unknown = data[key];
  return typeof value === "string" ? value : fallback;
}

/**
 * 从 frontmatter 中读取时间字段并归一化为 ISO UTC。
 *
 * @param data frontmatter 映射。
 * @param key 字段名。
 * @param fallback 缺失时的默认时间。
 * @returns ISO 8601 UTC 字符串。
 */
function dateField(data: Record<string, unknown>, key: string, fallback: string): string {
  const raw: string = stringField(data, key, "");
  if (raw.length === 0) {
    return fallback;
  }
  const parsed: number = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

/**
 * 递归列出目录下的 Markdown 文件。
 *
 * @param dir 目录路径。
 * @returns 绝对路径数组，按路径排序。
 */
function listMarkdownFiles(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full: string = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        found.push(full);
      }
    }
  };
  walk(dir);
  found.sort();
  return found;
}

/**
 * 生成稳定 ID（与 Worker 端 posts.ts 的 newId 同构）。
 *
 * @param prefix ID 前缀。
 * @param index 文件序号。
 * @returns ID 字符串。
 */
function makeId(prefix: string, index: number): string {
  return `${prefix}_${index.toString().padStart(10, "0")}`;
}

/**
 * 将目录中的 Markdown 转换为导入 JSON。
 *
 * @param args CLI 参数。
 * @returns 导入载荷。
 */
function buildPayload(args: ImportArgs): ImportPayload {
  const root: string = resolve(args.dir);
  const files: string[] = listMarkdownFiles(root);
  const payload: ImportPayload = { posts: [], contents: [], versions: [] };

  files.forEach((file: string, index: number): void => {
    const raw: string = readFileSync(file, "utf8");
    const { data, content } = parseFrontmatter(raw);
    const now: string = new Date().toISOString();
    const title: string = stringField(data, "title", file.split(/[\\/]/).pop() ?? `post-${index}`);
    const slug: string = slugify(stringField(data, "slug", title)) || `post-${index}`;
    const createdAt: string = dateField(data, "date", dateField(data, "created_at", now));
    const updatedAt: string = dateField(data, "updated_at", createdAt);
    const publishedAtRaw: string = stringField(data, "published_at", "");
    const publishedAt: string | null =
      publishedAtRaw.length > 0 ? dateField(data, "published_at", publishedAtRaw) : null;
    const status: string = stringField(data, "status", publishedAt === null ? "draft" : "published");
    const summary: string = stringField(data, "summary", stringField(data, "description", ""));

    const postId: string = makeId("post", index);
    const versionId: string = makeId("ver", index);
    const frontmatterJson: string = JSON.stringify({ ...data, title, slug });

    payload.posts.push({
      id: postId,
      slug,
      status,
      title,
      summary,
      published_at: publishedAt,
      created_at: createdAt,
      updated_at: updatedAt,
      current_version_id: versionId,
    });
    payload.contents.push({
      post_id: postId,
      content_md: content,
      frontmatter_json: frontmatterJson,
      rendered_html: "",
      updated_at: updatedAt,
    });
    payload.versions.push({
      id: versionId,
      post_id: postId,
      content_md: content,
      frontmatter_json: frontmatterJson,
      change_note: "Imported from Markdown",
      created_at: updatedAt,
    });
  });
  return payload;
}

/** 脚本入口。 */
function main(): void {
  const args: ImportArgs = parseArgs(process.argv.slice(2));
  const json: string = JSON.stringify(buildPayload(args), null, 2);
  if (args.out.length > 0) {
    writeFileSync(args.out, json, "utf8");
    console.error(`已写入 ${args.out}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

main();
