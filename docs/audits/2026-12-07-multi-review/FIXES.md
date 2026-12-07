# 审查后修复执行记录（2026-12-07）

承接 `docs/audits/2026-12-07-multi-review/SUMMARY.md` 的六项目审查结论，按 P0 → P1 → P2 → P3 顺序逐项修复。工作区不是 git 仓库，修改前已整体备份到仓库外的 `_bak-20261207-cf-blog`（排除 `node_modules`、`dist`、`.wrangler`）。

## 验收基线

| 检查 | 修复前 | 修复后 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 | 0（新开 `noUnusedLocals`） |
| `admin npx tsc --noEmit` | 0 | 0（新开 `noUnusedLocals`） |
| `npx vitest run` | 6 文件 / 137 用例 | 9 文件 / 186 用例 |
| `npx vitest run --coverage`（行） | 无覆盖工具 | 84.99% |
| `npx wrangler deploy --dry-run` | wrangler 3 通过 | wrangler 4 通过，识别 `env.ASSETS` |
| `admin npx vite build` | 未接入 | 通过，产物落到 `dist/admin` |
| `npm audit`（根 / admin） | 13 / 2 个漏洞 | 0 / 0 |

## P0 — 上线阻断项

| 编号 | 问题 | 修改位置 | 修改内容 | 状态 |
| --- | --- | --- | --- | --- |
| P0-1 | 会话密钥缺失即放行（fail-open） | `src/lib/auth.ts`、`src/types.ts` | `sessionContext` 增加 `usable`；缺失或占位时 `requireAdmin` 一律 false；dev 绕过只由 `ENVIRONMENT=development` 开启；`verifySession` 改为先验签再解析载荷 | 已完成 |
| P0-1b | 登录无口令 | `src/lib/auth.ts`、`src/routes/admin/index.ts`、`src/types.ts` | 新增 `verifyAdminPassword`（SHA-256(salt+password) + 常量时间比较）与 `loginWithPassword`；新增 `POST /api/admin/logout`；`GET /api/admin/session` 返回 `authorized` | 已完成 |
| P0-1c | 失败登录无限重试 | `src/lib/kv.ts`、`src/lib/auth.ts` | KV 固定窗口计数，15 分钟内 5 次失败后返回 429 | 已完成 |
| P0-1d | 前端无登录入口 | `admin/src/App.tsx`、`admin/src/api.ts` | 新增登录闸门、登录视图、退出按钮；401 时通过自定义事件切回登录视图 | 已完成 |
| P0-2 | `/api/admin/media/*` 绕过鉴权 | `src/routes/media.ts` | `handleMedia` 对媒体前缀先调 `requireAdmin`，未授权返回 401 | 已完成 |
| P0-3 | 管理端产物无托管路径 | `wrangler.toml`、`src/index.ts`、`package.json` | 增加 `[assets]`（`run_worker_first = ["/api/*"]`）与 `env.ASSETS`；`serveAdminAsset` 处理 `/admin` 与 SPA 回退；`deploy` 串联 `build:admin` | 已完成 |
| P0-3b | 绑定占位 ID | `wrangler.toml`、`scripts/provision.ts` | 保留占位但由 provisioning 清单明确替换步骤；`provision.ts` 补齐 secret 清单与口令哈希生成命令 | 部分完成（占位值需真实账号 ID，无法在此环境生成） |
| P0-4 | 预览签名从未校验 | `src/routes/public/index.ts`、`src/services/publish.ts` | 草稿仅在 `verifyPreview` 通过时可访问，响应加 `no-store` 与 `noindex`；密钥缺失时拒绝签发（移除 `preview=dev`）；比较改 `constantTimeEqual` | 已完成 |
| P0-5 | 上传无约束 | `src/routes/media.ts` | 10 MiB 上限（`Content-Length` 前置 + 实际字节二次校验）、MIME 白名单（png/jpeg/gif/webp）、文件头魔数校验、拒绝空文件 | 已完成 |
| P0-5b | 上游错误透传 | `src/routes/media.ts` | 适配器异常只写日志，客户端收到泛化 502 | 已完成 |
| P0-5c | Queue 消息借用 `post_id` 承载 assetId | `src/routes/media.ts`、`src/services/queue.ts`、`src/media/mirror.ts`、`src/db/schema.sql`、`src/db/migrations/0002_media_asset_post_id.sql` | 新增 `media_assets.post_id`；上传用 `X-Post-Id` 声明归属并校验文章存在；镜像任务只从 `payload.assetId` 取资产 | 已完成 |
| P0-6 | 统计接口无限流、`visitorId` 被丢弃、`country` 可伪造 | `src/routes/analytics.ts`、`src/modules/analytics/service.ts` | 单 IP 每分钟 120 次限流；`visitorId` 做 26 小时去重；`country` 只读 `CF-IPCountry` 且校验两位大写 | 已完成 |
| P0-6b | 留言提交无限流 | `src/routes/comments.ts` | 单 IP 10 分钟 5 次限流；模块停用时在提交分支也返回 403 | 已完成 |
| P0-7 | HTML 响应无安全头 | `src/lib/response.ts`、`src/index.ts` | 新增 `securityHeaders`（含 CSP）与 `adminAssetHeaders`（`script-src 'self'`）；所有 JSON/HTML/feed/重定向/媒体响应统一带安全头 | 已完成 |

