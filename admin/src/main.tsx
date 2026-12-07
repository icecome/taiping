/** 管理端入口：注入样式，挂载 App，并开启错误边界防止白屏。 */

import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./admin.css";

/**
 * 顶层错误边界：渲染期异常时展示可读提示，而不是白屏。
 */
class RootErrorBoundary extends React.Component<{ children: React.ReactNode }, { message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { message: "" };
  }

  static getDerivedStateFromError(error: unknown): { message: string } {
    return { message: error instanceof Error ? error.message : "未知错误" };
  }

  componentDidCatch(error: unknown): void {
    console.error("[admin] render failed", error);
  }

  render(): React.ReactNode {
    if (this.state.message.length > 0) {
      return (
        <div className="admin-main">
          <p className="error">管理端渲染失败：{this.state.message}</p>
          <button type="button" onClick={(): void => window.location.reload()}>
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const container: HTMLElement | null = document.getElementById("root");
if (container === null) {
  throw new Error("Root element #root not found");
}
ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>,
);
