# Security and privacy

## Data and network boundaries

- **Network is user-initiated only.** No analytics, telemetry or background requests; fonts and assets are bundled. See "Network (desktop)" below, the cryptography inventory and [account sync](SYNC.md) for the opt-in cloud connection.
- **Desktop CSP** (`src-tauri/tauri.conf.json`): `default-src 'self'`, no remote scripts, `object-src 'none'`, `frame-ancestors 'none'`, IPC, Supabase API and the reference-rate endpoint. `style-src 'unsafe-inline'` is required for React inline styles (no user-controlled CSS is ever injected).
- **Tauri capabilities:** `core:default` only. No filesystem, shell or HTTP plugins. Storage is reachable only through Base's own commands.
- **SQL:** table names checked against an allowlist; all values bound as parameters (`src-tauri/src/db.rs`, tested).
- **User content** is rendered as text by React (no `dangerouslySetInnerHTML`).
- **Attachments** are stored by SHA-256 id; the desktop validates ids as 64 hex chars. Images render from `blob:` URLs, never remote URLs.
- **Backup files** (desktop) are written to `<app data>/backups/<id>.json` via temp-file + rename; ids are restricted to `[A-Za-z0-9]` before touching the filesystem.
- **Imported backups** are parsed as JSON data only, assigned fresh ids and a new workspace; nothing in a file can overwrite existing records.
- **Editor links** open only on ⌘/Ctrl-click, in a new window with `noopener,noreferrer`.
- **Single instance:** a second launch only forwards `--capture`; no other arguments are acted on.
- **Network (desktop):** only when you add a bookmark, video or calendar subscription, or use a connectivity feature you turned on. Rust fetches http(s) URLs with a 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images (no SVG). A public address can never lead to a private one: a connect-time DNS filter and a redirect check refuse loopback, private, link-local, CGNAT and other reserved ranges (including IPv4-mapped and NAT64 forms). Only an address you typed yourself may be on your own network. Image URLs come from the fetched page, so they are always held to the public-only rule. Fetched HTML is parsed as text, never rendered.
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
- **Data at rest** is **not encrypted** — it relies on OS account and disk encryption. Base makes no encryption claims. On Unix the app data directory is `0700` and backup files `0600`, so other local accounts can't read them.
- **External links** (resources, bookmarks, editor links) open only if they are `http(s)`; `javascript:`, `data:`, `file:` and others are refused (`openExternal`).
- **Web build CSP:** production builds embed a Content-Security-Policy `<meta>` (inline theme script allowed by hash, no `unsafe-inline`/`unsafe-eval` for scripts). Response headers (`frame-ancestors`, HSTS, `X-Content-Type-Options`, `Referrer-Policy`) must be set by whatever hosts the web build; this repo ships no host config.
- **Sync credentials:** macOS sessions are stored in Keychain. Web sessions are tab-scoped. Other desktop builds keep sessions in memory. Only the public Supabase key is bundled.
- **Secrets:** calendar credentials and AI keys are in macOS Keychain (Connectivity). The Agent API bearer token, other machines' tokens and webhook keys are generated at runtime and stored in `<app data>/agents/secrets.json` (0600, directory 0700, atomic writes). These are not yet in the keychain (macOS Keychain code exists for sync and connectivity), so this deviates from the keychain rule below; moving them is a follow-up. Tokens and message bodies are never logged. `.env*` is git-ignored.
- **Agent API** (`src-tauri/src/agents/http.rs`, `guard.rs`): **off by default**; when on it binds `127.0.0.1:3737`. Binding the tailnet address is a separate explicit choice; unspecified addresses (`0.0.0.0`, `::`) and ports below 1024 are refused. Any request from a non-loopback peer, with proxy headers (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `Tailscale-User-*`) or a non-loopback `Host` needs the bearer token, compared in constant time. `Host` must be an IP, single-label name, `*.ts.net`, `*.local` or `*.localhost` (DNS rebinding); a present `Origin` must match `Host`; `Sec-Fetch-Site: cross-site` is refused; JSON only; bodies capped at 64 KB (12 MB for posts with screenshots); 64 connections max. Text, choices, touched files and images (4 × 2 MB, PNG/JPEG/GIF/WebP sniffed) are capped and control/bidi characters stripped. `/llms.txt` is the only unauthenticated-from-remote route. There is no per-call audit table; posts, replies and handoffs are recorded as board events.
- **Agent board UI:** agent text renders as React text (no HTML); links open only for `https?:` URLs; screenshots render from `blob:` URLs. Desktop alerts show the repo and topic only.
- **T3 integration:** Base opens T3's database read-only (`query_only`) and never writes it; replies go through the `t3` CLI with argument arrays (no shell) and ids validated first, message text on stdin, 20 s timeout and capped output.
- **Outbound (agent board):** other machines' boards and webhook callbacks go through `agents/outbound.rs`: http(s) only, no credentials in URLs, DNS resolved once and the connection pinned to the checked address, no redirects, timeouts and size caps. Loopback, link-local, unspecified, broadcast and multicast are always refused. Tailnet addresses (100.64.0.0/10, fd7a:115c:a1e0::/48) are allowed; other private ranges only for machines you add yourself; agent-supplied callback URLs on the public internet must be https. Callbacks are signed with Standard Webhooks (HMAC-SHA256).

