const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

export const IGNIS_QUERY_KEYS = Object.freeze({
  vault: 'vault',
  file: 'file'
});

export function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function firstValue(...values: unknown[]): string {
  return values.map(stringValue).find(Boolean) || '';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Parse and validate an Ignis base URL without accepting browser-only schemes.
 */
export function parseIgnisUrl(value: unknown): URL {
  const raw = text(value);
  if (!raw) throw new Error('请先填写 Ignis URL。');

  let url: URL;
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

export interface BuildIgnisUrlOptions {
  vault?: unknown;
  currentFile?: unknown;
  target?: 'library' | 'file';
}

/**
 * Build a target URL using Ignis's documented vault query parameter.
 * Existing query parameters and the hash are preserved.
 */
export function buildIgnisUrl(base: unknown, options: BuildIgnisUrlOptions = {}): string {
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

/**
 * Read the vault already present in a selected Ignis URL.
 * An absent or invalid URL yields an empty string, never a fallback.
 */
export function vaultFromUrl(value: unknown): string {
  try {
    return stringValue(parseIgnisUrl(value).searchParams.get('vault'));
  } catch {
    return '';
  }
}

export interface BuildIgnisSourceOptions {
  vault?: unknown;
}

/**
 * Set the vault on an Ignis URL while preserving every other query parameter
 * and the hash. This is the deep-link-safe builder: a file, x, or anchor the
 * user selected stays in the URL.
 */
export function buildIgnisSource(base: unknown, { vault }: BuildIgnisSourceOptions = {}): string {
  const url = parseIgnisUrl(base);
  const value = stringValue(vault);
  if (value) url.searchParams.set('vault', value);
  return url.toString();
}
