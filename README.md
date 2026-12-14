# Lokus

A local notes app for one person, in the spirit of Obsidian: every note is a plain markdown file
in a folder you choose, edited in a fast live-preview editor, with tasks and plugins to make it
your own. No account, no sync, no server: nothing leaves your computer.

**Status: alpha.** It runs from source with the commands below. The app this was rewritten from
is kept at the tag `v1-legacy`.

## What it does

| | |
|---|---|
| **Notes** | A live-preview editor over the real markdown text, `[[links]]`, backlinks, full-text search, a graph, daily notes, templates, version history and a trash. Pages have an icon, a cover and properties |
| **Databases** | Table and board views over the notes in a folder, driven by their properties |
| **Tasks** | A board and a list. Each task is a note with a number (`T-12`), a status, a priority, an owner, a due date and labels |
| **Files** | Pictures, PDFs, CSVs and text files open in a tab; pasted or dropped files are kept beside the note |
| **Plugins** | Sandboxed and permission-checked; see [`docs/plugins.md`](./docs/plugins.md) |
| **Made to fit** | Spacing, how much detail each row shows, the editor's typeface, size and width. Several workspaces (folders), and a second window on the same one with its own tabs |

## Run it

Needs Rust (stable), Node 22+ and pnpm 10. On Linux, also the Tauri system libraries
(`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev`).

```sh
pnpm install
pnpm dev                                    # the desktop app
pnpm build                                  # a release build of the app
cargo test --workspace                      # the tests
node checks/run.mjs                         # the hard rules
```

Everything the app does is a command, so it can be driven from a terminal:

```sh
cargo run -p lokus-cli -- commands.list                    # every core command
cargo run -p lokus-cli -- search.query --vault ~/notes q=launch
cargo run -p lokus-cli -- tasks.record --vault ~/notes --json '{"task":{"title":"Write the plan","status":"todo"}}'
```

## Find your way

- [`MAP.md`](./MAP.md): where each kind of change goes.
- [`AGENTS.md`](./AGENTS.md): the rules for anyone, person or agent, changing the code.
- [`docs/design.md`](./docs/design.md): how it is built and what is and is not done.
- [`docs/decisions.md`](./docs/decisions.md): what was decided, why, and by whom.

## License

Lokus is source-available under the [Fair Core License](./LICENSE) (`FCL-1.0-MIT`). In short:

- You may use it, change it and host it yourself.
- You may not sell it, or something built from it, as a product or service that competes with Lokus.
- Each version becomes plain MIT two years after it is released.

That is a summary, not the terms; the [`LICENSE`](./LICENSE) file is what applies. Copyright
Pratham Patel. What Lokus ships that others made, and under what terms, is listed in
[`THIRD-PARTY.md`](./THIRD-PARTY.md).
