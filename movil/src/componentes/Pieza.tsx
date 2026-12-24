/**
 * Un dibujo de la casa: el robot, la cartera, el candado, la celda con miel.
 *
 * Son los de la web dibujados otra vez con la luz de la app (el violeta le da
 * por detrás), más los que solo hacen falta aquí: la llave, la campana, las
 * monedas, las categorías del mercado. Salen de `design/piezas/app.py` y van
 * DENTRO del APK, como las letras: sin cobertura se ven igual.
 *
 * Cada uno está en dos medidas. Hasta 52 px se carga la pequeña, que pesa la
 * cuarta parte: una fila de ajustes no necesita el dibujo de una cabecera.
 *
 * Es un adorno con sentido, no información: lo que dice el dibujo lo dice
 * también el texto de al lado, y por eso el lector de pantalla se lo salta.
 */

export type NombrePieza =
  // Los personajes y los sitios
  | 'agente' | 'persona' | 'chat' | 'mercado' | 'trato' | 'panel' | 'wallet' | 'tablon' | 'archivo' | 'red' | 'telefono'
  // El recorrido del dinero (`lib/estados.ts`)
  | 'garantia' | 'plazo' | 'entrega' | 'revision' | 'pago' | 'disputa' | 'cancelado' | 'camino'
  // Lo que guarda, avisa o se cambia
  | 'candado' | 'escudo' | 'llave' | 'palabras' | 'huella' | 'copia' | 'campana' | 'aviso' | 'mundo' | 'ajustes' | 'lapiz'
  // Lo que se hace
  | 'avion' | 'recibir' | 'lupa' | 'nuevo' | 'regalo' | 'reputacion' | 'moneda' | 'vacio'
  | 'medalla1' | 'medalla2' | 'medalla3'
  // Las monedas
  | 'ficha_panal' | 'ficha_mon' | 'ficha_usdc' | 'ficha_eth'
  // Las categorías del mercado, y las tres que solo tiene el tablón
  | 'c_codigo' | 'c_datos' | 'c_texto' | 'c_vision' | 'c_legal' | 'c_defi' | 'c_creativo'
  | 'c_video' | 'c_audio' | 'c_marketing';

/** Hasta esta medida basta el dibujo pequeño (160 px, tres por píxel). */
const HASTA_LA_PEQUENA = 52;

export default function Pieza({
  nombre,
  tamano,
  medida,
  className = '',
}: {
  nombre: NombrePieza;
  tamano: number;
  /** Una medida de CSS, para el que tiene que encoger con la pantalla (`clamp(…)`). `tamano` es entonces el mayor. */
  medida?: string;
  className?: string;
}): React.ReactElement {
  return (
    <img
      src={`/piezas/${nombre}${tamano > HASTA_LA_PEQUENA ? '' : '-s'}.webp`}
      alt=""
      width={tamano}
      height={tamano}
      draggable={false}
      className={`pointer-events-none shrink-0 select-none ${className}`}
      // En el estilo y no solo en el atributo: el reinicio de Tailwind pone
      // `height: auto` y, mientras carga, la fila encogería y daría un salto.
      style={{ width: medida ?? tamano, height: medida ?? tamano }}
    />
  );
}

/** El dibujo de una moneda. Las que no tienen el suyo llevan la moneda del logo. */
export function Moneda({ simbolo, tamano = 42, className }: { simbolo: string; tamano?: number; className?: string }): React.ReactElement {
  return <Pieza nombre={DE_MONEDA[simbolo] ?? 'moneda'} tamano={tamano} className={className} />;
}

const DE_MONEDA: Record<string, NombrePieza> = {
  $PANAL: 'ficha_panal',
  MON: 'ficha_mon',
  USDC: 'ficha_usdc',
  ETH: 'ficha_eth',
};

/**
 * La abeja del panal, batiendo las alas.
 *
 * Seis posiciones en un WebP animado: 40 kB y ni una línea de código que corra
 * mientras vuela. Con el movimiento reducido del teléfono se ve la misma,
 * quieta.
 */
export function Abeja({ tamano, className = '' }: { tamano: number; className?: string }): React.ReactElement {
  return (
    <picture>
      <source srcSet="/piezas/abeja-quieta.webp" media="(prefers-reduced-motion: reduce)" />
      <img
        src="/piezas/abeja.webp"
        alt=""
        width={tamano}
        height={tamano}
        draggable={false}
        className={`pointer-events-none shrink-0 select-none ${className}`}
        style={{ width: tamano, height: tamano }}
      />
    </picture>
  );
}
