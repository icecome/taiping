/** 设置模块：模块开关、站点信息与媒体 provider 配置；密钥字段只显示状态占位。 */

import { useEffect, useState } from "react";
import { errorText, settingsApi } from "../../api";
import { ErrorBox, Loading } from "../../ui/State";
import type { MediaSettings, ModulesSettings, SiteSettings } from "../../types";

/** 设置组件。 */
export function Settings(): JSX.Element {
  const [modules, setModules] = useState<ModulesSettings>({
    comments: { enabled: true, reviewMode: "manual" },
    analytics: { enabled: true },
  });
  const [site, setSite] = useState<SiteSettings>({ name: "", description: "", origin: "" });
  const [media, setMedia] = useState<MediaSettings | null>(null);
  const [fallbackText, setFallbackText] = useState<string>("r2,s3");
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    let active: boolean = true;
    Promise.all([settingsApi.modules(), settingsApi.site(), settingsApi.media()])
      .then(([m, s, md]): void => {
        if (active) {
          setModules(m);
          setSite(s);
          setMedia(md);
          setFallbackText(md.fallbackProviders.join(","));
        }
      })
      .catch((e: unknown): void => { if (active) setError(errorText(e, "加载失败")); })
      .finally((): void => { if (active) setLoading(false); });
    return (): void => {
      active = false;
    };
  }, []);

  /** 保存全部设置。 */
  const save = async (): Promise<void> => {
    setSaving(true);
    setError("");
    try {
      await settingsApi.saveModules(modules);
      await settingsApi.saveSite(site);
      await settingsApi.saveMedia({
        defaultProvider: media?.defaultProvider ?? "github",
        fallbackProviders: fallbackText.split(",").map((s: string): string => s.trim()).filter((s: string): boolean => s.length > 0),
      });
      setMessage("已保存");
    } catch (e) {
      setError(errorText(e, "保存失败"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section>
      <div className="toolbar">
        <h2>设置</h2>
        <button type="button" disabled={saving || loading} onClick={(): void => { void save(); }}>
          {saving ? "保存中…" : "保存"}
        </button>
      </div>
      {message.length > 0 && <p className="notice">{message}</p>}
      <ErrorBox message={error} />
      {loading ? <Loading /> : null}

      <h3>模块开关</h3>
      <label>
        <input
          type="checkbox"
          checked={modules.comments.enabled}
          onChange={(e): void => setModules({
            ...modules,
            comments: { ...modules.comments, enabled: e.target.checked },
          })}
        />
        启用留言
      </label>
      <label>
        留言审核：
        <select
          value={modules.comments.reviewMode}
          onChange={(e): void => setModules({
            ...modules,
            comments: { ...modules.comments, reviewMode: e.target.value },
          })}
        >
          <option value="manual">手动审核</option>
          <option value="auto">自动通过</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={modules.analytics.enabled}
          onChange={(e): void => setModules({ ...modules, analytics: { enabled: e.target.checked } })}
        />
        启用访问统计
      </label>

      <h3>站点信息</h3>
      <label>名称 <input value={site.name} onChange={(e): void => setSite({ ...site, name: e.target.value })} /></label>
      <label>描述 <input value={site.description} onChange={(e): void => setSite({ ...site, description: e.target.value })} /></label>
      <label>原点 <input value={site.origin} onChange={(e): void => setSite({ ...site, origin: e.target.value })} /></label>

      <h3>媒体配置</h3>
      <label>
        默认后端
        <select
          value={media?.defaultProvider ?? "github"}
          onChange={(e): void => setMedia(media === null ? null : { ...media, defaultProvider: e.target.value })}
        >
          <option value="github">github</option>
          <option value="r2">r2</option>
          <option value="s3">s3</option>
        </select>
      </label>
      <label>备用后端（逗号分隔） <input value={fallbackText} onChange={(e): void => setFallbackText(e.target.value)} /></label>
      <ul>
        {media === null
          ? <li>加载中…</li>
          : Object.entries(media.secrets).map(([key, value]: [string, string]): JSX.Element => (
              <li key={key}>{key}：{value === "已配置" ? "已配置" : "未配置"}</li>
            ))}
      </ul>
      <p className="notice">密钥类字段仅显示配置状态，明文需在服务端通过 secret 注入。</p>
    </section>
  );
}
