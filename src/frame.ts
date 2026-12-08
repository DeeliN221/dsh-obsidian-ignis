/**
 * Browser-side helpers for the Obsidian/Ignis right-sidebar panel.
 *
 * These functions are pure or take their DOM/timer dependencies as arguments so
 * the Node test suite can exercise them without a browser, a network, or the
 * real Ignis service. scripts/build.mjs bundles them with src/client.ts into
 * dist/client.js, so the client module can call them directly.
 */
import { buildIgnisSource, firstValue, parseIgnisUrl, stringValue, vaultFromUrl } from './url.ts';

/**
 * Fallback entry used only when the page origin is not an https DSH origin
 * (for example a local http:// dev page). Deployed instances embed `/_ignis/`
 * on their own origin instead; see sameOriginIgnisUrl().
 */
export const DEFAULT_PUBLIC_URL = 'https://ignis.example/_ignis/';

/** The default vault when the operator has not selected one. */
export const DEFAULT_VAULT = 'notes';

/** Exact historical defaults that must follow the current deployment. */
const LEGACY_OB_URL = 'https://legacy-ignis.example/';
const LEGACY_NAS_URL = 'https://legacy-dsh.example/_ignis/';
const LEGACY_PROTOTYPE_VAULT = 'legacy-example-vault';

/**
 * Ignis is embedded same-origin: every DSH origin serves `/_ignis/` behind its
 * own gateway, and that gateway answers with `frame-ancestors 'self'`, so a
 * cross-origin frame would be refused. A plain-http page has no embeddable
 * https origin and falls back to DEFAULT_PUBLIC_URL.
 */
