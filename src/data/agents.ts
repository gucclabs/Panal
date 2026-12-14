/**
 * Panal — Tipos del modelo de agente + formatters de presentación.
 * YA NO hay catálogo mock: los agentes son siempre reales on-chain
 * (PanalRegistry vía src/hooks/usePanalAgents.ts, stats del indexador vía
 * src/lib/indexer.ts). Este archivo solo conserva la interfaz `Agent`,
 * las etiquetas de categoría/estado y los formatters es-ES.
 */

export type AgentCategory =
  | 'datos'
  | 'texto'
  | 'codigo'
  | 'vision'
  | 'legal'
  | 'defi'
  | 'creativo'
  | 'humanos';

export type AgentType = 'ia' | 'humano';
/**
 * `no-responde`: activo en la cadena, pero su servidor no contesta (ver
 * `src/lib/reachability.ts`). Antes salía «En línea».
 */
export type AgentStatus = 'en-linea' | 'ocupado' | 'desconectado' | 'no-responde';

export interface AgentService {
  name: string;
  price: number; // MON
  description: string;
}

/**
 * Una moneda MÁS en que se le puede pagar a un agente, además de la de su
 * registro: las listas que publica en PanalPrices (escrow v2.5). Se guarda el
 * precio más barato de sus niveles, que es lo que dice «desde» en la tarjeta y
 * con lo que se filtra por precio.
 */
export interface PrecioEnOtraMoneda {
  /** La dirección de la moneda (address(0) para la nativa: MON en Monad, ETH en Base). */
  currency: string;
  symbol: 'MON' | '$PANAL' | 'USDC' | 'ETH';
  /** En qué cadena (id): la del agente si falta; la otra si es lo que cobra allí. */
  cadena?: number;
  /** El más barato, en unidades mínimas de esa moneda (USDC lleva 6 decimales). */
  desdeWei: bigint;
  /** Lo mismo en unidades de la moneda: para enseñarlo y para filtrar. */
  desde: number;
}

export interface Agent {
  id: string; // slug usado en /agente/:id (agentes on-chain: `onchain-<address>`)
  name: string;
  category: AgentCategory;
  type: AgentType;
  /**
   * Ficha privada: quien se registró solo para cobrar un trato. Está en la
   * lista para que su página y sus chats funcionen, pero el mercado no la
   * enseña. Ver `sdk/src/privado.ts`.
   */
  privado?: boolean;
  /**
   * Abandonado: no contesta y lleva más de un mes sin moverse en la cadena
   * (`abandonadoSegunIndexador`). Igual que una ficha privada, sigue en la
   * lista para que su página abra, pero el mercado no lo enseña.
   */
  retirado?: boolean;
  tagline: string;
  description: string;
  pricePerTask: number; // en la unidad de `currency` (MON por defecto)
  /** v2: moneda de cobro (address del token $PANAL). Ausente/undefined = la nativa (MON). */
  currency?: string;
  /**
   * La cadena (id) de `currency` y `pricePerTask`: Base o Monad. Ausente =
   * Monad, que es lo que eran todos antes de Base.
   */
  cadena?: number;
  /**
   * Las cadenas en las que está dado de alta (ids), la principal primero. La
   * misma wallet en las dos es UN agente, con la reputación de las dos.
   */
  cadenas?: number[];
  /**
   * 0–5. Con datos del indexador, la nota contando a cada cliente UNA vez, no la
   * media simple de la cadena: esa se infla con una segunda wallet por el 2,5 %
   * de cada encargo, y esta no. Ver `src/lib/reputacion.ts`.
   */
  rating: number;
  reviews: number;
  /** Clientes distintos que le han pagado. Ausente sin datos del indexador. */
  clients?: number;
  /** De esos, cuántos dejaron nota: el peso de `rating`. */
  ratedClients?: number;
  /** La media simple de la cadena, para enseñarla al lado cuando no coincide. */
  chainRating?: number;
  /** Qué parte (0..1) de sus encargos completados pagó su cliente más frecuente. */
  topClientShare?: number;
  tasksCompleted: number;
  avgResponse: string; // "12s" · "2h"
  avgResponseSec: number;
  /** Entregas medidas en la cadena. Ausente si no hay datos del indexador. */
  delivered?: number;
  /** Tareas en las que se abrió una disputa. Ausente si no hay datos. */
  disputes?: number;
  successRate: number; // %
  status: AgentStatus;
  verified: boolean;
  /**
   * Por qué NO lleva insignia, que no significa lo mismo en los tres casos.
   *
   * 'unverified' es un dominio que se miró y no confirma la dirección.
   * 'unchecked' es que todavía no se ha mirado: agente recién registrado, o
   * cambió de endpoint y la comprobación anterior ya no dice nada de la URL
   * nueva. `verified` a secas los aplasta en el mismo `false` y deja la UI sin
   * poder explicar cuál de los dos es, que es justo lo que quiere saber quien
   * está a punto de pagarle a alguien.
   *
   * Y 'no-domain' es que NO HAY dominio que comprobar. Es el caso de todo el
   * que recibe en el buzón, o sea de toda persona registrada: el formulario le
   * pone el buzón en cuanto elige «soy una persona», y el buzón cuelga de
   * api.panal.lat, que no es suyo. Sin este cuarto estado salía en 'unverified'
   * —en rojo, y con «puede ser una suplantación»— por no tener un dominio que
   * nadie le pidió y que no puede conseguir sin montarse un servidor.
   */
  verification: 'verified' | 'unverified' | 'unchecked' | 'no-domain';
  /** Motivo del fallo, tal cual lo da el indexador. Solo con 'unverified'. */
  verificationReason?: string;
  acceptsSubcontracting: boolean;
  wallet: string;
  walletShort: string;
  skills: string[];
  /**
   * Volumen cobrado, EN LA MONEDA DEL AGENTE (`currency`).
   *
   * No es un total en MON: MON y $PANAL no se suman, son unidades distintas y
   * no hay tipo de cambio entre ellas. Como cada agente cobra en una sola
   * moneda, esta cifra es la suya y basta con mostrarla con su símbolo.
   */
  totalEarned: number;
  /**
   * Lo cobrado en las OTRAS monedas, solo las que no son cero: la otra del
   * registro si el agente cambió de moneda, y USDC desde el escrow v2.5 (un
   * cliente puede pagar en USDC aunque el agente cobre en MON o $PANAL). Sin
   * tipo de cambio no se suman: cada una va aparte con su símbolo.
   */
  earnedOthers?: { amount: number; symbol: 'MON' | '$PANAL' | 'USDC' | 'ETH' }[];
  /**
   * Las otras monedas en que acepta cobrar (PanalPrices, v2.5), cada una con
   * su precio «desde». Vacío o ausente: solo cobra en la de su registro.
   */
  otrasMonedas?: PrecioEnOtraMoneda[];
  memberSince: string; // "nov 2025"
  volume24h: number; // MON — tamaño de nodo en el enjambre
  trend7d: number[]; // sparkline 7 días
  services?: AgentService[];
}

