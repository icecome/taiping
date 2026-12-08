-- 0003：特殊页面、导航菜单、访客去重标识、草稿自动保存。
--
-- 1. pages：独立页面（关于、友链、隐私政策等），与 posts 分离，
--    避免文章列表被静态页污染，同时支持「显示在导航栏」与排序。
-- 2. nav_items：导航菜单项，可指向页面或任意路径，支持外部链接。
-- 3. visits.visitor_hash：访客匿名去重标识，用于 UV 统计。
--    存 sha256(ip + ua + 日盐)，不可逆，不落原始 IP。
-- 4. drafts：编辑器的本地草稿快照，用于自动保存与恢复，
--    与 post_versions 区分：drafts 是未提交的编辑态，versions 是已保存的历史。

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  rendered_html TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  summary TEXT NOT NULL DEFAULT '',
  show_in_nav INTEGER NOT NULL DEFAULT 0,
  nav_order INTEGER NOT NULL DEFAULT 0,
  allow_comments INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pages_slug ON pages(slug);
CREATE INDEX IF NOT EXISTS idx_pages_status ON pages(status);
CREATE INDEX IF NOT EXISTS idx_pages_nav ON pages(show_in_nav, nav_order);

CREATE TABLE IF NOT EXISTS nav_items (
  id TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'page' CHECK (kind IN ('page', 'link')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_external INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_nav_items_order ON nav_items(visible, sort_order);

CREATE TABLE IF NOT EXISTS drafts (
  post_id TEXT PRIMARY KEY NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  content_md TEXT NOT NULL DEFAULT '',
  frontmatter_json TEXT NOT NULL DEFAULT '{}',
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  saved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- SQLite 的 ALTER TABLE 支持 ADD COLUMN；旧数据 visitor_hash 为 NULL，
-- 统计 UV 时 COUNT(DISTINCT visitor_hash) 会自动忽略 NULL，不影响历史 PV。
ALTER TABLE visits ADD COLUMN visitor_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor_hash);
