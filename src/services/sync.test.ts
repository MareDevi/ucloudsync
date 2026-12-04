/// <reference path="../../node_modules/@cloudflare/vitest-pool-workers/types/cloudflare-test.d.ts" />

import { env } from "cloudflare:test";
import type { UserInfo } from "@byrdocs/bupt-auth";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { TickTickApiError, TickTickClient } from "../adapters/ticktick";
import { KetangpaiAuthError, KetangpaiClient } from "../clients/ketangpai";
import { UcloudAuthError, UcloudClient } from "../clients/ucloud";
import type {
	KetangpaiTodoItem,
	KetangpaiTodoList,
	KetangpaiUserInfo,
} from "../types/ketangpai";
import type { TickTickProjectData, TickTickTask } from "../types/ticktick";
import type {
	UcloudUndoneData,
	UcloudUndoneDetailData,
	UndoneListItem,
} from "../types/ucloud";
import { CryptoHelper } from "../utils/crypto";
import {
	type AssignmentRow,
	htmlToMarkdown,
	SyncError,
	type SyncedTaskRow,
	SyncService,
	type UserRow,
} from "./sync";

const SCHEMA_STATEMENTS = [
	`
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	ucloud_account TEXT NOT NULL,
	ucloud_password TEXT NOT NULL,
	ucloud_access_token TEXT,
	ucloud_refresh_token TEXT,
	ucloud_user_id TEXT,
	ticktick_access_token TEXT,
	ticktick_project_id TEXT,
	ticktick_reminders TEXT,
	last_sync_time INTEGER DEFAULT 0,
	created_at INTEGER DEFAULT (strftime('%s', 'now')),
	updated_at INTEGER DEFAULT (strftime('%s', 'now')),
	ucloud_enabled INTEGER DEFAULT 1,
	ticktick_enabled INTEGER DEFAULT 1,
	ketangpai_token TEXT,
	ketangpai_uid TEXT,
	ketangpai_enabled INTEGER DEFAULT 0,
	ics_token TEXT,
	ics_enabled INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS synced_tasks (
	source TEXT NOT NULL,
	activity_id TEXT NOT NULL,
	ticktick_task_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	projectId TEXT NOT NULL,
	title TEXT,
	due_date TEXT,
	reminders TEXT,
	source_status INTEGER DEFAULT 0,
	ticktick_status INTEGER DEFAULT 0,
	last_synced_at INTEGER DEFAULT (strftime('%s', 'now')),
	PRIMARY KEY (source, activity_id, user_id),
	FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS assignments (
	source TEXT NOT NULL,
	activity_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	title TEXT NOT NULL,
	content TEXT,
	due_date TEXT,
	source_status INTEGER DEFAULT 0,
	updated_at INTEGER DEFAULT (strftime('%s', 'now')),
	PRIMARY KEY (source, activity_id, user_id),
	FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_assignments_user_status ON assignments(user_id, source_status)`,
];

const cryptoHelper = new CryptoHelper("sync-test-secret");
let encryptedPassword = "";

beforeAll(async () => {
	encryptedPassword = await cryptoHelper.encrypt("password");
	for (const statement of SCHEMA_STATEMENTS) {
		await env.DB.prepare(statement).run();
	}
});

beforeEach(async () => {
	await env.DB.prepare("DELETE FROM assignments").run();
	await env.DB.prepare("DELETE FROM synced_tasks").run();
	await env.DB.prepare("DELETE FROM users").run();
});

afterEach(() => {
	vi.restoreAllMocks();
});

