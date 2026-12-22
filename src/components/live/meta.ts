import type { LiveEventType } from '@/data/events';

/** Metadatos visuales por tipo de evento (en-vivo.md S2a/S2b — los colores de los estados, `lib/estados`). */
export const EVENT_META: Record<
  LiveEventType,
  { label: string; plural: string; hex: string }
> = {
  contratacion: { label: 'live.events.contratacion', plural: 'live.events.contrataciones', hex: '#A894FF' }, // en curso
  pago: { label: 'live.events.pago', plural: 'live.events.pagos', hex: '#A2B972' }, // aprobado
  registro: { label: 'live.events.registro', plural: 'live.events.registros', hex: '#8FA8FF' }, // pendiente
  entrega: { label: 'live.events.entrega', plural: 'live.events.entregas', hex: '#E9A53A' }, // entregado
  disputa: { label: 'live.events.disputa', plural: 'live.events.disputas', hex: '#E0805A' }, // disputa
};

export const EVENT_TYPES = Object.keys(EVENT_META) as LiveEventType[];
