import type { NombreDePieza } from './Pieza';

/**
 * El dibujo de cada cosa que se puede hacer con un encargo: el mismo que tendrá
 * el encargo cuando esté hecha (ver `lib/estados.ts`). Aceptar lo pone en manos
 * de quien trabaja, entregar abre la caja, aprobar suelta el dinero.
 */
export const DIBUJO_DE_ACCION = {
  claim: 'agente',
  accept: 'agente',
  deliver: 'entrega',
  result: 'entrega',
  approve: 'pago',
  autoRelease: 'pago',
  settle: 'trato',
  extend: 'plazo',
  dispute: 'disputa',
  reject: 'cancelado',
  cancel: 'cancelado',
} as const satisfies Record<string, NombreDePieza>;

/**
 * El recorrido de cualquier encargo, dibujado: se paga al escrow, se trabaja,
 * se entrega, se revisa y se cobra.
 *
 * Cada paso tiene su pieza, y es la misma que luego sale en el panel cuando un
 * encargo está ahí: quien lo ha visto en la portada ya sabe leer lo demás. Los
 * textos son los del protocolo (`protocol.lifecycle`), en los diez idiomas.
 */
export const PASOS_DEL_DINERO: ReadonlyArray<{ n: number; pieza: NombreDePieza }> = [
  { n: 2, pieza: 'garantia' },
  { n: 3, pieza: 'agente' },
  { n: 4, pieza: 'entrega' },
  { n: 5, pieza: 'revision' },
  { n: 6, pieza: 'pago' },
];
