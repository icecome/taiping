/**
 * 列表与单资源的异步状态 Hook。
 *
 * 背景：改造前 9 个业务模块各自维护 `loading / error / reloadToken` 三件套，
 * 写法雷同但细节不一致（有的 catch 后不清 error、有的不处理卸载后 setState、
 * 有的没有重试入口）。这里收敛成两个 hook，让「加载 / 空 / 错误 / 重试」
 * 在全站只有一种实现。
 *
 * 依赖约束：只用 React 自带能力，不引入任何状态库。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "../api";
import type { ApiError } from "../api";

/** 资源请求状态。 */
export type AsyncStatus = "loading" | "success" | "error";

/** `useAsyncData` 的返回值。 */
export interface AsyncResult<T> {
  /** 当前数据；首次加载完成前为 null。 */
  data: T | null;
  /** 加载状态。 */
  status: AsyncStatus;
  /** 错误文案；无错误时为空串。 */
  error: string;
  /** 当前错误是否值得重试（取消类为 false）。 */
  retryable: boolean;
  /** 强制重新请求。 */
  reload: () => void;
}

/**
 * 请求单个资源，并在依赖变化或手动 reload 时重新拉取。
 *
 * 行为约定（与设计规范的「五态」对应）：
 * - 依赖变化时**保留旧数据**并只置 `status = "loading"`，避免整块内容闪成骨架；
 * - 组件卸载或依赖变化时通过 `AbortController` 取消在途请求，不产生「卸载后 setState」；
 * - 错误文案经 `errorText` 统一中文化；取消类错误不写入 error。
 *
 * @param fetcher 取数函数，接收 AbortSignal。
 * @param deps 依赖数组；变化时重新请求。
 * @returns 数据、状态、错误、重试方法。
 */
export function useAsyncData<T>(fetcher: (signal: AbortSignal) => Promise<T>, deps: ReadonlyArray<unknown>): AsyncResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<AsyncStatus>("loading");
  const [error, setError] = useState<string>("");
  const [retryable, setRetryable] = useState<boolean>(true);
  const [token, setToken] = useState<number>(0);

  // fetcher 每次渲染都是新函数，用 ref 保存最新引用，避免把它放进依赖数组导致无限请求。
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    setStatus("loading");
    setError("");
    fetcherRef
      .current(controller.signal)
      .then((value: T): void => {
        if (controller.signal.aborted) return;
        setData(value);
        setStatus("success");
        setRetryable(true);
      })
      .catch((e: unknown): void => {
        if (controller.signal.aborted) return;
        const message: string = errorText(e, "加载失败");
        // 取消类错误文案为空串：不进入错误态，保持当前状态。
        if (message.length === 0) return;
        setError(message);
        setStatus("error");
        setRetryable((e as ApiError).retryable !== false);
      });
    return (): void => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, token]);

  const reload = useCallback((): void => {
    setToken((value: number): number => value + 1);
  }, []);

  return { data, status, error, retryable, reload };
}

/** 分页列表的状态与操作。 */
export interface PagedListResult<T> {
  /** 当前页数据。 */
  items: T[];
  /** 总条数。 */
  total: number;
  /** 当前页码（从 1 开始）。 */
  page: number;
  /** 每页条数。 */
  pageSize: number;
  /** 加载状态。 */
  status: AsyncStatus;
  /** 错误文案。 */
  error: string;
  /** 是否值得重试。 */
  retryable: boolean;
  /** 跳转页码。 */
  setPage: (page: number) => void;
  /** 无条件重新请求当前页。 */
  reload: () => void;
  /**
   * 条件变化后回到第一页并重新请求。
   *
   * 独立成一个方法而不是靠 `useEffect` 监听依赖：
   * 后者会在筛选变化时先按旧页码请求一次，再回第 1 页请求一次，产生两次多余请求。
   */
  resetPage: () => void;
}

/**
 * 分页列表通用逻辑。
 *
 * 与后端约定一致：请求参数固定为 `page` / `pageSize`，响应固定为 `{ items, total }`。
 *
 * @param fetcher 取数函数，接收 `{ page, pageSize, signal }`。
 * @param pageSize 每页条数，默认由调用方传入与后端一致的常量。
 * @param deps 筛选条件；变化时应由调用方主动调用 `resetPage`。
 * @returns 列表状态与分页操作。
 */
export function usePagedList<T>(
  fetcher: (params: { page: number; pageSize: number; signal: AbortSignal }) => Promise<{ items: T[]; total: number }>,
  pageSize: number,
  deps: ReadonlyArray<unknown>,
): PagedListResult<T> {
  const [page, setPage] = useState<number>(1);
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [status, setStatus] = useState<AsyncStatus>("loading");
  const [error, setError] = useState<string>("");
  const [retryable, setRetryable] = useState<boolean>(true);
  const [token, setToken] = useState<number>(0);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    setStatus("loading");
    setError("");
    fetcherRef
      .current({ page, pageSize, signal: controller.signal })
      .then((result: { items: T[]; total: number }): void => {
        if (controller.signal.aborted) return;
        setItems(result.items);
        setTotal(result.total);
        setStatus("success");
        setRetryable(true);
      })
      .catch((e: unknown): void => {
        if (controller.signal.aborted) return;
        const message: string = errorText(e, "加载失败");
        if (message.length === 0) return;
        setError(message);
        setStatus("error");
        setRetryable((e as ApiError).retryable !== false);
      });
    return (): void => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, page, token]);

  const reload = useCallback((): void => {
    setToken((value: number): number => value + 1);
  }, []);

  const resetPage = useCallback((): void => {
    // 已在第 1 页时仍需重新请求（例如清空筛选后条件变化但页码不变）。
    setPage(1);
    setToken((value: number): number => value + 1);
  }, []);

  return { items, total, page, pageSize, status, error, retryable, setPage, reload, resetPage };
}
