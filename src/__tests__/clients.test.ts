import { afterEach, describe, expect, it, vi } from "vitest";
import { TickTickApiError, TickTickClient } from "../adapters/ticktick";
import { KetangpaiAuthError, KetangpaiClient } from "../clients/ketangpai";
import { UcloudAuthError, UcloudClient } from "../clients/ucloud";

type FetchHandler = (
	url: string,
	init?: RequestInit,
) => Response | Promise<Response>;

function mockFetch(handler: FetchHandler) {
	const spy = vi.spyOn(globalThis, "fetch");
	spy.mockReset();
	spy.mockImplementation((input, init) => {
		const url = fetchUrl(input);
		return Promise.resolve(handler(url, init));
	});
	return spy;
}

function fetchUrl(input: RequestInfo | URL): string {
	if (typeof input === "string") return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

async function captureTickTickError(
	promise: Promise<unknown>,
): Promise<TickTickApiError> {
	try {
		await promise;
	} catch (error) {
		if (error instanceof TickTickApiError) return error;
		throw error;
	}
	throw new Error("Expected the TickTick client call to reject");
}

describe("TickTickClient", () => {
	it("throws when no access token is set", async () => {
		await expect(new TickTickClient().getProjects()).rejects.toThrow(
			"Access token not set",
		);
	});

	it.each([
		[401, true, false, false],
		[404, false, true, false],
		[429, false, false, true],
		[400, false, false, false],
		[500, false, false, true],
		[503, false, false, true],
	])(
		"maps HTTP %i to a TickTickApiError with accurate flags",
		async (status, isUnauthorized, isNotFound, isRetryable) => {
			mockFetch(() => new Response("failure", { status }));
			const client = new TickTickClient("token");

			const error = await captureTickTickError(client.getProjects());

			expect(error).toBeInstanceOf(TickTickApiError);
			expect(error.status).toBe(status);
			expect(error.isUnauthorized).toBe(isUnauthorized);
			expect(error.isNotFound).toBe(isNotFound);
			expect(error.isRetryable).toBe(isRetryable);
			expect(error.responseBody).toBe("failure");
		},
	);

	it("URL-encodes ids in every path parameter", async () => {
		const client = new TickTickClient("token");

		let spy = mockFetch(() => jsonResponse({ id: "p" }));
		await client.getProject("proj/1 中文");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://api.dida365.com/open/v1/project/proj%2F1%20%E4%B8%AD%E6%96%87",
		);

		spy = mockFetch(() => jsonResponse({ project: { id: "p" } }));
		await client.getProjectWithData("proj/2?x");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://api.dida365.com/open/v1/project/proj%2F2%3Fx/data",
		);

		spy = mockFetch(() => jsonResponse({ id: "t" }));
		await client.updateTask({ id: "task/1", title: "t", projectId: "p" });
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://api.dida365.com/open/v1/task/task%2F1",
		);

		spy = mockFetch(() => new Response(null, { status: 204 }));
		await client.completeTask("proj/1", "task/1");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://api.dida365.com/open/v1/project/proj%2F1/task/task%2F1/complete",
		);

		spy = mockFetch(() => new Response(null, { status: 204 }));
		await client.deleteTask("proj/1", "task/1");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://api.dida365.com/open/v1/project/proj%2F1/task/task%2F1",
		);
	});

	it("handles 204 No Content responses cleanly", async () => {
		mockFetch(() => new Response(null, { status: 204 }));
		const client = new TickTickClient("token");

		await expect(client.completeTask("p1", "t1")).resolves.toBeUndefined();
	});

	it("handles response bodies with Content-Length: 0 cleanly", async () => {
		mockFetch(
			() =>
				new Response(null, {
					status: 200,
					headers: { "Content-Length": "0" },
				}),
		);
		const client = new TickTickClient("token");

		await expect(client.deleteTask("p1", "t1")).resolves.toBeUndefined();
	});

	it("normalizes missing tasks and columns to empty arrays", async () => {
		mockFetch(() => jsonResponse({ project: { id: "p1", name: "Project" } }));
		const client = new TickTickClient("token");

		await expect(client.getProjectWithData("p1")).resolves.toEqual({
			project: { id: "p1", name: "Project" },
			tasks: [],
			columns: [],
		});
	});
});

