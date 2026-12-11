/**
 * El indexador de Base, contra una copia local de Base mainnet.
 *
 *     pnpm exec tsx scripts/indice-base-fork.ts      (desde bot/)
 *
 * Con actividad de verdad en la copia (un agente que se da de alta, un encargo
 * en USDC de punta a punta y uno del tablón), el indexador de Base —el mismo
 * código que el de Monad, con `configDelIndiceDeBase`— la lee desde el
 * despliegue de Base, y la API la sirve:
 *
 *   - `?cadena=base`: solo Base, con el eco `cadena: 'base'` que el SDK exige;
 *   - `?cadena=todas`: una ficha por wallet, con lo de cada cadena;
 *   - sin el parámetro: Monad, como siempre (aquí, vacío).
 *
 * Y un cliente de Base del SDK encuentra al agente por el indexador.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as servidorLibre } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicClient, encodeAbiParameters, http, keccak256, parseEther, toHex, type Address } from 'viem';
import { base } from 'viem/chains';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { BASE_MAINNET, ModoTablon, createPanalClient } from '@panal/sdk';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};
const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = servidorLibre().listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PUERTO = await puertoLibre();
const RPC = `http://127.0.0.1:${PUERTO}`;
const anvil = spawn('anvil', ['--fork-url', 'https://mainnet.base.org', '--port', String(PUERTO), '--silent'], { stdio: 'ignore' });
const dir = mkdtempSync(join(tmpdir(), 'indice-base-'));
process.on('exit', () => {
  anvil.kill();
  rmSync(dir, { recursive: true, force: true });
});
const leer = createPublicClient({ chain: base, transport: http(RPC) });
for (let i = 0; i < 60; i++) {
  if (await leer.getChainId().then(() => true, () => false)) break;
  await dormir(500);
}
// El bloque desde el que la copia ya es local: lo de antes lo pide al RPC público.
const bloqueDeLaCopia = await leer.getBlockNumber();
const rpc = async (method: string, params: unknown[]) =>
  (await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown };
async function darUsdc(a: Address, importe: bigint): Promise<void> {
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
  await rpc('anvil_setStorageAt', [BASE_MAINNET.usdc, slot, toHex(importe, { size: 32 })]);
}

// ── Actividad en la copia ─────────────────────────────────────────────────
const agente = privateKeyToAccount(generatePrivateKey());
const cliente = privateKeyToAccount(generatePrivateKey());
for (const c of [agente, cliente]) await rpc('anvil_setBalance', [c.address, toHex(parseEther('1'))]);
await darUsdc(cliente.address, 50_000_000n);
const opciones = { network: 'base' as const, rpcUrl: RPC, indexerUrl: null, buzonUrl: 'http://127.0.0.1:1/buzon' };
const delAgente = createPanalClient({ ...opciones, account: agente });
const delCliente = createPanalClient({ ...opciones, account: cliente });
await delAgente.registerAgent({
  metadata: { name: 'Indexada en Base', description: 'Traduce al aymara', skills: ['traduccion', 'aymara'], botUrl: null },
  pricePerTask: 3_000_000n,
  currency: BASE_MAINNET.usdc,
});
const r = await delCliente.hireV2_5({ agent: agente.address, brief: 'Traduce', currency: BASE_MAINNET.usdc, amount: 3_000_000n });
await delAgente.deliverResult(r.taskId, 'Hecho');
await delCliente.approveTask(r.taskId, 5);
await delAgente.setBoardCategories([0]);
const pub = await delCliente.postBoardJob({ encargo: 'x', anuncio: 'Un encargo del tablón', categoria: 0, importe: 1_000_000n, moneda: BASE_MAINNET.usdc, plazoEntregaS: 86_400, caducaEnS: 86_400 * 3, modo: ModoTablon.Inmediato });
const cabeza = await leer.getBlockNumber();
console.log(`actividad hecha: encargo ${r.taskId}, tablón ${pub.jobId}, bloque ${cabeza}`);

// ── El indexador de Base ──────────────────────────────────────────────────
Object.assign(process.env, {
  BOT_MODE: 'indexer',
  INDEX_DIR: join(dir, 'monad'),
  BASE_RPC_URL: RPC,
  INDEX_HTTP_PORT: '0',
  INDEX_POLL_INTERVAL_MS: '5000',
  INDEX_SWEEP_WINDOWS_PER_DAY: '0',
  DRY_RUN: 'true',
});
const { loadConfig, configDelIndiceDeBase } = await import('../src/config.js');
const { createClients } = await import('../src/chain.js');
const { IndexStore } = await import('../src/indexer-store.js');
const { runIndexer } = await import('../src/indexer.js');
const { createIndexServer } = await import('../src/indexer-http.js');

const cfg = loadConfig();
const cfgBase = configDelIndiceDeBase(cfg);
check('hay configuración de Base para el indexador', !!cfgBase && cfgBase.cadena === 'base' && !!cfgBase.v2_5);
if (!cfgBase?.v2_5) process.exit(1);
check('su índice va aparte', cfgBase.indexDir.endsWith('/monad/base'), cfgBase.indexDir);
check('sin escrow ni tablón de Monad', cfgBase.tablonAddress === null && cfgBase.namesAddress === null);

// Base lleva ya cientos de miles de bloques desde su despliegue: pedírselos todos
// a la copia (que los pide al RPC público, con su límite de peticiones) es lo
// que hará producción la primera vez, no lo que se prueba aquí. Se empieza en
// el primer bloque propio de la copia, donde está toda la actividad.
cfgBase.v2_5.desdeBloque = Number(bloqueDeLaCopia) + 1;
const storeBase = new IndexStore(cfgBase.indexDir, cfgBase.panalTokenAddress, null, { tablon: cfgBase.v2_5.tablon, usdc: cfgBase.v2_5.usdc }, 'ETH');
const storeMonad = new IndexStore(cfg.indexDir, cfg.panalTokenAddress);
const parar = { stopped: false };
const corriendo = runIndexer(cfgBase, createClients(cfgBase), storeBase, parar);
const hasta = Date.now() + 240_000;
while (storeBase.lastBlock < Number(cabeza) && Date.now() < hasta) await dormir(1000);
// Una vuelta más para las fichas (se leen del registro después de los eventos).
await dormir(6000);
parar.stopped = true;
await corriendo;
check('el indexador de Base llega hasta la copia', storeBase.lastBlock >= Number(cabeza), `${storeBase.lastBlock} / ${cabeza}`);

// ── La API ────────────────────────────────────────────────────────────────
const server = createIndexServer({ store: storeMonad, storeBase, allowLocalhostOrigin: true, catalogoCacheMs: 0 });
const puertoApi = await puertoLibre();
await new Promise<void>((ok) => server.listen(puertoApi, '127.0.0.1', ok));
const api = async (ruta: string) => {
  const res = await fetch(`http://127.0.0.1:${puertoApi}${ruta}`);
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
};
const yo = agente.address.toLowerCase();

const soloBase = await api('/index/agents?cadena=base&limit=50');
const fichas = soloBase.cuerpo.agents as { address: string; coin: string; pricePerTask: string; stats: { completed: number } | null }[];
const la = fichas.find((a) => a.address.toLowerCase() === yo);
check('cadena=base: el agente, con el eco de la cadena', soloBase.cuerpo.cadena === 'base' && !!la, JSON.stringify(soloBase.cuerpo).slice(0, 200));
check('cobrando en USDC de Base', la?.coin === 'USDC' && la.pricePerTask === '3000000', `${la?.coin} ${la?.pricePerTask}`);
check('con su encargo completado', (la?.stats?.completed ?? 0) >= 1, JSON.stringify(la?.stats));

const deMonad = await api('/index/agents?limit=50');
check('sin el parámetro, Monad (aquí vacío) y sin eco', (deMonad.cuerpo.agents as unknown[]).length === 0 && deMonad.cuerpo.cadena === undefined);

const todas = await api('/index/agents?cadena=todas&limit=50');
const junta = (todas.cuerpo.agents as { address: string; cadenas: string[]; porCadena: Record<string, unknown> }[]).find((a) => a.address.toLowerCase() === yo);
check('cadena=todas: una ficha, en Base', !!junta && junta.cadenas.join(',') === 'base' && !!junta.porCadena.base);

const tareas = await api(`/index/tasks?address=${agente.address}&cadena=base`);
const t = (tareas.cuerpo.tasks as { taskId: string; coin: string; status: string }[])[0];
check('sus tareas de Base, con el número de Base', t?.taskId === r.taskId.toString() && t.coin === 'USDC' && t.status === 'completed', JSON.stringify(t));
const tareasTodas = await api(`/index/tasks?address=${agente.address}&cadena=todas`);
check('y con cadena=todas, marcadas como de Base', (tareasTodas.cuerpo.tasks as { cadena: string }[]).every((x) => x.cadena === 'base') && (tareasTodas.cuerpo.tasks as unknown[]).length >= 1);

const stats = await api('/index/stats?cadena=todas');
const totales = stats.cuerpo.totals as { agents: number; tasks: number };
const porCadena = stats.cuerpo.porCadena as { base: { tasks: number } };
check('las cifras de las dos juntas', totales.agents >= 1 && porCadena.base.tasks >= 1, JSON.stringify(stats.cuerpo.totals));
const hoy = (stats.cuerpo.daily30 as { usdcMoved: string; ethMoved?: string }[]).at(-1);
check('el USDC movido hoy en Base cuenta', BigInt(hoy?.usdcMoved ?? '0') >= 3_000_000n && hoy?.ethMoved !== undefined, JSON.stringify(hoy));

const tablon = await api('/index/board/jobs?cadena=base');
check('el tablón de Base', (tablon.cuerpo.jobs as { jobId: string }[]).some((j) => j.jobId === pub.jobId.toString()), JSON.stringify(tablon.cuerpo).slice(0, 200));
const encargo = await api(`/index/board/job?id=${pub.jobId}&cadena=todas`);
check('un encargo de Base con cadena=todas sale del índice de Base', encargo.status === 200 && encargo.cuerpo.cadena === 'base');

const malo = await api('/index/agents?cadena=solana');
check('una cadena que no existe: 400', malo.status === 400);

// El SDK de Base encuentra al agente por el indexador.
const sdk = createPanalClient({ network: 'base', rpcUrl: RPC, indexerUrl: `http://127.0.0.1:${puertoApi}` });
const encontrados = await sdk.searchAgents('aymara');
check('un cliente de Base del SDK lo encuentra por el indexador', encontrados.some((a) => a.address.toLowerCase() === yo), encontrados.map((a) => a.address).join(','));

server.close();
console.log(`\n${fallos === 0 ? 'Todo bien: el indexador lee Base y la API la sirve' : `${fallos} fallos`}`);
process.exit(fallos === 0 ? 0 : 1);
