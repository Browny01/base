import { useEffect, useRef, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Archive, ArrowUpRight, Bookmark, FileText, FolderOpen, LibraryBig, Link2, Plus, Search, Shield, Upload } from "lucide-react";
import { Button, Dialog } from "@/design/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { isTauri } from "@/data/tauri";
import { createPage, createTask, savePageDoc, useData } from "@/data/store";
import { textToDoc } from "@/domain/doc";
import { navigate } from "@/state/ui";
import { clipRow, prepareConnectedCalendar, prepareImport, sources, type ImportRow, type Preview, type Source } from "./imports";
import "./memory.css";

type RecordRow = Omit<ImportRow, "body" | "position" | "files"> & { id: string; excerpt: string; evidence?: string; reviewAt?: number };
type Collection = { id: string; name: string; count: number };
type Summary = { collections: Collection[]; sources: { account: string; source: Source; count: number }[] };
type Thread = { item: RecordRow; context: RecordRow[]; total: number; files: { name: string; index: number }[]; collections: string[] };
type Access = { id: number; operation: string; record: string | null; collection: string; returned: number; at: number };
type Grant = { id: string; url: string; collection: string };
// Runs only when the user clicks the bookmark in their browser. It copies
// the active page URL, title and explicit text selection to the clipboard.
const clipBookmark = "javascript:" + encodeURIComponent("(async()=>{const value={type:'base-memory-clip',url:location.href,title:document.title,text:String(getSelection()).slice(0,50000)};try{await navigator.clipboard.writeText(JSON.stringify(value))}catch{prompt('Copy this clip into Base Memory',JSON.stringify(value))}})()");
const initialSummary: Summary = { collections: [], sources: [] };
const errorText = (err: unknown) => err instanceof Error ? err.message : String(err);
const displayDate = (stamp?: number | null) => stamp == null ? "" : new Date(stamp).toLocaleDateString(undefined, { dateStyle: "medium" });
const label = (source: Source) => sources[source] ?? source;

function citation(row: RecordRow) {
  return [`${label(row.source)} · ${row.title}`, row.author, displayDate(row.sentAt), `Base Memory ID ${row.id}`, row.url].filter(Boolean).join("\n");
}

export default function MemoryView({ scrollKey, record }: { scrollKey: string; record?: string }) {
  const workspace = useData((state) => state.activeWorkspaceId);
  return isTauri() && workspace ? <Library key={workspace} workspace={workspace} scrollKey={scrollKey} initialRecord={record} /> : <>
    <PaneHeader />
    <PaneBody scrollKey={scrollKey}><div className="memory-empty">
      <LibraryBig size={24} />
      <h2>Base Memory</h2>
      <p>{isTauri() ? "Open a workspace to use Memory." : "Open the Base desktop app to import and search your local library."}</p>
    </div></PaneBody>
  </>;
}

