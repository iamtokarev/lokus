# Folio design

One living document. It describes the system as it is designed today and is edited in place;
there are no amendments. Why a choice was made, and who made it, is in
[`decisions.md`](./decisions.md).

Status words used below: **built** (in this branch and runnable), **building** (the current
slice), **planned** (designed, no code).

## 1. Goal

A notes app for one person, on one computer, that feels like Obsidian and Notion together: plain
markdown files on your disk, a fast live-preview editor, tasks, and plugins to make it your own.
Local only: there is no account, no server and no sync, and nothing leaves the computer. Light
and quick, without giving up features or UX to get there.

Folio is a fork of Lokus. The app is called Folio everywhere a person sees a name; the code keeps
Lokus's internal names (`lokus-core`, `lokus-cli` and its `lokus` binary, the `.lokus` folder,
the `lokus` object plugins get, `lokus-plugin://`), so a folder and its plugins work in both.

This is a ground-up rewrite. The previous app is kept at tag `v1-legacy` for reference only;
none of its code is carried over.

## 2. Stack

| Layer | Choice | Why |
|---|---|---|
| Shell | Tauri 2 | One Rust codebase for macOS, Windows and Linux; uses the system webview |
| Logic | Pure-Rust `lokus-core` | Files, index, search, links and tasks live here; no Tauri and no networking inside it |
| UI | React + TypeScript | A view layer only: it renders and sends commands |
| Editor | CodeMirror 6 | The markdown text is the document, so saving cannot corrupt a file; gives live preview |

## 3. Repo layout

```text
crates/
  lokus-core/     vault, commands, index, search, links, tasks, plugins, watcher
  lokus-cli/      the `lokus` binary: run core commands on a real vault
apps/
  desktop/        Tauri shell: thin, forwards commands, owns windows and the dev channel
ui/src/
  bridge/         the only code that calls Rust or the operating system
  shell/          layout, tabs, command palette, quick switcher, tokens
  editor/         CodeMirror extensions
  features/       one folder per feature (file-tree, page-header, tasks, ...)
checks/           the scripts that enforce the hard rules
docs/             this file, the plugin guide and the decision log
parts.json        which part owns which folder; MAP.md is generated from it
```

## 4. Data pipeline

1. The editor holds the note's text.
2. The core writes it atomically (temp file, then rename) shortly after a change.
3. The core updates the search index and the link and backlink index.
4. A watcher reports changes made outside the app, and the open note takes them in.

The vault is plain markdown. Page cover, icon and properties live in YAML frontmatter, so a note
is still a normal file in any other editor. App state lives in `.lokus/` inside the vault.

Everything in the folder is shown, dot-folders and dot-files too (`.notes/`, `.obsidian/`,
`.gitignore`): in the sidebar, search, links, tags and the watcher. Left out are only `.lokus/`
(Lokus's own state), `.git/` (git's internals), `.DS_Store` and a save's half-written temp file
(`vault::is_not_shown`, one place).

## 5. Commands, and how we test

Every feature is a named command with JSON in and JSON out: `note.create`, `vault.tree`,
`editor.toggleBold`, `tasks.record`. The same commands power the command palette, keyboard
shortcuts and plugins.

- **Core commands** are registered in `lokus-core`. The Tauri shell exposes a single `run`
  entry that forwards to that registry.
