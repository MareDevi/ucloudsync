import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { TickTickClient } from "./adapters/ticktick";
import { KetangpaiClient } from "./clients/ketangpai";
import { UcloudClient } from "./clients/ucloud";
import type { SyncQueueMessage, UserRow } from "./services/sync";
import { SyncService } from "./services/sync";
import { CryptoHelper } from "./utils/crypto";
import {
	buildIcsCalendar,
	computeIcsEtag,
	generateIcsToken,
	ICS_TOKEN_REGEX,
	type IcsAssignmentItem,
	type IcsFeedMode,
} from "./utils/ics";
import {
	buildCustomReminderTrigger,
	parseUserReminders,
	type ReminderUnit,
	validateReminderTriggers,
} from "./utils/reminders";
import {
	DashboardPage,
	ErrorPage,
	KetangpaiBindPage,
	LoginPage,
	ProjectSelectPage,
} from "./views/dashboard";

type Bindings = {
	DB: D1Database;
	SYNC_QUEUE: Queue<SyncQueueMessage>;
	TICKTICK_CLIENT_ID: string;
	TICKTICK_CLIENT_SECRET: string;
	TICKTICK_REDIRECT_URI: string;
	UCLOUD_SECRET: string; // 用于加密存储密码和签名 Cookie 的密钥
};

type AppContext = Context<{ Bindings: Bindings }>;

type IcsFeedUserRow = {
	id: string;
	ticktick_reminders: string | null;
	last_sync_time: number | null;
	updated_at: number | null;
	ics_enabled: number | null;
};

const app = new Hono<{ Bindings: Bindings }>();

// Mandatory signing/encryption secret; never fall back to another secret.
const getRequiredSecret = (env: Bindings): string => {
	const secret = env.UCLOUD_SECRET?.trim();
	if (!secret) throw new Error("UCLOUD_SECRET environment secret is required");
	return secret;
};

// Helper to get CryptoHelper instance
const getCrypto = (env: Bindings) => new CryptoHelper(getRequiredSecret(env));

// Secure cookies need HTTPS; allow plain HTTP for local dev.
const isSecureRequest = (url: string): boolean =>
	new URL(url).protocol === "https:";

const getAuthenticatedUserId = async (
	c: AppContext,
): Promise<string | null> => {
	const userId = await getSignedCookie(c, getRequiredSecret(c.env), "userId");
	return typeof userId === "string" && userId ? userId : null;
};

// --- Routes ---

app.get("/", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (userId) return c.redirect("/dashboard");
	return c.render(<LoginPage />);
});

app.post("/login", async (c) => {
	const body = await c.req.parseBody();
	const userId = typeof body.userId === "string" ? body.userId.trim() : "";
	const ucloudPassword = body.ucloudPassword;
	if (!userId || typeof ucloudPassword !== "string" || !ucloudPassword) {
		return c.html(
			<ErrorPage title="信息不完整" message="请输入学号和密码。" />,
			400,
		);
	}

	try {
		// 1. 验证登录并获取 token
		const userInfo = await UcloudClient.login(userId, ucloudPassword);

		// 2. 加密密码后存储
		const crypto = getCrypto(c.env);
		const encryptedPassword = await crypto.encrypt(ucloudPassword);

		await c.env.DB.prepare(
			`INSERT INTO users (id, ucloud_account, ucloud_password, ucloud_access_token, ucloud_refresh_token, ucloud_user_id)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         ucloud_password = EXCLUDED.ucloud_password,
         ucloud_access_token = EXCLUDED.ucloud_access_token,
         ucloud_refresh_token = EXCLUDED.ucloud_refresh_token,
         ucloud_user_id = EXCLUDED.ucloud_user_id,
         updated_at = (strftime('%s', 'now'))`,
		)
			.bind(
				userId,
				userId,
				encryptedPassword,
				userInfo.access_token,
				userInfo.refresh_token,
				userInfo.user_id,
			)
			.run();

		// 3. 设置签名 Cookie
		await setSignedCookie(c, "userId", userId, getRequiredSecret(c.env), {
			maxAge: 60 * 60 * 24 * 30,
			path: "/",
			httpOnly: true,
			secure: isSecureRequest(c.req.url),
			sameSite: "Lax",
		});

		return c.redirect("/dashboard");
	} catch (error) {
		console.error("UCloud login failed:", error);
		const message =
			error instanceof Error && error.message.includes("Captcha")
				? "登录需要图形验证码，当前环境暂不支持自动验证，请稍后再试。"
				: "学号或密码错误，或 UCloud 登录失败，请重试。";
		return c.render(<ErrorPage message={message} title="登录失败" />);
	}
});

