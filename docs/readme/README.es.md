# hero.md

[English](../../README.md) | [Português (Brasil)](README.pt-BR.md) | **Español** | [Français](README.fr.md) | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Un lector de Markdown para Windows, rápido y sin distracciones.

Haz doble clic en un archivo `.md` y léelo como fue pensado para leerse: tipografía limpia, una columna de texto centrada y nada más en pantalla.

> **Estado:** la versión 0.1.0 tiene todas sus funciones terminadas y se distribuye como un instalador de Windows por usuario (unos 4 MB). Es de solo lectura: la edición está prevista para una versión posterior. Todavía no hay ninguna versión publicada, así que por ahora el instalador se compila desde el código fuente.

## Por qué

Los archivos Markdown suelen abrirse en un editor de código o en el Bloc de notas. Esas herramientas están hechas para escribir, no para leer. hero.md hace una sola cosa: mostrar el documento.

## Funciones

- **Se abre desde el Explorador de archivos.** Asócialo a los archivos `.md` y basta un doble clic.
- **Renderizado completo de Markdown.** CommonMark, tablas y listas de tareas de GitHub, notas al pie, resaltado de sintaxis, matemáticas (KaTeX) y diagramas Mermaid.
- **Temas claro y oscuro.** Sigue la configuración del sistema, o elige uno.
- **Recarga automática.** La vista se actualiza cuando el archivo cambia en el disco y conserva la posición de desplazamiento.
- **Barra lateral a tu manera.** Árbol de archivos y esquema del documento, fijos u ocultos hasta que los pidas.
- **Búsqueda y zoom.** Busca dentro del documento y ajusta el tamaño del texto, con el teclado o con `Ctrl` y la rueda del ratón.
- **Enlaces que se portan bien.** Los encabezados, otros archivos Markdown, las direcciones web y los archivos locales se abren cada uno donde corresponde, y nunca se ejecuta nada.
- **Un atajo hacia tu editor.** Abre el archivo actual en el editor que prefieras.
- **Solo lectura por diseño.** hero.md nunca modifica tus archivos.
- **Pequeño y rápido.** Hecho con Tauri, usando el WebView que ya incluye Windows. El instalador pesa unos 4 MB y un documento aparece en pantalla en unos 0,7 segundos (mediana de cinco arranques de la versión de lanzamiento, medida desde el inicio del programa hasta el primer contenido pintado).

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `Ctrl+O` | Abrir un archivo |
| `Ctrl+Shift+L` | Mostrar u ocultar la barra lateral |
| `Ctrl+F` | Buscar en el documento |
| `Ctrl` `+` / `-` / `0` | Acercar, alejar y restablecer el zoom |
| `Ctrl` + rueda del ratón | Zoom |
| `Esc` | Cerrar la barra de búsqueda, u ocultar la barra lateral cuando no está fija |
| `Ctrl+E` | Abrir el archivo en el editor externo |
| `Ctrl+Shift+T` | Alternar entre tema claro y oscuro |

## Instalación

Todavía no hay ninguna versión publicada. Compila el instalador desde el código fuente (más abajo) y ejecútalo: se instala solo para el usuario actual y no pide derechos de administrador. El instalador está disponible en inglés y portugués de Brasil y sigue el idioma de Windows.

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

El instalador se genera en `src-tauri/target/release/bundle/nsis/` (`hero.md_0.1.0_x64-setup.exe`, unos 4 MB). Registra hero.md para los archivos `.md` y `.markdown`.

Para medir tú mismo el tiempo de apertura, inicia el ejecutable de lanzamiento con la variable de entorno `HEROMD_TIMING=1` y un archivo Markdown como argumento. Los milisegundos transcurridos se imprimen en el error estándar y se añaden a `heromd-timing.log` en tu carpeta temporal.

### Convertirla en la aplicación predeterminada para Markdown

El instalador deja hero.md disponible para los archivos Markdown, pero Windows te pide que confirmes esta elección tú mismo: haz clic derecho en cualquier archivo `.md`, elige **Abrir con** → **Elegir otra aplicación**, selecciona **hero.md** y pulsa **Siempre**.

## Desarrollo

```bash
npm run tauri dev    # run the app with hot reload
npm test             # frontend unit tests
npm run check        # type checking
cargo test --manifest-path src-tauri/Cargo.toml   # backend tests
```

La lista de lo que hay que comprobar en una versión instalada está en [docs/manual-verification.md](../manual-verification.md).

## Hoja de ruta

- [x] Versión 1: el lector descrito arriba
- [ ] Edición en vivo sobre el propio texto, sin panel de vista previa aparte
- [ ] Temas personalizados
- [ ] Exportación a PDF y HTML

## Contribuir

Las incidencias y los pull requests son bienvenidos. Los mensajes de commit siguen [Conventional Commits](https://www.conventionalcommits.org/).

## Agradecimientos

La experiencia de lectura está inspirada en [Typora](https://typora.io/). hero.md es un proyecto independiente, no comparte código con Typora y no está afiliado a él.

## Licencia

[MIT](../../LICENSE)
