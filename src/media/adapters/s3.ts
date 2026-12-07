/**
 * S3 兼容后端适配器（AWS Signature V4 最小完整实现）。
 *
 * 用 Web Crypto 手写签名，通过 fetch 完成 PUT / DELETE / HEAD / GET。
 * 配置来自 env：S3_ENDPOINT、S3_BUCKET、S3_REGION、S3_ACCESS_KEY_ID、
 * S3_SECRET_ACCESS_KEY；占位值或缺失时抛出 AppError。
 *
 * 签名流程遵循 AWS SigV4：规范化请求 → 派生签名密钥 → Authorization 头。
 */

import { AppError } from "../../lib/errors";
import { bytesToHex, sha256Hex } from "../../lib/crypto";
import type { Env } from "../../types";
import { joinPublicUrl, normalizeKey } from "../binary";
import type { MediaPutMeta, MediaRef, MediaStorageAdapter, ProviderName } from "../types";

/** 占位值，出现时视为配置缺失。 */
const PLACEHOLDER: string = "__CHANGE_ME__";

/** SigV4 默认区域。 */
const DEFAULT_REGION: string = "auto";

/** 签名算法标识。 */
const ALGORITHM: string = "AWS4-HMAC-SHA256";

/** 签名服务名。 */
const SERVICE: string = "s3";

/** SigV4 终止字符串。 */
const TERMINATOR: string = "aws4_request";

/** S3 配置。 */
interface S3Config {
  /** 服务端点，末尾已去斜杠。 */
  endpoint: string;
  /** 存储桶名。 */
  bucket: string;
  /** 区域。 */
  region: string;
  /** 访问密钥 ID。 */
  accessKeyId: string;
  /** 秘密访问密钥。 */
  secretAccessKey: string;
}

/**
 * 基于 AWS Signature V4 的 S3 兼容存储适配器。
 */
export class S3Adapter implements MediaStorageAdapter {
  /** 后端名称。 */
  public readonly provider: ProviderName = "s3";

  /** Worker 环境绑定。 */
  private readonly env: Env;

  /**
   * 创建适配器。
   *
   * @param env Worker 环境绑定。
   */
  constructor(env: Env) {
    this.env = env;
  }

