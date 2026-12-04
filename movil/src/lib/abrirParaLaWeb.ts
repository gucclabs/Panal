/**
 * Abrir para la web lo cifrado con la clave poscuántica de esta wallet: la
 * parte que no depende de la sesión ni del llavero, para poder probarla sola
 * (scripts/test-poscuantico-puente.ts). La usa `abrirPartesConMiSemilla`
 * (lib/poscuantica.ts) con la semilla de la sesión abierta.
 *
 * Devuelve la clave de contenido de cada parte (o null si esa parte no iba
 * envuelta para esta cuenta con esta semilla), SELLADAS para la clave de un
 * solo uso que mandó la web (`para`): el cifrado de WalletConnect no es
 * poscuántico. Nunca la semilla ni el secreto de X-Wing: quien pida partes
 * falsas o de otra cuenta no saca nada que no tuviera (ver
 * `abrirPartePoscuantica` y `sellarLlaves` en el SDK).
 */
import { abrirPartePoscuantica, clavePoscuanticaDeSemilla, sellarLlaves, type LlavesSelladas, type PartePoscuantica } from '@panal/sdk';
import type { Address } from 'viem';

export function abrirPartesConSemilla(cuenta: Address, partes: PartePoscuantica[], semilla: Uint8Array, para: string): LlavesSelladas {
  const pq = clavePoscuanticaDeSemilla(cuenta, semilla);
  return sellarLlaves(
    partes.map((p) => abrirPartePoscuantica(p, cuenta, pq)),
    cuenta,
    para,
  );
}
