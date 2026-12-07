# cf-blog

基于 Cloudflare Workers 的轻量博客平台：D1 是内容真源，KV 只做运行时缓存，R2 承载导出、备份与媒体镜像，Queues + Cron 承接发布后异步任务。仓库内没有第三方运行时依赖。

## 前置条件

- Node.js 20 及以上，npm 10 及以上
- Cloudflare 账号，已开通 D1、KV、R2、Queues
- `wrangler login` 已完成授权

## 本地开发

```bash
npm install
npm run build:admin      # 构建管理端到 dist/admin（Worker 通过 assets 绑定托管）
cp .dev.vars.example .dev.vars
npm run dev              # 同一端口同时提供 SSR 站点与 /api/* 与管理端
```

`.dev.vars` 至少需要填写：`SESSION_SECRET`、`ADMIN_PASSWORD_HASH`、`ADMIN_PASSWORD_SALT`。
开发环境下把 `ENVIRONMENT` 设为 `development` 可用口令 `dev` 登录；生产环境不要这样设置。

管理员口令哈希的生成方式：

```bash
SALT=$(openssl rand -hex 16)
printf "%s" "$SALT<你的口令>" | openssl dgst -sha256 -hex
# 把 salt 与 64 位十六进制结果分别写入 ADMIN_PASSWORD_SALT、ADMIN_PASSWORD_HASH
```

## 首次部署

1. 生成资源清单并按提示填写 `wrangler.toml`：

   ```bash
   npx tsx scripts/provision.ts
   ```

2. 按清单替换 `database_id` 与 KV `id` 的占位值，执行 D1 迁移：

   ```bash
   npx wrangler d1 migrations apply cf-blog --remote
   ```

3. 注入 secrets（每一项都要真实值，缺 `SESSION_SECRET` 时管理端会直接拒绝服务）：

   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put ADMIN_PASSWORD_HASH
   npx wrangler secret put ADMIN_PASSWORD_SALT
   npx wrangler secret put PREVIEW_SIGNING_SECRET
   ```

4. 部署（先构建管理端，再发布 Worker）：

   ```bash
   npm run deploy
   ```

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 本地启动 Worker |
| `npm run build:admin` | 构建管理端静态产物 |
| `npm test` | 运行 Vitest 单元与集成测试 |
| `npm run typecheck` | Worker 侧 TypeScript 检查 |
| `npm run typecheck:admin` | 管理端 TypeScript 检查 |
| `npm run test:coverage` | 带覆盖率运行测试 |
| `npm run check` | 依次执行上述检查与测试 |
| `npm run deploy` | 构建并部署 |

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `src/index.ts` | Worker 入口：管理端静态资源、health、API 与公开路由分派，queue 与 scheduled 导出 |
| `src/lib/` | 鉴权、统一响应、错误、加密编码、ID、KV 计数器等横切工具 |
| `src/services/` | 文章、版本、设置、发布、队列、导出、缓存、搜索、重定向等领域服务 |
| `src/routes/` | `admin`（管理 API）、`media`（上传与稳定 URL）、`public`（SSR/feed）、`comments`、`analytics` |
| `src/render/` | 零框架 HTML 渲染（Markdown、文章页、列表页、RSS、sitemap、搜索页） |
| `src/media/` | 媒体适配器（GitHub/R2/S3）、镜像、健康检查、稳定 URL |
| `src/modules/` | 内置模块：留言、统计、前台嵌入 |
| `src/db/` | `schema.sql` 与 `migrations/` |
| `admin/` | Vite + React 管理端 |
| `scripts/` | 资源准备、导入、导出、备份的 CLI 脚本 |
| `docs/` | 架构、数据模型、迁移、运维与审查报告 |

## 安全要点

- `SESSION_SECRET` 缺失或为占位值时管理端 fail-closed（一律 401），只有 `ENVIRONMENT=development` 才允许无签名放行。
- 登录必须提交正确口令，失败 5 次后同 IP 15 分钟内返回 429。
- `/api/admin/media/*` 在媒体路由内自行鉴权，不依赖 admin 路由让位。
- 上传限制 10 MiB，只接受 png/jpeg/gif/webp，并校验文件头魔数。
- 草稿预览链接由 `PREVIEW_SIGNING_SECRET` 签名，缺失时拒绝签发。

## 测试

```bash
npm test
```

测试使用内存版 D1/KV/Queue/R2 mock，不访问真实 Cloudflare 资源。
