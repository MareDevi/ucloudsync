/**
 * Dependency-free RFC 5545 iCalendar generation for private assignment feeds.
 *
 * The output uses CRLF line endings and folds every line at 75 UTF-8 octets,
 * so calendars render correctly in Google Calendar, Apple Calendar, Outlook,
 * and other subscribers that follow the RFC strictly.
 */

import { minutesToReminderTrigger, parseReminderTrigger } from "./reminders";

export const ICS_TOKEN_REGEX = /^[0-9a-f]{64}$/i;

const DEFAULT_CALENDAR_NAME = "UCloud 作业同步";
const MAX_LINE_OCTETS = 75;
const CONTINUATION_PREFIX = " ";
const PRODUCT_ID = "-//ucloudsync//BUPT Assignment Sync//ZH";

const encoder = new TextEncoder();

/**
 * Generate a 32-byte random subscription token as 64 lowercase hex characters.
 */
export function generateIcsToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	let token = "";
	for (const byte of bytes) {
		token += byte.toString(16).padStart(2, "0");
	}
	return token;
}

export type IcsFeedMode = "event" | "todo";

export interface IcsAssignmentItem {
	source: "ucloud" | "ketangpai";
	activity_id: string;
	title: string;
	content: string | null;
	due_date: string | null;
	source_status: number;
	updated_at: number;
}

export interface BuildIcsOptions {
	calendarName?: string; // default "UCloud 作业同步"
	mode?: IcsFeedMode; // default "event"
	reminders?: readonly string[]; // RFC 5545 TRIGGER strings, e.g. ["TRIGGER:-P1D", "TRIGGER:PT0S"]
	now?: Date; // deterministic DTSTAMP for testing; defaults to new Date()
}

/**
 * Escape a TEXT value per RFC 5545 section 3.3.11.
 */
