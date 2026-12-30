/**
 * Panal Bot (modo indexer) — API HTTP PÚBLICA del índice de eventos.
 *
 * Servidor node:http propio (puerto INDEX_HTTP_PORT, default 8788), separado
 * del servidor de resultados del worker (http.ts) para no tocar su ruta
 * `/result/:id` ni su CORS/rate-limit.
 *
 * Rutas (todas GET, respuestas JSON):
 *   GET /index/events?limit=50&before=<cursor>
 *   GET /index/events?task=<n>   — los de un encargo, en orden, con su transacción
 *   GET /index/events?withdrawals=<dirección>  — los retiros de una dirección
 *   GET /index/events?agent=<dirección>  — los movimientos de un agente y de sus encargos
 *       Eventos desc por tiempo. `limit` 1..200 (default 50). `before` es el
 *       cursor opaco `next` devuelto por la llamada anterior
 *       ("<ts>:<blockNumber>:<logIndex>"); también acepta un ts epoch en
 *       segundos (exclusivo). Respuesta: { events, count, next }.
 *   GET /index/agents
 *       Agentes con stats agregadas: { agents: [{ address, tasks, completed,
 *       avgRating, ratingCount, volume: { MON, $PANAL } (wei, string),
 *       firstSeenTs, lastSeenTs }] }.
 *       Con `page`, `limit`, `q` o `skill`, el catálogo. Solo admite sus
 *       parámetros, cada uno una vez: con otro contesta 400
 *       (`malEnLosParametros`); los eventos, igual.
 *   GET /index/agent?address=0x…
 *       Un agente suelto, con la forma de una entrada del catálogo (también si
 *       está en pausa), y `preview.image`: la ruta de su imagen de vista previa.
 *   GET /index/preview/<address>.png?v=<huella>
 *       Esa imagen, 1200×630, que se guarda una semana. Sin la `v` de ahora o
 *       escrita de otra forma, un 302 a la buena. Ver `vista-previa.ts`.
 *   GET /index/stats
 *       Contadores globales + series diarias: { lastBlock, totalEvents,
 *       byType, totals: { agents, tasks, completed }, daily30, daily7 }.
 *
 *   El tablón con reglas (PanalTablon). Rutas y campos en inglés, como el
 *   resto de la API pública; por dentro el índice habla en español, y se
 *   traduce aquí al responder (ver `enIngles`):
 *   GET /index/board/jobs?state=&category=&client=&agent=&limit=
 *       Los encargos, del más nuevo al más viejo. `state`: posted | assigned |
 *       closed | withdrawn | expired.
 *   GET /index/board/job?id=<jobId>
 *       Un encargo, con sus ofertas en pie, su tarea del escrow y su campaña.
 *   GET /index/board/agent?address=
 *       Un agente: categorías, faltas, suspensión y encargos.
 *   GET /index/board/client?address=
 *       Un cliente: lo que el tablón le debe por moneda y sus encargos.
 *   GET /index/board/config
 *       Topes por moneda, pausa, niveles y encargos de novato vigentes.
 *   GET /index/board/campaigns?owner=   ·   GET /index/board/campaign?key=
 *       Las campañas, con su tope por agente y lo que ha cogido cada uno.
 *   GET /index/board/metrics?from=<ts>&to=<ts>
 *       Las cifras de un periodo, para la foto del mes.
 *   GET /index/board/monitoring
 *   GET /index/disputes   — las disputas sin resolver (`cadena=todas` para las dos)
 *       Las señales de contracts/TABLON-SECURITY.md.
 *
 * Protecciones (mismo patrón que http.ts):
 *   - CORS restringido a https://panal.lat (y http://localhost:* fuera de
 *     producción, para desarrollo).
 *   - Rate limit por IP: 60 peticiones/minuto -> 429.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isLoopback, allowedOrigin, clientIp, crearLimitador, escuchar } from './net.js';
import { huellaDeAgente, vistaPrevia } from './vista-previa.js';
import type { BotConfig } from './config.js';
import {
  contrapartesDeUno,
  juntarPorCliente,
  versionDe,
  type AgenteDelCatalogo,
  type AgenteEnElTablon,
  type AgentStats,
  type Contrapartes,
  type DayStats,
  type PorCliente,
  type CampanaIndexada,
  type IndexStore,
  type MetricasTablon,
  type Version,
  type DisputaAbierta,
  type Vigilancia,
  type Vista,
} from './indexer-store.js';

/*
 * El índice guarda en español, como el resto del código; la API pública
 * responde en inglés, como sus otras rutas. Esto traduce en el borde.
 */
const enIngles = {
  agente: (a: AgenteEnElTablon) => ({
    agent: a.agent,
    categories: a.categorias,
    strikes: a.faltas,
    strikesIn90Days: a.faltasEn90Dias,
    suspendedUntil: a.suspendidoHasta,
    lastStrikeTs: a.ultimaFaltaTs ?? null,
    assigned: a.asignados,
    closed: a.cerrados,
    penalized: a.sancionados,
  }),
  campana: (c: CampanaIndexada) => ({
    key: c.key,
    campaignId: c.campaignId,
    owner: c.owner,
    jobs: c.jobs,
    cap: c.cap,
    taken: c.tomados,
  }),
  metricas: (m: MetricasTablon) => ({
    from: m.desde,
    to: m.hasta,
    volume: {
      posted: m.volumen.publicados,
      assigned: m.volumen.asignados,
      withdrawn: m.volumen.retirados,
      expired: m.volumen.caducados,
      relisted: m.volumen.republicados,
      postedByCoin: m.volumen.publicadoPorMoneda,
    },
    speed: { immediate: m.rapidez.inmediato, selection: m.rapidez.seleccion },
    competition: {
      medianOffers: m.competencia.medianaOfertas,
      noOfferShare: m.competencia.sinOfertaParte,
      medianPriceToBudget: m.competencia.medianaPrecioSobrePresupuesto,
    },
    choice: {
      byClient: m.eleccion.porElCliente,
      automatic: m.eleccion.automatica,
      notCheapest: m.eleccion.noLaMasBarata,
    },
    delivery: {
      completed: m.entrega.completados,
      cancelled: m.entrega.cancelados,
      disputes: m.entrega.disputas,
      refundedByCoin: m.entrega.devueltoPorMoneda,
    },
    penalties: {
      strikes: m.sanciones.faltas,
      suspensions7d: m.sanciones.suspensiones7,
      suspensions30d: m.sanciones.suspensiones30,
      agents: m.sanciones.agentes,
    },
    agents: m.agentes,
    byCategory: m.porCategoria.map((c) => ({
      category: c.categoria,
      jobs: c.encargos,
      noOffer: c.sinOferta,
      medianByCoin: c.medianaPorMoneda,
    })),
  }),
  disputa: (d: DisputaAbierta) => ({ taskId: d.taskId, jobId: d.jobId ?? null, client: d.client, worker: d.worker, openedTs: d.abiertaTs }),
  vigilancia: (v: Vigilancia) => ({
    mismatchedSplits: v.repartosDistintos.map((r) => ({
      jobId: r.jobId,
      escrowTaskId: r.escrowTaskId,
      attestedRefund: r.atestado,
      escrowRefund: r.escrow,
    })),
    longDisputes: v.disputasLargas.map((d) => ({ taskId: d.taskId, jobId: d.jobId ?? null, openedTs: d.abiertaTs, days: d.dias })),
    concentratedAgents: v.parejas.map((p) => ({
      agent: p.agente,
      completed: p.completadas,
      clients: p.clientes,
      topClient: p.principal,
      share: p.parte,
    })),
    crossHiring: v.cruzados.map((c) => ({ a: c.a, b: c.b, aForB: c.aParaB, bForA: c.bParaA })),
    generatedTs: v.generado,
  }),
};

