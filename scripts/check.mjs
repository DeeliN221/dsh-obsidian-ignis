import { readFile, access, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFile(resolve(root, path), 'utf8');
const manifest = JSON.parse(await read('package.json'));

if (manifest.version !== '0.2.10') throw new Error('release version must be 0.2.10');
if (manifest.dsh?.manifestVersion !== 1) throw new Error('manifestVersion must be 1');
if (manifest.dsh?.client?.platform !== 'web') throw new Error('dsh.client.platform must be web');
if (manifest.exports?.['./client'] !== './dist/client.js') throw new Error('exports ./client must point at dist/client.js');
if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') throw new Error('bundle patch is missing');
// The slots service belongs to renderer; there is no dsh-client-ui-slots package.
for (const provider of ['@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-sidebar-right']) {
  if (!manifest.dsh?.client?.inject?.includes(provider)) throw new Error('client provider is missing: ' + provider);
}
if (manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-slots')) throw new Error('nonexistent slots package blocks activation');
for (const required of ['lib/index.mjs', 'dist/client.js', 'src', 'scripts', 'tsconfig.json', 'cordis.patch.yml', 'README.md', 'package.json']) {
  if (!manifest.files?.includes(required)) throw new Error('files is missing ' + required);
}
if (manifest.files?.some((entry) => entry.includes('proxy') || entry.includes('experimental'))) {
  throw new Error('proxy/experimental source must not be delivered');
}
for (const script of ['build', 'typecheck', 'check', 'test']) {
  if (!manifest.scripts?.[script]) throw new Error('package scripts is missing ' + script);
}
for (const dependency of ['typescript', 'esbuild']) {
  if (!manifest.devDependencies?.[dependency]) throw new Error('devDependencies is missing ' + dependency);
}
await access(resolve(root, 'tsconfig.json')).catch(() => { throw new Error('tsconfig.json is missing'); });

// The panel source is TypeScript only; shipping untyped .mjs again must fail the gate.
const sourceFiles = (await readdir(resolve(root, 'src'))).sort();
for (const file of sourceFiles) {
  if (!/\.(ts|css)$/.test(file)) throw new Error('src must stay TypeScript/CSS only: src/' + file);
}
for (const file of ['url.ts', 'frame.ts', 'panel.ts', 'client.ts', 'client.css']) {
  if (!sourceFiles.includes(file)) throw new Error('src is missing ' + file);
}

const patch = await read('cordis.patch.yml');
if (!patch.includes('id: dsh-obsidian-ignis')) throw new Error('profile patch does not insert the bundle row');
const patchBody = patch.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
if (/\b(mode|upstream|proxy)\s*:/i.test(patchBody)) throw new Error('bundle patch must not configure a proxy');

const host = await read('lib/index.mjs');
if (/node:http|node:net|createProxy|webServer|connection/.test(host)) throw new Error('host half must not register network behavior');
if (!/export\s+const\s+name/.test(host)) throw new Error('host half must export name');

for (const file of ['lib/index.mjs', 'src/client.ts', 'src/frame.ts', 'src/panel.ts', 'src/url.ts', 'scripts/build.mjs']) {
  const text = await read(file);
  if (/proxy-unsupported|createProxy/.test(text)) throw new Error(file + ' must not import the unsupported proxy');
}

const client = await read('dist/client.js');
const requiredMarkers = [
  [/id: 'dsh-obsidian-ignis'/, 'lazy module id'],
  [/sidebar\.right\.pane\.tab/, 'sidebar.right.pane.tab'],
  [/sidebarRightTabs/, 'sidebarRightTabs'],
  [/keepMounted:\s*true/, 'keepMounted: true'],
  [/createPanelController/, 'createPanelController'],
  [/ignis-frame-container/, 'ignis-frame-container'],
  [/data-ignis-generation/, 'data-ignis-generation'],
  [/legacy-example-vault/, 'legacy prototype vault marker'],
  [/https:\/\/ignis\.example\/_ignis\//, 'fallback public URL'],
  [/\/_ignis\//, 'same-origin gateway path'],
  [/location\.origin/, 'origin-derived default'],
  [/DEFAULT_VAULT\s*=\s*["']notes["']/, 'DEFAULT_VAULT = notes'],
  [/重新载入/, 'reload label'],
  [/新标签打开/, 'new-tab label']
];
for (const [pattern, marker] of requiredMarkers) {
  if (!pattern.test(client)) throw new Error('client bundle is missing ' + marker);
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
if (client.includes('__IGNIS_CSS_PLACEHOLDER__')) throw new Error('build placeholder remains');
if (!client.includes('__ModuleLoader__.load')) throw new Error('client bundle is not a lazy DSH bundle');
// The footer entry was removed; neither its component nor its styles may return.
if (/FooterAction|ignis-footer/.test(client)) throw new Error('client bundle must not ship the removed footer entry');

for (const file of ['lib/index.mjs', 'dist/client.js']) {
  execFileSync(process.execPath, ['--check', resolve(root, file)], { stdio: 'inherit' });
}

const panel = await read('src/panel.ts');
for (const marker of ['generation', 'handleLoad', 'handleError', 'handleTimeout', 'navGeneration', 'mount(container)']) {
  if (!panel.includes(marker)) throw new Error('panel controller is missing ' + marker);
}
const frame = await read('src/frame.ts');
if (!frame.includes('buildIgnisSource') || !frame.includes('vaultFromUrl')) throw new Error('frame helpers must preserve deep-link URL data');
const url = await read('src/url.ts');
if (!url.includes('buildIgnisSource') || !url.includes('vaultFromUrl')) throw new Error('url helpers must preserve deep-link URL data');

await access(resolve(root, 'dist/client.js'));
console.log('check: manifest, client-only patch, host configuration, TS-only src, rightbar tab, controller, and client bundle OK');
