/// <reference path="../../node_modules/@cloudflare/vitest-plugin/types/cloudflare-test.d.ts" />
import { env } from "cloudflare:test";
import type { UserInfo } from "@byrdocs/bupt-auth";
import { generateSignedCookie } from "hono/cookie";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TickTickClient } from "../adapters/ticktick";
import { KetangpaiClient } from "../clients/ketangpai";
import { UcloudClient } from "../clients/ucloud";
import worker from "../index";
import type { SyncQueueMessage, UserRow } from "../services/sync";
import { SyncService } from "../services/sync";
import { CryptoHelper } from "../utils/crypto";

interface Bindings {
	DB: D1Database;
	SYNC_QUEUE: Queue<SyncQueueMessage>;
	TICKTICK_CLIENT_ID: string;
	TICKTICK_CLIENT_SECRET: string;
	TICKTICK_REDIRECT_URI: string;
	UCLOUD_SECRET: string;
}

type SyncBatch = Parameters<typeof worker.queue>[0];

const testEnv = env as unknown as Bindings;
const SECRET = testEnv.UCLOUD_SECRET;
const TEST_PASSWORD = "Tests3cret-p!";
const SYNC_RESULT = { synced: 0, updated: 0, completed: 0, skipped: 0 };

const USER_INFO: UserInfo = {
	access_token: "ucloud-access-token",
	refresh_token: "ucloud-refresh-token",
	user_id: "ucloud-user-id",
	token_type: "Bearer",
	expires_in: 3600,
	scope: "all",
	tenant_id: "1",
	license: "",
	loginId: "20230001",
	user_name: "20230001",
	real_name: "Test User",
	avatar: "",
	dept_id: "",
	client_id: "",
	account: "20230001",
	jti: "",
};

const SCHEMA = [
	"CREATE TABLE users (id TEXT PRIMARY KEY, ucloud_account TEXT NOT NULL, ucloud_password TEXT NOT NULL, ucloud_access_token TEXT, ucloud_refresh_token TEXT, ucloud_user_id TEXT, ticktick_access_token TEXT, ticktick_project_id TEXT, last_sync_time INTEGER DEFAULT 0, created_at INTEGER DEFAULT (strftime('%s', 'now')), updated_at INTEGER DEFAULT (strftime('%s', 'now')))",
	"CREATE TABLE synced_tasks (ucloud_activity_id TEXT NOT NULL, ticktick_task_id TEXT NOT NULL, user_id TEXT NOT NULL, synced_at INTEGER DEFAULT (strftime('%s', 'now')), PRIMARY KEY (ucloud_activity_id, user_id), FOREIGN KEY (user_id) REFERENCES users(id))",
	"DROP TABLE IF EXISTS synced_tasks",
	"CREATE TABLE synced_tasks (ucloud_activity_id TEXT NOT NULL, ticktick_task_id TEXT NOT NULL, user_id TEXT NOT NULL, projectId TEXT NOT NULL, title TEXT, due_date TEXT, ucloud_status INTEGER DEFAULT 0, ticktick_status INTEGER DEFAULT 0, last_synced_at INTEGER DEFAULT (strftime('%s', 'now')), PRIMARY KEY (ucloud_activity_id, user_id), FOREIGN KEY (user_id) REFERENCES users(id))",
	"ALTER TABLE users ADD COLUMN ucloud_enabled INTEGER DEFAULT 1",
	"ALTER TABLE users ADD COLUMN ticktick_enabled INTEGER DEFAULT 1",
	"ALTER TABLE users ADD COLUMN ketangpai_token TEXT",
	"ALTER TABLE users ADD COLUMN ketangpai_uid TEXT",
	"ALTER TABLE users ADD COLUMN ketangpai_enabled INTEGER DEFAULT 0",
	"CREATE TABLE synced_tasks_new (source TEXT NOT NULL, activity_id TEXT NOT NULL, ticktick_task_id TEXT NOT NULL, user_id TEXT NOT NULL, projectId TEXT NOT NULL, title TEXT, due_date TEXT, source_status INTEGER DEFAULT 0, ticktick_status INTEGER DEFAULT 0, last_synced_at INTEGER DEFAULT (strftime('%s', 'now')), PRIMARY KEY (source, activity_id, user_id), FOREIGN KEY (user_id) REFERENCES users(id))",
	"INSERT INTO synced_tasks_new (source, activity_id, ticktick_task_id, user_id, projectId, title, due_date, source_status, ticktick_status, last_synced_at) SELECT 'ucloud', ucloud_activity_id, ticktick_task_id, user_id, projectId, title, due_date, ucloud_status, ticktick_status, last_synced_at FROM synced_tasks",
	"DROP TABLE synced_tasks",
	"ALTER TABLE synced_tasks_new RENAME TO synced_tasks",
	"CREATE INDEX IF NOT EXISTS idx_synced_tasks_user_id ON synced_tasks(user_id)",
	"CREATE INDEX IF NOT EXISTS idx_synced_tasks_user_source_status ON synced_tasks(user_id, source, source_status)",
	"ALTER TABLE users ADD COLUMN ticktick_reminders TEXT",
	"ALTER TABLE synced_tasks ADD COLUMN reminders TEXT",
	"ALTER TABLE users ADD COLUMN ics_token TEXT",
	"ALTER TABLE users ADD COLUMN ics_enabled INTEGER DEFAULT 0",
	"CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ics_token ON users(ics_token) WHERE ics_token IS NOT NULL",
	"CREATE TABLE IF NOT EXISTS assignments (source TEXT NOT NULL, activity_id TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT NOT NULL, content TEXT, due_date TEXT, source_status INTEGER DEFAULT 0, updated_at INTEGER DEFAULT (strftime('%s', 'now')), PRIMARY KEY (source, activity_id, user_id), FOREIGN KEY (user_id) REFERENCES users(id))",
	"CREATE INDEX IF NOT EXISTS idx_assignments_user_status ON assignments(user_id, source_status)",
].join("\n");

