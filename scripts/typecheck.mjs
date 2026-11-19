import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const syntaxFiles = [
  'src/client.template.js',
  'src/url.mjs',
  'scripts/build.mjs',
  'scripts/lint.mjs',
  'scripts/typecheck.mjs'
];

for (const relativePath of syntaxFiles) {
  execFileSync(process.execPath, ['--check', resolve(root, relativePath)], { stdio: 'inherit' });
}

const packageJson = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
assert.equal(packageJson.dsh?.client?.platform, 'web');
assert.equal(packageJson.exports?.['./client'], './dist/client.js');
assert.equal(packageJson.name, 'obsidian-ignis-dsh');

const { buildIgnisUrl, parseIgnisUrl } = await import(new URL('../src/url.mjs', import.meta.url));
assert.equal(
  buildIgnisUrl('https://ignis.example/app#home', { vault: '我的库', target: 'library' }),
  'https://ignis.example/app?vault=%E6%88%91%E7%9A%84%E5%BA%93#home'
);
assert.equal(
  buildIgnisUrl('https://ignis.example/app?mode=web', { vault: '我的库', currentFile: 'Notes/今天.md', target: 'file' }),
  'https://ignis.example/app?mode=web&vault=%E6%88%91%E7%9A%84%E5%BA%93&file=Notes%2F%E4%BB%8A%E5%A4%A9.md'
);
assert.throws(() => parseIgnisUrl('javascript:alert(1)'), /只能使用/);
assert.throws(() => buildIgnisUrl('https://ignis.example', { target: 'file' }), /当前文件路径/);
console.log('typecheck: JavaScript syntax, DSH manifest contract, and URL contract are valid.');
