/**
 * La paleta de la app, en un solo sitio.
 *
 * De aquí salen las clases de Tailwind (`tailwind.config.js` la importa) y lo
 * que no puede ser una clase: el trazo de un icono, el relleno de un dibujo,
 * una barra de una gráfica. Antes cada componente llevaba su número escrito, y
 * cambiar un tono eran cuatrocientos cambios.
 *
 * Las reglas (24-dic-2026), las mismas que en la web:
 *
 *   - EL SUELO es el violeta de Monad mezclado con oscuro. Las tarjetas, casi
 *     negras y opacas: sobre él se ven sin necesidad de borde.
 *   - LA MIEL DEL LOGO es para actuar y para lo que importa: el botón que hace
 *     avanzar, lo elegido, el nombre de una tarjeta y una cifra. Encima de ella,
 *     letra blanca.
 *   - EL BLANCO es de los títulos, los nombres y lo que dicen los botones. Lo
 *     que se explica va en arena, que es la miel casi sin color.
 *   - EL VERDE, solo en «ver la entrega». Y en tres señales de un milímetro
 *     (en línea, comprobado, cifrado), que no son ni un fondo ni un botón.
 *   - VIOLETA Y AZUL de letra, solo para nombrar Monad y Base.
 */
export const COLOR = {
  suelo: '#1D173A',
  franja: '#251D49',
  raya: '#473B7A',
  carta: '#120F1E',
  hondo: '#0B0917',
  grafito: '#2F2845',

  tinta: '#F6F2EB',
  arena: '#D6CCB8',
  /** Más claro que en la web: aquí se lee a 11 px y al sol. */
  arena2: '#B3A996',

  miel: '#E29A2E',
  mielClara: '#F0D09A',
  mielHonda: '#C98420',
  /** Lo que te toca a ti: el dorado del logo, un punto más vivo. */
  dorado: '#FFC53A',
  /** Lo que ya está hecho y cobrado. */
  marfil: '#F4EFE6',

  lechuga: '#93B23C',
  oliva: '#A9BD78',

  terra: '#EE8E67',
  terraClara: '#FFC9B3',
  terraHonda: '#B44A28',

  monad: '#836EF9',
  monadHondo: '#6A4FF0',
  lila: '#B7A8FC',
  base: '#8FB0FF',

  /** Un paso que falta, una estrella vacía, el trazo de lo apagado. */
  falta: '#4A4168',
  /** Lo apagado de un botón o de un icono. */
  apagado: '#978D80',
} as const;

const CLAROS: string[] = [COLOR.marfil, COLOR.dorado, COLOR.mielClara, COLOR.arena2, COLOR.oliva];

/** Lo que se dibuja encima de una celda llena: blanco, o casi negro si la celda es clara. */
export function letraSobre(color: string): string {
  return CLAROS.includes(color) ? '#241604' : '#FFFFFF';
}
