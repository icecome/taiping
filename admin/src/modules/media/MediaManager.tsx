/**
 * 媒体管理模块。
 *
 * 本次改造要点（相对改造前）：
 * - 结构：`toolbar` 裸布局 → `page-head` + `section__head`，与设计规范 §3 一致；
 * - 语义：散落的 `<h3>存储后端</h3>` 与裸 `<ul>` → 两块 `ui-card`，
 *   卡内用 `ui-card__header` / `ui-card__body` 包裹，标题层级和视觉重量归一；
 * - 表格：裸 `<table>` → `ui-table`，每个 `<td>` 带 `data-label`（单元格内容包一层
 *   `<div>`，避免 ≤720px 卡片化时与 `td::before` 的字段名挤在同一格）；
 * - 状态：`Loading` 文字 → `TableSkeleton`；`ErrorBox` → `ErrorAlert`；`Empty` → `EmptyState`；
 * - 危险操作：`window.confirm` → `ConfirmDialog`（原生 `<dialog>`，可 Esc、焦点陷阱）；
 * - 反馈：行内 `notice` → 全局 Toast（成功 `ok`、失败 `danger`）；
 * - 数据：手写 loading/error/active 标记 → `useAsyncData`（自带 AbortSignal 取消）。
 *
 * **形态取舍：保持表格，不改成网格。**
 * alt 是逐行内联输入、稳定 URL 要逐行复制、镜像状态是逐行多后端的状态列表 ——
 * 三者都是「一行动作」而非「一图一档」；网格化后每张卡要塞 3 个控件，
 * 卡片高度不可控、扫描密度反而更差。且后端没有 `GET /media/assets/:id`，
 * 详情面板无从取数，拆成「网格 + 详情」会把一次请求变成「列表 + 逐条详情」。
 *
 * 接口调用保持不变：`list` / `health` / `upload` / `updateAsset` / `remove` / `remirror`。
 */

import { useState } from "react";
import { errorText, mediaApi } from "../../api";
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  HealthBadge,
  TableSkeleton,
  formatDateTime,
} from "../../ui/components";
import { useAsyncData } from "../../ui/hooks";
import { toast } from "../../ui/toast";
import type { MediaAssetRow, MediaListResult, MediaLocationRow } from "../../types";

/** 上传允许的 MIME；与后端校验一致，写在一处避免两处漂移。 */
const ACCEPT_MIME: string = "image/png,image/jpeg,image/gif,image/webp";

/** 待确认的删除目标；记下 id 与镜像后端数量，用于把风险说清楚。 */
interface PendingDelete {
  id: string;
  locationCount: number;
}

/**
 * 字节数的人类可读写法。
 *
 * 保留精确字节数在 `title` 里，表格只显示 1 位小数 —— 48px 行高里
 * 「1258291 B」既难扫读也把列宽撑开。
 *
 * @param size 字节数。
 * @returns 形如 `1.2 MB` 的字符串。
 */