interface StoredUser {
	id: string;
	ucloud_account: string;
	ucloud_password: string;
	ucloud_access_token: string | null;
	ucloud_refresh_token: string | null;
	ucloud_user_id: string | null;
	ticktick_access_token: string | null;
	ticktick_project_id: string | null;
	ticktick_reminders: string | null;
	ics_token: string | null;
	ics_enabled: number | null;
	ucloud_enabled: number | null;
	ketangpai_enabled: number | null;
}

beforeEach(async () => {
	vi.restoreAllMocks();
	await env.DB.exec(
		"DROP TABLE IF EXISTS assignments; DROP TABLE IF EXISTS synced_tasks; DROP TABLE IF EXISTS users;",
	);
	await env.DB.exec(SCHEMA);
});

async function insertUser(
	id: string,
	extra: Record<string, string | number | null> = {},
): Promise<void> {
	const row: Record<string, string | number | null> = {
		id,
		ucloud_account: id,
		ucloud_password: "v2:stub",
		...extra,
	};
	const columns = Object.keys(row);
	const placeholders = columns.map(() => "?").join(", ");
	await env.DB.prepare(
		`INSERT INTO users (${columns.join(", ")}) VALUES (${placeholders})`,
	)
		.bind(...columns.map((column) => row[column]))
		.run();
}

async function getUser(id: string): Promise<StoredUser | null> {
	return env.DB.prepare("SELECT * FROM users WHERE id = ?")
		.bind(id)
		.first<StoredUser>();
}

async function insertAssignment(
	source: "ucloud" | "ketangpai",
	activityId: string,
	userId: string,
	extra: Record<string, string | number | null> = {},
): Promise<void> {
	const row: Record<string, string | number | null> = {
		source,
		activity_id: activityId,
		user_id: userId,
		title: `Assignment ${activityId}`,
		content: null,
		due_date: null,
		source_status: 0,
		...extra,
	};
	const columns = Object.keys(row);
	const placeholders = columns.map(() => "?").join(", ");
	await env.DB.prepare(
		`INSERT INTO assignments (${columns.join(", ")}) VALUES (${placeholders})`,
	)
		.bind(...columns.map((column) => row[column]))
		.run();
}

async function signedCookie(
	name: string,
	value: string,
	path: string,
): Promise<string> {
	const serialized = await generateSignedCookie(name, value, SECRET, {
		path,
		httpOnly: true,
		sameSite: "Lax",
	});
	return serialized.split(";")[0];
}

const sessionCookie = () => signedCookie("userId", "20230001", "/");

function cookieFor(res: Response, name: string): string | undefined {
	return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
}

function cookieValue(cookie: string): string {
	const pair = cookie.split(";")[0];
	return decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
}

function formBody(fields: Record<string, string>): RequestInit {
	return {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(fields).toString(),
	};
}

function executionCtx(): ExecutionContext {
	return {
		waitUntil() {},
		passThroughOnException() {},
	} as unknown as ExecutionContext;
}

