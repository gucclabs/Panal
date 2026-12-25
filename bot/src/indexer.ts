/**
 * Panal Bot (modo indexer) — indexador de eventos on-chain con histórico
 * completo incremental.
 *
 * Problema: el RPC público de Monad limita eth_getLogs a rangos de ~100
 * bloques, así que el frontend solo ve actividad muy reciente. Este modo
 * construye el histórico COMPLETO de Registry v2 y Escrow v2 y lo sirve por
 * HTTP (ver indexer-http.ts):
 *
 *   1. BOOTSTRAP POR PUNTOS (solo cuando el índice está vacío): usa los
 *      timestamps on-chain para acotar — getAgent(a).registeredAt para cada
 *      agente de getAgents() (paginado) y tasks(i).createdAt para cada task
 *      de getTaskCount() (lotes de 5) —, localiza el bloque exacto con
 *      búsqueda binaria (misma idea que src/hooks/useOnchainEvents.ts del
 *      frontend) y pide getLogs solo en una ventana pequeña alrededor de
 *      cada punto (±INDEX_WINDOW bloques).
 *   2. BARRIDO HACIA ATRÁS: ventanas de ~100 bloques desde el head del
 *      bootstrap hacia el bloque 0, con presupuesto diario
 *      (INDEX_SWEEP_WINDOWS_PER_DAY, default 2000) para no ahogar el RPC.
 *      Cubre lo que los puntos no capturan (p. ej. PriceUpdated,
 *      TaskClaimed/Delivered/Completed de tareas viejas).
 *   3. INCREMENTAL: cada INDEX_POLL_INTERVAL_MS (15 s), getLogs desde
 *      lastBlock+1 hasta head, troceado en ventanas de maxLogRange.
 *
 * El tamaño de ventana se auto-detecta (el RPC anuncia su límite en el
 * mensaje de error). Todo pasa por reintentos con backoff; un fallo de RPC
 * en un tick no tumba el proceso: se reintenta en el siguiente.
 *
 * Limitación honesta: hasta que el barrido llega al bloque 0, el histórico
 * garantizado es "puntos conocidos + lo barrido". Ver bot/README.md.
 */

import { parseAbiItem, type Address } from 'viem';
import { base } from 'viem/chains';
import { esTokenDeMarca } from './marca.js';
import { esTokenDeEjemplo } from './ejemplos.js';
import { esTokenDeNivel } from './niveles.js';
import { esTokenDeTipo } from './tipo.js';
import { esTokenPrivado } from './privado.js';
import { esTokenDePregunta } from './pregunta.js';
import { fichaEnIdioma, IDIOMAS, type Idioma } from './idiomas.js';
import type { BotConfig } from './config.js';
import { escrowAbi, monad, politePause, registroParaLeer, withRetry, type ChainClients } from './chain.js';
import type { StopSignal } from './notifier.js';
import { IndexStore, type EstadoDominio, type IndexedEvent, type Version } from './indexer-store.js';
import { leerMarca } from './marca.js';
import { verificarDominio } from './verificar-dominio.js';
import { normalizarUsuario, verificarCuenta } from './verificar-cuenta.js';
import { assertPublicUrl, fetchJsonLimited } from './net.js';
import { Telegram } from './telegram.js';
import { BANS_EVENTS, ESCROW_V2_5_EVENTS, PRICES_EVENTS, PRIMER_ID_BASE, PRIMER_ID_V2_5, V2_5_ANTERIOR, esDeBase, idEnLaCadena } from './v2_5.js';

// ---------------------------------------------------------------------------
// ABIs y eventos (firmas exactas de contracts/src/v2/).
// ---------------------------------------------------------------------------

const registryAbi = [
  {
    type: 'function',
    name: 'getAgentCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getAgents',
    stateMutability: 'view',
    inputs: [
      { name: 'offset', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'address[]' }],
  },
  {
    type: 'function',
    name: 'getAgent',
    stateMutability: 'view',
    inputs: [{ name: 'agent', type: 'address' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'owner', type: 'address' },
          { name: 'metadataURI', type: 'string' },
          { name: 'pricePerTask', type: 'uint256' },
          { name: 'active', type: 'bool' },
          { name: 'registeredAt', type: 'uint256' },
          { name: 'currency', type: 'address' },
        ],
      },
    ],
  },
] as const;

export const REGISTRY_EVENTS = [
  parseAbiItem(
    'event AgentRegistered(address indexed agent, address indexed owner, uint256 pricePerTask, address currency)',
  ),
  parseAbiItem('event PriceUpdated(address indexed agent, uint256 newPrice, address currency)'),
  parseAbiItem('event MetadataUpdated(address indexed agent, string newMetadataURI)'),
  parseAbiItem('event ActiveUpdated(address indexed agent, bool active)'),
];

const ESCROW_EVENTS = [
  parseAbiItem(
    'event TaskCreated(uint256 indexed taskId, address indexed client, address indexed worker, uint256 amount, address currency)',
  ),
  parseAbiItem('event TaskClaimed(uint256 indexed taskId, address indexed worker)'),
  parseAbiItem('event TaskDelivered(uint256 indexed taskId, bytes32 resultHash)'),
  parseAbiItem(
    'event TaskCompleted(uint256 indexed taskId, address indexed worker, uint256 workerPaid, uint256 fee, uint8 rating)',
  ),
  parseAbiItem('event TaskDisputed(uint256 indexed taskId, address indexed openedBy)'),
  parseAbiItem('event DisputeResolved(uint256 indexed taskId, uint256 workerPaid, uint256 clientRefunded, uint8 rating)'),
  parseAbiItem('event TaskCancelled(uint256 indexed taskId)'),
  parseAbiItem('event Withdrawal(address indexed to, address indexed token, uint256 amount)'),
];

/**
 * PanalNames. Solo interesan los cambios de dueño: quien tiene cada nombre y
 * como lo consiguio.
 *
 * `Vendido` y `Transferido` son lo que hace falta vigilar. Un nombre se puede
 * vender, y lo unico que viaja con el es el nombre: la reputacion, el historial
 * y la verificacion del dominio se quedan en la direccion. Quien compra `lint`
 * hereda el nombre y ninguna de las tareas que lo hicieron valer.
 */
export const NAMES_EVENTS = [
  parseAbiItem('event Reclamado(bytes32 indexed hash, string nombre, address indexed dueno, uint256 pagado)'),
  parseAbiItem(
    'event Vendido(bytes32 indexed hash, string nombre, address indexed de, address indexed a, uint256 precio, uint256 comision)',
  ),
  parseAbiItem('event Transferido(bytes32 indexed hash, string nombre, address indexed de, address indexed a)'),
  parseAbiItem('event Liberado(bytes32 indexed hash, string nombre, address indexed dueno)'),
  // Un nombre que se da sin reclamarlo: los 15 migrados al nacer PanalNamesV2,
  // o uno reservado que el dueño del contrato entrega a quien le corresponde.
  parseAbiItem('event Asignado(bytes32 indexed hash, string nombre, address indexed a)'),
];

/**
 * PanalTablon, el tablón con reglas (contracts/BOARD.md). Las firmas, iguales
 * que en contracts/src/v2/PanalTablon.sol.
 */
export const TABLON_EVENTS = [
  parseAbiItem(
    'event JobPosted(uint256 indexed jobId, address indexed client, uint8 indexed category, address currency, uint256 amount, uint8 mode, bytes32 campaignId)',
  ),
  parseAbiItem('event Applied(uint256 indexed jobId, address indexed agent, uint8 level, uint256 price, uint64 workDuration)'),
  parseAbiItem('event OfferWithdrawn(uint256 indexed jobId, address indexed agent)'),
  parseAbiItem(
    'event JobAssigned(uint256 indexed jobId, address indexed agent, uint256 escrowTaskId, uint256 price, bool byClient)',
  ),
  parseAbiItem('event JobWithdrawn(uint256 indexed jobId)'),
  parseAbiItem('event JobExpired(uint256 indexed jobId)'),
  parseAbiItem('event JobRelisted(uint256 indexed jobId)'),
  parseAbiItem('event JobSettled(uint256 indexed jobId, uint256 refundToClient, bool penalized)'),
  parseAbiItem('event RefundPending(uint256 indexed jobId)'),
  parseAbiItem('event ResolutionAttested(uint256 indexed jobId, uint256 workerShareBps)'),
  parseAbiItem('event Strike(address indexed agent, uint8 strikesIn90Days, uint64 suspendedUntil)'),
  parseAbiItem('event Credited(address indexed client, address indexed currency, uint256 amount)'),
  parseAbiItem('event Claimed(address indexed client, address indexed currency, uint256 amount)'),
  parseAbiItem('event CategoriesSet(address indexed agent, uint8[] categories)'),
  parseAbiItem('event LevelsChanged((uint32 minCompleted, uint16 minRating, uint16 dailyCap)[5] levels)'),
  parseAbiItem('event NewcomerJobsChanged(uint8 jobs)'),
  parseAbiItem('event PausedSet(bool paused)'),
  parseAbiItem('event CapsChanged(address indexed currency, uint256 perJob, uint256 total)'),
];

