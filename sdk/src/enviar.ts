/**
 * enviar.ts — Mandar una transacción sin pagarla dos veces, y esperarla sin
 * dar por perdido lo que ya salió.
 *
 * Hay dos momentos en los que una transacción firmada «falla» habiendo salido:
 *
 *   - AL MANDARLA: el nodo la acepta y su respuesta se pierde. Quien recibe ese
 *     error firma otra, con otro nonce, y paga dos veces.
 *   - AL ESPERARLA: viem se rinde a la primera lectura que falla. `hireV2_5`
 *     lanzaba con el dinero ya bloqueado, y sin decir el hash.
 *
 * Lo primero lo arregla `conEnvioSeguro` en el transporte de la wallet: el hash
 * se saca de los bytes firmados, y tras un corte se mandan los MISMOS bytes. Lo
 * segundo, `esperarRecibo`: sigue preguntando, y si aun así no lo sabe lanza
 * `TransaccionSinConfirmar`, que lleva el hash y dice que no se repita.
 */
import { keccak256, type Hex, type PublicClient, type TransactionReceipt, type Transport } from 'viem';

/** Firmada y mandada, y no se sabe cómo quedó. Quien la reciba NO puede firmarla otra vez sin mirar `hash`. */
export class TransaccionSinConfirmar extends Error {
  constructor(
    readonly hash: Hex,
    readonly que = 'La transacción',
    causa?: unknown,
  ) {
    super(
      `${que}: la transacción ${hash} está firmada y puede haber salido, pero la red no la ha confirmado. ` +
        'No la repitas: compruébala en el explorador, o síguela esperando con `waitForTransaction(hash)`.',
      { cause: causa },
    );
    this.name = 'TransaccionSinConfirmar';
  }
}

/** Cómo se llama en los errores el permiso previo a un pago en token: sin confirmar, todavía no se ha pagado nada. */
export const EL_PERMISO = 'El approve';

/** La transacción que quizá salió, si el error (o alguna de sus causas) la trae. */
export function sinConfirmar(err: unknown): { hash: Hex; esPermiso: boolean } | null {
  let e: unknown = err;
  for (let i = 0; i < 12 && e && typeof e === 'object'; i++) {
    if (e instanceof TransaccionSinConfirmar) return { hash: e.hash, esPermiso: e.que === EL_PERMISO };
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** El nodo CONTESTÓ que ya la tiene. */
const YA_LA_TIENE = /already known|known transaction|already imported|transaction already exists/i;
/** El nodo CONTESTÓ que no la quiere. Un corte, un 429 o un 502 no dicen nada de si entró. */
const LA_RECHAZA =
  /insufficient funds|insufficient balance|exceeds the balance|intrinsic gas|exceeds block gas|gas limit|underpriced|fee cap|max fee|nonce too (low|high)|nonce is too|invalid sender|invalid signature|chain ?id|reserve balance|oversized|not supported/i;

function textoDe(err: unknown): string {
  const partes: string[] = [];
  let e: unknown = err;
  for (let i = 0; i < 8 && e; i++) {
    partes.push(e instanceof Error ? `${e.message} ${String((e as { details?: unknown }).details ?? '')}` : String(e));
    e = (e as { cause?: unknown }).cause;
  }
  return partes.join(' ');
}

type Peticion = (a: { method: string; params?: unknown }, o?: unknown) => Promise<unknown>;

/**
 * El mismo transporte, mandando las transacciones de forma que un corte no
 * obligue a firmar otra: reintenta con los mismos bytes y, si no hay forma de
 * saberlo, devuelve su hash igual. Lo decide después el recibo.
 *
 * Un rechazo del nodo sale tal cual: esa no salió y se puede corregir.
 */
export function conEnvioSeguro<T extends Transport>(transporte: T, { pausaMs = 1_200 }: { pausaMs?: number } = {}): T {
  return ((opciones: Parameters<T>[0]) => {
    const base = transporte(opciones as never);
    const pedir = base.request as unknown as Peticion;
    const mandar = async (bytes: Hex, a: { method: string; params?: unknown }, o: unknown): Promise<unknown> => {
      const hash = keccak256(bytes);
      const laTiene = async (): Promise<boolean> =>
        (await pedir({ method: 'eth_getTransactionByHash', params: [hash] }).catch(() => null)) != null;
      for (let intento = 0; intento < 4; intento++) {
        if (intento > 0) await dormir(pausaMs * intento);
        try {
          return await pedir(a, o);
        } catch (err) {
          const texto = textoDe(err);
          if (YA_LA_TIENE.test(texto) || (await laTiene())) return hash;
          // «nonce too low» tras un corte puede ser ESTA ya minada, en un nodo
          // que aún no la enseña: eso lo dice el recibo, no este error.
          if (LA_RECHAZA.test(texto) && !(intento > 0 && /nonce too low/i.test(texto))) throw err;
        }
      }
      return hash;
    };
    const request: Peticion = (a, o) => {
      const bytes = a.method === 'eth_sendRawTransaction' ? (a.params as [Hex] | undefined)?.[0] : undefined;
      return bytes ? mandar(bytes, a, o) : pedir(a, o);
    };
    return { ...base, request };
  }) as unknown as T;
}

/**
 * Espera el recibo sin rendirse a la primera lectura que falla. Un revert no es
 * un error aquí: llega con su recibo, y quien llama mira `status`.
 */
export async function esperarRecibo(
  cliente: Pick<PublicClient, 'waitForTransactionReceipt'>,
  hash: Hex,
  que?: string,
  { plazoMs = 180_000, pausaMs = 1_500 }: { plazoMs?: number; pausaMs?: number } = {},
): Promise<TransactionReceipt> {
  const limite = Date.now() + plazoMs;
  let pausa = pausaMs;
  for (;;) {
    try {
      return await cliente.waitForTransactionReceipt({ hash, timeout: Math.max(limite - Date.now(), 1_000) });
    } catch (err) {
      if (Date.now() + pausa >= limite) throw new TransaccionSinConfirmar(hash, que, err);
      await dormir(pausa);
      pausa = Math.min(pausa * 1.6, 15_000);
    }
  }
}
