import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPanelController } from '../src/panel.mjs';

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.parentNode = null;
    this.src = '';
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
}

function makeHarness({ initial, defaults } = {}) {
  const doc = { createElement: (tagName) => new FakeElement(tagName) };
  const frames = [];
  const timers = [];
  const createFrame = (options) => {
    const element = doc.createElement('iframe');
    const frame = {
      options,
      element,
      src: '',
      mounted: false,
      disposed: false,
      mount(container) {
        container.appendChild(element);
        this.mounted = true;
        return true;
      },
      setSource(src) {
        this.src = src;
        element.src = src;
      },
      dispose() {
        this.disposed = true;
        if (element.parentNode) element.parentNode.removeChild(element);
      }
    };
    frames.push(frame);
    return frame;
  };
  const createTimer = (options) => {
    const timer = {
      options,
      pending: false,
      cleared: false,
      setSource() {
        this.pending = true;
        return 1;
      },
      loaded() {
        this.cleared = true;
        this.pending = false;
        return true;
      },
      dispose() {
        this.cleared = true;
        this.pending = false;
      },
      fire() {
        if (!this.cleared && this.pending) {
          this.pending = false;
          this.options.onTimeout();
        }
      }
    };
    timers.push(timer);
    return timer;
  };
  const controller = createPanelController({
    document: doc,
    initial,
    defaults,
    createFrame,
    createTimer
  });
  return { controller, container: new FakeElement('div'), frames, timers };
}

test('F1: invalid initial URL can be corrected and reset mounts the frame', () => {
  const harness = makeHarness({
    initial: { url: 'http://bad.example/', vault: 'v' },
    defaults: { url: 'https://ob.example/', vault: 'zz-tasknotes-p1-20261119' }
  });
  assert.equal(harness.controller.getSnapshot().status, 'invalid');
  assert.equal(harness.controller.mount(harness.container), false);
  assert.equal(harness.frames.length, 0);
  assert.equal(harness.container.children.length, 0);

  const saved = harness.controller.setConfig({
    url: 'https://ob.example/?vault=explicit&file=Projects%2FProbe.md',
    vault: ''
  });
  assert.equal(saved.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.frames[0].mounted, true);
  assert.equal(harness.container.children.length, 1);
  const savedUrl = new URL(harness.frames[0].src);
  assert.equal(savedUrl.searchParams.get('vault'), 'explicit');
  assert.equal(savedUrl.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(harness.controller.getSnapshot().status, 'loading');

  const resetConfig = harness.controller.reset();
  assert.deepEqual(resetConfig, { url: 'https://ob.example/', vault: 'zz-tasknotes-p1-20261119' });
  assert.equal(harness.frames.length, 2);
  assert.equal(harness.frames[0].disposed, true);
  assert.equal(harness.frames[1].mounted, true);
  assert.equal(harness.container.children.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
});

test('F1: an invalid edit keeps the mounted frame and a matching valid edit reuses it', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/?vault=v', vault: 'v' },
    defaults: { url: 'https://ob.example/?vault=v', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frame = harness.frames[0];
  const timer = harness.timers[0];
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timer.pending, true);
  const invalid = harness.controller.setConfig({ url: 'http://bad.example/', vault: 'v' });
  assert.equal(invalid.ok, false);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(harness.controller.getSnapshot().error, '');
  assert.equal(frame.disposed, false);
  assert.equal(timer.pending, true);
  assert.equal(harness.container.children.length, 1);

  const restored = harness.controller.setConfig({ url: 'https://ob.example/?vault=v', vault: 'v' });
  assert.equal(restored.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timer.pending, true);
  frame.options.onLoad();
  assert.equal(harness.controller.getSnapshot().status, 'loaded');
  assert.equal(timer.cleared, true);
});

test('F3: stale load/error/timeout callbacks cannot touch the current navigation', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/A', vault: 'v' },
    defaults: { url: 'https://ob.example/A', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frameA = harness.frames[0];
  const timerA = harness.timers[0];
  const loadA = frameA.options.onLoad;

  harness.controller.setConfig({ url: 'https://ob.example/B', vault: 'v' });
  const frameB = harness.frames[1];
  const timerB = harness.timers[1];
  assert.equal(frameA.disposed, true);
  assert.equal(timerA.cleared, true);
  assert.equal(harness.controller.getSnapshot().status, 'loading');

  loadA();
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timerB.pending, true);
  assert.equal(timerB.cleared, false);

  timerB.fire();
  assert.equal(harness.controller.getSnapshot().status, 'timeout');

  harness.controller.reload();
  const frameC = harness.frames[2];
  const timerC = harness.timers[2];
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  frameB.options.onLoad();
  frameB.options.onError();
  timerB.fire();
  assert.equal(harness.controller.getSnapshot().status, 'loading');

  frameC.options.onLoad();
  assert.equal(harness.controller.getSnapshot().status, 'loaded');
  assert.equal(timerC.cleared, true);

  const generation = harness.controller.getSnapshot().generation;
  harness.controller.mount(harness.container);
  assert.equal(harness.controller.getSnapshot().generation, generation);
  assert.equal(harness.frames.length, 3);
  assert.equal(harness.frames[2], frameC);
  assert.equal(harness.container.children[0], frameC.element);

  harness.controller.dispose();
  assert.equal(frameC.disposed, true);
  assert.equal(harness.container.children.length, 0);
});

