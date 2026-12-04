# AGENTS.md - ucloudsync

## Cloudflare Workers Guidelines

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

- **Docs**: https://developers.cloudflare.com/workers/ (MCP: `https://docs.mcp.cloudflare.com/mcp`)
- **Limits & Quotas**: Always check the product's `/platform/limits/` page (e.g., `/workers/platform/limits/`, `/d1/platform/limits/`, `/queues/platform/limits/`).
- **Node.js Compatibility**: https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- **Errors**: Error `1102` (CPU/Memory exceeded) → `/workers/platform/limits/`; all errors → https://developers.cloudflare.com/workers/observability/errors/
- **Product Docs**: `/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`
- Always run `bun run cf-typegen` (`wrangler types`) after changing bindings in `wrangler.jsonc`. **Never** put secrets in `wrangler.jsonc` `"vars"`—`wrangler types` embeds literal `"vars"` values into `worker-configuration.d.ts`.

## Project Overview

**ucloudsync** is a Cloudflare Workers application that synchronizes academic assignments from **BUPT UCloud** and **Ketangpai (课堂派)** into **Dida365 (TickTick)**, with a server-rendered Hono JSX dashboard for authentication and configuration.

- **Runtime**: Cloudflare Workers (`nodejs_compat`)
- **Framework & UI**: Hono + Hono JSX (`src/views/*.tsx`)
- **Storage & Async Pipeline**: Cloudflare D1 (`DB`) + Cloudflare Queues (`SYNC_QUEUE`)
- **Auth**: `@byrdocs/bupt-auth` (UCloud), Dida365 OAuth 2.0, Ketangpai WeChat QR polling
- **Tooling**: Wrangler, Biome (lint/format), TypeScript (`strict`, `moduleResolution: "bundler"`), Vitest + `@cloudflare/vitest-pool-workers`

## Architecture

- **`src/index.tsx`**: Main Worker entrypoint exporting `fetch` (Hono app), `scheduled` (Cron `0 */3 * * *`, enqueues eligible user IDs in batches of 100 onto `SYNC_QUEUE`), and `queue` (consumes per-user jobs, checks `error.retryable` to decide `message.retry()` vs `message.ack()`).
- **`src/services/sync.ts`**: Core sync engine (`SyncService`, `SyncError`, `htmlToMarkdown`). Reconciles UCloud and Ketangpai assignments against Dida365, maintains `synced_tasks`, skips recreating tasks already completed/deleted in Dida365, avoids N+1 UCloud detail calls for unchanged items, paginates Ketangpai todos with safe completion gating, and classifies retryable vs permanent errors.
- **`src/adapters/ticktick.ts`**: `TickTickClient`, `TickTickApiError` (`isUnauthorized`, `isNotFound`, `isRetryable`), and `formatTickTickDate` (`UTC+8`, `yyyy-MM-dd'T'HH:mm:ss+0800`, returns `undefined` for null/invalid dates).
- **`src/clients/ucloud.ts`**: `UcloudClient` and `UcloudAuthError` (checks both HTTP 401 and BladeX business-level error payloads).
- **`src/clients/ketangpai.ts`**: `KetangpaiClient` and `KetangpaiAuthError` (WeChat QR login flow and paginated todo API).
- **`src/utils/crypto.ts`**: `CryptoHelper` using Web Crypto AES-256-GCM with SHA-256 key derivation (`v2:` prefix) plus backwards-compatible legacy decryption.
- **`src/utils/date.ts`**: `parseUcloudDate` and `parseKetangpaiDate` returning `Date | null` (China timezone `UTC+8`, guards `"0"`, empty, and invalid inputs).
- **`src/views/`**: Server-rendered Hono JSX components (`layout.tsx`, `dashboard.tsx`).
- **`src/types/`**: API request/response TypeScript interfaces (`ucloud.ts`, `ketangpai.ts`, `ticktick.ts`).
- **`migrations/`**: D1 SQL migrations (`0001`–`0005`).
- **`src/__tests__/` & `src/services/sync.test.ts`**: Vitest unit and Miniflare D1 / Worker route integration tests.