async function insertUser(
	overrides: Partial<UserRow> & { id: string },
): Promise<UserRow> {
	const defaults: Omit<UserRow, "id"> = {
		ucloud_account: "student",
		ucloud_password: encryptedPassword,
		ucloud_access_token: "ucloud-token",
		ucloud_refresh_token: "ucloud-refresh",
		ucloud_user_id: "ucloud-user",
		ketangpai_token: null,
		ketangpai_uid: null,
		ticktick_access_token: "ticktick-token",
		ticktick_project_id: "project-1",
		ticktick_reminders: null,
		ucloud_enabled: 1,
		ketangpai_enabled: 0,
		ticktick_enabled: 1,
		ics_token: null,
		ics_enabled: 0,
		last_sync_time: 0,
	};
	const user: UserRow = { ...defaults, ...overrides };

	await env.DB.prepare(
		`INSERT INTO users (id, ucloud_account, ucloud_password, ucloud_access_token, ucloud_refresh_token, ucloud_user_id, ketangpai_token, ketangpai_uid, ticktick_access_token, ticktick_project_id, ticktick_reminders, ucloud_enabled, ketangpai_enabled, ticktick_enabled, ics_token, ics_enabled, last_sync_time)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
		.bind(
			user.id,
			user.ucloud_account,
			user.ucloud_password,
			user.ucloud_access_token,
			user.ucloud_refresh_token,
			user.ucloud_user_id,
			user.ketangpai_token,
			user.ketangpai_uid,
			user.ticktick_access_token,
			user.ticktick_project_id,
			user.ticktick_reminders ?? null,
			user.ucloud_enabled,
			user.ketangpai_enabled,
			user.ticktick_enabled,
			user.ics_token ?? null,
			user.ics_enabled ?? 0,
			user.last_sync_time,
		)
		.run();

	return user;
}

async function insertSyncedTask(
	row: Pick<
		SyncedTaskRow,
		"source" | "activity_id" | "ticktick_task_id" | "user_id"
	> &
		Partial<SyncedTaskRow>,
): Promise<void> {
	const record: SyncedTaskRow = {
		projectId: "project-1",
		title: "[UCloud] 作业",
		due_date: null,
		reminders: null,
		source_status: 0,
		ticktick_status: 0,
		...row,
	};

	await env.DB.prepare(
		`INSERT INTO synced_tasks (source, activity_id, ticktick_task_id, user_id, projectId, title, due_date, reminders, source_status, ticktick_status)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
		.bind(
			record.source,
			record.activity_id,
			record.ticktick_task_id,
			record.user_id,
			record.projectId,
			record.title,
			record.due_date,
			record.reminders ?? null,
			record.source_status,
			record.ticktick_status,
		)
		.run();
}

function getSyncedTask(
	source: SyncedTaskRow["source"],
	activityId: string,
	userId: string,
): Promise<SyncedTaskRow | null> {
	return env.DB.prepare(
		"SELECT * FROM synced_tasks WHERE source = ? AND activity_id = ? AND user_id = ?",
	)
		.bind(source, activityId, userId)
		.first<SyncedTaskRow>();
}

function getAssignment(
	source: AssignmentRow["source"],
	activityId: string,
	userId: string,
): Promise<AssignmentRow | null> {
	return env.DB.prepare(
		"SELECT * FROM assignments WHERE source = ? AND activity_id = ? AND user_id = ?",
	)
		.bind(source, activityId, userId)
		.first<AssignmentRow>();
}

function mockProjectData(tasks: TickTickTask[] = [], projectId = "project-1") {
	const data: TickTickProjectData = {
		project: { id: projectId, name: "Test Project" },
		tasks,
		columns: [],
	};
	return vi
		.spyOn(TickTickClient.prototype, "getProjectWithData")
		.mockResolvedValue(data);
}

function ucloudUndoneData(list: UndoneListItem[]): UcloudUndoneData {
	return { siteNum: list.length, undoneNum: list.length, undoneList: list };
}

function ucloudItem(
	activityId: string,
	overrides: Partial<UndoneListItem> = {},
): UndoneListItem {
	return {
		siteId: 1,
		siteName: "Site",
		activityName: "作业1",
		activityId,
		type: 1,
		endTime: "2026-01-01 10:00:00",
		assignmentType: 1,
		evaluationStatus: 0,
		isOpenEvaluation: 0,
		...overrides,
	};
}

function ucloudDetail(
	overrides: Partial<UcloudUndoneDetailData> = {},
): UcloudUndoneDetailData {
	return {
		id: "detail-id",
		assignmentTitle: "作业1",
		assignmentContent: "<p>content</p>",
		assignmentComment: "",
		className: "Class",
		chapterName: "",
		assignmentType: 1,
		noSubmitNum: 0,
		totalNum: 0,
		stayReadNum: 0,
		alreadyReadNum: 0,
		isGroupExcellent: 0,
		assignmentBeginTime: "2026-01-01 00:00:00",
		assignmentEndTime: "2026-01-01 10:00:00",
		isOvertimeCommit: 0,
		assignmentStatus: 0,
		teamId: 0,
		isOpenEvaluation: 0,
		status: 0,
		groupScore: 0,
		assignmentScore: 0,
		fullMark: 0,
		assignmentResource: [],
		assignmentMutualEvaluation: {},
		...overrides,
	};
}

function kpItem(overrides: Partial<KetangpaiTodoItem> = {}): KetangpaiTodoItem {
	return {
		id: "kp-1",
		courseid: "course-1",
		contentid: "content-1",
		contenttype: "4",
		msgtype: "",
		number: "",
		starttime: "",
		endtime: "1767225600",
		uid: "",
		contenttypename: "作业",
		contenttitle: "作业A",
		contentdescription: "<p>desc</p>",
		coursename: "课程",
		classname: "",
		activitylabel: "作业",
		timestate: 2,
		...overrides,
	};
}

function kpTodoList(
	list: KetangpaiTodoItem[],
	pageTotal: number,
	currentPage = 1,
): KetangpaiTodoList {
	return {
		currentPage,
		list,
		pageSize: 50,
		pageTotal,
		listTotal: String(list.length),
	};
}

function kpUserInfo(): KetangpaiUserInfo {
	return {
		usertype: "1",
		username: "student",
		account: "student",
		avatar: "",
		stno: "1",
		school: "BUPT",
		email: "",
		token: "kp-token",
		uid: "kp-uid",
	};
}

function userInfo(overrides: Record<string, string> = {}): UserInfo {
	return {
		user_id: "ucloud-user",
		access_token: "new-token",
		refresh_token: "new-refresh",
		...overrides,
	} as unknown as UserInfo;
}

function newService(): SyncService {
	return new SyncService(env.DB, cryptoHelper);
}

async function captureSyncError(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	return undefined;
}

describe("sync eligibility", () => {
	it("excludes users with null, blank or missing ticktick_project_id", async () => {
		await insertUser({ id: "valid" });
		await insertUser({ id: "null-project", ticktick_project_id: null });
		await insertUser({ id: "blank-project", ticktick_project_id: "   " });

		await expect(newService().listSyncUserIds()).resolves.toEqual(["valid"]);
	});

	it("returns zeros without calling TickTick when the project id is missing", async () => {
		const user = await insertUser({
			id: "no-project",
			ticktick_project_id: null,
		});
		const getProjectWithData = vi.spyOn(
			TickTickClient.prototype,
			"getProjectWithData",
		);

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 0,
		});
		expect(getProjectWithData).not.toHaveBeenCalled();
	});

	it("includes ICS-only users and excludes users without a ready target", async () => {
		await insertUser({ id: "ticktick-only" });
		await insertUser({
			id: "ics-only",
			ticktick_access_token: null,
			ticktick_project_id: null,
			ticktick_enabled: 0,
			ics_token: "ics-token",
			ics_enabled: 1,
		});
		await insertUser({
			id: "no-target",
			ticktick_access_token: null,
			ticktick_project_id: null,
			ticktick_enabled: 0,
			ics_token: null,
			ics_enabled: 0,
		});

		const ids = await newService().listSyncUserIds();

		expect(ids.sort()).toEqual(["ics-only", "ticktick-only"]);
	});
});

