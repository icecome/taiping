/**
 * 特殊页面管理模块。
 *
 * 本次改造要点（相对改造前）：
 * - 结构：`toolbar` 裸布局 + `<select>状态` → `page-head` + `Segmented`（4 项互斥状态正好适合分段）；
 * - 双区：保留「页面表格 + 当前导航只读列表」的原有结构，
 *   两个区各自用 `ui-card` + `ui-card__header` / `ui-card__body` 包裹，
 *   让「可写的页面」与「只读的导航快照」在视觉上分成两块，而不是靠 `<h3>` 连排；
 * - 表格：裸 `<table>` → `ui-table`，每个 `<td>` 带 `data-label`（内容包一层 `<div>`，
 *   避免 ≤720px 卡片化时与 `td::before` 的字段名挤在同一格）；
 * - 状态：`Loading` → `TableSkeleton`；`ErrorBox` → `ErrorAlert`；`Empty` → `EmptyState`；
 * - 危险操作：`window.confirm` → `ConfirmDialog`；
 * - 反馈：行内 `notice` → 全局 Toast；
 * - 数据：两个页面级 `useEffect` + `reloadToken` → 两个 `useAsyncData`（各自 AbortSignal 取消）。
 *
 * 业务语义保持不变：`list(status)` / `update(status|showInNav)` / `remove` / `nav`。
 */

import { useState } from "react";
import { errorText, pagesApi } from "../../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  StatusBadge,
  TableSkeleton,
  Segmented,
  formatDateTime,
} from "../../ui/components";
import { useAsyncData } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import type { NavItem, PageRecord, PageStatus } from "../../types";

/** 状态筛选项；`""` 表示全部（不传 status 参数）。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

/** 页面列表响应；后端固定返回 `{ items }`（无分页）。 */
interface PageListResult {
  items: PageRecord[];
}

/** 待确认的删除目标。 */
interface PendingDelete {
  id: string;
  title: string;
}

/**
 * 跳转到后台路由。
 *
 * @param hash 目标 hash。
 */
function go(hash: string): void {
  window.location.hash = hash;
}

