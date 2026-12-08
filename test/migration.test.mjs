import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialConfig, frameSource, DEFAULT_PUBLIC_URL, DEFAULT_VAULT } from '../src/frame.ts';

const legacy = { url: 'https://legacy-ignis.example/', vault: 'legacy-example-vault' };

test('migration: only the exact shipped URL and its prototype vault move to live defaults', () => {
  assert.deepEqual(initialConfig({ stored: legacy }), { url: DEFAULT_PUBLIC_URL, vault: DEFAULT_VAULT });
  assert.equal(frameSource({ publicUrl: DEFAULT_PUBLIC_URL, vault: DEFAULT_VAULT }),
    'https://ignis.example/_ignis/?vault=notes');
  assert.deepEqual(legacy, { url: 'https://legacy-ignis.example/', vault: 'legacy-example-vault' });
});

test('migration: the retired NAS default follows the current page origin', () => {
  const origin = 'https://dsh.example';
  const stored = { url: 'https://legacy-dsh.example/_ignis/', vault: 'notes' };
  assert.deepEqual(initialConfig({ origin, stored }), { url: origin + '/_ignis/', vault: 'notes' });
  assert.deepEqual(initialConfig({ origin, stored: { url: stored.url, vault: 'mine' } }),
    { url: origin + '/_ignis/', vault: 'mine' });
  // Without an explicit origin the fallback deployment is used.
  assert.deepEqual(initialConfig({ stored }), { url: DEFAULT_PUBLIC_URL, vault: 'notes' });
});

test('migration: custom vault remains selected when the old default URL moves', () => {
  assert.deepEqual(initialConfig({ stored: { url: legacy.url, vault: 'my-vault' } }),
    { url: DEFAULT_PUBLIC_URL, vault: 'my-vault' });
});

test('migration: custom URLs, deep links and independently selected prototype vaults remain intact', () => {
  for (const url of ['https://custom.example/', 'https://legacy-ignis.example/?vault=custom&file=A.md#section', 'https://legacy-ignis.example/subpath/', 'https://legacy-ignis.example']) {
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
  const url = 'https://legacy-ignis.example/?vault=explicit&file=A.md#section';
  assert.deepEqual(initialConfig({ search: '?ignisUrl=' + encodeURIComponent(url), runtime: { vault: 'runtime' }, stored: legacy }),
    { url, vault: 'explicit' });
  assert.deepEqual(initialConfig({ search: '?ignisUrl=' + encodeURIComponent(legacy.url) + '&ignisVault=' + legacy.vault, stored: legacy }), legacy);
});

test('security: migrated entry retains HTTPS enforcement and iframe sandbox restrictions', async () => {
  assert.throws(() => frameSource({ publicUrl: 'http://legacy-dsh.example/_ignis/' }), /https:/);
  const { createStableFrame } = await import('../src/frame.ts');
  const attributes = {};
  const frame = createStableFrame({ document: { createElement: () => ({ setAttribute: (key, value) => { attributes[key] = value; }, addEventListener() {} }) } });
  assert.ok(frame.element);
  assert.match(attributes.sandbox, /allow-scripts/);
  assert.doesNotMatch(attributes.sandbox, /allow-top-navigation/);
});
