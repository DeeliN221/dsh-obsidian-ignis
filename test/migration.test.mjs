import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Config } from '../lib/index.mjs';
import { initialConfig, resolveInitialConfig, frameSource, DEFAULT_PUBLIC_URL, DEFAULT_VAULT } from '../src/frame.ts';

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

const publicOrigins = ['https://home.example.test', 'https://mac.example.test', 'https://work.example.test'];
const oldRoot = 'https://private.example.test:8443/';
const migration = {
  origins: publicOrigins,
  legacyUrls: [oldRoot, 'https://old-notes.example.test/entry/']
};

test('the Host publishes an optional volatile migration object with empty defaults', () => {
  assert.equal(Config.dict.migration.meta.volatile, true);
  assert.deepEqual(Config({}).migration.get(), { origins: [], legacyUrls: [] });
  assert.deepEqual(Config({ migration }).migration.get(), migration);
});

test('deployment migration matches an exact configured base and keeps vault, file and hash', () => {
  const suffix = '?vault=selected&file=Projects%2FA.md#heading';
  const stored = { url: oldRoot + suffix, vault: 'saved-vault' };
  for (const origin of publicOrigins) {
    const result = resolveInitialConfig({ origin, stored, migration });
    const url = origin + '/_ignis/' + suffix;
    assert.deepEqual(result.config, { url, vault: 'selected' });
    assert.deepEqual(result.savedUrlMigration, { previousUrl: stored.url, url });
    assert.equal(frameSource({ publicUrl: result.config.url, vault: result.config.vault }), url);
  }
  assert.equal(stored.url, oldRoot + suffix);
  assert.equal(initialConfig({ origin: publicOrigins[0], migration,
    stored: { url: migration.legacyUrls[1], vault: 'custom' } }).vault, 'custom');
});

test('deployment migration leaves unlisted and plain HTTP page origins alone', () => {
  const stored = { url: oldRoot, vault: 'notes' };
  for (const origin of [undefined, 'http://localhost:3080', 'https://localhost:3080',
    'https://home.example.test:8443', 'https://private-device.example.test',
    'https://home.example.test.other.test', 'https://home.example.test/custom']) {
    const result = resolveInitialConfig({ origin, stored, migration });
    assert.deepEqual(result.config, stored);
    assert.equal(result.savedUrlMigration, undefined);
  }
  assert.equal(initialConfig({ origin: publicOrigins[0], stored }).url, oldRoot);
});

test('deployment migration preserves unlisted bases, paths and custom query parameters', () => {
  const origin = publicOrigins[0];
  for (const url of ['https://private.example.test/', 'https://private.example.test:8444/',
    'https://private.example.test:8443/custom/', 'https://private.example.test.other.test:8443/',
    'https://other.example.test@private.example.test:8443/', 'http://private.example.test:8443/',
    oldRoot + '?vault=notes&custom=retained', oldRoot + '?token=opaque',
    'https://old-notes.example.test/entry/extra/', 'not a URL']) {
    const result = resolveInitialConfig({ origin, stored: { url }, migration });
    assert.equal(result.config.url, url);
    assert.equal(result.savedUrlMigration, undefined);
  }
});

test('deployment migration preserves explicit query and runtime URLs and the selected vault', () => {
  const origin = publicOrigins[0];
  const stored = { url: oldRoot, vault: 'saved' };
  const explicit = oldRoot + '?file=explicit.md';
  for (const options of [{ search: '?ignisUrl=' + encodeURIComponent(explicit) }, { runtime: { url: explicit } }]) {
    const result = resolveInitialConfig({ origin, stored, migration, ...options });
    assert.equal(result.config.url, explicit);
    assert.equal(result.savedUrlMigration, undefined);
  }
  const result = resolveInitialConfig({ origin, stored, migration, search: '?ignisVault=query' });
  assert.deepEqual(result.config, { url: origin + '/_ignis/', vault: 'query' });
  assert.deepEqual(result.savedUrlMigration, { previousUrl: oldRoot, url: origin + '/_ignis/' });
  const next = resolveInitialConfig({ origin, migration, stored: { url: result.config.url, vault: 'saved' } });
  assert.equal(next.savedUrlMigration, undefined);
  assert.equal(next.config.vault, 'saved');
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
