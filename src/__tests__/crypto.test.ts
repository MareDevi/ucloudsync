import { describe, expect, it } from "vitest";
import { CryptoHelper } from "../utils/crypto";

const SECRET = "test-secret-for-crypto-helper-0001";
const helper = new CryptoHelper(SECRET);

const IV_LENGTH = 12;
const MIN_CIPHERTEXT_LENGTH = 28;

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

/**
 * Reproduces the pre-`v2:` ciphertext format: raw AES-GCM with the
 * UTF-16-padded secret sliced to 32 bytes (identical to the old
 * `secret.padEnd(32, "0").slice(0, 32)` derivation for ASCII secrets) and no
 * version prefix.
 */
async function legacyEncrypt(
	plainText: string,
	secret: string,
): Promise<string> {
	const rawKey = new TextEncoder().encode(secret.padEnd(32, "0").slice(0, 32));
	const key = await crypto.subtle.importKey(
		"raw",
		rawKey,
		{ name: "AES-GCM" },
		false,
		["encrypt"],
	);
	const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
	const encrypted = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		key,
		new TextEncoder().encode(plainText),
	);

	const combined = new Uint8Array(iv.length + encrypted.byteLength);
	combined.set(iv);
	combined.set(new Uint8Array(encrypted), iv.length);
	return toBase64(combined);
}

describe("CryptoHelper", () => {
	it.each([
		["ASCII", "hello world"],
		["Unicode/Chinese", "云课堂同步 · 作业提醒 🔐"],
		["empty string", ""],
		["long 10KB string", "a".repeat(10 * 1024)],
	])(
		"round-trips %s plaintext with the v2 prefix",
		async (_label, plainText) => {
			const cipherText = await helper.encrypt(plainText);

			expect(cipherText.startsWith("v2:")).toBe(true);
			await expect(helper.decrypt(cipherText)).resolves.toBe(plainText);
		},
	);

	it("produces a distinct ciphertext for identical plaintexts (random IV)", async () => {
		const first = await helper.encrypt("same plaintext");
		const second = await helper.encrypt("same plaintext");

		expect(first).not.toBe(second);
		await expect(helper.decrypt(first)).resolves.toBe("same plaintext");
		await expect(helper.decrypt(second)).resolves.toBe("same plaintext");
	});

	it("works with a non-ASCII secret", async () => {
		const unicodeHelper = new CryptoHelper("中文密钥🔐测试");

		const cipherText = await unicodeHelper.encrypt("密码 password");
		expect(cipherText.startsWith("v2:")).toBe(true);
		await expect(unicodeHelper.decrypt(cipherText)).resolves.toBe(
			"密码 password",
		);
	});

	it("decrypts legacy ciphertexts without the v2 prefix", async () => {
		const legacySecret = "legacy-secret";
		const legacyHelper = new CryptoHelper(legacySecret);
		const legacyCipherText = await legacyEncrypt(
			"old password 123",
			legacySecret,
		);

		expect(legacyCipherText.startsWith("v2:")).toBe(false);
		await expect(legacyHelper.decrypt(legacyCipherText)).resolves.toBe(
			"old password 123",
		);
	});

	it("rejects ciphertexts that are not valid base64", async () => {
		await expect(helper.decrypt("!!! not base64 !!!")).rejects.toThrow(
			/not valid base64/,
		);
	});

	it("rejects truncated ciphertexts shorter than the IV + auth tag", async () => {
		const truncated = toBase64(new Uint8Array(MIN_CIPHERTEXT_LENGTH - 1));

		await expect(helper.decrypt(truncated)).rejects.toThrow(
			`expected at least ${MIN_CIPHERTEXT_LENGTH} bytes`,
		);
		await expect(helper.decrypt(`v2:${truncated}`)).rejects.toThrow(
			`expected at least ${MIN_CIPHERTEXT_LENGTH} bytes`,
		);
	});

	it("rejects decryption with the wrong secret", async () => {
		const cipherText = await helper.encrypt("top secret");
		const wrongHelper = new CryptoHelper("a-different-secret");

		await expect(wrongHelper.decrypt(cipherText)).rejects.toThrow();
	});

	it("rejects tampered ciphertext bytes", async () => {
		const cipherText = await helper.encrypt("tamper me");
		const bytes = fromBase64(cipherText.slice("v2:".length));
		bytes[bytes.length - 1] ^= 0xff;

		await expect(helper.decrypt(`v2:${toBase64(bytes)}`)).rejects.toThrow();
	});
});
