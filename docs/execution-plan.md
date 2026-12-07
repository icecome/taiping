# cf-blog 执行计划

> 依据《全 Cloudflare 博客系统方案（修订版）》与《全 Cloudflare 博客平台 PRD（轻量内置模块版）》收敛而成。
> 计划遵循软件架构师规范的任务硬限制：**5 个阶段（G1–G5）、每阶段不少于 3 个关键文件、首个阶段为项目基础设施**。
> 模块范围以 PRD 的 M1–M7 为准：`cf-server` 仅移植留言与博客访问统计，明确排除推送、音乐源、来信、多博客统计、插件系统。

---

## 1. 目标拆解表

| 阶段ID | 目标 | 关键文件 | 依赖阶段 | 验收标准 |
|---|---|---|---|---|
| **G1** | 基础设施与数据内核：建立 Worker 入口、D1 schema/迁移、统一响应与错误、环境占位、资源 provisioning | `wrangler.toml`、`package.json`、`tsconfig.json`、`.dev.vars.example`、`src/index.ts`、`src/db/schema.sql`、`src/db/migrations/`、`src/lib/response.ts`、`src/lib/errors.ts`、`src/services/cache.ts`、`scripts/provision.ts` | 无 | `wrangler deploy --dry-run` 通过；D1 migration 可在本地 apply；`/health` 返回 `{code:0,data:{status:"ok"},message:"ok"}`；仓库内无任何真实凭据或绑定 id |
| **G2** | 内容内核与 SSR：文章/草稿/版本 CRUD、Markdown 渲染、公开路由与 feed/sitemap | `src/services/posts.ts`、`src/services/versions.ts`、`src/lib/slug.ts`、`src/lib/frontmatter.ts`、`src/render/markdown.ts`、`src/render/ArticlePage.ts`、`src/render/ListPage.ts`、`src/render/SearchPage.ts`、`src/render/Feed.ts`、`src/render/Sitemap.ts`、`src/routes/public/` | G1 | 新建草稿→保存→生成版本→回退→发布闭环通过；`/`、`/posts/:slug`、`/tags/:tag`、`/archives`、`/rss`、`/sitemap.xml` 均由 Worker SSR 返回；草稿不进入公开列表、RSS、sitemap，仅在预览签名有效时可访问 |
| **G3** | 媒体适配层：GitHub 主 + R2/S3 备、稳定媒体 URL、镜像与健康检查 | `src/media/types.ts`、`src/media/factory.ts`、`src/media/adapters/github.ts`、`src/media/adapters/r2.ts`、`src/media/adapters/s3.ts`、`src/media/mirror.ts`、`src/media/health.ts`、`src/media/stable-url.ts`、`src/routes/media.ts` | G1 | 上传默认写入 GitHub 主 provider；`media_assets`/`media_locations` 落 D1；`/m/:assetId` 302 到健康 provider 且 KV 缓存 60s；镜像任务入 Queue；主异常时可切 R2；正文不出现 GitHub raw URL |
| **G4** | 管理端与内置模块：编辑器、文章/媒体/设置管理，以及留言、访问统计、模块配置 | `admin/index.html`、`admin/vite.config.ts`、`admin/src/api.ts`、`admin/src/types.ts`、`admin/src/modules/editor/`、`admin/src/modules/posts/`、`admin/src/modules/media/`、`admin/src/modules/settings/`、`admin/src/modules/comments/`、`admin/src/modules/analytics/`、`src/routes/admin/`、`src/routes/comments.ts`、`src/routes/analytics.ts`、`src/modules/comments/`、`src/modules/analytics/`、`src/modules/console/`、`src/services/publish.ts`、`src/lib/auth.ts` | G1、G2、G3 | 管理端可写完并发布一篇文章；模块开关保存后公开入口按规则显隐；留言可审核/隐藏/删除；统计概览可查且排除规则生效；密钥类配置不展示明文；无推送/来信/音乐源/多博客入口 |
| **G5** | 发布运维与迁移：Queue/Cron、导出备份、旧资产导入、文档与验收 | `src/services/export.ts`、`src/services/search.ts`、`src/index.ts`（scheduled handler）、`scripts/import-bloath.ts`、`scripts/import-markdown.ts`、`scripts/export.ts`、`scripts/backup.ts`、`docs/architecture.md`、`docs/data-model.md`、`docs/media-adapters.md`、`docs/operations.md`、`docs/migration.md` | G1、G2、G3、G4 | Markdown 导出到 R2 与 D1 备份可恢复；bloath-cms Markdown 与媒体引用导入并替换为 `/m/:assetId`；Cron 健康检查/备份/缓存重建可用；发布后 sitemap/RSS 刷新；全流程不触发 GitHub Actions |

