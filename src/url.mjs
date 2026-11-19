const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

export const IGNIS_QUERY_KEYS = Object.freeze({
  vault: 'vault',
  file: 'file'
});

export function stringValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function firstValue(...values) {
  return values.map(stringValue).find(Boolean) || '';
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Parse and validate an Ignis base URL without accepting browser-only schemes.
 * @param {unknown} value
 * @returns {URL}
 */
export function parseIgnisUrl(value) {
  const raw = text(value);
  if (!raw) throw new Error('请先填写 Ignis URL。');

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Ignis URL 不是有效的网址。');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new Error('Ignis URL 只能使用 http:// 或 https://。');
  }

  if (url.username || url.password) {
    throw new Error('请不要把用户名或密码直接放进 Ignis URL。');
  }

  return url;
}

/**
 * Build a target URL using Ignis's documented vault query parameter.
 * Existing query parameters and the hash are preserved.
 * @param {unknown} base
 * @param {{ vault?: unknown, currentFile?: unknown, target?: 'library'|'file' }} options
 * @returns {string}
 */
export function buildIgnisUrl(base, options = {}) {
  const url = parseIgnisUrl(base);
  const vault = text(options.vault);
  const currentFile = text(options.currentFile);
  const target = options.target === 'file' ? 'file' : 'library';

  if (vault) url.searchParams.set(IGNIS_QUERY_KEYS.vault, vault);
  else url.searchParams.delete(IGNIS_QUERY_KEYS.vault);

  if (target === 'file') {
    if (!currentFile) throw new Error('请先填写当前文件路径。');
    url.searchParams.set(IGNIS_QUERY_KEYS.file, currentFile);
  } else {
    url.searchParams.delete(IGNIS_QUERY_KEYS.file);
  }

  return url.toString();
}
