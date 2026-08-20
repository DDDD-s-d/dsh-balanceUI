# dsh-balance-badge

A small badge in the **bottom-left corner** of the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web UI that shows your **DeepSeek API balance in real time**. Freely draggable, position-remembered, auto-refreshes every 30 seconds. **No official files modified, no server restart needed.**

[English](README.md) | [中文](README.zh-CN.md)

## Features

- Real-time balance badge in the bottom-left corner of the Web UI
- Auto-refresh every 30 s; pauses while the tab is hidden, refreshes immediately on return
- **Freely draggable** anywhere; the position persists in `localStorage` across reloads
- Before the first drag it parks just above the sidebar footer (the Settings button), never covering the UI
- Colored dot: 🟢 available · 🟠 unavailable · 🔴 query failed
- Reuses the harness's stored `DEEPSEEK_API_KEY` (the one you entered on the Models settings page) — no extra configuration, the key never leaves your machine
- Zero changes to the official `dist`/`node_modules` — survives upgrades

## Screenshot

![Balance badge in the bottom-left corner of the harness Web UI](docs/screenshot.png)

> 📸 **Placeholder** — save your own screenshot as `docs/screenshot.png` (e.g. capture the bottom-left corner of the UI after installing) and commit it.

## How it works

1. **Mini proxy endpoint** — the host plugin registers an exact route `GET /api/balance` on the harness's own web server. It resolves `DEEPSEEK_API_KEY` through the credentials service (inherited env > `~/.dsh/.credentials.yaml` > `.env`, the same layered source the LLM provider uses), proxies DeepSeek's `GET https://api.deepseek.com/user/balance`, and returns the payload to the browser. The route is loopback-fenced (127.0.0.1/localhost only).
2. **Index tap injection** — before dsh serves each `index.html`, it runs registered transforms (the official code uses this mechanism too). This plugin registers a tap that stitches a zero-dependency vanilla JS script right before `</body>`. The badge code never lives in the frontend bundle — refresh the page and it's there, and upgrades can't wipe it.
3. **Hot patch reload** — the plugin lives in `~/.dsh/profiles/web/` (the official user extension slot). dsh watches `cordis.patch.yml` there via chokidar and incrementally mounts new plugins — **no restart ever**.

```
Page badge (draggable, position remembered)
   │  fetch every 30 s
   ▼
/api/balance (host plugin proxy; the API key stays server-side)
   │  Bearer forward
   ▼
api.deepseek.com/user/balance ──▶ balance JSON ──▶ badge shows "余额 ¥14.65"
```

## Installation

1. Copy `balance-plugin.mjs` to the dsh web profile directory:
   - Windows: `C:\Users\<your username>\.dsh\profiles\web\`
   - macOS / Linux: `~/.dsh/profiles/web/`
2. Edit `cordis.patch.yml` in that directory and merge in the insert block from this repo's `cordis.patch.yml`:
   ```yaml
   - insert:
       - id: api-balance
         name: ./balance-plugin.mjs?v=1
   ```
3. Wait 2–3 seconds (hot patch reload), then **refresh the browser (F5)** — the badge appears in the bottom-left corner.

> Requirements: dsh's webServer routing, index taps, the credentials service, and patch HMR. Verified on dsh `0.1.0-rc.6` (Node 24 / Windows).

## Usage

- **Drag**: hold and drag the badge anywhere; release to remember the position. It stays where you left it after a reload.
- **Hover**: shows detailed status ("available/unavailable · auto-refresh every 30 s").
- **Hidden tab**: polling pauses while the tab is hidden and resumes immediately when you return.

## Verify & debug

- Self-test the endpoint: open `http://127.0.0.1:3080/api/balance` — you should see:
  ```json
  {"ok":true,"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"14.65","granted_balance":"0.00","topped_up_balance":"14.65"}]}
  ```
- Badge shows "余额 —" (Balance —): check that `DEEPSEEK_API_KEY` is configured (Settings → Models, or `~/.dsh/.credentials.yaml`) and that your machine can reach `api.deepseek.com`.
- After editing the plugin, bump the `?v=1` in the patch (`?v=2`, `?v=3` …) to force a hot reload (Node caches ESM modules by URL).

## Uninstall

1. Remove the `api-balance` row from `~/.dsh/profiles/web/cordis.patch.yml`
2. Delete `balance-plugin.mjs`
3. Refresh the page

## License

[MIT](LICENSE)
