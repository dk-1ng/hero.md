import createDOMPurify, { type Config, type DOMPurify } from 'dompurify';
import { absoluteImagePath } from './local-image';

/**
 * The security boundary of the app: everything rendered from a document goes
 * through `sanitize` before it reaches `innerHTML`. Nothing that runs script,
 * navigates, submits a form or embeds another page may survive it.
 */

const CONFIG: Config = {
  // HTML only: no SVG and no MathML, which are common mutation-XSS vectors.
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    'style',
    'form',
    'button',
    'select',
    'option',
    'optgroup',
    'textarea',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'applet',
    'base',
    'meta',
    'link',
    'noscript',
    'template',
    'dialog',
    'map',
    'area',
  ],
  FORBID_ATTR: ['style', 'srcset', 'target', 'ping', 'form', 'formaction', 'action', 'usemap', 'download'],
  // Author data attributes could drive behavior of the app (for example window dragging).
  ALLOW_DATA_ATTR: false,
  // Relative references and these schemes only. `data:` images are allowed by
  // DOMPurify itself on media elements.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z0-9+.-]+(?:[^a-z0-9+.:-]|$))/i,
};

const CHECKBOX_ATTRS = new Set(['type', 'checked', 'disabled', 'class']);

const URL_ATTRS = ['src', 'href', 'poster', 'cite', 'data', 'longdesc', 'background'];

let purify: DOMPurify | undefined;

function instance(): DOMPurify {
  if (purify) return purify;
  const p = createDOMPurify(window);
  // The only <input> allowed is a disabled checkbox, whatever the author wrote.
  p.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName !== 'INPUT') return;
    const el = node as HTMLInputElement;
    if ((el.getAttribute('type') ?? '').trim().toLowerCase() !== 'checkbox') {
      el.remove();
      return;
    }
    for (const name of el.getAttributeNames()) {
      if (!CHECKBOX_ATTRS.has(name)) el.removeAttribute(name);
    }
    el.setAttribute('type', 'checkbox');
    el.setAttribute('disabled', '');
  });
  // An image on a local drive, named by its absolute path, keeps its source for
  // the pipeline to resolve; the URI rule would take it for a scheme. Only image
  // files on a drive qualify (see local-image.ts), and only on <img>.
  p.addHook('uponSanitizeAttribute', (node, data) => {
    if (node.nodeName === 'IMG' && data.attrName === 'src' && absoluteImagePath(data.attrValue) !== null) {
      data.forceKeepAttr = true;
    }
  });
  purify = p;
  return p;
}

/** True when `value` points at the app's internal asset protocol. */
export function isInternalAssetUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value, 'http://base.invalid/');
  } catch {
    return false;
  }
  return url.protocol === 'asset:' || url.hostname.replace(/\.$/, '') === 'asset.localhost';
}

/**
 * Sanitizes HTML and returns the result as the body of an inert document
 * (nothing is fetched or run while the caller edits it). URLs that point at
 * the internal asset protocol are removed. `keepAttributes` names attributes that
 * the caller itself added to the HTML (such as a per-render marker); every other
 * data attribute is removed.
 */
export function sanitize(html: string, keepAttributes: string[] = []): HTMLElement {
  const clean = instance().sanitize(html, { ...CONFIG, ADD_ATTR: keepAttributes }) as string;
  const body = new DOMParser().parseFromString(clean, 'text/html').body;
  for (const el of body.querySelectorAll('*')) {
    for (const name of URL_ATTRS) {
      const value = el.getAttribute(name);
      if (value !== null && isInternalAssetUrl(value)) el.removeAttribute(name);
    }
  }
  return body;
}