function Library({ workspace, scrollKey, initialRecord }: { workspace: string; scrollKey: string; initialRecord?: string }) {
  const [summary, setSummary] = useState(initialSummary);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<Source>();
  const [account, setAccount] = useState<string>();
  const [collection, setCollection] = useState<string>();
  const [author, setAuthor] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [results, setResults] = useState<RecordRow[]>([]);
  const [page, setPage] = useState(0);
  const [semantic, setSemantic] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const [selected, select] = useState(initialRecord);
  const [thread, setThread] = useState<Thread | null>(null);
  const [mode, setMode] = useState<"import" | "clip" | "collection" | "promote" | "access" | "link" | "remove" | "remove-source">();
  const [revision, setRevision] = useState(0);
  const [clip, setClip] = useState({ url: "", title: "", text: "" });
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [searching, setSearching] = useState(true);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const projects = useData((state) => state.tables.projects);
  useData((state) => state.versions.projects);
  const currentCollection = summary.collections.find((entry) => entry.id === collection);
  const call = <T,>(command: string, args: object = {}) => invoke<T>(command, { ...args, workspace });
  const refresh = () => setRevision((previous) => previous + 1);

  useEffect(() => {
    let live = true;
    void invoke<Summary>("memory_summary", { workspace }).then((info) => { if (live) setSummary(info); })
      .catch((err) => { if (live) setError(errorText(err)); });
    return () => { live = false; };
  }, [workspace, revision]);

  const activeQuery = semantic ? submitted : query;
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      setSearching(true);
      const midnight = (value: string, tomorrow = false) => {
        if (!value) return undefined;
        const date = new Date(value + "T00:00:00");
        if (tomorrow) date.setDate(date.getDate() + 1);
        return date.getTime();
      };
      const semanticSearch = semantic && activeQuery.trim();
      void invoke<RecordRow[]>(semanticSearch ? "memory_semantic" : "memory_search", { workspace, filters: {
        query: activeQuery, source, account, collection, author: author.trim() || undefined, start: midnight(start), end: midnight(end, true), offset: page * 50,
      } }).then((rows) => { if (live) setResults(rows); })
        .catch((err) => { if (live) { setResults([]); setError(errorText(err)); } })
        .finally(() => { if (live) setSearching(false); });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [workspace, activeQuery, source, account, collection, author, start, end, page, revision, semantic]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    void invoke<Thread>("memory_thread", { workspace, id: selected }).then((value) => { if (live) setThread(value); })
      .catch((err) => { if (live) { setThread(null); setError(errorText(err)); } });
    return () => { live = false; };
  }, [selected, workspace, revision]);

  function choose(id?: string) {
    if (id !== selected) setThread(null);
    select(id);
  }

  function filter(nextSource?: Source, nextAccount?: string, nextCollection?: string) {
    choose(); setSource(nextSource); setAccount(nextAccount); setCollection(nextCollection); setPage(0);
  }

  async function action(work: () => Promise<void>) {
    setBusy(true); setError(""); setStatus("");
    try { await work(); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  function close() { setMode(undefined); setError(""); }
  function open(value: NonNullable<typeof mode>) { setError(""); setStatus(""); setMode(value); }

  async function importRows(rows: ImportRow[]) {
    let added = 0;
    let processed = 0;
    let batch: ImportRow[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      added += await call<number>("memory_import", { rows: batch, collection });
      processed += batch.length;
      batch = [];
      bytes = 0;
    };
    try {
      for (const row of rows) {
        const size = row.body.length * 3 + (row.files ?? []).reduce((sum, file) => sum + file.data.length, 0);
        if (batch.length >= 150 || bytes + size > 14_000_000) await flush();
        batch.push(row);
        bytes += size;
      }
      await flush();
      close();
      setStatus(`${added.toLocaleString()} added · ${(processed - added).toLocaleString()} already in the library`);
      filter(undefined, undefined, collection);
      setQuery(""); setSubmitted(""); setAuthor(""); setStart(""); setEnd("");
    } catch (err) {
      throw new Error(`${added.toLocaleString()} added before import stopped. You can retry safely. ${errorText(err)}`);
    } finally { refresh(); }
  }

  const item = thread?.item;
  return <>
    <PaneHeader actions={<>
      <Button size="sm" onClick={() => open("access")}><Shield size={14} /> Agent access</Button>
      <Button size="sm" onClick={() => open("clip")}><Link2 size={14} /> Save a link</Button>
      <Button size="sm" variant="secondary" onClick={() => open("import")}><Upload size={14} /> Import</Button>
    </>} />
    <PaneBody scrollKey={scrollKey} className="memory-body">
      <div className="memory-layout" data-reading={!!item || undefined}>
        <aside className="memory-nav" aria-label="Memory sources and collections">
          <button className="memory-nav-item" aria-pressed={!source && !collection} onClick={() => filter()}><Archive size={15} /> All items</button>
          <button className="memory-nav-item" aria-pressed={source === "approved"} onClick={() => filter("approved")}><Bookmark size={15} /> Approved memories</button>
          <h3>Sources</h3>
          {summary.sources.filter((entry) => entry.source !== "approved").map((entry) =>
            <button key={entry.source + ":" + entry.account} className="memory-nav-item" aria-pressed={source === entry.source && account === entry.account} onClick={() => filter(entry.source, entry.account)}>
              <span className="grow truncate">{label(entry.source)}<span className="memory-account truncate">{entry.account}</span></span>
              <span className="faint tabular">{entry.count.toLocaleString()}</span>
            </button>)}
          <div className="memory-nav-head"><h3>Collections</h3><button className="memory-icon" aria-label="New collection" onClick={() => open("collection")}><Plus size={15} /></button></div>
          {summary.collections.map((entry) =>
            <button key={entry.id} className="memory-nav-item" aria-pressed={collection === entry.id} onClick={() => filter(undefined, undefined, entry.id)}>
              <FolderOpen size={15} /><span className="grow truncate">{entry.name}</span><span className="faint tabular">{entry.count}</span>
            </button>)}
        </aside>
        <section className="memory-results" aria-label="Memory search results">
          <div className="memory-search-box">
            <div className="memory-nav-head"><h2>{currentCollection?.name ?? (source ? label(source) : "Library")}</h2>
              {source && account && <Button size="sm" variant="ghost" onClick={() => open("remove-source")}>Remove source</Button>}
            </div>
            <form className="memory-query" onSubmit={(event) => { event.preventDefault(); setSubmitted(query); }}>
              <Search size={16} /><input ref={searchRef} className="input" type="search" aria-label="Search memory"
                placeholder={semantic ? "Search by meaning" : 'Search text or "an exact phrase"'} maxLength={120} value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
              {semantic && <Button type="submit" size="sm" disabled={!query.trim()}>Search</Button>}
            </form>
            <details className="memory-filters"><summary>Search filters</summary>
              <label>Person<input className="input" value={author} onChange={(event) => { setAuthor(event.target.value); setPage(0); }} /></label>
              <div className="memory-dates">
                <label>From<input className="input" type="date" value={start} onChange={(event) => { setStart(event.target.value); setPage(0); }} /></label>
                <label>Through<input className="input" type="date" value={end} onChange={(event) => { setEnd(event.target.value); setPage(0); }} /></label>
              </div>
            </details>
            <details className="memory-filters"><summary>Local semantic search</summary>
              <p className="faint">Optional. Uses embeddinggemma in Ollama on this computer. Indexing sends titles and up to 4,000 characters per item to the local model.</p>
              <label className="memory-check"><input type="checkbox" checked={semantic} onChange={(event) => { setSemantic(event.target.checked); setSubmitted(""); setPage(0); }} />Search by meaning</label>
              <Button size="sm" disabled={busy} onClick={() => void action(async () => {
                const result = await call<{ indexed: number; remaining: number }>("memory_index_semantic");
                setStatus(`${result.indexed} indexed · ${result.remaining} remaining`);
              })}>Index next 24 items</Button>
            </details>
          </div>
          {!mode && error && <p className="memory-notice" role="alert">{error}</p>}
          {status && <p className="memory-notice" role="status">{status}</p>}
          {!results.length && <div className="memory-empty">
            <LibraryBig size={21} />
            <p>{searching ? "Searching…" : (query || author || start || end) ? "No matching records." : "Nothing here yet."}</p>
            {!summary.sources.length && !searching && <Button size="sm" onClick={() => open("import")}>Import your first archive</Button>}
          </div>}
          <ul className="memory-result-list">
            {results.map((row) => <li key={row.id}>
              <button className="memory-result" aria-pressed={selected === row.id} onClick={() => choose(row.id)}>
                <span className="memory-result-meta"><span>{label(row.source)}</span><time>{displayDate(row.sentAt)}</time></span>
                <strong className="truncate">{row.title}</strong>
                <span className="memory-preview">{row.excerpt || (row.url ? "Saved link" : row.attachmentNames?.length ? "Attachment" : "")}</span>
              </button>
            </li>)}
          </ul>
          {(!semantic && (page > 0 || results.length === 50)) && <div className="memory-pagination">
            <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="faint">Page {page + 1}</span>
            <Button size="sm" disabled={results.length < 50} onClick={() => setPage(page + 1)}>Next</Button>
          </div>}
        </section>
        <section className="memory-reader" aria-label="Memory source detail">
          {!item ? <div className="memory-empty"><FileText size={21} /><p>{selected ? "Opening record…" : "Select a result to read it in context."}</p></div> : <>
            <div className="memory-reader-head">
              <div className="memory-result-meta"><span>{label(item.source)}</span><time>{displayDate(item.sentAt)}</time></div>
              <h2>{item.title}</h2>
              {item.author && <p className="faint">{item.author}</p>}
              <div className="memory-actions">
                <Button size="sm" onClick={() => choose()}>Back to results</Button>
                {item.source !== "approved" && <Button size="sm" onClick={() => open("promote")}>Promote to memory</Button>}
                <Button size="sm" onClick={() => open("link")}>Use in Base</Button>
                <Button size="sm" onClick={() => open("remove")}>Remove</Button>
              </div>
            </div>
            {item.evidence && <Button size="sm" onClick={() => choose(item.evidence!)}>Open original evidence</Button>}
            {item.reviewAt && <p className="memory-notice">Review on {displayDate(item.reviewAt)}</p>}
            <p className="memory-text">{item.excerpt || (item.url ? "This source contains a link." : "This source has no text.")}</p>
            {item.url && <a className="memory-link" href={item.url} target="_blank" rel="noreferrer noopener">Open original <ArrowUpRight size={13} /></a>}
            {!!item.attachmentNames?.length && <details className="memory-details"><summary>Attachments</summary>
              <ul>{item.attachmentNames.map((name, i) => <li key={i}>{name}</li>)}</ul>
              {thread.files.map((file) => <Button key={file.index} size="sm" disabled={busy} onClick={() => void action(async () => {
                const payload = await call<{ data: string; name: string }>("memory_file", { id: item.id, index: file.index });
                const bytes = Uint8Array.from(atob(payload.data), (char) => char.charCodeAt(0));
                const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
                const target = document.createElement("a");
                target.href = url; target.download = payload.name.replace(/[/\\]/g, "_"); target.click();
                setTimeout(() => URL.revokeObjectURL(url), 3000);
              })}>Download {file.name}</Button>)}
            </details>}
            {!!summary.collections.length && <details className="memory-details"><summary>Collection membership</summary>
              {summary.collections.map((entry) => <label key={entry.id} className="memory-check"><input type="checkbox" checked={thread.collections.includes(entry.id)} disabled={busy} onChange={(event) => {
                const include = event.target.checked;
                void action(async () => { await call("memory_membership", { id: item.id, collection: entry.id, include }); refresh(); });
              }} />{entry.name}</label>)}
            </details>}
            {!!thread.context.length && <div className="memory-context"><h3>Nearby in this thread</h3>
              {thread.total > thread.context.length + 1 && <p className="faint">Showing the nearest {thread.context.length} of {thread.total} records.</p>}
              {thread.context.map((row) => <button className="memory-context-item" key={row.id} onClick={() => choose(row.id)}>
                <span className="memory-result-meta"><span>{row.author || row.title}</span><time>{displayDate(row.sentAt)}</time></span>
                <span className="memory-preview">{row.excerpt}</span>
              </button>)}
            </div>}
          </>}
        </section>
      </div>
    </PaneBody>
    {mode === "import" && <ImportDialog close={close} busy={busy} error={error} run={action} save={importRows} collection={currentCollection?.name} />}
    {mode === "access" && <AccessDialog workspace={workspace} collections={summary.collections} close={close} />}
    {mode === "clip" && <FormDialog title="Save a link" close={close} busy={busy} error={error} submit="Save link" onSubmit={(data) => action(async () => {
      await importRows([await clipRow(String(data.get("url")), String(data.get("title")), String(data.get("text")))]);
      setClip({ url: "", title: "", text: "" });
    })}>
      <details className="memory-filters"><summary>Browser clipper</summary>
        <p className="faint">Save this snippet as the URL of a desktop browser bookmark. Click the bookmark on a page to copy its URL, title and your selection. Paste the clip here.</p>
        <label>Bookmark URL<textarea className="input" readOnly rows={2} value={clipBookmark} onFocus={(event) => event.target.select()} /></label>
        <label>Paste browser clip<textarea className="input" rows={2} onPaste={(event) => {
          try {
            const text = event.clipboardData.getData("text/plain");
            if (text.length > 320_000) throw new Error("Clip is too large.");
            const value = JSON.parse(text);
            if (value?.type !== "base-memory-clip" || typeof value.url !== "string" || typeof value.title !== "string" || typeof value.text !== "string") {
              throw new Error("This is not a Base browser clip.");
            }
            event.preventDefault();
            setClip({ url: value.url.slice(0, 4000), title: value.title.slice(0, 300), text: value.text.slice(0, 50000) });
            setError("");
          } catch (err) { setError(errorText(err)); }
        }} /></label>
      </details>
      <label>URL<input name="url" className="input" type="url" required placeholder="https://…" value={clip.url}
        onChange={(event) => setClip({ ...clip, url: event.target.value })} /></label>
      <label>Title<input name="title" className="input" maxLength={300} value={clip.title}
        onChange={(event) => setClip({ ...clip, title: event.target.value })} /></label>
      <label>Selected text or notes<textarea name="text" className="input" rows={5} maxLength={50000} value={clip.text}
        onChange={(event) => setClip({ ...clip, text: event.target.value })} /></label>
    </FormDialog>}
    {mode === "collection" && <FormDialog title="New collection" close={close} busy={busy} error={error} submit="Create collection" onSubmit={(data) => action(async () => {
      const id = await call<string>("memory_collection", { name: data.get("name") });
      filter(undefined, undefined, id); refresh(); close();
    })}><label>Name<input name="name" className="input" required maxLength={65} /></label></FormDialog>}
    {mode === "promote" && item && <FormDialog title="Promote to memory" close={close} busy={busy} error={error} submit="Approve memory" onSubmit={(data) => action(async () => {
      const raw = data.get("review");
      const reviewAt = raw ? new Date(String(raw) + "T00:00:00").getTime() : null;
      const id = await call<string>("memory_promote", { evidence: item.id, title: data.get("title"), body: data.get("body"), reviewAt });
      filter("approved"); choose(id); refresh(); close();
    })}>
      <p className="faint">Record what you want to carry forward. Base keeps the source link.</p>
      <label>Title<input name="title" className="input" defaultValue={item.title.slice(0, 150)} required maxLength={150} /></label>
      <label>Memory<textarea name="body" className="input" rows={6} required maxLength={6200} defaultValue={item.excerpt.slice(0, 2000)} /></label>
      <label>Review date<input name="review" className="input" type="date" /></label>
    </FormDialog>}
    {mode === "link" && item && <FormDialog title="Use this source in Base" close={close} busy={busy} error={error} submit="Create" onSubmit={(data) => action(async () => {
      if (useData.getState().activeWorkspaceId !== workspace) throw new Error("Return to the source’s workspace first.");
      const projectId = String(data.get("project") || "") || null;
      const title = String(data.get("title")).trim();
      if (!title) throw new Error("Enter a title.");
      const notes = citation(item) + (data.get("excerpt") ? "\n\n" + item.excerpt.slice(0, 3000) : "");
      if (data.get("kind") === "task") { createTask({ title, notes, projectId }); close(); setStatus("Task created with its source citation."); }
      else {
        const page = createPage({ title, projectId, journalKind: data.get("kind") === "decision" ? "decision" : undefined });
        const doc = textToDoc(notes);
        doc.content?.push({ type: "paragraph", content: [{ type: "text", text: "Open in Base Memory",
          marks: [{ type: "link", attrs: { href: "base-memory:" + item.id } }] }] });
        savePageDoc(page.id, doc);
        close();
        navigate({ kind: "page", id: page.id });
      }
    })}>
      <p className="faint">This creates a workspace item. Its citation and any excerpt you include can sync with that workspace.</p>
      <label>Title<input name="title" className="input" required defaultValue={item.title.slice(0, 150)} /></label>
      <label>Create a<select name="kind" className="input"><option value="page">Page</option><option value="task">Task</option><option value="decision">Decision note</option></select></label>
      <label>Project<select name="project" className="input"><option value="">None</option>
        {[...projects.values()].filter((project) => !project.deletedAt).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <label className="memory-check"><input name="excerpt" type="checkbox" /> Include this excerpt</label>
    </FormDialog>}
    {mode === "remove-source" && source && account && <FormDialog title="Remove imported source" close={close} busy={busy} error={error}
      submit="Remove source permanently" onSubmit={() => action(async () => {
        const count = await call<number>("memory_remove_source", { source, account });
        filter(); close(); refresh(); setStatus(`Removed ${count.toLocaleString()} source records and their derived memories.`);
      })}>
      <p>Remove every record from {label(source)} for “{account}”, including locally stored attachments and derived memories? This does not change the original service.</p>
    </FormDialog>}
    {mode === "remove" && item && <FormDialog title="Remove from Memory" close={close} busy={busy} error={error} submit="Remove permanently" onSubmit={() => action(async () => {
      await call("memory_remove", { id: item.id }); choose(); close(); refresh();
    })}><p>This removes this item, its attachments, and any approved memories based on it from the local library.</p></FormDialog>}
  </>;
}

function FormDialog({ title, close, busy, error, submit, onSubmit, children }: {
  title: string; close: () => void; busy: boolean; error: string; submit: string;
  onSubmit: (values: FormData) => Promise<void>; children: React.ReactNode;
}) {
  function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) void onSubmit(new FormData(event.currentTarget));
  }
  return <Dialog open onOpenChange={(value) => { if (!value && !busy) close(); }} title={title}>
    <form className="dialog-body memory-form" onSubmit={handle}>
      {children}
      {error && <p role="alert">{error}</p>}
      <div className="memory-actions"><Button type="button" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy} variant="secondary">{busy ? "Working…" : submit}</Button></div>
    </form>
  </Dialog>;
}

