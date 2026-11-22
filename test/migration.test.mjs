import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialConfig, frameSource, DEFAULT_PUBLIC_URL, DEFAULT_VAULT } from '../src/frame.mjs';

const legacy = { url: 'https://ob.xbugs.site/', vault: 'zz-tasknotes-p1-20261119' };

test('migration: only the exact shipped URL and its prototype vault move to live defaults', () => {
  assert.deepEqual(initialConfig({ stored: legacy }), { url: DEFAULT_PUBLIC_URL, vault: DEFAULT_VAULT });
  assert.equal(frameSource({ publicUrl: DEFAULT_PUBLIC_URL, vault: DEFAULT_VAULT }),
    'https://dsh.nas.xbugs.site/_ignis/?vault=notes');
  assert.deepEqual(legacy, { url: 'https://ob.xbugs.site/', vault: 'zz-tasknotes-p1-20261119' });
});

test('migration: custom vault remains selected when the old default URL moves', () => {
  assert.deepEqual(initialConfig({ stored: { url: legacy.url, vault: 'my-vault' } }),
    { url: DEFAULT_PUBLIC_URL, vault: 'my-vault' });
});

test('migration: custom URLs, deep links and independently selected prototype vaults remain intact', () => {
  for (const url of ['https://custom.example/', 'https://ob.xbugs.site/?vault=custom&file=A.md#section', 'https://ob.xbugs.site/subpath/', 'https://ob.xbugs.site']) {
    const stored = { url, vault: legacy.vault };
    const selected = initialConfig({ stored });
    assert.equal(selected.url, url);
    assert.equal(selected.vault, new URL(url).searchParams.get('vault') || legacy.vault);
  }
  assert.equal(initialConfig({ stored: { vault: legacy.vault } }).vault, legacy.vault);
});

test('migration: explicit query and runtime configuration continue to override saved defaults', () => {
  assert.equal(initialConfig({ search: '?ignisVault=query', runtime: { vault: 'runtime' }, stored: legacy }).vault, 'query');
  assert.deepEqual(initialConfig({ runtime: { url: 'https://custom.example/', vault: 'runtime' }, stored: legacy }),
    { url: 'https://custom.example/', vault: 'runtime' });
  const url = 'https://ob.xbugs.site/?vault=explicit&file=A.md#section';
  assert.deepEqual(initialConfig({ search: '?ignisUrl=' + encodeURIComponent(url), runtime: { vault: 'runtime' }, stored: legacy }),
    { url, vault: 'explicit' });
  assert.deepEqual(initialConfig({ search: '?ignisUrl=' + encodeURIComponent(legacy.url) + '&ignisVault=' + legacy.vault, stored: legacy }), legacy);
});

test('security: migrated entry retains HTTPS enforcement and iframe sandbox restrictions', async () => {
  assert.throws(() => frameSource({ publicUrl: 'http://dsh.nas.xbugs.site/_ignis/' }), /https:/);
  const { createStableFrame } = await import('../src/frame.mjs');
  const attributes = {};
  const frame = createStableFrame({ document: { createElement: () => ({ setAttribute: (key, value) => { attributes[key] = value; }, addEventListener() {} }) } });
  assert.ok(frame.element);
  assert.match(attributes.sandbox, /allow-scripts/);
  assert.doesNotMatch(attributes.sandbox, /allow-top-navigation/);
});
