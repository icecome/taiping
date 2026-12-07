-- 0002：为 media_assets 增加归属文章列。
-- 使用方式：wrangler d1 migrations apply cf-blog
-- 背景：上传会把 mirror-media 任务投递到 Queue，消息体需要合法的 post_id；
-- 原先借用 assetId 填 post_id，语义与 publish_jobs.post_id 的外键契约冲突。

ALTER TABLE media_assets ADD COLUMN post_id TEXT REFERENCES posts(id) ON DELETE SET NULL;
