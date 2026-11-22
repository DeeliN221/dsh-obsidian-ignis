import { readFile, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFile(resolve(root, path), 'utf8');
const manifest = JSON.parse(await read('package.json'));

if (manifest.version !== '0.2.6') throw new Error('release version must be 0.2.6');
if (manifest.dsh?.manifestVersion !== 1) throw new Error('manifestVersion must be 1');
if (manifest.dsh?.client?.platform !== 'web') throw new Error('dsh.client.platform must be web');
if (manifest.exports?.['./client'] !== './dist/client.js') throw new Error('exports ./client must point at dist/client.js');
if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') throw new Error('bundle patch is missing');
// The slots service belongs to renderer; there is no dsh-client-ui-slots package.
for (const provider of ['@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-sidebar-right']) {
  if (!manifest.dsh?.client?.inject?.includes(provider)) throw new Error('client provider is missing: ' + provider);
}
if (manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-slots')) throw new Error('nonexistent slots package blocks activation');
for (const required of ['lib/index.mjs', 'dist/client.js', 'src', 'cordis.patch.yml', 'README.md', 'package.json']) {
  if (!manifest.files?.includes(required)) throw new Error('files is missing ' + required);
}
if (manifest.files?.some((entry) => entry.includes('proxy') || entry.includes('experimental'))) {
  throw new Error('proxy/experimental source must not be delivered');
}

const patch = await read('cordis.patch.yml');
if (!patch.includes('id: dsh-obsidian-ignis')) throw new Error('profile patch does not insert the bundle row');
const patchBody = patch.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
if (/\b(mode|upstream|proxy)\s*:/i.test(patchBody)) throw new Error('bundle patch must not configure a proxy');

const host = await read('lib/index.mjs');
if (/node:http|node:net|createProxy|webServer|connection/.test(host)) throw new Error('host half must stay empty');
if (!/export\s+const\s+name/.test(host)) throw new Error('host half must export name');

// Archived experimental source is checked when present, but is not part of the npm package.
try {
  const experimental = await read('experimental/proxy-unsupported.mjs');
  if (!/NOT DELIVERED/i.test(experimental)) throw new Error('experimental proxy must be marked NOT DELIVERED');
  execFileSync(process.execPath, ['--check', resolve(root, 'experimental/proxy-unsupported.mjs')], { stdio: 'inherit' });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
for (const file of ['lib/index.mjs', 'src/client.template.js', 'src/frame.mjs', 'src/panel.mjs', 'src/url.mjs', 'scripts/build.mjs']) {
  const text = await read(file);
  if (/proxy-unsupported|createProxy/.test(text)) throw new Error(file + ' must not import the unsupported proxy');
}

for (const file of ['lib/index.mjs', 'src/panel.mjs', 'dist/client.js']) {
  execFileSync(process.execPath, ['--check', resolve(root, file)], { stdio: 'inherit' });
}

const client = await read('dist/client.js');
const required = [
  'sidebar.right.pane.tab',
  'sidebarRightTabs',
  'keepMounted: true',
  'createPanelController',
  'ignis-frame-container',
  'data-ignis-generation',
  'zz-tasknotes-p1-20261119',
  'https://dsh.nas.xbugs.site/_ignis/',
  "DEFAULT_VAULT = 'notes'",
  '重新载入',
  '新标签打开'
];
for (const marker of required) {
  if (!client.includes(marker)) throw new Error('client bundle is missing ' + marker);
}
const forbidden = [
  "name: 'main'",
  'sidebar.panellist',
  'sidebar.footer.action',
  'createProxy',
  'node:http',
  'node:net',
  'Authorization',
  'x-frame-options',
  'content-security-policy',
  'upstream'
];
for (const marker of forbidden) {
  if (client.includes(marker)) throw new Error('client bundle must not contain ' + marker);
}
if (client.includes('/*__URL_HELPERS__*/') || client.includes('/*__FRAME_HELPERS__*/') || client.includes('/*__PANEL_HELPERS__*/') || client.includes('__IGNIS_CSS_PLACEHOLDER__')) {
  throw new Error('build placeholders remain');
}
if (!client.includes('__ModuleLoader__.load')) throw new Error('client bundle is not a lazy DSH bundle');

const panel = await read('src/panel.mjs');
for (const marker of ['generation', 'handleLoad', 'handleError', 'handleTimeout', 'navGeneration', 'mount(container)']) {
  if (!panel.includes(marker)) throw new Error('panel controller is missing ' + marker);
}
const frame = await read('src/frame.mjs');
if (!frame.includes('buildIgnisSource') || !frame.includes('vaultFromUrl')) throw new Error('frame helpers must preserve deep-link URL data');
const url = await read('src/url.mjs');
if (!url.includes('buildIgnisSource') || !url.includes('vaultFromUrl')) throw new Error('url helpers must preserve deep-link URL data');

await access(resolve(root, 'dist/client.js'));
console.log('check: manifest, client-only patch, empty host, rightbar tab, controller, and client bundle OK');