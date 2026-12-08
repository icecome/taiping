# cf-blog 管理端 · 界面设计文档

> ⚠️ **已被 v2 取代（2026-12-07）**
>
> 本文是 v1（Apple HIG 方向）的设计文档。用户验收后认为其"不太符合后端管理页面的风格"，已决定按 ngx-admin / Nebula-Eva 风格重做。
>
> **当前有效文档**：
> - `docs/design/v2-visual-direction.md`（v2.23，视觉方向与令牌）
> - `docs/design/v2-ux-spec.md`（v2.14，体验与布局规范）
> - 可交互预览：`admin/design/preview.html`
>
> 本文保留原因：其 **§0 事实基线、§3 页面清单、§4 数据来源** 仍是本项目最完整的事实记录，v2 文档的页面信息架构直接引用本文。阅读时请以 v2 文档为准，本文仅作事实参考。


> 版本 v1.0 · 2026-12-07
> 对应代码：`admin/`（Vite + React 18 管理端）、`src/routes/admin/*`（管理 API）
> 视觉依据：Apple HIG（排版层级、留白、材质、动效、可达性）
> 信息架构依据：博客后台（内容 / 分类 / 留言 / 媒体 / 设置）+ 单用户 SaaS Dashboard
>
> **事实与假设的边界**：本文所有字段、接口、状态值均来自仓库现有代码；标注 **【假设】** 的内容表示项目里不存在、由本设计补足，落地前需先确认或先补数据结构。

---

## 0. 项目事实基线（设计约束的来源）

### 0.1 技术栈

| 层 | 事实 | 出处 |
|---|---|---|
| 运行时 | Cloudflare Workers，`compatibility_date = 2026-12-01`，`nodejs_compat` | `wrangler.toml` |
| 管理端 | Vite 7 + React 18.3 + TypeScript 5.7，**无 UI 库、无路由库、无状态库** | `admin/package.json` |
| 样式 | 单文件 CSS 变量 + 类名，无 Tailwind / CSS-in-JS | `admin/src/admin.css`（385 行） |
| 路由 | 手写 hash 路由（`#/posts`、`#/editor?id=…`） | `admin/src/App.tsx` |
| 数据 | D1 为内容真源；KV 缓存 settings 与 health；R2 承载导出/备份/镜像 | `README.md`、`docs/data-model.md` |
| 构建 | `npm run build:admin` → `dist/admin`，Worker 以 `ASSETS` 绑定 + `run_worker_first` 托管 `/admin` | `wrangler.toml`、`admin/vite.config.ts` |
| 检查 | `tsc --noEmit`（Worker 与 admin 各自一份 tsconfig），Vitest 8 个测试文件 | `package.json`、`tests/` |

管理端依赖**仅** `react` / `react-dom` + 构建期 `vite` / `@vitejs/plugin-react` / `typescript`。**因此本次设计不引入任何新依赖**：图标在预览页用 CDN 版 Remix Icon，在真实组件里按需内联 SVG 或用文本符号，图表继续用纯 CSS。

### 0.2 目录结构（现状）

```
admin/
  index.html                 # SPA 外壳，lang=zh-CN，robots=noindex
  src/main.tsx               # 入口：RootErrorBoundary + 样式注入
  src/App.tsx                # 登录闸门 + hash 路由 + 顶部横向导航
  src/api.ts                 # 统一 fetch 封装，{code,data,message} 解包，401 派发事件，错误文案中文化
  src/types.ts               # 与 src/types.ts 对齐的数据契约
  src/admin.css              # 唯一样式表（GitHub 风格配色，早已定义深浅色两套变量）
  src/ui/State.tsx           # Loading / Empty / ErrorBox
  src/modules/
    dashboard/Dashboard.tsx  # 指标卡 + 健康 + 任务分布 + 最近文章/留言/备份
    posts/PostList.tsx       # 状态/关键词/标签筛选 + 分页 + 发布/下架/归档/删除/预览
    editor/Editor.tsx        # Markdown 编辑、自动保存、实时预览、预检、版本回退、插图
    pages/PageList.tsx|PageEditor.tsx  # 特殊页面 + 导航菜单
    media/MediaManager.tsx   # 表格式媒体列表、alt 编辑、重镜像、删除
    comments/CommentManager.tsx # 审核 + 管理员回复
    analytics/AnalyticsDashboard.tsx   # 纯 CSS 柱状图 + 表格
    jobs/JobsPanel.tsx       # 发布任务 + 重投
    settings/Settings.tsx    # 模块开关 / 站点 / 媒体 / 导出备份
```

### 0.3 现有路由与页面（真实存在的 9 个入口）

| hash | 组件 | 说明 |
|---|---|---|
| `#/dashboard` | `Dashboard` | 默认落地页 |
| `#/posts` | `PostList` | 文章列表（**无** `#/posts/:id`，编辑走 `#/editor?id=`） |
| `#/editor?id=<postId>` | `Editor` | 新建时无 `id` |
| `#/pages` / `#/pages/new` / `#/pages/edit?id=` | `PageList` / `PageEditor` | 特殊页面与导航 |
| `#/media` | `MediaManager` | |
| `#/comments` | `CommentManager` | |
| `#/analytics` | `AnalyticsDashboard` | |
| `#/jobs` | `JobsPanel` | |
| `#/settings` | `Settings` | |
| 非法 hash | `PostList` | 兜底 |

导航分四组：概览 / 内容 / 互动 / 运维，与上述路由一一对应。

### 0.4 内容数据模型（D1，以 `schema.sql` 与 `0003` 迁移为准）

| 表 | 关键字段 | 设计含义 |
|---|---|---|
| `posts` | `id, slug, status(draft/published/archived), title, summary, published_at, created_at, updated_at, current_version_id` | 状态是枚举三值，无「定时发布」字段 |
| `post_content` | `content_md, frontmatter_json, rendered_html, updated_at` | 正文是 Markdown；**标签存在 frontmatter.tags 里，没有独立 tags 表** |
| `post_versions` | `id, content_md, frontmatter_json, change_note, created_at` | 版本历史以「回退生成新版本」方式实现 |
| `pages` | `slug, title, content_md, status, summary, show_in_nav, nav_order, allow_comments` | 与文章分离 |
| `nav_items` | `label, target, kind(page/link), sort_order, is_external, visible` | 导航整体替换式保存 |
| `media_assets` | `hash, mime, size, width, height, alt, caption, post_id, created_at` | `post_id` 由 0002 迁移新增，可空 |
| `media_locations` | `provider(github/r2/s3), public_url, role(primary/mirror), health, last_checked_at` | 一资产多落点，健康三值 |
| `post_media` | `post_id, asset_id, position, caption` | 文章—媒体关系 |
| `comments` | `parent_id, author_name, author_email, content, status(pending/approved/spam/deleted)` | 无「置顶/点赞/编辑」字段 |
| `publish_jobs` | `kind, status(pending/processing/completed/failed), attempts, payload_json` | kind 取值见 `dashboard.ts`：`render_cache/export_markdown/refresh_feeds/mirror_media` |
| `settings` | `key, value_json` | 键见 `CONFIG_KEYS`，含 `modules.comments.review_mode` |
| `visits` / `visit_daily` | `path, country, referer, device, visitor_hash` / `day, count` | 已排除管理端、预览、`/m/` 与爬虫 |
| `redirects` / `backups` / `drafts` | — | redirects 与 drafts 当前**无管理 API** |

