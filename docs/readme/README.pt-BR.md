# hero.md

[English](../../README.md) | **Português (Brasil)** | [Español](README.es.md) | [Français](README.fr.md) | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Um leitor de Markdown para Windows, rápido e sem distrações.

Dê um duplo clique num arquivo `.md` e leia-o como ele foi feito para ser lido: tipografia limpa, uma coluna de texto centralizada e mais nada na tela.

> **Situação:** início do desenvolvimento. Ainda não há versão publicada. A lista de recursos abaixo descreve a primeira versão, que está sendo construída agora.

## Por quê

Arquivos Markdown costumam ser abertos num editor de código ou no Bloco de Notas. Essas ferramentas foram feitas para escrever, não para ler. O hero.md faz uma coisa só: mostra o documento.

## Recursos

- **Abre pelo Explorador de Arquivos.** Associe-o aos arquivos `.md` e basta um duplo clique.
- **Renderização completa de Markdown.** CommonMark, tabelas e listas de tarefas do GitHub, notas de rodapé, realce de sintaxe, matemática (KaTeX) e diagramas Mermaid.
- **Temas claro e escuro.** Segue a configuração do sistema, ou você escolhe um.
- **Recarga automática.** A tela se atualiza quando o arquivo muda no disco e mantém a posição de rolagem.
- **Barra lateral do seu jeito.** Árvore de arquivos e sumário do documento, fixos ou ocultos até você chamar.
- **Busca e zoom.** Procure dentro do documento e ajuste o tamanho do texto.
- **Um atalho para o seu editor.** Abra o arquivo atual no editor que você escolher.
- **Somente leitura por princípio.** O hero.md nunca altera os seus arquivos.
- **Pequeno e leve.** Feito com Tauri, usando o WebView que já vem com o Windows.

## Atalhos de teclado

| Atalho | Ação |
| --- | --- |
| `Ctrl+O` | Abrir um arquivo |
| `Ctrl+Shift+L` | Mostrar ou ocultar a barra lateral |
| `Ctrl+F` | Buscar no documento |
| `Ctrl` `+` / `-` / `0` | Aumentar, diminuir e restaurar o zoom |
| `Ctrl+E` | Abrir o arquivo no editor externo |
| `Ctrl+Shift+T` | Alternar entre tema claro e escuro |

## Instalação

Ainda não há instalador para baixar. Até a primeira versão, compile a partir do código-fonte.

### Compilar a partir do código-fonte

Requisitos:

- Windows 10 ou 11
- [Node.js](https://nodejs.org/) (LTS atual)
- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (já incluído no Windows 11)

```bash
git clone https://github.com/dk-1ng/hero.md.git
cd hero.md
npm install
npm run tauri build
```

O instalador é gerado em `src-tauri/target/release/bundle/nsis/`.

### Tornar o aplicativo padrão para Markdown

O Windows pede que você mesmo confirme essa escolha: clique com o botão direito em qualquer arquivo `.md`, escolha **Abrir com** → **Escolher outro aplicativo**, selecione **hero.md** e clique em **Sempre**.

## Desenvolvimento

```bash
npm run tauri dev    # executa o app com recarga automática
npm test             # testes unitários da interface
npm run check        # verificação de tipos
cargo test --manifest-path src-tauri/Cargo.toml   # testes do backend
```

## Planos

- [ ] Versão 1: o leitor descrito acima
- [ ] Edição ao vivo no próprio texto, sem painel de pré-visualização separado
- [ ] Temas personalizados
- [ ] Exportação para PDF e HTML

## Contribuindo

Issues e pull requests são bem-vindos. As mensagens de commit seguem o padrão [Conventional Commits](https://www.conventionalcommits.org/).

## Agradecimentos

A experiência de leitura é inspirada no [Typora](https://typora.io/). O hero.md é um projeto independente, não compartilha código com o Typora e não tem vínculo com ele.

## Licença

[MIT](../../LICENSE)
