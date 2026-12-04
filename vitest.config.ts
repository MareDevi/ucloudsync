import { existsSync } from "node:fs";
import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

// `wrangler.jsonc` is gitignored, so fresh clones fall back to the example config.
const configPath = existsSync("./wrangler.jsonc")
	? "./wrangler.jsonc"
	: "./wrangler.example.jsonc";

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath },
			miniflare: {
				bindings: {
					TICKTICK_CLIENT_ID: "test-ticktick-client-id",
					TICKTICK_CLIENT_SECRET: "test-ticktick-client-secret",
					TICKTICK_REDIRECT_URI: "http://localhost/oauth/ticktick/callback",
					UCLOUD_SECRET: "test-ucloud-secret-0123456789abcdef",
				},
			},
		}),
	],
});
