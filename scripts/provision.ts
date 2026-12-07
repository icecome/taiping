/**
 * 资源 provisioning 命令清单生成器。
 *
 * 不执行任何命令、不写入真实资源 ID；只打印 wrangler 创建 D1/KV/R2/Queue
 * 的命令与后续手工替换步骤。占位 ID 统一使用 __CHANGE_ME__。
 *
 * 运行：npx tsx scripts/provision.ts [--env production]
 */

/** CLI 参数。 */
interface ProvisionArgs {
  /** wrangler 环境名；未指定表示默认环境。 */
  env: string;
}

/**
 * 解析命令行参数。
 *
 * @param argv process.argv.slice(2)。
 * @returns 解析后的参数。
 */
function parseArgs(argv: string[]): ProvisionArgs {
  let env: string = "";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--env" && index + 1 < argv.length) {
      env = argv[index + 1];
      index += 1;
    }
  }
  return { env };
}

/**
 * 生成命令清单文本。
 *
 * @param args CLI 参数。
 * @returns 多行说明文本。
 */
function buildPlan(args: ProvisionArgs): string {
  const suffix: string = args.env.length > 0 ? ` --env ${args.env}` : "";
  return [
    "# cf-blog 资源 provisioning 清单（仅打印，不执行）",
    "# 占位符 __CHANGE_ME__ 必须由 wrangler 输出的真实 ID 替换后方可部署。",
    "",
    "# 1. D1 数据库",
    `wrangler d1 create cf-blog${suffix}`,
    "#   → 将 database_id 填入 wrangler.toml [[d1_databases]] 的 database_id",
    "",
    "# 2. KV 命名空间",
    `wrangler kv namespace create cf-blog-kv${suffix}`,
    `wrangler kv namespace create cf-blog-kv-preview${suffix}`,
    "#   → 分别填入 [[kv_namespaces]] 的 id 与 preview_id",
    "",
    "# 3. R2 存储桶",
    `wrangler r2 bucket create cf-blog${suffix}`,
    "#   → binding 固定为 BUCKET，bucket_name 为 cf-blog",
    "",
    "# 4. Queue 生产/消费",
    `wrangler queues create cf-blog-publish${suffix}`,
    "#   → [[queues.producers]] binding=PUBLISH_QUEUE, queue=cf-blog-publish",
    "#   → [[queues.consumers]] queue=cf-blog-publish 指向当前 Worker",
    "",
    "# 5. 应用 D1 schema",
    `wrangler d1 execute cf-blog${suffix} --remote --file=src/db/schema.sql`,
    "",
    "# 6. 注入 secrets（值只在本地终端输入，不写入仓库）",
    "#    密钥名必须与 src/lib/auth.ts、src/services/publish.ts 读取的名称一致：",
    "#    SESSION_SECRET 缺省时管理端会直接拒绝服务（fail-closed），不会降级放行。",
    "wrangler secret put SESSION_SECRET",
    "wrangler secret put ADMIN_PASSWORD_HASH",
    "wrangler secret put ADMIN_PASSWORD_SALT",
    "wrangler secret put GITHUB_TOKEN",
    "wrangler secret put PREVIEW_SIGNING_SECRET",
    "wrangler secret put S3_ACCESS_KEY_ID",
    "wrangler secret put S3_SECRET_ACCESS_KEY",
    "",
    "# 6.1 生成管理员口令哈希（在本地执行，结果只作为 secret 值输入）",
    'SALT=$(openssl rand -hex 16); echo "salt=$SALT"',
    'printf "%s" "$SALT$YOUR_PASSWORD" | openssl dgst -sha256 -hex', 
    "",
    "# 7. 部署",
    `wrangler deploy${suffix}`,
    "",
    "# 占位说明：",
    "#   database_id  = __CHANGE_ME__（D1）",
    "#   KV id        = __CHANGE_ME__（KV）",
    "#   secrets      = __CHANGE_ME__（通过 wrangler secret put / .dev.vars）",
    "#   ENVIRONMENT  = production（development 才允许无密钥绕过鉴权）",
    "#   SITE_ORIGIN  = https://example.invalid（示例域名，部署前替换）",
  ].join("\n");
}

/** 脚本入口。 */
function main(): void {
  const args: ProvisionArgs = parseArgs(process.argv.slice(2));
  console.log(buildPlan(args));
}

main();
