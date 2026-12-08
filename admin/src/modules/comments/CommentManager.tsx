/**
 * 留言管理模块。
 *
 * 本次改造要点（相对改造前）：
 * - 结构：`toolbar` 裸布局 → `page-head` + `ui-filterbar` + `Segmented`，与设计规范 §3 一致；
 *   状态 5 项（含「全部」）超过 4 项，按规范降级为 `ui-select`；
 * - 表格：裸 `<table>` → `ui-table`，每个 `<td>` 带 `data-label` 以支持卡片化；
 * - 状态：`Loading` 文字 → `TableSkeleton`；`ErrorBox` → `ErrorAlert`；
 *   空态区分「首次为空」与「筛选无结果」；
 * - 危险操作：删除改走 `ConfirmDialog`（原生 `<dialog>`，可 Esc、焦点受限）；
 * - 分页：手写上下页 → `Pagination`（显示区间与总页）；
 * - 数据：手写 loading/error/reload 三件套 → `usePagedList`，请求带 `AbortSignal`；
 * - 反馈：行内 `notice`/`message` → 全局 Toast，成功与失败同一入口。
 *
 * 业务语义完全保留：按文章筛选、审核动作 approve/hide/delete、行内管理员回复。
 * 接口路径与参数保持不变（`status / page / pageSize / postId / q`）。
 */

import { useState } from "react";
import { DEFAULT_PAGE_SIZE, commentsApi } from "../../api";
import {
  CommentStatusBadge,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Field,
  Pagination,
  Segmented,
  TableSkeleton,
  formatDateTime,
} from "../../ui/components";
import { usePagedList } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import type { Comment, CommentStatus } from "../../types";

/** 状态筛选项；`""` 表示全部。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "pending", label: "待审核" },
  { value: "approved", label: "已通过" },
  { value: "spam", label: "已隐藏" },
  { value: "deleted", label: "已删除" },
];

/**
 * 是否用分段控件承载状态筛选。
 *
 * 设计规范：互斥选项 ≤4 用 `Segmented`，>4 用 `ui-select`。
 * 留言含「全部」共 5 项，因此走下拉；常量保留在此，便于日后增删状态时自动切换。
 */
const STATUS_USE_SEGMENTED: boolean = STATUS_OPTIONS.length <= 4;

/** 主内容预览截断长度，避免超长留言把表格撑开。 */
const PREVIEW_LIMIT: number = 120;

/** 待确认删除的留言。 */
interface PendingDelete {
  id: string;
  author: string;
}

