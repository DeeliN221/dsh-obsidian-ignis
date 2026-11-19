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
  withReloadToken
} from '../src/frame.mjs';

test('R3: explicit vault precedence and independent default', () => {
  assert.equal(resolveVault({ queryVault: 'second', runtimeVault: 'third', localVault: 'fourth' }), 'second');
  assert.equal(resolveVault({ runtimeVault: 'third', localVault: 'fourth' }), 'third');
  assert.equal(resolveVault({ localVault: 'fourth' }), 'fourth');
  assert.equal(resolveVault({}), DEFAULT_VAULT);
  assert.equal(DEFAULT_VAULT, 'zz-tasknotes-p1-20261119');
  assert.notEqual(resolveVault({}), 'notes');
});

test('R3: initialConfig honours query, runtime, storage, then defaults', () => {
  const query = initialConfig({
    search: '?ignisVault=second&ignisUrl=' + encodeURIComponent('https://ignis.example/'),
    runtime: { vault: 'third', url: 'https://runtime.example/' },
    stored: { vault: 'fourth', url: 'https://stored.example/' }
  });
  assert.deepEqual(query, { url: 'https://ignis.example/', vault: 'second' });

  assert.equal(initialConfig({ runtime: { vault: 'third' }, stored: { vault: 'fourth' } }).vault, 'third');
  assert.equal(initialConfig({ stored: { vault: 'fourth' } }).vault, 'fourth');
  const fallback = initialConfig({});
  assert.equal(fallback.url, DEFAULT_PUBLIC_URL);
  assert.equal(fallback.vault, DEFAULT_VAULT);
  assert.notEqual(fallback.vault, 'notes');
});

test('R4: frameSource embeds only the existing HTTPS entry and keeps the vault', () => {
  const source = frameSource({ publicUrl: 'https://ob.xbugs.site/', vault: DEFAULT_VAULT });
  const url = new URL(source);
  assert.equal(url.origin, 'https://ob.xbugs.site');
  assert.equal(url.pathname, '/');
  assert.equal(url.searchParams.get('vault'), DEFAULT_VAULT);

  assert.equal(new URL(frameSource({})).searchParams.get('vault'), DEFAULT_VAULT);
  assert.throws(() => frameSource({ publicUrl: 'http://ob.xbugs.site/' }), /https/);

  const preserved = new URL(frameSource({ publicUrl: 'https://ob.xbugs.site/?a=1#h', vault: 'v' }));
  assert.equal(preserved.searchParams.get('a'), '1');
  assert.equal(preserved.searchParams.get('vault'), 'v');
  assert.equal(preserved.hash, '#h');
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

  frame.setSource('https://ob.xbugs.site/?vault=zz-tasknotes-p1-20261119');
  assert.equal(element.src, 'https://ob.xbugs.site/?vault=zz-tasknotes-p1-20261119');
  frame.mount(secondSlot);
  assert.equal(secondSlot.children.length, 1);
  assert.equal(firstSlot.children.length, 0);
  assert.equal(frame.element, element);
  assert.equal(frame.getSource(), 'https://ob.xbugs.site/?vault=zz-tasknotes-p1-20261119');

  element.listeners.load[0]();
  assert.equal(loads, 1);
  frame.dispose();
  assert.equal(secondSlot.children.length, 0);
});