**不存在的能力（不得在设计中出现表单）**：多作者 `author` 字段、文章分类（category）树、独立标签表、封面 `cover` 字段、阅读量列、点赞/收藏、评论编辑、定时发布、文章回收站、草稿多人协作。

### 0.5 已有 API（管理端实际调用的全部接口）

| 方法 | 路径 | 返回 | 消费位置 |
|---|---|---|---|
| GET | `/api/admin/session` | `{authorized, notice}` | 登录闸门 |
| POST | `/api/admin/login` · `/logout` | — | 登录页 |
| GET | `/api/admin/posts?status&page&pageSize&q&tag&sort` | `{items, total}` | 文章列表 |
| GET | `/api/admin/posts/:id` | `{post, content}` | 编辑器 |
| DELETE | `/api/admin/posts/:id` | `{deleted}` | 文章列表 |
| GET | `/api/admin/posts/:id/versions` | `PostVersion[]` | 编辑器 |
| POST | `/api/admin/posts/:id/restore` | `Post` | 编辑器 |
| POST | `/api/admin/editor/save` | `Post` | 编辑器（自动保存 2.5s 节流） |
| POST | `/api/admin/editor/publish` | — | `action: publish/unpublish/archive` |
| POST | `/api/admin/editor/preview` | `{relativeUrl, url}` | 签名预览 |
| GET | `/api/admin/media/list` · `/health` | 资产+位置 / provider 健康 | 媒体库 |
| POST | `/api/admin/media/upload` | `{assetId, url}`，`X-Post-Id` 头 | 媒体库、编辑器 |
| PATCH/DELETE | `/api/admin/media/assets/:id` | — | alt、caption、删除 |
| POST | `/api/admin/media/assets/:id/mirror` | `{queued}` | 重镜像 |
| GET | `/api/admin/comments?status&page&pageSize&postId&q` | `Paged<Comment>` | 留言 |
| POST | `/api/admin/comments/{approve\|hide\|delete}/:id` · `/reply/:id` | `Comment` | 留言 |
| GET | `/api/admin/analytics?days=` | `AnalyticsSummary` | 统计 |
| GET/PUT | `/api/admin/settings/{modules\|site\|media}` | — | 设置 |
| POST | `/api/admin/export` · `/backup` | `{keys}` / `{r2_key}` | 设置 |
| GET | `/api/admin/dashboard` | `DashboardData` | 仪表盘 |
| GET/POST/PUT/DELETE | `/api/admin/pages`、`/pages/:id`、`/nav` | — | 页面管理 |
| GET | `/api/admin/jobs?status&limit` · POST `/jobs/retry` · POST `/preflight` | — | 发布流程 |

响应统一为 `{code, data, message}`，`code≠0` 抛错；HTTP 401 或 `code=40100` 派发 `cf-blog:unauthorized` 事件回登录页。前端已有 `translateMessage()` 把英文错误转中文——**设计上所有错误态都必须携带可读中文**，新增文案要进这张映射表。

### 0.6 鉴权与角色

- **单管理员**，无角色体系：会话 Cookie `cf_blog_admin_session` = `payload.signature`（HMAC-SHA256，12 小时），`payload.sub` 固定 `admin`。
- 口令 + 盐哈希（`ADMIN_PASSWORD_HASH`/`ADMIN_PASSWORD_SALT`），失败 5 次 / 15 分钟 → 429。
- `SESSION_SECRET` 缺失或为占位值 → fail-closed 一律 401（`ENVIRONMENT=development` 例外，界面须给出黄色提示 `notice`）。
- 所有 `/api/admin/*` 先过 `requireAdmin`；`/api/admin/media/*` 在媒体路由内自行鉴权。

> 设计含义：**界面不需要角色/权限切换控件**；顶栏只放「当前管理员」与「退出」。所有「无权限」态实际表现为「会话失效 → 回登录页」，因此 401 必须有明确反馈，不能静默失败。

### 0.7 可复用的组件与样式（已有资产盘点）

| 资产 | 现状 | 复用结论 |
|---|---|---|
| `ui/State.tsx` | `Loading`（纯文字）、`Empty`（文字+可选操作）、`ErrorBox` | 保留；新增组件在同目录并存，不删旧组件 |
| `.toolbar` / `.admin-header` / `.cards` / `.card` / `table` / `.notice` / `.error` / `.empty` / `.login` | `admin.css` 已实现 | 保留作为兜底样式；新壳层使用独立 `ui-` 前缀，互不覆盖 |
| `:root` 颜色变量 | 已有 `--fg/--bg/--muted/--line/--accent/--danger/--ok/--surface` 与深色覆盖 | 新令牌保留这些**同名字段**并映射到 Apple 语义变量，避免旧页面失效 |
| `api.ts` | 完整封装 + 401 事件 + 中文文案映射 | 直接复用，不改签名 |
| `App.tsx` 的 hash 路由 | 可用但无侧栏、无面包屑 | 设计给出「壳层替换」方案，保持 hash 约定不变 |
| `RootErrorBoundary`（`main.tsx`） | 已有白屏兜底 | 保留 |

---

## 1. 设计目标与关键约束

### 1.1 目标

1. **信息可见性优先**：管理员打开后台 3 秒内要知道「有多少待办」——待审留言、失败任务、后端健康，这三项必须出现在首屏第一眼。
2. **内容动线最短**：列表 → 编辑 → 预览 → 发布 → 版本回退，全程不离开管理端，不丢稿。
3. **状态完整**：每个数据区块都必须有加载 / 空 / 错误 / 成功 / 禁用五态，不允许出现「白屏等着」。
4. **HIG 观感**：以系统字体、4pt 栅格、毛玻璃导航、连续圆角、含蓄阴影建立层级，深浅色同权。
5. **可直接落地**：所有类名、令牌、组件签名与现有 React 工程对齐，不引入新依赖。

### 1.2 约束（全部来自项目事实）

