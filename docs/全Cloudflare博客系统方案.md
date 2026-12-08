# 全 Cloudflare 博客系统方案（修订版）

> 本版修正两个关键前提：
> 1. 你当前的图床主要是 **GitHub 仓库**，不是 R2；新系统应支持 **GitHub 仓库 / R2 / S3 等多图床互为备用**，且 GitHub 仍是主要后端。
> 2. `cf-server` 不是新博客平台的运行时配套服务，而是未来可能废弃的旧项目；应把其能力**移植**到新博客项目，而不是通过 Service Binding 长期接入。
>
> 目标：设计一个全新独立项目，使博客主体、文章/草稿/元数据/版本、发布流程与日常运维尽量收敛到 Cloudflare；区别于 `bloath-cms` 的 GitHub 内容真源 + GitHub Actions + GitHub Pages 模式。
>
> 信息标记：
> - 【原文事实】来自你提供的分析文档。
> - 【仓库核查事实】来自实际查看的 GitHub 仓库 README / 配置 / 源码。
> - 【本地事实】来自实际查看的 `bloath-cms` / `cf-server` 文档。
> - 【推导建议】基于事实与需求推导。
> - 【待判断】需结合本地配置、源码细节或你的最终决策确定。

---

## 0. 核查范围与结论

### 0.1 已实际核查的来源

【仓库核查事实】

