/** @jsxImportSource hono/jsx */
import type { UserRow } from "../services/sync";
import type { TickTickProject } from "../types/ticktick";
import {
	formatReminderLabel,
	MAX_REMINDERS,
	parseUserReminders,
	REMINDER_PRESETS,
} from "../utils/reminders";
import { Layout } from "./layout";

const BrandMark = () => (
	<span className="brand-mark" aria-hidden="true">
		<svg
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<title>UCloud 作业同步</title>
			<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
			<path d="M3 3v5h5" />
			<path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
			<path d="M16 16h5v5" />
		</svg>
	</span>
);

export const LoginPage = () => (
	<Layout title="登录">
		<main className="shell narrow">
			<div className="brand" style={{ marginBottom: "20px" }}>
				<BrandMark />
				<div>
					<div className="brand-name">UCloud 作业同步</div>
					<div className="brand-meta">北邮云邮教学空间 · 课堂派 · 滴答清单</div>
				</div>
			</div>

			<div className="panel panel-pad-lg">
				<h1>登录控制台</h1>
				<p className="desc" style={{ marginBottom: "22px" }}>
					使用北邮统一身份认证登录，自动同步未完成课程作业至滴答清单。
				</p>

				<form action="/login" method="post">
					<div className="field">
						<label className="field-label" htmlFor="userId">
							学号
						</label>
						<input
							id="userId"
							className="input"
							type="text"
							name="userId"
							placeholder="请输入北邮学号"
							autocomplete="username"
							required
						/>
					</div>
					<div className="field" style={{ marginBottom: "20px" }}>
						<label className="field-label" htmlFor="ucloudPassword">
							密码
						</label>
						<input
							id="ucloudPassword"
							className="input"
							type="password"
							name="ucloudPassword"
							placeholder="请输入统一身份认证密码"
							autocomplete="current-password"
							required
						/>
					</div>
					<button type="submit" className="btn btn-primary btn-full">
						登录控制台
					</button>
				</form>
			</div>

			<p className="footnote">
				密码采用 AES-256-GCM 加密存储，仅用于定时同步你的未完成作业。
			</p>
		</main>
	</Layout>
);

