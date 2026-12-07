# cf-blog 六项目审查汇总（2026-12-07）

> 调度方式：根代理统一分发 6 个子代理，逐项独立审查，本文件汇总。
> 基线事实（根代理实测，非子代理自述）：
> - `npx tsc --noEmit` → exit 0；`npx vitest run` → 6 文件 / 137 用例全过（3.15s）；`wrangler deploy --dry-run` → exit 0
> - 非 git 仓库，无 commit hash，全部结论绑定「工作区快照」
> - 源码 38 个 `.ts/.tsx`（src）+ admin/src 10 个 + scripts 7 个 + tests 6 个；`src/` 约 6.9k 行
> - 项目根无 README、无 LICENSE、无 CI

## 一、逐项目结论

### 1. /architecture-review-assistant — 架构一致性审查

**审查结论**：健康度低，裁决「立即重构」。骨架分层真实（services 不构造 Response、render 零框架、media 走工厂），但存在职责上浮/下沉并存、文档基线漂移、事务缺失。

**主要发现**
- P0 fail-open 鉴权：`src/lib/auth.ts:45-49`（`SESSION_SECRET` 空或占位即 `devBypass=true`）→ `:261-264` `requireAdmin` 返回 `true`
- P0 正文直出：`src/render/ArticlePage.tsx:56-58` `rendered_html` 无二次校验直入；`src/render/markdown.ts:56,59` 属性值未二次转义
- P0 契约偏离：`src/index.ts:53-55` `/health` 返回 `{status:"ok"}`，与 `docs/execution-plan.md:13` 约定的 `{code:0,...}` 不符；`/api/admin/login` 无口令（`src/routes/admin/index.ts:493-496`）
- P1 职责错位：`reviewMode` 校验在路由层硬编码（`src/routes/admin/index.ts:386-388`），与 `src/modules/comments/service.ts:15` 常量各写一遍；`isModuleEnabled` 在 `src/routes/comments.ts:74` 与 `src/modules/comments/service.ts:139` 双份判定
- P1 文档边界表漏列：`docs/architecture.md:44-52` 未列 `routes/{comments,analytics,media}.ts`、`src/modules/*`、`services/publish.ts`、`admin/` 整层
- P1 事务缺失：`src/services/posts.ts:221-243`（4 次 run）、`:341-360`（5 次）、`deletePost:375-382`（3 次）无 `DB.batch()`；`schema.sql` 有 `ON DELETE CASCADE` 但全仓无 `PRAGMA foreign_keys`
- P1 路由零集成测试：`grep handleRequest tests/` → 0

**改进建议**：鉴权改 fail-closed（dev 绕过仅由显式 `ENVIRONMENT` 开启）；`/health` 与文档二选一对齐；多步写改 `env.DB.batch()`；补 4 行文档边界；补 `tests/routes.test.ts`（≥12 例覆盖 401/404/模块停用）。

**需补充信息**：`/api/admin/login` 是否保留「无口令签名」语义；是否要求 Cloudflare Access 前置；`rendered_html` 信任来源（单用户 or 多人协作）。

> 注：该子代理评分段自相矛盾（先扣到 −12 归 0，又折算出 33/100），本汇总不采信其分数，只采信其带行号的发现。这些发现经根代理逐条复核成立。

---

### 2. /code-reuse-ladder — 代码复用阶梯

**审查结论**：7 步阶梯逐级推进，Step 2/3/4 共命中 13 处，Step 7 仅 3 处合理保留。关键纠偏：`.tsx` 并非 React（全仓 `grep react src/` 零命中）。

