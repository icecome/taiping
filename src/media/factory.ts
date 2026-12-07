/**
 * 媒体适配器工厂。
 *
 * 按 provider 名称返回单例语义的实例（每次构造轻量，无内部可变状态），
 * 未知 provider 抛出 AppError。
 */

import { AppError } from "../lib/errors";
import type { Env } from "../types";
import { GithubAdapter } from "./adapters/github";
import { R2Adapter } from "./adapters/r2";
import { S3Adapter } from "./adapters/s3";
import type { MediaStorageAdapter, ProviderName } from "./types";

/**
 * 根据 provider 返回对应的媒体存储适配器。
 *
 * @param env Worker 环境绑定。
 * @param provider 后端名称。
 * @returns 媒体存储适配器实例。
 */
export function getAdapter(env: Env, provider: ProviderName): MediaStorageAdapter {
  switch (provider) {
    case "github":
      return new GithubAdapter(env);
    case "r2":
      return new R2Adapter(env);
    case "s3":
      return new S3Adapter(env);
    default: {
      const unreachable: never = provider;
      throw new AppError(
        `Unknown media provider: ${String(unreachable)}`,
        400,
        "MEDIA_UNKNOWN_PROVIDER",
      );
    }
  }
}