async function call(
	path: string,
	init: RequestInit = {},
	cookies: string[] = [],
	target: Bindings = testEnv,
	origin = "http://localhost",
): Promise<Response> {
	const headers = new Headers(init.headers);
	if (cookies.length > 0) headers.set("Cookie", cookies.join("; "));
	return worker.fetch(
		new Request(`${origin}${path}`, { ...init, headers }),
		target,
		executionCtx(),
	);
}

describe("cookie and auth security", () => {
	it.each([
		{ method: "GET", path: "/dashboard" },
		{ method: "POST", path: "/settings/toggle/ucloud" },
		{ method: "POST", path: "/settings/reminders" },
		{ method: "GET", path: "/oauth/ticktick/login" },
		{ method: "POST", path: "/sync" },
	])(
		"rejects an unsigned userId cookie on $method $path",
		async ({ method, path }) => {
			await insertUser("20230001");

			const res = await call(path, { method }, ["userId=20230001"]);

			expect(res.status).toBe(302);
			expect(res.headers.get("Location")).toBe("/");
			if (path.includes("toggle")) {
				const row = await env.DB.prepare(
					"SELECT ucloud_enabled FROM users WHERE id = ?",
				)
					.bind("20230001")
					.first<{ ucloud_enabled: number }>();
				expect(row?.ucloud_enabled).toBe(1);
			}
		},
	);

	it("rejects an unsigned userId cookie on the login page", async () => {
		const res = await call("/", {}, ["userId=20230001"]);

		expect(res.status).toBe(200);
		expect(await res.text()).toContain('name="userId"');
	});

	it("rejects an unsigned userId cookie on the ketangpai status endpoint", async () => {
		const res = await call("/api/ketangpai/check-status?code_key=key", {}, [
			"userId=20230001",
		]);

		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			status: "error",
			message: "Missing params",
		});
	});

	it("returns 500 when UCLOUD_SECRET is missing instead of falling back", async () => {
		const withoutSecret = {
			...testEnv,
			UCLOUD_SECRET: "",
			TICKTICK_CLIENT_SECRET: "not-a-fallback-secret",
		} as Bindings;

		const res = await call("/", {}, [], withoutSecret);

		expect(res.status).toBe(500);
	});

	it.each([
		["no fields", {}],
		["blank userId", { userId: "  ", ucloudPassword: TEST_PASSWORD }],
		["missing password", { userId: "20230001" }],
		["blank password", { userId: "20230001", ucloudPassword: "" }],
	])("POST /login rejects credentials: %s", async (_label, fields) => {
		const login = vi.spyOn(UcloudClient, "login");

		const res = await call("/login", formBody(fields));

		expect(res.status).toBe(400);
		expect(login).not.toHaveBeenCalled();
		expect(cookieFor(res, "userId")).toBeUndefined();
	});

	it.each([
		["http://localhost", false],
		["https://localhost", true],
	])(
		"POST /login trims the id, stores encrypted credentials and sets a signed cookie (%s)",
		async (origin, expectSecure) => {
			const login = vi
				.spyOn(UcloudClient, "login")
				.mockResolvedValue(USER_INFO);

			const res = await call(
				"/login",
				formBody({ userId: "  20230001  ", ucloudPassword: TEST_PASSWORD }),
				[],
				testEnv,
				origin,
			);

			expect(res.status).toBe(302);
			expect(res.headers.get("Location")).toBe("/dashboard");
			expect(login).toHaveBeenCalledWith("20230001", TEST_PASSWORD);

			const row = await getUser("20230001");
			expect(row?.ucloud_account).toBe("20230001");
			expect(row?.ucloud_password).toMatch(/^v2:/);
			expect(
				await new CryptoHelper(SECRET).decrypt(row?.ucloud_password ?? ""),
			).toBe(TEST_PASSWORD);
			expect(row?.ucloud_access_token).toBe(USER_INFO.access_token);
			expect(row?.ucloud_refresh_token).toBe(USER_INFO.refresh_token);
			expect(row?.ucloud_user_id).toBe(USER_INFO.user_id);

			const cookie = cookieFor(res, "userId") ?? "";
			expect(cookie).toMatch(/HttpOnly/i);
			expect(cookie).toMatch(/SameSite=Lax/i);
			expect(/(^|;\s)Secure(;|$)/i.test(cookie)).toBe(expectSecure);
			expect(cookieValue(cookie).startsWith("20230001.")).toBe(true);
		},
	);

	it("GET /logout is 404", async () => {
		const res = await call("/logout", {}, [await sessionCookie()]);

		expect(res.status).toBe(404);
	});

	it("POST /logout clears the userId cookie and redirects", async () => {
		const res = await call("/logout", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/");
		const cookie = cookieFor(res, "userId") ?? "";
		expect(cookie).toMatch(/Max-Age=0/i);
	});
});