app.post("/logout", (c) => {
	deleteCookie(c, "userId", {
		path: "/",
		httpOnly: true,
		secure: isSecureRequest(c.req.url),
		sameSite: "Lax",
	});
	return c.redirect("/");
});

// --- Public ICS feed ---

app.get("/cal/:token", async (c) => {
	const rawParam = c.req.param("token");
	const token = rawParam.replace(/\.ics$/i, "");
	if (!ICS_TOKEN_REGEX.test(token)) return c.text("Not Found", 404);

	const user = await c.env.DB.prepare(
		"SELECT id, ticktick_reminders, last_sync_time, updated_at, ics_enabled FROM users WHERE ics_token = ?",
	)
		.bind(token)
		.first<IcsFeedUserRow>();
	// Never reveal whether the token exists but the subscription is paused.
	if (!user || user.ics_enabled !== 1) return c.text("Not Found", 404);

	const { results: rows } = await c.env.DB.prepare(
		`SELECT source, activity_id, title, content, due_date, source_status, updated_at
     FROM assignments
     WHERE user_id = ? AND source_status = 0
     ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC, activity_id ASC`,
	)
		.bind(user.id)
		.all<IcsAssignmentItem>();

	const mode: IcsFeedMode =
		c.req.query("type")?.toLowerCase() === "vtodo" ? "todo" : "event";

	// Deterministic DTSTAMP keeps the ETag stable between content changes.
	const latestTs = Math.max(
		user.last_sync_time ?? 0,
		user.updated_at ?? 0,
		...rows.map((row) => row.updated_at ?? 0),
	);
	const icsContent = buildIcsCalendar(rows, {
		mode,
		reminders: parseUserReminders(user.ticktick_reminders),
		now: latestTs > 0 ? new Date(latestTs * 1000) : new Date(0),
	});
	const etag = await computeIcsEtag(icsContent);

	const ifNoneMatch = c.req.header("If-None-Match");
	const etagMatched = ifNoneMatch
		?.split(",")
		.map((value) => value.trim())
		.includes(etag);
	if (etagMatched) {
		return new Response(null, {
			status: 304,
			headers: {
				ETag: etag,
				"Cache-Control": "private, max-age=300",
				"X-Robots-Tag": "noindex, nofollow",
			},
		});
	}

	return new Response(icsContent, {
		status: 200,
		headers: {
			"Content-Type": "text/calendar; charset=utf-8",
			"Content-Disposition": 'inline; filename="ucloudsync.ics"',
			"Cache-Control": "private, max-age=300",
			ETag: etag,
			"X-Robots-Tag": "noindex, nofollow",
		},
	});
});

app.get("/dashboard", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const user = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?")
		.bind(userId)
		.first<UserRow>();
	if (!user) {
		deleteCookie(c, "userId", {
			path: "/",
			httpOnly: true,
			secure: isSecureRequest(c.req.url),
			sameSite: "Lax",
		});
		return c.redirect("/");
	}

	const saved = c.req.query("saved");
	const notice =
		saved === "reminders"
			? "提醒设置已保存，将在下次同步时生效；点击下方「立即手动同步」可马上更新现有未完成作业。"
			: saved === "reset-sync"
				? "同步记录已清空，下次同步或点击「立即手动同步」将重新拉取所有未完成作业。"
				: saved === "ics-enabled"
					? "日历订阅已开启，点击下方「立即手动同步」即可写入最新作业并供日历订阅拉取。"
					: saved === "ics-rotated"
						? "订阅链接已重置，旧链接已立即失效，请在日历应用中替换为新链接。"
						: undefined;

	const origin = new URL(c.req.url).origin;

	return c.render(
		<DashboardPage user={user} notice={notice} origin={origin} />,
	);
});

