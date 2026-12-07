/**
 * lib 层单元测试：slugify 边界、frontmatter 解析/序列化、统一响应格式与异常归一化。
 * 使用 Arrange-Act-Assert 模式，覆盖 happy path 与 error/boundary。
 */
import { describe, expect, it } from "vitest";
import { fromUnknown, AppError } from "../src/lib/errors";
import { parseFrontmatter, serializeFrontmatter } from "../src/lib/frontmatter";
import { json, jsonError, html } from "../src/lib/response";
import { slugify } from "../src/lib/slug";

describe("slugify", () => {
  it.each([
    ["Hello World", "hello-world"],
    ["  Multiple   Spaces  ", "multiple-spaces"],
    ["Under_score test", "under-score-test"],
    ["A -- B", "a-b"],
    ["你好 世界", "你好-世界"],
    ["【标点】Hello!@#", "标点hello"],
    ["ＣＮＦＫ ＮＦＫＣ", "cnfk-nfkc"],
  ])("将 %s 归一化为 %s", (input, expected) => {
    // Arrange & Act
    const result = slugify(input);
    // Assert
    expect(result).toBe(expected);
  });

  it.each(["", "   ", "!!!@@###", "___", "---"])("纯特殊字符或空串 %j 返回空字符串", (input) => {
    expect(slugify(input)).toBe("");
  });

  it("保留 Unicode 字母与数字，不转拼音", () => {
    expect(slugify("Café 2026版")).toBe("café-2026版");
  });
});

describe("parseFrontmatter", () => {
  it("解析标量、数组、行内对象与布尔/null/数字", () => {
    // Arrange
    const md = [
      "---",
      "title: Hello",
      'quoted: "line1\\nline2"',
      "single: 'it''s ok'",
      "tags: [a, b, 3]",
      'meta: {"k": "v"}',
      "draft: false",
      "nothing: null",
      "count: 42",
      "# 注释行",
      "---",
      "正文内容",
    ].join("\n");
    // Act
    const result = parseFrontmatter(md);
    // Assert
    expect(result.data).toEqual({
      title: "Hello",
      quoted: "line1\nline2",
      single: "it's ok",
      tags: ["a", "b", 3],
      meta: { k: "v" },
      draft: false,
      nothing: null,
      count: 42,
    });
    expect(result.content).toBe("正文内容");
  });

  it("无 frontmatter 时返回空对象与原文", () => {
    const md = "# 标题\n\n正文";
    const result = parseFrontmatter(md);
    expect(result.data).toEqual({});
    expect(result.content).toBe(md);
  });

  it("缺少闭合分隔符时视为无 frontmatter", () => {
    const md = "---\ntitle: X\n正文";
    const result = parseFrontmatter(md);
    expect(result.data).toEqual({});
    expect(result.content).toBe(md);
  });

  it("规范化 CRLF 为 LF 并去掉头部后的多余空行", () => {
    const result = parseFrontmatter("---\r\ntitle: X\r\n---\r\n\r\n正文\r\n");
    expect(result.data.title).toBe("X");
    expect(result.content).toBe("正文\n");
  });

  it("非法行内对象退化为原始字符串", () => {
    const result = parseFrontmatter("---\nbroken: {oops\n---\nbody");
    expect(result.data.broken).toBe("{oops");
  });
});

describe("serializeFrontmatter", () => {
  it("序列化后能被 parseFrontmatter 无损回读", () => {
    // Arrange
    const data = {
      title: "带:冒号 与 # 号",
      tags: ["go", "ts"],
      draft: false,
      count: 7,
      nothing: null,
      nested: { a: 1 },
    };
    const body = "# 正文\n\n内容";
    // Act
    const serialized = serializeFrontmatter(data, body);
    const parsed = parseFrontmatter(serialized);
    // Assert
    expect(parsed.data).toEqual(data);
    expect(parsed.content).toBe(body);
  });

  it("空数据仍输出合法分隔符，且清理正文前导空行", () => {
    const serialized = serializeFrontmatter({}, "\n\nHello");
    expect(serialized).toBe("---\n---\nHello");
  });

  it("含冒号的键序列化时用 JSON 字符串加引号", () => {
    const serialized = serializeFrontmatter({ "a:b": "value" }, "body");
    expect(serialized).toContain('"a:b": value');
  });
});

describe("统一响应格式", () => {
  it("json 成功响应为 {code:0,data,message:'ok'}，默认 200 与 JSON Content-Type", async () => {
    // Act
    const response = json({ hello: "world" });
    const body = (await response.json()) as Record<string, unknown>;
    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(body).toEqual({ code: 0, data: { hello: "world" }, message: "ok" });
  });

  it("json 支持自定义状态码、headers，且 data 可为 null", async () => {
    const response = json(null, 201, { "X-Trace": "abc", "Content-Type": "application/json" });
    expect(response.status).toBe(201);
    expect(response.headers.get("X-Trace")).toBe("abc");
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(await response.json()).toEqual({ code: 0, data: null, message: "ok" });
  });

  it("jsonError 默认按 status*100 推导业务码，data 为 null", async () => {
    const response = jsonError("Not found", 404);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 40400, data: null, message: "Not found" });
  });

  it("jsonError 第三参数显式数字业务码优先于推导值", async () => {
    const response = jsonError("业务失败", 200, 12345);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ code: 12345, data: null, message: "业务失败" });
  });

  it("html 响应默认 Content-Type 为 text/html", () => {
    const response = html("<h1>OK</h1>");
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  });
});

describe("异常归一化", () => {
  it("AppError 原样返回", () => {
    const error = new AppError("boom", 403, "FORBIDDEN");
    expect(fromUnknown(error)).toBe(error);
  });

  it("普通 Error 归一化为 500 INTERNAL_ERROR", () => {
    const normalized = fromUnknown(new Error("leak"));
    expect(normalized.status).toBe(500);
    expect(normalized.code).toBe("INTERNAL_ERROR");
    expect(normalized.message).toBe("leak");
  });

  it("字符串与未知值归一化为 Unknown error", () => {
    expect(fromUnknown("oops").message).toBe("oops");
    expect(fromUnknown(null).message).toBe("Unknown error");
    expect(fromUnknown({}).message).toBe("Unknown error");
  });
});

describe("加密与编码工具（lib/crypto、lib/base64）", () => {
  it("常量时间比较对长度与内容差异都返回 false", async () => {
    const { constantTimeEqual } = await import("../src/lib/crypto");
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
  });

  it("base64url 与 bytesToHex 往返一致", async () => {
    const { toBase64Url, fromBase64Url, bytesToHex } = await import("../src/lib/crypto");
    const bytes = new Uint8Array([0, 1, 254, 255]);
    const encoded = toBase64Url(bytes);
    expect(encoded).not.toContain("=");
    expect(Array.from(fromBase64Url(encoded) ?? [])).toEqual([0, 1, 254, 255]);
    expect(fromBase64Url("!!!")).toBeNull();
    expect(bytesToHex(new Uint8Array([0, 255]))).toBe("00ff");
  });

  it("newId 带前缀且互不重复", async () => {
    const { newId } = await import("../src/lib/id");
    const a = newId("post");
    const b = newId("post");
    expect(a.startsWith("post_")).toBe(true);
    expect(a).not.toBe(b);
  });
});
