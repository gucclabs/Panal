/**
 * La foto del mes: las cifras del mercado, guardadas en el repositorio.
 *
 *   pnpm foto                       → metrics/AAAA-MM.json del mes que acaba de terminar
 *   pnpm foto -- --mes 2026-09      → la de un mes concreto, ya terminado
 *   pnpm foto -- --seco             → la calcula y la enseña, sin escribir nada
 *   pnpm foto -- --sin-base         → sin Base: para probarla en una copia de Monad
 *
 * POR QUÉ EXISTE. ROADMAP.md lo pide como regla: «el último día de cada mes la
 * foto del indexador entra en el repo». Sin ella, el 1 de enero se enseña una
 * anécdota; con ella, una serie que cualquiera puede recalcular.
 *
 * QUÉ CUENTA. Todo Panal: el escrow del v2 y el del V3 en Monad y el de Base. Un
 * contrato nuevo hay que añadirlo a `CONTRATOS`. La foto de noviembre y la primera
 * de diciembre de 2026 leían solo el del v2, y les faltaba todo lo contratado en
 * el V3 desde el 25-nov; se rehicieron el 1-ene-2027.
 *
 * DE DÓNDE SALE CADA NÚMERO, para que se pueda recalcular:
 *   - agentes y encargos: de la CADENA (registros y escrows), no del indexador;
 *     quien está registrado en las dos cadenas cuenta una vez;
 *   - días sin actividad: de los eventos del indexador, que es lo único que
 *     guarda la fecha de cada movimiento;
 *   - quién pagó cada encargo: el `client` de la tarea en la cadena, clasificado
 *     con la lista de `metrics/wallets.json`. En las tareas del tablón con
 *     reglas ese `client` es el CONTRATO; el de verdad lo da el indexador;
 *   - el tablón con reglas (PanalTablon): de los eventos del indexador, que es
 *     lo único que guarda la fecha de cada publicación y cada asignación, con
 *     los precios en dólares y el nivel de cada agente leídos en la cadena en el
 *     bloque del corte.
 *
 * EL CORTE ES LA MEDIANOCHE, NO LA HORA A LA QUE CORRE. Todo se lee, en cada
 * cadena, en el último bloque del mes —el último con fecha anterior al día 1 a
 * las 00:00 UTC—, no en el bloque de ahora. La primera foto, la de septiembre, se sacó
 * leyendo «ahora» desde un cron de las 22:00 del día 29 que GitHub arrancó con
 * tres horas de retraso: ya era día 30, «mañana» era día 1, y la foto del mes
 * salió sin su último día. Con el corte fijo da igual cuándo corra: dos
 * ejecuciones del mismo mes leen el mismo bloque y escriben el mismo archivo.
 *
 * Eso exige que el RPC sirva estado pasado, y el de Monad lo guarda unos cinco
 * días (medido el 2026-10-02: 1,5 M de bloques atrás sí, 2 M ya no; el
 * 2027-01-01 el público servía aún el del 30-nov, sin prometerlo). Más allá,
 * la lectura falla con un error del RPC y no se escribe nada: una foto con el
 * estado de otro día sería peor que ninguna.
 *
 * La lista de wallets es la parte que NO sale de la cadena: nadie más que el
 * equipo sabe qué wallets son suyas. Por eso vive en un archivo aparte y se
 * guarda dentro de cada foto, tal como estaba ese día: si la lista cambia, las
 * fotos viejas siguen diciendo con qué lista se hicieron.
 */

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { formatUnits, getAddress, type Abi, type Address, type PublicClient } from 'viem';
import {
  BASE_DESDE_BLOQUE,
  BASE_MAINNET,
  PRIMER_ID_BASE,
  PRIMER_ID_V2_5,
  V2_5_DESDE_BLOQUE,
  V2_5_MAINNET,
  comoTask,
  createPanalClient,
  decimalesDeMoneda,
  escrowAbi,
  leerPrecios,
  panalEscrowV2_5Abi,
  panalTablonAbi,
  panalTablonV2_5Abi,
  registryAbi,
  tareaV2_5DeLaCadena,
  NATIVE_CURRENCY,
  USDC_DECIMALES,
} from '../sdk/src/index.ts';
import { contarEncargos, type Categoria, type EncargoDeLaFoto } from './cuentas-de-la-foto.ts';

