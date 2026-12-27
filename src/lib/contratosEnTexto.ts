/**
 * Panal — los contratos que trae el texto de otra persona, mirados por cik.
 *
 * Un trato o un mensaje puede llevar «compra este token» o «autoriza este contrato».
 * De cada dirección se lee el código y, si es un contrato, se le pregunta a cik, que
 * vive en Monad: por `eth_call`, gratis y sin firmar. Lo que se dice depende de cómo
 * lo sabe, y casi siempre no se dice nada:
 *
 *   - `copia`: su código está en el registro de estafas.
 *   - `trampa`: la sonda lo compró y no lo pudo vender.
 *   - `barredor`: es una cuenta con un programa dentro que se lleva lo que recibe.
 *   - `raro`: solo lo dice la red, y de un token. Con código nuevo se equivoca con
 *     3 de cada 10 honrados, así que se dice como una duda y nunca de otra cosa.
 *
 * De un contrato que solo está en Base no se dice nada: cik no lo mide.
 */
import { CADENA_BASE, stripHiddenText } from '@panal/sdk';
import type { Address } from 'viem';
import { CADENA_PRINCIPAL, clienteDe } from '@/contracts/config';

export type AvisoDeContrato = 'copia' | 'trampa' | 'barredor' | 'raro';

/** Las direcciones que se miran de un mismo texto. */
const POR_TEXTO = 3;

/** Las direcciones de un texto, en minúsculas y sin repetir. Un hash de transacción no lo es. */
export function direccionesDe(texto: string): Address[] {
  const vistas = stripHiddenText(texto).match(/\b0x[0-9a-f]{40}\b/gi) ?? [];
  return [...new Set(vistas.map((d) => d.toLowerCase() as Address))].slice(0, POR_TEXTO);
}

/** Qué dice cik de una dirección, o null si nada. */
export async function mirarDireccion(direccion: Address): Promise<AvisoDeContrato | null> {
  // Con carga perezosa: la mayoría de los textos no traen ninguna dirección.
  const [{ analizar }, { llevaBarredor }] = await Promise.all([import('@/lib/cik'), import('@/hooks/useBarredor')]);
  const [a, enMonad, enBase] = await Promise.all([
    analizar(clienteDe(CADENA_PRINCIPAL), direccion),
    llevaBarredor(direccion, CADENA_PRINCIPAL),
    llevaBarredor(direccion, CADENA_BASE).catch(() => false),
  ]);
  if (enMonad || enBase) return 'barredor';
  if (a.clase !== 1 && a.clase !== 2) return null;
  if (a.fuente === 'sonda') return 'trampa';
  if (a.fuente === 'registro') return 'copia';
  return a.fuente === 'modelo' && a.simbolo ? 'raro' : null;
}
