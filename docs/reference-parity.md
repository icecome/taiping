# 参考项目对标与功能补齐清单

> 依据：`docs/全Cloudflare博客系统方案.md` 第 0.1、1、2、6 节列出的 9 个参考项目。
> 覆盖范围：逐个项目的技术栈与功能、当前项目差距矩阵、逐模块打通方案与验证方式。
> 从哪读起：第 1 节看参考项目画像，第 2 节看总差距矩阵，第 3 节起是逐模块落地细节。

---

## 1. 参考项目画像

方案文件把参考项目分成两类：【仓库核查事实】（外部开源项目，核查方式为 README / clone 后读配置）与【本地事实】（本地已有项目）。

### 1.1 EmDash

| 项 | 内容 |
| --- | --- |
| 技术栈 | Astro + 全栈 TypeScript；可跑 D1/R2/KV 或 SQLite/Turso/PostgreSQL/S3；管理端 `/_emdash/admin/` 为 React 应用 |
| 内容模型 | Portable Text 结构化 JSON；collection 定义字段，17 种字段类型；schema 变更需迁移 |
| 后端 API | REST API + MCP Server + Schema API；`/reference/rest-api/` |
| 前端页面 | Dashboard、Posts 等 collection、Media、Taxonomies/Bylines、Menus/Widgets、Comments、Content Types、Plugins、Settings |
| 权限 | 五级角色：Subscriber / Contributor / Author / Editor / Admin；服务端逐动作校验，隐藏导航不等于安全边界 |
| 关键能力 | drafts、revisions（含一键恢复）、scheduled publishing、preview 签名链接、FTS 全文搜索、edit locking、媒体库网格/列表/搜索/批量操作、插件隔离沙箱 |