- **UI commands** (editor and shell actions) are registered in the UI.
- **Desktop menus** present those same registered commands, not separate implementations.
  On macOS, Lokus → Settings… uses Command-comma, after About and before Services. On Windows
  and Linux, Settings is in Edit, Quit in File, and About in Help; Mac-only app items are absent.
  File offers New Note, Today's Note, New Note from Template, New Window, Open Vault, Save,
  Close Tab and Close Window. Edit keeps system clipboard actions and adds search
  across notes. Format offers the existing marks, link, headings and normal text. View offers
  the command palette, note/heading navigation, sidebar and graph; Window adds next
  and previous tab to the supported system window controls. Predefined Undo/Redo and Fullscreen
  appear only on macOS; Minimize/Maximize appear on macOS and Windows, not Linux, following
  [Tauri's platform support](https://docs.rs/tauri/latest/tauri/menu/struct.PredefinedMenuItem.html).
  Ordinary editing shortcuts still belong to the focused editor or input on every platform.
  Unbuilt actions (such as print/export) and a
  new folder prompt are not advertised; folder creation remains in the file tree.
  Commands are sent only to the focused window. Unavailable items stay visible but disabled:
  workspace commands need a vault and no dialog, note commands need a visible note, tab
  navigation needs multiple tabs, and Format needs focus in the visible note's text editor
  (not another input or frame). The bridge checks again before running a command. Native menu
  accelerators own their shortcuts, so the UI and CodeMirror do not execute them a second time.
  macOS Control-Tab/Control-Shift-Tab run through the same UI command route while cancelling the
  native default, because WebKit otherwise consumes them for focus navigation.
  Settings opens even without a vault, focuses its controls, keeps Tab within the dialog and
  makes the workspace behind it inert. Dismissal restores the previous focus.
  When opened over a still-valid command menu, Settings first dismisses it and restores its
  captured target, so that target becomes the return focus. Invalidated targets are not restored.
  Editor commands reject a note hidden by Graph, a file
  viewer or Settings. Native menu actions send a command ID, not a captured note path;
  formatting targets the currently focused visible note at execution. Context callers can
  supply an optional captured `path` to mark, heading and link commands; a mismatch with the
  current note is rejected instead of editing that different note.
  Menus never substitute note formatting for system clipboard operations.
  Placement follows [Apple's menu-bar guidance](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar)
  ([readable HIG text](https://appstoreguidelines.com/human-interface-guidelines/version/17/the-menu-bar/))
  and [Tauri's native-menu platform behavior](https://v2.tauri.app/learn/window-menu/).
- **`lokus` CLI** runs any core command against a real vault:
  `lokus note.read --vault ~/notes '{"path":"Welcome.md"}'`.
- **Dev channel** (debug builds only): a unix socket in the running app that runs any command,
  core or UI, and returns the real result.

Testing is running real commands on real files and checking the real result, plus a small set of
scripted flows. We do not write piles of generated unit tests. The one always-on check is
fidelity: `vault.fidelity` reads and rewrites every note in a deliberately nasty fixture vault
and fails unless every file is byte-identical.

## 5b. Everyday features (built)

Small things that make it a daily driver, all plain commands over plain files:

- **Right-click menus:** every surface that shows a thing has one menu, drawn by the shared
  `ui/src/shell/contextMenu.ts` (`openMenu`), and every item in it is a registered command sent
  the captured thing and the folder that was open, never the current selection. A note or file
  has the same menu wherever it is shown (`fileMenu`): Open (Close tab, Close others and Close
  to the right on a tab), Open in new tab, Reveal in sidebar, Rename, Move to…, Duplicate
  (notes), Copy link (notes), Show in Finder, Move to trash. A picture in a note offers Edit picture link and Copy picture address. That
  covers sidebar files, tabs, the file viewer and linked mentions. A sidebar
  folder and the sidebar's empty space offer New note and New folder there; a folder adds Rename
  and Move to trash. A link in a note offers Open link, Open in new tab and Copy link; tables and task cards keep the menus described with them.
  Right-click, the Menu key or Shift+F10 opens it (in a note, for the link the caret is in);
  arrows, Home, End, Enter and Space work it; Escape or Tab closes it and puts focus back. The
  thing stays outlined while its menu is open. The menu closes, and its command is not run, when
  the thing leaves the screen, another folder opens or Settings opens; each command checks the
  folder again itself, and Rename typed for one folder's file is refused once another folder is
  open. Rename from any surface is the sidebar's inline rename (`tree.rename`), so a name is
  only ever changed inside the open folder. Text being written (the note's own text, text boxes,
  selected text) keeps the system's menu, for spelling and the clipboard.
- **Folders in the sidebar:** opening a file shows its parents unless the person has closed
  them. A manually closed folder stays closed through edits, tab changes and renaming it
  in the sidebar; its nested folder choices follow the rename too. The separate
  **Collapse all folders** sidebar button and `tree.collapseAll` command close every folder
  in the open workspace, including nested folders, without closing files or changing text. `tree.revealActive` (**Reveal active file in sidebar**) reopens the active
  file's parents and brings its row into view. Folder choices belong to the current workspace
  and window; switching workspaces starts a fresh tree, not another workspace's choices.
- **Moving a note or folder:** dragging its sidebar row onto a folder (or onto the empty space,
  for the top of the workspace) and **Move to…** in its menu (a list of the folders, filtered as
  you type) are the same command, `note.move` `{path, to}`. It is a rename to the new place, so
  links to the note keep working exactly as they do after a rename; a name already taken there
  is refused. The box for choosing a folder closes when another workspace opens. A move never
  writes into a note. The notice of a move offers Undo (`note.undoMove`), and Cmd+Z does the same
  when the keyboard is not in a note or a box; it undoes the move made last, until another file is
  moved or renamed or another workspace opens (the notice goes with it, and Cmd+Z is then the
  system's own again). Undo is refused, in words, when something else now has the old place; it
  never overwrites. It moves only the note that was moved, and the core alone says
  which that is (`Vault::still`, one place): a file or folder's mark (`note.mark`) is the time
  it was made, `note.rename` takes `only` and move nothing when the mark
  at `from` is another. Every write Lokus makes replaces the file but carries that time over
  (`write_atomic`), whichever part asked for it: a save, a database cell, a restored version. So the note typed into since the move still goes back; a note
  trashed and made again under the name, or a file put there by another program, is refused in
  words. Undo is offered only when it can work: the move itself gives back the mark
  (`note.rename` returns `mark`), and gives none where a file's made-time cannot be read or is
  kept only to the second or the hundredth (FAT, exFAT, some shares); the notice then says
  "Moved to X" with no Undo and Cmd+Z does nothing. Carrying the time is one more system call on
  the new file before it takes the name, never a reason for a save to fail: where the system
  cannot set it (Linux) or refuses, the save goes on as before, and a note written since the
  move is then refused by Undo, in words. The label carried while dragging is drawn on the page,
  not inside the sidebar. A move to a place Lokus will not write to is refused in plain words.
- **Tabs:** a tab is never narrower than its name can be read in (136 px); more tabs than fit
  scroll sideways and the open one is kept in view. The full name is the tab's tooltip. A tab is
  dragged to a new place. The strip is one stop for the Tab key (arrow keys move inside it).
  Cmd+T opens Go to note for a new tab; `tab.reopen` brings back the tab closed last (it has no
  key: Cmd+Shift+T is Tasks); Cmd+[ and Cmd+] go back and forward through the notes shown in
  this window. A reopened tab goes back before the tab that stood after it, when that one is
  still open. An end of the strip with tabs off it fades out. None of this is kept after the
  window closes, or when another workspace opens.
- **Find in a note:** Cmd+F opens a bar over the note (CodeMirror's own search, with our bar):
  the count ("3 of 12", "No matches"), next and previous (Enter, Shift+Enter, Cmd+G and Cmd+Shift+G, which open the graph only
  while the bar is not open; while it is open they are next and previous wherever the keyboard
  is), Escape closes it. The bar floats over the note's top right corner and keeps one width, so
  the note does not move when it opens. It never changes the note. `ui/src/editor/find.ts`.
- **Go to note, the command list and search:** a box opened by a shortcut takes every key from
  the shortcut on, and Return only opens what is chosen; nothing typed reaches a note. Go to
  note matches folder names too. A query matching nothing says so and chooses nothing. Search
  shows how many notes it found, scrolls, and names a note as the sidebar does. The command
  list has Theme: light, dark and match the system (the Appearance setting, no new one). "New
  note from a template" with no template yet offers to create one: a note in `Templates`,
  named by what was typed (leading dots left off). A folder the user spelled `templates` is that
  same folder: it is used as it is, never renamed, and no second one is made.
- **Pictures in a note:** `![words](path)` is looked for beside the note, then from the top of
  the workspace; `../` is followed, and a path that would leave the workspace is never loaded.
  A note moved to another folder keeps its text, so its `../assets/x.png` may no longer lead
  to the picture: when the path as written finds nothing, the picture is the one file of the
  workspace whose path ends with it less the leading `../`. When no file or more than one could
  be meant, nothing is guessed: a box reads "Picture not found: <path as written>". A path
  without `../` that names a file from the top of the workspace is that file. The lookup starts
  from the note being drawn (each note's view carries its own path), never from the note that
  was in front before it. The note's file still says the old path, so another program reading
  the folder may not find the picture. A click on a picture leaves it drawn; a double click, or
  the arrow keys, put the caret in it and show its markdown above the picture (its menu's "Copy
  picture address" gives the path as the note has it either way), which stays
  drawn, so the text below moves by a line at most. A first heading is not drawn a second time
  under the title only while it equals the note's name, judged again the moment the note is
  renamed (it is still in the file, and shown when the caret is moved into it; arrow up from the
  line below reaches it, under properties too). A wide table shows a soft edge on a side where
  more of it lies; a title too long for the column ends in an ellipsis.
- **Links inside a note:** `[[Note#Heading]]` and `[[Note^block]]` open the note at that place;
  `![[Note#Heading]]` embeds just that part. "Go to a heading" lists the open note's headings.
  A link to a web page, `[words](https://…)`, opens in the browser on a click, as a link to a
  note opens the note (Option-click or the arrow keys to change it). Only `https` addresses.
  A picture, `![words](file)`, is shown when its file name has brackets in it too.
  A link whose address is on the line below, or a picture written over two lines, stays as text.
  A note that cannot be drawn does not open, and the note on screen stays as it was.
- **Tables:** a table in a note is edited as a table. A table wider than the note's column
  scrolls sideways by itself; the text around it keeps wrapping to the column, and a cell never
  breaks inside a word. A click in a cell types into that cell (the
  cell shows its own markdown while typed in, the rest stay drawn), Tab and Enter move on and make
  a new row past the last one, and a right-click adds or removes a row or a column. Shift+F10 or
  the Menu key opens the same command menu from a cell. Arrow keys, Home and End move through
  its actions; Enter or Space chooses one. The target cell stays outlined while its menu is
  open. Escape or Tab dismisses it and restores the cell's
  selection. The menu stays inside the window and closes on outside focus/click, window blur,
  scrolling, resize, or a change to the captured note, document, selection or editable state.
  It never applies an old action to a replacement row or hidden note. Header deletion and
  deletion of the last column are not offered. The existing table actions use named commands
  and the shared `ui/src/shell/contextMenu.ts` presentation; ordinary inputs and source text
  retain native menus. No clipboard bridge or native popup is added. A link in a
  cell, to a note or to a web page, reads as its words and opens on a click. Each
  keystroke changes only that cell's text in the file, so the note is still a plain markdown
  table. When the file changes outside the app, only the part that differs is replaced in the
  open note, so the cell being typed in keeps the keyboard. If the row being typed in is itself
  removed outside, the next key goes nowhere instead of into the row that took its place. `ui/src/editor/livePreview.ts`.
  Tried in the real app on a Mac.
- **Daily note:** `Daily/YYYY-MM-DD.md`, created on first use from `Templates/Daily.md` if present.
- **Templates:** any note in `Templates/`; `{{date}}`, `{{time}}` and `{{title}}` are filled in.
- **Trash:** deleting moves a file to `.lokus/trash/`; "Restore from the trash" puts it back.
  The graph or a file in front stays in front, and while it is in front keys do not reach the
  note underneath, however it was brought forward; the note takes the keyboard again when it is
  back in front. A note deleted outside the app while it has words not yet in its file keeps its
  tab, and saving brings it back.
- **Version history:** when a note is overwritten (by you or by another program) its
  old text is kept in `.lokus/history/`, at most one copy every five minutes and fifty per note.
  "Version history" restores one; what it replaces is kept too. History does not follow a rename.
- **Settings:** a dialog with pages for appearance (theme), the editor (typeface, text size, line
  spacing, page width) and plugins.
- **Files that are not notes:** clicking a picture, PDF, CSV or text file in the sidebar opens it
  in a tab: a picture as a picture, a PDF in the system's own PDF view, a CSV as a table (first
  1,000 rows), a text file as text. Nothing is edited there. `file.read` hands a file over whole
  and `file.text` gives its words (a PDF's text through `pdf-extract`). Pasting or dropping a
  file into a note saves it in an `attachments` folder beside the note and links it.
- **Workspaces and the switcher:** a workspace is a folder. The shell keeps the list of every
  folder opened in Lokus (`vaults.json` beside `last-vault`; a folder that is gone drops out).
  The workspace's name at the top of the sidebar opens the switcher: the open folder, the
  others (each can be removed from the list; the folder stays), Settings, "Add workspace" (a
  folder of that name in Documents) and "Open a folder as a workspace…".
  Every window shows the same workspace: switching in one switches them all.

## 5d. Tasks (built)

Work to be done, one note each.

| Thing | What it is on disk |
|---|---|
| A task | A note with `type: task` in `tasks/`. Its file name is its title. Properties: `number`, `status` (backlog, todo, doing, review, done, or a word of your own), `priority` (urgent, high, medium, low), `assignee`, `due`, `labels`, `link` |
| The board | A note with `view: tasks` |

- Each task gets the next number and is spoken of as `T-12`. `lokus_core::tasks::record` adds a
  task or updates one named by its number or its title, so recording the same task twice does not
  make two. The command is `tasks.record`.
- **The board** has a column per status and cards dragged between them; **the list** is the same
  tasks grouped the same way, one line a task in columns. A card shows the number, priority,
  labels, due date and whose it is, and stays a card, not a form: the priority mark, the
  date and the person are themselves the controls (a date or a person not yet given shows its
  control when the card is pointed at or reached by keyboard). It is dragged from anywhere else
  on it, and its menu opens, moves or trashes it. A card stays where it was dropped: the task's note
  keeps a `position` number. The board only says which card was dropped above which
  (`tasks.record` with `before`); Rust reads the notes as they then are, works out the numbers
  and writes them. A card nobody has placed stands where its priority and number put it, so one
  drop writes one note. Only when the two cards around the gap share a number (a note edited by
  hand) are the cards sharing it on one side, whichever side has
  fewer, renumbered too: at most one note plus half the tied cards. When no number is left
  between two cards (some thirty drops into the very same gap), that column is numbered afresh,
  once. Drops are written one after another, in the order they were made. The order the
  cards stand in is decided in one place in Rust (place, then number, then path): the board
  takes its tasks already in that order (`tasks.list`) and a drop uses the same, so cards that
  share a place and a number stand the same way for both. A task's own page shows those as properties, changed in place, above its
  text, with a way back to the board.
- **Edit without leaving the board or list.** Priority, assignee and due date are changed on the
  card and on the list row: the priority mark is a drop-down, the person opens the list of people
  (or a typed name), the date opens a date field kept on Return or on leaving it and dropped on
  Escape, with a button to remove the date. Status is changed by dragging the card or from its
  menu. All are reached with Tab. They confirm only after the existing task writer succeeds; a failed change keeps
  the saved value alongside the attempted field/value and offers Retry or Cancel change. In-flight
  or failed inline edits keep their board open through note navigation, close and folder changes;
  Cancel discards only that failed inline intent, never a running write. An unsaved open task must be saved first. The writer
  checks the field's original parsed value, not its normalized display, and changes only supplied properties in the latest file,
  preserving its body; explicit empty values clear a property. Clicked tasks are identified by
  their path, not by a possibly duplicated number.
- **Custom columns** use the board note's existing `order` property, an array of status names.
  A board whose `order` is written one entry per line is left as written: column edits there
  are refused with a message asking for the `order: [a, b]` form, rather than rewriting the list.
  Empty custom columns survive reload. Names are lowercase, one line, up to 30
  characters; duplicate names are refused. Only empty custom columns can be renamed or removed;
  populated columns require moving their tasks first. Built-in columns remain. The board's
  editor changes this property through the same save path as its body, not a separate writer.
  Quoted names preserve commas, quotes, backslashes and Unicode. Existing cached properties
  rebuild automatically for corrected decoding, without rewriting notes or requiring user action.
- **Save feedback** distinguishes unsaved, saving, saved and failed writes on task pages and the
  board. Saves and task mutations identify their original vault; a delayed operation cannot
  write to a different folder's same-named note. File and folder renames also capture the
  original vault: failed saves refuse the rename, and a stale completion cannot move a new
  vault's tabs. Tree refresh reads that captured root and discards results after the UI
  changes vaults.
  Every core command a window sends names the folder that window shows: the bridge adds it to
  any call that does not carry one, and Rust refuses the call when another folder is open. A
  window left on its folder by a refused switch therefore neither reads nor writes the folder
  another window opened, whichever feature made the call. A call that captured its folder
  before waiting still sends that one. A window with no folder open sends none. A new folder
  made from the switcher or first-run setup is created and opened only after this window has
  saved its notes.
- **Context actions and trash.** Right-click a task to open it, move it to another column or move
  that task to the vault trash; right-click a column to manage columns. These use the shared
  command-menu presentation and capture the clicked target, invalidating on context changes,
  including a board hidden behind Graph or a file. Delayed column actions recheck that visibility.
  Task pages also expose trash directly. The existing note trash operation retains open sessions
  until pending saves and deletion succeed.

**Not built:** sub-tasks, cycles or sprints, estimates, a roadmap or timeline view, comments on
a task, and reading Lokus 1's `.kanban` files.

## 5e. First run, the start page, windows and layout (built)

- **Setup** (`ui/src/features/onboarding/`): shown once, in the first window. One question a
  screen: how the app should look (spacing and detail), and, when no folder is open, which
  folder to keep notes in (Documents/Folio by default). The last screen makes and opens the
  folder in front of them. `Lokus: run the setup again` replays it.
- **Start page**: what shows when nothing is open: New note, Today's note, Tasks and Search,
  then the folder's notes (or the example notes when it has none).
- **Windows** (`apps/desktop/src/windows.rs`): File, New Window (Cmd+Shift+N). Every window
  shows the same folder; tabs, panels and dialogs are each window's own. The theme and layout
  preferences follow across windows; Cmd+W goes to the window in front. If one window opens a
  different folder, all follow, because the core holds one open folder.
- **Layout** (Settings, Appearance): Spacing (roomy, regular, compact), Detail (essentials,
  balanced, everything) and what is on screen when Lokus opens. `styles/density.css`.

## 7. Plugins (built)

A plugin is a folder in the vault, `.lokus/plugins/<id>/`, with a `manifest.json` and its files.
`docs/plugins.md` is the guide for writing one; `examples/plugins/word-count` uses every part of
the API.

- **Isolation:** each plugin runs in a sandboxed frame with its own null origin. Its files are
  served by the app over `lokus-plugin://`, with a content-security policy built from the
  manifest, so a plugin can load only its own files and reach only the network hosts it declared.
  It has no access to the main window, Tauri, the filesystem or the app's storage.
- **One API:** the frame gets a `lokus` object that sends messages to the app. Every request is
  checked against the manifest's permissions: `vault:read`, `vault:write`, `editor`, `net:<host>`.
  Each core command is marked read, write or private (`core.commands`); private ones (plugins,
  index, anything about the app itself) are never reachable from a plugin.
- **Contributions,** all declared in the manifest so the app can show them without running the
  plugin: commands, views (the plugin's own page in the side panel), settings (a schema the app
  renders) and slash-menu snippets.
- **Manifest:**

  ```json
  { "id": "", "name": "", "version": "", "apiVersion": 1, "main": "main.js",
    "permissions": ["vault:read", "net:api.example.com"],
    "contributes": { "commands": [], "views": [], "settings": [], "snippets": [] },
    "activation": ["onStartup"] }
  ```

- A plugin loads when one of its commands or views is first used, unless it asks for `onStartup`.
- Plugins are installed from a folder, start switched off, and show their permissions in plain
  words in Settings before they are switched on.
- One API and one integer `apiVersion`. No second "trusted" tier.
- Not built: editor decorations from plugins, install from a URL, a marketplace, plugin-to-plugin
  calls.

Checked by `checks/flows/plugins.sh`, which installs a hostile fixture plugin in the real app and
confirms that everything it must not be able to do is refused.

## 9. UI and design tokens (building)

Tokens are set before screens are built, and every component reads them.

- **Type:** Inter for UI; 16px body at 1.5; 40px page title; editor font switchable between sans,
  serif and mono.
- **Layout:** 720px reading column; sidebar 248px; 28px rows on desktop, 44px on mobile; cover
  240px with a 72px icon overlapping its bottom edge.
- **Surfaces:** slightly warm neutrals, 1px low-contrast borders, layered soft shadows on
  popovers. Radii 4, 6, 8, 12.
- **Colour:** one accent, used only for primary buttons, links, focus and selection.
- **Motion:** 80ms hovers, 140ms menus, 220ms dialogs. Typing and the caret are never animated.
  Honour reduced-motion.
- **Patterns:** chrome that appears on hover; a slash menu showing the markdown shortcut; search with a preview pane; settings as a full page.

Most of the reference numbers were estimated from screenshots, so they are a starting point to
tune by eye in the real app.

## 10. Security

Local only: nothing is sent anywhere, so there are no logins, tokens or server roles to protect.
What is guarded is what runs inside the app: plugins run in sandboxed frames and reach only what
their manifest declares (section 7), paths from outside are resolved inside the vault and
refused if they escape it, and `open_web` opens only `http`, `https` and `mailto` addresses.

## 11. Milestones

| # | Slice | Done when | Status |
|---|---|---|---|
| M0 | Skeleton, rules, checks, CI | The empty app builds and the checks pass | built |
| M1 | Single-player editor, file tree, tabs, quick switcher | A real vault opens and saves byte-identical | built |
| M2 | Search, backlinks, graph, slash menu, embeds | Usable as a daily driver | built |
| M5 | Databases and kanban | Query engine with new UI | built: table and board views over a folder's note properties |
| M6 | Plugins | A sandboxed plugin adds a command, a view and a setting, and cannot do what it was not granted | built |

## 12. Risks

1. **Large notes** can stall the editor's live preview; parsing and indexing stay in Rust.

## 13. Cut

Gone from this app, every trace removed (see `decisions.md`): accounts and sign-in, team
workspaces, sync and the relay, the assistant and its connections, customers, things and logs,
the calendar, product analytics, the updater, news and the release pipeline, and the menu-bar
mode. Before that, the rewrite had already left out Gmail, MathGraph, the terminal panel, the old
templates engine and the old plugin system.
