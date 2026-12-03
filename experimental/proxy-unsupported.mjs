/**
 * NOT DELIVERED -- historical proxy prototype retained for audit only.
 *
 * This module is not imported by lib/index.mjs, is excluded from package.json
 * files, and must not be enabled. It would create a new trust boundary, strip
 * upstream security headers, and bypass the existing Ignis/Authelia entry; the
 * supervisor did not approve that boundary. The candidate delivers direct
 * embedding only.
 */
/**
 * dsh-obsidian-ignis host proxy.
 *
 * The NAS integration serves the real Ignis UI under a path on the DSH origin.
 * Ignis itself speaks root-absolute /api URLs and a root /ws socket, so the
 * document we proxy carries a <base> plus a small request shim; /vault-files
 * and /ws are proxied at the root path where they do not collide with DSH.
 * DSH browser auth (the signed connection cookie) gates every proxied request;
 * the upstream Ignis listener is only reachable from the DSH container.
 */
import http from 'node:http';
import net from 'node:net';

export const DEFAULT_MOUNT = '/obsidian';
export const RAW_PREFIX = '/vault-files';
export const WS_PATH = '/ws';
const MAX_HTML_BYTES = 8 * 1024 * 1024;
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const STRIP_RESPONSE = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
  'set-cookie', 'content-security-policy', 'x-frame-options', 'etag', 'content-encoding',
]);

/** Normalize the configured mount to an absolute path without a trailing slash. */
export function normalizeMount(value) {
  const raw = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_MOUNT;
  const withSlash = raw.startsWith('/') ? raw : '/' + raw;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

/** Validate the internal Ignis upstream URL; credentials are not accepted. */
export function parseUpstream(value) {
  const url = new URL(String(value || 'http://172.24.0.3:8080'));
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('upstream must be http(s)');
  if (url.username || url.password) throw new Error('upstream must not carry credentials');
  if (url.search || url.hash) throw new Error('upstream must be an origin without query or hash');
  return url;
}

/** The browser shim that moves same-origin root-absolute /api calls under the mount. */
export function shimSource(mount) {
  const target = JSON.stringify(mount);
  return '(function(){var M=' + target + ';' +
    'try{window.__dshIgnisErrors=[];window.addEventListener("error",function(e){if(window.__dshIgnisErrors.length<20)window.__dshIgnisErrors.push(String(e.message||e.error));});' +
    'window.addEventListener("unhandledrejection",function(e){if(window.__dshIgnisErrors.length<20)window.__dshIgnisErrors.push("rejection: "+String(e.reason&&e.reason.message||e.reason));});}catch(e){}' +
    'function move(u){if(typeof u!=="string")return u;try{var x=new URL(u,location.href);' +
    'if(x.origin===location.origin&&(x.pathname==="/api"||x.pathname.indexOf("/api/")===0)){return M+x.pathname+x.search+x.hash;}}catch(e){}return u;}' +
    'var of=window.fetch;if(of){window.fetch=function(input,init){try{' +
    'if(typeof input==="string"){input=move(input);}else if(input&&typeof input==="object"&&typeof input.url==="string"){' +
    'var m=move(input.url);if(m!==input.url){input=new Request(m,input);}}}catch(e){}' +
    'return of.call(this,input,init);};}' +
    'var oo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url){' +
    'var a=Array.prototype.slice.call(arguments);if(typeof url==="string"){a[1]=move(url);}' +
    'return oo.apply(this,a);};' +
    'document.addEventListener("click",function(event){var n=event.target;' +
    'while(n&&n!==document){if(n.tagName==="A"&&n.getAttribute){var h=n.getAttribute("href");' +
    'var m=move(h);if(m!==h){n.setAttribute("href",m);}return;}n=n.parentNode;}},true);' +
    'document.addEventListener("submit",function(event){var f=event.target;' +
    'if(f&&f.getAttribute){var a=f.getAttribute("action");if(a){var m=move(a);if(m!==a){f.setAttribute("action",m);}}}},true);})();';
}

/** Inject the document base and request shim into the Ignis index document. */
export function injectHtml(html, mount) {
  const head = '<base href="' + mount + '/"><script data-dsh-obsidian-ignis="1">' + shimSource(mount) + '</script>';
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (match) => match + head);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (match) => match + '<head>' + head + '</head>');
  return '<head>' + head + '</head>' + html;
}

function copyRequestHeaders(req, upstream) {
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower === 'host' || lower === 'cookie' || lower === 'origin' || lower === 'referer') continue;
    if (value !== undefined) headers[lower] = value;
  }
  headers.host = upstream.host;
  headers['accept-encoding'] = 'identity';
  return headers;
}

function copyResponseHeaders(headers, overrides = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (STRIP_RESPONSE.has(key.toLowerCase())) continue;
    out[key.toLowerCase()] = value;
  }
  return Object.assign(out, overrides);
}

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(body.length) });
  res.end(body);
}

function sendText(res, status, text) {
  const body = Buffer.from(String(text));
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'content-length': String(body.length) });
  res.end(body);
}

function isHtml(headers) {
  return String(headers['content-type'] || '').toLowerCase().startsWith('text/html');
}

