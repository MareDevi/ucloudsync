import { describe, expect, it } from "vitest";
import {
	buildIcsCalendar,
	computeIcsEtag,
	escapeIcsText,
	foldIcsLine,
	formatIcsUtcDateTime,
	generateIcsToken,
	ICS_TOKEN_REGEX,
	type IcsAssignmentItem,
	parseDueDateForIcs,
} from "../utils/ics";

const utf8 = (value: string) => new TextEncoder().encode(value).byteLength;
const unfold = (value: string) => value.replace(/\r\n /g, "");

const NOW = new Date("2026-01-01T00:00:00Z");

function makeItem(
	overrides: Partial<IcsAssignmentItem> = {},
): IcsAssignmentItem {
	return {
		source: "ucloud",
		activity_id: "act-1",
		title: "作业一",
		content: "请完成第一章",
		due_date: "2026-12-31T23:59:00+0800",
		source_status: 0,
		updated_at: 1767225540,
		...overrides,
	};
}

describe("generateIcsToken", () => {
	it("returns 64 lowercase hex characters matching ICS_TOKEN_REGEX", () => {
		const token = generateIcsToken();
		expect(token).toHaveLength(64);
		expect(token).toMatch(ICS_TOKEN_REGEX);
		expect(token).toMatch(/^[0-9a-f]{64}$/);
	});

	it("returns distinct values across calls", () => {
		const tokens = new Set(Array.from({ length: 10 }, generateIcsToken));
		expect(tokens.size).toBe(10);
	});
});

describe("escapeIcsText", () => {
	it("escapes backslashes, semicolons, and commas", () => {
		expect(escapeIcsText("a\\b;c,d")).toBe("a\\\\b\\;c\\,d");
	});

	it("normalizes CRLF, CR, and LF to a literal backslash-n", () => {
		expect(escapeIcsText("line1\r\nline2\rline3\nline4")).toBe(
			"line1\\nline2\\nline3\\nline4",
		);
	});

	it("leaves plain text untouched", () => {
		expect(escapeIcsText("第一章 作业")).toBe("第一章 作业");
	});
});

describe("foldIcsLine", () => {
	it("folds long ASCII lines at 75 octets and unfolds losslessly", () => {
		const original = "A".repeat(200);
		const folded = foldIcsLine(original);
		const parts = folded.split("\r\n");

		expect(parts[0]).toHaveLength(75);
		expect(parts.length).toBeGreaterThan(1);
		for (const part of parts) {
			expect(utf8(part)).toBeLessThanOrEqual(75);
		}
		expect(unfold(folded)).toBe(original);
	});

	it("folds multi-byte Chinese text without breaking characters", () => {
		const original = "作业提醒".repeat(30);
		const folded = foldIcsLine(original);
		const parts = folded.split("\r\n");

		expect(parts.length).toBeGreaterThan(1);
		for (const part of parts) {
			expect(utf8(part)).toBeLessThanOrEqual(75);
			expect(part).not.toContain("\uFFFD");
		}
		expect(unfold(folded)).toBe(original);
	});

	it("keeps surrogate pairs intact at fold boundaries", () => {
		const original = "🎓".repeat(40);
		const folded = foldIcsLine(original);
		const parts = folded.split("\r\n");

		for (const part of parts) {
			expect(utf8(part)).toBeLessThanOrEqual(75);
			expect(part).not.toContain("\uFFFD");
		}
		expect(unfold(folded)).toBe(original);
	});

	it("leaves short lines unchanged", () => {
		expect(foldIcsLine("SUMMARY:短标题")).toBe("SUMMARY:短标题");
	});
});

describe("formatIcsUtcDateTime", () => {
	it("formats UTC timestamps in RFC 5545 DATE-TIME form", () => {
		expect(formatIcsUtcDateTime(new Date("2026-12-31T15:59:00Z"))).toBe(
			"20261231T155900Z",
		);
	});
});

