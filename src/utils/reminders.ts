/**
 * Helpers for Dida365 / TickTick task reminders (RFC 5545 TRIGGER syntax).
 *
 * Dida365 OpenAPI accepts `reminders: string[]` with iCalendar relative triggers, e.g.:
 * - `TRIGGER:PT0S`   -> at the exact due time
 * - `TRIGGER:-PT30M` -> 30 minutes before due time
 * - `TRIGGER:-PT12H` -> 12 hours before due time
 * - `TRIGGER:-P1D`   -> 1 day before due time
 * - `TRIGGER:-P2D`   -> 2 days before due time
 */

export const MAX_REMINDERS = 5;
export const MAX_REMINDER_OFFSET_MINUTES = 365 * 24 * 60;
export const DEFAULT_REMINDERS: readonly string[] = ["TRIGGER:PT0S"];

export type ReminderUnit = "minutes" | "hours" | "days";

export interface ReminderPreset {
	trigger: string;
	label: string;
	shortLabel: string;
	offsetMinutes: number;
}

export const REMINDER_PRESETS: readonly ReminderPreset[] = [
	{
		trigger: "TRIGGER:PT0S",
		label: "截止时准时提醒",
		shortLabel: "截止时",
		offsetMinutes: 0,
	},
	{
		trigger: "TRIGGER:-PT30M",
		label: "截止前 30 分钟",
		shortLabel: "提前 30 分钟",
		offsetMinutes: 30,
	},
	{
		trigger: "TRIGGER:-PT1H",
		label: "截止前 1 小时",
		shortLabel: "提前 1 小时",
		offsetMinutes: 60,
	},
	{
		trigger: "TRIGGER:-PT12H",
		label: "截止前 12 小时",
		shortLabel: "提前 12 小时",
		offsetMinutes: 12 * 60,
	},
	{
		trigger: "TRIGGER:-P1D",
		label: "截止前 1 天",
		shortLabel: "提前 1 天",
		offsetMinutes: 24 * 60,
	},
	{
		trigger: "TRIGGER:-P2D",
		label: "截止前 2 天",
		shortLabel: "提前 2 天",
		offsetMinutes: 2 * 24 * 60,
	},
	{
		trigger: "TRIGGER:-P3D",
		label: "截止前 3 天",
		shortLabel: "提前 3 天",
		offsetMinutes: 3 * 24 * 60,
	},
];

const ZERO_TRIGGER_REGEX =
	/^TRIGGER:[+-]?P(?:0+D)?(?:T(?=0+[HMS])(?:0+H)?(?:0+M)?(?:0+S)?)?$/i;