/** Create route handlers. authorize(req) must resolve true only for a DSH browser session. */
export function createProxy({ upstream, mount = DEFAULT_MOUNT, vault = '', publicUrl = '', version = '', authorize, label = 'Obsidian' }) {
  const target = parseUpstream(upstream);
  const baseMount = normalizeMount(mount);
  const guard = typeof authorize === 'function' ? authorize : async () => false;

  const meta = {
    mode: 'proxy',
    mount: baseMount,
    vault,
    label,
    proxied: true,
    version,
    publicUrl,
    upstreamOrigin: target.origin,
  };

  async function deny(res) {
    sendText(res, 401, 'dsh authentication required');
  }

  async function metaHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed');
    if (!(await guard(req))) return deny(res);
    sendJson(res, 200, meta);
  }

  function upstreamRequest(req, path, extra = {}) {
    const headers = copyRequestHeaders(req, target);
    return http.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path,
      headers: Object.assign(headers, extra),
    });
  }

  async function proxyHttp(req, res) {
    if (!(await guard(req))) return deny(res);
    let parsed;
    try {
      parsed = new URL(req.url || '/', 'http://dsh.invalid');
    } catch {
      return sendText(res, 400, 'bad request target');
    }
    const pathname = decodeURI(parsed.pathname);
    let upstreamPath;
    let document = false;
    if (pathname === baseMount || pathname === baseMount + '/') {
      upstreamPath = '/' + parsed.search;
      document = true;
    } else if (pathname.startsWith(baseMount + '/')) {
      upstreamPath = pathname.slice(baseMount.length) + parsed.search;
    } else {
      return sendText(res, 404, 'not found');
    }
    let url;
    try {
      url = new URL(upstreamPath, target);
    } catch {
      return sendText(res, 400, 'bad upstream target');
    }
    if (url.origin !== target.origin || !url.pathname.startsWith('/')) return sendText(res, 400, 'bad upstream target');

    const up = upstreamRequest(req, url.pathname + url.search);
    up.on('error', () => { if (!res.headersSent) sendText(res, 502, 'ignis upstream unavailable'); else res.destroy(); });
    up.on('response', (upstreamRes) => {
      if (document && isHtml(upstreamRes.headers) && req.method !== 'HEAD') {
        const chunks = [];
        let size = 0;
        let failed = false;
        upstreamRes.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_HTML_BYTES) { failed = true; up.destroy(); return; }
          chunks.push(chunk);
        });
        upstreamRes.on('end', () => {
          if (failed) { if (!res.headersSent) sendText(res, 502, 'ignis index too large to inject'); return; }
          const html = Buffer.concat(chunks).toString('utf8');
          const body = Buffer.from(injectHtml(html, baseMount));
          res.writeHead(upstreamRes.statusCode || 200, copyResponseHeaders(upstreamRes.headers, {
            'content-length': String(body.length),
            'cache-control': 'no-store',
          }));
          res.end(body);
        });
        upstreamRes.on('error', () => { if (!res.headersSent) sendText(res, 502, 'ignis index read failed'); else res.destroy(); });
        return;
      }
      res.writeHead(upstreamRes.statusCode || 200, copyResponseHeaders(upstreamRes.headers));
      upstreamRes.pipe(res);
    });
    if (req.method === 'GET' || req.method === 'HEAD') up.end();
    else req.pipe(up);
  }

  async function rawHandler(req, res) {
    if (!(await guard(req))) return deny(res);
    const parsed = new URL(req.url || '/', 'http://dsh.invalid');
    const up = upstreamRequest(req, parsed.pathname + parsed.search);
    up.on('error', () => { if (!res.headersSent) sendText(res, 502, 'ignis upstream unavailable'); else res.destroy(); });
    up.on('response', (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 200, copyResponseHeaders(upstreamRes.headers));
      upstreamRes.pipe(res);
    });
    if (req.method === 'GET' || req.method === 'HEAD') up.end();
    else req.pipe(up);
  }

  async function upgradeHandler(req, socket, head) {
    if (!(await guard(req))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    let parsed;
    try { parsed = new URL(req.url || '/', 'http://dsh.invalid'); } catch { socket.destroy(); return; }
    const upstreamPath = WS_PATH + parsed.search;
    const lines = [req.method + ' ' + upstreamPath + ' HTTP/1.1'];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      const value = req.rawHeaders[i + 1];
      const lower = key.toLowerCase();
      if (lower === 'host') { lines.push('Host: ' + target.host); continue; }
      if (lower === 'cookie' || lower === 'origin' || lower === 'referer') continue;
      lines.push(key + ': ' + value);
    }
    const payload = lines.join('\r\n') + '\r\n\r\n';
    const upstreamSocket = net.connect(Number(target.port || (target.protocol === 'https:' ? 443 : 80)), target.hostname, () => {
      upstreamSocket.write(payload);
      if (head && head.length) upstreamSocket.write(head);
      socket.pipe(upstreamSocket);
      upstreamSocket.pipe(socket);
    });
    upstreamSocket.on('error', () => socket.destroy());
    socket.on('error', () => upstreamSocket.destroy());
    socket.on('close', () => upstreamSocket.destroy());
  }

  return { meta, metaHandler, http: proxyHttp, raw: rawHandler, upgrade: upgradeHandler, mount: baseMount, upstreamOrigin: target.origin };
}
