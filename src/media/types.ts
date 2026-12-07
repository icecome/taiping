/**
 * 多后端媒体适配层类型契约。
 *
 * 所有适配器实现 MediaStorageAdapter 接口，屏蔽 GitHub / R2 / S3 的差异，
 * 向上层（镜像、稳定 URL、健康检查、上传路由）提供统一的 put/delete/getPublicUrl/exists。
 * 与全局 types.ts 中的 MediaProvider 保持一致：github | r2 | s3。
 */

import type { MediaProvider } from "../types";

/** 后端名称，复用全局媒体后端联合类型。 */
export type ProviderName = MediaProvider;

/**
 * 一次媒体写入的元数据。
 */
export interface MediaPutMeta {
  /** MIME 类型，例如 image/png。 */
  mime: string;
  /** 字节数。 */
  size: number;
  /** 可选的内容哈希（如 SHA-256 十六进制）。 */
  hash?: string;
}

/**
 * 媒体在某个后端的具体引用。
 */
export interface MediaRef {
  /** 承载该媒体的后端。 */
  provider: ProviderName;
  /** 后端内部对象键。 */
  key: string;
  /** 后端公开可访问的绝对 URL。 */
  publicUrl: string;
}

/**
 * 媒体存储适配器统一接口。
 *
 * 实现类必须自行完成环境校验：环境变量缺失时抛出 AppError，
 * 不得返回 undefined 或静默降级。
 */
export interface MediaStorageAdapter {
  /** 后端名称。 */
  readonly provider: ProviderName;
  /**
   * 写入一个对象。
   *
   * @param key 对象键（不含前导斜杠）。
   * @param data 对象内容。
   * @param meta 写入元数据。
   * @returns 该对象的 MediaRef。
   */
  put(key: string, data: Uint8Array, meta: MediaPutMeta): Promise<MediaRef>;
  /**
   * 删除一个对象。删除不存在的对象视为成功。
   *
   * @param ref 待删除对象的引用。
   */
  delete(ref: MediaRef): Promise<void>;
  /**
   * 返回对象的公开绝对 URL。
   *
   * @param ref 对象引用。
   * @returns 公开 URL。
   */
  getPublicUrl(ref: MediaRef): Promise<string>;
  /**
   * 判断对象是否存在。
   *
   * @param ref 对象引用。
   * @returns 存在时返回 true。
   */
  exists(ref: MediaRef): Promise<boolean>;
}

/** 全部受支持的媒体后端，顺序即巡检与展示顺序。 */
export const PROVIDER_NAMES: readonly ProviderName[] = ["github", "r2", "s3"] as const;

/** 默认媒体后端。 */
export const DEFAULT_PROVIDER: ProviderName = "github";

/** 默认 fallback 顺序。 */
export const DEFAULT_FALLBACKS: readonly ProviderName[] = ["r2", "s3"] as const;

/**
 * 把未知值收窄为 ProviderName。
 *
 * @param value 待判断值。
 * @returns 合法时返回 ProviderName，否则 null。
 */
export function toProvider(value: unknown): ProviderName | null {
  if (typeof value === "string" && (PROVIDER_NAMES as readonly string[]).includes(value)) {
    return value as ProviderName;
  }
  return null;
}

/**
 * 判断字符串是否为合法 provider 名。
 *
 * @param value 待判断值。
 * @returns 合法时返回 true。
 */
export function isProviderName(value: unknown): value is ProviderName {
  return toProvider(value) !== null;
}
