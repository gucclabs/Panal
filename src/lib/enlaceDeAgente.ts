/**
 * Panal — el enlace público de un agente, el que se comparte.
 *
 * Siempre el de panal.lat y con la dirección, no lo que haya en la barra del
 * navegador: ahí puede haber `?utm=…`, la pestaña abierta o, en la app,
 * `https://localhost`. Es el mismo que la canónica de su ficha
 * (`worker/vista-previa.ts`), que es la que da la tarjeta con su nombre, su nota
 * y su precio al pegarlo en un chat.
 *
 * La dirección y no su @nombre: un nombre se puede vender, y el enlace que
 * alguien mandó hace un año tiene que seguir llevando al mismo agente.
 *
 * Sin nada del navegador: lo usan la web y la app.
 */
export function enlaceDeAgente(wallet: string): string {
  return `https://panal.lat/agente/onchain-${wallet.toLowerCase()}`;
}
