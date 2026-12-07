# cf-blog 运维手册（管理端与内置模块）

> 适用范围：G4「管理端与内置模块」。技术栈 Cloudflare Workers + D1 + KV + R2 + Queues；管理端为 Vite + React 单页应用，构建产物落到 `dist/admin`，由 Worker 静态托管（静态托管接入属 G5，本阶段先产出构建产物）。
> 范围边界：仅移植留言与访问统计；不实现推送、来信、音乐源、多博客统计，也不设对应入口。

---

## 1. 管理端使用

### 1.1 登录与会话
- 管理入口：`/admin/`（静态资源，需 G5 托管接入后可见）；API 前缀 `/api/admin/*`。
- 会话采用 HMAC-SHA256 签名 Cookie `cf_blog_admin_session`，载荷为 `{sub, exp}`，有效期 12 小时，`HttpOnly + Secure + SameSite=Lax`。
- 生产：`wrangler secret put SESSION_SECRET` 注入真实密钥后必须登录（`POST /api/admin/login` 获取 Cookie）。
- 开发：若 `SESSION_SECRET` 缺失或为 `__CHANGE_ME__`，进入 dev 绕过模式，`requireAdmin` 直接放行；`GET /api/admin/session` 会返回明确提示。生产严禁使用占位密钥。

### 1.2 菜单与功能
| 菜单 | 能力 | 主要接口 |
|---|---|---|
| 文章 | 状态筛选、新建、编辑跳转 | `GET/POST /api/admin/posts` |
| 编辑器 | Markdown 编辑、保存、发布、签名预览 | `/api/admin/editor/save|publish|preview` |
| 媒体 | 列表与上传（上限 10 MiB，仅 png/jpeg/gif/webp），展示稳定 URL `/m/:assetId` | `/api/admin/media/list|upload`（media 路由内自行鉴权） |
| 登录 | 管理员口令登录、退出、会话检查 | `POST /api/admin/login`、`POST /api/admin/logout`、`GET /api/admin/session` |
| 留言 | 状态筛选、通过/隐藏/删除 | `/api/admin/comments[/action/id]` |
| 统计 | 近 30 天概览：趋势/热门页面/来源/设备 | `GET /api/admin/analytics` |
| 设置 | 模块开关、站点信息、媒体 provider | `/api/admin/settings/modules|site|media` |

### 1.3 发布流程
1. 编辑器填写标题、Markdown 正文，点击「保存」→ `PostService.createDraft/updatePost` 生成版本快照。
2. 点击「预览」→ `editor/preview` 返回 HMAC 签名 URL（`/posts/:slug?preview=<sig>`），新窗口打开；公开路由调用 `PublishService.verifyPreview` 校验，通过后以 `Cache-Control: no-store` 与 `noindex` 返回；草稿不进入公开列表/RSS/sitemap。`PREVIEW_SIGNING_SECRET` 缺失时拒绝签发。
3. 点击「发布」→ `PublishService.publishPost` 将状态置为 `published`，并写入 `publish_jobs` 三类任务 `render_cache`、`export_markdown`、`refresh_feeds`，逐一投递 `PUBLISH_QUEUE`。
4. 「下架」= draft，「归档」= archived，均不发任务。
5. 版本列表/回退：`GET /api/admin/posts/:id/versions`、`POST /api/admin/posts/:id/restore`；回退生成新版本记录，不删历史。

---

## 2. 模块开关

- 配置真源为 D1 `settings` 表，KV 以 `settings:all` 缓存 300 秒；`setSetting` 写 D1 后立即刷新 KV。
- 键：`modules.comments.enabled`、`modules.analytics.enabled`（布尔），`modules.comments.review_mode`（`"manual"` 默认 / `"auto"`）。
- 关闭只隐藏公开入口、停止采集，历史留言与统计数据保留不删除。
- 环境变量兜底：`COMMENTS_ENABLED` / `ANALYTICS_ENABLED` 字符串为 `"false"` 时默认关闭，D1 配置优先。

---

## 3. 留言审核