**阶段与既有规划对应关系**：G1 ↔ 方案 P0 + 基础设施；G2 ↔ M1/M2 + P1；G3 ↔ M4 + P2；G4 ↔ M3/M5/M6/M7 + P1/P3/P4；G5 ↔ PRD P2 + 方案 P5/P6/P7。

---

## 2. 模块依赖矩阵（M1–M7）

矩阵含义（行 → 列）：**依赖**＝行模块运行需要列模块提供能力；**可选**＝条件性集成或默认可关闭；**供给**＝行模块为列模块提供能力；**—**＝无直接依赖。

| 行 → 列 | M1 博客呈现 | M2 内容与版本 | M3 发布与预览 | M4 媒体适配 | M5 留言 | M6 访问统计 | M7 模块配置 |
|---|---|---|---|---|---|---|---|
| **M1 博客呈现** | — | 依赖 | 依赖（读取发布状态） | 依赖（解析 `/m/:id`） | 可选（嵌入留言区） | 可选（产生访问事件） | 依赖（站点信息） |
| **M2 内容与版本** | 供给 | — | 供给 | 依赖（正文引用稳定 URL） | 供给（文章标识） | 供给（路径聚合） | 依赖（内容配置） |
| **M3 发布与预览** | 供给（前台可见） | 依赖 | — | 可选（触发镜像检查） | — | 可选（新页面可采集） | 依赖（发布配置） |
| **M4 媒体适配** | 供给（图片） | 供给（被正文引用） | 供给（被发布任务触发） | — | — | 可选（媒体访问默认不计 PV） | 依赖（provider 顺序） |
| **M5 留言** | 依赖（文章页展示） | 依赖（关联文章 id） | — | — | — | —（提交不计 PV） | 依赖（开关与审核配置） |
| **M6 访问统计** | 依赖（公开访问事件源） | 可选（按文章聚合） | — | 可选（媒体访问排除） | — | — | 依赖（开关与排除规则） |
| **M7 模块配置** | 供给 | 供给 | 供给 | 供给 | 供给 | 供给 | — |

关键依赖说明：
- **M7 是配置真源**：所有可选模块（M5/M6）及媒体 provider 顺序均从 D1 settings 读取，KV 仅做缓存。
- **M2 是数据真源**：M1 只读取 `status=published`，M3 通过改状态与版本驱动发布。
- **M4 解耦正文与 provider**：文章只写 `/m/:assetId`，M1 在渲染时由 M4 解析到健康 provider。
- **M5/M6 可停用且保留历史数据**：停用只隐藏公开入口，不删除留言与统计数据。

---

## 3. 任务依赖 Mermaid 图

```mermaid
graph TD
    G1["G1 基础设施与数据内核<br/>wrangler / D1 schema / lib / provision"]
    G2["G2 内容内核与 SSR<br/>posts / versions / render / public routes"]
    G3["G3 媒体适配层<br/>adapters / mirror / stable-url"]
    G4["G4 管理端与内置模块<br/>admin / comments / analytics / settings"]
    G5["G5 发布运维与迁移<br/>export / backup / import / cron"]

    G1 --> G2
    G1 --> G3
    G1 --> G4
    G2 --> G4
    G3 --> G4
    G2 --> G5
    G3 --> G5
    G4 --> G5
```

