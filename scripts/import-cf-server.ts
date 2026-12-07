/**
 * cf-server 历史留言/统计导入脚本（Node/TS）。
 *
 * 读取可选的 --comments / --visits JSON 文件，生成与 D1 结构一致的
 * comments / visits 记录；输入文件缺失或为空时输出空数组并给出友好提示。
 *
 * 运行：
 *   npx tsx scripts/import-cf-server.ts --comments ./comments.json --visits ./visits.json --out ./cf-server.json
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/** 导入载荷。 */
interface CfServerPayload {
  /** 留言记录。 */
  comments: Array<{
    id: string;
    post_id: string;
    parent_id: string | null;
    author_name: string;
    author_email: string;
    content: string;
    status: string;
    created_at: string;
  }>;
  /** 访问明细记录。 */
  visits: Array<{
    id: number;
    path: string;
    country: string;
    referer: string;
    device: string;
    visited_at: string;
  }>;
}

/** CLI 参数。 */
interface ImportArgs {
  /** 留言 JSON 路径。 */
  comments: string;
  /** 访问 JSON 路径。 */
  visits: string;
  /** 输出文件；为空时写 stdout。 */
  out: string;
}

/**
 * 解析命令行参数。
 *
 * @param argv process.argv.slice(2)。
 * @returns 解析后的参数。
 */
function parseArgs(argv: string[]): ImportArgs {
  const args: ImportArgs = { comments: "", visits: "", out: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const flag: string = argv[index];
    if ((flag === "--comments" || flag === "--visits" || flag === "--out") && index + 1 < argv.length) {
      const value: string = argv[index + 1];
      if (flag === "--comments") {
        args.comments = value;
      } else if (flag === "--visits") {
        args.visits = value;
      } else {
        args.out = value;
      }
      index += 1;
    }
  }
  return args;
}

/**
 * 安全读取 JSON 文件；文件不存在、读取失败或结构非法时返回空数组。
 *
 * @param file 文件路径。
 * @param label 数据类别名，用于提示信息。
 * @returns 记录数组。
 */
function readArray(file: string, label: string): unknown[] {
  if (file.length === 0) {
    console.error(`[提示] 未提供 ${label} 输入文件，将生成空数组。`);
    return [];
  }
  const full: string = resolve(file);
  if (!existsSync(full)) {
    console.error(`[提示] ${label} 文件不存在：${full}，将生成空数组。`);
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(full, "utf8"));
    if (Array.isArray(parsed)) {
      return parsed;
    }
    console.error(`[提示] ${label} 文件内容不是数组，将生成空数组。`);
    return [];
  } catch (error) {
    const message: string = error instanceof Error ? error.message : String(error);
    console.error(`[提示] 读取 ${label} 失败（${message}），将生成空数组。`);
    return [];
  }
}

/**
 * 读取字符串字段。
 *
 * @param row 原始记录。
 * @param key 字段名。
 * @param fallback 默认值。
 * @returns 字符串值。
 */
function stringField(row: Record<string, unknown>, key: string, fallback: string): string {
  const value: unknown = row[key];
  return typeof value === "string" ? value : fallback;
}

/**
 * 归一化时间字段。
 *
 * @param value 原始时间值。
 * @returns ISO 8601 UTC 字符串。
 */
function normalizeDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    return new Date().toISOString();
  }
  const parsed: number = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

/**
 * 构造导入载荷。
 *
 * @param args CLI 参数。
 * @returns cf-server 导入载荷。
 */
function buildPayload(args: ImportArgs): CfServerPayload {
  const rawComments: unknown[] = readArray(args.comments, "留言");
  const rawVisits: unknown[] = readArray(args.visits, "访问统计");

  const comments: CfServerPayload["comments"] = rawComments.map(
    (entry: unknown, index: number): CfServerPayload["comments"][number] => {
      const row: Record<string, unknown> =
        typeof entry === "object" && entry !== null && !Array.isArray(entry)
          ? (entry as Record<string, unknown>)
          : {};
      const parentId: unknown = row.parent_id;
      const status: string = stringField(row, "status", "approved");
      return {
        id: stringField(row, "id", `cmt_${index.toString().padStart(10, "0")}`),
        post_id: stringField(row, "post_id", stringField(row, "slug", "")),
        parent_id: typeof parentId === "string" && parentId.length > 0 ? parentId : null,
        author_name: stringField(row, "author_name", stringField(row, "author", "")),
        author_email: stringField(row, "author_email", stringField(row, "email", "")),
        content: stringField(row, "content", stringField(row, "text", "")),
        status: ["pending", "approved", "spam", "deleted"].includes(status) ? status : "approved",
        created_at: normalizeDate(row.created_at ?? row.date),
      };
    },
  );

  const visits: CfServerPayload["visits"] = rawVisits.map(
    (entry: unknown, index: number): CfServerPayload["visits"][number] => {
      const row: Record<string, unknown> =
        typeof entry === "object" && entry !== null && !Array.isArray(entry)
          ? (entry as Record<string, unknown>)
          : {};
      const numericId: unknown = row.id;
      return {
        id: typeof numericId === "number" && Number.isInteger(numericId) ? numericId : index + 1,
        path: stringField(row, "path", "/"),
        country: stringField(row, "country", ""),
        referer: stringField(row, "referer", ""),
        device: stringField(row, "device", ""),
        visited_at: normalizeDate(row.visited_at ?? row.date),
      };
    },
  );

  return { comments, visits };
}

/** 脚本入口。 */
function main(): void {
  const args: ImportArgs = parseArgs(process.argv.slice(2));
  const payload: CfServerPayload = buildPayload(args);
  console.error(
    `[提示] 共生成 ${payload.comments.length} 条留言、${payload.visits.length} 条访问记录。`,
  );
  const json: string = JSON.stringify(payload, null, 2);
  if (args.out.length > 0) {
    writeFileSync(args.out, json, "utf8");
    console.error(`已写入 ${args.out}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

main();
