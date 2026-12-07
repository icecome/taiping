/**
 * 测试辅助工具：内存版 D1 / KV / Queue / R2 mock。
 *
 * 只实现被测代码用到的最小 API 面：
 * - D1: prepare(sql).bind(...params).all()/run()/first()
 * - KV: get(key[, "json"])/put(key, value, {expirationTtl})/delete(key)/list({cursor,limit})
 * - Queue: send(message)
 * - R2: put(key, value, options)
 *
 * SQL 语义通过识别 SQL 中的表名与关键字做轻量解释；足以驱动服务层单元测试，
 * 不依赖真实 Cloudflare 资源或网络。
 */
import { vi } from "vitest";
import type { Env } from "../src/types";

/** 测试用管理员口令与对应盐值。 */
export const TEST_PASSWORD: string = "test-admin-password";
/** 测试用盐值。 */
export const TEST_PASSWORD_SALT: string = "test-salt";
/** TEST_PASSWORD + TEST_PASSWORD_SALT 的 SHA-256 十六进制，用于登录测试。 */
export const TEST_PASSWORD_HASH: string =
  "b2ac2177c1831dc3ef4577e49e6a1a58dfd3429fe1227a3601628a3b62b0e82c";

/** D1 结果元信息。 */
interface RunResult {
  success: boolean;
  meta: { changes: number };
}

/** 绑定后的语句。 */
class FakeStatement {
  constructor(
    private readonly db: FakeD1Database,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...params: unknown[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, params);
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
    return { results: this.db.query<T>(this.sql, this.params), success: true };
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const rows = this.db.query<T>(this.sql, this.params);
    return rows.length > 0 ? rows[0] : null;
  }

  async run(): Promise<RunResult> {
    return this.db.run(this.sql, this.params);
  }
}

/** 表数据：表名 → 行数组。 */
type Tables = Map<string, Array<Record<string, unknown>>>;

