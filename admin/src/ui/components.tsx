/**
 * 管理端通用 UI 组件（Apple HIG 风格）。
 *
 * 与 admin/src/ui/State.tsx 的关系：State.tsx 的 Loading/Empty/ErrorBox 保持不动，
 * 既有页面继续可用；本文件提供更完整的一组组件，供新页面与改造中的页面按需引入。
 *
 * 全部组件：
 * - 不引入第三方依赖（图标用内联 SVG / 文本符号）；
 * - 语义化标签 + 显式 aria 属性，键盘可操作；
 * - 视觉全部来自 styles/tokens.css 与 styles/ui.css 的类名，不写内联颜色。
 */

import type { ReactNode } from "react";

/** 状态标签的语气。 */
export type BadgeTone = "ok" | "warn" | "danger" | "info" | "neutral";

/**
 * 状态标签。
 *
 * 颜色不单独承担信息：标签始终带文字，圆点只是辅助。
 *
 * @param props tone 语气、children 文案。
 * @returns React 节点。
 */
export function Badge(props: { tone: BadgeTone; children: ReactNode; plain?: boolean }): JSX.Element {
  const plain: string = props.plain === true ? " ui-badge--plain" : "";
  return <span className={`ui-badge ui-badge--${props.tone}${plain}`}>{props.children}</span>;
}

/** 文章 / 页面生命周期状态到标签的映射。 */
const LIFECYCLE: Readonly<Record<string, { tone: BadgeTone; label: string }>> = {
  draft: { tone: "neutral", label: "草稿" },
  published: { tone: "ok", label: "已发布" },
  archived: { tone: "warn", label: "已归档" },
};

/**
 * 文章或页面状态标签。
 *
 * @param props status 后端返回的状态字符串。
 * @returns React 节点。
 */
