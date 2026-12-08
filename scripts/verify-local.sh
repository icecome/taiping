# 本地验收脚本：启动后逐项检查博客前台与后台。
# 用法：bash scripts/verify-local.sh（需先启动 dev 服务器）
# 前置：node_modules 跑在 win32-x64 平台上、dist/admin 已构建、D1 迁移已 apply。

set -u
BASE="${BASE:-http://127.0.0.1:8787}"
COOKIE_FILE="${TMPDIR:-/tmp}/cfblog-verify.cookies"
PASS=0
FAIL=0

check() {
  local label="$1" actual="$2" expected="$3"
  if [ "$actual" = "$expected" ]; then
    printf '  [PASS] %-40s %s\n' "$label" "$actual"
    PASS=$((PASS + 1))
  else
    printf '  [FAIL] %-40s %s (期望 %s)\n' "$label" "$actual" "$expected"
    FAIL=$((FAIL + 1))
  fi
}

code() { curl -s -o /dev/null -w '%{http_code}' -m 10 "$1"; }

echo "== 前台 =="
check "GET /health"                 "$(code "$BASE/health")" 200
check "GET / (SSR 首页)"            "$(code "$BASE/")" 200
check "GET /archives"               "$(code "$BASE/archives")" 200
check "GET /search"                 "$(code "$BASE/search")" 200
check "GET /rss"                    "$(code "$BASE/rss")" 200
check "GET /sitemap.xml"            "$(code "$BASE/sitemap.xml")" 200
check "GET /robots.txt"             "$(code "$BASE/robots.txt")" 200
check "GET /不存在的文章 返回 404"  "$(code "$BASE/posts/__nope__")" 404

echo "== 后台入口 =="
check "GET /admin"                  "$(code "$BASE/admin")" 200
check "GET /admin/"                 "$(code "$BASE/admin/")" 200
check "GET /admin/settings"         "$(code "$BASE/admin/settings")" 200
check "GET /admin/index.html"       "$(code "$BASE/admin/index.html")" 200

JS_PATH=$(curl -s -m 10 "$BASE/admin" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)
check "GET /$JS_PATH"               "$(code "$BASE/$JS_PATH")" 200

echo "== 后台接口 =="
rm -f "$COOKIE_FILE"
UNAUTH=$(curl -s -m 10 "$BASE/api/admin/session" | grep -o '"authorized":[a-z]*')
check "未登录 session authorized" "$UNAUTH" '"authorized":false'

LOGIN=$(curl -s -m 10 -c "$COOKIE_FILE" -X POST "$BASE/api/admin/login" \
  -H 'Content-Type: application/json' -d '{"password":"dev"}' | grep -o '"loggedIn":[a-z]*')
check "登录返回 loggedIn"          "$LOGIN" '"loggedIn":true'

for path in /api/admin/posts /api/admin/comments /api/admin/analytics \
            /api/admin/settings/site /api/admin/settings/modules \
            /api/admin/settings/media /api/admin/media/list; do
  check "GET $path" "$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIE_FILE" -m 10 "$BASE$path")" 200
done

echo
echo "通过 $PASS 项，失败 $FAIL 项"
[ "$FAIL" -eq 0 ] || exit 1