describe("UCloud reconciliation", () => {
	it("does not recreate a task missing from the active TickTick project", async () => {
		const user = await insertUser({ id: "u-missing-task" });
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a1",
			ticktick_task_id: "tt-1",
			user_id: user.id,
			title: "[UCloud] 作业1",
			due_date: "2026-01-01T10:00:00+0800",
		});

		mockProjectData([]);
		const createTask = vi.spyOn(TickTickClient.prototype, "createTask");
		const getUndoneDetail = vi.spyOn(UcloudClient.prototype, "getUndoneDetail");
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([ucloudItem("a1")]),
		);

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 1,
		});
		expect(createTask).not.toHaveBeenCalled();
		expect(getUndoneDetail).not.toHaveBeenCalled();

		const row = await getSyncedTask("ucloud", "a1", user.id);
		expect(row?.ticktick_task_id).toBe("tt-1");
		expect(row?.ticktick_status).toBe(2);
	});

	it("recreates the task in the newly selected project and resets statuses", async () => {
		const user = await insertUser({
			id: "u-switched",
			ticktick_project_id: "project-2",
		});
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a1",
			ticktick_task_id: "tt-old",
			user_id: user.id,
			projectId: "project-1",
			title: "[UCloud] 作业1",
			due_date: "2026-01-01T10:00:00+0800",
		});

		mockProjectData([], "project-2");
		const createTask = vi
			.spyOn(TickTickClient.prototype, "createTask")
			.mockResolvedValue({
				id: "tt-new",
				projectId: "project-2",
				title: "ignored",
			});
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([ucloudItem("a1")]),
		);
		vi.spyOn(UcloudClient.prototype, "getUndoneDetail").mockResolvedValue(
			ucloudDetail({
				chapterName: "第一章",
				assignmentEndTime: "2026-01-01 10:00:00",
			}),
		);

		const result = await newService().syncUser(user);

		expect(result.synced).toBe(1);
		expect(createTask).toHaveBeenCalledWith(
			expect.objectContaining({ projectId: "project-2" }),
		);

		const row = await getSyncedTask("ucloud", "a1", user.id);
		expect(row).toMatchObject({
			ticktick_task_id: "tt-new",
			projectId: "project-2",
			source_status: 0,
			ticktick_status: 0,
		});
	});

	it("calls getUndoneList once and skips getUndoneDetail for unchanged tasks", async () => {
		const user = await insertUser({ id: "u-healthy" });
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a1",
			ticktick_task_id: "tt-1",
			user_id: user.id,
			title: "[UCloud] 作业1",
			due_date: "2026-01-01T10:00:00+0800",
		});

		mockProjectData([
			{ id: "tt-1", projectId: "project-1", title: "[UCloud] 作业1" },
		]);
		const getUndoneList = vi
			.spyOn(UcloudClient.prototype, "getUndoneList")
			.mockResolvedValue(ucloudUndoneData([ucloudItem("a1")]));
		const getUndoneDetail = vi.spyOn(UcloudClient.prototype, "getUndoneDetail");

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 1,
		});
		expect(getUndoneList).toHaveBeenCalledTimes(1);
		expect(getUndoneDetail).not.toHaveBeenCalled();
	});

	it("attaches custom multiple reminders when creating and updating UCloud tasks", async () => {
		const customReminders = [
			"TRIGGER:-P2D",
			"TRIGGER:-P1D",
			"TRIGGER:-PT12H",
			"TRIGGER:-PT30M",
			"TRIGGER:PT0S",
		];
		const user = await insertUser({
			id: "u-reminders",
			ticktick_reminders: JSON.stringify(customReminders),
		});

		mockProjectData([]);
		const createTask = vi
			.spyOn(TickTickClient.prototype, "createTask")
			.mockResolvedValue({
				id: "tt-rem-1",
				projectId: "project-1",
				title: "[UCloud] 作业1",
			});
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([ucloudItem("a1")]),
		);
		vi.spyOn(UcloudClient.prototype, "getUndoneDetail").mockResolvedValue(
			ucloudDetail({ assignmentEndTime: "2026-01-01 10:00:00" }),
		);

		const firstRes = await newService().syncUser(user);
		expect(firstRes.synced).toBe(1);
		expect(createTask).toHaveBeenCalledWith(
			expect.objectContaining({
				dueDate: "2026-01-01T10:00:00+0800",
				isAllDay: false,
				reminders: customReminders,
			}),
		);

		const storedAfterCreate = await getSyncedTask("ucloud", "a1", user.id);
		expect(storedAfterCreate?.reminders).toBe(JSON.stringify(customReminders));

		// Update user's custom reminders and verify the active TickTick task is updated.
		const updatedReminders = ["TRIGGER:-P1D", "TRIGGER:-PT30M"];
		const updatedUser: UserRow = {
			...user,
			ticktick_reminders: JSON.stringify(updatedReminders),
		};
		mockProjectData([
			{ id: "tt-rem-1", projectId: "project-1", title: "[UCloud] 作业1" },
		]);
		const updateTask = vi
			.spyOn(TickTickClient.prototype, "updateTask")
			.mockResolvedValue({
				id: "tt-rem-1",
				projectId: "project-1",
				title: "[UCloud] 作业1",
			});

		const secondRes = await newService().syncUser(updatedUser);
		expect(secondRes.updated).toBe(1);
		expect(updateTask).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "tt-rem-1",
				isAllDay: false,
				reminders: updatedReminders,
			}),
		);

		const storedAfterUpdate = await getSyncedTask("ucloud", "a1", user.id);
		expect(storedAfterUpdate?.reminders).toBe(JSON.stringify(updatedReminders));

		// Subsequent sync with unchanged reminders skips without calling getUndoneDetail.
		const detailSpy = vi.spyOn(UcloudClient.prototype, "getUndoneDetail");
		detailSpy.mockClear();
		const thirdRes = await newService().syncUser(updatedUser);
		expect(thirdRes).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 1,
		});
		expect(detailSpy).not.toHaveBeenCalled();
	});
});