/** 最小 D1 mock。 */
export class FakeD1Database {
  /** 数据表。 */
  readonly tables: Tables = new Map();
  /** 已执行的 SQL（含参数），便于断言。 */
  readonly calls: Array<{ sql: string; params: unknown[] }> = [];

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this, sql);
  }

  /**
   * 按顺序执行一组语句。
   *
   * 真实 D1 的 batch 是原子的；mock 只保证顺序执行，失败中断，足以覆盖调用契约。
   *
   * @param statements 待执行的语句。
   * @returns 每条语句的执行结果。
   */
  async batch(statements: FakeStatement[]): Promise<RunResult[]> {
    const results: RunResult[] = [];
    for (const statement of statements) {
      results.push(await statement.run());
    }
    return results;
  }

  /** 读取或创建表。 */
  private table(name: string): Array<Record<string, unknown>> {
    let rows = this.tables.get(name);
    if (rows === undefined) {
      rows = [];
      this.tables.set(name, rows);
    }
    return rows;
  }

  /** 直接插入行（测试 Arrange 阶段使用）。 */
  seed(tableName: string, row: Record<string, unknown>): void {
    this.table(tableName).push({ ...row });
  }

  /** 直接替换表的全部行。 */
  setRows(tableName: string, rows: Array<Record<string, unknown>>): void {
    this.tables.set(tableName, rows.map((row) => ({ ...row })));
  }

  /** 从 SQL 中解析主表名（忽略 JOIN 与别名）。 */
  private static tableName(sql: string): string {
    const insert = /\bINSERT\s+INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(sql);
    if (insert !== null) return insert[1];
    const update = /\bUPDATE\s+([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(sql);
    if (update !== null) return update[1];
    // FROM 后面如果是 "posts p JOIN ..."，取第一个标识符即主表。
    const match = /\bFROM\s+([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(sql);
    if (match !== null) return match[1];
    const deleteMatch = /\bDELETE\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(sql);
    return deleteMatch !== null ? deleteMatch[1] : "";
  }

  /** 处理 SELECT 查询。 */
  query<T>(sql: string, params: unknown[]): T[] {
    this.calls.push({ sql, params });
    const normalized = sql.replace(/\s+/g, " ").trim();
    const tableName = FakeD1Database.tableName(normalized);
    let rows = this.table(tableName).slice();

    // search.ts 的 JOIN：posts p INNER JOIN post_content c ON c.post_id = p.id
    // 只查询 status='published'，并把两张表字段合并为一行。
    if (/\bINNER\s+JOIN\s+post_content\b/i.test(normalized)) {
      const contents = this.table("post_content");
      rows = rows.flatMap((post) => {
        const content = contents.find((row) => row.post_id === post.id);
        return content === undefined ? [] : [{ ...post, content_md: content.content_md }];
      });
    }

    // 解析 WHERE 中形如 p.status = 'published' / c.key = ? 的条件（含表别名前缀）。
    const qualifiedLiteral = /\b(?:WHERE|AND)\s+(?:[a-z]+\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*'([^']+)'/gi;
    let match: RegExpExecArray | null;
    while ((match = qualifiedLiteral.exec(normalized)) !== null) {
      rows = rows.filter((row) => row[match[1]] === match[2]);
    }

    // 逐条匹配 WHERE 中的占位条件，参数按下标顺序消费：
    // 支持 LIKE 与等值（含表别名前缀），跳过 OR/AND 关键字。
    const conditionMatch = /\bWHERE\s+([\s\S]+?)(?:\s+ORDER\s+BY|\s+LIMIT|$)/i.exec(normalized);
    const whereBody = conditionMatch?.[1] ?? "";
    const tokenPattern = /((?:[a-z]+\.)?[a-zA-Z_][a-zA-Z0-9_]*)\s*(LIKE|=)\s*\?/gi;
    const tokens: Array<{ column: string; operator: string }> = [];
    let tokenMatch: RegExpExecArray | null;
    while ((tokenMatch = tokenPattern.exec(whereBody)) !== null) {
      tokens.push({ column: tokenMatch[1].split(".").pop() ?? tokenMatch[1], operator: tokenMatch[2].toUpperCase() });
    }
    if (tokens.length > 0) {
      const isOrChain = /\bOR\b/i.test(whereBody);
      if (isOrChain) {
        rows = rows.filter((row) =>
          tokens.some((token, index) => {
            const value = params[index];
            if (value === undefined) return false;
            if (token.operator === "LIKE") {
              const pattern = String(value).replace(/%/g, "").replace(/\\/g, "");
              return String(row[token.column] ?? "").includes(pattern);
            }
            return row[token.column] === value;
          }),
        );
      } else {
        tokens.forEach((token, index) => {
          const value = params[index];
          if (value === undefined) return;
          if (token.operator === "LIKE") {
            const pattern = String(value).replace(/%/g, "").replace(/\\/g, "");
            rows = rows.filter((row) => String(row[token.column] ?? "").includes(pattern));
          } else {
            rows = rows.filter((row) => row[token.column] === value);
          }
        });
      }
    }

    if (/\bCOUNT\(\*\)\s+AS\s+total/i.test(normalized)) {
      return [{ total: rows.length }] as T[];
    }
    if (/\bORDER\s+BY/i.test(normalized)) {
      const orderMatch = /\bORDER\s+BY\s+([a-zA-Z_][a-zA-Z0-9_]*(?:\s+(?:ASC|DESC))?)/i.exec(normalized);
      if (orderMatch !== null) {
        const parts = orderMatch[1].split(/\s+/);
        const column = parts[0];
        const descending = parts[1]?.toUpperCase() === "DESC";
        rows.sort((a, b) => {
          const left = String(a[column] ?? "");
          const right = String(b[column] ?? "");
          return descending ? right.localeCompare(left) : left.localeCompare(right);
        });
      }
    }
    if (/\bLIMIT\s+\?\s+OFFSET\s+\?/i.test(normalized)) {
      const limit = Number(params[params.length - 2] ?? 10);
      const offset = Number(params[params.length - 1] ?? 0);
      rows = rows.slice(offset, offset + limit);
    } else if (/\bLIMIT\s+\?/i.test(normalized)) {
      rows = rows.slice(0, Number(params[tokens.length] ?? 10));
    }
    return rows as T[];
  }

  /** 处理 INSERT / UPDATE / DELETE。 */
  run(sql: string, params: unknown[]): RunResult {
    this.calls.push({ sql, params });
    const normalized = sql.replace(/\s+/g, " ").trim();
    const tableName = FakeD1Database.tableName(normalized);
    const rows = this.table(tableName);

    if (/^INSERT\s+INTO/i.test(normalized)) {
      const columnsMatch = /\(([^)]+)\)\s*VALUES\s*\(([^)]*)\)/i.exec(normalized);
      if (columnsMatch === null) return { success: true, meta: { changes: 0 } };
      const columns = columnsMatch[1].split(",").map((col) => col.trim());
      const values = columnsMatch[2].split(",").map((value) => value.trim());
      const row: Record<string, unknown> = {};
      let paramIndex = 0;
      values.forEach((value, index) => {
        if (value === "?") {
          row[columns[index]] = params[paramIndex++];
        } else if (/^NULL$/i.test(value)) {
          row[columns[index]] = null;
        } else if (/^'.*'$/.test(value)) {
          row[columns[index]] = value.slice(1, -1);
        } else {
          row[columns[index]] = Number(value);
        }
      });
      const conflictMatch = /\bON\s+CONFLICT\(([^)]+)\)\s+DO/i.exec(normalized);
      const conflictColumns = conflictMatch?.[1].split(",").map((col) => col.trim()) ?? [];
      const keyColumn = conflictColumns.length > 0 ? conflictColumns[0] : columns.includes("id") ? "id" : "post_id";
      const keyValue = row[keyColumn];
      const existingIndex = keyValue === undefined ? -1 : rows.findIndex((item) => item[keyColumn] === keyValue);
      if (existingIndex >= 0) {
        if (/\bON\s+CONFLICT\([^)]*\)\s+DO\s+NOTHING/i.test(normalized)) {
          return { success: true, meta: { changes: 0 } };
        }
        rows[existingIndex] = { ...rows[existingIndex], ...row };
      } else {
        rows.push(row);
      }
      return { success: true, meta: { changes: 1 } };
    }

    if (/^UPDATE/i.test(normalized)) {
      const setMatch = /\bSET\s+(.+?)\s+WHERE\b/i.exec(normalized);
      if (setMatch === null) return { success: true, meta: { changes: 0 } };
      const assignments = setMatch[1].split(",").map((item) => item.trim());
      const whereMatch = /\bWHERE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*\?/i.exec(normalized);
      const whereColumn = whereMatch?.[1] ?? "id";
      const whereValue = params[params.length - 1];
      let changes = 0;
      for (const row of rows) {
        if (row[whereColumn] !== whereValue) continue;
        assignments.forEach((assignment, index) => {
          const column = assignment.split("=")[0].trim();
          row[column] = params[index];
        });
        changes += 1;
      }
      return { success: true, meta: { changes } };
    }

    if (/^DELETE/i.test(normalized)) {
      const whereMatch = /\bWHERE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*\?/i.exec(normalized);
      if (whereMatch === null) {
        const count = rows.length;
        rows.length = 0;
        return { success: true, meta: { changes: count } };
      }
      const before = rows.length;
      const column = whereMatch[1];
      const value = params[0];
      const kept = rows.filter((row) => row[column] !== value);
      rows.length = 0;
      rows.push(...kept);
      return { success: true, meta: { changes: before - kept.length } };
    }

    // INSERT ... SELECT 等复杂语句：记录调用但不改动数据。
    return { success: true, meta: { changes: 0 } };
  }
}

