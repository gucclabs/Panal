/**
 * Mandar y esperar sin pagar dos veces: contra un nodo de mentira que se corta
 * justo donde duele (acepta la transacción y no contesta).
 */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import { createWalletClient, http, keccak256, type Hex, type PublicClient, type TransactionReceipt } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { NATIVE_CURRENCY, TransaccionSinConfirmar, X402Error, conEnvioSeguro, createPanalClient, esperarRecibo, payAndAsk, sinConfirmar } from '../src/index.js';
import { chainFor } from '../src/chains.js';

const cuenta = privateKeyToAccount('0x1123456789012345678901234567890123456789012345678901234567890123');
const DESTINO = '0x2222222222222222222222222222222222222222' as const;

/** Qué hace el nodo con cada `eth_sendRawTransaction`, por orden. */
type Envio = 'bien' | 'aceptaYCorta' | 'corta' | { rechaza: string };
async function nodo(envios: Envio[], o: { laEnsena?: boolean } = {}) {
  const dentro = new Set<Hex>();
  const recibidas: Hex[] = [];
  const s: Server = createServer((req, res) => {
    let t = '';
    req.on('data', (d) => (t += d));
    req.on('end', () => {
      const { id, method, params } = JSON.parse(t) as { id: number; method: string; params: unknown[] };
      const da = (x: object) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ jsonrpc: '2.0', id, ...x }));
      };
      if (method === 'eth_chainId') return da({ result: '0x8f' });
      if (method === 'eth_getTransactionByHash') {
        const h = params[0] as Hex;
        return da({ result: o.laEnsena !== false && dentro.has(h) ? { hash: h } : null });
      }
      if (method !== 'eth_sendRawTransaction') return da({ error: { code: -32601, message: `method ${method} not found` } });
      const bytes = params[0] as Hex;
      recibidas.push(bytes);
      const que = envios[Math.min(recibidas.length, envios.length) - 1]!;
      if (que === 'corta') return req.socket.destroy();
      if (typeof que === 'object') return da({ error: { code: -32000, message: que.rechaza } });
      if (que === 'bien' && dentro.has(keccak256(bytes))) return da({ error: { code: -32000, message: 'already known' } });
      dentro.add(keccak256(bytes));
      return que === 'bien' ? da({ result: keccak256(bytes) }) : req.socket.destroy();
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as { port: number };
  const wallet = createWalletClient({
    account: cuenta,
    chain: chainFor('mainnet'),
    transport: conEnvioSeguro(http(`http://127.0.0.1:${port}`, { retryCount: 0 }), { pausaMs: 2 }),
  });
  const mandar = () =>
    wallet.sendTransaction({ to: DESTINO, value: 1n, gas: 21_000n, nonce: 7, maxFeePerGas: 10n, maxPriorityFeePerGas: 1n, type: 'eip1559' });
  return { mandar, recibidas, dentro, cerrar: () => s.close() };
}

test('el nodo la acepta y la respuesta se pierde: no se firma otra', async () => {
  const n = await nodo(['aceptaYCorta', 'bien']);
  try {
    const hash = await n.mandar();
    assert.ok(n.dentro.has(hash));
    assert.equal(n.dentro.size, 1);
    assert.equal(new Set(n.recibidas).size, 1, 'siempre los mismos bytes');
  } finally {
    n.cerrar();
  }
});

test('se corta antes de llegar: se manda la misma y sale una vez', async () => {
  const n = await nodo(['corta', 'corta', 'bien']);
  try {
    const hash = await n.mandar();
    assert.ok(n.dentro.has(hash));
    assert.equal(new Set(n.recibidas).size, 1);
    assert.equal(n.recibidas.length, 3);
  } finally {
    n.cerrar();
  }
});

test('un rechazo del nodo sale tal cual y no se insiste', async () => {
  const n = await nodo([{ rechaza: 'insufficient funds for gas' }]);
  try {
    await assert.rejects(n.mandar(), /insufficient funds|exceeds the balance/i);
    assert.equal(n.recibidas.length, 1);
  } finally {
    n.cerrar();
  }
});

test('«nonce too low» tras un corte puede ser esta misma: se da su hash y decide el recibo', async () => {
  const n = await nodo(['aceptaYCorta', { rechaza: 'nonce too low' }], { laEnsena: false });
  try {
    assert.ok(n.dentro.has(await n.mandar()));
  } finally {
    n.cerrar();
  }
});

const HASH = `0x${'ab'.repeat(32)}` as Hex;
const recibo = { status: 'success', logs: [] } as unknown as TransactionReceipt;

