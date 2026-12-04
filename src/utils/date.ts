const BEIJING_OFFSET = "+08:00";
const TIMEZONE_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const DATE_TIME_PARTS =
	/^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?(.*)$/;
const DATE_ONLY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

const pad2 = (value: string) => value.padStart(2, "0");

/**
 * Parse a date string from UCloud (typically "yyyy-MM-dd HH:mm" or
 * "yyyy-MM-dd HH:mm:ss" in CST) and return a Date object, or null when the
 * input is missing or invalid.
 */
export function parseUcloudDate(
	dateStr: string | null | undefined,
): Date | null {
	if (!dateStr) return null;

	let normalized = dateStr.trim();
	if (!normalized) return null;

	// Normalize slash separators (e.g. "2024/01/02 03:04:05").
	normalized = normalized.replace(/\//g, "-");

	const parts = normalized.match(DATE_TIME_PARTS);
	if (parts) {
		const [, year, month, day, hour, minute, second, suffix] = parts;
		const timePart = `${pad2(hour)}:${minute}:${second ?? "00"}`;
		normalized = `${year}-${pad2(month)}-${pad2(day)}T${timePart}${suffix.trim()}`;
	} else {
		const dateOnlyMatch = normalized.match(DATE_ONLY);
		if (dateOnlyMatch) {
			const [, year, month, day] = dateOnlyMatch;
			normalized = `${year}-${pad2(month)}-${pad2(day)}T00:00:00${BEIJING_OFFSET}`;
		}
	}

	// UCloud dates are in CST (Beijing Time, UTC+8). If the string carries no
	// timezone indicator, append +08:00 instead of relying on host timezone.
	if (parts && !TIMEZONE_SUFFIX.test(normalized)) {
		normalized += BEIJING_OFFSET;
	}

	const date = new Date(normalized);
	if (Number.isNaN(date.getTime())) return null;
	return date;
}

/**
 * Parse a date from Ketangpai (a unix timestamp in seconds or milliseconds,
 * as string or number) and return a Date object, or null when missing or
 * invalid.
 */
export function parseKetangpaiDate(
	timestamp: string | number | null | undefined,
): Date | null {
	if (timestamp == null) return null;

	let raw: string | number = timestamp;
	if (typeof timestamp === "string") {
		raw = timestamp.trim();
		if (!raw || raw === "0") return null;
	}

	const ts = Number(raw);
	if (!Number.isFinite(ts) || ts <= 0) return null;

	// Timestamps at or above 1e12 are milliseconds; otherwise seconds.
	const date = ts >= 1e12 ? new Date(ts) : new Date(ts * 1000);
	if (Number.isNaN(date.getTime())) return null;
	return date;
}
