import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceFiles = [
  'src/client.template.js',
  'src/url.mjs',
  'src/client.css',
  'scripts/build.mjs',
  'scripts/typecheck.mjs'
];
const contents = new Map();
for (const relativePath of sourceFiles) {
  contents.set(relativePath, await readFile(resolve(root, relativePath), 'utf8'));
}

const joined = [...contents.values()].join('\n');
const forbidden = [
  ['Host implementation import', /dsh-host|cordis\.patch|@deepseek-ai\/dsh-api-/i],
  ['dynamic code execution', /\beval\s*\(|new Function\s*\(/],
  ['document.write', /document\.write\s*\(/]
];

for (const [label, pattern] of forbidden) {
  if (pattern.test(joined)) throw new Error(`lint: ${label} is not allowed in this client-only package.`);
}

const required = [
  ['URL parsing', /new URL\(/],
  ['protocol guard', /http:.*https:/s],
  ['iframe fallback link', /target: '_blank'/],
  ['iframe accessible title', /title: `Ignis /],
  ['sandboxed iframe trial', /sandbox: 'allow-forms allow-modals allow-popups allow-scripts'/],
  ['focus-visible styling', /:focus-visible/]
];
for (const [label, pattern] of required) {
  if (!pattern.test(joined)) throw new Error(`lint: required ${label} pattern is missing.`);
}

console.log(`lint: checked ${sourceFiles.length} source files.`);
