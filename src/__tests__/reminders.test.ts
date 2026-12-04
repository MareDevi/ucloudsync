import { describe, expect, it } from "vitest";
import {
	buildCustomReminderTrigger,
	DEFAULT_REMINDERS,
	formatReminderLabel,
	MAX_REMINDERS,
	minutesToReminderTrigger,
	parseReminderTrigger,
	parseUserReminders,
	validateReminderTriggers,
} from "../utils/reminders";

describe("minutesToReminderTrigger", () => {
	it("formats zero and common offsets into canonical RFC 5545 triggers", () => {
		expect(minutesToReminderTrigger(0)).toBe("TRIGGER:PT0S");
		expect(minutesToReminderTrigger(30)).toBe("TRIGGER:-PT30M");
		expect(minutesToReminderTrigger(60)).toBe("TRIGGER:-PT1H");
		expect(minutesToReminderTrigger(12 * 60)).toBe("TRIGGER:-PT12H");
		expect(minutesToReminderTrigger(24 * 60)).toBe("TRIGGER:-P1D");
		expect(minutesToReminderTrigger(2 * 24 * 60)).toBe("TRIGGER:-P2D");
		expect(minutesToReminderTrigger(90)).toBe("TRIGGER:-PT1H30M");
		expect(minutesToReminderTrigger(36 * 60)).toBe("TRIGGER:-P1DT12H");
	});

	it("throws for negative, non-integer, or excessively large values", () => {
		expect(() => minutesToReminderTrigger(-1)).toThrow(RangeError);
		expect(() => minutesToReminderTrigger(1.5)).toThrow(RangeError);
		expect(() => minutesToReminderTrigger(366 * 24 * 60)).toThrow(RangeError);
	});
});

describe("buildCustomReminderTrigger", () => {
	it("builds canonical triggers from value and unit", () => {
		expect(buildCustomReminderTrigger(0, "minutes")).toBe("TRIGGER:PT0S");
		expect(buildCustomReminderTrigger(45, "minutes")).toBe("TRIGGER:-PT45M");
		expect(buildCustomReminderTrigger(12, "hours")).toBe("TRIGGER:-PT12H");
		expect(buildCustomReminderTrigger(24, "hours")).toBe("TRIGGER:-P1D");
		expect(buildCustomReminderTrigger(2, "days")).toBe("TRIGGER:-P2D");
	});

	it("returns null for invalid inputs", () => {
		expect(buildCustomReminderTrigger(-5, "minutes")).toBeNull();
		expect(buildCustomReminderTrigger(1.5, "hours")).toBeNull();
		expect(buildCustomReminderTrigger(400, "days")).toBeNull();
	});
});

describe("parseReminderTrigger", () => {
	it("parses valid zero and negative relative triggers", () => {
		expect(parseReminderTrigger("TRIGGER:PT0S")).toBe(0);
		expect(parseReminderTrigger("TRIGGER:-PT0M")).toBe(0);
		expect(parseReminderTrigger("TRIGGER:P0DT0H0M0S")).toBe(0);
		expect(parseReminderTrigger("TRIGGER:-PT30M")).toBe(30);
		expect(parseReminderTrigger("TRIGGER:-PT12H")).toBe(720);
		expect(parseReminderTrigger("TRIGGER:-P1D")).toBe(1440);
		expect(parseReminderTrigger("TRIGGER:-P2DT3H15M")).toBe(3075);
		expect(parseReminderTrigger("TRIGGER:-P1W")).toBe(7 * 1440);
	});

	it.each([
		"",
		"   ",
		"PT30M",
		"TRIGGER:P",
		"TRIGGER:PT",
		"TRIGGER:P0DT",
		"TRIGGER:-P1DT",
		"TRIGGER:PT30M",
		"TRIGGER:+P1D",
		"TRIGGER:-PT45S",
		"TRIGGER:-P400D",
		"invalid",
	])("rejects invalid trigger %p", (value) => {
		expect(parseReminderTrigger(value)).toBeNull();
	});
});

describe("validateReminderTriggers", () => {
	it("canonicalizes, deduplicates, and sorts triggers from earliest to latest", () => {
		const result = validateReminderTriggers([
			"TRIGGER:PT0S",
			"TRIGGER:-PT30M",
			"TRIGGER:-P1D",
			"TRIGGER:-PT24H",
			"TRIGGER:-P2D",
			"TRIGGER:-PT12H",
		]);

		expect(result).toEqual({
			ok: true,
			reminders: [
				"TRIGGER:-P2D",
				"TRIGGER:-P1D",
				"TRIGGER:-PT12H",
				"TRIGGER:-PT30M",
				"TRIGGER:PT0S",
			],
		});
	});

	it("allows an empty reminder list", () => {
		expect(validateReminderTriggers([])).toEqual({ ok: true, reminders: [] });
	});

	it("rejects more than MAX_REMINDERS distinct triggers", () => {
		const result = validateReminderTriggers([
			"TRIGGER:PT0S",
			"TRIGGER:-PT30M",
			"TRIGGER:-PT1H",
			"TRIGGER:-PT12H",
			"TRIGGER:-P1D",
			"TRIGGER:-P2D",
		]);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error).toContain(String(MAX_REMINDERS));
		}
	});

	it("rejects invalid trigger formats", () => {
		const result = validateReminderTriggers(["TRIGGER:PT0S", "BAD_TRIGGER"]);
		expect(result.ok).toBe(false);
	});
});

describe("parseUserReminders", () => {
	it("falls back to DEFAULT_REMINDERS when null or undefined", () => {
		expect(parseUserReminders(null)).toEqual(DEFAULT_REMINDERS);
		expect(parseUserReminders(undefined)).toEqual(DEFAULT_REMINDERS);
	});

	it("preserves an explicit empty array", () => {
		expect(parseUserReminders("[]")).toEqual([]);
	});

	it("normalizes stored JSON arrays and handles malformed JSON gracefully", () => {
		expect(parseUserReminders('["TRIGGER:PT0S","TRIGGER:-P1D"]')).toEqual([
			"TRIGGER:-P1D",
			"TRIGGER:PT0S",
		]);
		expect(parseUserReminders("not-json")).toEqual(DEFAULT_REMINDERS);
	});
});

describe("formatReminderLabel", () => {
	it("formats triggers as clear Chinese labels", () => {
		expect(formatReminderLabel("TRIGGER:PT0S")).toBe("截止时准时提醒");
		expect(formatReminderLabel("TRIGGER:-PT30M")).toBe("截止前 30 分钟");
		expect(formatReminderLabel("TRIGGER:-PT12H")).toBe("截止前 12 小时");
		expect(formatReminderLabel("TRIGGER:-P1D")).toBe("截止前 1 天");
		expect(formatReminderLabel("TRIGGER:-P2D")).toBe("截止前 2 天");
		expect(formatReminderLabel("TRIGGER:-P1DT12H")).toBe("截止前 1 天 12 小时");
	});
});