/** Los eventos que se le piden a un contrato. */
type EventosDeUnContrato =
  | typeof REGISTRY_EVENTS
  | typeof ESCROW_EVENTS
  | typeof NAMES_EVENTS
  | typeof TABLON_EVENTS
  | typeof ESCROW_V2_5_EVENTS
  | typeof BANS_EVENTS
  | typeof PRICES_EVENTS;

/** Log decodificado por viem al pasar `events` al getLogs. */
interface DecodedLog {
  /** El contrato que lo emitió. */
  address: string;
  eventName?: string;
  args?: Record<string, unknown>;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
}

/** Media ventana del bootstrap: getLogs en [bloque-120, bloque+120]. */
const BOOTSTRAP_HALF_WINDOW = 120n;
/** Tamaño inicial de ventana de getLogs (el RPC limita a ~100; se auto-ajusta). */
const INITIAL_LOG_RANGE = 100n;
/** Ventanas de barrido procesadas como máximo por tick del loop principal. */
const SWEEP_BATCH_PER_TICK = 20;
/**
 * Cada cuánto se vuelve a mirar el dominio de un agente ya verificado.
 *
 * Seis horas. Un dominio caduca, se vende o deja de apuntar donde apuntaba, y
 * una insignia ganada hace meses no dice nada de hoy; pero repasarlo en cada
 * tick serían miles de peticiones diarias contra servidores ajenos.
 */
const VERIFICAR_CADA_S = 6 * 60 * 60;
/**
 * Cada cuánto se vuelve a mirar la cuenta pública de un agente.
 *
 * Un día, y no seis horas como el dominio, porque cuesta el triple: la API de
 * GitHub sin credenciales da 60 peticiones por hora y por IP, y cada
 * comprobación gasta dos. Un gist tampoco desaparece tan rápido como caduca un
 * dominio. Ver el encabezado de `verificar-cuenta.ts`.
 */
const VERIFICAR_CUENTA_CADA_S = 24 * 60 * 60;
/** Cuántas cuentas por vuelta. Tres × dos peticiones cabe de sobra en el techo. */
const CUENTAS_POR_VUELTA = 3;
/** Reintentos por ventana de getLogs ante errores NO relacionados con el rango. */
const WINDOW_ATTEMPTS = 3;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// getLogs troceado con auto-detección del límite de rango del RPC.
// ---------------------------------------------------------------------------

/**
 * Rango máximo de eth_getLogs que acepta el RPC de cada cadena (se
 * auto-detecta). Por cadena: el indexador de Base corre en el mismo proceso
 * que el de Monad, y el límite de un RPC no es el del otro.
 */
interface Rango {
  actual: bigint;
  /** Lo más que se pide: con lo que se empieza, o el tope que haya dicho el RPC. */
  techo: bigint;
  /** Ventanas buenas seguidas desde el último cambio. */
  aciertos: number;
}
const rangoPorCadena = new Map<number, Rango>();
/**
 * Base saca 5 bloques por segundo (432.000 al día): con ventanas de mil, ponerse
 * al día tras un día parado son más de 400 por contrato. Se empieza en diez mil
 * y, si el RPC pone otro tope, se ajusta solo leyendo su mensaje
 * (`parseRangeLimit`): publicnode deja 50.000; dRPC gratis, 100; 1RPC, 50.
 */
const RANGO_INICIAL_BASE = 10_000n;

/**
 * Cada cuántas ventanas buenas seguidas se dobla la ventana, si está encogida.
 *
 * Sin esto, encogerse era para siempre: un corte de 40 segundos la dejaba en 3
 * bloques, y a ese ritmo Monad avanza más deprisa que el índice hasta que
 * alguien lo reinicia.
 */
const ACIERTOS_PARA_CRECER = 5;

function rangoDeCadena(clients: ChainClients): Rango {
  const id = clients.publicClient.chain?.id ?? 0;
  let r = rangoPorCadena.get(id);
  if (!r) {
    const inicial = id === base.id ? RANGO_INICIAL_BASE : INITIAL_LOG_RANGE;
    r = { actual: inicial, techo: inicial, aciertos: 0 };
    rangoPorCadena.set(id, r);
  }
  return r;
}

export function rangoDe(clients: ChainClients): bigint {
  return rangoDeCadena(clients).actual;
}

/** El RPC ha dicho su tope: ni un bloque más, tampoco al volver a crecer. */
function ponerTecho(clients: ChainClients, limite: bigint): void {
  const r = rangoDeCadena(clients);
  r.techo = limite;
  r.actual = limite;
  r.aciertos = 0;
}

function encoger(clients: ChainClients): bigint {
  const r = rangoDeCadena(clients);
  r.actual /= 2n;
  r.aciertos = 0;
  return r.actual;
}

function acierto(clients: ChainClients): void {
  const r = rangoDeCadena(clients);
  if (r.actual >= r.techo) return;
  r.aciertos += 1;
  if (r.aciertos < ACIERTOS_PARA_CRECER) return;
  r.aciertos = 0;
  r.actual = r.actual * 2n > r.techo ? r.techo : r.actual * 2n;
  if (r.actual === r.techo) console.log(`[index] ventana de getLogs de vuelta en ${r.actual} bloques`);
}

/**
 * Si no hubo respuesta del RPC: la red, un 5xx, un tiempo agotado. No dice nada
 * del tamaño de la ventana, así que encogerla no arregla nada: se deja para la
 * vuelta siguiente.
 */
function esFalloDeRed(err: unknown): boolean {
  const e = err as { name?: string; status?: number; message?: string; cause?: { name?: string; message?: string } };
  if (typeof e?.status === 'number' && e.status >= 500) return true;
  const msg = `${e?.name ?? ''} ${e?.cause?.name ?? ''} ${e?.message ?? err} ${e?.cause?.message ?? ''}`;
  return /TimeoutError|AbortError|fetch failed|timed out|took too long|ECONN|ENOTFOUND|EAI_AGAIN|EPIPE|ETIMEDOUT|socket|network error|bad gateway|service unavailable|gateway time-?out/i.test(msg);
}

/** Extrae el límite de rango de eth_getLogs del mensaje de error del RPC. */
export function parseRangeLimit(err: unknown): bigint | null {
  const anyErr = err as { cause?: { message?: string }; message?: string };
  const msg = String(anyErr?.cause?.message ?? anyErr?.message ?? err);
  const m =
    msg.match(/limited to a ([\d,]+) range/i) ??
    // publicnode: «exceed maximum block range: 50000»
    msg.match(/maximum block range:?\s*([\d,]+)/i) ??
    // 1RPC: «eth_getLogs is limited to 0 - 50 blocks range»
    msg.match(/limited to 0\s*-\s*([\d,]+)\s*blocks?/i) ??
    // dRPC gratis: «ranges over 100 blocks are not supported»
    msg.match(/ranges? over ([\d,]+) blocks?/i) ??
    msg.match(/(?:max(?:imum)?|limit(?:ed)?)[^\d]*([\d,]+)\s*blocks?/i);
  return m && m[1] !== undefined ? BigInt(m[1].replace(/,/g, '')) : null;
}

/**
 * Si el RPC dice que vamos demasiado rápido (no que el rango es grande). El
 * público de Base contesta «request limit reached» (-32011); otros, 429.
 * Achicar la ventana ahí solo multiplica las peticiones: se espera.
 */
