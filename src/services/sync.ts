import {
	formatTickTickDate,
	TickTickApiError,
	TickTickClient,
} from "../adapters/ticktick";
import { KetangpaiAuthError, KetangpaiClient } from "../clients/ketangpai";
import { UcloudAuthError, UcloudClient } from "../clients/ucloud";
import type { KetangpaiTodoItem } from "../types/ketangpai";
import type { TickTickProjectData, TickTickTask } from "../types/ticktick";
import type { UcloudUndoneData, UcloudUndoneDetailData } from "../types/ucloud";
import type { CryptoHelper } from "../utils/crypto";
import { parseKetangpaiDate, parseUcloudDate } from "../utils/date";
import { parseUserReminders } from "../utils/reminders";

const SYNC_ELIGIBLE_USERS_WHERE =
	"ticktick_access_token IS NOT NULL AND ticktick_project_id IS NOT NULL AND TRIM(ticktick_project_id) != '' AND ticktick_enabled = 1 AND (ucloud_enabled = 1 OR ketangpai_enabled = 1)";

const MAX_KETANGPAI_PAGES = 20;

export class SyncError extends Error {
	public readonly retryable: boolean;

	constructor(
		message: string,
		options: { retryable: boolean; cause?: unknown },
	) {
		super(message, { cause: options.cause });
		this.name = "SyncError";
		this.retryable = options.retryable;
	}
}

export interface UserRow {
	id: string;
	ucloud_account: string;
	ucloud_password: string;
	ucloud_access_token: string | null;
	ucloud_refresh_token: string | null;
	ucloud_user_id: string | null;
	ketangpai_token: string | null;
	ketangpai_uid: string | null;
	ticktick_access_token: string | null;
	ticktick_project_id: string | null;
	ticktick_reminders?: string | null;
	ucloud_enabled: number;
	ketangpai_enabled: number;
	ticktick_enabled: number;
	last_sync_time: number | null;
}

export interface SyncedTaskRow {
	source: "ucloud" | "ketangpai";
	activity_id: string;
	ticktick_task_id: string;
	user_id: string;
	projectId: string;
	title: string;
	due_date: string | null;
	reminders?: string | null;
	source_status: number;
	ticktick_status: number;
}

export interface SyncQueueMessage {
	userId: string;
}

interface SyncResult {
	synced: number;
	updated: number;
	completed: number;
	skipped: number;
}

/**
 * A simple regex-based HTML to Markdown converter for basic tags.
 */
