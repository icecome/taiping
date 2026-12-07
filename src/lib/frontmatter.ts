/**
 * 简化版 YAML frontmatter 解析与序列化。
 *
 * 支持的语法：以 --- 包裹的头部、key: value 单行映射、双引号/单引号字符串、
 * 行内数组 [a, b]、行内对象 {"k": "v"}、布尔值、null、数字。
 * 不支持多行缩进结构；嵌套对象以行内 JSON 表示。
 */

/** 解析结果：frontmatter 数据与去掉头部的正文。 */
export interface FrontmatterResult {
  /** 解析出的键值映射。 */
  data: Record<string, unknown>;
  /** 去掉 frontmatter 后的 Markdown 正文。 */
  content: string;
}

/** frontmatter 分隔符。 */
const DELIMITER = "---";

/**
 * 解析 Markdown 中的 frontmatter。
 *
 * @param md 完整 Markdown 文本。
 * @returns 解析结果；未提供有效 frontmatter 时 data 为空对象、content 为原文。
 */
export function parseFrontmatter(md: string): FrontmatterResult {
  const normalized: string = md.replace(/\r\n?/g, "\n");
  const lines: string[] = normalized.split("\n");
  if (lines.length === 0 || lines[0].trim() !== DELIMITER) {
    return { data: {}, content: normalized };
  }

  let closingIndex: number = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === DELIMITER) {
      closingIndex = i;
      break;
    }
  }
  if (closingIndex === -1) {
    return { data: {}, content: normalized };
  }

  const data: Record<string, unknown> = {};
  for (let i = 1; i < closingIndex; i += 1) {
    const line: string = lines[i].trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const separator: number = line.indexOf(":");
    if (separator <= 0) {
      continue;
    }
    const key: string = line.slice(0, separator).trim();
    if (key.length === 0) {
      continue;
    }
    const rawValue: string = line.slice(separator + 1).trim();
    data[key] = parseScalar(rawValue);
  }

  const content: string = lines.slice(closingIndex + 1).join("\n").replace(/^\n+/, "");
  return { data, content };
}

/**
 * 将 frontmatter 数据与正文序列化为完整 Markdown。
 *
 * @param data 键值映射。
 * @param content Markdown 正文。
 * @returns 带 frontmatter 头的完整 Markdown 文本。
 */
export function serializeFrontmatter(data: Record<string, unknown>, content: string): string {
  const lines: string[] = [DELIMITER];
  for (const [key, value] of Object.entries(data)) {
    lines.push(`${serializeKey(key)}: ${serializeValue(value)}`);
  }
  lines.push(DELIMITER);
  const body: string = content.replace(/^\n+/, "");
  return `${lines.join("\n")}\n${body}`;
}

/**
 * 解析单个标量或行内集合值。
 *
 * @param raw 原始文本。
 * @returns 解析后的 JavaScript 值。
 */
function parseScalar(raw: string): unknown {
  const value: string = raw.trim();
  if (value.length === 0) {
    return "";
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner: string = value.slice(1, -1).trim();
    if (inner.length === 0) {
      return [];
    }
    return splitArrayItems(inner).map((item: string) => parseScalar(item));
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return unescapeDoubleQuoted(value.slice(1, -1));
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  const lowered: string = value.toLowerCase();
  if (lowered === "true") {
    return true;
  }
  if (lowered === "false") {
    return false;
  }
  if (lowered === "null" || lowered === "~") {
    return null;
  }
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value)) {
    const numeric: number = Number(value);
    if (Number.isFinite(numeric)) {
      return numeric;
    }
  }
  return value;
}

/**
 * 按顶层逗号切分行内数组，忽略引号与嵌套括号内的逗号。
 *
 * @param input 数组内部文本。
 * @returns 各项文本的数组。
 */
function splitArrayItems(input: string): string[] {
  const items: string[] = [];
  let buffer: string = "";
  let quote: string = "";
  let depth: number = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch: string = input.charAt(i);
    if (quote !== "") {
      buffer += ch;
      if (ch === quote && input.charAt(i - 1) !== "\\") {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buffer += ch;
      continue;
    }
    if (ch === "[" || ch === "{") {
      depth += 1;
      buffer += ch;
      continue;
    }
    if (ch === "]" || ch === "}") {
      depth -= 1;
      buffer += ch;
      continue;
    }
    if (ch === "," && depth === 0) {
      items.push(buffer.trim());
      buffer = "";
      continue;
    }
    buffer += ch;
  }
  if (buffer.trim().length > 0) {
    items.push(buffer.trim());
  }
  return items;
}

/**
 * 反转义双引号字符串中的常见转义序列。
 *
 * @param input 引号内部的原始文本。
 * @returns 解码后的字符串。
 */
function unescapeDoubleQuoted(input: string): string {
  return input
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

/**
 * 转义双引号字符串中的特殊字符。
 *
 * @param input 原始字符串。
 * @returns 可安全放入双引号内的文本。
 */
function escapeDoubleQuoted(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

/**
 * 序列化配置键；含特殊字符时加双引号。
 *
 * @param key 原始键名。
 * @returns 可安全输出的键名。
 */
function serializeKey(key: string): string {
  if (/^[A-Za-z0-9_.-]+$/.test(key)) {
    return key;
  }
  return JSON.stringify(key);
}

/**
 * 序列化任意值为 YAML 行内表示。
 *
 * @param value 待序列化的值。
 * @returns YAML 行内文本。
 */
function serializeValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => serializeValue(item)).join(", ")}]`;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return quoteIfNeeded(value);
  }
  return String(value);
}

/**
 * 判断字符串是否需要加双引号以避免被误解析为布尔、数字或语法符号。
 *
 * @param value 原始字符串。
 * @returns 转义后的 YAML 标量文本。
 */
function quoteIfNeeded(value: string): string {
  const needsQuote: boolean =
    value.length === 0 ||
    /[\n\r:#\[\]{}&*!|>'"%@`,]/.test(value) ||
    /^\s|\s$/.test(value) ||
    /^(true|false|null|~)$/i.test(value) ||
    /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value);
  return needsQuote ? `"${escapeDoubleQuoted(value)}"` : value;
}
