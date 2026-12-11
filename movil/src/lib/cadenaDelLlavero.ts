/**
 * En qué cadena firma la wallet del teléfono.
 *
 * Monad, salvo mientras se paga o se cobra un trato de Base: entonces la
 * pantalla pide Base (`switchChain`) y todo —firmar, estimar el gas, leer—
 * va a Base hasta que se pida Monad otra vez. Al desconectar vuelve a Monad.
 *
 * Aparte del conector para que el puente de WalletConnect la cambie (firma lo
 * que pide la web en la cadena que la web dice) sin cargar wagmi.
 */
import { BASE_ENABLED, activeChain } from '@/contracts/config';

let actual: number = activeChain.id;

/** Las redes de Panal a las que se puede cambiar: Monad y, en mainnet, Base. */
export function cadenaPermitida(id: number): boolean {
  return id === activeChain.id || (BASE_ENABLED && id === 8453);
}

export function cadenaDelLlavero(): number {
  return actual;
}

/** Lanza si la red no es de Panal: la clave es la misma en todas y fuera de ellas solo se pierde dinero. */
export function usarCadena(id: number): void {
  if (!cadenaPermitida(id)) throw new Error(`la red ${id} no es de Panal`);
  actual = id;
}