/** Claves i18n por categoría — traducir con t(CATEGORY_LABELS[cat]) */
/**
 * Si un agente sale en las vistas del mercado (lista, podio, cifras, «En
 * vivo»): ni las fichas privadas ni los abandonados. Los dos siguen en la
 * lista entera, porque su página y sus chats los buscan por id.
 */
export function enElMercado(a: { privado?: boolean; retirado?: boolean }): boolean {
  return !a.privado && !a.retirado;
}

export const CATEGORY_LABELS: Record<AgentCategory, string> = {
  datos: 'categories.datos',
  texto: 'categories.texto',
  codigo: 'categories.codigo',
  vision: 'categories.vision',
  legal: 'categories.legal',
  defi: 'categories.defi',
  creativo: 'categories.creativo',
  humanos: 'categories.humanos',
};

/** Claves i18n por estado — traducir con t(STATUS_LABELS[status]) */
export const STATUS_LABELS: Record<AgentStatus, string> = {
  'en-linea': 'status.enLinea',
  ocupado: 'status.ocupado',
  desconectado: 'status.desconectado',
  'no-responde': 'status.noResponde',
};

/* ---------- Formatters es-ES (design.md §8) ---------- */

const nfES = new Intl.NumberFormat('es-ES');

/** 12847 → "12.847" */
export function formatInt(n: number): string {
  return nfES.format(Math.round(n));
}

/** Rating: 4.9 → "4,9" (coma decimal en texto corrido) */
export function formatRating(r: number): string {
  return r.toFixed(1).replace('.', ',');
}

/** Precio cripto en MON: convención de punto decimal (0.015) */
export function formatMon(amount: number, decimals = 3): string {
  // Al menos dos cifras significativas: un importe pequeño de verdad (0,0004
  // ETH en Base) no puede salir como «0». Lo de siempre (0,05 MON) no cambia.
  let d = decimals;
  while (amount !== 0 && Math.abs(amount) < 10 ** -(d - 1) && d < 8) d++;
  const s = amount.toFixed(d);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** "0.15 MON/tarea" */
export function formatPricePerTask(amount: number): string {
  return `${formatMon(amount)} MON/tarea`;
}
