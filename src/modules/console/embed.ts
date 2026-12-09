/**
 * 内置模块前台嵌入工具。
 *
 * ArticlePage 预留 <div id="comments"></div> 与 <span data-analytics></span> 两个锚点。
 * 本模块用纯字符串把留言列表/表单与统计 beacon 注入锚点，由公开路由按模块开关
 * 选择性调用；模块停用时路由跳过注入，锚点保持为空。
 */

import { escapeHtml } from "../../render/shared";
import type { Comment } from "../../types";

/** 留言占位锚点。 */
const COMMENTS_ANCHOR: string = '<div id="comments"></div>';
/** 统计占位锚点。 */
const ANALYTICS_ANCHOR: string = '<span data-analytics></span>';

/** 留言表单提交脚本：同源 fetch，成功后回到审核提示。 */
const COMMENT_SUBMIT_SCRIPT: string =
  '<script>(function(){' +
  'var f=document.querySelector("form.comment-form");' +
  'if(!f)return;' +
  'var s=f.querySelector(".form-status");' +
  'f.addEventListener("submit",function(e){' +
  'e.preventDefault();' +
  'var body={postId:f.getAttribute("data-post-id"),' +
  'authorName:f.authorName.value,authorEmail:f.authorEmail.value,content:f.content.value};' +
  'fetch("/api/comments",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})' +
  '.then(function(r){return r.json();})' +
  '.then(function(d){s.textContent=d.code===0?"留言已提交，审核通过后会显示。":(d.message||"提交失败");})' +
  '.catch(function(){s.textContent="提交失败，请稍后再试。";});' +
  '});})();</script>';

/**
 * 构造单条留言的 HTML。
 *
 * @param comment 留言对象。
 * @returns HTML 片段。
 */
function renderComment(comment: Comment): string {
  return (
    '<li class="comment">' +
    `<strong>${escapeHtml(comment.author_name)}</strong>` +
    `<time>${escapeHtml(comment.created_at)}</time>` +
    `<p>${escapeHtml(comment.content)}</p>` +
    "</li>"
  );
}

/**
 * 把留言列表 HTML 注入文章页的留言锚点。
 *
 * @param postId 文章 ID，写入 data-post-id 供前端提交使用。
 * @param comments 已审核的留言数组。
 * @param html 待注入的页面 HTML。
 * @returns 注入后的 HTML；未找到锚点时原样返回。
 */
export function injectCommentsHtml(postId: string, comments: Comment[], html: string): string {
  if (!html.includes(COMMENTS_ANCHOR)) {
    return html;
  }
  const items: string = comments.length > 0
    ? `<ul class="comment-list">${comments.map(renderComment).join("")}</ul>`
    : '<p class="empty">还没有留言。</p>';
  const section: string =
    `<section id="comments" data-post-id="${escapeHtml(postId)}">` +
    '<h2>留言</h2>' +
    items +
    commentsFormHtml(postId) +
    "</section>";
  return html.replace(COMMENTS_ANCHOR, section);
}

/**
 * 把统计 beacon 脚本注入文章页的统计锚点。
 *
 * @param html 待注入的页面 HTML。
 * @returns 注入后的 HTML；未找到锚点时原样返回。
 */
export function injectAnalyticsTag(html: string): string {
  if (!html.includes(ANALYTICS_ANCHOR)) {
    return html;
  }
  const script: string =
    '<script>' +
    "(function(){" +
    // 匿名访客 ID：此前脚本只读 cf_blog_visitor 却无人写入，导致 visitorId 恒空、UV 去重失效。
    // 这里在首次访问时生成并写入同源 Cookie，后续请求保持稳定，链路闭合。
    "var m=document.cookie.match(/(?:^|; )cf_blog_visitor=([^;]+)/);" +
    "var v=m?m[1]:'';" +
    "if(!v){v=(typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(36).slice(2));" +
    // 生成的 ID 只含 URL 安全字符，无需编码写入；读回后再 encode 一次用于 query。
    "document.cookie='cf_blog_visitor='+v+'; Path=/; Max-Age=31536000; SameSite=Lax';}" +
    "var p=encodeURIComponent(location.pathname);" +
    "var r=encodeURIComponent(document.referrer||'');" +
    "var u=encodeURIComponent(navigator.userAgent);" +
    "var d=new Image();d.src='/api/analytics/track?path='+p+'&referer='+r+'&userAgent='+u+'&visitorId='+encodeURIComponent(v);" +
    "})();" +
    "</script>";
  return html.replace(ANALYTICS_ANCHOR, script);
}

/**
 * 生成留言提交表单 HTML，供前台在留言区下方追加。
 *
 * @param postId 文章 ID。
 * @returns 表单 HTML 片段。
 */
export function commentsFormHtml(postId: string): string {
  return (
    `<form class="comment-form" data-post-id="${escapeHtml(postId)}">` +
    '<label for="comment-author">称呼</label>' +
    '<input id="comment-author" name="authorName" required />' +
    '<label for="comment-email">邮箱（不公开）</label>' +
    '<input id="comment-email" name="authorEmail" type="email" />' +
    '<label for="comment-content">留言内容</label>' +
    '<textarea id="comment-content" name="content" required></textarea>' +
    '<button type="submit">提交留言</button>' +
    '<p class="form-status" role="status"></p>' +
    "</form>" +
    COMMENT_SUBMIT_SCRIPT
  );
}
