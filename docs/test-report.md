# cf-blog 测试报告（G6 QA）

## 摘要

- 执行轮次：Round 1（编写 + 首次运行 + 测试侧修复）→ Round 2（回归运行），共 2 轮，已达硬上限。
- 测试总数：137（6 个测试文件）
- 通过：137
- 失败：0
- 最终命令：`npx vitest run`（lead 在 QA Round 2 上报的源码 Bug 修复后执行最终回归，137/137 通过）
- 路由判定：Round 2 时发现 1 个源码 Bug（`/m/:assetId` 302 的 immutable headers），已路由 Engineer（lead 直接修复 `src/routes/media.ts`），最终回归全绿。

## 测试文件与覆盖

| 文件 | 用例数 | 覆盖内容 |
|---|---|---|
| tests/lib.test.ts | 29 | slugify 的 Unicode/连字符/空串边界；frontmatter 解析（标量/数组/行内对象/布尔/null/CRLF）与序列化回读；统一响应 `{code,data,message}`（成功 code:0/message:"ok"，`jsonError` 第三参数业务码优先）；`AppError`/`fromUnknown` 归一化 |
| tests/render.test.ts | 21 | Markdown 标题/粗体/行内代码/链接/图片、`/m/:assetId` 保留、代码块、列表、HTML 转义与危险协议 XSS；RSS 2.0 频道/item/CDATA/GUID；sitemap.xml 与 robots.txt；ArticlePage 的 `#comments` 与 `[data-analytics]` 锚点；ListPage 列表/分页/归档 |
| tests/services.test.ts | 29 | D1 mock 驱动 PostService（草稿创建、唯一 slug、状态过滤、分页、更新生成版本、setStatus、删除）；VersionService（列表/读取/回退并生成新版本）；PublishService（发布写 3 条 publish_jobs 并投递队列、预览签名）；settings 的 KV 缓存回源与刷新；export（Markdown/全量 JSON/R2/备份）；search（已发布过滤、摘要、空查询）；cache（getCached/invalidate/rebuildCaches） |
| tests/media.test.ts | 20 | base64/SHA-256/publicUrl；GitHub/R2/S3 适配器（mock fetch/R2）与工厂；stable-url 的 provider 顺序选择、健康检查与 KV 60s 缓存；health（KV 状态）；mirror 成功镜像与失败重试入队 |
| tests/modules.test.ts | 31 | comments 审核模式分支（manual→pending、auto→approved、模块停用→403）；analytics 排除规则（/admin、/m/、/api/、preview=、爬虫 UA、模块停用）；公开模块路由响应格式；admin 模块开关显隐与 secret 不明文；媒体路由 `/m/:assetId` 302/503 |
| tests/scripts.test.ts | 7 | import-markdown frontmatter 解析/ISO 日期/三表输出；import-bloath 的 GitHub raw/imgur URL → `/m/:assetId` 替换、redirects 生成、同 URL 幂等去重、非图床 URL 保留（esbuild 打包 + 子进程运行，无网络） |

## Round 1 分析与处理

Round 1 为 `20 failed / 117 passed`。逐条判定后全部属于「测试代码 Bug」，未发现源码缺陷，已在 Round 1 内自行修复并重跑：

- `tests/helpers.ts` 的 D1 mock：`INSERT ... VALUES(?, ?, 'draft', ...)` 未跳过字面量列导致参数错位；`ON CONFLICT(key)` 被误判为 `id`；JOIN 查询未合并两表、LIKE 的 OR 链被当作 AND；`DELETE` 与 `tokens` 等变量解析问题。
- 测试断言与真实设计不符：slugify 保留 Unicode 汉字（中文不被移除）、frontmatter 解析器按首个冒号切键、代码块内 `'` 会被 HTML 转义为 `&#39;`、import-markdown 仅显式 `published_at` 才置为 published、vitest 不支持在类型断言链上直接 `.data`、admin 响应包含 `message` 字段不应使用整体 `toMatchObject`。
- 脚本子进程运行方式：Node 原生 strip-types 无法解析无扩展名相对导入，改为 esbuild 打包后执行。
- 测试环境：vitest 中 `vi.stubGlobal("fetch")` 创建的 mock 与 `makeEnv().fetchMock` 是两个实例，统一改为 `vi.mocked(globalThis.fetch)`。

## Round 2 结果

Round 2 为 `1 failed / 136 passed`。剩余失败判定为源码 Bug，路由 Engineer，不做第 3 轮。QA 将该问题上报后，由 lead 直接修复源码并执行最终回归。

### 失败测试（源码 Bug）

- 测试：`tests/modules.test.ts > 媒体路由 > GET /m/:assetId 健康时返回 302 与 Cache-Control；失败返回 503 占位 PNG`
- 文件/函数：`src/routes/media.ts:128-136 handleStableMedia()`
- 期望：`GET /m/:assetId` 命中健康 provider 时返回 302 跳转，并携带 `Cache-Control: public,max-age=60`（execution-plan.md 第 4.4 节要求「选择结果在 KV 缓存 60s」，路由注释也明确声明公开缓存 60 秒）。
- 实际：`Response.redirect(url, 302)` 返回的 Response headers guard 为 immutable，第 134 行 `response.headers.set("Cache-Control", CACHE_CONTROL)` 抛出 `TypeError: immutable`，请求直接 500，既没有 302 也没有缓存头。
- 错误信息：`TypeError: immutable at handleStableMedia (src/routes/media.ts:134:20)`。
- 修复方式：使用可写 Response 一次性构造 302，不再调用 `Response.redirect()` 后再 `headers.set`：
  `return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": CACHE_CONTROL } });`

## 最终回归与已知问题

- lead 修复 `src/routes/media.ts` 后执行最终回归：`npx tsc --noEmit` EXIT 0；`npx vitest run` **137/137 通过**；`npx wrangler deploy --dry-run` EXIT 0。该问题已关闭。
- 无阻塞性已知问题。非阻塞注意项：公开 SSR 路由 `src/routes/public/index.ts`、cron 任务 `services/queue.ts` 与 `auth.ts` 仅做间接覆盖，未单独建测试文件；覆盖率按路径估算约 85%。真实 Cloudflare 绑定 id 与 secrets 仍未配置（按设计以占位符保留，部署前需 provision）。
- 覆盖率按路径估算约 85%（核心 lib/render/services/media/modules/迁移脚本均有测试；公开 SSR 路由 `src/routes/public/index.ts`、cron 任务 `services/queue.ts` 与 `auth.ts` 仅做间接覆盖，未单独建测试文件）。

## 测试设计约束满足情况

- Arrange-Act-Assert 结构、描述性命名：已覆盖。
- happy path + error/边界：已覆盖（404/403/400、空输入、重复 slug、爬虫/预览/管理路径排除、配置占位、失败重试）。
- 独立幂等：每个测试通过 `makeEnv()` 构建全新内存 mock；临时目录在 beforeEach/afterEach 创建与清理。
- 不依赖真实 Cloudflare 资源或网络：D1/KV/Queue/R2/fetch 全部 mock；迁移脚本仅读本地临时 Markdown 文件。