export const DashboardPage = ({
	user,
	notice,
	origin = "",
}: {
	user: UserRow;
	notice?: string;
	origin?: string;
}) => {
	const activeReminders = parseUserReminders(user.ticktick_reminders);
	const activeSet = new Set(activeReminders);
	const presetTriggers = new Set(REMINDER_PRESETS.map((p) => p.trigger));
	const customReminders = activeReminders.filter((t) => !presetTriggers.has(t));
	const icsActive =
		(user.ics_enabled ?? 0) === 1 && Boolean(user.ics_token?.trim());
	const icsUrl = icsActive ? `${origin}/cal/${user.ics_token}.ics` : "";
	const webcalUrl = icsUrl.replace(/^https?:\/\//i, "webcal://");

	const lastSyncText = user.last_sync_time
		? new Date(user.last_sync_time * 1000).toLocaleString("zh-CN", {
				timeZone: "Asia/Shanghai",
			})
		: "尚未同步";

	return (
		<Layout title="控制台">
			<main className="shell">
				<header className="topbar">
					<div className="brand">
						<BrandMark />
						<div>
							<div className="brand-name">UCloud 作业同步</div>
							<div className="brand-meta">每 3 小时自动同步至滴答清单</div>
						</div>
					</div>
					<div className="topbar-right">
						<span className="account-id" title="当前学号">
							{user.id}
						</span>
						<form action="/logout" method="post">
							<button type="submit" className="link-danger">
								退出
							</button>
						</form>
					</div>
				</header>

				{notice && (
					<div className="notice" role="status">
						<span className="notice-dot" aria-hidden="true" />
						<span>{notice}</span>
					</div>
				)}

				<section className="section">
					<div className="section-head">
						<h2 className="section-title">作业来源</h2>
					</div>
					<div className="panel">
						<div className="row">
							<div className="row-main">
								<div className="row-title-line">
									<span className="row-title">云邮教学空间 (UCloud)</span>
									<span
										className={`status${user.ucloud_enabled ? " is-on" : ""}`}
									>
										{user.ucloud_enabled ? "运行中" : "已暂停"}
									</span>
								</div>
								<div className="row-sub mono">学号 {user.id}</div>
							</div>
							<div className="row-actions">
								<form action="/settings/toggle/ucloud" method="post">
									<button type="submit" className="btn btn-sm">
										{user.ucloud_enabled ? "暂停" : "开启"}
									</button>
								</form>
							</div>
						</div>

						<div className="row">
							<div className="row-main">
								<div className="row-title-line">
									<span className="row-title">课堂派</span>
									{user.ketangpai_token ? (
										<span
											className={`status${user.ketangpai_enabled ? " is-on" : ""}`}
										>
											{user.ketangpai_enabled ? "运行中" : "已暂停"}
										</span>
									) : (
										<span className="status">未绑定</span>
									)}
								</div>
								<div className="row-sub">
									{user.ketangpai_token
										? "已通过微信扫码授权，同步未完成作业"
										: "微信扫码后可将课堂派作业一并同步"}
								</div>
							</div>
							<div className="row-actions">
								{user.ketangpai_token && (
									<form action="/settings/toggle/ketangpai" method="post">
										<button type="submit" className="btn btn-sm">
											{user.ketangpai_enabled ? "暂停" : "开启"}
										</button>
									</form>
								)}
								<a
									href="/dashboard/bind-ketangpai"
									className={`btn btn-sm${user.ketangpai_token ? "" : " btn-primary"}`}
								>
									{user.ketangpai_token ? "重新绑定" : "扫码绑定"}
								</a>
							</div>
						</div>
					</div>
				</section>

				<section className="section">
					<div className="section-head">
						<h2 className="section-title">同步目标 · 滴答清单</h2>
					</div>
					<div className="panel">
						{user.ticktick_access_token ? (
							<>
								<div className="row">
									<div className="row-main">
										<div className="row-title-line">
											<span className="row-title">Dida365 / 滴答清单</span>
											<span
												className={`status${
													!user.ticktick_project_id
														? " is-warn"
														: user.ticktick_enabled
															? " is-on"
															: ""
												}`}
											>
												{!user.ticktick_project_id
													? "待选清单"
													: user.ticktick_enabled
														? "运行中"
														: "已暂停"}
											</span>
										</div>
										{user.ticktick_project_id ? (
											<div className="row-sub mono">
												目标清单 {user.ticktick_project_id}
											</div>
										) : (
											<div className="row-sub is-warn">
												尚未选择目标清单，请先选择一个清单以启用同步
											</div>
										)}
									</div>
									<div className="row-actions">
										<form action="/settings/toggle/ticktick" method="post">
											<button type="submit" className="btn btn-sm">
												{user.ticktick_enabled ? "暂停" : "开启"}
											</button>
										</form>
									</div>
								</div>
								<div className="row-footer">
									<div className="row-footer-links">
										<a
											href="/dashboard/reselect-project"
											className={`btn btn-sm${user.ticktick_project_id ? "" : " btn-primary"}`}
										>
											{user.ticktick_project_id
												? "更换目标清单"
												: "选择目标清单"}
										</a>
										<a href="/oauth/ticktick/login" className="btn btn-sm">
											重新授权
										</a>
									</div>
								</div>
							</>
						) : (
							<div className="empty-panel">
								<div>
									<div className="row-title">尚未连接滴答清单</div>
									<div className="row-sub">
										授权后选择目标清单，作业任务将自动同步写入
									</div>
								</div>
								<a
									href="/oauth/ticktick/login"
									className="btn btn-primary btn-sm"
								>
									授权连接
								</a>
							</div>
						)}
					</div>
				</section>

				<section className="section">
					<div className="section-head">
						<h2 className="section-title">日历订阅 · ICS</h2>
					</div>
					<div className="panel">
						<div className="row">
							<div className="row-main">
								<div className="row-title-line">
									<span className="row-title">日历订阅 (ICS)</span>
									<span className={`status${icsActive ? " is-on" : ""}`}>
										{icsActive ? "运行中" : "未开启"}
									</span>
								</div>
								<div className="row-sub">
									支持 Apple 日历、Google Calendar、Outlook
									等，无需绑定滴答清单也可使用
								</div>
							</div>
							<div className="row-actions">
								<form action="/settings/ics/toggle" method="post">
									<button
										type="submit"
										className={`btn btn-sm${icsActive ? "" : " btn-primary"}`}
									>
										{icsActive ? "暂停" : "开启订阅"}
									</button>
								</form>
							</div>
						</div>
						{icsActive && (
							<>
								<div className="reminder-block">
									<div className="block-label">
										私有订阅链接（请勿泄露给他人）
									</div>
									<div className="ics-url-row">
										<input
											id="ics-feed-url"
											className="input mono"
											type="text"
											value={icsUrl}
											readOnly
											aria-label="ICS 订阅链接"
										/>
										<button
											type="button"
											id="copy-ics-btn"
											className="btn btn-sm"
											data-copy-target="ics-feed-url"
										>
											复制链接
										</button>
									</div>
									<div
										id="ics-copy-feedback"
										className="field-hint"
										role="status"
										aria-live="polite"
									/>
									<p className="tip-text">
										默认输出日历事件（VEVENT），支持同步下方配置的自定义提醒；如需待办格式（VTODO，适用于
										Thunderbird / Tasks.org）可在链接末尾加 ?type=vtodo。Apple
										日历刷新较快，Google Calendar 通常每 12–24 小时刷新一次。
									</p>
								</div>
								<div className="row-footer">
									{webcalUrl.startsWith("webcal://") ? (
										<a href={webcalUrl} className="btn btn-sm">
											在日历中订阅
										</a>
									) : (
										<span />
									)}
									<form action="/settings/ics/regenerate" method="post">
										<button type="submit" className="btn btn-ghost btn-sm">
											重置链接
										</button>
									</form>
								</div>
							</>
						)}
					</div>
				</section>

				<section className="section">
					<div className="section-head">
						<h2 className="section-title">任务提醒</h2>
						<span id="reminder-count" className="section-meta">
							已选 {activeReminders.length} / {MAX_REMINDERS}
						</span>
					</div>

					<form
						id="reminder-form"
						action="/settings/reminders"
						method="post"
						data-max-reminders={String(MAX_REMINDERS)}
						className="panel"
					>
						<div className="reminder-block">
							<div className="block-label">当前已配置（按触发顺序）</div>
							<div id="reminder-active-list" className="reminder-active-list">
								{activeReminders.length === 0 ? (
									<span className="reminder-empty">
										未开启提醒（仅保留作业截止时间）
									</span>
								) : (
									activeReminders.map((trigger) => (
										<span key={trigger} className="reminder-pill">
											<span>{formatReminderLabel(trigger)}</span>
											<button
												type="button"
												className="reminder-pill-remove"
												data-remove-trigger={trigger}
												aria-label={`移除${formatReminderLabel(trigger)}`}
											>
												×
											</button>
										</span>
									))
								)}
							</div>
						</div>

						<div className="reminder-block">
							<div className="block-label">快捷预设</div>
							<div className="preset-grid">
								{REMINDER_PRESETS.map((preset) => {
									const checked = activeSet.has(preset.trigger);
									return (
										<label
											key={preset.trigger}
											className={`preset-chip${checked ? " is-selected" : ""}`}
										>
											<input
												type="checkbox"
												name="reminders"
												value={preset.trigger}
												checked={checked}
												data-preset-trigger={preset.trigger}
											/>
											<span>{preset.shortLabel}</span>
										</label>
									);
								})}
							</div>

							<div id="custom-reminder-inputs">
								{customReminders.map((trigger) => (
									<input
										key={trigger}
										type="hidden"
										name="reminders"
										value={trigger}
										data-custom-trigger={trigger}
									/>
								))}
							</div>
						</div>

						<div className="reminder-block">
							<div className="block-label">自定义提前时间</div>
							<div className="custom-builder">
								<span className="custom-prefix">截止前</span>
								<input
									id="custom-reminder-value"
									className="input"
									type="number"
									name="customValue"
									min="1"
									max="525600"
									step="1"
									placeholder="例如 45"
									aria-label="自定义提前时间数值"
								/>
								<span className="select-wrap">
									<select
										id="custom-reminder-unit"
										className="select"
										name="customUnit"
										aria-label="自定义提前时间单位"
									>
										<option value="minutes">分钟</option>
										<option value="hours" selected>
											小时
										</option>
										<option value="days">天</option>
									</select>
								</span>
								<button
									type="button"
									id="add-custom-reminder-btn"
									className="btn btn-sm"
								>
									添加
								</button>
							</div>
							<div
								id="reminder-feedback"
								className="field-hint"
								role="status"
								aria-live="polite"
							/>
							<p className="tip-text">
								仅对带有截止时间的作业生效。提醒会同时写入滴答清单任务与 ICS
								日历（VALARM）；滴答清单免费版单任务通常支持最多 2
								条提醒，高级会员支持最多 {MAX_REMINDERS} 条。
							</p>
						</div>

						<div className="row-footer">
							<button
								type="button"
								id="clear-reminders-btn"
								className="btn btn-ghost btn-sm"
							>
								清空全部
							</button>
							<button type="submit" className="btn btn-primary btn-sm">
								保存提醒设置
							</button>
						</div>
					</form>
				</section>

				<section className="section">
					<div className="section-head">
						<h2 className="section-title">同步</h2>
					</div>
					<div className="panel">
						<div className="row">
							<div className="row-main">
								<div className="row-title">上次同步时间</div>
								<div className="row-sub mono">{lastSyncText}</div>
							</div>
							<div className="row-actions">
								<form action="/sync" method="post">
									<button type="submit" className="btn btn-primary btn-sm">
										立即手动同步
									</button>
								</form>
							</div>
						</div>
						<div className="row-footer">
							<span className="tip-text" style={{ margin: 0 }}>
								若在滴答清单中清空了任务并希望重新同步，可重置同步记录。
							</span>
							<form action="/sync/reset" method="post">
								<button type="submit" className="btn btn-ghost btn-sm">
									重置同步记录
								</button>
							</form>
						</div>
					</div>
				</section>
			</main>

			<script
				dangerouslySetInnerHTML={{
					__html: `
(() => {
	const btn = document.getElementById("copy-ics-btn");
	const feedback = document.getElementById("ics-copy-feedback");
	if (!btn || !feedback) return;
	const target = document.getElementById(btn.dataset.copyTarget || "");
	if (!target) return;

	const setFeedback = (message, ok) => {
		feedback.textContent = message;
		feedback.className = "field-hint" + (ok ? " is-ok" : " is-error");
	};

	btn.addEventListener("click", async () => {
		const text = target.value || "";
		if (!text) return;
		try {
			if (navigator.clipboard && window.isSecureContext) {
				await navigator.clipboard.writeText(text);
			} else {
				target.focus();
				target.select();
				if (!document.execCommand("copy")) {
					throw new Error("copy failed");
				}
			}
			setFeedback("链接已复制到剪贴板", true);
		} catch (e) {
			setFeedback("复制失败，请手动选择链接后复制", false);
		}
	});
})();

(() => {
	const form = document.getElementById("reminder-form");
	if (!form) return;

	const maxReminders = Number(form.dataset.maxReminders || "5");
	const MAX_MINUTES = 365 * 24 * 60;
	const activeList = document.getElementById("reminder-active-list");
	const countBadge = document.getElementById("reminder-count");
	const customContainer = document.getElementById("custom-reminder-inputs");
	const customValueInput = document.getElementById("custom-reminder-value");
	const customUnitSelect = document.getElementById("custom-reminder-unit");
	const addBtn = document.getElementById("add-custom-reminder-btn");
	const clearBtn = document.getElementById("clear-reminders-btn");
	const feedbackEl = document.getElementById("reminder-feedback");
	const presetCheckboxes = Array.from(form.querySelectorAll('input[data-preset-trigger]'));

	const parseTriggerMinutes = (trigger) => {
		if (!trigger) return null;
		const t = trigger.trim();
		if (/^TRIGGER:[+-]?P(?:0+D)?(?:T(?=0+[HMS])(?:0+H)?(?:0+M)?(?:0+S)?)?$/i.test(t) && /\\d/.test(t)) return 0;
		const m = t.match(/^TRIGGER:-P(?:(\\d+)D)?(?:T(?=\\d+[HMS])(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?)?$/i);
		if (!m) return null;
		const d = m[1] ? Number.parseInt(m[1], 10) : 0;
		const h = m[2] ? Number.parseInt(m[2], 10) : 0;
		const min = m[3] ? Number.parseInt(m[3], 10) : 0;
		const s = m[4] ? Number.parseInt(m[4], 10) : 0;
		return d * 1440 + h * 60 + min + Math.floor(s / 60);
	};

	const minutesToTrigger = (totalMinutes) => {
		if (totalMinutes === 0) return "TRIGGER:PT0S";
		const days = Math.floor(totalMinutes / 1440);
		const rem = totalMinutes % 1440;
		const hours = Math.floor(rem / 60);
		const mins = rem % 60;
		let out = "TRIGGER:-P";
		if (days > 0) out += days + "D";
		if (hours > 0 || mins > 0) {
			out += "T";
			if (hours > 0) out += hours + "H";
			if (mins > 0) out += mins + "M";
		}
		return out;
	};

	const formatLabel = (trigger) => {
		const offset = parseTriggerMinutes(trigger);
		if (offset === null) return trigger;
		if (offset === 0) return "截止时准时提醒";
		const days = Math.floor(offset / 1440);
		const rem = offset % 1440;
		const hours = Math.floor(rem / 60);
		const mins = rem % 60;
		const parts = [];
		if (days > 0) parts.push(days + " 天");
		if (hours > 0) parts.push(hours + " 小时");
		if (mins > 0) parts.push(mins + " 分钟");
		return "截止前 " + parts.join(" ");
	};

	const setFeedback = (msg, kind) => {
		if (!feedbackEl) return;
		feedbackEl.textContent = msg || "";
		feedbackEl.className = "field-hint" + (kind === "error" ? " is-error" : kind === "ok" ? " is-ok" : "");
	};

	const getCustomInputs = () => Array.from(customContainer.querySelectorAll('input[data-custom-trigger]'));

	const getActiveTriggers = () => {
		const set = new Set();
		for (const cb of presetCheckboxes) {
			if (cb.checked) set.add(cb.value);
		}
		for (const input of getCustomInputs()) {
			set.add(input.value);
		}
		return Array.from(set).sort((a, b) => (parseTriggerMinutes(b) ?? 0) - (parseTriggerMinutes(a) ?? 0));
	};

	const render = () => {
		for (const cb of presetCheckboxes) {
			const label = cb.closest(".preset-chip");
			if (label) label.classList.toggle("is-selected", cb.checked);
		}
		const active = getActiveTriggers();
		if (countBadge) {
			countBadge.textContent = "已选 " + active.length + " / " + maxReminders;
		}
		activeList.textContent = "";
		if (active.length === 0) {
			const empty = document.createElement("span");
			empty.className = "reminder-empty";
			empty.textContent = "未开启提醒（仅保留作业截止时间）";
			activeList.appendChild(empty);
			return;
		}
		for (const trigger of active) {
			const pill = document.createElement("span");
			pill.className = "reminder-pill";
			const text = document.createElement("span");
			text.textContent = formatLabel(trigger);
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "reminder-pill-remove";
			btn.dataset.removeTrigger = trigger;
			btn.setAttribute("aria-label", "移除" + formatLabel(trigger));
			btn.textContent = "×";
			pill.appendChild(text);
			pill.appendChild(btn);
			activeList.appendChild(pill);
		}
	};

	const removeTrigger = (trigger) => {
		for (const cb of presetCheckboxes) {
			if (cb.value === trigger) cb.checked = false;
		}
		for (const input of getCustomInputs()) {
			if (input.value === trigger) input.remove();
		}
		setFeedback("", "");
		render();
	};

	const addCustom = () => {
		const raw = (customValueInput.value || "").trim();
		if (!/^\\d+$/.test(raw)) {
			setFeedback("请输入有效的正整数时间。", "error");
			return;
		}
		const num = Number.parseInt(raw, 10);
		const unit = customUnitSelect.value;
		const mult = unit === "days" ? 1440 : unit === "hours" ? 60 : 1;
		const totalMinutes = num * mult;
		if (totalMinutes < 0 || totalMinutes > MAX_MINUTES) {
			setFeedback("提前时间不能超过 365 天。", "error");
			return;
		}
		const trigger = minutesToTrigger(totalMinutes);
		const current = getActiveTriggers();
		if (current.includes(trigger)) {
			setFeedback("该提醒已存在：" + formatLabel(trigger), "error");
			customValueInput.value = "";
			return;
		}
		if (current.length >= maxReminders) {
			setFeedback("最多只能设置 " + maxReminders + " 条提醒，请先取消其他提醒。", "error");
			return;
		}
		const matchingPreset = presetCheckboxes.find((cb) => cb.value === trigger);
		if (matchingPreset) {
			matchingPreset.checked = true;
		} else {
			const hidden = document.createElement("input");
			hidden.type = "hidden";
			hidden.name = "reminders";
			hidden.value = trigger;
			hidden.dataset.customTrigger = trigger;
			customContainer.appendChild(hidden);
		}
		customValueInput.value = "";
		setFeedback("已添加：" + formatLabel(trigger) + "（点击「保存提醒设置」后生效）", "ok");
		render();
	};

	for (const cb of presetCheckboxes) {
		cb.addEventListener("change", () => {
			if (cb.checked && getActiveTriggers().length > maxReminders) {
				cb.checked = false;
				setFeedback("最多只能设置 " + maxReminders + " 条提醒，请先取消其他提醒。", "error");
			} else {
				setFeedback("", "");
			}
			render();
		});
	}

	activeList.addEventListener("click", (e) => {
		const target = e.target;
		if (target instanceof HTMLElement && target.dataset.removeTrigger) {
			removeTrigger(target.dataset.removeTrigger);
		}
	});

	addBtn?.addEventListener("click", addCustom);
	customValueInput?.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			addCustom();
		}
	});

	clearBtn?.addEventListener("click", () => {
		for (const cb of presetCheckboxes) cb.checked = false;
		for (const input of getCustomInputs()) input.remove();
		setFeedback("已清空全部提醒（点击「保存提醒设置」后生效）", "");
		render();
	});

	render();
})();
`,
				}}
			/>
		</Layout>
	);
};

export const KetangpaiBindPage = ({
	qrUrl,
	codeKey,
}: {
	qrUrl: string;
	codeKey: string;
}) => (
	<Layout title="绑定课堂派">
		<main className="shell narrow">
			<div className="panel panel-pad-lg" style={{ textAlign: "center" }}>
				<h1>绑定课堂派</h1>
				<p className="desc">
					使用微信扫描下方二维码，授权同步课堂派未完成作业。
				</p>
				<div className="qr-wrap">
					<div className="qr-frame">
						<img
							src={qrUrl}
							alt="课堂派微信登录二维码"
							style={{ width: "196px", height: "196px", display: "block" }}
						/>
					</div>
					<div id="status" data-code-key={codeKey} className="qr-status">
						等待微信扫码…
					</div>
				</div>
				<script
					dangerouslySetInnerHTML={{
						__html: `
                const statusDiv = document.getElementById('status');
                const codeKey = statusDiv?.dataset.codeKey || "";
                let attempts = 0;
                const interval = setInterval(async () => {
                    attempts++;
                    if (attempts > 60) {
                        clearInterval(interval);
                        statusDiv.innerText = "二维码已超时，请刷新页面重试。";
                        return;
                    }
                    try {
                        const res = await fetch("/api/ketangpai/check-status?code_key=" + encodeURIComponent(codeKey));
                        const data = await res.json();
                        if (data.status === "success") {
                            clearInterval(interval);
                            statusDiv.innerText = "绑定成功，正在跳转控制台...";
                            window.location.href = "/dashboard";
                        } else if (data.status === "error") {
                            clearInterval(interval);
                            statusDiv.innerText = "绑定失败：" + data.message;
                        } else if (data.status === "pending") {
                            statusDiv.innerText = "等待微信扫码...（第 " + attempts + " 次检测）";
                        }
                    } catch (e) {
                        console.error("Polling error:", e);
                    }
                }, 2000);
            `,
					}}
				/>
				<a href="/dashboard" className="btn btn-full">
					返回控制台
				</a>
			</div>
		</main>
	</Layout>
);

export const ProjectSelectPage = ({
	projects,
}: {
	projects: TickTickProject[];
}) => (
	<Layout title="选择目标清单">
		<main className="shell narrow">
			<div className="panel panel-pad-lg">
				<h1>选择目标清单</h1>
				<p className="desc">
					选择一个滴答清单项目，同步的课程作业将自动写入该清单。
				</p>
				<form action="/oauth/ticktick/select-project" method="post">
					<div className="project-list">
						{projects.map((p) => (
							<label key={p.id} className="project-option">
								<input type="radio" name="projectId" value={p.id} required />
								<span
									className="project-dot"
									style={{ background: p.color || "#71717a" }}
								/>
								<span className="project-name">{p.name}</span>
							</label>
						))}
					</div>
					<div className="action-pair">
						<a href="/dashboard" className="btn">
							取消
						</a>
						<button type="submit" className="btn btn-primary">
							确认并保存
						</button>
					</div>
				</form>
			</div>
		</main>
	</Layout>
);

export const ErrorPage = ({
	message,
	title = "操作失败",
	backHref = "/",
	backLabel = "返回重试",
}: {
	message: string;
	title?: string;
	backHref?: string;
	backLabel?: string;
}) => (
	<Layout title={title}>
		<main className="shell narrow">
			<div className="panel panel-pad-lg">
				<span className="error-code">ERROR</span>
				<h1>{title}</h1>
				<p className="desc" style={{ marginBottom: "22px" }}>
					{message}
				</p>
				<a href={backHref} className="btn btn-primary btn-full">
					{backLabel}
				</a>
			</div>
		</main>
	</Layout>
);
