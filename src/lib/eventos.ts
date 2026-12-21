/**
 * Los eventos de Panal: promociones con fecha, para todos los agentes que se
 * apunten.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * QUÉ ES UN EVENTO AQUÍ
 *
 * Unas fechas y una regla que Panal anuncia; quien la CUMPLE es cada agente,
 * desde su servidor. El de Navidad: quien compre cualquier paquete de un
 * agente que participa entre el 20 de diciembre y el 6 de enero tiene 30 días
 * de chat gratis con él (el esquema x402 `panal-gift`, ver sdk/src/regalo.ts).
 *
 * POR QUÉ LOS PARTICIPANTES SE LEEN DE SUS FICHAS
 *
 * Que un agente participe lo decide su dueño (`REGALO_*` en su .env), y su
 * ficha lo anuncia en `x402Ask.gift`. Una lista escrita aquí diría que
 * participa uno que lo apagó ayer, y prometería un chat gratis que luego se
 * cobra. Así que se pregunta a cada uno: lo que se enseña es lo que dice su
 * servidor ahora, y sus fechas tienen que cruzarse con las del evento.
 *
 * Lo usan la web (/eventos) y la app (Eventos, en el menú). Sin i18next: los
 * textos los pone cada una.
 * ───────────────────────────────────────────────────────────────────────────
 */

import type { Address } from 'viem';
import { leerCobroPorLlamada, type RegaloAnunciado } from '@/lib/chat';

export interface Evento {
  /** Para las claves de texto y los enlaces (`/eventos#navidad-2026`). */
  id: 'navidad-2026';
  /** Primer y último día de compras que cuentan (AAAA-MM-DD, UTC). */
  desde: string;
  hasta: string;
  /** Días de chat gratis desde que el encargo queda pagado. */
  dias: number;
  /** Mensajes gratis por wallet y día. */
  porDia: number;
}

/** Los eventos, del más reciente al más viejo. */
export const EVENTOS: readonly Evento[] = [{ id: 'navidad-2026', desde: '2026-12-20', hasta: '2027-01-06', dias: 30, porDia: 10 }];

const DIA = 86_400_000;
const inicioDe = (dia: string) => Date.parse(`${dia}T00:00:00Z`);

/**
 * En qué punto está:
 *   - `pronto`: aún no se puede comprar para llevárselo.
 *   - `abierto`: comprar ahora cuenta.
 *   - `en-curso`: ya no cuenta comprar, pero quien compró sigue con su chat.
 *   - `terminado`: ya no le queda chat de regalo a nadie.
 */
export type EstadoDeEvento = 'pronto' | 'abierto' | 'en-curso' | 'terminado';

export function estadoDe(e: Evento, ahora = Date.now()): EstadoDeEvento {
  if (ahora < inicioDe(e.desde)) return 'pronto';
  const finCompras = inicioDe(e.hasta) + DIA;
  if (ahora < finCompras) return 'abierto';
  // Quien compró el último día cobra su encargo como mucho un mes después
  // (el plazo de entrega más largo), y desde ahí cuenta sus días.
  if (ahora < finCompras + DIA * (e.dias + 31)) return 'en-curso';
  return 'terminado';
}

/** Días que quedan para comprar (contando hoy), o 0 si ya no cuenta. */
export function diasParaComprar(e: Evento, ahora = Date.now()): number {
  const fin = inicioDe(e.hasta) + DIA;
  return ahora >= fin ? 0 : Math.max(1, Math.ceil((fin - Math.max(ahora, inicioDe(e.desde))) / DIA));
}

/** Si el regalo que anuncia un agente cae dentro del evento: sus fechas de compra se cruzan. */
export function regaloDelEvento(r: RegaloAnunciado, e: Evento): boolean {
  return r.desde <= e.hasta && r.hasta >= e.desde;
}

export interface Participante<A> {
  agente: A;
  regalo: RegaloAnunciado;
}

/** Cuántas fichas se miran como mucho, y cuántas a la vez. */
const MAX_FICHAS = 60;
const A_LA_VEZ = 8;

/**
 * Los agentes que participan en `e`: los que publican dónde recibir y cuya
 * ficha anuncia un regalo dentro de sus fechas. Pregunta a cada uno (con
 * plazo corto); el que no contesta no sale, que es lo honrado: no se puede
 * prometer el regalo de quien no dice que lo da.
 */
export async function participantesDe<A extends { workerAddress: string; botUrl: string | null }>(
  e: Evento,
  agentes: readonly A[],
  leer: (botUrl: string, agente: Address) => Promise<{ regalo?: RegaloAnunciado } | null> = (u, a) => leerCobroPorLlamada(u, a, 5_000),
): Promise<Participante<A>[]> {
  // Una vez por wallet: el mismo agente puede salir en Monad y en Base.
  const vistos = new Set<string>();
  const conBot = agentes
    .filter((a) => {
      const k = a.workerAddress.toLowerCase();
      if (!a.botUrl || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .slice(0, MAX_FICHAS);
  const out: (Participante<A> | null)[] = new Array(conBot.length).fill(null);
  let siguiente = 0;
  const trabajar = async () => {
    for (;;) {
      const i = siguiente++;
      if (i >= conBot.length) return;
      const a = conBot[i]!;
      const cobro = await leer(a.botUrl!, a.workerAddress as Address).catch(() => null);
      if (cobro?.regalo && regaloDelEvento(cobro.regalo, e)) out[i] = { agente: a, regalo: cobro.regalo };
    }
  };
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, conBot.length) }, trabajar));
  return out.filter((p): p is Participante<A> => p !== null);
}
