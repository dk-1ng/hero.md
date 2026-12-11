import type { Messages } from './en';

const ptBR: Messages = {
  app: {
    name: 'hero.md',
    windowTitle: '{document} - hero.md',
  },
  reader: {
    copyCode: 'Copiar código',
  },
  find: {
    label: 'Buscar no documento',
    placeholder: 'Buscar',
    count: '{current} de {total}',
    none: 'Nada encontrado',
    previous: 'Resultado anterior',
    next: 'Próximo resultado',
    close: 'Fechar a busca',
  },
  notice: {
    missing: 'Este arquivo foi movido ou apagado. Você está lendo a última versão aberta.',
    notFound: 'Este arquivo não foi encontrado. Ele pode ter sido movido ou apagado.',
    unreadable: 'Não foi possível ler este arquivo.',
    tooLarge: 'Este arquivo é grande demais para abrir. O hero.md abre arquivos de até 20 MB.',
    recentGone: 'Esse arquivo ou pasta não existe mais. Ele foi removido da lista de recentes.',
    editorFailed: 'Não foi possível abrir o arquivo no editor externo.',
    linkMissing: 'O arquivo do link não foi encontrado.',
    linkTargetFailed: 'Não foi possível abrir o link.',
  },
  contextMenu: {
    copy: 'Copiar',
  },
  titleBar: {
    sidebar: 'Barra lateral',
    sidebarWithKey: 'Barra lateral (Ctrl+Shift+L)',
    menu: 'Menu',
    minimize: 'Minimizar',
    maximize: 'Maximizar',
    restore: 'Restaurar',
    close: 'Fechar',
  },
  menu: {
    openFile: 'Abrir arquivo…',
    openFolder: 'Abrir pasta…',
    recent: 'Recentes',
    noRecent: 'Nada aberto ainda',
    theme: 'Tema',
    themeSystem: 'Sistema',
    themeLight: 'Claro',
    themeDark: 'Escuro',
    editor: 'Editor externo…',
    about: 'Sobre o hero.md',
  },
  keys: {
    openFile: 'Ctrl+O',
    toggleTheme: 'Ctrl+Shift+T',
  },
  empty: {
    openFile: 'Abrir arquivo',
    openFolder: 'Abrir pasta',
    recent: 'Recentes',
  },
  drop: {
    hint: 'Solte para abrir',
  },
  sidebar: {
    label: 'Barra lateral',
    tabs: 'Vistas da barra lateral',
    files: 'Arquivos',
    outline: 'Sumário',
    pin: 'Fixar barra lateral',
    unpin: 'Desafixar barra lateral',
    resize: 'Largura da barra lateral',
    tree: 'Arquivos desta pasta',
    noFolder: 'Nenhuma pasta aberta.',
    openFolder: 'Abrir pasta',
    emptyFolder: 'Nenhum arquivo Markdown nesta pasta.',
    folderUnreadable: 'Não foi possível ler esta pasta.',
    truncated: 'Esta pasta é grande demais para ser mostrada inteira.',
    headings: 'Títulos',
    noDocument: 'Abra um documento para ver o sumário.',
    noHeadings: 'Este documento não tem títulos.',
  },
  about: {
    version: 'Versão',
    close: 'Fechar',
  },
  dialog: {
    markdown: 'Markdown',
    programs: 'Programas',
  },
};

export default ptBR;