**主要发现**
- 5 份字节级相同的 `newId`：`src/services/posts.ts:98-100`、`versions.ts:31-33`、`publish.ts:31-33`、`src/modules/comments/service.ts:60-62`、`export.ts:217`（根代理已 grep 复核：5 处逐字相同）
- 3 份 `errorResponse`：`src/routes/admin/index.ts:63-67`、`comments.ts:22-26`、`analytics.ts:22-26`
- 4 份 provider 白名单：`src/media/stable-url.ts:29`、`mirror.ts:17`、`routes/media.ts:31`、`health.ts:38-41`
- 2 份逐行同构的 `readFallbacks`：`src/media/stable-url.ts:62-83` ↔ `mirror.ts:67-88`
- 2 份 base64url/HMAC：`src/lib/auth.ts:69-127` ↔ `src/services/publish.ts:41-76`；且 `publish.ts:197-200` 是**伪常量时间比较**（`expected === preview` 字符串比较），应复用 `src/lib/auth.ts:136` 的 `constantTimeEqual`
- `src/media/binary.ts:45` 已导出 `sha256Hex`，`src/media/adapters/s3.ts:96-102` 却另写一份
- `src/routes/media.ts:95-100` `apiSuccess` 绕过 `src/lib/response.ts:43` `json()`
- 死模块：`src/modules/console/embed.ts` 全仓 0 引用（根代理已复核）；其 `:23-30` `escapeHtml` 与 `src/render/shared.ts:65` 重复
- 死参数：`src/render/Feed.ts:65`、`Sitemap.ts:19` 的 `env` 形参只 `void env`

**改进建议**：HIGH — 抽 `src/lib/id.ts`、`jsonFromError` 归 `lib/response.ts`、provider 白名单归 `src/media/types.ts`、合并 `readFallbacks`、`embed.ts` 二选一决策；MEDIUM — 抽 `src/lib/crypto.ts` 统一 HMAC/base64、`publish.ts` 改用 `constantTimeEqual`、`.tsx` 改 `.ts`；LOW — `formatDate` 保持现状但把 `8*3600*1000` 提取为具名常量。

**需补充信息**：无 `coverage` 配置，无法按「覆盖率 ≥80%」定量判复用安全性；`embed.ts` 是「待接入」还是「已废弃」；`@types/node ^26.6.11` 真实性未联网核实。

---

### 3. /comprehensive-code-review — 综合代码审查（SPEAR + OWASP）

**审查结论**：**🔴 BLOCK**。加权 20/100（S 1/10、P 4/10、E 3/10、A 2/10、R 2/10；算式 `(1×3)+(4×2)+(3×2)+(2×1.5)+(2×1.5)=23`，按满分 117 归一化）。43 个问题：CRITICAL 4 / MAJOR 14 / MINOR 15 / NIT 10 / Question 6。

**主要发现（CRITICAL，均经根代理复核成立）**
- C-01 `POST /api/admin/login` 无口令即签发会话：`src/routes/admin/index.ts:493-496` + `src/lib/auth.ts:198-211`；`admin/src` 无任何 login 调用（grep 0）
- C-02 `/api/admin/media/*` **完全绕过鉴权**：`src/routes/media.ts` 全文无 `requireAdmin`（grep 0）；`src/routes/admin/index.ts:489-491` 以 `return null` 主动让位
- C-03 密钥缺失 fail-open：`src/lib/auth.ts:45-49` / `:154-158` / `:261-264`
- C-04 预览签名从未校验：`PublishService.verifyPreview` 仅被 `tests/services.test.ts` 引用，`src/` 内 0 调用；`src/routes/public/index.ts:142-150` 不读 `?preview=`

**高价值 MAJOR**
- M-S1/M-S2/M-S3 上传无大小上限、信任客户端 `file.type`、无魔数校验（`src/routes/media.ts:150-193`）
- M-S4 统计 beacon 无任何限流，每次 2 条 D1 写；`visitorId` 被 `void` 丢弃（`src/modules/analytics/service.ts:173`）
- M-S5 HTML 响应无任何安全头（全仓 `content-security|x-frame|x-content-type` grep 0）
- M-E1 上游原始错误透传客户端（`src/routes/media.ts:181-184`、`adapters/github.ts:127-132`）
- M-P1/M-P2 标签页与 RSS 的 N+1（`src/routes/public/index.ts:152-205`）
- M-R1 镜像重试无上限无退避（`src/media/mirror.ts:201-210`）
- M-R2 `rebuildCaches` 含 `settings:` 前缀，`media:health:*` 依赖执行顺序（`src/services/cache.ts:16-21,112-143`）
- M-R3 `handlePublishJob` 未知 kind 仅 `console.warn` 后正常返回（消息被静默丢弃，`src/services/queue.ts:92-113`）
- M-A2 `scripts/provision.ts:69` 要求 `ADMIN_SESSION_SECRET`，而代码只读 `SESSION_SECRET`；`scripts/export.ts:58`、`backup.ts:78` 让用户调 `/api/admin/export`，该路由不存在（根代理已 grep：`src` 0 命中）
- m-10 伪测试：`tests/services.test.ts:237-242` 把「占位密钥 → `preview=dev` 通过」固化为期望值
- m-13 `restoreVersion` 不校验 `version.post_id` 与路径 `:id` 一致（`src/services/versions.ts:97-136`）
- m-08 公开评论列表返回 `author_email`（`src/modules/comments/service.ts:70-81`）

