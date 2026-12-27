/** Los contratos de un texto ajeno de los que cik tiene algo que decir. Casi siempre, ninguno. */
import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { Address } from 'viem';
import { direccionesDe, mirarDireccion, type AvisoDeContrato } from '@/lib/contratosEnTexto';

export function useContratosDelTexto(texto: string): { direccion: Address; aviso: AvisoDeContrato }[] {
  const direcciones = useMemo(() => direccionesDe(texto), [texto]);
  const mirados = useQueries({
    queries: direcciones.map((d) => ({ queryKey: ['cik-texto', d], queryFn: () => mirarDireccion(d), staleTime: 60 * 60_000, retry: 1 })),
  });
  return direcciones.flatMap((direccion, i) => {
    const aviso = mirados[i]?.data;
    return aviso ? [{ direccion, aviso }] : [];
  });
}
