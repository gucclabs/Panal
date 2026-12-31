/**
 * Los iconos de la app, en un sitio y con la misma rejilla.
 *
 * Estaban sueltos como cadenas `d` dentro de cada pantalla, y se notaba: el de
 * «Mercado» era un trapecio abierto sin asa que en la barra de pestañas no
 * parecía nada, el de «Saldo» un rectángulo redondeado, y el mismo trapecio
 * hacía de icono del botón principal del arranque. Tres pantallas con tres
 * criterios.
 *
 * Todos van sobre 24x24 con trazo de 1,8 y remates redondos, que es lo que
 * hace que un juego de iconos parezca un juego y no una colección.
 */
const TRAZOS = {
  // Pestañas. Las cuatro que son de Panal van con la celda dentro (21-dic-2026):
  // el bocadillo es una celda con su cola, el mercado tres celdas encajadas y
  // el panel una celda con sus barras. Las manos del trato y la cartera se
  // quedan: ya se entienden y no hay celda que las mejore.
  chat: ['M12 3 19.6 7.3v8.1L12 19.7l-3-1.7-4.6 2.7V7.3z', 'M8.9 10h6.2', 'M8.9 13.3h3.7'],
  mercado: [
    'M12 3.7l4 2.3v4.6l-4 2.3-4-2.3V6z',
    'M8 10.6l4 2.3v4.6l-4 2.3-4-2.3v-4.6z',
    'M16 10.6l4 2.3v4.6l-4 2.3-4-2.3v-4.6z',
  ],
  // Los eventos (el regalo de Navidad): una caja con su lazo.
  regalo: ['M4.5 11h15v9h-15z', 'M3.5 7.5h17V11h-17z', 'M12 7.5V20', 'M12 7.5C10.5 4 7 3.8 7 5.9 7 7.3 9.4 7.5 12 7.5Zm0 0c1.5-3.5 5-3.7 5-1.6 0 1.4-2.4 1.6-5 1.6Z'],
  // El asa iba POR FUERA y medía 1,4 unidades: a 21 px es un pelo, y la bolsa
  // se leía como una papelera. Va por dentro, que es como se dibuja una bolsa.
  bolsa: ['M6.6 3.2 4 7v12.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V7l-2.6-3.8z', 'M4 7h16', 'M15.6 10.6a3.6 3.6 0 0 1-7.2 0'],
  cartera: [
    'M3.6 8.4A2.4 2.4 0 0 1 6 6h12A2.4 2.4 0 0 1 20.4 8.4v7.2A2.4 2.4 0 0 1 18 18H6a2.4 2.4 0 0 1-2.4-2.4z',
    'M20.4 10.5h-2.8a1.9 1.9 0 0 0 0 3.8h2.8',
  ],
  // Una tablilla con pinza y tres renglones: el tablón de encargos.
  tablon: [
    'M8.4 4.6H6.6A1.8 1.8 0 0 0 4.8 6.4v13.1a1.8 1.8 0 0 0 1.8 1.8h10.8a1.8 1.8 0 0 0 1.8-1.8V6.4a1.8 1.8 0 0 0-1.8-1.8h-1.8',
    'M9 3h6v3.2H9z',
    'M8.4 11h7.2',
    'M8.4 14.6h7.2',
    'M8.4 18.2h4.2',
  ],

  // Acciones
  mas: ['M12 5.5v13', 'M5.5 12h13'],
  buscar: ['M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z', 'M15.8 15.8 20 20'],
  atras: ['M14.5 5 8 12l6.5 7'],
  copiar: ['M9.5 9.5h9v9h-9z', 'M6.5 14.5h-1v-9h9v1'],
  fuera: ['M14 5h5v5', 'M19 5l-7.5 7.5', 'M17.5 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4.5'],
  cerrar: ['M6 6l12 12', 'M18 6L6 18'],
  // Mandar sale hacia arriba, recibir entra hacia abajo.
  enviar: ['M6.6 17.4 17.4 6.6', 'M8.8 6.6h8.6v8.6'],
  recibir: ['M17.4 6.6 6.6 17.4', 'M15.2 17.4H6.6V8.8'],
  // Una moneda por otra: una va y la otra viene.
  cambiar: ['M7.5 19V5.5', 'M3.8 9.2 7.5 5.5l3.7 3.7', 'M16.5 5v13.5', 'M12.8 14.8l3.7 3.7 3.7-3.7'],
  // Adjuntar es un clip; el eslabón queda para lo que de verdad enlaza.
  clip: ['M19.6 11.4l-7.7 7.7a4.7 4.7 0 0 1-6.6-6.6l7.9-7.9a3.1 3.1 0 0 1 4.4 4.4l-7.9 7.9a1.6 1.6 0 0 1-2.2-2.2l7.2-7.2'],
  subir: ['M12 19.5v-14', 'M6.5 11 12 5.5l5.5 5.5'],
  // Uno que llega a dos: mandar un enlace a otras personas.
  compartir: [
    'M20 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0z',
    'M9.4 12A2.7 2.7 0 1 1 4 12a2.7 2.7 0 0 1 5.4 0z',
    'M20 18.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0z',
    'M9.1 13.4l5.8 3.7',
    'M14.9 6.9l-5.8 3.7',
  ],
  bandera: ['M6 21V4', 'M6 4.8c4-2 8 2 12.4.2l-2.2 4.6 2.2 4.6C14 16 10 12 6 14'],
  mundo: [
    'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z',
    'M3.6 12h16.8',
    'M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5s-1.2 6.1-3.7 8.5c-2.5-2.4-3.7-5.2-3.7-8.5S9.5 5.9 12 3.5z',
  ],
  campana: ['M6.2 10.4a5.8 5.8 0 0 1 11.6 0c0 4.6 1.9 6 1.9 6H4.3s1.9-1.4 1.9-6z', 'M10 19.4a2.2 2.2 0 0 0 4 0'],
  // Dos deslizadores: decidir qué suena.
  ajustes: ['M4.5 8.2h8.3', 'M18.2 8.2h1.3', 'M15.5 5.600a2.6 2.6 0 1 1 0 5.200 2.6 2.6 0 0 1 0-5.200z', 'M4.5 15.800h1.3', 'M11.200 15.800h8.3', 'M8.500 13.200a2.6 2.6 0 1 1 0 5.200 2.6 2.6 0 0 1 0-5.200z'],
  persona: ['M12 4.2a3.9 3.9 0 1 1 0 7.8 3.9 3.9 0 0 1 0-7.8z', 'M4.8 20a7.2 7.2 0 0 1 14.4 0'],
  menu: ['M4.5 7.5h15', 'M4.5 12h15', 'M4.5 16.5h15'],
  // Una celda con tres barras: lo que ganas y lo que te toca, «Mi panel».
  panel: ['M12 2.6 20.2 7.2v9.6L12 21.4l-8.2-4.6V7.2z', 'M8.5 15.2v-3', 'M12 15.9V8.3', 'M15.5 15.2v-4.7'],
  recargar: ['M20 12a8 8 0 1 1-2.34-5.66', 'M20 4v4h-4'],
  // El galón de desplegar. Apunta abajo en reposo y la pantalla lo gira 180
  // al abrir, así que no hace falta un segundo trazo para el estado abierto.
  desplegar: ['M5.5 9.5 12 16l6.5-6.5'],

  // Estado (los de `lib/estados.ts`). El paquete es un cubo, que visto de
  // esquina es una celda: la entrega, en la forma de la marca.
  rayo: ['M13.2 3 5.8 13.4h5.4L10.4 21l7.8-10.8h-5.4z'],
  paquete: ['M12 2.9 19.9 7.3v9.4L12 21.1l-7.9-4.4V7.3z', 'M4.4 7.4 12 11.7l7.6-4.3', 'M12 11.7V21', 'M8.2 5.1l7.6 4.3'],
  balanza: ['M12 4v16', 'M8.2 20h7.6', 'M5 7.4h14', 'M5 7.4 2.4 13.2a2.9 2.9 0 0 0 5.2 0z', 'M19 7.4l-2.6 5.8a2.9 2.9 0 0 0 5.2 0z'],
  vuelta: ['M8.4 5 4.4 9l4 4', 'M4.4 9H14a5.4 5.4 0 0 1 0 10.8h-3'],
  estrella: ['M12 3.4l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.8l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8z'],
  escudo: ['M12 3l7.5 3.2v5c0 4.6-3.1 8.8-7.5 10-4.4-1.2-7.5-5.4-7.5-10v-5z', 'M9 12l2 2 4-4'],
  candado: ['M5.8 10.5h12.4v9H5.8z', 'M8.75 10.5V7.6a3.25 3.25 0 0 1 6.5 0v2.9'],
  reloj: ['M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z', 'M12 7.5V12l3 1.8'],
  info: ['M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z', 'M12 11v5', 'M12 7.8h.01'],
  check: ['M4.5 12.5l5 5L20 7'],
  // Una huella: arcos que se cierran hacia arriba, como la yema de un dedo.
  huella: [
    'M5 8.6a8.4 8.4 0 0 1 14 0',
    'M6.4 17.6V12.4a5.6 5.6 0 0 1 11.2 0v1.8',
    'M9.2 20V12.4a2.8 2.8 0 0 1 5.6 0v2.4c0 2.1-.4 3.8-1.2 5.2',
    'M12 12.6v2.8c0 1.6-.3 3-.9 4.4',
    'M17.6 17.2c-.1.9-.3 1.8-.6 2.6',
  ],
  // Borrar el último dígito, la tecla de siempre.
  borrar: ['M9.4 5.5h9.4a1.7 1.7 0 0 1 1.7 1.7v9.6a1.7 1.7 0 0 1-1.7 1.7H9.4L3.6 12z', 'M12.6 9.6l4.8 4.8', 'M17.4 9.6l-4.8 4.8'],

  // Archivo y llavero
  papelera: ['M5 7h14', 'M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7', 'M6.5 7l.8 11.6A1.6 1.6 0 0 0 8.9 20h6.2a1.6 1.6 0 0 0 1.6-1.4L17.5 7'],
  llave: ['M15 4.5a4.5 4.5 0 1 1-4.28 5.88L4.5 16.5V20h3.5v-2.5h2.5V15h2.1l1.12-1.12A4.5 4.5 0 0 1 15 4.5z', 'M16.6 8.4h.01'],
  // El lápiz va sobre la misma diagonal que la llave para que los dos botones
  // de la ficha de una wallet —ver las palabras, cambiarle el nombre— no
  // parezcan de dos juegos distintos.
  lapiz: ['M4.5 19.5v-3.3L15.9 4.8a1.6 1.6 0 0 1 2.3 0l1 1a1.6 1.6 0 0 1 0 2.3L7.8 19.5z', 'M14.4 6.3l3.3 3.3'],
  hoja: ['M6.5 3.5h7L18 8v12.5H6.5z', 'M13.5 3.5V8H18'],
  bajar: ['M12 4.5v11', 'M7.5 11.5 12 16l4.5-4.5', 'M5 19.5h14'],
  carpeta: ['M3.8 6.8A1.8 1.8 0 0 1 5.6 5h3.2l1.9 2.4h7.7a1.8 1.8 0 0 1 1.8 1.8v8A1.8 1.8 0 0 1 18.4 19H5.6a1.8 1.8 0 0 1-1.8-1.8z'],
  eslabon: ['M10.2 13.8a3.6 3.6 0 0 0 5.1 0l2.6-2.6a3.6 3.6 0 0 0-5.1-5.1l-1.2 1.2', 'M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-2.6 2.6a3.6 3.6 0 0 0 5.1 5.1l1.2-1.2'],

  // Panal
  hexagono: ['M12 2.6 20.2 7v10L12 21.4 3.8 17V7z'],
  // Dos manos: un trato entre dos personas.
  apreton: [
    'M11 17l2 2a1 1 0 1 0 3-3',
    'M14 14l2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4',
    'M21 3l1 11h-2',
    'M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3',
    'M3 4h8',
  ],
  imagen: ['M4.5 5.5h15v13h-15z', 'M4.5 15.6 9 11.1l3.6 3.6 3-3 3.9 3.9', 'M9.2 9.2h.01'],
} satisfies Record<string, string[]>;

export type NombreIcono = keyof typeof TRAZOS;

export default function Icono({
  nombre,
  tamano = 22,
  color = 'currentColor',
  grosor = 1.8,
  className,
}: {
  nombre: NombreIcono;
  tamano?: number;
  color?: string;
  grosor?: number;
  className?: string;
}): React.ReactElement {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={grosor}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {TRAZOS[nombre].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
