/**
 * Panal — firmar y mandar desde una wallet del llavero.
 *
 * Este es el archivo que rompe la frontera: hasta ahora, una wallet creada en
 * el teléfono era una dirección y doce palabras, y para mover algo había que
 * escribir esas doce palabras en otra wallet. Aquí se firma con la clave que ya
 * está en el móvil.
 *
 * NO PASA POR WAGMI, Y ES A PROPÓSITO
 *
 * El resto de la app firma por WalletConnect: se manda la petición a la wallet
 * de la persona, que abre su app y aprueba. Eso vale cuando la clave es suya y
 * está fuera. Aquí la clave es esta, está dentro, y no hay a quién preguntar:
 * se construye un `WalletClient` de viem con la cuenta local y se manda al RPC
 * directamente. Meterlo en wagmi habría exigido escribir un conector entero
 * para que el único cliente fuera esta misma pantalla.
 *
 * El precio de eso está dicho en la pantalla: aquí no hay una segunda app que
 * enseñe lo que se firma. Lo que se ve antes de pulsar es lo único que hay, así
 * que la hoja de confirmación enseña destino y cantidad enteros.
 */

import { createWalletClient, encodeFunctionData, erc20Abi, http } from 'viem';
import type { Account } from 'viem';
import { CADENA_BASE } from '@panal/sdk';
import { activeChain, baseMainnet, clienteDe } from '@/contracts/config';
import { monedaEnvio, type Moneda } from '@/lib/envio';
import { esperarRecibo, hashQuizaEnviado } from '@/lib/esperarRecibo';
import { mandarFirmada } from '~/lib/mandarFirmada';

/** Lo que dijo el nodo, ya clasificado. La pantalla lo escribe en su idioma. */
export type PegaRed =
  | 'noLlega'
  | 'sinSaldo'
  | 'otraEnMarcha'
  | 'sinRed'
  | 'cancelado'
  | 'rechazada';

/** `hash` también cuando la red se cortó al mandarla: puede haber salido, y se espera como las demás. */
export type Resultado = { ok: true; hash: `0x${string}` } | { ok: false; pega: PegaRed };

export interface Orden {
  cuenta: Account;
  moneda: Moneda;
  /** Ya en unidades mínimas: lo que devolvió `revisar`. */
  wei: bigint;
  destino: `0x${string}`;
  /** La cadena por la que sale: Monad (por defecto) o Base. */
  cadena?: number;
}

function cliente(cuenta: Account, cadena: number) {
  // La cadena va en el cliente: viem firma con su chainId, y una firma de una
  // cadena no vale en la otra (EIP-155).
  const chain = cadena === CADENA_BASE ? baseMainnet : activeChain;
  return createWalletClient({
    account: cuenta,
    chain,
    transport: http(chain.rpcUrls.default.http[0]),
  });
}

/**
 * Manda, y devuelve el hash sin esperar a que entre en un bloque.
 *
 * Van separados a propósito: el hash existe en cuanto el nodo acepta la
 * transacción, y enseñarlo entonces —en vez de dejar la pantalla girando— es lo
 * que permite a quien manda ir a mirarlo al explorador si algo tarda.
 */
export async function enviar({ cuenta, moneda, wei, destino, cadena = activeChain.id }: Orden): Promise<Resultado> {
  const publicClient = clienteDe(cadena);
  try {
    // La moneda en SU cadena: el USDC de Base no es el de Monad.
    const { token } = monedaEnvio(moneda, cadena);
    // Con el gas FIJADO. Monad cobra el límite entero, y si se deja a viem lo
    // rellena con `eth_fillTransaction`, que el nodo a veces infla: así se fue
    // una retirada de 1,092 MON entera en gas. `eth_estimateGas` es fiable;
    // un MON a una wallet normal son 21.000 exactos.
    let hash: `0x${string}`;
    if (token === null) {
      const estimado = await publicClient.estimateGas({ account: cuenta, to: destino, value: wei });
      const gas = estimado > 21_000n ? (estimado * 11n + 9n) / 10n : estimado;
      hash = await mandarFirmada(cliente(cuenta, cadena), { to: destino, value: wei, gas }, cadena);
    } else {
      const llamada = { address: token, abi: erc20Abi, functionName: 'transfer', args: [destino, wei] } as const;
      const estimado = await publicClient.estimateContractGas({ ...llamada, account: cuenta });
      hash = await mandarFirmada(
        cliente(cuenta, cadena),
        { to: token, data: encodeFunctionData(llamada), gas: (estimado * 11n + 9n) / 10n },
        cadena,
      );
    }
    return { ok: true, hash };
  } catch (e) {
    const quiza = hashQuizaEnviado(e);
    if (quiza) return { ok: true, hash: quiza };
    return { ok: false, pega: traducir(e) };
  }
}

/**
 * Espera a que entre en un bloque, sin rendirse. `false` si se revirtió. Lanza
 * `TxNoAparece` si a los diez minutos la red contesta que no la conoce.
 */
export async function esperar(hash: `0x${string}`, cadena: number = activeChain.id, desde?: number): Promise<boolean> {
  const recibo = await esperarRecibo(cadena, hash, { desde });
  return recibo.status === 'success';
}

/**
 * Los errores del nodo, clasificados para poder decirlos en cristiano.
 *
 * Un `execution reverted` o un JSON-RPC -32000 en medio de la pantalla no le
 * dice a nadie qué hacer. Lo que sí dice algo es «te falta MON para la
 * comisión», que además es el fallo que se va a llevar nueve de cada diez.
 *
 * Devuelve la clave y no la frase: este archivo firma transacciones, no sabe
 * en qué idioma está la app.
 */
export function traducir(e: unknown): PegaRed {
  const texto = (e instanceof Error ? `${e.name} ${e.message}` : String(e)).toLowerCase();
  if (texto.includes('insufficient funds') || texto.includes('exceeds the balance')) return 'noLlega';
  if (texto.includes('transfer amount exceeds balance')) return 'sinSaldo';
  if (texto.includes('nonce')) return 'otraEnMarcha';
  if (texto.includes('timeout') || texto.includes('fetch') || texto.includes('network'))
    return 'sinRed';
  if (texto.includes('user rejected')) return 'cancelado';
  return 'rechazada';
}
