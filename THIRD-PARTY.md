# What Folio includes that others made

Folio is a modified version of [Lokus](https://github.com/lokus-ai/lokus), copyright Pratham
Patel, used under the Fair Core License (`FCL-1.0-MIT`, in [`LICENSE`](./LICENSE)).

Both are built on open-source work. The full list, with each licence, comes from the lock files:
`cargo tree` for the Rust side and `npm ls --all` for the interface (each package names its licence). The parts that are
shipped inside the app as files, rather than compiled in, are these:

| What | Whose | Terms |
|---|---|---|
| Inter (the interface typeface) | The Inter Project Authors | SIL Open Font License 1.1 |
| JetBrains Mono (the code typeface) | JetBrains | SIL Open Font License 1.1 |
| Lucide icons | Lucide Contributors | ISC |
| Tauri, CodeMirror, React | their authors | MIT or Apache-2.0 |

## Names and logos

"Lokus" and its logo are not covered by the software licence (see the Trademarks section of
[`LICENSE`](./LICENSE)) and are not used by Folio, apart from naming where it comes from. Folio
has its own name and icon (`apps/desktop/icons/folio.svg`).
