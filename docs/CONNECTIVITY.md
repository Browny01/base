# Connectivity

Base 0.7 adds portability and optional integrations. SQLite and IndexedDB still support offline editing. No integration runs until you connect or enable it.

## Import and export

1. Go to **Settings → Import & export**. Choose a directory for an Obsidian vault or a ZIP for a Notion **Markdown & CSV** export. Single Markdown, CSV, ICS, vCard and Base JSON files also work.
2. Review the migration report. Internal Markdown and Obsidian links resolve when both pages are in the selection. File paths become a page hierarchy. Supported local raster images appear in pages, other binaries appear in Resources, and CSV imports become databases. Extract nested exports first. Notion database properties in CSV are inferred from values. Formula definitions, view settings, and permission metadata require manual migration.
3. Use **Export ZIP** to export the current workspace’s Base JSON, readable Markdown and referenced files. Import the ZIP into a clean installation to restore it as a new workspace. Device credentials, activity history and page revision history stay local. Private records are included in the file you export.

Archives are limited to 200 MB expanded, 50 MB per entry and 10,000 files. **Review legacy import** reads the previous desktop database in read-only mode. It copies supported wiki pages, task hierarchies, projects, milestones, notes and calendar events into new workspaces. Rich legacy blocks become text, locked items are skipped, and the report lists unsupported collections. Keep the original for anything the report identifies.

## Calendars and account sync

- Subscribe to read-only ICS feeds under **Calendar**. ICS file imports become editable Base events.
- Under **Settings → Integrations**, connect a CalDAV collection with its HTTPS collection URL, username, and app password. Use the calendar collection URL rather than the account’s discovery endpoint.
- For Google Calendar, enable the Calendar API in your Google project, configure an OAuth client for your account, and obtain an offline refresh token with `https://www.googleapis.com/auth/calendar.events`. For a manual setup, configure a Web OAuth client with the [OAuth Playground](https://developers.google.com/oauthplayground/) redirect, choose **Use your own OAuth credentials**, grant the scope, then exchange the code for tokens. Enter the client ID, client secret, refresh token, and calendar ID in Base. The calendar ID can be `primary`. Keep credential values out of logs and the workspace.
- Select the connected calendar when creating an event, then run **Sync**. Base imports changes, publishes single-event edits with revision checks, and asks before applying local deletions to the provider. Conflicts leave the Base and provider versions intact until you decide. Meetings with attendees and series are read-only. Google and CalDAV series use Base’s supported recurrence rules. Complex recurrence may display approximately.
- Google and CalDAV credentials are stored in Keychain on macOS. Set up credentials separately on each Mac. The browser and other desktop platforms retain ICS subscriptions.

**Settings → Account & sync** syncs selected workspaces with Supabase. Web page links open records already available to the viewer’s local workspace. A link grants no access and does not download private pages. See [account sync setup](SYNC.md).

## Bridge and MCP

Open **Settings → Integrations → Bridge & MCP**, choose whether the client may propose edits, then select **Start local service**. Copy the URL and token into your local MCP client’s Streamable HTTP configuration. Send `Authorization: Bearer <token>`. The URL is bound to `127.0.0.1` on a random port and uses MCP `2025-11-25`. Native clients can use an authenticated `POST` to the displayed `/mcp` endpoint. Browser origins are rejected.

| Tool | Arguments | Result |
| --- | --- | --- |
| `base_search` | `query` | Up to 30 matching task and readable page titles from the granted workspace |
| `base_get` | `type` (`task` or `page`), `id` | One record, with at most 6,000 characters of text |
| `base_events` | Optional `after` sequence | Recent workspace events and a cursor |
| `base_propose` | `kind`, `title`, optional `notes` or target `id` | Proposal awaiting review in Base |

Approved proposal kinds are `createTask`, `createPage`, and `updateTask` (rename). Approve or dismiss each proposal in Base. The client never applies an edit directly. Private and deleted pages are excluded. A token covers exactly the chosen workspace. The service holds one revocable grant at a time. It starts off on every launch.

For direct local integration, `POST /v1` accepts `{"operation":"base_search","arguments":{"query":"example"}}` with the same token and scopes. Subscribe with authenticated `GET /v1/events?after=0` (Server-Sent Events). New readable page/task writes and approval events appear in the stream. Base keeps a rolling local audit log of the last 200 events. Stop the service to revoke the token and discard any pending proposals.

## AI and finance

AI is disabled until you configure a provider under **Integrations** on macOS. Choose OpenAI, Anthropic, OpenRouter, Ollama, or a compatible chat-completions endpoint. Supply a model and your own key where required. Only the instruction and source text you submit are sent. Base shows an editable draft and saves it to a new page only after approval. Keys are kept in Keychain. Requests to hosted models may use the provider account’s quota.

In Finance → Accounts → Currency, use **Fetch rate** for an existing currency row to request a Frankfurter reference rate and date. Select **Apply rate** to store it. Only the currency pair is sent, and rates stay editable.

Protocol references include [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [Google Calendar API](https://developers.google.com/workspace/calendar/api/v3/reference), [CalDAV](https://www.rfc-editor.org/info/rfc4791/), and [Frankfurter](https://frankfurter.dev/).
