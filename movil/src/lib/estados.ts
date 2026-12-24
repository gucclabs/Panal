/**
 * Los seis estados por los que pasa cualquier cosa que se paga en Panal, y
 * cómo se ven.
 *
 * Un encargo de un agente, uno del tablón y un trato entre personas tienen
 * reglas y textos distintos, pero a quien mira le importa lo mismo: ¿está
 * esperando, se está haciendo, me toca a mí, ha terminado, hay un problema o
 * se ha deshecho? Antes cada pantalla lo decía con su color y su forma —un
 * punto, una raya, una pastilla—, y «entregado» era miel en una y violeta en
 * otra. Ahora sale todo de aquí: mismo color y mismo icono en el mercado, en
 * los chats, en los tratos y en el panel.
 *
 * El color nunca va solo: siempre con su icono y su palabra, para quien no los
 * distingue.
 *
 * Puro, sin React: `lib/grafica.ts` lo usa y se prueba en Node.
 */

import type { NombreIcono } from '~/componentes/Icono';
import type { NombrePieza } from '~/componentes/Pieza';
import { COLOR } from '~/lib/colores';

export type EstadoVisual = 'pendiente' | 'enCurso' | 'entregado' | 'aprobado' | 'disputa' | 'cancelado';

export interface AspectoDeEstado {
  /** El de su palabra y sus marcas: una celda, una raya, un trozo de barra. */
  color: string;
  icono: NombreIcono;
  /** El dibujo del paso en que está, el mismo que en la web. */
  pieza: NombrePieza;
}

export const ESTADOS: Record<EstadoVisual, AspectoDeEstado> = {
  /** Espera a que la otra parte lo acepte. */
  pendiente: { color: '#D9B783', icono: 'reloj', pieza: 'plazo' },
  /** Aceptado y haciéndose. */
  enCurso: { color: COLOR.miel, icono: 'rayo', pieza: 'garantia' },
  /** Entregado: toca revisarlo. El dorado más vivo, porque pide actuar. */
  entregado: { color: COLOR.dorado, icono: 'paquete', pieza: 'entrega' },
  /** Aprobado y cobrado. */
  aprobado: { color: COLOR.marfil, icono: 'check', pieza: 'pago' },
  disputa: { color: COLOR.terra, icono: 'balanza', pieza: 'disputa' },
  /** Cancelado, caducado o devuelto: ya no hay nada que hacer. */
  cancelado: { color: COLOR.arena2, icono: 'vuelta', pieza: 'cancelado' },
};

/** Los estados del escrow (`ESTADO` de conversaciones), en los de aquí. */
export function estadoDelEscrow(estado: number, aceptada = true): EstadoVisual {
  switch (estado) {
    case 0:
      return aceptada ? 'enCurso' : 'pendiente';
    case 1:
      return 'entregado';
    case 2:
      return 'aprobado';
    case 3:
      return 'disputa';
    default:
      return 'cancelado';
  }
}
