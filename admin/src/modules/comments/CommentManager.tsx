/** 留言管理模块：状态筛选与通过/隐藏/删除操作。 */

import { useEffect, useState } from "react";
import { commentsApi, errorText } from "../../api";
import { Empty, ErrorBox, Loading } from "../../ui/State";
import type { Comment, CommentStatus } from "../../types";

/** 筛选选项。 */
const STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "全部" },
  { value: "pending", label: "待审核" },
  { value: "approved", label: "已通过" },
  { value: "spam", label: "已隐藏" },
  { value: "deleted", label: "已删除" },
];

/** 留言管理组件。 */
export function CommentManager(): JSX.Element {
  const [status, setStatus] = useState<string>("");
  const [items, setItems] = useState<Comment[]>([]);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active: boolean = true;
    setLoading(true);
    commentsApi
      .list(status === "" ? undefined : (status as CommentStatus))
      .then((data): void => { if (active) setItems(data.items); })
      .catch((e: unknown): void => { if (active) setError(errorText(e, "加载失败")); })
      .finally((): void => { if (active) setLoading(false); });
    return (): void => {
      active = false;
    };
  }, [status]);

  /**
   * 执行审核动作并刷新列表。
   *
   * @param action 动作。
   * @param id 留言 ID。
   */
  const act = async (action: "approve" | "hide" | "delete", id: string): Promise<void> => {
    try {
      await commentsApi.act(action, id);
      const refreshed = await commentsApi.list(status === "" ? undefined : (status as CommentStatus));
      setItems(refreshed.items);
      setMessage("操作成功");
      setError("");
    } catch (e) {
      setError(errorText(e, "操作失败"));
    }
  };

  return (
    <section>
      <div className="toolbar">
        <h2>留言</h2>
        <label>
          状态：
          <select value={status} onChange={(e): void => setStatus(e.target.value)}>
            {STATUS_OPTIONS.map((option): JSX.Element => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      </div>
      {message.length > 0 && <p className="notice">{message}</p>}
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty text="当前筛选条件下没有留言。" />
      ) : (
      <table>
        <thead><tr><th>作者</th><th>文章 ID</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          {items.map((comment: Comment): JSX.Element => (
            <tr key={comment.id}>
              <td>{comment.author_name}</td>
              <td><code>{comment.post_id}</code></td>
              <td>{comment.content}</td>
              <td>{comment.status}</td>
              <td>
                <button type="button" onClick={(): void => { void act("approve", comment.id); }}>通过</button>
                <button type="button" onClick={(): void => { void act("hide", comment.id); }}>隐藏</button>
                <button type="button" onClick={(): void => { void act("delete", comment.id); }}>删除</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </section>
  );
}
