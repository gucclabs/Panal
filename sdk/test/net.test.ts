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
import test from 'node:test';
import { fetchQueEsperaAlRpc } from '../src/net.js';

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