const RAIZ = join(import.meta.dirname, '..');
const DIR = join(RAIZ, 'metrics');
const INDEXADOR = process.env.INDEXER_URL?.trim() || 'https://api.panal.lat';
const args = process.argv.slice(2);
const seco = args.includes('--seco');
const mesArg = args[args.indexOf('--mes') + 1];

/** El mes que acaba de terminar, en UTC. */
function mesAnterior(ahora: Date): string {
  return new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}
const mes = args.includes('--mes') && /^\d{4}-\d{2}$/.test(mesArg ?? '') ? mesArg! : mesAnterior(new Date());
const [anio, numMes] = mes.split('-').map(Number) as [number, number];
/** El día 1 del mes siguiente a las 00:00 UTC, en segundos: lo que ya NO entra. */
const corte = Date.UTC(anio, numMes, 1) / 1000;

interface ListaWallets {
  _note?: string;
  team: { address: string; label: string }[];
  unconfirmed?: { address: string; label: string }[];
  collaborator?: { address: string; label: string }[];
}

const listaPath = process.env.WALLETS_FILE?.trim() || join(DIR, 'wallets.json');
const lista = JSON.parse(readFileSync(listaPath, 'utf8')) as ListaWallets;
const categoriaDe = new Map<string, Categoria>();
for (const cat of ['team', 'unconfirmed', 'collaborator'] as const) {
  for (const w of lista[cat] ?? []) categoriaDe.set(w.address.toLowerCase(), cat);
}

const panal = createPanalClient({ rpcUrl: process.env.RPC_URL?.trim() || undefined, indexerUrl: null });
const base = args.includes('--sin-base')
  ? null
  : createPanalClient({ network: 'base', rpcUrl: process.env.BASE_RPC_URL?.trim() || undefined, indexerUrl: null });
/** PanalTablon, si existe: de `PANAL_TABLON_ADDRESS` o del SDK. */
const TABLON: Address | null = (() => {
  const env = process.env.PANAL_TABLON_ADDRESS?.trim();
  if (env) return getAddress(env);
  return panal.addresses.tablon.toLowerCase() === NATIVE_CURRENCY.toLowerCase() ? null : panal.addresses.tablon;
})();

/** El símbolo de una moneda. La nativa es MON en Monad y ETH en Base. */
function simbolo(c: Address, nativa: 'MON' | 'ETH'): string {
  const m = c.toLowerCase();
  if (m === NATIVE_CURRENCY.toLowerCase()) return nativa;
  if (m === panal.addresses.panalToken.toLowerCase()) return '$PANAL';
  return m === V2_5_MAINNET.usdc.toLowerCase() || m === BASE_MAINNET.usdc.toLowerCase() ? 'USDC' : c;
}

/** De a pocos: el RPC público corta a partir de ~15 llamadas por segundo. */
async function enTandas<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < xs.length; i += n) out.push(...(await Promise.all(xs.slice(i, i + n).map(f))));
  return out;
}

/**
 * El último bloque con fecha anterior al corte, por bisección.
 *
 * Los bloques de Monad salen cada ~0,3 s, así que se estima primero dónde cae y
 * se acota alrededor: unas 25 lecturas en vez de recorrer millones.
 */
async function ultimoBloqueAntesDe(cliente: PublicClient, segundos: number, desde = 0n): Promise<{ number: bigint; timestamp: bigint }> {
  const cabeza = await cliente.getBlock();
  if (cabeza.timestamp < BigInt(segundos)) {
    throw new Error(`El mes ${mes} no ha terminado todavía: la foto se saca cuando acaba, no antes.`);
  }
  let bajo = desde;
  let alto = cabeza.number; // invariante: timestamp(alto) >= corte
  while (alto - bajo > 1n) {
    const medio = (bajo + alto) / 2n;
    const b = await cliente.getBlock({ blockNumber: medio });
    if (b.timestamp < BigInt(segundos)) bajo = medio;
    else alto = medio;
  }
  const b = await cliente.getBlock({ blockNumber: bajo });
  return { number: b.number, timestamp: b.timestamp };
}

