/**
 * Cloudflare R2 媒体适配器。
 *
 * 直接使用 Worker 的 R2 binding（env.BUCKET）完成 put/get/delete/head，
 * 公开 URL 由 R2_PUBLIC_BASE_URL（兼容旧名 R2_PUBLIC_URL）拼接。
 * 配置缺失时抛出 AppError。
 */

import { AppError } from "../../lib/errors";
import type { Env } from "../../types";
import { joinPublicUrl, normalizeKey } from "../binary";
import type { MediaPutMeta, MediaRef, MediaStorageAdapter, ProviderName } from "../types";

/** 占位值，出现时视为配置缺失。 */
const PLACEHOLDER: string = "__CHANGE_ME__";

/**
 * 基于 Cloudflare R2 binding 的媒体存储适配器。
 */
export class R2Adapter implements MediaStorageAdapter {
  /** 后端名称。 */
  public readonly provider: ProviderName = "r2";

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
   * 读取并校验公开 URL 前缀。
   *
   * @returns 公开 URL 前缀。
   */
  private publicBase(): string {
    const value: string = (this.env.R2_PUBLIC_BASE_URL ?? this.env.R2_PUBLIC_URL ?? "").trim();
    if (value.length === 0 || value.includes(PLACEHOLDER)) {
      throw new AppError("R2_PUBLIC_BASE_URL is missing or still a placeholder", 500, "MEDIA_CONFIG_ERROR");
    }
    if (this.env.BUCKET === undefined || this.env.BUCKET === null) {
      throw new AppError("R2 BUCKET binding is missing", 500, "MEDIA_CONFIG_ERROR");
    }
    return value;
  }

  /**
   * 写入对象到 R2。
   *
   * @param key 对象键。
   * @param data 文件内容。
   * @param meta 写入元数据。
   * @returns 写入后的 MediaRef。
   */
  public async put(key: string, data: Uint8Array, meta: MediaPutMeta): Promise<MediaRef> {
    const normalized: string = normalizeKey(key);
    await this.env.BUCKET.put(normalized, data, {
      // R2 会原样回放 contentType；白名单已在路由层限定为图片类型，
      // 并显式禁止浏览器嗅探或按 HTML 解析。
      httpMetadata: { contentType: meta.mime, contentDisposition: "inline" },
      customMetadata: meta.hash === undefined ? undefined : { sha256: meta.hash },
    });
    return {
      provider: this.provider,
      key: normalized,
      publicUrl: joinPublicUrl(this.publicBase(), normalized),
    };
  }

  /**
   * 删除 R2 对象。
   *
   * @param ref 待删除对象引用。
   */
  public async delete(ref: MediaRef): Promise<void> {
    await this.env.BUCKET.delete(normalizeKey(ref.key));
  }

  /**
   * 返回公开 URL。
   *
   * @param ref 对象引用。
   * @returns 公开 URL。
   */
  public async getPublicUrl(ref: MediaRef): Promise<string> {
    return joinPublicUrl(this.publicBase(), normalizeKey(ref.key));
  }

  /**
   * 用 head 判断对象是否存在。
   *
   * @param ref 对象引用。
   * @returns 存在时返回 true。
   */
  public async exists(ref: MediaRef): Promise<boolean> {
    const object: R2Object | null = await this.env.BUCKET.head(normalizeKey(ref.key));
    return object !== null;
  }
}