**改进建议**：P0 — 登录口令+限流、media 路由前挂 `requireAdmin`、fail-closed、接通 `verifyPreview`、上传白名单+字节上限、统计限流、统一安全头；P1 — 错误泛化、`DB.batch()`、镜像重试上限+`AbortSignal.timeout`、评论长度上限与状态校验、N+1 改 JOIN、修正 provision/export 契约；P2 — `embed.ts` 接线、单一鉴权网关、缓存键空间拆分、kind 常量约束、admin 登录页；P3 — 修伪测试、合并常量、`.tsx` 改名、精简 JSDoc。

**需补充信息**：是否已有 Cloudflare Access / Rate Limiting 账号级防护（若有，C-01/C-02/M-S4 暴露面收窄，但代码缺陷仍成立）；预览链接是否需过期语义；D1 是否默认开启外键。

**做得好（保留项）**：SQL 全参数化（`grep "prepare(\`"` 无值拼接）；Markdown 先转义再替换标记 + 协议白名单；HMAC + `HttpOnly/Secure/SameSite` + 常量时间比较；适配器配置缺失即抛错不静默；S3 SigV4 手写完整；admin 前端 0 处 `dangerouslySetInnerHTML`。

---

### 4. /prelaunch-risk-review — 上线前风险评估

**审查结论**：**阻断放行**。8 维度中：需求符合性 ⚠️、幻觉产物 ✅（撤回主代理早期的漏检误判）、安全 ❌、依赖 ⚠️、错误处理 ⚠️、代码卫生 ⚠️、测试证据 ⚠️、部署 ❌。

**8 个阻断项**
- B1 fail-open 鉴权（`src/lib/auth.ts:47,156,262-264`）
- B2 管理端静态产物无托管：`wrangler.toml` 无 `[assets]`/`[site]`，`src` 无 `env.ASSETS`，`dist/` 被 `.gitignore:3` 排除 → `/admin/` 必 404（根代理已复核）
- B3 占位绑定：`wrangler.toml:39,44` 的 `REPLACE_WITH_D1_ID` / `REPLACE_WITH_KV_ID`
- B4 上传零防护（同 C 项目 M-S1~S3）
- B5 登录无凭据（同 C-01）
- B6 预览签名为死代码（同 C-04）
- B7（**根代理予以下修**）原报告称「上传投递 `publish_jobs` 触发 FK 失败 → 500」。复核：`publish_jobs` 的 D1 写入仅 `src/services/publish.ts:108`，入参为真实 `post.id`；`src/routes/media.ts:213` 只 `PUBLISH_QUEUE.send` 不落库。故「上传 500」不成立。**成立的残项**：Queue 消息用 `post_id: assetId` 借用文章字段语义（`src/routes/media.ts:216`），属契约污染
- B8 `[vars]` 与 secret 同名风险（`wrangler.toml:12-20` vs `:24-30`）——未在本机复现，标为「需确认」

**其它高价值发现**
- 编辑器保存**静默清空标签**（根代理已完整复核并确认）：`admin/src/modules/editor/Editor.tsx:54,68,82` 不传 `tags` → `src/routes/admin/index.ts:239` 兜底 `tags: []` → `src/services/posts.ts:164-166` 以 `!== undefined` 覆盖 → 每次保存/预览/发布都把 `frontmatter_json.tags` 写空。`tests/services.test.ts:114-128` 因显式传 `tags` 而掩盖此缺陷
- `Editor.tsx` 保存/预览/发布路径不传 `frontmatter`，同类覆写风险
- 依赖：`npm audit` 13 个（2 critical：vitest/tinypool）；`--omit=dev` 为 0（零运行时依赖）；wrangler 3.114.17 → 4.171.0 已过期；`@cloudflare/workers-types 4.20260702.1` 与 `workerd 1.20250718.0` 不匹配
- 无 SBOM / LICENSE / CI；无灰度回滚预案；`COMMENTS_ENABLED/ANALYTICS_ENABLED` 默认 true