| 项目 | 核查方式 | 重点来源 |
|---|---|---|
| EmDash | raw README + package.json | [emdash-cms/emdash](https://github.com/emdash-cms/emdash) |
| Monolith | clone 后读 README、wrangler.toml、package.json、storage factory/interfaces | [one-ea/Monolith](https://github.com/one-ea/Monolith) |
| Rin | clone 后读 README_zh_CN.md、package.json | [openRin/Rin](https://github.com/openRin/Rin) |
| SonicJS | raw README + package.json | [SonicJs-Org/sonicjs](https://github.com/SonicJs-Org/sonicjs) |
| Mailysend | clone 后读 README、package.json、apps/app/wrangler.jsonc、apps/track/wrangler.jsonc | [GagnDeep/mailysend](https://github.com/GagnDeep/mailysend) |
| CattoPic | clone 后读 README_CN.md、wrangler.jsonc、package.json、上传相关源码 | [Yuri-NagaSaki/CattoPic](https://github.com/Yuri-NagaSaki/CattoPic) |
| roim-picx | raw README | [roimdev/roim-picx](https://github.com/roimdev/roim-picx) |

【本地事实】

| 项目 | 核查来源 |
|---|---|
| `bloath-cms` | README、AGENTS.md |
| `cf-server` | README、docs/design/repo-architecture.md、docs/design/console-architecture.md、docs/reference/environment-variables.md |

### 0.2 修正后的核心结论

【推导建议】新项目应采用：

> **Worker SSR 博客主体 + D1 内容真源 + 多后端媒体适配层（GitHub 主、R2/S3 备） + Queues/Cron 异步任务 + 移植 cf-server 功能为内置模块。**

这里的“完全运行于 Cloudflare”需要精确定义：

| 层面 | 是否建议完全 Cloudflare 化 | 说明 |
|---|---|---|
| 博客页面与路由 | 是 | Worker SSR / Pages+Worker，但不再用 GitHub Pages |
| 文章、草稿、元数据、版本 | 是 | D1 为真源，Markdown 导出到 R2 |
| 发布流程 | 是 | D1 状态变更 + Queue 后处理，不依赖 GitHub Actions |
| 管理入口与运维 | 是 | Cloudflare Access / Workers Logs / Cron / Queues |
| 图片与附件 | 不建议一刀切 | 你明确要 GitHub 主图床 + 多后端备用；媒体是“Cloudflare 控制、外部可插拔存储” |

因此更准确的目标表述是：

> **控制面、内容面、发布面、运维面全部在 Cloudflare；媒体存储层采用多适配器，GitHub 作为主存储，R2/S3 作为镜像与备用。**

---

## 1. 参考项目：实际仓库核查后的取舍

### 1.1 EmDash

【仓库核查事实】

- EmDash 是 Astro 上的 full-stack TypeScript CMS，定位是 WordPress 的 serverless/type-safe 重写。
- 内容不是序列化 HTML，而是 **Portable Text 结构化 JSON**，可与展示层解耦。
- 支持 revisions、drafts、scheduled publishing、FTS5 全文搜索、视觉化 schema builder、媒体库、RBAC、Passkey/OAuth/magic link。
- 插件通过 Dynamic Worker Loaders 运行在 sandbox isolate 中，并带 capability manifest，例如 `content:read`、`email:send`。
- 抽象层可跑在 D1/R2/KV/Worker isolates，也可跑在 SQLite/Turso/PostgreSQL/S3/local filesystem。
- 仓库本身是 pnpm monorepo，README 明确说它是 Astro integration；应用通常通过 `npm create emdash` 或模板创建。

【原文事实】分析文档只概括为“基于 Astro 的 CMS，插件跑在 Worker isolate 沙箱里，D1/R2/Cron，MIT”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| 结构化内容模型、版本、草稿、定时发布、RBAC | 直接把 EmDash 当应用分叉 | 它是 Astro integration + 模板体系，与你确认的 Worker SSR 新项目形态不一致 |
| 插件能力清单 isolate sandbox | 初期引入插件系统 | 插件系统不是 MVP 核心，且会显著扩大维护面 |
| MCP / agent skills 思路 | 把 Portable Text 强加为正文格式 | 你现有内容是 Markdown/Hugo 体系，迁移成本更高；建议保留 Markdown 为真源表达 |

### 1.2 Monolith

【仓库核查事实】

- Monolith README 自称“边缘原生博客”，前端是 React SPA on Cloudflare Pages，后端是 Hono Workers。
- 支持 D1 / Turso / PostgreSQL 数据库适配器，R2 / S3 对象存储适配器。
- `server/src/storage/factory.ts` 明确实现 `createDatabase(env)` 与 `createObjectStorage(env)`；`interfaces.ts` 定义 `IDatabase` 与 `IObjectStorage`。
- D1 设置表承载大量站点行为配置，控制台改完即生效。
- 功能包括：TOC、阅读进度、搜索、Reaction、密码锁、代码注入、robots/sitemap/RSS/JSON-LD/OG、Analytics Engine、备份/导入、评论/友链/留言板、版本恢复。
- wrangler 中 D1 为 `DB`，R2 为 `BUCKET`，Analytics Engine 为 `AE`，Cron 每分钟。

【原文事实】分析文档称其“可插拔存储适配器 + 内置分析，D1/R2/AE/Cron，MIT”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| `IDatabase` / `IObjectStorage` 适配层 | 整体拿来当新博客 | 它是 Pages SPA + Worker API，不是你要的 Worker SSR；功能面很宽 |
| D1 settings 做控制台配置 | Turso/PostgreSQL/Hyperdrive 类外部 DB | 与 Cloudflare 闭环目标冲突 |
| 版本恢复、备份导入、评论/友链/留言板 | 直接复制所有业务表 | 可从 cf-server 移植评论/统计/推送，避免重复两套模型 |
| R2/S3 对象存储抽象 | 只支持 R2/S3 | 需要扩展 GitHub 仓库适配器 |

### 1.3 Rin

【仓库核查事实】

- README 显示 Rin 基于 Cloudflare Pages + Workers + D1 + R2/S3。
- 支持 GitHub OAuth，首个注册用户自动成为管理员；支持私有文章、本地草稿实时自动保存、跨设备同步。
- 图片上传至兼容 S3 的存储，例如 R2；支持自定义别名、友链状态检查、评论、Webhook、首图识别、标签解析。
- README 明确标注目前处于 **Low-Maintenance Mode**。
- 根脚本使用 Bun/Turbo/Wrangler，提供部署 CLI。

【原文事实】分析文档称其为“边缘原生博客，自带部署 CLI，绑定未声明，MIT”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| 草稿自动保存、私有文章、别名、首图识别、标签解析 | 作为主框架直接采用 | 项目低维护状态，且 Pages SPA 架构与 SSR 目标不同 |
| 部署 CLI 思路 | 完全照搬 Bun/Turbo 工具链 | 新项目应优先沿用你熟悉的 Node/npm 与 wrangler |
| Webhook 评论通知 | 继续依赖外部 cf-server | 应移植为内置 notify 模块 |

### 1.4 SonicJS

【仓库核查事实】

- README 明确说明该仓库是 **core package 开发仓库**，不是应用仓库；应用应使用 `create-sonicjs`。
- 定位：headless CMS born on the edge，Hono + TypeScript + D1 + R2 + KV + HTMX。
- 支持 schema-as-code、自动生成 REST API 与管理 UI、TinyMCE、内容版本历史、定时发布、draft→published、自动保存、XSS 防护。
- 提供 MCP server、GraphQL 插件、RAG 搜索、`create-sonicjs` CLI。
- 也能 Docker 自托管，说明它不是“只能跑 Cloudflare”。

【原文事实】分析文档称其“面向 Workers 的无头 CMS，带管理后台与内容 API，D1/R2/KV/Email，MIT”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| schema-as-code、内容 API、版本历史、定时发布、MCP | 直接分叉 core | 它是 CMS 内核包，应用要另行生成；引入后约束较强 |
| 管理后台和内容 API 分离 | 把博客前台也交给 CMS 包 | 你要自定义 Worker SSR 和媒体多后端，直接采用会受限 |

### 1.5 Mailysend

【仓库核查事实】

- README 显示它是一个完整 Resend 兼容邮件平台：事务邮件、营销广播、自动化、入站邮件、送达分析、MCP。
- 支持四种发送传输：Cloudflare Email Service、Amazon SES、Resend、通用 SMTP，并有确定性路由与自动故障转移。
- `apps/app/wrangler.jsonc` 中有 10 个 Queue producer、多个 consumer、DLQ、Durable Objects、Analytics Engine、`send_email` 绑定。
- 明确采用“一个 cron tick 领取每日任务”来规避免费账号 cron 数量限制。
- wrangler 不提交数据库/KV id，而由脚本 provision/ensure-resources 生成。

【原文事实】分析文档称其“Resend 兼容 API，事务邮件 + 广播 + 送达统计，8 类绑定，MIT”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| 队列 + DLQ + 重试模式 | 移植完整邮件平台 | 博客只需要发布通知、异常告警、订阅邮件可选 |
| 多传输抽象和故障转移 | 在 MVP 接多邮件后端 | 成本与运维复杂度高 |
| provision/ensure-resources 脚本 | 不提交绑定 id 的做法可借鉴 | 能降低跨环境配置漂移 |

### 1.6 CattoPic

【仓库核查事实】

- README CN 显示 1.0.0 起把管理界面和 API 放在同一个 Worker：Static Assets + Hono `/api/*`。
- 图片文件存 R2，由 `R2_PUBLIC_URL` 提供访问，使用对象存储 CDN 和 `/cdn-cgi/image`。
- wrangler 绑定包括 R2、D1、KV、DELETE_QUEUE、Images、ASSETS；`USE_QUEUE=true` 时删除走队列。
- 源码 `src/worker/handlers/upload.ts` 中 `IMAGES` binding 20MB 以内才走 Cloudflare Images；大文件绕过。
- 功能包括上传、标签、过期时间、随机图 API、ZIP 解压批量上传、深色模式管理界面。
- 许可证 GPL-3.0。

【原文事实】分析文档称其“图床：格式转换、标签、API，D1/R2/KV/Queues/Images/Cron，GPL-3.0”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| 单 Worker 同时承载静态资源与 API | 直接复制代码 | GPL-3.0；且你主图床是 GitHub，不是 R2 |
| 标签、过期、随机图、删除队列、Images 变体 | 当成独立图床部署 | 新项目需要“博客媒体子模块”，不是另起一个图床系统 |
| 图片元数据 + provider URL 分离 | 只存最终 URL | 多图床备用需要 provider/key/health 信息 |

### 1.7 roim-picx

【仓库核查事实】

- raw README 显示它是 Cloudflare Worker / R2 / Pages / D1 图床。
- 前端 Vue 3，Pages Functions + Hono，R2 存文件，D1 存元数据，KV 存会话/元数据。
- 功能清单很全：批量上传、目录、分页、重命名、多平台 OAuth、过期删除、前缀搜索、访问统计、相册、NSFW 检测、Hugging Face 存储、水印、历史 R2 数据同步到 D1。

【原文事实】分析文档称其“R2 上的图床，带上传与管理 UI，D1/R2/KV，Apache-2.0”。

【推导建议】

| 可借鉴 | 不建议直接采用 | 原因 |
|---|---|---|
| 功能清单作为媒体模块 backlog | 整体照搬 Vue + Pages Functions 技术栈 | 与新项目 Worker SSR/React 或同栈管理端不一致 |
| 目录、相册、过期、水印、统计、数据同步 | MVP 全做 | 这些是后续能力，先做多图床写入/读取/镜像/回退 |

---

## 2. 当前方案与新需求的真实差异

### 2.1 `bloath-cms` 本地事实

| 维度 | 现状 |
|---|---|
| 内容真源 | GitHub 仓库 Markdown |
| 前台 | 静态站，由博客仓库 CI 构建，GitHub Pages 托管（按你的描述） |
| CMS | React + Vite 管理端 + Cloudflare Worker API |
| 草稿 | S3 缓冲层 |
| 发布 | 多次编辑攒进缓冲层，点发布后合并为单个 commit 写入 GitHub |
| 图床 | 你澄清后：主要是 GitHub 仓库；也支持多后端，但最终实际主要用 GitHub |
| 运维 | GitHub Actions 构建/部署 |
| 登录 | GitHub OAuth + 白名单 |

### 2.2 “不完全运行于 Cloudflare”的部分

| 依赖 | 当前作用 | 新方案处理 |
|---|---|---|
| GitHub 仓库文章 | 内容真源与版本 | 改为 D1 真源；GitHub 内容只作为迁移来源/导出目标 |
| GitHub Actions | 构建与部署 | 改为 wrangler / Cloudflare 侧部署；发布不再触发 GitHub CI |
| GitHub Pages | 前台托管 | 改为 Worker SSR |
| GitHub 图床 | 图片主存储 | 保留为主要媒体后端，但通过媒体适配层管理，并配置 R2/S3 镜像备用 |
| GitHub OAuth | 管理登录 | 可保留为可选，但优先 Cloudflare Access + 内置会话 |

【推导建议】这里的关键不是“把 GitHub 全删掉”，而是把 GitHub 从**唯一真源和发布链路核心**，降级为**媒体后端之一 / 迁移来源**。这样既尊重你现状，又把博客主体闭环到 Cloudflare。

---

## 3. 推荐架构

### 3.1 总体拓扑

```
访客
  │
  ▼
Cloudflare Edge
  │
  ├─ 公开博客路由 ──▶ Blog SSR Worker
  │                     ├─ D1：文章、草稿、版本、设置、媒体元数据
  │                     ├─ KV：页面缓存、配置缓存、媒体健康状态、限流
  │                     ├─ R2：Markdown 导出、备份、可选媒体备用
  │                     └─ /m/:id：稳定媒体路由，按 provider 状态跳转或代理
  │
  ├─ 管理入口 ──▶ Cloudflare Access
  │                 └─ Admin Worker / 管理 SPA
  │                       ├─ 文章管理、媒体管理、站点设置
  │                       ├─ 评论/统计/推送模块入口
  │                       └─ 备份、迁移、健康检查
  │
  └─ 异步任务
        ├─ Queues：发布后任务、媒体镜像、通知、导出
        └─ Cron：健康检查、备份、缓存重建、过期清理、统计汇总

媒体后端：
  GitHub 仓库（主）  ←→  R2（镜像/备用）  ←→  S3（镜像/备用）
```

### 3.2 媒体多后端策略

【推导建议】采用 Monolith 的适配器思想，扩展为 GitHub/R2/S3 三类 provider。

#### 3.2.1 Provider 抽象

统一接口：

```ts
interface MediaStorageAdapter {
  put(key: string, data: ArrayBuffer | ReadableStream, meta: MediaPutMeta): Promise<MediaRef>;
  delete(ref: MediaRef): Promise<void>;
  getPublicUrl(ref: MediaRef): Promise<string>;
  exists(ref: MediaRef): Promise<boolean>;
}
```

Provider 类型：

| provider | 用途 | 主要配置 | 角色 |
|---|---|---|---|
| `github` | GitHub 仓库图床 | repo、branch、pathPrefix、token、publicBaseUrl | 默认主后端 |
| `r2` | Cloudflare R2 | binding、bucket、publicBaseUrl | 镜像/备用，严格 CF 时可升主 |
| `s3` | S3 兼容存储 | endpoint、bucket、ak/sk、region、publicBaseUrl | 第三方备用 |

#### 3.2.2 写入策略

```
上传图片
  → D1 生成 media_assets.id
  → 主 provider（默认 GitHub）写入
  → D1 写 media_locations(primary)
  → Queue: mirror-media
      → R2 写一份
      → S3 写一份
      → D1 写 media_locations(mirror)
  → 返回稳定媒体 URL：/m/:assetId
```

#### 3.2.3 读取策略

```
浏览器请求 /m/:assetId
  → Worker 查 media_assets + media_locations + KV health
  → 选择可用 provider：
      1. 主 provider 健康：302 到 GitHub public URL
      2. 主 provider 异常：302 到 R2 / S3 镜像
      3. 都不健康：返回占位图或 503
  → KV 缓存选择结果 60s
```

#### 3.2.4 关键设计取舍

| 问题 | 建议 |
|---|---|
| 文章正文写哪个 URL | 写稳定 URL `/m/:assetId`，不要写死 GitHub raw URL |
| SEO 与性能 | `/m/:id` 使用 302；热门图片结果缓存到 KV；可后续改成 Worker proxy 或自定义域 |
| GitHub 限流 | 上传写 GitHub，读取尽量走 GitHub Pages/自定义域/CDN；Cron 检查健康 |
| 镜像一致性 | 媒体文件按内容 hash 去重；镜像失败进入 Queue 重试和 DLQ |
| 严格全 Cloudflare 选项 | 若某天你决定彻底去 GitHub，可把默认 provider 改成 R2，GitHub 降级为导入源 |

---

## 4. 核心数据模型

### 4.1 D1 表建议

| 表 | 作用 | 关键字段 |
|---|---|---|
| `posts` | 文章主表 | `id`, `slug`, `status`, `title`, `summary`, `published_at`, `created_at`, `updated_at`, `current_version_id` |
| `post_content` | 当前正文 | `post_id`, `content_md`, `frontmatter_json`, `rendered_html`, `updated_at` |
| `post_versions` | 版本快照 | `id`, `post_id`, `content_md`, `frontmatter_json`, `change_note`, `created_at` |
| `settings` | 站点配置 | `key`, `value_json`, `updated_at` |
| `media_assets` | 统一媒体资产 | `id`, `hash`, `mime`, `size`, `width`, `height`, `alt`, `caption`, `created_at` |
| `media_locations` | 多后端位置 | `id`, `asset_id`, `provider`, `provider_key`, `public_url`, `role`, `health`, `last_checked_at` |
| `post_media` | 文章-媒体关系 | `post_id`, `asset_id`, `position`, `caption` |
| `media_folders` | 目录/相册，可延后 | `id`, `name`, `parent_id`, `visibility` |
| `publish_jobs` | 发布后任务 | `id`, `post_id`, `kind`, `status`, `payload_json`, `attempts` |
| `backups` | 备份索引 | `id`, `r2_key`, `kind`, `created_at`, `meta_json` |
| `redirects` | 迁移重定向 | `old_path`, `new_path`, `status`, `created_at` |
| `comments` / `comment_threads` | 从 cf-server 移植 | thread、author、content、status、parent_id |
| `visits` / `visit_daily` | 从 tally 移植 | path、country、referer、device、count |
| `notify_channels` / `notify_logs` | 从 vectrel 移植 | channel、target、secret_ref、status |

### 4.2 R2 目录建议

```
bucket/
  exports/
    posts/<slug>/<timestamp>.md
    full/<timestamp>.json
  backups/
    d1/<yyyy-mm-dd>/data.sql
    media-manifest/<timestamp>.json
  media-mirror/
    github/<yyyy>/<mm>/<hash>.<ext>
  tmp/
```

---

## 5. 发布与更新流程

| 阶段 | 流程 |
|---|---|
| 新建草稿 | D1 写 `posts(status=draft)` 与 `post_content` |
| 编辑保存 | 写 `post_content`，每次保存或按节流写 `post_versions` |
| 预览 | 签名 URL 读草稿，不进入 sitemap/feed |
| 发布 | D1 事务改 `status=published`，写 `publish_jobs` |
| 发布后任务 | Queue：渲染缓存、Markdown 导出、sitemap/feed 更新、通知、媒体镜像、备份标记 |
| 更新 | 已发布文章修改后保留版本链，重新发布生成新版本 |
| 回退 | 选历史版本 → 写入新的当前版本 → 发布或保存草稿 |
| 迁移 | 从 bloath-cms Markdown 导入 D1；媒体 URL 转成 `/m/:assetId` 并分配 provider |

---

## 6. cf-server 的处理方式：移植，不接入

### 6.1 本地事实

`cf-server` 当前四个项目：

| 项目 | 能力 |
|---|---|
| `blog-comment` | 留言与尺素长信，Worker + D1 + Resend + Turnstile |
| `pages` | 统一控制台，Vite + React + Pages Functions 会话网关 |
| `vectrel` | 聚合推送，企微/钉钉/飞书/邮件，双运行时 |
| `tally` | 访问统计、地理补位、每日汇总、过期清理 |

【本地事实】当前约束：同账号 Worker 互访依赖 Service Binding，公共 URL 互访会 error 1042；后端令牌只在网关注入；无跨库写。

### 6.2 修正后的策略

【推导建议】不再让新博客依赖 `cf-server`。把 `cf-server` 当成“功能来源仓库”。

| 旧模块 | 移植到新项目的形式 | 需要调整 |
|---|---|---|
| `blog-comment` | `src/modules/comments/`、`src/modules/letters/` | 线程 id 与文章 id 绑定；Turnstile/Resend 配置迁入新项目 secrets；数据从旧 D1 导出导入 |
| `tally` | `src/modules/analytics/` | 采集端点同源；避免 SSR 与客户端重复计数；保留 KV 限流与每日汇总 |
| `vectrel` | `src/modules/notify/` | channels、templates、queue、retry、DLQ；不再通过 Service Binding 调旧 Worker |
| `pages` | `admin/` + 统一会话模块 | 复用 HMAC Cookie/令牌不下发浏览器思路；可改由 Cloudflare Access 前置 |

### 6.3 废弃路径

```
冻结 cf-server 新功能
  → 导出四个 D1 数据与 secrets 清单
  → 在新项目建对应模块和表
  → 双跑一段时间（只读旧库/写入新库）
  → 切换前台调用到新项目
  → cf-server 保留只读归档
  → 确认无流量后下线
```

【待判断】是否需要把“尺素长信”作为博客独立功能保留；若保留，建议移植为“留言/私信/长信”统一模块。

---

## 7. 六个方面的详细设计

### 7.1 博客系统本身

| 方面 | 设计 |
|---|---|
| 页面呈现 | Worker SSR 输出 HTML，路由包括 `/`, `/posts/:slug`, `/tags/:tag`, `/archives`, `/rss`, `/sitemap.xml` |
| 内容展示 | Markdown 在 Worker 侧渲染并缓存 `rendered_html`；长文章避免每次重复渲染 |
| 管理入口 | `/admin/*`，Cloudflare Access 前置；管理 SPA 可复用 React/Vditor 经验 |
| 用户访问路径 | 域名 → Worker SSR → D1/KV；图片走 `/m/:id` → 可用 provider |
| 搜索 | 初期 D1 FTS/LIKE；中期可考虑 Workers AI + Vectorize |
| 评论 | 移植 cf-server blog-comment，同源路由，不再跨项目调用 |

### 7.2 内容存储

| 内容 | 存储 |
|---|---|
| 文章正文、草稿、元数据、版本 | D1 |
| Markdown 导出、备份 | R2 |
| 图片/附件 | 多 provider：GitHub 主，R2/S3 备 |
| 稳定媒体 URL | `/m/:assetId`，由 D1 + KV 决定 provider |
| 配置 | D1 settings + KV 缓存 |
| 统计、评论、通知日志 | 移植到新项目 D1 |

### 7.3 发布与更新

见第 5 节。重点是：**发布动作不触发 GitHub commit 或 GitHub Actions**，只触发 D1 状态变化和 Cloudflare Queue 任务。

### 7.4 运维与部署

| 方面 | 设计 |
|---|---|
| 构建 | 管理 SPA 用 Vite；Worker 用 wrangler/esbuild |
| 部署 | `wrangler deploy` 或 Cloudflare 侧部署；代码仓库可保留，但不成为发布链路核心 |
| 域名 | 博客域、管理域、媒体稳定域均解析到 Cloudflare |
| 环境变量 | `[vars]` + `wrangler secret` + `.dev.vars`；绑定 id 不硬编码 |
| 监控 | Workers Logs/Observability；异常通知走内置 notify 模块 |
| 备份 | Cron D1 导出 + media manifest；R2 保存 |
| 健康检查 | Cron 检查 GitHub/R2/S3 provider 可用性，写 KV 与 `media_locations.health` |
| 迁移 | 脚本导入 bloath-cms Markdown 与 cf-server D1 数据 |

### 7.5 参考项目取舍

见第 1 节。最值得借鉴的组合是：

- **Monolith**：适配器、配置入 D1、版本恢复、评论/统计/备份。
- **CattoPic**：媒体 API、标签、过期、删除队列、Images 变体。
- **roim-picx**：目录、相册、水印、统计、数据同步清单。
- **EmDash**：结构化内容、插件能力边界、MCP。
- **SonicJS**：schema-as-code、内容 API、版本/调度。
- **Rin**：草稿、私有文章、别名、部署 CLI。
- **Mailysend**：队列、DLQ、资源 provisioning、多传输架构。

### 7.6 cf-server 与参考项目关系

| 参考项目 | 与 cf-server 移植的关系 |
|---|---|
| Monolith | 可承接 cf-server 的评论、统计、通知、友链等内置模块思路 |
| Mailysend | vectrel 移植时可借鉴队列、重试、DLQ、多传输 |
| CattoPic / roim-picx | 媒体模块可替代 cf-server 中零散 GitHub/S3 图床逻辑 |
| Rin | 评论 Webhook、自动保存草稿可借鉴 |
| EmDash / SonicJS | 内容 API、版本、权限模型可借鉴 |

---

## 8. 项目目录规划

```
cf-blog/
  wrangler.toml
  package.json
  tsconfig.json
  src/
    index.ts
    routes/
      public/
      admin/
      media.ts
      comments.ts
      analytics.ts
      notify.ts
    services/
      posts.ts
      versions.ts
      publish.ts
      export.ts
      search.ts
      cache.ts
    media/
      factory.ts
      types.ts
      adapters/
        github.ts
        r2.ts
        s3.ts
      mirror.ts
      health.ts
      stable-url.ts
    modules/
      comments/
      analytics/
      notify/
      console/
    render/
      ArticlePage.tsx
      ListPage.tsx
      Feed.ts
      Sitemap.ts
      markdown.ts
    db/
      schema.sql
      migrations/
    lib/
      auth.ts
      response.ts
      errors.ts
      slug.ts
      frontmatter.ts
  admin/
    index.html
    vite.config.ts
    src/
      modules/
        editor/
        posts/
        media/
        comments/
        analytics/
        settings/
      api.ts
      types.ts
  scripts/
    import-bloath.ts
    import-cf-server.ts
    import-markdown.ts
    export.ts
    backup.ts
    provision.ts
  docs/
    architecture.md
    data-model.md
    media-adapters.md
    operations.md
    migration.md
    decisions/
```

---

## 9. 实施步骤

| 阶段 | 目标 | 关键任务 | 验收 |
|---|---|---|---|
| P0 | 明确边界 | 确认 GitHub 主图床细节；确认 R2/S3 备用；确认 cf-server 移植范围 | 决策文档落盘 |
| P1 | 内容内核 | D1 schema、文章 CRUD、版本、Worker SSR | 新建/保存/发布/回退闭环 |
| P2 | 媒体适配层 | GitHub/R2/S3 adapter、稳定媒体 URL、镜像队列 | 上传后主备地址都可用 |
| P3 | 管理端 | Vditor 编辑、文章列表、媒体管理、设置 | 能完整写一篇文章 |
| P4 | cf-server 移植 | 评论、统计、通知、控制台会话 | 旧功能在新项目可用 |
| P5 | 发布运维 | Queue、Cron、备份、健康检查、Observability | 备份与告警可用 |
| P6 | 迁移 | bloath-cms Markdown/媒体、cf-server 数据导入 | 旧数据与链接可追溯 |
| P7 | 优化 | 缓存、全文搜索、图片变体、成本监控 | 性能与成本可接受 |

---

## 10. 备选方案与对比

### 10.1 媒体策略

| 方案 | 优点 | 局限 | 适用 |
|---|---|---|---|
| GitHub 主 + R2/S3 镜像（推荐） | 符合你当前习惯；有备用；迁移平滑 | 媒体层面不是纯 CF | 当前最现实 |
| R2 主 + GitHub 兼容/导入 | 更接近全 CF；稳定 URL 更简单 | 改变现有图床习惯；需迁移历史图片 | 想彻底去 GitHub |
| 只保留 GitHub | 最简单 | 无备用；CF 闭环不完整 | 临时过渡 |
| 只用 R2 | 架构最简 | 与你的需求冲突 | 不推荐 |

### 10.2 cf-server 策略

| 方案 | 优点 | 局限 |
|---|---|---|
| 移植到新博客（推荐） | 新项目自洽；旧项目可下线 | 初期移植工作量较大 |
| 继续 Service Binding 接入 | 改动少 | 与“旧项目以后废弃”冲突；长期耦合 |
| 直接丢弃功能 | 最省事 | 评论/统计/通知能力丢失 |

### 10.3 前台渲染

| 方案 | 优点 | 局限 |
|---|---|---|
| Worker SSR（推荐） | 发布即时生效；不依赖外部构建；SEO 友好 | 需控制 Worker CPU 与渲染复杂度 |
| Pages SPA + Worker API（Monolith/Rin 风格） | 前端生态成熟；实现简单 | 更像“管理台 + API”，不是你确认的 SSR 方向 |
| 静态构建到 Pages | 性能稳定 | 发布仍需构建，不够 Cloudflare 内闭环 |

---

## 11. 待判断事项

| 编号 | 问题 | 建议 |
|---|---|---|
| U1 | GitHub 图床仓库名、分支、公开域名、token 权限 | 读 `bloath-cms` 配置或本地 `.env`，不要写入文档 |
| U2 | R2/S3 备用的优先级 | 建议 GitHub 主、R2 第一备、S3 第二备 |
| U3 | 是否保留 GitHub OAuth 登录 | 建议 Access 为主，GitHub OAuth 可选 |
| U4 | 文章正文是否保留 Markdown 为真源表达 | 建议保留，D1 存 Markdown，R2 导出 Markdown |
| U5 | cf-server 四模块移植优先级 | 建议评论 → 统计 → 通知 → 控制台 |
| U6 | 是否保留尺素长信 | 待你确认业务价值 |
| U7 | 图片稳定 URL 是否采用 `/m/:id` 302 | 建议采用，便于多后端切换 |
| U8 | 是否需要目录/相册/水印/NSFW | 作为 P7 之后 backlog，参考 roim-picx |
| U9 | 代码仓库是否仍在 GitHub | 可以保留代码托管，但不作为内容发布链路核心 |
| U10 | Cloudflare 账号绑定资源命名 | 用 provision 脚本生成，避免硬编码 id |

---

## 12. 最小可行版本

【推导建议】MVP 只做六件事：

1. D1 文章、草稿、版本。
2. Worker SSR 前台。
3. 管理端可编辑/发布/回退。
4. 媒体适配层：GitHub 主 + R2 镜像。
5. 稳定媒体 URL `/m/:id`。
6. Markdown 导出与 D1 备份。

暂不做：插件系统、MCP、复杂相册、水印、NSFW、GraphQL、Vectorize、完整邮件平台、S3 第三后端。

---

## 13. 最终建议

【推导建议】修正后的新方案不再是“全 R2 的 WordPress 替代”，而是：

> **Cloudflare 内的博客控制面与内容面 + GitHub 主图床的多后端媒体层 + cf-server 功能移植后的单体博客项目。**

最关键的三个架构决策：

1. **文章真源放 D1，GitHub 只作为迁移来源与导出目标。**
2. **图片不写死 GitHub URL，改为 `/m/:assetId` 稳定路由；provider 可切换。**
3. **cf-server 能力移植进新博客项目，新项目不再依赖旧 Worker。**

这样既保留你当前 GitHub 图床的现实优势，又把博客主体、发布流程、运维监控和多数内容存储收回到 Cloudflare。
