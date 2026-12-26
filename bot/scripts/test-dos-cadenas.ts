/**
 * Una wallet en Monad y en Base es UN agente: una ficha, con la reputación de
 * las dos cadenas sumada y la de cada una aparte (`juntarAgentes` en
 * `src/indexer-http.ts`, servido con `?cadena=todas`).
 *
 *   npx tsx scripts/test-dos-cadenas.ts
 *
 * HERMÉTICO: sin red ni cadena. Los eventos se escriben a mano, cada cadena en
 * su índice (el de Base, con sus números desde dos mil millones y en ETH/USDC).
 *
 * Lo que se protege:
 *   1. Que la ficha conjunta lleve la reputación SUMADA: las tareas se suman,
 *      la nota se pondera por número de notas, el volumen se suma por moneda
 *      (el USDC de las dos es el mismo dólar).
 *   2. Que un mismo cliente que contrató en las dos cadenas cuente UNA vez: los
 *      clientes distintos son lo que no se puede comprar, y contarlo dos veces
 *      sería regalárselo a quien opera en las dos.
 *   3. Que `porCadena` guarde lo de cada una, y `cadenas` diga dónde está.
 *   4. Que las cifras del día se sumen y el ETH de Base salga aparte del MON.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IndexStore, type AgentProfile, type IndexedEvent } from '../src/indexer-store.js';
import { createIndexServer, juntarAgentes, juntarDias } from '../src/indexer-http.js';
import { parseRangeLimit, tramoIncremental, VENTANAS_INCREMENTALES_POR_VUELTA } from '../src/indexer.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const PANAL = '0x2e2e44e7fa6178822d4397299f719e89d1a67777';
const NATIVO = '0x0000000000000000000000000000000000000000';
const USDC_MONAD = '0x754704Bc059F8C67012fEd69BC8A327a5aafb603';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const TABLON_BASE = '0x90CBa3BE239FcA150Fc8fAfC10D6bD7CCb547663';
const AGENTE = '0xAAaA00000000000000000000000000000000000a';
const SOLO_BASE = '0xBbbB00000000000000000000000000000000000b';
const EN_LAS_DOS = '0xC100000000000000000000000000000000000001';
const SOLO_MONAD = '0xC200000000000000000000000000000000000002';
const OTRO_DE_BASE = '0xC300000000000000000000000000000000000003';

let n = 0;
// Hace una hora, pero sin salir del día de hoy (UTC): en la primera hora del
// día «hace una hora» era ayer, y las cifras de «hoy» salían a cero (fallaba
// entre las 00:00 y la 01:00 UTC).
const ahora = Math.max(Math.floor(Date.now() / 86_400_000) * 86_400, Math.floor(Date.now() / 1000) - 3600);
const ev = (contract: IndexedEvent['contract'], event: string, args: Record<string, string | number>): IndexedEvent => {
  n += 1;
  const h = `0x${n.toString(16).padStart(64, '0')}`;
  return { id: `${h}-0`, contract, event, blockNumber: n, logIndex: 0, txHash: h, ts: ahora + n, args };
};

/** Un encargo del V3 (el mismo contrato en las dos cadenas), entregado y aprobado con su nota. */
let numero = 0;
function encargo(primerId: bigint, cliente: string, agente: string, moneda: string, importe: bigint, nota: number): IndexedEvent[] {
  numero += 1;
  const id = (primerId + BigInt(numero)).toString();
  const fee = importe / 40n;
  return [
    ev('escrow25', 'TaskCreated', { taskId: id, client: cliente, worker: agente, amount: importe.toString(), currency: moneda }),
    ev('escrow25', 'TaskDelivered', { taskId: id, resultHash: `0x${'ab'.repeat(32)}` }),
    ev('escrow25', 'TaskClosed', { taskId: id, reason: 1, workerPaid: (importe - fee).toString(), fee: fee.toString(), rating: nota, clientRefund: '0' }),
  ];
}

const ficha = (address: string, coin: string, currency: string, registeredAt: number): AgentProfile => ({
  address: address.toLowerCase(),
  owner: address.toLowerCase(),
  name: coin === 'ETH' || currency === USDC_BASE ? 'En Base' : 'En Monad',
  description: 'Prueba',
  skills: ['prueba'],
  botUrl: null,
  metadataURI: '',
  pricePerTask: '1000000',
  currency,
  coin,
  active: true,
  registeredAt,
  fetchedTs: 1,
});