const NEGATIVE_WEEK_TRIGGER_REGEX = /^TRIGGER:-P(\d+)W$/i;
const NEGATIVE_DURATION_TRIGGER_REGEX =
	/^TRIGGER:-P(?:(\d+)D)?(?:T(?=\d+[HMS])(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;

/**
 * Convert an offset in minutes (>= 0, before due date) to a canonical Dida365 TRIGGER string.
 */
export function minutesToReminderTrigger(offsetMinutes: number): string {
	if (
		!Number.isInteger(offsetMinutes) ||
		offsetMinutes < 0 ||
		offsetMinutes > MAX_REMINDER_OFFSET_MINUTES
	) {
		throw new RangeError(
			`Reminder offset must be an integer between 0 and ${MAX_REMINDER_OFFSET_MINUTES} minutes`,
		);
	}

	if (offsetMinutes === 0) {
		return "TRIGGER:PT0S";
	}

	const days = Math.floor(offsetMinutes / (24 * 60));
	const remainderAfterDays = offsetMinutes % (24 * 60);
	const hours = Math.floor(remainderAfterDays / 60);
	const minutes = remainderAfterDays % 60;

	let duration = "-P";
	if (days > 0) {
		duration += `${days}D`;
	}
	if (hours > 0 || minutes > 0) {
		duration += "T";
		if (hours > 0) duration += `${hours}H`;
		if (minutes > 0) duration += `${minutes}M`;
	}

	return `TRIGGER:${duration}`;
}

/**
 * Convert a numeric value + unit (minutes / hours / days before due date) into a canonical trigger.
 * Returns null if the input is invalid or out of bounds.
 */
export function buildCustomReminderTrigger(
	value: number,
	unit: ReminderUnit,
): string | null {
	if (!Number.isInteger(value) || value < 0) {
		return null;
	}

	const multiplier =
		unit === "days"
			? 24 * 60
			: unit === "hours"
				? 60
				: unit === "minutes"
					? 1
					: 0;
	if (multiplier === 0) return null;

	const totalMinutes = value * multiplier;
	if (totalMinutes > MAX_REMINDER_OFFSET_MINUTES) {
		return null;
	}

	return minutesToReminderTrigger(totalMinutes);
}

/**
 * Parse a Dida365 / RFC 5545 relative TRIGGER string into offset minutes before due date.
 * Returns null if the trigger is invalid, unsupported (e.g. after due date), or out of range.
 */
export function parseReminderTrigger(trigger: string): number | null {
	if (typeof trigger !== "string") return null;
	const trimmed = trigger.trim();
	if (!trimmed) return null;

	if (ZERO_TRIGGER_REGEX.test(trimmed)) {
		// Reject bare "TRIGGER:P" or "TRIGGER:PT" without any numeric component.
		if (!/\d/.test(trimmed)) return null;
		return 0;
	}

	const weekMatch = trimmed.match(NEGATIVE_WEEK_TRIGGER_REGEX);
	if (weekMatch) {
		const weeks = Number.parseInt(weekMatch[1], 10);
		const totalMinutes = weeks * 7 * 24 * 60;
		if (totalMinutes > MAX_REMINDER_OFFSET_MINUTES) return null;
		return totalMinutes;
	}

	const match = trimmed.match(NEGATIVE_DURATION_TRIGGER_REGEX);
	if (!match) return null;

	const [, daysStr, hoursStr, minutesStr, secondsStr] = match;
	if (!daysStr && !hoursStr && !minutesStr && !secondsStr) {
		return null;
	}

	const days = daysStr ? Number.parseInt(daysStr, 10) : 0;
	const hours = hoursStr ? Number.parseInt(hoursStr, 10) : 0;
	const minutes = minutesStr ? Number.parseInt(minutesStr, 10) : 0;
	const seconds = secondsStr ? Number.parseInt(secondsStr, 10) : 0;

	if (seconds % 60 !== 0) {
		return null;
	}

	const totalMinutes = days * 24 * 60 + hours * 60 + minutes + seconds / 60;
	if (totalMinutes < 0 || totalMinutes > MAX_REMINDER_OFFSET_MINUTES) {
		return null;
	}

	return totalMinutes;
}

/**
 * Validate, canonicalize, deduplicate, and sort (earliest reminder first) a list of triggers.
 * Returns either the normalized list or a Chinese error message.
 */
export function validateReminderTriggers(
	rawTriggers: readonly string[],
): { ok: true; reminders: string[] } | { ok: false; error: string } {
	const offsets = new Set<number>();

	for (const raw of rawTriggers) {
		const trimmed = raw.trim();
		if (!trimmed) continue;

		const offset = parseReminderTrigger(trimmed);
		if (offset === null) {
			return {
				ok: false,
				error: `无效的提醒格式：${trimmed}，请检查后重试。`,
			};
		}
		offsets.add(offset);
	}

	if (offsets.size > MAX_REMINDERS) {
		return {
			ok: false,
			error: `最多只能设置 ${MAX_REMINDERS} 条提醒，请精简后再保存。`,
		};
	}

	// Sort descending by offset so reminders appear in chronological firing order
	// (e.g. 2 days before -> 1 day before -> 12 hours before -> 30 minutes before -> at due time).
	const sorted = Array.from(offsets).sort((a, b) => b - a);
	return {
		ok: true,
		reminders: sorted.map(minutesToReminderTrigger),
	};
}

/**
 * Parse the stored `users.ticktick_reminders` JSON string into a normalized list of triggers.
 * - `null` / `undefined` (not configured yet) falls back to `DEFAULT_REMINDERS` (`["TRIGGER:PT0S"]`).
 * - `"[]"` (explicitly cleared by the user) returns `[]`.
 * - Malformed JSON falls back to `DEFAULT_REMINDERS`.
 */
export function parseUserReminders(raw: string | null | undefined): string[] {
	if (raw === null || raw === undefined) {
		return [...DEFAULT_REMINDERS];
	}

	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) {
			return [...DEFAULT_REMINDERS];
		}

		const offsets = new Set<number>();
		for (const item of parsed) {
			if (typeof item !== "string") continue;
			const offset = parseReminderTrigger(item);
			if (offset !== null) {
				offsets.add(offset);
			}
		}

		return Array.from(offsets)
			.sort((a, b) => b - a)
			.slice(0, MAX_REMINDERS)
			.map(minutesToReminderTrigger);
	} catch {
		return [...DEFAULT_REMINDERS];
	}
}

/**
 * Format a Dida365 reminder trigger as a readable Chinese label.
 */
export function formatReminderLabel(trigger: string): string {
	const offset = parseReminderTrigger(trigger);
	if (offset === null) return trigger;
	if (offset === 0) return "截止时准时提醒";

	const days = Math.floor(offset / (24 * 60));
	const remainder = offset % (24 * 60);
	const hours = Math.floor(remainder / 60);
	const minutes = remainder % 60;

	const parts: string[] = [];
	if (days > 0) parts.push(`${days} 天`);
	if (hours > 0) parts.push(`${hours} 小时`);
	if (minutes > 0) parts.push(`${minutes} 分钟`);

	return `截止前 ${parts.join(" ")}`;
}