describe("UCloud auth", () => {
	it("refreshes an expired token, persists it and then fetches the undone list", async () => {
		const user = await insertUser({
			id: "u-refresh",
			ucloud_access_token: "old-token",
			ucloud_refresh_token: "old-refresh",
		});

		mockProjectData([]);
		const getUndoneList = vi
			.spyOn(UcloudClient.prototype, "getUndoneList")
			.mockRejectedValueOnce(new UcloudAuthError("expired"))
			.mockResolvedValue(ucloudUndoneData([]));
		const refresh = vi
			.spyOn(UcloudClient, "refreshToken")
			.mockResolvedValue(userInfo());
		const login = vi.spyOn(UcloudClient, "login");

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 0,
		});
		expect(refresh).toHaveBeenCalledWith("old-refresh");
		expect(login).not.toHaveBeenCalled();
		expect(getUndoneList).toHaveBeenCalledTimes(2);

		const stored = await env.DB.prepare(
			"SELECT ucloud_access_token, ucloud_refresh_token, ucloud_user_id FROM users WHERE id = ?",
		)
			.bind(user.id)
			.first<{
				ucloud_access_token: string;
				ucloud_refresh_token: string;
				ucloud_user_id: string;
			}>();
		expect(stored).toEqual({
			ucloud_access_token: "new-token",
			ucloud_refresh_token: "new-refresh",
			ucloud_user_id: "ucloud-user",
		});
	});

	it("falls back to login when the refresh token is rejected", async () => {
		const user = await insertUser({
			id: "u-login",
			ucloud_access_token: "old-token",
			ucloud_refresh_token: "old-refresh",
		});

		mockProjectData([]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList")
			.mockRejectedValueOnce(new UcloudAuthError("expired"))
			.mockResolvedValue(ucloudUndoneData([]));
		vi.spyOn(UcloudClient, "refreshToken").mockRejectedValue(
			new Error("refresh rejected"),
		);
		const login = vi.spyOn(UcloudClient, "login").mockResolvedValue(userInfo());

		await newService().syncUser(user);

		expect(login).toHaveBeenCalledWith("student", "password");
	});

	it("marks a captcha login failure as non-retryable", async () => {
		const user = await insertUser({
			id: "u-captcha",
			ucloud_access_token: null,
			ucloud_refresh_token: null,
			ucloud_user_id: null,
		});

		mockProjectData([]);
		vi.spyOn(UcloudClient, "login").mockRejectedValue(
			new Error("Captcha required for UCloud login"),
		);

		const error = await captureSyncError(newService().syncUser(user));

		expect(error).toBeInstanceOf(SyncError);
		expect((error as SyncError).retryable).toBe(false);
	});
});

