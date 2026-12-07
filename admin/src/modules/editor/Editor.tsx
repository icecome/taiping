/** Markdown 编辑器：textarea 编辑 + 发布按钮 + 签名预览新窗口打开。 */

import { useEffect, useState } from "react";
import { editorApi, errorText, postsApi } from "../../api";
import { ErrorBox } from "../../ui/State";
import type { PostVersion, PostWithContent } from "../../types";

/**
 * 从 frontmatter_json 中读出标签。
 *
 * @param frontmatterJson 序列化后的 frontmatter。
 * @returns 标签数组；解析失败返回空数组。
 */
function readTags(frontmatterJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(frontmatterJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return [];
    }
    const raw: unknown = (parsed as Record<string, unknown>).tags;
    return Array.isArray(raw) ? raw.filter((item: unknown): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** 编辑器组件属性。 */
interface EditorProps {
  /** 文章 ID；为空表示新建。 */
  postId: string;
}

/** 编辑器组件。 */
export function Editor(props: EditorProps): JSX.Element {
  const [id, setId] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [slug, setSlug] = useState<string>("");
  const [contentMd, setContentMd] = useState<string>("");
  const [changeNote, setChangeNote] = useState<string>("");
  const [tagsText, setTagsText] = useState<string>("");
  const [message, setMessage] = useState<string>("");
  const [versions, setVersions] = useState<PostVersion[]>([]);
  const [error, setError] = useState<string>("");
  useEffect(() => {
    if (props.postId.length === 0) {
      setId("");
      setTitle("");
      setSummary("");
      setSlug("");
      setContentMd("");
      setTagsText("");
      return;
    }
    postsApi
      .get(props.postId)
      .then((found: PostWithContent): void => {
        setId(found.post.id);
        setTitle(found.post.title);
        setSummary(found.post.summary);
        setSlug(found.post.slug);
        setContentMd(found.content.content_md);
        setTagsText(readTags(found.content.frontmatter_json).join(", "));
      })
      .catch((e: unknown): void => setError(errorText(e, "加载失败")));
    postsApi
      .versions(props.postId)
      .then(setVersions)
      .catch((): void => setVersions([]));
  }, [props.postId]);


  /**
   * 汇总本次要提交的字段。
   *
   * 必须显式回传 tags：服务端把缺省的 tags 视为空数组并覆盖 frontmatter.tags，
   * 不回传就会出现「保存一次清空一次标签」。slug 只在用户填写时提交，
   * 空串不可提交，否则每次都生成新的 post-xxxxxxxx 使旧链接失效。
   */
  const draftPayload = (): { tags: string[]; slug: string | undefined } => ({
    tags: tagsText
      .split(",")
      .map((item: string): string => item.trim())
      .filter((item: string): boolean => item.length > 0),
    slug: slug.trim().length > 0 ? slug.trim() : undefined,
  });

  /**
   * 保存当前编辑内容。
   */
  const save = async (): Promise<void> => {
    const payload = draftPayload();
    try {
      const saved = await editorApi.save({
        id: id || undefined,
        title,
        summary,
        slug: payload.slug,
        contentMd,
        tags: payload.tags,
        changeNote,
      });
      setId(saved.id);
      if (saved.slug !== undefined) {
        setSlug(saved.slug);
      }
      setMessage("已保存");
      window.history.replaceState(null, "", `#/editor?id=${encodeURIComponent(saved.id)}`);
    } catch (e) {
      setError(errorText(e, "保存失败"));
    }
  };

  /**
   * 保存后发布当前文章。
   */
  const publish = async (): Promise<void> => {
    try {
      const payload = draftPayload();
      const saved = await editorApi.save({
        id: id || undefined,
        title,
        summary,
        slug: payload.slug,
        contentMd,
        tags: payload.tags,
        changeNote,
      });
      setId(saved.id);
      if (saved.slug !== undefined) {
        setSlug(saved.slug);
      }
      await editorApi.publish(saved.id, "publish");
      setMessage("已发布，发布后任务已入队");
    } catch (e) {
      setError(errorText(e, "发布失败"));
    }
  };

  /**
   * 获取签名预览 URL 并在新窗口打开。
   */
  const preview = async (): Promise<void> => {
    try {
      const payload = draftPayload();
      const saved = await editorApi.save({
        id: id || undefined,
        title,
        summary,
        slug: payload.slug,
        contentMd,
        tags: payload.tags,
        changeNote,
      });
      setId(saved.id);
      if (saved.slug !== undefined) {
        setSlug(saved.slug);
      }
      const data = await editorApi.preview(saved.id, saved.slug);
      window.open(data.url, "_blank", "noopener");
    } catch (e) {
      setError(errorText(e, "预览失败"));
    }
  };

  /**
   * 回退到指定版本；回退会生成一条新版本，不删除历史。
   *
   * @param versionId 目标版本 ID。
   */
  const restore = async (versionId: string): Promise<void> => {
    if (!window.confirm("回退会用该版本覆盖当前正文，并生成一条新的版本记录。确认继续？")) {
      return;
    }
    try {
      const post = await postsApi.restore(id, versionId);
      const found = await postsApi.get(post.id);
      setContentMd(found.content.content_md);
      setTagsText(readTags(found.content.frontmatter_json).join(", "));
      setVersions(await postsApi.versions(post.id));
      setMessage("已回退，可继续编辑或再次发布");
      setError("");
    } catch (e) {
      setError(errorText(e, "回退失败"));
    }
  };

  /**
   * 判断当前编辑内容是否尚未保存。
   *
   * 编辑器没有自动保存，离开前需要提示，否则一次误点导航就会丢掉正文。
   *
   * @returns 存在未保存修改时返回 true。
   */
  const isDirty = (): boolean =>
    message !== "已保存" && message !== "已发布，发布后任务已入队" && (contentMd.length > 0 || title.length > 0);

  return (
    <section>
      <div className="toolbar">
        <h2>{id.length > 0 ? "编辑文章" : "新建文章"}</h2>
        <a
          href="#/posts"
          onClick={(event): void => {
            if (isDirty() && !window.confirm("当前修改尚未保存，离开将丢失这些内容。仍要离开？")) {
              event.preventDefault();
            }
          }}
        >
          返回列表
        </a>
        <button type="button" onClick={(): void => { void save(); }}>保存</button>
        <button type="button" onClick={(): void => { void preview(); }}>预览</button>
        <button type="button" onClick={(): void => { void publish(); }}>发布</button>
      </div>
      {message.length > 0 && <p className="notice">{message}</p>}
      <ErrorBox message={error} />
      <label>标题 <input value={title} onChange={(e): void => setTitle(e.target.value)} /></label>
      <label>摘要 <input value={summary} onChange={(e): void => setSummary(e.target.value)} /></label>
      <label>slug <input value={slug} placeholder="留空则由标题生成，发布后改动会使旧链接失效" onChange={(e): void => setSlug(e.target.value)} /></label>
      <label>标签 <input value={tagsText} placeholder="多个标签用逗号分隔" onChange={(e): void => setTagsText(e.target.value)} /></label>
      <label>变更说明 <input value={changeNote} onChange={(e): void => setChangeNote(e.target.value)} /></label>
      <label>
        Markdown 正文
        <textarea
          value={contentMd}
          onChange={(e): void => setContentMd(e.target.value)}
          rows={20}
          cols={100}
        />
      </label>
      {versions.length > 0 && (
        <div>
          <h3>版本历史</h3>
          <ul>
            {versions.map((version: PostVersion): JSX.Element => (
              <li key={version.id}>
                <code>{version.created_at}</code> {version.change_note.length > 0 ? version.change_note : "（无变更说明）"}
                <button type="button" onClick={(): void => { void restore(version.id); }}>
                  回退到此版本
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
