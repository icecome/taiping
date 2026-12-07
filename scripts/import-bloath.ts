/**
 * bloath-cms Markdown 导入脚本（Node/TS）。
 *
 * 在 import-markdown 的基础上：把正文中的 GitHub raw / 图床绝对 URL 替换为
 * /m/{assetId}，assetId 取 URL 的 SHA-256 前 16 位；同时生成 redirects 记录
 * （旧绝对 URL → 新 /m/ 路径）与 media_assets/media_locations 条目。
 *
 * 运行：npx tsx scripts/import-bloath.ts --dir ./bloath --out ./bloath-import.json
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrontmatter } from "../src/lib/frontmatter";
import { slugify } from "../src/lib/slug";

/** 导入载荷：在基础三表之上增加 redirects 与媒体表。 */
interface BloathPayload {
  /** 文章主表记录。 */
  posts: Array<Record<string, unknown>>;
  /** 正文记录。 */
  contents: Array<Record<string, unknown>>;
  /** 版本快照记录。 */
  versions: Array<Record<string, unknown>>;
  /** 重定向记录：旧 URL → 新 /m/ 路径。 */
  redirects: Array<{ old_path: string; new_path: string; status: number; created_at: string }>;
  /** 媒体资产记录。 */
  media_assets: Array<Record<string, unknown>>;
  /** 媒体落点记录。 */
  media_locations: Array<Record<string, unknown>>;
}

/** CLI 参数。 */
interface ImportArgs {
  /** Markdown 源目录。 */
  dir: string;
  /** 输出文件；为空时写 stdout。 */
  out: string;
}

/** 图片 URL 匹配：Markdown 图片与 HTML img src。 */
const IMAGE_URL_PATTERN: RegExp =
  /(!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)|<img[^>]+src=["'](https?:\/\/[^"'\s]+)["'][^>]*>)/gi;

/**
 * 判断 URL 是否属于需要替换的图床。
 *
 * @param url 绝对 URL。
 * @returns 需要替换时返回 true。
 */
function isMigratableImageUrl(url: string): boolean {
  return (
    /raw\.githubusercontent\.com/i.test(url) ||
    /github\.com\/.*\/(raw|blob)\//i.test(url) ||
    /images\.githubusercontent\.com/i.test(url) ||
    /i\.imgur\.com|imgur\.com/i.test(url) ||
    /cdn\.jsdelivr\.net|unpkg\.com/i.test(url) ||
    /picogo\.|图床/i.test(url)
  );
}

/**
 * 根据 URL 生成稳定 assetId（SHA-256 前 16 位）。
 *
 * @param url 原始图片 URL。
 * @returns 16 位十六进制 assetId。
 */
function assetIdFromUrl(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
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
 * 读取字符串字段。
 *
 * @param data frontmatter 映射。
 * @param key 字段名。
 * @param fallback 默认值。
 * @returns 字符串值。
 */
function stringField(data: Record<string, unknown>, key: string, fallback: string): string {
  const value: unknown = data[key];
  return typeof value === "string" ? value : fallback;
}

/**
 * 替换正文中所有可迁移的图片 URL，并记录映射关系。
 *
 * @param content 原始 Markdown 正文。
 * @param redirects 重定向记录数组，函数内追加。
 * @param mediaAssets 媒体资产数组，函数内追加。
 * @param mediaLocations 媒体落点数组，函数内追加。
 * @param now 当前时间 ISO 字符串。
 * @returns 替换后的 Markdown 正文。
 */
function replaceImageUrls(
  content: string,
  redirects: BloathPayload["redirects"],
  mediaAssets: BloathPayload["media_assets"],
  mediaLocations: BloathPayload["media_locations"],
  now: string,
): string {
  const seen: Set<string> = new Set();
  return content.replace(IMAGE_URL_PATTERN, (match: string, ...groups: unknown[]): string => {
    const markdownUrl: unknown = groups[2];
    const htmlUrl: unknown = groups[3];
    const rawUrl: string = typeof markdownUrl === "string"
      ? markdownUrl
      : typeof htmlUrl === "string"
        ? htmlUrl
        : "";
    if (rawUrl.length === 0 || !isMigratableImageUrl(rawUrl)) {
      return match;
    }
    const assetId: string = assetIdFromUrl(rawUrl);
    const newPath: string = `/m/${assetId}`;
    if (!seen.has(rawUrl)) {
      seen.add(rawUrl);
      redirects.push({ old_path: rawUrl, new_path: newPath, status: 301, created_at: now });
      mediaAssets.push({
        id: assetId,
        hash: assetId,
        mime: "image/png",
        size: 0,
        width: null,
        height: null,
        alt: "",
        caption: "",
        created_at: now,
      });
      mediaLocations.push({
        // 历史 URL 尚未镜像到任何后端：provider_key 留空、health 为 unknown，
        // 后续镜像任务成功后才会写入真实 provider_key。原先伪造 provider="r2" +
        // provider_key=assetId，会让健康检查探测一个不存在的对象并拖垮 /m/* 选路。
        id: `${assetId}-legacy-import`,
        asset_id: assetId,
        provider: "r2",
        provider_key: "",
        public_url: rawUrl,
        role: "mirror",
        health: "unknown",
        last_checked_at: null,
      });
    }
    return match.replace(rawUrl, newPath);
  });
}

/**
 * 生成导入载荷。
 *
 * @param args CLI 参数。
 * @returns bloath 导入载荷。
 */
function buildPayload(args: ImportArgs): BloathPayload {
  const root: string = resolve(args.dir);
  const files: string[] = listMarkdownFiles(root);
  const payload: BloathPayload = {
    posts: [],
    contents: [],
    versions: [],
    redirects: [],
    media_assets: [],
    media_locations: [],
  };
  const now: string = new Date().toISOString();

  files.forEach((file: string, index: number): void => {
    const raw: string = readFileSync(file, "utf8");
    const { data, content } = parseFrontmatter(raw);
    const idSuffix: string = index.toString().padStart(10, "0");
    const postId: string = `post_${idSuffix}`;
    const versionId: string = `ver_${idSuffix}`;
    const title: string = stringField(data, "title", file.split(/[\\/]/).pop() ?? `post-${index}`);
    const slug: string = slugify(stringField(data, "slug", title)) || `post-${index}`;
    const frontmatterJson: string = JSON.stringify({ ...data, title, slug });
    const rewritable: string = replaceImageUrls(
      content,
      payload.redirects,
      payload.media_assets,
      payload.media_locations,
      now,
    );

    payload.posts.push({
      id: postId,
      slug,
      status: stringField(data, "status", "published"),
      title,
      summary: stringField(data, "summary", stringField(data, "description", "")),
      published_at: stringField(data, "date", stringField(data, "published_at", now)),
      created_at: stringField(data, "date", now),
      updated_at: now,
      current_version_id: versionId,
    });
    payload.contents.push({
      post_id: postId,
      content_md: rewritable,
      frontmatter_json: frontmatterJson,
      rendered_html: "",
      updated_at: now,
    });
    payload.versions.push({
      id: versionId,
      post_id: postId,
      content_md: rewritable,
      frontmatter_json: frontmatterJson,
      change_note: "Imported from bloath-cms",
      created_at: now,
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