  /**
   * 读取并校验 S3 配置。
   *
   * @returns 规范化后的 S3 配置。
   */
  private config(): S3Config {
    const endpoint: string = (this.env.S3_ENDPOINT ?? "").trim().replace(/\/+$/g, "");
    const bucket: string = (this.env.S3_BUCKET ?? "").trim();
    const accessKeyId: string = (this.env.S3_ACCESS_KEY_ID ?? "").trim();
    const secretAccessKey: string = (this.env.S3_SECRET_ACCESS_KEY ?? "").trim();
    const region: string = (this.env.S3_REGION ?? "").trim() || DEFAULT_REGION;
    if (endpoint.length === 0 || endpoint.includes(PLACEHOLDER)) {
      throw new AppError("S3_ENDPOINT is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (bucket.length === 0 || bucket.includes(PLACEHOLDER)) {
      throw new AppError("S3_BUCKET is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (accessKeyId.length === 0 || accessKeyId.includes(PLACEHOLDER)) {
      throw new AppError("S3_ACCESS_KEY_ID is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (secretAccessKey.length === 0 || secretAccessKey.includes(PLACEHOLDER)) {
      throw new AppError("S3_SECRET_ACCESS_KEY is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    return { endpoint, bucket, region, accessKeyId, secretAccessKey };
  }

  /**
   * 计算字节数组的 SHA-256 十六进制摘要。
   *
   * @param data 字节数组或空串。
   * @returns 十六进制摘要。
   */
  private async hash(data: Uint8Array | string): Promise<string> {
    const bytes: Uint8Array = typeof data === "string" ? new TextEncoder().encode(data) : data;
    return sha256Hex(bytes);
  }

  /**
   * HMAC-SHA256 转为 ArrayBuffer。
   *
   * @param key 密钥。
   * @param data 待签名文本。
   * @returns 签名字节。
   */
  private async hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
    const cryptoKey: CryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
  }

  /**
   * 派生 SigV4 签名密钥。
   *
   * @param secret 秘密访问密钥。
   * @param dateStamp 日期戳 YYYYMMDD。
   * @param region 区域。
   * @returns 派生密钥。
   */
  private async signingKey(
    secret: string,
    dateStamp: string,
    region: string,
  ): Promise<ArrayBuffer> {
    const initial: ArrayBuffer = await this.hmac(
      new TextEncoder().encode(`AWS4${secret}`),
      dateStamp,
    );
    const regional: ArrayBuffer = await this.hmac(initial, region);
    const serviceKey: ArrayBuffer = await this.hmac(regional, SERVICE);
    return this.hmac(serviceKey, TERMINATOR);
  }

  /**
   * 构造带 SigV4 签名的 fetch 请求 URL 与头。
   *
   * @param method HTTP 方法。
   * @param key 对象键。
   * @param body 请求体；GET/HEAD/DELETE 为 null。
   * @param contentType 可选内容类型。
   * @returns 请求 URL 与带签名的请求头。
   */
  private async signedRequest(
    method: string,
    key: string,
    body: Uint8Array | null,
    contentType: string = "",
  ): Promise<{ url: string; headers: HeadersInit }> {
    const cfg: S3Config = this.config();
    const normalized: string = normalizeKey(key);
    const url: URL = new URL(`${cfg.endpoint}/${encodeURI(cfg.bucket)}/${normalized.split("/").map(encodeURIComponent).join("/")}`);
    const now: Date = new Date();
    const amzDate: string = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp: string = amzDate.slice(0, 8);
    const payloadHash: string = body === null
      ? await this.hash("")
      : await this.hash(body);

    const headers: Headers = new Headers();
    headers.set("host", url.host);
    headers.set("x-amz-content-sha256", payloadHash);
    headers.set("x-amz-date", amzDate);
    if (contentType.length > 0) {
      // 内容类型由路由层 MIME 白名单保证为图片；不再额外增加签名头，
      // 避免 put 与预签名路径的 canonical headers 出现差异。
      headers.set("content-type", contentType);
    }

    const signedHeaders: string[] = Array.from(headers.keys())
      .map((name: string): string => name.toLowerCase())
      .sort();
    const canonicalHeaders: string = signedHeaders
      .map((name: string): string => `${name}:${headers.get(name) ?? ""}\n`)
      .join("");
    const canonicalQuery: string = Array.from(url.searchParams.entries())
      .sort((a: [string, string], b: [string, string]): number => a[0].localeCompare(b[0]))
      .map(([name, value]: [string, string]): string =>
        `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
      )
      .join("&");
    const canonicalRequest: string = [
      method.toUpperCase(),
      url.pathname,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders.join(";"),
      payloadHash,
    ].join("\n");

    const scope: string = `${dateStamp}/${cfg.region}/${SERVICE}/${TERMINATOR}`;
    const stringToSign: string = [
      ALGORITHM,
      amzDate,
      scope,
      await this.hash(canonicalRequest),
    ].join("\n");
    const signature: string = bytesToHex(
      new Uint8Array(await this.hmac(await this.signingKey(cfg.secretAccessKey, dateStamp, cfg.region), stringToSign)),
    );
    headers.set(
      "Authorization",
      `${ALGORITHM} Credential=${cfg.accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`,
    );
    return { url: url.toString(), headers };
  }

  /**
   * 写入对象。
   *
   * @param key 对象键。
   * @param data 文件内容。
   * @param meta 写入元数据。
   * @returns 写入后的 MediaRef。
   */
  public async put(key: string, data: Uint8Array, meta: MediaPutMeta): Promise<MediaRef> {
    const request = await this.signedRequest("PUT", key, data, meta.mime);
    const response: Response = await fetch(request.url, {
      method: "PUT",
      headers: request.headers,
      body: data,
    });
    if (!response.ok) {
      throw new AppError(
        `S3 put failed: ${response.status} ${await response.text()}`,
        502,
        "MEDIA_PUT_FAILED",
      );
    }
    const publicUrl: string = joinPublicUrl(
      `${this.config().endpoint}/${this.config().bucket}`,
      normalizeKey(key),
    );
    return { provider: this.provider, key: normalizeKey(key), publicUrl };
  }

  /**
   * 删除对象。
   *
   * @param ref 待删除对象引用。
   */
  public async delete(ref: MediaRef): Promise<void> {
    const request = await this.signedRequest("DELETE", ref.key, null);
    const response: Response = await fetch(request.url, {
      method: "DELETE",
      headers: request.headers,
    });
    if (!response.ok && response.status !== 404) {
      throw new AppError(
        `S3 delete failed: ${response.status} ${await response.text()}`,
        502,
        "MEDIA_DELETE_FAILED",
      );
    }
  }

  /**
   * 返回公开 URL。
   *
   * @param ref 对象引用。
   * @returns 公开 URL。
   */
  public async getPublicUrl(ref: MediaRef): Promise<string> {
    const cfg: S3Config = this.config();
    return joinPublicUrl(`${cfg.endpoint}/${cfg.bucket}`, normalizeKey(ref.key));
  }

  /**
   * 用 HEAD 请求判断对象是否存在。
   *
   * @param ref 对象引用。
   * @returns 存在时返回 true。
   */
  public async exists(ref: MediaRef): Promise<boolean> {
    const request = await this.signedRequest("HEAD", ref.key, null);
    const response: Response = await fetch(request.url, {
      method: "HEAD",
      headers: request.headers,
    });
    if (response.ok) {
      return true;
    }
    if (response.status === 404) {
      return false;
    }
    throw new AppError(
      `S3 head failed: ${response.status} ${await response.text()}`,
      502,
      "MEDIA_HEAD_FAILED",
    );
  }
}
