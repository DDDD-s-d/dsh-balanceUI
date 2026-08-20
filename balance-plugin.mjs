// api-balance — DeepSeek account balance for the dsh web profile.
//
// Two contributions, both mounted from this user-owned profile patch layer
// (hot-reloaded through the profile's cordis.patch.yml watcher):
//
//  1. Route  GET /api/balance  — resolves the DeepSeek API key through the
//     credentials service (same layered source the llm-deepseek provider
//     uses: inherited env wins, then $DSH_HOME/.credentials.yaml, then .env)
//     and proxies DeepSeek's GET {baseURL}/user/balance, returning the
//     upstream payload verbatim with an `ok` flag. The route is
//     loopback-fenced like the rest of the /api surface (defense-in-depth,
//     not an auth layer; the web server binds 127.0.0.1 by default).
//
//  2. Index tap — injects the bottom-left balance badge script into every
//     served index.html, so the frontend dist stays pristine (npm updates
//     cannot wipe the widget). The badge polls /api/balance every 30 s and
//     can be dragged anywhere with the pointer; its position persists in
//     localStorage. Before the first drag it parks just above the sidebar
//     footer (the Settings button area) so it never covers Settings.

import { credentialRef } from "@deepseek-ai/dsh-credentials";

/** Stable Cordis plugin name. */
const name = "api-balance";
/** Services required before the route can be registered. */
const inject = ["webServer"];

/** DeepSeek's public endpoint; DEEPSEEK_BASE_URL overrides it like the LLM provider. */
const PUBLIC_BASE_URL = "https://api.deepseek.com";
/** Credential reference consumed by the LLM provider route. */
const API_KEY_REF = credentialRef("DEEPSEEK_API_KEY");
/** Upstream request timeout. */
const UPSTREAM_TIMEOUT_MS = 15000;
/** The route this plugin owns. */
const BALANCE_PATH = "/api/balance";

/**
 * Loopback-only host check: the request's Host header must name the local
 * machine. Mirrors the client-connection browser-trust fence for plain HTTP.
 * @param req - the node:http request.
 * @returns true when the authority is loopback.
 */
function isLoopbackAuthority(req) {
	const host = req.headers?.host;
	if (typeof host !== "string" || host.length === 0) return false;
	try {
		const hostname = new URL(`http://${host}`).hostname;
		if (hostname === "localhost" || hostname === "[::1]" || hostname === "::1") return true;
		const parts = hostname.split(".");
		return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
	} catch {
		return false;
	}
}

/**
 * Write a JSON response.
 * @param res - the node:http response.
 * @param status - HTTP status code.
 * @param body - serializable body.
 */
function json(res, status, body) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		"x-content-type-options": "nosniff"
	});
	res.end(JSON.stringify(body));
}

/**
 * Resolve the DeepSeek API key through the credential seam, with a plain
 * process-environment fallback if the service is absent.
 * @param ctx - the plugin context.
 * @returns the usable API key.
 * @throws an Error with `code: "MISSING_CREDENTIAL"` when unconfigured.
 */
async function resolveApiKey(ctx) {
	const credentials = ctx.get?.("credentials");
	if (credentials !== void 0) {
		const hit = await credentials.resolve(API_KEY_REF);
		if (hit !== void 0 && typeof hit.value === "string" && hit.value.length > 0) return hit.value;
	}
	const ambient = process.env[API_KEY_REF];
	if (typeof ambient === "string" && ambient.length > 0) return ambient;
	const missing = new Error(`no DeepSeek API key for the balance endpoint; store ${API_KEY_REF} through the credentials service or export it in the launching environment`);
	missing.code = "MISSING_CREDENTIAL";
	throw missing;
}

/**
 * Query DeepSeek's account balance.
 * @param ctx - the plugin context (used to resolve the API key).
 * @returns status, ok flag, and the parsed upstream payload.
 */
async function fetchBalance(ctx) {
	const apiKey = await resolveApiKey(ctx);
	const baseURL = (process.env.DEEPSEEK_BASE_URL ?? PUBLIC_BASE_URL).replace(/\/+$/, "");
	const upstream = await fetch(`${baseURL}/user/balance`, {
		method: "GET",
		headers: {
			authorization: `Bearer ${apiKey}`,
			accept: "application/json"
		},
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
	});
	let payload = null;
	try {
		payload = await upstream.json();
	} catch {
		payload = null;
	}
	return {
		status: upstream.status,
		ok: upstream.ok,
		payload
	};
}

