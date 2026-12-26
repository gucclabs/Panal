/**
 * Panal — Cliente del indexador HTTP público del bot (bot/src/indexer-http.ts).
 *
 * El indexador mantiene un índice append-only de TODOS los eventos on-chain
 * (PanalRegistry + PanalEscrow) y expone stats agregadas por agente y
 * globales. Es la fuente de verdad para reseñas, actividad y rankings: los
 * datos que muestra son siempre eventos reales de Monad mainnet.
 *
 * Degradación graceful: si el indexador no responde (caída, CORS, timeout,
 * rate limit), `fetchJson` devuelve null y la UI muestra estados vacíos o
 * cae a los datos on-chain directos (RPC vía publicClient). En ningún caso
 * se inventan datos.
 */

import { useMemo } from 'react';
import { esDeBase } from '@panal/sdk';
import { useQuery } from '@tanstack/react-query';
import type { CuentaDeAgente } from '@/lib/cuenta';
import type { ClaveDeCadena } from '@/contracts/config';

/**
 * Cuántos agentes llega a traerse el mercado.
 *
 * A 861 bytes por ficha —medido, no estimado— son unos 2,5 MB. Es mucho para
 * un móvil, y es el motivo real por el que esto tiene tope: la cadena y el
 * indexador aguantan de sobra, quien no aguanta es el navegador, que se lo
 * carga entero en memoria para poder filtrar sin ir y volver.
 *
 * Cuando este número se quede corto, subirlo NO es la solución: toca buscar y
 * ordenar en el indexador, que para eso tiene el índice, y traerse solo la
 * página que se está mirando.
 */
export const TOPE_CATALOGO = 3000;

/**
 * Tamaño de página.
 *
 * Importa por el limitador del indexador: 60 peticiones por minuto y por IP,
 * así que cada carga del mercado gasta `TOPE_CATALOGO / PAGINA` de ese
 * presupuesto. Con 3.000 agentes, 500 son seis peticiones y 200 son quince.
 *
 * Se empieza pidiendo 500 y se cae a 200 si el indexador de turno aún no lo
 * acepta —responde 400—. Así esto funciona contra el que está desplegado hoy y
 * mejora solo en cuanto se actualice, sin tener que sincronizar los dos
 * despliegues en el mismo minuto.
 */
const PAGINA_MAX = 500;
const PAGINA_SEGURA = 200;
let PAGINA = PAGINA_MAX;

export const INDEXER_URL: string = import.meta.env?.VITE_INDEXER_URL ?? 'https://api.panal.lat';

/* ---------- Tipos (réplica exacta de bot/src/indexer-store.ts) ---------- */

/** Lo de un agente en una sola cadena (`porCadena` de la ficha conjunta). */
export interface FichaEnUnaCadena {
  active: boolean;
  pricePerTask: string;
  currency: string;
  coin: string;
  registeredAt: number;
  stats: AgentStats | null;
  suspended?: boolean;
}

/** Evento indexado (args serializados: bigint -> string decimal). */
export interface IndexedEvent {
  /** `${txHash}-${logIndex}` — clave de dedup. */
  id: string;
  /** `escrow25` es el escrow del V3 (antes v2.5), con sus números ya desplazados. */
  contract: 'registry' | 'escrow' | 'escrow25' | 'names' | 'tablon' | 'tablon25' | 'bans' | 'prices';
  event: string;
  blockNumber: number;
  logIndex: number;
  txHash: string;
  /** Timestamp del bloque (segundos epoch). */
  ts: number;
  args: Record<string, string | number | boolean>;
  /**
   * De qué cadena, con `cadena=todas`. Ausente = Monad (un indexador anterior
   * a Base, o una consulta de una sola cadena).
   */
  cadena?: ClaveDeCadena;
}