## P1 — 首个迭代

| 编号 | 问题 | 修改位置 | 修改内容 | 状态 |
| --- | --- | --- | --- | --- |
| P1-1 | 留言与统计模块未接线 | `src/modules/console/embed.ts`、`src/routes/public/index.ts`、`src/render/shared.ts` | 文章页按模块开关注入已审核留言、提交表单与统计 beacon；`ua=` 参数名改为后端读取的 `userAgent=`；新增留言提交脚本与表单样式；`escapeHtml` 改用 `render/shared` 的唯一实现 | 已完成 |
| P1-2 | 编辑器保存清空标签、改写 slug | `admin/src/modules/editor/Editor.tsx`、`src/routes/admin/index.ts`、`src/services/posts.ts` | 编辑器显式回传 `tags`、空 slug 不再提交、保存后回写服务端 slug；`optionalStringArray` 缺失返回 `undefined`；`ensureUniqueSlug` 空值时退回标题 | 已完成 |
| P1-3 | 标签/归档/RSS/sitemap 的 N+1 | `src/services/posts.ts`、`src/routes/public/index.ts`、`src/render/{Feed,Sitemap}.ts` | 新增 `listPublishedWithContent` 单次查询；删除逐篇 `getById` 与 `hasTag`；移除 `buildRss`/`buildSitemap` 的死 `env` 参数 | 已完成 |
| P1-4 | 无路由/鉴权集成测试 | `tests/routes.test.ts`、`tests/p0-sanity.test.ts` | 新增 25 个端到端用例：fail-closed、登录限流、预览签名、重定向、限流、安全头、模块注入、搜索、导出 | 已完成 |
| P1-5 | `provision` 密钥名与代码不符；`/api/admin/export` 不存在 | `scripts/provision.ts`、`scripts/export.ts`、`scripts/backup.ts`、`src/routes/admin/index.ts` | provision 改用 `SESSION_SECRET` 并补口令哈希步骤；新增 `POST /api/admin/export` 与 `POST /api/admin/backup`；导出指南补登录步骤 | 已完成 |
| P1-6 | `redirects`、`searchPosts` 无读取方 | `src/services/redirects.ts`、`src/index.ts`、`src/routes/public/index.ts`、`src/render/SearchPage.ts` | 404 前查询重定向返回 301/302；新增 `/search` 页面与路由 | 已完成 |
| P1-7 | 无 README / CI | `README.md`、`.github/workflows/ci.yml` | 新增部署与开发说明、CI（两次 typecheck + test + admin build + dry-run） | 已完成 |

