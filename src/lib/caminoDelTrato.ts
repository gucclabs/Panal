/**
 * Por dónde va un trato, de la primera oferta al cobro, para pintarlo como un
 * camino de cinco pasos en la web y en la app (las dos usan esta función, así
 * que enseñan lo mismo).
 *
 *   propuesto → acordado → pagado → entregado → cobrado
 *
 * Los tres primeros salen del trato (el buzón); los dos últimos, del encargo
 * en el escrow de SU cadena, que solo se lee si quien mira es una de las
 * partes (`leerTareaV3`). Sin el encargo, el camino se queda en «pagado»: es
 * lo único que se sabe seguro.
 *
 * Lo que no sigue el camino (cancelado, caducado, una disputa, un encargo que
 * venció o se canceló con el dinero de vuelta) va aparte, en `desvio`, para
 * que la pantalla lo diga con su color y no como un paso más.
 */
import type { EstadoDeTrato } from '@panal/sdk';

export const PASOS_DEL_TRATO = ['propuesto', 'acordado', 'pagado', 'entregado', 'cobrado'] as const;
export type PasoDelTrato = (typeof PASOS_DEL_TRATO)[number];

/**
 * - `cancelado`, `caducado`: el trato se cerró sin pagar.
 * - `disputa`: la entrega está en manos de los jueces.
 * - `resuelto`: se cerró por los jueces, por acuerdo o porque la disputa
 *   caducó; el reparto puede no ser el pactado.
 * - `devuelto`: el encargo se canceló o venció sin entrega; el dinero vuelve a
 *   quien pagó.
 */
export type DesvioDelTrato = 'cancelado' | 'caducado' | 'disputa' | 'resuelto' | 'devuelto';

export interface CaminoDelTrato {
  /** Cuántos pasos están hechos (0..5). */
  hechos: number;
  /** El paso en el que está, si sigue vivo: el siguiente a los hechos. */
  siguiente: PasoDelTrato | null;
  desvio: DesvioDelTrato | null;
}

/** Lo que hace falta del encargo: su estado en el escrow y cómo se cerró. */
export interface EncargoDelTrato {
  /** `TaskStatus`: 0 abierto, 1 entregado, 2 completado, 3 en disputa, 4 cancelado. */
  status: number;
  /** `CierreV2_5`, si está cerrado. */
  cierre?: number;
}

// Los mismos números que `TaskStatus` y `CierreV2_5` del SDK, sin importar el
// SDK entero en el cálculo (se usa en listas largas).
const ENTREGADO = 1;
const COMPLETADO = 2;
const EN_DISPUTA = 3;
const CANCELADO = 4;
const CIERRE_ARBITRADA = 3;
const CIERRE_DISPUTA_CADUCADA = 4;
const CIERRE_ACUERDO = 5;

export function caminoDelTrato(
  trato: { estado: EstadoDeTrato; aceptado?: unknown },
  encargo?: EncargoDelTrato | null,
): CaminoDelTrato {
  const con = (hechos: number, desvio: DesvioDelTrato | null = null): CaminoDelTrato => ({
    hechos,
    siguiente: desvio === null || desvio === 'disputa' ? (PASOS_DEL_TRATO[hechos] ?? null) : null,
    desvio,
  });
  switch (trato.estado) {
    case 'negociando':
      return con(1);
    case 'aceptado':
      return con(2);
    case 'cancelado':
    case 'caducado':
      return con(trato.aceptado ? 2 : 1, trato.estado);
    case 'pagado':
      break;
  }
  if (!encargo) return con(3);
  switch (encargo.status) {
    case ENTREGADO:
      return con(4);
    case EN_DISPUTA:
      return con(4, 'disputa');
    case COMPLETADO: {
      const c = encargo.cierre;
      return con(5, c === CIERRE_ARBITRADA || c === CIERRE_DISPUTA_CADUCADA || c === CIERRE_ACUERDO ? 'resuelto' : null);
    }
    case CANCELADO:
      return con(3, 'devuelto');
    default:
      return con(3);
  }
}