describe("parseDueDateForIcs", () => {
	it("parses TickTick +0800 offsets", () => {
		expect(parseDueDateForIcs("2026-12-31T23:59:00+0800")?.toISOString()).toBe(
			"2026-12-31T15:59:00.000Z",
		);
	});

	it("parses ISO +08:00 offsets and Z timestamps", () => {
		expect(parseDueDateForIcs("2026-12-31T23:59:00+08:00")?.toISOString()).toBe(
			"2026-12-31T15:59:00.000Z",
		);
		expect(parseDueDateForIcs("2026-12-31T15:59:00Z")?.toISOString()).toBe(
			"2026-12-31T15:59:00.000Z",
		);
	});

	it("returns null for missing or invalid input", () => {
		expect(parseDueDateForIcs(null)).toBeNull();
		expect(parseDueDateForIcs(undefined)).toBeNull();
		expect(parseDueDateForIcs("")).toBeNull();
		expect(parseDueDateForIcs("   ")).toBeNull();
		expect(parseDueDateForIcs("not-a-date")).toBeNull();
	});
});

describe("buildIcsCalendar event mode", () => {
	it("emits CRLF line endings, headers, and a trailing CRLF", () => {
		const ics = buildIcsCalendar([makeItem()], { now: NOW });
		const lines = ics.split("\r\n");

		expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
		expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
		expect(ics.split("\r\n").join("")).not.toContain("\n");
		expect(lines).toContain("VERSION:2.0");
		expect(lines).toContain("PRODID:-//ucloudsync//BUPT Assignment Sync//ZH");
		expect(lines).toContain("CALSCALE:GREGORIAN");
		expect(lines).toContain("METHOD:PUBLISH");
		expect(lines).toContain("X-WR-CALNAME:UCloud 作业同步");
		expect(lines).toContain("X-WR-TIMEZONE:Asia/Shanghai");
		expect(lines).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT1H");
		expect(lines).toContain("X-PUBLISHED-TTL:PT1H");
	});

	it("customizes X-WR-CALNAME and escapes it", () => {
		const ics = buildIcsCalendar([], {
			now: NOW,
			calendarName: "我的;日历,测试",
		});
		expect(ics).toContain("X-WR-CALNAME:我的\\;日历\\,测试\r\n");
	});

	it("emits a zero-duration VEVENT with metadata", () => {
		const ics = buildIcsCalendar([makeItem()], { now: NOW });
		const lines = ics.split("\r\n");

		expect(lines).toContain("BEGIN:VEVENT");
		expect(lines).toContain("END:VEVENT");
		expect(lines).toContain("UID:ucloud-act-1@ucloudsync");
		expect(lines).toContain("DTSTAMP:20260101T000000Z");
		expect(lines).toContain(
			`LAST-MODIFIED:${formatIcsUtcDateTime(new Date(1767225540 * 1000))}`,
		);
		expect(lines).toContain("DTSTART:20261231T155900Z");
		expect(lines).toContain("DTEND:20261231T155900Z");
		expect(lines).toContain("SUMMARY:作业一");
		expect(lines).toContain("DESCRIPTION:请完成第一章");
		expect(lines).toContain("CATEGORIES:UCloud");
		expect(lines).toContain("STATUS:CONFIRMED");
	});

	it("uses 课堂派 categories and correct UID for Ketangpai items", () => {
		const ics = buildIcsCalendar(
			[makeItem({ source: "ketangpai", activity_id: "kp 42" })],
			{ now: NOW },
		);
		expect(ics).toContain("UID:ketangpai-kp-42@ucloudsync\r\n");
		expect(ics).toContain("CATEGORIES:课堂派\r\n");
	});

	it("skips assignments without a valid due date", () => {
		const ics = buildIcsCalendar(
			[
				makeItem({ title: "有截止" }),
				makeItem({ activity_id: "act-2", title: "无截止", due_date: null }),
				makeItem({
					activity_id: "act-3",
					title: "坏日期",
					due_date: "garbage",
				}),
			],
			{ now: NOW },
		);

		expect(ics).toContain("SUMMARY:有截止");
		expect(ics).not.toContain("无截止");
		expect(ics).not.toContain("坏日期");
		expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
	});

	it("omits DESCRIPTION when content is blank", () => {
		const ics = buildIcsCalendar(
			[
				makeItem({ content: null }),
				makeItem({ activity_id: "a2", content: "  " }),
			],
			{ now: NOW },
		);
		expect(ics).not.toContain("DESCRIPTION:请完成");
		expect(ics).not.toContain("DESCRIPTION:\r\n");
	});

	it("marks non-zero source_status as CANCELLED", () => {
		const ics = buildIcsCalendar([makeItem({ source_status: 1 })], {
			now: NOW,
		});
		expect(ics).toContain("STATUS:CANCELLED\r\n");
	});

	it("emits VALARM blocks with canonical triggers", () => {
		const ics = buildIcsCalendar([makeItem()], {
			now: NOW,
			reminders: ["TRIGGER:-P1D", "TRIGGER:PT0S"],
		});
		const lines = ics.split("\r\n");

		expect(lines.filter((line) => line === "BEGIN:VALARM")).toHaveLength(2);
		expect(lines).toContain("TRIGGER:-P1D");
		expect(lines).toContain("TRIGGER:PT0S");
		expect(ics).not.toContain("TRIGGER:TRIGGER:");
	});

	it("accepts unprefixed triggers and skips malformed ones", () => {
		const ics = buildIcsCalendar([makeItem()], {
			now: NOW,
			reminders: ["-P1D", "garbage", "", "TRIGGER:-PT2H"],
		});
		const lines = ics.split("\r\n");
		const triggers = lines.filter((line) => line.startsWith("TRIGGER"));

		expect(triggers).toEqual(["TRIGGER:-P1D", "TRIGGER:-PT2H"]);
		expect(ics).not.toContain("TRIGGER:TRIGGER:");
	});

	it("omits VALARM when reminders is empty", () => {
		const ics = buildIcsCalendar([makeItem()], { now: NOW, reminders: [] });
		expect(ics).not.toContain("BEGIN:VALARM");
	});

	it("still produces a valid empty calendar", () => {
		const ics = buildIcsCalendar([], { now: NOW });
		expect(ics).toBe(
			"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//ucloudsync//BUPT Assignment Sync//ZH\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-CALNAME:UCloud 作业同步\r\nX-WR-TIMEZONE:Asia/Shanghai\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nX-PUBLISHED-TTL:PT1H\r\nEND:VCALENDAR\r\n",
		);
	});
});

