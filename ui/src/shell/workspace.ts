/** @part-of ui.shell */
import type { EditorState } from "@codemirror/state";

import {
  CoreError,
  currentVault,
  type Entry,
  type InstalledPlugin,
  type Eol,
  type Note,
  onIndexReady,
  onVaultChanged,
  onVaultClosed,
  onVaultOpened,
  openVault,
  openWeb,
  pickFolder,
  runCore,
  setWindowRoot,
  vaultFileUrl,
  type VaultInfo,
  revealFile,
} from "../bridge/core";
import { Editor } from "../editor/editor";
import { createStore } from "./store";
import { preferences } from "./preferences";

/** Everything the screens render from. Notes themselves live in the editor. */
export interface AppState {
  ready: boolean;
  vault: VaultInfo | null;
  tree: Entry[];
  tabs: string[];
  active: string | null;
  dirty: Record<string, boolean>;
  saves: Record<string, "unsaved" | "saving" | "saved" | "failed">;
  /** Frontmatter of the active note (icon, cover, …). */
  properties: Record<string, string>;
  /** A note that changed on disk while it had unsaved edits here. */
  conflict: string | null;
  palette: "commands" | "notes" | "search" | "headings" | "templates" | "trash" | "history" | "move" | null;
  /** The note or file "Move to…" is choosing a folder for. */
  moving: string | null;
  /** What the main area shows. */
  /** Which tab is showing: a note, or the graph (which sits in `tabs` as `GRAPH_TAB`). */
  view: "note" | "graph" | "file";
  /** The file showing when `view` is "file": a picture, a PDF, a CSV. It sits in `tabs` by its path. */
  file: string | null;
  /** The settings dialog, and which of its pages is showing; null when it is closed. */
  settings: string | null;
  /** What the panel on the right shows, if it is open. */
  panel: { kind: "plugin"; plugin: string; view: string; title: string; page: string } | null;
  plugins: InstalledPlugin[];
  /** Goes up whenever files or the index change; panels refetch on it. */
  version: number;
  sidebar: boolean;
  sidebarWidth: number;
  /** Width of the panel on the right. */
  panelWidth: number;
  /** The window is too narrow to keep the sidebar beside the note. */
  narrow: boolean;
  notice: string | null;
  /** One thing that can be done about the notice, by a named command. */
  noticeAction: { label: string; command: string } | null;
}

/** The graph's place in the tab strip, beside the notes. It is not a file. */
export const GRAPH_TAB = "lokus:graph";

export const app = createStore<AppState>({
  ready: false,
  vault: null,
  tree: [],
  tabs: [],
  active: null,
  dirty: {},
  saves: {},
  properties: {},
  conflict: null,
  palette: null,
  moving: null,
  view: "note",
  file: null,
  settings: null,
  panel: null,
  plugins: [],
  version: 0,
  sidebar: true,
  sidebarWidth: Number(localStorage.getItem("lokus.sidebarWidth")) || 248,
  panelWidth: Number(localStorage.getItem("lokus.panelWidth")) || 360,
  narrow: false,
  notice: null,
  noticeAction: null,
});

// First listener, so every later one already runs against the folder this window shows.
app.subscribe(() => setWindowRoot(app.get().vault?.root));

interface Session {
  root: string;
  state: EditorState;
  /** Editor text at the last read or save. */
  saved: string;
  eol: Eol;
  hash: string;
  saving?: Promise<void>;
  taskChanges?: () => boolean;
}

const SAVE_DELAY = 600;
const sessions = new Map<string, Session>();
const saveTimers = new Map<string, number>();
let editor: Editor | null = null;

export function getEditor(): Editor | null {
  return app.get().active ? editor : null;
}

const toEditor = (text: string) => text.replace(/\r\n?/g, "\n");

export function allFiles(entries: Entry[] = app.get().tree, out: string[] = []): string[] {
  for (const e of entries) {
    if (e.kind === "folder") allFiles(e.children ?? [], out);
    else out.push(e.path);
  }
  return out;
}

/** A path with its `.` and `..` steps taken, or null when it leaves the vault. */
function within(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") out.push(part);
    else if (!out.pop()) return null;
  }
  return out.join("/");
}

/**
 * Web images load as they are. A vault image is the file beside the note that names it (`from`; the
 * note in front when not said), then the file at that path from the top (unless the path climbs with
 * `../`), then the one file that ends with the path. Two files that could be meant are no answer: a wrong picture is worse than none.
 */
export function resolveImage(src: string, from?: string | null): string | null {
  if (/^(https?:|data:)/i.test(src)) return src;
  const { vault } = app.get();
  const active = from ?? app.get().active;
  if (!vault || /^[a-z]+:/i.test(src)) return null;
  let wanted = src;
  try {
    wanted = decodeURI(src);
  } catch {
    // keep the raw text
  }
  const folder = active?.includes("/") ? active.slice(0, active.lastIndexOf("/") + 1) : "";
  // `../` steps are walked from the note's folder; a path that climbs out of the vault is no file here.
  const beside = within(folder + wanted);
  // A note moved to another folder still says `../` as it did where it was; its picture is then the
  // file of the vault that ends with the rest of the path. Nothing outside the vault is ever looked at.
  const fromTop = within(wanted);
  wanted = fromTop ?? wanted.replace(/^(\.{1,2}\/)+/, "");
  const files = allFiles();
  const lower = wanted.toLowerCase();
  const ending = files.filter((f) => f.toLowerCase().endsWith(`/${lower}`) || f.toLowerCase() === lower);
  const found =
    files.find((f) => f === beside) ??
    (fromTop === null ? undefined : files.find((f) => f === fromTop)) ??
    (ending.length === 1 ? ending[0] : undefined);
  return found ? vaultFileUrl(vault.root, found) : null;
}

