/**
 * Un título de la casa sin sus marcas.
 *
 * En los archivos de idioma, la palabra que va en miel lleva asteriscos
 * («Tu *saldo*») y los quita `componentes/Frase` al pintarla. Donde el mismo
 * texto no se pinta —la etiqueta de un lector de pantalla, el título de lo que
 * se comparte— se quitan aquí.
 */
export function llana(texto: string): string {
  return texto.replace(/\*/g, '');
}
