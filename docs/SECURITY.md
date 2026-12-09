# Security and privacy

## Data and network boundaries

- **Bundled assets.** Fonts and assets are bundled. No analytics or telemetry. See [account sync](SYNC.md) for the opt-in cloud connection.
- **Desktop CSP** (`src-tauri/tauri.conf.json`): `default-src 'self'`, no remote scripts, `object-src 'none'`, `frame-ancestors 'none'`, IPC, Supabase API and the reference-rate endpoint. `style-src 'unsafe-inline'` is required for React inline styles (no user-controlled CSS is ever injected).
- **Tauri capabilities:** `core:default` only. No filesystem, shell or HTTP plugins. Storage is reachable only through Base's own commands.
- **SQL:** table names checked against an allowlist; all values bound as parameters (`src-tauri/src/db.rs`, tested).
- **User content** is rendered as text by React (no `dangerouslySetInnerHTML`).
- **Attachments** are stored by SHA-256 id; the desktop validates ids as 64 hex chars. Images render from `blob:` URLs, never remote URLs.
- **Backup files** (desktop) are written to `<app data>/backups/<id>.json` via temp-file + rename; ids are restricted to `[A-Za-z0-9]` before touching the filesystem.
- **Imported backups** are parsed as JSON data only, assigned fresh ids and a new workspace; nothing in a file can overwrite existing records.
- **Editor links** open only on ⌘/Ctrl-click, in a new window with `noopener,noreferrer`.
- **Single instance:** a second launch only forwards `--capture`; no other arguments are acted on.
- **Network (desktop):** bookmark and video previews fetch when requested. Rust fetches http(s) URLs with a 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images (no SVG). Image URLs come from the fetched page, so they may not resolve to loopback/private/link-local addresses. Fetched HTML is parsed as text, never rendered.
- **Calendar subscriptions:** only addresses you enter are fetched (same limits as link previews); feeds are parsed as text, never rendered as HTML. Subscribed events are read-only.
- **Tray:** closing hides the window; Quit from the tray exits. The tray menu only opens Base, opens capture, or quits.
- **YouTube:** iframe from `youtube-nocookie.com` only after you press play; desktop CSP `frame-src` allows only that origin.
- **Notifications:** desktop uses a Base command (no JS notification permission); browser asks for permission the first time a reminder fires.
- **Maths:** KaTeX renders with `throwOnError: false`; its output is generated markup, not user HTML. The dialog preview uses `dangerouslySetInnerHTML` on KaTeX output only.
- **Capture window:** same capability set as the main window; it can only create captures and hide itself.
- **Private journal entries** are kept out of the search index, command palette, recents, the Pages list and Home, and their previews are blurred. They are stored like everything else and are **not encrypted**; the Settings → Journal page says so.
- **Database formulas** run in a restricted interpreter (no `eval`/`Function`, no member access, fixed function allowlist, length/nesting/step limits); a formula can only read its own record's properties.
- **Database values:** URL values become links only for `http(s)` (bare domains get `https://`), open with `noopener noreferrer`; emails use `mailto:`. File values are stored locally as attachments and open as `blob:` URLs. CSV import parses text only; CSV export neutralises formula-injection prefixes. Files are included when their workspace sync is enabled.
- **Finance** has no bank connections. Rates can be typed in or retrieved on request. Money is stored as integers and imported CSVs are parsed as text.
- **Resources:** files are stored content-addressed like other attachments. Previews: images/video/audio from `blob:` URLs; PDFs in an iframe whose `blob:` URL carries the stored `application/pdf` type (the desktop CSP adds `frame-src blob:` and `media-src blob:` for this); text files are shown as plain text. HTML files are never rendered. Links are opened only for `http(s)` addresses, with `noopener,noreferrer`; Base never fetches a saved link.
- **People** stay in the workspace they were created in; sync includes them only when enabled for that workspace. Contact details are stored like other records (not encrypted).
- **Data at rest** is **not encrypted** — it relies on OS account and disk encryption. Base makes no encryption claims.
- **Sync credentials:** macOS sessions are stored in Keychain. Web sessions are tab-scoped. Other desktop builds keep sessions in memory. Only the public Supabase key is bundled.

## Rules for later phases

- Credentials (AI keys, calendar tokens, sync tokens) go in the OS keychain via Rust (`keyring`), never in localStorage, SQLite, logs or the frontend bundle.
- Any local API (for Bridge/MCP) is **off by default**, binds to `127.0.0.1` only, requires a scoped token, and logs every call to an audit table.
- AI features propose changes; the user confirms. No silent deletes or bulk edits.
- Imported HTML/Markdown is sanitised before rendering in the block editor.
- Attachments are stored content-addressed inside the app data directory; filenames are never used as paths.
- Sensitive journals: optional app-level lock (Phase 4) — only described as encryption if actually encrypted and reviewed.

## Connectivity in Base 0.7

- Base archives are bounded and reject unsafe ZIP paths. Imported Markdown parses into editor nodes with raw HTML treated as text. Legacy imports read the older database without writing to it.
- Calendar credentials and AI keys stay in macOS Keychain. Native requests use HTTPS with redirects disabled. Local AI may use loopback HTTP. Calendar writes use provider revision checks and require an explicit sync.
- The Bridge service starts disabled. It only binds to loopback and requires a hashed bearer token scoped to one workspace. Browser origins and unexpected Host headers are rejected. Private and deleted entries are excluded. Writes require manual approval and the local audit trail stores operation metadata.
- The optional reference-rate request sends only the requested currency pair. No provider is contacted for AI until the user submits source text.