describe("UcloudClient", () => {
	const client = () => new UcloudClient("token");

	it("throws UcloudAuthError on HTTP 401", async () => {
		mockFetch(() => new Response("unauthorized", { status: 401 }));

		await expect(client().getUndoneList("u1")).rejects.toBeInstanceOf(
			UcloudAuthError,
		);
	});

	it("throws UcloudAuthError for a 200 response with code 401", async () => {
		mockFetch(() =>
			jsonResponse({
				code: 401,
				success: false,
				msg: "unauthorized",
				data: null,
			}),
		);

		await expect(client().getUndoneList("u1")).rejects.toBeInstanceOf(
			UcloudAuthError,
		);
	});

	it("throws UcloudAuthError when the token has expired", async () => {
		mockFetch(() =>
			jsonResponse({ code: 200, success: false, msg: "token过期", data: null }),
		);

		await expect(client().getUndoneList("u1")).rejects.toBeInstanceOf(
			UcloudAuthError,
		);
	});

	it.each([
		["success: false", { code: 500, success: false, msg: "boom", data: null }],
		["non-200 code", { code: 500, success: true, msg: "boom", data: {} }],
		["missing data", { code: 200, success: true, msg: "ok", data: null }],
	])("throws a regular Error on %s", async (_label, payload) => {
		mockFetch(() => jsonResponse(payload));

		const error = await client()
			.getUndoneList("u1")
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(UcloudAuthError);
	});

	it("URL-encodes userId and activityId", async () => {
		const successBody = {
			code: 200,
			success: true,
			msg: "ok",
			data: { siteNum: 0, undoneNum: 0, undoneList: [] },
		};

		let spy = mockFetch(() => jsonResponse(successBody));
		await client().getUndoneList("user/1 2+3");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://apiucloud.bupt.edu.cn/ykt-site/site/student/undone?userId=user%2F1%202%2B3",
		);

		spy = mockFetch(() =>
			jsonResponse({
				code: 200,
				success: true,
				msg: "ok",
				data: { id: "a1", assignmentTitle: "Task" },
			}),
		);
		await client().getUndoneDetail("act/1 2");
		expect(fetchUrl(spy.mock.calls[0][0])).toBe(
			"https://apiucloud.bupt.edu.cn/ykt-site/work/detail?assignmentId=act%2F1%202",
		);
	});

	it("defaults a missing undoneList to an empty array", async () => {
		mockFetch(() =>
			jsonResponse({
				code: 200,
				success: true,
				msg: "ok",
				data: { siteNum: 3, undoneNum: 0 },
			}),
		);

		const data = await client().getUndoneList("u1");

		expect(data.undoneList).toEqual([]);
		expect(data.siteNum).toBe(3);
	});
});

describe("KetangpaiClient", () => {
	it("getUserInfo throws KetangpaiAuthError when status is 0", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 0,
				code: 401,
				message: "token expired",
				data: null,
			}),
		);

		await expect(
			new KetangpaiClient("token").getUserInfo(),
		).rejects.toBeInstanceOf(KetangpaiAuthError);
	});

	it("getUserInfo throws KetangpaiAuthError when data is null", async () => {
		mockFetch(() =>
			jsonResponse({ status: 1, code: 200, message: "ok", data: null }),
		);

		await expect(
			new KetangpaiClient("token").getUserInfo(),
		).rejects.toBeInstanceOf(KetangpaiAuthError);
	});

	it("getTodoList throws KetangpaiAuthError on an auth failure", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 0,
				code: 401,
				message: "unauthorized",
				data: null,
			}),
		);

		await expect(
			new KetangpaiClient("token").getTodoList(),
		).rejects.toBeInstanceOf(KetangpaiAuthError);
	});

	it("getTodoList throws KetangpaiAuthError on an expired token message", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 0,
				code: 500,
				message: "token expired",
				data: null,
			}),
		);

		await expect(
			new KetangpaiClient("token").getTodoList(),
		).rejects.toBeInstanceOf(KetangpaiAuthError);
	});

	it("getTodoList throws a regular Error on other failures", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 0,
				code: 500,
				message: "server error",
				data: null,
			}),
		);

		const error = await new KetangpaiClient("token")
			.getTodoList()
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(KetangpaiAuthError);
	});

	it("getTodoList defaults a missing list to an empty array", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 1,
				code: 200,
				message: "ok",
				data: { currentPage: 1, pageSize: 10, pageTotal: 0, listTotal: "0" },
			}),
		);

		const data = await new KetangpaiClient("token").getTodoList();

		expect(data.list).toEqual([]);
	});

	it("getLoginQRCode throws when status is 0", async () => {
		mockFetch(() =>
			jsonResponse({ status: 0, code: 401, message: "failed", data: null }),
		);

		await expect(KetangpaiClient.getLoginQRCode()).rejects.toThrow("failed");
	});

	it("getLoginQRCode throws when url or code_key is missing", async () => {
		mockFetch(() =>
			jsonResponse({
				status: 1,
				code: 200,
				message: "ok",
				data: { time: 0, code_key: "key" },
			}),
		);
		await expect(KetangpaiClient.getLoginQRCode()).rejects.toThrow();

		mockFetch(() =>
			jsonResponse({
				status: 1,
				code: 200,
				message: "ok",
				data: { time: 0, url: "https://example.com/qr.png" },
			}),
		);
		await expect(KetangpaiClient.getLoginQRCode()).rejects.toThrow();
	});

	it("getLoginQRCode returns the QR data on success", async () => {
		const data = {
			time: 0,
			url: "https://example.com/qr.png",
			code_key: "key",
		};
		mockFetch(() =>
			jsonResponse({ status: 1, code: 200, message: "ok", data }),
		);

		await expect(KetangpaiClient.getLoginQRCode()).resolves.toEqual(data);
	});

	it("checkWechatCode returns a safe default when status is 0", async () => {
		mockFetch(() =>
			jsonResponse({ status: 0, code: 401, message: "expired", data: null }),
		);

		const result = await KetangpaiClient.checkWechatCode("code-key");

		expect(result).toMatchObject({ token: "" });
	});

	it("checkWechatCode returns a safe default when data is null", async () => {
		mockFetch(() =>
			jsonResponse({ status: 1, code: 200, message: "ok", data: null }),
		);

		const result = await KetangpaiClient.checkWechatCode("code-key");

		expect(result.token).toBe("");
		expect(result.otherType).toBe(0);
		expect(result.isenterprise).toBe(0);
		expect(result.uid).toBe("");
	});
});