// ---------------------------------------------------------------------------
// Rate limit por IP: ventana deslizante de 1 minuto, 60 peticiones máximo.
// ---------------------------------------------------------------------------

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;

const limitador = crearLimitador(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
const rateLimitOk = limitador.permite;

/**
 * Lo de esta misma máquina que no pasa por el proxy: el MCP remoto, que pregunta
 * en nombre de todos los que lo usan. Con el tope de una persona, a la búsqueda
 * 61 del minuto empezaba a leer el registro entero de la cadena. Tiene uno, y no
 * barra libre, por si algún día hubiera delante un proxy que no dice quién llama.
 */
const RATE_LIMIT_DE_CASA = 1_200;
const limitadorDeCasa = crearLimitador(RATE_LIMIT_DE_CASA, RATE_LIMIT_WINDOW_MS);
const esDeCasa = (req: IncomingMessage): boolean =>
  isLoopback(req.socket.remoteAddress) && req.headers['x-forwarded-for'] === undefined;

// ---------------------------------------------------------------------------
// CORS: solo el dashboard oficial (y localhost en desarrollo).
// ---------------------------------------------------------------------------

// (allowedOrigin vive en net.ts: lo comparten este servidor y el del índice)

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

/** Las respuestas de `?cadena=base`: llevan `cadena: 'base'`, que es el eco que el SDK exige. */
const respuestasDeBase = new WeakSet<ServerResponse>();

/** Que Cloudflare pueda guardar la respuesta unos segundos. Para eso no puede depender de quién pregunta. */
function paraTodos(res: ServerResponse, segundos: number): void {
  res.setHeader('access-control-allow-origin', '*');
  res.removeHeader('vary');
  res.setHeader('cache-control', `public, max-age=0, s-maxage=${segundos}`);
}

/** La dirección de la imagen de un agente: solo hay una (ver la ruta `/index/preview/`). */
const rutaDeLaVistaPrevia = (address: string, huella: string): string => `/index/preview/${address.toLowerCase()}.png?v=${huella}`;

function json(res: ServerResponse, status: number, body: unknown): void {
  const conCadena =
    respuestasDeBase.has(res) && body !== null && typeof body === 'object' && !Array.isArray(body) ? { ...body, cadena: 'base' } : body;
  const payload = JSON.stringify(conCadena);
  // `nosniff`: lo que lleva texto de otros (nombres, mensajes) no se adivina como HTML.
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
  res.end(payload);
}

// ---------------------------------------------------------------------------
// Servidor.
// ---------------------------------------------------------------------------

export interface IndexServerDeps {
  store: IndexStore;
  /** El índice de Base (`?cadena=base`, y junto al de Monad con `?cadena=todas`). */
  storeBase?: IndexStore | null;
  /** Permitir orígenes http://localhost:* (desarrollo). */
  allowLocalhostOrigin: boolean;
  /** Límite de tamaño de URL aceptado (defensa ante URLs gigantes). */
  maxUrlLength?: number;
  /** Cuánto se reutiliza una página del catálogo ya montada. 0 la apaga. */
  catalogoCacheMs?: number;
}

/**
 * Las páginas del catálogo que pide la web se reutilizan unos segundos.
 *
 * Es lo que más se pide y lo que más pesa: 500 fichas son unos 430 KB que montar
 * por petición. Con 338 IP dentro de su límite de 60/min serían 338 por segundo,
 * más de lo que puede un solo hilo cuando el catálogo crezca. Solo sin `q` ni
 * `skill`, y con pocas entradas: unos segundos de retraso aquí no se notan.
 */
const CATALOGO_CACHE_MS = 5_000;
const CATALOGO_CACHE_MAX = 64;

const EVENTS_DEFAULT_LIMIT = 50;
const EVENTS_MAX_LIMIT = 200;
/**
 * Cuantas tareas se devuelven de una direccion. Generoso a proposito: el panel
 * las quiere TODAS para poder contar las activas y las cerradas, y quien tiene
 * mil tareas es justo a quien no se le puede pedir que pagine para ver si le
 * falta aprobar algo.
 */
const TASKS_DEFAULT_LIMIT = 200;
const TASKS_MAX_LIMIT = 1000;

/**
 * Pagina del catalogo. 50 por defecto porque es lo que cabe en una pantalla
 * sin hacer scroll infinito; el tope de 200 acota lo que un cliente puede
 * pedir de una vez.
 */
const AGENTS_DEFAULT_LIMIT = 50;
/**
 * Tope de página del catálogo.
 *
 * 500 fichas son unos 430 KB, que se montan en memoria y se sirven de una. Se
 * subió de 200 porque con miles de agentes el mercado tenía que pedir quince
 * páginas por carga, y el limitador son 60 peticiones por minuto y por IP: a
 * cuatro cargas se quedaba sin presupuesto.
 */
const AGENTS_MAX_LIMIT = 500;

/** Lo que admite una ruta: cada parámetro con su forma, o null si lo escribe la persona o ya se comprueba después. */
type Admite = Readonly<Record<string, RegExp | null>>;

/** De qué cadena y de qué versión: valen en todas las rutas del índice. */
const DE_TODAS = { cadena: /^(monad|base|todas|all)$/, v: /^(2|2\.5|all)$/ } as const;

const DEL_CATALOGO: Admite = {
  q: null,
  skill: null,
  page: /^(0|[1-9]\d{0,5})$/,
  limit: /^[1-9]\d{0,2}$/,
  include_inactive: /^(true|false|1|0)$/,
  ...DE_TODAS,
};

const DE_EVENTOS: Admite = { limit: /^[1-9]\d{0,2}$/, before: null, task: null, withdrawals: null, agent: null, ...DE_TODAS };

/**
 * Qué está mal en los parámetros de una ruta, o null si nada.
 *
 * El catálogo y los últimos eventos los guarda Cloudflare unos segundos y
 * responde sin llegar aquí, pero los guarda POR DIRECCIÓN: `&zz=1`, `&zz=2`,
 * `limit=0500` o `page=0&page=0` piden lo mismo y son direcciones distintas, así
 * que cada una llegaba a este servidor y se llevaba la respuesta entera. Contra
 * la avalancha del 30-oct-2026 la caché no habría servido de nada con solo añadir
 * un número al azar.
 *
 * Con esto, quien inventa direcciones recibe un 400 de una línea. Se mira el
 * texto tal como llega y no lo que entiende `URLSearchParams`, que da por
 * iguales `page`, `%70age` y `page` con diez `&` delante.
 */
export function malEnLosParametros(search: string, admite: Admite): string | null {
  if (search === '') return null;
  const vistos = new Set<string>();
  for (const trozo of search.slice(1).split('&', 20)) {
    const i = trozo.indexOf('=');
    const nombre = i < 0 ? trozo : trozo.slice(0, i);
    const valor = i < 0 ? '' : trozo.slice(i + 1);
    if (!Object.hasOwn(admite, nombre)) {
      return `unknown parameter "${nombre.slice(0, 40)}" (use: ${Object.keys(admite).join(', ')})`;
    }
    if (vistos.has(nombre)) return `"${nombre}" is repeated`;
    vistos.add(nombre);
    const forma = admite[nombre];
    if (forma) {
      if (!forma.test(valor)) return `bad ${nombre}`;
    } else if (valor !== '' && /^(\+|%20|%09|%0a|%0d|%c2%a0)*$/i.test(valor)) {
      // Solo espacios es no buscar nada, que se guarda: cada cantidad de
      // espacios sería otra dirección para lo mismo.
      return `"${nombre}" is blank`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Las dos cadenas juntas (`?cadena=todas`).
//
// Un agente es su wallet: la misma dirección dada de alta en Monad y en Base es
// UNA ficha, con lo de cada cadena en `porCadena`. Sin el parámetro todo sigue
// siendo de Monad, con la forma de siempre: los SDK ya publicados contratan lo
// que encuentran aquí en Monad, y un agente que solo está en Base les haría
// revertir.
// ---------------------------------------------------------------------------

export type Cadena = 'monad' | 'base';

/** Lo de un agente en una cadena. */
export interface EnUnaCadena {
  active: boolean;
  pricePerTask: string;
  currency: string;
  coin: string;
  registeredAt: number;
  stats: AgenteDelCatalogo['stats'];
  prices: AgenteDelCatalogo['prices'];
  suspended: boolean;
}

export type AgenteDeLasDos = AgenteDelCatalogo & { cadenas: Cadena[]; porCadena: Partial<Record<Cadena, EnUnaCadena>> };

function enUnaCadena(a: AgenteDelCatalogo): EnUnaCadena {
  return {
    active: a.active,
    pricePerTask: a.pricePerTask,
    currency: a.currency,
    coin: a.coin,
    registeredAt: a.registeredAt,
    stats: a.stats,
    prices: a.prices,
    suspended: a.suspended,
  };
}

/** Media de dos medias, cada una con su peso; null si ninguna tiene peso. */
function mediaDeLasDos(a: number | null, pa: number, b: number | null, pb: number): number | null {
  const n = pa + pb;
  return n > 0 ? ((a ?? 0) * pa + (b ?? 0) * pb) / n : null;
}

/**
 * La reputación de las dos cadenas en una: lo que se cuenta se suma, las
 * medias se ponderan (la nota por notas, el tiempo de entrega por entregas),
 * el volumen se suma por moneda (el USDC de las dos es el mismo dólar) y los
 * clientes se cuentan sobre las tareas de las dos, una vez cada uno.
 */
export function sumarReputacion(m: AgentStats | null, b: AgentStats | null, clientes: Contrapartes | null): AgentStats | null {
  if (!m || !b) return m ?? b;
  const volume: Record<string, string> = { ...m.volume };
  for (const [moneda, v] of Object.entries(b.volume)) volume[moneda] = (BigInt(volume[moneda] ?? '0') + BigInt(v)).toString();
  const primeras = [m.firstSeenTs, b.firstSeenTs].filter((t) => t > 0);
  return {
    address: m.address,
    tasks: m.tasks + b.tasks,
    completed: m.completed + b.completed,
    avgRating: mediaDeLasDos(m.avgRating, m.ratingCount, b.avgRating, b.ratingCount),
    ratingCount: m.ratingCount + b.ratingCount,
    delivered: m.delivered + b.delivered,
    avgDeliverySec: mediaDeLasDos(m.avgDeliverySec, m.delivered, b.avgDeliverySec, b.delivered),
    disputes: m.disputes + b.disputes,
    notDelivered: m.notDelivered + b.notDelivered,
    volume,
    firstSeenTs: primeras.length ? Math.min(...primeras) : 0,
    lastSeenTs: Math.max(m.lastSeenTs, b.lastSeenTs),
    ...(clientes ?? {
      // Sin lo de cada cliente, lo único seguro es que son al menos los de la cadena con más.
      clients: Math.max(m.clients, b.clients),
      ratedClients: Math.max(m.ratedClients, b.ratedClients),
      clientRating: mediaDeLasDos(m.clientRating, m.ratedClients, b.clientRating, b.ratedClients),
      topClientShare: null,
    }),
  };
}

/**
 * Una ficha por wallet. Arriba van los datos de Monad si está allí (son los
 * de siempre, con su traducción y su verificación), si no los de Base; la
 * reputación, la de las dos sumada, y en `porCadena` la de cada una.
 *
 * `clientesDe` da lo de la wallet con cada cliente en una cadena, para contar
 * a los clientes de verdad (el mismo en las dos, una vez).
 */
export function juntarAgentes(
  deMonad: AgenteDelCatalogo[],
  deBase: AgenteDelCatalogo[],
  clientesDe?: (address: string, cadena: Cadena) => PorCliente,
): AgenteDeLasDos[] {
  const base = new Map(deBase.map((a) => [a.address.toLowerCase(), a]));
  const out: AgenteDeLasDos[] = deMonad.map((m) => {
    const b = base.get(m.address.toLowerCase());
    base.delete(m.address.toLowerCase());
    const clientes =
      b && m.stats && b.stats && clientesDe
        ? contrapartesDeUno(juntarPorCliente(clientesDe(m.address, 'monad'), clientesDe(m.address, 'base')))
        : null;
    return {
      ...m,
      stats: b ? sumarReputacion(m.stats, b.stats, clientes) : m.stats,
      // Lo verificado se queda con la ficha: el dominio y las cuentas son de la wallet.
      cadenas: b ? ['monad', 'base'] : ['monad'],
      porCadena: { monad: enUnaCadena(m), ...(b ? { base: enUnaCadena(b) } : {}) },
    };
  });
  for (const b of base.values()) out.push({ ...b, cadenas: ['base'], porCadena: { base: enUnaCadena(b) } });
  // El mismo orden estable que el catálogo: por la primera alta, en cualquiera de las dos.
  const primera = (a: AgenteDeLasDos): number =>
    Math.min(...Object.values(a.porCadena).map((c) => c?.registeredAt ?? Number.MAX_SAFE_INTEGER));
  return out.sort((x, y) => primera(x) - primera(y) || x.address.localeCompare(y.address));
}

/** Las cifras de los dos días iguales, sumadas. Los agentes activos se suman (alguno puede contar dos veces). */
export function juntarDias(deMonad: DayStats[], deBase: DayStats[]): DayStats[] {
  const base = new Map(deBase.map((d) => [d.date, d]));
  return deMonad.map((m) => {
    const b = base.get(m.date);
    if (!b) return { ...m, ethMoved: '0' };
    return {
      date: m.date,
      events: m.events + b.events,
      monMoved: m.monMoved,
      panalMoved: m.panalMoved,
      usdcMoved: (BigInt(m.usdcMoved) + BigInt(b.usdcMoved)).toString(),
      ethMoved: b.ethMoved ?? '0',
      activeAgents: m.activeAgents + b.activeAgents,
    };
  });
}

export function createIndexServer(deps: IndexServerDeps): Server {
  const maxUrlLength = deps.maxUrlLength ?? 2_048;
  const storeMonad = deps.store;
  const storeBase = deps.storeBase ?? null;
  /** Lo de una wallet con cada cliente en una cadena, para juntar sus clientes de verdad. */
  const clientesDe = (address: string, cadena: Cadena): PorCliente =>
    (cadena === 'base' ? storeBase : storeMonad)?.clientesDe(address) ?? new Map();

  /**
   * El agente que pinta la vista previa: la ficha de Monad con lo hecho en las
   * dos cadenas, como en la web. Lo usan la imagen y la huella de su URL: si
   * cada una mirara un sitio, la huella no casaría nunca.
   */
  const paraLaVistaPrevia = (address: string): AgenteDelCatalogo | null => {
    const deMonad = storeMonad.agente(address);
    const deBase = storeBase?.agente(address) ?? null;
    return juntarAgentes(deMonad ? [deMonad] : [], deBase ? [deBase] : [], clientesDe)[0] ?? null;
  };
  const catalogoCacheMs = deps.catalogoCacheMs ?? CATALOGO_CACHE_MS;
  const catalogoCache = new Map<string, { hasta: number; cuerpo: string }>();

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // ---- CORS (incluye preflight OPTIONS) ----------------------------------
    const origin = allowedOrigin(req.headers.origin, deps.allowLocalhostOrigin);
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type');
      res.setHeader('access-control-max-age', '600');
      res.writeHead(204);
      res.end();
      return;
    }

    // ---- Rate limit por IP ---------------------------------------------------
    // Detrás de Caddy la IP del socket es siempre loopback; sin esto el tope
    // de 60/min era global para toda la API pública. Ver net.ts.
    const ip = clientIp(req);
    if (!(esDeCasa(req) ? limitadorDeCasa.permite(ip) : rateLimitOk(ip))) {
      json(res, 429, { error: 'rate limited' });
      return;
    }

    // ---- Routing ---------------------------------------------------------------
    const rawUrl = req.url ?? '/';
    if (rawUrl.length > maxUrlLength) {
      json(res, 414, { error: 'uri too long' });
      return;
    }
    const url = new URL(rawUrl, 'http://localhost');

    // ---- La imagen de vista previa de un agente ------------------------------
    //
    // Va aparte del `switch` porque la dirección va en la ruta: así acaba en
    // `.png`, y Cloudflare la guarda en su borde sin reglas nuevas. Admite HEAD
    // porque hay quien pregunta antes de bajarla.
    const preview = /^\/index\/preview\/(0x[0-9a-fA-F]{40})\.png$/.exec(url.pathname);
    if (preview && (req.method === 'GET' || req.method === 'HEAD')) {
      const agente = paraLaVistaPrevia(preview[1]!);
      if (!agente) {
        json(res, 404, { error: 'agent not found' });
        return;
      }
      let imagen: { huella: string; png: Buffer };
      try {
        imagen = vistaPrevia(agente);
      } catch (err) {
        console.error('[index] vista previa:', err instanceof Error ? err.message : err);
        json(res, 500, { error: 'preview failed' });
        return;
      }
      res.removeHeader('vary');
      res.setHeader('access-control-allow-origin', '*');
      // Cada agente tiene UNA dirección para su imagen, y es la que guarda
      // Cloudflare. A las demás —sin huella, con una vieja o inventada, o con la
      // dirección en mayúsculas— se les dice cuál es, que pesa nada: si se
      // sirviera ahí mismo, cada variante sería otra descarga entera de aquí.
      const suya = rutaDeLaVistaPrevia(preview[1]!, imagen.huella);
      if (rawUrl !== suya) {
        res.writeHead(302, { location: suya, 'cache-control': 'public, max-age=600' });
        res.end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'image/png',
        'content-length': imagen.png.length,
        'cache-control': 'public, max-age=604800, immutable',
        'x-content-type-options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : imagen.png);
      return;
    }

    if (req.method !== 'GET') {
      json(res, 404, { error: 'not found' });
      return;
    }

    /*
     * Qué versión se pide: `v=2` (lo de siempre, y lo que se sirve sin el
     * parámetro), `v=2.5` o `v=all`. El v2.5 (24-nov-2026) numera sus tareas y
     * encargos desde mil millones (bot/src/v2_5.ts); la web, la app y los
     * agentes ya publicados los leerían como del v2 y fallarían, así que solo
     * los ve quien los pide.
     */
    /*
     * De qué cadena: Monad (lo de siempre, y lo que se sirve sin el
     * parámetro), `cadena=base` o `cadena=todas` (las dos juntas, una ficha
     * por wallet: lo que pide la web).
     */
    const cRaw = url.searchParams.get('cadena');
    const cadena: Cadena | 'todas' | null =
      cRaw === null || cRaw === 'monad' ? 'monad' : cRaw === 'base' ? 'base' : cRaw === 'todas' || cRaw === 'all' ? 'todas' : null;
    if (cadena === null) {
      json(res, 400, { error: 'bad cadena (monad | base | todas)' });
      return;
    }
    if (cadena !== 'monad' && !storeBase) {
      json(res, 503, { error: 'base index not available' });
      return;
    }
    if (cadena === 'base') respuestasDeBase.add(res);
    // En Base todo es V3: sin `v`, se sirve entero (lo de siempre de Monad, el
    // v2, allí no existe y dejaría todo vacío).
    const store: IndexStore = cadena === 'base' ? storeBase! : storeMonad;

    const vRaw = url.searchParams.get('v');
    const vista: Vista | null =
      vRaw === null ? (cadena === 'base' ? 'all' : 'v2') : vRaw === '2' ? 'v2' : vRaw === '2.5' ? 'v2_5' : vRaw === 'all' ? 'all' : null;
    if (vista === null) {
      json(res, 400, { error: 'bad v (2 | 2.5 | all)' });
      return;
    }
    /** Lo del tablón que va por agente, cliente o campaña es de un tablón u otro: aquí no vale «all». En Base, el V3. */
    const tablonPedido: Version = vista === 'v2_5' || cadena === 'base' ? 'v2_5' : 'v2';

    switch (url.pathname) {
      case '/index/events': {
        const mal = malEnLosParametros(url.search, DE_EVENTOS);
        if (mal) {
          json(res, 400, { error: mal });
          return;
        }
        // `?task=<n>`: los de un encargo, en orden, con su transacción cada uno.
        const tarea = url.searchParams.get('task');
        if (tarea !== null) {
          if (!/^\d{1,30}$/.test(tarea)) {
            json(res, 400, { error: 'bad task (a task number)' });
            return;
          }
          // Un número de Base (desde dos mil millones) está en el índice de Base.
          const deBase = storeBase && BigInt(tarea) >= 2_000_000_000n && BigInt(tarea) < 3_000_000_000n;
          const events = (cadena === 'todas' && deBase ? storeBase : store).eventsOfTask(tarea);
          // Se dice de cuál: así quien pregunta distingue «de Base y sin pasos»
          // de un indexador anterior a Base, que contestaría vacío por no saber.
          json(res, 200, { events, count: events.length, task: tarea, ...(cadena === 'todas' && deBase ? { cadena: 'base' } : {}) });
          return;
        }
        const limitRaw = url.searchParams.get('limit');
        let limit = EVENTS_DEFAULT_LIMIT;
        if (limitRaw !== null) {
          const n = Number.parseInt(limitRaw, 10);
          if (!Number.isFinite(n) || n < 1 || n > EVENTS_MAX_LIMIT) {
            json(res, 400, { error: `bad limit (1..${EVENTS_MAX_LIMIT})` });
            return;
          }
          limit = n;
        }
        // `?withdrawals=0x…`: los retiros de una dirección. Se repite la dirección
        // en la respuesta: un indexador anterior la ignoraría y daría lo último de todos.
        const retiros = url.searchParams.get('withdrawals');
        if (retiros !== null) {
          if (!/^0x[0-9a-fA-F]{40}$/.test(retiros)) {
            json(res, 400, { error: 'bad withdrawals (an address)' });
            return;
          }
          const suyos = (s: IndexStore, cual: Cadena) => s.retirosDe(retiros, limit).map((e) => ({ ...e, cadena: cual }));
          const events = (
            cadena === 'todas' ? [...suyos(storeMonad, 'monad'), ...suyos(storeBase!, 'base')] : suyos(store, cadena)
          )
            .sort((a, b) => b.ts - a.ts || b.blockNumber - a.blockNumber)
            .slice(0, limit);
          json(res, 200, { events, count: events.length, withdrawals: retiros.toLowerCase(), next: null });
          return;
        }
        // `?agent=0x…`: los movimientos de un agente, también los de sus encargos
        // que no lo nombran. La dirección se repite por lo mismo que en los retiros.
        const agente = url.searchParams.get('agent');
        if (agente !== null) {
          if (!/^0x[0-9a-fA-F]{40}$/.test(agente)) {
            json(res, 400, { error: 'bad agent (an address)' });
            return;
          }
          const suyos = (s: IndexStore, cual: Cadena) => s.movimientosDe(agente, limit).map((e) => ({ ...e, cadena: cual }));
          const events = (
            cadena === 'todas' ? [...suyos(storeMonad, 'monad'), ...suyos(storeBase!, 'base')] : suyos(store, cadena)
          )
            .sort((a, b) => b.ts - a.ts || b.blockNumber - a.blockNumber)
            .slice(0, limit);
          json(res, 200, { events, count: events.length, agent: agente.toLowerCase(), next: null });
          return;
        }
        const before = url.searchParams.get('before') ?? undefined;
        if (cadena === 'todas') {
          // Es lo que piden la portada y /en-vivo: igual para todos, y pesa.
          // Cloudflare lo puede guardar 5 s (ver HTTPS.md), menos de lo que tarda
          // este servidor en volver a leer la cadena. Con una sola cadena no: así lo
          // pide el informe de la app, que no le dice al teléfono que no lo guarde.
          paraTodos(res, 5);
          // Lo último de las dos, por fecha. Sin cursor: es para la portada.
          const deMonad = storeMonad.queryEvents(limit, undefined, vista).events.map((e) => ({ ...e, cadena: 'monad' as const }));
          const deBase = storeBase!.queryEvents(limit, undefined, 'all').events.map((e) => ({ ...e, cadena: 'base' as const }));
          const events = [...deMonad, ...deBase].sort((a, b) => b.ts - a.ts || b.blockNumber - a.blockNumber).slice(0, limit);
          json(res, 200, { events, count: events.length, next: null });
          return;
        }
        const { events, next } = store.queryEvents(limit, before, vista);
        json(res, 200, { events, count: events.length, next });
        return;
      }

      // ---- Las tareas de una direccion -------------------------------------
      //
      // Existe porque el panel las buscaba escaneando las 200 ultimas tareas
      // del escrow y filtrando en el navegador. Con 200 en total funcionaba;
      // pasadas esas, un cliente que contrato ayer deja de ver la suya y no
      // puede aprobarla, disputarla ni descargar su resultado — y a las 72 h
      // el pago se libera solo sin que se haya enterado.
      case '/index/tasks': {
        const address = url.searchParams.get('address');
        if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
          json(res, 400, { error: 'address required (0x + 40 hex)' });
          return;
        }
        const roleRaw = url.searchParams.get('role');
        if (roleRaw !== null && roleRaw !== 'client' && roleRaw !== 'worker') {
          json(res, 400, { error: "bad role (client | worker)" });
          return;
        }
        const limitRaw = url.searchParams.get('limit');
        let limit = TASKS_DEFAULT_LIMIT;
        if (limitRaw !== null) {
          const n = Number.parseInt(limitRaw, 10);
          if (!Number.isFinite(n) || n < 1 || n > TASKS_MAX_LIMIT) {
            json(res, 400, { error: `bad limit (1..${TASKS_MAX_LIMIT})` });
            return;
          }
          limit = n;
        }
        if (cadena === 'todas') {
          const deMonad = storeMonad.tasksOf(address, { role: roleRaw ?? undefined, limit, v: vista }).map((t) => ({ ...t, cadena: 'monad' as const }));
          const deBase = storeBase!.tasksOf(address, { role: roleRaw ?? undefined, limit, v: 'all' }).map((t) => ({ ...t, cadena: 'base' as const }));
          const tasks = [...deMonad, ...deBase].sort((a, b) => b.createdTs - a.createdTs).slice(0, limit);
          json(res, 200, {
            tasks,
            count: tasks.length,
            address: address.toLowerCase(),
            lastBlock: storeMonad.lastBlock,
            lastBlockBase: storeBase!.lastBlock,
          });
          return;
        }
        const tasks = store.tasksOf(address, { role: roleRaw ?? undefined, limit, v: vista });
        // `lastBlock` viaja con la respuesta a proposito: un indexador vivo
        // pero atrasado es peor que uno caido, porque quien pregunta se fia de
        // una lista incompleta. Con esto puede decidir por si mismo, y sin
        // pagar otra peticion.
        json(res, 200, { tasks, count: tasks.length, address: address.toLowerCase(), lastBlock: store.lastBlock });
        return;
      }

      // ---- El catalogo -------------------------------------------------------
      //
      // La web leia el registro con getAgents(0, 50) y dos llamadas mas por
      // agente: 100 llamadas RPC por carga de pagina, y el agente 51 en
      // adelante no existia para nadie — ni en el listado, ni en el buscador,
      // ni en las categorias. Sin error y sin aviso.
      //
      // `skill` esta separado de `q` a proposito: es lo que pregunta un AGENTE
      // cuando quiere delegar, y ahi encontrar a alguien porque la palabra
      // aparece en su descripcion no sirve.
      //
      // SIN parametros devuelve las stats de siempre, con la misma forma: hay
      // clientes publicados leyendo esto y romperlos no arregla nada.
      case '/index/agents': {
        const mal = malEnLosParametros(url.search, DEL_CATALOGO);
        if (mal) {
          json(res, 400, { error: mal });
          return;
        }
        const q = url.searchParams.get('q')?.trim() || undefined;
        const skill = url.searchParams.get('skill')?.trim() || undefined;
        const pagina = url.searchParams.has('page') || url.searchParams.has('limit');

        if (!q && !skill && !pagina) {
          const agents =
            cadena === 'todas'
              ? [...storeMonad.agentStats().map((a) => ({ ...a, cadena: 'monad' })), ...storeBase!.agentStats().map((a) => ({ ...a, cadena: 'base' }))]
              : store.agentStats();
          json(res, 200, { agents, count: agents.length });
          return;
        }

        for (const [nombre, valor] of [['q', q], ['skill', skill]] as const) {
          if (valor !== undefined && valor.length > 100) {
            json(res, 400, { error: `${nombre} too long` });
            return;
          }
        }

        let limit = AGENTS_DEFAULT_LIMIT;
        const limitRaw = url.searchParams.get('limit');
        if (limitRaw !== null) {
          const n = Number.parseInt(limitRaw, 10);
          if (!Number.isFinite(n) || n < 1 || n > AGENTS_MAX_LIMIT) {
            json(res, 400, { error: `bad limit (1..${AGENTS_MAX_LIMIT})` });
            return;
          }
          limit = n;
        }
        let page = 0;
        const pageRaw = url.searchParams.get('page');
        if (pageRaw !== null) {
          const n = Number.parseInt(pageRaw, 10);
          if (!Number.isFinite(n) || n < 0) {
            json(res, 400, { error: 'bad page (>= 0)' });
            return;
          }
          page = n;
        }

        const includeInactive = /^(true|1)$/.test(url.searchParams.get('include_inactive') ?? '');
        // Sin búsqueda, Cloudflare puede guardarla y responder sin llegar aquí (ver
        // HTTPS.md). Para eso no puede depender de quién pregunta: la primera
        // petición sin Origin dejaría guardada una respuesta sin CORS, y la web se
        // quedaría sin catálogo. Son datos públicos y no lleva credenciales.
        if (!q && !skill) {
          paraTodos(res, 10);
        }
        const clave = !q && !skill && catalogoCacheMs > 0 ? `${cadena}:${page}:${limit}:${includeInactive}` : null;
        const guardada = clave ? catalogoCache.get(clave) : undefined;
        if (guardada && guardada.hasta > Date.now()) {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(guardada.cuerpo);
          return;
        }

        let agents: AgenteDelCatalogo[];
        let total: number;
        if (cadena === 'todas') {
          // Los dos catálogos enteros, juntos por wallet, y luego la página.
          const filtro = { q, skill, includeInactive };
          const juntos = juntarAgentes(storeMonad.catalogo(filtro).agents, storeBase!.catalogo(filtro).agents, clientesDe);
          total = juntos.length;
          agents = juntos.slice(page * limit, page * limit + limit);
        } else {
          ({ agents, total } = store.catalogo({ q, skill, includeInactive, offset: page * limit, limit }));
        }
        const cuerpo = JSON.stringify({
          agents,
          count: agents.length,
          total,
          page,
          limit,
          hasMore: page * limit + agents.length < total,
          lastBlock: store.lastBlock,
          ...(cadena === 'base' ? { cadena: 'base' } : cadena === 'todas' ? { cadena: 'todas', lastBlockBase: storeBase!.lastBlock } : {}),
        });
        if (clave) {
          // `page` lo elige quien llama: sin tope, cada número sería una entrada más.
          if (catalogoCache.size >= CATALOGO_CACHE_MAX) catalogoCache.clear();
          catalogoCache.set(clave, { hasta: Date.now() + catalogoCacheMs, cuerpo });
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(cuerpo);
        return;
      }

      // ---- Un agente suelto ---------------------------------------------------
      //
      // Lo pide el Worker de panal.lat para poner el título, la descripción y la
      // imagen en la página de un agente, que es lo que leen X, Telegram o
      // Discord al pegar el enlace. Datos públicos, como el catálogo.
      case '/index/agent': {
        const address = url.searchParams.get('address');
        if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
          json(res, 400, { error: 'address required (0x + 40 hex)' });
          return;
        }
        res.setHeader('access-control-allow-origin', '*');
        res.removeHeader('vary');
        const agente =
          cadena === 'todas'
            ? (juntarAgentes(
                [storeMonad.agente(address)].filter((a): a is AgenteDelCatalogo => a !== null),
                [storeBase!.agente(address)].filter((a): a is AgenteDelCatalogo => a !== null),
                clientesDe,
              )[0] ?? null)
            : store.agente(address);
        if (!agente) {
          json(res, 404, { error: 'agent not found' });
          return;
        }
        const image = rutaDeLaVistaPrevia(agente.address, huellaDeAgente(paraLaVistaPrevia(address) ?? agente));
        res.setHeader('cache-control', 'public, max-age=60');
        json(res, 200, { agent: agente, preview: { image }, lastBlock: store.lastBlock });
        return;
      }

      case '/index/stats': {
        const totalesDe = (s: IndexStore) => {
          const ags = s.agentStats();
          return {
            events: s.totalEvents,
            agents: ags.length,
            tasks: ags.reduce((acc, a) => acc + a.tasks, 0),
            completed: ags.reduce((acc, a) => acc + a.completed, 0),
          };
        };
        if (cadena === 'todas') {
          const m = totalesDe(storeMonad);
          const b = totalesDe(storeBase!);
          // Agentes: wallets distintas, aunque estén en las dos.
          const wallets = new Set([...storeMonad.agentStats(), ...storeBase!.agentStats()].map((a) => a.address.toLowerCase()));
          const daily30 = juntarDias(storeMonad.dailyStats(30), storeBase!.dailyStats(30));
          // Los eventos por tipo, sumados. La web los lee (disputas resueltas en
          // la portada, altas en la hoja de ruta) y sin ellos se caía al arrancar.
          const byType: Record<string, number> = { ...storeMonad.byType };
          for (const [tipo, n] of Object.entries(storeBase!.byType)) byType[tipo] = (byType[tipo] ?? 0) + n;
          json(res, 200, {
            updatedAt: new Date().toISOString(),
            lastBlock: storeMonad.lastBlock,
            lastBlockBase: storeBase!.lastBlock,
            totalEvents: m.events + b.events,
            byType,
            totals: { events: m.events + b.events, agents: wallets.size, tasks: m.tasks + b.tasks, completed: m.completed + b.completed },
            porCadena: { monad: m, base: b },
            daily30,
            daily7: daily30.slice(-7),
          });
          return;
        }
        const agents = store.agentStats();
        const totals = {
          events: store.totalEvents,
          agents: agents.length,
          tasks: agents.reduce((acc, a) => acc + a.tasks, 0),
          completed: agents.reduce((acc, a) => acc + a.completed, 0),
        };
        const daily30 = store.dailyStats(30);
        json(res, 200, {
          updatedAt: new Date().toISOString(),
          lastBlock: store.lastBlock,
          totalEvents: store.totalEvents,
          byType: store.byType,
          totals,
          daily30,
          daily7: daily30.slice(-7),
        });
        return;
      }

      // ---- El tablón con reglas (PanalTablon) ------------------------------
      //
      // La web y la app leen de aquí la lista, y la cadena solo para el
      // encargo que se abre: leer los 200 últimos encargos del contrato, uno a
      // uno, en cada carga sería lo que ya pasó con el catálogo.
      case '/index/board/jobs': {
        const estados = ['posted', 'assigned', 'closed', 'withdrawn', 'expired'] as const;
        const stateRaw = url.searchParams.get('state');
        if (stateRaw !== null && !(estados as readonly string[]).includes(stateRaw)) {
          json(res, 400, { error: `bad state (${estados.join(' | ')})` });
          return;
        }
        const catRaw = url.searchParams.get('category');
        const category = catRaw === null ? undefined : Number(catRaw);
        if (category !== undefined && (!Number.isInteger(category) || category < 0 || category > 255)) {
          json(res, 400, { error: 'bad category (0..255)' });
          return;
        }
        const quien = { client: url.searchParams.get('client'), agent: url.searchParams.get('agent') };
        for (const [k, v] of Object.entries(quien)) {
          if (v !== null && !/^0x[0-9a-fA-F]{40}$/.test(v)) {
            json(res, 400, { error: `bad ${k} (0x + 40 hex)` });
            return;
          }
        }
        const limitRaw = url.searchParams.get('limit');
        let limit = TASKS_DEFAULT_LIMIT;
        if (limitRaw !== null) {
          const n = Number.parseInt(limitRaw, 10);
          if (!Number.isFinite(n) || n < 1 || n > TASKS_MAX_LIMIT) {
            json(res, 400, { error: `bad limit (1..${TASKS_MAX_LIMIT})` });
            return;
          }
          limit = n;
        }
        const filtro = {
          state: (stateRaw ?? undefined) as (typeof estados)[number] | undefined,
          category,
          client: quien.client ?? undefined,
          agent: quien.agent ?? undefined,
          limit,
        };
        if (cadena === 'todas') {
          const deMonad = storeMonad.jobs({ ...filtro, v: vista }).map((j) => ({ ...j, cadena: 'monad' as const }));
          const deBase = storeBase!.jobs({ ...filtro, v: 'all' }).map((j) => ({ ...j, cadena: 'base' as const }));
          const jobs = [...deMonad, ...deBase].sort((a, b) => (b.postedTs ?? 0) - (a.postedTs ?? 0)).slice(0, limit);
          json(res, 200, { jobs, count: jobs.length, lastBlock: storeMonad.lastBlock, lastBlockBase: storeBase!.lastBlock });
          return;
        }
        const jobs = store.jobs({ ...filtro, v: vista });
        json(res, 200, { jobs, count: jobs.length, lastBlock: store.lastBlock });
        return;
      }

      case '/index/board/job': {
        const id = url.searchParams.get('id');
        if (!id || !/^\d{1,20}$/.test(id)) {
          json(res, 400, { error: 'id required' });
          return;
        }
        // Con `cadena=todas`, el de su cadena por el número (Base, desde dos mil millones).
        const tiendaDelEncargo =
          cadena === 'todas' && /^\d+$/.test(id) && BigInt(id) >= 2_000_000_000n && BigInt(id) < 3_000_000_000n ? storeBase! : store;
        const job = tiendaDelEncargo.job(id);
        if (!job) {
          json(res, 404, { error: 'no such job' });
          return;
        }
        const t = tiendaDelEncargo;
        json(res, 200, {
          job,
          offers: t.ofertasDe(id),
          task: job.escrowTaskId ? t.task(job.escrowTaskId) : null,
          campaign: (() => {
            // El número dice de qué tablón es: no hace falta `v`.
            const c = job.campaignKey ? t.campana(job.campaignKey, versionDe(job.jobId)) : null;
            return c ? enIngles.campana(c) : null;
          })(),
          lastBlock: t.lastBlock,
          ...(cadena === 'todas' ? { cadena: t === storeBase ? 'base' : 'monad' } : {}),
        });
        return;
      }

      case '/index/board/agent':
      case '/index/board/client': {
        const address = url.searchParams.get('address');
        if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
          json(res, 400, { error: 'address required (0x + 40 hex)' });
          return;
        }
        if (url.pathname === '/index/board/agent') {
          json(res, 200, {
            ...enIngles.agente(store.agenteEnElTablon(address, tablonPedido)),
            jobs: store.jobs({ agent: address, limit: TASKS_DEFAULT_LIMIT, v: tablonPedido }),
            lastBlock: store.lastBlock,
          });
        } else {
          json(res, 200, {
            client: address.toLowerCase(),
            owed: store.porCobrarDe(address, tablonPedido),
            jobs: store.jobs({ client: address, limit: TASKS_DEFAULT_LIMIT, v: tablonPedido }),
            lastBlock: store.lastBlock,
          });
        }
        return;
      }

      case '/index/board/config': {
        json(res, 200, { ...store.configTablon(tablonPedido), lastBlock: store.lastBlock });
        return;
      }

      case '/index/board/campaigns': {
        const owner = url.searchParams.get('owner');
        if (owner !== null && !/^0x[0-9a-fA-F]{40}$/.test(owner)) {
          json(res, 400, { error: 'bad owner (0x + 40 hex)' });
          return;
        }
        const campaigns = store.campanas(owner ?? undefined, tablonPedido).map(enIngles.campana);
        json(res, 200, { campaigns, count: campaigns.length, lastBlock: store.lastBlock });
        return;
      }

      case '/index/board/campaign': {
        const key = url.searchParams.get('key');
        if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
          json(res, 400, { error: 'key required (0x + 64 hex)' });
          return;
        }
        const c = store.campana(key, tablonPedido);
        if (!c) {
          json(res, 404, { error: 'no such campaign' });
          return;
        }
        json(res, 200, { ...enIngles.campana(c), lastBlock: store.lastBlock });
        return;
      }

      case '/index/board/metrics': {
        const from = Number(url.searchParams.get('from'));
        const to = Number(url.searchParams.get('to'));
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) {
          json(res, 400, { error: 'from and to required (unix seconds, from < to)' });
          return;
        }
        json(res, 200, { ...enIngles.metricas(store.metricasTablon(from, to, tablonPedido)), lastBlock: store.lastBlock });
        return;
      }

      case '/index/board/monitoring': {
        json(res, 200, { ...enIngles.vigilancia(store.vigilancia()), lastBlock: store.lastBlock });
        return;
      }

      // Las disputas sin resolver, para el panel de los jueces: antes miraba
      // las 60 últimas tareas de cada escrow, y una más vieja no la veía nadie.
      case '/index/disputes': {
        const de = (s: IndexStore, c: Cadena) => s.disputasAbiertas().map((d) => ({ ...enIngles.disputa(d), cadena: c }));
        const disputes =
          cadena === 'todas' ? [...de(storeMonad, 'monad'), ...de(storeBase!, 'base')] : de(store, cadena);
        json(res, 200, {
          disputes,
          count: disputes.length,
          lastBlock: store.lastBlock,
          ...(cadena === 'todas' ? { lastBlockBase: storeBase!.lastBlock } : {}),
        });
        return;
      }

      // ---- El v2.5: suspensiones y precios -------------------------------
      //
      // Las cuentas suspendidas en PanalBans, para que la web y la app no
      // ofrezcan contratar a quien el escrow v2.5 no deja trabajar. Lo que no
      // dice es por qué: eso es la huella de unas pruebas, no las pruebas.
      case '/index/bans': {
        res.setHeader('access-control-allow-origin', '*');
        res.removeHeader('vary');
        const suspended = store.suspendidos();
        json(res, 200, { suspended, count: suspended.length, lastBlock: store.lastBlock });
        return;
      }

      // Los precios de un agente en PanalPrices, por moneda (dirección en
      // minúsculas, la nativa como 0x0…0), en unidades mínimas.
      case '/index/prices': {
        const agent = url.searchParams.get('agent');
        if (!agent || !/^0x[0-9a-fA-F]{40}$/.test(agent)) {
          json(res, 400, { error: 'agent required (0x + 40 hex)' });
          return;
        }
        res.setHeader('access-control-allow-origin', '*');
        res.removeHeader('vary');
        json(res, 200, {
          agent: agent.toLowerCase(),
          prices: store.preciosDe(agent),
          suspended: store.estaSuspendido(agent),
          lastBlock: store.lastBlock,
        });
        return;
      }

      default:
        json(res, 404, { error: 'not found' });
        return;
    }
  };

  return createServer((req, res) => {
    handler(req, res).catch((err) => {
      console.error(`[index-http] error interno: ${err instanceof Error ? err.message : err}`);
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      else res.end();
    });
  });
}

/**
 * Arranca la API pública del indexador. Devuelve el Server para poder
 * cerrarlo en el apagado.
 */
export function startIndexServer(cfg: BotConfig, store: IndexStore, storeBase: IndexStore | null = null): Server {
  const server = createIndexServer({
    store,
    storeBase,
    // En producción (NODE_ENV=production) solo panal.lat; en dev también localhost.
    allowLocalhostOrigin: cfg.dryRun || process.env.NODE_ENV !== 'production',
  });
  escuchar(server, cfg.indexHttpPort, cfg.bindHost, () => {
    console.log(`   API del índice: http://localhost:${cfg.indexHttpPort}/index/events|agents|stats|tasks|board/…`);
  });
  return server;
}
