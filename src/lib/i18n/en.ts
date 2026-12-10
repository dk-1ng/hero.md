const en = {
  app: {
    name: 'hero.md',
  },
  reader: {
    copyCode: 'Copy code',
  },
  notice: {
    missing: 'This file was moved or deleted. You are reading the last version opened.',
    notFound: 'This file could not be found. It may have been moved or deleted.',
    unreadable: 'This file could not be read.',
  },
  titleBar: {
    sidebar: 'Sidebar',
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
