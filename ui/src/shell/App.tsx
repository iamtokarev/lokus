/** @part-of ui.shell */
import { type CSSProperties, lazy, type PointerEvent, Suspense, useCallback, useEffect, useMemo, useRef } from "react";

import { Backlinks } from "../features/backlinks/Backlinks";
import { FileTree } from "../features/file-tree/FileTree";
import { FileView } from "../features/files/FileView";
import { PluginView } from "../features/plugins/PluginView";
import { isPicture, PageHeader } from "../features/page-header/PageHeader";
import { SearchPalette } from "../features/search/SearchPalette";
import { Boundary } from "./Boundary";
import { fileMenu } from "./contextMenu";
import { formatKeys, runCommand } from "./commands";
import { Icon } from "./Icon";
import { Palette } from "./Palette";
import { WorkspaceSwitcher } from "./Switcher";
import { useStore } from "./store";
import {
  app,
  attachEditor,
  chooseVault,
  closeGraph,
  closeTab,
  createFolder,
  createNoteIn,
  createRow,
  getEditor,
  GRAPH_TAB,
  isNotePath, moveTab, openNote,
  reloadFromDisk,
  renameEntry,
  resolveImage,
  save,
  saveFile,
  setPanelWidth,
  setSidebarWidth,
  showGraph,
} from "./workspace";

// The graph is only loaded when someone opens it.
const GraphView = lazy(() => import("../features/graph/GraphView"));
const SettingsView = lazy(() => import("../features/settings/SettingsView"));
const DatabaseView = lazy(() => import("../features/database/DatabaseView"));
import { onboarding } from "../features/onboarding/onboarding";
import { Start } from "../features/onboarding/Start";

const Onboarding = lazy(() => import("../features/onboarding/Setup"));
const TasksBoard = lazy(() => import("../features/tasks/TasksBoard"));
const TaskProfile = lazy(() => import("../features/tasks/TaskProfile"));

const tabName = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "");

