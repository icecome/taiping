/** 通用界面状态组件：加载态、空态与错误提示，统一各处呈现方式。 */

/**
 * 加载态占位。
 *
 * @param props 提示文案。
 * @returns React 节点。
 */
export function Loading(props: { text?: string }): JSX.Element {
  return <p className="empty">{props.text ?? "加载中…"}</p>;
}

/**
 * 空态占位。
 *
 * @param props 提示文案与可选操作。
 * @returns React 节点。
 */
export function Empty(props: { text: string; action?: JSX.Element }): JSX.Element {
  return (
    <div className="empty">
      <p>{props.text}</p>
      {props.action}
    </div>
  );
}

/**
 * 错误提示。
 *
 * @param props 错误文案；为空时不渲染。
 * @returns React 节点或 null。
 */
export function ErrorBox(props: { message: string }): JSX.Element | null {
  if (props.message.length === 0) {
    return null;
  }
  return <p className="error">{props.message}</p>;
}