### Database Schema (`DB`)
- **`users`**: User credentials (`ucloud_password` AES-256-GCM encrypted), UCloud/Ketangpai/TickTick tokens, `ticktick_project_id`, per-source enable flags (`ucloud_enabled`, `ketangpai_enabled`, `ticktick_enabled`), and timestamps.
- **`synced_tasks`**: Multi-source mapping keyed by `PRIMARY KEY (source, activity_id, user_id)` with indexes `idx_synced_tasks_user_id` and `idx_synced_tasks_user_source_status`.

## Commands

| Command | Purpose |
| :--- | :--- |
| `bun run dev` | Local Wrangler dev server (`--test-scheduled`) |
| `bun run deploy` | Deploy Worker to Cloudflare |
| `bun run cf-typegen` | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc` |
| `bun run check` | Biome lint + format + autofix |
| `bun run lint` / `bun run format` | Biome lint only / format only |
| `bun run typecheck` | TypeScript strict check (`tsc --noEmit`) |
| `bun run test` | Run Vitest suite (falls back to `wrangler.example.jsonc` when `wrangler.jsonc` is absent) |
| `npx wrangler d1 migrations apply ucloudsync_db --local` | Apply D1 migrations locally |
| `npx wrangler d1 migrations apply ucloudsync_db --remote` | Apply D1 migrations to remote D1 |

## Development & Security Conventions

- **Secrets Hygiene**: `UCLOUD_SECRET` (mandatory; never fall back to another secret) and `TICKTICK_CLIENT_SECRET` must only be set via `wrangler secret put` (prod) or `.dev.vars` (local), never in `wrangler.jsonc` `"vars"`.
- **Auth & CSRF**: Always authenticate routes with signed cookies (`getSignedCookie` / `setSignedCookie` from `hono/cookie`) using `UCLOUD_SECRET`, with `HttpOnly`, `SameSite=Lax`, and protocol-aware `Secure`. Keep all state-changing endpoints (`/login`, `/logout`, `/sync`, `/settings/toggle/*`, `/oauth/ticktick/select-project`) as `POST` and validate OAuth callbacks against a signed `ticktick_oauth_state` cookie + active session.
- **No Script Interpolation**: Never interpolate untrusted or third-party data into `dangerouslySetInnerHTML`; pass values via HTML-escaped `data-*` attributes instead.
- **Database Access**: Always use D1 prepared statements (`db.prepare(...).bind(...).run()` / `.all()` / `.first()`).
- **Sync Invariants**:
  - Route all sync logic through `SyncService`.
  - Never fall back to literal `"inbox"` for `ticktick_project_id`; skip users without a selected project.
  - Never recreate tasks already recorded in `synced_tasks` for the same `projectId` when absent from TickTick's active list (the user completed or removed them).
  - Throw `SyncError(..., { retryable: false })` for permanent failures (e.g., revoked 401 token, missing project, captcha) and `{ retryable: true }` for transient failures so `queue()` retries accurately and never bumps `last_sync_time` on failed retryable runs.
  - Never swallow `completeTask` non-404 errors while still marking `ticktick_status = 2`.
- **Dates**: Normalize source dates with `parseUcloudDate` / `parseKetangpaiDate` (`Date | null`) and format outgoing TickTick dates with `formatTickTickDate` (`TickTickDateTime | undefined`), omitting `dueDate` when absent.
- **Verification**: Run `bun run check`, `bun run typecheck`, and `bun run test` before finishing changes.

## Reference Links

- [Cloudflare Workers Docs](https://developers.cloudflare.com/workers/)
- [Hono Docs](https://hono.dev/docs/)
- [Dida365 Open API Reference](https://developer.dida365.com/docs/)