- 访客提交：`POST /api/comments`；模块停用返回 403（`code:40300`）。
- 初始状态：`review_mode=auto` → `approved`；否则 `pending`。
- 公开读取：`GET /api/comments?postId=...` 仅返回 `approved`。
- 管理动作：`approve` → approved；`hide` → spam；`delete` → deleted（均为逻辑状态变更，不物理删除）。
- 数据表中的 `parent_id` 支持楼中楼；前台由 `src/modules/console/embed.ts` 注入：`injectCommentsHtml` 把已审核留言与提交表单写入 `<div id="comments"></div>` 锚点，`injectAnalyticsTag` 写入统计 beacon。两者由 `src/routes/public/index.ts` 按模块开关调用，模块停用时锚点保持为空。
- 提交限流：同一 IP 10 分钟内最多 5 次，超出返回 429。

---

## 4. 统计口径

- PV = 一次有效公开页浏览；写入 `visits` 明细并按 `(day,path,country,device)` upsert `visit_daily`。
- 排除规则（不计）：路径为 `/admin` 前缀、`/m/` 前缀、`/api/` 子串、带 `preview=` 参数、爬虫 UA（含 bot/crawler/spider/curl/wget 等关键字）。
- 设备由 UA 推断：mobile / tablet / desktop / unknown；来源归域名，空来源记 `direct`；国家取 `?country=` 或 `CF-IPCountry` 头。
- 采集入口：`POST|GET /api/analytics/track`，`path` 必填；`injectAnalyticsTag(html)` 可向 `<span data-analytics></span>` 锚点注入 beacon 脚本。
- 聚合窗口为最近 30 天；`aggregate()` 返回 `{days, topPaths, referers, devices}`。UV 仅保留匿名 `visitorId` 字段占位，MVP 不跨请求去重。

---

## 5. Secrets 注入与占位规则

| 变量 | 用途 | 注入方式 |
|---|---|---|
| `SESSION_SECRET` | 管理会话 HMAC 签名 | `wrangler secret put SESSION_SECRET` |
| `PREVIEW_SIGNING_SECRET` | 草稿预览签名 | `wrangler secret put PREVIEW_SIGNING_SECRET` |
| `GITHUB_TOKEN` | 图床写入 | `wrangler secret put GITHUB_TOKEN` |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | S3 备用后端 | `wrangler secret put ...` |
| `SITE_ORIGIN` | 绝对 URL 拼接基准 | `[vars]` 非敏感变量 |

- 仓库只保留 `.dev.vars.example` 模板，占位格式 `__CHANGE_ME__`，示例域名 `https://example.invalid`。
- 管理端设置页对密钥只显示「已配置 / 未配置」，不返回明文；更新请求中携带的密钥字段一律忽略。
- 预览与管理鉴权在密钥缺失/占位时走 dev 放行并返回明确提示，仅允许本地开发使用。

---

## 6. 部署说明

1. 资源 provisioning：`wrangler d1 create cf-blog`、`wrangler kv namespace create cf-blog-kv`、`wrangler r2 bucket create cf-blog`、`wrangler queues create cf-blog-publish`，将返回的 id 填回 `wrangler.toml` 占位处。
2. 初始化数据库：`wrangler d1 execute cf-blog --file=src/db/migrations/0001_init.sql`。
3. 注入 secrets（见第 5 节）；本地开发复制到 `.dev.vars`。
4. 构建管理端：
   ```bash
   cd admin && npm install && npm run build
   ```
   产物输出至 `dist/admin`（`base: "./"`，可挂在任意子路径）。
5. 部署 Worker：`npm run deploy`（根目录）。
6. 验证：`GET /health` 返回 `{code:0,data:{status:"ok"},message:"ok"}`；登录管理端完成「写→存→发布→预览」闭环；关闭留言/统计后公开入口按规则显隐；确认无推送/来信/音乐源/多博客入口。
7. 管理端由 `[assets]` 绑定托管：`npm run deploy` 会先构建 `dist/admin` 再部署，`/admin` 及其子路径由 assets 返回，未命中的子路径回退到 `index.html`（支持 hash 路由刷新）。

---

## 7. 接口约定速查

- 成功：`{code:0, data:<非 null>, message:"ok"}`；失败：`jsonError(message, status, code)`，业务码为数字（默认 `status*100`）。
- 路由分派顺序（`/health` 之后）：`handleAdmin` → `handleComments` → `handleAnalytics` → `handleMedia` → `handlePublic` → 404。
- 媒体路由不被管理端重复处理：`/api/admin/media/*` 由 `src/routes/media.ts` 负责。
- 所有时间字段 ISO 8601 UTC；展示时区 `Asia/Shanghai`，存储层不做偏移。