## P2 — 架构演进

| 编号 | 问题 | 修改位置 | 修改内容 | 状态 |
| --- | --- | --- | --- | --- |
| P2-1 | 重复实现 | `src/lib/{id,crypto,base64,response}.ts`、`src/media/{types,fallbacks,binary,health}.ts`、`src/services/{posts,versions,publish,export}.ts`、`src/modules/comments/service.ts`、`src/media/adapters/s3.ts` | 5 份 `newId`、3 份 `errorResponse`、4 份 provider 白名单、2 份 `readFallbacks`、2 份 HMAC/base64、2 份 `sha256Hex` 收敛为单一实现 | 已完成 |
| P2-1b | 伪常量时间比较 | `src/services/publish.ts` | 改用 `constantTimeEqual`，删除 `expected === preview` 的短路比较 | 已完成 |
| P2-2 | 多步写非原子 | `src/services/posts.ts`、`src/services/versions.ts` | `createDraft`/`updatePost`/`deletePost`/`restoreVersion` 改 `env.DB.batch()`；slug 唯一约束冲突时换后缀重试 | 已完成 |
| P2-2b | 内容未变仍写版本 | `src/services/posts.ts` | 正文与 frontmatter 均未变化时跳过版本快照 | 已完成 |
| P2-3 | 队列语义 | `src/services/queue.ts`、`src/index.ts`、`src/media/mirror.ts` | 未知 kind 抛错；删除连字符别名；逐条 `ack()`/`retry()`；镜像重试上限 5 次；`fetch` 加 `AbortSignal.timeout` | 已完成 |
| P2-3b | 缓存重建顺序隐患 | `src/services/cache.ts`、`src/services/queue.ts` | 重建先读 D1 再删缓存；`feed:` 移出重建前缀；cron 顺序改为「健康检查 → 重建」 | 已完成 |
| P2-4 | `.tsx` 名实不符 | `src/render/{ArticlePage,ListPage}.ts` | 改名为 `.ts`；`tsconfig` 增加 `noUnusedLocals` 并清理死符号 | 已完成 |
| P2-5 | 配置双真源 | `src/types.ts`、`wrangler.toml`、`.dev.vars.example`、`tests/helpers.ts` | 删除无读取方的 `FALLBACK_PROVIDERS`、`ADMIN_SESSION_SECRET`；`settings.ts` 导出唯一缓存写入与 `normalizeReviewMode`；`reviewMode` 键纳入 `CONFIG_KEYS` | 已完成 |
| P2-5b | 跨文章回退越权 | `src/services/versions.ts`、`src/routes/admin/index.ts` | `restoreVersion` 增加 `expectedPostId` 校验，不一致返回 400 | 已完成 |
| P2-6 | 依赖与供应链 | `package.json`、`admin/package.json`、`LICENSE`、`docs/supply-chain/` | wrangler 4.171、vitest 4.1、vite 7.3、plugin-react 5.2、workers-types 5.x、显式 esbuild；补 MIT LICENSE、SBOM 与审计记录 | 已完成 |
| P2-7 | 文档漂移 | `docs/architecture.md`、`docs/operations.md`、`docs/media-adapters.md`、`docs/execution-plan.md`、`docs/执行记录.md` | 分派顺序、模块边界、assets 托管、预览校验、限流、响应格式与 health 返回按实现修订 | 已完成 |

## P3 — 渐进改进

