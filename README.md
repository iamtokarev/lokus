# Folio

<img src="apps/desktop/icons/128x128@2x.png" alt="" width="96" align="right">

**A small, private notes app for one person.** Your notes are plain Markdown files in a folder on
your computer. Folio gives them a fast live-preview editor, links between them, search, a task
board and room for your own plugins. There is no account, no cloud and no sync: nothing ever
leaves your machine.

Folio is a personal fork of [Lokus](https://github.com/lokus-ai/lokus), cut down to the
note-taking core and tasks. See [Where it comes from](#where-it-comes-from).

## Why Folio

- **Plain files.** Every note is a `.md` file you can open, back up or edit with anything else.
  Opening a note and saving it unchanged leaves the file byte-for-byte as it was.
- **Offline by design.** No sign-in, no telemetry, no update checks.
- **Yours to change.** Every action is a named command, reachable from the command palette, the
  keyboard, a plugin or the `lokus` command-line tool.

## What's inside

**Writing:** a live-preview editor over the real Markdown text, with tables, pictures, embeds,
slash commands, templates and daily notes. Each page can have an icon, a cover and properties.

**Finding:** `[[links]]` and backlinks, tags, full-text search, Go to note and a graph of how
notes connect. Folders whose names start with a dot (`.notes/`, `.obsidian/`) are included.

**Organising:** table and board views over the notes in a folder, and a **task board**: each task
is a note with a number (`T-12`), status, priority, owner, due date and labels, shown as a board
or a list.

**Keeping safe:** version history for every note, a trash you can restore from, and files that
are only ever written whole (a temp file, then a rename).

**Extending:** plugins run in a sandbox and can only do what their manifest asks for. The guide
is [`docs/plugins.md`](./docs/plugins.md); a worked example is in
[`examples/plugins/word-count`](./examples/plugins/word-count).

## Install

Folio is built on your own computer, then installed from what the build makes. It has its own
name and identity (`io.github.iamtokarev.folio`), so it installs beside Lokus without touching
it.

1. **Get the tools (once).** Rust (stable, from [rustup.rs](https://rustup.rs)) and Node 22 or
   newer (it comes with npm). Plus:
   - Mac: `xcode-select --install`
   - Windows: Visual Studio Build Tools with "Desktop development with C++"
   - Linux (Debian/Ubuntu): `sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev`
2. **Build and install** with one command:
   ```sh
   git clone https://github.com/iamtokarev/lokus folio && cd folio
   npm run install-app
   ```
   On a Mac this builds Folio, quits it if it is open, puts it in `/Applications` and opens it
   (add `-- --to ~/Applications` to put it elsewhere, or `-- --no-open` to leave it closed). On Linux it
   builds the `.deb` and prints the `sudo apt install` line to run. The first build takes 5–15
   minutes; later ones are quicker.

   By hand, or on Windows: `npm install && npm run build`, then install from
   `target/release/bundle/`: drag `macos/Folio.app` into Applications, run
   `nsis/Folio_0.1.0_x64-setup.exe`, or `sudo apt install ./deb/Folio_0.1.0_amd64.deb`.

**Updating** to the newest version on GitHub:

```sh
cd folio
git pull
npm run install-app
```

Settings, notes and the open folder carry over: they live outside the app, and the new build has
the same identity as the old one. The app does not check for updates itself; a new version is
whatever is newest on `main`.

**Using it with Lokus on the same computer:** the two keep separate settings. They can open the
same notes folder, but not at the same time, since both keep their index, history and trash in
that folder's `.lokus/`.

## Develop

```sh
npm run dev                  # the app, reloading as you edit
cargo test --workspace       # the tests
node checks/run.mjs          # the project's hard rules
cargo run -p lokus-cli -- commands.list
cargo run -p lokus-cli -- search.query --vault ~/notes q=plan
```

How it's built: [`docs/design.md`](./docs/design.md). Where a change goes: [`MAP.md`](./MAP.md).
The rules for changing it: [`AGENTS.md`](./AGENTS.md). Why things are the way they are:
[`docs/decisions.md`](./docs/decisions.md).

## Where it comes from

Folio started as a copy of [Lokus](https://github.com/lokus-ai/lokus) by Pratham Patel, at
version 2.0.0-alpha.20. From it, Folio removed accounts, team sync and its server, the AI
assistant and its connections, customers, the calendar, analytics, the updater and the release
pipeline, and then changed what was left. Internal names such as the `lokus-core` crate, the
`.lokus` folder and the plugin API come from there and are kept, so notes and plugins still work
in both.

Folio is not affiliated with or endorsed by Lokus or its authors. "Lokus" and its logo belong to
them.

## License

Folio is distributed under the same terms as Lokus: the
[Fair Core License, Version 1.0, MIT Future License](./LICENSE) (`FCL-1.0-MIT`), copyright
Pratham Patel. In short, you may use, change and share it for anything except offering it, or
something built from it, as a commercial product or service that competes with Lokus; each
version becomes MIT two years after its release. The [`LICENSE`](./LICENSE) file is what applies.
Third-party parts are listed in [`THIRD-PARTY.md`](./THIRD-PARTY.md).
