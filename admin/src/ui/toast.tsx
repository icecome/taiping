/**
 * 全局 Toast 通知。
 *
 * 样式已在 `styles/ui.css` 的 9. Toast 段落定义；这里只补 React 侧：
 * 一个模块级事件通道 + 一个容器组件 + 一个 `toast()` 函数。
 *
 * 之所以不引入 Context：项目 9 个模块都可能在异步回调里弹提示，
 * Context 需要每层传 provider；模块级订阅更轻，也不违反「无状态库」约束。
 */

import { useEffect, useState } from "react";

/** 提示语气；与 ui.css 的 `.ui-toast--{tone}` 一一对应。 */
export type ToastTone = "ok" | "danger" | "info";

/** 单条提示。 */
interface ToastItem {
  id: number;
  tone: ToastTone;
  text: string;
}

/** 自动消失时长（毫秒）。与设计规范 §4.6 的 3.6s 对齐。 */
const TOAST_TTL_MS: number = 3600;

/** 同时最多保留条数；超出时丢弃最旧的，避免堆满屏幕。 */
const TOAST_MAX: number = 3;

/** 模块级订阅者集合。 */
const listeners: Set<(items: ReadonlyArray<ToastItem>) => void> = new Set();

/** 当前提示列表。 */
let current: ReadonlyArray<ToastItem> = [];

/** 自增 id。 */
let seq: number = 0;

/**
 * 广播当前列表给所有订阅者。
 *
 * @param items 新列表。
 */
function emit(items: ReadonlyArray<ToastItem>): void {
  current = items;
  for (const listener of listeners) listener(items);
}

/**
 * 弹出一条提示。
 *
 * @param tone 语气。
 * @param text 文案。
 */
export function toast(tone: ToastTone, text: string): void {
  if (text.length === 0) return;
  seq += 1;
  const item: ToastItem = { id: seq, tone, text };
  const next: ToastItem[] = [...current, item].slice(-TOAST_MAX);
  emit(next);
  window.setTimeout((): void => {
    emit(current.filter((entry: ToastItem): boolean => entry.id !== item.id));
  }, TOAST_TTL_MS);
}

/**
 * 移除一条提示。
 *
 * @param id 提示 id。
 */
function dismiss(id: number): void {
  emit(current.filter((entry: ToastItem): boolean => entry.id !== id));
}

/**
 * 全局提示容器。
 *
 * 挂在 App 根部一次即可；`aria-live="polite"` 让读屏在空闲时播报，
 * 危险语气额外带 `role="alert"` 以立即播报。
 *
 * @returns React 节点；无提示时返回 null。
 */
export function ToastRegion(): JSX.Element | null {
  const [items, setItems] = useState<ReadonlyArray<ToastItem>>(current);

  useEffect((): (() => void) => {
    listeners.add(setItems);
    // 挂载时同步一次，避免在挂载前弹出的提示丢失。
    setItems(current);
    return (): void => {
      listeners.delete(setItems);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="ui-toast-region" aria-live="polite">
      {items.map((item: ToastItem): JSX.Element => (
        <div
          key={item.id}
          className={`ui-toast ui-toast--${item.tone}`}
          role={item.tone === "danger" ? "alert" : undefined}
        >
          <span>{item.text}</span>
          <button
            type="button"
            className="ui-toast__close"
            aria-label="关闭提示"
            onClick={(): void => dismiss(item.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