function Sidebar() {
  const tree = useStore(app, (s) => s.tree);
  const root = useStore(app, (s) => s.vault?.root);
  const active = useStore(app, (s) => s.view === "file" ? s.file : s.view === "note" ? s.active : null);
  const open = useStore(app, (s) => s.sidebar);
  const narrow = useStore(app, (s) => s.narrow);
  const revealTree = useCallback(() => app.set({ sidebar: true }), []);
  const newNoteIn = useCallback((folder: string) => void createNoteIn(folder), []);

  const startResize = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    document.body.classList.add("resizing");
    const move = (ev: globalThis.PointerEvent) => setSidebarWidth(ev.clientX);
    const stop = () => {
      document.body.classList.remove("resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  // On a narrow window the sidebar is an overlay, so choosing something puts it away.
  const act = (id: string) => {
    if (narrow) app.set({ sidebar: false });
    void runCommand(id);
  };
  const pick = (path: string) => {
    if (narrow) app.set({ sidebar: false });
    void openNote(path);
  };

  return (
    <aside className={`sidebar${open ? "" : " closed"}`} aria-hidden={!open}>
     <div className="sidebar-inner">
      <div className="sidebar-top" data-tauri-drag-region />
      <WorkspaceSwitcher />
      <div className="sidebar-actions">
        <button onClick={() => act("palette.notes")}>
          <Icon name="goto" />
          <span>Go to note</span>
          <kbd>{formatKeys("Mod-o")}</kbd>
        </button>
        <button onClick={() => act("search.open")}>
          <Icon name="search" />
          <span>Search in notes</span>
          <kbd>{formatKeys("Mod-Shift-f")}</kbd>
        </button>
        <button onClick={() => act("graph.toggle")}>
          <Icon name="graph" />
          <span>Graph</span>
          <kbd>{formatKeys("Mod-g")}</kbd>
        </button>
        <button onClick={() => act("tasks.open")}>
          <Icon name="board" />
          <span>Tasks</span>
          <kbd>{formatKeys("Mod-Shift-t")}</kbd>
        </button>
        <button onClick={() => act("note.new")}>
          <Icon name="compose" />
          <span>New note</span>
          <kbd>{formatKeys("Mod-n")}</kbd>
        </button>
      </div>
      <div className="sidebar-files">
        <span>Files</span>
        <button title="Collapse all folders" aria-label="Collapse all folders" onClick={() => void runCommand("tree.collapseAll")}>
          <Icon name="collapse" size={14} />
        </button>
      </div>
      <div className="sidebar-scroll">
        <FileTree
          key={root}
          root={root ?? ""}
          entries={tree}
          active={active}
          onOpen={pick}
          onNewNote={newNoteIn}
          onNewFolder={(path) => void createFolder(path)}
          onRename={(from, to) => renameEntry(from, to, root)}
          onReveal={revealTree}
        />
      </div>
      <SidebarFoot act={act} />
     </div>
      <div
        className="sidebar-resizer"
        title="Drag to resize, double-click to reset"
        onPointerDown={startResize}
        onDoubleClick={() => setSidebarWidth(248)}
      />
    </aside>
  );
}

/** The foot of the sidebar: the way to Settings. */
function SidebarFoot({ act }: { act(id: string): void }) {
  return (
    <div className="sidebar-foot">
      <button className="foot-row" onClick={() => act("settings.open")}>
        <span className="foot-icon">
          <Icon name="settings" />
        </span>
        <span className="foot-text">
          <span className="tree-name">Settings</span>
        </span>
      </button>
    </div>
  );
}

/** Drag a tab along the strip: it takes the place of each tab the pointer crosses. */
function dragTab(down: MouseEvent, path: string): void {
  let moved = false;
  const move = (e: MouseEvent) => {
    if (!moved && Math.abs(e.clientX - down.clientX) < 6) return;
    moved = true;
    document.body.classList.add("dragging-tab");
    const over = document.elementFromPoint(e.clientX, down.clientY)?.closest<HTMLElement>(".tab[data-tab]");
    const target = over?.dataset.tab;
    if (!over || !target || target === path) return;
    const { tabs } = app.get();
    const box = over.getBoundingClientRect();
    // Only past the middle of a neighbour, so two tabs of different widths do not swap back and forth.
    const after = tabs.indexOf(target) > tabs.indexOf(path);
    if (after ? e.clientX < box.left + box.width / 2 : e.clientX > box.left + box.width / 2) return;
    moveTab(path, after ? (tabs[tabs.indexOf(target) + 1] ?? null) : target);
  };
  const up = () => {
    document.body.classList.remove("dragging-tab");
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function Tabs() {
  const tabs = useStore(app, (s) => s.tabs);
  const active = useStore(app, (s) => s.active);
  const dirty = useStore(app, (s) => s.dirty);
  const sidebar = useStore(app, (s) => s.sidebar);
  const narrow = useStore(app, (s) => s.narrow);
  const view = useStore(app, (s) => s.view);
  const file = useStore(app, (s) => s.file);
  const icon = useStore(app, (s) => s.properties.icon);
  // A page's own icon is only known while it is the open note, so each tab remembers the last one seen.
  const icons = useRef<Record<string, string | undefined>>({});
  if (active) icons.current[active] = icon;
  const strip = useRef<HTMLDivElement>(null);
  const shown = view === "graph" ? GRAPH_TAB : view === "file" ? file : active;
  // The tab in front is never scrolled out of sight.
  useEffect(() => {
    // An end with tabs off it is marked, so the strip fades there.
    const ends = () => {
      const el = strip.current;
      if (!el) return;
      el.classList.toggle("more-left", el.scrollLeft > 1);
      el.classList.toggle("more-right", el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    const show = () => {
      strip.current?.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      ends();
    };
    show();
    strip.current?.addEventListener("scroll", ends, { passive: true });
    const el = strip.current;
    // A narrower window keeps it in sight too.
    const watch = new ResizeObserver(show);
    if (strip.current) watch.observe(strip.current);
    return () => {
      watch.disconnect();
      el?.removeEventListener("scroll", ends);
    };
  }, [shown, tabs.length]);
  return (
    <div className={`tabs${sidebar && !narrow ? "" : " inset"}`} data-tauri-drag-region>
      <button className="tab-toggle" title="Show or hide the sidebar" onClick={() => void runCommand("sidebar.toggle")}>
        <Icon name="sidebar" />
      </button>
      <div className="tab-strip" ref={strip} role="tablist" data-tauri-drag-region onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
      {tabs.map((path) => {
        const special = path === GRAPH_TAB;
        const front = path === GRAPH_TAB ? view === "graph" : (view === "note" && path === active) || (view === "file" && path === file);
        const name = path === GRAPH_TAB ? "Graph" : tabName(path);
        const open = () => (path === GRAPH_TAB ? showGraph() : void openNote(path));
        return (
        <div
          key={path}
          className={`tab${front ? " active" : ""}`}
          role="tab"
          aria-selected={front}
          data-tab={path}
          // The whole name, and its folder, for a tab too narrow to show it.
          title={special ? name : path.replace(/\.md$/i, "")}
          // One stop for the Tab key, on the tab in front; the arrows go along the strip.
          tabIndex={front || (!tabs.includes(shown ?? "") && path === tabs[0]) ? 0 : -1}
          onContextMenu={(e) => fileMenu(e, path, "tab")}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              const next = e.currentTarget[e.key === "ArrowRight" ? "nextElementSibling" : "previousElementSibling"];
              if (next instanceof HTMLElement) next.focus();
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              open();
            } else fileMenu(e, path, "tab");
          }}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            // The click leaves the keyboard in the note, the one on screen or the one coming forward.
            if (!special && view === "note" && active && isNotePath(path)) e.preventDefault();
            open();
            dragTab(e.nativeEvent, path);
          }}
        >
          {path === GRAPH_TAB ? (
            <Icon name="graph" size={14} />
          ) : !isNotePath(path) ? (
            <Icon name="file" size={14} />
          ) : isPicture(icons.current[path]) ? (
            <img className="tab-icon picture" src={resolveImage(icons.current[path], path) ?? ""} alt="" />
          ) : icons.current[path] ? (
            <span className="tab-icon">{icons.current[path]}</span>
          ) : (
            <Icon name="note" size={14} />
          )}
          <span className="tree-name">{name}</span>
          <button
            className={`tab-close${dirty[path] ? " dirty" : ""}`}
            title="Close"
            aria-label={`Close ${name}`}
            tabIndex={-1}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => (path === GRAPH_TAB ? closeGraph() : void closeTab(path))}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
        );
      })}
      </div>
      <button className="tab-new" title={`Open a note in a new tab (${formatKeys("Mod-t")})`} aria-label="New tab" onClick={() => void runCommand("tab.new")}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}

function Page() {
  const active = useStore(app, (s) => s.active);
  const properties = useStore(app, (s) => s.properties);
  const conflict = useStore(app, (s) => s.conflict);
  const view = useStore(app, (s) => s.view);
  const version = useStore(app, (s) => s.version);
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mount.current) attachEditor(mount.current);
  }, []);

  return (
    <div className={`page${properties.view === "tasks" ? " board-page" : ""}`} hidden={!active || view !== "note"}>
      {active && conflict === active && (
        <div className="banner">
          <span>This note changed on disk while you were editing it.</span>
          <button onClick={() => void reloadFromDisk(active)}>Use the version on disk</button>
          <button onClick={() => void save(active, true)}>Keep mine</button>
        </div>
      )}
      {active && properties.view !== "tasks" && (
        <PageHeader
          path={active}
          properties={properties}
          onRename={(name) => {
            const folder = active.includes("/") ? `${active.slice(0, active.lastIndexOf("/"))}/` : "";
            void renameEntry(active, `${folder}${name}.md`);
          }}
          onProperty={(key, value) => getEditor()?.setProperty(key, value)}
          resolveImage={resolveImage}
          saveImage={saveFile}
          onEnter={() => getEditor()?.view.focus()}
        />
      )}
      {active && (properties.view === "table" || properties.view === "board") && (
        <div className={properties.view === "board" ? "page-wide" : "page-column"}>
          <Boundary name="This view">
            <Suspense fallback={null}>
              <DatabaseView
                self={active}
                mode={properties.view}
                folder={(properties.source ?? (active.includes("/") ? active.slice(0, active.lastIndexOf("/")) : "")).replace(/^\/|\/$/g, "")}
                group={properties.group || "status"}
                order={(properties.order ?? "").replace(/^\[|\]$/g, "").split(",").map((s) => s.trim()).filter(Boolean)}
                version={version}
                onOpen={(p) => void openNote(p)}
                onNew={createRow}
              />
            </Suspense>
          </Boundary>
        </div>
      )}
      {active && properties.view === "tasks" && (
        <div className="page-bleed">
          <Boundary name="The task board">
            <Suspense fallback={null}>
              <TasksBoard version={version} onOpen={(p) => void openNote(p)} />
            </Suspense>
          </Boundary>
        </div>
      )}
      {active && properties.type === "task" && (
        <div className="page-column">
          <Boundary name="This task">
            <Suspense fallback={null}>
              <TaskProfile properties={properties} onProperty={(key, value) => getEditor()?.setProperty(key, value)} />
            </Suspense>
          </Boundary>
        </div>
      )}
      <div className="page-column">
        <div ref={mount} className="editor-mount" />
        {active && <Backlinks path={active} version={version} onOpen={(p) => void openNote(p)} />}
      </div>
    </div>
  );
}