function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  const kb: number = size / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** 媒体管理组件。 */
export function MediaManager(): JSX.Element {
  const [busyId, setBusyId] = useState<string>("");
  const [uploading, setUploading] = useState<boolean>(false);
  const [altDraft, setAltDraft] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  // 列表与 provider 健康是同一个「运维视图」，用一次请求合并取回：
  // 拆成两个 hook 会在刷新时产生两次状态翻转，界面闪两次。
  const view = useAsyncData<MediaListResult>(
    (): Promise<MediaListResult> => mediaApi.list(),
    [],
  );

  const assets: MediaAssetRow[] = view.data?.assets ?? [];
  const locations: MediaLocationRow[] = view.data?.locations ?? [];
  const providerRows: ProviderSummary[] = summarizeProviders(locations);

  /**
   * 读取某个资产在各后端的镜像位置。
   *
   * @param assetId 资产 ID。
   * @returns 该资产的位置数组；无记录时为空数组。
   */
  const locationsOf = (assetId: string): MediaLocationRow[] =>
    locations.filter((location): boolean => location.asset_id === assetId);

  /**
   * 上传选中的文件。
   *
   * 上传成功后清空 `altDraft`：新资产不应复用旧草稿，
   * 否则同一 key 的残留值会让用户以为 alt 已经填过。
   *
   * @param file 用户选择的文件；未选择时为 undefined。
   * @param input 原 file input，用于上传后复位，允许重复选同一个文件。
   */
  const upload = async (file: File | undefined, input: HTMLInputElement): Promise<void> => {
    if (file === undefined) return;
    setUploading(true);
    try {
      const result = await mediaApi.upload(file);
      toast("ok", `上传成功：${result.url}`);
      setAltDraft({});
      view.reload();
    } catch (e: unknown) {
      toast("danger", errorText(e, "上传失败"));
    } finally {
      setUploading(false);
      input.value = "";
    }
  };

  /**
   * 复制稳定 URL 到剪贴板。
   *
   * @param assetId 资产 ID。
   */
  const copyUrl = async (assetId: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(`/m/${assetId}`);
      toast("ok", `已复制 /m/${assetId}`);
    } catch {
      toast("danger", "复制失败：浏览器未授予剪贴板权限，可手动选中复制。");
    }
  };

  /**
   * 保存 alt 文本。
   *
   * @param assetId 资产 ID。
   */
  const saveAlt = async (assetId: string): Promise<void> => {
    setBusyId(assetId);
    try {
      await mediaApi.updateAsset(assetId, { alt: altDraft[assetId] ?? "" });
      toast("ok", "已更新替代文本");
      setAltDraft((draft: Record<string, string>): Record<string, string> => {
        const next: Record<string, string> = { ...draft };
        delete next[assetId];
        return next;
      });
      view.reload();
    } catch (e: unknown) {
      toast("danger", errorText(e, "更新失败"));
    } finally {
      setBusyId("");
    }
  };

  /**
   * 重新投递镜像任务。
   *
   * @param assetId 资产 ID。
   */
  const remirror = async (assetId: string): Promise<void> => {
    setBusyId(assetId);
    try {
      await mediaApi.remirror(assetId);
      toast("ok", "已投递镜像任务，本地 dev 模式不会自动消费");
    } catch (e: unknown) {
      toast("danger", errorText(e, "投递失败"));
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
      const result = await mediaApi.remove(target.id);
      // 部分后端删除失败仍然是「有问题的成功」：用 danger 语气提醒人工清理，
      // 不能报成纯成功，否则用户会以为镜像也已经清干净。
      toast(
        result.providerFailures.length === 0 ? "ok" : "danger",
        result.providerFailures.length === 0
          ? "已删除"
          : `已从 D1 删除，但 ${result.providerFailures.join("、")} 上的对象删除失败，需人工清理`,
      );
      view.reload();
    } catch (e: unknown) {
      toast("danger", errorText(e, "删除失败"));
    } finally {
      setBusyId("");
    }
  };

  /** 首次加载（尚无数据）才出骨架；已有数据时刷新只更新内容，不闪。 */
  const initialLoading: boolean = view.status === "loading" && view.data === null;

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>媒体</h1>
          <p>共 {assets.length} 个资产 · 上传后写入 R2 并对镜像后端入队，前台走稳定路径 /m/&lt;id&gt;</p>
        </div>
        <div className="page-head__actions">
          <label className="ui-btn ui-btn--primary" aria-busy={uploading}>
            {uploading ? <span className="ui-btn__spinner" aria-hidden="true" /> : null}
            {uploading ? "上传中…" : "上传图片"}
            <input
              type="file"
              accept={ACCEPT_MIME}
              disabled={uploading}
              className="ui-visually-hidden"
              onChange={(e): void => {
                // 同步取出 file 与 input：React 事件对象在 await 之后不可靠。
                const input: HTMLInputElement = e.currentTarget;
                void upload(input.files?.[0], input);
              }}
            />
          </label>
          <button
            type="button"
            className="ui-btn"
            onClick={view.reload}
            disabled={view.status === "loading"}
          >
            刷新
          </button>
        </div>
      </div>

      <ErrorAlert message={view.error} />

      <div className="ui-card ui-card--flush">
        <div className="ui-card__header">
          <h2>存储后端</h2>
          <span className="ui-table__num">健康检查由 Cron 定时执行</span>
        </div>
        <div className="ui-card__body">
          {initialLoading ? (
            <div className="ui-skeleton ui-skeleton--line" style={{ width: "60%" }} />
          ) : providerRows.length === 0 ? (
            <p className="ui-field__hint">
              尚无健康记录。上传一次，或等待 Cron 完成检查后这里会出现各后端的健康状态。
            </p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table ui-table--compact">
                <thead>
                  <tr><th>Provider</th><th>对象数</th><th>状态</th><th>最近检查</th></tr>
                </thead>
                <tbody>
                  {providerRows.map((provider: ProviderSummary): JSX.Element => (
                    <tr key={provider.name}>
                      <td data-label="Provider">{provider.name}</td>
                      <td data-label="对象数" className="ui-table__num">{provider.objects}</td>
                      <td data-label="状态"><HealthBadge health={provider.health} /></td>
                      <td data-label="最近检查" className="ui-table__num">
                        {formatDateTime(provider.lastCheckedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="section__head">
        <h2>资产列表</h2>
        <span className="ui-table__num">
          {uploading ? "上传中…" : `共 ${assets.length} 个`}
        </span>
      </div>

      {initialLoading ? (
        <TableSkeleton rows={5} columns={7} />
      ) : assets.length === 0 ? (
        <EmptyState
          title="还没有媒体文件"
          description="支持 png、jpeg、gif、webp，单个文件不超过 10 MiB。上传后会得到稳定的 /m/<id> 路径，可直接写进正文。"
          action={
            <label className="ui-btn ui-btn--primary">
              选择文件上传
              <input
                type="file"
                accept={ACCEPT_MIME}
                disabled={uploading}
                className="ui-visually-hidden"
                onChange={(e): void => {
                  const input: HTMLInputElement = e.currentTarget;
                  void upload(input.files?.[0], input);
                }}
              />
            </label>
          }
        />
      ) : (
        <div className="ui-table-wrap">
          <table className="ui-table ui-table--stack">
            <thead>
              <tr>
                <th>预览</th>
                <th>资产</th>
                <th>类型</th>
                <th>大小</th>
                <th>替代文本</th>
                <th>稳定 URL</th>
                <th>镜像状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {assets.map((asset: MediaAssetRow): JSX.Element => {
                const assetLocations: MediaLocationRow[] = locationsOf(asset.id);
                const draft: string | undefined = altDraft[asset.id];
                const dirty: boolean = draft !== undefined && draft !== asset.alt;
                return (
                  <tr key={asset.id}>
                    <td data-label="预览">
                      <div>
                        <img
                          src={`/m/${asset.id}`}
                          alt={asset.alt}
                          width={44}
                          height={44}
                          loading="lazy"
                          decoding="async"
                          style={{ display: "block", width: 44, height: 44, objectFit: "cover", borderRadius: "var(--cf-radius)" }}
                        />
                      </div>
                    </td>
                    <td data-label="资产">
                      <div>
                        <code className="mono">{asset.id}</code>
                        <span className="ui-table__sub">{formatDateTime(asset.created_at)}</span>
                      </div>
                    </td>
                    <td data-label="类型">
                      <div><span className="ui-tag">{asset.mime}</span></div>
                    </td>
                    <td data-label="大小" className="ui-table__num">
                      <div title={`${asset.size} 字节`}>{formatBytes(asset.size)}</div>
                    </td>
                    <td data-label="替代文本">
                      <div className="ui-table__actions" style={{ justifyContent: "flex-start" }}>
                        <input
                          className="ui-input"
                          value={draft ?? asset.alt}
                          placeholder="描述图片内容，供读屏使用"
                          aria-label={`资产 ${asset.id} 的替代文本`}
                          style={{ minWidth: 180 }}
                          onChange={(e): void =>
                            setAltDraft((prev: Record<string, string>): Record<string, string> => ({
                              ...prev,
                              [asset.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e): void => {
                            if (e.key === "Enter" && dirty) void saveAlt(asset.id);
                          }}
                        />
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === asset.id || !dirty}
                          onClick={(): void => { void saveAlt(asset.id); }}
                        >
                          保存
                        </button>
                      </div>
                    </td>
                    <td data-label="稳定 URL">
                      <div className="ui-table__actions" style={{ justifyContent: "flex-start" }}>
                        <code className="mono">{`/m/${asset.id}`}</code>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          onClick={(): void => { void copyUrl(asset.id); }}
                        >
                          复制
                        </button>
                      </div>
                    </td>
                    <td data-label="镜像状态">
                      <div>
                        {assetLocations.length === 0 ? (
                          <Badge tone="neutral">未镜像</Badge>
                        ) : (
                          assetLocations.map((location: MediaLocationRow): JSX.Element => (
                            <span key={location.id} className="ui-tagrow" style={{ marginBottom: 2 }}>
                              <span className="ui-tag">{location.provider} · {location.role === "primary" ? "主" : "镜像"}</span>
                              <HealthBadge health={location.health} />
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td data-label="操作">
                      <div className="ui-table__actions">
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === asset.id}
                          onClick={(): void => { void remirror(asset.id); }}
                        >
                          重镜像
                        </button>
                        <button
                          type="button"
                          className="ui-btn ui-btn--plain"
                          disabled={busyId === asset.id}
                          onClick={(): void =>
                            setPendingDelete({ id: asset.id, locationCount: assetLocations.length })
                          }
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除媒体"
        description={
          pendingDelete === null
            ? ""
            : `将删除媒体 ${pendingDelete.id}${
                pendingDelete.locationCount === 0
                  ? ""
                  : ` 及它在 ${pendingDelete.locationCount} 个后端上的副本`
              }。引用该图片的正文会出现死链，此操作不可恢复。`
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

/** 单个 provider 的聚合健康视图。 */
interface ProviderSummary {
  name: string;
  objects: number;
  /** healthy / unhealthy / unknown。 */
  health: string;
  lastCheckedAt: string | null;
}

/**
 * 把逐资产的位置记录聚合成「每个 provider 一行」。
 *
 * 后端 `/media/health` 只能给出 provider 级布尔健康，而位置表里带有
 * `health` 与 `last_checked_at`，聚合一并展示可以让运维直接看到
 * 「哪个后端上有多少对象、最近什么时候被检查过」。
 * 任一对象为异常即视为该 provider 异常（宁可报异常，也不要藏起来）。
 *
 * @param locations 位置数组。
 * @returns 按 provider 名排序的聚合结果。
 */
function summarizeProviders(locations: MediaLocationRow[]): ProviderSummary[] {
  const map: Map<string, ProviderSummary> = new Map();
  for (const location of locations) {
    const current: ProviderSummary | undefined = map.get(location.provider);
    if (current === undefined) {
      map.set(location.provider, {
        name: location.provider,
        objects: 1,
        health: location.health,
        lastCheckedAt: location.last_checked_at,
      });
      continue;
    }
    current.objects += 1;
    if (location.health === "unhealthy") current.health = "unhealthy";
    else if (current.health === "unknown") current.health = location.health;
    if (location.last_checked_at !== null && (current.lastCheckedAt === null || location.last_checked_at > current.lastCheckedAt)) {
      current.lastCheckedAt = location.last_checked_at;
    }
  }
  return [...map.values()].sort((a: ProviderSummary, b: ProviderSummary): number => a.name.localeCompare(b.name));
}
