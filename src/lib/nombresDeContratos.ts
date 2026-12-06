/**
 * Los nombres internos de los contratos, cambiados por los que ve la gente.
 *
 * Los contratos de Panal V3 se desplegaron con el nombre de su carpeta
 * (`PanalEscrowV2_5`, `PanalReputationV2_5`) y sus errores lo llevan delante:
 * «PanalEscrowV2_5: not client». El código verificado no se puede cambiar, así
 * que cuando uno de esos errores llega a un aviso de la web o de la app se
 * cambia aquí, al enseñarlo. Lo mismo con «v2_5», la etiqueta interna de la
 * versión, si se cuela en algún mensaje.
 */
const CAMBIOS: readonly [RegExp, string][] = [
  [/PanalEscrowV2_5/g, 'Escrow V3'],
  [/PanalReputationV2_5/g, 'Reputation V3'],
  [/PanalTablonV2_5/g, 'Board V3'],
  [/\bv2[._]5\b/gi, 'V3'],
];

export function sinNombresInternos(texto: string): string {
  let t = texto;
  for (const [de, a] of CAMBIOS) t = t.replace(de, a);
  return t;
}