test('esperar aguanta lecturas que fallan', async () => {
  let vez = 0;
  const cliente = { waitForTransactionReceipt: async () => (++vez < 4 ? Promise.reject(new Error('HTTP 429')) : recibo) } as unknown as PublicClient;
  assert.equal(await esperarRecibo(cliente, HASH, 'El encargo', { pausaMs: 1 }), recibo);
  assert.equal(vez, 4);
});

test('si la red no lo aclara, se dice con el hash y que no se repita', async () => {
  const cliente = { waitForTransactionReceipt: () => Promise.reject(new Error('HTTP 502')) } as unknown as PublicClient;
  const err = await esperarRecibo(cliente, HASH, 'El encargo', { pausaMs: 1, plazoMs: 20 }).catch((e: unknown) => e);
  assert.ok(err instanceof TransaccionSinConfirmar);
  assert.match(err.message, /No la repitas/);
  assert.deepEqual(sinConfirmar(new Error('envuelto', { cause: err })), { hash: HASH, esPermiso: false });
  assert.equal(sinConfirmar(new Error('otra cosa')), null);
});

test('postBoardJob enseña lo que va a anclar ANTES de pagar; si no se puede guardar, no paga', async () => {
  const panal = createPanalClient({ account: cuenta, indexerUrl: null });
  const firmas: string[] = [];
  const pc = panal.publicClient as unknown as Record<string, unknown>;
  pc.getBalance = async () => 10n ** 21n;
  pc.estimateContractGas = async () => 100_000n;
  pc.estimateFeesPerGas = async () => ({ maxFeePerGas: 100n });
  (panal.walletClient as unknown as Record<string, unknown>).writeContract = async (e: { functionName: string }) => {
    firmas.push(e.functionName);
    return HASH;
  };
  const p = { anuncio: 'Traducir un texto', encargo: 'El texto entero que hay que traducir.', categoria: 2, importe: 10n ** 18n, moneda: NATIVE_CURRENCY, plazoEntregaS: 7200, caducaEnS: 7200, modo: 0, version: 'v2_5' as const };
  const visto: string[] = [];
  await assert.rejects(
    panal.postBoardJob({
      ...p,
      antesDePagar: (a) => {
        visto.push(a.taskHash, keccak256(new TextEncoder().encode(a.encargo)));
        throw new Error('disco lleno');
      },
    }),
    /disco lleno/,
  );
  assert.equal(visto[0], visto[1], 'el hash es el del encargo que se enseña');
  assert.deepEqual(firmas, [], 'no se firmó nada');
});

test('una pregunta pagada cuya respuesta se pierde cuenta como gastada', async () => {
  let modo: 'corta' | 'rechaza' | 'ilegible' = 'corta';
  const s = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (modo === 'corta') return req.socket.destroy();
      if (modo === 'ilegible') return res.end('<html>');
      res.statusCode = 402;
      res.end(JSON.stringify({ error: 'quote expired' }));
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as { port: number };
  const wallet = createWalletClient({
    account: cuenta,
    chain: chainFor('mainnet'),
    transport: () => ({ config: {} as never, request: (async () => `0x${'0'.repeat(64)}`) as never }),
  });
  const PANAL = '0x2e2e44E7Fa6178822D4397299F719E89d1a67777'.toLowerCase();
  const preguntar = () =>
    payAndAsk(wallet, cuenta, `http://127.0.0.1:${port}/x402/ask`, 'hola', {
      maxSpend: 100n,
      chainId: 143,
      allowInsecure: true,
      quote: {
        scheme: 'eip2612-permit',
        amount: '100',
        asset: PANAL,
        domain: { name: 'Panal', version: '1', chainId: 143, verifyingContract: PANAL },
        payerNonce: '0',
        payTo: DESTINO,
        chainId: 143,
        deadline: Math.floor(Date.now() / 1000) + 300,
      } as never,
    }).catch((e: unknown) => e as X402Error);
  try {
    const cortada = (await preguntar()) as X402Error;
    assert.ok(cortada instanceof X402Error, String(cortada));
    assert.equal(cortada.spent, 100n);
    assert.match(cortada.message, /puede haberlo cobrado/);
    modo = 'ilegible';
    assert.equal(((await preguntar()) as X402Error).spent, 100n);
    modo = 'rechaza';
    assert.equal(((await preguntar()) as X402Error).spent, undefined, 'si dice que no, no se cobró');
  } finally {
    s.close();
  }
});