app.get("/dashboard/reselect-project", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const user = await c.env.DB.prepare(
		"SELECT ticktick_access_token FROM users WHERE id = ?",
	)
		.bind(userId)
		.first<{ ticktick_access_token: string }>();
	if (!user?.ticktick_access_token) return c.redirect("/oauth/ticktick/login");

	try {
		const client = new TickTickClient(user.ticktick_access_token);
		const projects = await client.getProjects();
		return c.render(<ProjectSelectPage projects={projects} />);
	} catch (e) {
		console.error("Failed to load TickTick projects:", e);
		return c.redirect("/oauth/ticktick/login");
	}
});

app.get("/dashboard/bind-ketangpai", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	try {
		const qrData = await KetangpaiClient.getLoginQRCode();
		return c.render(
			<KetangpaiBindPage qrUrl={qrData.url} codeKey={qrData.code_key} />,
		);
	} catch (e) {
		console.error("Failed to get Ketangpai QR code:", e);
		return c.render(
			<ErrorPage
				title="获取二维码失败"
				message="暂时无法获取课堂派登录二维码，请稍后重试。"
				backHref="/dashboard"
				backLabel="返回控制台"
			/>,
		);
	}
});

// --- Settings Toggles ---

app.post("/settings/toggle/ucloud", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");
	await c.env.DB.prepare(
		`UPDATE users SET ucloud_enabled = CASE WHEN ucloud_enabled = 1 THEN 0 ELSE 1 END,
       updated_at = (strftime('%s', 'now')) WHERE id = ?`,
	)
		.bind(userId)
		.run();
	return c.redirect("/dashboard");
});

app.post("/settings/toggle/ketangpai", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");
	await c.env.DB.prepare(
		`UPDATE users SET ketangpai_enabled = CASE WHEN ketangpai_enabled = 1 THEN 0 ELSE 1 END,
       updated_at = (strftime('%s', 'now')) WHERE id = ?`,
	)
		.bind(userId)
		.run();
	return c.redirect("/dashboard");
});

app.post("/settings/toggle/ticktick", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");
	await c.env.DB.prepare(
		`UPDATE users SET ticktick_enabled = CASE WHEN ticktick_enabled = 1 THEN 0 ELSE 1 END,
       updated_at = (strftime('%s', 'now')) WHERE id = ?`,
	)
		.bind(userId)
		.run();
	return c.redirect("/dashboard");
});

app.post("/settings/reminders", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const body = await c.req.parseBody({ all: true });
	const rawField = body.reminders;
	const rawList: string[] = [];

	if (Array.isArray(rawField)) {
		for (const item of rawField) {
			if (typeof item === "string") rawList.push(item);
		}
	} else if (typeof rawField === "string") {
		rawList.push(rawField);
	}

	const rawCustomValue = Array.isArray(body.customValue)
		? body.customValue[0]
		: body.customValue;
	const rawCustomUnit = Array.isArray(body.customUnit)
		? body.customUnit[0]
		: body.customUnit;

	if (typeof rawCustomValue === "string" && rawCustomValue.trim() !== "") {
		const trimmedValue = rawCustomValue.trim();
		const parsedValue = /^\d+$/.test(trimmedValue)
			? Number.parseInt(trimmedValue, 10)
			: Number.NaN;
		const unit: ReminderUnit | null =
			rawCustomUnit === "minutes" ||
			rawCustomUnit === "hours" ||
			rawCustomUnit === "days"
				? rawCustomUnit
				: null;

		if (!Number.isInteger(parsedValue) || !unit) {
			return c.html(
				<ErrorPage
					title="提醒设置无效"
					message="自定义提醒时间格式不正确，请输入有效的非负整数并选择时间单位。"
					backHref="/dashboard"
					backLabel="返回控制台"
				/>,
				400,
			);
		}

		const customTrigger = buildCustomReminderTrigger(parsedValue, unit);
		if (!customTrigger) {
			return c.html(
				<ErrorPage
					title="提醒设置无效"
					message="自定义提醒时间超出允许范围（最多提前 365 天）。"
					backHref="/dashboard"
					backLabel="返回控制台"
				/>,
				400,
			);
		}
		rawList.push(customTrigger);
	}

	const validation = validateReminderTriggers(rawList);
	if (!validation.ok) {
		return c.html(
			<ErrorPage
				title="提醒设置无效"
				message={validation.error}
				backHref="/dashboard"
				backLabel="返回控制台"
			/>,
			400,
		);
	}

	await c.env.DB.prepare(
		"UPDATE users SET ticktick_reminders = ?, updated_at = (strftime('%s', 'now')) WHERE id = ?",
	)
		.bind(JSON.stringify(validation.reminders), userId)
		.run();

	return c.redirect("/dashboard?saved=reminders");
});

