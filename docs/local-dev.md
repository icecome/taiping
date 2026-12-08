# 本地启动与验收（后台可视）

> 目标读者：需要在本机把 cf-blog 跑起来、打开 `/admin` 后台做功能验收的开发者。
> 覆盖范围：本机平台依赖修复、本地配置、数据初始化、启动、验收清单、报错速查。
> 从哪读起：第 1 节是本次实测通过的最小路径，照抄即可；第 5 节用于排查失败。

---

## 1. 前置条件

| 项 | 要求 | 本机实测值 |
| --- | --- | --- |
| 操作系统 | Windows x64 | win32-x64 |
| Node.js | 20 及以上 | v24.21.0 |
| npm | 10 及以上 | 12.0.2 |
| 网络 | 能访问 `registry.npmjs.org` | 可访问（仅安装期需要，运行时全本地） |
| Cloudflare 账号 | **不需要** | `--local` 模式不联网 |

`node_modules` 必须是在本机平台重新安装的。从其他平台（如 Linux 容器）拷来的 `node_modules` 会让 wrangler 与 vitest 直接启动失败，见第 5 节错误码 1、2。

---

## 2. 首次准备（只需执行一次）

### 2.1 补装本机平台原生包

`wrangler` 依赖 `@cloudflare/workerd-windows-64`、`vitest` 依赖 `@rolldown/binding-win32-x64-msvc`、`vite` 依赖 `@rollup/rollup-win32-x64-msvc`、`esbuild` 依赖 `@esbuild/win32-x64`。lockfile 已收录这些条目，但若此前在 Linux 上装过，实际落盘的只有 linux 版本。

```pwsh
# 根目录
npm install --os=win32 --cpu=x64 --no-audit --no-fund

# admin 目录
cd admin
npm install --os=win32 --cpu=x64 --no-audit --no-fund
cd ..
```

预期：根目录 `node_modules/@cloudflare/workerd-windows-64/bin/workerd.exe`、`node_modules/@rolldown/binding-win32-x64-msvc/`、`admin/node_modules/@rollup/rollup-win32-x64-msvc/` 均存在。

### 2.2 构建管理端

```pwsh
npm run build:admin
```

预期：输出 `dist/admin/index.html` 与 `dist/admin/assets/`，并打印 `✓ built in ...ms`。

### 2.3 生成本地变量文件

```pwsh
Copy-Item .dev.vars.example .dev.vars
```

`.dev.vars` 已被 `.gitignore` 忽略。本地验收只需保证以下两行非空，其余占位值不影响启动：

```
SESSION_SECRET=local-session-secret-0123456789abcdef
ENVIRONMENT=development
```

`ENVIRONMENT=development` 时管理端走 dev 绕过，登录口令固定为 `dev`；要验证真实口令链路，把 `ENVIRONMENT` 改为 `production` 并填写 `ADMIN_PASSWORD_HASH`、`ADMIN_PASSWORD_SALT`（生成方式见 `README.md`）。

### 2.4 准备本地配置与资源目录

1. 复制 `dist/admin` 到仓库外目录。`wrangler` 4 的 assets 路由会把目录内的 `index.html` 映射到 `/`，与 Worker 的 `/` SSR 路由冲突，本地首页会变成管理端。仓库外目录 + `html_handling = "none"` 可同时避开这个冲突。

   ```pwsh
   New-Item -ItemType Directory -Force "$env:TEMP\cfblog-assets" | Out-Null
   Copy-Item dist\admin\index.html "$env:TEMP\cfblog-assets\" -Force
   Copy-Item dist\admin\assets "$env:TEMP\cfblog-assets\" -Recurse -Force
   ```

2. 仓库内已提供 `wrangler.local.toml`，其中 `[assets] directory` 指向该临时目录。若换了机器或临时目录名不同，改这一行即可，`wrangler.toml` 保持不动。

### 2.5 初始化本地 D1

```pwsh
node node_modules/wrangler/bin/wrangler.js d1 migrations apply cf-blog --local --config wrangler.local.toml
```

预期：`0001_init.sql` 与 `0002_media_asset_post_id.sql` 均显示 ✅，本地库落在 `.wrangler/state/v3/d1/`，迁移含 7 条默认 `settings` 种子。

---

## 3. 启动与访问

```pwsh
node node_modules/wrangler/bin/wrangler.js dev --config wrangler.local.toml --local --port 8787 --ip 127.0.0.1
```

预期输出 `[wrangler:info] Ready on http://127.0.0.1:8787`，且绑定表显示 `env.DB`、`env.KV`、`env.BUCKET`、`env.PUBLISH_QUEUE`、`env.ASSETS` 全部为 `local` 模式。

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 博客前台 | `http://127.0.0.1:8787/` | Worker SSR 渲染，非管理端 |
| 管理后台 | `http://127.0.0.1:8787/admin` | 需要输入口令 |
| 健康检查 | `http://127.0.0.1:8787/health` | 返回 `{"code":0,"data":{"status":"ok"},"message":"ok"}` |
| 后台直接子路径 | `http://127.0.0.1:8787/admin/settings` | 刷新不 404，回退到 SPA 入口 |

