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
 * Lo que avanza va aclarándose: gris sin aceptar, miel en curso y miel clara,
 * la que más se ve, cuando toca revisarlo.
 *
 * El color nunca va solo: siempre con su icono y su palabra, para quien no los
 * distingue.
 */

import { Check, Clock, PackageCheck, Scale, Undo2, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type EstadoVisual = 'pendiente' | 'enCurso' | 'entregado' | 'aprobado' | 'disputa' | 'cancelado';

export interface AspectoDeEstado {
  color: string;
  Icono: LucideIcon;
}

export const ESTADOS: Record<EstadoVisual, AspectoDeEstado> = {
  /** Espera a que la otra parte lo acepte. */
  pendiente: { color: '#C8C3DC', Icono: Clock },
  /** Aceptado y haciéndose. */
  enCurso: { color: '#E29A2E', Icono: Zap },
  /** Entregado: toca revisarlo. */
  entregado: { color: '#FFD27A', Icono: PackageCheck },
  /** Aprobado y cobrado. */
  aprobado: { color: '#A2B972', Icono: Check },
  disputa: { color: '#E0805A', Icono: Scale },
  /** Cancelado, caducado o devuelto: ya no hay nada que hacer. */
  cancelado: { color: '#A39CBD', Icono: Undo2 },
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