describe("manual sync security", () => {
	it("GET /sync is 404 even when authenticated", async () => {
		await insertUser("20230001");

		const res = await call("/sync", {}, [await sessionCookie()]);

		expect(res.status).toBe(404);
	});

	it("unauthenticated POST /sync redirects without syncing", async () => {
		const syncUser = vi
			.spyOn(SyncService.prototype, "syncUser")
			.mockResolvedValue(SYNC_RESULT);

		const res = await call("/sync", { method: "POST" });

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/");
		expect(syncUser).not.toHaveBeenCalled();
	});

	it("authenticated POST /sync syncs only the authenticated user", async () => {
		await insertUser("20230001");
		await insertUser("20239999");
		const syncUser = vi
			.spyOn(SyncService.prototype, "syncUser")
			.mockResolvedValue(SYNC_RESULT);

		const res = await call("/sync", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard");
		expect(syncUser).toHaveBeenCalledTimes(1);
		expect(syncUser.mock.calls[0][0].id).toBe("20230001");
	});

	it("unauthenticated POST /sync/reset redirects without deleting synced tasks", async () => {
		await insertUser("20230001");
		await env.DB.prepare(
			"INSERT INTO synced_tasks (source, activity_id, ticktick_task_id, user_id, projectId) VALUES ('ucloud', 'a1', 't1', '20230001', 'p1')",
		).run();

		const res = await call("/sync/reset", { method: "POST" });

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/");
		const count = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM synced_tasks WHERE user_id = '20230001'",
		).first<{ cnt: number }>();
		expect(count?.cnt).toBe(1);
	});

	it("authenticated POST /sync/reset clears only the signed-in user's synced tasks", async () => {
		await insertUser("20230001");
		await insertUser("20239999");
		await env.DB.prepare(
			"INSERT INTO synced_tasks (source, activity_id, ticktick_task_id, user_id, projectId) VALUES ('ucloud', 'a1', 't1', '20230001', 'p1'), ('ucloud', 'a2', 't2', '20239999', 'p2')",
		).run();

		const res = await call("/sync/reset", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard?saved=reset-sync");

		const mine = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM synced_tasks WHERE user_id = '20230001'",
		).first<{ cnt: number }>();
		const other = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM synced_tasks WHERE user_id = '20239999'",
		).first<{ cnt: number }>();
		expect(mine?.cnt).toBe(0);
		expect(other?.cnt).toBe(1);

		const dashRes = await call("/dashboard?saved=reset-sync", {}, [
			await sessionCookie(),
		]);
		expect(dashRes.status).toBe(200);
		expect(await dashRes.text()).toContain("同步记录已清空");
	});
});