---

## 4. 共享知识约定

1. **API 响应格式**
   - 所有 `/api/*` 与管理端接口统一返回 `{code, data, message}`；`code: 0` 表示成功，非 0 为业务错误码；成功时 `data` 不得缺省（无内容用 `null`）。
   - HTTP 状态码表达传输层语义（200/201/400/401/403/404/415/429/500/502/503）；业务失败同时返回对应 HTTP 状态与非 0 `code`（约定为状态码 × 100，例如 401 → 40100），前端既看状态也看 `code`。
   - 说明：原文约定「业务失败仍用 200」，实际实现与 Cloudflare Access、边缘缓存、监控告警都不兼容，已按实现修订本节。
   - 错误详情放 `message`，内部堆栈只进 Workers Logs，不回传客户端。

2. **命名约定**
   - 文件/目录：kebab-case（`stable-url.ts`、`import-bloath.ts`、`media/adapters/github.ts`）。
   - TypeScript：类型与接口 PascalCase，函数与变量 camelCase；provider 标识固定小写枚举 `github | r2 | s3`。
   - D1：表名 snake_case 复数（`posts`、`post_versions`、`media_assets`、`media_locations`、`publish_jobs`），列名 snake_case；配置键点分小写（`modules.comments.enabled`、`media.default_provider`、`site.origin`）。
   - URL slug：小写 kebab-case；管理路由统一 `/admin/*`，公开路由按第 1 节清单。
   - Mermaid 节点 ID 使用 `G1`–`G5`、`M1`–`M7`，标签内写中文说明。

3. **日期与时间**
   - 所有时间字段（`created_at`、`updated_at`、`published_at`、`last_checked_at`）以 **ISO 8601 UTC** 字符串存储，例如 `2026-12-07T00:11:02Z`。
   - 展示时区按站点假设 `Asia/Shanghai` 转换，不在存储层做偏移；R2 导出路径用 `yyyy-mm-dd` 或 Unix 时间戳。
   - 排序统一用 UTC 时间字段，不使用本地时区比较。

4. **稳定媒体 URL**
   - 文章正文只允许写 `/m/:assetId`，禁止写死 GitHub raw URL 或 R2 公共 URL。
   - `/m/:assetId` 由 `media/stable-url.ts` 查询 `media_assets` + `media_locations` + KV health，按主 provider→R2→S3 顺序选择，返回 302；选择结果在 KV 缓存 60s；全部异常时返回占位图或 503。
   - 媒体文件按内容 hash 去重；镜像失败进入 Queue 重试/DLQ，管理端可见镜像状态。
   - 绝对 URL 一律基于 `site.origin` 拼接，使 sitemap/RSS 与媒体跳转域名一致。

5. **secrets 占位规则**
   - 真实凭据、绑定 id、账号信息**不得写入任何文档或仓库文件**；仓库只保留 `.dev.vars.example` 模板。
   - `wrangler.toml` 的 `[vars]` 仅放非敏感值；敏感项用 `wrangler secret put <KEY>` 注入，开发环境写入被 gitignore 的 `.dev.vars`。
   - 占位值统一格式 `__CHANGE_ME__`（示例域名用 `https://example.invalid`），模板中只出现键名与占位符。
   - D1/R2/KV 绑定名固定 `DB` / `BUCKET` / `KV`，绑定 id 由 `scripts/provision.ts` 生成，不硬编码。
   - 占位键清单：`GITHUB_TOKEN`、`GITHUB_REPO`、`GITHUB_BRANCH`、`GITHUB_PATH_PREFIX`、`GITHUB_PUBLIC_BASE_URL`、`R2_PUBLIC_BASE_URL`、`S3_ENDPOINT`、`S3_BUCKET`、`S3_REGION`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`SESSION_SECRET`、`SITE_ORIGIN`。

---

## 5. 假设清单

文档未明确处以最小可行方案补齐；所有敏感项仅以占位键存在，不写真实值。

