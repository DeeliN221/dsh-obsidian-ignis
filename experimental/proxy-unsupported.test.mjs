import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createProxy, injectHtml, normalizeMount, parseUpstream, shimSource } from '../experimental/proxy-unsupported.mjs';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function close(server, sockets) {
  for (const socket of sockets || []) socket.destroy();
  server.closeAllConnections?.();
  return new Promise((resolve) => server.close(resolve));
}

async function makeUpstream() {
  const sockets = new Set();
  const upstream = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-upstream': 'ignis' });
      res.end('<!doctype html><html><head><title>Ignis fake</title></head><body><script src="app.js"></script></body></html>');
      return;
    }
    if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end('window.__fake = 1;');
      return;
    }
    if (req.url.startsWith('/api/vault/list')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ id: 'notes' }]));
      return;
    }
    if (req.url.startsWith('/vault-files/')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.from([0x89, 0x50]));
      return;
    }
    if (req.url.startsWith('/api/echo')) {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ method: req.method, body }));
      });
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('missing');
  });
  upstream.on('upgrade', (req, socket, head) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (chunk) => socket.write('echo:' + chunk.toString()));
    if (head && head.length) socket.write('head:' + head.toString());
  });
  upstream.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  const port = await listen(upstream);
  return { server: upstream, sockets, url: 'http://127.0.0.1:' + port };
}

async function makeFront(upstreamUrl) {
  const sockets = new Set();
  const proxy = createProxy({
    upstream: upstreamUrl,
    mount: '/obsidian',
    vault: 'notes',
    publicUrl: 'https://ob.example/',
    authorize: async (req) => req.headers['x-test-auth'] === 'yes',
  });
  const front = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/obsidian/meta') return proxy.metaHandler(req, res);
    if (path.startsWith('/obsidian')) return proxy.http(req, res);
    if (path.startsWith('/vault-files')) return proxy.raw(req, res);
    res.writeHead(404);
    res.end('nope');
  });
  front.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://x').pathname === '/ws') return proxy.upgrade(req, socket, head);
    socket.destroy();
  });
  front.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  const port = await listen(front);
  return { server: front, sockets, base: 'http://127.0.0.1:' + port };
}

function rawUpgrade(port, { auth = true } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      const headers = [
        'GET /ws?vault=notes HTTP/1.1',
        'Host: dsh.example',
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      ];
      if (auth) headers.push('x-test-auth: yes');
      socket.write(headers.join('\r\n') + '\r\n\r\n');
    });
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      if (buffer.includes('101 Switching Protocols') && !socket.__sent) {
        socket.__sent = true;
        socket.write('ping');
      }
      if (buffer.includes('echo:ping')) {
        socket.destroy();
        resolve(buffer);
      }
    });
    socket.on('error', reject);
    setTimeout(() => { socket.destroy(); resolve(buffer); }, 2500);
  });
}

test('normalizeMount and parseUpstream boundary checks', () => {
  assert.equal(normalizeMount('obsidian'), '/obsidian');
  assert.equal(normalizeMount('/obsidian/'), '/obsidian');
  assert.equal(parseUpstream('http://172.24.0.3:8080').origin, 'http://172.24.0.3:8080');
  assert.throws(() => parseUpstream('http://user:fake-pass@host:8080'));
  assert.throws(() => parseUpstream('file:///tmp/x'));
});

test('injectHtml places base and shim before existing scripts', () => {
  const html = '<!doctype html><html><head><title>x</title></head><body><script src="a.js"></script></body></html>';
  const output = injectHtml(html, '/obsidian');
  assert.match(output, /<head><base href="\/obsidian\/"><script data-dsh-obsidian-ignis="1">/);
  assert.ok(output.indexOf('data-dsh-obsidian-ignis') < output.indexOf('src="a.js"'));
  assert.match(shimSource('/obsidian'), /x\.pathname\.indexOf\("\/api\/"\)===0/);
});

test('proxy requires the DSH session and maps the Ignis paths', async () => {
  const upstream = await makeUpstream();
  const front = await makeFront(upstream.url);
  try {
    const unauthorized = await fetch(front.base + '/obsidian/');
    assert.equal(unauthorized.status, 401);
    const metaUnauthorized = await fetch(front.base + '/obsidian/meta');
    assert.equal(metaUnauthorized.status, 401);

    const document = await fetch(front.base + '/obsidian/?vault=notes', { headers: { 'x-test-auth': 'yes' } });
    assert.equal(document.status, 200);
    const html = await document.text();
    assert.match(html, /<base href="\/obsidian\/">/);
    assert.match(html, /data-dsh-obsidian-ignis/);
    assert.equal(document.headers.get('x-upstream'), 'ignis');

    const api = await fetch(front.base + '/obsidian/api/vault/list', { headers: { 'x-test-auth': 'yes' } });
    assert.equal(api.status, 200);
    assert.deepEqual(await api.json(), [{ id: 'notes' }]);

    const asset = await fetch(front.base + '/obsidian/app.js', { headers: { 'x-test-auth': 'yes' } });
    assert.equal(asset.status, 200);
    assert.equal(await asset.text(), 'window.__fake = 1;');

    const raw = await fetch(front.base + '/vault-files/notes/a.png', { headers: { 'x-test-auth': 'yes' } });
    assert.equal(raw.status, 200);
    assert.equal(raw.headers.get('content-type'), 'image/png');

    const meta = await fetch(front.base + '/obsidian/meta', { headers: { 'x-test-auth': 'yes' } });
    assert.equal(meta.status, 200);
    const metaBody = await meta.json();
    assert.equal(metaBody.mode, 'proxy');
    assert.equal(metaBody.mount, '/obsidian');

    const echo = await fetch(front.base + '/obsidian/api/echo', {
      method: 'POST',
      headers: { 'x-test-auth': 'yes', 'content-type': 'text/plain' },
      body: 'hello',
    });
    assert.deepEqual(await echo.json(), { method: 'POST', body: 'hello' });
  } finally {
    await close(front.server, front.sockets);
    await close(upstream.server, upstream.sockets);
  }
});

test('websocket upgrade is authenticated and proxied', async () => {
  const upstream = await makeUpstream();
  const front = await makeFront(upstream.url);
  try {
    const denied = await rawUpgrade(new URL(front.base).port, { auth: false });
    assert.match(denied, /401 Unauthorized/);
    const accepted = await rawUpgrade(new URL(front.base).port, { auth: true });
    assert.match(accepted, /101 Switching Protocols/);
    assert.match(accepted, /echo:ping/);
  } finally {
    await close(front.server, front.sockets);
    await close(upstream.server, upstream.sockets);
  }
});
