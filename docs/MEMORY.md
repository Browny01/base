# Base Memory

Open **Memory** in the desktop sidebar. Add an import under a stable account label, check the preview, and confirm. You can use the same label to reimport an updated export. Records use their source identity, so reimporting an older archive neither duplicates records nor overwrites an existing item. For sources without IDs, Base uses a content-derived identity.

## What can be imported

| Source | Input and coverage |
| --- | --- |
| ChatGPT, Claude | Conversation JSON or ZIP containing conversation JSON. Visible text with source IDs, authors and timestamps. Media, tool events and inactive ChatGPT branches are excluded. |
| Apple Mail, Gmail, Outlook | MBOX, an Apple Mail export folder, or EML files. Message IDs and references group replies. Decodable MIME attachments up to 5 MB each are retained. Outlook PST and OLM must be converted to MBOX or EML first. |
| iMessage | A selected Messages print-to-PDF export, plain text, or a CSV with message text, sender, timestamp and optional conversation and message IDs. PDF and plain text import as transcripts. CSV preserves individual messages. Base does not open the live Messages database. |
| WhatsApp | Individual exported TXT or ZIP conversations with multiline message text. Set the date order in the preview. Recognized media files from a ZIP are retained as individual library items. |
| TikTok, YouTube, Instagram, X | Recognized JSON, CSV, HTML and X JSON-wrapped JS activity files inside an export or selected separately. Coverage depends on which post, like, favorite, save, and playlist records the export includes. Base parses X's JSON payload without executing scripts. |
| LinkedIn, Pinterest | Recognized post, save, message, reaction, board, and Pin records where formats support them. Link-only records stay links. |
| Notes, Calendar and files | Apple Notes Markdown or PDF, Markdown from Obsidian and Notion, ICS, text, HTML bookmarks or HTML notes, PDF, and supported media files. PDFs with a text layer are indexed locally. Scans require an existing text layer. |

Provider layouts vary. Try a sample export and use the preview to confirm coverage. A social archive may have only URLs or metadata for other people's content. Base does not download the referenced media or captions. Current import limits are 100 MB per selection after expansion, 5 MB per attached file, and 120 pages for PDF text extraction. Large archives can be imported in smaller parts.

For Google Calendar and CalDAV calendars already set up under **Settings → Integrations**, choose **Memory → Import → Calendar**, provide an account label, choose the connected calendar, and select **Preview connected calendar**. Base reads provider events on demand and saves them after you confirm. Keep the same label when refreshing. New or edited events create snapshots. Unchanged snapshots are skipped and earlier snapshots remain available as evidence. Other sources refresh from newer exports. Memory has no scheduled pulls.

## Search, review, and reuse

- Search words or a quoted phrase. Expand **Search filters** to narrow the sender or date range. Use the source list for account filters and collections for grouped research.
- Select a result to read its text and nearby thread entries. The reader displays the nearest 30 other messages for long threads. A source link opens the original URL when available.
- Use **Promote to memory** to approve a note with a source citation and optional review date. Use **Use in Base** to create a task, page or journal decision, optionally linked to a project. A Base page links back to the library record. Paste a full Base Memory ID into search to retrieve a cited record on the same device.
- **Save a link** can take a manually pasted URL and notes. Expand **Browser clipper** to install a bookmarklet in a desktop browser. It copies the current URL, title and selected text to the clipboard. Paste the clip into Base to review and save it. On pages that block bookmarklets, paste the URL and selection manually.

## Local semantics

Exact search uses SQLite FTS5 and works offline without a model. For meaning-based search, run Ollama locally with the `embeddinggemma` model installed. Expand **Local semantic search** and index items in batches of 24. Base submits the item title and the first 4,000 characters to the loopback service. The vectors are stored in the local library. Enable **Search by meaning** and submit a query to search the indexed records. Exact search remains available when Ollama is stopped. See the [Ollama embedding API](https://docs.ollama.com/api/embed).

## Agent access and storage

Create a collection and add only the records you want to expose. Choose **Agent access → Grant read access** for that collection. Configure the resulting local Streamable HTTP endpoint in a native MCP client with `Authorization: Bearer <token>`. `memory_search` returns up to 12 bounded, cited excerpts and `memory_read` returns one record subject to the same collection scope. Agent requests never execute text found in the library and cannot modify records or retrieve attachment bytes via MCP.

Tokens are tied to one local collection and disappear when Base quits. Revoke an active token from **Agent access**. The access log records the operation, collection, record ID for direct reads, and the count returned. A client that sends excerpts to a hosted model can transmit that text beyond the Mac.

Base keeps the library, attachments, index and access log in its own `memory.sqlite3` under the app's data directory. This file is separate from workspace exports and Supabase sync. It contains private records in readable form for the local OS user. To make a file-level copy, quit Base first. Creating a Base page or task from a result copies its citation and, if selected, the excerpt into the workspace, where normal workspace sync settings apply.