**改进建议**：P0 — fail-closed、`[assets]` 接入 + `/admin/*` 回退 index.html、替换绑定 ID、上传加固、登录口令、接通预览、清理 Queue 消息字段语义、隔离 secret 与 vars；P1 — 修 tags 覆写、Queue 逐条 ack/retry、N+1 治理、接线留言/统计、依赖升级、SBOM、CI；P2 — 补 auth/SSR/queue 测试、留言限流、redirects 接入、更正 `docs/architecture.md:44,71`、`docs/operations.md:28,92`、`docs/media-adapters.md:208,235`。

**未验证项**：无真实 Cloudflare 资源端到端验证；S3/GitHub 真实 API 未调用；无真实覆盖率；无 DAST；admin 构建产物未在浏览器打开。

---

### 5. /hai-razor — 概念存在必要性（奥卡姆剃刀）

**审查结论**：keep core / merge some / defer some / delete some / replace some / prove first some。核心内容内核与「D1 真源」应保留；多类概念是「只有名字没有调用方」。

**主要分类（均带行号，根代理已抽验零引用项）**
| 概念 | 裁决 | 依据 |
|---|---|---|
| `src/modules/console/embed.ts` | **Delete** | 3 个 export 全仓 0 引用（复核成立） |
| `src/render/ArticlePage.tsx:67-68` 空锚点 | **Delete** | 唯一注入方已被证伪 |
| `src/services/search.ts` | **Prove first** | `searchPosts` 仅定义处 1 处（复核成立：`src/routes`、`admin/src` 均 0） |
| `post_media` 表 | **Defer** | `src`/`scripts` 仅出现在 schema 与 migration（复核成立） |
| `redirects` 表 | **Prove first** | 无读取方 |
| `visits` 表 | **Merge** 进 `visit_daily` | 仅承载 referer 维度 |
| `publish_jobs` / `backups` / `posts.current_version_id` | **Prove first** | 有写无读（`current_version_id` 仅 `versions.ts:128` 写，无读取点，复核成立） |
| `FALLBACK_PROVIDERS` var | **Delete** | 运行时不读，真源是 `media.fallback_providers`（复核成立） |
| `ADMIN_SESSION_SECRET` | **Delete** | 仅 `types.ts:65` 声明 + `provision.ts:69` 提示，无代码读取（复核成立） |
| `site.*` / `COMMENTS_ENABLED` / `ANALYTICS_ENABLED` 双写 | **Merge** 为 D1 唯一真源 | `wrangler.toml:13-20` 与 `schema.sql:136-143` 并存 |
| `src/render/*.tsx` | **Replace** 为 `.ts` | 不用 JSX |
| `rendered_html` 双写 | **Replace** 为单一写入方 | `ArticlePage.tsx:56` 回落路径产出未渲染 markdown |
| `modules/` 独立命名空间 | **Merge** 进 `src/services/` | `modules/*` 反向依赖 `services/settings`，边界不成立 |
| `media_assets.width/height/caption`、`comments.author_email/parent_id` | Defer / Prove first | 无消费方 |

**改进建议**：低风险先砍（`embed.ts`+死锚点、`base64ToBytes`、两个死变量、`cache.ts` 的 `feed:` 前缀回填段、两份 `readFallbacks`）→ Replace（`.tsx`→`.ts`、`rendered_html` 单写、`modules/` 合并、**补回 `requireAdmin`**）→ Prove first（`search`/`redirects`/`publish_jobs`/`backups`/`current_version_id` 等各自证明消费者）。

**必须保留的复杂度**：D1+KV+R2 三层、`stable-url` 302 机制、`factory`+适配器接口、`requireAdmin` 统一鉴权（**当前被误切**）、`draft/published/archived` 状态机、slug 唯一约束、`media:health` KV、queue 4 类 kind + cron、`visit_daily`、`AppError.status/code` 契约。

---

### 6. /product-professor — 产品与代码库审计

