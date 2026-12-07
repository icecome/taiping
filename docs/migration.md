# cf-blog 迁移指南

> 首批迁移范围：bloath-cms Markdown 文章与媒体 URL 替换、可选 cf-server
> 历史留言/访问统计。不迁移推送、来信、音乐源与插件数据（见执行计划排除项）。

## 1. 迁移步骤

1. **准备资源**：运行 `npx tsx scripts/provision.ts` 打印命令清单，创建 D1/KV/R2/Queue，
   把真实 ID 填入 `wrangler.toml`，执行 `wrangler d1 execute cf-blog --remote --file=src/db/schema.sql`。
2. **导入 Markdown**：把旧文章放到本地目录（保留 front matter），运行：
   ```bash
   npx tsx scripts/import-markdown.ts --dir ./old-posts --out ./posts-import.json
   ```
   生成 posts / contents / versions 三表记录。
3. **导入 bloath 文章（含图片替换）**：
   ```bash
   npx tsx scripts/import-bloath.ts --dir ./bloath-posts --out ./bloath-import.json
   ```
   生成 posts / contents / versions / redirects / media_assets / media_locations。
4. **导入可选历史数据**（文件不存在时生成空数组）：
   ```bash
   npx tsx scripts/import-cf-server.ts --comments ./comments.json --visits ./visits.json --out ./cf-server-import.json
   ```
5. **写入 D1**：按 JSON 中的数组顺序，用 `wrangler d1 execute --file` 或管理端批量接口导入。
   注意导入前备份目标库。
6. **媒体镜像**：上传旧图片到主 provider（或用旧 URL 作为 `public_url` 落 media_locations），
   触发 mirror-media 任务补齐 R2/S3 落点。
7. **发布后验证**：按第 5 节清单逐项检查。

## 2. 媒体 URL 替换规则

`scripts/import-bloath.ts` 对以下绝对 URL 做替换：

- `raw.githubusercontent.com/...`
- `github.com/.../raw/...` 或 `/blob/...`
- `images.githubusercontent.com/...`
- `i.imgur.com` / `imgur.com`
- `cdn.jsdelivr.net` / `unpkg.com`
- 含 `picogo.` 或 `图床` 的自定义图床 URL

替换算法：
1. `assetId = sha256(originalUrl).slice(0, 16)`。
2. 正文中 `![alt](原URL)` → `![alt](/m/{assetId})`；HTML `<img src="原URL">` → `src="/m/{assetId}"`。
3. 每个唯一 URL 生成一条 `media_assets`（hash=assetId，mime 默认 image/png，size=0，
   health=unknown）与一条 `media_locations`（provider=r2，role=mirror，public_url=原 URL）。
4. 每个唯一 URL 生成一条 `redirects`：`old_path=原URL`，`new_path=/m/{assetId}`，status=301。

说明：旧 URL 作为 `public_url` 保留，便于 stable-url 在镜像尚未完成时回源；
上线前应对这些资产执行一次镜像任务，让 `public_url` 指向健康 provider。

## 3. redirects 使用

- `redirects` 表结构见 `src/db/schema.sql`：`old_path` 主键，`new_path`，`status`，`created_at`。
- Worker fetch 阶段可在公开路由之前查表：命中 `old_path` 时返回 `Response.redirect(new_path, status)`。
- 当前 G5 只负责生成 redirects 数据；路由层 redirect 查找由管理端/入口按需要接入，
  不在本阶段改变现有 fetch 流程。
- 旧文章内部相对路径（如 `/ posts/old-slug`）若要保留，可在导入 JSON 中手工补 redirects。

## 4. 历史数据范围

| 来源 | 迁移内容 | 目标表 | 脚本 |
|---|---|---|---|
| bloath-cms | Markdown + front matter | posts / post_content / post_versions | import-markdown / import-bloath |
| bloath-cms | 图片 URL | redirects / media_assets / media_locations | import-bloath |
| cf-server | 留言 | comments | import-cf-server |
| cf-server | 访问明细 | visits（再由 Cron 汇总到 visit_daily） | import-cf-server |
| 不迁移 | 推送/来信/音乐/插件 | — | 无 |

导入的时间字段统一归一化为 ISO 8601 UTC；`status` 默认 approved（留言）与
published（已有 date 的文章）。post_id 由文件序号生成，导入前应确认无冲突。

## 5. 验证清单

- [ ] `wrangler d1 execute cf-blog --remote --command="SELECT COUNT(*) FROM posts"` 与源文件数一致。
- [ ] 首页、详情页、标签、归档均返回 200，草稿不出现。
- [ ] `/rss` 与 `/sitemap.xml` 含迁移后的 slug，无旧域名。
- [ ] 正文中的图片请求命中 `/m/:assetId`，返回 302 到健康 provider。
- [ ] `redirects` 抽样：旧图片 URL 能被记录到新路径映射。
- [ ] `comments` / `visits` 记录数与源 JSON 一致（若提供）。
- [ ] Cron 手动触发一次后 `backups` 表出现 d1 索引，R2 有 `backups/d1/` 对象。
- [ ] `exports/full/*.json` 能下载且包含 posts/content/versions/settings。
- [ ] 整仓无真实凭据或资源 ID，占位符仍为 `__CHANGE_ME__` / `REPLACE_WITH_*`。
