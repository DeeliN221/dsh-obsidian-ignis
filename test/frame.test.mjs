import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLIC_URL,
  DEFAULT_VAULT,
  createLoadTimer,
  createStableFrame,
  frameSource,
  initialConfig,
  resolveVault,
  sameOriginIgnisUrl,
  withReloadToken
} from '../src/frame.ts';

const DEEP_LINK = 'https://legacy-ignis.example/?vault=explicit-vault&file=Projects%2FProbe.md&x=1#anchor';

test('F2: vault precedence is query > selected URL vault > runtime > storage > default', () => {
  assert.equal(resolveVault({ queryVault: 'q', urlVault: 'u', runtimeVault: 'r', localVault: 'l' }), 'q');
  assert.equal(resolveVault({ urlVault: 'u', runtimeVault: 'r', localVault: 'l' }), 'u');
  assert.equal(resolveVault({ runtimeVault: 'r', localVault: 'l' }), 'r');
  assert.equal(resolveVault({ localVault: 'l' }), 'l');
  assert.equal(resolveVault({}), DEFAULT_VAULT);
  assert.equal(DEFAULT_VAULT, 'notes');
  assert.equal(DEFAULT_PUBLIC_URL, 'https://ignis.example/_ignis/');
  assert.equal(resolveVault({}), 'notes');
});

test('F2: initialConfig keeps the selected URL vault and honours explicit ignisVault', () => {
  const deep = initialConfig({ search: '?ignisUrl=' + encodeURIComponent(DEEP_LINK) });
  assert.equal(deep.url, DEEP_LINK);
  assert.equal(deep.vault, 'explicit-vault');

  const overridden = initialConfig({
    search: '?ignisVault=second&ignisUrl=' + encodeURIComponent(DEEP_LINK)
  });
  assert.equal(overridden.url, DEEP_LINK);
  assert.equal(overridden.vault, 'second');

  assert.equal(initialConfig({ runtime: { vault: 'third' }, stored: { vault: 'fourth' } }).vault, 'third');
  assert.equal(initialConfig({ stored: { vault: 'fourth' } }).vault, 'fourth');
  const fallback = initialConfig({});
  assert.equal(fallback.url, DEFAULT_PUBLIC_URL);
  assert.equal(fallback.vault, DEFAULT_VAULT);
  assert.equal(fallback.vault, 'notes');

  // Deployed pages embed their own origin; a plain-http dev page uses the fallback.
  assert.equal(sameOriginIgnisUrl('https://dsh.example'), 'https://dsh.example/_ignis/');
  assert.equal(sameOriginIgnisUrl('https://dsh.example/some/session?x=1'), 'https://dsh.example/_ignis/');
  assert.equal(sameOriginIgnisUrl('http://localhost:3085'), '');
  assert.equal(sameOriginIgnisUrl('not a url'), '');
  assert.equal(initialConfig({ origin: 'https://dsh.example' }).url, 'https://dsh.example/_ignis/');
  assert.equal(initialConfig({ origin: 'https://dsh.example' }).vault, DEFAULT_VAULT);
  assert.equal(initialConfig({ origin: 'http://localhost:3085' }).url, DEFAULT_PUBLIC_URL);
  assert.equal(initialConfig({ origin: 'https://dsh.example', stored: { url: 'https://custom.example/', vault: 'mine' } }).url,
    'https://custom.example/');

  const urlBeatsRuntime = initialConfig({
    search: '?ignisUrl=' + encodeURIComponent(DEEP_LINK),
    runtime: { vault: 'runtime' },
    stored: { vault: 'stored' }
  });
  assert.equal(urlBeatsRuntime.vault, 'explicit-vault');
});

test('F2: frameSource preserves file, other query parameters, and the hash', () => {
  const source = frameSource({ publicUrl: DEEP_LINK, vault: 'explicit-vault' });
  const url = new URL(source);
  assert.equal(url.origin, 'https://legacy-ignis.example');
  assert.equal(url.searchParams.get('vault'), 'explicit-vault');
  assert.equal(url.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(url.searchParams.get('x'), '1');
  assert.equal(url.hash, '#anchor');

  const overridden = new URL(frameSource({ publicUrl: DEEP_LINK, vault: 'second' }));
  assert.equal(overridden.searchParams.get('vault'), 'second');
  assert.equal(overridden.searchParams.get('file'), 'Projects/Probe.md');

  const fromUrl = new URL(frameSource({ publicUrl: DEEP_LINK }));
  assert.equal(fromUrl.searchParams.get('vault'), 'explicit-vault');
  assert.equal(fromUrl.searchParams.get('file'), 'Projects/Probe.md');

  const fallback = new URL(frameSource({}));
  assert.equal(fallback.searchParams.get('vault'), DEFAULT_VAULT);
  assert.throws(() => frameSource({ publicUrl: 'http://legacy-ignis.example/' }), /https/);
});

test('R2: reload token is additive and does not replace the canonical source', () => {
  const base = frameSource({ vault: 'v' });
  assert.equal(withReloadToken(base, 0), base);
  const reloaded = new URL(withReloadToken(base, 3));
  assert.equal(reloaded.searchParams.get('dshReload'), '3');
  assert.equal(reloaded.searchParams.get('vault'), 'v');
});

function fakeClock() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  return {
    setTimeout(fn, delay) {
      const id = ++sequence;
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    tick(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.fn();
        }
      }
    },
    get size() {
      return timers.size;
    }
  };
}

test('R2: load clears the timer; a source change re-arms; late loads are ignored', () => {
  const clock = fakeClock();
  const timeouts = [];
  const timer = createLoadTimer({
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
    delay: 1000,
    onTimeout: (token) => timeouts.push(token)
  });

  const first = timer.setSource();
  assert.equal(timer.pending, true);
  assert.equal(timer.loaded(first), true);
  assert.equal(timer.pending, false);
  clock.tick(2000);
  assert.deepEqual(timeouts, []);

  const oldToken = timer.setSource();
  const newToken = timer.setSource();
  assert.equal(timer.pending, true);
  assert.equal(timer.loaded(oldToken), false);
  assert.equal(timer.pending, true);
  clock.tick(1000);
  assert.deepEqual(timeouts, [newToken]);
  assert.equal(timer.pending, false);

  const disposed = timer.setSource();
  timer.dispose();
  clock.tick(2000);
  assert.ok(!timeouts.includes(disposed));
});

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

test('R1: the iframe element is created once and survives mount/source changes', () => {
  const document = { createElement: (tagName) => new FakeElement(tagName) };
  let loads = 0;
  const frame = createStableFrame({ document, onLoad: () => { loads += 1; } });
  const firstSlot = new FakeElement('div');
  const secondSlot = new FakeElement('div');

  assert.equal(frame.mount(firstSlot), true);
  const element = frame.element;
  assert.equal(firstSlot.children.length, 1);
  assert.equal(firstSlot.children[0], element);
  frame.mount(firstSlot);
  assert.equal(firstSlot.children.length, 1);

  frame.setSource('https://legacy-ignis.example/?vault=legacy-example-vault');
  assert.equal(element.src, 'https://legacy-ignis.example/?vault=legacy-example-vault');
  frame.mount(secondSlot);
  assert.equal(secondSlot.children.length, 1);
  assert.equal(firstSlot.children.length, 0);
  assert.equal(frame.element, element);
  assert.equal(frame.getSource(), 'https://legacy-ignis.example/?vault=legacy-example-vault');

  element.listeners.load[0]();
  assert.equal(loads, 1);
  frame.dispose();
  assert.equal(secondSlot.children.length, 0);
});
