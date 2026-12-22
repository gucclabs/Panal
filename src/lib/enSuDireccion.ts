/**
 * Una frase en árabe o urdu dentro de una línea de código, que va de izquierda
 * a derecha: sin aislarla, «PORT» o «0x…» en medio la parten y se lee en otro
 * orden. Va entre las marcas de Unicode que la dejan en su dirección.
 *
 * Solo para enseñarla: lo que se copia va sin marcas.
 */
export function enSuDireccion(frase: string): string {
  if (!/[\u0590-\u08ff]/.test(frase)) return frase;
  return `\u2067${frase.replace('0x…', '\u20660x…\u2069')}\u2069`;
}
