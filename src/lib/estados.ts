/**
 * Los seis estados por los que pasa cualquier cosa que se paga en Panal, y
 * cómo se ven en la web. Son los mismos seis que los de la app, con otro color
 * donde la app usa el violeta: la web no lo lleva.
 *
 * Un encargo de un agente, uno del tablón y un trato entre personas tienen
 * reglas y textos distintos, pero a quien mira le importa lo mismo: ¿está
 * esperando, se está haciendo, me toca a mí, ha terminado, hay un problema o
 * se ha deshecho? Antes cada página lo decía con su color, y «abierta» y
 * «entregada» eran la misma miel.
 *
 * Los cuadros son todos del mismo oscuro: el color lo ponen la palabra, el
 * borde y la celdilla. Tostado sin aceptar, el amarillo del logo en curso y su
 * dorado cuando toca revisarlo; lo ya cobrado, en blanco.
 *
 * El color nunca va solo: siempre con su icono y su palabra, para quien no los
 * distingue.
 */

import { Check, Clock, PackageCheck, Scale, Undo2, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { NombreDePieza } from '@/components/piezas/Pieza';

export type EstadoVisual = 'pendiente' | 'enCurso' | 'entregado' | 'aprobado' | 'disputa' | 'cancelado';

export interface AspectoDeEstado {
  /** El de su palabra y sus marcas: un borde, una celda, una raya, el trazo de una gráfica. */
  color: string;
  Icono: LucideIcon;
  /** El dibujo del paso en que está, el mismo que en el camino del dinero. */
  pieza: NombreDePieza;
}

export const ESTADOS: Record<EstadoVisual, AspectoDeEstado> = {
  /** Espera a que la otra parte lo acepte. */
  pendiente: { color: '#D3AC72', Icono: Clock, pieza: 'garantia' },
  /** Aceptado y haciéndose. */
  enCurso: { color: '#F0A52F', Icono: Zap, pieza: 'agente' },
  /** Entregado: toca revisarlo. */
  entregado: { color: '#FFC53A', Icono: PackageCheck, pieza: 'entrega' },
  /** Aprobado y cobrado. */
  aprobado: { color: '#F4EFE6', Icono: Check, pieza: 'pago' },
  disputa: { color: '#EE8E67', Icono: Scale, pieza: 'disputa' },
  /** Cancelado, caducado o devuelto: ya no hay nada que hacer. */
  cancelado: { color: '#A99E8F', Icono: Undo2, pieza: 'cancelado' },
};

/** Los estados del escrow (0 abierta … 4 cancelada), en los de aquí. */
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

const PALABRA_DEL_ESCROW = [
  'tasks.status.open',
  'tasks.status.entregada',
  'tasks.status.completed',
  'tasks.status.disputa',
  'tasks.status.cancelled',
];

/**
 * La palabra que va con ese estado. «Abierta» es la que espera a que la
 * acepten; aceptada, está «En curso»: con la misma palabra en dos colores, el
 * color no se entendía.
 */
export function claveDelEscrow(estado: number, aceptada = true): string {
  if (estado === 0 && aceptada) return 'activity.status.enCurso';
  return PALABRA_DEL_ESCROW[estado] ?? PALABRA_DEL_ESCROW[0];
}
