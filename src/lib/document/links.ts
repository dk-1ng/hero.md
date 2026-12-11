/**
 * What a link in a document points to, and what may be done with it.
 * Pure functions: nothing here touches the window, the shell or the disk.
 */

export type LinkTarget =
  | { kind: 'anchor'; id: string }
  | { kind: 'external'; url: string } // http, https, mailto
  | { kind: 'markdown'; path: string; anchor?: string } // absolute path
  | { kind: 'file'; path: string } // another local file
  | { kind: 'blocked' }; // any other scheme, network paths, malformed paths

const BLOCKED: LinkTarget = { kind: 'blocked' };

/**
 * Decodes the valid percent escapes of `text` and leaves the rest as written,
 * so that a stray `%` (which a hand-written link may well contain) never throws.
 */
function decode(text: string): string {
  return text.replace(/(?:%[0-9a-fA-F]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** Characters Windows does not allow in a path, before the drive's colon is taken out. */
const FORBIDDEN = /[<>"|?*\u0000-\u001f]/;

/** The absolute path a link's own path names, seen from the document's folder; null when it is unusable. */
function resolveLocal(path: string, docPath: string): string | null {
  if (path === '' || /^[\\/]{2}/.test(path) || FORBIDDEN.test(path)) return null;

  let drive: string;
  let rest: string;
  const absolute = /^([A-Za-z]:)[\\/]/.exec(path);
  if (absolute) {
    drive = absolute[1];
    rest = path.slice(drive.length);
  } else {
    const own = /^([A-Za-z]:)[\\/]/.exec(docPath);
    if (!own) return null;
    drive = own[1];
    // A rooted path (`/x`) starts at the drive's root; the others at the document's folder.
    rest = /^[\\/]/.test(path) ? path : `${docPath.slice(drive.length, docPath.search(/[\\/][^\\/]*$/) + 1)}${path}`;
  }
  if (rest.includes(':')) return null;

  const segments: string[] = [];
  for (const segment of rest.split(/[\\/]+/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.length === 0 ? null : `${drive}\\${segments.join('\\')}`;
}

const MARKDOWN = /\.(md|markdown)$/i;

/** Whether a path names a Markdown file, by its extension. */
export function isMarkdownPath(path: string): boolean {
  return MARKDOWN.test(path);
}

/**
 * Sorts a link by what a click on it does. `docPath` is the absolute path of
 * the document the link is in. markdown-it percent-encodes hrefs, anchors
 * included, so what is matched with heading ids and file names is decoded.
 */
export function classifyLink(href: string, docPath: string): LinkTarget {
  const text = href.trim();
  if (text === '') return BLOCKED;

  const hash = text.indexOf('#');
  const target = hash < 0 ? text : text.slice(0, hash);
  const fragment = hash < 0 ? '' : decode(text.slice(hash + 1));
  if (hash === 0) return { kind: 'anchor', id: fragment };

  // A scheme is two or more letters before a colon; `C:\` and `C:/` are drives.
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(target);
  if (scheme && !(scheme[1].length === 1 && /^[\\/]/.test(target.slice(2)))) {
    const name = scheme[1].toLowerCase();
    if (name !== 'http' && name !== 'https' && name !== 'mailto') return BLOCKED;
    // The opener's scope matches the scheme as written: hand it over in lower case.
    if (name === 'mailto') return { kind: 'external', url: `mailto:${text.slice(scheme[1].length + 1)}` };
    if (!URL.canParse(text)) return BLOCKED;
    return { kind: 'external', url: new URL(text).href };
  }

  const query = target.indexOf('?');
  const path = resolveLocal(decode(query < 0 ? target : target.slice(0, query)), docPath);
  if (!path) return BLOCKED;
  if (MARKDOWN.test(path)) return fragment ? { kind: 'markdown', path, anchor: fragment } : { kind: 'markdown', path };
  return { kind: 'file', path };
}

/**
 * Kinds of file that open with the default program when a link points to them:
 * documents, images, audio and video. Nothing that runs (programs, scripts,
 * shortcuts, installers), nothing that carries a page or macros (html, svg,
 * Office macro formats): those are only shown in Explorer. The same list is
 * the scope of the `opener:allow-open-path` permission in
 * src-tauri/capabilities/default.json, which a test keeps in step.
 */
export const DIRECT_OPEN_EXTENSIONS = [
  'pdf', 'txt', 'csv', 'docx', 'xlsx', 'pptx',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico',
  'mp3', 'wav', 'flac', 'ogg', 'm4a',
  'mp4', 'mkv', 'webm', 'mov', 'avi',
] as const;

/** Whether a link to `path` may be opened with its default program (otherwise it is shown in Explorer). */
export function opensDirectly(path: string): boolean {
  const name = path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1);
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return (DIRECT_OPEN_EXTENSIONS as readonly string[]).includes(name.slice(dot + 1).toLowerCase());
}
