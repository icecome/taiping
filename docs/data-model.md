# cf-blog 数据模型

> D1 是内容真源；KV 只缓存 settings 与运行时健康状态；R2 存放导出与媒体镜像。
> 所有时间字段以 ISO 8601 UTC 字符串存储（`2026-12-07T00:11:02Z`），展示时转换为 Asia/Shanghai。
> 结构化数据（frontmatter、任务参数、备份元数据）一律以 JSON 字符串存储。

## 1. 表清单与字段

### 1.1 `posts` 文章主表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | TEXT | PRIMARY KEY | 稳定唯一标识，形如 `post_<uuid>` |
| `slug` | TEXT | NOT NULL, UNIQUE | URL 友好标识；重复时追加 `-2`、`-3` |
| `status` | TEXT | CHECK(draft/published/archived) | 生命周期状态，默认 `draft` |
| `title` | TEXT | NOT NULL, 默认 `''` | 标题 |
| `summary` | TEXT | NOT NULL, 默认 `''` | 摘要 |
| `published_at` | TEXT | 可空 | 首次发布时写入；退回草稿时清空 |
| `created_at` | TEXT | NOT NULL | 创建时间 |
| `updated_at` | TEXT | NOT NULL | 最后更新时间 |
| `current_version_id` | TEXT | 可空 | 当前生效版本 ID |

### 1.2 `post_content` 当前正文（一对一）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `post_id` | TEXT | PRIMARY KEY, FK→posts.id | 所属文章 |
| `content_md` | TEXT | NOT NULL | Markdown 原文，内容真源 |
| `frontmatter_json` | TEXT | NOT NULL, 默认 `'{}'` | frontmatter 解析结果 |
| `rendered_html` | TEXT | NOT NULL | 预渲染 HTML 缓存 |
| `updated_at` | TEXT | NOT NULL | 最后更新时间 |

### 1.3 `post_versions` 版本快照

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | TEXT | PRIMARY KEY | 版本 ID，形如 `ver_<uuid>` |
| `post_id` | TEXT | FK→posts.id | 所属文章 |
| `content_md` | TEXT | NOT NULL | 该版本 Markdown 原文 |
| `frontmatter_json` | TEXT | NOT NULL | 该版本 frontmatter |
| `change_note` | TEXT | NOT NULL | 变更说明；回退时标注来源版本 |
| `created_at` | TEXT | NOT NULL | 创建时间 |

### 1.4 其余表（G1 已建，G3–G5 使用）

- `settings(key, value_json, updated_at)`：配置真源，KV 以 `settings:all` 缓存 300 秒。
- `media_assets(id, hash, mime, size, width, height, alt, caption, created_at)`：稳定媒体资产，按 hash 去重。
- `media_locations(id, asset_id, provider, provider_key, public_url, role, health, last_checked_at)`：资产在各后端的落点。
- `post_media(post_id, asset_id, position, caption)`：文章与媒体关系。
- `publish_jobs(id, post_id, kind, status, payload_json, attempts, created_at, updated_at)`：发布异步任务。
- `backups(id, r2_key, kind, created_at, meta_json)`：备份索引。
- `redirects(old_path, new_path, status, created_at)`：迁移重定向。
- `comments(id, post_id, parent_id, author_name, author_email, content, status, created_at)`：留言（G4）。
- `visits(id, path, country, referer, device, visited_at)` / `visit_daily(day, path, country, device, count)`：访问统计（G4）。

## 2. 表关系

```mermaid
erDiagram
    POSTS ||--|| POST_CONTENT : "1:1 当前正文"
    POSTS ||--o{ POST_VERSIONS : "1:N 历史版本"
    POSTS ||--o{ POST_MEDIA : "1:N 媒体引用"
    MEDIA_ASSETS ||--o{ MEDIA_LOCATIONS : "1:N 后端落点"
    MEDIA_ASSETS ||--o{ POST_MEDIA : "1:N 被引用"
    POSTS ||--o{ PUBLISH_JOBS : "1:N 发布任务"
    POSTS ||--o{ COMMENTS : "1:N 留言"
    POSTS ||--o{ VISITS : "1:N 访问明细"

    POSTS {
        text id PK
        text slug UK
        text status
        text published_at
        text current_version_id FK
    }
    POST_CONTENT {
        text post_id PK, FK
        text content_md
        text frontmatter_json
        text rendered_html
    }
    POST_VERSIONS {
        text id PK
        text post_id FK
        text content_md
        text change_note
        text created_at
    }
```

## 3. 状态流转

```mermaid
stateDiagram-v2
    [*] --> draft : createDraft
    draft --> published : setStatus(published) 写入 published_at
    draft --> archived : setStatus(archived)
    published --> draft : setStatus(draft) 清空 published_at
    published --> archived : setStatus(archived)
    archived --> draft : setStatus(draft)
    archived --> published : setStatus(published) 保留原 published_at
    draft --> draft : updatePost 生成版本快照
    published --> published : updatePost 生成版本快照
    state published {
        [*] --> 公开可见 : SSR / RSS / sitemap
    }
    state draft {
        [*] --> 仅管理端可见
    }
    state archived {
        [*] --> 不进入公开入口
    }
```

## 4. 版本链约定

1. `createDraft` 写入首版快照，`change_note = "Initial draft"`。
2. 每次 `updatePost` 写一条新快照并推进 `current_version_id`。
3. `restoreVersion` 把历史内容写回 `post_content`，并新增一条 `change_note` 标注「回退自版本 <id>」的快照，历史记录不删除。
4. 公开路由只查 `status = published`；草稿与归档文章不出现在首页、详情、标签、归档、RSS 与 sitemap。
