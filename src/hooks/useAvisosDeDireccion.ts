/**
 * Lo que conviene saber de la dirección a la que se va a mandar algo: si imita a
 * una que ya conoces (`src/lib/direcciones.ts`) o si lleva dentro un barredor
 * (`useBarredor`). Son avisos: mandar se puede igual.
 *
 * «Las que ya conoces» son las tuyas, aquellas a las que ya mandaste desde este
 * dispositivo y las de los agentes del mercado.
 */
import { useMemo } from 'react';
import type { Address } from 'viem';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { useBarredor } from '@/hooks/useBarredor';
import { destinosConocidos, leerDireccion, parecidaA } from '@/lib/direcciones';

export interface AvisosDeDireccion {
  parecida: Address | null;
  barredor: boolean;
}

export function useAvisosDeDireccion(destino: string, cadena: number, mias: readonly string[] = []): AvisosDeDireccion {
  const { agents } = usePanalAgents();
  const barredor = useBarredor(destino, cadena);
  const suyas = mias.join();
  const parecida = useMemo(
    () => (leerDireccion(destino) ? parecidaA(destino, [...suyas.split(','), ...destinosConocidos(), ...agents.map((a) => a.workerAddress)]) : null),
    [destino, suyas, agents],
  );
  return { parecida, barredor };
}