/** Una lectura de contrato fijada al bloque del corte de su cadena. */
type Lectura = <T>(address: Address, abi: Abi | readonly unknown[], functionName: string, args?: unknown[]) => Promise<T>;
function leerEn(cliente: PublicClient, blockNumber: bigint): Lectura {
  return <T>(address: Address, abi: Abi | readonly unknown[], functionName: string, args: unknown[] = []) =>
    cliente.readContract({ address, abi, functionName, args, blockNumber } as never) as Promise<T>;
}

/** Una cadena, parada en su bloque del corte. */
interface Cadena {
  nombre: 'monad' | 'base';
  nativa: 'MON' | 'ETH';
  cliente: PublicClient;
  bloque: { number: bigint; timestamp: bigint };
  leer: Lectura;
  registro: Address;
}

/** Un escrow. `desdeId`: lo que se suma a sus números fuera de la cadena (ver el SDK, `v2_5.ts`). */
interface Escrow {
  cadena: Cadena;
  version: 'v2' | 'v3';
  address: Address;
  desdeId: bigint;
}

async function agentesDe({ leer, registro }: Cadena): Promise<{ address: string; active: boolean }[]> {
  // A mano y no con `panal.listAgents()`: el SDK lee siempre el último bloque.
  const cuantos = Number(await leer<bigint>(registro, registryAbi, 'getAgentCount'));
  const direcciones: Address[] = [];
  for (let desde = 0; desde < cuantos; desde += 50) {
    direcciones.push(...(await leer<readonly Address[]>(registro, registryAbi, 'getAgents', [BigInt(desde), 50n])));
  }
  return enTandas(direcciones, 8, async (a) => ({
    address: a.toLowerCase(),
    active: (await leer<{ active: boolean }>(registro, registryAbi, 'getAgent', [a])).active,
  }));
}

async function encargosDe({ cadena, version, address, desdeId }: Escrow, clienteReal: Map<string, string>): Promise<EncargoDeLaFoto[]> {
  const abi = version === 'v2' ? escrowAbi : panalEscrowV2_5Abi;
  const cuantos = Number(await cadena.leer<bigint>(address, abi, 'getTaskCount'));
  return enTandas([...Array(cuantos).keys()], 8, async (i) => {
    const id = desdeId + BigInt(i);
    const t =
      version === 'v2'
        ? await cadena.leer<{ client: Address; amount: bigint; status: number; currency: Address }>(address, abi, 'tasks', [BigInt(i)])
        : // El V3 guarda «cerrado» y por qué: el SDK lo traduce a completado o cancelado.
          comoTask(tareaV2_5DeLaCadena(id, await cadena.leer<Record<string, unknown>>(address, abi, 'getTask', [BigInt(i)])));
    return {
      cliente: clienteReal.get(String(id)) ?? t.client,
      estado: t.status,
      importe: t.amount,
      moneda: simbolo(t.currency, cadena.nativa),
      decimales: decimalesDeMoneda(t.currency),
    };
  });
}

/** Del indexador, o falla: una foto a la que le falta un trozo no se escribe. */
async function delIndexador<T>(ruta: string): Promise<T> {
  const r = await fetch(`${INDEXADOR}${ruta}`);
  if (!r.ok) throw new Error(`El indexador contestó ${r.status} a ${ruta}`);
  return (await r.json()) as T;
}