/**
 * The bottom-left balance badge, injected into every served index.html by the
 * index tap. Vanilla JS with no dependencies: renders a small fixed pill in
 * the bottom-left corner, polls {@link BALANCE_PATH} every 30 s, pauses while
 * the tab is hidden, and reflects availability with a dot color. The badge is
 * freely draggable (pointer events + pointer capture, clamped to the
 * viewport); its position persists in localStorage across reloads. Before the
 * first drag it re-positions itself above the sidebar footer (the Settings
 * button area) on start, resize, and every poll, so it never covers Settings.
 */
const BADGE_SCRIPT = `<script>
(function () {
  "use strict";
  var BADGE_ID = "dsh-balance-badge";
  var POLL_MS = 30000;
  var STORE_KEY = "dsh-balance-pos";
  var FALLBACK_BOTTOM = 60;
  var MARGIN = 4;
  var badge, dot, label, timer;
  var pinned = false;
  var dragging = false;
  var dragStartX = 0, dragStartY = 0, origLeft = 0, origTop = 0;
  function styles() {
    var css = [
      "#" + BADGE_ID + "{position:fixed;left:8px;bottom:8px;z-index:2147483000;display:flex;align-items:center;gap:6px;max-width:230px;padding:3px 9px 3px 7px;border-radius:999px;font:11px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color:#e8e8e8;background:rgba(20,22,28,.82);border:1px solid rgba(255,255,255,.12);box-shadow:0 2px 8px rgba(0,0,0,.35);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);user-select:none;-webkit-user-select:none;cursor:grab;touch-action:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#" + BADGE_ID + " .dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:#888}",
      "#" + BADGE_ID + " .dot.ok{background:#34c759;box-shadow:0 0 4px rgba(52,199,89,.8)}",
      "#" + BADGE_ID + " .dot.warn{background:#ff9f0a;box-shadow:0 0 4px rgba(255,159,10,.8)}",
      "#" + BADGE_ID + " .dot.err{background:#ff453a;box-shadow:0 0 4px rgba(255,69,58,.8)}",
      "@media (prefers-color-scheme: light){" + "#" + BADGE_ID + "{color:#1c1c1e;background:rgba(255,255,255,.88);border-color:rgba(0,0,0,.14)}}"
    ].join("\\n");
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
  }
  function fmtMoney(amount, currency) {
    var n = Number(amount);
    if (!isFinite(n)) return String(amount);
    var text = n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return currency === "CNY" ? "\\u00a5" + text : text + " " + currency;
  }
  function setState(kind, text, title) {
    dot.className = "dot" + (kind ? " " + kind : "");
    label.textContent = text;
    if (title) badge.title = title;
  }
  function render(json) {
    if (!json || json.ok !== true) {
      var err = json && json.error;
      var msg = (err && err.message ? String(err.message) : (err && err.error ? String(err.error) : ""));
      setState("err", "余额 —", msg ? "查询失败: " + msg : "查询失败");
      return;
    }
    var infos = Array.isArray(json.balance_infos) ? json.balance_infos : [];
    if (infos.length === 0) {
      setState("err", "余额 —", "DeepSeek 未返回余额信息");
      return;
    }
    var parts = infos.map(function (info) {
      return fmtMoney(info.total_balance, info.currency) + (Number(info.granted_balance) > 0 ? " (赠送 " + fmtMoney(info.granted_balance, info.currency) + ")" : "");
    });
    var available = json.is_available !== false;
    setState(available ? "ok" : "warn", "余额 " + parts.join(" / "), (available ? "可用" : "不可用") + " · 每30秒自动刷新");
  }
  function positionBadge() {
    if (pinned) return;
    var bottom = FALLBACK_BOTTOM;
    try {
      var foot = document.querySelector('[class*="footArea"]') || document.querySelector('[class*="settingsArea"]');
      if (foot && typeof foot.getBoundingClientRect === "function") {
        var rect = foot.getBoundingClientRect();
        if (rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight) {
          bottom = window.innerHeight - rect.top + 8;
        }
      }
    } catch (e) {}
    badge.style.bottom = bottom + "px";
    badge.style.top = "auto";
  }
  function loadSavedPosition() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw === null) return;
      var pos = JSON.parse(raw);
      if (typeof pos.x === "number" && typeof pos.y === "number") {
        badge.style.left = pos.x + "px";
        badge.style.top = pos.y + "px";
        badge.style.bottom = "auto";
        pinned = true;
      }
    } catch (e) {}
  }
  function savePosition() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ x: parseFloat(badge.style.left), y: parseFloat(badge.style.top) }));
    } catch (e) {}
  }
  function onPointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pinned = true;
    dragging = true;
    var rect = badge.getBoundingClientRect();
    origLeft = rect.left;
    origTop = rect.top;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    badge.style.left = origLeft + "px";
    badge.style.top = origTop + "px";
    badge.style.bottom = "auto";
    badge.style.cursor = "grabbing";
    try { badge.setPointerCapture(e.pointerId); } catch (err) {}
    if (e.cancelable) e.preventDefault();
  }
  function onPointerMove(e) {
    if (!dragging) return;
    var x = origLeft + e.clientX - dragStartX;
    var y = origTop + e.clientY - dragStartY;
    x = Math.max(MARGIN, Math.min(window.innerWidth - badge.offsetWidth - MARGIN, x));
    y = Math.max(MARGIN, Math.min(window.innerHeight - badge.offsetHeight - MARGIN, y));
    badge.style.left = x + "px";
    badge.style.top = y + "px";
  }
  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    badge.style.cursor = "grab";
    try { badge.releasePointerCapture(e.pointerId); } catch (err) {}
    savePosition();
  }
  function poll() {
    fetch("/api/balance", { cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, json: j }; }); })
      .then(function (r) {
        if (r.status !== 200 || !r.json) { render({ ok: false, error: { message: "HTTP " + r.status } }); return; }
        render(r.json);
        positionBadge();
      })
      .catch(function (e) { setState("err", "余额 —", "网络错误: " + e.message); positionBadge(); });
  }
  function start() {
    if (document.getElementById(BADGE_ID)) return;
    styles();
    badge = document.createElement("div");
    badge.id = BADGE_ID;
    dot = document.createElement("span");
    dot.className = "dot";
    label = document.createElement("span");
    label.textContent = "余额 …";
    badge.appendChild(dot);
    badge.appendChild(label);
    document.body.appendChild(badge);
    badge.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("resize", positionBadge);
    loadSavedPosition();
    positionBadge();
    [500, 1500, 3000].forEach(function (ms) { window.setTimeout(positionBadge, ms); });
    poll();
    timer = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { clearInterval(timer); timer = null; }
      else if (!timer) { timer = setInterval(poll, POLL_MS); poll(); }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
<\/script>`;