export function sameOriginIgnisUrl(origin: unknown): string {
  const raw = stringValue(origin);
  if (!/^https:\/\//i.test(raw)) return '';
  try {
    return new URL(raw).origin + '/_ignis/';
  } catch {
    return '';
  }
}

export interface VaultSources {
  queryVault?: unknown;
  urlVault?: unknown;
  runtimeVault?: unknown;
  localVault?: unknown;
}

/**
 * Resolve the vault in explicit precedence order.
 * DSH ignisVault > selected ignisUrl vault > runtime config > saved config > default.
 */
export function resolveVault({ queryVault, urlVault, runtimeVault, localVault }: VaultSources = {}): string {
  return firstValue(queryVault, urlVault, runtimeVault, localVault) || DEFAULT_VAULT;
}

export interface RuntimeConfig {
  url?: unknown;
  vault?: unknown;
}

export interface StoredConfig {
  url?: unknown;
  vault?: unknown;
}

export interface ConfigSources {
  search?: string | URLSearchParams;
  origin?: unknown;
  runtime?: RuntimeConfig | null;
  stored?: StoredConfig | null;
}

export interface IgnisConfig {
  url: string;
  vault: string;
}

/**
 * Read the panel's initial configuration from explicit, injectable sources.
 * The default entry is the current page's own `/_ignis/` gateway; only an
 * http page falls back to DEFAULT_PUBLIC_URL.
 */
export function initialConfig({ search = '', origin = '', runtime = {}, stored = {} }: ConfigSources = {}): IgnisConfig {
  const params = typeof search === 'string' ? new URLSearchParams(search) : (search || new URLSearchParams());
  const fallback = sameOriginIgnisUrl(origin) || DEFAULT_PUBLIC_URL;
  const storedUrl = stringValue(stored && stored.url);
  const storedVault = stored && stored.vault;
  // Migrate only the exact old shipped defaults; explicit/custom choices win.
  const movedUrl = storedUrl === LEGACY_OB_URL || storedUrl === LEGACY_NAS_URL;
  const movedVault = storedUrl === LEGACY_OB_URL && stringValue(storedVault) === LEGACY_PROTOTYPE_VAULT;
  const savedUrl = movedUrl ? fallback : (storedUrl || undefined);
  const savedVault = movedVault ? DEFAULT_VAULT : storedVault;
  const url = firstValue(params.get('ignisUrl'), runtime && runtime.url, savedUrl, fallback);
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

export interface FrameSourceOptions {
  publicUrl?: unknown;
  vault?: unknown;
}

/**
 * Build the iframe source. Direct embedding reuses the existing HTTPS Ignis
 * entry; plain HTTP is rejected rather than silently weakening the boundary.
 */
export function frameSource({ publicUrl, vault }: FrameSourceOptions = {}): string {
  const url = parseIgnisUrl(firstValue(publicUrl, DEFAULT_PUBLIC_URL));
  if (url.protocol !== 'https:') throw new Error('直连 Ignis 必须使用 https:// 地址。');
  const urlVault = vaultFromUrl(url.toString());
  const effectiveVault = stringValue(vault) || urlVault || DEFAULT_VAULT;
  return buildIgnisSource(url.toString(), { vault: effectiveVault });
}

/**
 * Add a cache-busting parameter for an explicit user reload. Ignis ignores
 * unknown query parameters; the panel keeps the canonical URL for links.
 */
export function withReloadToken(url: string | URL, nonce: number): string {
  const value = Number(nonce) || 0;
  if (!value) return String(url);
  const target = new URL(String(url));
  target.searchParams.set('dshReload', String(value));
  return target.toString();
}

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface LoadTimerOptions {
  delay?: number;
  setTimeout?: (callback: () => void, delay: number) => TimerHandle;
  clearTimeout?: (handle: TimerHandle) => void;
  onTimeout?: (token: number) => void;
}

export interface LoadTimer {
  /** Arm a fresh timer and return its generation token. */
  setSource(): number;
  /** Clear only when the token still belongs to the current source. */
  loaded(token?: number): boolean;
  /** Clear and invalidate every outstanding token. */
  dispose(): void;
  /** Test seam: whether a timeout is currently armed. */
  readonly pending: boolean;
}

/**
 * One load-hint timer. A load event or a source change clears the previous
 * timer; a late load event from an older source cannot clear a newer timer.
 */
export function createLoadTimer({
  delay = 15000,
  setTimeout: schedule = setTimeout,
  clearTimeout: cancel = clearTimeout,
  onTimeout
}: LoadTimerOptions = {}): LoadTimer {
  let generation = 0;
  let handle: TimerHandle | null = null;

  function clear(): void {
    if (handle !== null) {
      cancel(handle);
      handle = null;
    }
  }

  return {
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
    loaded(token?: number) {
      if (token !== undefined && token !== generation) return false;
      clear();
      return true;
    },
    dispose() {
      clear();
      generation += 1;
    },
    get pending() {
      return handle !== null;
    }
  };
}

export interface StableFrameOptions {
  document?: Document;
  title?: string;
  onLoad?: () => void;
  onError?: () => void;
}

/** Minimal structural container: the real DOM node or the test fake element. */
export interface FrameContainer {
  appendChild(node: unknown): unknown;
}

export interface StableFrame {
  element: HTMLIFrameElement;
  /** Attach the same element to a container; re-attaching the same container is a no-op. */
  mount(container: unknown): boolean;
  /** Update the source without replacing the element. */
  setSource(src: unknown): string;
  getSource(): string;
  /** Remove the element only when the panel itself unmounts (tab closed). */
  dispose(): void;
}

/**
 * Create the iframe once and reuse that exact element across mounts and source
 * changes. The right-sidebar tab type declares keepMounted so the framework
 * keeps the body (and this element) alive while the tab is hidden or collapsed.
 */
export function createStableFrame({
  document: doc,
  title = 'Obsidian（Ignis）',
  onLoad,
  onError
}: StableFrameOptions = {}): StableFrame {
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
    mount(container) {
      if (!container || typeof (container as FrameContainer).appendChild !== 'function') return false;
      const target = container as FrameContainer;
      if (iframe.parentNode !== (target as unknown as Node)) target.appendChild(iframe);
      return true;
    },
    setSource(src) {
      const value = String(src || '');
      if (iframe.src !== value) iframe.src = value;
      return value;
    },
    getSource() {
      return iframe.src;
    },
    dispose() {
      if (iframe.parentNode && typeof iframe.parentNode.removeChild === 'function') iframe.parentNode.removeChild(iframe);
    }
  };
}
