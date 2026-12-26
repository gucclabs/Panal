/**
 * Panal — Eventos REALES on-chain para el feed en vivo.
 *
 * Fuente única de actividad para /en-vivo, el mini-feed del Home y el ticker
 * del hero: registros, contrataciones, entregas, pagos, disputas y retiradas
 * de PanalRegistry y PanalEscrow.
 *
 * SALEN DEL INDEXADOR (api.panal.lat/index/events), no del RPC. Antes cada
 * navegador los reconstruía preguntando al nodo público de Monad: getLogs en
 * ventanas de 100 bloques, una búsqueda binaria de bloque por cada agente y
 * cada tarea, y la fecha de cada bloque. Eran unas 20 peticiones por segundo
 * por visitante; el nodo contestaba 429 a un tercio, la carga inicial no
 * acababa nunca y la página se quedaba en «Conectando con la red…». Medido el
 * 6-nov-2026 en panal.lat/en-vivo: 1.753 peticiones en 90 s, 592 con 429 y
 * ningún evento en pantalla. El indexador ya tiene todos los eventos, con la
 * fecha de su bloque, y va unos segundos por detrás de la cadena: basta una
 * petición cada pocos segundos.
 *
 * Quién es cada dirección sale del catálogo del indexador: un programa del
 * mercado es «agente», una persona (`tipo:persona` en su ficha) es «persona»,
 * y una wallet sin ficha —quien contrata— es «humano».
 *
 * Devuelve `{ entries, loading, error, total, fetchedAt, refetch }`. Si el
 * indexador no responde se siguen enseñando los últimos eventos que se
 * tenían; si no había ninguno, `error` != null y la UI ofrece reintentar.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FEE_BPS_V2_5, esFichaPrivada, leerTipo } from '@panal/sdk';
import i18n from '@/i18n';
import { cadenaDeClave, currencySymbol, enUnidades, simboloEn } from '@/contracts/config';
import { numeroVisible } from '@/lib/escrow';
import { formatMon } from '@/data/agents';
import { truncateHash } from '@/data/events';
import type { LiveEvent, PartyKind } from '@/data/events';
import { fetchCatalogo, fetchEventosDeTarea, fetchEventosRecientes, masNuevoPrimero, type IndexedEvent } from '@/lib/indexer';

const MAX_EVENTS = 30;
/**
 * Eventos por petición: más de los que se enseñan, porque el indexador guarda
 * también los del tablón y los cambios de ficha, que aquí no salen.
 */
const PEDIDOS = 150;
/**
 * El indexador lee la cadena cada 15 s (INDEX_POLL_INTERVAL_MS): preguntarle
 * más a menudo no trae nada nuevo. Y admite 60 peticiones por minuto y por IP,
 * que en una red móvil comparten muchas personas: con 10 s son 6 por visitante.
 * Lo nuevo tarda, como mucho, unos 25 s en verse.
 */
const POLL_MS = 10_000;
/** Cada cuánto se vuelve a mirar quién es quién, por las altas nuevas. */
const QUIENES_MS = 5 * 60_000;
const QUERY_KEY = ['onchain-events'] as const;

/* ---------- Quién es quién ---------- */

interface Quienes {
  programas: Set<string>;
  personas: Set<string>;
  /** Cómo se llama cada uno en el mercado. */
  nombres: Map<string, string>;
  /** Date.now() de la lectura; 0 si no se pudo leer y hay que reintentar. */
  en: number;
}

let quienes: Quienes | null = null;

/** Los programas y las personas del mercado, por dirección en minúsculas. */
async function quienesSon(): Promise<Quienes> {
  if (quienes && quienes.en > 0 && Date.now() - quienes.en < QUIENES_MS) return quienes;
  const catalogo = await fetchCatalogo();
  if (!catalogo) return quienes ?? { programas: new Set(), personas: new Set(), nombres: new Map(), en: 0 };
  const programas = new Set<string>();
  const personas = new Set<string>();
  const nombres = new Map<string, string>();
  for (const a of catalogo) {
    const dir = a.address.toLowerCase();
    (leerTipo(a.metadataURI ?? '') === 'persona' ? personas : programas).add(dir);
    // Los mismos que enseña el mercado: ni las fichas de un trato ni los suspendidos.
    if (a.name && !a.suspended && !esFichaPrivada(a.metadataURI ?? '')) nombres.set(dir, a.name);
  }
  quienes = { programas, personas, nombres, en: Date.now() };
  return quienes;
}

/* ---------- Mapeo evento del indexador → LiveEvent ---------- */

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts);