## Cryptography inventory

Audited at v0.6.0 (branch `security/pqc-hardening`), updated for the agent board and Base 0.7. Base has **no asymmetric cryptography of its own**: no signatures, key exchange, updater keys, passwords or encryption at rest. The agent board, Bridge and Memory add symmetric secrets only (bearer tokens, webhook HMAC keys); account sync uses Supabase sessions. Everything below is what actually exists.

| Use | Where | Primitive | Class | Status |
| --- | --- | --- | --- | --- |
| Desktop HTTPS client (link previews, calendar feeds, oEmbed) | `src-tauri/src/net.rs` (reqwest + rustls 0.23 + aws-lc-rs) | TLS 1.2/1.3. Key exchange **X25519MLKEM768** (hybrid, FIPS 203) preferred, X25519 / P-256 / P-384 fallback. Server auth via WebPKI roots (RSA/ECDSA certificates) | KEX: quantum-resistant (hybrid). Certificates: quantum-vulnerable, CA/server-controlled | **Migrated** (was ring: classical-only KEX). Live handshake against a PQ-capable server negotiates `X25519MLKEM768`. |
| Browser fetch (web build) | `src/data/platform.ts` | Browser TLS stack | Browser/OS-controlled | Provider-controlled. Chrome, Firefox and Safari negotiate X25519MLKEM768 on their own in current releases. |
| Attachment content addressing | `src/data/store.ts`, `db.rs` | SHA-256 (Web Crypto) | Quantum-resistant enough (collision/preimage); not a MAC | No change. |
| Record, tab and workspace ids | `src/domain/ids.ts` | `crypto.getRandomValues` (CSPRNG) | OK | No change. Ids are identifiers, not secrets. |
| UI tab ids | `src/state/ui.ts` | `Math.random` | Weak PRNG, **non-secret** (in-memory tab keys only) | Left as is; never used for secrets or authorisation. |
| Data at rest (SQLite / IndexedDB / backups) | `db.rs`, `src/data/*` | None (plain text; OS permissions only) | n/a | Not encrypted by design today; see recommendations below. |
| Agent API bearer token, webhook keys | `src-tauri/src/agents/secrets.rs` | 256-bit random from aws-lc-rs `SystemRandom`; compared in constant time (`subtle`) | Symmetric, quantum-resistant at 256 bits | New with the agent board; stored in `secrets.json` (0600), not the keychain yet. |
| Outbound webhook signatures | `src-tauri/src/agents/webhook.rs` | HMAC-SHA256 (Standard Webhooks, aws-lc-rs) | Symmetric, quantum-resistant | New with the agent board. |
| Agent board outbound HTTPS (other machines, callbacks) | `src-tauri/src/agents/outbound.rs` | Same rustls config as `net.rs` (X25519MLKEM768 preferred) | KEX: hybrid PQ | Shares `net::tls_config()`. |
| Bridge and Memory MCP grant tokens | `src-tauri/src/bridge.rs`, `memory.rs` | Random tokens from `uuid` v4 (OS CSPRNG); stored as SHA-256 (`sha2`) and compared in constant time (`subtle`) | Symmetric, quantum-resistant | New in 0.7; loopback only, off by default. |
| Connectivity HTTPS (Google Calendar, CalDAV, AI endpoints) and Memory's local embedding call | `src-tauri/src/connectivity.rs`, `memory.rs` | Same rustls config as `net.rs` (X25519MLKEM768 preferred) | KEX: hybrid PQ | Shares `net::tls_config()`. Credentials in macOS Keychain. |
| Account sync (Supabase Auth/Postgres/Storage) | `src/data/cloudSync.ts` | Browser/WebView TLS; Supabase JWT sessions (server-issued) | Provider-controlled | Session in macOS Keychain, tab-scoped on the web, memory elsewhere. |
| Password hashing, update signing, code signing | none in this tree | n/a | n/a | Nothing to migrate. The old cloud implementation (`legacy-main`, history only) is not part of this tree. |

**Provider-controlled (not changed, cannot be by this repo):** the OS/WebView TLS stack for the web build and for the Tauri webview itself; WebPKI certificate chains presented by the sites a user chooses to fetch (no PQ WebPKI exists yet; ML-DSA certificates need CAs and servers to adopt them); Tauri's updater signature format (minisign / Ed25519; the updater is not enabled in this app, and if it is enabled later its key type is set by Tauri); OS code signing (Apple, Microsoft); any CDN/host that later serves the web build (edge TLS).

**Recommendations, not implemented** (they add features or need decisions): encrypt the workspace at rest (Argon2id-derived key, XChaCha20-Poly1305 or AES-256-GCM envelope, key in the OS keychain); for any Phase 7 sync, wrap per-device keys with a hybrid KEM (X25519 + ML-KEM-768) and sign device registrations with Ed25519 + ML-DSA-65 using audited crates (`ml-kem`, `ml-dsa`, `ed25519-dalek` or `aws-lc-rs`), with versioned envelopes (`v1` classical, `v2` hybrid) so old data keeps decrypting; add AES-256 only (no AES-128, no CBC/ECB).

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
