# Security and privacy

## Current state (Phase 1)

- **No network.** The app makes no requests; fonts and assets are bundled. No analytics or telemetry.
- **Desktop CSP** (`src-tauri/tauri.conf.json`): `default-src 'self'`, no remote scripts, `object-src 'none'`, `frame-ancestors 'none'`, IPC only. `style-src 'unsafe-inline'` is required for React inline styles (no user-controlled CSS is ever injected).
- **Tauri capabilities:** `core:default` only. No filesystem, shell or HTTP plugins. Storage is reachable only through Base's own commands.
- **SQL:** table names checked against an allowlist; all values bound as parameters (`src-tauri/src/db.rs`, tested).
- **User content** is rendered as text by React (no `dangerouslySetInnerHTML`).
- **Attachments** are stored by SHA-256 id; the desktop validates ids as 64 hex chars. Images render from `blob:` URLs, never remote URLs.
- **Backup files** (desktop) are written to `<app data>/backups/<id>.json` via temp-file + rename; ids are restricted to `[A-Za-z0-9]` before touching the filesystem.
- **Imported backups** are parsed as JSON data only, assigned fresh ids and a new workspace; nothing in a file can overwrite existing records.
- **Editor links** open only on ⌘/Ctrl-click, in a new window with `noopener,noreferrer`.
- **Single instance:** a second launch only forwards `--capture`; no other arguments are acted on.
- **Network (desktop):** only when you add a bookmark or video. Rust fetches http(s) URLs with a 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images (no SVG). Image URLs come from the fetched page, so they may not resolve to loopback/private/link-local addresses. Fetched HTML is parsed as text, never rendered.
- **Calendar subscriptions:** only addresses you enter are fetched (same limits as link previews); feeds are parsed as text, never rendered as HTML. Subscribed events are read-only.
- **Tray:** closing hides the window; Quit from the tray exits. The tray menu only opens Base, opens capture, or quits.
- **YouTube:** iframe from `youtube-nocookie.com` only after you press play; desktop CSP `frame-src` allows only that origin.
- **Notifications:** desktop uses a Base command (no JS notification permission); browser asks for permission the first time a reminder fires.
- **Maths:** KaTeX renders with `throwOnError: false`; its output is generated markup, not user HTML. The dialog preview uses `dangerouslySetInnerHTML` on KaTeX output only.
- **Capture window:** same capability set as the main window; it can only create captures and hide itself.
- **Private journal entries** are kept out of the search index, command palette, recents, the Pages list and Home, and their previews are blurred. They are stored like everything else and are **not encrypted**; the Settings → Journal page says so.
- **Database formulas** run in a restricted interpreter (no `eval`/`Function`, no member access, fixed function allowlist, length/nesting/step limits); a formula can only read its own record's properties.
- **Database values:** URL values become links only for `http(s)` (bare domains get `https://`), open with `noopener noreferrer`; emails use `mailto:`. File values are stored locally as attachments and open as `blob:` URLs. CSV import parses text only; CSV export neutralises formula-injection prefixes. Files in records never leave the device.
- **Finance** has no bank connections and fetches no exchange rates; rates are typed in. Money is stored as integers and imported CSVs are parsed as text.
- **Resources:** files are stored content-addressed like other attachments. Previews: images/video/audio from `blob:` URLs; PDFs in an iframe whose `blob:` URL carries the stored `application/pdf` type (the desktop CSP adds `frame-src blob:` and `media-src blob:` for this); text files are shown as plain text. HTML files are never rendered. Links are opened only for `http(s)` addresses, with `noopener,noreferrer`; Base never fetches a saved link.
- **People** stay in the workspace they were created in; nothing is synced or shared. Contact details are stored like other records (not encrypted).
- **Data at rest** is **not encrypted** — it relies on OS account and disk encryption. Base makes no encryption claims.
- **Secrets:** the Agent API bearer token, other machines' tokens and webhook keys are generated at runtime and stored in `<app data>/agents/secrets.json` (0600, directory 0700, atomic writes). Base has no OS keychain code yet, so this deviates from the keychain rule below; moving them to the keychain is a follow-up. Tokens and message bodies are never logged. `.env*` is git-ignored.
- **Agent API** (`src-tauri/src/agents/http.rs`, `guard.rs`): **off by default**; when on it binds `127.0.0.1:3737`. Binding the tailnet address is a separate explicit choice; unspecified addresses (`0.0.0.0`, `::`) and ports below 1024 are refused. Any request from a non-loopback peer, with proxy headers (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `Tailscale-User-*`) or a non-loopback `Host` needs the bearer token, compared in constant time. `Host` must be an IP, single-label name, `*.ts.net`, `*.local` or `*.localhost` (DNS rebinding); a present `Origin` must match `Host`; `Sec-Fetch-Site: cross-site` is refused; JSON only; bodies capped at 64 KB (12 MB for posts with screenshots); 64 connections max. Text, choices, touched files and images (4 × 2 MB, PNG/JPEG/GIF/WebP sniffed) are capped and control/bidi characters stripped. `/llms.txt` is the only unauthenticated-from-remote route. There is no per-call audit table; posts, replies and handoffs are recorded as board events.
- **Agent board UI:** agent text renders as React text (no HTML); links open only for `https?:` URLs; screenshots render from `blob:` URLs. Desktop alerts show the repo and topic only.
- **T3 integration:** Base opens T3's database read-only (`query_only`) and never writes it; replies go through the `t3` CLI with argument arrays (no shell) and ids validated first, message text on stdin, 20 s timeout and capped output.
- **Outbound (agent board):** other machines' boards and webhook callbacks go through `agents/outbound.rs`: http(s) only, no credentials in URLs, DNS resolved once and the connection pinned to the checked address, no redirects, timeouts and size caps. Loopback, link-local, unspecified, broadcast and multicast are always refused. Tailnet addresses (100.64.0.0/10, fd7a:115c:a1e0::/48) are allowed; other private ranges only for machines you add yourself; agent-supplied callback URLs on the public internet must be https. Callbacks are signed with Standard Webhooks (HMAC-SHA256).

## Rules for later phases

- Credentials (AI keys, calendar tokens, sync tokens) go in the OS keychain via Rust (`keyring`), never in localStorage, SQLite, logs or the frontend bundle.
- Any local API (for Bridge/MCP) is **off by default**, binds to `127.0.0.1` only, requires a scoped token, and logs every call to an audit table.
- AI features propose changes; the user confirms. No silent deletes or bulk edits.
- Imported HTML/Markdown is sanitised before rendering in the block editor.
- Attachments are stored content-addressed inside the app data directory; filenames are never used as paths.
- Sensitive journals: optional app-level lock (Phase 4) — only described as encryption if actually encrypted and reviewed.
