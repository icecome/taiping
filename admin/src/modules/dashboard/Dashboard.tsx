/**
 * 仪表盘：站点运行概览。
 *
 * 改造要点：
 * - 6 处裸 `<table>` → `ui-table`（带 `data-label`）并用 `ui-card` 包裹；
 * - `Loading` 文字 → 指标卡骨架 + 表格骨架；
 * - 指标卡用 `ui-stat` 系列，**不显示涨跌箭头**：`DashboardData` 没有 delta 字段，不发明数据；
 * - 数据获取改 `useAsyncData`，支持重试与卸载取消。
 *
 * 已知缺口（有意保留，不补）：`DashboardData` 不含逐日访问数据 `days[]`，
 * 因此本页不画任何趋势图。要加趋势需后端在 `/api/admin/dashboard` 补字段，
 * 而不是前端串 `/analytics` 拼首屏（那会引入第二个首屏请求与 race）。
 */

import { dashboardApi } from "../../api";
import {
  Banner,
  CommentStatusBadge,
  EmptyState,
  ErrorAlert,
  HealthBadge,
  StatusBadge,
  TableSkeleton,
  formatDateTime,
} from "../../ui/components";
import { IconExternal } from "../../ui/icons";
import { useAsyncData } from "../../ui/hooks";
import type { DashboardData } from "../../types";

/** 任务状态中文标签。 */
const JOB_STATUS_LABEL: Readonly<Record<string, string>> = {
  pending: "排队中",
  processing: "处理中",
  completed: "已完成",
  failed: "失败",
};

/**
 * 跳转到后台路由。
 *
 * @param hash 目标 hash。
 */
function go(hash: string): void {
  window.location.hash = hash;
}

/** 指标卡定义。 */
interface StatDef {
  key: string;
  label: string;
  hint: string;
  hash: string;
  value: (data: DashboardData) => number;
}

/** 六张指标卡；顺序与设计规范 §2.1 一致。 */
const STATS: ReadonlyArray<StatDef> = [
  { key: "published", label: "已发布文章", hint: "前台可见", hash: "#/posts", value: (d): number => d.posts.published },
  { key: "draft", label: "草稿", hint: "尚未发布", hash: "#/posts", value: (d): number => d.posts.draft },
  { key: "comments", label: "待审核留言", hint: "需处理", hash: "#/comments", value: (d): number => d.comments.pending },
  { key: "media", label: "媒体文件", hint: "已入库", hash: "#/media", value: (d): number => d.media.total },
  { key: "pages", label: "已发布页面", hint: "含导航项", hash: "#/pages", value: (d): number => d.pages.published },
  {
    key: "jobs",
    label: "发布任务",
    hint: "全部状态",
    hash: "#/jobs",
    value: (d): number => d.jobs.reduce((sum: number, job): number => sum + job.total, 0),
  },
];