export function escapeIcsText(value: string): string {
	return value
		.replace(/\\/g, "\\\\")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,")
		.replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line at 75 UTF-8 octets (not UTF-16 code units).
 * Continuation lines start with a single space, which counts toward their
 * 75-octet budget; multi-byte characters and surrogate pairs stay intact.
 */
export function foldIcsLine(line: string): string {
	const chunks: string[] = [];
	let current = "";
	let currentBytes = 0;
	// First line may use 75 octets; continuation lines lose one to the space.
	let limit = MAX_LINE_OCTETS;

	for (const char of line) {
		const charBytes = encoder.encode(char).byteLength;
		if (currentBytes + charBytes > limit) {
			chunks.push(current);
			current = char;
			currentBytes = charBytes;
			limit = MAX_LINE_OCTETS - CONTINUATION_PREFIX.length;
		} else {
			current += char;
			currentBytes += charBytes;
		}
	}
	chunks.push(current);

	return chunks.join(`\r\n${CONTINUATION_PREFIX}`);
}

/**
 * Format a Date as an RFC 5545 UTC DATE-TIME (`YYYYMMDDTHHMMSSZ`).
 */
export function formatIcsUtcDateTime(date: Date): string {
	const iso = date.toISOString();
	return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}

/**
 * Parse a stored `due_date` string into a Date.
 * Accepts TickTick's `+0800` suffix as well as ISO `+08:00` / `Z` forms,
 * normalizing `[+-]HHMM` to `[+-]HH:MM` for consistent engine parsing.
 */
export function parseDueDateForIcs(
	dueDate: string | null | undefined,
): Date | null {
	if (!dueDate) return null;

	const trimmed = dueDate.trim();
	if (!trimmed) return null;

	const normalized = trimmed.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
	const date = new Date(normalized);
	if (Number.isNaN(date.getTime())) return null;
	return date;
}

/**
 * Strip an optional `TRIGGER:` prefix and canonicalize through the reminder
 * helpers so an invalid trigger can never leak into the feed.
 */
function normalizeReminderTrigger(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;

	const withoutPrefix = trimmed.replace(/^TRIGGER:/i, "").trim();
	if (!withoutPrefix) return null;

	const offset = parseReminderTrigger(`TRIGGER:${withoutPrefix}`);
	if (offset === null) return null;

	return minutesToReminderTrigger(offset);
}

function normalizeReminders(reminders: readonly string[]): string[] {
	const normalized: string[] = [];
	for (const raw of reminders) {
		const trigger = normalizeReminderTrigger(raw);
		if (trigger !== null) {
			normalized.push(trigger);
		}
	}
	return normalized;
}

function buildAlarm(
	trigger: string,
	title: string,
	relatedToEnd: boolean,
): string[] {
	const lines = ["BEGIN:VALARM", "ACTION:DISPLAY"];
	lines.push(`DESCRIPTION:${escapeIcsText(title)}`);
	lines.push(
		relatedToEnd
			? `TRIGGER;RELATED=END:${trigger.replace(/^TRIGGER:/i, "")}`
			: trigger,
	);
	lines.push("END:VALARM");
	return lines;
}

function buildUid(item: IcsAssignmentItem): string {
	const safeActivityId = item.activity_id.replace(/[\s\p{Cc}]+/gu, "-");
	return `${item.source}-${safeActivityId}@ucloudsync`;
}

function buildEvent(
	item: IcsAssignmentItem,
	due: Date,
	dtstamp: string,
	reminders: readonly string[],
): string[] {
	const dueUtc = formatIcsUtcDateTime(due);
	const status = item.source_status === 0 ? "CONFIRMED" : "CANCELLED";
	const lastModified =
		item.updated_at > 0
			? formatIcsUtcDateTime(new Date(item.updated_at * 1000))
			: dtstamp;
	const description = item.content?.trim();

	const lines = [
		"BEGIN:VEVENT",
		`UID:${buildUid(item)}`,
		`DTSTAMP:${dtstamp}`,
		`LAST-MODIFIED:${lastModified}`,
		`DTSTART:${dueUtc}`,
		`DTEND:${dueUtc}`,
		`SUMMARY:${escapeIcsText(item.title)}`,
		...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
		`CATEGORIES:${item.source === "ucloud" ? "UCloud" : "课堂派"}`,
		`STATUS:${status}`,
	];

	for (const trigger of reminders) {
		lines.push(...buildAlarm(trigger, item.title, false));
	}

	lines.push("END:VEVENT");
	return lines;
}

function buildTodo(
	item: IcsAssignmentItem,
	due: Date | null,
	dtstamp: string,
	reminders: readonly string[],
): string[] {
	const status = item.source_status === 0 ? "NEEDS-ACTION" : "COMPLETED";
	const lastModified =
		item.updated_at > 0
			? formatIcsUtcDateTime(new Date(item.updated_at * 1000))
			: dtstamp;
	const description = item.content?.trim();

	const lines = [
		"BEGIN:VTODO",
		`UID:${buildUid(item)}`,
		`DTSTAMP:${dtstamp}`,
		`LAST-MODIFIED:${lastModified}`,
		`SUMMARY:${escapeIcsText(item.title)}`,
		...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
		`CATEGORIES:${item.source === "ucloud" ? "UCloud" : "课堂派"}`,
		`STATUS:${status}`,
	];

	if (due) {
		lines.push(`DUE:${formatIcsUtcDateTime(due)}`);
		for (const trigger of reminders) {
			lines.push(...buildAlarm(trigger, item.title, true));
		}
	}

	lines.push("END:VTODO");
	return lines;
}

/**
 * Build a complete VCALENDAR feed.
 *
 * `event` mode emits zero-duration VEVENTs only for dated assignments (a
 * VEVENT requires DTSTART); `todo` mode emits VTODO for every assignment and
 * anchors relative alarms to DUE via `RELATED=END`.
 */
export function buildIcsCalendar(
	assignments: readonly IcsAssignmentItem[],
	options: BuildIcsOptions = {},
): string {
	const calendarName = options.calendarName ?? DEFAULT_CALENDAR_NAME;
	const mode = options.mode ?? "event";
	const dtstamp = formatIcsUtcDateTime(options.now ?? new Date());
	const reminders = normalizeReminders(options.reminders ?? []);

	const lines: string[] = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		`PRODID:${PRODUCT_ID}`,
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		`X-WR-CALNAME:${escapeIcsText(calendarName)}`,
		"X-WR-TIMEZONE:Asia/Shanghai",
		"REFRESH-INTERVAL;VALUE=DURATION:PT1H",
		"X-PUBLISHED-TTL:PT1H",
	];

	for (const item of assignments) {
		const due = parseDueDateForIcs(item.due_date);
		if (mode === "event") {
			if (!due) continue;
			lines.push(...buildEvent(item, due, dtstamp, reminders));
		} else {
			lines.push(...buildTodo(item, due, dtstamp, reminders));
		}
	}

	lines.push("END:VCALENDAR");

	return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/**
 * Compute a weak ETag for a feed body: `W/"<first 24 hex chars of SHA-256>"`.
 */
export async function computeIcsEtag(content: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(content));
	const hex = Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
	return `W/"${hex.slice(0, 24)}"`;
}