| 约束 | 来源 | 设计后果 |
|---|---|---|
| 无路由库 | `admin/package.json` | 继续用 hash 路由；页面状态（筛选、页码）放组件内，不发明嵌套路由 |
| 无 UI 库 | 同上 | 组件全部自研，样式集中在 `tokens.css` + `ui.css` |
| 单管理员、无角色 | `src/lib/auth.ts` | 不做权限/成员管理页；顶栏不放角色切换 |
| 标签无独立表 | 数据模型 | 不做「标签 CRUD」，筛选走 `?tag=` 精确匹配 `frontmatter.tags`；标签页只能做「聚合视图」**【假设】**（需新增聚合接口） |
| 无封面字段 | `posts` 表 | 编辑器封面区标注为**【假设】**，不提交到 `/editor/save` |
| 无批量接口 | API 清单 | 列表多选只能做「视觉多选 + 逐个调用」，或暂不做批量；本文标注为**【假设】** |
| 发布是异步的 | `publish_jobs` + Queue | 发布后要给「已入队」而非「已生效」的措辞，任务状态必须可见 |
| 预览靠签名链接 | `PREVIEW_SIGNING_SECRET` | 预览一律新窗口打开，不使用 iframe（避免签名链接泄露到 referer） |
| 上传限 10 MiB / 4 种格式 | `src/routes/media.ts` 魔数校验 | 上传控件必须前置说明限制，失败文案已由 `api.ts` 中文化 |
| 移动端需可编辑 | 现有 `@media (max-width:720px)` 已有表格转卡片 | 窄屏沿用卡片化，编辑页左右栏改为上下堆叠 |
| 管理端体积敏感 | Worker `ASSETS` 托管 | 不引图表库 / 图标库运行时；图表纯 CSS，图标内联或按需 |

---

## 2. 信息架构与导航

### 2.1 一级 / 二级结构

```
概览
├─ 仪表盘              #/dashboard
└─ 访问统计            #/analytics

内容
├─ 文章                #/posts              （列表）
├─ 写文章              #/editor             （新建；编辑为 #/editor?id=）
├─ 特殊页面            #/pages              （列表 + 导航菜单在同页）
└─ 媒体库              #/media

互动
└─ 留言                #/comments           （待审核数作为徽标）

运维
├─ 发布流程            #/jobs
└─ 设置                #/settings
```

设计决策说明：

- **保留现有 9 个路由**，不引入 `#/posts/:id` 之类的二级路由——现代码里编辑入口就是 `#/editor?id=`，改路由会牵动 `App.tsx` 路由判断与编辑器内 `history.replaceState`，收益低于成本。
- **「写文章」单独占一个导航项**：现有 `PostList` 的「新建文章」按钮即跳 `#/editor`，写作是高频动作，值得一级曝光（对应 SaaS 的「新建」主按钮）。
- **「特殊页面」不再拆分「导航菜单」**：两者在 `PageList` 内已同页呈现，`nav_items` 与 `pages` 强关联，拆开反而增加跳转。
- **不新增**：分类管理、标签管理、用户/成员、重定向、草稿箱。理由见 0.4「不存在的能力」。若将来补齐接口，按「内容」组追加二级项即可，不影响现有结构。
- **「状态与组件」页面只存在于预览页**，用于验收；不进正式导航。

### 2.2 布局骨架

```
┌──────────┬──────────────────────────────────────────────┐
│ 侧边栏    │ 顶栏：面包屑 · 前台站点 · 主题 · 管理员 · 退出  │
│ 244px    ├──────────────────────────────────────────────┤
│ 毛玻璃    │ 内容区（max-width 1180px，居中，24px 内边距）  │
│ 分组导航  │  ├─ 页头：H1 + 一行说明 + 主操作              │
│ 待审核徽标│  ├─ 筛选栏 / 分段控件                         │
│          │  ├─ 主体：表格 / 卡片网格 / 编辑器             │
│ 底部说明  │  └─ 分页                                     │
└──────────┴──────────────────────────────────────────────┘
≤1024px：侧边栏折叠为顶部横向导航，顶栏隐藏
≤720px ：内容区 16px 边距，表格转卡片，编辑器上下堆叠
```

### 2.3 关键跳转路径

| 起点 | 触发 | 终点 |
|---|---|---|
| 仪表盘指标卡 | 点击「待审核留言」 | `#/comments`（默认筛选待审核） |
| 仪表盘「待办」 | 点击失败任务 | `#/jobs` |
| 文章列表 | 行标题 / 「编辑」 | `#/editor?id=<id>` |
| 文章列表 | 「预览」 | 新窗口签名 URL |
| 编辑器 | 「返回列表」 | `#/posts`（脏数据先确认） |
| 编辑器 | 插图 | 调 `/media/upload`，插入 `/m/<assetId>` |
| 留言 | 行内「文章」链接 | 现有实现为「按文章筛选」，保留 |
| 设置 | 保存 | 依次 PUT modules → site → media（现有实现串行，保留） |

---

## 3. 页面清单

> 数据来源一律写明接口；「空态」描述第一屏文案与主操作；「主操作」只保留一个视觉主按钮（`ui-btn--primary`）。

### 3.1 仪表盘 `#/dashboard`

| 项 | 内容 |
|---|---|
| 目的 | 一屏回答「有多少活要干」 |
| 数据 | `GET /api/admin/dashboard` → `posts{draft,published,archived}`、`comments{pending,approved}`、`media.total`、`pages{...}`、`jobs[]{status,total}`、`providers[]{provider,healthy}`、`recentPosts`、`recentComments`、`backups` |
| 布局 | ① 页头（H1 + 「上传媒体 / 新建文章」）② **6 个指标卡**（自适应 `minmax(168px,1fr)` 栅格）③ 左栏：30 天访问趋势（纯 CSS 柱）+ 最近文章表；右栏：存储后端健康 / 待办 / 快捷入口 |
| 主操作 | 「新建文章」（primary），次操作「上传媒体」 |
| 交互 | 指标卡整卡可点，跳到对应页面；待办条目直达 |
| 空态 | 无文章 → 指标卡显示 0，最近文章区显示空态 + 「新建文章」；无 provider 健康记录 → 「尚无健康记录，上传一次或等待 Cron 检查」 |
| 说明 | `jobs` 只有分布没有明细，指标卡显示总数，点进去看 `#/jobs`；`backups` 只有最近 5 条 |

### 3.2 文章列表 `#/posts`

