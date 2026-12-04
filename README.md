# ucloudsync

基于 **Cloudflare Workers** 的北邮（BUPT）课程作业自动同步工具，支持将 **UCloud 云邮教学空间** 与 **课堂派** 中的待办作业同步至 **滴答清单（Dida365 / TickTick）** 指定清单。

## 核心特性

- **双平台作业聚合**：同时支持 UCloud 与课堂派（微信扫码绑定），并可在 Web 面板独立开关各同步源与同步目标。
- **增量同步与状态联动**：
  - 自动创建新作业、更新发生变更的标题或截止时间，并将作业 HTML 详情转换为简洁 Markdown。
  - 在滴答清单中手动提前完成或移除的任务不会被重复创建。
  - 作业在源平台提交完成后，自动在滴答清单中勾选完成；切换目标清单时自动迁移任务映射。
  - 课堂派待办支持多页拉取并在超页截断时跳过完成判定，避免误标未完成作业。
- **队列化异步调度**：Cron 触发器仅筛选可同步用户并按批写入 `SYNC_QUEUE`，由 Queue Consumer 按用户隔离执行同步；区分可重试临时故障与永久鉴权失效，避免雪崩阻塞或无效重试。
- **开箱即用的 Web 面板**：基于 Hono JSX 服务端渲染，提供 UCloud 登录、Dida365 OAuth 绑定与清单选择、课堂派扫码绑定、同步开关及手动触发同步。

## 架构概览

```text
Web UI (Hono JSX) ──▶ Cloudflare D1 (users / synced_tasks)
                            ▲                  │
Cron (0 */3 * * *) ─────────┘                  ▼
  └─▶ SYNC_QUEUE Producer ──▶ SYNC_QUEUE Consumer ──▶ SyncService
                                                        ├─▶ UcloudClient (BUPT Auth)
                                                        ├─▶ KetangpaiClient
                                                        └─▶ TickTickClient (Dida365 Open API)
```

### 目录结构

```text
src/
├── index.tsx           # Hono 路由、鉴权、OAuth/QR 绑定、scheduled 与 queue 入口
├── services/
│   ├── sync.ts         # 核心同步引擎（增量对齐、完成状态联动、重试语义分类）
│   └── sync.test.ts    # 同步引擎单元测试
├── adapters/
│   └── ticktick.ts     # Dida365 / TickTick Open API 客户端与北京时间格式化
├── clients/
│   ├── ucloud.ts       # BUPT UCloud 客户端（基于 @byrdocs/bupt-auth）
│   └── ketangpai.ts    # 课堂派微信扫码与待办接口客户端
├── utils/
│   ├── crypto.ts       # Web Crypto AES-256-GCM 加解密（SHA-256 密钥派生 + 旧密文兼容）
│   └── date.ts         # UCloud / 课堂派日期与时间戳解析（UTC+8）
├── views/              # Hono JSX 服务端渲染页面
├── types/              # 上下游 API 类型定义
└── __tests__/          # 工具类、客户端与路由安全集成测试
migrations/             # Cloudflare D1 SQL 迁移脚本
```

## 安全设计

- **密码加密存储**：用户 UCloud 密码通过 Web Crypto API 使用 **AES-256-GCM**（由 `UCLOUD_SECRET` 经 SHA-256 派生 32 字节密钥 + 随机 IV）加密后入库。
- **签名会话 Cookie**：会话使用 `UCLOUD_SECRET` 进行 HMAC 签名校验，开启 `HttpOnly`、`SameSite=Lax`，并在 HTTPS 请求下自动启用 `Secure`。
- **OAuth CSRF 与写操作防护**：Dida365 OAuth 流程使用随机 `state` 签名 Cookie 校验并绑定当前已认证会话；登出、切换开关、选择目标清单及手动同步均强制使用 `POST` 并校验签名会话。
- **Secrets 隔离**：敏感密钥（`TICKTICK_CLIENT_SECRET`、`UCLOUD_SECRET`）统一通过 Wrangler Secrets / `.dev.vars` 注入，禁止写入 `wrangler.jsonc` 的 `"vars"`，防止 `wrangler types` 将密钥字面量写入 `worker-configuration.d.ts`。

## 环境变量与绑定配置

复制 [wrangler.example.jsonc](wrangler.example.jsonc) 为 `wrangler.jsonc`（已加入 `.gitignore`），填写以下非敏感变量与绑定：

| 配置项 | 类型 | 说明 |
| :--- | :--- | :--- |
| `DB` | D1 Binding | Cloudflare D1 数据库绑定（默认名 `ucloudsync_db`） |
| `SYNC_QUEUE` | Queue Producer / Consumer | 异步同步队列（Producer 绑定名 `SYNC_QUEUE`，Consumer 订阅同一队列） |
| `TICKTICK_CLIENT_ID` | `vars` | Dida365 开放平台 Client ID |
| `TICKTICK_REDIRECT_URI` | `vars` | OAuth 回调地址（如 `https://your-domain/oauth/ticktick/callback`） |

敏感密钥必须通过 Secrets 配置（本地开发写入 `.dev.vars`，参考 [.dev.vars.example](.dev.vars.example)）：

| Secret | 说明 |
| :--- | :--- |
| `TICKTICK_CLIENT_SECRET` | Dida365 开放平台 Client Secret |
| `UCLOUD_SECRET` | **[必填]** 用于 AES-GCM 密码加密与会话 Cookie 签名的随机密钥 |

生成 `UCLOUD_SECRET` 示例：

```bash
openssl rand -hex 32
```

## 本地开发

推荐使用 [Bun](https://bun.sh/)（也兼容 `npm`）：

1. **安装依赖**
   ```bash
   bun install
   ```

2. **准备配置文件与本地 Secrets**
   ```bash
   cp wrangler.example.jsonc wrangler.jsonc
   cp .dev.vars.example .dev.vars
   # 按需填写 wrangler.jsonc 与 .dev.vars
   ```

3. **初始化本地 D1 数据库**
   ```bash
   npx wrangler d1 migrations apply ucloudsync_db --local
   ```

4. **启动本地开发服务器（支持测试 Cron 触发）**
   ```bash
   bun run dev
   ```

## 部署至 Cloudflare

1. **创建 D1 数据库**并将输出的 `database_id` 写入 `wrangler.jsonc`：
   ```bash
   npx wrangler d1 create ucloudsync_db
   ```

2. **执行远程数据库迁移**：
   ```bash
   npx wrangler d1 migrations apply ucloudsync_db --remote
   ```

3. **创建队列**（名称需与 `wrangler.jsonc` 中 `queues.producers` / `consumers` 一致）：
   ```bash
   npx wrangler queues create ucloudsync-queue
   ```

4. **上传生产 Secrets**：
   ```bash
   npx wrangler secret put TICKTICK_CLIENT_SECRET
   npx wrangler secret put UCLOUD_SECRET
   ```

5. **部署 Worker**：
   ```bash
   bun run deploy
   ```

## 代码校验与测试

项目使用 **Biome** 进行代码格式化与静态检查，使用 **Vitest + `@cloudflare/vitest-pool-workers`** 在 Miniflare 运行时中执行单元测试与 D1/路由集成测试：

```bash
bun run check       # Biome lint + format 自动检查修复
bun run typecheck   # TypeScript 严格类型检查 (tsc --noEmit)
bun run test        # 运行全部 Vitest 测试（无 wrangler.jsonc 时自动回退至示例配置）
bun run cf-typegen  # 修改 wrangler.jsonc 绑定后重新生成 worker-configuration.d.ts
```

## License

MIT