describe("Ketangpai pagination", () => {
	it("paginates across pages and omits dueDate for a missing endtime", async () => {
		const user = await insertUser({
			id: "kp-pages",
			ucloud_enabled: 0,
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
		});

		mockProjectData([]);
		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockResolvedValue(
			kpUserInfo(),
		);
		const getTodoList = vi
			.spyOn(KetangpaiClient.prototype, "getTodoList")
			.mockResolvedValueOnce(
				kpTodoList(
					[kpItem({ id: "kp-1", contenttitle: "作业A", endtime: "0" })],
					2,
					1,
				),
			)
			.mockResolvedValueOnce(
				kpTodoList(
					[
						kpItem({
							id: "kp-2",
							contenttitle: "作业B",
							endtime: "1767225600",
						}),
					],
					2,
					2,
				),
			);
		const createTask = vi
			.spyOn(TickTickClient.prototype, "createTask")
			.mockImplementation(async (task) => ({
				id: `tt-${task.title}`,
				projectId: task.projectId,
				title: task.title,
			}));

		const result = await newService().syncUser(user);

		expect(result.synced).toBe(2);
		expect(getTodoList).toHaveBeenNthCalledWith(1, 1, 50);
		expect(getTodoList).toHaveBeenNthCalledWith(2, 2, 50);

		const calls = createTask.mock.calls.map(([task]) => task);
		expect(calls[0]).not.toHaveProperty("dueDate");
		expect(calls[0]).not.toHaveProperty("reminders");
		expect(calls[1]).toHaveProperty("dueDate");
		expect(calls[1]).toMatchObject({
			isAllDay: false,
			reminders: ["TRIGGER:PT0S"],
		});

		const withoutDue = await getSyncedTask("ketangpai", "kp-1", user.id);
		expect(withoutDue?.due_date).toBeNull();
		expect(withoutDue?.reminders).toBeNull();
	});

	it("skips the completion check when the todo list exceeds 20 pages", async () => {
		const user = await insertUser({
			id: "kp-truncated",
			ucloud_enabled: 0,
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
		});
		await insertSyncedTask({
			source: "ketangpai",
			activity_id: "kp-gone",
			ticktick_task_id: "tt-gone",
			user_id: user.id,
			title: "[课堂派][课程] 作业X",
		});

		mockProjectData([]);
		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockResolvedValue(
			kpUserInfo(),
		);
		const getTodoList = vi
			.spyOn(KetangpaiClient.prototype, "getTodoList")
			.mockImplementation(async (page) =>
				kpTodoList([kpItem({ id: `kp-${page ?? 1}` })], 25, page ?? 1),
			);
		vi.spyOn(TickTickClient.prototype, "createTask").mockImplementation(
			async (task) => ({
				id: `tt-${task.title}`,
				projectId: task.projectId,
				title: task.title,
			}),
		);
		const completeTask = vi.spyOn(TickTickClient.prototype, "completeTask");

		const result = await newService().syncUser(user);

		expect(getTodoList).toHaveBeenCalledTimes(20);
		expect(completeTask).not.toHaveBeenCalled();
		expect(result.completed).toBe(0);

		const row = await getSyncedTask("ketangpai", "kp-gone", user.id);
		expect(row?.source_status).toBe(0);
		expect(row?.ticktick_status).toBe(0);
	});
});