/** 最小 KV mock。 */
export class FakeKV {
  /** 存储内容。 */
  readonly store = new Map<string, string>();
  /** list 调用记录。 */
  readonly listCalls: Array<{ cursor?: string; limit?: number }> = [];

  async get(key: string, type?: string): Promise<unknown> {
    const raw = this.store.get(key) ?? null;
    if (raw === null) return null;
    if (type === "json") {
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    }
    return raw;
  }

  async put(key: string, value: string, _options?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(options: { cursor?: string; limit?: number } = {}): Promise<{
    keys: Array<{ name: string }>;
    list_complete: boolean;
    cursor?: string;
  }> {
    this.listCalls.push(options);
    const names = Array.from(this.store.keys()).sort();
    const offset = options.cursor ? Number(options.cursor) : 0;
    const limit = options.limit ?? 1000;
    const slice = names.slice(offset, offset + limit);
    return {
      keys: slice.map((name) => ({ name })),
      list_complete: offset + limit >= names.length,
      cursor: offset + limit < names.length ? String(offset + limit) : undefined,
    };
  }
}

/** 最小 Queue mock。 */
export class FakeQueue {
  /** 已发送消息。 */
  readonly messages: unknown[] = [];

  async send(message: unknown): Promise<void> {
    this.messages.push(message);
  }
}

/** 最小 R2 mock。 */
export class FakeBucket {
  /** 已写入对象。 */
  readonly objects = new Map<string, { body: unknown; options?: unknown }>();

