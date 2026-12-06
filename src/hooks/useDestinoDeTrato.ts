/**
 * La dirección a la que se quiere dirigir un trato: si vale, si es la propia y,
 * si no, si esa cuenta ya usa Panal (publicó su clave de cifrado). La usan el
 * formulario de la web (`ElegirDestino`) y el de la app.
 */

import { useQuery } from '@tanstack/react-query';
import { getAddress, isAddress, type Address } from 'viem';
import type { Destinatario } from '@panal/sdk';
import { destinoDeTrato } from '@/lib/tratos';

export type ModoDeTrato = 'enlace' | 'direccion';

export type EstadoDelDestino =
  | { tipo: 'vacio' }
  | { tipo: 'invalida' }
  | { tipo: 'propia' }
  | { tipo: 'comprobando' }
  | { tipo: 'sinPanal' }
  | { tipo: 'lista'; destino: Destinatario };

/** Lo que se sabe de la dirección escrita: si vale, y si esa cuenta ya usa Panal. */
export function useDestinoDeTrato(texto: string, yo: Address | null | undefined): EstadoDelDestino {
  const limpio = texto.trim();
  const cuenta = isAddress(limpio, { strict: false }) ? getAddress(limpio) : null;
  const propia = !!cuenta && !!yo && cuenta.toLowerCase() === yo.toLowerCase();
  const consulta = useQuery({
    queryKey: ['destino-de-trato', cuenta],
    queryFn: () => destinoDeTrato(cuenta!),
    enabled: !!cuenta && !propia,
    staleTime: 60_000,
    retry: 1,
  });
  if (!limpio) return { tipo: 'vacio' };
  if (!cuenta) return { tipo: 'invalida' };
  if (propia) return { tipo: 'propia' };
  if (consulta.isPending) return { tipo: 'comprobando' };
  return consulta.data ? { tipo: 'lista', destino: consulta.data } : { tipo: 'sinPanal' };
}