describe("completion checks", () => {
	it("leaves the record uncompleted on TickTick 500 and completes it on 404", async () => {
		const user = await insertUser({ id: "u-complete" });
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a-500",
			ticktick_task_id: "tt-500",
			user_id: user.id,
		});
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a-404",
			ticktick_task_id: "tt-404",
			user_id: user.id,
		});

		mockProjectData([]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([]),
		);
		vi.spyOn(UcloudClient.prototype, "getUndoneDetail").mockResolvedValue(
			ucloudDetail({ status: 2 }),
		);
		vi.spyOn(TickTickClient.prototype, "completeTask").mockImplementation(
			async (_projectId, taskId) => {
				if (taskId === "tt-500") {
					throw new TickTickApiError("server error", 500);
				}
				throw new TickTickApiError("not found", 404);
			},
		);

		const result = await newService().syncUser(user);

		expect(result.completed).toBe(1);

		const failed = await getSyncedTask("ucloud", "a-500", user.id);
		expect(failed?.source_status).toBe(0);
		expect(failed?.ticktick_status).toBe(0);

		const completed = await getSyncedTask("ucloud", "a-404", user.id);
		expect(completed?.source_status).toBe(2);
		expect(completed?.ticktick_status).toBe(2);
	});
});

describe("retry semantics", () => {
	it("maps TickTick 401 to a non-retryable SyncError", async () => {
		const user = await insertUser({ id: "u-401" });
		vi.spyOn(TickTickClient.prototype, "getProjectWithData").mockRejectedValue(
			new TickTickApiError("unauthorized", 401),
		);

		const error = await captureSyncError(newService().syncUser(user));

		expect(error).toBeInstanceOf(SyncError);
		expect((error as SyncError).retryable).toBe(false);
	});

	it("maps transient TickTick 500 to a retryable SyncError", async () => {
		const user = await insertUser({ id: "u-500" });
		vi.spyOn(TickTickClient.prototype, "getProjectWithData").mockRejectedValue(
			new TickTickApiError("server error", 500),
		);

		const error = await captureSyncError(newService().syncUser(user));

		expect(error).toBeInstanceOf(SyncError);
		expect((error as SyncError).retryable).toBe(true);
	});

	it("does not update last_sync_time when a source fails transiently", async () => {
		const user = await insertUser({
			id: "u-transient",
			last_sync_time: 111,
		});

		mockProjectData([]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockRejectedValue(
			new Error("network reset"),
		);

		const error = await captureSyncError(newService().syncUser(user));

		expect(error).toBeInstanceOf(SyncError);
		expect((error as SyncError).retryable).toBe(true);

		const row = await env.DB.prepare(
			"SELECT last_sync_time FROM users WHERE id = ?",
		)
			.bind(user.id)
			.first<{ last_sync_time: number }>();
		expect(row?.last_sync_time).toBe(111);
	});

	it("does not throw a retryable error when only Ketangpai auth fails", async () => {
		const user = await insertUser({
			id: "u-both",
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
			last_sync_time: 111,
		});

		mockProjectData([]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([]),
		);
		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockRejectedValue(
			new KetangpaiAuthError("invalid token"),
		);

		const result = await newService().syncUser(user);

		expect(result.synced).toBe(0);

		const row = await env.DB.prepare(
			"SELECT last_sync_time FROM users WHERE id = ?",
		)
			.bind(user.id)
			.first<{ last_sync_time: number }>();
		expect(row?.last_sync_time).not.toBe(111);
	});

	it("throws a permanent SyncError when the only source fails permanently", async () => {
		const user = await insertUser({
			id: "kp-auth-only",
			ucloud_enabled: 0,
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
		});

		mockProjectData([]);
		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockRejectedValue(
			new KetangpaiAuthError("invalid token"),
		);

		const error = await captureSyncError(newService().syncUser(user));

		expect(error).toBeInstanceOf(SyncError);
		expect((error as SyncError).retryable).toBe(false);
	});
});

describe("ICS-only sync", () => {
	it("syncs UCloud assignments without touching TickTick", async () => {
		const user = await insertUser({
			id: "ics-ucloud",
			ticktick_access_token: null,
			ticktick_project_id: null,
			ticktick_enabled: 0,
			ics_token: "ics-token",
			ics_enabled: 1,
		});

		const getProjectWithData = vi.spyOn(
			TickTickClient.prototype,
			"getProjectWithData",
		);
		const createTask = vi.spyOn(TickTickClient.prototype, "createTask");
		const completeTask = vi.spyOn(TickTickClient.prototype, "completeTask");
		const getUndoneList = vi
			.spyOn(UcloudClient.prototype, "getUndoneList")
			.mockResolvedValue(ucloudUndoneData([ucloudItem("a1")]));
		const getUndoneDetail = vi
			.spyOn(UcloudClient.prototype, "getUndoneDetail")
			.mockResolvedValue(
				ucloudDetail({
					assignmentTitle: "作业1",
					assignmentContent: "<p>内容</p>",
				}),
			);

		const first = await newService().syncUser(user);

		expect(first).toEqual({
			synced: 1,
			updated: 0,
			completed: 0,
			skipped: 0,
		});
		expect(getProjectWithData).not.toHaveBeenCalled();
		expect(createTask).not.toHaveBeenCalled();
		expect(getUndoneDetail).toHaveBeenCalledTimes(1);

		const assignment = await getAssignment("ucloud", "a1", user.id);
		expect(assignment).toMatchObject({
			title: "[UCloud] 作业1",
			content: "内容",
			due_date: "2026-01-01T10:00:00+0800",
			source_status: 0,
		});

		// Second unchanged sync skips the N+1 detail call via the cache.
		getUndoneDetail.mockClear();
		const second = await newService().syncUser(user);

		expect(second).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 1,
		});
		expect(getUndoneDetail).not.toHaveBeenCalled();
		expect(getUndoneList).toHaveBeenCalledTimes(2);

		// Completed on UCloud: the neutral row is marked without TickTick.
		getUndoneList.mockResolvedValue(ucloudUndoneData([]));
		getUndoneDetail.mockResolvedValue(ucloudDetail({ status: 2 }));

		const third = await newService().syncUser(user);

		expect(third.completed).toBe(1);
		expect(completeTask).not.toHaveBeenCalled();
		const completedAssignment = await getAssignment("ucloud", "a1", user.id);
		expect(completedAssignment?.source_status).toBe(2);
	});

	it("syncs Ketangpai assignments across pages without touching TickTick", async () => {
		const user = await insertUser({
			id: "ics-kp",
			ucloud_enabled: 0,
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
			ticktick_access_token: null,
			ticktick_project_id: null,
			ticktick_enabled: 0,
			ics_token: "ics-token",
			ics_enabled: 1,
		});

		const getProjectWithData = vi.spyOn(
			TickTickClient.prototype,
			"getProjectWithData",
		);
		const createTask = vi.spyOn(TickTickClient.prototype, "createTask");
		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockResolvedValue(
			kpUserInfo(),
		);
		vi.spyOn(KetangpaiClient.prototype, "getTodoList")
			.mockResolvedValueOnce(
				kpTodoList(
					[kpItem({ id: "kp-1", contenttitle: "作业A", endtime: "0" })],
					2,
					1,
				),
			)
			.mockResolvedValueOnce(
				kpTodoList(
					[
						kpItem({
							id: "kp-2",
							contenttitle: "作业B",
							endtime: "1767225600",
						}),
					],
					2,
					2,
				),
			);

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 2,
			updated: 0,
			completed: 0,
			skipped: 0,
		});
		expect(getProjectWithData).not.toHaveBeenCalled();
		expect(createTask).not.toHaveBeenCalled();

		const firstAssignment = await getAssignment("ketangpai", "kp-1", user.id);
		expect(firstAssignment).toMatchObject({
			title: "[课堂派][课程] 作业A",
			content: "desc",
			due_date: null,
			source_status: 0,
		});
		const secondAssignment = await getAssignment("ketangpai", "kp-2", user.id);
		expect(secondAssignment?.due_date).toBe("2026-01-01T08:00:00+0800");
	});

	it("updates and completes Ketangpai assignments from the neutral cache", async () => {
		const user = await insertUser({
			id: "ics-kp-complete",
			ucloud_enabled: 0,
			ketangpai_enabled: 1,
			ketangpai_token: "kp-token",
			ticktick_access_token: null,
			ticktick_project_id: null,
			ticktick_enabled: 0,
			ics_token: "ics-token",
			ics_enabled: 1,
		});

		vi.spyOn(KetangpaiClient.prototype, "getUserInfo").mockResolvedValue(
			kpUserInfo(),
		);
		const getTodoList = vi
			.spyOn(KetangpaiClient.prototype, "getTodoList")
			.mockResolvedValue(
				kpTodoList([kpItem({ id: "kp-1", contenttitle: "作业A" })], 1, 1),
			);

		const first = await newService().syncUser(user);
		expect(first.synced).toBe(1);

		getTodoList.mockResolvedValue(
			kpTodoList([kpItem({ id: "kp-1", contenttitle: "作业A改" })], 1, 1),
		);
		const second = await newService().syncUser(user);
		expect(second).toEqual({
			synced: 0,
			updated: 1,
			completed: 0,
			skipped: 0,
		});
		const updated = await getAssignment("ketangpai", "kp-1", user.id);
		expect(updated?.title).toBe("[课堂派][课程] 作业A改");

		// Completed: the item disappeared from a fully fetched todo list.
		getTodoList.mockResolvedValue(kpTodoList([], 1, 1));
		const third = await newService().syncUser(user);
		expect(third.completed).toBe(1);
		const completed = await getAssignment("ketangpai", "kp-1", user.id);
		expect(completed?.source_status).toBe(2);

		// A truncated todo list must never mark assignments completed.
		await env.DB.prepare(
			"UPDATE assignments SET source_status = 0 WHERE source = 'ketangpai' AND activity_id = ? AND user_id = ?",
		)
			.bind("kp-1", user.id)
			.run();
		getTodoList.mockImplementation(async (page) =>
			kpTodoList([kpItem({ id: `other-${page ?? 1}` })], 25, page ?? 1),
		);
		const truncated = await newService().syncUser(user);
		expect(truncated.completed).toBe(0);
		const stillOpen = await getAssignment("ketangpai", "kp-1", user.id);
		expect(stillOpen?.source_status).toBe(0);
	});
});