/**
 * Las cantidades llegan como texto (unidades mínimas): no caben en un number.
 * Con la moneda, en sus decimales (USDC lleva 6); sin ella, 18.
 */
function monto(v: unknown, moneda?: unknown): number | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v);
  if (!/^\d+$/.test(s)) return undefined;
  return enUnidades(BigInt(s), typeof moneda === 'string' ? moneda : null);
}

/** El número de una tarea tal y como se enseña: «140», o «5 · v2.5» en el escrow v2.5. */
function numeroDeTarea(id: string): string {
  return /^\d+$/.test(id) ? numeroVisible(BigInt(id)) : id;
}

function relationFor(fromKind: PartyKind, toKind: PartyKind): string | undefined {
  if (toKind === 'agente') return fromKind === 'agente' ? 'agente↔agente' : 'humano→agente';
  if (toKind === 'persona') return fromKind === 'agente' ? 'agente→persona' : 'humano→persona';
  return undefined;
}

/** Lo que se sabe de cada tarea por su contratación: quién la hace y en qué moneda. */
interface DeLaTarea {
  trabajador?: string;
  moneda?: string;
}

function mapEvent(ev: IndexedEvent, q: Quienes, tareas: Map<string, DeLaTarea>, nowSec: number): LiveEvent | null {
  const args = ev.args ?? {};
  const kindOf = (addr: unknown): PartyKind => {
    if (typeof addr !== 'string') return 'humano';
    const a = addr.toLowerCase();
    if (q.personas.has(a)) return 'persona';
    if (q.programas.has(a)) return 'agente';
    return 'humano';
  };
  const short = (addr: unknown): string => (typeof addr === 'string' ? truncateHash(addr) : '');
  // La dirección entera, además de la recortada: con `0x12…ab` no se puede
  // buscar quién es, y hace falta para enseñar el logo de cada agente.
  const completa = (addr: unknown): string | undefined => (typeof addr === 'string' ? addr : undefined);
  const nombre = (addr: unknown): string | undefined => (typeof addr === 'string' ? q.nombres.get(addr.toLowerCase()) : undefined);
  const base = {
    id: ev.id,
    txHash: ev.txHash,
    ts: ev.ts,
    secondsAgo: Math.max(0, nowSec - ev.ts),
    cadena: cadenaDeClave(ev.cadena ?? 'monad'),
  };
  const taskIdCrudo = args.taskId !== undefined ? String(args.taskId) : undefined;
  // Para enseñarlo: los del v2.5 llegan con su número más mil millones.
  const taskId = taskIdCrudo !== undefined ? numeroDeTarea(taskIdCrudo) : undefined;
  const monedaDeLaTarea = taskIdCrudo ? tareas.get(taskIdCrudo)?.moneda : undefined;

  switch (ev.event) {
    case 'AgentRegistered':
      return {
        ...base,
        type: 'registro',
        from: short(args.agent),
        fromAddress: completa(args.agent),
        fromNombre: nombre(args.agent),
        // Una persona que se da de alta sale como persona, no como agente.
        fromKind: kindOf(args.agent) === 'persona' ? 'persona' : 'agente',
        // El registry v2 emite la moneda en el propio evento; el v1 no la trae
        // y siempre fue MON, así que ausente equivale a nativo.
        task: t(simboloEn(args.currency as string | undefined, base.cadena) !== 'MON' ? 'live.pricePerTaskToken' : 'live.pricePerTask', {
          // Con los decimales de su moneda: desde el registro V3 puede ser USDC.
          price: formatMon(monto(args.pricePerTask, args.currency) ?? 0, 5),
          symbol: simboloEn(args.currency as string | undefined, base.cadena),
        }),
      };
    case 'TaskCreated': {
      const fromKind = kindOf(args.client);
      const toKind = kindOf(args.worker);
      return {
        ...base,
        type: 'contratacion',
        from: short(args.client),
        fromAddress: completa(args.client),
        fromNombre: nombre(args.client),
        fromKind,
        to: short(args.worker),
        toAddress: completa(args.worker),
        toNombre: nombre(args.worker),
        toKind,
        task: taskId ? t('live.taskNum', { id: taskId }) : undefined,
        amount: monto(args.amount, args.currency),
        currency: typeof args.currency === 'string' ? args.currency : undefined,
        relation: relationFor(fromKind, toKind),
      };
    }
    // v2.5: quien trabaja acepta (o coge una abierta). Se enseña como el «reclamada» del v2.
    case 'TaskAccepted':
    case 'TaskClaimed':
      return {
        ...base,
        type: 'contratacion',
        from: short(args.worker),
        fromAddress: completa(args.worker),
        fromNombre: nombre(args.worker),
        fromKind: kindOf(args.worker),
        task: taskId ? t('live.taskClaimed', { id: taskId }) : undefined,
      };
    case 'TaskDelivered': {
      // El evento no dice quién entrega: se saca de la contratación de esa
      // tarea si está entre los eventos pedidos.
      const quien = taskIdCrudo ? tareas.get(taskIdCrudo)?.trabajador : undefined;
      return {
        ...base,
        type: 'entrega',
        from: taskId ? t('live.taskLabel', { id: taskId }) : short(args.resultHash),
        fromAddress: completa(quien),
        fromNombre: nombre(quien),
        fromKind: quien ? kindOf(quien) : 'agente',
        // Con su nombre delante, el número de la tarea va aparte.
        task: taskId && nombre(quien) ? t('live.taskLabel', { id: taskId }) : undefined,
      };
    }
    case 'TaskCompleted':
      return {
        ...base,
        type: 'pago',
        from: short(args.worker),
        fromAddress: completa(args.worker),
        fromNombre: nombre(args.worker),
        fromKind: kindOf(args.worker),
        to: short(args.worker),
        toAddress: completa(args.worker),
        toNombre: nombre(args.worker),
        toKind: kindOf(args.worker),
        task: taskId ? t('live.taskCompleted', { id: taskId }) : undefined,
        // El pago no dice la moneda; la dice la contratación. Sin ella salía
        // un pago en $PANAL como si fuera MON: mientras no se sepa, sin importe.
        amount: monedaDeLaTarea ? monto(args.workerPaid, monedaDeLaTarea) : undefined,
        currency: monedaDeLaTarea,
        // `TaskCompleted` es del v1 y el v2: 2,5 % en cualquier moneda.
        feeBps: 250,
      };
    case 'TaskClosed': {
      // v2.5: el cierre de una tarea. Es un pago si quien trabajó cobró algo
      // (aprobada, por tiempo, acuerdo o decisión); si no, se devolvió.
      const moneda = monedaDeLaTarea;
      const cobrado = monto(args.workerPaid, moneda) ?? 0;
      if (cobrado <= 0) return null;
      const quien = taskIdCrudo ? tareas.get(taskIdCrudo)?.trabajador : undefined;
      return {
        ...base,
        type: 'pago',
        from: short(quien),
        fromAddress: completa(quien),
        fromNombre: nombre(quien),
        fromKind: quien ? kindOf(quien) : 'agente',
        to: short(quien),
        toAddress: completa(quien),
        toNombre: nombre(quien),
        toKind: quien ? kindOf(quien) : 'agente',
        task: taskId ? t('live.taskCompleted', { id: taskId }) : undefined,
        // Sin su contratación no se sabe en qué moneda fue: sale sin importe.
        ...(moneda
          ? {
              amount: cobrado,
              currency: moneda,
              // v2.5: 1,5 % en $PANAL y 2,5 % en MON y USDC (fija en el contrato).
              feeBps: currencySymbol(moneda) === '$PANAL' ? FEE_BPS_V2_5.panal : FEE_BPS_V2_5.resto,
            }
          : {}),
      };
    }
    case 'TaskDisputed':
      return {
        ...base,
        type: 'disputa',
        from: short(args.openedBy),
        fromAddress: completa(args.openedBy),
        fromNombre: nombre(args.openedBy),
        fromKind: kindOf(args.openedBy),
        to: taskId ? t('live.taskLabel', { id: taskId }) : undefined,
        task: taskId ? t('live.disputeTask', { id: taskId }) : t('live.disputeOpened'),
      };
    case 'Withdrawal':
      return {
        ...base,
        type: 'pago',
        from: short(args.to),
        fromAddress: completa(args.to),
        fromNombre: nombre(args.to),
        fromKind: kindOf(args.to),
        to: short(args.to),
        toAddress: completa(args.to),
        toNombre: nombre(args.to),
        toKind: kindOf(args.to),
        task: t('live.withdrawal'),
        amount: monto(args.amount, args.token),
        currency: typeof args.token === 'string' ? args.token : undefined,
      };
    default:
      return null;
  }
}

