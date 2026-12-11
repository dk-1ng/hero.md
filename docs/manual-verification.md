# Manual verification

What to check in the installed app, by hand, before a release. Install the
installer from `src-tauri/target/release/bundle/nsis/` for the current user and
use `samples/showcase.md` and the other files in `samples/` as the documents.

## Installation

- [ ] The installer runs without asking for administrator rights.
- [ ] The installer is in English on an English Windows and in Brazilian
      Portuguese on a Brazilian Portuguese Windows.
- [ ] hero.md appears in the Start menu and starts from there with an empty
      window (open file, open folder, recent files).
- [ ] `.md` and `.markdown` files list hero.md under **Open with**, named
      "Markdown Document" as their type.
- [ ] The uninstaller removes the program and its entries from Apps.

## Opening files

- [ ] Double-clicking a `.md` file (after choosing hero.md as its default)
      opens it in a window.
- [ ] Double-clicking a second, different file opens a new window, placed
      a little down and to the right of the first instead of exactly over it.
- [ ] Moving and resizing a window, closing the app and opening a file again
      brings the window back at that size and position (and maximized, if it
      was).
- [ ] Double-clicking a file that is already open brings its window to the front
      (and restores it if it was minimized) instead of opening another.
- [ ] Dropping a Markdown file on a window opens it; dropping several opens the
      first in that window and the others in windows of their own.
- [ ] A file that does not exist, or cannot be read, shows a notice instead of
      a blank window.

## Reading

- [ ] Editing and saving the open file in another program reloads the view
      within a moment and keeps the scroll position.
- [ ] The same, scrolled below a Mermaid diagram and below local images in
      `samples/showcase.md`: after the reload the same text is in view, and the
      diagram is drawn, not shown as source.
- [ ] An image written with an absolute path (`C:\...\image.png` or
      `file:///C:/.../image.png`, as Typora inserts them) is shown.
- [ ] A link to a Markdown file that does not exist leaves the document on
      screen and shows a notice.
- [ ] Deleting the open file shows a notice and keeps the last text on screen.
- [ ] The sidebar works pinned and unpinned (`Ctrl+Shift+L`): file tree and
      outline, width remembered after restarting the app.
- [ ] Each kind of link in the Links section of `samples/showcase.md`: heading
      anchor (jumps within the document), web address and plain URL (default
      browser), mail link (default mail program), another Markdown file with an
      anchor (`linked.md`, opens at its second section), a file of a safe kind
      (`data.csv`, default program), a file of another kind (`image.svg`, shown
      in Explorer, never run), a blocked network path (nothing happens).
- [ ] Find (`Ctrl+F`) highlights and counts matches; `Esc` closes it.
- [ ] Zoom with `Ctrl` and `+`, `-`, `0` and with `Ctrl` and the mouse wheel;
      the level is remembered.
- [ ] Open in external editor (`Ctrl+E`): asks for a program the first time,
      then starts it with the file.
- [ ] Themes: light, dark and system, from the menu and with `Ctrl+Shift+T`;
      code, tables, math and diagrams are readable in both.
- [ ] A Markdown file of about 5 MB opens and scrolls without freezing the
      window; a file over 20 MB shows a notice that it is too large.
- [ ] Right-clicking shows no browser menu (no Back, Refresh, Print or
      Inspect); right-clicking selected text offers only Copy, and it copies.
- [ ] `F5`, `Ctrl+R` and `Ctrl+P` do nothing; `Ctrl+C`, `Ctrl+A`, find and the
      app's own shortcuts still work.
- [ ] Open a document in the user folder (for example `C:\Users\<you>\notes.md`)
      and watch hero.md in Task Manager for a minute, with the sidebar hidden
      and then on the Files tab. With the sidebar hidden, CPU and disk stay
      near zero; on the Files tab, after the first listing, the folder is
      listed again at most every few seconds while files change in it.

## Closing

- [ ] Closing the last window ends the process (no `hero.md` left in Task
      Manager).
- [ ] The files that were opened are unchanged on disk.
