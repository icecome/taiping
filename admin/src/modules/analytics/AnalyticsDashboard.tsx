/** 统计概览模块：统计卡 + 访问趋势 / 热门页面 / 来源 / 设备表格。 */

import { useEffect, useState } from "react";
import { analyticsApi, errorText } from "../../api";
import { Empty, ErrorBox, Loading } from "../../ui/State";
import type { AnalyticsSummary } from "../../types";

/** 统计概览组件。 */
export function AnalyticsDashboard(): JSX.Element {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    let active: boolean = true;
    analyticsApi
      .summary()
      .then((summary: AnalyticsSummary): void => { if (active) setData(summary); })
      .catch((e: unknown): void => { if (active) setMessage(errorText(e, "加载失败")); });
    return (): void => {
      active = false;
    };
  }, []);

  const totalVisits: number = data === null
    ? 0
    : data.days.reduce((sum: number, day): number => sum + day.count, 0);

  return (
    <section>
      <h2>访问统计</h2>
      <ErrorBox message={message} />
      {data === null ? (
        <Loading />
      ) : totalVisits === 0 ? (
        <Empty text="近 30 天还没有访问记录。留言与统计模块需要在设置中启用，并确认文章页已注入统计脚本。" />
      ) : (
        <>
          <div className="cards">
            <div className="card"><strong>{totalVisits}</strong><span>近 30 天 PV</span></div>
            <div className="card"><strong>{data.days.length}</strong><span>有访问天数</span></div>
            <div className="card"><strong>{data.topPaths.length}</strong><span>热门页面数</span></div>
            <div className="card"><strong>{data.devices.length}</strong><span>设备类型数</span></div>
          </div>
          <h3>访问趋势</h3>
          <table>
            <thead><tr><th>日期</th><th>次数</th></tr></thead>
            <tbody>
              {data.days.map((d): JSX.Element => <tr key={d.day}><td>{d.day}</td><td>{d.count}</td></tr>)}
            </tbody>
          </table>
          <h3>热门页面</h3>
          <table>
            <thead><tr><th>路径</th><th>次数</th></tr></thead>
            <tbody>
              {data.topPaths.map((p): JSX.Element => <tr key={p.path}><td>{p.path}</td><td>{p.count}</td></tr>)}
            </tbody>
          </table>
          <h3>来源</h3>
          <table>
            <thead><tr><th>来源</th><th>次数</th></tr></thead>
            <tbody>
              {data.referers.map((r): JSX.Element => <tr key={r.referer}><td>{r.referer}</td><td>{r.count}</td></tr>)}
            </tbody>
          </table>
          <h3>设备</h3>
          <table>
            <thead><tr><th>设备</th><th>次数</th></tr></thead>
            <tbody>
              {data.devices.map((d): JSX.Element => <tr key={d.device}><td>{d.device}</td><td>{d.count}</td></tr>)}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