const MAX_ATTACHMENT = 25 * 1024 * 1024;

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Save a pasted or dropped file in an `attachments` folder beside the open note. */
export async function saveFile(file: File): Promise<string | null> {
  const { active } = app.get();
  const root = app.get().vault?.root;
  if (!active) return null;
  if (file.size > MAX_ATTACHMENT) {
    notify(`${file.name || "That file"} is larger than 25 MB`);
    return null;
  }
  const folder = active.includes("/") ? active.slice(0, active.lastIndexOf("/") + 1) : "";
  const now = new Date();
  const stamp = `${today().replace(/-/g, "")}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const extension = /\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? `.${file.type.split("/")[1] ?? "bin"}`;
  // A pasted screenshot arrives as "image.png"; give it a name that says when.
  const base = !file.name || /^image\.[a-z]+$/i.test(file.name) ? `Pasted image ${stamp}` : file.name.slice(0, file.name.length - extension.length).replace(/[\\/:*?"<>|#^[\]]/g, "-");
  const taken = new Set(allFiles());
  let name = `${base}${extension}`;
  for (let n = 2; taken.has(`${folder}attachments/${name}`); n++) name = `${base} ${n}${extension}`;
  try {
    await runCore("file.write", { path: `${folder}attachments/${name}`, base64: await toBase64(file) }, root);
    await refreshTree();
    return encodeURI(`attachments/${name}`);
  } catch (e) {
    report(e);
    return null;
  }
}

/** Say something in passing; `action` is one command offered beside it (a move's Undo). */
export function notify(message: string, action: { label: string; command: string } | null = null): void {
  app.set({ notice: message, noticeAction: action });
  // Long enough to read: four seconds (eight beside an action), and longer for more words. A click on it takes it away sooner.
  const shown = Math.max(action ? 8000 : 4000, message.length * 75);
  window.setTimeout(() => app.get().notice === message && app.set({ notice: null, noticeAction: null }), shown);
}

function report(e: unknown): void {
  notify(e instanceof Error ? e.message : String(e));
}

export function attachEditor(parent: HTMLElement): void {
  if (editor) {
    // The page went with its folder (the last workspace was left) and this is a new one: the editor moves onto it.
    if (editor.view.dom.parentElement !== parent) parent.appendChild(editor.view.dom);
    return;
  }
  editor = new Editor(parent, {
    onChange(text) {
      const path = app.get().active;
      const session = path ? sessions.get(path) : undefined;
      if (!path || !session) return;
      setDirty(path, Boolean(session.saving) || text !== session.saved);
      setSaveState(path, session.saving ? "saving" : text !== session.saved ? "unsaved" : "saved");
      syncProperties();
      if (text !== session.saved) scheduleSave(path);
    },
    onOpenLink: (target, newTab) => void openLink(target, newTab),
    resolveImage,
    loadNote,
    notePaths: () => allNotes(),
    saveFile,
    snippets: () => app.get().plugins.flatMap((p) => (p.enabled ? (p.manifest?.contributes.snippets ?? []) : [])),
    menuContext() {
      const { active: path, vault } = app.get();
      if (!path || !vault) return null;
      return {
        path,
        valid: () => {
          const now = app.get();
          return now.active === path && now.vault?.root === vault.root && now.view === "note" && !now.settings && !now.palette;
        },
        subscribe: app.subscribe,
      };
    },
  });
}

function setDirty(path: string, dirty: boolean): void {
  if (Boolean(app.get().dirty[path]) !== dirty) app.set((s) => ({ dirty: { ...s.dirty, [path]: dirty } }));
}

function setSaveState(path: string, state: AppState["saves"][string]): void {
  if (app.get().saves[path] !== state) app.set((s) => ({ saves: { ...s.saves, [path]: state } }));
}

function syncProperties(): void {
  const next = getEditor()?.properties() ?? {};
  if (JSON.stringify(next) !== JSON.stringify(app.get().properties)) app.set({ properties: next });
}

function textOf(path: string): string | null {
  if (path === app.get().active && editor) return editor.text;
  return sessions.get(path)?.state.doc.toString() ?? null;
}

function scheduleSave(path: string): void {
  window.clearTimeout(saveTimers.get(path));
  saveTimers.set(
    path,
    window.setTimeout(() => void save(path), SAVE_DELAY),
  );
}

/** Write a note if it has changes. `force` overwrites an outside edit. */
export async function save(path: string, force = false): Promise<void> {
  window.clearTimeout(saveTimers.get(path));
  const session = sessions.get(path);
  if (!session) return;
  while (session.saving) await session.saving;
  if (sessions.get(path) !== session) return;
  const text = textOf(path);
  if (text === null || (text === session.saved && !force)) return;
  setSaveState(path, "saving");
  session.saving = (async () => { try {
    const written = await runCore<{ hash: string }>("note.write", {
      path,
      text,
      eol: session.eol,
      expected_hash: force ? null : session.hash,
    }, session.root);
    if (sessions.get(path) !== session || app.get().vault?.root !== session.root) return;
    session.hash = written.hash;
    session.saved = text;
    setDirty(path, textOf(path) !== text);
    setSaveState(path, textOf(path) !== text ? "unsaved" : "saved");
    if (app.get().conflict === path) app.set({ conflict: null });
  } catch (e) {
    if (sessions.get(path) !== session || app.get().vault?.root !== session.root) return;
    setSaveState(path, "failed");
    if (e instanceof CoreError && e.code === "conflict") app.set({ conflict: path });
    else report(e);
  } })().finally(() => { session.saving = undefined; });
  await session.saving;
}

export async function saveAll(): Promise<void> {
  await Promise.all([...sessions.keys()].map((p) => save(p)));
}

/** Whether an open note holds text that is not on disk. */
export function unsaved(): boolean {
  return [...sessions.keys()].some(hasUnsaved);
}

export function hasUnsaved(path: string): boolean {
  const session = sessions.get(path);
  return Boolean(session && (session.taskChanges?.() || session.saving || textOf(path) !== session.saved));
}

/** Keep the board mounted while its existing inline writer holds a change. */
export function retainTaskChanges(path: string, root: string, pending: () => boolean): () => void {
  const session = sessions.get(path);
  if (!session || session.root !== root || app.get().vault?.root !== root) return () => {};
  session.taskChanges = pending;
  return () => { if (session.taskChanges === pending) session.taskChanges = undefined; };
}

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 420;
const NARROW = "(max-width: 760px)";

export function setPanelWidth(width: number): void {
  const clamped = Math.round(Math.min(760, Math.max(300, width)));
  localStorage.setItem("lokus.panelWidth", String(clamped));
  app.set({ panelWidth: clamped });
}

export function setSidebarWidth(width: number): void {
  const clamped = Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));
  localStorage.setItem("lokus.sidebarWidth", String(clamped));
  app.set({ sidebarWidth: clamped });
}

/** On a narrow window the sidebar closes and opens as an overlay instead. */
function watchWidth(): void {
  const query = window.matchMedia(NARROW);
  const apply = () => app.set({ narrow: query.matches, sidebar: !query.matches });
  query.addEventListener("change", apply);
  apply();
}

/** The folder on screen was closed for good, here or in another window: show the start page. */
function putAway(root: string): void {
  if (app.get().vault?.root !== root) return;
  sessions.clear();
  app.set({ vault: null, palette: null, moving: null, tree: [], tabs: [], view: "note", active: null, dirty: {}, saves: {}, properties: {}, conflict: null, settings: null });
}

export async function boot(): Promise<void> {
  watchWidth();
  watchTrail();
  onVaultChanged((paths) => void onDiskChange(paths));
  onIndexReady(() => app.set((s) => ({ version: s.version + 1 })));
  // Every window shows the same folder: when another window opens a different one, follow it.
  onVaultOpened((vault) => {
    if (!switching && app.get().ready && app.get().vault?.root !== vault.root) void enterVault(vault);
  });
  // A window holding a note that could not be saved keeps it on screen, so the words can still be copied out.
  onVaultClosed((root) => {
    if (!unsaved()) putAway(root);
  });
  const vault = await currentVault();
  app.set({ vault, ready: true });
  applyLayout();
  if (vault) await refreshTree();
}

/** Put on screen what the chosen layout says should be there: the sidebar or only the page. */
export function applyLayout(): void {
  if (app.get().narrow) return;
  app.set({ sidebar: preferences.get().layout !== "focused" });
}

/** This window is the one changing folder, so it does not also follow its own change. */
let switching = false;

async function enterVault(vault: VaultInfo): Promise<boolean> {
  if (unsaved()) {
    notify("Changes could not be saved. Keep this window open and retry before switching folders.");
    return false;
  }
  sessions.clear();
  // A box opened for the folder that was on screen (a move, a version, a template) is not left to act on this one.
  app.set({ vault, palette: null, moving: null, tabs: [], view: "note", active: null, dirty: {}, saves: {}, properties: {}, conflict: null });
  await refreshTree();
  return true;
}

/** `create` makes and opens a folder that does not exist yet, after this window has saved and flushed. */
export async function setVault(path: string, create?: () => Promise<VaultInfo>): Promise<void> {
  if (switching) return;
  const previous = app.get().vault;
  if (previous?.root === path) {
    switching = true;
    try {
      const current = await currentVault();
      if (current?.root === path) return;
      await openVault(path, current?.root);
    } finally {
      switching = false;
    }
    return;
  }
  await saveAll();
  if (switching || app.get().vault !== previous) return;
  if (unsaved()) return notify("Changes could not be saved. Retry before switching folders.");
  switching = true;
  try {
    const current = await currentVault();
    const next = create ? await create() : await openVault(path, current?.root === path ? current.root : previous?.root);
    if (!(await enterVault(next)) && previous) await openVault(previous.root, next.root);
  } finally {
    switching = false;
  }
}

export async function chooseVault(): Promise<void> {
  const path = await pickFolder();
  if (path) await setVault(path).catch(report);
}

export async function refreshTree(vault = app.get().vault): Promise<void> {
  if (!vault || app.get().vault !== vault) return;
  const tree = await runCore<Entry[]>("vault.tree", {}, vault.root);
  if (app.get().vault !== vault) return;
  app.set({ tree });
}

export function allNotes(entries: Entry[] = app.get().tree, out: string[] = []): string[] {
  for (const e of entries) {
    if (e.kind === "folder") allNotes(e.children ?? [], out);
    else if (e.kind === "note") out.push(e.path);
  }
  return out;
}

function show(path: string): void {
  const next = sessions.get(path);
  if (!editor || !next) return;
  const { active: previous, view } = app.get();
  if (previous && previous !== path && sessions.get(previous)?.taskChanges?.()) {
    return notify("Finish saving or cancel the failed task change before leaving this board.");
  }
  // The note already on screen keeps what was typed in it.
  if (previous !== path) {
    const leaving = editor.swap(next.state);
    const old = previous ? sessions.get(previous) : undefined;
    if (old) old.state = leaving;
  }
  app.set((s) => ({ active: path, view: "note", tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path] }));
  syncProperties();
  // A note that finishes opening while a palette is up leaves the keyboard in the palette's box:
  // taken away, the next keys were typed into the note.
  if (!app.get().palette) editor.view.focus();
  // Behind the graph or a file the page was hidden, and a hidden page cannot take the keyboard.
  if (view !== "note") enterNote();
}

/** Whether a path is a note; anything else in a vault is a file to look at, not to edit. */
export const isNotePath = (path: string) => /\.md$/i.test(path);

/** With the graph or a file in front, keys do not go on into the note underneath. */
function leaveNote(): void {
  const page = editor?.view.dom.closest(".page");
  const at = document.activeElement;
  if (at instanceof HTMLElement && page?.contains(at)) at.blur();
  // A click on a button leaves the cursor in the note, and keys follow the cursor.
  const cursor = window.getSelection();
  if (cursor?.anchorNode && page?.contains(cursor.anchorNode)) cursor.removeAllRanges();
}

/** A note back in front takes the keyboard again, once its page is showing. */
function enterNote(): void {
  const note = app.get().active;
  requestAnimationFrame(() => {
    // A note deleted meanwhile does not hand the keyboard to its neighbour.
    if (app.get().view !== "note" || !note || app.get().active !== note) return;
    // Someone typing in a field elsewhere (a rename, the palette) keeps it.
    const at = document.activeElement;
    if (at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
    editor?.view.focus();
  });
}

/** Show a file that is not a note (a picture, a PDF, a CSV) in its own tab. */
export function openFile(path: string): void {
  app.set((s) => ({ view: "file", file: path, tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path] }));
  leaveNote();
}

/** Bring a tab forward, whatever it holds. */
function go(tab: string): void {
  if (tab === GRAPH_TAB) showGraph();
  else if (isNotePath(tab)) show(tab);
  else openFile(tab);
}

export async function openNote(path: string): Promise<void> {
  const root = app.get().vault?.root;
  if (!root) return;
  if (!isNotePath(path)) return openFile(path);
  const active = app.get().active;
  if (active && active !== path && sessions.get(active)?.taskChanges?.()) {
    return notify("Finish saving or cancel the failed task change before leaving this board.");
  }
  // The editor mounts with the first render after a vault opens.
  for (let i = 0; !editor && i < 50; i++) await new Promise((r) => window.setTimeout(r, 20));
  if (!editor) return;
  try {
    if (!sessions.has(path)) {
      const note = await runCore<Note>("note.read", { path }, root);
      const text = toEditor(note.text);
      if (app.get().vault?.root !== root) return;
      sessions.set(path, { root, state: editor.createState(text, path), saved: text, eol: note.eol, hash: note.hash });
    }
    show(path);
  } catch (e) {
    report(e);
  }
}

export async function closeTab(path: string): Promise<void> {
  if (!isNotePath(path)) {
    const { tabs, file, view, active } = app.get();
    const rest = tabs.filter((t) => t !== path);
    if (view !== "file" || file !== path) return app.set({ tabs: rest });
    const next = rest[Math.min(tabs.indexOf(path), rest.length - 1)];
    app.set({ tabs: rest, file: null, view: "note" });
    // The note underneath is still loaded; any other tab is brought forward.
    if (next && next !== active) go(next);
    enterNote();
    return;
  }
  await save(path);
  if (hasUnsaved(path)) return notify("Changes could not be saved. Retry before closing this note.");
  const { tabs, active, view, file } = app.get();
  const rest = tabs.filter((t) => t !== path);
  sessions.delete(path);
  if (active !== path) {
    app.set({ tabs: rest });
    return;
  }
  // Under the graph or a file in front, the tab that takes the note's place is another note.
  const among = view === "note" ? tabs : tabs.filter(isNotePath);
  const from = among.filter((t) => t !== path);
  const next = from[Math.min(among.indexOf(path), from.length - 1)] ?? null;
  app.set({ tabs: rest, active: null, properties: {} });
  if (next) go(next);
  // The graph or a file in front of the note stays in front.
  if (view !== "note") {
    app.set({ view, file });
    leaveNote();
  }
}

/** Close every other tab, or only those to the right of this one. A note that cannot be saved stays. */
export async function closeTabs(keep: string, which: "others" | "right"): Promise<void> {
  const { tabs } = app.get();
  const at = tabs.indexOf(keep);
  if (at < 0) return;
  for (const tab of which === "right" ? tabs.slice(at + 1) : tabs.filter((t) => t !== keep)) {
    if (tab === GRAPH_TAB) closeGraph();
    else await closeTab(tab);
  }
}

/** Put a tab where another one is, as dragging it there does. */
export function moveTab(path: string, before: string | null): void {
  app.set((s) => {
    if (!s.tabs.includes(path) || path === before) return {};
    const rest = s.tabs.filter((t) => t !== path);
    const at = before === null ? -1 : rest.indexOf(before);
    rest.splice(at < 0 ? rest.length : at, 0, path);
    return { tabs: rest };
  });
}

/** The tab in front, whatever it holds. */
function front(s: AppState = app.get()): string | null {
  return s.view === "graph" ? GRAPH_TAB : s.view === "file" ? s.file : s.active;
}

/** Where this window has been, for Back and Forward, and the tabs closed in it, for reopening one. */
const trail = { back: [] as string[], forward: [] as string[], closed: [] as string[], at: null as string | null, stepping: false };
/** The tab that stood after each closed one, so a reopened tab goes back before it. */
const closedBefore = new Map<string, string | null>();

function watchTrail(): void {
  let tabs = app.get().tabs;
  let root = app.get().vault?.root;
  app.subscribe(() => {
    const s = app.get();
    // Another folder: where this window had been, and the tabs closed in it, were the last folder's notes.
    if (s.vault?.root !== root) {
      root = s.vault?.root;
      tabs = s.tabs;
      Object.assign(trail, { back: [], forward: [], closed: [], at: front(s) });
      closedBefore.clear();
      // The move made last was the last folder's too: nothing here to undo, and nothing again on the way back.
      forgetMove();
      return;
    }
    if (s.tabs !== tabs) {
      for (const gone of tabs) {
        if (s.tabs.includes(gone) || !isNotePath(gone)) continue;
        trail.closed.push(gone);
        closedBefore.set(gone, tabs.slice(tabs.indexOf(gone) + 1).find((t) => s.tabs.includes(t)) ?? null);
      }
      trail.closed = trail.closed.filter((p) => !s.tabs.includes(p)).slice(-20);
      tabs = s.tabs;
    }
    const now = front(s);
    if (now === trail.at) return;
    if (trail.at && !trail.stepping) {
      trail.back = [...trail.back, trail.at].slice(-50);
      trail.forward = [];
    }
    trail.at = now;
  });
}

function reach(tab: string): Promise<void> | void {
  if (tab === GRAPH_TAB) return showGraph();
  return openNote(tab);
}

/** Back to what was in front before (`by` -1), or forward again (1). Notes that are gone are skipped. */
export async function stepHistory(by: 1 | -1): Promise<void> {
  const from = by < 0 ? trail.back : trail.forward;
  const to = by < 0 ? trail.forward : trail.back;
  const files = new Set(allFiles());
  let next = from.pop();
  while (next && next !== GRAPH_TAB && !files.has(next)) next = from.pop();
  if (!next) return;
  const here = front();
  trail.stepping = true;
  try {
    await reach(next);
  } finally {
    trail.stepping = false;
  }
  if (here && front() !== here) to.push(here);
}

/** Open the tab closed last again, if its note is still there. */
export async function reopenTab(): Promise<void> {
  const files = new Set(allFiles());
  let last = trail.closed.pop();
  while (last && !files.has(last)) last = trail.closed.pop();
  if (!last) return notify("No closed tab to reopen.");
  await openNote(last);
  // Back where it stood, when the tab that was after it is still open; at the end otherwise.
  const before = closedBefore.get(last);
  closedBefore.delete(last);
  if (before && app.get().tabs.includes(before)) moveTab(last, before);
}

/** Go to the tab after the one showing (or before it), wrapping round at the ends. */
export function stepTab(by: 1 | -1): void {
  const { tabs, active, view } = app.get();
  if (tabs.length < 2) return;
  const at = tabs.indexOf(view === "graph" ? GRAPH_TAB : view === "file" ? (app.get().file ?? "") : (active ?? ""));
  const next = tabs[(at + by + tabs.length) % tabs.length];
  if (next === GRAPH_TAB) showGraph();
  else void openNote(next);
}

/** Open the graph as a tab, or bring its tab forward. */
export function showGraph(): void {
  app.set((s) => ({ view: "graph", tabs: s.tabs.includes(GRAPH_TAB) ? s.tabs : [...s.tabs, GRAPH_TAB] }));
  leaveNote();
}

/**
 * Close the graph's tab. In front, the note that was open underneath shows again; closed from
 * behind another tab (its menu), whatever is in front stays in front.
 */
export function closeGraph(): void {
  const front = app.get().view === "graph";
  app.set((s) => ({ view: front ? "note" : s.view, tabs: s.tabs.filter((t) => t !== GRAPH_TAB) }));
  if (front) enterNote();
}

function uniquePath(folder: string, base: string): string {
  const taken = new Set(allNotes().map((p) => p.toLowerCase()));
  const prefix = folder ? `${folder}/` : "";
  for (let n = 0; ; n++) {
    const candidate = `${prefix}${base}${n ? ` ${n + 1}` : ""}.md`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export async function createNote(name?: string): Promise<void> {
  const active = app.get().active;
  const folder = !name && active?.includes("/") ? active.slice(0, active.lastIndexOf("/")) : "";
  const path = name ? `${name.replace(/\.md$/i, "")}.md` : uniquePath(folder, "Untitled");
  const root = app.get().vault?.root;
  try {
    await runCore("note.create", { path, text: "" }, root);
    await refreshTree();
    await openNote(path);
  } catch (e) {
    report(e);
  }
}

/** Open the task board, making its note the first time. */
export async function openTasks(): Promise<void> {
  const path = "Tasks.md";
  const root = app.get().vault?.root;
  try {
    if (!allFiles().includes(path)) {
      await runCore("note.create", { path, text: "---\nview: tasks\n---\n" }, root);
      await refreshTree();
    }
    await openNote(path);
  } catch (e) {
    report(e);
  }
}

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** Open tabs follow a note or a folder to its new path, with what is still to be saved. */
function moveOpen(from: string, to: string): void {
  const moved = (p: string) => (under(p, from) ? to + p.slice(from.length) : p);
  for (const [path, session] of [...sessions]) {
    if (!under(path, from)) continue;
    sessions.delete(path);
    sessions.set(moved(path), session);
    // What the note draws from its own path (its pictures, a first heading that repeats its name) follows now.
    if (editor) session.state = editor.renamed(path === app.get().active ? editor.view.state : session.state, moved(path));
    if (!saveTimers.has(path)) continue;
    window.clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    scheduleSave(moved(path));
  }
  app.set((s) => ({
    tabs: s.tabs.map(moved),
    active: s.active ? moved(s.active) : null,
    file: s.file ? moved(s.file) : null,
    dirty: Object.fromEntries(Object.entries(s.dirty).map(([path, d]) => [moved(path), d])),
    saves: Object.fromEntries(Object.entries(s.saves).map(([path, state]) => [moved(path), state])),
  }));
}

/** Rename or move a note or a folder; open tabs follow it. */
export async function renameEntry(from: string, to: string, root?: string): Promise<boolean> {
  return from === to || (await rename(from, to, root)) !== false;
}

/**
 * The rename itself. False when nothing moved; else what the core says an undo is to be given,
 * null when it offers none. With `only`, nothing moves unless `from` still has that mark.
 */
async function rename(from: string, to: string, root?: string, only?: string): Promise<string | null | false> {
  const vault = app.get().vault;
  // A name typed for a file of the folder that was open then is not given to one of another.
  if (!vault || (root !== undefined && vault.root !== root)) return false;
  try {
    await saveAll();
    if (app.get().vault !== vault) return false;
    if (unsaved()) {
      notify("Changes could not be saved. Retry before renaming.");
      return false;
    }
    const done = await runCore<{ mark: string | null }>("note.rename", { from, to, only }, vault.root);
    if (app.get().vault !== vault) return false;
    forgetMove();
    moveOpen(from, to);
    await refreshTree(vault);
    return app.get().vault === vault && done.mark;
  } catch (e) {
    // The core's own words for a place it will not write to are not the user's.
    if (e instanceof Error && e.message.startsWith("path is outside the vault")) {
      notify(`“${to.slice(to.lastIndexOf("/") + 1).replace(/\.md$/i, "")}” cannot go there: that place is outside this vault or kept for the app's own files.`);
    } else if (only && e instanceof CoreError && e.code === "conflict") {
      notify("Not undone: the file is no longer the one that was moved. Nothing was changed.");
    } else report(e);
    return false;
  }
}

