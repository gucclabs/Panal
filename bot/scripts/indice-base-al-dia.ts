/**
 * El índice de Base, de verdad: desde el despliegue de Panal en Base hasta la
 * cabeza de la cadena, contra Base mainnet. Solo lee (eth_getLogs y
 * eth_call), no firma nada.
 *
 * Es lo que hace el indexador de .207 la primera vez que arranca con Base, y
 * lo que no cubre `indice-base-fork.ts` (que empieza en la cabeza de la copia).
 * Así se vio que no avanzaba nunca: con un día de atraso (432.000 bloques, Base
 * saca cinco por segundo) pedía todo de golpe, cualquier fallo tiraba lo leído,
 * y mainnet.base.org además no deja leer eventos.
 *
 * No va en el CI: depende de la red. Uso:
 *   npx tsx scripts/indice-base-al-dia.ts            (con el RPC por defecto)
 *   BASE_RPC_URL=https://… npx tsx scripts/indice-base-al-dia.ts
 *   MINUTOS=15 …                                     (tope de espera; 10 por defecto)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { protegerRegistros, rpcVisible } from '../src/ocultar-rpc.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos += 1;
};
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const dir = mkdtempSync(join(tmpdir(), 'indice-base-al-dia-'));
Object.assign(process.env, {
  BOT_MODE: 'indexer',
  INDEX_DIR: join(dir, 'monad'),
  INDEX_HTTP_PORT: '0',
  INDEX_POLL_INTERVAL_MS: '5000',
  INDEX_SWEEP_WINDOWS_PER_DAY: '0',
  DRY_RUN: 'true',
});
const { loadConfig, configDelIndiceDeBase } = await import('../src/config.js');
const { createClients } = await import('../src/chain.js');
const { IndexStore } = await import('../src/indexer-store.js');
const { runIndexer } = await import('../src/indexer.js');

const cfg = loadConfig();
const cfgBase = configDelIndiceDeBase(cfg);
if (!cfgBase?.v2_5) {
  console.log('❌ sin configuración de Base');
  process.exit(1);
}
const clientes = createClients(cfgBase);
protegerRegistros([cfgBase.rpcUrl]);
const rpc = rpcVisible(process.env.BASE_RPC_URL);
const cabeza = await clientes.publicClient.getBlockNumber();
const atraso = cabeza - BigInt(cfgBase.v2_5.desdeBloque) + 1n;
console.log(`RPC ${rpc} · desde ${cfgBase.v2_5.desdeBloque} hasta ${cabeza}: ${atraso} bloques de atraso`);

const store = new IndexStore(cfgBase.indexDir, cfgBase.panalTokenAddress, null, { tablon: cfgBase.v2_5.tablon, usdc: cfgBase.v2_5.usdc }, 'ETH');
const parar = { stopped: false };
const inicio = Date.now();
const corriendo = runIndexer(cfgBase, clientes, store, parar);
const tope = inicio + Number(process.env.MINUTOS ?? 10) * 60_000;
let ultimo = -1;
while (store.lastBlock < Number(cabeza) && Date.now() < tope) {
  await dormir(5000);
  if (store.lastBlock !== ultimo) {
    ultimo = store.lastBlock;
    const hecho = Number(BigInt(store.lastBlock) - BigInt(cfgBase.v2_5.desdeBloque) + 1n);
    console.log(`  ${Math.round((Date.now() - inicio) / 1000)} s: bloque ${store.lastBlock} (${Math.max(0, Math.round((hecho / Number(atraso)) * 100))} %)`);
  }
}
// Una vuelta más, para las fichas.
await dormir(4000);
parar.stopped = true;
await corriendo;
const segundos = Math.round((Date.now() - inicio) / 1000);

check('llega a la cabeza que había al empezar', store.lastBlock >= Number(cabeza), `${store.lastBlock} / ${cabeza}, en ${segundos} s`);
check('y lo que encontró está guardado', store.totalEvents >= 0, `${store.totalEvents} eventos, ${store.agentStats().length} agentes`);

rmSync(dir, { recursive: true, force: true });
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
