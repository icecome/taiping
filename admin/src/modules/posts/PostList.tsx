/** 文章列表模块：状态筛选、新建跳转与编辑跳转。 */

import { useEffect, useState } from "react";
import { editorApi, errorText, postsApi } from "../../api";
import { Empty, ErrorBox, Loading } from "../../ui/State";
import type { Post, PostStatus } from "../../types";

/** 状态筛选项。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

/** 文章列表组件。 */
export function PostList(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [items, setItems] = useState<Post[]>([]);
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string>("");
  const [reloadToken, setReloadToken] = useState<number>(0);

  useEffect(() => {
    let active: boolean = true;
    setLoading(true);
    postsApi
      .list(status === "" ? undefined : (status as PostStatus))
      .then((result): void => {
        if (active) {
          setItems(result.items);
          setError("");
        }
      })
      .catch((e: unknown): void => {
        if (active) setError(errorText(e, "加载失败"));
      })
      .finally((): void => {
        if (active) setLoading(false);
      });
    return (): void => {
      active = false;
    };
  }, [status, reloadToken]);

  /**
   * 发布或下架一篇文章。
   *
   * @param id 文章 ID。
   * @param action publish 或 unpublish。
   */
  const changeStatus = async (id: string, action: "publish" | "unpublish"): Promise<void> => {
    setBusyId(id);
    setError("");
    try {
      await editorApi.publish(id, action);
      setReloadToken((value: number): number => value + 1);
    } catch (e) {
      setError(errorText(e, action === "publish" ? "发布失败" : "下架失败"));
    } finally {
      setBusyId("");
    }
  };

  /**
   * 删除一篇文章（不可撤销）。
   *
   * @param id 文章 ID。
   * @param title 文章标题，用于确认提示。
   */
  const remove = async (id: string, title: string): Promise<void> => {
    if (!window.confirm(`将永久删除《${title}》及其正文、版本与留言，且不可恢复。确认删除？`)) {
      return;
    }
    setBusyId(id);
    setError("");
    try {
      await postsApi.remove(id);
      setReloadToken((value: number): number => value + 1);
    } catch (e) {
      setError(errorText(e, "删除失败"));
    } finally {
      setBusyId("");
    }
  };

  return (
    <section>
      <div className="toolbar">
        <h2>文章</h2>
        <button type="button" onClick={(): void => { window.location.hash = "#/editor"; }}>
          新建文章
        </button>
        <label>
          状态：
          <select value={status} onChange={(e): void => setStatus(e.target.value)}>
            {STATUS_OPTIONS.map((option): JSX.Element => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      </div>
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty
          text={status === "" ? "还没有文章。" : "当前筛选条件下没有文章。"}
          action={
            <button type="button" onClick={(): void => { window.location.hash = "#/editor"; }}>
              新建文章
            </button>
          }
        />
      ) : (
        <table>
          <thead>
            <tr><th>标题</th><th>状态</th><th>slug</th><th>更新时间</th><th>操作</th></tr>
          </thead>
          <tbody>
            {items.map((post: Post): JSX.Element => (
              <tr key={post.id}>
                <td>{post.title}</td>
                <td>{post.status}</td>
                <td>{post.slug}</td>
                <td>{post.updated_at}</td>
                <td>
                  <button type="button" onClick={(): void => {
                    window.location.hash = `#/editor?id=${encodeURIComponent(post.id)}`;
                  }}>
                    编辑
                  </button>
                  <button
                    type="button"
                    disabled={busyId === post.id}
                    onClick={(): void => { void changeStatus(post.id, post.status === "published" ? "unpublish" : "publish"); }}
                  >
                    {post.status === "published" ? "下架" : "发布"}
                  </button>
                  <button type="button" disabled={busyId === post.id} onClick={(): void => { void remove(post.id, post.title); }}>
                    删除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
