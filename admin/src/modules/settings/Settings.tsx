/**
 * 设置模块：模块开关、站点信息、媒体 provider 配置与运维动作。
 *
 * 改造要点：
 * - 裸 `<label>` + `checkbox` → `ui-switch`（原生 input，保留键盘与读屏语义）；
 * - 四个分组各用 `ui-card` 承载，整体 `ui-grid` 两列栅格（≤1024 自动降为一列）；
 * - `Loading` 文字 → 骨架；行内 `notice` → Toast；
 * - 保存与运维动作共用同一个 `busy` 状态，按钮在提交中禁用，防重复提交。
 *
 * 业务语义不变：三组设置串行提交（modules → site → media），密钥字段只显示状态。
 */

import { useEffect, useState } from "react";
import { api, mediaApi, settingsApi } from "../../api";
import { Banner, ErrorAlert, Field } from "../../ui/components";
import { useAsyncData } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import type { MediaSettings, ModulesSettings, SiteSettings } from "../../types";

/** 三组设置的聚合结果。 */
interface SettingsBundle {
  modules: ModulesSettings;
  site: SiteSettings;
  media: MediaSettings;
}

/** 设置组件。 */
export function Settings(): JSX.Element {
  const { data, status, error, reload } = useAsyncData<SettingsBundle>(
    async (signal: AbortSignal): Promise<SettingsBundle> => {
      const [modules, site, media] = await Promise.all([
        settingsApi.modules(signal),
        settingsApi.site(signal),
        settingsApi.media(signal),
      ]);
      return { modules, site, media };
    },
    [],
  );

  // 表单草稿：加载完成后由 effect 初始化一次，之后由用户编辑。
  const [modules, setModules] = useState<ModulesSettings | null>(null);
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [media, setMedia] = useState<MediaSettings | null>(null);
  const [fallbackText, setFallbackText] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  /** 媒体 provider 健康检查结果：null 表示尚未检查。 */
  const [health, setHealth] = useState<Array<{ provider: string; healthy: boolean }> | null>(null);

  // 数据到达（或重试后到达）时把草稿同步为新值。
  // 放在 effect 里而不是渲染期：渲染期 setState 会触发 React 的重渲染警告，
  // 且并发模式下可能被中断，留下只同步一半的草稿。
  useEffect((): void => {
    if (data === null) return;
    setModules(data.modules);
    setSite(data.site);
    setMedia(data.media);
    setFallbackText(data.media.fallbackProviders.join(","));
  }, [data]);

  /**
   * 保存全部设置。
   *
   * 三组接口没有事务保证，按 modules → site → media 串行提交，
   * 任一步失败即停止并提示，已成功的步骤保留。
   */
  const save = async (): Promise<void> => {
    if (modules === null || site === null) return;
    setBusy(true);
    try {
      await settingsApi.saveModules(modules);
      await settingsApi.saveSite(site);
      await settingsApi.saveMedia({
        defaultProvider: media?.defaultProvider ?? "github",
        fallbackProviders: fallbackText
          .split(",")
          .map((part: string): string => part.trim())
          .filter((part: string): boolean => part.length > 0),
      });
      toast("ok", "设置已保存");
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  /** 检查媒体后端健康状态（mediaApi.health 此前只有封装无 UI 入口）。 */
  const checkMediaHealth = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await mediaApi.health();
      setHealth(result.items);
      toast("ok", `已检查 ${result.items.length} 个后端`);
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : "健康检查失败");
    } finally {
      setBusy(false);
    }
  };

  /**
   * 触发一次导出或备份。
   *
   * @param kind export 或 backup。
   */
  const runTask = async (kind: "export" | "backup"): Promise<void> => {
    setBusy(true);
    try {
      if (kind === "export") {
        const result = await api<{ keys: string[] }>("/api/admin/export", { method: "POST" });
        toast("ok", `导出完成：${result.keys.join("、")}`);
      } else {
        const result = await api<{ r2_key: string }>("/api/admin/backup", { method: "POST" });
        toast("ok", `备份完成：${result.r2_key}`);
      }
      reload();
    } catch (e: unknown) {
      toast("danger", e instanceof Error ? e.message : kind === "export" ? "导出失败" : "备份失败");
    } finally {
      setBusy(false);
    }
  };

  const ready: boolean = modules !== null && site !== null && media !== null;

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>设置</h1>
          <p>模块开关、站点信息、媒体后端与运维动作；三组设置串行保存</p>
        </div>
        <div className="page-head__actions">
          <button type="button" className="ui-btn" onClick={reload} disabled={busy}>重新加载</button>
          <button
            type="button"
            className="ui-btn ui-btn--primary"
            disabled={busy || !ready}
            onClick={(): void => { void save(); }}
          >
            {busy ? "处理中…" : "保存"}
          </button>
        </div>
      </div>

      <ErrorAlert message={error} />

      {status === "loading" && !ready ? (
        <div className="ui-grid ui-grid--2">
          {[0, 1, 2, 3].map((key: number): JSX.Element => (
            <div key={key} className="ui-card">
              <div className="ui-card__body">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "30%" }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "80%" }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: "60%" }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ui-grid ui-grid--2">
          <div className="ui-card">
            <div className="ui-card__header"><h2>模块开关</h2></div>
            <div className="ui-card__body">
              <label className="ui-switch">
                <input
                  type="checkbox"
                  checked={modules?.comments.enabled ?? false}
                  onChange={(e): void => {
                    if (modules === null) return;
                    setModules({ ...modules, comments: { ...modules.comments, enabled: e.target.checked } });
                  }}
                />
                启用留言
              </label>
              <Field label="留言审核方式" htmlFor="settings-review-mode">
                <select
                  id="settings-review-mode"
                  className="ui-select"
                  value={modules?.comments.reviewMode ?? "manual"}
                  onChange={(e): void => {
                    if (modules === null) return;
                    setModules({ ...modules, comments: { ...modules.comments, reviewMode: e.target.value } });
                  }}
                >
                  <option value="manual">手动审核</option>
                  <option value="auto">自动通过</option>
                </select>
              </Field>
              <label className="ui-switch">
                <input
                  type="checkbox"
                  checked={modules?.analytics.enabled ?? false}
                  onChange={(e): void => {
                    if (modules === null) return;
                    setModules({ ...modules, analytics: { enabled: e.target.checked } });
                  }}
                />
                启用访问统计
              </label>
              <p className="ui-field__hint">关闭后前台不再上报 PV，统计页会停止增长。</p>
            </div>
          </div>

          <div className="ui-card">
            <div className="ui-card__header"><h2>站点信息</h2></div>
            <div className="ui-card__body">
              <Field label="名称" htmlFor="settings-site-name">
                <input
                  id="settings-site-name"
                  className="ui-input"
                  value={site?.name ?? ""}
                  onChange={(e): void => { if (site !== null) setSite({ ...site, name: e.target.value }); }}
                />
              </Field>
              <Field label="描述" htmlFor="settings-site-description">
                <input
                  id="settings-site-description"
                  className="ui-input"
                  value={site?.description ?? ""}
                  onChange={(e): void => { if (site !== null) setSite({ ...site, description: e.target.value }); }}
                />
              </Field>
              <Field label="站点原点" htmlFor="settings-site-origin" hint="用于生成绝对 URL，如 https://example.com">
                <input
                  id="settings-site-origin"
                  className="ui-input"
                  value={site?.origin ?? ""}
                  onChange={(e): void => { if (site !== null) setSite({ ...site, origin: e.target.value }); }}
                />
              </Field>
            </div>
          </div>

          <div className="ui-card">
            <div className="ui-card__header"><h2>媒体配置</h2></div>
            <div className="ui-card__body">
              <Field label="默认后端" htmlFor="settings-media-provider">
                <select
                  id="settings-media-provider"
                  className="ui-select"
                  value={media?.defaultProvider ?? "github"}
                  onChange={(e): void => {
                    if (media === null) return;
                    setMedia({ ...media, defaultProvider: e.target.value });
                  }}
                >
                  <option value="github">github</option>
                  <option value="r2">r2</option>
                  <option value="s3">s3</option>
                </select>
              </Field>
              <Field
                label="备用后端"
                htmlFor="settings-media-fallback"
                hint="逗号分隔，按顺序回退"
              >
                <input
                  id="settings-media-fallback"
                  className="ui-input mono"
                  value={fallbackText}
                  onChange={(e): void => setFallbackText(e.target.value)}
                />
              </Field>
              <div className="ui-field">
                <span>密钥状态</span>
                <ul className="ui-secrets">
                  {media === null
                    ? <li>加载中…</li>
                    : Object.entries(media.secrets).map(([key, value]: [string, string]): JSX.Element => (
                        <li key={key}>
                          <code className="mono">{key}</code>
                          <span className={value === "已配置" ? "ui-badge ui-badge--ok" : "ui-badge ui-badge--neutral"}>
                            {value === "已配置" ? "已配置" : "未配置"}
                          </span>
                        </li>
                      ))}
                </ul>
                <span className="ui-field__hint">密钥明文只能在服务端通过 secret 注入，界面只显示状态。</span>
              </div>

              <div className="ui-card__divider" role="separator" />
              <div className="ui-field">
                <span>后端连接</span>
                <span className="ui-field__hint">检查配置后各存储后端的可达性，或前往媒体管理上传与镜像文件。</span>
                <div className="ui-ops-row" style={{ marginTop: "var(--cf-space-2)" }}>
                  <button type="button" className="ui-btn" disabled={busy} onClick={(): void => { void checkMediaHealth(); }}>
                    检查后端健康
                  </button>
                  <a className="ui-btn" href="#/media">前往媒体管理</a>
                </div>
                {health !== null && (
                  <ul className="ui-secrets" style={{ marginTop: "var(--cf-space-2)" }}>
                    {health.map((item): JSX.Element => (
                      <li key={item.provider}>
                        <code className="mono">{item.provider}</code>
                        <span className={item.healthy ? "ui-badge ui-badge--ok" : "ui-badge ui-badge--danger"}>
                          {item.healthy ? "健康" : "异常"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          <div className="ui-card">
            <div className="ui-card__header"><h2>运维</h2></div>
            <div className="ui-card__body">
              <div className="ui-ops-row">
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={(): void => { void runTask("export"); }}
                >
                  导出 Markdown 与全量 JSON
                </button>
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={(): void => { void runTask("backup"); }}
                >
                  备份 D1 到 R2
                </button>
              </div>
              <p className="ui-field__hint">
                导出写入 R2 的 <code>exports/</code> 前缀；备份写入 <code>backups/d1/&lt;日期&gt;/data.json</code> 并记入 backups 表。
              </p>
            </div>
          </div>
        </div>
      )}

      <Banner tone="info">
        三组设置串行提交（模块 → 站点 → 媒体），接口没有事务保证；任一步失败会提示，已成功的步骤保留。
      </Banner>
    </section>
  );
}
