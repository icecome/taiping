/** 管理端根组件：登录闸门 + 极简 hash 路由 + 顶栏与图标栏壳层。 */

import { useCallback, useEffect, useState } from "react";
import { authApi, UNAUTHORIZED_EVENT } from "./api";
import { AnalyticsDashboard } from "./modules/analytics/AnalyticsDashboard";
import { CommentManager } from "./modules/comments/CommentManager";
import { Dashboard } from "./modules/dashboard/Dashboard";
import { Editor } from "./modules/editor/Editor";
import { JobsPanel } from "./modules/jobs/JobsPanel";
import { MediaManager } from "./modules/media/MediaManager";
import { PageEditor } from "./modules/pages/PageEditor";
import { PageList } from "./modules/pages/PageList";
import { PostList } from "./modules/posts/PostList";
import { Settings } from "./modules/settings/Settings";
import { ConfirmDialog } from "./ui/components";
import { ToastRegion } from "./ui/toast";
import {
  IconAnalytics,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconComments,
  IconDashboard,
  IconJobs,
  IconLogout,
  IconMedia,
  IconMoon,
  IconPages,
  IconPosts,
  IconSettings,
  IconSun,
  IconUser,
  type IconProps,
} from "./ui/icons";

/** 导航项定义。 */
interface NavItem {
  /** hash 键值。 */
  hash: string;
  /** 展示文案。 */
  label: string;
  /** 图标组件（20px，颜色由 CSS currentColor 继承）。 */
  icon: (props: IconProps) => JSX.Element;
  /**
   * 判定该导航项是否处于选中态。
   *
   * 编辑器类路由不在 NAV_GROUPS 里（它们是列表页的子路由，没有独立导航入口），
   * 因此需要显式映射到父级列表项，否则用户在编辑器里会失去位置感。
   * 见 docs/design/v2-ux-spec.md §1.4。
   */
  isActive: (hash: string) => boolean;
}

/** 导航分组：按运营动线组织，明确不包含推送、音乐源、来信、多博客统计入口。 */
interface NavGroup {
  /** 分组标题。 */
  title: string;
  /** 分组内的导航项。 */
  items: readonly NavItem[];
}

/**
 * 生成「按前缀匹配 hash」的判定函数。
 *
 * @param prefix 目标前缀。
 * @returns 判定函数。
 */
function startsWith(prefix: string): (hash: string) => boolean {
  return (hash: string): boolean => hash.startsWith(prefix);
}

const NAV_GROUPS: readonly NavGroup[] = [
  {
    title: "概览",
    items: [{ hash: "#/dashboard", label: "仪表盘", icon: IconDashboard, isActive: startsWith("#/dashboard") }],
  },
  {
    title: "内容",
    items: [
      // 编辑器（#/editor?id=）是文章列表页的子路由，选中态映射到「文章」
      {
        hash: "#/posts",
        label: "文章",
        icon: IconPosts,
        isActive: (hash: string): boolean => hash.startsWith("#/posts") || hash.startsWith("#/editor"),
      },
      { hash: "#/pages", label: "特殊页面", icon: IconPages, isActive: startsWith("#/pages") },
      { hash: "#/media", label: "媒体", icon: IconMedia, isActive: startsWith("#/media") },
    ],
  },
  {
    title: "互动",
    items: [
      { hash: "#/comments", label: "留言", icon: IconComments, isActive: startsWith("#/comments") },
      { hash: "#/analytics", label: "统计", icon: IconAnalytics, isActive: startsWith("#/analytics") },
    ],
  },
  {
    title: "运维",
    items: [
      { hash: "#/jobs", label: "发布流程", icon: IconJobs, isActive: startsWith("#/jobs") },
      { hash: "#/settings", label: "设置", icon: IconSettings, isActive: startsWith("#/settings") },
    ],
  },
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

/** 深浅色主题。 */
type Theme = "light" | "dark";

/** 侧栏展开状态（仅桌面端使用，≤1023px 走抽屉）。 */
type SidebarState = "expanded" | "collapsed";

/** 主题持久化键。 */
const THEME_KEY = "cf-admin-theme";

/** 侧栏状态持久化键（UX v2.15 §1.3.5）。 */
const SIDEBAR_KEY = "cf-admin-sidebar";

/**
 * 读取初始侧栏状态：非法值或缺失一律回落到 expanded。
 *
 * @returns expanded 或 collapsed。
 */
function initialSidebar(): SidebarState {
  // UX §1.3.5：该偏好仅作用于桌面端（>1023px）。窄屏走抽屉、没有折叠态，
  // 若在此读取会让移动端继承桌面端的 collapsed，造成「桌面上设的偏好污染移动端」。
  if (window.matchMedia("(max-width: 1023px)").matches) {
    return "expanded";
  }
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "collapsed" ? "collapsed" : "expanded";
  } catch {
    // 隐私模式 / Safari 限制下 localStorage 可能抛异常，内存态兜底
    return "expanded";
  }
}

