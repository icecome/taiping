/**
 * 应用异常类型与异常归一化工具。
 *
 * 服务层抛出 AppError，入口层用 fromUnknown 归一化后再转成统一响应。
 */

/** 携带 HTTP 状态码与业务错误码的应用异常。 */
export class AppError extends Error {
  /** HTTP 状态码。 */
  public readonly status: number;
  /** 机器可读的业务错误码。 */
  public readonly code: string;

  /**
   * 创建应用异常。
   *
   * @param message 人类可读的错误信息。
   * @param status HTTP 状态码，默认 500。
   * @param code 业务错误码，默认 INTERNAL_ERROR。
   */
  constructor(message: string, status: number = 500, code: string = "INTERNAL_ERROR") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

/**
 * 将任意抛出值归一化为 AppError。
 *
 * @param e 未知异常值。
 * @returns AppError 实例。
 */
export function fromUnknown(e: unknown): AppError {
  if (e instanceof AppError) {
    return e;
  }
  if (e instanceof Error) {
    return new AppError(e.message, 500, "INTERNAL_ERROR");
  }
  if (typeof e === "string" && e.length > 0) {
    return new AppError(e, 500, "INTERNAL_ERROR");
  }
  return new AppError("Unknown error", 500, "INTERNAL_ERROR");
}

/**
 * 把阶段一遗留的「可空处理函数」契约统一为抛错。
 *
 * 历史代码大量使用 `const found = await get(id); if (found === null) throw ...`，
 * 该模式把判空责任扩散到每个调用点。notFound() 提供单一不返回来收口。
 *
 * @param message 人类可读的错误信息。
 * @param code 业务错误码。
 * @returns 永不正常返回。
 */
export function notFound(message: string, code: string = "NOT_FOUND"): never {
  throw new AppError(message, 404, code);
}