/** The panel on the right: a plugin's view. */
function Panel() {
  const panel = useStore(app, (s) => s.panel);
  const width = useStore(app, (s) => s.panelWidth);
  if (!panel) return null;
  const startResize = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    document.body.classList.add("resizing");
    const move = (ev: globalThis.PointerEvent) => setPanelWidth(window.innerWidth - ev.clientX);
    const stop = () => {
      document.body.classList.remove("resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  return (
    <aside className="panel" style={{ width }}>
      <div className="panel-resizer" title="Drag to resize, double-click to reset" onPointerDown={startResize} onDoubleClick={() => setPanelWidth(360)} />
      <div className="panel-head" data-tauri-drag-region>
        <span className="tree-name">{panel.title}</span>
        <button className="panel-close" title="Close" onClick={() => app.set({ panel: null })}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <Boundary name={panel.title}>
        <PluginView plugin={panel.plugin} page={panel.page} />
      </Boundary>
    </aside>
  );
}

function Welcome() {
  const notice = useStore(app, (s) => s.notice);
  return (
    <div className="welcome" data-tauri-drag-region>
      <h1>Lokus</h1>
      <p>Your notes are plain Markdown files in a folder you choose.</p>
      <button className="primary" onClick={() => void chooseVault()}>
        Open a folder
      </button>
      {notice && <div className="toast" title="Click to dismiss" onClick={() => app.set({ notice: null })}>{notice}</div>}
    </div>
  );
}

/**
 * The whole window. The setup sits beside whatever is behind it, so it stays put (and keeps
 * what has been answered) when a folder opens underneath it.
 */
export function App() {
  const ready = useStore(app, (s) => s.ready);
  const vault = useStore(app, (s) => s.vault);
  const settings = useStore(app, (s) => s.settings);
  const settingsOpen = !!settings;
  const settingsFocus = useMemo(() => {
    if (!settingsOpen) return null;
    const element = document.activeElement;
    const selection = getSelection();
    if (!(element instanceof HTMLElement) || !element.isContentEditable || !selection?.anchorNode || !selection.focusNode ||
      !element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return { element, selection: null };
    // Offsets, not nodes: a table cell redraws its children whenever it loses or takes focus.
    const offset = (node: Node, end: number) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.setEnd(node, end);
      return range.toString().length;
    };
    const { active, view, vault } = app.get();
    return {
      element,
      selection: {
        anchor: offset(selection.anchorNode, selection.anchorOffset),
        focus: offset(selection.focusNode, selection.focusOffset),
        text: element.textContent ?? "",
        owned: () => {
          const now = app.get();
          return now.active === active && now.view === view && now.vault?.root === vault?.root;
        },
      },
    };
  }, [settingsOpen]);
  const onboardingOpen = useStore(onboarding, (s) => s.open);
  if (!ready) return <div className="welcome" data-tauri-drag-region />;
  return (
    <>
      {vault ? <Workspace /> : <Welcome />}
      {onboardingOpen && (
        <Suspense fallback={null}>
          <Onboarding />
        </Suspense>
      )}
      {settings && (
        <Boundary name="Settings">
          <Suspense fallback={null}>
            <SettingsView page={settings} returnFocus={settingsFocus} onPage={(page) => app.set({ settings: page })} onClose={() => app.set({ settings: null })} />
          </Suspense>
        </Boundary>
      )}
    </>
  );
}

function Workspace() {
  const active = useStore(app, (s) => s.active);
  const narrow = useStore(app, (s) => s.narrow);
  const sidebar = useStore(app, (s) => s.sidebar);
  const sidebarWidth = useStore(app, (s) => s.sidebarWidth);
  const palette = useStore(app, (s) => s.palette);
  const view = useStore(app, (s) => s.view);
  const file = useStore(app, (s) => s.file);
  const version = useStore(app, (s) => s.version);
  const open = useCallback((path: string) => void openNote(path), []);
  const settings = useStore(app, (s) => s.settings);
  const notice = useStore(app, (s) => s.notice);
  const noticeAction = useStore(app, (s) => s.noticeAction);

  return (
    <div className={`app${narrow ? " narrow" : ""}`} inert={!!settings} style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
      <Sidebar />
      {narrow && sidebar && <div className="scrim" onMouseDown={() => app.set({ sidebar: false })} />}
      <main className="main">
        <Tabs />
        <Page />
        {view === "graph" && (
          <Boundary name="The graph">
            <Suspense fallback={null}>
              <GraphView active={active} version={version} onOpen={open} />
            </Suspense>
          </Boundary>
        )}
        {view === "file" && file && (
          <Boundary name="This file">
            <FileView key={file} path={file} />
          </Boundary>
        )}
        {!active && view === "note" && <Start />}
      </main>
      <Panel />
      {palette === "search" && <SearchPalette onOpen={open} onClose={() => app.set({ palette: null })} />}
      {palette && palette !== "search" && <Palette key={palette} mode={palette} />}
      {notice && (
        <div className="toast" role="status" title="Click to dismiss" onClick={() => app.set({ notice: null, noticeAction: null })}>
          {notice}
          {noticeAction && (
            <button type="button" onClick={() => void runCommand(noticeAction.command)}>
              {noticeAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
