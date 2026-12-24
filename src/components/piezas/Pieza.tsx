import { cn } from '@/lib/utils';

/**
 * Las ilustraciones de Panal: piezas en 3D hechas con los colores del logo.
 *
 * Cada una significa SIEMPRE lo mismo —la celda con miel es el dinero en
 * garantía, la caja abierta es la entrega, la balanza es una disputa— y sale
 * igual en la portada, en el mercado y en el panel: quien la ha visto una vez
 * ya sabe por dónde va su encargo.
 *
 * Están en `public/piezas` en tres tamaños y con el fondo transparente.
 */
export type NombreDePieza =
  | 'agente'
  | 'archivo'
  | 'camino'
  | 'campana'
  | 'cancelado'
  | 'candado'
  | 'chat'
  | 'dado'
  | 'disputa'
  | 'entrega'
  | 'envivo'
  | 'escudo'
  | 'garantia'
  | 'medalla1'
  | 'medalla2'
  | 'medalla3'
  | 'mercado'
  | 'moneda'
  | 'pago'
  | 'panel'
  | 'persona'
  | 'plazo'
  | 'protocolo'
  | 'red'
  | 'regalo'
  | 'reputacion'
  | 'revision'
  | 'tablon'
  | 'telefono'
  | 'trato'
  | 'vacio'
  | 'wallet';

const TAMANOS = [200, 440, 880] as const;

/** En el teléfono ningún dibujo pasa de aquí: sin decirlo se bajaba el grande. */
const TOPE_EN_EL_TELEFONO = 216;

export default function Pieza({
  nombre,
  ancho,
  anchoMovil,
  urgente = false,
  className,
}: {
  nombre: NombreDePieza;
  /** Lo que mide en pantalla, en píxeles: decide qué tamaño se descarga. */
  ancho: number;
  /** Lo mismo en el teléfono, si allí es bastante más pequeño. */
  anchoMovil?: number;
  /** Se ve nada más abrir la página: que no espere a que se desplace. */
  urgente?: boolean;
  className?: string;
}) {
  return (
    <img
      src={`/piezas/${nombre}-440.webp`}
      srcSet={TAMANOS.map((t) => `/piezas/${nombre}-${t}.webp ${t}w`).join(', ')}
      sizes={`(max-width: 767px) ${anchoMovil ?? Math.min(ancho, TOPE_EN_EL_TELEFONO)}px, ${ancho}px`}
      width={ancho}
      height={ancho}
      // Un dibujo: lo que dice está siempre escrito al lado.
      alt=""
      loading={urgente ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={cn('pointer-events-none select-none object-contain', className)}
    />
  );
}