export function htmlToMarkdown(html: string): string {
	if (!html) return "";

	return html
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<li[^>]*>/gi, "- ")
		.replace(/<\/li>/gi, "\n")
		.replace(/<\/(?:p|div|h[1-6])>/gi, "\n\n")
		.replace(/<(?:p|div|ul|ol|h[1-6])[^>]*>/gi, "")
		.replace(/<strong[^>]*>/gi, "**")
		.replace(/<\/strong>/gi, "**")
		.replace(/<b[^>]*>/gi, "**")
		.replace(/<\/b>/gi, "**")
		.replace(/<em[^>]*>/gi, "_")
		.replace(/<\/em>/gi, "_")
		.replace(/<i[^>]*>/gi, "_")
		.replace(/<\/i>/gi, "_")
		.replace(/<[^>]+>/g, "")
		.replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
			const codePoint = Number.parseInt(hex, 16);
			return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
		})
		.replace(/&#(\d+);/g, (match, decimal: string) => {
			const codePoint = Number.parseInt(decimal, 10);
			return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
		})
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export class SyncService {
	constructor(
		private readonly db: D1Database,
		private readonly crypto: CryptoHelper,
	) {}

	async listSyncUserIds(): Promise<string[]> {
		const { results } = await this.db
			.prepare(`SELECT id FROM users WHERE ${SYNC_ELIGIBLE_USERS_WHERE}`)
			.all<{ id: string }>();

		return results.map((row) => row.id);
	}

	async getUserById(userId: string): Promise<UserRow | null> {
		return this.db
			.prepare("SELECT * FROM users WHERE id = ?")
			.bind(userId)
			.first();
	}

	async syncAll(): Promise<void> {
		const { results: users } = await this.db
			.prepare(`SELECT * FROM users WHERE ${SYNC_ELIGIBLE_USERS_WHERE}`)
			.all<UserRow>();

		await Promise.allSettled(
			users.map(async (user) => {
				try {
					await this.syncUser(user);
				} catch (error) {
					console.error(`Failed to sync user ${user.id}:`, error);
				}
			}),
		);
	}

	async syncUser(user: UserRow): Promise<SyncResult> {
		const emptyResult: SyncResult = {
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 0,
		};

		if (
			user.ticktick_enabled === 0 ||
			!user.ticktick_access_token ||
			!user.ticktick_project_id?.trim()
		) {
			return emptyResult;
		}

		const targetProjectId = user.ticktick_project_id.trim();
		const ticktickClient = new TickTickClient(user.ticktick_access_token);
		const results: SyncResult = { ...emptyResult };

		// Fetch all synced tasks for this user once.
		const { results: localSyncedTasks } = await this.db
			.prepare("SELECT * FROM synced_tasks WHERE user_id = ?")
			.bind(user.id)
			.all<SyncedTaskRow>();

		const localSyncedMap = new Map(
			localSyncedTasks.map((t) => [`${t.source}:${t.activity_id}`, t]),
		);

		let ticktickData: TickTickProjectData;
		try {
			ticktickData = await ticktickClient.getProjectWithData(targetProjectId);
		} catch (error) {
			if (
				error instanceof TickTickApiError &&
				(error.isUnauthorized || error.isNotFound)
			) {
				throw new SyncError(`TickTick target inaccessible (${error.status})`, {
					retryable: false,
					cause: error,
				});
			}
			throw new SyncError(
				`Failed to fetch TickTick project ${targetProjectId}`,
				{ retryable: true, cause: error },
			);
		}
		const ticktickActiveMap = new Map(ticktickData.tasks.map((t) => [t.id, t]));

		let enabledSources = 0;
		let succeededSources = 0;
		const retryableErrors: unknown[] = [];
		const nonRetryableErrors: unknown[] = [];

		if (user.ucloud_enabled === 1) {
			enabledSources++;
			try {
				const ucloudRes = await this.syncUcloud(
					user,
					ticktickClient,
					targetProjectId,
					localSyncedMap,
					ticktickActiveMap,
				);
				results.synced += ucloudRes.synced;
				results.updated += ucloudRes.updated;
				results.completed += ucloudRes.completed;
				results.skipped += ucloudRes.skipped;
				succeededSources++;
			} catch (error) {
				this.classifySourceError(
					"UCloud",
					user.id,
					error,
					retryableErrors,
					nonRetryableErrors,
				);
			}
		}

		if (user.ketangpai_enabled === 1 && user.ketangpai_token) {
			enabledSources++;
			try {
				const ketangpaiRes = await this.syncKetangpai(
					user,
					ticktickClient,
					targetProjectId,
					localSyncedMap,
					ticktickActiveMap,
				);
				results.synced += ketangpaiRes.synced;
				results.updated += ketangpaiRes.updated;
				results.completed += ketangpaiRes.completed;
				results.skipped += ketangpaiRes.skipped;
				succeededSources++;
			} catch (error) {
				this.classifySourceError(
					"Ketangpai",
					user.id,
					error,
					retryableErrors,
					nonRetryableErrors,
				);
			}
		}

		// Never bump last_sync_time when a transient failure will be retried;
		// a permanently failing source still lets a healthy one mark progress.
		const shouldUpdateLastSyncTime =
			retryableErrors.length === 0 &&
			(succeededSources > 0 || enabledSources === 0);
		if (shouldUpdateLastSyncTime) {
			await this.db
				.prepare(
					"UPDATE users SET last_sync_time = (strftime('%s', 'now')), updated_at = (strftime('%s', 'now')) WHERE id = ?",
				)
				.bind(user.id)
				.run();
		}

		if (retryableErrors.length > 0) {
			throw new SyncError(
				`Sync failed for user ${user.id} with retryable error(s)`,
				{ retryable: true, cause: retryableErrors[0] },
			);
		}

		if (succeededSources === 0 && nonRetryableErrors.length > 0) {
			throw new SyncError(
				`Sync failed for user ${user.id} with permanent error(s)`,
				{ retryable: false, cause: nonRetryableErrors[0] },
			);
		}

		return results;
	}

	private classifySourceError(
		source: string,
		userId: string,
		error: unknown,
		retryableErrors: unknown[],
		nonRetryableErrors: unknown[],
	): void {
		if (
			error instanceof KetangpaiAuthError ||
			(error instanceof SyncError && !error.retryable)
		) {
			console.error(`${source} sync failed permanently for ${userId}:`, error);
			nonRetryableErrors.push(error);
			return;
		}

		console.error(`${source} sync failed for ${userId}:`, error);
		retryableErrors.push(error);
	}

	private async completeTickTickTask(
		ticktickClient: TickTickClient,
		record: SyncedTaskRow,
	): Promise<boolean> {
		if (record.ticktick_status === 2) return true;

		try {
			await ticktickClient.completeTask(
				record.projectId,
				record.ticktick_task_id,
			);
			return true;
		} catch (error) {
			// A 404 means the task is already gone/completed in TickTick, which
			// is the desired end state.
			if (error instanceof TickTickApiError && error.isNotFound) {
				return true;
			}
			console.error(
				`Failed to complete TickTick task ${record.ticktick_task_id}:`,
				error,
			);
			return false;
		}
	}

	private areRemindersSynced(
		syncedRecord: SyncedTaskRow,
		dueDate: string | null | undefined,
		userHasCustomReminders: boolean,
		desiredRemindersJson: string,
	): boolean {
		const stored = syncedRecord.reminders ?? null;
		if (!dueDate) {
			return stored === null;
		}
		if (!userHasCustomReminders && stored === null) {
			return true;
		}
		return stored === desiredRemindersJson;
	}

	private async upsertSyncedTask(
		source: SyncedTaskRow["source"],
		activityId: string,
		ticktickTaskId: string,
		userId: string,
		projectId: string,
		title: string,
		dueDate: string | null,
		reminders: string | null,
	): Promise<void> {
		await this.db
			.prepare(
				`INSERT INTO synced_tasks (source, activity_id, ticktick_task_id, user_id, projectId, title, due_date, reminders, source_status, ticktick_status)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
				 ON CONFLICT(source, activity_id, user_id) DO UPDATE SET
				 	ticktick_task_id = EXCLUDED.ticktick_task_id,
				 	projectId = EXCLUDED.projectId,
				 	title = EXCLUDED.title,
				 	due_date = EXCLUDED.due_date,
				 	reminders = EXCLUDED.reminders,
				 	source_status = 0,
				 	ticktick_status = 0,
				 	last_synced_at = (strftime('%s', 'now'))`,
			)
			.bind(
				source,
				activityId,
				ticktickTaskId,
				userId,
				projectId,
				title,
				dueDate,
				reminders,
			)
			.run();
	}

	private async syncUcloud(
		user: UserRow,
		ticktickClient: TickTickClient,
		targetProjectId: string,
		localSyncedMap: Map<string, SyncedTaskRow>,
		ticktickActiveMap: Map<string, TickTickTask>,
	): Promise<SyncResult> {
		const plainPassword = await this.crypto.decrypt(user.ucloud_password);
		const ucloudClient = new UcloudClient(
			user.ucloud_access_token || undefined,
		);
		let userId = user.ucloud_user_id;
		let undoneData: UcloudUndoneData | undefined;

		// Reuse the first getUndoneList response when the stored token works.
		if (user.ucloud_access_token && userId) {
			try {
				undoneData = await ucloudClient.getUndoneList(userId);
			} catch (error) {
				if (!(error instanceof UcloudAuthError)) throw error;
			}
		}

		if (!undoneData) {
			let userInfo: {
				user_id: string;
				access_token: string;
				refresh_token: string;
			};
			try {
				userInfo = user.ucloud_refresh_token
					? await UcloudClient.refreshToken(user.ucloud_refresh_token).catch(
							() => UcloudClient.login(user.ucloud_account, plainPassword),
						)
					: await UcloudClient.login(user.ucloud_account, plainPassword);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (/captcha/i.test(message)) {
					throw new SyncError(
						`UCloud login requires a captcha for user ${user.id}`,
						{ retryable: false, cause: error },
					);
				}
				throw new SyncError(`UCloud auth failed for user ${user.id}`, {
					retryable: true,
					cause: error,
				});
			}

			userId = userInfo.user_id;
			await this.db
				.prepare(
					"UPDATE users SET ucloud_access_token = ?, ucloud_refresh_token = ?, ucloud_user_id = ?, updated_at = (strftime('%s', 'now')) WHERE id = ?",
				)
				.bind(
					userInfo.access_token,
					userInfo.refresh_token,
					userInfo.user_id,
					user.id,
				)
				.run();
			ucloudClient.setToken(userInfo.access_token);

			if (!userId) {
				throw new SyncError(
					`Could not determine UCloud user ID for user ${user.id}`,
					{ retryable: false },
				);
			}

			undoneData = await ucloudClient.getUndoneList(userId);
		}

		const ucloudUndoneMap = new Map(
			undoneData.undoneList.map((t) => [t.activityId, t]),
		);
		const userReminders = parseUserReminders(user.ticktick_reminders);
		const desiredRemindersJson = JSON.stringify(userReminders);
		const userHasCustomReminders =
			user.ticktick_reminders !== null && user.ticktick_reminders !== undefined;

		let synced = 0;
		let updated = 0;
		let completed = 0;
		let skipped = 0;

		for (const item of undoneData.undoneList) {
			try {
				const key = `ucloud:${item.activityId}`;
				const syncedRecord = localSyncedMap.get(key);
				const ticktickTask = syncedRecord
					? ticktickActiveMap.get(syncedRecord.ticktick_task_id)
					: undefined;
				const isCurrentProject = syncedRecord?.projectId === targetProjectId;

				// Already synced in this project but the user completed, moved or
				// deleted the task in Dida365: never recreate it.
				if (isCurrentProject && !ticktickTask) {
					if (syncedRecord.ticktick_status === 0) {
						await this.db
							.prepare(
								"UPDATE synced_tasks SET ticktick_status = 2, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ucloud' AND activity_id = ? AND user_id = ?",
							)
							.bind(item.activityId, user.id)
							.run();
					}
					skipped++;
					continue;
				}

				// The list metadata is enough to prove an existing task is
				// unchanged; avoid the N+1 detail request.
				if (isCurrentProject && ticktickTask && syncedRecord) {
					const listDueDate =
						formatTickTickDate(parseUcloudDate(item.endTime)) ?? null;
					if (
						(syncedRecord.due_date ?? null) === listDueDate &&
						item.activityName &&
						syncedRecord.title.endsWith(item.activityName) &&
						this.areRemindersSynced(
							syncedRecord,
							listDueDate,
							userHasCustomReminders,
							desiredRemindersJson,
						)
					) {
						skipped++;
						continue;
					}
				}

				const detail = await ucloudClient.getUndoneDetail(item.activityId);

				const chapterPrefix = detail.chapterName?.trim()
					? `[${detail.chapterName.trim()}]`
					: "";
				const taskTitle = `[UCloud]${chapterPrefix} ${detail.assignmentTitle || item.activityName}`;
				const taskDueDate = formatTickTickDate(
					parseUcloudDate(detail.assignmentEndTime || item.endTime),
				);
				const markdownContent = htmlToMarkdown(detail.assignmentContent || "");
				const storedReminders =
					taskDueDate !== undefined ? desiredRemindersJson : null;

				if (!syncedRecord || !isCurrentProject) {
					const newTask = await ticktickClient.createTask({
						title: taskTitle,
						projectId: targetProjectId,
						content: markdownContent,
						...(taskDueDate !== undefined
							? {
									dueDate: taskDueDate,
									isAllDay: false,
									reminders: userReminders,
								}
							: {}),
						timeZone: "Asia/Shanghai",
						priority: 3,
					});

					await this.upsertSyncedTask(
						"ucloud",
						item.activityId,
						newTask.id,
						user.id,
						targetProjectId,
						taskTitle,
						taskDueDate ?? null,
						storedReminders,
					);
					synced++;
				} else if (
					syncedRecord.title !== taskTitle ||
					(syncedRecord.due_date ?? null) !== (taskDueDate ?? null) ||
					!this.areRemindersSynced(
						syncedRecord,
						taskDueDate,
						userHasCustomReminders,
						desiredRemindersJson,
					)
				) {
					await ticktickClient.updateTask({
						id: syncedRecord.ticktick_task_id,
						title: taskTitle,
						projectId: targetProjectId,
						content: markdownContent,
						...(taskDueDate !== undefined
							? {
									dueDate: taskDueDate,
									isAllDay: false,
									reminders: userReminders,
								}
							: {}),
						timeZone: "Asia/Shanghai",
					});
					await this.db
						.prepare(
							"UPDATE synced_tasks SET title = ?, due_date = ?, reminders = ?, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ucloud' AND activity_id = ? AND user_id = ?",
						)
						.bind(
							taskTitle,
							taskDueDate ?? null,
							storedReminders,
							item.activityId,
							user.id,
						)
						.run();
					updated++;
				} else {
					skipped++;
				}
			} catch (e) {
				console.error(`Failed to process UCloud item ${item.activityId}:`, e);
			}
		}

		// Completion check for activities that disappeared from the undone list.
		for (const record of localSyncedMap.values()) {
			if (
				record.source !== "ucloud" ||
				ucloudUndoneMap.has(record.activity_id) ||
				record.source_status !== 0
			) {
				continue;
			}

			let detail: UcloudUndoneDetailData;
			try {
				detail = await ucloudClient.getUndoneDetail(record.activity_id);
			} catch (error) {
				console.warn(
					`UCloud activity ${record.activity_id} check failed:`,
					error,
				);
				continue;
			}

			if (detail.status === 0) continue;

			if (!(await this.completeTickTickTask(ticktickClient, record))) {
				continue;
			}

			await this.db
				.prepare(
					"UPDATE synced_tasks SET source_status = ?, ticktick_status = 2, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ucloud' AND activity_id = ? AND user_id = ?",
				)
				.bind(detail.status, record.activity_id, user.id)
				.run();
			completed++;
		}

		return { synced, updated, completed, skipped };
	}

	private async syncKetangpai(
		user: UserRow,
		ticktickClient: TickTickClient,
		targetProjectId: string,
		localSyncedMap: Map<string, SyncedTaskRow>,
		ticktickActiveMap: Map<string, TickTickTask>,
	): Promise<SyncResult> {
		if (!user.ketangpai_token) {
			return { synced: 0, updated: 0, completed: 0, skipped: 0 };
		}

		const kpClient = new KetangpaiClient(user.ketangpai_token);

		// Let KetangpaiAuthError propagate so syncUser can classify it as a
		// permanent failure instead of silently reporting zeros.
		await kpClient.getUserInfo();

		const firstPage = await kpClient.getTodoList(1, 50);
		const pageTotal = firstPage.pageTotal ?? 1;
		const fetchedAllPages = pageTotal <= MAX_KETANGPAI_PAGES;
		const pagesToFetch = Math.min(pageTotal, MAX_KETANGPAI_PAGES);

		const collected: KetangpaiTodoItem[] = [...firstPage.list];
		for (let page = 2; page <= pagesToFetch; page++) {
			const todoData = await kpClient.getTodoList(page, 50);
			if (todoData.list.length === 0) break;
			collected.push(...todoData.list);
			if (page >= pageTotal) break;
		}

		if (!fetchedAllPages) {
			console.warn(
				`Ketangpai todo list has ${pageTotal} pages (> ${MAX_KETANGPAI_PAGES}); skipping completion check for user ${user.id}`,
			);
		}

		// Only sync items where activitylabel is "作业" (contenttype "4").
		const workList = collected.filter(
			(item) => item.activitylabel === "作业" || item.contenttype === "4",
		);
		const kpTodoMap = new Map(workList.map((t) => [t.id, t]));
		const userReminders = parseUserReminders(user.ticktick_reminders);
		const desiredRemindersJson = JSON.stringify(userReminders);
		const userHasCustomReminders =
			user.ticktick_reminders !== null && user.ticktick_reminders !== undefined;

		let synced = 0;
		let updated = 0;
		let completed = 0;
		let skipped = 0;

		for (const item of workList) {
			try {
				const key = `ketangpai:${item.id}`;
				const syncedRecord = localSyncedMap.get(key);
				const ticktickTask = syncedRecord
					? ticktickActiveMap.get(syncedRecord.ticktick_task_id)
					: undefined;
				const isCurrentProject = syncedRecord?.projectId === targetProjectId;

				// Already synced in this project but no longer active in
				// TickTick: do not recreate it.
				if (isCurrentProject && !ticktickTask) {
					if (syncedRecord.ticktick_status === 0) {
						await this.db
							.prepare(
								"UPDATE synced_tasks SET ticktick_status = 2, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ketangpai' AND activity_id = ? AND user_id = ?",
							)
							.bind(item.id, user.id)
							.run();
					}
					skipped++;
					continue;
				}

				const coursePrefix = item.coursename?.trim()
					? `[${item.coursename.trim()}]`
					: "";
				const taskTitle = `[课堂派]${coursePrefix} ${item.contenttitle}`;
				const taskDueDate = formatTickTickDate(
					parseKetangpaiDate(item.endtime),
				);
				const markdownContent = htmlToMarkdown(item.contentdescription || "");
				const storedReminders =
					taskDueDate !== undefined ? desiredRemindersJson : null;

				if (!syncedRecord || !isCurrentProject) {
					const newTask = await ticktickClient.createTask({
						title: taskTitle,
						projectId: targetProjectId,
						content: markdownContent,
						...(taskDueDate !== undefined
							? {
									dueDate: taskDueDate,
									isAllDay: false,
									reminders: userReminders,
								}
							: {}),
						timeZone: "Asia/Shanghai",
						priority: 3,
					});

					await this.upsertSyncedTask(
						"ketangpai",
						item.id,
						newTask.id,
						user.id,
						targetProjectId,
						taskTitle,
						taskDueDate ?? null,
						storedReminders,
					);
					synced++;
				} else if (
					syncedRecord.title !== taskTitle ||
					(syncedRecord.due_date ?? null) !== (taskDueDate ?? null) ||
					!this.areRemindersSynced(
						syncedRecord,
						taskDueDate,
						userHasCustomReminders,
						desiredRemindersJson,
					)
				) {
					await ticktickClient.updateTask({
						id: syncedRecord.ticktick_task_id,
						title: taskTitle,
						projectId: targetProjectId,
						content: markdownContent,
						...(taskDueDate !== undefined
							? {
									dueDate: taskDueDate,
									isAllDay: false,
									reminders: userReminders,
								}
							: {}),
						timeZone: "Asia/Shanghai",
					});
					await this.db
						.prepare(
							"UPDATE synced_tasks SET title = ?, due_date = ?, reminders = ?, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ketangpai' AND activity_id = ? AND user_id = ?",
						)
						.bind(
							taskTitle,
							taskDueDate ?? null,
							storedReminders,
							item.id,
							user.id,
						)
						.run();
					updated++;
				} else {
					skipped++;
				}
			} catch (e) {
				console.error(`Failed to process Ketangpai item ${item.id}:`, e);
			}
		}

		// Completion check must only run on a complete todo list. Otherwise an
		// active task on a later page would be falsely marked completed.
		if (fetchedAllPages) {
			for (const record of localSyncedMap.values()) {
				if (
					record.source !== "ketangpai" ||
					kpTodoMap.has(record.activity_id) ||
					record.source_status !== 0
				) {
					continue;
				}

				if (!(await this.completeTickTickTask(ticktickClient, record))) {
					continue;
				}

				await this.db
					.prepare(
						"UPDATE synced_tasks SET source_status = 2, ticktick_status = 2, last_synced_at = (strftime('%s', 'now')) WHERE source = 'ketangpai' AND activity_id = ? AND user_id = ?",
					)
					.bind(record.activity_id, user.id)
					.run();
				completed++;
			}
		}

		return { synced, updated, completed, skipped };
	}
}
