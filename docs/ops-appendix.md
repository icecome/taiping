# cf-blog 运维补充（G5）

> 本文件是 G4 主运维文档 `docs/operations.md` 的补充，覆盖 Cron、Queue、
> 备份/恢复、健康检查与缓存运维。G5 不覆盖 `docs/operations.md`。

## 1. Cron 作业

`wrangler.toml` 配置 `[triggers] crons = ["0 3 * * *"]`（每日 03:00 UTC，
即北京时间 11:00）。入口 `src/index.ts` 导出 `scheduled` 与 default worker 的
`scheduled` 方法，均调用 `src/services/queue.ts` 的 `cronJobs(env)`。

执行顺序与容错（每步独立 try/catch，错误汇总到 `summary.errors` 并写 console.error）：

1. `rebuildCaches` —— 分页 list KV 全部键，删除 `settings:` / `media:health:` /
   `media:url:` / `feed:` 前缀键；重新回填 `settings:all`（TTL 300s）。
2. `checkAllProviders` —— 探测 github/r2/s3，写 `media_locations.health` 与
   `media:health:{provider}`（TTL 300s），为稳定 URL 提供健康依据。
3. `writeExportToR2` —— 逐篇写 `exports/posts/{slug}/{timestamp}.md` 与
   `exports/full/{timestamp}.json`。
4. `writeBackupToR2` —— 写 `backups/d1/{yyyy-mm-dd}/data.json`（同日覆盖），
   并在 `backups` 表写索引。Workers D1 无 dump API，属逻辑备份。
5. `summarizeVisits` —— 把最近两天 `visits` 聚合进 `visit_daily`，用
   `ON CONFLICT DO UPDATE SET count=excluded.count` 保证幂等。

本地手动触发（wrangler 会读取 triggers）：

```bash
wrangler dev --test-scheduled
curl "http://localhost:8787/__scheduled?cron=0%203%20*%20*%20*"
```

## 2. Queue 消费者

`[[queues.producers]] binding=PUBLISH_QUEUE, queue=cf-blog-publish`；
`[[queues.consumers]]` 指向当前 Worker。入口 `queue(batch, env, ctx)` 逐条调用
`handlePublishJob(env, job)`；单条抛错会让批次重试，Queue 按 wrangler 配置重试。

| kind（兼容写法） | 处理函数 | 行为 | 幂等性 |
|---|---|---|---|
| `render_cache` / `publish` | `handleRenderCache` | 读 `post_content.content_md`，渲染后写回 `rendered_html` | 是 |
| `export_markdown` / `export` | `writeExportToR2` | 写 R2 导出（按 slug 与时间戳） | 是（新键） |
| `refresh_feeds` / `refresh_feed` | `handleRefreshFeeds` | 删除 `feed:rss`、`feed:sitemap` | 是 |
| `mirror_media` | `mirrorAsset` | 从 payload.assetId 镜像到 fallback provider | 部分（位置 upsert） |

payload 约定：镜像任务用 `{ "assetId": "<id>" }`；缺失时退化为使用 `job.post_id`。
未知 kind 只打 `console.warn`，不抛错，避免毒消息无限重试。

发布流程建议由 G4 的发布接口投递 `render_cache` + `refresh_feeds`，
可选再投 `export_markdown`；`mirror_media` 由上传路由自动投递。

## 3. 缓存运维

- `settings:all`：D1 settings 真源，TTL 300s；`setSetting` 写后主动删旧键再回填。
- `media:health:{provider}`：健康检查写 "1"/"0"，TTL 300s；稳定 URL 读取判断。
- `media:url:{assetId}`：稳定 URL 解析结果，TTL 60s；provider 故障切换需等过期或重建。
- `feed:rss` / `feed:sitemap`：公开路由 G5 改造后以 300s TTL 缓存字符串；
  发布后由 `refresh_feeds` job 清理。

`rebuildCaches` 使用 `env.KV.list({ cursor, limit: 1000 })` 分页：`list_complete=false`
时携带 `cursor` 继续。KV 跨地域最终一致，清空后短时间可能读到旧值。

## 4. 备份与恢复

- 逻辑备份：Cron 每日写 `backups/d1/{date}/data.json`，内容来自 `exportFullJson`，
  包含 posts/content/versions/settings；`backups` 表记录 id/r2_key/kind/meta。
- 单篇 Markdown：`exports/posts/{slug}/{timestamp}.md`，frontmatter 与 D1 元数据对齐。
- 强一致快照：用 `wrangler d1 export cf-blog --remote --output=./d1.sql`；
  恢复用 `wrangler d1 execute cf-blog --remote --file=./d1.sql`。
- 取回对象：`wrangler r2 object get cf-blog/backups/d1/<date>/data.json --file=./backup.json`。
- 恢复演练：先在 `wrangler d1 execute cf-blog --local` 验证 SQL，再对远端操作；
  恢复后运行 `wrangler d1 execute ... --command="PRAGMA integrity_check"`。

脚本：`npx tsx scripts/backup.ts` 与 `npx tsx scripts/export.ts` 打印上述命令与约定。

## 5. 健康检查

- `checkAllProviders` 探测 github（HEAD 公开 URL，404 视为可达）、r2/s3（exists 调用不抛异常即可达）。
- 结果同时写 D1 `media_locations` 与 KV；D1 写入失败仍保留 KV 结果。
- 稳定 URL `resolveStableUrl` 按 default provider → fallback 顺序找健康 location；
  全部异常返回 null，路由层回 503 占位图。
- 管理端可读取 `GET /api/admin/media/list` 查看各落点 health 与 last_checked_at。

## 6. 故障排查速查

| 现象 | 排查点 |
|---|---|
| 发布后 RSS 未更新 | `feed:*` 是否被 `refresh_feeds` 清理；KV 是否最终一致 |
| `/m/:id` 返回 503 | `media:url:{id}` 是否过期；`media:health:{provider}` 是否为 "1" |
| 导出缺文章 | `writeExportToR2` 遍历 `posts.slug`，确认文章未在 draft/archived 之外被过滤 |
| 备份未生成 | Cron 是否启用；`backups` 表是否有新索引；R2 键是否当日覆盖 |
| 搜索无结果 | `searchPosts` 只查 published，LIKE 转义是否正确 |
| 队列无限重试 | 查看 Workers Logs 中 `[cronJobs]`/未知 kind 警告；确认任务是否幂等 |
