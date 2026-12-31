/**
 * Con qué se cierra un mensaje para un agente que acepta el chat cifrado
 * (`chat-cifrado.ts` del SDK): su clave, el secreto de la conversación y los
 * encargos cifrados de los que se puede hablar.
 *
 * Compartido con la app por el alias `@`.
 */
import { esHilo, hiloDeClave, MAX_ENCARGOS_DEMOSTRADOS, nuevoHilo, type Destinatario, type SealOptions } from '@panal/sdk';
import { getAddress, type Address } from 'viem';
import { miClave, tengoMiClave, tengoSemilla, type Firmar } from '@/lib/cifrado';
import { guardarSecreto, leerSecreto } from '@/lib/historial';
import { getTaskBrief, getTaskSobre } from '@/lib/taskBriefs';

/**
 * El secreto de la conversación con ese agente. Con el mismo, el agente sigue el
 * hilo; sin él, no cuenta nada de lo que se habló cifrado, ni a quien traiga un
 * pago firmado por esta wallet.
 *
 * Si la clave de cifrado de la cuenta está a mano sin pedir ninguna firma, sale
 * de ella: así es el mismo en otro dispositivo con esa wallet. Si no, o si no se
 * puede sacar ahora, uno al azar. Una vez puesto, ya no cambia.
 */
export async function hiloSecreto(cuenta: Address, agente: Address, firmar: Firmar): Promise<string> {
  const ya = leerSecreto(cuenta, agente);
  if (esHilo(ya)) return ya;
  const aMano = tengoMiClave(cuenta) || (await tengoSemilla(cuenta));
  const clave = aMano ? await miClave(cuenta, firmar).catch(() => null) : null;
  const hilo = clave ? hiloDeClave(clave, agente) : nuevoHilo();
  guardarSecreto(cuenta, agente, hilo);
  return hilo;
}

/**
 * Los encargos cifrados que se le hicieron desde aquí, con su texto: hay que
 * demostrar que se conoce para que el agente hable de él. Los que fueron en
 * claro no hacen falta.
 */
export function encargosConocidos(
  tareas: readonly { id: bigint; worker: string; taskHash: string }[],
  agente: Address,
): { id: bigint; brief: string }[] {
  return tareas
    .filter((t) => t.worker.toLowerCase() === agente.toLowerCase())
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(-MAX_ENCARGOS_DEMOSTRADOS)
    .flatMap((t) => {
      const brief = getTaskSobre(t.taskHash) ? getTaskBrief(t.taskHash) : null;
      return brief ? [{ id: t.id, brief }] : [];
    });
}

export async function selloDelChat(o: {
  cuenta: Address;
  agente: Address;
  /** La de `useCifradoDelChat`. */
  clave: Destinatario;
  tareas: readonly { id: bigint; worker: string; taskHash: string }[];
  firmar: Firmar;
}): Promise<SealOptions> {
  return {
    to: { ...o.clave, cuenta: getAddress(o.agente) },
    thread: await hiloSecreto(o.cuenta, o.agente, o.firmar),
    jobs: encargosConocidos(o.tareas, o.agente),
  };
}
