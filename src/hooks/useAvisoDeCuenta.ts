/**
 * Lo que conviene saber de la otra parte de un encargo: si mandó un archivo que el
 * antivirus reconoció por su nombre y si todavía no ha terminado nada con nadie.
 *
 * De quien tiene historial no se dice nada, y tampoco si el índice no contesta: un
 * aviso que sale sin motivo enseña a no leer el que sí lo tiene.
 */
import { useQuery } from '@tanstack/react-query';
import { useMarca } from '@/lib/denuncias';
import { esCuentaNueva } from '@/lib/ficha-historial';
import { fetchEncargosDe } from '@/lib/indexer';
import { esDelTablon } from '@/lib/tablonReglas';

export function useAvisoDeCuenta(cuenta: string | null | undefined, soloMarca = false): { marca: string | null; nueva: boolean } {
  // El contrato del tablón no es nadie: en sus encargos, el cliente es otro.
  const de = cuenta && !esDelTablon(cuenta) ? cuenta.toLowerCase() : null;
  const marca = useMarca(de);
  const { data } = useQuery({
    queryKey: ['cuenta-nueva', de],
    queryFn: async () => esCuentaNueva(await fetchEncargosDe(de as string)),
    staleTime: 10 * 60_000,
    enabled: de !== null && !soloMarca,
  });
  return { marca, nueva: marca === null && data === true };
}