describe("buildIcsCalendar todo mode", () => {
	it("emits VTODO for all assignments, including undated ones", () => {
		const ics = buildIcsCalendar(
			[
				makeItem({ title: "有截止" }),
				makeItem({ activity_id: "act-2", title: "无截止", due_date: null }),
			],
			{ now: NOW, mode: "todo", reminders: ["TRIGGER:-P1D"] },
		);
		const lines = ics.split("\r\n");

		expect(lines.filter((line) => line === "BEGIN:VTODO")).toHaveLength(2);
		expect(lines.filter((line) => line === "END:VTODO")).toHaveLength(2);
		expect(ics).toContain("SUMMARY:有截止");
		expect(ics).toContain("SUMMARY:无截止");
		expect(ics).not.toContain("BEGIN:VEVENT");
	});

	it("adds DUE and RELATED=END alarms only for dated items", () => {
		const ics = buildIcsCalendar(
			[
				makeItem({ title: "有截止" }),
				makeItem({ activity_id: "act-2", title: "无截止", due_date: null }),
			],
			{ now: NOW, mode: "todo", reminders: ["TRIGGER:-P1D", "TRIGGER:PT0S"] },
		);
		const lines = ics.split("\r\n");

		expect(lines).toContain("DUE:20261231T155900Z");
		expect(lines).toContain("TRIGGER;RELATED=END:-P1D");
		expect(lines).toContain("TRIGGER;RELATED=END:PT0S");
		expect(lines.filter((line) => line === "BEGIN:VALARM")).toHaveLength(2);
	});

	it("sets NEEDS-ACTION for undone and COMPLETED for done items", () => {
		const ics = buildIcsCalendar(
			[makeItem(), makeItem({ activity_id: "act-2", source_status: 2 })],
			{ now: NOW, mode: "todo" },
		);

		expect(ics).toContain("STATUS:NEEDS-ACTION\r\n");
		expect(ics).toContain("STATUS:COMPLETED\r\n");
	});
});

describe("computeIcsEtag", () => {
	it("returns a deterministic weak ETag", async () => {
		const first = await computeIcsEtag("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
		const second = await computeIcsEtag("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");

		expect(first).toMatch(/^W\/"[0-9a-f]{24}"$/);
		expect(first).toBe(second);
	});

	it("changes when content changes", async () => {
		const first = await computeIcsEtag("a");
		const second = await computeIcsEtag("b");
		expect(first).not.toBe(second);
	});
});