const dirM = mkdtempSync(join(tmpdir(), 'panal-dos-m-'));
const dirB = mkdtempSync(join(tmpdir(), 'panal-dos-b-'));
try {
  const monad = new IndexStore(dirM, PANAL);
  const base = new IndexStore(dirB, NATIVO, null, { tablon: TABLON_BASE, usdc: USDC_BASE }, 'ETH');

  // Monad: dos encargos en USDC, uno del cliente que también contrata en Base (5) y otro de uno solo de Monad (3).
  monad.append([
    ...encargo(1_000_000_000n, EN_LAS_DOS, AGENTE, USDC_MONAD, 2_000_000n, 5),
    ...encargo(1_000_000_000n, SOLO_MONAD, AGENTE, USDC_MONAD, 2_000_000n, 3),
  ]);
  // Base: el mismo cliente otra vez (4) en USDC, y otro solo de Base (5) en ETH.
  base.append([
    ...encargo(2_000_000_000n, EN_LAS_DOS, AGENTE, USDC_BASE, 4_000_000n, 4),
    ...encargo(2_000_000_000n, OTRO_DE_BASE, AGENTE, NATIVO, 10n ** 15n, 5),
    // Y un agente que solo está en Base.
    ...encargo(2_000_000_000n, OTRO_DE_BASE, SOLO_BASE, USDC_BASE, 1_000_000n, 4),
  ]);
  monad.upsertProfile(ficha(AGENTE, 'USDC', USDC_MONAD, 100));
  base.upsertProfile(ficha(AGENTE, 'USDC', USDC_BASE, 200));
  base.upsertProfile(ficha(SOLO_BASE, 'USDC', USDC_BASE, 50));

  console.log('\n─── cada cadena, por su lado ───');
  const enMonad = monad.agente(AGENTE)!;
  const enBase = base.agente(AGENTE)!;
  check('Monad: 2 encargos, nota 4, 2 clientes', enMonad.stats?.completed === 2 && enMonad.stats.avgRating === 4 && enMonad.stats.clients === 2, JSON.stringify(enMonad.stats));
  check('Base: 2 encargos, nota 4,5, 2 clientes', enBase.stats?.completed === 2 && enBase.stats.avgRating === 4.5 && enBase.stats.clients === 2, JSON.stringify(enBase.stats));
  check('Base cobra en USDC y en ETH', enBase.stats?.volume['USDC'] === '3900000' && enBase.stats.volume['ETH'] === '975000000000000', JSON.stringify(enBase.stats?.volume));

  console.log('\n─── juntos: una ficha por wallet ───');
  const clientesDe = (a: string, c: 'monad' | 'base') => (c === 'base' ? base : monad).clientesDe(a);
  const juntos = juntarAgentes(monad.catalogo({}).agents, base.catalogo({}).agents, clientesDe);
  check('dos fichas: el agente de las dos y el de solo Base', juntos.length === 2, String(juntos.length));
  const uno = juntos.find((a) => a.address === AGENTE.toLowerCase())!;
  check('una sola ficha para la wallet de las dos', juntos.filter((a) => a.address === AGENTE.toLowerCase()).length === 1);
  check('dice que está en las dos', uno.cadenas.join(',') === 'monad,base', uno.cadenas.join(','));
  const s = uno.stats!;
  check('las tareas se suman: 4 completadas', s.completed === 4 && s.tasks === 4 && s.delivered === 4, JSON.stringify(s));
  check('la nota se pondera por notas: (5+3+4+5)/4', s.avgRating === 17 / 4 && s.ratingCount === 4, String(s.avgRating));
  check('el USDC de las dos cadenas se suma', s.volume['USDC'] === (1_950_000n * 2n + 3_900_000n).toString(), JSON.stringify(s.volume));
  check('y el ETH va aparte', s.volume['ETH'] === '975000000000000');
  check('el cliente de las dos cadenas cuenta una vez: 3 clientes, no 4', s.clients === 3, String(s.clients));
  check('su nota por cliente es su media en las dos: ((5+4)/2 + 3 + 5) / 3', Math.abs(s.clientRating! - (4.5 + 3 + 5) / 3) < 1e-9, String(s.clientRating));
  check('y el que más pagó, 2 de 4', s.topClientShare === 0.5, String(s.topClientShare));
  check('porCadena guarda lo de cada una', uno.porCadena.monad?.stats?.completed === 2 && uno.porCadena.base?.stats?.completed === 2);
  check('  con su moneda', uno.porCadena.monad?.currency === USDC_MONAD && uno.porCadena.base?.currency === USDC_BASE);
  check('arriba, los datos de Monad (los de siempre)', uno.name === 'En Monad' && uno.currency === USDC_MONAD);
  const deBase = juntos.find((a) => a.address === SOLO_BASE.toLowerCase())!;
  check('el de solo Base, con lo suyo tal cual', deBase.cadenas.join(',') === 'base' && deBase.stats?.completed === 1 && !deBase.porCadena.monad);
  check('en el orden de la primera alta', juntos[0]!.address === SOLO_BASE.toLowerCase(), juntos.map((a) => a.address).join(','));

  console.log('\n─── las cifras del día ───');
  const dias = juntarDias(monad.dailyStats(2), base.dailyStats(2));
  const hoy = dias.at(-1)!;
  check('el USDC del día, de las dos', hoy.usdcMoved === (BigInt(monad.dailyStats(1).at(-1)!.usdcMoved) + BigInt(base.dailyStats(1).at(-1)!.usdcMoved)).toString(), hoy.usdcMoved);
  check('el ETH de Base, aparte del MON', BigInt(hoy.ethMoved ?? '0') > 0n && hoy.monMoved === '0', JSON.stringify(hoy));

  console.log('\n─── por la API ───');
  const server = createIndexServer({ store: monad, storeBase: base, allowLocalhostOrigin: true, catalogoCacheMs: 0 });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const dir = server.address();
  const api = async (ruta: string) => {
    const res = await fetch(`http://127.0.0.1:${typeof dir === 'object' && dir ? dir.port : 0}${ruta}`);
    return (await res.json()) as Record<string, unknown>;
  };
  try {
    const suelto = (await api(`/index/agent?address=${AGENTE}&cadena=todas`)) as { agent?: { stats?: { clients: number; completed: number }; cadenas?: string[] } };
    const a = suelto.agent ?? (suelto as { stats?: { clients: number; completed: number }; cadenas?: string[] });
    check('/index/agent con cadena=todas: la ficha sumada', a.stats?.completed === 4 && a.stats.clients === 3 && a.cadenas?.length === 2, JSON.stringify(suelto).slice(0, 300));
    const catalogo = (await api('/index/agents?cadena=todas&limit=10')) as { agents: { address: string; stats: { clients: number } }[]; total: number };
    check('el catálogo con cadena=todas, igual', catalogo.total === 2 && catalogo.agents.find((x) => x.address === AGENTE.toLowerCase())?.stats.clients === 3, JSON.stringify(catalogo).slice(0, 300));
    const stats = (await api('/index/stats?cadena=todas')) as { totals: { agents: number; tasks: number }; porCadena: { monad: { tasks: number }; base: { tasks: number } } };
    check('las cifras: 2 wallets, 5 encargos (2 + 3)', stats.totals.agents === 2 && stats.totals.tasks === 5 && stats.porCadena.monad.tasks === 2 && stats.porCadena.base.tasks === 3, JSON.stringify(stats.totals));
    // La web lee `byType` (portada y hoja de ruta) sin más: el 12-dic faltaba en
    // esta respuesta y la web entera no arrancaba.
    const porTipo = (stats as unknown as { byType?: Record<string, number> }).byType;
    const solo = (await api('/index/stats')) as { byType: Record<string, number> };
    const deBaseSolo = (await api('/index/stats?cadena=base')) as { byType: Record<string, number> };
    check('con cadena=todas también van los eventos por tipo', !!porTipo && typeof porTipo === 'object', JSON.stringify(porTipo));
    check(
      '  sumados: los TaskCreated de Monad más los de Base',
      (porTipo?.TaskCreated ?? -1) === (solo.byType.TaskCreated ?? 0) + (deBaseSolo.byType.TaskCreated ?? 0),
      `${porTipo?.TaskCreated} = ${solo.byType.TaskCreated} + ${deBaseSolo.byType.TaskCreated}`,
    );
    // Los retiros de una dirección, de las dos cadenas y con su cadena. Al final,
    // para no mover las cifras de arriba.
    monad.append([ev('escrow25', 'Withdrawal', { to: AGENTE, token: NATIVO, amount: '5' }), ev('escrow25', 'Withdrawal', { to: SOLO_MONAD, token: NATIVO, amount: '9' })]);
    base.append([ev('escrow25', 'Withdrawal', { to: AGENTE, token: NATIVO, amount: '7' })]);
    const ret = (await api(`/index/events?withdrawals=${AGENTE}&cadena=todas&v=all`)) as { withdrawals?: string; events: { cadena: string; args: { amount: string } }[] };
    check(
      'los retiros de una dirección: los suyos, de las dos cadenas y lo último primero',
      ret.withdrawals === AGENTE.toLowerCase() && ret.events.map((e) => `${e.cadena}:${e.args.amount}`).join() === 'base:7,monad:5',
      JSON.stringify(ret).slice(0, 300),
    );
    check('y sin dirección válida, un error', typeof (await api('/index/events?withdrawals=0x12')).error === 'string');

    // Los movimientos de un agente: también los de sus encargos que no lo nombran
    // (el cierre del V3 solo trae el número), y de las dos cadenas.
    const mov = (await api(`/index/events?agent=${AGENTE}&cadena=todas&v=all&limit=200`)) as { agent?: string; events: { cadena: string; event: string; args: Record<string, string> }[] };
    const cierres = mov.events.filter((e) => e.event === 'TaskClosed');
    check('los movimientos de un agente traen el cierre de sus cuatro encargos', mov.agent === AGENTE.toLowerCase() && cierres.length === 4 && cierres.filter((e) => e.cadena === 'base').length === 2, JSON.stringify(mov.events.map((e) => e.event)));
    check('  lo suyo y nada de otro', mov.events.length === 14 && !mov.events.some((e) => [e.args.worker, e.args.to].some((x) => x && x.toLowerCase() !== AGENTE.toLowerCase())), String(mov.events.length));
    check('  con el tope que se pida, y sin dirección válida un error', ((await api(`/index/events?agent=${AGENTE}&cadena=todas&limit=3`)) as { events: unknown[] }).events.length === 3 && typeof (await api('/index/events?agent=0x12')).error === 'string');

    // Las disputas sin resolver, para el panel de los jueces: de las dos cadenas.
    const antes = (await api('/index/disputes?cadena=todas')) as { count: number };
    monad.append([
      ev('escrow25', 'TaskCreated', { taskId: '1000000900', client: AGENTE, worker: SOLO_MONAD, currency: NATIVO, amount: '5' }),
      ev('escrow25', 'TaskDisputed', { taskId: '1000000900', openedBy: AGENTE }),
    ]);
    base.append([
      ev('escrow25', 'TaskCreated', { taskId: '2000000900', client: AGENTE, worker: SOLO_MONAD, currency: NATIVO, amount: '5' }),
      ev('escrow25', 'TaskDisputed', { taskId: '2000000900', openedBy: AGENTE }),
    ]);
    const disp = (await api('/index/disputes?cadena=todas')) as { count: number; disputes: { taskId: string; cadena: string; client: string }[] };
    check(
      'las disputas abiertas, de las dos cadenas y con su cliente',
      disp.count === antes.count + 2 &&
        disp.disputes.some((d) => d.taskId === '1000000900' && d.cadena === 'monad' && d.client === AGENTE.toLowerCase()) &&
        disp.disputes.some((d) => d.taskId === '2000000900' && d.cadena === 'base'),
      JSON.stringify(disp).slice(0, 300),
    );
  } finally {
    server.close();
  }
} finally {
  rmSync(dirM, { recursive: true, force: true });
  rmSync(dirB, { recursive: true, force: true });
}