describe("OAuth CSRF and IDOR protection", () => {
	it("starts the Dida365 flow with a signed state cookie matching the redirect", async () => {
		await insertUser("20230001");

		const res = await call("/oauth/ticktick/login", {}, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("Location") ?? "");
		expect(location.origin).toBe("https://dida365.com");
		expect(location.searchParams.get("client_id")).toBe(
			testEnv.TICKTICK_CLIENT_ID,
		);
		expect(location.searchParams.get("redirect_uri")).toBe(
			testEnv.TICKTICK_REDIRECT_URI,
		);
		const state = location.searchParams.get("state") ?? "";
		expect(state).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
		);

		const stateCookie = cookieFor(res, "ticktick_oauth_state") ?? "";
		expect(stateCookie).toContain("Path=/oauth/ticktick");
		expect(stateCookie).toMatch(/HttpOnly/i);
		expect(cookieValue(stateCookie).startsWith(`${state}.`)).toBe(true);
	});

	it("returns 401 for the callback without a signed session cookie", async () => {
		const res = await call("/oauth/ticktick/callback?code=code&state=state");

		expect(res.status).toBe(401);
	});

	it("returns 400 for the callback when the state cookie is missing", async () => {
		await insertUser("20230001");
		const getAccessToken = vi.spyOn(TickTickClient, "getAccessToken");

		const res = await call(
			"/oauth/ticktick/callback?code=code&state=state",
			{},
			[await sessionCookie()],
		);

		expect(res.status).toBe(400);
		expect(getAccessToken).not.toHaveBeenCalled();
	});

	it("returns 400 for the callback when the state does not match", async () => {
		await insertUser("20230001");
		const getAccessToken = vi.spyOn(TickTickClient, "getAccessToken");

		const res = await call(
			"/oauth/ticktick/callback?code=code&state=other",
			{},
			[
				await sessionCookie(),
				await signedCookie(
					"ticktick_oauth_state",
					"expected",
					"/oauth/ticktick",
				),
			],
		);

		expect(res.status).toBe(400);
		expect(getAccessToken).not.toHaveBeenCalled();
	});

	it("saves the token for the authenticated user and renders the project picker", async () => {
		await insertUser("20230001");
		await insertUser("20239999", { ticktick_access_token: "victim-token" });
		const getAccessToken = vi
			.spyOn(TickTickClient, "getAccessToken")
			.mockResolvedValue({ access_token: "new-ticktick-token" });
		vi.spyOn(TickTickClient.prototype, "getProjects").mockResolvedValue([
			{ id: "project-1", name: "My Project" },
		]);
		const state = "matching-state";

		const res = await call(
			`/oauth/ticktick/callback?code=code-123&state=${state}`,
			{},
			[
				await sessionCookie(),
				await signedCookie("ticktick_oauth_state", state, "/oauth/ticktick"),
			],
		);

		expect(res.status).toBe(200);
		expect(getAccessToken).toHaveBeenCalledWith(
			testEnv.TICKTICK_CLIENT_ID,
			testEnv.TICKTICK_CLIENT_SECRET,
			"code-123",
			testEnv.TICKTICK_REDIRECT_URI,
		);
		const body = await res.text();
		expect(body).toContain("My Project");
		expect(body).not.toContain('name="userId"');

		expect((await getUser("20230001"))?.ticktick_access_token).toBe(
			"new-ticktick-token",
		);
		expect((await getUser("20239999"))?.ticktick_access_token).toBe(
			"victim-token",
		);

		const cleared = cookieFor(res, "ticktick_oauth_state") ?? "";
		expect(cleared).toMatch(/Max-Age=0/i);
	});

	it("POST /oauth/ticktick/select-project redirects unauthenticated requests", async () => {
		const res = await call(
			"/oauth/ticktick/select-project",
			formBody({ projectId: "project-1" }),
		);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/");
	});

	it("POST /oauth/ticktick/select-project rejects a blank projectId", async () => {
		await insertUser("20230001");

		const res = await call(
			"/oauth/ticktick/select-project",
			formBody({ projectId: "   " }),
			[await sessionCookie()],
		);

		expect(res.status).toBe(400);
	});

	it("POST /oauth/ticktick/select-project ignores a spoofed userId", async () => {
		await insertUser("20230001");
		await insertUser("20239999", { ticktick_project_id: "victim-project" });

		const res = await call(
			"/oauth/ticktick/select-project",
			formBody({ projectId: "project-1", userId: "20239999" }),
			[await sessionCookie()],
		);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard");
		expect((await getUser("20230001"))?.ticktick_project_id).toBe("project-1");
		expect((await getUser("20239999"))?.ticktick_project_id).toBe(
			"victim-project",
		);
	});
});

