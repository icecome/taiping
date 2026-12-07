/**
 * 导出服务：把 D1 中的文章、正文、版本与配置导出为 Markdown/JSON，
 * 并写入 R2（exports/ 与 backups/ 前缀），供人工归档与灾难恢复使用。
 *
 * 序列化复用 lib/frontmatter 的 serializeFrontmatter，确保导出的 md
 * 与系统内部约定的 frontmatter 语法完全一致。R2 对象使用
 * httpMetadata.contentType 标注类型；customMetadata 保存生成来源与时间。
 */

import { serializeFrontmatter } from "../lib/frontmatter";
import { newId } from "../lib/id";
import type { Env, Post, PostContent, PostVersion } from "../types";
import { postFromRow } from "./posts";
import type { PostRow } from "./posts";

/** 全量 JSON 导出结构。 */
export interface FullExport {
  /** 架构版本标识，便于后续兼容性演进。 */
  schema_version: string;
  /** 导出时间（ISO 8601 UTC）。 */
  exported_at: string;
  /** 文章主表记录数组。 */
  posts: Post[];
  /** 文章正文数组。 */
  contents: PostContent[];
  /** 文章版本快照数组。 */
  versions: PostVersion[];
  /** 配置项数组，键与 JSON 字符串值成对出现。 */
  settings: Array<{ key: string; value_json: string }>;
}

/** D1 post_content 行结构。 */
interface PostContentRow {
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  rendered_html: string;
  updated_at: string;
}

/** D1 post_versions 行结构。 */
interface PostVersionRow {
  id: string;
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  change_note: string;
  created_at: string;
}

/** D1 settings 行结构。 */
interface SettingRow {
  key: string;
  value_json: string;
}

