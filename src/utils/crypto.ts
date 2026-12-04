/**
 * Simple AES-GCM encryption/decryption using Web Crypto API.
 */

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const MIN_CIPHERTEXT_LENGTH = IV_LENGTH + AUTH_TAG_LENGTH;
const V2_PREFIX = "v2:";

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

export class CryptoHelper {
	private readonly keyPromise: Promise<CryptoKey>;
	private readonly legacyKeyPromise: Promise<CryptoKey>;

	constructor(secret: string) {
		// SHA-256 always yields 32 bytes, so any UTF-8 secret maps to a valid
		// AES-256 key without the UTF-16 code-unit slicing bug.
		this.keyPromise = crypto.subtle
			.digest("SHA-256", new TextEncoder().encode(secret))
			.then((digest) =>
				crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
					"encrypt",
					"decrypt",
				]),
			);
		// Legacy key: encode the UTF-16-padded secret as UTF-8 and keep the
		// first 32 bytes. Identical to the old derivation for ASCII secrets,
		// but never throws DataError for non-ASCII ones.
		this.legacyKeyPromise = crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode(secret.padEnd(32, "0")).slice(0, 32),
			{ name: "AES-GCM" },
			false,
			["encrypt", "decrypt"],
		);
	}

	async encrypt(plainText: string): Promise<string> {
		const key = await this.keyPromise;
		const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
		const encrypted = await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv },
			key,
			new TextEncoder().encode(plainText),
		);

		const combined = new Uint8Array(iv.length + encrypted.byteLength);
		combined.set(iv);
		combined.set(new Uint8Array(encrypted), iv.length);

		return `${V2_PREFIX}${toBase64(combined)}`;
	}

	async decrypt(cipherText: string): Promise<string> {
		const isV2 = cipherText.startsWith(V2_PREFIX);
		const payload = isV2 ? cipherText.slice(V2_PREFIX.length) : cipherText;

		let combined: Uint8Array;
		try {
			combined = fromBase64(payload);
		} catch {
			throw new Error("Invalid ciphertext: not valid base64");
		}

		if (combined.length < MIN_CIPHERTEXT_LENGTH) {
			throw new Error(
				`Invalid ciphertext: expected at least ${MIN_CIPHERTEXT_LENGTH} bytes, got ${combined.length}`,
			);
		}

		const key = isV2 ? await this.keyPromise : await this.legacyKeyPromise;
		const iv = combined.slice(0, IV_LENGTH);
		const encrypted = combined.slice(IV_LENGTH);

		const decrypted = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv },
			key,
			encrypted,
		);

		return new TextDecoder().decode(decrypted);
	}
}