describe("custom reminders settings & Chinese UI", () => {
	it("renders the Chinese login page", async () => {
		const res = await call("/");
		const body = await res.text();

		expect(res.status).toBe(200);
		expect(body).toContain('lang="zh-CN"');
		expect(body).toContain("UCloud 作业同步");
		expect(body).toContain("登录控制台");
	});

	it("saves multiple preset and custom reminders and displays them on the dashboard", async () => {
		await insertUser("20230001");
		const params = new URLSearchParams();
		params.append("reminders", "TRIGGER:PT0S");
		params.append("reminders", "TRIGGER:-PT30M");
		params.append("reminders", "TRIGGER:-P1D");
		params.append("customValue", "12");
		params.append("customUnit", "hours");

		const res = await call(
			"/settings/reminders",
			{
				method: "POST",
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
				body: params.toString(),
			},
			[await sessionCookie()],
		);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard?saved=reminders");

		const stored = await getUser("20230001");
		expect(stored?.ticktick_reminders).toBe(
			JSON.stringify([
				"TRIGGER:-P1D",
				"TRIGGER:-PT12H",
				"TRIGGER:-PT30M",
				"TRIGGER:PT0S",
			]),
		);

		const dashRes = await call("/dashboard?saved=reminders", {}, [
			await sessionCookie(),
		]);
		const dashHtml = await dashRes.text();
		expect(dashRes.status).toBe(200);
		expect(dashHtml).toContain("提醒设置已保存");
		expect(dashHtml).toContain("截止前 1 天");
		expect(dashHtml).toContain("截止前 12 小时");
		expect(dashHtml).toContain("截止前 30 分钟");
		expect(dashHtml).toContain("截止时准时提醒");
		expect(dashHtml).toContain("已选 4 / 5");
	});

	it("allows clearing all reminders to an empty list", async () => {
		await insertUser("20230001", {
			ticktick_reminders: JSON.stringify(["TRIGGER:-P1D"]),
		});

		const res = await call("/settings/reminders", formBody({}), [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect((await getUser("20230001"))?.ticktick_reminders).toBe("[]");
	});

	it("rejects more than 5 reminders with 400", async () => {
		await insertUser("20230001");
		const params = new URLSearchParams();
		for (const trigger of [
			"TRIGGER:PT0S",
			"TRIGGER:-PT30M",
			"TRIGGER:-PT1H",
			"TRIGGER:-PT12H",
			"TRIGGER:-P1D",
			"TRIGGER:-P2D",
		]) {
			params.append("reminders", trigger);
		}

		const res = await call(
			"/settings/reminders",
			{
				method: "POST",
				headers: { "Content-Type": "application/x-www-form-urlencoded" },
				body: params.toString(),
			},
			[await sessionCookie()],
		);

		expect(res.status).toBe(400);
		expect(await res.text()).toContain("最多只能设置 5 条提醒");
	});

	it("rejects invalid trigger syntax with 400", async () => {
		await insertUser("20230001");

		const res = await call(
			"/settings/reminders",
			formBody({ reminders: "INVALID_TRIGGER" }),
			[await sessionCookie()],
		);

		expect(res.status).toBe(400);
		expect(await res.text()).toContain("提醒设置无效");
	});
});

describe("private ICS subscription", () => {
	const ICS_TOKEN = "a".repeat(64);
	const OTHER_TOKEN = "b".repeat(64);
	const DUE = "2026-12-31T23:59:00+0800";

	it("redirects unauthenticated ICS settings actions to /", async () => {
		for (const path of ["/settings/ics/toggle", "/settings/ics/regenerate"]) {
			const res = await call(path, { method: "POST" });

			expect(res.status).toBe(302);
			expect(res.headers.get("Location")).toBe("/");
		}
	});

	it("enables ICS with a generated token, renders the feed URL, then disables without losing the token", async () => {
		await insertUser("20230001");

		const res = await call("/settings/ics/toggle", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard?saved=ics-enabled");

		const enabled = await getUser("20230001");
		expect(enabled?.ics_enabled).toBe(1);
		expect(enabled?.ics_token).toMatch(/^[0-9a-f]{64}$/);
		const token = enabled?.ics_token ?? "";

		const dashRes = await call("/dashboard?saved=ics-enabled", {}, [
			await sessionCookie(),
		]);
		const dashHtml = await dashRes.text();
		expect(dashRes.status).toBe(200);
		expect(dashHtml).toContain("日历订阅已开启");
		expect(dashHtml).toContain(`http://localhost/cal/${token}.ics`);
		expect(dashHtml).toContain(`webcal://localhost/cal/${token}.ics`);

		const disableRes = await call("/settings/ics/toggle", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(disableRes.status).toBe(302);
		expect(disableRes.headers.get("Location")).toBe("/dashboard");
		const disabled = await getUser("20230001");
		expect(disabled?.ics_enabled).toBe(0);
		expect(disabled?.ics_token).toBe(token);
	});

	it("rotates the token on regenerate and invalidates the old feed URL", async () => {
		await insertUser("20230001", {
			ics_token: ICS_TOKEN,
			ics_enabled: 1,
		});

		const res = await call("/settings/ics/regenerate", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard?saved=ics-rotated");

		const row = await getUser("20230001");
		expect(row?.ics_token).toMatch(/^[0-9a-f]{64}$/);
		expect(row?.ics_token).not.toBe(ICS_TOKEN);
		expect(row?.ics_enabled).toBe(1);

		const oldRes = await call(`/cal/${ICS_TOKEN}.ics`);
		expect(oldRes.status).toBe(404);
	});

	it.each([
		["a malformed token", "/cal/not-a-token.ics"],
		["an unknown token", `/cal/${OTHER_TOKEN}.ics`],
	])("returns 404 for %s", async (_label, path) => {
		await insertUser("20230001");

		const res = await call(path);

		expect(res.status).toBe(404);
	});

	it("returns 404 when the subscription is disabled", async () => {
		await insertUser("20230001", { ics_token: ICS_TOKEN, ics_enabled: 0 });

		const res = await call(`/cal/${ICS_TOKEN}.ics`);

		expect(res.status).toBe(404);
	});

	it("serves a VEVENT feed with alarms and omits completed assignments", async () => {
		await insertUser("20230001", {
			ics_token: ICS_TOKEN,
			ics_enabled: 1,
			ticktick_reminders: JSON.stringify(["TRIGGER:-P1D"]),
		});
		await insertAssignment("ucloud", "a1", "20230001", {
			title: "UndoneAssignment",
			due_date: DUE,
		});
		await insertAssignment("ketangpai", "a2", "20230001", {
			title: "CompletedAssignment",
			due_date: DUE,
			source_status: 2,
		});

		const res = await call(`/cal/${ICS_TOKEN}.ics`);

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe(
			"text/calendar; charset=utf-8",
		);
		expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
		expect(res.headers.get("ETag")).toMatch(/^W\/"[0-9a-f]{24}"$/);
		const body = await res.text();
		expect(body).toContain("BEGIN:VEVENT");
		expect(body).toContain("SUMMARY:UndoneAssignment");
		expect(body).toContain("BEGIN:VALARM");
		expect(body).toContain("TRIGGER:-P1D");
		expect(body).not.toContain("SUMMARY:CompletedAssignment");
	});

	it("serves VTODO entries including undated assignments", async () => {
		await insertUser("20230001", {
			ics_token: ICS_TOKEN,
			ics_enabled: 1,
		});
		await insertAssignment("ucloud", "a1", "20230001", {
			title: "UndatedAssignment",
			due_date: null,
		});

		const res = await call(`/cal/${ICS_TOKEN}.ics?type=vtodo`);

		expect(res.status).toBe(200);
		const body = await res.text();
		expect(body).toContain("BEGIN:VTODO");
		expect(body).toContain("SUMMARY:UndatedAssignment");
		expect(body).not.toContain("BEGIN:VEVENT");
	});

	it("returns 304 with an empty body when If-None-Match matches", async () => {
		await insertUser("20230001", {
			ics_token: ICS_TOKEN,
			ics_enabled: 1,
		});
		await insertAssignment("ucloud", "a1", "20230001", { due_date: DUE });

		const first = await call(`/cal/${ICS_TOKEN}.ics`);
		const etag = first.headers.get("ETag") ?? "";
		expect(etag).not.toBe("");

		const second = await call(`/cal/${ICS_TOKEN}.ics`, {
			headers: { "If-None-Match": `W/"other", ${etag}` },
		});

		expect(second.status).toBe(304);
		expect(second.headers.get("ETag")).toBe(etag);
		expect(await second.text()).toBe("");
	});

	it("POST /sync/reset clears synced tasks and assignments for the signed-in user only", async () => {
		await insertUser("20230001");
		await insertUser("20239999");
		await env.DB.prepare(
			"INSERT INTO synced_tasks (source, activity_id, ticktick_task_id, user_id, projectId) VALUES ('ucloud', 'a1', 't1', '20230001', 'p1'), ('ucloud', 'a2', 't2', '20239999', 'p2')",
		).run();
		await insertAssignment("ucloud", "a1", "20230001");
		await insertAssignment("ucloud", "a2", "20239999");

		const res = await call("/sync/reset", { method: "POST" }, [
			await sessionCookie(),
		]);

		expect(res.status).toBe(302);
		expect(res.headers.get("Location")).toBe("/dashboard?saved=reset-sync");

		const mineTasks = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM synced_tasks WHERE user_id = '20230001'",
		).first<{ cnt: number }>();
		const mineAssignments = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM assignments WHERE user_id = '20230001'",
		).first<{ cnt: number }>();
		const otherTasks = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM synced_tasks WHERE user_id = '20239999'",
		).first<{ cnt: number }>();
		const otherAssignments = await env.DB.prepare(
			"SELECT COUNT(*) AS cnt FROM assignments WHERE user_id = '20239999'",
		).first<{ cnt: number }>();

		expect(mineTasks?.cnt).toBe(0);
		expect(mineAssignments?.cnt).toBe(0);
		expect(otherTasks?.cnt).toBe(1);
		expect(otherAssignments?.cnt).toBe(1);
	});
});

describe("XSS regression", () => {
	it("escapes a malicious code_key inside the bind page", async () => {
		await insertUser("20230001");
		const payload = '"; alert(1); //</script>';
		vi.spyOn(KetangpaiClient, "getLoginQRCode").mockResolvedValue({
			time: 0,
			url: "https://example.com/qr.png",
			code_key: payload,
		});

		const res = await call("/dashboard/bind-ketangpai", {}, [
			await sessionCookie(),
		]);
		const body = await res.text();

		expect(res.status).toBe(200);
		expect(body).toContain(
			'data-code-key="&quot;; alert(1); //&lt;/script&gt;"',
		);
		expect(body).not.toContain(payload);
		expect(body).not.toContain('<script>"; alert(1)');
	});
});

describe("scheduled handler", () => {
	interface BatchMessage {
		body: SyncQueueMessage;
		contentType: "json";
	}

	it("batches 250 users into chunks of 100", async () => {
		const ids = Array.from({ length: 250 }, (_, i) => `user-${i}`);
		vi.spyOn(SyncService.prototype, "listSyncUserIds").mockResolvedValue(ids);
		const sendBatch = vi
			.fn<(messages: BatchMessage[]) => Promise<void>>()
			.mockResolvedValue(undefined);
		const fakeEnv = {
			...testEnv,
			SYNC_QUEUE: { sendBatch },
		} as unknown as Bindings;

		await worker.scheduled({} as ScheduledController, fakeEnv, executionCtx());

		expect(sendBatch).toHaveBeenCalledTimes(3);
		const batches = sendBatch.mock.calls.map((callArgs) => callArgs[0]);
		expect(batches.map((batch) => batch.length)).toEqual([100, 100, 50]);
		expect(batches.flat().map((message) => message.body.userId)).toEqual(ids);
		expect(
			batches.flat().every((message) => message.contentType === "json"),
		).toBe(true);
	});

	it("propagates sendBatch failures", async () => {
		vi.spyOn(SyncService.prototype, "listSyncUserIds").mockResolvedValue([
			"user-1",
		]);
		const sendBatch = vi
			.fn<(messages: BatchMessage[]) => Promise<void>>()
			.mockRejectedValue(new Error("queue down"));
		const fakeEnv = {
			...testEnv,
			SYNC_QUEUE: { sendBatch },
		} as unknown as Bindings;

		await expect(
			worker.scheduled({} as ScheduledController, fakeEnv, executionCtx()),
		).rejects.toThrow("queue down");
	});
});

interface QueueTestMessage {
	id: string;
	timestamp: Date;
	body: { userId: string };
	attempts: number;
	ack: () => void;
	retry: () => void;
}

describe("queue handler", () => {
	function queueMessage(userId: string): QueueTestMessage {
		return {
			id: `msg-${userId}`,
			timestamp: new Date(),
			body: { userId },
			attempts: 1,
			ack: vi.fn(),
			retry: vi.fn(),
		};
	}

	async function runQueue(message: QueueTestMessage) {
		const batch = {
			queue: "ucloudsync-queue",
			messages: [message],
		} as unknown as SyncBatch;
		await worker.queue(batch, testEnv, executionCtx());
	}

	it("acks when the user is not found", async () => {
		vi.spyOn(SyncService.prototype, "getUserById").mockResolvedValue(null);
		const message = queueMessage("missing-user");

		await runQueue(message);

		expect(message.ack).toHaveBeenCalledTimes(1);
		expect(message.retry).not.toHaveBeenCalled();
	});

	it("acks when the sync succeeds", async () => {
		vi.spyOn(SyncService.prototype, "getUserById").mockResolvedValue({
			id: "20230001",
		} as UserRow);
		vi.spyOn(SyncService.prototype, "syncUser").mockResolvedValue(SYNC_RESULT);
		const message = queueMessage("20230001");

		await runQueue(message);

		expect(message.ack).toHaveBeenCalledTimes(1);
		expect(message.retry).not.toHaveBeenCalled();
	});

	it("acks when syncUser throws a non-retryable error", async () => {
		vi.spyOn(SyncService.prototype, "getUserById").mockResolvedValue({
			id: "20230001",
		} as UserRow);
		vi.spyOn(SyncService.prototype, "syncUser").mockRejectedValue(
			Object.assign(new Error("revoked token"), { retryable: false }),
		);
		const message = queueMessage("20230001");

		await runQueue(message);

		expect(message.ack).toHaveBeenCalledTimes(1);
		expect(message.retry).not.toHaveBeenCalled();
	});

	it("retries when syncUser throws a normal error", async () => {
		vi.spyOn(SyncService.prototype, "getUserById").mockResolvedValue({
			id: "20230001",
		} as UserRow);
		vi.spyOn(SyncService.prototype, "syncUser").mockRejectedValue(
			new Error("temporary failure"),
		);
		const message = queueMessage("20230001");

		await runQueue(message);

		expect(message.retry).toHaveBeenCalledTimes(1);
		expect(message.ack).not.toHaveBeenCalled();
	});
});
