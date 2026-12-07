/**
 * 发布队列消费者与 Cron 定时任务。
 *
 * handlePublishJob 按 job.kind 分派：render_cache / export_markdown /
 * refresh_feeds / mirror_media。任何未捕获异常都会向上抛出，由 Queue 的重试
 * 机制重新投递；幂等任务（render/export/refresh）重复执行结果一致。
 *
 * cronJobs 由 scheduled handler 调用，依次完成媒体健康检查、缓存重建、
 * Markdown 导出、D1 逻辑备份与访问汇总。各步骤独立 try/catch，避免单步
 * 失败阻断其余步骤。健康检查在前、重建在后，保证 media:health:* 写入后
 * 不会被同一轮重建删除（原先依赖注释约定顺序，现在由代码顺序保证）。
 */

import { checkAllProviders } from "../media/health";
import { mirrorAsset } from "../media/mirror";
import { parseFrontmatter } from "../lib/frontmatter";
import { renderMarkdown } from "../render/markdown";
import type { Env, PublishJob } from "../types";
import { rebuildCaches } from "./cache";
import { writeBackupToR2, writeExportToR2 } from "./export";

/** feed 缓存键名称列表，发布后需要统一失效。 */
const FEED_CACHE_NAMES: readonly string[] = ["rss", "sitemap"] as const;

/**
 * 规范化任务类型：仅统一大小写与空白。
 *
 * 不再把连字符映射成下划线——历史上只出现过 `mirror-media` 一种写法，
 * 别名表留在代码里会让「新增 kind 忘记登记」变成静默丢弃。
 *
 * @param kind 原始 kind 字符串。
 * @returns 规范化后的 kind。
 */
function normalizeKind(kind: string): string {
  return kind.trim().toLowerCase();
}

/**
 * 处理 render_cache 任务：重新渲染正文并写回 rendered_html。
 *
 * @param env Worker 环境绑定。
 * @param job 发布任务。
 */
async function handleRenderCache(env: Env, job: PublishJob): Promise<void> {
  const result = await env.DB.prepare("SELECT content_md FROM post_content WHERE post_id = ?")
    .bind(job.post_id)
    .first<{ content_md: string }>();
  if (result === null) {
    throw new Error(`render_cache: post content not found: ${job.post_id}`);
  }
  const html: string = renderMarkdown(parseFrontmatter(result.content_md).content);
  await env.DB.prepare("UPDATE post_content SET rendered_html = ?, updated_at = ? WHERE post_id = ?")
    .bind(html, new Date().toISOString(), job.post_id)
    .run();
}

/**
 * 处理 refresh_feeds 任务：清理 feed 缓存键（由公开路由按需回填）。
 *
 * @param env Worker 环境绑定。
 */
async function handleRefreshFeeds(env: Env): Promise<void> {
  for (const name of FEED_CACHE_NAMES) {
    await env.KV.delete(`feed:${name}`);
  }
}

/**
 * 处理 mirror_media 任务：从 payload_json 中取 assetId 并镜像。
 *
 * @param env Worker 环境绑定。
 * @param job 发布任务。
 */
async function handleMirrorMedia(env: Env, job: PublishJob): Promise<void> {
  // 资产 ID 只从 payload.assetId 取：post_id 是文章外键，不再借用为资产标识。
  let assetId: string = "";
  try {
    const payload: unknown = JSON.parse(job.payload_json);
    if (typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
      const candidate: unknown = (payload as Record<string, unknown>).assetId;
      if (typeof candidate === "string") {
        assetId = candidate;
      }
    }
  } catch (error) {
    throw new Error(`mirror_media: invalid payload for job ${job.id}: ${String(error)}`);
  }
  if (assetId.length === 0) {
    throw new Error(`mirror_media: missing assetId in job ${job.id}`);
  }
  await mirrorAsset(env, assetId, undefined, job.attempts);
}

/**
 * 处理单条发布任务。
 *
 * @param env Worker 环境绑定。
 * @param job 发布任务。
 */
export async function handlePublishJob(env: Env, job: PublishJob): Promise<void> {
  const kind: string = normalizeKind(job.kind);
  switch (kind) {
    case "render_cache":
    case "publish":
      await handleRenderCache(env, job);
      return;
    case "export_markdown":
      await writeExportToR2(env);
      return;
    case "refresh_feeds":
      await handleRefreshFeeds(env);
      return;
    case "mirror_media":
      await handleMirrorMedia(env, job);
      return;
    default:
      // 未知 kind 必须抛错让队列重试/进入 DLQ，不能 console.warn 后正常返回——
      // 那样消息会被当作处理成功直接丢弃。
      throw new Error(`Unknown publish job kind: ${job.kind}`);
  }
}

/**
 * Cron 汇总：把 visits 明细按日期/路径/国家/设备聚合到 visit_daily。
 *
 * 使用 INSERT ... ON CONFLICT DO UPDATE 写入绝对计数值，重复执行幂等。
 * 只扫描最近两天，避免全表扫描；历史汇总保留在 visit_daily 中。
 *
 * @param env Worker 环境绑定。
 * @returns 本次写入或更新的行数。
 */
async function summarizeVisits(env: Env): Promise<number> {
  const result = await env.DB.prepare(
    "INSERT INTO visit_daily (day, path, country, device, count) " +
      "SELECT substr(visited_at, 1, 10) AS day, path, country, device, COUNT(*) AS count " +
      "FROM visits WHERE substr(visited_at, 1, 10) >= date('now', '-2 days') " +
      "GROUP BY day, path, country, device " +
      "ON CONFLICT(day, path, country, device) DO UPDATE SET count = excluded.count",
  ).run();
  return result.meta?.changes ?? 0;
}

/**
 * Cron 作业集合：媒体健康检查 → 缓存重建 → 导出 → 备份 → 统计汇总。
 *
 * 顺序固定为「先写健康值、后清缓存」，media:health:* 不会在写完后被删；
 * feed 缓存不参与重建，由 refresh_feeds 任务按需失效。
 *
 * @param env Worker 环境绑定。
 * @returns 各步骤的执行摘要。
 */
export async function cronJobs(env: Env): Promise<{
  cacheKeysDeleted: number;
  providerHealth: Record<string, boolean>;
  exportedKeys: string[];
  backupKey: string;
  visitRows: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let cacheKeysDeleted: number = 0;
  let providerHealth: Record<string, boolean> = {};
  let exportedKeys: string[] = [];
  let backupKey: string = "";
  let visitRows: number = 0;

  try {
    providerHealth = await checkAllProviders(env);
  } catch (error) {
    errors.push(`checkAllProviders: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    cacheKeysDeleted = await rebuildCaches(env);
  } catch (error) {
    errors.push(`rebuildCaches: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    exportedKeys = await writeExportToR2(env);
  } catch (error) {
    errors.push(`writeExportToR2: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const backup = await writeBackupToR2(env);
    backupKey = backup.r2_key;
  } catch (error) {
    errors.push(`writeBackupToR2: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    visitRows = await summarizeVisits(env);
  } catch (error) {
    errors.push(`summarizeVisits: ${error instanceof Error ? error.message : String(error)}`);
  }

  for (const message of errors) {
    console.error(`[cronJobs] ${message}`);
  }
  return { cacheKeysDeleted, providerHealth, exportedKeys, backupKey, visitRows, errors };
}
