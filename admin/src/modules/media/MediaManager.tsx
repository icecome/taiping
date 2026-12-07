/** 媒体管理模块：列表与上传，展示稳定 URL /m/:assetId。 */

import { useEffect, useState } from "react";
import { errorText, mediaApi } from "../../api";
import { Empty, ErrorBox, Loading } from "../../ui/State";
import type { MediaAsset, MediaListData } from "../../types";

/** 媒体管理组件。 */
export function MediaManager(): JSX.Element {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [uploading, setUploading] = useState<boolean>(false);

  useEffect(() => {
    let active: boolean = true;
    mediaApi
      .list()
      .then((data: MediaListData): void => {
        if (active) setAssets(data.assets);
      })
      .catch((e: unknown): void => { if (active) setError(errorText(e, "加载失败")); })
      .finally((): void => { if (active) setLoading(false); });
    return (): void => {
      active = false;
    };
  }, []);

  /**
   * 上传选中的文件并刷新列表。
   *
   * @param file 用户选择的文件。
   */
  const upload = async (file: File | undefined): Promise<void> => {
    if (file === undefined) {
      return;
    }
    setUploading(true);
    setError("");
    try {
      const result = await mediaApi.upload(file);
      setMessage(`上传成功：${result.url}`);
      const refreshed: MediaListData = await mediaApi.list();
      setAssets(refreshed.assets);
    } catch (e) {
      setError(errorText(e, "上传失败"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <section>
      <div className="toolbar">
        <h2>媒体</h2>
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          disabled={uploading}
          onChange={(e): void => {
            void upload(e.target.files?.[0]);
          }}
        />
        {uploading && <span>上传中…</span>}
      </div>
      {message.length > 0 && <p className="notice">{message}</p>}
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : assets.length === 0 ? (
        <Empty text="还没有媒体文件。支持 png、jpeg、gif、webp，单个文件不超过 10 MiB。" />
      ) : (
      <table>
        <thead><tr><th>ID</th><th>MIME</th><th>大小</th><th>稳定 URL</th><th>时间</th></tr></thead>
        <tbody>
          {assets.map((asset: MediaAsset): JSX.Element => (
            <tr key={asset.id}>
              <td>{asset.id}</td>
              <td>{asset.mime}</td>
              <td>{asset.size}</td>
              <td><code>{`/m/${asset.id}`}</code></td>
              <td>{asset.created_at}</td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </section>
  );
}
