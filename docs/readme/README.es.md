# hero.md

[English](../../README.md) | [Português (Brasil)](README.pt-BR.md) | **Español** | [Français](README.fr.md) | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Un lector de Markdown para Windows, rápido y sin distracciones.

Haz doble clic en un archivo `.md` y léelo como fue pensado para leerse: tipografía limpia, una columna de texto centrada y nada más en pantalla.

> **Estado:** desarrollo inicial. Todavía no hay ninguna versión publicada. La lista de funciones describe la primera versión, que se está construyendo ahora.

## Por qué

Los archivos Markdown suelen abrirse en un editor de código o en el Bloc de notas. Esas herramientas están hechas para escribir, no para leer. hero.md hace una sola cosa: mostrar el documento.

## Funciones

- **Se abre desde el Explorador de archivos.** Asócialo a los archivos `.md` y basta un doble clic.
- **Renderizado completo de Markdown.** CommonMark, tablas y listas de tareas de GitHub, notas al pie, resaltado de sintaxis, matemáticas (KaTeX) y diagramas Mermaid.
- **Temas claro y oscuro.** Sigue la configuración del sistema, o elige uno.
- **Recarga automática.** La vista se actualiza cuando el archivo cambia en el disco y conserva la posición de desplazamiento.
- **Barra lateral a tu manera.** Árbol de archivos y esquema del documento, fijos u ocultos hasta que los pidas.
- **Búsqueda y zoom.** Busca dentro del documento y ajusta el tamaño del texto.
- **Un atajo hacia tu editor.** Abre el archivo actual en el editor que prefieras.
- **Solo lectura por diseño.** hero.md nunca modifica tus archivos.
- **Pequeño y ligero.** Hecho con Tauri, usando el WebView que ya incluye Windows.

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `Ctrl+O` | Abrir un archivo |
| `Ctrl+Shift+L` | Mostrar u ocultar la barra lateral |
| `Ctrl+F` | Buscar en el documento |
| `Ctrl` `+` / `-` / `0` | Acercar, alejar y restablecer el zoom |
| `Ctrl+E` | Abrir el archivo en el editor externo |
| `Ctrl+Shift+T` | Alternar entre tema claro y oscuro |

## Instalación

Todavía no hay instalador para descargar. Hasta la primera versión, compílalo desde el código fuente.

### Compilar desde el código fuente

Requisitos:

- Windows 10 u 11
- [Node.js](https://nodejs.org/) (LTS actual)
- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (ya incluido en Windows 11)

```bash
git clone https://github.com/dk-1ng/hero.md.git
cd hero.md
npm install
npm run tauri build
```

El instalador se genera en `src-tauri/target/release/bundle/nsis/`.

### Convertirla en la aplicación predeterminada para Markdown

Windows te pide que confirmes esta elección tú mismo: haz clic derecho en cualquier archivo `.md`, elige **Abrir con** → **Elegir otra aplicación**, selecciona **hero.md** y pulsa **Siempre**.

## Desarrollo

```bash
npm run tauri dev    # ejecuta la aplicación con recarga en caliente
npm test             # pruebas unitarias de la interfaz
npm run check        # comprobación de tipos
cargo test --manifest-path src-tauri/Cargo.toml   # pruebas del backend
```

## Hoja de ruta

- [ ] Versión 1: el lector descrito arriba
- [ ] Edición en vivo sobre el propio texto, sin panel de vista previa aparte
- [ ] Temas personalizados
- [ ] Exportación a PDF y HTML

## Contribuir

Las incidencias y los pull requests son bienvenidos. Los mensajes de commit siguen [Conventional Commits](https://www.conventionalcommits.org/).

## Agradecimientos

La experiencia de lectura está inspirada en [Typora](https://typora.io/). hero.md es un proyecto independiente, no comparte código con Typora y no está afiliado a él.

## Licencia

[MIT](../../LICENSE)