/** Move a note or a file into a folder ("" is the top of the vault), keeping its name. */
export async function moveEntry(path: string, folder: string, root?: string): Promise<boolean> {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const to = folder ? `${folder}/${name}` : name;
  if (to === path) return true;
  if (under(folder, path)) return false;
  if (allFiles().some((f) => f.toLowerCase() === to.toLowerCase())) {
    notify(`“${name.replace(/\.md$/i, "")}” is already in ${folder ? `“${folder}”` : "the top of the vault"}.`);
    return false;
  }
  const mark = await rename(path, to, root);
  if (mark === false) return false;
  // Undo is offered only when the core says this move can be undone.
  if (mark) lastMove = { from: path, to, root: app.get().vault?.root ?? "", mark };
  notify(`Moved to ${folder || "the top of the vault"}`, mark ? { label: "Undo", command: "note.undoMove" } : undefined);
  return true;
}

/** The move made last, until it is undone, another file is moved or renamed, or the vault changes. */
let lastMove: { from: string; to: string; root: string; mark: string } | null = null;

/** The last move can no longer be undone: its offer goes from the notice too. */
function forgetMove(): void {
  lastMove = null;
  if (app.get().noticeAction?.command === "note.undoMove") app.set({ notice: null, noticeAction: null });
}

/** What the core tells a file or folder by, apart from its path; null when it is not there. */
async function markOf(path: string, root: string): Promise<string | null> {
  return runCore<{ mark: string }>("note.mark", { path }, root).then((m) => m.mark, () => null);
}

