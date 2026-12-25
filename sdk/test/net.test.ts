/**
 * El fetch del RPC: espera cuando el RPC dice 429, y solo entonces.
 *
 * Lo que tiene que quedar demostrado:
 *   - un 429 se reintenta, con la espera que pida `Retry-After`;
 *   - cualquier otra respuesta pasa tal cual, a la primera: los fallos de
 *     verdad los decide viem, no esto;
 *   - hay un final: si el RPC sigue diciendo 429, se devuelve ese 429;
 *   - si quien llama aborta (el plazo de viem), no se queda esperando.
 */

import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  fetchLimited,
  fetchPublic,
  fetchQueEsperaAlRpc,
  isPrivateIp,
  PrivateAddressError,
  rateLimitKey,
  type FetchPublicInit,
} from '../src/net.js';

/** Un RPC de mentira que responde lo que se le diga, en orden. */
function rpc(respuestas: { status: number; retryAfter?: string }[]) {
  let llamadas = 0;
  const base = (async () => {
    const r = respuestas[Math.min(llamadas, respuestas.length - 1)]!;
    llamadas++;
    return new Response('{"jsonrpc":"2.0","id":1,"result":"0x1"}', {
      status: r.status,
      headers: r.retryAfter === undefined ? {} : { 'retry-after': r.retryAfter },
    });
  }) as typeof fetch;
  return { base, llamadas: () => llamadas };
}

