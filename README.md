# hero.md

**English** | [Português (Brasil)](docs/readme/README.pt-BR.md) | [Español](docs/readme/README.es.md) | [Français](docs/readme/README.fr.md) | [简体中文](docs/readme/README.zh-CN.md) | [हिन्दी](docs/readme/README.hi.md) | [العربية](docs/readme/README.ar.md) | [বাংলা](docs/readme/README.bn.md) | [Русский](docs/readme/README.ru.md)

A fast, distraction-free Markdown reader for Windows.

Double-click a `.md` file and read it the way it was meant to be read: clean typography, a centered column of text, and nothing else on screen.

> **Status:** early development. There is no release yet. The feature list below describes the first version, which is being built now.

## Why

Markdown files usually end up opened in a code editor or in Notepad. Those tools are made for writing, not for reading. hero.md does one thing: it shows the document.

## Features

- **Opens from File Explorer.** Register it for `.md` files and a double-click is all it takes.
- **Full Markdown rendering.** CommonMark, GitHub tables and task lists, footnotes, syntax highlighting, math (KaTeX) and Mermaid diagrams.
- **Light and dark themes.** Follows the system setting, or pick one.
- **Live reload.** The view updates when the file changes on disk and keeps your scroll position.
- **Sidebar on your terms.** File tree and document outline, either pinned or hidden until you call it.
- **Find and zoom.** Search inside the document and adjust the text size.
- **One shortcut to your editor.** Open the current file in the editor of your choice.
- **Read-only by design.** hero.md never modifies your files.
- **Small and light.** Built with Tauri, using the WebView that ships with Windows.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open a file |
| `Ctrl+Shift+L` | Show or hide the sidebar |
| `Ctrl+F` | Find in the document |
| `Ctrl` `+` / `-` / `0` | Zoom in, zoom out, reset |
| `Ctrl+E` | Open the file in your external editor |
| `Ctrl+Shift+T` | Switch between light and dark theme |

## Installation

There is no installer to download yet. Until the first release, build it from source.

### Build from source

Requirements:

- Windows 10 or 11
- [Node.js](https://nodejs.org/) (current LTS)
- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (already included in Windows 11)

```bash
git clone https://github.com/dk-1ng/hero.md.git
cd hero.md
npm install
npm run tauri build
```

The installer is written to `src-tauri/target/release/bundle/nsis/`.

### Make it the default app for Markdown

Windows asks you to confirm this choice yourself: right-click any `.md` file, choose **Open with** → **Choose another app**, select **hero.md** and click **Always**.

## Development

```bash
npm run tauri dev    # run the app with hot reload
npm test             # frontend unit tests
npm run check        # type checking
cargo test --manifest-path src-tauri/Cargo.toml   # backend tests
```

## Roadmap

- [ ] Version 1: the reader described above
- [ ] Live editing in place, without a separate preview pane
- [ ] Custom themes
- [ ] Export to PDF and HTML

## Contributing

Issues and pull requests are welcome. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/).

## Acknowledgements

The reading experience is inspired by [Typora](https://typora.io/). hero.md is an independent project, shares no code with Typora and is not affiliated with it.

## License

[MIT](LICENSE)