export function canUndoMove(): boolean {
  return lastMove !== null && lastMove.root === app.get().vault?.root;
}

/** Put the thing moved last back where it was. Never over something that has taken its place since. */
export async function undoMove(): Promise<boolean> {
  const move = lastMove;
  const vault = app.get().vault;
  if (!move || !vault || move.root !== vault.root) return false;
  await refreshTree(vault);
  if (app.get().vault !== vault || lastMove !== move) return false;
  const name = move.from.slice(move.from.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  const home = move.from.includes("/") ? `in “${move.from.slice(0, move.from.lastIndexOf("/"))}”` : "at the top of the vault";
  const there = (path: string) => {
    const lower = path.toLowerCase();
    return [...allFiles(), ...allFolders()].some((f) => f.toLowerCase() === lower);
  };
  if (!there(move.to)) {
    lastMove = null;
    notify(`“${name}” is no longer where it was moved to, so the move was not undone.`);
    return false;
  }
  if (there(move.from)) {
    notify(`Not undone: there is now another “${name}” ${home}. Nothing was changed.`);
    return false;
  }
  // The same path is not the same file. Whether it is the one that was moved is the core's to
  // say, here for the words and again inside the rename itself.
  if ((await markOf(move.to, move.root)) !== move.mark) {
    if (lastMove === move) lastMove = null;
    notify(`Not undone: “${name}” is no longer the one that was moved; it was replaced, or written by another program. Nothing was changed.`);
    return false;
  }
  const back = (await rename(move.to, move.from, move.root, move.mark)) !== false;
  if (back) notify(`Moved back ${home.replace(/^(in|at) /, "to ")}`);
  return back;
}

/** Every folder of the vault, for choosing where a note goes. */
export function allFolders(entries: Entry[] = app.get().tree, out: string[] = []): string[] {
  for (const e of entries) {
    if (e.kind !== "folder") continue;
    out.push(e.path);
    allFolders(e.children ?? [], out);
  }
  return out;
}

/** A copy of a note beside it, with the same bytes, opened in its own tab. */
export async function duplicateNote(path: string): Promise<void> {
  const root = app.get().vault?.root;
  if (!root || !isNotePath(path)) return;
  try {
    await save(path);
    const note = await runCore<Note>("note.read", { path }, root);
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const copy = uniquePath(folder, `${path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "")} copy`);
    await runCore("note.create", { path: copy, text: note.text }, root);
    if (app.get().vault?.root !== root) return;
    await refreshTree();
    await openNote(copy);
  } catch (e) {
    report(e);
  }
}

/** Show a note or a file in Finder (the file manager elsewhere). */
export function revealInFinder(path: string): Promise<void> {
  return revealFile(path, app.get().vault?.root).catch(report);
}

/** Move a note or a folder to the vault trash; its tabs close. */
export async function deleteEntry(path: string): Promise<boolean> {
  const root = app.get().vault?.root;
  if (!root) return false;
  try {
    const opened = [...sessions.keys()].filter((p) => under(p, path));
    await Promise.all(opened.map((p) => save(p)));
    if (app.get().vault?.root !== root) return false;
    if (opened.some(hasUnsaved)) {
      notify("Changes could not be saved. Retry before moving this note to the trash.");
      return false;
    }
    await runCore("note.delete", { path }, root);
    if (app.get().vault?.root !== root) return true;
    for (const open of opened) {
      if (hasUnsaved(open)) continue;
      window.clearTimeout(saveTimers.get(open));
      sessions.delete(open);
    }
    // A trashed file that was in front gives its place to another tab.
    const { view, file } = app.get();
    if (view === "file" && file && under(file, path)) {
      // The rest of what was trashed goes first, so none of it is what comes forward.
      app.set((s) => ({ tabs: s.tabs.filter((t) => t === file || !under(t, path) || sessions.has(t)) }));
      await closeTab(file);
    }
    const { tabs, active } = app.get();
    const rest = tabs.filter((t) => !under(t, path) || sessions.has(t));
    const lostActive = Boolean(active && !rest.includes(active));
    app.set({ tabs: rest, ...(lostActive ? { active: null, properties: {} } : {}) });
    if (lostActive && rest.length) show(rest[rest.length - 1]);
    await refreshTree();
    notify("Moved to the vault trash");
    return true;
  } catch (e) {
    report(e);
    return false;
  }
}

export async function createFolder(path: string): Promise<void> {
  const root = app.get().vault?.root;
  try {
    await runCore("folder.create", { path }, root);
    await refreshTree();
  } catch (e) {
    report(e);
  }
}

/** A new note as a database row, optionally with one property set. It is not opened. */
export async function createRow(folder: string, key?: string, value?: string, name?: string): Promise<string | null> {
  const path = uniquePath(folder, name?.replace(/[\\/:]/g, "-").replace(/^\.+/, "").trim() || "Untitled");
  const root = app.get().vault?.root;
  try {
    await runCore("note.create", { path, text: "" }, root);
    if (key && value !== undefined) await runCore("props.set", { path, key, value }, root);
    await refreshTree();
    return path;
  } catch (e) {
    report(e);
    return null;
  }
}

export async function createNoteIn(folder: string): Promise<void> {
  const path = uniquePath(folder, "Untitled");
  const root = app.get().vault?.root;
  try {
    await runCore("note.create", { path, text: "" }, root);
    await refreshTree();
    await openNote(path);
  } catch (e) {
    report(e);
  }
}

/** The note a link's text points at: a full path wins, then the closest note with that name. */
function resolveNote(target: string): string | null {
  const wanted = target.replace(/[#^].*$/, "").replace(/\.md$/i, "").trim().toLowerCase();
  if (!wanted) return null;
  const strip = (p: string) => p.replace(/\.md$/i, "").toLowerCase();
  const notes = [...allNotes()].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  return notes.find((p) => strip(p) === wanted) ?? notes.find((p) => strip(p).split("/").pop() === wanted) ?? null;
}

/** Follow a `[[wiki link]]`; a link to a note that does not exist creates it. */
/**
 * Follow a link to a note. It takes the place of the note being read, as a link does in a
 * browser; with `newTab` it opens beside it instead. A note that is already open in another tab
 * is simply brought forward.
 */
export async function openLink(target: string, newTab = false): Promise<void> {
  if (target.startsWith("https://")) return openWeb(target);
  const match = resolveNote(target);
  const ref = /[#^].*$/.exec(target)?.[0];
  if (!match) return createNote(target.replace(/[#^].*$/, "").trim());
  const { active: from, tabs, view } = app.get();
  const replaces = !newTab && view === "note" && from !== null && from !== match && !tabs.includes(match);
  await openNote(match);
  if (replaces && from && app.get().active === match) {
    // The note that was being read gives its place in the tab strip to the one it linked to.
    await save(from);
    if (hasUnsaved(from)) return notify("The previous note stays open because its changes could not be saved.");
    sessions.delete(from);
    app.set((s) => ({ tabs: s.tabs.filter((t) => t !== match).map((t) => (t === from ? match : t)) }));
  }
  if (ref && app.get().active === match) editor?.reveal(ref);
}

const pad = (n: number) => String(n).padStart(2, "0");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Where daily notes and templates live. */
export const DAILY_FOLDER = "Daily";
export const TEMPLATE_FOLDER = "Templates";
/** The templates folder as the user spelled it (`templates` is the same folder on a Mac), else the usual name. */
export const templateFolder = () => allFolders().find((f) => f.toLowerCase() === TEMPLATE_FOLDER.toLowerCase()) ?? TEMPLATE_FOLDER;
const inTemplates = (path: string) => path.toLowerCase().startsWith(`${TEMPLATE_FOLDER.toLowerCase()}/`);

/** Fill in the few placeholders a template may use. */
function fillTemplate(text: string, title: string): string {
  const now = new Date();
  const values: Record<string, string> = { date: today(), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, title };
  return text.replace(/\{\{\s*(date|time|title)\s*\}\}/g, (_, key: string) => values[key]);
}

async function templateText(path: string | null, title: string, root: string | undefined): Promise<string> {
  if (!path) return "";
  const note = await runCore<Note>("note.read", { path }, root).catch(() => null);
  return note ? fillTemplate(note.text, title) : "";
}

/** Open today's note, creating it (from `Templates/Daily.md` if there is one) on first use. */
export async function openDailyNote(): Promise<void> {
  const path = `${DAILY_FOLDER}/${today()}.md`;
  const root = app.get().vault?.root;
  try {
    if (!allNotes().includes(path)) {
      const template = allNotes().find((p) => p.toLowerCase() === `${TEMPLATE_FOLDER}/daily.md`.toLowerCase()) ?? null;
      await runCore("note.create", { path, text: await templateText(template, today(), root) }, root);
      await refreshTree();
    }
    await openNote(path);
  } catch (e) {
    report(e);
  }
}

export const templates = () => allNotes().filter(inTemplates);

/** Start a new note with a template's text, beside the note that is open. */
export async function createFromTemplate(template: string): Promise<void> {
  const active = app.get().active;
  const folder = active?.includes("/") && !inTemplates(active) ? active.slice(0, active.lastIndexOf("/")) : "";
  const path = uniquePath(folder, "Untitled");
  const root = app.get().vault?.root;
  try {
    await runCore("note.create", { path, text: await templateText(template, "Untitled", root) }, root);
    await refreshTree();
    await openNote(path);
  } catch (e) {
    report(e);
  }
}

export interface NoteVersion {
  at: number;
  size: number;
}

/** Earlier versions of the open note, newest first. */
export async function versions(): Promise<NoteVersion[]> {
  const { active } = app.get();
  if (!active) return [];
  // Say why the list is empty when another folder is serving, rather than "no versions".
  return runCore<NoteVersion[]>("history.list", { path: active }, app.get().vault?.root).catch((e) => (report(e), []));
}

/** Bring back an earlier version of the open note. What it replaces becomes a version too. */
export async function restoreVersion(at: number): Promise<void> {
  const { active } = app.get();
  if (!active) return;
  const root = app.get().vault?.root;
  try {
    await save(active);
    await runCore("history.restore", { path: active, at }, root);
    notify("Restored. The text it replaced is in the history too.");
  } catch (e) {
    report(e);
  }
}

export interface TrashedFile {
  id: string;
  path: string;
  deleted_at: number;
}

export const trashed = () => runCore<TrashedFile[]>("trash.list", {}, app.get().vault?.root).catch((e): TrashedFile[] => (report(e), []));

export async function restoreFromTrash(id: string): Promise<void> {
  const root = app.get().vault?.root;
  try {
    const { path } = await runCore<{ path: string }>("trash.restore", { id }, root);
    await refreshTree();
    if (/\.md$/i.test(path)) await openNote(path);
    else notify(`Restored ${path}`);
  } catch (e) {
    report(e);
  }
}

async function loadNote(target: string): Promise<string | null> {
  const path = resolveNote(target);
  if (!path) return null;
  if (sessions.has(path)) return textOf(path);
  try {
    return toEditor((await runCore<Note>("note.read", { path }, app.get().vault?.root)).text);
  } catch {
    return null;
  }
}

async function onDiskChange(paths: string[]): Promise<void> {
  void refreshTree().catch(() => {});
  app.set((s) => ({ version: s.version + 1 }));
  for (const path of paths) {
    const session = sessions.get(path);
    if (!session) continue;
    const hash = session.hash;
    let note: Note;
    try {
      note = await runCore<Note>("note.read", { path }, session.root);
    } catch {
      continue; // removed or unreadable; the tab keeps what it has
    }
    if (sessions.get(path) !== session || app.get().vault?.root !== session.root || session.hash !== hash || session.saving) continue;
    if (note.hash === session.hash) continue; // our own save
    if (textOf(path) !== session.saved) {
      app.set({ conflict: path });
      continue;
    }
    const text = toEditor(note.text);
    Object.assign(session, { saved: text, eol: note.eol, hash: note.hash });
    if (path === app.get().active && editor) {
      editor.replaceText(text);
    } else if (editor) {
      session.state = editor.createState(text, path);
    }
  }
}

/** Throw away local edits and take what is on disk. */
export async function reloadFromDisk(path: string): Promise<void> {
  const session = sessions.get(path);
  if (!session || !editor) return;
  const before = textOf(path);
  const note = await runCore<Note>("note.read", { path }, session.root);
  if (sessions.get(path) !== session || app.get().vault?.root !== session.root || textOf(path) !== before) return;
  const text = toEditor(note.text);
  Object.assign(session, { saved: text, eol: note.eol, hash: note.hash });
  if (path === app.get().active) editor.replaceText(text);
  else session.state = editor.createState(text, path);
  setDirty(path, false);
  app.set({ conflict: null });
}