**审查结论**：**评级 D（近 F）**。Overall 44/100、Launch Readiness 42/100、True Score 38/100、AI 生成感 8/10、抱怨严重度 9/10。判定：「各自单元测试全绿、系统拼不起来」的 AI 流水线产物。

**评分**：Product clarity 35、Core functionality 40、UX 28、Visual polish 30、Architecture 62、Security 45、Performance 60、Reliability 55、Feature completeness 38、Launch 20。

**主要发现**
- P0-1 管理端产物无托管（同 B2，根代理已复核）
- P0-2 管理端无登录入口（`grep api/admin/login admin/src` 0 命中）→ 生产环境下 5 个面板全是 `Unauthorized` 红字且无路可走
- P0-3 前台留言无入口：`ArticlePage.tsx:67` 空 div + `embed.ts` 0 引用（复核成立）
- P0-4 统计 beacon 从未注入 → 统计面板恒空
- P0-5 `/api/admin/media/*` 绕过鉴权（同 C-02）
- P1-1 预览必 404（同 C-04）
- P1-2 **管理端零 CSS**：`admin/src` 用 21 处 `className`，但 `admin/` 与 `src/` 下 **0 个 .css 文件**、`admin/index.html` 无 `<style>`、无 `style=`（根代理已复核）
- P1-3 **slug 静默改写**（根代理复核并加深）：`Editor.tsx:18` 初值 `""`、`:54` 每次都传 `slug`、`:55` 不 `setSlug(saved.slug)`；`src/services/posts.ts:189` 的 `slugify("") || post-${uuid.slice(0,8)}` → **每保存一次就换一个 URL**，中文标题永远拿不到语义 slug，旧链接失效
- P1-4 每次保存必插版本快照，预览/发布也先 save → 版本噪音无上限
- P1-5 搜索 0 引用（同 razor）
- P1-6 `/api/admin/export` 不存在（同 M-A2）
- P1-7 无 README / LICENSE / CI / `build:admin` 脚本
- P2 全表扫 10000 + N+1；评论无频率限制、可写草稿文章；编辑器无未保存保护；`SITE_ORIGIN=https://example.com`
- P3 `formatDate` 硬编码 +8h；`requireString` 不 trim；`GET /api/admin/session` 前端未用；无空/加载态

**改进建议（按影响力）**：① media 路由挂 `requireAdmin`（5 行级，风险收益最高）；② 管理端可访问 + 登录屏 + 401 跳转；③ 接线留言/统计注入；④ 修预览校验；⑤ 补 ~150 行 `admin.css`；⑥ 修 slug 回填与 `ensureUniqueSlug` 空值兜底；⑦ 版本去噪；⑧ README + `build:admin` + CI；⑨ 空/错/加载态与中文错误文案；⑩ 注释与实现对齐、`docs/执行记录.md` 增「已知遗留 P0」。

**跨文件契约对齐结果**：13 条前端调用中有 11 条通、2 条从未被调用（`login`、`session`）；`restore` 有封装无 UI；`export` 文档承诺但后端无。

**需补充信息**：静态托管与留言前台渲染是「验收遗漏」还是「有意后置」；`/api/admin/export` 是补接口还是改脚本；生产是否真配 `SESSION_SECRET`；默认 `DEFAULT_PROVIDER=github` 的策略意图；中文 slug 策略（允许中文则需 301）。

---

## 二、跨项目共性问题

