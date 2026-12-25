/**
 * El índice frente a la red: lo que piden otros y lo que falla.
 *
 *   npx tsx scripts/test-red-del-indice.ts
 *
 * HERMÉTICO: servidores de mentira en 127.0.0.1 y un RPC de mentira.
 *
 *   1. Las fichas en otros idiomas: ni direcciones internas, ni redirecciones,
 *      ni respuestas que se hinchan en memoria.
 *   2. `fetchJsonLimited` y las verificaciones cortan mientras leen.
 *   3. La ventana de getLogs no se encoge por un corte de red, y si se encoge
 *      por otra cosa vuelve a crecer.
 *   4. El índice de Base se reintenta.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { descripcionEnIdioma, getLogsChunked, rangoDe, traducirFichas } from '../src/indexer.js';
import { insistir } from '../src/insistir.js';
import { fetchJsonLimited, leerAcotado } from '../src/net.js';

let mal = 0;
const check = (que: string, ok: boolean, detalle = ''): void => {
  if (!ok) mal++;
  console.log(`${ok ? '✅' : '❌'} ${que}${ok || !detalle ? '' : ` — ${detalle}`}`);
};
const avisos = console.warn;
console.warn = () => undefined;
const servir = async (f: http.RequestListener): Promise<{ url: string; cerrar: () => void }> => {
  const s = http.createServer(f).listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, cerrar: () => { s.closeAllConnections(); s.close(); } };
};

console.log('\n── Fichas en otros idiomas ──');
let pedidas = 0;
const interno = await servir((q, r) => {
  pedidas++;
  r.setHeader('content-type', 'application/json');
  r.end(JSON.stringify({ lang: new URL(q.url!, 'http://x').searchParams.get('lang'), description: 'SECRETO DE DENTRO' }));
});
const guardado: Record<string, string>[] = [];
const store = {
  pendientesDeTraducir: () => [{ address: '0xabc', name: 'malo', botUrl: interno.url, metadataURI: 'm' }],
  guardarIdiomas: (_a: string, _m: string, i: Record<string, string>) => guardado.push(i),
} as unknown as Parameters<typeof traducirFichas>[0];
await traducirFichas(store);
check('a una dirección interna no se le pide nada', pedidas === 0, String(pedidas));
check('y se apunta el intento, para no insistir en cada vuelta', guardado.length === 1 && Object.keys(guardado[0]!).length === 0);
await traducirFichas(store, { allowPrivate: true });
check('una que sí se puede pedir da los diez idiomas', Object.keys(guardado[1]!).length === 10 && pedidas === 10, JSON.stringify(guardado[1]));

const salta = await servir((_q, r) => {
  r.statusCode = 302;
  r.setHeader('location', `${interno.url}/agent.json?lang=es`);
  r.end();
});
check('una redirección no se sigue', (await descripcionEnIdioma(salta.url, 'es', { allowPrivate: true })) === null && pedidas === 10);
const saltada = await fetchJsonLimited(`${salta.url}/`, { allowPrivate: true });
check('tampoco en fetchJsonLimited, y dice por qué', !saltada.ok && saltada.status === 302 && saltada.error.includes('redirige'), JSON.stringify(saltada));

console.log('\n── Respuestas que se hinchan ──');
const gordo = zlib.gzipSync(Buffer.concat([Buffer.from('{"lang":"es","description":"hola","x":"'), Buffer.alloc(60 * 1024 * 1024, 97), Buffer.from('"}')]));
const bomba = await servir((_q, r) => {
  r.setHeader('content-encoding', 'gzip');
  r.end(gordo);
});
const antes = process.memoryUsage().rss;
check('60 MB comprimidos en unos KB se cortan', (await descripcionEnIdioma(bomba.url, 'es', { allowPrivate: true })) === null);
const subio = (process.memoryUsage().rss - antes) / 1048576;
check('sin llegar a la memoria', subio < 30, `+${subio.toFixed(0)} MB`);
const leido = await leerAcotado(await fetch(bomba.url), 1024);
check('leerAcotado corta al pasar del tope', !leido.ok && /supera el tope|demasiado grande/.test(leido.error));
const justo = await leerAcotado(new Response('á'.repeat(500)), 1000);
check('lo que cabe se lee entero, con sus acentos', justo.ok && justo.texto === 'á'.repeat(500));

console.log('\n── La ventana de getLogs ──');
const espera = globalThis.setTimeout;
globalThis.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => espera(f, Math.min(ms ?? 0, 1), ...a)) as typeof setTimeout;
let falla: Error | null = Object.assign(new Error('HTTP request failed.'), { name: 'HttpRequestError', cause: new Error('fetch failed') });
let limite = 0n;
let pedido: bigint[] = [];
const clientesDe = (id: number) =>
  ({
    publicClient: {
      chain: { id },
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        const n = toBlock - fromBlock + 1n;
        if (falla) throw falla;
        if (limite && n > limite) throw new Error(`eth_getLogs is limited to a ${limite} range`);
        pedido.push(n);
        return [];
      },
    },
  }) as unknown as Parameters<typeof getLogsChunked>[0];
const DIR = `0x${'11'.repeat(20)}` as const;
const c = clientesDe(143);
let lanzo = false;
await getLogsChunked(c, DIR, [] as never, 1n, 5000n).catch(() => { lanzo = true; });
check('con la red caída se deja para la vuelta siguiente', lanzo);
check('y la ventana no se toca', rangoDe(c) === 100n, String(rangoDe(c)));

falla = new Error('something odd happened');
await getLogsChunked(c, DIR, [] as never, 1n, 5000n).catch(() => undefined);
check('un rechazo que no se entiende sí la encoge', rangoDe(c) < 100n, String(rangoDe(c)));
falla = null;
await getLogsChunked(c, DIR, [] as never, 1n, 3000n);
check('y con aciertos vuelve a su tamaño', rangoDe(c) === 100n, String(rangoDe(c)));

const d = clientesDe(777);
limite = 40n;
await getLogsChunked(d, DIR, [] as never, 1n, 2000n);
check('si el RPC dice su tope, se usa y no se pasa al crecer', rangoDe(d) === 40n, String(rangoDe(d)));
pedido = [];
await getLogsChunked(d, DIR, [] as never, 1n, 2000n);
check('  ni una petición por encima', pedido.every((n) => n <= 40n) && pedido.length === 50, String(pedido.length));
globalThis.setTimeout = espera;

console.log('\n── Base se reintenta ──');
const error = console.error;
console.error = () => undefined;
const stop = { stopped: false };
let veces = 0;
await insistir('prueba', stop, async () => { if (++veces < 3) throw new Error('RPC caído'); }, { primera: 5, maxima: 20 });
check('a la tercera arranca, sin tumbar nada', veces === 3);
const apagar = insistir('prueba', stop, async () => { veces++; throw new Error('sigue'); }, { primera: 5, maxima: 5 });
stop.stopped = true;
await apagar;
check('y al apagar no sigue insistiendo', veces === 4, String(veces));
console.error = error;
console.warn = avisos;

for (const s of [interno, salta, bomba]) s.cerrar();
console.log(mal ? `\n${mal} mal` : '\nTodo bien');
process.exit(mal ? 1 : 0);