async function main(): Promise<void> {
  const bloque = await ultimoBloqueAntesDe(panal.publicClient as PublicClient, corte);
  const cuando = new Date(Number(bloque.timestamp) * 1000);
  const monad: Cadena = {
    nombre: 'monad',
    nativa: 'MON',
    cliente: panal.publicClient as PublicClient,
    bloque,
    leer: leerEn(panal.publicClient as PublicClient, bloque.number),
    registro: panal.addresses.registry,
  };
  const cadenas: Cadena[] = [monad];
  let enBase: Cadena | null = null;
  // Base, solo si Panal ya estaba allí en el corte.
  if (base) {
    const cliente = base.publicClient as PublicClient;
    if ((await cliente.getBlock({ blockNumber: BASE_DESDE_BLOQUE })).timestamp < BigInt(corte)) {
      const b = await ultimoBloqueAntesDe(cliente, corte, BASE_DESDE_BLOQUE);
      enBase = { nombre: 'base', nativa: 'ETH', cliente, bloque: b, leer: leerEn(cliente, b.number), registro: BASE_MAINNET.registry };
      cadenas.push(enBase);
    }
  }

  /** TODOS los contratos donde se contrata. Uno nuevo se añade aquí. */
  const CONTRATOS: Escrow[] = [
    { cadena: monad, version: 'v2', address: panal.addresses.escrow, desdeId: 0n },
    ...(bloque.number >= V2_5_DESDE_BLOQUE
      ? [{ cadena: monad, version: 'v3' as const, address: V2_5_MAINNET.escrow, desdeId: PRIMER_ID_V2_5 }]
      : []),
    ...(enBase ? [{ cadena: enBase, version: 'v3' as const, address: BASE_MAINNET.escrow, desdeId: PRIMER_ID_BASE }] : []),
  ];
  /** Y los tablones, cada uno con sus cifras en el indexador. */
  const TABLONES: Tablon[] = [
    ...(TABLON ? [{ clave: 'board' as const, cadena: monad, address: TABLON, abi: panalTablonAbi, parametros: '' }] : []),
    ...(bloque.number >= V2_5_DESDE_BLOQUE
      ? [{ clave: 'boardV3' as const, cadena: monad, address: V2_5_MAINNET.tablon, abi: panalTablonV2_5Abi, parametros: '&v=2.5' }]
      : []),
    ...(enBase ? [{ clave: 'boardBase' as const, cadena: enBase, address: BASE_MAINNET.tablon, abi: panalTablonV2_5Abi, parametros: '&cadena=base' }] : []),
  ];

  // ---- Agentes, en el bloque del corte ------------------------------------
  const agentesPorCadena = new Map<string, { address: string; active: boolean }[]>();
  for (const c of cadenas) agentesPorCadena.set(c.nombre, await agentesDe(c));
  const todos = [...agentesPorCadena.values()].flat();
  const registrados = new Set(todos.map((a) => a.address));
  const activos = new Set(todos.filter((a) => a.active).map((a) => a.address));

  // ---- Las tareas de los tablones, con su cliente de verdad -----------------
  // En el escrow, el cliente de una tarea del tablón con reglas es el contrato:
  // sin esto, todas contarían como «pagadas de fuera».
  const clienteReal = new Map<string, string>();
  for (const t of TABLONES) {
    const { tasks } = await delIndexador<{ tasks: { taskId: string; realClient?: string }[] }>(
      `/index/tasks?address=${t.address}&limit=1000${t.parametros}`,
    );
    for (const x of tasks) if (x.realClient) clienteReal.set(x.taskId, x.realClient);
  }

  // ---- Encargos, en el bloque del corte -----------------------------------
  const porContrato: { chain: string; escrow: Address; created: number; completed: number }[] = [];
  const encargos: EncargoDeLaFoto[] = [];
  for (const c of CONTRATOS) {
    const suyos = await encargosDe(c, clienteReal);
    encargos.push(...suyos);
    const { creados, porEstado } = contarEncargos(suyos, categoriaDe, registrados);
    porContrato.push({ chain: c.cadena.nombre, escrow: c.address, created: creados, completed: porEstado.Completed ?? 0 });
  }
  const { creados, porEstado, volumen, porPagador } = contarEncargos(encargos, categoriaDe, registrados);

  // ---- Días sin actividad, de los eventos del indexador ---------------------
  const eventos: { ts: number }[] = [];
  let antes: string | null = null;
  // Una cadena cada vez: juntas, el indexador solo da los últimos.
  for (const c of cadenas) {
    antes = null;
    for (let i = 0; i < 200; i++) {
      const r: { events: { ts: number }[]; next?: string | null } = await delIndexador(
        `/index/events?limit=200&v=all&cadena=${c.nombre}${antes ? `&before=${encodeURIComponent(antes)}` : ''}`,
      );
      eventos.push(...r.events);
      if (!r.next) break;
      antes = r.next;
    }
  }
  // Solo lo de antes del corte: lo que pasó después es del mes siguiente.
  const delMes = eventos.filter((e) => e.ts < corte);
  const dia = (s: number): string => new Date(s * 1000).toISOString().slice(0, 10);
  const conActividad = new Set(delMes.map((e) => dia(e.ts)));
  // Los 30 días que acaban el último día del mes, no los 30 hasta hoy.
  let sinNada = 0;
  for (let d = 1; d <= 30; d++) {
    if (!conActividad.has(dia(corte - d * 86_400))) sinNada++;
  }
  const ultimo = delMes.reduce((m, e) => Math.max(m, e.ts), 0);

  const tablones: Record<string, unknown> = {};
  for (const t of TABLONES) {
    const foto = await fotoDelTablon(t, monad);
    // Sin movimiento no hay fila del tablón, mejor que una fila de ceros.
    if (foto) tablones[t.clave] = foto;
  }

  const foto = {
    month: mes,
    // El instante del bloque leído: el último antes de `cutoff`.
    takenAt: cuando.toISOString(),
    cutoff: new Date(corte * 1000).toISOString(),
    block: bloque.number.toString(),
    ...(enBase ? { baseBlock: enBase.bloque.number.toString() } : {}),
    sources: {
      chains: cadenas.map((c) => (c.nombre === 'monad' ? 'Monad mainnet (143)' : 'Base (8453)')),
      registries: cadenas.map((c) => ({ chain: c.nombre, address: c.registro })),
      escrows: CONTRATOS.map((c) => ({ chain: c.cadena.nombre, address: c.address })),
      boards: TABLONES.map((t) => ({ chain: t.cadena.nombre, address: t.address })),
      indexer: `${INDEXADOR}/index/events`,
      boardMetrics: `${INDEXADOR}/index/board/metrics`,
    },
    agents: {
      registered: registrados.size,
      active: activos.size,
      byChain: Object.fromEntries([...agentesPorCadena].map(([k, v]) => [k, { registered: v.length, active: v.filter((a) => a.active).length }])),
    },
    tasks: {
      created: creados,
      byStatus: porEstado,
      completedVolume: volumen,
      byContract: porContrato,
    },
    paidBy: porPagador,
    activity: {
      daysWithNothingInLast30: sinNada,
      lastEvent: ultimo ? new Date(ultimo * 1000).toISOString() : null,
    },
    ...tablones,
    // La lista con la que se clasificó, tal como estaba hoy.
    wallets: {
      team: (lista.team ?? []).map((w) => getAddress(w.address)),
      unconfirmed: (lista.unconfirmed ?? []).map((w) => getAddress(w.address)),
      collaborator: (lista.collaborator ?? []).map((w) => getAddress(w.address)),
    },
  };

  const texto = JSON.stringify(foto, null, 2) + '\n';
  if (seco) {
    console.log(texto);
    return;
  }
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, `${mes}.json`), texto);
  escribirSerie();
  console.log(`metrics/${mes}.json escrita · bloque ${foto.block}`);
}

