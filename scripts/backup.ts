/**
 * D1 备份说明脚本（Node/TS）。
 *
 * 打印 wrangler d1 export / execute 的备份与恢复命令示例，不执行任何命令。
 * 同时在文末说明 Worker Cron 的逻辑备份机制（无 dump API）。
 *
 * 运行：npx tsx scripts/backup.ts [--out ./backup-guide.md]
 */

import { writeFileSync } from "node:fs";

/** CLI 参数。 */
interface BackupArgs {
  /** 输出文件；为空时写 stdout。 */
  out: string;
}

/**
 * 解析命令行参数。
 *
 * @param argv process.argv.slice(2)。
 * @returns 解析后的参数。
 */
function parseArgs(argv: string[]): BackupArgs {
  let out: string = "";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out" && index + 1 < argv.length) {
      out = argv[index + 1];
      index += 1;
    }
  }
  return { out };
}

/**
 * 生成备份操作指南。
 *
 * @returns Markdown 格式文本。
 */
function buildGuide(): string {
  return [
    "# cf-blog D1 备份与恢复",
    "",
    "## 1. wrangler 原生导出（推荐，离线快照）",
    "",
    "```bash",
    "# 导出为 SQL 文件",
    "wrangler d1 export cf-blog --remote --output=./d1-backup.sql",
    "# 本地库导出",
    "wrangler d1 export cf-blog --local --output=./d1-local.sql",
    "```",
    "",
    "## 2. 恢复",
    "",
    "```bash",
    "wrangler d1 execute cf-blog --remote --file=./d1-backup.sql",
    "```",
    "",
    "注意：恢复会覆盖目标库数据；操作前确认目标环境与备份日期一致。",
    "",
    "## 3. Worker Cron 逻辑备份",
    "",
    "- Workers D1 没有 dump API；cronJobs 用 exportFullJson 写 R2：",
    "  `backups/d1/{yyyy-mm-dd}/data.json`，并在 backups 表写索引。",
    "- 同一天多次执行会覆盖同一对象键，保留最近一次快照。",
    "- 逻辑备份可直接阅读/版本控制；二进制一致性快照请用 wrangler d1 export。",
    "",
    "## 4. 取回逻辑备份",
    "",
    "```bash",
    "wrangler r2 object get cf-blog/backups/d1/<date>/data.json --file=./d1-backup.json",
    "```",
    "",
    "## 5. 建议节奏",
    "",
    "- 每日：Cron 自动导出 + 逻辑备份（03:00 UTC）。",
    "- 每周：人工 wrangler d1 export 并归档到版本库外的存储。",
    "- 发布前：登录后调用 POST /api/admin/backup 留存发布前快照（或 /api/admin/export 取全量导出）。",
  ].join("\n");
}

/** 脚本入口。 */
function main(): void {
  const args: BackupArgs = parseArgs(process.argv.slice(2));
  const text: string = buildGuide();
  if (args.out.length > 0) {
    writeFileSync(args.out, text, "utf8");
    console.error(`已写入 ${args.out}`);
  } else {
    process.stdout.write(`${text}\n`);
  }
}

main();