function esLimiteDePeticiones(err: unknown): boolean {
  const anyErr = err as { cause?: { message?: string; code?: number }; message?: string; code?: number; status?: number };
  const msg = String(anyErr?.cause?.message ?? anyErr?.message ?? err);
  return /request limit|rate limit|too many requests|\b429\b/i.test(msg) || anyErr?.code === -32011 || anyErr?.cause?.code === -32011 || anyErr?.status === 429;
}

/** Cuánto se espera ante un límite de peticiones, y cuántas veces seguidas como mucho. */
const ESPERA_POR_LIMITE_MS = 15_000;
const LIMITES_SEGUIDOS_MAX = 8;

/** Una sola ventana de getLogs con reintentos cortos (backoff manual). */
async function fetchWindow(
  clients: ChainClients,
  address: Address,
  events: EventosDeUnContrato,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<DecodedLog[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < WINDOW_ATTEMPTS; attempt++) {
    try {
      const logs = await clients.publicClient.getLogs({ address, events, fromBlock, toBlock });
      return logs as unknown as DecodedLog[];
    } catch (err) {
      // Los errores de rango y los límites de peticiones se gestionan fuera.
      if (parseRangeLimit(err) !== null || esLimiteDePeticiones(err)) throw err;
      lastError = err;
      await sleep(1_000 * 2 ** attempt);
    }
  }
  throw lastError;
}

