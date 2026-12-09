import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Image } from "@tiptap/extension-image";
import { Unzip, UnzipInflate, strFromU8, strToU8, zipSync } from "fflate";
import { invoke } from "@tauri-apps/api/core";
import { docToText } from "@/domain/doc";
import { addDays, parseLocalDate } from "@/domain/dates";
import { newId } from "@/domain/ids";
import type { DocNode } from "@/domain/types";
import {
  addResourceFiles, createEvent, createMilestone, createPage, createPerson, createProject, createTask, createWorkspace, exportWorkspaceJson,
  flushWrites, importBackupJson, importCsv, importIcs, patchRecord, readSyncAttachment, saveAttachment, savePageDoc,
  storeSyncAttachment, switchWorkspace, type BackupFile,
} from "@/data/store";
import { attachmentIds } from "@/data/syncMerge";

const MB = 1024 * 1024;
const MAX_ARCHIVE = 200 * MB;
const MAX_FILE = 50 * MB;
const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif" };
const markdown = new MarkdownManager({ extensions: [StarterKit, TableKit, TaskList, TaskItem, Image] });
export type MigrationReport = { imported: number; warnings: string[] };
type SourceFile = { path: string; bytes: Uint8Array };

function safePath(path: string) {
  const parts = path.replaceAll("\\", "/").split("/");
  if (!parts[0] || /^[a-z]:/i.test(parts[0]) || /[\x00-\x1f]/.test(path) || parts.some((part) => part === "..")) return null;
  return parts.filter((part) => part && part !== ".").join("/") || null;
}