| 编号 | 问题 | 修改位置 | 修改内容 | 状态 |
| --- | --- | --- | --- | --- |
| P3-1 | 管理端零样式、无空/错/加载态 | `admin/src/admin.css`、`admin/src/main.tsx`、`admin/src/ui/State.tsx`、六个模块组件 | 新增唯一样式表（含深色模式与移动端断点）、错误边界、统一的加载/空/错误组件 | 已完成 |
| P3-2 | 管理端中文错误文案 | `admin/src/api.ts` | 新增 `translateMessage` 映射表与 `errorText`，覆盖鉴权、上传、校验类消息 | 已完成 |
| P3-3 | 发布/删除/回退无 UI 入口 | `admin/src/modules/posts/PostList.tsx`、`admin/src/modules/editor/Editor.tsx` | 列表增发布/下架/删除（删除加不可逆确认）；编辑器增版本回退（含确认） | 已完成 |
| P3-4 | 编辑器丢稿 | `admin/src/modules/editor/Editor.tsx`、`admin/src/App.tsx` | 未保存时导航与返回列表均弹确认 | 已完成 |
| P3-5 | 留言长度无上限、邮箱进公开列表、可对草稿留言 | `src/routes/comments.ts`、`src/modules/comments/service.ts` | 昵称 64 / 邮箱 254 / 正文 5000 上限；公开端点剔除 `author_email`；仅已发布文章可留言；父留言须同文章 | 已完成 |
| P3-6 | Markdown 属性无二次转义 | `src/render/markdown.ts` | 新增 `escapeAttr`，`src`/`alt`/`href` 再做一层转义；行内代码占位符提为具名常量 | 已完成 |
| P3-7 | 迁移脚本伪造 R2 位置 | `scripts/import-bloath.ts` | 历史 URL 的 `provider_key` 置空、健康为 unknown，避免健康检查探测不存在的对象 | 已完成 |
| P3-8 | 伪测试 | `tests/services.test.ts` | 「占位密钥 → `preview=dev` 通过」改为断言拒绝签发与常量签名不被接受 | 已完成 |
| P3-9 | 无覆盖率数据 | `package.json`、`tests/queue.test.ts`、`tests/lib.test.ts`、`tests/modules.test.ts` | 引入 `@vitest/coverage-v8` 与 `test:coverage`；补队列/cron/加密工具/跨文章回退/邮箱泄露用例，行覆盖 84.99% | 已完成 |

## 未解决项与原因

| 项 | 状态 | 原因 |
| --- | --- | --- |
| `wrangler.toml` 的 `database_id` / KV `id` 占位 | 未解决 | 需要真实 Cloudflare 账号执行 `wrangler d1 create` 与 `wrangler kv namespace create`；本环境无凭据 |
| 生产环境 secrets 注入 | 未解决 | 需要账号权限执行 `wrangler secret put`；已在 README 与 `scripts/provision.ts` 写明步骤 |
| D1 `PRAGMA foreign_keys` 默认行为 | 未验证 | 需真实 D1 实例验证；当前 `deletePost` 已显式批量删除正文、版本、留言，不依赖级联 |
| `src/routes/media.ts` 直接读写 D1 | 遗留 | 抽 repository 属结构性改动，影响面大，建议单独迭代 |
| `src/routes/admin/index.ts`（565 行）/`posts.ts`（500 行）超阈值 | 遗留 | 拆分属重构，与本次缺陷修复分离，避免改动边界失控 |
| CSP 的 `'unsafe-inline'`（前台） | 折中 | 前台留言表单与统计 beacon 以内联脚本注入；改 external + nonce 需同步改模板与构建，列入后续 |
| `formatDate` 硬编码 +8 小时 | 保留 | 现有实现已通过测试、零依赖；改动只在需要真实时区语义时进行 |
| `ADMIN_PASSWORD_HASH` 使用单轮 SHA-256 | 折中 | Workers 无 PBKDF2 内置实现；已在文档要求口令强度与限流配合，后续可换 scrypt 库 |
| 无状态会话无法服务端吊销 | 已知限制 | 签名 Cookie 的固有性质；退出通过清空浏览器 Cookie 实现，如需强制吊销需引入会话表 |
| 真实 Cloudflare 端到端验证 | 未执行 | 无账号；已用 `wrangler deploy --dry-run` 与内存 mock 覆盖配置与逻辑层 |