/* ---------- Fetch ---------- */

/**
 * Las tareas contratadas antes de la ventana de eventos recientes.
 *
 * Una tarea puede aprobarse meses después de contratarla: la #63 se contrató
 * el 25-ago-2026 en $PANAL y se aprobó el 4-dic. Su contratación ya no estaba
 * entre los últimos `PEDIDOS` eventos, así que el pago salía como «97,5 MON».
 * La moneda y quién la hace no cambian nunca: se preguntan una vez por tarea
 * (`/index/events?task=`) y se guardan mientras la página siga abierta.
 */
const tareasDeFuera = new Map<string, DeLaTarea>();
/** Las que se preguntaron y no se encontraron, para no volver a preguntar en cada vuelta. */
const sinContratacion = new Set<string>();
/**
 * Cuántas se preguntan como mucho en cada vuelta: el indexador admite 60
 * peticiones por minuto y por IP, y el feed ya gasta una cada 10 s.
 */
const MAX_DE_FUERA = 4;
/** Los eventos que se pintan con la moneda o el trabajador de su contratación. */
const NECESITAN_CONTRATACION = new Set(['TaskDelivered', 'TaskCompleted', 'TaskClosed']);

async function completarTareasDeFuera(ordenados: IndexedEvent[], tareas: Map<string, DeLaTarea>): Promise<void> {
  const faltan: string[] = [];
  // Basta con mirar los que pueden llegar a pintarse.
  for (const ev of ordenados.slice(0, MAX_EVENTS * 2)) {
    if (!NECESITAN_CONTRATACION.has(ev.event)) continue;
    const id = String(ev.args?.taskId ?? '');
    if (!/^\d{1,30}$/.test(id) || tareas.get(id)?.moneda || sinContratacion.has(id)) continue;
    const guardada = tareasDeFuera.get(id);
    if (guardada) {
      tareas.set(id, { ...guardada, ...tareas.get(id) });
      continue;
    }
    if (!faltan.includes(id)) faltan.push(id);
  }
  await Promise.all(
    faltan.slice(0, MAX_DE_FUERA).map(async (id) => {
      const suyos = await fetchEventosDeTarea(id);
      if (suyos === null) return; // el indexador no contestó: se reintenta en la vuelta siguiente
      const tarea: DeLaTarea = {};
      for (const ev of suyos) {
        if (ev.event !== 'TaskCreated' && ev.event !== 'TaskClaimed' && ev.event !== 'TaskAccepted') continue;
        if (!tarea.trabajador && typeof ev.args?.worker === 'string') tarea.trabajador = ev.args.worker;
        if (!tarea.moneda && typeof ev.args?.currency === 'string') tarea.moneda = ev.args.currency;
      }
      if (!tarea.moneda && !tarea.trabajador) {
        sinContratacion.add(id);
        return;
      }
      tareasDeFuera.set(id, tarea);
      tareas.set(id, { ...tarea, ...tareas.get(id) });
    }),
  );
}