| 项 | 内容 |
|---|---|
| 数据 | `GET /api/admin/posts?status&page&pageSize(20)&q&tag&sort(published\|updated)` |
| 布局 | 页头（总数分项：草稿/已发布/已归档）→ 筛选栏（搜索 + 标签 + 排序 + 重置/筛选）→ 状态分段控件（全部/草稿/已发布/已归档，带计数）→ 表格 → 分页 |
| 列 | 选择框（**【假设】** 批量，需接口）、标题+slug 双行、状态标签、标签 chips、发布时间、更新时间、行操作 |
| 主操作 | 「新建文章」；行操作：编辑 / 预览 / 发布·下架 / 归档 / 删除 |
| 状态 | 加载=骨架行；筛选无命中=「当前筛选条件下没有结果 + 清空筛选」；首次=「还没有文章 + 新建文章」；错误=红条 + 保留已有数据不清屏 |
| 风险点 | 现有「删除」用 `window.confirm`，新版改为原生 `<dialog>`；删除会级联正文/版本/留言，文案必须写明 |
| 排序 | 后端只支持 `published|updated`，UI 不得展示「按标题/按浏览量」等不存在选项 |

### 3.3 编辑器 `#/editor?id=`

| 项 | 内容 |
|---|---|
| 数据 | `GET /posts/:id`、`GET /posts/:id/versions`；保存 `POST /editor/save`；发布 `POST /editor/publish`；预检 `POST /preflight`；预览 `POST /editor/preview` |
| 布局 | 页头（标题 + 状态标签 + 同步状态 + 保存/预览/发布/更多）→ 元信息卡（标题、slug、摘要）→ **左右分栏**：左 Markdown（工具栏 + 单色等宽编辑区），右实时预览；右列 300px：发布设置（标签、变更说明、版本入口）/ 封面【假设】/ 状态自检 |
| 主操作 | 「发布」（primary）；保存为次操作，自动保存 2.5s 节流并在页头给出「已同步 / 自动保存中」 |
| 关键约束 | ① 必须回传 `tags`，否则保存一次清空一次标签（现有代码注释已说明）② slug 留空不提交 ③ 预检不阻断发布，用黄色 banner 提示 |
| 长内容 | 编辑区 `min-height:46vh`，预览区独立滚动；版本历史用抽屉而非弹窗，避免遮挡正文 |
| 离开保护 | 脏数据时「返回列表」与侧栏跳转均需确认 |

### 3.4 特殊页面 `#/pages` + 导航

| 项 | 内容 |
|---|---|
| 数据 | `GET/PUT /api/admin/pages`、`GET /pages/:id`、`POST /pages`、`DELETE /pages/:id`、`GET/PUT /api/admin/nav` |
| 布局 | 页头（新建页面）→ 页面表（标题+slug、状态、**显示在导航**开关、排序、允许留言、操作）→ 导航菜单卡（页面/外链、路径、移除；保存整体替换） |
| 主操作 | 「新建页面」 |
| 注意 | `show_in_nav`/`allow_comments` 是 `INTEGER 0/1`，UI 用开关但提交时转布尔/数字要与后端一致；`nav` 保存是**整体替换**，UI 必须有「未保存」提示 |

### 3.5 媒体库 `#/media`

| 项 | 内容 |
|---|---|
| 数据 | `GET /media/list`（assets + locations）、`GET /media/health`、`POST /media/upload`、`PATCH/DELETE /media/assets/:id`、`POST /media/assets/:id/mirror` |
| 布局 | 页头（复制链接 / 上传）+ 镜像状态分段 + provider 健康行 + **网格**（4:3 缩略图 / `/m/<id>` / 各后端标签）+ 删除风险提示条 |
| 主操作 | 「上传」（primary） |
| 为什么改网格 | 现有是 8 列表格，缩略图 56px、信息密度高但扫读差；图片资产以视觉为主，网格更合适；单卡片仍保留 alt、复制、重镜像、删除入口（点击卡片打开右侧详情面板）**【假设】** 详情面板 |
| 空态 | 「还没有媒体文件。支持 png、jpeg、gif、webp，单个文件不超过 10 MiB」+ 上传 |

### 3.6 留言 `#/comments`

| 项 | 内容 |
|---|---|
| 数据 | `GET /comments?status&page&pageSize(20)&postId&q`、`POST /comments/{approve\|hide\|delete}/:id`、`POST /comments/reply/:id` |
| 布局 | 页头（审核模式 + 待审数量 + 「全部通过」）→ 筛选（关键词 + 所属文章）→ 状态分段（全部/待审核/已通过/已隐藏）→ 表格：作者+邮箱、内容、所属文章、时间、状态、操作 |
| 主操作 | 行内「通过」；批量通过**【假设】** 需接口 |
| 状态映射 | `pending→待审核(warn)`、`approved→已通过(ok)`、`spam→已隐藏(neutral)`、`deleted→已删除(danger)`；**注意**后端 `hide` 写的是 `spam`，UI 用「隐藏」而标签显示「已隐藏」，需在文案里统一 |
| 回复 | 管理员回复以 `approved` 留言挂在目标下，界面显示为「管理员」子项，不显示邮箱 |

### 3.7 访问统计 `#/analytics`

| 项 | 内容 |
|---|---|
| 数据 | `GET /analytics?days=7\|30\|90` → `totals{pv,uv,days}`、`days[]`、`uv[]`、`topPaths`、`referers`、`devices`、`countries` |
| 布局 | 页头（时间窗分段）→ 4 指标卡 → PV 趋势柱 → 「热门页面/来源/设备」三卡（水平条形） |
| 说明 | 必须保留现有口径说明（PV 排除管理端/预览/`/m/`/爬虫；当天可能尚未聚合），因为数字会被质疑 |
| 图表 | 纯 CSS bar，柱高归一，附数值文本；不用 canvas/SVG 库 |

### 3.8 发布流程 `#/jobs`

| 项 | 内容 |
|---|---|
| 数据 | `GET /jobs?status&limit=100`、`POST /jobs/retry{id}` |
| 布局 | 页头（刷新）+ 说明 banner + 状态分段 + 表格（文章、任务种类、状态、重试次数、创建时间、重投） |
| 状态映射 | `pending 排队中(neutral)`、`processing 处理中(info)`、`completed 已完成(ok)`、`failed 失败(danger)`；`completed` 行禁用重投 |
| 说明 | 必须保留「本地 dev 队列不消费」的解释，否则「排队中卡住」会被当成 bug |

### 3.9 设置 `#/settings`

| 项 | 内容 |
|---|---|
| 数据 | `GET/PUT /settings/modules`、`/site`、`/media`；`POST /export`、`/backup` |
| 布局 | 四张卡：模块（留言开关 + 审核模式 manual/auto + 统计开关）、站点信息（name/description/origin）、媒体（defaultProvider/fallbackProviders/密钥状态）、数据与备份（导出、备份、最近备份时间）+ 安全说明条 |
| 主操作 | 「保存」（一次串行保存三组，沿用现有实现） |
| 密钥 | 只显示「已配置 / 未配置」状态；`saveMedia` 只提交 provider 字段（与 `api.ts` 签名一致） |

