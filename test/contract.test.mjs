import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFile(resolve(root, path), 'utf8');

test('the panel supports the DSH RC4 browser runtime alongside RC2', async () => {
  const manifest = JSON.parse(await read('package.json'));
  const releases = manifest.engines.dsh.split(' || ');
  assert.ok(releases.includes('0.3.0-rc.2'));
  assert.ok(releases.includes('0.3.0-rc.4'));
  assert.ok(manifest.peerDependencies.react.split(' || ').includes('19.3.1'));
});

test('R0: the panel registers in the real right sidebar, not the main workspace', async () => {
  const sources = [await read('src/client.ts'), await read('dist/client.js')];
  for (const source of sources) {
    assert.match(source, /sidebar\.right\.pane\.tab/);
    assert.match(source, /sidebarRightTabs/);
    assert.match(source, /keepMounted:\s*true/);
    assert.doesNotMatch(source, /sidebar\.footer\.action/);
    assert.doesNotMatch(source, /name:\s*'main'/);
    assert.doesNotMatch(source, /sidebar\.panellist/);
  }
});

test('R4/R5: delivery is client-only with no bundled proxy, host route, or auth material', async () => {
  const manifest = JSON.parse(await read('package.json'));
  assert.equal(manifest.version, '0.2.10');
  assert.ok(manifest.files.includes('lib/index.mjs'));
  assert.ok(!manifest.files.some((entry) => /proxy|experimental/.test(entry)));

  const patch = await read('cordis.patch.yml');
  const patchBody = patch.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(patchBody, /\b(mode|upstream|proxy)\s*:/i);

  const host = await read('lib/index.mjs');
  assert.doesNotMatch(host, /node:http|node:net|createProxy|webServer|connection/);

  const client = await read('dist/client.js');
  for (const forbidden of ['createProxy', 'node:http', 'node:net', 'Authorization', 'x-frame-options', 'content-security-policy', 'upstream']) {
    assert.ok(!client.includes(forbidden), 'client bundle contains ' + forbidden);
  }
});

test('R6: the panel source is TypeScript only and the build chain declares its tools', async () => {
  const manifest = JSON.parse(await read('package.json'));
  assert.equal(manifest.scripts.typecheck, 'tsc -p tsconfig.json');
  assert.equal(manifest.scripts.build, 'node scripts/build.mjs');
  for (const dependency of ['typescript', 'esbuild']) {
    assert.ok(manifest.devDependencies[dependency], 'devDependencies is missing ' + dependency);
  }
  const files = (await readdir(resolve(root, 'src'))).sort();
  assert.deepEqual(files, ['client.css', 'client.ts', 'frame.ts', 'panel.ts', 'url.ts']);
});

test('F1: the frame container is always rendered and the error state is separate', async () => {
  const template = await read('src/client.ts');
  assert.match(template, /createPanelController/);
  assert.match(template, /ignis-frame-container/);
  assert.match(template, /ignis-error/);
  assert.doesNotMatch(template, /source\.error \? h\('div', \{ className: 'ignis-frame-wrap'/);
  assert.match(template, /controller\.mount\(containerRef\.current\)/);
});

test('F2/F3: deep-link helpers and navigation generations are wired', async () => {
  const frame = await read('src/frame.ts');
  assert.match(frame, /buildIgnisSource/);
  assert.match(frame, /vaultFromUrl/);
  const panel = await read('src/panel.ts');
  for (const marker of ['navGeneration', 'generation', 'handleLoad', 'handleError', 'handleTimeout', 'mount(container)']) {
    assert.ok(panel.includes(marker), 'panel controller is missing ' + marker);
  }
  const client = await read('dist/client.js');
  assert.match(client, /data-ignis-generation/);
});

test('R3: the shipped client uses the deployed same-origin entry and notes default', async () => {
  const client = await read('dist/client.js');
  assert.ok(client.includes('legacy-example-vault'));
  assert.ok(client.includes('https://ignis.example/_ignis/'));
  assert.match(client, /\/_ignis\//);
  assert.ok(client.includes('location.origin'));
  assert.match(client, /DEFAULT_VAULT\s*=\s*["']notes["']/);
  // The footer entry was removed; neither the component nor its styles may return.
  assert.ok(!/FooterAction|ignis-footer/.test(client));
});
