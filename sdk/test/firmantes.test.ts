/**
 * Quiénes juzgan: la lista entera o un error, nunca una lista corta.
 *
 * Contra un nodo de mentira que revierte, se cae o dice «error interno» a
 * media lista, que es lo que dejaba fuera a un juez sin avisar.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createPublicClient, http, pad, type Address } from 'viem';
import { leerFirmantes } from '../src/firmantes.js';

const MULTISIG = '0x00000000000000000000000000000000000000aa' as Address;
const JUECES = ['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222', '0x3333333333333333333333333333333333333333'] as Address[];

/** `cae(i, vez)`: qué contesta el nodo a la vez número `vez` que le piden `owners(i)`. */
type Respuesta = 'bien' | 'http500' | 'interno';
async function conNodo<T>(cae: (i: number, vez: number) => Respuesta, vacio: boolean, fn: (c: ReturnType<typeof createPublicClient>) => Promise<T>): Promise<T> {
  const veces = new Map<number, number>();
  const s = createServer((req, res) => {
    let t = '';
    req.on('data', (d) => (t += d));
    req.on('end', () => {
      const { id, params } = JSON.parse(t) as { id: number; params: [{ data: string }] };
      const i = Number(BigInt(`0x${params[0].data.slice(10)}`));
      const vez = (veces.get(i) ?? 0) + 1;
      veces.set(i, vez);
      const que = cae(i, vez);
      const da = (o: object) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ jsonrpc: '2.0', id, ...o }));
      };
      if (que === 'http500') {
        res.statusCode = 500;
        return res.end('caído');
      }
      if (que === 'interno') return da({ error: { code: -32603, message: 'Internal error' } });
      if (vacio) return da({ result: '0x' });
      return i < JUECES.length ? da({ result: pad(JUECES[i]!) }) : da({ error: { code: 3, message: 'execution reverted', data: '0x' } });
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as { port: number };
  try {
    return await fn(createPublicClient({ transport: http(`http://127.0.0.1:${port}`, { retryCount: 0 }) }));
  } finally {
    s.close();
  }
}
const lee = (c: ReturnType<typeof createPublicClient>) => leerFirmantes(c, MULTISIG, { pausaMs: 1 });
const igual = (a: Address[], b: Address[]) => assert.deepEqual(a.map((x) => x.toLowerCase()), b.map((x) => x.toLowerCase()));

test('la multisig entera, hasta que revierte', async () => igual(await conNodo(() => 'bien', false, lee), JUECES));
test('una cuenta normal es su propio juez', async () => igual(await conNodo(() => 'bien', true, lee), [MULTISIG]));
test('un corte pasajero se reintenta y sale la lista entera', async () => {
  igual(await conNodo((i, vez) => (i === 2 && vez === 1 ? 'http500' : 'bien'), false, lee), JUECES);
  igual(await conNodo((i, vez) => (i === 1 && vez < 3 ? 'interno' : 'bien'), false, lee), JUECES);
});
test('si el nodo no vuelve, falla: nunca una lista corta', async () => {
  await assert.rejects(conNodo((i) => (i === 2 ? 'http500' : 'bien'), false, lee), /jueces/);
  await assert.rejects(conNodo((i) => (i === 1 ? 'interno' : 'bien'), false, lee), /jueces/);
  await assert.rejects(conNodo(() => 'interno', false, lee), /jueces/);
});