### 3.10 登录 `#/login`（真实为未授权时的沉浸视图）

| 项 | 内容 |
|---|---|
| 数据 | `GET /session` → `authorized` / `notice`；`POST /login` |
| 布局 | 居中 380px 卡片：品牌 + 「输入管理员口令以继续」+ 口令输入 + 主按钮 + 说明 |
| 状态 | 口令错误=`field__error` + `aria-invalid`；锁定=「失败次数过多，请稍后再试」；`notice`（DEV 模式 / 未配置 SESSION_SECRET）=黄色信息条，不可忽略 |
| 安全 | 输入框 `type=password`、`autocomplete=current-password`、提交中禁用按钮并显示 spinner |

---

## 4. 关键组件规格

命名与 `admin/src/styles/ui.css`、`admin/src/ui/components.tsx` 一一对应。尺寸单位 px，间距取 4pt 栅格令牌。

### 4.1 列表 / 表格 `ui-table`

| 属性 | 规格 |
|---|---|
| 容器 | `ui-table-wrap`：1px `--separator` 边框，`--radius-xl`(16) 圆角，横向可滚，白/深色卡底 |
| 行高 | 常规 44px（padding 12/16）；紧凑 `--compact` 32px+ |
| 表头 | 12px、`--label-tertiary`、`--weight-semibold`、`--bg-tertiary` 底、sticky |
| 主信息 | 标题 `ui-table__primary` 单行截断（max 360px）+ slug `ui-table__sub` 等宽 12px 次行 |
| 数字列 | `tabular-nums`，右对齐，`--label-secondary` |
| 操作列 | 右对齐、按钮间距 4px、**默认最多 3 个可见**，其余进 `⋯` 菜单**【假设】** |
| 悬停 | 整行 `--fill-secondary`，`150ms` |
| 选中 | 复选框列 44px 宽，`aria-label` 必须写「选择该行」 |
| 窄屏 ≤720 | `ui-table--stack`：`thead` 隐藏，行→卡片，单元格 `display:flex`，`td::before` 取 `data-label` 作字段名；标题与 slug 100% 宽并截断 |

**落地要求**：每个 `<td>` 必须有 `data-label`，否则窄屏无字段名。

### 4.2 筛选与搜索 `ui-filterbar` / `ui-search` / `ui-segmented`

| 组件 | 规格 |
|---|---|
| 筛选栏 | 卡片式容器（1px 边框 + 16 圆角 + sm 阴影），控件 `align-items:flex-end`，搜索框 `flex:1 1 220px`，其余 `flex:1 1 180px`，操作按钮右对齐 |
| 搜索 | 左侧 16px 线性图标，输入框左内边距 32px；Enter 提交，`Ctrl/⌘+K` 聚焦（预览页已实现） |
| 分段控件 | 32px 高、`--fill-secondary` 底、选中项白底 + sm 阴影 + semibold；计数用 `tabular-nums`；`role=group` + `aria-pressed` |
| 何时用下拉、何时用分段 | 选项 ≤4 且互斥 → 分段；否则下拉 |
| 行为 | 筛选变更后页码回 1（现有 `PostList` 已有该逻辑，必须保留）；「重置」清空所有条件并立即请求 |

### 4.3 编辑器 `editor-grid` / `editor-split`

| 区块 | 规格 |
|---|---|
| 元信息卡 | 两列栅格（标题 1fr + slug 200px），摘要跨两列；标签、变更说明放右列 |
| 编辑区 | 左栏 `min-width:0`，单色等宽 13px / 1.75 行高；工具栏 30×30 图标按钮，悬停 `--fill-secondary` |
| 预览 | 右栏 `--bg-tertiary` 底、与左栏 1px 分隔；标题层级 20/17/13；代码块 `--fill-primary` 底 4px 圆角 |
| 实时预览口径 | 现有 `previewHtml()` 只做轻量转换，**必须在 UI 上写明「最终以服务端渲染为准」**，避免作者误判排版 |
| 自动保存 | 2.5s 节流；页头显示「自动保存中… / 已同步」；失败时保留内容并提示可手动保存 |
| 发布预检 | 黄条 banner，列出 `issues`，不阻断；`ok=false` 时发布按钮仍可用 |
| 版本历史 | 抽屉（360px，右侧滑入，`320ms` `--ease-out`）**【假设】**；每条显示时间 + `change_note` + 回退；回退前二次确认（现有 `window.confirm` 换 `<dialog>`） |

### 4.4 表单 `ui-field` / `ui-input` / `ui-switch`

| 元素 | 规格 |
|---|---|
| 输入框 | 高 36px（触控场景 44px），`--radius-md`(10)，1px `--separator-strong`，聚焦时边框 `--accent` + `0 0 0 3px accent/28%` |
| 标签 | 13px `--label-secondary`，位于控件上方 4px；必填在标签后加红色 `*` |
| 辅助说明 | 12px `--label-tertiary`，控件下方 4px |
| 错误 | 12px `--danger`；控件加 `aria-invalid=true` 并切红边 + 红色焦点环 |
| 开关 | 44×26 轨道，滑块 20px，开启 `--ok`，过渡 `220ms` `--ease-spring`；底层是原生 `checkbox`，保证键盘与读屏 |
| 禁用 | 整体 `opacity:.45` + `cursor:not-allowed`，保留可读性 |

### 4.5 弹窗（危险操作）`ui-dialog`

| 属性 | 规格 |
|---|---|
| 实现 | 原生 `<dialog>` + `showModal()`：自带焦点陷阱、Esc 关闭、`::backdrop` |
| 宽度 | `min(480px, 100vw-32px)`；圆角 16；阴影 `--shadow-lg` |
| 结构 | 标题（Semibold 15）+ 说明（13 / 1.65，必须写明不可逆范围）+ 右对齐「取消 / 危险确认」 |
| 危险色 | 确认按钮 `--danger` 实底 + 白字；标题 `--danger` |
| 动效 | 入 220ms `scale(.96→1)` + 淡入；`prefers-reduced-motion` 时瞬时 |
| 何时用 | 删除文章 / 删除媒体 / 删除页面 / 删除留言 / 版本回退 / 离开未保存页面 |
| 不用 | 普通保存、筛选、翻页（不打断） |

### 4.6 通知

| 类型 | 组件 | 规格 |
|---|---|---|
| 页面内持久提示 | `ui-banner`（info/ok/warn） | 1px 同色边框 + 12% 同色底；用于预检、模块停用、密钥未配置、队列说明 |
| 瞬时结果 | `ui-toast` | 固定右下 24px，`glass-bg` + 20px 模糊 + `--shadow-lg`；左侧 3px 状态色；3.6s 自动消失，可手动关闭；`aria-live=polite`，错误用 `role=alert` |
| 错误 | `ui-error` | 红边 + 12% 红底 + `role=alert`；**保留同屏已有数据**，不清屏 |
| 全局失效 | 401 → 派发 `cf-blog:unauthorized` | 回登录视图，并 toast「会话已过期，请重新登录」 |

