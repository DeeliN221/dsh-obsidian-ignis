/**
 * Obsidian/Ignis panel controller.
 *
 * The React panel is a thin view over this controller so the navigation
 * lifecycle can be tested without React, a browser, or a network:
 *
 * - the frame container is stable for the whole mounted panel;
 * - a new iframe is created only when a valid source really changes or the
 *   user explicitly reloads, and every frame/timer carries a monotonic
 *   navigation generation;
 * - stale load/error/timeout callbacks from an older frame cannot touch the
 *   current state;
 * - collapsing the right column or switching tabs (keepMounted) never calls
 *   navigate, so the existing frame is preserved;
 * - closing the tab unmounts the panel and disposes the frame.
 */
import {
  DEFAULT_PUBLIC_URL,
  DEFAULT_VAULT,
  createLoadTimer,
  createStableFrame,
  frameSource,
  initialConfig,
  withReloadToken
} from './frame.mjs';
import { firstValue, stringValue, vaultFromUrl } from './url.mjs';

const LOAD_HINT_MS = 15000;

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === 'string' && error ? error : '未知错误。';
}

function normalizeConfig(input = {}) {
  const url = stringValue(input.url) || DEFAULT_PUBLIC_URL;
  const urlVault = vaultFromUrl(url);
  const vault = firstValue(input.vault, urlVault, DEFAULT_VAULT);
  const config = { url, vault };
  try {
    return { config, source: { href: frameSource({ publicUrl: url, vault }), error: '' } };
  } catch (error) {
    return { config, source: { href: '', error: errorMessage(error) } };
  }
}

/**
 * @param {{
 *   document?: Document,
 *   initial?: { url?: unknown, vault?: unknown },
 *   defaults?: { url?: unknown, vault?: unknown },
 *   createFrame?: Function,
 *   createTimer?: Function
 * }} [options]
 */
export function createPanelController(options = {}) {
  const doc = options.document;
  const createFrame = options.createFrame || ((frameOptions) => createStableFrame(frameOptions));
  const createTimer = options.createTimer || ((timerOptions) => createLoadTimer(timerOptions));
  const initial = normalizeConfig(options.initial || initialConfig({ search: '', runtime: {}, stored: {} }));
  const defaults = normalizeConfig(options.defaults || initialConfig({ search: '', runtime: {}, stored: {} }));

  let config = initial.config;
  let source = initial.source;
  let status = source.error ? 'invalid' : 'loading';
  let error = source.error;
  let container = null;
  let frame = null;
  let timer = null;
  let currentFrameSource = '';
  let generation = 0;
  let reloadNonce = 0;
  const listeners = new Set();

  function makeSnapshot() {
    return Object.freeze({
      config: { ...config },
      source: { ...source },
      status,
      error,
      generation,
      reloadNonce,
      hasFrame: Boolean(frame)
    });
  }

  let snapshot = makeSnapshot();

  function emit() {
    snapshot = makeSnapshot();
    for (const listener of [...listeners]) listener();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function getSnapshot() {
    return snapshot;
  }

  function disposeFrame() {
    if (timer) {
      timer.dispose();
      timer = null;
    }
    if (frame) {
      frame.dispose();
      frame = null;
    }
    currentFrameSource = '';
  }

  function handleLoad(navGeneration) {
    if (navGeneration !== generation || error) return;
    if (timer) timer.loaded();
    status = 'loaded';
    emit();
  }

  function handleError(navGeneration) {
    if (navGeneration !== generation || error) return;
    status = 'error';
    emit();
  }

  function handleTimeout(navGeneration) {
    if (navGeneration !== generation || error) return;
    status = 'timeout';
    emit();
  }

  function navigate(nextSource, { force = false, nonce = 0 } = {}) {
    if (!container || !nextSource || !nextSource.href) return false;
    if (!force && frame && nextSource.href === currentFrameSource) return false;
    const frameUrl = withReloadToken(nextSource.href, nonce);
    generation += 1;
    const navGeneration = generation;
    disposeFrame();
    const nextFrame = createFrame({
      document: doc,
      title: 'Obsidian（Ignis）',
      onLoad: () => handleLoad(navGeneration),
      onError: () => handleError(navGeneration)
    });
    nextFrame.mount(container);
    nextFrame.setSource(frameUrl);
    frame = nextFrame;
    currentFrameSource = nextSource.href;
    const nextTimer = createTimer({
      delay: LOAD_HINT_MS,
      onTimeout: () => handleTimeout(navGeneration)
    });
    nextTimer.setSource();
    timer = nextTimer;
    status = 'loading';
    error = '';
    emit();
    return true;
  }

  function mount(nextContainer) {
    container = nextContainer || null;
    if (!container) return false;
    if (frame) {
      frame.mount(container);
      return true;
    }
    if (!source.href) return false;
    return navigate(source, { force: true, nonce: 0 });
  }

  function setConfig(next = {}) {
    const url = stringValue(next.url) || DEFAULT_PUBLIC_URL;
    const urlVault = vaultFromUrl(url);
    const vault = firstValue(next.vault, urlVault, DEFAULT_VAULT);
    const nextConfig = { url, vault };
    let nextSource;
    try {
      nextSource = { href: frameSource({ publicUrl: url, vault }), error: '' };
    } catch (caught) {
      const message = errorMessage(caught);
      if (frame) {
        // An invalid edit fails only the form; the committed frame and its
        // real navigation status/timer stay untouched.
        return { ok: false, error: message, config: { ...config } };
      }
      config = nextConfig;
      error = message;
      status = 'invalid';
      if (timer) {
        timer.dispose();
        timer = null;
      }
      emit();
      return { ok: false, error: message, config: { ...config } };
    }
    const sameSource = Boolean(frame) && nextSource.href === currentFrameSource;
    config = nextConfig;
    source = nextSource;
    error = '';
    if (!frame) {
      if (container) navigate(source, { force: true, nonce: 0 });
      else {
        status = 'loading';
        emit();
      }
    } else if (sameSource) {
      // A same-source save updates configuration only; the real navigation
      // status and timer (loading/timeout/error/loaded) are preserved.
      emit();
    } else {
      navigate(source, { force: true, nonce: 0 });
    }
    return { ok: true, config: { ...config }, source: { ...source } };
  }

  function reset() {
    config = { ...defaults.config };
    source = { ...defaults.source };
    error = source.error;
    reloadNonce = 0;
    if (source.error) {
      status = 'invalid';
      if (timer) {
        timer.dispose();
        timer = null;
      }
      emit();
      return { ...config };
    }
    if (!frame) {
      if (container) navigate(source, { force: true, nonce: 0 });
      else {
        status = 'loading';
        emit();
      }
    } else if (source.href !== currentFrameSource) {
      navigate(source, { force: true, nonce: 0 });
    } else {
      // Same-source reset preserves the real navigation status/timer.
      emit();
    }
    return { ...config };
  }

  function reload() {
    if (!source.href) return false;
    reloadNonce += 1;
    return navigate(source, { force: true, nonce: reloadNonce });
  }

  function dispose() {
    generation += 1;
    disposeFrame();
    container = null;
    listeners.clear();
  }

  return { mount, setConfig, reset, reload, dispose, subscribe, getSnapshot };
}