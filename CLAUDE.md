# hero.md

A read-only Markdown reader for Windows. Tauri 2 (Rust) shell, Svelte 5 + TypeScript
frontend. A live editor is planned for a later version; version 1 does not edit anything.

## Architecture

- **Shell (`src-tauri/`)**: file reading, directory listing, file watching, single
  instance, windows, file association, external editor.
- **Frontend (`src/`)**: everything visible. Markdown is rendered here, not in Rust.
- **Markdown pipeline (`src/lib/markdown/`)**: source text in, sanitized HTML and a
  heading list out. No dependency on Svelte or Tauri.
- **Document vs. view**: document state (`src/lib/document/`) is separate from the
  reading view (`src/lib/reader/`), which only receives source text. A future editor
  is another view over the same document.
- **File access**: the frontend reaches the file system only through
  `src/lib/platform/fs.ts`.
- **Themes**: CSS files that only assign variables; rendered content is styled inside
  `.md-content`.

## Rules

- Windows only. Package manager: npm.
- Never write, move or delete user files.
- Everything in the repository is written in English: code, comments, identifiers,
  documentation and commit messages.
- Interface strings live in `src/lib/i18n/` (`en.ts` is the source locale; `pt-BR.ts`
  is a translation). No hard-coded interface text in components.
- Scripts coming from Markdown never run. All rendered HTML goes through the sanitizer.
- Shiki, KaTeX and Mermaid are loaded with dynamic `import()` only.
- Check the current Tauri 2 and plugin documentation before using an API.
- Write the failing test first, then the code.
- When `README.md` changes, update every translation in `docs/readme/` in the same
  commit.

## Verification

```bash
npm test
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), in English.

```
<type>(<scope>): <summary>

<body>
```

- **type**: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `chore`.
- **scope**: the area touched, such as `markdown`, `reader`, `sidebar`, `shell`,
  `theme`, `installer`. Omit it when the change is repository-wide.
- **summary**: imperative mood, lower case, no trailing period, 72 characters at most.
  It says what the commit does, not how.
- **body**: optional. Short bullet points on what changed and why, when the summary is
  not enough. No trailers.
- One logical change per commit.

Example:

```
feat(sidebar): keep the tree root when opening a file from the tree

- root changes only when a file outside it is opened
- persist width and active tab between sessions
```
