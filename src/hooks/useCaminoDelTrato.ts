/**
 * El camino de un trato (`caminoDelTrato`) con lo que hace falta leer para
 * los dos últimos pasos: si el pago cuadra con lo acordado y cómo va el
 * encargo en el escrow de su cadena.
 *
 * Lo usan la página del trato y la lista de «tus tratos», en la web y en la
 * app, con las mismas claves de caché que la parte de «Pagado»: abrir un trato
 * desde la lista no vuelve a leer nada.
 *
 * El encargo solo mueve el camino si el pago está comprobado: uno colado (con
 * menos plazo, otra moneda…) no debe pintar «entregado» ni «cobrado».
 */
import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import type { TratoLeido } from '@/lib/tratos';
import { comprobarPagoDeTrato } from '@/lib/pagarTrato';
import { caminoDelTrato, type CaminoDelTrato } from '@/lib/caminoDelTrato';
import { leerTareaV3 } from '@/hooks/useMyTasks';

export function useCaminoDelTrato(
  trato: TratoLeido | null | undefined,
  yo: Address | null | undefined,
): CaminoDelTrato | null {
  const pagado = trato?.estado === 'pagado' ? trato : null;
  const taskId = pagado?.tarea?.taskId ?? null;
  const valido = !!taskId && /^\d{1,20}$/.test(taskId);
  const pago = useQuery({
    queryKey: ['pago-de-trato', trato?.id, taskId],
    queryFn: () => comprobarPagoDeTrato(pagado!),
    enabled: !!pagado && valido,
    staleTime: 5 * 60_000,
    retry: 2,
  });
  const tarea = useQuery({
    queryKey: ['tarea-de-trato', taskId, yo ?? undefined],
    queryFn: () => leerTareaV3(BigInt(taskId!), yo!),
    enabled: !!yo && valido && pago.data === null,
    refetchInterval: 15_000,
  });
  if (!trato) return null;
  return caminoDelTrato(trato, pago.data === null ? tarea.data : null);
}