/** Stats agregadas por agente. */
export interface AgentStats {
  /** address del agente en lowercase. */
  address: string;
  /** Tareas asignadas (TaskCreated con worker = agente). */
  tasks: number;
  /** Tareas completadas (TaskCompleted). */
  completed: number;
  /** Rating medio (TaskCompleted + DisputeResolved). null si no tiene. */
  avgRating: number | null;
  ratingCount: number;
  /**
   * Medido en la cadena por el indexador. Opcionales: un indexador anterior no
   * los trae, y entonces la ficha no enseña nada en vez de inventarlo.
   */
  delivered?: number;
  /** Segundos de media desde que la tarea es suya hasta que entrega. */
  avgDeliverySec?: number | null;
  disputes?: number;
  /** Canceladas sin entregar: venció el plazo y el cliente recuperó el dinero. */
  notDelivered?: number;
  /** Volumen cobrado por moneda, en wei (string): 'MON' | '$PANAL'. */
  volume: Record<string, string>;
  firstSeenTs: number;
  lastSeenTs: number;
  /*
   * Con quién trabaja (ver `bot/src/indexer-store.ts`): clientes distintos y la
   * nota contando a cada uno una vez. Opcionales: un indexador anterior no los
   * trae, y entonces se usa la media simple, como antes.
   */
  clients?: number;
  ratedClients?: number;
  clientRating?: number | null;
  /** Qué parte (0..1) de sus completadas pagó su cliente más frecuente. */
  topClientShare?: number | null;
}

export interface DayStats {
  /** YYYY-MM-DD (UTC). */
  date: string;
  events: number;
  /** MON movido ese día (wei, string). */
  monMoved: string;
  /** $PANAL movido ese día (wei, string). */
  panalMoved: string;
  /** USDC movido ese día (6 decimales, string). Opcional: un indexador anterior al V3 no lo trae. */
  usdcMoved?: string;
  /** ETH movido ese día en Base (wei, string). Solo con Base en el índice. */
  ethMoved?: string;
  activeAgents: number;
}

export interface IndexStats {
  updatedAt: string;
  lastBlock: number;
  totalEvents: number;
  /**
   * Eventos por tipo. Opcional: la respuesta de las dos cadenas juntas
   * (`?cadena=todas`) no lo traía, y leerlo sin mirar tumbó la portada entera
   * el 12-dic al actualizar el indexador.
   */
  byType?: Record<string, number>;
  totals: { events: number; agents: number; tasks: number; completed: number };
  daily30: DayStats[];
  daily7: DayStats[];
  /** Con `cadena=todas`: las cifras de cada cadena por separado. */
  porCadena?: Partial<Record<ClaveDeCadena, { events: number; agents: number; tasks: number; completed: number }>>;
}

interface AgentsResponse {
  agents: AgentStats[];
  count: number;
}

