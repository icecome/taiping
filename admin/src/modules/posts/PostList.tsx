/**
 * 文章列表模块。
 *
 * 本次改造要点（相对改造前）：
 * - 结构：`toolbar` 裸布局 → `ui-filterbar` + `ui-segmented` + `ui-search`，与设计规范 §3 一致；
 * - 表格：裸 `<table>` → `ui-table`，每个 `<td>` 带 `data-label` 以支持 ≤720px 卡片化；
 * - 状态：`Loading` 文字 → `TableSkeleton`；空态区分「首次为空」与「筛选无结果」；
 * - 危险操作：`window.confirm` → `ConfirmDialog`（原生 `<dialog>`，可 Esc、焦点陷阱）；
 * - 分页：手写上下页 → `Pagination`（显示区间与总页）；
 * - 数据：手写 loading/error/reload → `usePagedList`；
 * - 反馈：行内 `notice` → 全局 Toast。
 *
 * 接口调用与筛选语义保持不变：`status / page / pageSize / q / tag / sort` 五个参数
 * 与后端 `handlePosts` 的读取完全对应。
 */

import { useState } from "react";
import { DEFAULT_PAGE_SIZE, editorApi, postsApi } from "../../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Field,
  Pagination,
  Segmented,
  StatusBadge,
  TableSkeleton,
} from "../../ui/components";
import type { SegmentedOption } from "../../ui/components";
import { usePagedList } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import { formatDateTime } from "../../ui/components";
import type { Post, PostStatus } from "../../types";

/** 状态筛选项；`""` 表示全部。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

/** 待确认的删除目标。 */
interface PendingDelete {
  id: string;
  title: string;
}

