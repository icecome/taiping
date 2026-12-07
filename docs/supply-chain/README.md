# 依赖与供应链证据

本文记录依赖清单、许可证判定与漏洞审计结论，供发布前核对。数据由 npm 在本地生成，未联网核对 CVE 数据库之外的第三方来源。

## 目录

| 文件 | 内容 | 生成方式 |
| --- | --- | --- |
| `sbom-root.json` | Worker 侧依赖清单（含 devDependencies 的传递依赖），217 个包 | `npm ls --all --json` 展平去重 |
| `sbom-admin.json` | 管理端依赖清单，123 个包 | 同上，在 `admin/` 下执行 |
| `npm-ls-root.json` | Worker 侧原始 `npm ls` 树 | `npm ls --all --json` |
| `npm-ls-admin.json` | 管理端原始 `npm ls` 树 | 同上 |

## 依赖版本现状（2026-12-07）

| 包 | 版本 | 说明 |
| --- | --- | --- |
| `wrangler` | 4.171.0 | 由 3.x 升级，`assets.run_worker_first` 数组形式需要 4.x |
| `@cloudflare/workers-types` | 5.x | 与 wrangler 4 对齐 |
| `vitest` | 4.1.12 | 由 2.x 升级，清除 tinypool / @vitest/mocker 相关漏洞 |
| `esbuild` | 0.28.2 | 显式声明：`tests/scripts.test.ts` 依赖它打包脚本 |
| `vite`（admin） | 7.3.8 | 由 5.x 升级，清除 esbuild 开发服务器漏洞 |
| `@vitejs/plugin-react`（admin） | 5.2.0 | 与 vite 7 配套 |

运行时依赖：Worker 侧为零；管理端仅 `react` 与 `react-dom`（18.3.x）。

## 漏洞审计

```bash
npm audit --omit=dev   # Worker 侧运行时：found 0 vulnerabilities
npm audit              # 含 devDependencies：found 0 vulnerabilities
npm --prefix admin audit   # 管理端：found 0 vulnerabilities
```

结论：截至 2026-12-07，两套 `package-lock.json` 在 `audit` 下均为 0 漏洞。

## 许可证

- 根目录 `LICENSE` 为本项目自身许可（MIT）。
- 全部第三方依赖的许可证为 MIT / Apache-2.0 / BSD-2-Clause / BSD-3-Clause / ISC 组合，未发现 GPL/AGPL 依赖。
- 未引入网络字体或商业字体，页面使用系统字体栈。

## 复核要求

升级任一依赖后需要重跑：`npm test`、`npm run typecheck`、`npm run typecheck:admin`、`npm run build:admin`、`npx wrangler deploy --dry-run`，并更新本页的版本表与 `sbom-*.json`。