| # | 共性问题 | 提出方 | 严重度 | 关键证据 |
|---|---|---|---|---|
| 1 | **fail-open 鉴权**：密钥缺失/占位即全放行 | 架构、综合、上线、剃刀 | P0 | `src/lib/auth.ts:45-49,154-158,261-264` |
| 2 | **`/api/admin/media/*` 完全未鉴权** | 综合、上线、产品、剃刀 | P0 | `src/routes/media.ts:250-268` 无 `requireAdmin`；`src/routes/admin/index.ts:489-491` 主动让位 |
| 3 | **登录无口令 + 前端无登录屏** | 架构、综合、上线、产品 | P0 | `src/routes/admin/index.ts:493-496`；`admin/src` grep 0 |
| 4 | **管理端产物无托管路径** | 上线、产品 | P0 | `wrangler.toml` 无 `[assets]`；`src/index.ts` 无静态分支 |
| 5 | **预览签名死代码，预览必 404** | 综合、上线、产品、复用 | P0 | `verifyPreview` 仅测试引用；`src/routes/public/index.ts:142-150` |
| 6 | **`embed.ts` 未接线 → 留言/统计前台不可用** | 复用、上线、产品、剃刀 | P0/P1 | `src/modules/console/embed.ts` 0 引用；beacon 参数 `ua=` vs `userAgent` 不一致 |
| 7 | **重复实现 4 族**（`newId`×5、`errorResponse`×3、provider 白名单×4、`readFallbacks`×2） | 架构、复用 | P2 | 见第 2 节 |
| 8 | **编辑器保存静默破坏数据**（清空 tags、改写 slug） | 上线、产品 | P1 | `admin/src/modules/editor/Editor.tsx:18,54,55`；`src/routes/admin/index.ts:239`；`src/services/posts.ts:164-166,189` |
| 9 | **N+1 全表扫**（标签页/归档/sitemap/RSS） | 综合、上线、产品 | P1 | `src/routes/public/index.ts:152-205`，`SCAN_LIMIT=10000` |
| 10 | **文档漂移系统性存在**（文档宣称 > 实现） | 架构、上线、产品、剃刀 | P1 | `docs/architecture.md:44,71`；`docs/operations.md:28,50,92`；`docs/执行记录.md` 全 ✅ |
| 11 | **零路由集成测试 / admin 零测试 / 无覆盖率** | 架构、综合、上线、产品 | P1 | `grep handleRequest tests/` 0；无 `coverage` 配置 |
| 12 | **无 README / LICENSE / CI / SBOM** | 上线、产品 | P2 | 根目录与 `.github` 检查 |
| 13 | **死配置双真源**（`[vars]` vs D1 settings，含两个完全无读取的变量） | 剃刀、复用 | P2 | `FALLBACK_PROVIDERS`、`ADMIN_SESSION_SECRET` |

## 三、结论冲突与裁定

| 冲突 | 甲方观点 | 乙方观点 | 根代理裁定 |
|---|---|---|---|
| **`embed.ts` 怎么办** | 复用阶梯/产品派：**接线上**（有这个能力就该让它工作，PRD 6.5.9 要求前台留言入口） | 剃刀派：**Delete**（0 引用 = 想象需求） | **接线**。理由：`ArticlePage.tsx:67` 已预留锚点、`routes/comments.ts` 与 `modules/comments/service.ts` 245+85 行已实现并被管理端真实消费，PRD 明文要求前台入口。剃刀派「删」的前提是「无真实需求」，而 PRD 该条需求存在。**但必须先修 `ua=`→`userAgent=` 参数名不一致**（`embed.ts:83` vs `routes/analytics.ts:70`），否则接线后 UA 仍丢失。 |
| **`src/modules/` 命名空间** | 剃刀派：Merge 进 `src/services/` | 其余未提及 | **暂不合并**。`modules/*` 被 `src/routes/{admin,comments,analytics}.ts` 与 `tests/modules.test.ts` 真实引用，合并是纯搬迁，收益为认知收益，风险为 3 处 import + 测试改动。排入 P2，不阻塞上线。 |
| **`publish_jobs` 外键冲突导致上传 500** | 上线前评估：B7 阻断项 | 其它项目均未报此问题 | **降级为契约污染**。`publish_jobs` 的唯一 D1 写入在 `src/services/publish.ts:108`（入参为真实 post.id）；`media.ts:213` 仅 `QUEUE.send`，不经 D1。原报告把 Queue 消息投递误判为 D1 写入。真实问题是消息体借用 `post_id` 字段承载 `assetId`，语义错位。降为 P2。 |
| **健康度评分** | 架构派：33/100（且自评过程出现 −12 与 33 两套口径） | 综合派：20/100（口径完整可复核） | **不采信 33**。架构派的计分段落自相矛盾（同一处既写「归底 0」又写「归一化 33」）。评分只采用综合派的 20/100（算式完整、维度定义可复核）。**两个项目对「严重程度」的定性一致：必须 BLOCK。** |
| **`post_media` / `redirects` / `search` / `visits` 等「有写无读」概念** | 剃刀派：Defer / Prove first | 综合派/上线派：`redirects` 不生效属 P1 功能断链 | **分裂处理**：`redirects` 与 `search` 按「迁移后旧链接失效」「PRD 承诺搜索」两条真实用户影响，定为 **P1 补接线**；`post_media`、`visits.referer` 外列、`media_assets.width/height` 定为 **Defer**（确无消费者）。 |