export function StatusBadge(props: { status: string }): JSX.Element {
  const meta = LIFECYCLE[props.status] ?? { tone: "neutral" as BadgeTone, label: props.status };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

/** 留言审核状态到标签的映射。 */
const COMMENT_STATUS: Readonly<Record<string, { tone: BadgeTone; label: string }>> = {
  pending: { tone: "warn", label: "待审核" },
  approved: { tone: "ok", label: "已通过" },
  spam: { tone: "neutral", label: "已隐藏" },
  deleted: { tone: "danger", label: "已删除" },
};

/**
 * 留言状态标签。
 *
 * @param props status 后端返回的留言状态。
 * @returns React 节点。
 */
export function CommentStatusBadge(props: { status: string }): JSX.Element {
  const meta = COMMENT_STATUS[props.status] ?? { tone: "neutral" as BadgeTone, label: props.status };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

/** 发布任务状态到标签的映射。 */
const JOB_STATUS: Readonly<Record<string, { tone: BadgeTone; label: string }>> = {
  pending: { tone: "neutral", label: "排队中" },
  processing: { tone: "info", label: "处理中" },
  completed: { tone: "ok", label: "已完成" },
  failed: { tone: "danger", label: "失败" },
};

/**
 * 发布任务状态标签。
 *
 * @param props status 任务状态。
 * @returns React 节点。
 */
export function JobStatusBadge(props: { status: string }): JSX.Element {
  const meta = JOB_STATUS[props.status] ?? { tone: "neutral" as BadgeTone, label: props.status };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

/** 媒体后端健康状态到标签的映射。 */
const HEALTH: Readonly<Record<string, { tone: BadgeTone; label: string }>> = {
  healthy: { tone: "ok", label: "健康" },
  unhealthy: { tone: "danger", label: "异常" },
  unknown: { tone: "neutral", label: "未检查" },
};

/**
 * 媒体后端健康标签。
 *
 * @param props health healthy / unhealthy / unknown。
 * @returns React 节点。
 */
export function HealthBadge(props: { health: string }): JSX.Element {
  const meta = HEALTH[props.health] ?? { tone: "neutral" as BadgeTone, label: props.health };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

/**
 * 空态。用于「数据为空」与「筛选无结果」两种语义，文案由调用方区分。
 *
 * @param props title 标题、description 说明、action 主操作、filtered 是否筛选后为空。
 * @returns React 节点。
 */
export function EmptyState(props: {
  title: string;
  description?: string;
  action?: ReactNode;
  filtered?: boolean;
  icon?: ReactNode;
}): JSX.Element {
  return (
    <div className="ui-empty">
      <div className="ui-empty__icon" aria-hidden="true">
        {props.icon ?? (props.filtered === true ? "⌕" : "◌")}
      </div>
      <h3>{props.title}</h3>
      {props.description !== undefined && <p>{props.description}</p>}
      {props.action !== undefined && <div className="ui-empty__actions">{props.action}</div>}
    </div>
  );
}

/**
 * 表格骨架屏：替代纯文字「加载中」，减少布局跳动。
 *
 * @param props rows 行数、columns 列数。
 * @returns React 节点。
 */
export function TableSkeleton(props: { rows?: number; columns?: number }): JSX.Element {
  const rows: number = props.rows ?? 5;
  const columns: number = props.columns ?? 5;
  return (
    <div className="ui-card ui-card--flush" aria-busy="true" aria-label="正在加载列表">
      <div className="ui-table-wrap" style={{ border: 0, borderRadius: 0 }}>
        <table className="ui-table">
          <tbody>
            {Array.from({ length: rows }, (_unused: unknown, rowIndex: number): JSX.Element => (
              <tr key={rowIndex}>
                {Array.from({ length: columns }, (_col: unknown, colIndex: number): JSX.Element => (
                  <td key={colIndex}>
                    <div
                      className="ui-skeleton ui-skeleton--line"
                      style={{ width: colIndex === 0 ? "70%" : "40%" }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * 页面内提示条。
 *
 * @param props tone 语气、children 内容、action 可选右侧操作。
 * @returns React 节点或 null。
 */
export function Banner(props: { tone?: "info" | "ok" | "warn"; children: ReactNode; action?: ReactNode }): JSX.Element {
  const tone: string = props.tone === undefined ? "" : ` ui-banner--${props.tone}`;
  return (
    <div className={`ui-banner${tone}`} role="status">
      <span style={{ flex: 1, minWidth: 0 }}>{props.children}</span>
      {props.action}
    </div>
  );
}

/**
 * 错误提示（带角色，读屏会播报）。
 *
 * @param props message 错误文案；空串时不渲染。
 * @returns React 节点或 null。
 */
export function ErrorAlert(props: { message: string }): JSX.Element | null {
  if (props.message.length === 0) {
    return null;
  }
  return (
    <div className="ui-error" role="alert">
      <span aria-hidden="true">⚠</span>
      <span className="ui-error__text">{props.message}</span>
    </div>
  );
}

/**
 * 危险操作确认弹窗。基于原生 <dialog>，自带 Esc 关闭与焦点限制。
 *
 * @param props open 是否打开、title 标题、description 说明、confirmLabel 确认文案、
 *              onConfirm 确认回调、onCancel 取消回调、busy 确认中。
 * @returns React 节点。
 */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  const ref = (node: HTMLDialogElement | null): void => {
    if (node === null) {
      return;
    }
    if (props.open && !node.open) {
      node.showModal();
    }
    if (!props.open && node.open) {
      node.close();
    }
  };
  return (
    <dialog
      className={`ui-dialog${props.danger === true ? " ui-dialog--danger" : ""}`}
      ref={ref}
      onCancel={(event): void => {
        event.preventDefault();
        props.onCancel();
      }}
      aria-labelledby="ui-confirm-title"
    >
      <div className="ui-dialog__body">
        <h2 className="ui-dialog__title" id="ui-confirm-title">{props.title}</h2>
        <p className="ui-dialog__desc">{props.description}</p>
      </div>
      <div className="ui-dialog__actions">
        <button type="button" className="ui-btn" onClick={props.onCancel} disabled={props.busy === true}>
          取消
        </button>
        <button
          type="button"
          className={`ui-btn ${props.danger === true ? "ui-btn--destructive-solid" : "ui-btn--primary"}`}
          onClick={props.onConfirm}
          disabled={props.busy === true}
          autoFocus
        >
          {props.busy === true ? <span className="ui-btn__spinner" aria-hidden="true" /> : null}
          {props.confirmLabel ?? "确认"}
        </button>
      </div>
    </dialog>
  );
}

/** 分段控件的一个选项。 */
export interface SegmentedOption {
  /** 取值。 */
  value: string;
  /** 展示文案。 */
  label: string;
  /** 可选计数（如「待审核 3」）。 */
  count?: number;
}

/**
 * 分段控件，用于状态筛选等少量互斥选项。
 *
 * @param props options 选项、value 当前值、onChange 变更回调、label 组标签。
 * @returns React 节点。
 */
export function Segmented(props: {
  options: readonly SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
}): JSX.Element {
  return (
    <div className="ui-segmented" role="group" aria-label={props.label ?? "筛选"}>
      {props.options.map((option: SegmentedOption): JSX.Element => (
        <button
          key={option.value}
          type="button"
          className="ui-segmented__item"
          aria-pressed={props.value === option.value}
          onClick={(): void => props.onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && <span className="ui-segmented__count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * 分页条。页码按钮通过 aria-current 标识当前页。
 *
 * @param props total 总数、page 当前页、pageSize 每页条数、onPage 翻页回调。
 * @returns React 节点。
 */
export function Pagination(props: { total: number; page: number; pageSize: number; onPage: (page: number) => void }): JSX.Element {
  const totalPages: number = Math.max(1, Math.ceil(props.total / props.pageSize));
  const from: number = props.total === 0 ? 0 : (props.page - 1) * props.pageSize + 1;
  const to: number = Math.min(props.total, props.page * props.pageSize);
  return (
    <nav className="ui-pagination" aria-label="分页">
      <span>共 {props.total} 条 · 显示 {from}–{to}</span>
      <span className="ui-pagination__spacer" />
      <button
        type="button"
        className="ui-btn"
        disabled={props.page <= 1}
        onClick={(): void => props.onPage(props.page - 1)}
      >
        上一页
      </button>
      <span aria-current="page" className="ui-table__num">第 {props.page} / {totalPages} 页</span>
      <button
        type="button"
        className="ui-btn"
        disabled={props.page >= totalPages}
        onClick={(): void => props.onPage(props.page + 1)}
      >
        下一页
      </button>
    </nav>
  );
}

/**
 * 带表单语义的字段容器。
 *
 * @param props label 标签、htmlFor 关联控件 id、hint 辅助说明、error 错误文案、children 控件。
 * @returns React 节点。
 */
export function Field(props: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="ui-field">
      <label htmlFor={props.htmlFor}>{props.label}</label>
      {props.children}
      {props.hint !== undefined && props.error === undefined && <span className="ui-field__hint">{props.hint}</span>}
      {props.error !== undefined && <span className="ui-field__error">{props.error}</span>}
    </div>
  );
}

/**
 * 把 ISO-8601 UTC 时间显示为北京时间（数据模型文档约定展示用 Asia/Shanghai）。
 *
 * @param iso 后端时间字符串；为 null 时返回占位符。
 * @returns 形如 2026-12-07 11:52 的字符串。
 */
export function formatDateTime(iso: string | null): string {
  if (iso === null || iso.length === 0) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const parts: Intl.DateTimeFormatPart[] = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part): boolean => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}