describe("dual target sync", () => {
	it("writes both synced_tasks and assignments for new UCloud items", async () => {
		const user = await insertUser({
			id: "dual-new",
			ics_token: "ics-token",
			ics_enabled: 1,
		});
		mockProjectData([]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([ucloudItem("a1")]),
		);
		vi.spyOn(UcloudClient.prototype, "getUndoneDetail").mockResolvedValue(
			ucloudDetail(),
		);
		const createTask = vi
			.spyOn(TickTickClient.prototype, "createTask")
			.mockResolvedValue({
				id: "tt-new",
				projectId: "project-1",
				title: "[UCloud] 作业1",
			});

		const result = await newService().syncUser(user);

		expect(result.synced).toBe(1);
		expect(createTask).toHaveBeenCalledTimes(1);
		const synced = await getSyncedTask("ucloud", "a1", user.id);
		expect(synced?.ticktick_task_id).toBe("tt-new");
		const assignment = await getAssignment("ucloud", "a1", user.id);
		expect(assignment).toMatchObject({
			title: "[UCloud] 作业1",
			source_status: 0,
		});
	});

	it("backfills assignments for existing tasks and never recreates completed ones", async () => {
		const user = await insertUser({
			id: "dual-backfill",
			ics_token: "ics-token",
			ics_enabled: 1,
		});
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a1",
			ticktick_task_id: "tt-1",
			user_id: user.id,
			title: "[UCloud] 作业1",
			due_date: "2026-01-01T10:00:00+0800",
		});
		await insertSyncedTask({
			source: "ucloud",
			activity_id: "a2",
			ticktick_task_id: "tt-2",
			user_id: user.id,
			title: "[UCloud] 作业2",
		});

		mockProjectData([
			{ id: "tt-1", projectId: "project-1", title: "[UCloud] 作业1" },
		]);
		vi.spyOn(UcloudClient.prototype, "getUndoneList").mockResolvedValue(
			ucloudUndoneData([
				ucloudItem("a1"),
				ucloudItem("a2", { activityName: "作业2" }),
			]),
		);
		const getUndoneDetail = vi
			.spyOn(UcloudClient.prototype, "getUndoneDetail")
			.mockImplementation(async (activityId) =>
				ucloudDetail({
					assignmentTitle: activityId === "a1" ? "作业1" : "作业2",
				}),
			);
		const createTask = vi.spyOn(TickTickClient.prototype, "createTask");
		const updateTask = vi.spyOn(TickTickClient.prototype, "updateTask");

		const result = await newService().syncUser(user);

		expect(result).toEqual({
			synced: 0,
			updated: 0,
			completed: 0,
			skipped: 2,
		});
		expect(createTask).not.toHaveBeenCalled();
		expect(updateTask).not.toHaveBeenCalled();
		expect(getUndoneDetail).toHaveBeenCalledTimes(2);

		const backfilled = await getAssignment("ucloud", "a1", user.id);
		expect(backfilled).toMatchObject({
			title: "[UCloud] 作业1",
			due_date: "2026-01-01T10:00:00+0800",
			source_status: 0,
		});
		const completedAssignment = await getAssignment("ucloud", "a2", user.id);
		expect(completedAssignment?.title).toBe("[UCloud] 作业2");
		const completedRecord = await getSyncedTask("ucloud", "a2", user.id);
		expect(completedRecord?.ticktick_status).toBe(2);
	});
});

describe("htmlToMarkdown", () => {
	it("converts block tags, list items and line breaks", () => {
		expect(htmlToMarkdown("<div>Hello</div>")).toBe("Hello");
		expect(htmlToMarkdown("<ul><li>a</li><li>b</li></ul>")).toBe("- a\n- b");
		expect(htmlToMarkdown("<div>a<br>b</div>")).toBe("a\nb");
	});

	it("decodes numeric and named entities", () => {
		expect(htmlToMarkdown("Tom&#39;s &#x27;x&#x27;")).toBe("Tom's 'x'");
		expect(htmlToMarkdown("A &amp; B &lt;C&gt;")).toBe("A & B <C>");
	});

	it("collapses three or more newlines", () => {
		expect(htmlToMarkdown("<p>a</p><p>b</p><p>c</p>")).toBe("a\n\nb\n\nc");
	});
});