/** 特殊页面列表组件。 */
export function PageList(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  // 页面列表：状态作为依赖，切换分段时重新请求。
  const pages = useAsyncData<PageListResult>(
    (): Promise<PageListResult> => pagesApi.list(status === "" ? undefined : (status as PageStatus)),
    [status],
  );

  // 导航是只读快照，与列表的状态筛选无关，因此依赖恒为空，只在 reload 时刷新。
  const nav = useAsyncData<{ items: NavItem[] }>(
    (): ReturnType<typeof pagesApi.nav> => pagesApi.nav(),
    [],
  );

  const items: PageRecord[] = pages.data?.items ?? [];
  const navItems: NavItem[] = nav.data?.items ?? [];

  /** 同步刷新两个区：页面变更会同时影响导航项，只刷列表会留下过期快照。 */
  const reloadAll = (): void => {
    pages.reload();
    nav.reload();
  };

  /**
   * 切换页面状态。
   *
   * @param page 页面。
   * @param next 目标状态。
   */
  const changeStatus = async (page: PageRecord, next: PageStatus): Promise<void> => {
    setBusyId(page.id);
    try {
      await pagesApi.update(page.id, { status: next });
      const verb: string = next === "published" ? "发布" : next === "archived" ? "归档" : "转草稿";
      toast("ok", `已${verb}：${page.title}`);
      reloadAll();
    } catch (e: unknown) {
      toast("danger", errorText(e, "操作失败"));
    } finally {
      setBusyId("");
    }
  };

  /**
   * 切换导航显示。
   *
   * @param page 页面。
   */
  const toggleNav = async (page: PageRecord): Promise<void> => {
    const nextVisible: boolean = page.show_in_nav !== 1;
    setBusyId(page.id);
    try {
      await pagesApi.update(page.id, { showInNav: nextVisible });
      toast("ok", nextVisible ? `已加入导航：${page.title}` : `已移出导航：${page.title}`);
      reloadAll();
    } catch (e: unknown) {
      toast("danger", errorText(e, "操作失败"));
    } finally {
      setBusyId("");
    }
  };

  /** 确认后执行删除。 */
  const confirmDelete = async (): Promise<void> => {
    if (pendingDelete === null) return;
    const target: PendingDelete = pendingDelete;
    setPendingDelete(null);
    setBusyId(target.id);
    try {
      await pagesApi.remove(target.id);
      toast("ok", `已删除《${target.title}》`);
      reloadAll();
    } catch (e: unknown) {
      toast("danger", errorText(e, "删除失败"));
    } finally {
      setBusyId("");
    }
  };

  /** 是否处于「筛选后为空」：只有状态筛选这一维。 */
  const filtered: boolean = status !== "";

  /**
   * 分段的计数。
   *
   * 后端 `pagesApi.list` 只按状态返回，不提供分组统计。这里**不伪造全量数字**：
   * 「全部」用当前请求的真实总数，其余各档只在当前请求即该档时显示其条数，
   * 否则不显示计数（`undefined` 会被 Segmented 跳过渲染）。
   *
   * @param value 分段取值。
   * @returns 该档条数；无法确知时返回 undefined。
   */
  const countOf = (value: string): number | undefined => {
    if (pages.data === null) return undefined;
    if (value === status) return items.length;
    return value === "" && status === "" ? items.length : undefined;
  };

  const initialLoading: boolean = pages.status === "loading" && pages.data === null;

  const newPageButton = (className: string, label: string): JSX.Element => (
    <button type="button" className={className} onClick={(): void => go("#/pages/new")}>
      {label}
    </button>
  );

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>特殊页面</h1>
          <p>
            关于、友链、隐私政策这类固定页 · 共 {items.length} 页
            {status === "" ? "" : `（当前筛选）`} · 前台路径 /p/&lt;slug&gt;
          </p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={reloadAll} disabled={pages.status === "loading"}>
            刷新
          </button>
          {newPageButton("ui-btn ui-btn--primary", "新建页面")}
        </div>
      </div>

      <ErrorAlert message={pages.error} />

      <div className="ui-card ui-card--flush">
        <div className="ui-card__header">
          <h2>页面</h2>
          <Segmented
            label="按状态筛选页面"
            value={status}
            options={STATUS_OPTIONS.map((option): { value: string; label: string; count?: number } => ({
              value: option.value,
              label: option.label,
              count: countOf(option.value),
            }))}
            onChange={(value: string): void => setStatus(value)}
          />
        </div>

        {initialLoading ? (
          <div style={{ padding: "var(--cf-card-padding)" }}>
            <TableSkeleton rows={5} columns={6} />
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: "var(--cf-card-padding)" }}>
            <EmptyState
              title={filtered ? "该状态下没有页面" : "还没有特殊页面"}
              description={
                filtered
                  ? "这个状态下一张页面都没有。切到「全部」可以看到所有页面。"
                  : "关于、友链、隐私政策这类固定页可以在这里创建；勾选「显示在站点导航」后会出现在下方导航区。"
              }
              filtered={filtered}
              action={
                filtered ? (
                  <button type="button" className="ui-btn" onClick={(): void => setStatus("")}>
                    查看全部
                  </button>
                ) : (
                  newPageButton("ui-btn ui-btn--primary", "新建页面")
                )
              }
            />
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead>
                <tr>
                  <th>标题</th>
                  <th>路径</th>
                  <th>状态</th>
                  <th>导航</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((page: PageRecord): JSX.Element => (
                  <tr key={page.id}>
                    <td data-label="标题">
                      <div>
                        <span className="ui-table__primary" title={page.title}>{page.title}</span>
                        {page.summary.length > 0 && (
                          <span className="ui-table__sub" title={page.summary}>
                            {page.summary.slice(0, 40)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="路径">
                      <div><code className="mono">{`/p/${page.slug}`}</code></div>
                    </td>
                    <td data-label="状态">
                      <div><StatusBadge status={page.status} /></div>
                    </td>
                    <td data-label="导航">
                      <div>{page.show_in_nav === 1 ? "显示" : "隐藏"}</div>
                    </td>
                    <td data-label="更新时间" className="ui-table__num">
                      <div>{formatDateTime(page.updated_at)}</div>
                    </td>
                    <td data-label="操作">
                      <div className="ui-table__actions">
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          onClick={(): void => go(`#/pages/edit?id=${encodeURIComponent(page.id)}`)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === page.id}
                          onClick={(): void => {
                            void changeStatus(page, page.status === "published" ? "draft" : "published");
                          }}
                        >
                          {page.status === "published" ? "转草稿" : "发布"}
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === page.id}
                          onClick={(): void => { void toggleNav(page); }}
                        >
                          {page.show_in_nav === 1 ? "移出导航" : "加入导航"}
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === page.id || page.status === "archived"}
                          onClick={(): void => {
                            void changeStatus(page, "archived");
                          }}
                        >
                          归档
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === page.id}
                          onClick={(): void => setPendingDelete({ id: page.id, title: page.title })}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="ui-card ui-card--flush">
        <div className="ui-card__header">
          <h2>当前导航</h2>
          <span className="ui-table__num">
            {navItems.length} 项 · 顺序由页面的导航排序决定
          </span>
        </div>
        {nav.status === "loading" && nav.data === null ? (
          <div className="ui-card__body">
            <div className="ui-skeleton ui-skeleton--line" style={{ width: "60%" }} />
          </div>
        ) : navItems.length === 0 ? (
          <div className="ui-card__body">
            {nav.error.length > 0 ? (
              <ErrorAlert message={nav.error} />
            ) : (
              <EmptyState
                title="导航为空"
                description="在上方页面表格里把页面「加入导航」，它会按导航排序出现在这里。"
              />
            )}
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--compact">
              <thead>
                <tr>
                  <th>顺序</th>
                  <th>名称</th>
                  <th>目标</th>
                  <th>类型</th>
                  <th>可见</th>
                </tr>
              </thead>
              <tbody>
                {navItems.map((item: NavItem): JSX.Element => (
                  <tr key={item.id}>
                    <td data-label="顺序" className="ui-table__num">
                      <div>{item.sort_order}</div>
                    </td>
                    <td data-label="名称">
                      <div><span className="ui-table__primary">{item.label}</span></div>
                    </td>
                    <td data-label="目标">
                      <div><code className="mono">{item.target}</code></div>
                    </td>
                    <td data-label="类型">
                      <div>{item.kind === "page" ? "页面" : "外链"}{item.is_external === 1 ? "（外部）" : ""}</div>
                    </td>
                    <td data-label="可见">
                      <div>{item.visible === 1 ? "显示" : "隐藏"}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除页面"
        description={
          pendingDelete === null
            ? ""
            : `将永久删除页面《${pendingDelete.title}》及其正文，若它在导航中也会一并移除。此操作不可恢复。`
        }
        confirmLabel="删除"
        danger
        busy={busyId === pendingDelete?.id}
        onCancel={(): void => setPendingDelete(null)}
        onConfirm={(): void => { void confirmDelete(); }}
      />
    </section>
  );
}
