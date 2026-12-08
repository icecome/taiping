/**
 * 统计概览页。
 *
 * 改造要点：
 * - `Loading` 文字 → 指标卡骨架 + 表格骨架；
 * - 5 处裸 `<table>` → `ui-table`（带 `data-label`）；
 * - 时间窗从下拉改为 `Segmented`（3 个互斥选项，符合规范「≤4 且互斥用分段」）；
 * - 数据获取改 `useAsyncData`，切换时间窗自动重取并取消在途请求；
 * - **唯一图形态保持 PV 逐日三层横条**（`.chart-row > .chart-track > .chart-fill`）。
 *   全站不引入 SVG 图表：项目无图表库，30 天横条能精确读出每日数值，可读性优于曲线。
 */

import { useState } from "react";
import { analyticsApi } from "../../api";
import { Banner, EmptyState, ErrorAlert, Segmented, TableSkeleton } from "../../ui/components";
import { useAsyncData } from "../../ui/hooks";
import type { AnalyticsSummary, DailyCount } from "../../types";

/** 可选时间窗。 */
const RANGE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
];

/** 统计概览组件。 */
export function AnalyticsDashboard(): JSX.Element {
  const [daysText, setDaysText] = useState<string>("30");
  const days: number = Number(daysText);

  const { data, status, error, reload } = useAsyncData<AnalyticsSummary>(
    (signal: AbortSignal): ReturnType<typeof analyticsApi.summary> => analyticsApi.summary(days, signal),
    [days],
  );

  const maxCount: number = data === null
    ? 0
    : data.days.reduce((max: number, item: DailyCount): number => Math.max(max, item.count), 0);

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>访问统计</h1>
          <p>PV / UV、热门路径、来源、设备与地域；数据由 Cron 每日从 visit_daily 汇总</p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={reload}>刷新</button>
        </div>
      </div>

      <div className="section__head">
        <Segmented value={daysText} options={RANGE_OPTIONS} onChange={setDaysText} />
      </div>

      <Banner tone="info">
        口径：PV 为一次有效的公开页面浏览；UV 按匿名访客标识（IP 与 UA 派生，不可逆）按日去重。
        管理端、预览链接、<code>/m/</code> 媒体请求与已知爬虫均已排除。当天数据可能尚未聚合。
      </Banner>

      <ErrorAlert message={error} />

      {status === "loading" && data === null ? (
        <>
          <div className="ui-stat-grid ui-stat-grid--4">
            {[0, 1, 2, 3].map((key: number): JSX.Element => (
              <div key={key} className="ui-stat">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "40%" }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "70%", height: 24 }} />
              </div>
            ))}
          </div>
          <TableSkeleton rows={5} columns={2} />
        </>
      ) : data === null ? (
        <EmptyState
          title="暂时无法加载统计"
          description="接口没有返回数据。可以稍后重试。"
          action={<button type="button" className="ui-btn ui-btn--primary" onClick={reload}>重试</button>}
        />
      ) : data.totals.pv === 0 ? (
        <EmptyState
          title="该时间窗内还没有访问记录"
          description="统计模块需先在设置中启用，启用后前台访问才会被记录。"
          action={
            <button
              type="button"
              className="ui-btn"
              onClick={(): void => { window.location.hash = "#/settings"; }}
            >
              前往设置
            </button>
          }
        />
      ) : (
        <>
          <div className="ui-stat-grid ui-stat-grid--4">
            <div className="ui-stat">
              <span className="ui-stat__label">总 PV</span>
              <span className="ui-stat__value">{data.totals.pv}</span>
              <span className="ui-stat__hint">近 {data.rangeDays} 天</span>
            </div>
            <div className="ui-stat">
              <span className="ui-stat__label">总 UV</span>
              <span className="ui-stat__value">{data.totals.uv}</span>
              <span className="ui-stat__hint">按日累加去重</span>
            </div>
            <div className="ui-stat">
              <span className="ui-stat__label">有访问天数</span>
              <span className="ui-stat__value">{data.totals.days}</span>
              <span className="ui-stat__hint">共 {data.rangeDays} 天</span>
            </div>
            <div className="ui-stat">
              <span className="ui-stat__label">热门页面数</span>
              <span className="ui-stat__value">{data.topPaths.length}</span>
              <span className="ui-stat__hint">Top 10 见右</span>
            </div>
          </div>

          <div className="section__head"><h2>PV 逐日趋势</h2></div>
          <div className="chart ui-scroll-y">
            {data.days.map((item: DailyCount): JSX.Element => (
              <div className="chart-row" key={item.day}>
                <span className="chart-label">{item.day}</span>
                <div className="chart-track">
                  <div
                    className="chart-fill"
                    style={{ width: `${maxCount === 0 ? 0 : (item.count / maxCount) * 100}%` }}
                  />
                </div>
                <span className="chart-value">{item.count}</span>
              </div>
            ))}
          </div>

          {data.uv.length > 0 && (
            <>
              <div className="section__head"><h2>UV 明细</h2></div>
              <div className="ui-table-wrap">
                <table className="ui-table ui-table--stack">
                  <thead><tr><th>日期</th><th>独立访客</th></tr></thead>
                  <tbody>
                    {data.uv.map((item: DailyCount): JSX.Element => (
                      <tr key={item.day}>
                        <td data-label="日期">{item.day}</td>
                        <td data-label="独立访客" className="ui-table__num">{item.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="section__head"><h2>热门页面</h2></div>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead><tr><th>路径</th><th>次数</th><th>操作</th></tr></thead>
              <tbody>
                {data.topPaths.map((item): JSX.Element => (
                  <tr key={item.path}>
                    <td data-label="路径"><code className="mono">{item.path}</code></td>
                    <td data-label="次数" className="ui-table__num">{item.count}</td>
                    <td data-label="操作">
                      <div className="ui-table__actions">
                        <a
                          className="ui-btn ui-btn--plain"
                          href={item.path}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          打开
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section__head"><h2>来源</h2></div>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead><tr><th>来源</th><th>次数</th></tr></thead>
              <tbody>
                {data.referers.map((item): JSX.Element => (
                  <tr key={item.referer}>
                    <td data-label="来源">{item.referer}</td>
                    <td data-label="次数" className="ui-table__num">{item.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section__head"><h2>设备</h2></div>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead><tr><th>设备</th><th>次数</th></tr></thead>
              <tbody>
                {data.devices.map((item): JSX.Element => (
                  <tr key={item.device}>
                    <td data-label="设备">{item.device}</td>
                    <td data-label="次数" className="ui-table__num">{item.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section__head"><h2>地域</h2></div>
          <div className="ui-table-wrap">
            <table className="ui-table ui-table--stack">
              <thead><tr><th>国家/地区</th><th>次数</th></tr></thead>
              <tbody>
                {data.countries.map((item): JSX.Element => (
                  <tr key={item.country}>
                    <td data-label="国家/地区">{item.country}</td>
                    <td data-label="次数" className="ui-table__num">{item.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