/** 生成导出时间戳（ISO 基本格式，适合作为对象键）。 */
function timestampKey(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * 把文章及正文序列化为带 frontmatter 的完整 Markdown。
 *
 * @param env Worker 环境绑定。
 * @param slug 文章 slug。
 * @returns 完整 Markdown 文本；文章或正文不存在时抛出错误。
 */
export async function exportPostMarkdown(env: Env, slug: string): Promise<string> {
  const postResult = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?")
    .bind(slug)
    .all<PostRow>();
  const row: PostRow | undefined = postResult.results[0];
  if (row === undefined) {
    throw new Error(`Post not found for export: ${slug}`);
  }
  const contentResult = await env.DB.prepare(
    "SELECT post_id, content_md, frontmatter_json, rendered_html, updated_at FROM post_content WHERE post_id = ?",
  )
    .bind(row.id)
    .all<PostContentRow>();
  const contentRow: PostContentRow | undefined = contentResult.results[0];
  if (contentRow === undefined) {
    throw new Error(`Post content not found for export: ${slug}`);
  }

  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(contentRow.frontmatter_json);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  } catch {
    frontmatter = {};
  }

  const normalized: Record<string, unknown> = {
    ...frontmatter,
    title: row.title,
    slug: row.slug,
    status: row.status,
    summary: row.summary,
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  return serializeFrontmatter(normalized, contentRow.content_md);
}

/**
 * 导出全量数据为格式化 JSON 字符串，包含 posts/content/versions/settings。
 *
 * @param env Worker 环境绑定。
 * @returns 格式化 JSON 字符串。
 */
export async function exportFullJson(env: Env): Promise<string> {
  const [postRows, contentRows, versionRows, settingRows] = await Promise.all([
    env.DB.prepare("SELECT * FROM posts ORDER BY created_at").all<PostRow>(),
    env.DB.prepare(
      "SELECT post_id, content_md, frontmatter_json, rendered_html, updated_at FROM post_content ORDER BY post_id",
    ).all<PostContentRow>(),
    env.DB.prepare(
      "SELECT id, post_id, content_md, frontmatter_json, change_note, created_at " +
        "FROM post_versions ORDER BY created_at, rowid",
    ).all<PostVersionRow>(),
    env.DB.prepare("SELECT key, value_json FROM settings ORDER BY key").all<SettingRow>(),
  ]);

  const contents: PostContent[] = contentRows.results.map((row: PostContentRow): PostContent => ({
    post_id: row.post_id,
    content_md: row.content_md,
    frontmatter_json: row.frontmatter_json,
    rendered_html: row.rendered_html,
    updated_at: row.updated_at,
  }));
  const versions: PostVersion[] = versionRows.results.map((row: PostVersionRow): PostVersion => ({
    id: row.id,
    post_id: row.post_id,
    content_md: row.content_md,
    frontmatter_json: row.frontmatter_json,
    change_note: row.change_note,
    created_at: row.created_at,
  }));

  const payload: FullExport = {
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    posts: postRows.results.map(postFromRow),
    contents,
    versions,
    settings: settingRows.results.map((row: SettingRow): { key: string; value_json: string } => ({
      key: row.key,
      value_json: row.value_json,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 把全站文章 Markdown 与全量 JSON 写入 R2。
 *
 * 导出键约定：exports/posts/{slug}/{timestamp}.md 与 exports/full/{timestamp}.json。
 * 返回的键数组可用于写入 backups 表索引或管理端回显。
 *
 * @param env Worker 环境绑定。
 * @returns 已写入的 R2 对象键数组。
 */
export async function writeExportToR2(env: Env): Promise<string[]> {
  const stamp: string = timestampKey(new Date());
  const writtenKeys: string[] = [];
  const posts = await env.DB.prepare("SELECT slug FROM posts ORDER BY slug").all<{ slug: string }>();

  for (const row of posts.results) {
    const markdown: string = await exportPostMarkdown(env, row.slug);
    const key: string = `exports/posts/${row.slug}/${stamp}.md`;
    await env.BUCKET.put(key, markdown, {
      httpMetadata: { contentType: "text/markdown; charset=utf-8" },
      customMetadata: { exported_at: stamp, slug: row.slug },
    });
    writtenKeys.push(key);
  }

  const fullJson: string = await exportFullJson(env);
  const fullKey: string = `exports/full/${stamp}.json`;
  await env.BUCKET.put(fullKey, fullJson, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { exported_at: stamp, schema_version: "1.0" },
  });
  writtenKeys.push(fullKey);
  return writtenKeys;
}

/**
 * 把全量 JSON 写入 R2 的 D1 备份前缀，并写入 backups 索引。
 *
 * Workers D1 没有 dump API，因此这里用全量逻辑导出代替二进制快照；
 * 备份键约定：backups/d1/{yyyy-mm-dd}/data.json。
 *
 * @param env Worker 环境绑定。
 * @returns 备份索引对象，含 id、r2_key、kind、created_at 与 meta_json。
 */
export async function writeBackupToR2(env: Env): Promise<{
  id: string;
  r2_key: string;
  kind: string;
  created_at: string;
  meta_json: string;
}> {
  const now: Date = new Date();
  const date: string = now.toISOString().slice(0, 10);
  const key: string = `backups/d1/${date}/data.json`;
  const body: string = await exportFullJson(env);
  await env.BUCKET.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { backup_kind: "d1", created_at: now.toISOString() },
  });

  const id: string = newId("bak");
  const createdAt: string = now.toISOString();
  const meta: Record<string, unknown> = {
    source: "cron",
    date,
    bytes: new TextEncoder().encode(body).byteLength,
  };
  await env.DB.prepare(
    "INSERT INTO backups (id, r2_key, kind, created_at, meta_json) VALUES (?, ?, 'd1', ?, ?)",
  )
    .bind(id, key, createdAt, JSON.stringify(meta))
    .run();

  return { id, r2_key: key, kind: "d1", created_at: createdAt, meta_json: JSON.stringify(meta) };
}