后台登录口令：`ENVIRONMENT=development` 时为 `dev`。

### 3.1 Windows 下调用 CLI 的两个注意点

- `npm run dev` / `npx wrangler` 在本机 PATH 未包含 `node_modules/.bin` 时会报 `'wrangler' 不是内部或外部命令`；直接用 `node node_modules/wrangler/bin/wrangler.js` 最稳。
- `.bin` 下的 `wrangler.cmd` 是 cmd 包装，`execFileSync` 不能直接执行它；脚本里需要调用二进制时，指向 `node_modules/@esbuild/win32-x64/esbuild.exe` 这类真实 `.exe`。

---

## 4. 验收清单

自动化脚本（需先启动服务器）：

```pwsh
bash scripts/verify-local.sh
```

覆盖 22 项，全部通过时输出「通过 22 项，失败 0 项」。手工核对项：

| 检查点 | 通过判据 | 失败判据 |
| --- | --- | --- |
| 首页 SSR | `/` 的 `<title>` 为 `CF Blog - CF Blog`，含文章列表与导航 | 返回 `<title>cf-blog 管理端</title>`，说明 assets 顶掉了 `/` |
| 后台入口 | `/admin` 返回 200 且含 `<div id="root">` | 返回 `{"code":40400,...}`，说明请求没进 Worker |
| 后台静态资源 | `/admin` 页面里 `./assets/index-*.js` 能取到 200 | 控制台白屏、资源 404 |
| 登录 | 输入 `dev` 后出现顶部导航「文章 / 媒体 / 留言 / 统计 / 设置」 | 停在登录页或提示口令错误 |
| 文章 | 文章列表有数据，可新建、编辑、下架、删除 | 表格空、按钮点击报错 |
| 媒体 | 显示「还没有媒体文件」空态与格式说明 | 页面报错或 500 |
| 留言 | 显示筛选与空态 | 页面报错 |
| 统计 | 显示近 30 天 PV、访问趋势、热门页面、来源、设备 | 报 `D1_ERROR` 或空页面 |
| 设置 | 模块开关 / 站点信息 / 媒体配置三块均可读，密钥显示「已配置 / 未配置」 | 页面报错 |

单元与类型检查：

```pwsh
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run
```

预期：`tsc` 无输出；`vitest` 输出 `Test Files 9 passed`、`Tests 186 passed`。

---

## 5. 报错速查

| 现象 | 原因 | 处置 |
| --- | --- | --- |
| `You installed workerd on another platform than the one you're currently using`（提示 `@cloudflare/workerd-linux-64` 存在） | `node_modules` 来自 Linux 平台 | 执行 2.1 的 `npm install --os=win32 --cpu=x64` |
| `Cannot find native binding` / `@rolldown/binding-wasm32-wasi` | vitest 的 rolldown 原生包缺失 | 同上 |
| `Cannot find module '@rollup/rollup-win32-x64-msvc'` | admin 依赖平台不匹配 | 在 `admin/` 下执行 2.1 的第二条命令 |
| `spawnSync npx ENOENT` / `spawnSync ...esbuild.cmd EINVAL` | Windows 下 `npx`、`.cmd` 不能被 `execFileSync` 直接执行 | 改为 `node_modules/@esbuild/<platform>-<arch>/esbuild.exe` |
| `No migrations present at ...\migrations` | 迁移目录默认取 `migrations/`，本项目实际在 `src/db/migrations` | 配置里加 `migrations_dir = "src/db/migrations"`（`wrangler.local.toml` 已含） |
| `/` 返回管理端页面 | assets 把 `index.html` 映射到 `/` | 配 `html_handling = "none"`，且 assets 目录放到仓库外 |
| `/admin` 返回 `{"code":40400}` | `run_worker_first` 未包含 `/admin`，请求被 assets 接管 | `run_worker_first = ["/api/*", "/admin", "/admin/*"]`（两份配置均已含） |
| `/api/admin/analytics` 返回 `D1_ERROR: no such column: count` | `visits` 表无 `count` 列，聚合 SQL 误用 `SUM(count)` | 已修为 `SELECT referer, COUNT(*) AS total FROM visits`，别名不与列名冲突 |
| 后台每个页面的菜单都显示「正在校验会话…」 | `/api/admin/session` 401 或网络失败 | 检查 `.dev.vars` 的 `ENVIRONMENT` 是否 `development` |
| 改完站点原点后 RSS / sitemap 仍是旧域名 | `settings:all` 与 `feed:*` 各有 300 秒 KV 缓存 | 等 TTL 过期，或删 `.wrangler/state/v3/kv/` 下对应命名空间重启 |

---

## 6. 已知限制

- 本地 D1 为空库，除种子 `settings` 外没有文章、留言与媒体，界面多为空态属正常表现。
- 媒体上传在本地不会真正写入 GitHub / S3；`R2` 后端写入本地 `.wrangler/state/v3/r2`，可作为本地验收目标。
- `wrangler dev --local` 不触发真实 Queue 消费与 Cron，发布后异步任务仅在云端生效。
- 生产环境访问后台仍需先执行 `npm run build:admin` 并注入全部 secrets，本地 `.dev.vars` 不随部署上传。
