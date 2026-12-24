/**
 * enviar.ts — Mandar una transacción sin pagarla dos veces.
 *
 * `withRetry` alrededor de `writeContract` firmaba OTRA transacción en cada
 * intento: si el nodo aceptaba la primera y la respuesta se perdía, la segunda
 * salía con otro nonce. Con `createTask`, eso es contratar y pagar dos veces.
 *
 * Aquí se firma UNA vez. El hash se sabe antes de mandarla, y lo que se repite
 * es mandar los mismos bytes: mismo nonce, mismo hash, un solo pago. Es lo
 * mismo que hace la app (`movil/src/lib/mandarFirmada.ts`).
 */
import { encodeFunctionData, keccak256, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem';
import { esRevert, monad, withRetry, type ChainClients } from './chain.js';

/** Se firmó y se mandó, y no se sabe cómo quedó. Quien lo reciba NO puede firmarla otra vez. */
export class QuizaEnviada extends Error {
  constructor(
    readonly hash: Hex,
    causa: unknown,
  ) {
    super(`la transacción ${hash} puede haber salido: compruébala antes de repetirla`, { cause: causa });
    this.name = 'QuizaEnviada';
  }
}

/** ¿El nodo la conoce ya, minada o en espera? */
const laTiene = (clients: ChainClients, hash: Hex): Promise<boolean> =>
  clients.publicClient.getTransaction({ hash }).then(
    () => true,
    () => false,
  );

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** El nodo contestó que ya la tiene: es un sí. */
const YA_LA_TIENE = /already known|known transaction|already imported|transaction already exists/i;
/** El nodo contestó que no la quiere. Un corte, un 429 o un 502 no dicen nada de si entró. */
const LA_RECHAZA =
  /insufficient funds|insufficient balance|exceeds the balance|intrinsic gas|exceeds block gas|gas limit|underpriced|fee cap|max fee|nonce too (low|high)|invalid sender|invalid signature|chain ?id|reserve balance/i;

const textoDe = (err: unknown): string => {
  let e: unknown = err;
  const partes: string[] = [];
  for (let i = 0; i < 8 && e; i++) {
    partes.push(e instanceof Error ? `${e.message} ${String((e as { details?: unknown }).details ?? '')}` : String(e));
    e = (e as { cause?: unknown }).cause;
  }
  return partes.join(' ');
};

export interface Llamada {
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
}

/**
 * Simula, firma una vez, manda y espera el recibo. Un revert o un rechazo del
 * nodo salen tal cual: esa no salió. Lo que no se sabe sale como `QuizaEnviada`.
 */
export async function mandarContrato(
  clients: ChainClients,
  que: string,
  l: Llamada,
  { pausaMs = 1_500 }: { pausaMs?: number } = {},
): Promise<{ hash: Hex; recibo: TransactionReceipt }> {
  const wallet = clients.walletClient;
  if (!wallet?.account) throw new Error('walletClient no disponible (¿BOT_PRIVATE_KEY configurada?)');
  const cuenta = wallet.account;
  const data = encodeFunctionData({ abi: l.abi as Abi, functionName: l.functionName, args: l.args as unknown[] });
  const base = { to: l.address, data, value: l.value ?? 0n };

  // El gas, estimado aquí y fijado: Monad cobra el límite, no lo gastado.
  const gas = await withRetry(`gas de ${que}`, () => clients.publicClient.estimateGas({ account: cuenta, ...base }));
  const preparada = await withRetry(`preparar ${que}`, () =>
    wallet.prepareTransactionRequest({ ...base, account: cuenta, chain: monad, gas: (gas * 120n) / 100n } as never),
  );
  const firmada = (await wallet.signTransaction(preparada as never)) as Hex;
  const hash = keccak256(firmada);

  let ultimo: unknown;
  let mandada = false;
  for (let intento = 0; intento < 5 && !mandada; intento++) {
    if (intento > 0) await dormir(pausaMs * intento);
    try {
      await clients.publicClient.sendRawTransaction({ serializedTransaction: firmada });
      mandada = true;
    } catch (err) {
      ultimo = err;
      const texto = textoDe(err);
      if (YA_LA_TIENE.test(texto)) mandada = true;
      // Rechazada al primer intento: no había salido nada, y se puede corregir.
      // Después de un corte, un «nonce too low» puede ser ESTA ya minada: lo dice el recibo.
      // Y si el transporte ya había reintentado por su cuenta, «nonce too low»
      // llega en el primer intento con la transacción dentro: se pregunta.
      else if (intento === 0 && LA_RECHAZA.test(texto)) {
        if (!(await laTiene(clients, hash))) throw err;
        mandada = true;
      }
      else console.warn(`[rpc] ${que}: no se sabe si salió (${texto.split('\n')[0]!.slice(0, 160)}); se manda la misma otra vez`);
    }
  }
  // Aun sin un sí del nodo se espera el recibo: si salió, aparece.
  try {
    const recibo = await withRetry(`esperar ${que}`, () => clients.publicClient.waitForTransactionReceipt({ hash, timeout: mandada ? 180_000 : 30_000 }));
    if (recibo.status !== 'success') throw new Error(`${que} revirtió en la cadena (${hash})`);
    return { hash, recibo };
  } catch (err) {
    if (esRevert(err) || (err instanceof Error && err.message.includes('revirtió en la cadena'))) throw err;
    throw new QuizaEnviada(hash, mandada ? err : ultimo);
  }
}
