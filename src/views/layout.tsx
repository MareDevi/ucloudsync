/** @jsxImportSource hono/jsx */
import type { Child } from "hono/jsx";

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
			<style>{`
      :root {
        --bg: #f4f6fb;
        --bg-glow: rgba(59, 102, 245, 0.08);
        --surface: #ffffff;
        --surface-subtle: #f8fafc;
        --surface-hover: #f1f5f9;
        --fg: #0f172a;
        --fg-secondary: #475569;
        --fg-muted: #64748b;
        --border: #e2e8f0;
        --border-strong: #cbd5e1;
        --primary: #3b66f5;
        --primary-hover: #2b54e0;
        --primary-soft: rgba(59, 102, 245, 0.10);
        --primary-border: rgba(59, 102, 245, 0.35);
        --success: #059669;
        --success-soft: rgba(16, 185, 129, 0.12);
        --warning: #b45309;
        --warning-soft: rgba(245, 158, 11, 0.14);
        --danger: #dc2626;
        --danger-soft: rgba(239, 68, 68, 0.10);
        --shadow-card: 0 1px 2px rgba(15, 23, 42, 0.04), 0 10px 28px -8px rgba(15, 23, 42, 0.08);
        --radius-lg: 16px;
        --radius-md: 11px;
        --radius-sm: 8px;
        --font-sans: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #0b101b;
          --bg-glow: rgba(91, 130, 255, 0.14);
          --surface: #131a29;
          --surface-subtle: #182133;
          --surface-hover: #1f2a40;
          --fg: #f1f5f9;
          --fg-secondary: #cbd5e1;
          --fg-muted: #94a3b8;
          --border: #25324a;
          --border-strong: #354766;
          --primary: #5c83ff;
          --primary-hover: #7496ff;
          --primary-soft: rgba(92, 131, 255, 0.18);
          --primary-border: rgba(116, 150, 255, 0.45);
          --success: #34d399;
          --success-soft: rgba(52, 211, 153, 0.15);
          --warning: #fbbf24;
          --warning-soft: rgba(251, 191, 36, 0.15);
          --danger: #f87171;
          --danger-soft: rgba(248, 113, 113, 0.15);
          --shadow-card: 0 1px 2px rgba(0, 0, 0, 0.3), 0 14px 36px -8px rgba(0, 0, 0, 0.45);
        }
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        background:
          radial-gradient(900px 420px at 50% -120px, var(--bg-glow), transparent 70%),
          var(--bg);
        color: var(--fg);
        font-family: var(--font-sans);
        font-size: 15px;
        line-height: 1.6;
        -webkit-font-smoothing: antialiased;
        padding: 28px 16px 56px;
        display: flex;
        flex-direction: column;
        align-items: center;
      }

      .container {
        width: 100%;
        max-width: 560px;
      }

      .container.narrow {
        max-width: 440px;
        margin-top: 36px;
      }

      .topbar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        margin-bottom: 20px;
      }

      .brand {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }

      .brand-icon {
        width: 38px;
        height: 38px;
        border-radius: 11px;
        background: linear-gradient(135deg, var(--primary), #6d5dfc);
        color: #fff;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        box-shadow: 0 6px 16px -4px rgba(59, 102, 245, 0.45);
      }

      .brand-title {
        font-size: 1.05rem;
        font-weight: 700;
        letter-spacing: -0.01em;
        margin: 0;
        line-height: 1.25;
      }

      .brand-sub {
        font-size: 0.78rem;
        color: var(--fg-muted);
      }

      .topbar-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }

      .user-chip {
        font-family: var(--font-mono);
        font-size: 0.78rem;
        color: var(--fg-secondary);
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 4px 10px;
      }

      .card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        padding: 24px;
        box-shadow: var(--shadow-card);
        margin-bottom: 16px;
      }

      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        margin-bottom: 16px;
      }

      h1 {
        font-size: 1.35rem;
        font-weight: 700;
        margin: 0 0 6px;
        letter-spacing: -0.015em;
        line-height: 1.3;
      }

      h2 {
        font-size: 1rem;
        font-weight: 650;
        margin: 0;
        letter-spacing: -0.01em;
        line-height: 1.35;
      }

      .desc {
        font-size: 0.84rem;
        color: var(--fg-muted);
        margin: 4px 0 0;
      }

      .mono {
        font-family: var(--font-mono);
        font-size: 0.8rem;
      }

      .banner {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 12px 14px;
        border-radius: var(--radius-md);
        font-size: 0.86rem;
        margin-bottom: 16px;
        border: 1px solid transparent;
      }

      .banner-success {
        background: var(--success-soft);
        color: var(--success);
        border-color: rgba(16, 185, 129, 0.28);
      }

      .banner-warning {
        background: var(--warning-soft);
        color: var(--warning);
        border-color: rgba(245, 158, 11, 0.3);
      }

      .field {
        margin-bottom: 16px;
      }

      .field-label {
        display: block;
        font-size: 0.84rem;
        font-weight: 600;
        color: var(--fg-secondary);
        margin-bottom: 6px;
      }

      input[type="text"],
      input[type="password"],
      input[type="number"],
      select {
        width: 100%;
        padding: 10px 13px;
        font-family: inherit;
        font-size: 0.92rem;
        color: var(--fg);
        background: var(--surface-subtle);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        outline: none;
        transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
      }

      input:focus,
      select:focus {
        border-color: var(--primary);
        background: var(--surface);
        box-shadow: 0 0 0 3px var(--primary-soft);
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 9px 16px;
        font-family: inherit;
        font-size: 0.87rem;
        font-weight: 600;
        line-height: 1.25;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-strong);
        background: var(--surface);
        color: var(--fg);
        text-decoration: none;
        cursor: pointer;
        transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.08s ease;
        white-space: nowrap;
      }

      .btn:hover {
        background: var(--surface-hover);
      }

      .btn:active {
        transform: translateY(0.5px);
      }

      .btn:focus-visible {
        outline: 2px solid var(--primary);
        outline-offset: 2px;
      }

      .btn-primary {
        background: var(--primary);
        border-color: var(--primary);
        color: #ffffff;
      }

      .btn-primary:hover {
        background: var(--primary-hover);
        border-color: var(--primary-hover);
      }

      .btn-secondary {
        background: var(--surface-subtle);
        border-color: var(--border);
        color: var(--fg);
      }

      .btn-secondary:hover {
        background: var(--surface-hover);
        border-color: var(--border-strong);
      }

      .btn-ghost {
        background: transparent;
        border-color: transparent;
        color: var(--fg-muted);
      }

      .btn-ghost:hover {
        background: var(--surface-hover);
        color: var(--fg);
      }

      .btn-danger-ghost {
        background: transparent;
        border-color: transparent;
        color: var(--danger);
        padding: 6px 10px;
        font-size: 0.82rem;
      }

      .btn-danger-ghost:hover {
        background: var(--danger-soft);
      }

      .btn-sm {
        padding: 6px 12px;
        font-size: 0.8rem;
        border-radius: var(--radius-sm);
      }

      .btn-full {
        width: 100%;
      }

      .service-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .service-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding: 14px 16px;
        border-radius: var(--radius-md);
        background: var(--surface-subtle);
        border: 1px solid var(--border);
      }

      .service-info {
        min-width: 0;
        flex: 1;
      }

      .service-title-line {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .service-name {
        font-size: 0.93rem;
        font-weight: 600;
      }

      .service-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }

      .badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.74rem;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
      }

      .badge::before {
        content: "";
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
      }

      .badge-on {
        background: var(--success-soft);
        color: var(--success);
      }

      .badge-off {
        background: var(--surface-hover);
        color: var(--fg-muted);
      }

      .badge-warn {
        background: var(--warning-soft);
        color: var(--warning);
      }

      .count-pill {
        font-family: var(--font-mono);
        font-size: 0.76rem;
        font-weight: 600;
        color: var(--primary);
        background: var(--primary-soft);
        border: 1px solid var(--primary-border);
        border-radius: 999px;
        padding: 2px 10px;
        flex-shrink: 0;
      }

      .action-row {
        display: flex;
        gap: 10px;
        margin-top: 14px;
      }

      .action-row > * {
        flex: 1;
      }

      .empty-box {
        padding: 16px;
        border-radius: var(--radius-md);
        background: var(--surface-subtle);
        border: 1px dashed var(--border-strong);
        text-align: center;
      }

      /* Custom reminders UI */
      .reminder-active-box {
        padding: 12px 14px;
        border-radius: var(--radius-md);
        background: var(--surface-subtle);
        border: 1px solid var(--border);
        margin-bottom: 16px;
      }

      .reminder-sub-label {
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--fg-muted);
        margin-bottom: 8px;
      }

      .reminder-active-list {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-height: 28px;
        align-items: center;
      }

      .reminder-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px 4px 11px;
        font-size: 0.82rem;
        font-weight: 500;
        color: var(--primary);
        background: var(--primary-soft);
        border: 1px solid var(--primary-border);
        border-radius: 999px;
      }

      .reminder-pill-remove {
        border: none;
        background: transparent;
        color: var(--primary);
        cursor: pointer;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.9rem;
        line-height: 1;
        padding: 0;
      }

      .reminder-pill-remove:hover {
        background: var(--primary);
        color: #ffffff;
      }

      .reminder-empty {
        font-size: 0.82rem;
        color: var(--fg-muted);
      }

      .preset-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 16px;
      }

      .preset-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--surface-subtle);
        color: var(--fg-secondary);
        font-size: 0.83rem;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
        transition: all 0.15s ease;
      }

      .preset-chip:hover {
        border-color: var(--border-strong);
        background: var(--surface-hover);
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
        background: var(--primary-soft);
        border-color: var(--primary);
        color: var(--primary);
        font-weight: 600;
      }

      .custom-builder {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
      }

      .custom-prefix {
        font-size: 0.84rem;
        color: var(--fg-secondary);
        white-space: nowrap;
      }

      .custom-builder input[type="number"] {
        width: 108px;
        flex: 0 0 auto;
        padding: 8px 10px;
      }

      .custom-builder select {
        width: 92px;
        flex: 0 0 auto;
        padding: 8px 10px;
      }

      .field-hint {
        font-size: 0.8rem;
        min-height: 1.25em;
        color: var(--fg-muted);
        margin-bottom: 8px;
      }

      .field-hint.is-error {
        color: var(--danger);
      }

      .field-hint.is-ok {
        color: var(--success);
      }

      .tip-text {
        font-size: 0.78rem;
        color: var(--fg-muted);
        margin: 10px 0 0;
        line-height: 1.5;
      }

      .reminder-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 16px;
        padding-top: 14px;
        border-top: 1px solid var(--border);
      }

      .sync-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 14px;
      }

      .project-list {
        max-height: 320px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin: 16px 0 20px;
        padding-right: 2px;
      }

      .project-option {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        border-radius: var(--radius-md);
        border: 1px solid var(--border);
        background: var(--surface-subtle);
        cursor: pointer;
        transition: border-color 0.15s ease, background 0.15s ease;
      }

      .project-option:hover {
        background: var(--surface-hover);
        border-color: var(--border-strong);
      }

      .project-option:has(input:checked) {
        background: var(--primary-soft);
        border-color: var(--primary);
      }

      .project-option input[type="radio"] {
        accent-color: var(--primary);
        width: 16px;
        height: 16px;
        margin: 0;
        flex-shrink: 0;
      }

      .project-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex-shrink: 0;
      }

      .qr-frame {
        display: inline-flex;
        padding: 14px;
        border-radius: var(--radius-lg);
        background: #ffffff;
        border: 1px solid var(--border);
        box-shadow: 0 6px 20px -6px rgba(15, 23, 42, 0.12);
        margin: 18px 0 12px;
      }

      .qr-status {
        font-size: 0.88rem;
        color: var(--fg-secondary);
        padding: 8px 14px;
        border-radius: 999px;
        background: var(--surface-subtle);
        border: 1px solid var(--border);
        display: inline-block;
        margin-top: 6px;
      }

      .error-icon {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--danger-soft);
        color: var(--danger);
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 14px;
        font-size: 1.25rem;
        font-weight: 700;
      }

      .footer-note {
        text-align: center;
        font-size: 0.78rem;
        color: var(--fg-muted);
        margin-top: 12px;
      }

      form {
        margin: 0;
      }

      @media (max-width: 520px) {
        body {
          padding: 18px 12px 40px;
        }
        .card {
          padding: 18px;
        }
        .service-row {
          flex-direction: column;
          align-items: stretch;
        }
        .service-actions {
          justify-content: flex-end;
        }
        .custom-builder {
          flex-wrap: wrap;
        }
        .custom-builder input[type="number"] {
          flex: 1 1 110px;
        }
        .custom-builder select {
          flex: 1 1 90px;
        }
        .action-row {
          flex-direction: column;
        }
      }
    `}</style>
		</head>
		<body>{children}</body>
	</html>
);
