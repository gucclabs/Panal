/**
 * Los firmantes de una multisig, leídos de la cadena.
 *
 * El contrato no dice cuántos son: se pide `owners(0)`, `owners(1)`… hasta que
 * revierte. Lo que NO vale es parar ante cualquier error: con un corte del nodo
 * a media lista salían dos jueces de tres, y al tercero nadie le daba acceso a
 * las pruebas ni se enteraba de que le faltaba.
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem';

const ownersAbi = parseAbi(['function owners(uint256) view returns (address)']);

/**
 * ¿El CONTRATO dijo que no hay más (revirtió, o no es una multisig)? Un corte,
 * un 429 o un error interno del nodo no lo dicen, aunque viem envuelva el
 * último (-32603) como si fuera un revert.
 */
export function noHayMasFirmantes(err: unknown): boolean {
  if (!(err instanceof BaseError)) return false;
  if (err.walk((e) => e instanceof ContractFunctionZeroDataError)) return true;
  if (!err.walk((e) => e instanceof ContractFunctionRevertedError)) return false;
  const delNodo = err.walk((e) => (e as { code?: unknown } | null)?.code === -32603) as (Error & { details?: string }) | null;
  return !delNodo || /revert/i.test(`${delNodo.message} ${delNodo.details ?? ''}`);
}

/** Los firmantes de `cuenta`, o ella misma si no es una multisig. Falla si no se pudo leer la lista entera. */
export async function leerFirmantes(
  cliente: Pick<PublicClient, 'readContract'>,
  cuenta: Address,
  { pausaMs = 400 }: { pausaMs?: number } = {},
): Promise<Address[]> {
  const firmantes: Address[] = [];
  for (let i = 0; i < 10; i++) {
    let hallado: Address | null = null;
    for (let intento = 0; ; intento++) {
      try {
        hallado = (await cliente.readContract({ address: cuenta, abi: ownersAbi, functionName: 'owners', args: [BigInt(i)] })) as Address;
        break;
      } catch (err) {
        if (noHayMasFirmantes(err)) break;
        if (intento >= 2) throw new Error('No se pudo leer quiénes son los jueces: la red no contesta. Prueba otra vez en un momento.', { cause: err });
        await new Promise((r) => setTimeout(r, pausaMs * (intento + 1)));
      }
    }
    if (!hallado) break;
    firmantes.push(hallado);
  }
  return firmantes.length > 0 ? firmantes : [cuenta];
}
