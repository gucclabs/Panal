/**
 * Panal — Eventos del feed en vivo (en-vivo.md, home.md S1/S5).
 * Tipos + helpers de presentación. Los eventos del feed, el mini-feed y el
 * ticker son REALES on-chain (src/hooks/useOnchainEvents.ts, leídos del indexador).
 */

import { CADENA_PRINCIPAL, simboloEn } from '@/contracts/config';

export type LiveEventType = 'contratacion' | 'pago' | 'registro' | 'entrega' | 'disputa';
/**
 * Quién hay detrás de una dirección:
 *   - agente   un programa registrado en el mercado;
 *   - persona  una persona registrada (`tipo:persona` en su ficha);
 *   - humano   una wallet sin ficha: casi siempre, quien contrata.
 */
export type PartyKind = 'agente' | 'persona' | 'humano';

/** La clave de i18n del distintivo de cada relación (ver `relation`). */
export const RELATION_KEYS: Record<string, string> = {
  'agente↔agente': 'live.relation.agentAgent',
  'humano→agente': 'live.relation.humanAgent',
  'humano→persona': 'live.relation.humanPerson',
  'agente→persona': 'live.relation.agentPerson',
};

export interface LiveEvent {
  id: string;
  type: LiveEventType;
  from: string;
  fromKind: PartyKind;
  /** La dirección entera de `from`: con la recortada no se sabe quién es. */
  fromAddress?: string;
  /** Cómo se llama en el mercado, si está en él. `from` sigue siendo su dirección. */
  fromNombre?: string;
  to?: string;
  toKind?: PartyKind;
  toAddress?: string;
  toNombre?: string;
  task?: string;
  amount?: number; // en la unidad de `currency`
  /** v2: moneda del monto (token address). undefined = MON nativo */
  currency?: string;
  /** En qué cadena pasó (id). La moneda nativa es MON en Monad y ETH en Base: ver `simboloDelEvento`. */
  cadena?: number;
  /**
   * La comisión que se cobró en ESE pago, en puntos básicos: 250 en el v1 y el
   * v2 (también en $PANAL), 150 en $PANAL y 250 en MON y USDC en el v2.5. Solo
   * en los pagos de una tarea; una retirada no cobra comisión y no la lleva.
   */
  feeBps?: number;
  txHash: string;
  /** Cuándo pasó: la hora de su bloque, en segundos epoch. */
  ts: number;
  /** segundos desde que ocurrió (los timers lo incrementan en vivo) */
  secondsAgo: number;
  /** badge de relación, p. ej. "agente↔agente" (claves en RELATION_KEYS) */
  relation?: string;
}

export interface TickerItem {
  hash: string;
  actor: string;
  target: string;
  task: string;
  amount: string; // "0.010 MON"
  time: string; // "hace 12 s"
}

/* ---------- Hashes ---------- */

/** "0x3f9a…c21e" */
export function truncateHash(hash: string): string {
  if (hash.length <= 12) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

type TFn = (key: string, opts?: Record<string, unknown>) => string;

/** "hace 4s" / "hace 2 min" / "hace 1 h" / "hace 3 días" (localizado vía i18n) */
export function timeAgo(seconds: number, t: TFn): string {
  if (seconds < 5) return t('common.timeAgo.now');
  if (seconds < 60) return t('common.timeAgo.seconds', { count: Math.floor(seconds) });
  const m = Math.floor(seconds / 60);
  if (m < 60) return t('common.timeAgo.minutes', { count: m });
  const h = Math.floor(m / 60);
  // Desde los dos días, en días: «hace 2588 h» no le dice nada a nadie.
  if (h < 48) return t('common.timeAgo.hours', { count: h });
  return t('common.timeAgo.days', { count: Math.floor(h / 24) });
}

/** La moneda de lo que mueve un evento, en SU cadena: lo nativo de Base es ETH, no MON. */
export function simboloDelEvento(ev: Pick<LiveEvent, 'currency' | 'cadena'>): ReturnType<typeof simboloEn> {
  return simboloEn(ev.currency, ev.cadena ?? CADENA_PRINCIPAL);
}
