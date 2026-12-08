/** 管理端 TypeScript 类型定义：与 Worker 端 src/types.ts 的数据契约保持一致。 */

/** 文章生命周期状态。 */
export type PostStatus = "draft" | "published" | "archived";

/** 文章记录。 */
export interface Post {
  id: string;
  slug: string;
  status: PostStatus;
  title: string;
  summary: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  current_version_id: string | null;
}

/** 文章内容。 */
export interface PostContent {
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  rendered_html: string;
  updated_at: string;
}

/** 文章与内容组合，编辑页使用。 */
export interface PostWithContent {
  post: Post;
  content: PostContent;
}

/** 文章版本。 */
export interface PostVersion {
  id: string;
  post_id: string;
  content_md: string;
  frontmatter_json: string;
  change_note: string;
  created_at: string;
}

/** 留言状态。 */
export type CommentStatus = "pending" | "approved" | "spam" | "deleted";

/** 留言记录。 */
export interface Comment {
  id: string;
  post_id: string;
  parent_id: string | null;
  author_name: string;
  author_email: string;
  content: string;
  status: CommentStatus;
  created_at: string;
}

/** 按天访问趋势。 */
export interface DailyCount {
  day: string;
  count: number;
}

/** 访问统计概览。 */
export interface AnalyticsSummary {
  days: DailyCount[];
  topPaths: Array<{ path: string; count: number }>;
  referers: Array<{ referer: string; count: number }>;
  devices: Array<{ device: string; count: number }>;
  countries: Array<{ country: string; count: number }>;
  uv: DailyCount[];
  rangeDays: number;
  totals: { pv: number; uv: number; days: number };
}

/** 媒体资产。 */
export interface MediaAsset {
  id: string;
  hash: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  caption: string;
  created_at: string;
}

/** 媒体位置。 */
export interface MediaLocation {
  id: string;
  asset_id: string;
  provider: string;
  provider_key: string;
  public_url: string;
  role: string;
  health: string;
  last_checked_at: string | null;
}

/** 媒体列表响应数据。 */
export interface MediaListData {
  assets: MediaAsset[];
  locations: MediaLocation[];
}

/** 模块开关设置。 */
export interface ModulesSettings {
  comments: { enabled: boolean; reviewMode: string };
  analytics: { enabled: boolean };
}

/** 站点信息设置。 */
export interface SiteSettings {
  name: string;
  description: string;
  origin: string;
}

/** 媒体设置；密钥字段只显示状态占位文案。 */
export interface MediaSettings {
  defaultProvider: string;
  fallbackProviders: string[];
  secrets: Record<string, string>;
  note: string;
}

/** 编辑器保存输入。 */
export interface EditorSaveInput {
  id?: string;
  title: string;
  summary?: string;
  slug?: string;
  contentMd: string;
  frontmatter?: Record<string, unknown>;
  tags?: string[];
  changeNote?: string;
}

/** 预览 URL 响应。 */
export interface PreviewData {
  relativeUrl: string;
  url: string;
}

/** 特殊页面状态。 */
export type PageStatus = "draft" | "published" | "archived";

/** 特殊页面记录。 */
export interface PageRecord {
  id: string;
  slug: string;
  title: string;
  content_md: string;
  rendered_html: string;
  status: PageStatus;
  summary: string;
  show_in_nav: number;
  nav_order: number;
  allow_comments: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 导航项。 */
export interface NavItem {
  id: string;
  label: string;
  target: string;
  kind: "page" | "link";
  sort_order: number;
  is_external: number;
  visible: number;
  created_at: string;
}

/** 仪表盘汇总。 */
export interface DashboardData {
  posts: { draft: number; published: number; archived: number };
  comments: { pending: number; approved: number };
  media: { total: number };
  pages: { draft: number; published: number };
  jobs: Array<{ status: string; total: number }>;
  backups: Array<{ id: string; r2_key: string; kind: string; created_at: string }>;
  providers: Array<{ provider: string; healthy: boolean }>;
  recentPosts: Array<{ id: string; title: string; status: string; updated_at: string }>;
  recentComments: Array<{ id: string; author_name: string; content: string; status: string; created_at: string }>;
}

/** 发布任务。 */
export interface PublishJob {
  id: string;
  post_id: string;
  kind: string;
  status: string;
  attempts: number;
  created_at: string;
  updated_at: string;
  title: string | null;
}

/** 发布预检结果。 */
export interface PreflightResult {
  ok: boolean;
  issues: string[];
}

/** 媒体资产；与后端 media_assets 行一致。 */
export interface MediaAssetRow extends MediaAsset {
  post_id?: string | null;
}

/** 媒体位置；含 provider 健康与角色。 */
export interface MediaLocationRow extends MediaLocation {
  provider: string;
  role: string;
  health: string;
  last_checked_at: string | null;
}

/** 媒体列表响应（带位置）。 */
export interface MediaListResult {
  assets: MediaAssetRow[];
  locations: MediaLocationRow[];
}

/** 分页响应包络。 */
export interface Paged<T> {
  items: T[];
  total: number;
  page?: number;
  pageSize?: number;
}