/** 留言管理组件。 */
export function CommentManager(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [postFilter, setPostFilter] = useState<string>("");
  const [keyword, setKeyword] = useState<string>("");
  const [appliedKeyword, setAppliedKeyword] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");
  const [replyTo, setReplyTo] = useState<string>("");
  const [replyText, setReplyText] = useState<string>("");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const list = usePagedList<Comment>(
    ({ page, pageSize, signal }): ReturnType<typeof commentsApi.list> =>
      commentsApi.list(
        status === "" ? undefined : (status as CommentStatus),
        { page, pageSize, postId: postFilter, keyword: appliedKeyword },
        signal,
      ),
    DEFAULT_PAGE_SIZE,
    [status, postFilter, appliedKeyword],
  );

  /** 应用关键词筛选并回到第 1 页。 */
  const applyFilters = (): void => {
    setAppliedKeyword(keyword);
    list.resetPage();
  };

  /** 清空全部筛选条件。 */
  const clearFilters = (): void => {
    setKeyword("");
    setAppliedKeyword("");
    setPostFilter("");
    setStatus("");
    list.resetPage();
  };

  /**
   * 执行审核动作并刷新列表。
   *
   * 删除前弹确认框，其余动作直接执行（可逆，不需要二次确认）。
   *
   * @param action 动作：approve / hide / delete。
   * @param id 留言 ID。
   */
  const act = async (action: "approve" | "hide" | "delete", id: string): Promise<void> => {
    setBusyId(id);
    try {
      await commentsApi.act(action, id);
      const verb: string = action === "approve" ? "已通过" : action === "hide" ? "已隐藏" : "已删除";
      toast("ok", verb);
      list.reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusyId("");
    }
  };

  /**
   * 提交管理员回复。
   *
   * @param id 目标留言 ID。
   */
  const submitReply = async (id: string): Promise<void> => {
    const content: string = replyText.trim();
    if (content.length === 0) {
      toast("info", "回复内容不能为空");
      return;
    }
    setBusyId(id);
    try {
      await commentsApi.reply(id, content);
      toast("ok", "已回复并自动通过");
      setReplyTo("");
      setReplyText("");
      list.reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "回复失败");
    } finally {
      setBusyId("");
    }
  };

  /** 确认后执行删除。 */
  const confirmDelete = async (): Promise<void> => {
    if (pendingDelete === null) return;
    const target: PendingDelete = pendingDelete;
    setPendingDelete(null);
    await act("delete", target.id);
  };

  /** 是否存在任何筛选条件，用于区分两种空态文案。 */
  const filtered: boolean = appliedKeyword.length > 0 || postFilter.length > 0 || status !== "";

  /**
   * 分段控件的计数：后端未提供分组统计，这里只显示当前页分布，避免伪造全量数字。
   *
   * @param value 状态值。
   * @returns 计数。
   */
  const countOf = (value: string): number =>
    value === "" ? list.total : list.items.filter((comment: Comment): boolean => comment.status === value).length;

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>留言</h1>
          <p>共 {list.total} 条 · 回复会自动通过审核，删除不可恢复</p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={list.reload}>刷新</button>
        </div>
      </div>

      <div className="ui-filterbar">
        <div className="ui-search">
          <input
            className="ui-input"
            type="search"
            value={keyword}
            placeholder="搜索作者或内容"
            aria-label="关键词"
            onChange={(e): void => setKeyword(e.target.value)}
            onKeyDown={(e): void => { if (e.key === "Enter") applyFilters(); }}
          />
        </div>
        <Field label="文章 ID" htmlFor="comment-post">
          <input
            id="comment-post"
            className="ui-input"
            value={postFilter}
            placeholder="精确匹配 post_id"
            onChange={(e): void => {
              setPostFilter(e.target.value);
              list.resetPage();
            }}
            onKeyDown={(e): void => { if (e.key === "Enter") applyFilters(); }}
          />
        </Field>
        {STATUS_USE_SEGMENTED ? null : (
          <Field label="状态" htmlFor="comment-status">
            <select
              id="comment-status"
              className="ui-select"
              value={status}
              onChange={(e): void => {
                setStatus(e.target.value);
                list.resetPage();
              }}
            >
              {STATUS_OPTIONS.map((option): JSX.Element => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="ui-filterbar__actions">
          <button type="button" className="ui-btn" onClick={clearFilters}>清空</button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={applyFilters}>筛选</button>
        </div>
      </div>

      <div className="section__head">
        {STATUS_USE_SEGMENTED ? (
          <Segmented
            value={status}
            options={STATUS_OPTIONS.map((option): { value: string; label: string; count: number } => ({
              value: option.value,
              label: option.label,
              count: countOf(option.value),
            }))}
            onChange={(value: string): void => { setStatus(value); list.resetPage(); }}
          />
        ) : (
          <span className="ui-field__hint">
            当前状态：{STATUS_OPTIONS.find((option): boolean => option.value === status)?.label ?? "全部"}
          </span>
        )}
        <span className="ui-pagination__spacer" />
        {postFilter.length > 0 && (
          <button
            type="button"
            className="ui-btn ui-btn--plain"
            onClick={(): void => { setPostFilter(""); list.resetPage(); }}
          >
            取消文章筛选
          </button>
        )}
      </div>

      <ErrorAlert message={list.error} />

      {list.status === "loading" && list.items.length === 0 ? (
        <TableSkeleton rows={6} columns={6} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title={filtered ? "没有符合条件的留言" : "还没有留言"}
          description={
            filtered
              ? "试试放宽关键词、文章 ID 或状态条件。"
              : "访客在允许评论的文章页提交留言后，会以「待审核」出现在这里。"
          }
          filtered={filtered}
          action={
            filtered ? (
              <button type="button" className="ui-btn" onClick={clearFilters}>清空筛选</button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead>
                <tr>
                  <th>作者</th>
                  <th>文章</th>
                  <th>内容</th>
                  <th>状态</th>
                  <th>时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((comment: Comment): JSX.Element => (
                  <tr key={comment.id}>
                    <td data-label="作者">
                      <span className="ui-table__primary">{comment.author_name}</span>
                      {comment.parent_id !== null && <span className="ui-table__sub">楼中楼回复</span>}
                    </td>
                    <td data-label="文章">
                      <button
                        type="button"
                        className="ui-btn ui-btn--plain"
                        title={comment.post_id}
                        onClick={(): void => { setPostFilter(comment.post_id); list.resetPage(); }}
                      >
                        {comment.post_id.slice(0, 12)}…
                      </button>
                    </td>
                    <td data-label="内容">
                      <span className="ui-table__sub">
                        {comment.content.length > PREVIEW_LIMIT
                          ? `${comment.content.slice(0, PREVIEW_LIMIT)}…`
                          : comment.content}
                      </span>
                    </td>
                    <td data-label="状态"><CommentStatusBadge status={comment.status} /></td>
                    <td data-label="时间" className="ui-table__num">{formatDateTime(comment.created_at)}</td>
                    <td data-label="操作">
                      <div className="ui-table__actions">
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === comment.id}
                          onClick={(): void => { void act("approve", comment.id); }}
                        >
                          通过
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === comment.id}
                          onClick={(): void => { void act("hide", comment.id); }}
                        >
                          隐藏
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === comment.id}
                          onClick={(): void => setPendingDelete({ id: comment.id, author: comment.author_name })}
                        >
                          删除
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          aria-expanded={replyTo === comment.id}
                          onClick={(): void => {
                            setReplyTo(replyTo === comment.id ? "" : comment.id);
                            setReplyText("");
                          }}
                        >
                          回复
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.setPage} />
          {replyTo.length > 0 && (
            <div className="ui-filterbar">
              <Field label="回复内容" htmlFor="comment-reply">
                <textarea
                  id="comment-reply"
                  className="ui-textarea"
                  rows={3}
                  value={replyText}
                  placeholder="回复后该留言会自动通过审核"
                  onChange={(e): void => setReplyText(e.target.value)}
                />
              </Field>
              <div className="ui-filterbar__actions">
                <button
                  type="button"
                  className="ui-btn"
                  onClick={(): void => { setReplyTo(""); setReplyText(""); }}
                >
                  收起
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--primary"
                  disabled={busyId === replyTo}
                  onClick={(): void => { void submitReply(replyTo); }}
                >
                  提交回复
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除留言"
        description={
          pendingDelete === null
            ? ""
            : `将永久删除 ${pendingDelete.author} 的这条留言，此操作不可恢复。`
        }
        confirmLabel="删除"
        danger
        onCancel={(): void => setPendingDelete(null)}
        onConfirm={(): void => { void confirmDelete(); }}
      />
    </section>
  );
}
