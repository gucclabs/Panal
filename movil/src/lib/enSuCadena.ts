/**
 * Firmar algo de un encargo en SU cadena, y volver a Monad.
 *
 * Los encargos de los tratos de Base viven en el escrow de Base: entregarlos,
 * aprobarlos, disputarlos o retirar lo cobrado se firma en Base. La wallet
 * cambia a Base para esa firma y vuelve a Monad en cuanto la firma sale,
 * porque el resto de la app firma en Monad y una wallet que se queda en Base
 * lo rompería sin avisar. Con la wallet del teléfono el cambio no se ve; con
 * una de fuera, la wallet lo pide.
 *
 * El recibo se espera en la cadena de la firma (`useWaitForTransactionReceipt`
 * con su `chainId`): en la de la wallet ya no estaría.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { useSwitchChain } from 'wagmi';
import { activeChain, esCadenaDePanal } from '@/contracts/config';
import { useWallet } from '@/hooks/useWallet';
import { ensureChain } from '@/lib/ensureChain';

/** Cuántas firmas fuera de Monad hay en marcha: mientras tanto, la barra de «otra red» calla. */
let fuera = 0;
const oyentes = new Set<() => void>();
function cambiar(d: number): void {
  fuera = Math.max(0, fuera + d);
  for (const f of oyentes) f();
}

export function useFirmandoFueraDeMonad(): boolean {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => {
        oyentes.delete(f);
      };
    },
    () => fuera > 0,
    () => false,
  );
}

export class RedNoCambiada extends Error {
  readonly cadena: number;
  constructor(cadena: number) {
    super(`la wallet no cambió a la red ${cadena}`);
    this.cadena = cadena;
  }
}

/**
 * `enSuCadena(cadena, firmar)`: pone la wallet en `cadena`, firma y, si no era
 * Monad, la devuelve a Monad. Lanza `RedNoCambiada` si la wallet no cambia.
 */
export function useEnSuCadena(): <T>(cadena: number, firmar: () => Promise<T>) => Promise<T> {
  const { connected } = useWallet();
  const { switchChainAsync } = useSwitchChain();
  return useCallback(
    async <T,>(cadena: number, firmar: () => Promise<T>): Promise<T> => {
      const enMonad = cadena === activeChain.id;
      if (!enMonad) cambiar(1);
      try {
        if (!(await ensureChain({ connected, chainId: null, switchChainAsync }, cadena))) throw new RedNoCambiada(cadena);
        return await firmar();
      } finally {
        if (!enMonad) {
          // Desde que Panal está entero en Base, Base y Monad son las dos de
          // Panal: la wallet se queda en la que firmó. Solo se vuelve a Monad
          // si la cadena no es de Panal (no debería pasar).
          if (!esCadenaDePanal(cadena)) await switchChainAsync({ chainId: activeChain.id }).catch(() => undefined);
          cambiar(-1);
        }
      }
    },
    [connected, switchChainAsync],
  );
}