| 编号 | 假设内容 | 采用原因 |
|---|---|---|
| A1 | GitHub 图床沿用现有仓库/分支/路径前缀/公开域名，但真实值不写入文档；以 `GITHUB_REPO`/`GITHUB_BRANCH`/`GITHUB_PATH_PREFIX`/`GITHUB_PUBLIC_BASE_URL` vars 与 `GITHUB_TOKEN` secret 占位 | 方案 U1、PRD Q1 明确要求从本地配置读取且不写公开文档；最小可行做法是保留 GitHub 主后端并留占位 |
| A2 | R2 为第一备用、S3 为第二备用且默认停用；R2 用 `BUCKET` binding（`R2_PUBLIC_BASE_URL` 占位），S3 用 5 个 `__CHANGE_ME__` secret 占位 | 方案 U2 与 PRD 6.4.5/Q5；方案第 12 节 MVP 暂不做 S3 第三后端，故保留适配器但默认关闭 |
| A3 | 站点域名与管理入口均解析到 Cloudflare，`SITE_ORIGIN` 默认占位 `https://example.invalid`，D1 `site.origin` 同步 | 方案 7.4 与 PRD `site.origin` 为可配置项；避免文档出现真实域名 |
| A4 | 管理鉴权采用 Cloudflare Access 前置 + 内置 HMAC Cookie 会话（移植 cf-server pages 思路），不启用 GitHub OAuth | 方案 U3 建议 Access 为主、OAuth 可选；PRD 假设单用户自用，最小实现不引入第三方登录 |
| A5 | 正文格式保留 Markdown + front matter 兼容 JSON；保存即生成 `post_versions` 快照 | 方案 U4 与 PRD 6.2.5，降低从 bloath-cms/Hugo 迁移成本 |
| A6 | `cf-server` 仅移植留言与访问统计；不移植 `vectrel` 推送、尺素长信、独立 pages 控制台 | PRD 2.2 与第 13 节明确排除推送/来信/多博客统计，M1–M7 只含 M5/M6 两个可选模块 |
| A7 | 留言默认开启且手动审核；单篇留言开关继承全站配置；不记录完整 IP | PRD 6.5.5、6.5.7、Q2、Q3 的假设项，作为可配置默认值 |
| A8 | 统计口径：PV＝一次有效公开页浏览，UV 按匿名标识去重；管理端、预览、`/m/:assetId`、爬虫默认排除；地域只做粗略展示 | PRD 6.6.5、8.4；口径争议通过配置项与页面说明消解 |
| A9 | 稳定媒体 URL 采用 `/m/:assetId` 302 + KV 缓存 60s，不启用 Worker proxy 或自定义媒体域 | 方案 U7 与 3.2.4；实现最简且保留 provider 切换能力 |
| A10 | 资源绑定名固定 `DB`/`BUCKET`/`KV`，id 由 `scripts/provision.ts` 生成；明文密钥只走 secret | 方案 U10 与 Mailysend 的 provision 借鉴，避免跨环境配置漂移 |
| A11 | 首批迁移只包含 bloath-cms Markdown 与媒体 URL 替换；cf-server 历史留言/统计数据另立清单 | PRD 13.3（P2）与 Q6；先保证链接可追溯，避免一次性迁移阻塞主流程 |
| A12 | 列表分页默认每页 10 篇；站点展示时区为 `Asia/Shanghai`，存储统一 UTC | PRD 6.1.5 为可配置项但未给默认值；当前会话时区为 Asia/Shanghai |
| A13 | 审核者角色默认与管理员合并，不单独建角色与权限表 | PRD 第 3 节假设单用户自用，多管理员留待后续扩展 |
| A14 | 发布后通知不纳入计划，发布状态通过管理端与 Workers Logs 查看 | PRD 2.2 排除社交/IM 通知，方案中的 `src/modules/notify/` 不实现 |
| A15 | 搜索初期用 D1 FTS/LIKE，`src/services/search.ts` 放在 G5；不引入 Vectorize/Workers AI | 方案 7.1 与第 12 节 MVP 暂不做 Vectorize |
