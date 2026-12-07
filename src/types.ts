/**
 * 全局环境变量与核心数据模型定义。
 *
 * 本文件是数据契约的唯一来源：Worker 入口、服务层与后续路由层都从这里导入类型，
 * 以避免跨模块的字段漂移。所有时间字段均以 ISO-8601 UTC 字符串表示。
 */

/** Cloudflare Worker 绑定的环境变量（vars 与 secrets）。 */
export interface Env {
  /** D1 数据库：内容真源。 */
  DB: D1Database;
  /** KV 命名空间：配置缓存、页面缓存与健康状态。 */
  KV: KVNamespace;
  /** R2 存储桶：Markdown 导出、备份与媒体镜像。 */
  BUCKET: R2Bucket;
  /** 发布后任务队列。 */
  PUBLISH_QUEUE: Queue<PublishJob>;
  /** 静态资源绑定（管理端 SPA 构建产物）；未配置时为 undefined。 */
  ASSETS?: Fetcher;

  /** 站点名称（非敏感变量）。 */
  SITE_NAME: string;
  /** 站点描述（非敏感变量）。 */
  SITE_DESCRIPTION: string;
  /** 站点公开原点（非敏感变量）。 */
  SITE_ORIGIN: string;
  /** 默认媒体后端，例如 github。 */
  DEFAULT_PROVIDER: string;
  /** 每页文章数；wrangler 将 vars 暴露为字符串。 */
  POSTS_PER_PAGE: string;
  /** 评论模块开关字符串，"false" 表示关闭。 */
  COMMENTS_ENABLED: string;
  /** 统计模块开关字符串，"false" 表示关闭。 */
  ANALYTICS_ENABLED: string;

  /** GitHub 图床访问令牌。 */
  GITHUB_TOKEN: string;
  /** GitHub 图床仓库，格式 owner/repo；占位 __CHANGE_ME__/owner/repo。 */
  GITHUB_REPO: string;
  /** GitHub 图床分支，默认 main。 */
  GITHUB_BRANCH: string;
  /** GitHub 图床仓库内路径前缀，默认 media。 */
  GITHUB_PATH_PREFIX: string;
  /** GitHub 图床公开 URL 前缀，例如 https://example.invalid/media。 */
  GITHUB_PUBLIC_BASE_URL: string;
  /** R2 媒体公开访问前缀。 */
  R2_PUBLIC_URL: string;
  /** R2 媒体公开访问前缀（G3 适配器标准名，与 R2_PUBLIC_URL 二选一）。 */
  R2_PUBLIC_BASE_URL: string;
  /** S3 兼容端点。 */
  S3_ENDPOINT: string;
  /** S3 存储桶名。 */
  S3_BUCKET: string;
  /** S3 区域，默认 auto。 */
  S3_REGION: string;
  /** S3 访问密钥 ID。 */
  S3_ACCESS_KEY_ID: string;
  /** S3 秘密访问密钥。 */
  S3_SECRET_ACCESS_KEY: string;
  /** 草稿预览签名密钥。 */
  PREVIEW_SIGNING_SECRET: string;
  /** 管理会话签名密钥（G4 标准名）。 */
  SESSION_SECRET: string;
  /** 管理员登录口令哈希：十六进制 SHA-256(salt + password)，未配置时禁止登录。 */
  ADMIN_PASSWORD_HASH: string;
  /** 管理员登录口令盐值。 */
  ADMIN_PASSWORD_SALT: string;
  /** 运行环境标识；development 才允许鉴权绕过。 */
  ENVIRONMENT: string;
}

/** 文章生命周期状态。 */
export type PostStatus = "draft" | "published" | "archived";

/** 文章主表记录。 */
export interface Post {
  /** 稳定唯一标识。 */
  id: string;
  /** URL 友好标识，全表唯一。 */
  slug: string;
  /** 当前生命周期状态。 */
  status: PostStatus;
  /** 文章标题。 */
  title: string;
  /** 文章摘要。 */
  summary: string;
  /** 发布时间；草稿为 null。 */
  published_at: string | null;
  /** 创建时间。 */
  created_at: string;
  /** 最后更新时间。 */
  updated_at: string;
  /** 当前生效版本 ID；尚无版本时为 null。 */
  current_version_id: string | null;
}

/** 文章当前正文（与 posts 一对一）。 */
export interface PostContent {
  /** 所属文章 ID。 */
  post_id: string;
  /** Markdown 原文，内容真源表达。 */
  content_md: string;
  /** 由 frontmatter 解析得到的 JSON 字符串。 */
  frontmatter_json: string;
  /** 预渲染的 HTML 缓存。 */
  rendered_html: string;
  /** 最后更新时间。 */
  updated_at: string;
}

/** 文章版本快照。 */
export interface PostVersion {
  /** 版本 ID。 */
  id: string;
  /** 所属文章 ID。 */
  post_id: string;
  /** 该版本的 Markdown 原文。 */
  content_md: string;
  /** 该版本的 frontmatter JSON 字符串。 */
  frontmatter_json: string;
  /** 保存时填写的变更说明。 */
  change_note: string;
  /** 版本创建时间。 */
  created_at: string;
}

