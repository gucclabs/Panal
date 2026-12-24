/**
 * Panal — a quién han suspendido de los que tienen un encargo mío sin entregar.
 *
 * El escrow V3 deja recuperar el dinero en el momento si suspenden a quien
 * trabaja antes de que entregue (`cancelTask` mira PanalBans), sin esperar a que
 * venza el plazo. La web y la app no lo miraban, así que el botón no salía.
 */
import type { Address } from 'viem';
import { panalBansAbi } from '@panal/sdk';
import { bansDe, cadenaDeTarea, clienteDe } from '@/contracts/config';
import { ESTADO, type VersionEscrow } from '@/lib/escrow';

const CERO = '0x0000000000000000000000000000000000000000';

interface TareaConTrabajador {
  id: bigint;
  version: VersionEscrow;
  status: number;
  worker: Address;
  role: 'client' | 'worker';
  trabajadorSuspendido?: boolean;
}

/**
 * Apunta en cada tarea mía sin entregar si quien la hace está suspendido. Una
 * lectura por persona y cadena. Si no se puede leer, la tarea se queda como
 * estaba: el botón no sale, y el contrato sigue mandando.
 */
export async function marcarSuspendidos<T extends TareaConTrabajador>(tareas: T[]): Promise<T[]> {
  const porLeer = new Map<string, Promise<boolean>>();
  const leer = (cadena: number, quien: Address): Promise<boolean> => {
    const clave = `${cadena}:${quien.toLowerCase()}`;
    const ya = porLeer.get(clave);
    if (ya) return ya;
    const lectura = clienteDe(cadena)
      .readContract({ address: bansDe(cadena), abi: panalBansAbi, functionName: 'isBanned', args: [quien] })
      .then(Boolean, () => false);
    porLeer.set(clave, lectura);
    return lectura;
  };
  return Promise.all(
    tareas.map(async (t) => {
      // Solo las del V3: el escrow v2 no mira las suspensiones para cancelar.
      const sinEntregar = t.version === 'v2_5' && t.role === 'client' && t.status === ESTADO.Abierta;
      if (!sinEntregar || t.worker.toLowerCase() === CERO) return t;
      return (await leer(cadenaDeTarea(t.id), t.worker)) ? { ...t, trabajadorSuspendido: true } : t;
    }),
  );
}
