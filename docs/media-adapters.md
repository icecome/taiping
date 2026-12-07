# G3 多后端媒体适配层设计

> 技术栈：Cloudflare Workers + D1 + KV + R2 + Queues，TypeScript。
> 本文说明适配器接口、三家 provider 配置、写入/读取/镜像流程、稳定 URL 策略与假设。
> 所有真实凭据均为占位符 `__CHANGE_ME__`，示例域名 `https://example.invalid`。

---

## 1. 适配器接口

`src/media/types.ts` 定义统一契约：

```ts
type ProviderName = "github" | "r2" | "s3";

interface MediaPutMeta {
  mime: string;       // MIME 类型
  size: number;       // 字节数
  hash?: string;      // 可选 SHA-256 十六进制
}

interface MediaRef {
  provider: ProviderName;
  key: string;        // 后端内部对象键
  publicUrl: string;  // 公开绝对 URL
}

interface MediaStorageAdapter {
  readonly provider: ProviderName;
  put(key: string, data: Uint8Array, meta: MediaPutMeta): Promise<MediaRef>;
  delete(ref: MediaRef): Promise<void>;
  getPublicUrl(ref: MediaRef): Promise<string>;
  exists(ref: MediaRef): Promise<boolean>;
}
```

- 三个实现：`GithubAdapter`、`R2Adapter`、`S3Adapter`，由 `getAdapter(env, provider)` 工厂创建。
- 环境缺失或仍是占位值时统一抛 `AppError`（`MEDIA_CONFIG_ERROR`），不静默降级。
- 二进制工具 `src/media/binary.ts` 提供 base64 编解码、SHA-256 摘要与 URL 拼接，全部基于 Workers 原生 API。

---

## 2. 三 provider 配置

| 后端 | 配置项 | 类型 | 用途 |
|---|---|---|---|
| GitHub | `GITHUB_REPO` | var | `owner/repo` 格式仓库 |
| GitHub | `GITHUB_TOKEN` | secret | Contents API 令牌 |
| GitHub | `GITHUB_BRANCH` | var | 分支，默认 `main` |
| GitHub | `GITHUB_PATH_PREFIX` | var | 仓库内路径前缀，默认 `media` |
| GitHub | `GITHUB_PUBLIC_BASE_URL` | var | 公开 URL 前缀 |
| R2 | `BUCKET` | binding | R2 存储桶 |
| R2 | `R2_PUBLIC_BASE_URL` | var/secret | 公开 URL 前缀（兼容旧名 `R2_PUBLIC_URL`） |
| S3 | `S3_ENDPOINT` | secret | S3 兼容端点 |
| S3 | `S3_BUCKET` | secret | 存储桶名 |
| S3 | `S3_REGION` | var | 区域，默认 `auto` |
| S3 | `S3_ACCESS_KEY_ID` | secret | 访问密钥 ID |
| S3 | `S3_SECRET_ACCESS_KEY` | secret | 秘密访问密钥 |

配置键与占位清单见 `.dev.vars.example` 与 `docs/execution-plan.md` 第 4 节。
`src/types.ts` 的 `Env` 接口已包含上述字段（新增字段均为可选语义上的向后兼容补充）。

**实现要点**

- GitHub：`PUT https://api.github.com/repos/{repo}/contents/{path}`，body 含 base64 `content`、`message`、`branch`；删除先 `GET` 取 `sha` 再 `DELETE`；`exists` 对公开 URL 发 `HEAD`。
- R2：直接 `env.BUCKET.put/get/delete/head`，`put` 带 `httpMetadata.contentType` 与 `customMetadata.sha256`。
- S3：手写 AWS Signature V4，用 `crypto.subtle` 派生密钥并签名 `Authorization` 头，`fetch` 完成 `PUT/DELETE/HEAD/GET`；`exists` 即签名 `HEAD`。

---

## 3. 写入 / 读取 / 镜像流程

### 3.1 写入（上传）

