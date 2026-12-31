/**
 * Panal — firmar y mandar un cambio de monedas desde una wallet del llavero.
 *
 * Las cuentas y las llamadas viven en `src/lib/intercambio.ts`; aquí solo se
 * firma con la clave del teléfono y se manda, por el mismo camino que un envío
 * (`mandarFirmada`): si la red se corta al mandar, se espera ESA transacción y
 * no se firma otra.
 *
 * Un paso, una transacción. El permiso de lo que se entrega va dentro, por la
 * cantidad exacta: no queda nada autorizado después.
 */
import { createWalletClient, http, parseSignature, type LocalAccount, type PublicClient, type TransactionReceipt } from 'viem';
import { CADENA_BASE } from '@panal/sdk';
import { activeChain, baseMainnet, clienteDe } from '@/contracts/config';
import { esperarRecibo, hashQuizaEnviado } from '@/lib/esperarRecibo';
import { llamadaDe, noncesAbi, permisoDe, type Paso } from '@/lib/intercambio';
import { traducir, type PegaRed } from '~/lib/enviar';
import { mandarFirmada } from '~/lib/mandarFirmada';

export type PegaDeRedDelCambio = PegaRed | 'precioMovido';
export type ResultadoDeCambio = { ok: true; hash: `0x${string}` } | { ok: false; pega: PegaDeRedDelCambio };

/** Lo que vale la firma, contado con el reloj de la CADENA: el del teléfono puede ir mal. */
const VIDA_S = 300n;

/**
 * Los contratos diciendo que llega menos del mínimo: Uniswap con palabras,
 * nad.fun con su código (`InsufficientOutput()`, `ExpiredDeadline()`).
 */
const PRECIO_MOVIDO = /too little received|insufficient (output|weth9)|insufficientoutput|expireddeadline|transaction too old|0xbb2875c3|0xf87d9271/i;

function textoDe(e: unknown): string {
  const partes: string[] = [];
  for (let x = e, i = 0; x && i < 8; i++) {
    partes.push(String((x as Error).message ?? x), String((x as { data?: unknown }).data ?? ''));
    x = (x as { cause?: unknown }).cause;
  }
  return partes.join(' ');
}

/** Firma y manda un paso. Devuelve el hash en cuanto la red lo tiene. */
export async function mandarPaso({
  cuenta,
  paso,
  entra,
  publico = clienteDe(paso.cadena),
}: {
  cuenta: LocalAccount;
  paso: Paso;
  /** Lo que se entrega. En el segundo paso, lo que llegó del primero. */
  entra: bigint;
  /** Para las pruebas. */
  publico?: PublicClient;
}): Promise<ResultadoDeCambio> {
  try {
    const yo = cuenta.address;
    const chain = paso.cadena === CADENA_BASE ? baseMainnet : activeChain;
    const hasta = (await publico.getBlock({ blockTag: 'latest' })).timestamp + VIDA_S;
    let permiso;
    const sinNonce = permisoDe(paso, { yo, entra, nonce: 0n, hasta });
    if (sinNonce) {
      const nonce = await publico.readContract({ address: sinNonce.domain.verifyingContract, abi: noncesAbi, functionName: 'nonces', args: [yo] });
      const { v, r, s, yParity } = parseSignature(await cuenta.signTypedData(permisoDe(paso, { yo, entra, nonce, hasta })!));
      permiso = { v: Number(v ?? BigInt(27 + yParity)), r, s };
    }
    const llamada = llamadaDe(paso, { yo, entra, hasta, permiso });
    // La estimación ejecuta el cambio entero: si no fuera a llegar el mínimo, se
    // sabe aquí y sin pagar comisión. El gas va fijado porque Monad cobra el
    // límite entero; un 20 % de margen, que entre medias el mercado se mueve.
    const estimado = await publico.estimateGas({ account: yo, ...llamada });
    const cliente = createWalletClient({ account: cuenta, chain, transport: http(chain.rpcUrls.default.http[0]) });
    const hash = await mandarFirmada(cliente, { ...llamada, gas: (estimado * 12n + 9n) / 10n }, paso.cadena);
    return { ok: true, hash };
  } catch (e) {
    const quiza = hashQuizaEnviado(e);
    if (quiza) return { ok: true, hash: quiza };
    return { ok: false, pega: PRECIO_MOVIDO.test(textoDe(e)) ? 'precioMovido' : traducir(e) };
  }
}

/**
 * Lo que llegó de la nativa en un paso ya hecho: la diferencia de saldo de ese
 * bloque más la comisión que se pagó en él. Es lo que se cambia en el segundo
 * paso, y ni un MON más de los que ya tenía la wallet. Si no se puede leer, el
 * mínimo, que es lo que el contrato aseguró.
 */
export async function llegoDeNativa(paso: Paso, yo: `0x${string}`, recibo: TransactionReceipt, publico: PublicClient = clienteDe(paso.cadena)): Promise<bigint> {
  try {
    const [antes, despues] = await Promise.all([
      publico.getBalance({ address: yo, blockNumber: recibo.blockNumber - 1n }),
      publico.getBalance({ address: yo, blockNumber: recibo.blockNumber }),
    ]);
    const llego = despues - antes + recibo.gasUsed * recibo.effectiveGasPrice;
    // Si en ese bloque entró otra cosa, no es de este cambio.
    if (llego < paso.minimo) return paso.minimo;
    return llego > paso.sale ? paso.sale : llego;
  } catch {
    return paso.minimo;
  }
}

/** Espera el recibo de un paso. Lanza `TxNoAparece` si la red no conoce la transacción. */
export const reciboDe = (cadena: number, hash: `0x${string}`, desde?: number): Promise<TransactionReceipt> =>
  esperarRecibo(cadena, hash, { desde });

/**
 * Monad revierte un segundo gasto de la misma wallet en los 3 bloques
 * siguientes al primero si la deja con menos de 10 MON
 * (docs.monad.xyz, «Reserve Balance»). Con dos bloques de más, no pasa.
 */
const BLOQUES_ENTRE_PASOS = 5n;

export async function esperarEntrePasos(cadena: number, bloque: bigint, publico: PublicClient = clienteDe(cadena)): Promise<void> {
  if (cadena === CADENA_BASE) return;
  for (let i = 0; i < 40; i++) {
    const ahora = await publico.getBlockNumber({ cacheTime: 0 }).catch(() => 0n);
    if (ahora >= bloque + BLOQUES_ENTRE_PASOS) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}