/** Un tablón con reglas. */
interface Tablon {
  /** Su sitio en el archivo: `board` es el primero, el de octubre de 2026. */
  clave: 'board' | 'boardV3' | 'boardBase';
  cadena: Cadena;
  address: Address;
  abi: readonly unknown[];
  /** Con qué se le piden sus cifras al indexador. */
  parametros: string;
}

/**
 * El tablón con reglas del mes: las cifras del indexador, valoradas en dólares
 * al precio del BLOQUE DEL CORTE, y el nivel al corte de quien cogió encargos.
 *
 * Los precios se leen en la cadena en ese bloque, sin CoinGecko ni la API de
 * nad.fun, que darían el de hoy. Pyth puede llevar un rato sin publicar en ese
 * momento: se guarda su fecha, para que se vea de cuándo es.
 */
async function fotoDelTablon({ cadena, address, abi, parametros }: Tablon, monad: Cadena) {
  const inicio = Date.UTC(anio, numMes - 1, 1) / 1000;
  // `lastBlock` fuera: cambia con cada pregunta, y dos fotos del mismo mes tienen que salir iguales.
  const { lastBlock: _, ...m } = await delIndexador<{
    lastBlock?: number;
    volume: { posted: number; assigned: number; withdrawn: number; expired: number; relisted: number; postedByCoin: Record<string, string> };
    speed: { immediate: number | null; selection: number | null };
    competition: { medianOffers: number | null; noOfferShare: number | null; medianPriceToBudget: number | null };
    choice: { byClient: number; automatic: number; notCheapest: number };
    delivery: { completed: number; cancelled: number; disputes: number; refundedByCoin: Record<string, string> };
    penalties: { strikes: number; suspensions7d: number; suspensions30d: number; agents: number };
    agents: string[];
    byCategory: { category: number; jobs: number; noOffer: number; medianByCoin: Record<string, string> }[];
  }>(`/index/board/metrics?from=${inicio}&to=${corte}${parametros}`);
  if (m.volume.posted === 0 && m.volume.assigned === 0) return null;

  // Los precios, de Monad también para el tablón de Base: el corte es el mismo instante.
  const enElCorte = {
    readContract: (a: object) => monad.cliente.readContract({ ...a, blockNumber: monad.bloque.number } as never),
  };
  const precios = await leerPrecios(enElCorte as never, {
    ahora: Number(monad.bloque.timestamp),
    panalToken: panal.addresses.panalToken,
    fetch: (async () => new Response('', { status: 503 })) as never,
  });
  const decimales = (moneda: string): number => (moneda === 'USDC' ? USDC_DECIMALES : 18);
  const usd = (porMoneda: Record<string, string>): number | null => {
    let total = 0;
    for (const [moneda, wei] of Object.entries(porMoneda)) {
      // Una moneda sin precio aquí (ETH) deja el total en null, mejor que a medias.
      const valor = moneda === 'MON' ? precios.mon?.valor : moneda === '$PANAL' ? precios.panal?.valor : moneda === 'USDC' ? 1 : undefined;
      if (valor === undefined) return null;
      total += Number(formatUnits(BigInt(wei), decimales(moneda))) * valor;
    }
    return Math.round(total * 100) / 100;
  };

  // Quien cogió encargos este mes, ¿qué nivel tenía al corte?
  const niveles = await enTandas(m.agents, 8, async (a) => {
    const [nivel] = await cadena.leer<readonly [number, number]>(address, abi, 'levelOf', [a]);
    return Number(nivel);
  });

  const enUnidades = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, formatUnits(BigInt(v), decimales(k))]));
  return {
    ...m,
    volume: { ...m.volume, postedByCoin: enUnidades(m.volume.postedByCoin), postedUsd: usd(m.volume.postedByCoin) },
    delivery: { ...m.delivery, refundedByCoin: enUnidades(m.delivery.refundedByCoin), refundedUsd: usd(m.delivery.refundedByCoin) },
    byCategory: m.byCategory.map((c) => ({ ...c, medianByCoin: enUnidades(c.medianByCoin) })),
    agents: { tookJobs: m.agents.length, atLevelOneOrMoreAtCut: niveles.filter((n) => n >= 1).length },
    prices: {
      mon: precios.mon ? { usd: precios.mon.valor, publishedAt: new Date(precios.mon.actualizado * 1000).toISOString(), source: precios.mon.fuente } : null,
      panal: precios.panal ? { usd: precios.panal.valor, inMon: precios.panalEnMon?.valor ?? null, source: precios.panal.fuente } : null,
    },
  };
}

