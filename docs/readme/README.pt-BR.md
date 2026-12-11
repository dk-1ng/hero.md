# hero.md

[English](../../README.md) | **Português (Brasil)** | [Español](README.es.md) | [Français](README.fr.md) | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Um leitor de Markdown para Windows, rápido e sem distrações.

Dê um duplo clique num arquivo `.md` e leia-o como ele foi feito para ser lido: tipografia limpa, uma coluna de texto centralizada e mais nada na tela.

> **Situação:** a versão 0.1.0 está com todos os recursos prontos e é distribuída como um instalador do Windows por usuário (cerca de 4 MB). Ela é somente leitura: a edição está planejada para uma versão futura. Ainda não há versão publicada, então, por enquanto, o instalador é compilado a partir do código-fonte.

## Por quê

Arquivos Markdown costumam ser abertos num editor de código ou no Bloco de Notas. Essas ferramentas foram feitas para escrever, não para ler. O hero.md faz uma coisa só: mostra o documento.

## Recursos

- **Abre pelo Explorador de Arquivos.** Associe-o aos arquivos `.md` e basta um duplo clique.
- **Renderização completa de Markdown.** CommonMark, tabelas e listas de tarefas do GitHub, notas de rodapé, realce de sintaxe, matemática (KaTeX) e diagramas Mermaid.
- **Temas claro e escuro.** Segue a configuração do sistema, ou você escolhe um.
- **Recarga automática.** A tela se atualiza quando o arquivo muda no disco e mantém a posição de rolagem.
- **Barra lateral do seu jeito.** Árvore de arquivos e sumário do documento, fixos ou ocultos até você chamar.
- **Busca e zoom.** Procure dentro do documento e ajuste o tamanho do texto, pelo teclado ou com `Ctrl` e a roda do mouse.
- **Links que se comportam.** Títulos, outros arquivos Markdown, endereços da web e arquivos locais abrem cada um onde deveriam, e nada é executado.
- **Um atalho para o seu editor.** Abra o arquivo atual no editor que você escolher.
- **Somente leitura por princípio.** O hero.md nunca altera os seus arquivos.
- **Pequeno e rápido.** Feito com Tauri, usando o WebView que já vem com o Windows. O instalador tem cerca de 4 MB, e um documento aparece na tela em cerca de 0,7 segundo (mediana de cinco inicializações da versão de lançamento, medida do início do programa até o primeiro conteúdo desenhado).

## Atalhos de teclado

| Atalho | Ação |
| --- | --- |
| `Ctrl+O` | Abrir um arquivo |
| `Ctrl+Shift+L` | Mostrar ou ocultar a barra lateral |
| `Ctrl+F` | Buscar no documento |
| `Ctrl` `+` / `-` / `0` | Aumentar, diminuir e restaurar o zoom |
| `Ctrl` + roda do mouse | Zoom |
| `Esc` | Fechar a barra de busca, ou ocultar a barra lateral quando ela não está fixa |
| `Ctrl+E` | Abrir o arquivo no editor externo |
| `Ctrl+Shift+T` | Alternar entre tema claro e escuro |

## Instalação

Ainda não há versão publicada. Compile o instalador a partir do código-fonte (abaixo) e execute-o: ele instala apenas para o usuário atual e não pede direitos de administrador. O instalador está disponível em inglês e português do Brasil e segue o idioma do Windows.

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

O instalador é gerado em `src-tauri/target/release/bundle/nsis/` (`hero.md_0.1.0_x64-setup.exe`, cerca de 4 MB). Ele registra o hero.md para arquivos `.md` e `.markdown`.

Para medir você mesmo o tempo de abertura, inicie o executável de lançamento com a variável de ambiente `HEROMD_TIMING=1` e um arquivo Markdown como argumento. Os milissegundos decorridos são impressos no erro padrão e acrescentados a `heromd-timing.log` na sua pasta temporária.

### Tornar o aplicativo padrão para Markdown

O instalador deixa o hero.md disponível para arquivos Markdown, mas o Windows pede que você mesmo confirme essa escolha: clique com o botão direito em qualquer arquivo `.md`, escolha **Abrir com** → **Escolher outro aplicativo**, selecione **hero.md** e clique em **Sempre**.

## Desenvolvimento

```bash
npm run tauri dev    # run the app with hot reload
npm test             # frontend unit tests
npm run check        # type checking
cargo test --manifest-path src-tauri/Cargo.toml   # backend tests
```

A lista do que verificar numa versão instalada está em [docs/manual-verification.md](../manual-verification.md).

## Planos

- [x] Versão 1: o leitor descrito acima
- [ ] Edição ao vivo no próprio texto, sem painel de pré-visualização separado
- [ ] Temas personalizados
- [ ] Exportação para PDF e HTML

## Contribuindo

Issues e pull requests são bem-vindos. As mensagens de commit seguem o padrão [Conventional Commits](https://www.conventionalcommits.org/).

## Agradecimentos

A experiência de leitura é inspirada no [Typora](https://typora.io/). O hero.md é um projeto independente, não compartilha código com o Typora e não tem vínculo com ele.

## Licença

[MIT](../../LICENSE)
