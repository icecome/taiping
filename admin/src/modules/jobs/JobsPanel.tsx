/**
 * 发布任务面板。
 *
 * 本次改造要点（相对改造前）：
 * - 结构：`toolbar` 裸布局 → `page-head` + `ui-filterbar` + `Segmented`，与设计规范 §3 一致；
 *   任务状态 5 项（含「全部」）超过 4 项，按规范降级为 `ui-select`；
 * - 表格：裸 `<table>` → `ui-table`，每个 `<td>` 带 `data-label` 以支持卡片化；
 * - 状态：`Loading` 文字 → `TableSkeleton`；`ErrorBox` → `ErrorAlert`；
 *   空态区分「首次为空」与「筛选无结果」；原有的队列说明改用 `Banner`；
 * - 数据：手写 loading/error/reload 三件套 → `useAsyncData`，请求带 `AbortSignal`；
 * - 反馈：行内 `notice`/`message` → 全局 Toast。
 *
 * 分页说明：`GET /api/admin/jobs` 没有分页，只支持 `limit` 截断。因此这里用
 * `DEFAULT_JOB_LIMIT` 显式传入上限，并在页面上写明「仅显示最近 N 条」，
 * 不伪造分页控件与总数。
 *
 * 业务语义完全保留：状态筛选、失败重投（已完成任务不可重投）。
 */

import { useState } from "react";
import { DEFAULT_JOB_LIMIT, jobsApi } from "../../api";
import {
  Banner,
  EmptyState,
  ErrorAlert,
  Field,
  JobStatusBadge,
  Segmented,
  TableSkeleton,
  formatDateTime,
} from "../../ui/components";
import { useAsyncData } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import type { PublishJob } from "../../types";

/** 状态筛选项；`""` 表示全部。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "pending", label: "排队中" },
  { value: "processing", label: "处理中" },
  { value: "completed", label: "已完成" },
  { value: "failed", label: "失败" },
];

/**
 * 是否用分段控件承载状态筛选。
 *
 * 设计规范：互斥选项 ≤4 用 `Segmented`，>4 用 `ui-select`。
 * 任务含「全部」共 5 项，因此走下拉；常量保留在此，便于日后增删状态时自动切换。
 */
const STATUS_USE_SEGMENTED: boolean = STATUS_OPTIONS.length <= 4;

/** 任务类型中文标签；未知类型回退为原始值。 */
const JOB_KIND_LABEL: Readonly<Record<string, string>> = {
  render_cache: "渲染缓存",
  export_markdown: "导出 Markdown",
  refresh_feeds: "刷新 RSS/sitemap",
  mirror_media: "媒体镜像",
};

/** 发布任务面板组件。 */
export function JobsPanel(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");

  const jobs = useAsyncData<{ items: PublishJob[] }>(
    (signal: AbortSignal): ReturnType<typeof jobsApi.list> =>
      jobsApi.list(status === "" ? undefined : status, DEFAULT_JOB_LIMIT, signal),
    [status],
  );

  const items: PublishJob[] = jobs.data?.items ?? [];

  /**
   * 重投一条任务。
   *
   * @param job 任务。
   */
  const retry = async (job: PublishJob): Promise<void> => {
    setBusyId(job.id);
    try {
      await jobsApi.retry(job.id);
      toast("ok", `已重投：${JOB_KIND_LABEL[job.kind] ?? job.kind}`);
      jobs.reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "重投失败");
    } finally {
      setBusyId("");
    }
  };

  /** 是否处于筛选态，用于区分两种空态文案。 */
  const filtered: boolean = status !== "";

  /** 清空状态筛选。 */
  const clearFilter = (): void => setStatus("");

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>发布流程</h1>
          <p>
            由 Queue 消费：渲染缓存、导出 Markdown、刷新 RSS 与 sitemap · 仅显示最近 {DEFAULT_JOB_LIMIT} 条
          </p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={jobs.reload}>刷新</button>
        </div>
      </div>

      <Banner tone="info">
        本地 dev 模式下队列不会自动消费，任务停留在「排队中」属正常现象；线上由 Cloudflare Queues 处理。
      </Banner>

      <div className="ui-filterbar">
        {STATUS_USE_SEGMENTED ? null : (
          <Field label="状态" htmlFor="job-status">
            <select
              id="job-status"
              className="ui-select"
              value={status}
              onChange={(e): void => setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((option): JSX.Element => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="ui-filterbar__actions">
          <button type="button" className="ui-btn" onClick={clearFilter}>清空</button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={jobs.reload}>筛选</button>
        </div>
      </div>

      {STATUS_USE_SEGMENTED ? (
        <div className="section__head">
          <Segmented
            value={status}
            options={STATUS_OPTIONS}
            onChange={(value: string): void => setStatus(value)}
          />
        </div>
      ) : null}

      <ErrorAlert message={jobs.error} />

      {jobs.status === "loading" && items.length === 0 ? (
        <TableSkeleton rows={6} columns={6} />
      ) : items.length === 0 ? (
        <EmptyState
          title={filtered ? "没有符合条件的发布任务" : "还没有发布任务"}
          description={
            filtered
              ? "试试切换状态，或清空筛选查看全部任务。"
              : `发布文章后任务会出现在这里，最多显示最近 ${DEFAULT_JOB_LIMIT} 条。`
          }
          filtered={filtered}
          action={
            filtered ? (
              <button type="button" className="ui-btn" onClick={clearFilter}>清空筛选</button>
            ) : undefined
          }
        />
      ) : (
        <div className="ui-table-wrap">
          <table className="ui-table ui-table--stack">
            <thead>
              <tr>
                <th>文章</th>
                <th>任务</th>
                <th>状态</th>
                <th>重试次数</th>
                <th>创建时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((job: PublishJob): JSX.Element => (
                <tr key={job.id}>
                  <td data-label="文章">
                    <span className="ui-table__primary" title={job.post_id}>
                      {job.title ?? job.post_id}
                    </span>
                    <span className="ui-table__sub">{job.id.slice(0, 12)}…</span>
                  </td>
                  <td data-label="任务">{JOB_KIND_LABEL[job.kind] ?? job.kind}</td>
                  <td data-label="状态"><JobStatusBadge status={job.status} /></td>
                  <td data-label="重试次数" className="ui-table__num">{job.attempts}</td>
                  <td data-label="创建时间" className="ui-table__num">{formatDateTime(job.created_at)}</td>
                  <td data-label="操作">
                    <div className="ui-table__actions">
                      <button
                        type="button"
                        className="ui-btn ui-btn--plain"
                        disabled={busyId === job.id || job.status === "completed"}
                        onClick={(): void => { void retry(job); }}
                      >
                        重投
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