1. `POST /api/admin/media/upload` 接收 `multipart/form-data` 的 `file` 字段。
2. 用 `crypto.subtle.digest("SHA-256", bytes)` 计算哈希；`assetId = hash.slice(0, 16)`。
3. 读取 `media.default_provider`（默认 `github`），用 `getAdapter` 写主 provider。
4. 写 `media_assets`（`ON CONFLICT DO NOTHING` 去重写）与 `media_locations`（`role='primary'`, `health='healthy'`）。
5. 向 `PUBLISH_QUEUE` 投递 `{kind:'mirror-media', assetId}` 异步镜像。
6. 返回 `{code:0, data:{assetId, url:'/m/'+assetId}, message:'ok'}`。

### 3.2 读取（稳定 URL）

1. `GET /m/:assetId` 调用 `resolveStableUrl(env, assetId)`。
2. 查 KV `media:url:{assetId}`（TTL 60s）命中直接返回。
3. 未命中查 `media_assets` + `media_locations`，按 `media.default_provider` → `media.fallback_providers`（默认 `r2,s3`）排序。
4. 逐个检查 KV `media:health:{provider}`；选第一个健康 location 的 `public_url`，回写 KV 60s 后返回。
5. 命中则一次性构造 `new Response(null, {status:302, headers:{Location, Cache-Control: public,max-age=60}})`；`Response.redirect()` 的响应头是 immutable，无法再追加缓存头。全部异常或找不到返回 1x1 透明 PNG（503）。

### 3.3 镜像

`mirrorAsset(env, assetId, sourceRef?)`：

1. 从 D1 的 primary location 公开 URL 拉取源字节（若显式传入 `sourceRef` 则直接用其 URL）。
2. 读 `media.fallback_providers` 得到目标列表。
3. 每个目标调用 `adapter.put(assetId, bytes, meta)` 成功写 `media_locations(role='mirror', health='healthy')`；
   失败写 `health='unhealthy'` 并投递 `{kind:'mirror-media', assetId, attempts:1}` 重试。
4. 源文件与目标同 provider 时跳过，避免自我复制。

### 3.4 健康检查

- `checkProviderHealth(env, provider)`：github `HEAD` 公开 URL；r2 `head`；s3 `exists`。
- 结果写 `media_locations.health` 与 KV `media:health:{provider}`（TTL 300s）。
- `checkAllProviders(env)` 并发检查三家并返回 `Record<ProviderName, boolean>`。

---

## 4. 稳定 URL 策略与假设

- 正文只允许写 `/m/:assetId`，禁止写死 GitHub raw URL 或 R2/S3 公共 URL。
- `/m/:assetId` 采用 302 + KV 缓存 60s，不使用 Worker proxy 或自定义媒体域（执行计划 A9）。
- 健康值受 D1 `CHECK` 约束只能为 `healthy/unhealthy/unknown`；任务描述中的 `ok/error` 语义在此映射为 `healthy/unhealthy`。
- S3 为第二备用且 MVP 默认停用（执行计划 A2），适配器保持完整但配置未注入时健康检查返回不健康。
- 源数据获取统一通过公开 URL `fetch`：GitHub Contents API 不提供单文件原始字节下载接口，故以公开 URL 作为跨后端统一读取通道；若公开 URL 不可达，健康检查会先将其标为不健康。
- 上传与列表统一走 `src/lib/response.ts` 的 `json()`，返回 `{code:0,data,message:'ok'}`；异常统一走 `jsonFromError()`，不再有媒体路由本地实现。
- 上传限制：10 MiB 上限、MIME 白名单（png/jpeg/gif/webp）、文件头魔数校验；`X-Post-Id` 声明的归属文章必须存在。

---

## 5. 文件清单

- `src/media/types.ts`：适配器接口与类型。
- `src/media/binary.ts`：base64 / SHA-256 / URL 工具。
- `src/media/adapters/github.ts`：GitHub Contents API 适配器。
- `src/media/adapters/r2.ts`：R2 binding 适配器。
- `src/media/adapters/s3.ts`：AWS SigV4 S3 适配器。
- `src/media/factory.ts`：适配器工厂。
- `src/media/stable-url.ts`：稳定 URL 解析与 KV 缓存。
- `src/media/health.ts`：健康检查与 KV 状态。
- `src/media/mirror.ts`：镜像与重试任务。
- `src/routes/media.ts`：稳定 URL 跳转、上传、列表路由。