/**
 * Inject the balance badge into an index.html body. Pure string transform so
 * the webserver's index taps can compose it with any other taps.
 * @param html - the raw index.html body.
 * @returns the body with the badge script added before `</body>`.
 */
function injectBadge(html) {
	if (html.includes('id="dsh-balance-badge"')) return html;
	const marker = "</body>";
	const at = html.lastIndexOf(marker);
	if (at === -1) return html + BADGE_SCRIPT;
	return html.slice(0, at) + BADGE_SCRIPT + "\n" + html.slice(at);
}

/**
 * Mount the /api/balance route and the index tap. The exact route wins over
 * the /api prefix transport owned by client-connection, so the endpoint
 * bypasses the RPC bridge and answers plain GET requests from the badge.
 * @param ctx - plugin context carrying the webServer service.
 */
function apply(ctx) {
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: BALANCE_PATH,
		handler: async (req, res) => {
			if (req.method !== "GET" && req.method !== "HEAD") {
				json(res, 405, { ok: false, error: "method not allowed" });
				return;
			}
			if (!isLoopbackAuthority(req)) {
				json(res, 403, { ok: false, error: "forbidden" });
				return;
			}
			try {
				const result = await fetchBalance(ctx);
				json(res, result.status, result.ok
					? { ok: true, ...(result.payload ?? {}) }
					: { ok: false, status: result.status, error: result.payload });
			} catch (error) {
				const code = error?.code ?? "internal";
				json(res, code === "MISSING_CREDENTIAL" ? 503 : 502, {
					ok: false,
					status: code === "MISSING_CREDENTIAL" ? 503 : 502,
					error: { code, message: String(error?.message ?? error) }
				});
			}
		}
	}), "api-balance: /api/balance route");
	ctx.effect(() => ctx.webServer.tapIndex(injectBadge), "api-balance: balance badge index tap");
}

export { BALANCE_PATH, BADGE_SCRIPT, PUBLIC_BASE_URL, apply, fetchBalance, inject, injectBadge, isLoopbackAuthority, name };