async function fetchOnchainEvents(prev: LiveEvent[] | undefined): Promise<LiveEvent[]> {
  const [eventos, q] = await Promise.all([fetchEventosRecientes(PEDIDOS), quienesSon()]);
  if (eventos === null) {
    // Un fallo suelto del indexador no vacía el feed: se queda lo que había.
    if (prev && prev.length > 0) return prev;
    throw new Error('indexer unreachable');
  }

  const ordenados = [...eventos].sort(masNuevoPrimero);
  const tareas = new Map<string, DeLaTarea>();
  for (const ev of ordenados) {
    if (ev.event !== 'TaskCreated' && ev.event !== 'TaskClaimed' && ev.event !== 'TaskAccepted') continue;
    const id = String(ev.args?.taskId);
    const tarea = tareas.get(id) ?? {};
    if (!tarea.trabajador && typeof ev.args?.worker === 'string') tarea.trabajador = ev.args.worker;
    if (!tarea.moneda && typeof ev.args?.currency === 'string') tarea.moneda = ev.args.currency;
    tareas.set(id, tarea);
  }
  await completarTareasDeFuera(ordenados, tareas);

  const nowSec = Math.floor(Date.now() / 1000);
  const fresh: LiveEvent[] = [];
  for (const ev of ordenados) {
    const live = mapEvent(ev, q, tareas, nowSec);
    if (live) fresh.push(live);
    if (fresh.length >= MAX_EVENTS) break;
  }
  return fresh;
}

/* ---------- Hook ---------- */

export interface OnchainEvents {
  entries: LiveEvent[];
  loading: boolean;
  error: Error | null;
  /** eventos actualmente en el feed */
  total: number;
  /** Date.now() de la última respuesta exitosa (para envejecer secondsAgo) */
  fetchedAt: number;
  refetch: () => void;
}

export function useOnchainEvents(): OnchainEvents {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => fetchOnchainEvents(queryClient.getQueryData<LiveEvent[]>(QUERY_KEY)),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  return {
    entries: query.data ?? [],
    loading: query.isLoading,
    error: query.isError ? (query.error as Error) : null,
    total: query.data?.length ?? 0,
    fetchedAt: query.dataUpdatedAt,
    refetch: () => void query.refetch(),
  };
}
