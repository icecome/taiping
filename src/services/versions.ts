/**
 * 文章版本服务：列出、读取与回退版本快照。
 *
 * 回退不会删除历史记录，而是把选中版本的内容写回当前正文，并新增一条
 * change_note 标注来源版本的新快照，保证版本链完整可审计。
 */

import { AppError } from "../lib/errors";
import { newId } from "../lib/id";
import { parseFrontmatter } from "../lib/frontmatter";
import { renderMarkdown } from "../render/markdown";
import { postFromRow } from "./posts";
import type { PostRow } from "./posts";
import type { Env, Post, PostVersion } from "../types";

/** D1 post_versions 行结构。 */
interface PostVersionRow {
  id: string;
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  change_note: string;
  created_at: string;
}

/**
 * 将 D1 post_versions 行转换为领域对象。
 *
 * @param row D1 行。
 * @returns PostVersion 对象。
 */
function versionFromRow(row: PostVersionRow): PostVersion {
  return {
    id: row.id,
    post_id: row.post_id,
    content_md: row.content_md,
    frontmatter_json: row.frontmatter_json,
    change_note: row.change_note,
    created_at: row.created_at,
  };
}

/** 文章版本服务对象，所有方法均为静态方法。 */
export class VersionService {
  /**
   * 列出指定文章的全部版本，按创建时间倒序。
   *
   * @param env Worker 环境绑定。
   * @param postId 文章 ID。
   * @returns 版本数组。
   */
  static async listVersions(env: Env, postId: string): Promise<PostVersion[]> {
    const result = await env.DB.prepare(
      "SELECT id, post_id, content_md, frontmatter_json, change_note, created_at FROM post_versions WHERE post_id = ? " +
        "ORDER BY created_at DESC, rowid DESC",
    )
      .bind(postId)
      .all<PostVersionRow>();
    return result.results.map(versionFromRow);
  }

  /**
   * 按 ID 读取单个版本。
   *
   * @param env Worker 环境绑定。
   * @param id 版本 ID。
   * @returns 版本对象；不存在时返回 null。
   */
  static async getVersion(env: Env, id: string): Promise<PostVersion | null> {
    const result = await env.DB.prepare(
      "SELECT id, post_id, content_md, frontmatter_json, change_note, created_at FROM post_versions WHERE id = ?",
    )
      .bind(id)
      .all<PostVersionRow>();
    if (result.results.length === 0) {
      return null;
    }
    return versionFromRow(result.results[0]);
  }

  /**
   * 将历史版本写回当前正文，并生成标注回退来源的新版本记录。
   *
   * @param env Worker 环境绑定。
   * @param versionId 要恢复的版本 ID。
   * @param expectedPostId 路径中声明的文章 ID；提供时必须与版本所属文章一致。
   * @returns 回退后的文章主记录。
   */
  static async restoreVersion(env: Env, versionId: string, expectedPostId?: string): Promise<Post> {
    const version: PostVersion | null = await VersionService.getVersion(env, versionId);
    if (version === null) {
      throw new AppError("Version not found", 404, "VERSION_NOT_FOUND");
    }
    // 跨文章回退是越权原语：路径里的文章 ID 与版本所属文章必须一致。
    if (expectedPostId !== undefined && expectedPostId !== version.post_id) {
      throw new AppError("Version does not belong to this article", 400, "VERSION_POST_MISMATCH");
    }

    const postResult = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
      .bind(version.post_id)
      .all<PostRow>();
    if (postResult.results.length === 0) {
      throw new AppError("Article not found", 404, "POST_NOT_FOUND");
    }

    const now: string = new Date().toISOString();
    const renderedHtml: string = renderMarkdown(parseFrontmatter(version.content_md).content);
    const changeNote: string = version.change_note.length > 0
      ? `回退自版本 ${versionId}（原变更说明：${version.change_note}）`
      : `回退自版本 ${versionId}`;
    const newVersionId: string = newId("ver");
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE post_content SET content_md = ?, frontmatter_json = ?, rendered_html = ?, updated_at = ? WHERE post_id = ?",
      ).bind(version.content_md, version.frontmatter_json, renderedHtml, now, version.post_id),
      env.DB.prepare(
        "INSERT INTO post_versions (id, post_id, content_md, frontmatter_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(newVersionId, version.post_id, version.content_md, version.frontmatter_json, changeNote, now),
      env.DB.prepare("UPDATE posts SET current_version_id = ?, updated_at = ? WHERE id = ?")
        .bind(newVersionId, now, version.post_id),
    ]);

    const updated = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
      .bind(version.post_id)
      .all<PostRow>();
    return postFromRow(updated.results[0]);
  }
}
