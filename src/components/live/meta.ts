import type { LiveEventType } from '@/data/events';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { ESTADOS } from '@/lib/estados';
import type { EstadoVisual } from '@/lib/estados';

/** `hex` es el de su punto y su trazo en la gráfica; `fondo`, el del canto de su tarjeta. */
const del = (estado: EstadoVisual) => ({ hex: ESTADOS[estado].color, fondo: ESTADOS[estado].fondo });

/** Cada tipo de evento, con el color y el dibujo de su estado (`lib/estados`): una entrega se ve igual aquí que en el panel. */
export const EVENT_META: Record<
  LiveEventType,
  { label: string; plural: string; hex: string; fondo: string; pieza: NombreDePieza }
> = {
  contratacion: { label: 'live.events.contratacion', plural: 'live.events.contrataciones', ...del('enCurso'), pieza: 'garantia' },
  pago: { label: 'live.events.pago', plural: 'live.events.pagos', ...del('aprobado'), pieza: 'pago' },
  registro: { label: 'live.events.registro', plural: 'live.events.registros', ...del('pendiente'), pieza: 'agente' },
  entrega: { label: 'live.events.entrega', plural: 'live.events.entregas', ...del('entregado'), pieza: 'entrega' },
  disputa: { label: 'live.events.disputa', plural: 'live.events.disputas', ...del('disputa'), pieza: 'disputa' },
};

export const EVENT_TYPES = Object.keys(EVENT_META) as LiveEventType[];