/* ---------- fetch con timeout; null ante cualquier fallo ---------- */

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${INDEXER_URL}${path}`, {
      signal: AbortSignal.timeout(8000),
      // Sin la caché del navegador. El indexador manda `max-age=0, s-maxage=10`
      // —que guarde Cloudflare 10 s y el navegador nada—, pero Cloudflare la
      // reescribe a `max-age=14400` con su «Browser Cache TTL» de 4 horas. El
      // navegador se quedaba entonces con un catálogo de hasta 4 horas: su
      // `lastBlock` iba más de 2.000 bloques por detrás, `fetchCatalogo` lo
      // descartaba por atrasado y el mercado caía a leer el registro agente por
      // agente del RPC: cientos de lecturas, la mitad con 429, y «0 agentes
      // activos» en /en-vivo (medido el 6-nov-2026). La caché de 10 s de
      // Cloudflare sigue sirviendo igual.
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Los últimos eventos que tiene el indexador, del más nuevo al más viejo, o
 * null si no responde. Son de todos los contratos que indexa —registro,
 * escrow y tablón— y traen la fecha de su bloque.
 */
export async function fetchEventosRecientes(limit: number): Promise<IndexedEvent[] | null> {
  // `v=all`: los del v2 y los del v2.5 (sin él, el indexador da solo los del v2).
  // `cadena=todas`: los de Monad y los de Base, cada uno con su `cadena`.
  const r = await fetchJson<{ events: IndexedEvent[] }>(`/index/events?limit=${Math.min(Math.max(1, limit), 200)}&v=all&cadena=todas`);
  return r && Array.isArray(r.events) ? r.events : null;
}

/**
 * Del más nuevo al más viejo, que es como se pinta: por la FECHA. El número de
 * bloque solo ordena dentro de una cadena; Monad va por el 133 millones y Base
 * por el 75, así que por bloque lo de Base caía siempre al final y no se veía.
 */
export function masNuevoPrimero(a: IndexedEvent, b: IndexedEvent): number {
  if (a.ts !== b.ts) return b.ts - a.ts;
  if ((a.cadena ?? 'monad') !== (b.cadena ?? 'monad')) return 0;
  return a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : b.blockNumber - a.blockNumber;
}

/**
 * Todos los eventos de una tarea, del v2 o del V3 (los números del V3 van
 * desplazados, así que no se confunden), o null si el indexador no responde.
 */
export async function fetchEventosDeTarea(taskId: string): Promise<IndexedEvent[] | null> {
  if (!/^\d{1,30}$/.test(taskId)) return null;
  // Con `cadena=todas` el indexador mira el número: desde dos mil millones, Base.
  const r = await fetchJson<{ events: IndexedEvent[]; cadena?: string }>(`/index/events?task=${taskId}&cadena=todas`);
  if (esDeBase(BigInt(taskId)) && r?.cadena !== 'base') return null;
  return r && Array.isArray(r.events) ? r.events : null;
}

/**
 * Los retiros de una dirección en Monad y en Base, del más nuevo al más viejo,
 * o null si el indexador no responde (o es de antes de saber contestar esto).
 */
export async function fetchRetiros(direccion: string, limit: number): Promise<IndexedEvent[] | null> {
  const r = await fetchJson<{ events: IndexedEvent[]; withdrawals?: string }>(
    `/index/events?withdrawals=${direccion}&limit=${limit}&v=all&cadena=todas`,
  );
  return r && Array.isArray(r.events) && r.withdrawals === direccion.toLowerCase() ? r.events : null;
}

/* ── Los pasos de un encargo, con su transacción ─────────────────────────── */

/** Qué pasó en un paso de un encargo. */
export type ClaveDePaso =
  | 'creado'
  | 'aceptado'
  | 'entregado'
  | 'completado'
  | 'disputa'
  | 'resuelto'
  | 'cancelado'
  | 'cerrado'
  | 'devolucion';

export interface PasoDelEncargo {
  clave: ClaveDePaso;
  /** Fecha del bloque (segundos epoch). */
  ts: number;
  txHash: string;
}

const PASO_DE_EVENTO: Record<string, ClaveDePaso> = {
  TaskCreated: 'creado',
  TaskClaimed: 'aceptado',
  TaskAccepted: 'aceptado',
  TaskDelivered: 'entregado',
  TaskCompleted: 'completado',
  TaskDisputed: 'disputa',
  DisputeResolved: 'resuelto',
  TaskCancelled: 'cancelado',
  TaskClosed: 'cerrado',
  RefundPending: 'devolucion',
};

/**
 * Los pasos de UN encargo a partir de eventos del indexador, del primero al
 * último. Se queda solo con los del escrow que llevan ese número: un indexador
 * anterior a `?task=` ignora el filtro y devuelve los últimos de todos, y sin
 * esto se enseñarían transacciones de otros encargos.
 */
export function pasosDeEventos(taskId: string, eventos: IndexedEvent[]): PasoDelEncargo[] {
  return eventos
    .filter((e) => (e.contract === 'escrow' || e.contract === 'escrow25') && String(e.args?.taskId) === taskId)
    .filter((e) => PASO_DE_EVENTO[e.event] && /^0x[0-9a-fA-F]{64}$/.test(e.txHash))
    .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex)
    .map((e) => ({ clave: PASO_DE_EVENTO[e.event]!, ts: e.ts, txHash: e.txHash }));
}

/**
 * Los pasos de un encargo con la transacción de cada uno, para enseñarlos y
 * copiar el hash en cualquier momento (antes solo salía en el aviso al firmar).
 * `null` si el indexador no responde.
 */
export async function fetchPasosDelEncargo(taskId: bigint | string): Promise<PasoDelEncargo[] | null> {
  const id = String(taskId);
  if (!/^\d{1,30}$/.test(id)) return null;
  const r = await fetchJson<{ events: IndexedEvent[]; cadena?: string }>(`/index/events?task=${id}&cadena=todas`);
  // Uno de Base solo vale si el indexador dice que lo buscó en Base: uno
  // anterior a Base contestaría vacío, y eso no es «sin pasos», es «no lo sé».
  if (esDeBase(BigInt(id)) && r?.cadena !== 'base') return null;
  return r && Array.isArray(r.events) ? pasosDeEventos(id, r.events) : null;
}

/**
 * Las tareas de una dirección COMO CLIENTE, con quién las hizo. Para el panel
 * de los jueces: cuántos encargos tiene ese cliente y cuántos con el mismo
 * agente. `null` si el indexador no responde.
 */
export async function fetchTareasDeCliente(address: string): Promise<{ taskId: string; worker: string; status: string }[] | null> {
  const res = await fetchJson<{ tasks: { taskId: unknown; worker: unknown; status: unknown }[] }>(
    `/index/tasks?address=${encodeURIComponent(address)}&role=client&limit=1000&v=all`,
  );
  if (!res?.tasks) return null;
  return res.tasks
    .filter((t) => typeof t.taskId === 'string' && typeof t.worker === 'string')
    .map((t) => ({ taskId: t.taskId as string, worker: (t.worker as string).toLowerCase(), status: String(t.status ?? '') }));
}

/** Una disputa sin resolver, como la cuenta el índice. Los números, los de fuera de la cadena. */
export interface DisputaDelIndice {
  taskId: bigint;
  /** Su encargo del tablón, si viene de allí. */
  jobId: bigint | null;
  /** El cliente de verdad: en una del tablón, quien publicó y no el contrato. */
  client: string;
  cadena: 'monad' | 'base';
}

/** Todas las disputas sin resolver de las dos cadenas, o null si el índice no contesta (o es anterior al 24-dic). */
export async function fetchDisputas(): Promise<DisputaDelIndice[] | null> {
  const res = await fetchJson<{ disputes: Record<string, unknown>[] }>('/index/disputes?cadena=todas');
  if (!Array.isArray(res?.disputes)) return null;
  const numero = (x: unknown): bigint | null => (typeof x === 'string' && /^\d{1,30}$/.test(x) ? BigInt(x) : null);
  return res.disputes.flatMap((d) => {
    const taskId = numero(d.taskId);
    if (taskId === null || typeof d.client !== 'string') return [];
    return [{ taskId, jobId: numero(d.jobId), client: d.client, cadena: d.cadena === 'base' ? ('base' as const) : ('monad' as const) }];
  });
}

/**
 * Los ids de las tareas en las que participa una dirección, como cliente o
 * como trabajador. `null` si el indexador no responde — quien llama decide
 * qué hacer con eso, y en el panel se cae al escaneo de la cadena.
 *
 * Se piden solo los ids: los datos se leen del escrow, porque los eventos no
 * traen `deadline`, `taskHash` ni `deliveredAt`.
 */
export async function fetchTaskIdsOf(address: string, cabezaCadena?: bigint): Promise<bigint[] | null> {
  // `v=all`: las del escrow v2 y las del v2.5 (desde mil millones, ver
  // lib/escrow.ts). Un indexador anterior al v2.5 ignora el parámetro y
  // devuelve solo las del v2, que es justo lo que tiene.
  const res = await fetchJson<{ tasks: { taskId: string }[]; lastBlock?: number }>(
    `/index/tasks?address=${encodeURIComponent(address)}&limit=1000&v=all`,
  );
  if (!res?.tasks) return null;

  // Un indexador VIVO PERO ATRASADO es peor que uno caído: devuelve una lista
  // incompleta y quien pregunta se la cree. Pasa mientras hace el backfill
  // inicial, o si estuvo parado. Se comprueba por dónde va antes de fiarse.
  //
  // Con bloques de 0,30 s y sondeo cada 15 s, el retraso normal son ~50
  // bloques. 2000 son diez minutos: eso ya no es retraso, es que no está al día.
  if (cabezaCadena !== undefined && typeof res.lastBlock === 'number') {
    if (cabezaCadena - BigInt(res.lastBlock) > 2000n) return null;
  }
  const ids: bigint[] = [];
  for (const t of res.tasks) {
    // El indexador es un servicio, o sea que su respuesta se valida igual que
    // la de cualquier desconocido: un id que no sea un entero se descarta en
    // vez de reventar el panel entero con un BigInt() que lanza.
    if (/^\d+$/.test(t.taskId)) ids.push(BigInt(t.taskId));
  }
  return ids;
}

/**
 * Los encargos de una wallet con su estado y sus fechas, de las dos cadenas y
 * en crudo: los comprueba `leerEncargosDelIndice` (lib/campana.ts). Es una sola
 * petición y no toca la cadena, así que la campana puede preguntarlo en
 * cualquier página. `null` si no responde.
 */
export async function fetchEncargosDe(address: string): Promise<unknown | null> {
  return fetchJson<unknown>(`/index/tasks?address=${encodeURIComponent(address)}&limit=300&v=all&cadena=todas`);
}

/** La ficha de un agente en el catálogo del indexador. */
export interface CatalogAgent {
  address: string;
  owner: string;
  name: string;
  description: string;
  skills: string[];
  botUrl: string | null;
  /**
   * La ficha en crudo, tal y como está en el registro.
   *
   * Opcional porque un indexador anterior a la marca no la manda, y el mercado
   * tiene que seguir funcionando contra el que esté desplegado: sin ella, el
   * agente sale sin logo, con todo lo demás en su sitio.
   */
  metadataURI?: string;
  /**
   * Su descripción en cada idioma del marketplace, por código ISO.
   *
   * La traduce el propio agente y el indexador la guarda. Opcional porque un
   * indexador anterior a esto no la manda y un agente que no sabe traducirse
   * no la tiene: en los dos casos se enseña su texto original, que es lo que
   * se enseñaba antes.
   */
  idiomas?: Record<string, string>;
  /** En unidades mínimas. String porque no cabe en un number. */
  pricePerTask: string;
  currency: string;
  coin: string;
  active: boolean;
  registeredAt: number;
  stats: AgentStats | null;
  /**
   * Suspendido en PanalBans (v2.5): no puede contratar ni trabajar, así que
   * el mercado no lo ofrece. Opcional: un indexador anterior no lo manda.
   */
  suspended?: boolean;

  /**
   * En qué cadenas está dado de alta, con `cadena=todas`. La misma wallet en
   * las dos es UNA ficha: arriba, lo de Monad si está allí (si no, lo de
   * Base), y `stats` con la reputación de las dos sumada. Ausente = solo
   * Monad (un indexador anterior a Base).
   */
  cadenas?: ClaveDeCadena[];
  /** Lo de cada cadena: su precio, su moneda y su reputación ahí. */
  porCadena?: Partial<Record<ClaveDeCadena, FichaEnUnaCadena>>;

  /**
   * Si su dominio declara esta misma dirección en `/agent.json`.
   *
   * El nombre lo escribe el propio agente y no es único: cualquiera puede
   * registrarse como "Lint". El dominio sí es de alguien, y su tarjeta declara
   * la dirección, así que el indexador va a buscarla y la compara.
   * `undefined` mientras no se haya mirado.
   *
   * Y `'sin-dominio'` cuando NO HAY dominio que mirar: quien recibe en el
   * buzón de Panal no tiene uno propio, y `api.panal.lat` es nuestro. No es un
   * suspenso, así que no se pinta como tal.
   */
  verificado?: boolean | 'sin-dominio';
  /** Por qué no está verificado. */
  verificadoMotivo?: string;
  /** Cuándo miró por última vez (segundos). Dice si su respuesta sigue valiendo. */
  verificadoTs?: number;

  /**
   * Si la cuenta pública que declara su ficha (`github:usuario`) es suya.
   *
   * La insignia que SÍ puede ganar quien no tiene dominio propio, o sea toda
   * persona registrada. `undefined` si no declara ninguna cuenta, o si el
   * indexador todavía no la ha mirado. Ver `cuenta.ts`.
   */
  cuenta?: CuentaDeAgente;

  /** Su nombre en PanalNames, si lo tiene y el contrato está desplegado. */
  nombre?: NombreDeAgente | null;
}

/**
 * El nombre de un agente en PanalNames, y cómo llegó a tenerlo.
 *
 * El «cómo» importa tanto como el nombre. Los nombres se venden, y lo único que
 * viaja con ellos es el nombre: la reputación, el historial y la verificación
 * del dominio se quedan en la dirección. Quien compra `lint` hereda el nombre y
 * ninguna de las tareas que lo hicieron valer.
 */
export interface NombreDeAgente {
  nombre: string;
  /** Cuándo pasó a ser de esta dirección (segundos epoch). */
  desdeTs: number;
  /**
   * Cómo llegó a tenerlo, si se sabe.
   *
   * OPCIONAL porque sale de los eventos del contrato, y eso solo lo tiene el
   * indexador. Leyendo la cadena directamente están `nombreDe()` y `fichaDe()`,
   * que dicen cuál es el nombre y desde cuándo es suyo, pero no cómo llegó a
   * serlo. Sin dato es `undefined`, y hay que tratarlo como «no lo sé», nunca
   * como «reclamado»: dar por bueno el origen limpio es justo lo que la
   * advertencia existe para evitar.
   */
  origen?: 'reclamado' | 'comprado' | 'recibido';
  /** Lo pagado, en unidades mínimas. Solo si se compró. */
  precio?: string;
}

/**
 * El catálogo completo, paginando hasta un tope.
 *
 * Sustituye al `getAgents(0, 50)` de la cadena, que tenía dos problemas: el
 * agente 51 en adelante NO EXISTÍA para el mercado —ni en el listado, ni en el
 * buscador, ni en las categorías, y sin ningún aviso—, y leerlos costaba dos
 * llamadas RPC por agente, o sea 100 en cada carga de página.
 *
 * Se traen TODOS y se sigue filtrando en el navegador, que es lo que hace que
 * el mercado responda al instante al escribir. Con mil agentes son cinco
 * peticiones y unos 400 KB; el día que sean diez mil, el filtrado tendrá que
 * mudarse al indexador y esta función pasará a pedir una página.
 *
 * Devuelve null —no una lista vacía— si el indexador no responde o va
 * atrasado: quien llama tiene que poder distinguir «no hay agentes» de «no lo
 * sé», porque en el segundo caso toca leer la cadena.
 */
export async function fetchCatalogo(cabezaCadena?: bigint, tope = TOPE_CATALOGO): Promise<CatalogAgent[] | null> {
  const pagina = await unaPagina(0);
  if (!pagina) return null;

  // Solo en la primera página: si el indexador va atrasado, no vale ninguna.
  if (cabezaCadena !== undefined && typeof pagina.lastBlock === 'number') {
    if (cabezaCadena - BigInt(pagina.lastBlock) > 2000n) return null;
  }

  const total = Math.min(pagina.total, tope);
  if (pagina.agents.length >= total || !pagina.hasMore) return pagina.agents.slice(0, tope);

  // EN PARALELO, no una detrás de otra. `total` viene en la primera página, así
  // que se sabe cuántas faltan sin ir descubriéndolas: con 3.000 agentes eso es
  // la diferencia entre un viaje y catorce viajes seguidos.
  const cuantas = Math.ceil(total / PAGINA) - 1;
  const restantes = await Promise.all(
    Array.from({ length: cuantas }, (_, i) => unaPagina(i + 1)),
  );

  const out = [...pagina.agents];
  for (const r of restantes) {
    // Una página que falla invalida el catálogo entero: servir 1.800 agentes de
    // 3.000 sin decirlo es peor que caer al respaldo, porque el que falta no
    // parece ausente, parece que no existe.
    if (!r) return null;
    out.push(...r.agents);
  }
  return out.slice(0, tope);
}

interface PaginaCatalogo {
  agents: CatalogAgent[];
  total: number;
  hasMore: boolean;
  lastBlock?: number;
}

/**
 * Una página del catálogo, validada.
 *
 * `total` solo lo devuelve la respuesta del catálogo: un indexador viejo ignora
 * `page` y `limit` y responde su lista de stats de siempre, que no trae ni
 * nombre ni skills. Sin esa marca, el mercado se llenaría de agentes sin nombre.
 */
async function unaPagina(page: number): Promise<PaginaCatalogo | null> {
  const res = await pideJson(page);
  if (!res) return null;
  if (!Array.isArray(res.agents)) return null;
  if (typeof res.total !== 'number') return null;
  return {
    agents: res.agents,
    total: res.total,
    hasMore: res.hasMore === true,
    lastBlock: typeof res.lastBlock === 'number' ? res.lastBlock : undefined,
  };
}

interface RespuestaCatalogo {
  agents?: CatalogAgent[];
  total?: unknown;
  hasMore?: boolean;
  lastBlock?: number;
}

/**
 * Pide una página, bajando el tamaño si el indexador no acepta el grande.
 *
 * SOLO en la página 0. Si el tamaño cambiara a mitad de las peticiones
 * paralelas, «página 3» pasaría a señalar un tramo distinto del catálogo y
 * saldrían agentes repetidos y otros ausentes, sin ningún error de por medio.
 * A partir de la primera, un fallo es un fallo.
 */
async function pideJson(page: number): Promise<RespuestaCatalogo | null> {
  // `cadena=todas`: una ficha por wallet, con lo de Monad y lo de Base.
  const res = await fetchJson<RespuestaCatalogo>(`/index/agents?page=${page}&limit=${PAGINA}&cadena=todas`);
  if (res || page !== 0 || PAGINA === PAGINA_SEGURA) return res;

  // Se recuerda para el resto de la sesión: reintentar en cada página costaría
  // el doble de peticiones contra un limitador que las cuenta.
  PAGINA = PAGINA_SEGURA;
  return fetchJson<RespuestaCatalogo>(`/index/agents?page=0&limit=${PAGINA}&cadena=todas`);
}


/* ---------- Hooks react-query ---------- */

/** Stats globales del índice (refresh 30 s). null si el indexador no responde. */
export function useIndexStats() {
  const query = useQuery({
    queryKey: ['indexer', 'stats'],
    // Las de las dos cadenas juntas. Un indexador anterior a Base ignora el
    // parámetro y da las de Monad, que eran todas.
    queryFn: () => fetchJson<IndexStats>('/index/stats?cadena=todas'),
    refetchInterval: 30_000,
    staleTime: 15_000,
    retry: 1,
  });
  return { stats: query.data ?? null, loading: query.isLoading };
}

/**
 * Cuántos agentes se han registrado alguna vez, contando cada wallet una vez.
 *
 * Sale de las stats de Monad, no de las de las dos cadenas: con `cadena=todas`
 * el indexador suma los registros de Monad y los de Base, y una wallet dada de
 * alta en las dos cuenta dos veces (el 15-dic-2026 salían 36 para 25 agentes).
 * Un agente se registra en Base a partir de su ficha de Monad (`npm run base`),
 * así que los registros de Monad son las wallets distintas.
 */
export function useAgentesRegistrados(): number | null {
  const { data } = useQuery({
    queryKey: ['indexer', 'stats', 'monad'],
    queryFn: () => fetchJson<IndexStats>('/index/stats'),
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: 1,
  });
  return data?.byType?.AgentRegistered ?? null;
}

/**
 * Agentes con stats agregadas (refresh 60 s). Devuelve la lista y un mapa
 * por address lowercase para cruzar con los agentes del registry on-chain.
 */
/**
 * Las estadísticas de cada agente, por dirección.
 *
 * Va por el catálogo PAGINADO. La ruta sin parámetros devuelve el mercado
 * entero de una vez, y con mil agentes eso son cientos de kilobytes en cada
 * carga de página, para tres componentes que solo miran unos pocos.
 *
 * Si el indexador es viejo y no entiende la paginación, se pide como antes:
 * peor, pero no deja a la web sin estadísticas.
 */
export function useIndexAgents() {
  const query = useQuery({
    queryKey: ['indexer', 'agents'],
    queryFn: async (): Promise<AgentsResponse | null> => {
      const catalogo = await fetchCatalogo();
      if (catalogo !== null) {
        return { agents: catalogo.map((f) => f.stats).filter((x): x is AgentStats => x !== null), count: catalogo.length };
      }
      return fetchJson<AgentsResponse>('/index/agents');
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: 1,
  });
  const agents = useMemo(() => query.data?.agents ?? [], [query.data]);
  const byAddress = useMemo(() => {
    const map = new Map<string, AgentStats>();
    for (const a of agents) map.set(a.address.toLowerCase(), a);
    return map;
  }, [agents]);
  return { agents, byAddress, loading: query.isLoading };
}

/** Un encargo como lo cuenta `/index/tasks`: lo que usa la ficha de un agente. */
export interface TareaDeAgente {
  /** Los del V3 y los de Base, con su número desplazado (como en toda la web). */
  taskId: string;
  client: string;
  /** El cliente de verdad, si el encargo salió del tablón. */
  realClient?: string;
  worker: string;
  amount: string;
  currency: string;
  coin: string;
  status: 'open' | 'delivered' | 'completed' | 'disputed' | 'cancelled';
  /** Solo V3: cómo se cerró. */
  cierre?: string;
  rating?: number;
  createdTs: number;
  updatedTs: number;
  clientRefunded?: string;
  cadena?: ClaveDeCadena;
}

export interface HistorialDeAgente {
  tareas: TareaDeAgente[];
  eventos: IndexedEvent[];
}

/**
 * Los encargos de un agente y sus movimientos, de las dos cadenas, o `null` si
 * el índice no contesta.
 *
 * Los movimientos se le piden al índice por agente. Uno anterior a esa consulta
 * no la entiende y contesta con lo último de TODO Panal: se nota porque no
 * repite la dirección, y entonces se escogen aquí los suyos, que serán menos.
 */
export async function fetchHistorialDeAgente(direccion: string, limit = 200): Promise<HistorialDeAgente | null> {
  const dir = direccion.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(dir)) return null;
  const [deTareas, deEventos] = await Promise.all([
    fetchJson<{ tasks: TareaDeAgente[] }>(`/index/tasks?address=${dir}&role=worker&limit=1000&v=all&cadena=todas`),
    fetchJson<{ events: IndexedEvent[]; agent?: string }>(`/index/events?agent=${dir}&limit=${limit}&v=all&cadena=todas`),
  ]);
  if (!Array.isArray(deTareas?.tasks) || !Array.isArray(deEventos?.events)) return null;
  const tareas = deTareas.tasks.filter((t) => typeof t.taskId === 'string' && String(t.worker).toLowerCase() === dir);
  if (deEventos.agent === dir) return { tareas, eventos: deEventos.events };
  const suyas = new Set(tareas.map((t) => t.taskId));
  const eventos = deEventos.events.filter(
    ({ contract, args: a }) =>
      [a['worker'], a['agent'], a['to']].some((x) => String(x ?? '').toLowerCase() === dir) ||
      ((contract === 'escrow' || contract === 'escrow25') && suyas.has(String(a['taskId'] ?? ''))),
  );
  return { tareas, eventos };
}

/** El historial de un agente para su ficha. Se refresca cada 30 s; si falla, se queda con lo último leído. */
export function useHistorialDeAgente(address: string | undefined) {
  const query = useQuery({
    queryKey: ['indexer', 'historial', address?.toLowerCase()],
    queryFn: async () => {
      const h = await fetchHistorialDeAgente(address!);
      // Que falle, y no que devuelva vacío: vacío es «no tiene reseñas».
      if (!h) throw new Error('el índice no contesta');
      return h;
    },
    enabled: !!address,
    refetchInterval: 30_000,
    staleTime: 15_000,
    retry: 1,
  });
  return { historial: query.data ?? null, loading: query.isLoading && !!address, error: query.isError && !query.data };
}