## 四、建议处理优先级

**P0 — 上线前必须（阻断项，任一项未修不得发布）**
1. `src/lib/auth.ts:45-49,261-264` 改 fail-closed；dev 绕过仅由显式 `ENVIRONMENT` 开启 — [共性问题 1]
2. `src/routes/media.ts:250` 内对 `/api/admin/media/*` 先 `requireAdmin`；或在 `src/index.ts` 建 `/api/admin/*` 统一鉴权网关 — [共性问题 2]
3. `/api/admin/login` 加口令校验（`constantTimeEqual`）+ KV 失败限流；`admin/src` 补登录屏与 401 跳转 — [共性问题 3]
4. `wrangler.toml` 加 `[assets]` + `/admin/*` 回退 `index.html`；替换 `REPLACE_WITH_D1_ID`/`REPLACE_WITH_KV_ID` — [共性问题 4]
5. `src/routes/public/index.ts:142-150` 接通 `verifyPreview`（含 `no-store` + `noindex`）— [共性问题 5]
6. 上传加固：字节上限 + MIME 白名单 + 魔数校验（`src/routes/media.ts:150-193`）
7. 统计 beacon 按 IP 限流（`src/routes/analytics.ts:49-91`）

**P1 — 首个迭代内**
8. 接线 `embed.ts`（留言 + 统计），并修 `ua=`→`userAgent=`
9. 修编辑器数据破坏：传 `tags`/`frontmatter`、保存后 `setSlug(saved.slug)`、`ensureUniqueSlug` 空值兜底
10. N+1 改 JOIN（标签页/归档/RSS/sitemap）
11. 补 `tests/routes.test.ts` 路由集成测试（401/404/模块停用）+ auth 专项测试
12. `scripts/provision.ts:69` 的 `ADMIN_SESSION_SECRET` 改 `SESSION_SECRET`；`/api/admin/export` 补实现或删脚本引用
13. `redirects` 读取接入；`search` 接线或显式删除
14. 产出 README + CI（tsc + vitest + admin build + `--dry-run`）

**P2 — 架构演进**
15. 抽 `src/lib/id.ts`、`src/lib/crypto.ts`、统一 `errorResponse`、provider 白名单归 `types.ts`
16. 多步写改 `env.DB.batch()`；Queue 逐条 ack/retry + 未知 kind 抛错
17. `rendered_html` 单一写入方；`.tsx` 改 `.ts`；`modules/` 命名空间合并
18. 缓存键空间拆分（`settings:` 与 `media:health:` 不交叉删除）
19. 配置真源收敛（删 `FALLBACK_PROVIDERS`、`ADMIN_SESSION_SECRET`、双写 site.*）
20. 依赖升级 wrangler 3→4、`compatibility_date` 前推、清 dev 依赖 CVE；产出 SBOM + LICENSE
21. 文档全面校正（架构边界表、operations、执行记录追加「已知遗留」）

**P3 — 渐进改进**
22. 版本快照去噪（内容未变不插）；管理端 CSS + 空/错/加载态 + 中文错误文案
23. 删 `base64ToBytes` 等零引用符号；精简 JSDoc；修伪测试（`tests/services.test.ts:237-242`）

## 五、无法执行项说明

无项目无法执行。6 个项目均已由独立子代理完成并返回带 `file:line` 证据的结论，根代理对 20+ 条关键发现做了独立复核（含 3 条子代理结论被下修：B7 外键误判、架构派评分口径、`maxdepth` 漏检导致的「空目录」误判）。

**信息缺口（影响结论置信度，非阻断执行）**
- 无 git：无法绑定 commit hash、无法算变更热点、无法回滚锚点
- 无 Cloudflare 账号配置：无法判断是否已有 Access / Rate Limiting 兜底
- 无真实 D1/R2/Queue：无法验证幂等、外键默认行为、30s CPU 预算
- 无覆盖率工具：无法按「覆盖率 ≥80%」定量复核复用安全性
