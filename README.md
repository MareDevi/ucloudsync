# ucloudsync

基于 Cloudflare Workers 的 BUPT UCloud & 课堂派课程作业同步工具，将待办作业自动同步至 Dida365 (TickTick) 指定清单。

> [!IMPORTANT]
> **服务安全升级通知**：本项目已完成安全加固与同步引擎重构并重置了线上数据库。此前使用过的用户请重新登录 UCloud，重新绑定 **Dida365 (TickTick)** 并选择目标清单（如需课堂派请重新扫码绑定）。由于历史同步记录已清空，当前尚未提交的作业会在首次同步时重新创建一次，如清单内已有旧任务手动去重即可；后续在滴答清单中提前完成的任务不会再被重复创建。

## 核心架构

- **Runtime**: Cloudflare Workers (Node.js compatibility mode)
- **Framework**: Hono (Web & Routing)
- **Database**: Cloudflare D1 (SQLite for state & user persistence)
- **Queue**: Cloudflare Queues (asynchronous producer-consumer sync pipeline)
- **UI**: Hono JSX (Server-side rendering)
- **Sync Logic**:
    - 触发器：Cloudflare Triggers (每 3 小时执行一次)
    - Producer：`scheduled` 仅查询可同步用户并批量写入 `SYNC_QUEUE`
    - Consumer：`queue` 按用户消费消息并执行单用户同步，失败消息 `retry()`，避免整批阻塞
    - 认证流：BUPT Auth + Dida365 OAuth 2.0

## 安全实现

- **密码加密**：用户 UCloud 密码不以明文存储。采用基于 SHA-256 密钥派生的 **AES-256-GCM (Web Crypto API)** 对密码进行对称加密，密钥由 Secret `UCLOUD_SECRET` 注入。
- **会话与 OAuth 安全**：Session Cookie 使用 `UCLOUD_SECRET` 进行 HMAC 签名，开启 `HttpOnly`、`SameSite=Lax` 与 HTTPS 动态 `Secure`；Dida365 OAuth 绑定流程使用随机 `state` 签名 Cookie 防 CSRF，所有写操作与手动同步均要求通过 `POST` + 签名会话鉴权。
- **认证鲁棒性**：采用 EAFP 风格的 Token 刷新机制，最小化认证重试开销。
- **Secrets 管理**：`TICKTICK_CLIENT_SECRET` 与 `UCLOUD_SECRET` 属于敏感信息，**禁止**写入 `wrangler.jsonc` 的 `"vars"`，否则 `wrangler types` 会把明文值固化进 `worker-configuration.d.ts`。

## 环境变量配置 (`wrangler.jsonc`)

复制 `wrangler.example.jsonc` 为 `wrangler.jsonc` 后填写非敏感配置：

| 变量名 | 说明 |
| :--- | :--- |
| `TICKTICK_CLIENT_ID` | Dida365 开放平台 Client ID |
| `TICKTICK_REDIRECT_URI` | OAuth 回调地址 (例如 `https://your-worker.workers.dev/oauth/ticktick/callback`) |

以下 Secrets **不能**放在 `"vars"` 中，必须通过 `wrangler secret put` 配置（本地开发写入 `.dev.vars`）：

| Secret | 说明 |
| :--- | :--- |
| `TICKTICK_CLIENT_SECRET` | Dida365 开放平台 Client Secret |
| `UCLOUD_SECRET` | **[必填]** 用于 AES 加密的 32 位随机字符串 |

```bash
npx wrangler secret put TICKTICK_CLIENT_SECRET
npx wrangler secret put UCLOUD_SECRET
```

并需配置以下绑定：

- `d1_databases`: `DB`
- `queues.producers`: `SYNC_QUEUE`（生产者绑定）
- `queues.consumers`: 绑定同一队列用于消费（可按吞吐调节 `max_batch_size` / `max_batch_timeout`）

`UCLOUD_SECRET` 可在 Shell 中运行以下命令生成：
```bash
openssl rand -hex 16
```

## 本地开发

1. **安装依赖**:
   ```bash
   npm install
   ```

2. **配置本地 Secrets**:
   ```bash
   cp .dev.vars.example .dev.vars
   # 编辑 .dev.vars 填入真实的 TICKTICK_CLIENT_SECRET / UCLOUD_SECRET
   ```

3. **初始化 D1 数据库**:
   ```bash
   npx wrangler d1 migrations apply ucloudsync_db --local
   ```

4. **启动开发服务器**:
   ```bash
   npm run dev
   ```

## 部署

1. **创建 D1 数据库**:
   ```bash
   npx wrangler d1 create ucloudsync_db
   ```
   将返回的 `database_id` 填入 `wrangler.jsonc`。

2. **执行远程迁移**:
   ```bash
   npx wrangler d1 migrations apply ucloudsync_db --remote
   ```

3. **创建队列**:
   ```bash
   npx wrangler queues create ucloudsync-queue
   ```

4. **配置 Secrets**:
   ```bash
   npx wrangler secret put TICKTICK_CLIENT_SECRET
   npx wrangler secret put UCLOUD_SECRET
   ```

5. **部署至 Cloudflare**:
   ```bash
   npm run deploy
   ```

## 开发规范

- **Lint/Format**: 使用 [Biome](https://biomejs.dev/)。执行 `npm run check` 进行代码检查。
- **Type Safety**: 修改 `wrangler.jsonc` 后需执行 `npm run cf-typegen` 更新 Bindings 类型；执行 `npm run typecheck` 进行 TypeScript 类型检查。
- **Tests**: 使用 Vitest (`npm test`，等价于 `npx vitest run`) 运行单元与路由集成测试。

## License

MIT