优先级：401 横幅 > 表单内错误 > toast；同一时刻 toast 最多 3 条。

### 4.7 状态标签 `ui-badge`

| 语义 | 语气色 | 着色规则 |
|---|---|---|
| 已发布 / 已通过 / 健康 / 已完成 | ok `#248a3d` / `#30d158` | 14% 底 + 实色字 + 6px 圆点 |
| 待审核 / 已归档 | warn `#b25000` / `#ff9f0a` | 同上 |
| 失败 / 异常 / 已删除 | danger | 同上 |
| 处理中 | info（indigo） | 同上 |
| 草稿 / 已隐藏 / 未检查 / 排队中 | neutral `--label-secondary` | `--fill-primary` 底 |

**可达性硬规则**：颜色不能单独承载信息——徽标必须带文字；圆点只是辅助；色盲用户可仅凭文字区分。

### 4.8 空态 / 骨架 / 分页

| 组件 | 规格 |
|---|---|
| `ui-empty` | 虚线 1px 边框 + 16 圆角 + 48px 图标圆角方块 + 标题（Semibold 15）+ 说明（≤420px 居中 13px）+ 主/次操作；区分「首次为空」与「筛选无结果」两种文案 |
| `ui-skeleton` | 渐变 shimmer 1.4s 循环，行高 12px，首列 70% 其余 40%；**替代纯文字「加载中」**，减少布局跳动 |
| `ui-pagination` | 左「共 N 条 · 显示 a–b」+ 右「上一页 / 第 x / y 页 / 下一页」，两侧按钮禁用而非隐藏 |

---

## 5. 设计令牌

> 权威来源：`admin/src/styles/tokens.css`。预览页 `admin/design/preview.html` 内嵌同一份取值。改一处必须同步另一处（文档此处为第三份快照）。

### 5.1 颜色

| 令牌 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--label-primary` | `#1d1d1f` | `#f5f5f7` | 正文/标题 |
| `--label-secondary` | `rgba(60,60,67,.6)` | `rgba(235,235,245,.6)` | 次要文字 |
| `--label-tertiary` | `rgba(60,60,67,.42)` | `rgba(235,235,245,.42)` | 表头/提示 |
| `--bg-primary` | `#f5f5f7` | `#0b0b0d` | 页面底 |
| `--bg-secondary` | `#ffffff` | `#1c1c1e` | 卡片/输入 |
| `--bg-tertiary` | `#fbfbfd` | `#242426` | 表头/预览底 |
| `--fill-primary` | `rgba(120,120,128,.14)` | `rgba(120,120,128,.32)` | 按钮灰底/徽标中性 |
| `--fill-secondary` | `rgba(120,120,128,.08)` | `rgba(120,120,128,.18)` | 悬停/分段底 |
| `--separator` | `rgba(60,60,67,.16)` | `rgba(84,84,88,.55)` | 分割线 |
| `--separator-strong` | `rgba(60,60,67,.29)` | `rgba(84,84,88,.75)` | 输入边框 |
| `--glass-bg` | `rgba(250,250,252,.76)` | `rgba(18,18,20,.74)` | 侧栏/顶栏毛玻璃 |
| `--accent` | `#007aff` | `#0a84ff` | 主操作/链接/焦点 |
| `--accent-tint` | `rgba(0,122,255,.10)` | `rgba(10,132,255,.18)` | 选中底/次级按钮 |
| `--ok` / `--ok-tint` | `#248a3d` / `rgba(52,199,89,.14)` | `#30d158` / `.16` | 成功/已发布 |
| `--warn` / `--warn-tint` | `#b25000` / `rgba(255,149,0,.14)` | `#ff9f0a` / `.16` | 待审核/预检 |
| `--danger` / `--danger-tint` | `#ff3b30` / `rgba(255,59,48,.10)` | `#ff453a` / `.16` | 删除/错误 |
| `--info` / `--info-tint` | `#5856d6` / `rgba(88,86,214,.10)` | `#5e5ce6` / `.18` | 处理中/说明 |

> 文字色对：`--ok` 用 `#248a3d` 而非系统绿 `#34c759`，因为后者在白底上对比度仅约 2.1:1，不满足正文 4.5:1；`#248a3d` 白底约 4.9:1。深色模式反用系统绿（深底上足够）。

### 5.2 字号与行高

| 令牌 | 值 | 用途 |
|---|---|---|
| `--text-2xs` | 11px | 徽标数字 |
| `--text-xs` | 12px | 表头、辅助说明 |
| `--text-sm` | 13px | 表格正文、卡片说明 |
| `--text-base` | 14px | 界面基础字号 |
| `--text-md` | 15px | 分区标题、弹窗标题 |
| `--text-lg` | 17px | 顶栏/页面标题（紧凑） |
| `--text-xl` | 20px | 窄屏 H1 |
| `--text-2xl` | 22px | 桌面 H1 |
| `--text-3xl` | 28px | 指标数值 |
| 行高 | 1.25 / 1.5 / 1.65 | 标题 / 正文 / 长文与弹窗说明 |
| 字重 | 400 / 500 / 600 / 700 | 常规 / 交互 / 标题 / 数值与 H1 |

字体栈：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Microsoft YaHei", ...`；等宽用 `--font-mono`（slug、路径、错误码）。

### 5.3 间距（4pt 栅格）

`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40`；卡片内边距 20，卡片间距 12，内容区边距 24（窄屏 16），分区之间 20–24。

### 5.4 圆角

`6`（tag）/ `8`（小控件、侧栏项）/ `10`（按钮、输入）/ `12`（提示条）/ `16`（表格容器、弹窗、空态）/ `20`（卡片）/ `9999`（徽标、开关）。

### 5.5 阴影

| 令牌 | 浅色 | 深色 |
|---|---|---|
| `--shadow-sm` | `0 1px 2px rgba(0,0,0,.06), 0 1px 1px rgba(0,0,0,.04)` | `0 1px 2px rgba(0,0,0,.5)` |
| `--shadow-md` | `0 4px 10px rgba(0,0,0,.07)` | `0 6px 16px rgba(0,0,0,.5)` |
| `--shadow-lg` | `0 12px 28px rgba(0,0,0,.12)` | `0 18px 40px rgba(0,0,0,.62)` |
| `--shadow-focus` | `0 0 0 3px rgba(0,122,255,.28)` | `0 0 0 3px rgba(10,132,255,.45)` |

