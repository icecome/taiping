/** 管理端根组件：登录闸门 + 极简 hash 路由与导航菜单。 */

import { useCallback, useEffect, useState } from "react";
import { authApi, UNAUTHORIZED_EVENT } from "./api";
import { AnalyticsDashboard } from "./modules/analytics/AnalyticsDashboard";
import { CommentManager } from "./modules/comments/CommentManager";
import { Editor } from "./modules/editor/Editor";
import { MediaManager } from "./modules/media/MediaManager";
import { PostList } from "./modules/posts/PostList";
import { Settings } from "./modules/settings/Settings";

/** 导航项定义。 */
interface NavItem {
  /** hash 键值。 */
  hash: string;
  /** 展示文案。 */
  label: string;
}

/** 导航菜单：明确不包含推送、音乐源、来信、多博客统计入口。 */
const NAV_ITEMS: readonly NavItem[] = [
  { hash: "#/posts", label: "文章" },
  { hash: "#/media", label: "媒体" },
  { hash: "#/comments", label: "留言" },
  { hash: "#/analytics", label: "统计" },
  { hash: "#/settings", label: "设置" },
];

/**
 * 判断是否正在编辑器中且有未保存内容。
 *
 * 编辑器的未保存状态不进入全局 store，这里用最轻的方式判断：编辑器卸载前
 * 由 Editor 自行拦截；导航链接点击时统一确认，避免误点丢稿。
 *
 * @param hash 当前 hash。
 * @returns 位于编辑器路由时返回 true。
 */
function inEditor(hash: string): boolean {
  return hash.startsWith("#/editor");
}

/** 登录状态。 */
type GateState = "checking" | "locked" | "unlocked";

/**
 * 读取当前 hash，规范化为已知路由。
 *
 * @returns 当前 hash 字符串。
 */
function currentHash(): string {
  const hash: string = window.location.hash;
  return hash.length > 0 ? hash : "#/posts";
}

/**
 * 根据 hash 渲染对应模块组件。
 *
 * @param hash 当前 hash。
 * @returns React 节点。
 */
function renderRoute(hash: string): JSX.Element {
  if (hash.startsWith("#/editor")) {
    const id: string = new URLSearchParams(hash.split("?")[1] ?? "").get("id") ?? "";
    return <Editor postId={id} />;
  }
  if (hash.startsWith("#/media")) return <MediaManager />;
  if (hash.startsWith("#/comments")) return <CommentManager />;
  if (hash.startsWith("#/analytics")) return <AnalyticsDashboard />;
  if (hash.startsWith("#/settings")) return <Settings />;
  return <PostList />;
}

/** 登录视图。 */
function LoginView(props: { onSuccess: (notice: string | null) => void }): JSX.Element {
  const [password, setPassword] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      const result = await authApi.login(password);
      props.onSuccess(result.notice);
    } catch (e) {
      setError(e instanceof Error ? e.message : "登录失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <h1>cf-blog 管理端</h1>
      <p>输入管理员口令以继续。</p>
      {error.length > 0 && <p className="error">{error}</p>}
      <form
        onSubmit={(event): void => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          口令
          <input
            type="password"
            value={password}
            autoFocus
            onChange={(e): void => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? "验证中" : "登录"}
        </button>
      </form>
    </div>
  );
}

/** 管理端根组件。 */
export function App(): JSX.Element {
  const [hash, setHash] = useState<string>(currentHash());
  const [gate, setGate] = useState<GateState>("checking");
  const [notice, setNotice] = useState<string>("");

  useEffect((): (() => void) => {
    const onHashChange = (): void => setHash(currentHash());
    window.addEventListener("hashchange", onHashChange);
    return (): void => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect((): void => {
    authApi
      .session()
      .then((state): void => {
        setGate(state.authorized ? "unlocked" : "locked");
        setNotice(state.notice ?? "");
      })
      .catch((): void => setGate("locked"));
  }, []);

  useEffect((): (() => void) => {
    const onUnauthorized = (): void => setGate("locked");
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return (): void => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const onLogin = useCallback((loginNotice: string | null): void => {
    setNotice(loginNotice ?? "");
    setGate("unlocked");
  }, []);

  const logout = async (): Promise<void> => {
    try {
      await authApi.logout();
    } finally {
      setGate("locked");
    }
  };

  if (gate !== "unlocked") {
    if (gate === "checking") {
      return <div className="admin-main"><p className="empty">正在校验会话…</p></div>;
    }
    return <LoginView onSuccess={onLogin} />;
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <strong>cf-blog 管理端</strong>
        <nav>
          {NAV_ITEMS.map((item: NavItem): JSX.Element => (
            <a
              key={item.hash}
              href={item.hash}
              className={hash.startsWith(item.hash) ? "active" : ""}
              onClick={(event): void => {
                if (inEditor(hash) && !window.confirm("离开编辑器将丢失未保存的修改。仍要离开？")) {
                  event.preventDefault();
                }
              }}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <button type="button" onClick={(): void => { void logout(); }}>
          退出登录
        </button>
      </header>
      {notice.length > 0 && <div className="admin-main"><p className="notice">{notice}</p></div>}
      <main className="admin-main">{renderRoute(hash)}</main>
    </div>
  );
}