/** 文章列表组件。 */
export function PostList(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [keyword, setKeyword] = useState<string>("");
  const [tag, setTag] = useState<string>("");
  const [appliedKeyword, setAppliedKeyword] = useState<string>("");
  const [appliedTag, setAppliedTag] = useState<string>("");
  const [sort, setSort] = useState<"published" | "updated">("published");
  const [busyId, setBusyId] = useState<string>("");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const list = usePagedList<Post>(
    ({ page, pageSize, signal }): ReturnType<typeof postsApi.list> =>
      postsApi.list(
        status === "" ? undefined : (status as PostStatus),
        { page, pageSize, keyword: appliedKeyword, tag: appliedTag, sort },
        signal,
      ),
    DEFAULT_PAGE_SIZE,
    [status, appliedKeyword, appliedTag, sort],
  );

  /** 筛选条件变化后回到第 1 页重新请求。 */
  const applyFilters = (): void => {
    setAppliedKeyword(keyword);
    setAppliedTag(tag);
    list.resetPage();
  };

  /** 清空全部筛选条件。 */
  const clearFilters = (): void => {
    setKeyword("");
    setTag("");
    setAppliedKeyword("");
    setAppliedTag("");
    setStatus("");
    list.resetPage();
  };

  /**
   * 变更文章状态。
   *
   * @param id 文章 ID。
   * @param action 发布 / 下架 / 归档。
   */
  const changeStatus = async (id: string, action: "publish" | "unpublish" | "archive"): Promise<void> => {
    setBusyId(id);
    try {
      await editorApi.publish(id, action);
      // 后端 publish 是异步入队，措辞必须是「已入队」而不是「已生效」。
      const verb: string = action === "publish" ? "发布任务已入队" : action === "archive" ? "已归档" : "已下架";
      toast("ok", verb);
      list.reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusyId("");
    }
  };

  /**
   * 打开签名预览（新窗口，避免内嵌破坏 CSP 与样式）。
   *
   * @param id 文章 ID。
   * @param slug 文章 slug。
   */
  const preview = async (id: string, slug: string): Promise<void> => {
    try {
      const data = await editorApi.preview(id, slug);
      window.open(data.url, "_blank", "noopener");
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "预览失败");
    }
  };

  /** 确认后执行删除。 */
  const confirmDelete = async (): Promise<void> => {
    if (pendingDelete === null) return;
    const target: PendingDelete = pendingDelete;
    setPendingDelete(null);
    setBusyId(target.id);
    try {
      await postsApi.remove(target.id);
      toast("ok", `已删除《${target.title}》`);
      list.reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "删除失败");
    } finally {
      setBusyId("");
    }
  };

  /** 是否存在任何筛选条件，用于区分两种空态文案。 */
  const filtered: boolean = appliedKeyword.length > 0 || appliedTag.length > 0 || status !== "";

  /**
   * 状态分段的计数。
   *
   * 后端 `/api/admin/posts` 只返回「当前筛选下的 total」，没有按状态分组的统计接口。
   * 因此只有「当前请求正好就是这一档」时 total 才是该档的真实条数；
   * 其他档位若显示当前页内的统计，会和「全部」的全量 total 口径不一致，产生误导。
   * 这里对非当前档返回 undefined，Segmented 会跳过渲染数字（不伪造）。
   */
  const countOf = (value: string): number | undefined => (value === status ? list.total : undefined);

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>文章</h1>
          <p>共 {list.total} 篇 · Markdown 存入 D1，发布经队列异步处理</p>
        </div>
        <div className="page-head__actions">
          <button
            type="button"
            className="ui-btn ui-btn--primary"
            onClick={(): void => { window.location.hash = "#/editor"; }}
          >
            新建文章
          </button>
        </div>
      </div>

      <div className="ui-filterbar">
        <div className="ui-search">
          <div className="ui-search__box">
          {/* 放大镜用纯 CSS 绘制，避免为单个图标引入字体或额外内联 SVG */}
          <span className="ui-search__icon" aria-hidden="true" />
          <input
            className="ui-input"
            type="search"
            value={keyword}
            placeholder="搜索标题、摘要或 slug"
            aria-label="关键词"
            onChange={(e): void => setKeyword(e.target.value)}
            onKeyDown={(e): void => { if (e.key === "Enter") applyFilters(); }}
          />
          </div>
        </div>
        <Field label="标签" htmlFor="post-tag">
          <input
            id="post-tag"
            className="ui-input"
            value={tag}
            placeholder="精确匹配 frontmatter tags"
            onChange={(e): void => setTag(e.target.value)}
            onKeyDown={(e): void => { if (e.key === "Enter") applyFilters(); }}
          />
        </Field>
        <Field label="排序" htmlFor="post-sort">
          <select
            id="post-sort"
            className="ui-select"
            value={sort}
            onChange={(e): void => {
              setSort(e.target.value === "updated" ? "updated" : "published");
              list.resetPage();
            }}
          >
            <option value="published">按发布时间</option>
            <option value="updated">按更新时间</option>
          </select>
        </Field>
        <div className="ui-filterbar__actions">
          <button type="button" className="ui-btn" onClick={clearFilters}>清空</button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={applyFilters}>筛选</button>
        </div>
      </div>

      <div className="section__head">
        <Segmented
          value={status}
          options={STATUS_OPTIONS.map((option): SegmentedOption => ({
            value: option.value,
            label: option.label,
            count: countOf(option.value),
          }))}
          onChange={(value: string): void => { setStatus(value); list.resetPage(); }}
        />
        <button type="button" className="ui-btn ui-btn--plain" onClick={list.reload} aria-label="刷新列表">
          刷新
        </button>
      </div>

      <ErrorAlert message={list.error} />

      {list.status === "loading" && list.items.length === 0 ? (
        <TableSkeleton rows={6} columns={5} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title={filtered ? "没有符合条件的文章" : "还没有文章"}
          description={
            filtered
              ? "试试放宽关键词、标签或状态条件。"
              : "文章以 Markdown 存入 D1 的 post_content 表，新建后会出现在这里。"
          }
          filtered={filtered}
          action={
            filtered ? (
              <button type="button" className="ui-btn" onClick={clearFilters}>清空筛选</button>
            ) : (
              <button
                type="button"
                className="ui-btn ui-btn--primary"
                onClick={(): void => { window.location.hash = "#/editor"; }}
              >
                新建文章
              </button>
            )
          }
        />
      ) : (
        <>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead>
                <tr>
                  <th>标题</th>
                  <th>状态</th>
                  <th>摘要</th>
                  <th>发布时间</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((post: Post): JSX.Element => (
                  <tr key={post.id}>
                    <td data-label="标题">
                      <span className="ui-table__primary" title={post.title}>{post.title}</span>
                      <span className="ui-table__sub" title={post.slug}>{post.slug}</span>
                    </td>
                    <td data-label="状态"><StatusBadge status={post.status} /></td>
                    {/* 后端 Post 行不含 tags（标签只存在 post_content.frontmatter_json，
                        列表接口不返回），所以这一列显示真实存在的 summary，不能标成「标签」。 */}
                    <td data-label="摘要">
                      <span className="ui-table__sub" title={post.summary}>
                        {post.summary.length > 0 ? post.summary : "—"}
                      </span>
                    </td>
                    <td data-label="发布时间" className="ui-table__num">{formatDateTime(post.published_at)}</td>
                    <td data-label="更新时间" className="ui-table__num">{formatDateTime(post.updated_at)}</td>
                    <td data-label="操作">
                      <div className="ui-table__actions">
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          onClick={(): void => {
                            window.location.hash = `#/editor?id=${encodeURIComponent(post.id)}`;
                          }}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          onClick={(): void => { void preview(post.id, post.slug); }}
                        >
                          预览
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === post.id}
                          onClick={(): void => {
                            void changeStatus(post.id, post.status === "published" ? "unpublish" : "publish");
                          }}
                        >
                          {post.status === "published" ? "下架" : "发布"}
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === post.id || post.status === "archived"}
                          onClick={(): void => { void changeStatus(post.id, "archive"); }}
                        >
                          归档
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === post.id}
                          onClick={(): void => setPendingDelete({ id: post.id, title: post.title })}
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
          <Pagination total={list.total} page={list.page} pageSize={list.pageSize} onPage={list.setPage} />
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除文章"
        description={
          pendingDelete === null
            ? ""
            : `将永久删除《${pendingDelete.title}》及其正文、版本与关联留言，此操作不可恢复。`
        }
        confirmLabel="删除"
        danger
        onCancel={(): void => setPendingDelete(null)}
        onConfirm={(): void => { void confirmDelete(); }}
      />
    </section>
  );
}
