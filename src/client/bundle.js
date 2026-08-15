/**
 * Browser half of @deepseek-ai/dsh-wx-msg-tool.
 *
 * Loaded by the DSH client-module system: registers one settings section
 * (slot 'settings.section', id 'wx-msg') hosting the QR-code scan login,
 * account state, and channel options. Plain JavaScript by design — React
 * arrives through the module table's seed word "react". Host communication
 * rides the plugin-owned HTTP channel /wx-msg/* (the settings wire serves
 * only core namespaces); the api-token itself never reaches this bundle.
 *
 * The QR code is drawn locally on a <canvas>: Tencent's qrcode_img_content
 * is an interactive liteapp PAGE URL (not an image, and X-Frame-Options
 * blocks embedding), whose QR encodes exactly that URL — so the inlined
 * encoder (lib/qr.js, injected by scripts/copy-client.mjs) reproduces what
 * the official page renders.
 */
window.__ModuleLoader__.load({
	id: "@deepseek-ai/dsh-wx-msg-tool",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var React = require("react");
		var h = React.createElement;
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useRef = React.useRef;

		// ---- inlined QR encoder (qrMatrix) ----
		/* __QR_ENCODER__ */
		// ---- end inlined QR encoder ----

		// ------------------------------------------------------------------
		// Locale dictionaries
		// ------------------------------------------------------------------
		var DICTS = {
			zh: {
				nav: "微信消息",
				"card.status": "连接状态",
				"card.login": "扫码登录",
				"card.config": "通道设置",
				"card.hint": "使用说明",
				"state.connected": "已连接",
				"state.disconnected": "未登录",
				"state.connecting": "连接中…",
				"row.botId": "Bot ID",
				"row.userId": "用户 ID",
				"row.server": "服务器",
				"btn.login": "扫码登录",
				"btn.relogin": "重新扫码登录",
				"btn.cancel": "取消登录",
				"btn.save": "保存",
				"btn.logout": "退出登录并清除 api-token",
				"label.baseUrl": "iLink API 地址",
				"label.autoPoll": "后台自动长轮询（收到的消息暂存收件箱）",
				"label.autoReply": "收到消息自动触发 DSH 会话回复（微信→DSH→微信 闭环）",
				"label.autoReplyNote": "开启后每条微信消息会驱动一轮 DSH 会话（消耗模型调用），助手回复自动发回微信。",
				"status.waiting": "等待扫码，请用微信扫描下方二维码…",
				"status.scaned": "已扫码，请在手机上确认登录",
				"status.confirmed": "登录成功，api-token 已保存",
				"status.expired": "二维码已过期",
				"status.stopped": "已取消登录",
				"status.error": "登录失败",
				"hint.line1": "工具：wx_login（扫码/状态/退出）、wx_send（发文本）、wx_poll（收消息）、wx_status（通道状态）。",
				"hint.line2": "api-token 登录后自动保存（设置文档 secret 字段 + <DSH_HOME>/plugins/wx-msg-tool/state.json），仅存在于本机。",
				"hint.line3": "使用微信 iLink(ClawBot) 官方协议，请遵守《微信ClawBot功能使用条款》。",
				"err.noQr": "二维码尚未生成，请稍候…",
				"err.qrGen": "二维码生成失败（内容过长）",
				"err.host": "无法连接宿主通道（/wx-msg），请确认插件已挂载到当前 profile 并刷新页面。"
			},
			en: {
				nav: "WeChat Messages",
				"card.status": "Connection",
				"card.login": "Scan to sign in",
				"card.config": "Channel options",
				"card.hint": "Notes",
				"state.connected": "Connected",
				"state.disconnected": "Not signed in",
				"state.connecting": "Connecting…",
				"row.botId": "Bot ID",
				"row.userId": "User ID",
				"row.server": "Server",
				"btn.login": "Scan QR to sign in",
				"btn.relogin": "Sign in again",
				"btn.cancel": "Cancel",
				"btn.save": "Save",
				"btn.logout": "Sign out & clear api-token",
				"label.baseUrl": "iLink API base URL",
				"label.autoPoll": "Background long-poll (collect inbound messages into the inbox)",
				"label.autoReply": "Auto-run a DSH conversation for each inbound message (WeChat → DSH → WeChat loop)",
				"label.autoReplyNote": "Each WeChat message drives one DSH turn (uses model calls); the assistant's reply is sent back automatically.",
				"status.waiting": "Waiting for scan — scan the QR code below with WeChat…",
				"status.scaned": "Scanned — confirm on your phone",
				"status.confirmed": "Signed in, api-token saved",
				"status.expired": "QR code expired",
				"status.stopped": "Login cancelled",
				"status.error": "Login failed",
				"hint.line1": "Tools: wx_login (QR / status / logout), wx_send (send text), wx_poll (receive), wx_status (channel state).",
				"hint.line2": "The api-token is saved automatically after login (settings document secret field + <DSH_HOME>/plugins/wx-msg-tool/state.json) and never leaves this machine.",
				"hint.line3": "Uses the official WeChat iLink (ClawBot) protocol — comply with the WeChat ClawBot Terms of Service.",
				"err.noQr": "QR code not ready yet…",
				"err.qrGen": "QR generation failed (payload too long)",
				"err.host": "Host channel (/wx-msg) unreachable — confirm the plugin is mounted in this profile and refresh."
			}
		};

		// ------------------------------------------------------------------
		// Tiny style kit (inline styles — the bundle cannot ship CSS modules)
		// ------------------------------------------------------------------
		var C = {
			card: { border: "1px solid rgba(127,127,127,0.28)", borderRadius: 8, padding: "14px 16px", marginBottom: 12, background: "rgba(127,127,127,0.06)" },
			title: { fontSize: 13, fontWeight: 600, margin: "0 0 10px", opacity: 0.9 },
			row: { display: "flex", gap: 8, alignItems: "center", marginBottom: 6, fontSize: 12.5 },
			label: { opacity: 0.55, minWidth: 64 },
			mono: { fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", fontSize: 12, wordBreak: "break-all" },
			dot: function (on) { return { width: 8, height: 8, borderRadius: "50%", display: "inline-block", marginRight: 6, background: on ? "#22c55e" : "#9ca3af" }; },
			btn: { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 6, border: "1px solid rgba(127,127,127,0.35)", background: "rgba(127,127,127,0.12)", color: "inherit", fontSize: 12.5, cursor: "pointer", marginRight: 8 },
			btnPrimary: { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 16px", borderRadius: 6, border: "1px solid rgba(59,130,246,0.6)", background: "rgba(59,130,246,0.85)", color: "#ffffff", fontSize: 12.5, cursor: "pointer", marginRight: 8 },
			btnDanger: { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 6, border: "1px solid rgba(239,68,68,0.5)", background: "transparent", color: "inherit", fontSize: 12.5, cursor: "pointer" },
			qrBox: { width: 216, height: 216, background: "#ffffff", borderRadius: 8, padding: 4, margin: "8px 0", display: "block", border: "1px solid rgba(0,0,0,0.12)" },
			input: { width: "100%", maxWidth: 420, padding: "6px 10px", borderRadius: 6, border: "1px solid rgba(127,127,127,0.35)", background: "rgba(0,0,0,0.15)", color: "inherit", fontSize: 12.5, fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", margin: "4px 0 8px" },
			status: { fontSize: 12.5, margin: "6px 0" },
			ok: { color: "#22c55e" },
			err: { color: "#ef4444" },
			hint: { fontSize: 12, opacity: 0.6, marginBottom: 6, lineHeight: 1.5 },
			muted: { opacity: 0.55 },
			flex: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
			checkLabel: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, margin: "8px 0" }
		};

		// el(tag, styleObject, props, ...children) — keeps style wiring consistent
		function el(tag, styleObj, props, children) {
			var merged = Object.assign({}, props || {}, { style: styleObj });
			var rest = Array.prototype.slice.call(arguments, 4);
			if (children !== undefined) rest.unshift(children);
			return h.apply(null, [tag, merged].concat(rest));
		}

		function drawQr(canvas, text) {
			var m = qrMatrix(text);
			var quiet = 4;
			var total = m.size + quiet * 2;
			var scale = Math.max(2, Math.floor(200 / total));
			var px = total * scale;
			canvas.width = px;
			canvas.height = px;
			var g = canvas.getContext("2d");
			g.fillStyle = "#ffffff";
			g.fillRect(0, 0, px, px);
			g.fillStyle = "#000000";
			for (var r = 0; r < m.size; r++) {
				for (var c = 0; c < m.size; c++) {
					if (!m.cells[r * m.size + c]) continue;
					g.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
				}
			}
		}

		function loginStatusText(t, login) {
			switch (login && login.status) {
				case "waiting": return login.message || t("status.waiting");
				case "scaned": return login.message || t("status.scaned");
				case "confirmed": return t("status.confirmed");
				case "expired": return t("status.expired");
				case "stopped": return t("status.stopped");
				case "error": return (t("status.error") + ": " + (login.message || "")).trim();
				default: return login && login.message ? login.message : "";
			}
		}

		function postJson(path, payload) {
			return fetch(path, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload || {})
			}).then(function (r) {
				if (!r.ok) throw new Error("HTTP " + r.status);
				return r.json();
			});
		}
// ------------------------------------------------------------------
		// Section component (state via /wx-msg/* host channel, 2s polling)
		// ------------------------------------------------------------------
		function WxSection(props) {
			var t = props.t;
			var stateBox = useState(null);
			var state = stateBox[0];
			var setState = stateBox[1];
			var hostError = useState(false);
			var hostErrorOn = hostError[0];
			var setHostError = hostError[1];
			var busy = useState(false);
			var busyOn = busy[0];
			var setBusy = busy[1];
			var draft = useState(null);
			var draftValue = draft[0];
			var setDraft = draft[1];
			var qrError = useState(false);
			var qrErrorOn = qrError[0];
			var setQrError = qrError[1];
			var canvasRef = useRef(null);

			useEffect(function () {
				var alive = true;
				var timer = null;
				function tick() {
					fetch("/wx-msg/state")
						.then(function (r) {
							if (!r.ok) throw new Error("HTTP " + r.status);
							return r.json();
						})
						.then(function (data) {
							if (!alive) return;
							setHostError(false);
							if (data && data.ok && data.state) setState(data.state);
						})
						.catch(function () {
							if (alive) setHostError(true);
						});
					timer = setTimeout(tick, 2000);
				}
				tick();
				return function () {
					alive = false;
					if (timer) clearTimeout(timer);
				};
			}, []);

			var login = (state && state.login) || {};
			var loggedIn = state ? state.loggedIn === true : false;
			var showingQr = login.status === "waiting" || login.status === "scaned";
			var qrText = typeof login.qrImage === "string" ? login.qrImage : "";
			var baseUrlValue = draftValue !== null ? draftValue : (state ? state.baseUrl : "");
			var autoPoll = state ? state.autoPoll === true : false;
			var autoReply = state ? state.autoReply === true : false;

			// draw the QR onto the canvas whenever the payload arrives
			useEffect(function () {
				var canvas = canvasRef.current;
				if (!canvas || !showingQr || !qrText) {
					setQrError(false);
					return;
				}
				try {
					drawQr(canvas, qrText);
					setQrError(false);
				} catch (e) {
					setQrError(true);
				}
			}, [qrText, showingQr]);

			function doAction(path, payload) {
				setBusy(true);
				return postJson(path, payload)
					.then(function (data) {
						if (data && data.state) setState(data.state);
						setHostError(false);
					})
					.catch(function () {
						setHostError(true);
					})
					.finally(function () {
						setBusy(false);
					});
			}

			// ---- card: connection state
			var stateRow = el("div", C.card, null, null,
				el("div", C.title, null, t("card.status")),
				el("div", C.row, null, null,
					h("span", { style: C.dot(loggedIn) }),
					h("span", null, hostErrorOn ? t("err.host") : (state === null ? t("state.connecting") : (loggedIn ? t("state.connected") : t("state.disconnected"))))),
				loggedIn ? h("div", null,
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.botId")), h("span", { style: C.mono }, state.botId)),
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.userId")), h("span", { style: C.mono }, state.userId)),
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.server")), h("span", { style: C.mono }, state.baseUrl || ""))) : null);

			// ---- card: QR login
			var loginStatusEl = null;
			if (showingQr) {
				loginStatusEl = h("div", null,
					el("div", C.status, null, loginStatusText(t, login)),
					qrErrorOn ? el("div", C.status, null, h("span", { style: C.err }, t("err.qrGen"))) : null,
					!qrErrorOn ? h("canvas", { ref: canvasRef, style: C.qrBox }) : null,
					el("div", C.flex, null, null,
						h("button", { type: "button", style: C.btn, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "stop" }); } }, t("btn.cancel"))));
			} else if (login.status === "confirmed") {
				loginStatusEl = el("div", C.status, null, h("span", { style: C.ok }, loginStatusText(t, login)));
			} else if (login.status === "expired" || login.status === "error" || login.status === "stopped") {
				loginStatusEl = h("div", null,
					el("div", C.status, null, h("span", { style: C.err }, loginStatusText(t, login))),
					h("button", { type: "button", style: C.btnPrimary, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "start" }); } }, loggedIn ? t("btn.relogin") : t("btn.login")));
			}

			var loginBtn = (!showingQr && login.status !== "confirmed" && login.status !== "expired" && login.status !== "error") ?
				h("button", { type: "button", style: C.btnPrimary, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "start" }); } }, loggedIn ? t("btn.relogin") : t("btn.login")) : null;

			var loginCard = el("div", C.card, null, null, el("div", C.title, null, t("card.login")), loginBtn, loginStatusEl);

			// ---- card: config
			var configCard = el("div", C.card, null, null,
				el("div", C.title, null, t("card.config")),
				h("div", { style: C.label }, t("label.baseUrl")),
				h("input", {
					type: "text",
					value: baseUrlValue,
					style: C.input,
					spellCheck: false,
					onChange: function (e) { setDraft(e.target.value); },
					onBlur: function (e) {
						var v = e.target.value.trim().replace(/\/+$/, "");
						if (v && v !== (state ? state.baseUrl : "")) {
							setDraft(null);
							void doAction("/wx-msg/config", { baseUrl: v });
						}
					}
				}),
				h("button", { type: "button", style: C.btn, disabled: busyOn, onClick: function () {
					var v = baseUrlValue.trim().replace(/\/+$/, "");
					if (!v) return;
					setDraft(null);
					void doAction("/wx-msg/config", { baseUrl: v });
				} }, t("btn.save")),
				el("label", C.checkLabel, null, null,
					h("input", { type: "checkbox", checked: autoPoll, disabled: busyOn, onChange: function (e) { void doAction("/wx-msg/config", { autoPoll: e.target.checked }); } }),
					h("span", null, t("label.autoPoll"))),
				el("label", C.checkLabel, null, null,
					h("input", { type: "checkbox", checked: autoReply, disabled: busyOn, onChange: function (e) { void doAction("/wx-msg/config", { autoReply: e.target.checked }); } }),
					h("span", null, t("label.autoReply"))),
				el("div", C.hint, null, t("label.autoReplyNote")),
				loggedIn ? el("div", C.flex, null, null,
					h("button", { type: "button", style: C.btnDanger, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "logout" }); } }, t("btn.logout"))) : null);

			// ---- card: hints
			var hintCard = el("div", C.card, null, null,
				el("div", C.title, null, t("card.hint")),
				el("div", C.hint, null, t("hint.line1")),
				el("div", C.hint, null, t("hint.line2")),
				el("div", C.hint, null, t("hint.line3")));

			return h("div", null, stateRow, loginCard, configCard, hintCard);
		}

		// ------------------------------------------------------------------
		// Plugin contract
		// ------------------------------------------------------------------
		var inject = ["slots", "locale"];

		function apply(ctx) {
			ctx.locale.register("wxmsg", DICTS);
			var t = ctx.locale.bind("wxmsg");
			ctx.slots.inject("settings.section", function () {
				return ctx.slots.register({
					name: "settings.section",
					id: "wx-msg",
					order: 90,
					label: function () { return t("nav"); },
					locale: "wxmsg"
				}, function (owner) {
					return h(WxSection, { t: t, close: owner.close });
				});
			});
		}

		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	}
});
