/**
 * 内联 SVG 图标集（Eva Icons 观感，零依赖）。
 *
 * 统一约定（docs/design/v2-visual-direction.md §8.1）：
 * - 24×24 画布，图形占 20×20，四周留 2px 安全边；
 * - 1.5px 描边、圆头圆角，单色线性不填充；
 * - stroke 用 currentColor，颜色由 CSS 的 color 继承，因此深浅色主题无需两套图标；
 * - aria-hidden="true"：可访问名称一律由外层按钮的 aria-label 或可见文字提供。
 *
 * 仅用 <path> / <circle> / <line> / <rect>，不引入任何图标库。
 */

/** 图标组件统一属性。 */
export interface IconProps {
  /** 边长（正方形），默认 20px（侧栏与按钮内标准尺寸）。 */
  size?: number;
  /** 追加的类名，便于在外层布局中定位。 */
  className?: string;
}

/**
 * 渲染图标外壳，统一 viewBox 与描边属性，避免 18 个组件重复写同样属性。
 *
 * @param props size、className、以及图标的子路径。
 * @returns SVG 元素。
 */
function Svg(props: IconProps & { children: JSX.Element | JSX.Element[] }): JSX.Element {
  const size: number = props.size ?? 20;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  );
}

/* ==========================================================================
   导航图标（对应 8 个真实路由 + 编辑器父级）
   ========================================================================== */

/**
 * 仪表盘：四宫格。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconDashboard(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </Svg>
  );
}

/**
 * 文章：带折角的文档 + 文本行。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconPosts(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4" />
      <path d="M9 12h6M9 16h6" />
    </Svg>
  );
}

/**
 * 特殊页面：堆叠的卡片。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconPages(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <rect x="3" y="7" width="14" height="14" rx="2" />
      <path d="M7 7V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2" />
      <path d="M7 13h6M7 17h4" />
    </Svg>
  );
}

/**
 * 媒体：图片框 + 山形 + 太阳。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconMedia(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5-8 8" />
    </Svg>
  );
}

/**
 * 留言：气泡。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconComments(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z" />
      <path d="M9 12h6" />
    </Svg>
  );
}

/**
 * 统计：柱状图。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconAnalytics(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M3 20h18" />
    </Svg>
  );
}

/**
 * 发布流程：分支。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconJobs(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="12" r="2" />
      <path d="M6 7v10" />
      <path d="M6 12h6a4 4 0 0 0 4-4V9" />
    </Svg>
  );
}

/**
 * 设置：齿轮（简化六齿）。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconSettings(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5l1.6 2.3 2.7-.7.4 2.8 2.6 1.1-1.3 2.5 1.3 2.5-2.6 1.1-.4 2.8-2.7-.7L12 21.5l-1.6-2.3-2.7.7-.4-2.8-2.6-1.1L6 13.5 4.7 11l2.6-1.1.4-2.8 2.7.7z" />
    </Svg>
  );
}

/* ==========================================================================
   操作图标
   ========================================================================== */

/**
 * 搜索：放大镜。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconSearch(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L21 21" />
    </Svg>
  );
}

/**
 * 关闭：叉号。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconClose(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

/**
 * 更多：三个横点。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconMore(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/**
 * 展开：左向折线（用于「返回列表」）。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconChevronLeft(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}

/**
 * 展开：右向折线。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconChevronRight(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M9 5l7 7-7 7" />
    </Svg>
  );
}

/**
 * 删除：垃圾桶。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconTrash(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v6M14 11v6" />
    </Svg>
  );
}

/**
 * 上调：实心三角（涨跌语义，须配文字或 aria-label）。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconTrendUp(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M12 7l5 7H7z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/**
 * 下调：实心三角（涨跌语义，须配文字或 aria-label）。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconTrendDown(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M12 17l-5-7h10z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/**
 * 外部链接：方框 + 出角箭头。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconExternal(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M13 5h6v6" />
      <path d="M19 5l-7 7" />
      <path d="M18 15v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
    </Svg>
  );
}

/**
 * 盾牌（勾）：单管理员 / 口令登录的语义标识。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconShield(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </Svg>
  );
}

/* ==========================================================================
   主题与用户区图标（顶栏主题切换、侧栏底部用户区）
   ========================================================================== */

/**
 * 太阳：表示「当前为深色主题，点击切到浅色」。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconSun(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2" />
      <path d="M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6" />
    </Svg>
  );
}

/**
 * 月亮：表示「当前为浅色主题，点击切到深色」。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconMoon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2z" />
    </Svg>
  );
}

/**
 * 用户头像占位：单管理员无真实头像，用通用人形。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconUser(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.4" r="3.6" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </Svg>
  );
}

/**
 * 退出登录：门框 + 指向外侧的箭头。
 *
 * @param props size、className。
 * @returns SVG 元素。
 */
export function IconLogout(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M14 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8" />
      <path d="M17 8l4 4-4 4" />
      <path d="M21 12H10" />
    </Svg>
  );
}