深色不用亮色阴影，全部用纯黑加大透明度。

### 5.6 动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--duration-instant` | 90ms | 按下反馈 |
| `--duration-fast` | 150ms | 悬停、按钮态 |
| `--duration-base` | 220ms | 弹窗入、toast、开关 |
| `--duration-slow` | 320ms | 抽屉滑入 |
| `--ease-standard` | `cubic-bezier(.25,.1,.25,1)` | 通用 |
| `--ease-out` | `cubic-bezier(.16,1,.3,1)` | 元素进入 |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | 开关滑块 |

`@media (prefers-reduced-motion: reduce)` 下所有时长降为 1ms（tokens.css 已覆盖 `--duration-*`）。

### 5.7 控件尺寸

`--control-sm 32` / `--control-md 36` / `--control-lg 44`；`--hit-target 44`。**图标按钮为 36×36，但可点击区域通过 padding 补足到 44**（窄屏尤其重要）。

### 5.8 深浅色切换策略

- 令牌用 `:root[data-theme="light"|"dark"]` 显式覆盖；未设置属性时由 `prefers-color-scheme` 兜底。
- 预览页：顶栏按钮切换，`localStorage` 记忆；也可用 `?theme=dark` 强制。
- 正式实现：建议在 `main.tsx` 读取偏好写入 `document.documentElement.dataset.theme`，保留系统跟随作为默认**【假设】**（需新增 1 个极小模块，无新依赖）。

---

## 6. 交互与状态覆盖

### 6.1 五态矩阵

| 状态 | 表现 | 关键要求 |
|---|---|---|
| 加载 | 表格区骨架行（首屏）；按钮转 spinner 并禁用；页头保留 | **不做全屏遮罩**，保留布局骨架 |
| 空（首次） | `ui-empty` + 主操作 + 一句「数据存在哪、怎么产生」的解释 | 例：文章空态说明「以 Markdown 存入 D1」 |
| 空（筛选） | `ui-empty` + 「清空筛选」 | 文案必须区别于首次空态 |
| 错误 | `ui-error`（`role=alert`）+ 重试按钮；保留已有数据 | 401 例外：切回登录 + toast |
| 成功 | toast（ok）或 banner（ok），并刷新对应区块 | 不整页 reload |
| 禁用 | `opacity .45` + `cursor:not-allowed` + 保留文字 | 已归档文章不能「归档」；已完成任务不能「重投」 |
| 部分成功 | 媒体删除时 `providerFailures` 非空 → warn banner 列出失败后端 | 现有文案已处理，保留 |

### 6.2 长内容

- 表格标题单行截断 + 双行 slug，`title` 属性给完整值；卡片内长标题在窄屏 100% 宽后截断。
- 正文长段落：行高 1.65，最大宽度 `--content-max`；编辑器预览区独立滚动。
- 长 URL / 长 slug：`overflow-wrap` + 等宽字体，禁止撑破容器（已用 `overflow-x:hidden` 与 `min-width:0` 双重兜底）。
- 长列表：分页（文章/留言）或 `limit` 上限（任务 100–200）；不无限滚动。

### 6.3 窄屏与移动端

| 断点 | 行为 |
|---|---|
| >1024 | 侧栏 244 固定 + 顶栏；指标卡 `auto-fit minmax(168px,1fr)` |
| ≤1024 | 侧栏变顶部横向滚动导航（分组用分隔线，标题隐藏），顶栏隐藏，编辑器/仪表盘双栏变单栏 |
| ≤720 | 内容 16px 边距；指标卡两列；筛选控件占满整行；表格转卡片（`data-label`）；分段控件横向滚动不换行；toast 撑满宽度；登录卡片 16px 边距 |
| 触控 | 可点击元素 ≥44px；删除等危险操作不放在滑动位置 |

### 6.4 可达性

| 项 | 措施 |
|---|---|
| 对比度 | 正文 ≥4.5:1（`--ok`/`--warn` 已按此选定实色）；UI 边框与图标 ≥3:1 |
| 键盘 | 全部交互可 Tab 到达；`:focus-visible` 2px `--accent` 外环 + 2px offset；弹窗焦点进入后限制在内部，Esc 关闭 |
| 跳转链接 | 首个可聚焦元素「跳到主内容」，主区 `tabindex=-1` |
| 语义 | 导航 `aria-current="page"`；分段 `aria-pressed`；受控区域 `aria-busy`；错误 `role=alert`；toast `aria-live=polite` |
| 表单 | `label[for]` 与控件 id 对应；错误用 `aria-invalid`；必填标记在文字上而非仅颜色 |
| 字号缩放 | 字号用 `rem`，`html` 不锁 `font-size`；浏览器放大 200% 时布局不重叠（栅格 + 断点保证） |
| 减少动效 | `prefers-reduced-motion` 全时长归 1ms |
| 颜色独立语义 | 状态徽标带文字；图表带数值文本 |

---

## 7. 与当前项目的集成方式

### 7.1 新增文件（已落地，可直接使用）

```
admin/src/styles/tokens.css        # 设计令牌（含深浅色、旧变量别名）
admin/src/styles/ui.css            # 壳层 + 通用组件样式（ui- 前缀）
admin/src/ui/components.tsx        # Badge / StatusBadge / CommentStatusBadge / JobStatusBadge /
                                   # HealthBadge / EmptyState / TableSkeleton / Banner / ErrorAlert /
                                   # ConfirmDialog / Segmented / Pagination / Field / formatDateTime
admin/design/preview.html          # 单文件可交互预览（零依赖，图标走 CDN）
```

`admin/src/main.tsx` 已按 `tokens.css → ui.css → admin.css` 顺序引入，后者可覆盖前者，既有页面视觉不受影响。

### 7.2 可复用的现有资产

| 需要 | 直接用 |
|---|---|
| 请求与错误中文化 | `admin/src/api.ts` 的 `api<T>()`、`errorText()`、`translateMessage()` |
| 401 回登录 | `UNAUTHORIZED_EVENT`（`App.tsx` 已监听） |
| 类型定义 | `admin/src/types.ts`（与 Worker 端 `src/types.ts` 对齐，勿另建） |
| 旧状态组件 | `admin/src/ui/State.tsx` 的 `Loading/Empty/ErrorBox` 保留；新页面改用 `components.tsx` |
| 旧样式 | `.toolbar/.card/.cards/.notice/.error/.empty/.login` 保留；新壳层用 `ui-` 类，不冲突 |
| 主题色 | `tokens.css` 里 `--fg/--bg/--muted/--line/--accent/--danger/--ok/--surface` 已映射到新令牌，旧样式自动吃到新配色 |

### 7.3 分步接入（低风险顺序，每步可独立提交）

