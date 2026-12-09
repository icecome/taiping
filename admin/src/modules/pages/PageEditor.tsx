/** 特殊页面编辑器：Markdown 编辑、状态切换、导航开关、前台预览链接。 */

import { useEffect, useState } from "react";
import { errorText, pagesApi } from "../../api";
import { ErrorAlert, Field } from "../../ui/components";
import { previewHtml } from "../../ui/markdown-preview";
import { toast } from "../../ui/toast";
import type { PageRecord } from "../../types";

/** 编辑器属性。 */
interface PageEditorProps {
  /** 页面 ID；为空表示新建。 */
  pageId: string;
}

/** 特殊页面编辑器组件。 */
export function PageEditor(props: PageEditorProps): JSX.Element {
  const [id, setId] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [slug, setSlug] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [contentMd, setContentMd] = useState<string>("");
  const [status, setStatus] = useState<"draft" | "published" | "archived">("draft");
  const [showInNav, setShowInNav] = useState<boolean>(false);
  const [allowComments, setAllowComments] = useState<boolean>(false);
  const [loadedSlug, setLoadedSlug] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [showPreview, setShowPreview] = useState<boolean>(true);

  useEffect((): void => {
    if (props.pageId.length === 0) {
      setId("");
      setTitle("");
      setSlug("");
      setSummary("");
      setContentMd("");
      setStatus("draft");
      setShowInNav(false);
      setAllowComments(false);
      return;
    }
    pagesApi
      .get(props.pageId)
      .then((found: PageRecord): void => {
        setId(found.id);
        setTitle(found.title);
        setSlug(found.slug);
        setLoadedSlug(found.slug);
        setSummary(found.summary);
        setContentMd(found.content_md);
        setStatus(found.status);
        setShowInNav(found.show_in_nav === 1);
        setAllowComments(found.allow_comments === 1);
      })
      .catch((e: unknown): void => setError(errorText(e, "加载失败")));
  }, [props.pageId]);

  /** 保存页面；新建时插入后跳转到编辑路由。 */
  const save = async (nextStatus?: "draft" | "published" | "archived"): Promise<void> => {
    const targetStatus = nextStatus ?? status;
    setError("");
    try {
      if (id.length === 0) {
        const created = await pagesApi.create({ title, slug, summary, contentMd });
        setId(created.id);
        setSlug(created.slug);
        setLoadedSlug(created.slug);
        if (targetStatus !== "draft" || showInNav || allowComments) {
          await pagesApi.update(created.id, { status: targetStatus, showInNav, allowComments });
        }
        window.history.replaceState(null, "", `#/pages/edit?id=${encodeURIComponent(created.id)}`);
        setStatus(targetStatus);
        toast("ok", "已创建");
        return;
      }
      const updated = await pagesApi.update(id, {
        title,
        slug,
        summary,
        contentMd,
        status: targetStatus,
        showInNav,
        allowComments,
      });
      setSlug(updated.slug);
      setLoadedSlug(updated.slug);
      setStatus(updated.status);
      toast("ok", targetStatus === "published" ? "已发布" : "已保存");
    } catch (e) {
      setError(errorText(e, "保存失败"));
    }
  };

  return (
    <section>
      <div className="page-head">
        <div className="page-head__text">
          <h1>{id.length > 0 ? "编辑页面" : "新建页面"}</h1>
          <p>特殊页面（关于、友链、隐私政策等），内容以 Markdown 保存</p>
        </div>
        <div className="page-head__actions">
          <a className="ui-btn" href="#/pages">返回列表</a>
          {loadedSlug.length > 0 && status === "published" ? (
            <a
              className="ui-btn"
              href={`/p/${encodeURIComponent(loadedSlug)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              前台查看
            </a>
          ) : null}
          <button type="button" className="ui-btn" onClick={(): void => { void save(); }}>保存</button>
          <button type="button" className="ui-btn" onClick={(): void => setShowPreview(!showPreview)}>
            {showPreview ? "隐藏实时预览" : "显示实时预览"}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--primary"
            onClick={(): void => { void save("published"); }}
          >
            发布
          </button>
        </div>
      </div>
      <ErrorAlert message={error} />

      <div className="ui-card">
        <div className="ui-card__header"><h2>页面信息</h2></div>
        <div className="ui-card__body">
          <div className="ui-grid">
            <Field label="标题" htmlFor="page-title">
              <input id="page-title" className="ui-input" value={title} onChange={(e): void => setTitle(e.target.value)} />
            </Field>
            <Field label="slug" htmlFor="page-slug" hint="留空则按标题生成；发布后改动会使旧链接失效">
              <input
                id="page-slug"
                className="ui-input mono"
                value={slug}
                placeholder="如 about"
                onChange={(e): void => setSlug(e.target.value)}
              />
            </Field>
          </div>
          <Field label="摘要" htmlFor="page-summary">
            <input id="page-summary" className="ui-input" value={summary} onChange={(e): void => setSummary(e.target.value)} />
          </Field>
          <div className="ui-ops-row">
            <label className="ui-switch">
              <input type="checkbox" checked={showInNav} onChange={(e): void => setShowInNav(e.target.checked)} />
              显示在站点导航
            </label>
            <label className="ui-switch">
              <input type="checkbox" checked={allowComments} onChange={(e): void => setAllowComments(e.target.checked)} />
              允许评论
            </label>
          </div>
        </div>
      </div>

      <div className="ui-card">
        <div className="ui-card__header">
          <h2>Markdown 正文</h2>
          <span className="ui-field__hint">关于、友链、隐私政策这类固定页内容</span>
        </div>
        <div className="ui-card__body">
          <div className="editor-split">
            <div className="editor-pane">
              <label className="ui-field__hint" htmlFor="page-content">编辑</label>
              <textarea
                id="page-content"
                className="ui-textarea mono editor-textarea"
                value={contentMd}
                onChange={(e): void => setContentMd(e.target.value)}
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
    </section>
  );
}
