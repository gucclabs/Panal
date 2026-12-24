/**
 * Panal — esperar el recibo de una transacción ya firmada, sin rendirse.
 *
 * Una vez firmada, la transacción es de la red: que el RPC conteste «límite
 * excedido», que se corte el wifi o que el bloque tarde no quiere decir que no
 * haya salido. `waitForTransactionReceipt` de viem sí se rinde —a los 180 s, o
 * a la primera lectura que falla—, y quien esperaba así decía «No se pudo
 * pagar» con el pago hecho y el botón activo: el segundo clic pagaba otra vez.
 *
 * Aquí solo hay tres finales, y los tres son ciertos:
 *
 *   - llega el recibo (bueno o revertido: lo dice su `status`),
 *   - `TxNoAparece`: diez minutos después el nodo CONTESTA que no la conoce, ni
 *     minada ni en espera. Es lo único que permite ofrecer otro intento, y aun
 *     entonces quien firma mira antes su wallet,
 *   - se cierra la página. Por eso lo que cuesta dinero apunta antes su hash
 *     (`pagosEnCurso.ts`) y al volver se sigue esperando.
 *
 * Lo usan la web y la app.
 */
import { TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type TransactionReceipt } from 'viem';
import { clienteDe } from '@/contracts/config';

/** Desde cuándo se le pregunta al nodo si de verdad la conoce. */
export const PLAZO_PARA_APARECER_MS = 10 * 60_000;

/** Lo que tarda en avisarse de que va lenta: Monad y Base confirman en segundos. */
export const TARDA_MS = 25_000;

/** Pasados diez minutos, el nodo contesta que no conoce la transacción. */
export class TxNoAparece extends Error {
  readonly hash: Hex;
  constructor(hash: Hex) {
    super(`la red no conoce la transacción ${hash}`);
    this.name = 'TxNoAparece';
    this.hash = hash;
  }
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Si la red conoce una transacción. `no` solo cuando el nodo lo CONTESTA: un
 * fallo de red o de límite es `noSeSabe`, que no permite concluir nada.
 */
export async function txAparece(cadena: number, hash: Hex): Promise<'si' | 'no' | 'noSeSabe'> {
  const cliente = clienteDe(cadena);
  const recibo = await cliente.getTransactionReceipt({ hash }).then(
    () => 'si' as const,
    (err) => (err instanceof TransactionReceiptNotFoundError ? ('no' as const) : ('noSeSabe' as const)),
  );
  if (recibo !== 'no') return recibo;
  return cliente.getTransaction({ hash }).then(
    () => 'si' as const,
    (err) => (err instanceof TransactionNotFoundError ? ('no' as const) : ('noSeSabe' as const)),
  );
}

export interface OpcionesDeEspera {
  /** Cuándo se firmó (ms). Al retomar una espera, la hora apuntada. */
  desde?: number;
  /** Para las pruebas. */
  plazoMs?: number;
  /** Para las pruebas: la pausa entre intentos cuando el nodo falla. */
  pausaMs?: number;
}

/**
 * Espera el recibo de una transacción firmada. Un corte, un límite del RPC o un
 * bloque lento no la acaban: se sigue preguntando, cada vez más espaciado.
 *
 * Si la wallet la aceleró, devuelve el recibo de la que la sustituyó (lo mira
 * viem); si la canceló, también, y quien llama lo nota porque no trae el evento
 * que esperaba.
 */
export async function esperarRecibo(cadena: number, hash: Hex, o: OpcionesDeEspera = {}): Promise<TransactionReceipt> {
  const desde = o.desde ?? Date.now();
  const limite = desde + (o.plazoMs ?? PLAZO_PARA_APARECER_MS);
  const primera = o.pausaMs ?? 1_500;
  let pausa = primera;
  for (;;) {
    try {
      // Hasta el plazo de un tirón; después, a ratos, para poder volver a mirar.
      const queda = Math.max(limite - Date.now(), Math.min(60_000, o.plazoMs ?? 60_000));
      return await clienteDe(cadena).waitForTransactionReceipt({ hash, timeout: queda });
    } catch {
      if (Date.now() >= limite && (await txAparece(cadena, hash)) === 'no') {
        // Dos veces, separadas: un nodo atrasado puede no conocer todavía lo
        // que otro del mismo RPC ya tiene.
        await dormir(primera * 2);
        if ((await txAparece(cadena, hash)) === 'no') throw new TxNoAparece(hash);
      }
      await dormir(pausa);
      pausa = Math.min(pausa * 1.6, 20_000);
    }
  }
}

/**
 * El hash de una transacción que se firmó y se mandó, pero que el nodo no llegó
 * a confirmar que la tenía (la red se cortó en ese momento). La wallet del
 * teléfono lo pone en su error (`movil/src/lib/mandarFirmada.ts`); wagmi y viem
 * lo envuelven, así que se busca por toda la cadena de causas.
 */
export function hashQuizaEnviado(err: unknown): Hex | null {
  let e: unknown = err;
  for (let i = 0; i < 12 && e && typeof e === 'object'; i++) {
    const h = (e as { hashQuizaEnviado?: unknown }).hashQuizaEnviado;
    if (typeof h === 'string' && /^0x[0-9a-fA-F]{64}$/.test(h)) return h as Hex;
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

/** Para el `.catch` de una firma: el hash de la que quizá salió, o el mismo error. */
export function oLaQuizaEnviada(err: unknown): Hex {
  const hash = hashQuizaEnviado(err);
  if (hash) return hash;
  throw err;
}
