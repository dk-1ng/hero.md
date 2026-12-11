const en = {
  app: {
    name: 'hero.md',
    /** The taskbar's name for a window with a document. */
    windowTitle: '{document} - hero.md',
  },
  reader: {
    copyCode: 'Copy code',
  },
  find: {
    label: 'Find in document',
    placeholder: 'Find',
    count: '{current} of {total}',
    none: 'No results',
    previous: 'Previous match',
    next: 'Next match',
    close: 'Close find',
  },
  notice: {
    missing: 'This file was moved or deleted. You are reading the last version opened.',
    notFound: 'This file could not be found. It may have been moved or deleted.',
    unreadable: 'This file could not be read.',
    tooLarge: 'This file is too large to open. hero.md opens files up to 20 MB.',
    recentGone: 'That file or folder no longer exists. It was removed from the recent list.',
    linkMissing: 'The linked file could not be found.',
    linkTargetFailed: 'The link could not be opened.',
    editorFailed: 'The file could not be opened in the external editor.',
  },
  contextMenu: {
    copy: 'Copy',
  },
  titleBar: {
    sidebar: 'Sidebar',
    sidebarWithKey: 'Sidebar (Ctrl+Shift+L)',
    menu: 'Menu',
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
    close: 'Close',
  },
  menu: {
    openFile: 'Open file…',
    openFolder: 'Open folder…',
    recent: 'Recent',
    noRecent: 'Nothing opened yet',
    theme: 'Theme',
    themeSystem: 'System',
    themeLight: 'Light',
    themeDark: 'Dark',
    editor: 'External editor…',
    about: 'About hero.md',
  },
  keys: {
    openFile: 'Ctrl+O',
    toggleTheme: 'Ctrl+Shift+T',
  },
  empty: {
    openFile: 'Open file',
    openFolder: 'Open folder',
    recent: 'Recent',
  },
  drop: {
    hint: 'Drop to open',
  },
  sidebar: {
    label: 'Sidebar',
    tabs: 'Sidebar views',
    files: 'Files',
    outline: 'Outline',
    pin: 'Pin sidebar',
    unpin: 'Unpin sidebar',
    resize: 'Sidebar width',
    tree: 'Files in this folder',
    noFolder: 'No folder open.',
    openFolder: 'Open folder',
    emptyFolder: 'No Markdown files in this folder.',
    folderUnreadable: 'This folder could not be read.',
    truncated: 'This folder is too large to show in full.',
    headings: 'Headings',
    noDocument: 'Open a document to see its outline.',
    noHeadings: 'This document has no headings.',
  },
  about: {
    version: 'Version',
    close: 'Close',
  },
  dialog: {
    markdown: 'Markdown',
    programs: 'Programs',
  },
};

export type Messages = typeof en;

export default en;