/**
 * 持久化侧栏状态；失败时静默（不影响功能）。
 *
 * @param state 目标状态。
 * @returns 无。
 */
function persistSidebar(state: SidebarState): void {
  // 窄屏不写：抽屉状态不属于用户偏好，写入会覆盖桌面端的 collapsed 选择。
  if (window.matchMedia("(max-width: 1023px)").matches) {
    return;
  }
  try {
    window.localStorage.setItem(SIDEBAR_KEY, state);
  } catch {
    /* 忽略：降级为内存态 */
  }
}

/**
 * 读取初始主题：显式存储优先，其次跟随系统偏好。
 *
 * @returns light 或 dark。
 */
function initialTheme(): Theme {
  const stored: string | null = window.localStorage.getItem(THEME_KEY);
  if (stored === "light" || stored === "dark") {
    return stored;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * 把主题写到根元素与 localStorage（CSS 令牌按 [data-theme] 切换）。
 *
 * @param theme 目标主题。
 * @returns 无。
 */
function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
  window.localStorage.setItem(THEME_KEY, theme);
}

/**
 * 读取当前 hash，规范化为已知路由。
 *
 * @returns 当前 hash 字符串。
 */
function currentHash(): string {
  const hash: string = window.location.hash;
  return hash.length > 0 ? hash : "#/dashboard";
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
  if (hash.startsWith("#/pages/edit")) {
    const id: string = new URLSearchParams(hash.split("?")[1] ?? "").get("id") ?? "";
    return <PageEditor pageId={id} />;
  }
  if (hash.startsWith("#/pages/new")) return <PageEditor pageId="" />;
  if (hash.startsWith("#/pages")) return <PageList />;
  if (hash.startsWith("#/media")) return <MediaManager />;
  if (hash.startsWith("#/comments")) return <CommentManager />;
  if (hash.startsWith("#/analytics")) return <AnalyticsDashboard />;
  if (hash.startsWith("#/jobs")) return <JobsPanel />;
  if (hash.startsWith("#/settings")) return <Settings />;
  if (hash.startsWith("#/dashboard")) return <Dashboard />;
  return <PostList />;
}

/**
 * 取当前路由的展示名，供窄屏顶栏使用。
 *
 * @param hash 当前 hash。
 * @returns 中文页面名。
 */
function routeLabel(hash: string): string {
  if (hash.startsWith("#/editor")) {
    const id: string = new URLSearchParams(hash.split("?")[1] ?? "").get("id") ?? "";
    return id.length > 0 ? "编辑文章" : "新建文章";
  }
  if (hash.startsWith("#/pages/new")) return "新建页面";
  if (hash.startsWith("#/pages/edit")) return "编辑页面";
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.isActive(hash)) {
        return item.label;
      }
    }
  }
  return "文章";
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
      {error.length > 0 && <p className="error" role="alert">{error}</p>}
      <form
        onSubmit={(event): void => {
          event.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="admin-password">口令</label>
        <input
          id="admin-password"
          type="password"
          value={password}
          autoFocus
          autoComplete="current-password"
          aria-invalid={error.length > 0}
          onChange={(e): void => setPassword(e.target.value)}
        />
        <button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "验证中…" : "登录"}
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
  const [theme, setTheme] = useState<Theme>(initialTheme);
  /** 待确认离开的导航目标；在编辑器内点击导航时先弹确认。 */
  const [pendingLeave, setPendingLeave] = useState<string | null>(null);
  /** 窄屏侧栏抽屉是否展开（≤1023px 生效）。 */
  const [navOpen, setNavOpen] = useState<boolean>(false);
  /** 桌面端侧栏展开/折叠（由显式按钮切换，禁止 hover 驱动）。 */
  const [sidebar, setSidebar] = useState<SidebarState>(initialSidebar);

  /**
   * 切换侧栏展开状态并持久化。
   *
   * @returns 无。
   */
  const toggleSidebar = useCallback((): void => {
    setSidebar((prev: SidebarState): SidebarState => {
      const next: SidebarState = prev === "expanded" ? "collapsed" : "expanded";
      persistSidebar(next);
      return next;
    });
  }, []);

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

  // 主题落到根元素：CSS 令牌按 [data-theme] 切换，无需 JS 逐条改色。
  useEffect((): void => {
    applyTheme(theme);
  }, [theme]);

  // 路由变化时关闭抽屉，避免切页后遮罩残留。
  useEffect((): void => {
    setNavOpen(false);
  }, [hash]);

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
      return (
        <div className="admin-main">
          <p className="empty" aria-busy="true">正在校验会话…</p>
        </div>
      );
    }
    return <LoginView onSuccess={onLogin} />;
  }

  return (
    <div className="ui-shell" data-sidebar={sidebar}>
      <header className="ui-topbar">
        {/* 窄屏汉堡：打开侧栏抽屉；桌面端 `display:none`（切换控件在侧栏内） */}
        <button
          type="button"
          className="ui-icon-btn ui-sidebar-toggle"
          aria-label={navOpen ? "关闭导航" : "打开导航"}
          aria-expanded={navOpen}
          aria-controls="ui-sidebar"
          onClick={(): void => setNavOpen(!navOpen)}
        >
          {navOpen ? <IconClose /> : <IconDashboard />}
        </button>
        {/* 品牌已移到侧栏顶部（UX v2.15 §1.3.6），顶栏不再重复 logo + 标题，
            只显示当前页面名 —— 桌面与窄屏都需要，故不再用 ui-topbar__brand。 */}
        <p className="ui-topbar__page">{routeLabel(hash)}</p>
        <span className="ui-topbar__spacer" />
        <div className="ui-topbar__actions">
          {/* 深浅色：下拉选择器改为单图标按钮。
              图标表示「点击后会切换到的目标」：当前浅色显示月亮（切到深色），
              当前深色显示太阳（切到浅色）。title 与 aria-label 同步说明当前状态。 */}
          <button
            type="button"
            className="ui-icon-btn"
            aria-label={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            title={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            onClick={(): void => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <IconSun /> : <IconMoon />}
          </button>
          {/* 「打开前台站点」与「退出登录」已分别移到：仪表盘卡片、侧栏底部用户区。
              顶栏只保留当前页面名 + 主题切换，避免同一功能出现两个入口。 */}
        </div>
      </header>

      <aside className="ui-sidebar" id="ui-sidebar" data-open={navOpen ? "true" : "false"}>
        {/* 品牌行：expanded 为 logo + 标题 + 右侧 ‹；collapsed 仅 logo，切换按钮落到下方独立一行 */}
        <div className="ui-sidebar__brand">
          <span className="ui-sidebar__brand-logo" aria-hidden="true">cf</span>
          <strong className="ui-sidebar__brand-title">cf-blog 管理端</strong>
          <button
            type="button"
            className="ui-sidebar__collapse"
            aria-expanded={sidebar === "expanded"}
            aria-controls="ui-sidebar"
            aria-label={sidebar === "expanded" ? "收起侧边栏" : "展开侧边栏"}
            title={sidebar === "expanded" ? "收起侧边栏" : "展开侧边栏"}
            onClick={toggleSidebar}
          >
            {sidebar === "expanded" ? <IconChevronLeft size={16} /> : <IconChevronRight size={16} />}
          </button>
        </div>
        <nav className="ui-sidebar__nav" aria-label="主导航">
          {NAV_GROUPS.map((group: NavGroup): JSX.Element => (
            <div className="ui-sidebar__group" key={group.title}>
              <span className="ui-sidebar__group-title" aria-hidden="true">{group.title}</span>
              {group.items.map((item: NavItem): JSX.Element => {
                const Icon = item.icon;
                return (
                  <a
                    key={item.hash}
                    className="ui-nav-item"
                    href={item.hash}
                    aria-current={item.isActive(hash) ? "page" : undefined}
                    aria-label={item.label}
                    title={item.label}
                    onClick={(event): void => {
                      // 在编辑器内离开时先弹确认；确认前阻止跳转，由对话框决定是否真正离开。
                      if (inEditor(hash) && item.hash !== hash) {
                        event.preventDefault();
                        setPendingLeave(item.hash);
                      }
                    }}
                  >
                    <span className="ui-nav-item__icon"><Icon size={20} /></span>
                    <span className="ui-nav-item__label">{item.label}</span>
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="ui-sidebar__foot">
          {/* 用户区（参考侧栏式应用惯例）：头像 + 身份 + 退出登录。
              collapsed 态只留头像与退出图标，文字走 CSS 的 data-sidebar: none。
              本项目是单管理员口令登录，没有用户名/套餐/积分数据，
              因此身份一律显示「管理员」，不伪造任何业务信息。 */}
          <div className="ui-sidebar__user">
            <span className="ui-sidebar__avatar" aria-hidden="true">
              <IconUser size={18} />
            </span>
            <span className="ui-sidebar__user-meta">
              <span className="ui-sidebar__user-name">管理员</span>
              <span className="ui-sidebar__user-sub">口令登录 · 已登录</span>
            </span>
            <button
              type="button"
              className="ui-sidebar__logout"
              onClick={(): void => { void logout(); }}
              aria-label="退出登录"
              title="退出登录"
            >
              <IconLogout size={18} />
            </button>
          </div>
        </div>
      </aside>
      <button
        type="button"
        className="ui-sidebar__scrim"
        data-open={navOpen ? "true" : "false"}
        aria-label="关闭导航"
        tabIndex={navOpen ? 0 : -1}
        onClick={(): void => setNavOpen(false)}
      />

      <main className="ui-main" id="ui-main" tabIndex={-1}>
        <div className="ui-content">
          {notice.length > 0 && <p className="notice">{notice}</p>}
          {renderRoute(hash)}
        </div>
      </main>
      {/* 全局提示：挂在壳层内一次，各模块通过 toast() 调用，无需逐层传 provider */}
      <ToastRegion />

      {/* 离开编辑器确认：替代 window.confirm，原生 dialog 自带焦点陷阱与 Esc */}
      <ConfirmDialog
        open={pendingLeave !== null}
        title="离开编辑器"
        description="离开编辑器将丢失未保存的修改。仍要离开？"
        confirmLabel="仍然离开"
        danger
        onCancel={(): void => setPendingLeave(null)}
        onConfirm={(): void => {
          const target: string = pendingLeave ?? "";
          setPendingLeave(null);
          if (target.length > 0) window.location.hash = target;
        }}
      />
    </div>
  );
}