/** 仪表盘组件。 */
export function Dashboard(): JSX.Element {
  const { data, status, error, reload } = useAsyncData<DashboardData>(
    (signal: AbortSignal): ReturnType<typeof dashboardApi.summary> => dashboardApi.summary(signal),
    [],
  );

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>仪表盘</h1>
          <p>站点运行概览：文章、留言、媒体、页面、发布任务与备份</p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={reload}>刷新</button>
          <button type="button" className="ui-btn" onClick={(): void => go("#/pages")}>新建页面</button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={(): void => go("#/editor")}>
            新建文章
          </button>
        </div>
      </div>

      <ErrorAlert message={error} />

      {status === "loading" && data === null ? (
        <>
          <div className="ui-stat-grid">
            {STATS.map((stat: StatDef): JSX.Element => (
              <div key={stat.key} className="ui-stat">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "40%" }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "70%", height: 24 }} />
              </div>
            ))}
          </div>
          <TableSkeleton rows={4} columns={4} />
        </>
      ) : data === null ? (
        <EmptyState
          title="暂时无法加载概览"
          description="接口没有返回数据。可以稍后重试，或先进入具体页面继续工作。"
          action={<button type="button" className="ui-btn ui-btn--primary" onClick={reload}>重试</button>}
        />
      ) : (
        <>
          <div className="ui-stat-grid">
            {STATS.map((stat: StatDef): JSX.Element => (
              <button
                key={stat.key}
                type="button"
                className="ui-stat"
                onClick={(): void => go(stat.hash)}
              >
                <span className="ui-stat__label">{stat.label}</span>
                <span className="ui-stat__value">{stat.value(data)}</span>
                <span className="ui-stat__hint">{stat.hint}</span>
              </button>
            ))}
          </div>

          {/* 快捷入口卡片：原顶栏的「打开前端」图标按钮移到这里。
              做成卡片而不是第 7 张指标卡，因为指标卡语义是「数字统计」，
              混入导航动作会破坏该区块的一致性。 */}
          <div className="ui-quick-actions">
            <a
              className="ui-quick-card"
              href="/"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="ui-quick-card__icon" aria-hidden="true"><IconExternal size={20} /></span>
              <span className="ui-quick-card__body">
                <span className="ui-quick-card__title">打开前台站点</span>
                <span className="ui-quick-card__hint">在新窗口查看博客首页，管理端与前台互不干扰</span>
              </span>
            </a>
          </div>

          <div className="section__head"><h2>存储后端健康</h2></div>
          {data.providers.length === 0 ? (
            <EmptyState
              title="暂无 provider 健康记录"
              description="执行一次上传，或等待 Cron 完成健康检查后这里会出现记录。"
            />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--stack">
                <thead><tr><th>Provider</th><th>状态</th></tr></thead>
                <tbody>
                  {data.providers.map((provider): JSX.Element => (
                    <tr key={provider.provider}>
                      <td data-label="Provider">{provider.provider}</td>
                      <td data-label="状态">
                        {/* HealthBadge 只接受 healthy / unhealthy / unknown；
                            后端 providers[].healthy 是布尔，需要显式映射，
                            直接传 "error" 会落到未命中分支显示英文原文。 */}
                        <HealthBadge health={provider.healthy ? "healthy" : "unhealthy"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="section__head"><h2>发布任务分布</h2></div>
          {data.jobs.length === 0 ? (
            <EmptyState title="暂无发布任务" description="发布文章后会在这里出现队列任务。" />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--stack">
                <thead><tr><th>状态</th><th>数量</th></tr></thead>
                <tbody>
                  {data.jobs.map((job): JSX.Element => (
                    <tr key={job.status}>
                      <td data-label="状态">{JOB_STATUS_LABEL[job.status] ?? job.status}</td>
                      <td data-label="数量" className="ui-table__num">{job.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="section__head"><h2>最近文章</h2></div>
          {data.recentPosts.length === 0 ? (
            <EmptyState
              title="还没有文章"
              description="文章以 Markdown 存入 D1，新建后会出现在这里。"
              action={
                <button type="button" className="ui-btn ui-btn--primary" onClick={(): void => go("#/editor")}>
                  新建文章
                </button>
              }
            />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--stack">
                <thead><tr><th>标题</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead>
                <tbody>
                  {data.recentPosts.map((post): JSX.Element => (
                    <tr key={post.id}>
                      <td data-label="标题"><span className="ui-table__primary">{post.title}</span></td>
                      <td data-label="状态"><StatusBadge status={post.status} /></td>
                      <td data-label="更新时间" className="ui-table__num">{formatDateTime(post.updated_at)}</td>
                      <td data-label="操作">
                        <div className="ui-table__actions">
                          <button
                            type="button"
                            className="ui-btn ui-btn--plain"
                            onClick={(): void => go(`#/editor?id=${encodeURIComponent(post.id)}`)}
                          >
                            编辑
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="section__head"><h2>最近留言</h2></div>
          {data.recentComments.length === 0 ? (
            <EmptyState title="暂无留言" description="读者在前台提交留言后会出现在这里。" />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--stack">
                <thead><tr><th>作者</th><th>内容</th><th>状态</th><th>时间</th></tr></thead>
                <tbody>
                  {data.recentComments.map((comment): JSX.Element => (
                    <tr key={comment.id}>
                      <td data-label="作者">{comment.author_name}</td>
                      <td data-label="内容">{comment.content.slice(0, 60)}</td>
                      {/* 留言状态必须用 CommentStatusBadge：StatusBadge 是文章/页面的生命周期表，
                          不含 approved/hidden 等留言态，用错会退回英文原文。 */}
                      <td data-label="状态"><CommentStatusBadge status={comment.status} /></td>
                      <td data-label="时间" className="ui-table__num">{formatDateTime(comment.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="section__head"><h2>最近备份</h2></div>
          {data.backups.length === 0 ? (
            <EmptyState
              title="还没有备份记录"
              description="可在设置页的「运维」分组触发导出或备份。"
              action={
                <button type="button" className="ui-btn" onClick={(): void => go("#/settings")}>
                  前往设置
                </button>
              }
            />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--stack">
                <thead><tr><th>类型</th><th>R2 键</th><th>时间</th></tr></thead>
                <tbody>
                  {data.backups.map((backup): JSX.Element => (
                    <tr key={backup.id}>
                      <td data-label="类型">{backup.kind}</td>
                      <td data-label="R2 键"><code className="mono">{backup.r2_key}</code></td>
                      <td data-label="时间" className="ui-table__num">{formatDateTime(backup.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Banner tone="info">
            发布是异步的：点击发布后任务先入队，实际渲染完成以「发布流程」页的任务状态为准。
          </Banner>
        </>
      )}
    </section>
  );
}
