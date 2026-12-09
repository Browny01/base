# Security and privacy

## Current state (Phase 1)

- **Network is user-initiated only.** No analytics, telemetry or background requests; fonts and assets are bundled. See "Network (desktop)" below and the cryptography inventory.
- **Desktop CSP** (`src-tauri/tauri.conf.json`): `default-src 'self'`, no remote scripts, `object-src 'none'`, `frame-ancestors 'none'`, IPC only. `style-src 'unsafe-inline'` is required for React inline styles (no user-controlled CSS is ever injected).
- **Tauri capabilities:** `core:default` only. No filesystem, shell or HTTP plugins. Storage is reachable only through Base's own commands.
- **SQL:** table names checked against an allowlist; all values bound as parameters (`src-tauri/src/db.rs`, tested).
- **User content** is rendered as text by React (no `dangerouslySetInnerHTML`).
- **Attachments** are stored by SHA-256 id; the desktop validates ids as 64 hex chars. Images render from `blob:` URLs, never remote URLs.
- **Backup files** (desktop) are written to `<app data>/backups/<id>.json` via temp-file + rename; ids are restricted to `[A-Za-z0-9]` before touching the filesystem.
- **Imported backups** are parsed as JSON data only, assigned fresh ids and a new workspace; nothing in a file can overwrite existing records.
- **Editor links** open only on ⌘/Ctrl-click, in a new window with `noopener,noreferrer`.
- **Single instance:** a second launch only forwards `--capture`; no other arguments are acted on.
- **Network (desktop):** only when you add a bookmark, video or calendar subscription. Rust fetches http(s) URLs with a 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images (no SVG). A public address can never lead to a private one: a connect-time DNS filter and a redirect check refuse loopback, private, link-local, CGNAT and other reserved ranges (including IPv4-mapped and NAT64 forms). Only an address you typed yourself may be on your own network. Image URLs come from the fetched page, so they are always held to the public-only rule. Fetched HTML is parsed as text, never rendered.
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
- **Data at rest** is **not encrypted** — it relies on OS account and disk encryption. Base makes no encryption claims. On Unix the app data directory is `0700` and backup files `0600`, so other local accounts can't read them.
- **External links** (resources, bookmarks, editor links) open only if they are `http(s)`; `javascript:`, `data:`, `file:` and others are refused (`openExternal`).
- **Web build CSP:** production builds embed a Content-Security-Policy `<meta>` (inline theme script allowed by hash, no `unsafe-inline`/`unsafe-eval` for scripts). Response headers (`frame-ancestors`, HSTS, `X-Content-Type-Options`, `Referrer-Policy`) must be set by whatever hosts the web build; this repo ships no host config.
- **Secrets:** none exist yet. `.env*` is git-ignored.

## Cryptography inventory

Audited at v0.6.0 (branch `security/pqc-hardening`). Base currently has **no asymmetric cryptography of its own**: no signatures, key exchange, tokens, updater keys, passwords or encryption at rest. Everything below is what actually exists.

| Use | Where | Primitive | Class | Status |
| --- | --- | --- | --- | --- |
| Desktop HTTPS client (link previews, calendar feeds, oEmbed) | `src-tauri/src/net.rs` (reqwest + rustls 0.23 + aws-lc-rs) | TLS 1.2/1.3. Key exchange **X25519MLKEM768** (hybrid, FIPS 203) preferred, X25519 / P-256 / P-384 fallback. Server auth via WebPKI roots (RSA/ECDSA certificates) | KEX: quantum-resistant (hybrid). Certificates: quantum-vulnerable, CA/server-controlled | **Migrated** (was ring: classical-only KEX). Live handshake against a PQ-capable server negotiates `X25519MLKEM768`. |
| Browser fetch (web build) | `src/data/platform.ts` | Browser TLS stack | Browser/OS-controlled | Provider-controlled. Chrome, Firefox and Safari negotiate X25519MLKEM768 on their own in current releases. |
| Attachment content addressing | `src/data/store.ts`, `db.rs` | SHA-256 (Web Crypto) | Quantum-resistant enough (collision/preimage); not a MAC | No change. |
| Record, tab and workspace ids | `src/domain/ids.ts` | `crypto.getRandomValues` (CSPRNG) | OK | No change. Ids are identifiers, not secrets. |
| UI tab ids | `src/state/ui.ts` | `Math.random` | Weak PRNG, **non-secret** (in-memory tab keys only) | Left as is; never used for secrets or authorisation. |
| Data at rest (SQLite / IndexedDB / backups) | `db.rs`, `src/data/*` | None (plain text; OS permissions only) | n/a | Not encrypted by design today; see recommendations below. |
| Password hashing, JWT/session tokens, webhooks, update signing, code signing | none in this tree | n/a | n/a | Nothing to migrate. The old cloud implementation (`legacy-main`, history only) is not part of this tree. |

**Provider-controlled (not changed, cannot be by this repo):** the OS/WebView TLS stack for the web build and for the Tauri webview itself; WebPKI certificate chains presented by the sites a user chooses to fetch (no PQ WebPKI exists yet; ML-DSA certificates need CAs and servers to adopt them); Tauri's updater signature format (minisign / Ed25519; the updater is not enabled in this app, and if it is enabled later its key type is set by Tauri); OS code signing (Apple, Microsoft); any CDN/host that later serves the web build (edge TLS).

**Recommendations, not implemented** (they add features or need decisions): encrypt the workspace at rest (Argon2id-derived key, XChaCha20-Poly1305 or AES-256-GCM envelope, key in the OS keychain); for any Phase 7 sync, wrap per-device keys with a hybrid KEM (X25519 + ML-KEM-768) and sign device registrations with Ed25519 + ML-DSA-65 using audited crates (`ml-kem`, `ml-dsa`, `ed25519-dalek` or `aws-lc-rs`), with versioned envelopes (`v1` classical, `v2` hybrid) so old data keeps decrypting; add AES-256 only (no AES-128, no CBC/ECB).

## Rules for later phases

- Credentials (AI keys, calendar tokens, sync tokens) go in the OS keychain via Rust (`keyring`), never in localStorage, SQLite, logs or the frontend bundle.
- Any local API (for Bridge/MCP) is **off by default**, binds to `127.0.0.1` only, requires a scoped token, and logs every call to an audit table.
- AI features propose changes; the user confirms. No silent deletes or bulk edits.
- Imported HTML/Markdown is sanitised before rendering in the block editor.
- Attachments are stored content-addressed inside the app data directory; filenames are never used as paths.
- Sensitive journals: optional app-level lock (Phase 4) — only described as encryption if actually encrypted and reviewed.