test('un 429 se reintenta hasta que el RPC contesta', async () => {
  const { base, llamadas } = rpc([{ status: 429 }, { status: 429 }, { status: 200 }]);
  const res = await fetchQueEsperaAlRpc(base, { baseMs: 1 })('https://rpc.prueba', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(llamadas(), 3);
});

test('respeta Retry-After', async () => {
  const { base, llamadas } = rpc([{ status: 429, retryAfter: '0' }, { status: 200 }]);
  const antes = Date.now();
  // Con una base de 10 s, solo vuelve enseguida si obedece al «0».
  const res = await fetchQueEsperaAlRpc(base, { baseMs: 10_000 })('https://rpc.prueba');
  assert.equal(res.status, 200);
  assert.equal(llamadas(), 2);
  assert.ok(Date.now() - antes < 1000);
});

test('cualquier otra respuesta pasa a la primera', async () => {
  for (const status of [200, 400, 403, 500, 503]) {
    const { base, llamadas } = rpc([{ status }]);
    const res = await fetchQueEsperaAlRpc(base, { baseMs: 1 })('https://rpc.prueba');
    assert.equal(res.status, status);
    assert.equal(llamadas(), 1, `un ${status} no se reintenta aquí`);
  }
});

test('si el RPC sigue diciendo 429, se devuelve el 429', async () => {
  const { base, llamadas } = rpc([{ status: 429 }]);
  const res = await fetchQueEsperaAlRpc(base, { intentos: 3, baseMs: 1 })('https://rpc.prueba');
  assert.equal(res.status, 429);
  assert.equal(llamadas(), 4, 'la primera más tres reintentos');
});

test('si quien llama aborta, deja de esperar', async () => {
  const { base, llamadas } = rpc([{ status: 429 }]);
  const plazo = new AbortController();
  setTimeout(() => plazo.abort(new Error('plazo')), 20);
  await assert.rejects(
    fetchQueEsperaAlRpc(base, { baseMs: 10_000 })('https://rpc.prueba', { signal: plazo.signal }),
    /plazo/,
  );
  assert.equal(llamadas(), 1);
});

/* ── Lo que no puede alcanzar una URL ajena (SSRF) ──────────────────────── */

test('las IPv4 dentro de una IPv6 cuentan como lo que son, también en hexadecimal', async () => {
  const { isPrivateIp, assertPublicUrl } = await import('../src/net.js');
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::a00:1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '::ffff:808:808', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  // La URL normaliza [::ffff:127.0.0.1] a [::ffff:7f00:1]: antes pasaba el filtro.
  await assert.rejects(assertPublicUrl('https://[::ffff:127.0.0.1]/x'), /interna/);
  await assert.rejects(assertPublicUrl('https://[::ffff:169.254.169.254]/latest/meta-data/'), /interna/);
});

test('una respuesta que redirige no se sigue: podría mandar a la red interna', async () => {
  const { createServer } = await import('node:http');
  const { fetchLimited } = await import('../src/net.js');
  let segunda = 0;
  const servidor = createServer((req, res) => {
    if (req.url === '/interno') {
      segunda++;
      res.end('secreto');
      return;
    }
    res.writeHead(302, { location: '/interno' });
    res.end();
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const { port } = servidor.address() as { port: number };
  try {
    await assert.rejects(fetchLimited(`http://127.0.0.1:${port}/agente`, { timeoutMs: 5000 }));
    assert.equal(segunda, 0, 'no llegó a pedir la dirección de la redirección');
    // Quien la quiera de verdad la pide.
    const { text } = await fetchLimited(`http://127.0.0.1:${port}/agente`, { timeoutMs: 5000, redirect: 'follow' });
    assert.equal(text, 'secreto');
  } finally {
    servidor.close();
  }
});

// ---------------------------------------------------------------------------
// La dirección de otro agente: se conecta a la IP que se comprobó
// ---------------------------------------------------------------------------

/** Un servidor de esta máquina, y cuántas peticiones le llegaron. */
async function servidor(responder: RequestListener) {
  let llegaron = 0;
  const s = createServer((req, res) => {
    llegaron++;
    responder(req, res);
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  return { port, url: `http://127.0.0.1:${port}/`, llegaron: () => llegaron, cerrar: () => new Promise((r) => s.close(r)) };
}

test('una dirección interna no recibe nada, ni escrita ni resuelta por DNS', async () => {
  const s = await servidor((_, res) => res.end('secreto'));
  try {
    await assert.rejects(fetchPublic(s.url), PrivateAddressError);
    await assert.rejects(fetchPublic(`http://localhost:${s.port}/`), PrivateAddressError);
    // El truco: un nombre de aspecto normal que resuelve a esta máquina.
    const lookup: FetchPublicInit['lookup'] = (_nombre, _opciones, listo) => listo(null, [{ address: '127.0.0.1', family: 4 }]);
    await assert.rejects(fetchPublic(`http://agente.example:${s.port}/`, { lookup }), PrivateAddressError);
    await assert.rejects(fetchLimited(s.url, { publicOnly: true, timeoutMs: 2_000 }));
    assert.equal(s.llegaron(), 0);
  } finally {
    await s.cerrar();
  }
});

test('una redirección no se sigue: podría llevar a una interna', async () => {
  const s = await servidor((_, res) => res.writeHead(302, { location: 'http://169.254.169.254/' }).end());
  try {
    const res = await fetchPublic(s.url, { allowPrivate: true });
    assert.equal(res.status, 302);
    assert.equal(s.llegaron(), 1);
  } finally {
    await s.cerrar();
  }
});

test('manda lo que se le da y entiende una respuesta comprimida', async () => {
  const s = await servidor(async (req, res) => {
    let cuerpo = '';
    for await (const c of req) cuerpo += c;
    res.writeHead(200, { 'content-encoding': 'gzip' });
    res.end(gzipSync(`${req.method} ${req.headers['x-panal'] ?? ''} ${cuerpo}`));
  });
  try {
    const res = await fetchPublic(s.url, { allowPrivate: true, method: 'POST', headers: { 'x-panal': 's' }, body: 'hola' });
    assert.equal(await res.text(), 'POST s hola');
  } finally {
    await s.cerrar();
  }
});

test('qué direcciones son internas', () => {
  const internas = ['10.0.0.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '192.0.0.8', '198.18.0.1', '168.63.129.16', '0.0.0.0', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2001:db8::1', 'no-es-una-ip'];
  for (const ip of internas) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '64:ff9b::808:808']) assert.ok(!isPrivateIp(ip), ip);
});

test('el límite por IP cuenta la red de quien llama, no cada dirección que se invente', () => {
  assert.equal(rateLimitKey('2001:470:1:2:aaaa::1'), rateLimitKey('2001:470:1:2:bbbb:cccc:dddd:eeee'));
  assert.notEqual(rateLimitKey('2001:470:1:2::1'), rateLimitKey('2001:470:1:3::1'));
  assert.equal(rateLimitKey('::ffff:203.0.113.9'), rateLimitKey('203.0.113.9'));
  assert.notEqual(rateLimitKey('203.0.113.9'), rateLimitKey('203.0.113.8'));
});