1. **样式层**（已完成）：加 tokens/ui 两个 css 并调换 `main.tsx` 引入顺序。视觉变化仅限变量值，`typecheck` 与 `build:admin` 均通过。
2. **壳层**：把 `App.tsx` 的 `<header class="admin-header">` 换成 `ui-shell` + `ui-sidebar` 结构（导航分组数据复用现有 `NAV_GROUPS`），登录视图改用 `login-wrap`。路由判断逻辑**不动**。
3. **列表页**：`PostList` / `CommentManager` / `JobsPanel` / `PageList` 把表格换成 `ui-table`（补 `data-label`），筛选区换 `ui-filterbar` + `ui-segmented`，状态列换 `StatusBadge`，删除确认换 `ConfirmDialog`，加载换 `TableSkeleton`。
4. **编辑器**：`Editor` 元信息区与分栏改用 `editor-grid/editor-split`，工具栏与右列按 §4.3 重排；自动保存与脏数据逻辑**不动**。
5. **仪表盘 / 统计 / 设置**：指标卡换 `ui-stat`，图表保留纯 CSS；设置页四卡栅格化。
6. **收口**：`npm run typecheck:admin && npm run build:admin && npm test`。

### 7.4 路由挂载位置

- 壳层：`admin/src/App.tsx`（`renderRoute()` 继续按 hash 分派，不需要新路由库）。
- 页面级：`admin/src/modules/<域>/<Page>.tsx`，与现有目录一致（不新建顶层目录）。
- 通用件：`admin/src/ui/components.tsx`（同目录下新增具体组件文件亦可，如 `ui/Badge.tsx`，但需保持 `ui/` 单一职责）。
- 预览：`admin/design/preview.html` 是设计交付物，**不参与** Vite 构建（不在 `admin/index.html` 引用，`base:"./"` 与 `outDir: ../dist/admin` 不受影响）。

### 7.5 数据对接

| 页面 | 接口 | 现有封装 |
|---|---|---|
| 仪表盘 | `/api/admin/dashboard` | `dashboardApi.summary()` |
| 文章 | `/api/admin/posts*` | `postsApi.list/get/remove/versions/restore` |
| 编辑 | `/api/admin/editor/*`、`/preflight` | `editorApi.*`、`jobsApi.preflight()` |
| 媒体 | `/api/admin/media/*` | `mediaApi.*` |
| 留言 | `/api/admin/comments*` | `commentsApi.*` |
| 统计 | `/api/admin/analytics` | `analyticsApi.summary()` |
| 页面/导航 | `/api/admin/pages*`、`/nav` | `pagesApi.*` |
| 任务 | `/api/admin/jobs*` | `jobsApi.*` |
| 设置/导出/备份 | `/api/admin/settings/*`、`/export`、`/backup` | `settingsApi.*` + `api()` |

**约定**：新页面一律经 `api.ts` 的封装取数（不要直接 `fetch`），以保证 401 事件、中文错误与 `{code,data,message}` 解包统一。

### 7.6 需要后端补齐才能完全兑现的设计点

| 设计点 | 缺口 | 处理 |
|---|---|---|
| 文章批量操作 | 无批量接口 | 标记【假设】，接口就绪前不加「批量删除/发布」按钮 |
| 标签聚合页 | 标签在 `frontmatter_json`，仅支持 `LIKE` 过滤 | 标记【假设】，需新增聚合查询或物化表 |
| 封面图 | `posts` 无 `cover` 列 | 编辑器封面区标注【假设】，不提交 |
| 仪表盘访问趋势 | `DashboardData` 不含 `days[]` | 现方案另调 `/analytics` 取趋势；或后端给 dashboard 加字段 |
| 留言批量通过 | 无批量接口 | 逐条调用，按钮标注【假设】 |
| 媒体详情面板 | 无 `GET /media/assets/:id` | 用 `list` 结果本地查找，够用 |
| 主题持久化 | 无偏好字段 | `localStorage` 即可，不落库 |

---

## 8. 交付形式与验收

### 8.1 交付物

| 交付物 | 路径 | 说明 |
|---|---|---|
| 设计文档 | `docs/design/admin-ui-design.md` | 本文件，8 项内容齐全 |
| 可交互预览 | `admin/design/preview.html` | 单文件，覆盖 11 个视图，深浅色、窄屏、状态陈列；双击/按钮切主题；`?theme=dark` 强制 |
| 设计令牌 | `admin/src/styles/tokens.css` | 颜色/字号/间距/圆角/阴影/动效，浅深两套 |
| 组件样式 | `admin/src/styles/ui.css` | 壳层与通用组件，含 ≤1024 / ≤720 响应式 |
| 组件实现 | `admin/src/ui/components.tsx` | 13 个可复用组件，全部类型标注完整 |
| 接入改动 | `admin/src/main.tsx` | 样式引入顺序（唯一改动，可随时回滚） |

### 8.2 验收清单

- [x] `npm --prefix admin exec tsc --noEmit` 通过
- [x] `npm run build:admin` 通过，无 esbuild CSS 告警
- [x] 预览页脚本语法正确；`div/table/section` 标签配平；11 个视图齐全
- [x] 桌面 1440px：仪表盘 / 文章 / 编辑器 / 媒体 / 留言 / 统计 / 任务 / 设置 / 页面 / 登录 逐页目检
- [x] 深色模式：仪表盘、文章、状态陈列、登录逐页目检，无低对比
- [x] 窄屏 390px：导航横向单行、表格转卡片、标题与 slug 截断、无横向滚动
- [x] 键盘：分段控件 `aria-pressed`、弹窗 Esc 关闭、`⌘/Ctrl+K` 聚焦搜索
- [ ] 自动化 UI 测试：项目当前无浏览器测试依赖，本次未新增（见 8.3）

### 8.3 已知取舍与待确认

1. **未引入浏览器测试依赖**：项目 `devDependencies` 无 Playwright/Puppeteer，按「不引入未指定新依赖」的约束，预览页的视觉验证通过无头截图人工目检完成，未写入 CI。
2. **预览页图标走 CDN**：CDN 不可达时图标缺失但布局不破。正式组件建议内联 SVG（`ui/components.tsx` 当前只用文本符号，未依赖任何图标字体）。
3. **`--accent` 蓝与现有 `--accent #0969da` 不同**：新令牌改用 Apple 系统蓝 `#007aff`。若希望保持 GitHub 风格，只需改 `tokens.css` 一处。
4. **状态与组件页仅用于验收**：不进正式导航，避免把设计陈列页当成功能页发布。
5. **修改「删除」确认方式**：从 `window.confirm` 改为 `<dialog>` 是行为变更（可 Esc、可点遮罩外区域行为不同），需在 PR 描述中说明。