function ImportDialog({ close, busy, error, run, save, collection }: {
  close: () => void; busy: boolean; error: string; run: (work: () => Promise<void>) => Promise<void>;
  save: (rows: ImportRow[]) => Promise<void>; collection?: string;
}) {
  const [source, setSource] = useState<Source>("chatgpt");
  const [account, setAccount] = useState("");
  const [dayFirst, setDayFirst] = useState(true);
  const [preview, setPreview] = useState<Preview>();
  const [calendar, setCalendar] = useState("");
  const calendars = useData((state) => state.tables.calendars);
  useData((state) => state.versions.calendars);
  const connections = source === "calendar" ? [...calendars.values()].filter((entry) => entry.provider && !entry.deletedAt) : [];
  const file = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  function previewFiles(element: HTMLInputElement) {
    const files = [...(element.files ?? [])];
    element.value = "";
    if (!files.length) return;
    void run(async () => { setPreview(undefined); setPreview(await prepareImport(files, source, account, dayFirst)); });
  }
  return <Dialog open onOpenChange={(value) => { if (!value && !busy) close(); }} title="Import into Memory">
    <div className="dialog-body memory-form">
      {collection && <p className="memory-notice">Imported records will be added to “{collection}”. Clients with an active grant for this collection can read them.</p>}
      <label>Source<select className="input" value={source} disabled={busy} onChange={(event) => { setSource(event.target.value as Source); setPreview(undefined); }}>
        {Object.entries(sources).filter(([key]) => key !== "approved" && key !== "clip").map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      <label>Account label<input className="input" value={account} disabled={busy} maxLength={150} placeholder="Personal, work, or account name" onChange={(event) => { setAccount(event.target.value); setPreview(undefined); }} /></label>
      <p className="faint">Use the same account label when reimporting this source. Choose a new label for a different account.</p>
      {source === "whatsapp" && <label className="memory-check"><input type="checkbox" checked={dayFirst} disabled={busy} onChange={(event) => { setDayFirst(event.target.checked); setPreview(undefined); }} />Dates are day/month/year</label>}
      <input type="file" aria-label="Select files to preview" multiple hidden ref={file} onChange={(event) => previewFiles(event.currentTarget)} />
      <input type="file" aria-label="Select folder to preview" multiple hidden ref={(node) => { folder.current = node; node?.setAttribute("webkitdirectory", ""); }} onChange={(event) => previewFiles(event.currentTarget)} />
      <div className="memory-actions"><Button disabled={busy || !account.trim()} onClick={() => file.current?.click()}>Choose files</Button>
        <Button disabled={busy || !account.trim()} onClick={() => folder.current?.click()}>Choose folder</Button></div>
      {connections.length > 0 && <>
        <label>Connected calendar<select className="input" value={calendar} disabled={busy} onChange={(event) => { setCalendar(event.target.value); setPreview(undefined); }}>
          <option value="">Choose a calendar</option>
          {connections.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></label>
        <Button disabled={busy || !calendar || !account.trim()} onClick={() => void run(async () => {
          setPreview(undefined); setPreview(await prepareConnectedCalendar(calendar, account));
        })}>Preview connected calendar</Button>
      </>}
      {busy && <p role="status">Processing files…</p>}
      {preview && <div className="memory-import-report" role="status">
        <strong>{preview.rows.length.toLocaleString()} records ready</strong>
        <p>{preview.rows.filter((row) => row.body).length} with text · {preview.rows.filter((row) => row.url && !row.body).length} link-only · {preview.rows.reduce((total, row) => total + (row.files?.length ?? 0), 0)} attached files · {preview.skipped} skipped</p>
        {preview.warnings.length > 0 && <ul>{preview.warnings.slice(0, 15).map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <ul>{preview.rows.slice(0, 5).map((row, index) => <li key={index}>{row.title}</li>)}</ul>
      </div>}
      {error && <p role="alert">{error}</p>}
      <div className="memory-actions"><Button disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy || !preview?.rows.length} variant="secondary" onClick={() => void run(() => save(preview!.rows))}>Import to library</Button></div>
    </div>
  </Dialog>;
}

function AccessDialog({ workspace, collections, close }: { workspace: string; collections: Collection[]; close: () => void }) {
  const [collection, setCollection] = useState("");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [audit, setAudit] = useState<Access[]>([]);
  const [secret, setSecret] = useState<{ id: string; url: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const update = async () => {
    const result = await invoke<{ grants: Grant[]; audit: Access[] }>("memory_grants", { workspace });
    setGrants(result.grants); setAudit(result.audit);
  };
  useEffect(() => {
    let live = true;
    void invoke<{ grants: Grant[]; audit: Access[] }>("memory_grants", { workspace })
      .then((result) => { if (live) { setGrants(result.grants); setAudit(result.audit); } })
      .catch((err) => { if (live) setError(errorText(err)); });
    return () => { live = false; };
  }, [workspace]);
  async function run(operation: () => Promise<void>) {
    setBusy(true); setError("");
    try { await operation(); await update(); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(value) => { if (!value && !busy) close(); }} title="Memory agent access">
    <div className="dialog-body memory-form">
      <p>Grants give a local MCP client read-only access to one collection. The client can forward excerpts to its model. A grant stays active until revoked or Base quits.</p>
      <label>Collection<select className="input" value={collection} onChange={(event) => setCollection(event.target.value)}>
        <option value="">Choose an approved collection</option>
        {collections.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.count} records)</option>)}
      </select></label>
      <div className="memory-actions"><Button disabled={!collection || busy} variant="secondary" onClick={() => void run(async () => {
        setCopied(false);
        setSecret(await invoke("memory_grant", { workspace, collection }));
      })}>Grant read access</Button></div>
      {secret && <div className="memory-token">
        <p className="faint">Use this Streamable HTTP URL with a bearer token. The token is shown once.</p>
        <code>{secret.url}</code><code>{secret.token}</code>
        <Button size="sm" onClick={() => void run(async () => {
          await navigator.clipboard.writeText(secret.token); setCopied(true);
        })}>{copied ? "Copied" : "Copy token"}</Button>
      </div>}
      {grants.length > 0 && <div className="memory-grants">
        <h3>Active grants</h3>
        {grants.map((grant) => <div key={grant.id}><span>{collections.find((entry) => entry.id === grant.collection)?.name} · {grant.url}</span>
          <Button size="sm" disabled={busy} onClick={() => void run(async () => {
            await invoke("memory_revoke", { workspace, id: grant.id });
            if (secret?.id === grant.id) setSecret(undefined);
          })}>Revoke</Button></div>)}
      </div>}
      <div className="memory-actions"><Button size="sm" disabled={busy} onClick={() => void run(async () => {})}>Refresh access log</Button></div>
      {!!audit.length && <ul className="memory-audit">{audit.map((entry) => <li key={entry.id}>
        {new Date(entry.at * 1000).toLocaleString()} · {collections.find((item) => item.id === entry.collection)?.name ?? "Collection"} · {entry.operation} · {entry.returned} returned
      </li>)}</ul>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Dialog>;
}
