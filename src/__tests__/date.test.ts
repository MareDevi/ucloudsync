import { describe, expect, it } from "vitest";
import { formatTickTickDate } from "../adapters/ticktick";
import { parseKetangpaiDate, parseUcloudDate } from "../utils/date";

describe("parseUcloudDate", () => {
	it("interprets timezone-less CST timestamps as UTC+8", () => {
		const date = parseUcloudDate("2026-03-15 23:59:59");

		expect(date).not.toBeNull();
		expect(date?.toISOString()).toBe("2026-03-15T15:59:59.000Z");
	});

	it("interprets HH:mm timestamps without seconds as UTC+8 (not UTC)", () => {
		const date = parseUcloudDate("2026-12-31 23:59");

		expect(date).not.toBeNull();
		expect(date?.toISOString()).toBe("2026-12-31T15:59:00.000Z");
		expect(formatTickTickDate(date)).toBe("2026-12-31T23:59:00+0800");
		expect(parseUcloudDate("2026/1/5 9:05")?.toISOString()).toBe(
			"2026-01-05T01:05:00.000Z",
		);
	});

	it("trims whitespace and accepts slash separators", () => {
		expect(parseUcloudDate("  2026-03-15 23:59:59  ")?.toISOString()).toBe(
			"2026-03-15T15:59:59.000Z",
		);
		expect(parseUcloudDate("2026/03/15 23:59:59")?.toISOString()).toBe(
			"2026-03-15T15:59:59.000Z",
		);
	});

	it("parses date-only values as Beijing midnight", () => {
		expect(parseUcloudDate("2026-03-15")?.toISOString()).toBe(
			"2026-03-14T16:00:00.000Z",
		);
	});

	it("honors explicit Z and numeric timezone offsets", () => {
		expect(parseUcloudDate("2026-03-15T23:59:59Z")?.toISOString()).toBe(
			"2026-03-15T23:59:59.000Z",
		);
		expect(parseUcloudDate("2026-03-15T23:59:59+09:00")?.toISOString()).toBe(
			"2026-03-15T14:59:59.000Z",
		);
		expect(parseUcloudDate("2026-03-15T23:59:59-05:00")?.toISOString()).toBe(
			"2026-03-16T04:59:59.000Z",
		);
	});

	it.each([
		null,
		undefined,
		"",
		"   ",
		"not-a-date",
	])("returns null for missing or invalid input %p", (value) => {
		expect(parseUcloudDate(value)).toBeNull();
	});
});

describe("parseKetangpaiDate", () => {
	it("parses unix seconds from strings and numbers", () => {
		const expected = new Date(1_700_000_000 * 1000).toISOString();

		expect(parseKetangpaiDate("1700000000")?.toISOString()).toBe(expected);
		expect(parseKetangpaiDate(1_700_000_000)?.toISOString()).toBe(expected);
	});

	it("treats values at or above 1e12 as milliseconds", () => {
		const expected = new Date(1_700_000_000_123).toISOString();

		expect(parseKetangpaiDate(1_700_000_000_123)?.toISOString()).toBe(expected);
		expect(parseKetangpaiDate("1700000000123")?.toISOString()).toBe(expected);
	});

	it.each([
		"0",
		0,
		" 0 ",
		-100,
		"",
		"abc",
		null,
		undefined,
	])("returns null for missing or invalid input %p", (value) => {
		expect(parseKetangpaiDate(value)).toBeNull();
	});
});

describe("formatTickTickDate", () => {
	it("formats a Date in Beijing time", () => {
		expect(formatTickTickDate(new Date("2026-03-15T15:59:59.000Z"))).toBe(
			"2026-03-15T23:59:59+0800",
		);
	});

	it("rolls over to the next day at UTC 16:00", () => {
		expect(formatTickTickDate(new Date("2026-03-15T16:00:00.000Z"))).toBe(
			"2026-03-16T00:00:00+0800",
		);
	});

	it("rolls over across month and year boundaries", () => {
		expect(formatTickTickDate(new Date("2026-01-31T16:00:00.000Z"))).toBe(
			"2026-02-01T00:00:00+0800",
		);
		expect(formatTickTickDate(new Date("2025-12-31T16:00:00.000Z"))).toBe(
			"2026-01-01T00:00:00+0800",
		);
	});

	it.each([
		null,
		undefined,
		new Date("invalid"),
	])("returns undefined for missing or invalid dates %p", (value) => {
		expect(formatTickTickDate(value)).toBeUndefined();
	});
});