test('F2: an explicit form vault beats the form URL vault and preserves file data', () => {
  const deep = 'https://ob.example/?vault=url-vault&file=Projects%2FProbe.md';
  const harness = makeHarness({
    initial: { url: deep, vault: '' },
    defaults: { url: 'https://ob.example/', vault: 'zz-tasknotes-p1-20261119' }
  });
  harness.controller.mount(harness.container);
  const initialUrl = new URL(harness.frames[0].src);
  assert.equal(initialUrl.searchParams.get('vault'), 'url-vault');
  assert.equal(initialUrl.searchParams.get('file'), 'Projects/Probe.md');

  harness.controller.setConfig({ url: deep, vault: 'form-vault' });
  const formUrl = new URL(harness.frames[harness.frames.length - 1].src);
  assert.equal(formUrl.searchParams.get('vault'), 'form-vault');
  assert.equal(formUrl.searchParams.get('file'), 'Projects/Probe.md');

  harness.controller.setConfig({ url: deep, vault: '' });
  const urlUrl = new URL(harness.frames[harness.frames.length - 1].src);
  assert.equal(urlUrl.searchParams.get('vault'), 'url-vault');
  assert.equal(urlUrl.searchParams.get('file'), 'Projects/Probe.md');
});

test('F2: an initial deep link keeps its file, extra query, and hash', () => {
  const deep = 'https://ob.example/?vault=explicit&file=Projects%2FProbe.md&x=1#anchor';
  const harness = makeHarness({
    initial: { url: deep, vault: '' },
    defaults: { url: 'https://ob.example/', vault: 'zz-tasknotes-p1-20261119' }
  });
  harness.controller.mount(harness.container);
  const url = new URL(harness.frames[0].src);
  assert.equal(url.searchParams.get('vault'), 'explicit');
  assert.equal(url.searchParams.get('file'), 'Projects/Probe.md');
  assert.equal(url.searchParams.get('x'), '1');
  assert.equal(url.hash, '#anchor');
});


test('B: a same-source save does not fake loaded and keeps the pending timer', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/?vault=v', vault: 'v' },
    defaults: { url: 'https://ob.example/?vault=v', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frame = harness.frames[0];
  const timer = harness.timers[0];
  assert.equal(harness.controller.getSnapshot().status, 'loading');

  const saved = harness.controller.setConfig({ url: 'https://ob.example/?vault=v', vault: 'v' });
  assert.equal(saved.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timer.pending, true);

  frame.options.onLoad();
  assert.equal(harness.controller.getSnapshot().status, 'loaded');
  assert.equal(timer.cleared, true);
});

test('B: a same-source save/reset keeps the real timeout; reload starts fresh', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/A', vault: 'v' },
    defaults: { url: 'https://ob.example/A', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frame = harness.frames[0];
  harness.timers[0].fire();
  assert.equal(harness.controller.getSnapshot().status, 'timeout');

  const saved = harness.controller.setConfig({ url: 'https://ob.example/A', vault: 'v' });
  assert.equal(saved.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(frame.disposed, false);
  assert.equal(harness.timers.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'timeout');

  harness.controller.reset();
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.timers.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'timeout');

  harness.controller.reload();
  assert.equal(harness.frames.length, 2);
  assert.equal(harness.timers.length, 2);
  assert.equal(harness.timers[1].pending, true);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
});

test('B: a same-source save preserves frame-error; reload starts a new navigation', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/A', vault: 'v' },
    defaults: { url: 'https://ob.example/A', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frame = harness.frames[0];
  frame.options.onError();
  assert.equal(harness.controller.getSnapshot().status, 'error');

  const saved = harness.controller.setConfig({ url: 'https://ob.example/A', vault: 'v' });
  assert.equal(saved.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'error');

  harness.controller.reload();
  assert.equal(harness.frames.length, 2);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
});

test('B: an invalid edit keeps the pending timer and restoring the same source lets it fire', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/A', vault: 'v' },
    defaults: { url: 'https://ob.example/A', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const frame = harness.frames[0];
  const timer = harness.timers[0];

  const invalid = harness.controller.setConfig({ url: 'http://bad.example/', vault: 'v' });
  assert.equal(invalid.ok, false);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(harness.controller.getSnapshot().error, '');
  assert.equal(frame.disposed, false);
  assert.equal(timer.pending, true);

  const restored = harness.controller.setConfig({ url: 'https://ob.example/A', vault: 'v' });
  assert.equal(restored.ok, true);
  assert.equal(harness.frames.length, 1);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timer.pending, true);

  timer.fire();
  assert.equal(harness.controller.getSnapshot().status, 'timeout');
});

test('B: loading -> invalid HTTP -> same-source reset keeps the timer', () => {
  const harness = makeHarness({
    initial: { url: 'https://ob.example/A', vault: 'v' },
    defaults: { url: 'https://ob.example/A', vault: 'v' }
  });
  harness.controller.mount(harness.container);
  const timer = harness.timers[0];
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  assert.equal(timer.pending, true);

  const invalid = harness.controller.setConfig({ url: 'http://bad.example/', vault: 'v' });
  assert.equal(invalid.ok, false);
  harness.controller.reset();

  assert.equal(harness.frames.length, 1);
  assert.equal(timer.pending, true);
  assert.equal(harness.controller.getSnapshot().status, 'loading');
  timer.fire();
  assert.equal(harness.controller.getSnapshot().status, 'timeout');
  assert.notEqual(harness.controller.getSnapshot().status, 'loaded');
});