/** 设置表配置键常量。D1 settings 为真源，KV 缓存读取结果。 */
export const CONFIG_KEYS = {
  MODULES_COMMENTS_ENABLED: "modules.comments.enabled",
  MODULES_COMMENTS_REVIEW_MODE: "modules.comments.review_mode",
  MODULES_ANALYTICS_ENABLED: "modules.analytics.enabled",
  MEDIA_DEFAULT_PROVIDER: "media.default_provider",
  MEDIA_FALLBACK_PROVIDERS: "media.fallback_providers",
  SITE_NAME: "site.name",
  SITE_DESCRIPTION: "site.description",
  SITE_ORIGIN: "site.origin",
} as const;

/** 配置键的联合类型。 */
export type ConfigKey = (typeof CONFIG_KEYS)[keyof typeof CONFIG_KEYS];

/** 媒体后端类型。 */
export type MediaProvider = "github" | "r2" | "s3";

/** 媒体位置角色：主存储或镜像。 */
export type MediaLocationRole = "primary" | "mirror";

/** 媒体后端健康状态。 */
export type MediaHealth = "healthy" | "unhealthy" | "unknown";

/** 统一媒体资产。 */
export interface MediaAsset {
  /** 稳定媒体 ID，用于 /m/:assetId 路由。 */
  id: string;
  /** 内容哈希，用于去重。 */
  hash: string;
  /** MIME 类型。 */
  mime: string;
  /** 文件字节数。 */
  size: number;
  /** 图片宽度；非图片为 null。 */
  width: number | null;
  /** 图片高度；非图片为 null。 */
  height: number | null;
  /** 替代文本。 */
  alt: string;
  /** 图片说明。 */
  caption: string;
  /** 创建时间。 */
  created_at: string;
}

/** 媒体资产在某个后端上的具体位置。 */
export interface MediaLocation {
  /** 位置记录 ID。 */
  id: string;
  /** 所属媒体资产 ID。 */
  asset_id: string;
  /** 后端类型。 */
  provider: MediaProvider;
  /** 后端内部对象键。 */
  provider_key: string;
  /** 后端公开 URL。 */
  public_url: string;
  /** 主存储或镜像。 */
  role: MediaLocationRole;
  /** 最近一次健康检查结果。 */
  health: MediaHealth;
  /** 最近一次健康检查时间；未检查为 null。 */
  last_checked_at: string | null;
}

/** 文章与媒体资产之间的关系。 */
export interface PostMedia {
  /** 文章 ID。 */
  post_id: string;
  /** 媒体资产 ID。 */
  asset_id: string;
  /** 在文章中的出现顺序。 */
  position: number;
  /** 该位置的图注。 */
  caption: string;
}

/** 发布任务状态。 */
export type PublishJobStatus = "pending" | "processing" | "completed" | "failed";

/** 发布后异步任务。 */
export interface PublishJob {
  /** 任务 ID。 */
  id: string;
  /** 关联文章 ID。 */
  post_id: string;
  /** 任务类型，例如 publish、export、mirror。 */
  kind: string;
  /** 任务状态。 */
  status: PublishJobStatus;
  /** 任务参数的 JSON 字符串。 */
  payload_json: string;
  /** 已尝试次数。 */
  attempts: number;
}

/** 备份索引记录。 */
export interface Backup {
  /** 备份 ID。 */
  id: string;
  /** R2 对象键。 */
  r2_key: string;
  /** 备份类型，例如 d1 或 media-manifest。 */
  kind: string;
  /** 创建时间。 */
  created_at: string;
  /** 备份元数据的 JSON 字符串。 */
  meta_json: string;
}

/** 迁移重定向规则。 */
export interface Redirect {
  /** 旧路径。 */
  old_path: string;
  /** 新路径。 */
  new_path: string;
  /** HTTP 状态码，通常为 301 或 302。 */
  status: number;
  /** 创建时间。 */
  created_at: string;
}

/** 评论审核状态。 */
export type CommentStatus = "pending" | "approved" | "spam" | "deleted";

/** 文章评论。 */
export interface Comment {
  /** 评论 ID。 */
  id: string;
  /** 所属文章 ID。 */
  post_id: string;
  /** 父评论 ID；顶层评论为 null。 */
  parent_id: string | null;
  /** 评论者名称。 */
  author_name: string;
  /** 评论者邮箱。 */
  author_email: string;
  /** 评论正文。 */
  content: string;
  /** 审核状态。 */
  status: CommentStatus;
  /** 创建时间。 */
  created_at: string;
}

/** 单次访问明细。 */
export interface Visit {
  /** 自增主键。 */
  id: number;
  /** 访问路径。 */
  path: string;
  /** 国家代码。 */
  country: string;
  /** 来源页面。 */
  referer: string;
  /** 设备类型。 */
  device: string;
  /** 访问时间。 */
  visited_at: string;
}

/** 每日访问汇总。 */
export interface VisitDaily {
  /** 统计日期，格式 YYYY-MM-DD。 */
  day: string;
  /** 访问路径。 */
  path: string;
  /** 国家代码。 */
  country: string;
  /** 设备类型。 */
  device: string;
  /** 当日访问次数。 */
  count: number;
}
