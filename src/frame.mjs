/**
 * Browser-side helpers for the Obsidian/Ignis right-sidebar panel.
 *
 * These functions are pure or take their DOM/timer dependencies as arguments so
 * the Node test suite can exercise them without a browser, a network, or the
 * real Ignis service. scripts/build.mjs inlines this file into the client
 * bundle after src/url.mjs, so the client template can call them directly.
 */
import { buildIgnisSource, firstValue, parseIgnisUrl, stringValue, vaultFromUrl } from './url.mjs';

/** Same-origin gateway: reuse DSH authentication for HTTP and WebSocket. */
export const DEFAULT_PUBLIC_URL = 'https://dsh.nas.xbugs.site/_ignis/';

/** The registered personal vault requested for the live integration. */
export const DEFAULT_VAULT = 'notes';

/**
 * Resolve the vault in explicit precedence order.
 * DSH ignisVault > selected ignisUrl vault > runtime config > saved config > default.
 * @param {{ queryVault?: unknown, urlVault?: unknown, runtimeVault?: unknown, localVault?: unknown }} [sources]
 * @returns {string}
 */
export function resolveVault({ queryVault, urlVault, runtimeVault, localVault } = {}) {
  return firstValue(queryVault, urlVault, runtimeVault, localVault) || DEFAULT_VAULT;
}

/**
 * Read the panel's initial configuration from explicit, injectable sources.
 * @param {{ search?: string | URLSearchParams, runtime?: object, stored?: object }} [sources]
 * @returns {{ url: string, vault: string }}
 */
export function initialConfig({ search = '', runtime = {}, stored = {} } = {}) {
  const params = typeof search === 'string' ? new URLSearchParams(search) : (search || new URLSearchParams());
  // Migrate only the exact old shipped defaults; explicit/custom choices win.
  const legacy = stored && stored.url === 'https://ob.xbugs.site/';
  const savedUrl = legacy ? DEFAULT_PUBLIC_URL : stored && stored.url;
  const savedVault = legacy && stored.vault === 'zz-tasknotes-p1-20261119' ? DEFAULT_VAULT : stored && stored.vault;
  const url = firstValue(params.get('ignisUrl'), runtime && runtime.url, savedUrl, DEFAULT_PUBLIC_URL);
  return {
    url,
    vault: resolveVault({
      queryVault: params.get('ignisVault'),
      urlVault: vaultFromUrl(url),
      runtimeVault: runtime && runtime.vault,
      localVault: savedVault
    })
  };
}

/**
 * Build the iframe source. Direct embedding reuses the existing HTTPS Ignis
 * entry; plain HTTP is rejected rather than silently weakening the boundary.
 * @param {{ publicUrl?: unknown, vault?: unknown }} [options]
 * @returns {string}
 */
export function frameSource({ publicUrl, vault } = {}) {
  const url = parseIgnisUrl(firstValue(publicUrl, DEFAULT_PUBLIC_URL));
  if (url.protocol !== 'https:') throw new Error('直连 Ignis 必须使用 https:// 地址。');
  const urlVault = vaultFromUrl(url.toString());
  const effectiveVault = stringValue(vault) || urlVault || DEFAULT_VAULT;
  return buildIgnisSource(url.toString(), { vault: effectiveVault });
}

/**
 * Add a cache-busting parameter for an explicit user reload. Ignis ignores
 * unknown query parameters; the panel keeps the canonical URL for links.
 * @param {string} url
 * @param {number} nonce
 * @returns {string}
 */
export function withReloadToken(url, nonce) {
  const value = Number(nonce) || 0;
  if (!value) return String(url);
  const target = new URL(String(url));
  target.searchParams.set('dshReload', String(value));
  return target.toString();
}

/**
 * One load-hint timer. A load event or a source change clears the previous
 * timer; a late load event from an older source cannot clear a newer timer.
 * @param {{ delay?: number, setTimeout?: Function, clearTimeout?: Function, onTimeout?: Function }} [options]
 */
export function createLoadTimer({ delay = 15000, setTimeout: schedule = setTimeout, clearTimeout: cancel = clearTimeout, onTimeout } = {}) {
  let generation = 0;
  let handle = null;

  function clear() {
    if (handle !== null) {
      cancel(handle);
      handle = null;
    }
  }

  return {
    /** Arm a fresh timer and return its generation token. */
    setSource() {
      clear();
      const token = ++generation;
      handle = schedule(() => {
        if (token !== generation) return;
        handle = null;
        if (typeof onTimeout === 'function') onTimeout(token);
      }, delay);
      return token;
    },
    /** Clear only when the token still belongs to the current source. */
    loaded(token) {
      if (token !== undefined && token !== generation) return false;
      clear();
      return true;
    },
    /** Clear and invalidate every outstanding token. */
    dispose() {
      clear();
      generation += 1;
    },
    /** Test seam: whether a timeout is currently armed. */
    get pending() {
      return handle !== null;
    }
  };
}

/**
 * Create the iframe once and reuse that exact element across mounts and source
 * changes. The right-sidebar tab type declares keepMounted so the framework
 * keeps the body (and this element) alive while the tab is hidden or collapsed.
 * @param {{ document?: Document, title?: string, onLoad?: Function, onError?: Function }} [options]
 */
export function createStableFrame({ document: doc, title = 'Obsidian（Ignis）', onLoad, onError } = {}) {
  if (!doc || typeof doc.createElement !== 'function') throw new Error('createStableFrame requires a document');
  const iframe = doc.createElement('iframe');
  iframe.className = 'ignis-frame';
  iframe.title = title;
  iframe.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
  iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts allow-forms allow-modals allow-popups allow-downloads');
  iframe.addEventListener('load', () => { if (typeof onLoad === 'function') onLoad(); });
  iframe.addEventListener('error', () => { if (typeof onError === 'function') onError(); });

  return {
    element: iframe,
    /** Attach the same element to a container; re-attaching the same container is a no-op. */
    mount(container) {
      if (!container || typeof container.appendChild !== 'function') return false;
      if (iframe.parentNode !== container) container.appendChild(iframe);
      return true;
    },
    /** Update the source without replacing the element. */
    setSource(src) {
      const value = String(src || '');
      if (iframe.src !== value) iframe.src = value;
      return value;
    },
    getSource() {
      return iframe.src;
    },
    /** Remove the element only when the panel itself unmounts (tab closed). */
    dispose() {
      if (iframe.parentNode && typeof iframe.parentNode.removeChild === 'function') iframe.parentNode.removeChild(iframe);
    }
  };
}