  async put(key: string, body: unknown, options?: unknown): Promise<void> {
    this.objects.set(key, { body, options });
  }

  async get(key: string): Promise<{ body: unknown } | null> {
    const found = this.objects.get(key);
    return found === undefined ? null : { body: found.body };
  }

  async head(key: string): Promise<{ key: string } | null> {
    return this.objects.has(key) ? { key } : null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

/** 创建的测试环境及其 mock。 */
export interface TestEnvBundle {
  env: Env;
  db: FakeD1Database;
  kv: FakeKV;
  queue: FakeQueue;
  bucket: FakeBucket;
  fetchMock: ReturnType<typeof vi.fn>;
}

/**
 * 构造最小 Env：所有绑定均为内存 mock，vars 为占位安全值。
 *
 * @param overrides 覆盖项，便于针对单测调整配置。
 */
export function makeEnv(overrides: Partial<Record<keyof Env, unknown>> = {}): TestEnvBundle {
  const db = new FakeD1Database();
  const kv = new FakeKV();
  const queue = new FakeQueue();
  const bucket = new FakeBucket();
  const fetchMock = vi.fn(async (): Promise<Response> => new Response("", { status: 200 }));
  const env = {
    DB: db,
    KV: kv,
    BUCKET: bucket,
    PUBLISH_QUEUE: queue,
    SITE_NAME: "测试博客",
    SITE_DESCRIPTION: "测试站点",
    SITE_ORIGIN: "https://example.invalid",
    DEFAULT_PROVIDER: "github",
    POSTS_PER_PAGE: "10",
    COMMENTS_ENABLED: "true",
    ANALYTICS_ENABLED: "true",
    GITHUB_TOKEN: "test-token",
    GITHUB_REPO: "owner/repo",
    GITHUB_BRANCH: "main",
    GITHUB_PATH_PREFIX: "media",
    GITHUB_PUBLIC_BASE_URL: "https://cdn.example.invalid/media",
    R2_PUBLIC_URL: "https://r2.example.invalid",
    R2_PUBLIC_BASE_URL: "https://r2.example.invalid",
    S3_ENDPOINT: "https://s3.example.invalid",
    S3_BUCKET: "test-bucket",
    S3_REGION: "auto",
    S3_ACCESS_KEY_ID: "test-access-key",
    S3_SECRET_ACCESS_KEY: "test-secret-key",
    PREVIEW_SIGNING_SECRET: "test-preview-secret",
    SESSION_SECRET: "test-session-secret",
    ADMIN_PASSWORD_HASH: TEST_PASSWORD_HASH,
    ADMIN_PASSWORD_SALT: TEST_PASSWORD_SALT,
    ENVIRONMENT: "production",
    ...overrides,
  } as unknown as Env;
  return { env, db, kv, queue, bucket, fetchMock };
}