// --- ICS subscription settings ---

app.post("/settings/ics/toggle", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const row = await c.env.DB.prepare(
		"SELECT ics_token, ics_enabled FROM users WHERE id = ?",
	)
		.bind(userId)
		.first<{ ics_token: string | null; ics_enabled: number | null }>();
	if (!row) return c.redirect("/");

	if ((row.ics_enabled ?? 0) === 1) {
		await c.env.DB.prepare(
			"UPDATE users SET ics_enabled = 0, updated_at = (strftime('%s', 'now')) WHERE id = ?",
		)
			.bind(userId)
			.run();
		return c.redirect("/dashboard");
	}

	const token = row.ics_token?.trim() || generateIcsToken();
	await c.env.DB.prepare(
		"UPDATE users SET ics_enabled = 1, ics_token = ?, updated_at = (strftime('%s', 'now')) WHERE id = ?",
	)
		.bind(token, userId)
		.run();
	return c.redirect("/dashboard?saved=ics-enabled");
});

app.post("/settings/ics/regenerate", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const token = generateIcsToken();
	await c.env.DB.prepare(
		"UPDATE users SET ics_token = ?, ics_enabled = 1, updated_at = (strftime('%s', 'now')) WHERE id = ?",
	)
		.bind(token, userId)
		.run();
	return c.redirect("/dashboard?saved=ics-rotated");
});

// --- OAuth Handlers ---

app.get("/oauth/ticktick/login", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const oauthState = crypto.randomUUID();
	await setSignedCookie(
		c,
		"ticktick_oauth_state",
		oauthState,
		getRequiredSecret(c.env),
		{
			maxAge: 600,
			path: "/oauth/ticktick",
			httpOnly: true,
			secure: isSecureRequest(c.req.url),
			sameSite: "Lax",
		},
	);

	const url = `https://dida365.com/oauth/authorize?client_id=${encodeURIComponent(c.env.TICKTICK_CLIENT_ID)}&redirect_uri=${encodeURIComponent(c.env.TICKTICK_REDIRECT_URI)}&response_type=code&scope=tasks:write%20tasks:read&state=${encodeURIComponent(oauthState)}`;
	return c.redirect(url);
});

app.get("/oauth/ticktick/callback", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) {
		return c.html(
			<ErrorPage
				title="登录已过期"
				message="登录状态已过期，请重新登录后再连接滴答清单。"
			/>,
			401,
		);
	}

	const code = c.req.query("code");
	const state = c.req.query("state");
	const expectedState = await getSignedCookie(
		c,
		getRequiredSecret(c.env),
		"ticktick_oauth_state",
	);
	deleteCookie(c, "ticktick_oauth_state", {
		path: "/oauth/ticktick",
		httpOnly: true,
		secure: isSecureRequest(c.req.url),
		sameSite: "Lax",
	});

	if (
		!code ||
		!state ||
		typeof expectedState !== "string" ||
		state !== expectedState
	) {
		return c.html(
			<ErrorPage
				title="授权验证失败"
				message="OAuth 授权状态无效或已过期，请返回后重新连接滴答清单。"
				backHref="/dashboard"
				backLabel="返回控制台"
			/>,
			400,
		);
	}

	try {
		const { access_token } = await TickTickClient.getAccessToken(
			c.env.TICKTICK_CLIENT_ID,
			c.env.TICKTICK_CLIENT_SECRET,
			code,
			c.env.TICKTICK_REDIRECT_URI,
		);
		const client = new TickTickClient(access_token);
		const projects = await client.getProjects();

		await c.env.DB.prepare(
			"UPDATE users SET ticktick_access_token = ?, updated_at = (strftime('%s', 'now')) WHERE id = ?",
		)
			.bind(access_token, userId)
			.run();
		return c.render(<ProjectSelectPage projects={projects} />);
	} catch (e) {
		console.error("TickTick OAuth binding failed:", e);
		return c.html(
			<ErrorPage
				title="连接失败"
				message="连接滴答清单账号失败，请稍后重试。"
				backHref="/dashboard"
				backLabel="返回控制台"
			/>,
			500,
		);
	}
});