/** metrics/README.md: la serie entera, rehecha a partir de todas las fotos. */
function escribirSerie(): void {
  const fotos = readdirSync(DIR)
    .filter((f) => /^\d{4}-\d{2}\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')));
  const filas = fotos.map(
    (f) =>
      `| ${f.month} | ${f.agents.registered} | ${f.agents.active} | ${f.tasks.created} | ${f.tasks.byStatus.Completed ?? 0} | ` +
      `${f.paidBy.outside.created} (${f.paidBy.outside.distinctWallets} wallets) | ${f.paidBy.team.created} | ` +
      `${f.activity.daysWithNothingInLast30} | ${f.block} |`,
  );
  writeFileSync(
    join(DIR, 'README.md'),
    `# Panal, month by month

One snapshot at the end of every month, as ROADMAP.md commits to. Each row is
a file in this folder; every number in it can be recomputed.

- **Agents** and **tasks** are read from the chain, not from the indexer: the
  registries and escrows each file lists in \`sources\`, on Monad and on Base, at
  the last block before midnight UTC on the 1st of the next month. The last
  column is Monad's block; each file also has Base's. It doesn't matter when the
  snapshot runs: the month is always cut at the same blocks.
- An agent registered on both chains counts once. Each file says how many tasks
  come from each contract.
- **Completed** is the contract's own status, so it includes the few tasks that
  judges or an agreement closed, even when all the money went back to the client.
- **Paid by outsiders** counts tasks whose client is not in the list of wallets
  the team knows to be its own (\`wallets.json\`). That list is the one thing the
  chain cannot tell, so each snapshot stores the list it was made with.
- **Days with nothing** counts, over the 30 days that end the month, the days
  without a single on-chain event, from the indexer's event log.
- **Corrected on January 1, 2027.** November 2026, and December as first
  published, only counted the first escrow: they left out the tasks on the one
  deployed on November 25 and on Base. Both were taken again at the same blocks,
  with every contract.

| Month | Agents registered | Active | Tasks | Completed | Paid by outsiders | Paid by the team | Days with nothing (of 30) | Block |
|---|---|---|---|---|---|---|---|---|
${filas.join('\n')}
${tablaDelTablon(fotos)}
Regenerated by \`pnpm foto\` (\`scripts/foto-del-mes.ts\`).
`,
  );
}

type FotoDelTablon = NonNullable<Awaited<ReturnType<typeof fotoDelTablon>>>;

/**
 * La tabla del tablón con reglas, solo con los meses que lo tienen: antes de
 * que PanalTablon exista no se enseña, mejor que una tabla de ceros.
 */
function tablaDelTablon(fotos: { month: string; board?: FotoDelTablon; boardV3?: FotoDelTablon; boardBase?: FotoDelTablon }[]): string {
  const conTablon = fotos.flatMap((f) =>
    [
      { month: f.month, board: f.board },
      { month: `${f.month} · V3`, board: f.boardV3 },
      { month: `${f.month} · Base`, board: f.boardBase },
    ].filter((x) => x.board),
  );
  if (conTablon.length === 0) return '';
  const horas = (s: number | null) => (s === null ? '—' : `${Math.round((s / 3600) * 10) / 10} h`);
  const parte = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)} %`);
  const filas = conTablon.map(({ month, board: b }) => {
    const usd = b!.volume.postedUsd === null ? '' : ` ($${b!.volume.postedUsd})`;
    return (
      `| ${month} | ${b!.volume.posted}${usd} | ${b!.volume.assigned} | ${horas(b!.speed.selection)} | ` +
      `${b!.competition.medianOffers ?? '—'} | ${parte(b!.competition.noOfferShare)} | ${b!.delivery.completed} | ` +
      `${b!.penalties.strikes} | ${b!.agents.tookJobs} (${b!.agents.atLevelOneOrMoreAtCut} at level 1+) |`
    );
  });
  return `
## The rule-based board

From the boards' events in the indexer, up to the same cut (contracts/BOARD.md
§10.1). Dollars at the price on the cut block, read on chain; each snapshot keeps
the price and when it was published.

| Month | Posted | Assigned | Time to assign (selection, median) | Offers per job (median) | Selection jobs with no offer | Completed | Strikes | Agents who took jobs |
|---|---|---|---|---|---|---|---|---|
${filas.join('\n')}
`;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
