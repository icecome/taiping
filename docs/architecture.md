# cf-blog 总体架构

> 技术栈：Cloudflare Workers + D1 + KV + R2 + Queues + Cron。D1 是内容真源，
> KV 只做运行时缓存，R2 存导出/备份/媒体镜像，Queue 承接发布后异步任务，
> Cron 驱动运维作业。全流程不触发 GitHub Actions。

## 1. 部署拓扑

```mermaid
graph LR
    subgraph Client["浏览器 / 管理端"]
        U[访客] --> W
        A[管理员] --> W
    end

    subgraph Cloudflare["Cloudflare 边缘"]
        W["Worker 入口<br/>src/index.ts<br/>fetch / queue / scheduled"]
        D1[("D1<br/>内容真源<br/>posts/settings/...")]
        KV[("KV<br/>settings / health / media:url / feed")]
        R2[("R2<br/>exports / backups / media")]
        Q["Queue<br/>cf-blog-publish"]
        CRON["Cron Triggers<br/>0 3 * * *"]
    end

    subgraph External["外部媒体后端"]
        GH[GitHub 图床]
        S3[S3 兼容存储]
    end

    W -->|SQL| D1
    W -->|get/put/delete/list| KV
    W -->|put/get| R2
    W -->|send| Q
    Q -->|consume| W
    CRON -->|scheduled| W
    W -->|读取/镜像| GH
    W -->|读取/镜像| S3
```

## 2. 模块边界

| 层 | 目录/文件 | 职责 | 不负责 |
|---|---|---|---|
| 入口 | `src/index.ts` | 管理端静态资源 → `/health` → admin → comments → analytics → media → public → redirects → 404；queue 与 scheduled 导出 | 业务逻辑 |
| 响应 | `src/lib/response.ts` | `{code,data,message}` 统一格式 | 路由决策 |
| 领域服务 | `src/services/posts.ts`、`versions.ts`、`settings.ts`、`publish.ts`、`redirects.ts` | 文章/版本/设置/发布/旧路径重定向，D1 真源 | HTTP 细节 |
| 导出/搜索/缓存/队列 | `src/services/export.ts`、`search.ts`、`cache.ts`、`queue.ts` | G5 运维能力 | 页面渲染 |
| 渲染 | `src/render/*`（均为 `.ts`，纯字符串渲染，无 JSX） | Markdown→HTML、RSS、Sitemap、列表/详情/搜索页 | 数据访问 |
| 公开路由 | `src/routes/public/index.ts` | SSR、feed/sitemap、站内搜索、预览签名校验，只查 published | 管理鉴权 |
| 媒体适配 | `src/media/*` | GitHub/R2/S3 适配器、稳定 URL、镜像、健康检查 | 内容编辑 |
| 管理路由 | `src/routes/admin/index.ts` | 登录/退出/会话、文章、编辑器、设置、留言、统计、导出与备份；`/api/admin/media/*` 由 `src/routes/media.ts` 自行鉴权 | 公开呈现 |
| 内置模块 | `src/modules/{comments,analytics,console}/` | 留言与统计领域服务、前台嵌入（留言区与统计 beacon） | 路由分派 |
| 横切工具 | `src/lib/*` | 鉴权、响应、错误、加密编码、ID、KV 计数、frontmatter、slug | 业务规则 |
| 管理端 | `admin/` | Vite + React 单页应用，产物输出到 `dist/admin`，经 assets 绑定托管 | 服务端逻辑 |
| 公开辅助路由 | `src/routes/comments.ts`、`analytics.ts` | 访客留言、统计采集（含限流） | 管理操作 |
| 脚本 | `scripts/*` | provisioning、导入、导出说明、备份说明 | Worker 运行时 |

边界约束：
- 路由层只调用服务层；`src/routes/media.ts` 的上传与列表直接读写 D1，是已知例外，后续应迁到 repository。
- 鉴权：`/api/admin/*` 由 admin 路由统一校验，`/api/admin/media/*` 例外并在 media 路由内自行校验。
- 服务层不构造 `Response`，异常用 `AppError` / `Error` 向上抛。
- 媒体正文只写 `/m/:assetId`，渲染时由稳定 URL 服务解析，不写死图床绝对 URL。

## 3. 数据流

### 3.1 发布流

```mermaid
sequenceDiagram
    participant A as 管理员
    participant W as Worker
    participant D as D1
    participant Q as Queue
    participant K as KV

    A->>W: POST /api/admin/editor/publish（action=publish）
    W->>D: UPDATE posts.status/published_at
    W->>Q: send publish jobs (render_cache, export_markdown, refresh_feeds)
    Q->>W: consume → handlePublishJob
    W->>D: render_cache 写回 rendered_html
    W->>R2: export_markdown 写 exports/posts/...
    W->>K: refresh_feeds 清 feed:* 缓存
```

### 3.2 媒体流

```mermaid
sequenceDiagram
    participant A as 管理员
    participant W as Worker
    participant G as GitHub 主
    participant D as D1
    participant Q as Queue

    A->>W: POST /api/admin/media/upload
    W->>G: adapter.put(assetId)
    W->>D: media_assets + media_locations(primary)
    W->>Q: mirror-media 任务
    Q->>W: mirrorAsset → 复制到 R2/S3
    W->>D: media_locations(mirror)
```

### 3.3 读流（访客）

访客 GET → Worker fetch → 公开路由查 D1（published）→ SSR 渲染 →
正文中的 `/m/:assetId` 由稳定 URL 服务查 KV health 后 302 到健康 provider。

## 4. 与排除模块的关系

执行计划明确排除：`vectrel` 推送、尺素长信、独立 pages 控制台、多博客统计、
插件系统。架构中的对应处理：

- 不实现 `src/modules/notify/`，发布通知由 Workers Logs 与管理端状态承担。
- 不引入 Vectorize / Workers AI，搜索用 `src/services/search.ts` 的 D1 LIKE。
- 不实现消息推送入口；Queue 仅用于内部异步任务，不对外暴露。
- 管理端为单用户自用，鉴权用 Cloudflare Access + 内置 HMAC Cookie，无第三方 OAuth。

## 5. 缓存键总表

| 前缀 | 写入方 | TTL | 失效方 |
|---|---|---|---|
| `settings:all` | settings 服务 | 300s | setSetting / rebuildCaches |
| `media:health:{provider}` | health 服务 / mirror | 300s | rebuildCaches + checkAllProviders |
| `media:url:{assetId}` | stable-url 服务 | 60s | rebuildCaches |
| `feed:rss`、`feed:sitemap` | 公开路由（G5 改造后） | 300s | refresh_feeds job / rebuildCaches |

## 6. R2 键约定

| 前缀 | 内容 | 写入方 |
|---|---|---|
| `exports/posts/{slug}/{timestamp}.md` | 单篇带 frontmatter 的 Markdown | export.writeExportToR2 |
| `exports/full/{timestamp}.json` | 全量 posts/content/versions/settings | export.writeExportToR2 |
| `backups/d1/{yyyy-mm-dd}/data.json` | D1 逻辑备份（同日覆盖） | export.writeBackupToR2 |
| `{assetId}`（媒体桶路径） | 镜像后的媒体字节 | media adapters |
