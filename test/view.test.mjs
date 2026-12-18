import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config } from '../lib/index.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientSource = await readFile(resolve(root, 'dist/client.js'), 'utf8');
const STORAGE_KEY = 'dsh-obsidian-ignis.config';
const DEEP_LINK = 'https://legacy-ignis.example/?vault=explicit&file=Projects%2FProbe.md#anchor';

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this.src = '';
    this.className = '';
    this.title = '';
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  addEventListener(name, listener) {
    (this.listeners[name] || (this.listeners[name] = [])).push(listener);
  }
}

function flatten(value) {
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (value === null || value === undefined || value === false) return [];
  return [value];
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  return flatten(node.children).map(textOf).join('');
}

function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  for (const child of flatten(node.children)) {
    const found = find(child, predicate);
    if (found) return found;
  }
  return null;
}

function createStorage(overrides = {}) {
  const map = new Map();
  return {
    map,
    getItem(key) {
      if (overrides.getItem) return overrides.getItem(key);
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (overrides.setItem) return overrides.setItem(key, value);
      map.set(key, String(value));
    },
    removeItem(key) {
      if (overrides.removeItem) return overrides.removeItem(key);
      map.delete(key);
    }
  };
}

function withFakeTimers(callback) {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  let sequence = 0;
  globalThis.setTimeout = (fn, delay) => {
    const id = ++sequence;
    timers.set(id, { fn, delay });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    timers.delete(id);
  };
  try {
    return callback(timers);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
}

function createFakeReact() {
  let hookIndex = 0;
  const states = [];
  const refs = [];
  const mounted = new Map();
  let effects = [];
  let dirty = false;
  let tree = null;
  let Panel = null;

  function createElement(type, props, ...children) {
    const normalizedProps = props ? { ...props } : {};
    if (props && props.ref && typeof props.ref === 'object' && !props.ref.current && typeof type === 'string') {
      props.ref.current = new FakeElement(type);
    }
    return { type, props: normalizedProps, children: children.length <= 1 ? children[0] : children };
  }

  function useState(initial) {
    const index = hookIndex++;
    if (!states[index]) states[index] = { value: typeof initial === 'function' ? initial() : initial };
    const slot = states[index];
    return [slot.value, (next) => {
      slot.value = typeof next === 'function' ? next(slot.value) : next;
      dirty = true;
    }];
  }

  function useRef(initial) {
    const index = hookIndex++;
    if (!refs[index]) refs[index] = { current: initial };
    return refs[index];
  }

  function useEffect(effect, deps) {
    const index = hookIndex++;
    effects.push({ index, effect, deps: deps || null });
  }

  function useSyncExternalStore(subscribe, getSnapshot) {
    const value = getSnapshot();
    useEffect(() => subscribe(() => { dirty = true; }), []);
    return value;
  }

  const React = { createElement, useState, useRef, useEffect, useSyncExternalStore };

  function render(Component) {
    Panel = Component;
    hookIndex = 0;
    effects = [];
    dirty = false;
    tree = Panel();
    while (tree && typeof tree.type === 'function') tree = tree.type(tree.props);
    for (const effect of effects) {
      const previous = mounted.get(effect.index);
      if (previous !== undefined) {
        if (!effect.deps || effect.deps.length === 0) continue;
        if (previous.length === effect.deps.length && previous.every((value, index) => value === effect.deps[index])) continue;
      }
      mounted.set(effect.index, effect.deps ? [...effect.deps] : null);
      effect.effect();
    }
  }

  function flush() {
    let guard = 0;
    while (dirty) {
      if (++guard > 30) throw new Error('view render loop');
      render(Panel);
    }
  }

  function initial(Component) {
    render(Component);
    flush();
  }

  return { React, initial, flush, getTree: () => tree };
}

function createViewHarness(storage, search = '', origin, config, runtime = {}) {
  return withFakeTimers(() => {
    const fakeDocument = { createElement: (tagName) => new FakeElement(tagName) };
    let factory = null;
    const fakeWindow = {
      document: fakeDocument,
      location: { search, origin },
      localStorage: storage,
      __ModuleLoader__: { load: (entry) => { factory = entry.factory; } }
    };
    const fakeGlobal = { __DSH_IGNIS_CONFIG__: runtime };
    new Function('window', 'globalThis', clientSource)(fakeWindow, fakeGlobal);
    if (!factory) throw new Error('client module factory was not captured');
    const react = createFakeReact();
    const plugin = factory((id) => {
      if (id === 'react') return react.React;
      throw new Error('unexpected module: ' + id);
    });
    let Panel = null;
    const ctx = {
      inject(names, callback) {
        if (names.includes('sidebarRightTabs')) {
          callback({
            effect(fn) {
              fn();
              return () => {};
            },
            sidebarRightTabs: { register() { return () => {}; } }
          });
        }
      },
      slots: {
        inject(name, callback) { callback(); },
        register(options, component) {
          if (options && options.name === 'sidebar.right.pane.tab') Panel = component;
          return () => {};
        }
      },
      get() { return { openTab() {} }; }
    };
    plugin.apply(ctx, config);
    if (!Panel) throw new Error('rightbar panel was not registered');
    react.initial(Panel);
    const tree = react.getTree();
    const containerNode = find(tree, (node) => node.type === 'div' && String(node.props.className || '').includes('ignis-frame-container'));
    if (!containerNode) throw new Error('frame container not found');
    return { react, container: containerNode.props.ref.current, storage };
  });
}

function openSettings(harness) {
  const button = find(harness.react.getTree(), (node) => node.type === 'button' && textOf(node) === '设置');
  if (!button) throw new Error('settings button not found');
  button.props.onClick();
  harness.react.flush();
}

function changeInput(harness, type, value) {
  const input = find(harness.react.getTree(), (node) => node.type === 'input' && node.props.type === type);
  if (!input) throw new Error('input not found: ' + type);
  input.props.onChange({ target: { value } });
  harness.react.flush();
}

function submit(harness) {
  withFakeTimers(() => {
    const form = find(harness.react.getTree(), (node) => node.type === 'form');
    if (!form) throw new Error('form not found');
    form.props.onSubmit({ preventDefault() {} });
    harness.react.flush();
  });
}

function clickReset(harness) {
  withFakeTimers(() => {
    const button = find(harness.react.getTree(), (node) => node.type === 'button' && textOf(node) === '恢复默认');
    if (!button) throw new Error('reset button not found');
    button.props.onClick({ preventDefault() {} });
    harness.react.flush();
  });
}

function frameUrl(harness) {
  const iframe = harness.container.children[0];
  return iframe ? new URL(iframe.src) : null;
}

function formError(harness) {
  const node = find(harness.react.getTree(), (item) => item.type === 'p' && String(item.props.className || '').includes('ignis-form-error'));
  return node ? textOf(node) : '';
}

function statusText(harness) {
  const node = find(harness.react.getTree(), (item) => item.type === 'p' && String(item.props.className || '').includes('ignis-status'));
  return node ? textOf(node) : '';
}

test('A/F1: the actual template save persists config; a new panel restores URL/vault/file/hash', () => {
  const storage = createStorage();
  const first = createViewHarness(storage);
  const initialUrl = frameUrl(first);
  assert.ok(initialUrl);
  assert.equal(initialUrl.searchParams.get('vault'), 'notes');
  const initialSrc = first.container.children[0].src;

  openSettings(first);
  changeInput(first, 'url', 'http://bad.example/');
  submit(first);
  assert.match(formError(first), /https:/);
  assert.equal(first.container.children[0].src, initialSrc);
  assert.equal(storage.map.size, 0);

  changeInput(first, 'url', DEEP_LINK);
  changeInput(first, 'text', 'explicit');
  submit(first);
  const savedUrl = frameUrl(first);
  assert.equal(savedUrl.searchParams.get('vault'), 'explicit');
  assert.equal(savedUrl.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(savedUrl.hash, '#anchor');
  const saved = JSON.parse(storage.map.get(STORAGE_KEY));
  assert.equal(saved.url, DEEP_LINK);
  assert.equal(saved.vault, 'explicit');

  const second = createViewHarness(storage);
  const secondUrl = frameUrl(second);
  assert.equal(secondUrl.searchParams.get('vault'), 'explicit');
  assert.equal(secondUrl.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(secondUrl.hash, '#anchor');
});

test('A: the actual template reset clears storage; a new panel returns to defaults', () => {
  const storage = createStorage();
  const first = createViewHarness(storage);
  openSettings(first);
  changeInput(first, 'url', DEEP_LINK);
  changeInput(first, 'text', 'explicit');
  submit(first);
  assert.ok(storage.map.has(STORAGE_KEY));

  openSettings(first);
  clickReset(first);
  const stored = JSON.parse(storage.map.get(STORAGE_KEY));
  assert.equal(stored.url, '');
  assert.equal(stored.vault, '');
  const resetUrl = frameUrl(first);
  assert.equal(resetUrl.origin, 'https://ignis.example');
  assert.equal(resetUrl.searchParams.get('vault'), 'notes');

  const second = createViewHarness(storage);
  const secondUrl = frameUrl(second);
  assert.equal(secondUrl.origin, 'https://ignis.example');
  assert.equal(secondUrl.searchParams.get('vault'), 'notes');
});

test('A: the actual template embeds the page origin and its own vault', () => {
  const storage = createStorage();
  const harness = createViewHarness(storage, '', 'https://dsh.example');
  const url = frameUrl(harness);
  assert.equal(url.origin, 'https://dsh.example');
  assert.equal(url.pathname, '/_ignis/');
  assert.equal(url.searchParams.get('vault'), 'notes');
});

test('A: the actual template still navigates when storage setItem throws', () => {
  const storage = createStorage({
    setItem() {
      throw new Error('quota');
    }
  });
  const harness = createViewHarness(storage);
  openSettings(harness);
  changeInput(harness, 'url', 'https://legacy-ignis.example/?vault=restricted&file=Projects%2FProbe.md');
  changeInput(harness, 'text', 'restricted');
  submit(harness);
  const url = frameUrl(harness);
  assert.equal(url.searchParams.get('vault'), 'restricted');
  assert.equal(url.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(storage.map.size, 0);
});

test('the built client migrates stored URLs through Host-synced Config without saving transient vault overrides', () => {
  const origin = 'https://device.example.test';
  const oldRoot = 'https://old-device.example.test:8443/';
  const config = Config({ migration: { origins: [origin], legacyUrls: [oldRoot] } });
  const stored = { url: oldRoot + '?file=Projects%2FProbe.md#anchor', vault: 'saved' };
  const storage = createStorage();
  storage.map.set(STORAGE_KEY, JSON.stringify(stored));
  const harness = createViewHarness(storage, '?ignisVault=explicit', origin, config);
  const url = frameUrl(harness);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, '/_ignis/');
  assert.equal(url.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(url.searchParams.get('vault'), 'explicit');
  assert.equal(url.hash, '#anchor');
  assert.deepEqual(JSON.parse(storage.map.get(STORAGE_KEY)), {
    url: origin + '/_ignis/?file=Projects%2FProbe.md#anchor', vault: 'saved'
  });
});

test('the built client keeps an explicit URL and saved settings on unlisted page origins', () => {
  const origin = 'https://device.example.test';
  const oldRoot = 'https://old-device.example.test:8443/';
  const config = Config({ migration: { origins: [origin], legacyUrls: [oldRoot] } });
  const stored = { url: oldRoot, vault: 'saved' };
  for (const [pageOrigin, search, runtime] of [
    ['https://private-device.example.test', '', {}],
    [origin, '?ignisUrl=' + encodeURIComponent(oldRoot), {}],
    [origin, '', { url: oldRoot }]
  ]) {
    const storage = createStorage();
    storage.map.set(STORAGE_KEY, JSON.stringify(stored));
    const harness = createViewHarness(storage, search, pageOrigin, config, runtime);
    assert.equal(frameUrl(harness).origin, new URL(oldRoot).origin);
    assert.deepEqual(JSON.parse(storage.map.get(STORAGE_KEY)), stored);
  }
});

test('B: the actual template only reports loaded after the iframe load event', () => {
  const storage = createStorage();
  const harness = createViewHarness(storage);
  openSettings(harness);
  submit(harness);
  assert.match(statusText(harness), /正在载入/);

  const iframe = harness.container.children[0];
  iframe.listeners.load[0]();
  harness.react.flush();
  assert.match(statusText(harness), /如内容未显示，请点击重新载入/);
});