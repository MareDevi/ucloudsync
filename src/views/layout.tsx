/** @jsxImportSource hono/jsx */
import type { Child } from "hono/jsx";

const STYLES = `
:root {
  color-scheme: light dark;
  --bg: #f6f6f4;
  --surface: #ffffff;
  --surface-subtle: #f2f2ef;
  --surface-hover: #eaeae6;
  --ink: #141413;
  --ink-secondary: #52524e;
  --ink-muted: #84847e;
  --border: rgba(20, 20, 19, 0.09);
  --border-strong: rgba(20, 20, 19, 0.18);
  --accent-bg: #141413;
  --accent-bg-hover: #2c2c2a;
  --accent-fg: #ffffff;
  --focus-ring: rgba(20, 20, 19, 0.14);
  --ok: #15803d;
  --ok-dot: #16a34a;
  --ok-surface: rgba(22, 163, 74, 0.08);
  --ok-border: rgba(22, 163, 74, 0.22);
  --warn: #a16207;
  --warn-dot: #d97706;
  --warn-surface: rgba(217, 119, 6, 0.08);
  --warn-border: rgba(217, 119, 6, 0.24);
  --danger: #b91c1c;
  --danger-surface: rgba(185, 28, 28, 0.07);
  --radius-panel: 12px;
  --radius-control: 8px;
  --radius-tag: 6px;
  --font-sans: "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0c0c0d;
    --surface: #131315;
    --surface-subtle: #1a1a1d;
    --surface-hover: #222226;
    --ink: #ededef;
    --ink-secondary: #a1a1aa;
    --ink-muted: #71717a;
    --border: rgba(255, 255, 255, 0.08);
    --border-strong: rgba(255, 255, 255, 0.16);
    --accent-bg: #ededef;
    --accent-bg-hover: #d4d4d8;
    --accent-fg: #0c0c0d;
    --focus-ring: rgba(237, 237, 239, 0.18);
    --ok: #4ade80;
    --ok-dot: #22c55e;
    --ok-surface: rgba(34, 197, 94, 0.09);
    --ok-border: rgba(34, 197, 94, 0.24);
    --warn: #fbbf24;
    --warn-dot: #f59e0b;
    --warn-surface: rgba(245, 158, 11, 0.09);
    --warn-border: rgba(245, 158, 11, 0.24);
    --danger: #f87171;
    --danger-surface: rgba(248, 113, 113, 0.1);
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
}

body {
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  font-feature-settings: "cv02", "cv03", "cv04", "cv11";
}

form {
  margin: 0;
}

.shell {
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  padding: 36px 20px 72px;
}

.shell.narrow {
  max-width: 420px;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 32px 20px 56px;
}

/* Header */
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 20px;
  margin-bottom: 28px;
  border-bottom: 1px solid var(--border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.brand-mark {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: var(--accent-bg);
  color: var(--accent-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.brand-name {
  font-size: 0.96rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ink);
  line-height: 1.25;
}

.brand-meta {
  font-size: 0.76rem;
  color: var(--ink-muted);
  margin-top: 1px;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
}

.account-id {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.link-danger {
  background: none;
  border: none;
  padding: 4px 0;
  font-family: inherit;
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--ink-muted);
  cursor: pointer;
  transition: color 0.15s ease;
}

.link-danger:hover {
  color: var(--danger);
}

/* Notice banner */
.notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 14px;
  margin-bottom: 24px;
  border-radius: var(--radius-control);
  background: var(--ok-surface);
  border: 1px solid var(--ok-border);
  color: var(--ok);
  font-size: 0.82rem;
  line-height: 1.5;
}

.notice-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok-dot);
  margin-top: 6px;
  flex-shrink: 0;
}

/* Sections */
.section {
  margin-bottom: 28px;
}

.section:last-child {
  margin-bottom: 0;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  padding: 0 2px;
}

.section-title {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--ink-secondary);
  letter-spacing: 0.01em;
  margin: 0;
}

.section-meta {
  font-family: var(--font-mono);
  font-size: 0.75rem;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

/* Panels & Flat Rows */
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  overflow: hidden;
}

.panel-pad {
  padding: 20px;
}

.panel-pad-lg {
  padding: 28px 24px;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px;
}

.row + .row {
  border-top: 1px solid var(--border);
}

.row-main {
  min-width: 0;
  flex: 1;
}

.row-title-line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.row-title {
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: -0.01em;
}

.row-sub {
  font-size: 0.8rem;
  color: var(--ink-muted);
  margin-top: 3px;
}

.row-sub.is-warn {
  color: var(--warn);
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.row-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-top: 1px solid var(--border);
  background: var(--surface-subtle);
}

.row-footer-links {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* Status indicators (minimal dot + text, no heavy pills) */
.status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.76rem;
  font-weight: 500;
  color: var(--ink-muted);
}

.status::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-muted);
  opacity: 0.55;
}

.status.is-on {
  color: var(--ok);
}

.status.is-on::before {
  background: var(--ok-dot);
  opacity: 1;
}

.status.is-warn {
  color: var(--warn);
}

.status.is-warn::before {
  background: var(--warn-dot);
  opacity: 1;
}

/* Typography helpers */
h1 {
  font-size: 1.25rem;
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1.3;
  margin: 0 0 6px;
  color: var(--ink);
}

.desc {
  font-size: 0.82rem;
  color: var(--ink-muted);
  margin: 0;
  line-height: 1.55;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

/* Form controls */
.field {
  margin-bottom: 16px;
}

.field-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 550;
  color: var(--ink-secondary);
  margin-bottom: 6px;
}

.input,
.select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  font-family: inherit;
  font-size: 0.88rem;
  color: var(--ink);
  background: var(--surface-subtle);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  outline: none;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}

.input::placeholder {
  color: var(--ink-muted);
}

.input:hover,
.select:hover {
  border-color: var(--ink-muted);
}

.input:focus,
.select:focus {
  background: var(--surface);
  border-color: var(--ink);
  box-shadow: 0 0 0 3px var(--focus-ring);
}

.input[type="number"] {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  -moz-appearance: textfield;
}

.input[type="number"]::-webkit-outer-spin-button,
.input[type="number"]::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.select-wrap::after {
  content: "";
  position: absolute;
  right: 11px;
  width: 6px;
  height: 6px;
  border-right: 1.5px solid var(--ink-muted);
  border-bottom: 1.5px solid var(--ink-muted);
  transform: rotate(45deg) translateY(-2px);
  pointer-events: none;
}

.select {
  padding-right: 28px;
  cursor: pointer;
}

/* Buttons */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  font-family: inherit;
  font-size: 0.83rem;
  font-weight: 550;
  line-height: 1;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}

.btn:hover {
  background: var(--surface-hover);
  border-color: var(--ink-muted);
}

.btn:active {
  opacity: 0.85;
}

.btn:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}

.btn-primary {
  background: var(--accent-bg);
  border-color: var(--accent-bg);
  color: var(--accent-fg);
}

.btn-primary:hover {
  background: var(--accent-bg-hover);
  border-color: var(--accent-bg-hover);
  color: var(--accent-fg);
}

.btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--ink-muted);
  padding: 0 8px;
}

.btn-ghost:hover {
  background: var(--surface-hover);
  border-color: transparent;
  color: var(--ink);
}

.btn-sm {
  height: 30px;
  padding: 0 11px;
  font-size: 0.78rem;
  border-radius: 7px;
}

.btn-full {
  width: 100%;
  height: 40px;
}

/* Reminders block */
.reminder-block {
  padding: 18px 20px;
}

.reminder-block + .reminder-block {
  border-top: 1px solid var(--border);
}

.block-label {
  font-size: 0.76rem;
  font-weight: 550;
  color: var(--ink-muted);
  margin-bottom: 10px;
}

.reminder-active-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 28px;
  align-items: center;
}

.reminder-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 6px 0 10px;
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--ink);
  background: var(--surface-subtle);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-tag);
}

.reminder-pill-remove {
  border: none;
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.9rem;
  line-height: 1;
  padding: 0;
  transition: background 0.12s ease, color 0.12s ease;
}

.reminder-pill-remove:hover {
  background: var(--surface-hover);
  color: var(--ink);
}

.reminder-empty {
  font-size: 0.8rem;
  color: var(--ink-muted);
}

/* Private ICS subscription URL */
.ics-url-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ics-url-row .input {
  flex: 1 1 auto;
  min-width: 0;
  height: 34px;
}

.ics-url-row .btn {
  flex: 0 0 auto;
  height: 34px;
}

.preset-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--radius-tag);
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.preset-chip:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.preset-chip input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  pointer-events: none;
}

.preset-chip.is-selected,
.preset-chip:has(input:checked) {
  background: var(--accent-bg);
  border-color: var(--accent-bg);
  color: var(--accent-fg);
}

.custom-builder {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-prefix {
  font-size: 0.82rem;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.custom-builder .input {
  width: 96px;
  height: 34px;
  flex: 0 0 auto;
}

.custom-builder .select-wrap {
  width: 84px;
  flex: 0 0 auto;
}

.custom-builder .select {
  height: 34px;
  font-size: 0.83rem;
}

.custom-builder .btn {
  height: 34px;
}

.field-hint {
  font-size: 0.78rem;
  color: var(--ink-muted);
  margin-top: 8px;
  min-height: 1.2em;
}

.field-hint.is-error {
  color: var(--danger);
}

.field-hint.is-ok {
  color: var(--ok);
}

.tip-text {
  font-size: 0.76rem;
  color: var(--ink-muted);
  margin: 6px 0 0;
  line-height: 1.5;
}

/* Empty state */
.empty-panel {
  padding: 24px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

/* Project select list */
.project-list {
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  margin: 18px 0 20px;
  background: var(--surface);
}

.project-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  cursor: pointer;
  transition: background 0.12s ease;
}

.project-option + .project-option {
  border-top: 1px solid var(--border);
}

.project-option:hover {
  background: var(--surface-subtle);
}

.project-option:has(input:checked) {
  background: var(--surface-subtle);
}

.project-option input[type="radio"] {
  accent-color: var(--ink);
  width: 15px;
  height: 15px;
  margin: 0;
  flex-shrink: 0;
}

.project-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.project-name {
  font-size: 0.88rem;
  font-weight: 500;
  color: var(--ink);
}

.action-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

/* QR page */
.qr-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 0 4px;
}

.qr-frame {
  padding: 12px;
  border-radius: var(--radius-panel);
  background: #ffffff;
  border: 1px solid var(--border-strong);
  margin-bottom: 14px;
}

.qr-status {
  font-size: 0.82rem;
  color: var(--ink-secondary);
  margin-bottom: 20px;
}

/* Error page */
.error-code {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--danger);
  background: var(--danger-surface);
  padding: 3px 8px;
  border-radius: var(--radius-tag);
  margin-bottom: 12px;
}

.footnote {
  font-size: 0.76rem;
  color: var(--ink-muted);
  text-align: center;
  margin-top: 16px;
}

@media (max-width: 520px) {
  .shell {
    padding: 22px 14px 48px;
  }
  .row {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 14px 16px;
  }
  .row-actions {
    justify-content: flex-start;
  }
  .row-footer {
    flex-direction: column;
    align-items: stretch;
    padding: 12px 16px;
  }
  .empty-panel {
    flex-direction: column;
    align-items: flex-start;
  }
  .reminder-block {
    padding: 14px 16px;
  }
  .ics-url-row {
    flex-wrap: wrap;
  }
  .ics-url-row .input {
    flex: 1 1 100%;
  }
  .custom-builder .input {
    flex: 1 1 90px;
  }
  .custom-builder .select-wrap {
    flex: 0 0 84px;
  }
  .action-pair {
    grid-template-columns: 1fr;
  }
}
`;

export const Layout = ({
	title,
	children,
}: {
	title: string;
	children: Child;
}) => (
	<html lang="zh-CN">
		<head>
			<meta charset="UTF-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1.0" />
			<title>{title} · UCloud 作业同步</title>
			<style dangerouslySetInnerHTML={{ __html: STYLES }} />
		</head>
		<body>{children}</body>
	</html>
);