export function readArchive(bytes: Uint8Array, budget = MAX_ARCHIVE): SourceFile[] {
  if (bytes.length > MAX_ARCHIVE) throw new Error("ZIP exceeds 200 MB.");
  const files: SourceFile[] = [];
  const paths = new Set<string>();
  let total = 0;
  const unzip = new Unzip((file) => {
    if (file.name.endsWith("/")) return;
    const path = safePath(file.name);
    if (!path || paths.has(path)) throw new Error("ZIP contains an unsafe or duplicate path.");
    paths.add(path);
    if (paths.size > 10_000 || (file.originalSize ?? 0) > MAX_FILE) throw new Error("ZIP exceeds the import limits.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (error, data, final) => {
      if (error) throw error;
      size += data.length;
      total += data.length;
      if (size > MAX_FILE || total > budget) throw new Error("Expanded ZIP exceeds the import limits.");
      chunks.push(data);
      if (final) {
        const out = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
        files.push({ path, bytes: out });
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    unzip.push(bytes.subarray(offset, offset + 8192), offset + 8192 >= bytes.length);
  }
  if (!files.length || files.length !== paths.size) throw new Error("ZIP has no complete importable files.");
  return files;
}

const extension = (path: string) => path.split(".").at(-1)?.toLowerCase() ?? "";
const stem = (path: string) => path.split("/").at(-1)!.replace(/\.[^.]+$/, "").replace(/ [a-f0-9]{32}$/i, "");

function resolvedPath(from: string, target: string) {
  const clean = target.split(/[?#]/)[0]!;
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch { /* use literal path */ }
  if (/^\w+:|^\/\//.test(decoded)) return "";
  const parts = decoded.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of decoded.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function pageDoc(markdownText: string, find: (target: string) => { id: string; title: string } | undefined,
  image: (target: string) => string | undefined, warnings: string[]): DocNode {
  // Raw HTML is displayed as plain text to keep imported files inert.
  markdownText = markdownText.replace(/<(?=[!/?a-z])/gi, "&lt;");
  const parsed = markdown.parse(markdownText) as DocNode;
  const transform = (node: DocNode): DocNode[] => {
    if (node.type === "image") {
      const src = image(String(node.attrs?.src ?? ""));
      if (src) return [{ ...node, attrs: { ...node.attrs, src: "attachment:" + src } }];
      warnings.push("An image was unavailable or external and was replaced with its caption.");
      return [{ type: "paragraph", content: [{ type: "text", text: String(node.attrs?.alt || "Image") }] }];
    }
    if (node.type === "heading" && Number(node.attrs?.level) > 3) node = { ...node, attrs: { ...node.attrs, level: 3 } };
    if (node.type === "text" && node.text) {
      const href = node.marks?.find((mark) => mark.type === "link")?.attrs?.href;
      if (typeof href === "string") {
        const page = find(href);
        if (page) return [{ type: "wikiLink", attrs: { pageId: page.id, label: node.text } }];
        if (!/^https?:\/\/|^mailto:/i.test(href)) node = { ...node, marks: node.marks?.filter((mark) => mark.type !== "link") };
      }
      const out: DocNode[] = [];
      let cursor = 0;
      for (const match of node.text!.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)) {
        const page = find(match[1]!);
        if (!page) continue;
        if (match.index > cursor) out.push({ ...node, text: node.text!.slice(cursor, match.index) });
        out.push({ type: "wikiLink", attrs: { pageId: page.id, label: match[2] ?? page.title } });
        cursor = match.index + match[0].length;
      }
      if (!out.length) return [node];
      if (cursor < node.text!.length) out.push({ ...node, text: node.text!.slice(cursor) });
      return out;
    }
    return [{ ...node, content: node.content?.flatMap(transform) }];
  };
  return transform(parsed)[0]!;
}

function readCards(text: string) {
  const cards = text.replace(/\r?\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1);
  return cards.map((card) => {
    const fields = new Map<string, string>();
    for (const line of card.split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const key = line.slice(0, colon).split(";")[0]!.split(".").at(-1)!.toUpperCase();
      if (!fields.has(key)) fields.set(key, line.slice(colon + 1).replace(/\\([,;\\nN])/g, (_, char) => /n/i.test(char) ? "\n" : char));
    }
    return { name: fields.get("FN") || fields.get("N")?.split(";").reverse().filter(Boolean).join(" ") || "", email: fields.get("EMAIL") ?? "", phone: fields.get("TEL")?.replace(/^tel:/i, "") ?? "", role: fields.get("TITLE") ?? "", notes: fields.get("NOTE") ?? "" };
  });
}

export async function importFiles(files: readonly File[]): Promise<MigrationReport> {
  if (files.length > 10_000 || files.reduce((total, file) => total + file.size, 0) > MAX_ARCHIVE) throw new Error("Selection exceeds 10,000 files or 200 MB.");
  const report: MigrationReport = { imported: 0, warnings: [] };
  const inputs: SourceFile[] = [];
  let expanded = 0;
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (extension(file.name) === "zip") {
      const entries = readArchive(bytes, MAX_ARCHIVE - expanded);
      expanded += entries.reduce((sum, entry) => sum + entry.bytes.length, 0);
      inputs.push(...entries);
    } else {
      const path = safePath(file.webkitRelativePath || file.name);
      if (!path || bytes.length > MAX_FILE) throw new Error("A file exceeds the import limits or has an unsafe path.");
      inputs.push({ path, bytes });
    }
  }

  if (inputs.length > 10_000 || inputs.reduce((sum, file) => sum + file.bytes.length, 0) > MAX_ARCHIVE) {
    throw new Error("Expanded selection exceeds 10,000 files or 200 MB.");
  }
  if (new Set(inputs.map((file) => file.path)).size !== inputs.length) throw new Error("Selection contains duplicate paths.");
  for (const manifest of inputs.filter((file) => file.path === "base-workspace.json")) {
    const backup = JSON.parse(strFromU8(manifest.bytes)) as BackupFile;
    if (backup.format !== "base-backup" || !Array.isArray(backup.workspaces)) throw new Error("Invalid Base workspace archive.");
    const filesByPath = new Map(inputs.map((file) => [file.path, file.bytes]));
    const mimeByHash = JSON.parse(strFromU8(filesByPath.get("attachments.json") ?? strToU8("{}"))) as Record<string, string>;
    for (const snapshot of backup.workspaces) {
      for (const id of attachmentIds(snapshot)) {
        const bytes = filesByPath.get("attachments/" + id);
        if (bytes) await storeSyncAttachment(id, new Blob([bytes as BlobPart], { type: mimeByHash[id] ?? "application/octet-stream" }));
        else if (!await readSyncAttachment(id)) report.warnings.push(`Missing attachment ${id.slice(0, 12)}.`);
      }
    }
    report.imported += (await importBackupJson(strFromU8(manifest.bytes), "imported")).length;
    return report;
  }

  const notes = inputs.filter((file) => ["md", "markdown"].includes(extension(file.path)));
  const pages = new Map(notes.map(({ path }) => [path, { id: newId(), title: stem(path) }]));
  const assets = new Map<string, string>();
  const blobs: File[] = [];
  for (const file of inputs) {
    const ext = extension(file.path);
    if (["md", "markdown", "csv", "ics", "vcf", "json", "zip"].includes(ext)) continue;
    if (file.path.startsWith("__MACOSX/") || file.path.split("/").at(-1)?.startsWith(".")) continue;
    const name = file.path.split("/").at(-1)!;
    const blob = new File([file.bytes as BlobPart], name, { type: IMAGE_TYPES[ext] ?? "application/octet-stream" });
    if (IMAGE_TYPES[ext]) assets.set(file.path, await saveAttachment(blob));
    else blobs.push(blob);
  }
  if (blobs.length) report.imported += (await addResourceFiles(blobs)).added.length;
  const parentFor = (path: string): string | null => {
    const slash = path.lastIndexOf("/");
    if (slash < 1) return null;
    const folder = path.slice(0, slash);
    const exact = pages.get(folder + ".md") ?? pages.get(folder + ".markdown");
    if (exact) return exact.id;
    const parent = createPage({ title: stem(folder), parentId: parentFor(folder) });
    pages.set(folder + ".md", parent);
    return parent.id;
  };
  for (const { path, bytes } of notes) {
    const entry = pages.get(path)!;
    const text = strFromU8(bytes).replace(/^\uFEFF/, "");
    const doc = pageDoc(text, (target) => {
      const relative = resolvedPath(path, target);
      if (!relative) return;
      const exact = pages.get(relative) ?? pages.get(relative + ".md") ?? pages.get(relative + ".markdown");
      if (exact) return exact;
      const matching = [...pages.values()].filter((p) => p.title.toLowerCase() === stem(relative).toLowerCase());
      return matching.length === 1 ? matching[0] : undefined;
    }, (target) => assets.get(resolvedPath(path, target)), report.warnings);
    const created = createPage({ id: entry.id, title: entry.title, parentId: parentFor(path) });
    savePageDoc(created.id, doc);
    report.imported++;
  }
  const remainingImages = inputs.filter((file) => assets.has(file.path))
    .map((file) => new File([file.bytes as BlobPart], file.path.split("/").at(-1)!, { type: IMAGE_TYPES[extension(file.path)] }));
  if (remainingImages.length) report.imported += (await addResourceFiles(remainingImages)).added.length;

  for (const { path, bytes } of inputs) {
    const ext = extension(path);
    try {
      if (ext === "csv") report.imported += importCsv(strFromU8(bytes), { name: stem(path) }).count;
      if (ext === "ics") {
        const result = importIcs(strFromU8(bytes));
        report.imported += result.imported;
        report.warnings.push(...result.warnings.map((warning) => `${path}: ${warning}`));
      }
      if (ext === "vcf") {
        for (const person of readCards(strFromU8(bytes))) {
          if (!person.name) { report.warnings.push(`${path}: skipped a contact without a name.`); continue; }
          createPerson(person);
          report.imported++;
        }
      }
      if (ext === "json") {
        const doc = JSON.parse(strFromU8(bytes));
        if (doc.format === "base-backup" || doc.format === "base-workspace") report.imported += (await importBackupJson(strFromU8(bytes), "imported")).length;
        else if (Array.isArray(doc.wikiPages) || Array.isArray(doc.tasks)) await importLegacy([doc], report);
        else report.warnings.push(`${path}: unrecognized JSON format.`);
      }
      if (ext === "zip") report.warnings.push(`${path}: extract this nested ZIP and import it separately.`);
    } catch (error) { report.warnings.push(`${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (!report.imported && !report.warnings.length) report.warnings.push("No importable records were found.");
  await flushWrites();
  report.warnings = [...new Set(report.warnings)];
  return report;
}

type LegacyRecord = Record<string, unknown>;
const asText = (value: unknown) => typeof value === "string" ? value : "";
const rows = (value: unknown): LegacyRecord[] => Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : [];
function legacyText(value: unknown) {
  const source = asText(value);
  // Treat legacy HTML as inert text. Never attach it to the live document.
  const template = document.createElement("template");
  template.innerHTML = source;
  return template.content.textContent ?? "";
}

const dateField = (value: unknown) => {
  const date = asText(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) ? date : null;
};

async function importLegacy(documents: LegacyRecord[], report: MigrationReport) {
  for (const [index, doc] of documents.entries()) {
    const workspace = await createWorkspace(`Legacy Base ${index + 1}`);
    await switchWorkspace(workspace.id);
    const folders = new Map(rows(doc.wikiFolders).map((item) => [item.id, createPage({ title: asText(item.name) || "Folder" }).id]));
    const wiki = rows(doc.wikiPages).filter((item) => {
      if (item.locked) report.warnings.push("A locked legacy page was skipped.");
      return !item.locked;
    });
    const ids = new Map(wiki.map((item) => [item.id, newId()]));
    for (const item of wiki) {
      const body = [asText(item.description), ...rows(item.blocks).map((block) => legacyText(block.content ?? block.html ?? block.text ?? block.url ?? block.code))].filter(Boolean).join("\n\n");
      const page = createPage({ id: ids.get(item.id), title: asText(item.title) || "Untitled",
        parentId: ids.get(item.parentId) ?? folders.get(item.folderId) ?? null, fullWidth: item.fullWidth === true,
        deletedAt: Date.parse(asText(item.deletedAt)) || null });
      savePageDoc(page.id, pageDoc(body, () => undefined, () => undefined, report.warnings));
      report.imported++;
    }
    const projects = new Map(rows(doc.projects).map((project) => {
      const record = createProject({ name: asText(project.name || project.title) || "Untitled project" });
      if (project.archived === true) patchRecord("projects", record.id, { status: "paused" });
      if (project.description) {
        const page = createPage({ title: record.name + " brief", projectId: record.id });
        savePageDoc(page.id, pageDoc(legacyText(project.description), () => undefined, () => undefined, report.warnings));
        patchRecord("projects", record.id, { briefPageId: page.id });
      }
      return [project.id, record.id] as const;
    }));
    report.imported += projects.size;
    for (const item of rows(doc.milestones)) {
      const projectId = projects.get(item.projectId);
      if (!projectId) { report.warnings.push("A legacy milestone has no imported project."); continue; }
      const milestone = createMilestone(projectId, asText(item.title) || "Milestone", dateField(item.dueDate));
      if (item.status === "done") patchRecord("milestones", milestone.id, { completedAt: Date.parse(asText(item.createdAt)) || Date.now() });
      report.imported++;
    }
    const legacyTasks = rows(doc.tasks);
    const taskIds = new Map(legacyTasks.map((task) => [task.id, newId()]));
    for (const task of legacyTasks) {
      const done = task.completed === true || task.done === true || task.status === "done";
      const record = createTask({ id: taskIds.get(task.id), title: asText(task.title || task.text) || "Untitled task", notes: legacyText(task.description || task.notes),
        projectId: projects.get(task.projectId) ?? null, parentId: taskIds.get(task.parentTaskId) ?? null,
        dueDate: dateField(task.dueDate || task.date), status: done ? "done" : "todo",
        completedAt: done ? Date.parse(asText(task.completedAt)) || Date.now() : null });
      report.imported++;
      for (const sub of rows(task.subtasks)) {
        createTask({ title: asText(sub.title) || "Subtask", parentId: record.id, projectId: record.projectId,
          status: sub.done ? "done" : "todo", completedAt: sub.done ? record.completedAt ?? Date.now() : null });
        report.imported++;
      }
    }
    for (const item of rows(doc.calendarEvents)) {
      const date = dateField(item.startDate);
      if (!date) { report.warnings.push("A legacy event has an invalid start date."); continue; }
      const endDate = dateField(item.endDate) ?? date;
      const allDay = item.allDay === true;
      const startTime = /^\d{2}:\d{2}$/.test(asText(item.startTime)) ? asText(item.startTime) : "09:00";
      const endTime = /^\d{2}:\d{2}$/.test(asText(item.endTime)) ? asText(item.endTime) : "10:00";
      const start = allDay ? parseLocalDate(date).getTime() : Date.parse(`${date}T${startTime}:00`);
      const end = allDay ? parseLocalDate(addDays(endDate, 1)).getTime() : Date.parse(`${endDate}T${endTime}:00`);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) { report.warnings.push("A legacy event has an invalid duration."); continue; }
      createEvent({ start, end, allDay, date: allDay ? date : null, endDate: allDay ? endDate : null,
        title: asText(item.title) || "Untitled event", notes: [asText(item.location), asText(item.notes)].filter(Boolean).join("\n") });
      if (item.repeat && item.repeat !== "none") report.warnings.push("Legacy repeating events were imported as single events.");
      report.imported++;
    }
    for (const note of [...rows(doc.projectNotes), ...rows(doc.schoolNotes), ...rows(doc.projectDocuments)]) {
      const page = createPage({ title: asText(note.title || note.name) || "Imported note", projectId: projects.get(note.projectId) ?? null });
      savePageDoc(page.id, pageDoc(legacyText(note.content || note.body || note.text), () => undefined, () => undefined, report.warnings));
      report.imported++;
    }
    const converted = new Set(["wikiFolders", "wikiPages", "projects", "tasks", "projectNotes", "schoolNotes", "projectDocuments", "milestones", "calendarEvents"]);
    for (const [name, records] of Object.entries(doc)) {
      if (converted.has(name) || !Array.isArray(records) || !records.length) continue;
      report.warnings.push(`Legacy ${name}: ${records.length} records require manual migration.`);
    }
    if (doc.omitted && typeof doc.omitted === "object") {
      for (const [name, count] of Object.entries(doc.omitted)) {
        if (typeof count === "number" && count > 0) report.warnings.push(`Legacy ${name}: ${count} records require manual migration.`);
      }
    }
    report.warnings.push("Legacy rich blocks were flattened to text. Credentials and locked pages were excluded.");
  }
  await flushWrites();
}

export async function importLegacyDesktop(): Promise<MigrationReport> {
  const documents = await invoke<LegacyRecord[]>("legacy_workspace_documents");
  const report: MigrationReport = { imported: 0, warnings: [] };
  await importLegacy(documents, report);
  return report;
}

export async function exportPackage(): Promise<Blob> {
  const raw = await exportWorkspaceJson();
  const backup = JSON.parse(raw) as BackupFile;
  const archive: Record<string, Uint8Array> = { "base-workspace.json": strToU8(raw) };
  const mime: Record<string, string> = {};
  let total = archive["base-workspace.json"]!.length;
  for (const snapshot of backup.workspaces) {
    for (const page of snapshot.pages ?? []) {
      if (page.deletedAt) continue;
      const title = page.title.replace(/[^\p{L}\p{N} ._-]+/gu, "_").slice(0, 100) || "Untitled";
      let body = page.content;
      try { body = page.doc ? markdown.serialize(page.doc) || docToText(page.doc) : page.content; }
      catch { body = page.content; }
      const bytes = strToU8(`# ${page.title.replaceAll("\n", " ")}\n\n${body}\n`);
      archive[`Markdown/${title}-${page.id}.md`] = bytes;
      total += bytes.length;
    }
    for (const id of attachmentIds(snapshot)) {
      if (mime[id]) continue;
      const file = await readSyncAttachment(id);
      if (!file) throw new Error(`Attachment ${id.slice(0, 12)} is missing. Recover it before exporting.`);
      mime[id] = file.mime;
      archive["attachments/" + id] = file.bytes;
      total += file.bytes.length;
      if (file.bytes.length > MAX_FILE) throw new Error("A file exceeds the portable archive’s 50 MB per-file limit.");
    }
  }
  if (total > MAX_ARCHIVE || Object.values(archive).some((file) => file.length > MAX_FILE)) throw new Error("Workspace exceeds the portable archive’s size limits.");
  archive["attachments.json"] = strToU8(JSON.stringify(mime));
  return new Blob([zipSync(archive, { level: 3 }) as BlobPart], { type: "application/zip" });
}
