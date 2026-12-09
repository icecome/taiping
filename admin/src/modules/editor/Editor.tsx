/** Markdown 编辑器：工具栏、图片插入、实时预览、发布预检、版本回退与离开拦截。 */

import { useCallback, useEffect, useRef, useState } from "react";
import { editorApi, errorText, jobsApi, mediaApi, postsApi } from "../../api";
import { Banner, ConfirmDialog, ErrorAlert, Field } from "../../ui/components";
import { previewHtml } from "../../ui/markdown-preview";
import { toast } from "../../ui/toast";
import type { PostVersion, PostWithContent } from "../../types";

/** 自动保存节流间隔（毫秒）。 */
const AUTOSAVE_DELAY_MS = 2500;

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
  const [versions, setVersions] = useState<PostVersion[]>([]);
  const [error, setError] = useState<string>("");
  const [dirty, setDirty] = useState<boolean>(false);
  /** 待确认的离开目标 hash；非 null 时弹「未保存」确认框。 */
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  /** 待确认回退的版本 ID；非 null 时弹「版本回退」确认框。 */
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [autoSaving, setAutoSaving] = useState<boolean>(false);
  const [showPreview, setShowPreview] = useState<boolean>(true);
  const [preflightIssues, setPreflightIssues] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autosaveTimer = useRef<number | null>(null);

  useEffect((): void => {
    if (props.postId.length === 0) {
      setId("");
      setTitle("");
      setSummary("");
      setSlug("");
      setContentMd("");
      setTagsText("");
      setChangeNote("");
      setDirty(false);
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
        setDirty(false);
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
   *
   * @returns 提交载荷。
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
   *
   * @param silent 为 true 时用于自动保存，不改变主提示文案。
   * @returns 保存后的文章 ID。
   */
  const save = useCallback(async (silent: boolean): Promise<string> => {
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
    setDirty(false);
    // 自动保存不打扰用户（静默）；手动保存给一条确认提示。
    if (!silent) {
      toast("ok", "已保存");
    }
    window.history.replaceState(null, "", `#/editor?id=${encodeURIComponent(saved.id)}`);
    return saved.id;
  }, [changeNote, contentMd, id, slug, summary, title, tagsText]);

  /** 自动保存：内容或标题变化后延迟触发，节流期内只保留最后一次。 */
  useEffect((): (() => void) => {
    if (!dirty) {
      return (): void => undefined;
    }
    if (autosaveTimer.current !== null) {
      window.clearTimeout(autosaveTimer.current);
    }
    autosaveTimer.current = window.setTimeout((): void => {
      setAutoSaving(true);
      void save(true)
        .catch((e: unknown): void => setError(errorText(e, "自动保存失败")))
        .finally((): void => setAutoSaving(false));
    }, AUTOSAVE_DELAY_MS);
    return (): void => {
      if (autosaveTimer.current !== null) {
        window.clearTimeout(autosaveTimer.current);
      }
    };
  }, [dirty, title, contentMd, summary, slug, tagsText, changeNote, save]);

  /** 标记为有未保存修改。 */
  const markDirty = (): void => {
    setDirty(true);
  };

  /** 保存后发布；发布前先跑预检，有问题时提示但不阻断。 */
  const publish = async (): Promise<void> => {
    try {
      setPreflightIssues([]);
      const savedId: string = await save(false);
      const check = await jobsApi.preflight(savedId);
      if (!check.ok) {
        setPreflightIssues(check.issues);
      }
      await editorApi.publish(savedId, "publish");
      toast(
        "ok",
        check.ok
          ? "已发布，发布任务已入队"
          : `已发布，但存在待确认项：${check.issues.join("；")}`,
      );
    } catch (e) {
      setError(errorText(e, "发布失败"));
    }
  };

  /** 获取签名预览 URL 并在新窗口打开。 */
  const preview = async (): Promise<void> => {
    try {
      const savedId: string = await save(false);
      const data = await editorApi.preview(savedId, slug);
      window.open(data.url, "_blank", "noopener");
    } catch (e) {
      setError(errorText(e, "预览失败"));
    }
  };

  /**
   * 在光标处插入文本片段。
   *
   * @param before 前置标记。
   * @param after 后置标记。
   * @param placeholder 无选中内容时的占位文本。
   */
  const wrapSelection = (before: string, after: string, placeholder: string): void => {
    const textarea = textareaRef.current;
    if (textarea === null) {
      return;
    }
    const start: number = textarea.selectionStart;
    const end: number = textarea.selectionEnd;
    const selected: string = contentMd.slice(start, end);
    const body: string = selected.length > 0 ? selected : placeholder;
    const next: string = `${contentMd.slice(0, start)}${before}${body}${after}${contentMd.slice(end)}`;
    setContentMd(next);
    markDirty();
  };

  /**
   * 上传图片并插入稳定 URL。
   *
   * @param file 选择的图片。
   */
  const insertImage = async (file: File | undefined): Promise<void> => {
    if (file === undefined) {
      return;
    }
    setError("");
    try {
      const result = await mediaApi.upload(file, id.length > 0 ? id : undefined);
      const altText: string = file.name.replace(/\.[^.]+$/, "");
      setContentMd((previous: string): string => `${previous}\n\n![${altText}](${result.url})\n`);
      markDirty();
      toast("ok", `图片已插入：${result.url}`);
    } catch (e) {
      setError(errorText(e, "插入图片失败"));
    }
  };

  /**
   * 回退到指定版本；回退会生成一条新版本，不删除历史。
   *
   * @param versionId 目标版本 ID。
   */
  const restore = async (versionId: string): Promise<void> => {
    setPendingRestore(null);
    try {
      const post = await postsApi.restore(id, versionId);
      const found = await postsApi.get(post.id);
      setContentMd(found.content.content_md);
      setTagsText(readTags(found.content.frontmatter_json).join(", "));
      setVersions(await postsApi.versions(post.id));
      setDirty(false);
      toast("ok", "已回退，可继续编辑或再次发布");
      setError("");
    } catch (e) {
      setError(errorText(e, "回退失败"));
    }
  };

  /**
   * 判断当前编辑内容是否尚未保存。
   *
   * @returns 存在未保存修改时返回 true。
   */
  const isDirty = (): boolean => dirty;

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>{id.length > 0 ? "编辑文章" : "新建文章"}</h1>
          <p>
            {autoSaving
              ? "自动保存中…"
              : !dirty && id.length > 0
                ? "已同步"
                : "有未保存的修改"}
          </p>
        </div>
        <div className="page-head__actions">
          <a
            className="ui-btn"
            href="#/posts"
            onClick={(event): void => {
              // 未保存时弹确认对话框；确认前阻止跳转。
              if (isDirty()) {
                event.preventDefault();
                setPendingNav("#/posts");
              }
            }}
          >
            返回列表
          </a>
          <button
            type="button"
            className="ui-btn"
            onClick={(): void => { void save(false).catch((e: unknown): void => setError(errorText(e, "保存失败"))); }}
          >
            保存
          </button>
          <button type="button" className="ui-btn" onClick={(): void => { void preview(); }}>预览</button>
          <button type="button" className="ui-btn" onClick={(): void => setShowPreview(!showPreview)}>
            {showPreview ? "隐藏实时预览" : "显示实时预览"}
          </button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={(): void => { void publish(); }}>
            发布
          </button>
        </div>
      </div>
      {preflightIssues.length > 0 && (
        <Banner tone="warn">发布预检：{preflightIssues.join("；")}</Banner>
      )}
      <ErrorAlert message={error} />

      <div className="ui-card">
        <div className="ui-card__header"><h2>文章信息</h2></div>
        <div className="ui-card__body">
          <div className="ui-grid">
            <Field label="标题" htmlFor="editor-title">
              <input
                id="editor-title"
                className="ui-input"
                value={title}
                onChange={(e): void => { setTitle(e.target.value); markDirty(); }}
              />
            </Field>
            <Field label="slug" htmlFor="editor-slug" hint="留空则由标题生成，发布后改动会使旧链接失效">
              <input
                id="editor-slug"
                className="ui-input mono"
                value={slug}
                placeholder="留空自动生成"
                onChange={(e): void => { setSlug(e.target.value); markDirty(); }}
              />
            </Field>
            <Field label="摘要" htmlFor="editor-summary">
              <input
                id="editor-summary"
                className="ui-input"
                value={summary}
                onChange={(e): void => { setSummary(e.target.value); markDirty(); }}
              />
            </Field>
            <Field label="标签" htmlFor="editor-tags" hint="多个标签用逗号分隔">
              <input
                id="editor-tags"
                className="ui-input"
                value={tagsText}
                placeholder="如 技术, 随笔"
                onChange={(e): void => { setTagsText(e.target.value); markDirty(); }}
              />
            </Field>
          </div>
          <Field label="变更说明" htmlFor="editor-change-note">
            <input
              id="editor-change-note"
              className="ui-input"
              value={changeNote}
              placeholder="本次修改的简要说明（可选）"
              onChange={(e): void => { setChangeNote(e.target.value); markDirty(); }}
            />
          </Field>
        </div>
      </div>

      <div className="ui-card">
        <div className="ui-card__header">
          <h2>Markdown 正文</h2>
          <span className="ui-field__hint">正文以 Markdown 保存，发布后由服务端渲染</span>
        </div>
        <div className="ui-card__body">
          <div className="ui-toolbar" role="toolbar" aria-label="Markdown 格式">
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("**", "**", "粗体")}>粗体</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("*", "*", "斜体")}>斜体</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("`", "`", "代码")}>行内代码</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("[", "](https://example.com)", "链接文字")}>链接</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("\n## ", "\n", "小节标题")}>标题</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("\n- ", "\n", "列表项")}>列表</button>
            <button type="button" className="ui-btn ui-btn--sm" onClick={(): void => wrapSelection("\n```\n", "\n```\n", "代码")}>代码块</button>
            <label className="ui-btn ui-btn--sm" htmlFor="editor-image">
              插入图片
              <input
                id="editor-image"
                type="file"
                className="ui-visually-hidden"
                accept="image/png,image/jpeg,image/gif,image/webp"
                onChange={(e): void => { void insertImage(e.target.files?.[0]); }}
              />
            </label>
          </div>

          <div className="editor-split">
            <div className="editor-pane">
              <label className="ui-field__hint" htmlFor="editor-content">编辑</label>
              <textarea
                id="editor-content"
                ref={textareaRef}
                className="ui-textarea mono editor-textarea"
                value={contentMd}
                placeholder="在这里撰写 Markdown 正文…"
                onChange={(e): void => { setContentMd(e.target.value); markDirty(); }}
              />
            </div>
            {showPreview && (
              <div className="editor-preview">
                <h3>实时预览</h3>
                <div dangerouslySetInnerHTML={{ __html: previewHtml(contentMd) }} />
              </div>
            )}
          </div>
        </div>
      </div>

      {versions.length > 0 && (
        <div className="ui-card">
          <div className="ui-card__header"><h2>版本历史</h2></div>
          <div className="ui-card__body">
          <ul className="ui-version-list">
            {versions.map((version: PostVersion): JSX.Element => (
              <li key={version.id}>
                <code>{version.created_at}</code> {version.change_note.length > 0 ? version.change_note : "（无变更说明）"}
                <button
                  type="button"
                  className="ui-btn ui-btn--plain"
                  onClick={(): void => setPendingRestore(version.id)}
                >
                  回退到此版本
                </button>
              </li>
            ))}
          </ul>
          </div>
        </div>
      )}

      {/* 未保存离开确认：替代 window.confirm，原生 dialog 自带焦点陷阱与 Esc */}
      <ConfirmDialog
        open={pendingNav !== null}
        title="离开编辑器"
        description="当前修改尚未保存，离开将丢失这些内容。仍要离开？"
        confirmLabel="仍然离开"
        danger
        onCancel={(): void => setPendingNav(null)}
        onConfirm={(): void => {
          const target: string = pendingNav ?? "#/posts";
          setPendingNav(null);
          window.location.hash = target;
        }}
      />

      {/* 版本回退确认 */}
      <ConfirmDialog
        open={pendingRestore !== null}
        title="回退到该版本"
        description="回退会用该版本覆盖当前正文，并生成一条新的版本记录；历史版本不会被删除。确认继续？"
        confirmLabel="确认回退"
        danger
        onCancel={(): void => setPendingRestore(null)}
        onConfirm={(): void => {
          if (pendingRestore !== null) void restore(pendingRestore);
        }}
      />
    </section>
  );
}