app.post("/oauth/ticktick/select-project", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const body = await c.req.parseBody();
	const projectId = body.projectId;
	if (typeof projectId !== "string" || projectId.trim().length === 0) {
		return c.html(
			<ErrorPage
				title="清单无效"
				message="请选择一个有效的滴答清单目标清单。"
				backHref="/dashboard/reselect-project"
				backLabel="重新选择"
			/>,
			400,
		);
	}

	await c.env.DB.prepare(
		"UPDATE users SET ticktick_project_id = ?, updated_at = (strftime('%s', 'now')) WHERE id = ?",
	)
		.bind(projectId.trim(), userId)
		.run();
	return c.redirect("/dashboard");
});

// --- API ---

app.get("/api/ketangpai/check-status", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	const codeKey = c.req.query("code_key");
	if (!userId || !codeKey)
		return c.json({ status: "error", message: "Missing params" }, 400);

	try {
		const result = await KetangpaiClient.checkWechatCode(codeKey);
		if (result.token) {
			await c.env.DB.prepare(
				"UPDATE users SET ketangpai_token = ?, ketangpai_uid = ?, ketangpai_enabled = 1, updated_at = (strftime('%s', 'now')) WHERE id = ?",
			)
				.bind(result.token, result.uid, userId)
				.run();
			return c.json({ status: "success" });
		}
		return c.json({ status: "pending" });
	} catch (e) {
		console.error("Ketangpai status check failed:", e);
		return c.json(
			{ status: "error", message: "Failed to check login status." },
			500,
		);
	}
});

app.post("/sync", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	const syncService = new SyncService(c.env.DB, getCrypto(c.env));
	try {
		const user = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?")
			.bind(userId)
			.first<UserRow>();
		if (user) await syncService.syncUser(user);
	} catch (e) {
		console.error("Manual sync failed:", e);
	}
	return c.redirect("/dashboard");
});

app.post("/sync/reset", async (c) => {
	const userId = await getAuthenticatedUserId(c);
	if (!userId) return c.redirect("/");

	await c.env.DB.prepare("DELETE FROM synced_tasks WHERE user_id = ?")
		.bind(userId)
		.run();
	await c.env.DB.prepare("DELETE FROM assignments WHERE user_id = ?")
		.bind(userId)
		.run();
	return c.redirect("/dashboard?saved=reset-sync");
});

export default {
	fetch: app.fetch,
	async scheduled(
		_controller: ScheduledController,
		env: Bindings,
		_ctx: ExecutionContext,
	) {
		const crypto = getCrypto(env);
		const syncService = new SyncService(env.DB, crypto);

		const userIds = await syncService.listSyncUserIds();
		if (userIds.length === 0) return;

		const BATCH_SIZE = 100;
		const enqueuePromises: Promise<void>[] = [];

		for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
			const batchMessages = userIds
				.slice(i, i + BATCH_SIZE)
				.map((userId) => ({ body: { userId }, contentType: "json" as const }));
			enqueuePromises.push(env.SYNC_QUEUE.sendBatch(batchMessages));
		}

		try {
			await Promise.all(enqueuePromises);
		} catch (error) {
			console.error("Failed to enqueue scheduled sync batch:", error);
			throw error;
		}
	},
	async queue(
		batch: MessageBatch<SyncQueueMessage>,
		env: Bindings,
		_ctx: ExecutionContext,
	) {
		const crypto = getCrypto(env);
		const syncService = new SyncService(env.DB, crypto);

		for (const message of batch.messages) {
			try {
				const { userId } = message.body;
				const user = await syncService.getUserById(userId);

				if (!user) {
					console.warn(
						`Queue sync skipped: user ${userId} not found (message ${message.id}).`,
					);
					message.ack();
					continue;
				}

				await syncService.syncUser(user);
				message.ack();
			} catch (error) {
				console.error("Queue sync failed for message:", {
					messageId: message.id,
					attempts: message.attempts,
					userId: message.body.userId,
					error,
				});
				// Permanent failures (e.g. revoked tokens) can opt out of retries.
				const isRetryable =
					typeof error === "object" && error !== null && "retryable" in error
						? Boolean(error.retryable)
						: true;
				if (isRetryable) {
					message.retry();
				} else {
					message.ack();
				}
			}
		}
	},
} satisfies ExportedHandler<Bindings, SyncQueueMessage>;