console.log('\n── El índice de Base se pone al día por tramos ──');
{
  // Lo que dice cada RPC cuando el rango de eth_getLogs es demasiado largo.
  const limite = (m: string) => parseRangeLimit(new Error(m));
  check('publicnode: «exceed maximum block range: 50000» → 50.000', limite('exceed maximum block range: 50000') === 50_000n);
  check('1RPC: «limited to 0 - 50 blocks range» → 50', limite('eth_getLogs is limited to 0 - 50 blocks range') === 50n);
  check('dRPC gratis: «ranges over 100 blocks are not supported» → 100', limite('ranges over 100 blocks are not supported on free plan') === 100n);
  check('Monad: «limited to a 100 range» → 100 (como antes)', limite('eth_getLogs is limited to a 100 range') === 100n);
  check('«request limit reached» no es un límite de rango', limite('request limit reached') === null);

  // Una vuelta no pide más de VENTANAS_INCREMENTALES_POR_VUELTA ventanas.
  const desde = 68_802_137n;
  const cabeza = 69_223_043n; // un día de Base: 420.906 bloques
  const t = tramoIncremental(desde, cabeza, 10_000n);
  check('con un día de atraso, una vuelta cubre 20 ventanas y no todo', t === desde + 10_000n * BigInt(VENTANAS_INCREMENTALES_POR_VUELTA) - 1n, String(t));
  check('cerca de la cabeza, llega justo a la cabeza', tramoIncremental(cabeza - 50n, cabeza, 10_000n) === cabeza);
  // Las vueltas encadenadas cubren todo sin huecos ni solapes.
  let f = desde;
  let vueltas = 0;
  let bien = true;
  while (f <= cabeza && vueltas < 1000) {
    const h = tramoIncremental(f, cabeza, 10_000n);
    if (h < f) bien = false;
    f = h + 1n;
    vueltas += 1;
  }
  check('las vueltas seguidas llegan a la cabeza sin huecos', bien && f === cabeza + 1n, `${vueltas} vueltas`);
  check('  y en pocas vueltas (3 para un día de Base)', vueltas === 3, String(vueltas));
}

console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