来源：[EmDash 官网](https://emdashcms.com/)、[Admin panel 文档](https://docs.emdashcms.com/concepts/admin-panel/)、[Collections 文档](https://docs.emdashcms.com/concepts/collections/)、[coming-from/astro](https://github.com/emdash-cms/emdash/blob/main/docs/src/content/docs/coming-from/astro.mdx)

### 1.2 Monolith

| 项 | 内容 |
| --- | --- |
| 技术栈 | Cloudflare Workers + Hono（后端）+ React SPA on Pages（前端） |
| 存储抽象 | `server/src/storage/factory.ts` 实现 `createDatabase(env)` / `createObjectStorage(env)`；`interfaces.ts` 定义 `IDatabase` / `IObjectStorage`；支持 D1/Turso/PostgreSQL、R2/S3 |
| 绑定 | D1=`DB`、R2=`BUCKET`、Analytics Engine=`AE`、Cron 每分钟 |
| 关键能力 | TOC、阅读进度、搜索、Reaction、密码锁文章、代码注入、robots/sitemap/RSS/JSON-LD/OG、Analytics Engine 统计、备份/导入、评论/友链/留言板、版本恢复 |

来源：[one-ea/Monolith](https://github.com/one-ea/Monolith)、[AGENTS.md](https://github.com/one-ea/Monolith/blob/main/AGENTS.md)

### 1.3 Rin

| 项 | 内容 |
| --- | --- |
| 技术栈 | Cloudflare Pages（前端）+ Workers（后端）+ D1 + R2/S3 |
| 认证 | 用户名/口令（`ADMIN_USERNAME`/`ADMIN_PASSWORD`）+ GitHub OAuth（可选） |
| 关键能力（官方 Features 原文） | 1. GitHub OAuth 登录，首个登录用户为管理员；2. 文章编写与编辑；3. 本地实时自动保存，多文章互不干扰；4. 私有文章（仅自己可见，作云同步草稿箱）；5. 拖拽/粘贴上传图片到 S3 兼容存储并生成链接；6. 文章别名，可通过 `https://站点/about` 访问；7. 文章不列入首页列表；8. 友链，后端每 20 分钟检查可达性；9. 回复/删除评论；10. Webhook 评论通知；11. 自动识别首图作为列表头图；12. `#标签` 文本自动解析为标签 |
| Webhook 细节 | URL/Method/Content-Type/Headers/Body 模板均可配，模板变量 `{{event}} {{message}} {{title}} {{url}} {{username}} {{content}} {{description}}`，支持发送测试 |
| 维护状态 | Low-Maintenance Mode |

来源：[Rin 官方文档 Introduction](https://docs.openrin.org/en/guide/index.html)、[Deploy](https://docs.openrin.org/en/guide/deploy.html)、[Webhook](https://docs.openrin.org/en/guide/webhook.html)

### 1.4 SonicJS

| 项 | 内容 |
| --- | --- |
| 技术栈 | Hono + TypeScript + D1 + R2 + KV + HTMX 管理端；可 Docker 自托管 |
| 内容建模 | schema-as-code，字段约 21 种；自动生成 REST API 与 admin UI |
| 关键能力 | draft→publish、版本历史与一键恢复、autosave、scheduled publishing、live preview、edit locking（无）、批量编辑删除、文档复制、软删除（无）、目录/文件夹组织、alt/caption、图片变换、三级缓存、RBAC、审计日志、限流、CSRF、事务、MCP Server、Vectorize 语义检索 |
| 明确不支持 | 条件字段逻辑、计算字段、实时协作、聚合查询、编辑评论、SSO（roadmap）、GraphQL（roadmap）、队列/后台任务 |

来源：[SonicJS 官网](https://sonicjs.com/)、[功能对比表](https://sonicjs.com/compare)

### 1.5 Mailysend

| 项 | 内容 |
| --- | --- |
| 技术栈 | Cloudflare Workers；10 个 Queue producer、多 consumer、DLQ、Durable Objects、Analytics Engine、`send_email` 绑定 |
| 关键能力 | Resend 兼容 API；事务邮件、营销广播、自动化、入站邮件、送达分析；四种发送传输（Cloudflare Email Service / SES / Resend / SMTP）+ 确定性路由与故障转移；单 cron tick 领任务 |
| 可借鉴 | 队列 + DLQ + 重试模式；provision/ensure-resources 脚本（不提交绑定 id） |

**本项目定位**：PRD 第 74 行明确「不移植 Mailysend 能力」。只借鉴队列重试与 provision 思路。

### 1.6 CattoPic

| 项 | 内容 |
| --- | --- |
| 技术栈 | 单 Worker：Static Assets + Hono `/api/*`；R2 存储、`R2_PUBLIC_URL` 访问、`/cdn-cgi/image` 变换 |
| 绑定 | R2、D1、KV、DELETE_QUEUE、Images、ASSETS |
| 关键能力 | 上传、标签、过期时间、随机图 API、ZIP 解压批量上传、WebP/AVIF 变体、20MB 以内在 Images 内处理、删除走队列、深色模式 |
| 许可 | GPL-3.0（不复制代码，只借鉴结构） |

来源：[Yuri-NagaSaki/CattoPic](https://github.com/Yuri-NagaSaki/CattoPic)、[API 文档](https://github.com/Yuri-NagaSaki/CattoPic/blob/main/docs/API_EN.md)

### 1.7 roim-picx

| 项 | 内容 |
| --- | --- |
| 技术栈 | Worker / R2 / Pages / D1；前端 Vue 3，Pages Functions + Hono，KV 存会话与元数据 |
| 关键能力 | 批量上传、目录、分页、重命名、多平台 OAuth、过期删除、前缀搜索、访问统计、相册、NSFW 检测、Hugging Face 存储、水印、历史 R2 数据同步到 D1 |
| 定位 | PRD 第 203 行：只作「媒体模块 backlog」，不整体照搬 |

来源：[roimdev/roim-picx](https://github.com/roimdev/roim-picx)

### 1.8 bloath-cms（本地事实）

| 项 | 现状 |
| --- | --- |
| 内容真源 | GitHub 仓库 Markdown |
| 前台 | 静态站，CI 构建，GitHub Pages 托管 |
| CMS | React + Vite 管理端 + Worker API |
| 草稿 | S3 缓冲层 |
| 发布 | 多次编辑攒进缓冲层，点发布合并为单个 commit 写 GitHub |
| 图床 | 以 GitHub 仓库为主，支持多后端 |
| 运维 | GitHub Actions |
| 登录 | GitHub OAuth + 白名单 |

### 1.9 cf-server（本地事实）

四个子项目：

| 子项目 | 能力 |
| --- | --- |
| `blog-comment` | 留言与尺素长信，Worker + D1 + Resend + Turnstile |
| `pages` | 统一控制台，Vite + React + Pages Functions 会话网关 |
| `vectrel` | 聚合推送（企微/钉钉/飞书/邮件），双运行时 |
| `tally` | 访问统计、地理补位、每日汇总、过期清理 |

**本项目定位**：PRD 第 382 行——移植，不接入。已移植 `blog-comment`（留言）、`tally`（统计）、`pages`（管理端会话）。`vectrel` 推送按 PRD 2.2 排除。

---

## 2. 总差距矩阵

图例：后端 = 已实现 / 部分实现 / 未实现；前端 = 已接入 / 部分接入 / 未接入。

| 能力 | 后端（本轮前 → 本轮后） | 前端（本轮前 → 本轮后） | 参考实现位置 |
| --- | --- | --- | --- |
| 仪表盘汇总 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash Dashboard；Monolith 控制台 |
| 文章列表分页 | 已实现（未接线）→ 已接线 | 未接入 → 已接入 | EmDash collection 列表；SonicJS 列表视图 |
| 文章关键词/标签筛选 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash 搜索；SonicJS `?filter&sort&limit` |
| 文章归档 | 已实现 → 已实现 | 部分接入 → 已接入 | EmDash 状态流转；SonicJS 工作流 |
| 文章预览 | 已实现 → 已实现 | 部分接入（仅编辑器）→ 已接入（列表亦有） | EmDash preview 模式；Rin 私有文章 |
| 版本历史与回退 | 已实现 → 已实现 | 已接入 → 已接入 | EmDash revisions；Monolith 版本恢复；SonicJS one-click restore |
| 定时发布 | 未实现 → **仍未实现** | 未接入 → **仍未接入** | EmDash scheduled publishing；SonicJS scheduled publishing |
| 编辑器工具栏 | — | 未接入 → 已接入 | EmDash 浮动格式工具栏；SonicJS Rich text editor |
| 实时预览 | 未实现 → 已实现（前端本地渲染） | 未接入 → 已接入 | SonicJS live preview；EmDash preview |
| 草稿自动保存 | 部分（drafts 表已建）→ 已接线 | 未接入 → 已接入 | Rin 本地实时自动保存；SonicJS autosave |
| 图片插入正文 | 已实现（上传）→ 已实现 | 未接入 → 已接入 | Rin 拖拽/粘贴上传；CattoPic 上传 |
| 特殊页面管理 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash Pages；Rin 文章别名页 |
| 导航菜单 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash Menus；Rin 别名访问 |
| 发布任务可视化 | 未实现 → 已实现 | 未接入 → 已接入 | Monolith 发布控制台；SonicJS Cron |
| 发布预检 | 未实现 → 已实现 | 未接入 → 已接入 | SonicJS 字段校验 |
| 媒体列表 + 镜像状态 | 已实现 → 已实现 | 部分接入 → 已接入 | Monolith 对象存储抽象；CattoPic 元数据 |
| 媒体删除 | 未实现 → 已实现 | 未接入 → 已接入 | CattoPic 删除队列；roim-picx 批量 |
| 媒体 alt/caption 编辑 | 部分（列存在）→ 已实现 | 未接入 → 已接入 | SonicJS alt/caption；EmDash 媒体元数据 |
| 媒体重镜像 | 部分（镜像服务）→ 已实现 | 未接入 → 已接入 | 本方案 3.2.2 写入策略 |
| 媒体目录/相册 | 未实现 → **仍未实现** | 未接入 → **仍未接入** | roim-picx 目录/相册 |
| 图片变换/水印/NSFW | 未实现 → **仍未实现** | 未接入 → **仍未接入** | CattoPic Images 变体；roim-picx 水印/NSFW |
| 留言按文章筛选 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash Comments；cf-server blog-comment |
| 留言回复 | 未实现 → 已实现 | 未接入 → 已接入 | Rin 回复评论；EmDash 评论审核 |
| 留言分页 | 未实现 → 已实现 | 未接入 → 已接入 | EmDash 评论列表 |
| 留言 Webhook 通知 | 未实现 → **仍未实现** | 未接入 → **仍未接入** | Rin Webhook（PRD 2.2 已排除推送，需用户决定） |
| 统计时间窗 | 未实现 → 已实现 | 未接入 → 已接入 | Monolith Analytics Engine；cf-server tally |
| 统计 UV | 部分（字段缺失）→ 已实现 | 未接入 → 已接入 | PRD 6.6.7 UV 口径 |
| 统计地域 | 部分（country 存了未聚合）→ 已实现 | 未接入 → 已接入 | cf-server tally 地理补位 |
| 统计图表 | — | 未接入 → 已接入（CSS 柱状） | Monolith 统计面板 |
| 统计口径说明 | 未实现 → 已实现 | 未接入 → 已接入 | PRD 6.6 假设 A8 要求页面说明 |
| 导出 / 备份 | 已实现 → 已实现 | 未接入 → 已接入 | Monolith 备份导入；EmDash Backups |
| 后台导航分组 | — | 未接入 → 已接入 | EmDash 分组侧边栏；SonicJS 菜单 |
| 角色与权限分级 | 未实现 → **仍未实现** | 未接入 → **仍未接入** | EmDash 五级角色；SonicJS RBAC |
| 定时任务 Cron | 已实现 → 已实现 | 未接入 → 未接入 | 本方案 3.1 |
| MCP Server | 未实现 → **仍未实现** | 未接入 → **仍未接入** | EmDash MCP；SonicJS MCP |
| 全文搜索（前台） | 已实现（LIKE）→ 已实现 | 已接入 → 已接入 | EmDash FTS5；SonicJS 语义检索 |

---

## 3. 逐模块打通方案

### 3.1 仪表盘

**参考实现**：EmDash Dashboard 是「站点与插件 widget 的起始视图」，含内容快捷操作与 collection 卡片行（`Hide from navigation` 与 `Quick action on the dashboard` 可分别控制）。SonicJS 支持「Customizable dashboard」。Monolith 管理台把版本恢复、备份导入等集中在一个控制台。

**当前差距**：本轮前前后端均无。

**打通步骤**：

1. 数据层：不新增表，复用 `posts`、`comments`、`media_assets`、`pages`、`publish_jobs`、`backups`。
2. 后端 `src/routes/admin/dashboard.ts` → `handleDashboard()`：`GET /api/admin/dashboard` 返回 `{posts, comments, media, pages, jobs, backups, providers, recentPosts, recentComments}`。
3. 路由接线：`src/routes/admin/index.ts` 在 `requireAdmin` 之后调用 `isDashboardPath(path)` 分派。
4. 前端 `admin/src/modules/dashboard/Dashboard.tsx`：六张统计卡（可点击跳转）+ 存储后端健康 + 任务分布 + 最近文章 + 最近留言 + 最近备份。
5. 导航：`admin/src/App.tsx` 的 `NAV_GROUPS` 首组「概览」，`currentHash()` 默认返回 `#/dashboard`。

**验证方式**：

```pwsh
curl -s -b cookies.txt http://127.0.0.1:8787/api/admin/dashboard | jq .data.posts
```

预期：返回 `{draft, published, archived}` 三个数字，与 `/api/admin/posts?status=` 各查询的 `total` 一致；浏览器打开 `/admin` 默认落在仪表盘，控制台无报错。

---

### 3.2 文章管理

**参考实现**：EmDash collection 列表支持 list / create / edit / publish / trash，配合搜索与筛选；SonicJS REST 支持 `?filter&sort&limit` 并内置分页。Rin 支持「文章不列入首页列表」与别名访问。

**当前差距**：分页参数后端早已存在但前端只用 `?status=`；无关键词与标签筛选；列表无归档与预览按钮。

**打通步骤**：

1. 服务层 `src/services/posts.ts`：`ListPostsOptions` 增加 `keyword`、`tag`、`sort`；`listPosts()` 动态拼 `WHERE`（标题/摘要/slug 命中 + frontmatter tags LIKE）。
2. 路由 `handlePosts()` 读取 `q`、`tag`、`sort` 三个 query 参数。
3. 前端 `postsApi.list(status, {page, pageSize, keyword, tag, sort})`。
4. `PostList.tsx`：筛选栏、分页条、归档与预览按钮；筛选变化时 `setPage(1)` 防止越界。

**验证方式**：`GET /api/admin/posts?q=valid&page=1&pageSize=5` 返回命中项且 `total` 与筛选一致；点「归档」后该文章 `status` 变 `archived`，再点「发布」回到 `published`；「预览」新窗口打开签名 URL 且草稿可见。

---

### 3.3 文章编辑

**参考实现**：EmDash 编辑器按 collection 字段生成表单，富文本支持标题/列表/引用/代码/链接/图片与自定义块；SonicJS 有 TinyMCE 与 autosave；Rin 有本地实时自动保存。

**当前差距**：只有裸 textarea，无工具栏、无实时预览、无自动保存、无法插图。

**打通步骤**：

1. 工具栏按钮通过 `wrapSelection(before, after, placeholder)` 操作 textarea 选区，覆盖粗体、斜体、行内代码、链接、标题、列表、代码块。
2. 图片插入复用 `mediaApi.upload(file, postId)`（后端已支持 `X-Post-Id`），返回 `/m/:assetId` 后插入 Markdown 图片语法。
3. 实时预览用本地 `previewHtml()` 轻量渲染；最终渲染仍以服务端 `renderMarkdown` 为准。
4. 自动保存：`dirty` 状态变化后 2500 ms 节流触发 `save(true)`，写 `post_content` 并生成版本。
5. 发布前调用 `POST /api/admin/preflight`，返回的 `issues` 不阻断发布，只在界面提示。

**验证方式**：选中文字点「粗体」出现 `**…**`；插入图片后正文出现 `![name](/m/xxx)`；输入内容 3 秒后出现「已自动保存」；点发布后 `/posts/:slug` 可访问。

---

### 3.4 特殊页面管理

**参考实现**：EmDash 有 Pages 与 Posts 并列，配合 Menus 管理导航；Rin 支持文章别名使 `站点/about` 可访问。

**当前差距**：本轮前后端均无（`schema.sql` 无 `pages` 表，前台无静态页路由）。

**打通步骤**：

1. 迁移 `src/db/migrations/0003_pages_nav_drafts.sql`：建 `pages`（含 `show_in_nav`、`nav_order`、`allow_comments`、`status`）与 `nav_items`，并对 `visits` 加 `visitor_hash`、建 `drafts` 表。
2. 服务层 `src/services/pages.ts`：`PageService.list/getById/getBySlug/create/update/remove/navigation`；`normalizePageSlug()` 保留中文，冲突自动加序号。
3. 后端 `src/routes/admin/pages.ts`：`/api/admin/pages` CRUD 与 `/api/admin/nav` 读写。
4. 前台 `src/routes/public/index.ts`：新增 `/p/:slug`，只返回 `status=published`。
5. 渲染 `src/render/shared.ts`：`Site` 增加 `nav`，`layout()` 在 header 渲染导航；`getSite()` 读取导航并在失败时降级为空数组。
6. 前端 `modules/pages/PageList.tsx` 与 `PageEditor.tsx`，路由 `#/pages`、`#/pages/new`、`#/pages/edit?id=`。

**验证方式**：

```pwsh
curl -X POST http://127.0.0.1:8787/api/admin/pages -b cookies.txt -H "Content-Type: application/json" -d '{"title":"About","slug":"about","contentMd":"# 关于"}'
curl -X PUT  http://127.0.0.1:8787/api/admin/pages/<id> -b cookies.txt -H "Content-Type: application/json" -d '{"status":"published","showInNav":true}'
curl -s http://127.0.0.1:8787/p/about | grep '<title>'
```

预期：`/p/about` 返回 200 且标题为 `About - 站点名`；首页 header 出现 `<a href="/p/about">About</a>`；草稿状态下 `/p/about` 返回 404。

---

### 3.5 发布流程

**参考实现**：Monolith 有发布控制台；SonicJS 有 draft→publish 工作流与 Cron；EmDash 的 publish 与 schedule 分离。

**当前差距**：`publish_jobs` 表有完整字段且发布时会写三条任务，但**没有任何接口能查任务状态**，前端看不到。

**打通步骤**：

1. `src/routes/admin/dashboard.ts`：`GET /api/admin/jobs`（可选 `?status=&limit=`，JOIN posts 取标题）、`POST /api/admin/jobs/retry`（重置状态并重投队列）、`POST /api/admin/preflight`（标题/正文/slug 冲突检查）。
2. 前端 `modules/jobs/JobsPanel.tsx`：状态筛选、任务表、失败重投，并说明本地 dev 不消费队列属正常。
3. 编辑器发布时调用预检，结果以 notice 提示。

**验证方式**：发布一篇文章后 `GET /api/admin/jobs` 出现三条 `pending` 任务；`POST /api/admin/jobs/retry` 后 `attempts` 归零、状态回到 `pending`。线上由 Cloudflare Queues 消费，本地 dev 不消费。

---

### 3.6 媒体管理

**参考实现**：Monolith 用 `IObjectStorage` 抽象多后端；CattoPic 的元数据与 provider URL 分离、删除可走队列；SonicJS 有 alt/caption 与文件夹；EmDash 媒体库支持网格/列表、搜索、批量操作与使用情况提示。

**当前差距**：`/api/admin/media/list` 已返回 `locations`（含 `provider`、`role`、`health`、`last_checked_at`），**前端直接丢弃**；无删除、无 alt 编辑、无重镜像、无 provider 健康展示。

**打通步骤**：

1. 后端 `src/routes/media.ts` 新增：`GET /api/admin/media/health`、`PATCH /api/admin/media/assets/:id`（alt/caption）、`DELETE /api/admin/media/assets/:id`、`POST /api/admin/media/assets/:id/mirror`。
2. 删除时先尽力删各 provider 对象，失败不阻断，把失败 provider 返回到 `providerFailures`。
3. 前端 `MediaManager.tsx`：缩略图（`/m/:id`）、alt 行内编辑、复制稳定 URL、按 asset 聚合的镜像状态、删除与重镜像、provider 健康列表。

**验证方式**：上传后列表出现 `locations` 且 `health=healthy`；`PATCH` 改 alt 后列表刷新生效；`DELETE` 后 `assets` 与 `locations` 均清空；`/m/:id` 在删除前 302、删除后 404。

**已知限制**：默认 provider 为 `github`，本地无 `GITHUB_TOKEN` 时上传返回 502。本地验收需把默认 provider 切到 `r2`（设置页或 `PUT /api/admin/settings/media`）。

---

### 3.7 留言管理

**参考实现**：Rin 支持回复与删除评论、Webhook 通知；EmDash 评论按 collection 启用，支持审核模式与自动关闭；cf-server `blog-comment` 提供基础留言。

**当前差距**：后台只能按状态筛选，无按文章筛选、无分页、无回复；`parent_id` 与 `author_email` 返回了但前端不展示不使用。

**打通步骤**：

1. `src/modules/comments/service.ts`：`ListCommentsOptions` 增加 `postId`、`keyword`、`limit`、`offset`；新增 `count()` 与筛选条件一致。
2. `src/routes/admin/index.ts`：`handleComments` 支持 `page`/`pageSize`/`postId`/`q`；新增 `reply` 动作，以管理员身份写入 `approved` 留言并挂 `parent_id`。
3. 前端 `CommentManager.tsx`：关键词与文章筛选、分页条、回复编辑器、`parent_id` 标记。

**验证方式**：公开 `POST /api/comments` 提交一条留言 → 后台 `?status=pending` 可见 → `POST /api/admin/comments/reply/<id>` 返回 201 且 `parent_id` 指向原留言 → 前台文章页显示回复。

**未实现项**：Webhook 通知。Rin 有此能力，但 PRD 第 2.2 行明确排除推送模块。是否补做需你决定（见第 4 节）。

---

### 3.8 访问统计

**参考实现**：Monolith 用 Analytics Engine；cf-server `tally` 提供访问统计、地理补位、每日汇总、过期清理；PRD 6.6.7 定义 PV/UV 口径与排除项。

**当前差距**：时间窗写死 30 天；UV 字段 `visitorId` 去重逻辑存在但**不落库**，UV 恒等于 PV；`country` 采集了但不聚合；无口径说明。

**打通步骤**：

1. 迁移加 `visits.visitor_hash` 列与索引。
2. `AnalyticsService.recordVisit()` 把 `visitorId` 写入 `visitor_hash`（为空时写 `NULL`）。
3. `AnalyticsService.aggregate(env, rangeDays)`：按窗口聚合，新增 `uv`（`COUNT(DISTINCT visitor_hash)` 按日）、`countries`、`rangeDays`、`totals`。
4. 路由 `handleAnalytics(env, rangeDays)`，从 `?days=` 读取并限幅 1–365。
5. 前端 `AnalyticsDashboard.tsx`：时间窗切换、PV/UV 卡、CSS 柱状趋势、热门页面（可跳转）、来源/设备/地域、口径说明。

**验证方式**：`GET /api/admin/analytics?days=7` 返回 `rangeDays: 7`；同一访客访问同一路径两次，`totals.pv` 增加而 `totals.uv` 只增一次。

**注意**：`visit_daily` 由 Cron 汇总，本地 dev 不跑 Cron，当天的 `days` 可能滞后；`uv` 直接查 `visits` 明细，因此比 `days` 更实时。

---

### 3.9 后台导航与权限

**参考实现**：EmDash 侧边栏按 collection 与分组组织，可折叠；权限五级并在服务端逐动作校验。SonicJS 有 RBAC 与字段级权限。

**当前差距**：导航平铺五项，无分组，无仪表盘入口；**只有单一管理员角色**，无分级权限。

**打通步骤**：

1. 导航：`App.tsx` 用 `NAV_GROUPS` 四组（概览 / 内容 / 互动 / 运维），CSS 加 `.nav-group` 与 `.nav-group-title`；默认路由改 `#/dashboard`。
2. 权限：**本轮未做**，见第 4 节。

**验证方式**：后台顶部出现四组标题与八个入口；直接访问 `/admin` 落在仪表盘；`#/pages/edit?id=xxx` 可直达编辑页。

---

## 4. 明确未实现项

以下能力参考项目有、当前项目没有，且**本轮不实现**。原因分三类：与本项目 PRD 冲突、超出轻量定位、需要架构变更。

| 能力 | 参考项目 | 不实现原因 |
| --- | --- | --- |
| 定时发布 | EmDash、SonicJS | 需新增 `scheduled_at` 字段与每分钟 Cron 判定；当前 Cron 为每日 03:00，无法承担分钟级调度 |
| 角色与权限分级 | EmDash（五级）、SonicJS（RBAC） | 本项目设计为单管理员（HMAC Cookie + 单口令），分级需引入 users 表与逐接口鉴权改造 |
| MCP Server | EmDash、SonicJS | 需新增协议端点与 API key 体系，PRD 未列入 |
| 媒体目录/相册 | roim-picx、SonicJS | PRD 6.4.3 明确不提供扩展图床功能 |
| 图片变换/水印/NSFW | CattoPic、roim-picx | 同上 |
| 留言 Webhook 通知 | Rin | PRD 2.2 排除推送；若要保留需新增 notify 模块 |
| 友链与可达性检查 | Rin、Monolith | PRD 未列入功能范围 |
| 阅读进度/Reaction/密码锁文章 | Monolith | PRD 未列入 |
| 富文本块编辑器（Portable Text） | EmDash | 本项目以 Markdown 为真源，PRD 6.2.5 明确 |
| 语义检索（Vectorize） | SonicJS | 需要 Vectorize 绑定，PRD 未列入 |
| 邮件平台 | Mailysend | PRD 第 74 行明确不移植 |

**未确认项**：Monolith 的具体页面路由结构未能直接读取仓库源码（`github.com` 在本机被 SSRF 策略拦截），本文对其页面结构的描述来自方案文件的【仓库核查事实】段落，未做独立二次核实。同理 CattoPic、roim-picx、SonicJS 的部分细节以方案文件与官网描述为准。

---

## 5. 验证汇总

| 检查 | 命令 | 本轮结果 |
| --- | --- | --- |
| Worker 类型检查 | `node node_modules/typescript/bin/tsc --noEmit` | EXIT 0 |
| 管理端类型检查 | `cd admin && node ../node_modules/typescript/bin/tsc --noEmit` | EXIT 0 |
| 单元与集成测试 | `node node_modules/vitest/vitest.mjs run` | 9 文件 186 例全通过 |
| Worker 构建 | `wrangler deploy --dry-run` | EXIT 0，172.56 KiB |
| 本地验收脚本 | `bash scripts/verify-local.sh` | 22 项全通过 |
| 浏览器逐页渲染 | headless chrome 遍历 9 个视图 | 全部渲染，无错误提示 |
| 迁移应用 | `wrangler d1 migrations apply cf-blog --local` | 0003 成功，10 条命令 |
