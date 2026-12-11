/**
 * Images written with an absolute local path (`C:\…`, `file:///C:/…`), as
 * Typora and other editors insert them. They are shown through the asset
 * protocol, which serves image files on local drives only; anything else that
 * is not a relative path or a web address stays blocked.
 */

/** The image kinds the asset protocol serves (its scope in src-tauri/tauri.conf.json). */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico'] as const;

/** Percent-decodes what can be decoded; malformed escapes stay as written. */
function decode(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** Characters that have no place in a plain file path; `:` is allowed only after the drive letter. */
const NOT_IN_PATH = /[\u0000-\u001f<>"|?*:#]/;

/**
 * The Windows path of an image source that names an image file on a local
 * drive by its absolute path, or null. Network shares, device paths, paths
 * relative to a drive (`C:a.png`) and alternate data streams are refused.
 */
export function absoluteImagePath(src: string): string | null {
  const decoded = decode(src.trim());
  const fileUrl = /^file:\/\/(?:localhost)?\/(.*)$/i.exec(decoded);
  const path = fileUrl ? fileUrl[1] : decoded;
  if (!/^[A-Za-z]:[\\/]/.test(path) || NOT_IN_PATH.test(path.slice(2))) return null;
  const extension = /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase();
  if (!extension || !(IMAGE_EXTENSIONS as readonly string[]).includes(extension)) return null;
  return path.replace(/\//g, '\\');
}
