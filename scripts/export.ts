/**
 * 导出说明脚本（Node/TS）。
 *
 * D1 数据在主线程不可直接读取，本脚本不尝试直连 D1，而是打印调用
 * Worker 管理端 /api/admin/export 的 curl 示例、R2 导出键约定与
 * wrangler r2 object get 取回命令。可用 --out 保存到文件。
 *
 * 运行：npx tsx scripts/export.ts [--origin https://example.com] [--out ./export-guide.md]
 */

import { writeFileSync } from "node:fs";

/** CLI 参数。 */
interface ExportArgs {
  /** Worker 站点原点。 */
  origin: string;
  /** 输出文件；为空时写 stdout。 */
  out: string;
}

/**
 * 解析命令行参数。
 *
 * @param argv process.argv.slice(2)。
 * @returns 解析后的参数。
 */
function parseArgs(argv: string[]): ExportArgs {
  let origin: string = "https://example.invalid";
  let out: string = "";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--origin" && index + 1 < argv.length) {
      origin = argv[index + 1];
      index += 1;
    } else if (argv[index] === "--out" && index + 1 < argv.length) {
      out = argv[index + 1];
      index += 1;
    }
  }
  return { origin, out };
}

/**
 * 生成导出指南文本。
 *
 * @param args CLI 参数。
 * @returns Markdown 格式文本。
 */
function buildGuide(args: ExportArgs): string {
  const origin: string = args.origin.replace(/\/+$/, "");
  return [
    "# cf-blog 导出指南",
    "",
    "D1 在主线程不可直接读取；请通过 Worker 管理端触发导出，再从 R2 取回。",
    "",
    "## 1. 触发全量导出（需管理员会话 Cookie）",
    "",
    "```bash",
    "# 1) 先登录换取会话 Cookie",
    `curl -c cookies.txt -X POST "${origin}/api/admin/login" \\`,
    '  -H "Content-Type: application/json" \\',
    '  -d \'{"password":"<ADMIN_PASSWORD>"}\'',
    "",
    "# 2) 触发全量导出",
    `curl -b cookies.txt -X POST "${origin}/api/admin/export" \\`,
    '  -H "Content-Type: application/json"',
    "```",
    "",
    "成功响应：{ code: 0, data: { keys: [...] }, message: \"ok\" }。",
    "",
    "## 2. R2 对象键约定",
    "",
    "- 单篇 Markdown：`exports/posts/{slug}/{timestamp}.md`",
    "- 全量 JSON：`exports/full/{timestamp}.json`",
    "- D1 逻辑备份：`backups/d1/{yyyy-mm-dd}/data.json`",
    "- timestamp 形如 `20261207T030000Z`。",
    "",
    "## 3. 从 R2 取回（使用 wrangler，需真实绑定）",
    "",
    "```bash",
    "wrangler r2 object get cf-blog/exports/full/<timestamp>.json --file=./full.json",
    "wrangler r2 object get cf-blog/backups/d1/<date>/data.json --file=./d1-backup.json",
    "```",
    "",
    "## 4. Cron 自动导出",
    "",
    "wrangler.toml `[triggers].crons = [\"0 3 * * *\"]` 每天 03:00 UTC 自动执行",
    "缓存重建、健康检查、Markdown 导出、D1 逻辑备份与访问汇总。",
  ].join("\n");
}

/** 脚本入口。 */
function main(): void {
  const args: ExportArgs = parseArgs(process.argv.slice(2));
  const text: string = buildGuide(args);
  if (args.out.length > 0) {
    writeFileSync(args.out, text, "utf8");
    console.error(`已写入 ${args.out}`);
  } else {
    process.stdout.write(`${text}\n`);
  }
}

main();