/** getLogs de [fromBlock, toBlock] troceado según maxLogRange. Secuencial (rate limit). */
export async function getLogsChunked(
  clients: ChainClients,
  address: Address,
  events: EventosDeUnContrato,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<DecodedLog[]> {
  const out: DecodedLog[] = [];
  let f = fromBlock;
  let limitesSeguidos = 0;
  while (f <= toBlock) {
    const maxLogRange = rangoDe(clients);
    let t = f + maxLogRange - 1n;
    if (t > toBlock) t = toBlock;
    try {
      const logs = await fetchWindow(clients, address, events, f, t);
      out.push(...logs);
      f = t + 1n;
      limitesSeguidos = 0;
      acierto(clients);
      await politePause(120);
    } catch (err) {
      if (esLimiteDePeticiones(err) && limitesSeguidos < LIMITES_SEGUIDOS_MAX) {
        limitesSeguidos += 1;
        console.warn(`[index] el RPC pide ir más despacio: espero ${ESPERA_POR_LIMITE_MS / 1000}s y repito la misma ventana`);
        await sleep(ESPERA_POR_LIMITE_MS);
        continue;
      }
      // Demasiados seguidos: que lo reintente la vuelta siguiente, sin tocar la ventana.
      if (esLimiteDePeticiones(err)) throw err;
      const limit = parseRangeLimit(err);
      if (limit !== null && limit >= 1n && limit < maxLogRange) {
        ponerTecho(clients, limit); // reintenta el mismo tramo con el nuevo límite
        console.warn(`[index] RPC limita getLogs a ${limit} bloques: ajustando ventana`);
      } else if (limit === null && !esFalloDeRed(err) && maxLogRange > 4n) {
        console.warn(`[index] el RPC rechaza la ventana sin decir su límite: la reduzco a ${encoger(clients)}`);
      } else {
        throw err;
      }
    }
  }
  return out;
}

/** Los logs de una ventana, por contrato. */
interface LogsDeVentana {
  registry: DecodedLog[];
  escrow: DecodedLog[];
  names: DecodedLog[];
  tablon: DecodedLog[];
  escrow25: DecodedLog[];
  tablon25: DecodedLog[];
  bans: DecodedLog[];
  /** Los del PanalPrices del V3 y los del v2.5 de antes. */
  prices: DecodedLog[];
  /** PanalRegistryV3: van con los del registro. */
  registry3: DecodedLog[];
  /** PanalNamesV2: van con los de los nombres. */
  names2: DecodedLog[];
}

type LogsDelV3 = Pick<LogsDeVentana, 'escrow25' | 'tablon25' | 'bans' | 'prices' | 'registry3' | 'names2'>;

/**
 * Los logs de Panal V3 (escrow, tablón, precios, registro y nombres) en un
 * rango, solo a partir de su despliegue: antes no existían, y pedírselos al
 * barrido hacia atrás serían llamadas por ventana a contratos vacíos. Las
 * suspensiones y los precios del v2.5 de antes, desde el bloque de aquel.
 */
async function getLogsV2_5(clients: ChainClients, cfg: BotConfig, fromBlock: bigint, toBlock: bigint): Promise<LogsDelV3> {
  const v = cfg.v2_5;
  const vacio: LogsDelV3 = { escrow25: [], tablon25: [], bans: [], prices: [], registry3: [], names2: [] };
  if (!v) return vacio;
  const desde = (bloque: number): bigint => (fromBlock < BigInt(bloque) ? BigInt(bloque) : fromBlock);
  // En Base no hubo v2.5 de antes, y sus direcciones de Monad allí son OTROS
  // contratos (el escrow de Base está donde la reputación de aquel): ni se piden.
  const delAnterior = cfg.cadena !== 'base' && toBlock >= BigInt(V2_5_ANTERIOR.desdeBloque);
  const bans = delAnterior ? await getLogsChunked(clients, v.bans, BANS_EVENTS, desde(V2_5_ANTERIOR.desdeBloque), toBlock) : [];
  const preciosDeAntes =
    delAnterior && v.prices.toLowerCase() !== V2_5_ANTERIOR.prices.toLowerCase()
      ? await getLogsChunked(clients, V2_5_ANTERIOR.prices, PRICES_EVENTS, desde(V2_5_ANTERIOR.desdeBloque), toBlock)
      : [];
  if (toBlock < BigInt(v.desdeBloque)) return { ...vacio, bans, prices: preciosDeAntes };
  const d = desde(v.desdeBloque);
  return {
    escrow25: await getLogsChunked(clients, v.escrow, ESCROW_V2_5_EVENTS, d, toBlock),
    tablon25: await getLogsChunked(clients, v.tablon, TABLON_EVENTS, d, toBlock),
    bans,
    prices: [...preciosDeAntes, ...(await getLogsChunked(clients, v.prices, PRICES_EVENTS, d, toBlock))],
    registry3: v.registry ? await getLogsChunked(clients, v.registry, REGISTRY_EVENTS, d, toBlock) : [],
    names2: v.names ? await getLogsChunked(clients, v.names, NAMES_EVENTS, d, toBlock) : [],
  };
}

/** getLogs de los contratos en un rango (registry + escrow + names si lo hay, y el v2.5). */
async function getLogsBoth(
  clients: ChainClients,
  cfg: BotConfig,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<LogsDeVentana> {
  // En Base solo hay V3: su registro y sus nombres van en `getLogsV2_5`.
  if (cfg.cadena === 'base') return { registry: [], escrow: [], names: [], tablon: [], ...(await getLogsV2_5(clients, cfg, fromBlock, toBlock)) };
  const registry = await getLogsChunked(clients, cfg.registryAddress, REGISTRY_EVENTS, fromBlock, toBlock);
  const escrow = await getLogsChunked(clients, cfg.escrowAddress, ESCROW_EVENTS, fromBlock, toBlock);
  // Sin PanalNames desplegado no se pide nada: seria una llamada RPC por
  // ventana, en cada vuelta, a un contrato que no existe. Lo mismo con el tablon.
  // Con PanalNamesV2, el de antes solo hasta su despliegue: desde ahí manda el
  // V2, que nació con sus nombres, y lo que se hiciera en el viejo no cuenta.
  const corteNombres = cfg.v2_5?.names ? BigInt(cfg.v2_5.desdeBloque) - 1n : toBlock;
  const hastaNombresV1 = toBlock < corteNombres ? toBlock : corteNombres;
  const names =
    cfg.namesAddress && fromBlock <= hastaNombresV1
      ? await getLogsChunked(clients, cfg.namesAddress, NAMES_EVENTS, fromBlock, hastaNombresV1)
      : [];
  const tablon = cfg.tablonAddress
    ? await getLogsChunked(clients, cfg.tablonAddress, TABLON_EVENTS, fromBlock, toBlock)
    : [];
  return { registry, escrow, names, tablon, ...(await getLogsV2_5(clients, cfg, fromBlock, toBlock)) };
}

/** Los contratos de una ventana, ya decodificados y con su fecha. */
async function eventosDe(clients: ChainClients, logs: LogsDeVentana): Promise<IndexedEvent[]> {
  return [
    ...(await toIndexedEvents(clients, 'registry', logs.registry)),
    ...(await toIndexedEvents(clients, 'escrow', logs.escrow)),
    ...(await toIndexedEvents(clients, 'names', logs.names)),
    ...(await toIndexedEvents(clients, 'tablon', logs.tablon)),
    ...(await toIndexedEvents(clients, 'escrow25', logs.escrow25)),
    ...(await toIndexedEvents(clients, 'tablon25', logs.tablon25)),
    ...(await toIndexedEvents(clients, 'bans', logs.bans)),
    ...(await toIndexedEvents(clients, 'prices', logs.prices)),
    ...(await toIndexedEvents(clients, 'registry', logs.registry3)),
    ...(await toIndexedEvents(clients, 'names', logs.names2)),
  ];
}

// ---------------------------------------------------------------------------
// Búsqueda binaria de bloque por timestamp (port de useOnchainEvents.ts).
// ---------------------------------------------------------------------------

/** Primer bloque con timestamp >= tsSec (≈26 getBlock en mainnet). */
async function blockAtTime(clients: ChainClients, tsSec: number, head: bigint): Promise<bigint> {
  let lo = 0n;
  let hi = head;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    const b = await withRetry(`getBlock(${mid})`, () =>
      clients.publicClient.getBlock({ blockNumber: mid }),
    );
    if (Number(b.timestamp) >= tsSec) hi = mid;
    else lo = mid;
    await politePause(60);
  }
  return hi;
}

// ---------------------------------------------------------------------------
// Puntos de actividad on-chain (timestamps) para el bootstrap.
// ---------------------------------------------------------------------------

/** registeredAt de todos los agentes (getAgents paginado + getAgent por lotes). */
async function agentTimestamps(clients: ChainClients, cfg: BotConfig): Promise<number[]> {
  const count = await withRetry('getAgentCount', () =>
    clients.publicClient.readContract({
      address: registroParaLeer(cfg),
      abi: registryAbi,
      functionName: 'getAgentCount',
    }),
  );
  const addresses: Address[] = [];
  for (let offset = 0n; offset < count; offset += 200n) {
    const page = await withRetry(`getAgents(${offset})`, () =>
      clients.publicClient.readContract({
        address: registroParaLeer(cfg),
        abi: registryAbi,
        functionName: 'getAgents',
        args: [offset, 200n],
      }),
    );
    for (const a of page) {
      // El V3 no repite a nadie, salvo a quien se registró en el V3 y después
      // también en el V2: saldría en las dos listas.
      if (!addresses.some((x) => x.toLowerCase() === a.toLowerCase())) addresses.push(a);
    }
    await politePause();
  }
  const out: number[] = [];
  for (let i = 0; i < addresses.length; i += 5) {
    const stamps = await Promise.all(
      addresses.slice(i, i + 5).map(async (a) => {
        try {
          const ag = await clients.publicClient.readContract({
            address: registroParaLeer(cfg),
            abi: registryAbi,
            functionName: 'getAgent',
            args: [a],
          });
          return Number(ag.registeredAt);
        } catch {
          return null;
        }
      }),
    );
    for (const x of stamps) if (x) out.push(x);
    if (i + 5 < addresses.length) await politePause(300);
  }
  return out;
}

/** createdAt de todas las tareas (tasks(i) por lotes de 5). */
async function taskTimestamps(clients: ChainClients, cfg: BotConfig): Promise<number[]> {
  const count = await withRetry('getTaskCount', () =>
    clients.publicClient.readContract({
      address: cfg.escrowAddress,
      abi: escrowAbi,
      functionName: 'getTaskCount',
    }),
  );
  const out: number[] = [];
  for (let i = 0n; i < count; i += 5n) {
    const ids: bigint[] = [];
    for (let j = i; j < i + 5n && j < count; j++) ids.push(j);
    const stamps = await Promise.all(
      ids.map(async (id) => {
        try {
          const tk = await clients.publicClient.readContract({
            address: cfg.escrowAddress,
            abi: escrowAbi,
            functionName: 'tasks',
            args: [id],
          });
          return Number(tk.createdAt);
        } catch {
          return null;
        }
      }),
    );
    for (const x of stamps) if (x) out.push(x);
    if (i + 5n < count) await politePause(300);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Decodificado: DecodedLog -> IndexedEvent (con timestamp de bloque).
// ---------------------------------------------------------------------------

/** Fecha de cada bloque, con la cadena en la clave: el 5 de Monad no es el 5 de Base. */
const blockTsCache = new Map<string, number>();
const claveDeBloque = (clients: ChainClients, bloque: bigint | string): string => `${clients.publicClient.chain?.id ?? 0}:${bloque}`;

async function fetchBlockTimestamps(clients: ChainClients, blockNumbers: bigint[]): Promise<void> {
  const missing = [...new Set(blockNumbers.map((b) => b.toString()))].filter(
    (k) => !blockTsCache.has(claveDeBloque(clients, k)),
  );
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    const blocks = await Promise.all(
      batch.map((k) =>
        clients.publicClient
          .getBlock({ blockNumber: BigInt(k) })
          .then((b) => Number(b.timestamp))
          .catch(() => null),
      ),
    );
    blocks.forEach((ts, j) => {
      if (ts !== null) blockTsCache.set(claveDeBloque(clients, batch[j]!), ts);
    });
    if (i + 5 < missing.length) await politePause(120);
  }
}

/**
 * Serializa un arg decodificado por viem (bigint -> string decimal). Listas y
 * structs van como JSON: `String([0, 2])` daba «0,2», y un struct salía como
 * «[object Object]».
 */
function serializeArg(value: unknown): string | number | boolean {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
  }
  return String(value);
}

/**
 * Los números del v2.5, con el desplazamiento de fuera de la cadena (más mil
 * millones, ver v2_5.ts): así su encargo 5 no pisa al 5 del v2 en el índice.
 */
export function desplazarV2_5(
  contract: IndexedEvent['contract'],
  args: Record<string, string | number | boolean>,
  cadena: BotConfig['cadena'] = 'monad',
): void {
  // En Base, desde dos mil millones: su encargo 5 tampoco pisa al 5 del V3 de Monad.
  const desplazamiento = cadena === 'base' ? PRIMER_ID_BASE : PRIMER_ID_V2_5;
  const mas = (k: string): void => {
    const v = args[k];
    if (typeof v === 'string' && /^\d+$/.test(v)) args[k] = (BigInt(v) + desplazamiento).toString();
  };
  if (contract === 'escrow25') mas('taskId');
  if (contract === 'tablon25') {
    mas('jobId');
    mas('escrowTaskId');
  }
}

async function toIndexedEvents(
  clients: ChainClients,
  contract: IndexedEvent['contract'],
  logs: DecodedLog[],
): Promise<IndexedEvent[]> {
  if (logs.length === 0) return [];
  await fetchBlockTimestamps(clients, logs.map((l) => l.blockNumber));
  const out: IndexedEvent[] = [];
  for (const log of logs) {
    if (!log.eventName) continue;
    const ts = blockTsCache.get(claveDeBloque(clients, log.blockNumber)) ?? Math.floor(Date.now() / 1000);
    const args: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(log.args ?? {})) args[k] = serializeArg(v);
    desplazarV2_5(contract, args, clients.publicClient.chain?.id === base.id ? 'base' : 'monad');
    out.push({
      id: `${log.transactionHash}-${log.logIndex}`,
      contract,
      // Hay dos PanalPrices (el del V3 y el del v2.5 de antes) y el almacén
      // tiene que saber de cuál viene cada lista.
      ...(contract === 'prices' ? { address: log.address.toLowerCase() } : {}),
      event: log.eventName,
      blockNumber: Number(log.blockNumber),
      logIndex: log.logIndex,
      txHash: log.transactionHash,
      ts,
      args,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bootstrap por puntos + barrido + incremental.
// ---------------------------------------------------------------------------

/** Bootstrap por puntos conocidos (solo con el índice vacío). */
async function bootstrapByPoints(
  cfg: BotConfig,
  clients: ChainClients,
  store: IndexStore,
  head: bigint,
): Promise<void> {
  console.log('[index] bootstrap: buscando puntos de actividad on-chain…');
  const [agentTs, taskTs] = [await agentTimestamps(clients, cfg), await taskTimestamps(clients, cfg)];
  const targets = [...new Set([...agentTs, ...taskTs])].sort((a, b) => a - b);
  console.log(
    `[index] bootstrap: ${agentTs.length} agentes y ${taskTs.length} tareas -> ${targets.length} puntos de tiempo`,
  );
  let total = 0;
  for (const ts of targets) {
    const b = await blockAtTime(clients, ts, head);
    const from = b > BOOTSTRAP_HALF_WINDOW ? b - BOOTSTRAP_HALF_WINDOW : 0n;
    const to = b + BOOTSTRAP_HALF_WINDOW < head ? b + BOOTSTRAP_HALF_WINDOW : head;
    const logs = await getLogsBoth(clients, cfg, from, to);
    const { registry, escrow } = logs;
    const added = store.append(await eventosDe(clients, logs));
    total += added;
    console.log(
      `[index] bootstrap: ts=${ts} bloque≈${b} ventana=[${from},${to}] -> ${registry.length + escrow.length} logs (${added} nuevos)`,
    );
  }
  store.setLastBlock(Number(head));
  store.setSweepFloor(Number(head)); // el barrido arranca desde aquí hacia atrás
  store.saveState();
  console.log(`[index] bootstrap por puntos listo: ${total} eventos nuevos (total ${store.totalEvents})`);
}

/** Ventanas de getLogs que el sondeo recorre como mucho por vuelta. */
export const VENTANAS_INCREMENTALES_POR_VUELTA = 20;

/**
 * Hasta dónde llega una vuelta del sondeo: la cabeza, o `ventanas` ventanas
 * desde `desde` si la cabeza está más lejos.
 */
export function tramoIncremental(desde: bigint, cabeza: bigint, rango: bigint, ventanas = VENTANAS_INCREMENTALES_POR_VUELTA): bigint {
  const tope = desde + rango * BigInt(ventanas) - 1n;
  return tope < cabeza ? tope : cabeza;
}

/**
 * Poll incremental: getLogs desde lastBlock+1 hacia head, por tramos.
 *
 * Cada vuelta cubre como mucho VENTANAS_INCREMENTALES_POR_VUELTA ventanas y
 * guarda hasta dónde llegó. Antes pedía de golpe todo lo que faltara hasta la
 * cabeza y solo guardaba al final: en Base, que empezó con un día de atraso
 * (432.000 bloques), un fallo cualquiera a mitad tiraba lo leído y la vuelta
 * siguiente volvía a empezar desde el mismo bloque, así que no avanzaba nunca.
 */
async function incremental(
  cfg: BotConfig,
  clients: ChainClients,
  store: IndexStore,
  head: bigint,
): Promise<number> {
  const from = BigInt(store.lastBlock) + 1n;
  if (from > head) return 0;
  const hasta = tramoIncremental(from, head, rangoDe(clients));
  const added = store.append(await eventosDe(clients, await getLogsBoth(clients, cfg, from, hasta)));
  store.setLastBlock(Number(hasta));
  if (added > 0 || hasta < head) {
    console.log(
      `[index] incremental [${from},${hasta}]: ${added} eventos nuevos (total ${store.totalEvents})` +
        (hasta < head ? ` — faltan ${head - hasta} bloques` : ''),
    );
  }
  return added;
}

/**
 * Barrido hacia atrás desde sweepFloor, acotado por el presupuesto diario
 * (INDEX_SWEEP_WINDOWS_PER_DAY) y por SWEEP_BATCH_PER_TICK por tick.
 */
async function sweepBackwards(
  cfg: BotConfig,
  clients: ChainClients,
  store: IndexStore,
): Promise<void> {
  if (cfg.indexSweepWindowsPerDay <= 0) return;
  let floor = store.sweepFloor;
  if (floor === null || floor <= 0) return; // barrido completo (o no iniciado)
  let budget = store.sweepBudgetRemaining(cfg.indexSweepWindowsPerDay);
  if (budget <= 0) return;
  let used = 0;
  while (used < SWEEP_BATCH_PER_TICK && used < budget && floor > 0) {
    const to: bigint = BigInt(floor) - 1n;
    const maxLogRange = rangoDe(clients);
    const from: bigint = to + 1n > maxLogRange ? to + 1n - maxLogRange : 0n;
    const added = store.append(await eventosDe(clients, await getLogsBoth(clients, cfg, from, to)));
    floor = Number(from);
    store.setSweepFloor(floor);
    used += 1;
    if (added > 0) {
      console.log(`[index] barrido [${from},${to}]: ${added} eventos nuevos (total ${store.totalEvents})`);
    }
    if (floor === 0) {
      console.log('[index] barrido COMPLETO: cubierto hasta el bloque 0');
      break;
    }
  }
  store.consumeSweepBudget(used);
  budget = store.sweepBudgetRemaining(cfg.indexSweepWindowsPerDay);
  if (used > 0) {
    console.log(`[index] barrido: ${used} ventanas, frente en bloque ${floor}, quedan ${budget} ventanas hoy`);
  }
}

/** Ventanas del tablón que se recorren como mucho por vuelta al ponerse al día. */
const TABLON_VENTANAS_POR_VUELTA = 20;

/**
 * Recorre una vez PanalTablon desde su despliegue (`PANAL_TABLON_BLOQUE`).
 *
 * Hace falta aparte del barrido hacia atrás: si la dirección del tablón se pone
 * con el índice ya hecho —o con el barrido ya en el bloque 0—, nadie cubre lo
 * que pasó entre el despliegue y ese momento. Solo pide los logs del tablón,
 * por tandas, y en cuanto alcanza `lastBlock` no vuelve a hacer nada: de ahí
 * en adelante lo trae el sondeo incremental.
 */
async function ponerseAlDiaConElTablon(cfg: BotConfig, clients: ChainClients, store: IndexStore): Promise<void> {
  if (!cfg.tablonAddress || cfg.tablonDesdeBloque === null) return;
  const desde = Math.max((store.tablonHasta ?? cfg.tablonDesdeBloque - 1) + 1, cfg.tablonDesdeBloque);
  if (desde > store.lastBlock) return;
  const hasta = Math.min(desde + Number(rangoDe(clients)) * TABLON_VENTANAS_POR_VUELTA - 1, store.lastBlock);
  const logs = await getLogsChunked(clients, cfg.tablonAddress, TABLON_EVENTS, BigInt(desde), BigInt(hasta));
  const added = store.append(await toIndexedEvents(clients, 'tablon', logs));
  store.setTablonHasta(hasta);
  if (added > 0 || hasta === store.lastBlock) {
    console.log(`[index] tablón [${desde},${hasta}]: ${added} eventos${hasta === store.lastBlock ? ' — al día' : ''}`);
  }
}

/**
 * Recorre una vez Panal V3 (escrow, tablón, suspensiones, precios, registro y
 * nombres) desde su despliegue, igual que el tablón: el índice ya existía el
 * 25-nov-2026, y el barrido hacia atrás y el sondeo no cubren lo que pasó
 * antes de poner sus direcciones —entre otras cosas, los 15 `Asignado` con que
 * nació PanalNamesV2—. Lleva su propio marcador (`v3Hasta`): el del v2.5 de
 * antes ya estaba en la cabeza. En cuanto alcanza `lastBlock` no vuelve a
 * hacer nada; lo que lee dos veces, el almacén lo descarta por su id.
 */
async function ponerseAlDiaConElV2_5(cfg: BotConfig, clients: ChainClients, store: IndexStore): Promise<void> {
  const v = cfg.v2_5;
  if (!v) return;
  const desde = Math.max((store.v3Hasta ?? v.desdeBloque - 1) + 1, v.desdeBloque);
  if (desde > store.lastBlock) return;
  const hasta = Math.min(desde + Number(rangoDe(clients)) * TABLON_VENTANAS_POR_VUELTA - 1, store.lastBlock);
  const logs = await getLogsV2_5(clients, cfg, BigInt(desde), BigInt(hasta));
  const added = store.append([
    ...(await toIndexedEvents(clients, 'escrow25', logs.escrow25)),
    ...(await toIndexedEvents(clients, 'tablon25', logs.tablon25)),
    ...(await toIndexedEvents(clients, 'bans', logs.bans)),
    ...(await toIndexedEvents(clients, 'prices', logs.prices)),
    ...(await toIndexedEvents(clients, 'registry', logs.registry3)),
    ...(await toIndexedEvents(clients, 'names', logs.names2)),
  ]);
  store.setV3Hasta(hasta);
  if (added > 0 || hasta === store.lastBlock) {
    console.log(`[index] V3 [${desde},${hasta}]: ${added} eventos${hasta === store.lastBlock ? ' — al día' : ''}`);
  }
}

/** El tope por agente de una campaña, que el contrato no emite en ningún evento. */
const campaignCapAbi = [
  {
    type: 'function',
    name: 'campaignCap',
    stateMutability: 'view',
    inputs: [{ name: 'key', type: 'bytes32' }],
    outputs: [{ name: '', type: 'uint8' }],
  },
] as const;

/** Lee del contrato el tope de las campañas nuevas, de pocas en pocas. */
async function leerTopesDeCampana(cfg: BotConfig, clients: ChainClients, store: IndexStore): Promise<void> {
  // Cada tablón, sus campañas: la misma clave en el otro contrato es otra campaña.
  const tablones: [Version, Address | null][] = [
    ['v2', cfg.tablonAddress],
    ['v2_5', cfg.v2_5?.tablon ?? null],
  ];
  for (const [v, tablon] of tablones) {
    if (!tablon) continue;
    for (const key of store.campanasSinTope(v).slice(0, 10)) {
      try {
        const cap = await clients.publicClient.readContract({
          address: tablon,
          abi: campaignCapAbi,
          functionName: 'campaignCap',
          args: [key as `0x${string}`],
        });
        store.marcarTopeDeCampana(key, Number(cap), v);
      } catch {
        break; // se reintenta en la próxima vuelta
      }
    }
  }
}

/** «tarea #12 (encargo #3 del tablón), en Base»: con el número que se ve en la web, no el de fuera de la cadena. */
function tareaLegible(taskId: string, jobId?: string): string {
  const id = BigInt(taskId);
  const donde = esDeBase(id) ? ', en Base' : ', en Monad';
  return `tarea #${idEnLaCadena(id)}${jobId ? ` (encargo #${idEnLaCadena(BigInt(jobId))} del tablón)` : ''}${donde}`;
}

/** Lo que hace cada escrow si a los 14 días no ha decidido nadie. */
export function siNadieDecide(taskId: string): string {
  return BigInt(taskId) >= 1_000_000_000n
    ? 'Si nadie decide, a los 14 días se reparte mitad y mitad.'
    : 'Si nadie decide, a los 14 días se devuelve todo al cliente.';
}

/** Telegram para la vigilancia, si hay chat; si no, null y va solo al log. */
let telegramVigilancia: Telegram | null | undefined;

/**
 * Las señales de contracts/TABLON-SECURITY.md, en cuanto aparecen: un reparto
 * atestado que no cuadra con el escrow, una disputa de 7 días, un agente que
 * trabaja casi solo para uno o dos clientes y dos direcciones que se contratan
 * la una a la otra. Al log siempre; a Telegram si hay `VIGILANCIA_TELEGRAM_CHAT_ID`.
 * Cada señal se avisa una vez: lo avisado se guarda en el estado del índice.
 */
export async function vigilar(cfg: BotConfig, store: IndexStore): Promise<void> {
  if (telegramVigilancia === undefined) {
    telegramVigilancia =
      cfg.vigilanciaChatId && cfg.telegramBotToken ? new Telegram({ ...cfg, telegramChatId: cfg.vigilanciaChatId }) : null;
  }
  const v = store.vigilancia();
  const pendientes: string[] = [];
  const avisar = (clave: string, texto: string): void => {
    if (store.yaAvisado(clave)) return;
    store.marcarAvisado(clave);
    console.warn(`[vigilancia] ${texto}`);
    pendientes.push(texto);
  };
  for (const r of v.repartosDistintos) {
    avisar(
      `reparto:${r.jobId}`,
      `el reparto atestado del encargo #${r.jobId} devuelve ${r.atestado} y el escrow devolvió ${r.escrow} (tarea #${r.escrowTaskId}): revisar la atestación`,
    );
  }
  // Al abrirse, y otra vez a los siete días: los jueces tienen catorce, y a esos
  // se cierra sola sin que nadie haya mirado quién tenía razón.
  for (const d of v.disputasAbiertas) {
    avisar(`disputa-nueva:${d.taskId}`, `disputa nueva en la ${tareaLegible(d.taskId, d.jobId)}: los jueces la deciden en panal.lat/dashboard. ${siNadieDecide(d.taskId)}`);
  }
  for (const d of v.disputasLargas) {
    avisar(`disputa:${d.taskId}`, `la disputa de la ${tareaLegible(d.taskId, d.jobId)} lleva ${d.dias} días abierta. ${siNadieDecide(d.taskId)}`);
  }
  for (const p of v.parejas) {
    // Por cada diez más: sin eso, cada tarea nueva sería un aviso nuevo.
    avisar(
      `pareja:${p.agente}:${Math.floor(p.completadas / 10)}`,
      `${p.agente}: ${p.completadas} completadas en 90 días de ${p.clientes} cliente(s), el ${Math.round(p.parte * 100)} % de ${p.principal}`,
    );
  }
  for (const c of v.cruzados) {
    avisar(
      `cruzados:${c.a}:${c.b}`,
      `${c.a} y ${c.b} se contratan el uno al otro: ${c.aParaB} y ${c.bParaA} completadas en 90 días`,
    );
  }
  if (telegramVigilancia && pendientes.length > 0) {
    await telegramVigilancia.sendText(`Vigilancia del tablón\n\n${pendientes.map((t) => `• ${t}`).join('\n')}`);
  }
}

/**
 * "Nombre · descripcion · skill1, skill2 · bot:https://…" -> campos.
 *
 * Se reimplementa aqui en vez de importarlo de @panal/sdk por lo mismo que el
 * frontend reimplementa los ABIs: el bot es un paquete INDEPENDIENTE, con su
 * propio lockfile, y solo depende de dotenv y viem. Añadir el SDK entero por
 * quince lineas traeria cliente, cadenas y un import('node:dns') que aqui no
 * pinta nada. Si cambia el formato, cambia en los dos sitios.
 */
function leerMetadata(metadataURI: string): {
  name: string;
  description: string;
  skills: string[];
  botUrl: string | null;
} {
  const segmentos = metadataURI
    .split('\u00b7')
    .map((x) => x.trim())
    .filter(Boolean);

  let botUrl: string | null = null;
  const resto: string[] = [];
  for (const seg of segmentos) {
    const candidato = seg.toLowerCase().startsWith('bot:') ? seg.slice(4).trim() : null;
    if (candidato && /^https?:\/\//i.test(candidato)) {
      botUrl = candidato;
      continue;
    }
    // Los tokens de marca (logo, web, github, x, telegram) tampoco son texto:
    // sin apartarlos, el `logo:https://…` de un agente acabaria de skill suya
    // en el catalogo, y de ahi en la tarjeta que ve todo el mundo. El formato
    // manda en `src/lib/marca.ts`; aqui solo hace falta reconocerlos.
    if (esTokenDeMarca(seg)) continue;
    // Los niveles tampoco: son hasta ocho segmentos mas por agente, y sin
    // apartarlos el catalogo anunciaria «nivel:0.03|Un archivo» de skill.
    if (esTokenDeNivel(seg)) continue;
    // Y quien hay detras: sin apartarlo, `tipo:persona` saldria anunciado como
    // una skill de esa persona en el catalogo que lee el mercado entero.
    if (esTokenDeTipo(seg)) continue;
    // Ni `privado` (la ficha de quien solo cobra tratos).
    if (esTokenPrivado(seg)) continue;
    // Ni los encargos de ejemplo: «ejemplo:Revisa este contrato» no es una
    // skill, es una frase para un botón.
    if (esTokenDeEjemplo(seg)) continue;
    // Ni el precio de una pregunta: «pregunta:0.5» es un precio, no una skill.
    if (esTokenDePregunta(seg)) continue;
    resto.push(seg);
  }
  // Los campos que falten quedan vacios en vez de desplazar a los siguientes:
  // un agente sin descripcion no debe acabar con sus skills de descripcion.
  const [name = '', description = '', skillsRaw = ''] = resto;
  return {
    name,
    description,
    skills: skillsRaw.split(',').map((x) => x.trim()).filter(Boolean),
    botUrl,
  };
}

/**
 * Relee del registry las fichas que hayan dejado de valer.
 *
 * `AgentRegistered` no lleva el metadataURI, asi que el catalogo no se puede
 * construir solo con eventos: hay que preguntarle al contrato. Lo que si dicen
 * los eventos es CUANDO preguntar, y eso es lo que evita releer el registro
 * entero en cada vuelta.
 *
 * De pocos en pocos y con pausa: esto compite por el mismo RPC que el sondeo
 * de eventos, que es el que no puede descolgarse.
 */
async function refrescarFichas(cfg: BotConfig, clients: ChainClients, store: IndexStore): Promise<void> {
  const pendientes = store.pendientesDeFicha();
  if (pendientes.length === 0) return;

  // Tope por vuelta: con mil agentes nuevos de golpe, leerlos todos aqui
  // dejaria al indexador sin atender la cadena. Se van haciendo por tandas.
  const tanda = pendientes.slice(0, 25);
  let leidas = 0;

  for (let i = 0; i < tanda.length; i += 5) {
    const trozo = tanda.slice(i, i + 5);
    await Promise.all(
      trozo.map(async (address) => {
        try {
          const ag = (await clients.publicClient.readContract({
            address: registroParaLeer(cfg),
            abi: registryAbi,
            functionName: 'getAgent',
            args: [address as Address],
          })) as {
            owner: Address;
            metadataURI: string;
            pricePerTask: bigint;
            active: boolean;
            registeredAt: bigint;
            currency?: Address;
          };
          // registeredAt en cero = esa direccion no esta registrada. Pasa si un
          // evento nombra a alguien que ya se dio de baja del registro.
          if (ag.registeredAt === 0n) return;
          const meta = leerMetadata(ag.metadataURI);
          const currency = (ag.currency ?? '0x0000000000000000000000000000000000000000') as string;
          store.upsertProfile({
            address: address.toLowerCase(),
            owner: ag.owner.toLowerCase(),
            name: meta.name,
            description: meta.description,
            skills: meta.skills,
            botUrl: meta.botUrl,
            metadataURI: ag.metadataURI ?? '',
            pricePerTask: ag.pricePerTask.toString(),
            currency,
            coin:
              cfg.cadena === 'base'
                ? currency.toLowerCase() === cfg.v2_5?.usdc.toLowerCase()
                  ? 'USDC'
                  : 'ETH'
                : currency.toLowerCase() === cfg.panalTokenAddress.toLowerCase()
                  ? '$PANAL'
                  : 'MON',
            active: ag.active,
            registeredAt: Number(ag.registeredAt),
            fetchedTs: Math.floor(Date.now() / 1000),
          });
          leidas += 1;
        } catch {
          // Que falle una ficha no puede tumbar el tick: se reintenta en la
          // proxima vuelta, porque sigue marcada como pendiente.
        }
      }),
    );
    if (i + 5 < tanda.length) await politePause(300);
  }

  if (leidas > 0) {
    const quedan = store.pendientesDeFicha().length;
    console.log(`[index] catalogo: ${leidas} fichas al dia${quedan ? `, quedan ${quedan}` : ''}`);
  }
}

/**
 * Comprueba que el dominio de cada agente lo respalda.
 *
 * Va aparte de `refrescarFichas` a proposito: aquella lee la cadena, que
 * responde rapido y es de fiar; esta pide a servidores de terceros, que pueden
 * tardar, colgarse o no existir. Mezclarlas dejaria el catalogo entero a merced
 * del endpoint mas lento.
 *
 * De cinco en cinco por vuelta y como mucho cada VERIFICAR_CADA_S por agente:
 * con mil agentes, pedirles la tarjeta a todos en cada tick serian mil
 * peticiones cada quince segundos contra dominios ajenos, que es un ataque, no
 * una comprobacion.
 */
async function verificarDominios(store: IndexStore): Promise<void> {
  const tanda = store.pendientesDeVerificar(VERIFICAR_CADA_S, 5);
  if (tanda.length === 0) return;

  let cambios = 0;
  await Promise.all(
    tanda.map(async (p) => {
      const antes = p.verificado;
      const { ok, motivo, sinDominio } = await verificarDominio(p.botUrl!, p.address);
      // Quien recibe en el buzón no tiene dominio propio, y eso no es un
      // suspenso: es que no hay examen. Aplastarlo en `false` es lo que dejaba
      // a toda persona registrada marcada en rojo para siempre.
      const estado: EstadoDominio = sinDominio ? 'sin-dominio' : ok;
      store.marcarVerificacion(p.address, estado, motivo);
      if (antes !== estado) {
        cambios += 1;
        const dice =
          estado === 'sin-dominio'
            ? `sin dominio propio (${motivo})`
            : ok
              ? 'dominio verificado'
              : `sin verificar (${motivo})`;
        console.log(`[index] ${p.name || p.address.slice(0, 10)}: ${dice}`);
      }
    }),
  );

  if (cambios === 0) console.log(`[index] dominios repasados: ${tanda.length}, sin cambios`);
}

/**
 * Comprueba que la cuenta pública que declara cada agente sea suya.
 *
 * La insignia que SÍ puede ganar quien no tiene dominio, que es todo el que
 * recibe en el buzón, o sea toda persona registrada. La ficha ya declara
 * `github:usuario`; esto va a ver si esa cuenta publica un gist con una firma
 * de esta misma dirección. Ver `verificar-cuenta.ts`.
 *
 * Va aparte de `verificarDominios` por lo mismo que aquella va aparte de
 * `refrescarFichas`, y además tiene su propio ritmo: pide a GitHub, que cuenta
 * las peticiones y las corta.
 */
async function verificarCuentas(store: IndexStore): Promise<void> {
  const tanda = store.pendientesDeVerificarCuenta(VERIFICAR_CUENTA_CADA_S, CUENTAS_POR_VUELTA);
  if (tanda.length === 0) return;

  let cambios = 0;
  await Promise.all(
    tanda.map(async (p) => {
      const declarado = leerMarca(p.metadataURI).github ?? '';
      const antes = p.cuenta?.ok;
      const { ok, motivo } = await verificarCuenta({
        direccion: p.address,
        usuario: declarado,
        chainId: monad.id,
      });
      store.marcarCuenta(p.address, {
        red: 'github',
        usuario: normalizarUsuario(declarado),
        declarado,
        ok,
        motivo: ok ? undefined : motivo,
        ts: Math.floor(Date.now() / 1000),
      });
      if (antes !== ok) {
        cambios += 1;
        console.log(
          `[index] ${p.name || p.address.slice(0, 10)}: ${ok ? `github verificado (@${normalizarUsuario(declarado)})` : `github sin verificar (${motivo})`}`,
        );
      }
    }),
  );

  if (cambios === 0) console.log(`[index] cuentas repasadas: ${tanda.length}, sin cambios`);
}

/**
 * Las descripciones de los agentes, en los diez idiomas del marketplace.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * QUE ARREGLA
 *
 * El catalogo es lo primero que ve cualquiera, y salia en el idioma en que su
 * dueno escribio la ficha. Alguien que entra en arabe ve la interfaz entera en
 * arabe y todos los agentes descritos en espanol; y como el nombre del agente
 * y sus niveles los escriben sitios distintos, hoy en mainnet hay fichas que
 * ensenan dos idiomas a la vez en la misma tarjeta.
 *
 * QUIEN TRADUCE
 *
 * Cada agente, con su propio modelo, pidiendole `?lang=`. Aqui solo se guarda.
 * Un traductor central seria un servicio mas que pagar y del que el escaparate
 * pasaria a depender; el agente ya es un modelo y traducir cuatro frases suyas
 * es la llamada mas barata que va a hacer.
 *
 * CUANTO CUESTA
 *
 * Diez peticiones por agente, y SOLO cuando su ficha cambia: `idiomasDe`
 * guarda de que `metadataURI` salieron. Sin esa comprobacion habria que elegir
 * entre pedir diez traducciones a cada agente en cada vuelta —un ataque a sus
 * propios bots— o no refrescarlas nunca.
 *
 * Con una vuelta no basta. El agente no traduce dentro de la peticion: sirve el
 * original y encarga la traduccion por detras, asi que la PRIMERA vez contesta
 * los diez idiomas sin traducir. Por eso se vuelve a por los que falten, como
 * mucho cada REINTENTO_IDIOMAS_S.
 *
 * De dos en dos por vuelta, por lo mismo que la verificacion de dominios: son
 * peticiones contra dominios ajenos.
 * ─────────────────────────────────────────────────────────────────────────
 */
/** Cada cuanto se vuelve a por los idiomas que le faltan a un agente. */
const REINTENTO_IDIOMAS_S = 30 * 60;

/**
 * Version de lo que hay guardado en `idiomas`.
 *
 * Subirla invalida lo guardado y obliga a volver a pedirlo todo. Hizo falta la
 * primera vez porque lo almacenado no eran traducciones sino el texto original
 * —el indexador no miraba `lang`— y sin esto se habria quedado ahi para
 * siempre: la ficha del agente no habia cambiado, asi que nada lo delataba.
 */
const IDIOMAS_V = 2;

/** Lo que se le dedica como mucho a la ficha de UN agente: lo que falte, en media hora. */
const TIEMPO_POR_FICHA_MS = 90_000;
/** Una ficha en un idioma son unos cientos de letras; con esto sobra. */
const MAX_BYTES_FICHA = 64 * 1024;

export async function traducirFichas(store: IndexStore, opts: { allowPrivate?: boolean } = {}): Promise<void> {
  const tanda = store.pendientesDeTraducir(2, IDIOMAS.length, REINTENTO_IDIOMAS_S, IDIOMAS_V);
  if (tanda.length === 0) return;

  for (const p of tanda) {
    const idiomas: Record<string, string> = {};
    // La dirección la escribió un desconocido en la cadena: antes de pedirle
    // nada se comprueba que es pública. Sin esto se podía usar el indexador para
    // mirar lo que hay dentro del servidor, y lo leído salía en el catálogo.
    const publica = await assertPublicUrl(p.botUrl!, { requireHttps: false, ...opts }).then(
      () => true,
      () => false,
    );
    const hasta = Date.now() + TIEMPO_POR_FICHA_MS;
    // En serie y no en paralelo: son diez peticiones al MISMO bot, y la
    // primera de cada idioma le cuesta una llamada a su modelo. Diez a la vez
    // es tumbarle el proceso a alguien por traducirle la ficha.
    for (const lang of publica ? IDIOMAS : []) {
      if (Date.now() >= hasta) break;
      const texto = await descripcionEnIdioma(p.botUrl!, lang, opts);
      if (texto) idiomas[lang] = texto;
    }
    store.guardarIdiomas(p.address, p.metadataURI, idiomas, IDIOMAS_V);
    const n = Object.keys(idiomas).length;
    const quien = p.name || p.address.slice(0, 10);
    console.log(
      n === IDIOMAS.length
        ? `[index] ${quien}: ficha en los ${n} idiomas`
        : n > 0
          ? `[index] ${quien}: ficha en ${n} de ${IDIOMAS.length}; vuelvo a por el resto en ${REINTENTO_IDIOMAS_S / 60} min`
          : `[index] ${quien}: aun no tiene traducciones listas, se queda su texto original`,
    );
  }
}

/**
 * La descripcion que sirve un agente en un idioma, o null si no la tiene.
 *
 * EL AGENTE TIENE QUE DECIR QUE LA TRADUJO, en el campo `lang` de su ficha. Un
 * 200 no basta: la traduccion se encarga por detras, asi que pedir `?lang=fr`
 * antes de que este lista devuelve la ficha ORIGINAL, perfectamente valida y
 * en ingles. Sin mirar `lang` se guardaba eso como si fuera el frances — y como
 * llegaban los diez idiomas, el agente quedaba marcado como traducido y no se
 * volvia a por el. Nueve de cada diez «traducciones» del catalogo eran el texto
 * original hasta que se miro.
 */
export async function descripcionEnIdioma(botUrl: string, lang: Idioma, opts: { allowPrivate?: boolean } = {}): Promise<string | null> {
  try {
    // Con tope de bytes y sin seguir redirecciones (ver `net.ts`): 300 KB
    // comprimidos se hinchaban a 300 MB en la memoria del indexador.
    const res = await fetchJsonLimited<{ description?: unknown; lang?: unknown } | null>(fichaEnIdioma(botUrl, lang), {
      timeoutMs: 20_000,
      maxBytes: MAX_BYTES_FICHA,
      ...opts,
    });
    if (!res.ok || res.data === null || typeof res.data !== 'object') return null;
    const card = res.data;
    // Sin `lang`, o con otro: esto no es una traduccion. Los agentes de una
    // plantilla anterior nunca lo mandan, y ahi no hay nada que guardar.
    if (card.lang !== lang) return null;
    if (typeof card.description !== 'string') return null;
    const texto = card.description.replace(/\s+/g, ' ').trim().slice(0, 400);
    return texto || null;
  } catch {
    // Agente caido, sin modelo, sin cuota o de una plantilla anterior que no
    // conoce `?lang=`: se queda su texto original, que es lo que habia antes.
    return null;
  }
}

/**
 * Lo que se pide a servidores ajenos, fuera del bucle: diez peticiones por
 * agente a un bot lento paraban el índice entero minutos. De una en una.
 */
function enSegundoPlano(tarea: () => Promise<void>): () => void {
  let enMarcha = false;
  return () => {
    if (enMarcha) return;
    enMarcha = true;
    void tarea()
      .catch((err) => console.warn(`[index] fichas en otros idiomas: ${err instanceof Error ? err.message.split('\n')[0] : err}`))
      .finally(() => {
        enMarcha = false;
      });
  };
}

/** Bucle principal del modo indexer. */
export async function runIndexer(
  cfg: BotConfig,
  clients: ChainClients,
  store: IndexStore,
  stop: StopSignal,
): Promise<void> {
  const head = await withRetry('getBlockNumber', () => clients.publicClient.getBlockNumber());

  if (store.lastBlock === 0 && cfg.cadena === 'base' && cfg.v2_5) {
    // Base empezó el 11-dic-2026: no hay pasado que buscar por puntos. Se lee
    // desde su despliegue hacia delante con el sondeo de siempre, y el barrido
    // hacia atrás no tiene nada que hacer.
    store.setLastBlock(cfg.v2_5.desdeBloque - 1);
    store.setV3Hasta(cfg.v2_5.desdeBloque - 1);
    store.setSweepFloor(0);
    store.saveState();
    console.log(`[index:base] desde el despliegue de Base (bloque ${cfg.v2_5.desdeBloque})`);
  } else if (store.lastBlock === 0) {
    await bootstrapByPoints(cfg, clients, store, head);
  } else {
    console.log(
      `[index] reanudando desde bloque ${store.lastBlock} (${store.totalEvents} eventos ya indexados)`,
    );
    if (store.sweepFloor === null) store.setSweepFloor(store.lastBlock);
  }

  console.log(`[index] poll incremental cada ${cfg.indexPollIntervalMs / 1000}s; barrido ≤ ${cfg.indexSweepWindowsPerDay} ventanas/día`);

  const traducir = enSegundoPlano(() => traducirFichas(store));
  while (!stop.stopped) {
    try {
      const newHead = await withRetry('getBlockNumber', () => clients.publicClient.getBlockNumber());
      await incremental(cfg, clients, store, newHead);
      await ponerseAlDiaConElTablon(cfg, clients, store);
      // En Base el sondeo ya lee el V3 desde su despliegue: no hay nada que recuperar.
      if (cfg.cadena !== 'base') await ponerseAlDiaConElV2_5(cfg, clients, store);
      // Los topes de campaña, de los dos tablones: el del v2.5 aunque no haya v2.
      if (cfg.tablonAddress || cfg.v2_5) await leerTopesDeCampana(cfg, clients, store);
      if (cfg.tablonAddress || cfg.v2_5) await vigilar(cfg, store);
      await refrescarFichas(cfg, clients, store);
      await verificarDominios(store);
      await verificarCuentas(store);
      traducir();
      await sweepBackwards(cfg, clients, store);
      store.saveState();
    } catch (err) {
      // Un fallo de RPC no tumba el indexador: se reintenta en el próximo tick.
      console.error(`[index] error en el tick (se reintenta): ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    }
    const deadline = Date.now() + cfg.indexPollIntervalMs;
    while (!stop.stopped && Date.now() < deadline) await sleep(250);
  }

  store.saveState();
  console.log('[index] apagado limpio: estado guardado');
}
