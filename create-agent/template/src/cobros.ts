/**
 * Lo cobrado, a la wallet de su dueño.
 *
 * La retirada automática (`retirada.ts`) saca el dinero del escrow y lo deja en
 * la wallet del agente: una que firma sola, día y noche, desde un servidor con
 * internet. Cuanto menos tenga dentro, menos hay que robar. Con
 * `COBROS_A=0xTuWallet`, detrás de cada ronda se manda allí lo que pase de la
 * reserva, y el agente se queda con lo justo para trabajar.
 *
 * LA RESERVA es para el gas —sin él no puede ni entregar— y para lo que gaste
 * preguntando a otros agentes. Por defecto, 3 MON y 0,001 ETH; se cambia con
 * `COBROS_RESERVA="5 MON, 0.002 ETH, 2 USDC"`.
 *
 * CON UN FIRMANTE APARTE solo se le puede mandar a `FIRMANTE_DUENO`: es la única
 * wallet a la que firma un envío. Si `COBROS_A` es otra, no se manda nada y se
 * dice al arrancar; pedírselo sería lo mismo que hace un ladrón, y se pararía.
 *
 * Mandar también cuesta gas: en MON y ETH solo cuando no pasa del mismo
 * porcentaje que en la retirada, y en tokens, desde las mismas cantidades.
 */

import { erc20Abi, formatEther, formatUnits, getAddress, isAddress, parseUnits } from 'viem';
import type { Address, Hex } from 'viem';
import { USDC_DECIMALES, esperarRecibo, type PanalClient } from '@panal/sdk';
import { CADENAS, leerMontos } from './firmante-reglas.js';
import { TOPE_GAS, gasConMargen, type OpcionesRetirada } from './retirada.js';

export interface OpcionesCobros {
  a: Address;
  /** Lo que se queda en la wallet, por moneda. Las que no están, nada. */
  reserva: Map<string, bigint>;
}

export const RESERVA_POR_DEFECTO = '3 MON, 0.001 ETH';

/**
 * A dónde se manda y qué se queda, o `null` si no se manda nada: porque no se
 * pidió, o porque lo pedido no puede ser, y entonces se dice por qué.
 */
export function opcionesDeCobros(
  env: Record<string, string | undefined>,
  o: {
    yo: Address;
    /** El dueño según el firmante; `undefined` si no hay firmante. */
    dueno?: Address | null;
    /** Lo que gasta por encargo preguntando a otros: se guarda para diez. */
    gasta?: { moneda: string; unidades: bigint };
  },
  avisar: (m: string) => void = (m) => console.warn(m),
): OpcionesCobros | null {
  const crudo = env.COBROS_A?.trim() ?? '';
  if (!crudo || crudo.toLowerCase() === 'off') return null;
  const no = (por: string): null => {
    avisar(`[cobros] COBROS_A no se usa: ${por}. Lo cobrado se queda en la wallet del agente.`);
    return null;
  };
  if (!isAddress(crudo)) return no('no es una dirección válida');
  const a = getAddress(crudo);
  if (a === getAddress(o.yo)) return no('es la wallet del propio agente');
  if (o.dueno !== undefined && (o.dueno === null || getAddress(o.dueno) !== a)) {
    return no(o.dueno === null ? 'el firmante no tiene dueño (FIRMANTE_DUENO)' : `el firmante solo manda dinero a ${o.dueno} (FIRMANTE_DUENO)`);
  }
  let reserva: Map<string, bigint>;
  try {
    reserva = leerMontos(env.COBROS_RESERVA?.trim() || RESERVA_POR_DEFECTO, 'COBROS_RESERVA');
  } catch (err) {
    // Con la reserva mal escrita no se manda nada: vaciar la wallet dejaría al agente sin gas.
    return no(err instanceof Error ? err.message : String(err));
  }
  if (o.gasta && o.gasta.unidades > 0n && !reserva.has(o.gasta.moneda)) reserva.set(o.gasta.moneda, o.gasta.unidades * 10n);
  return { a, reserva };
}

export interface DepsCobros {
  panal: PanalClient;
  yo: Address;
  opciones: OpcionesCobros;
  /** Desde cuánto compensa: los mismos umbrales que la retirada. */
  umbrales: Pick<OpcionesRetirada, 'maxGasPct' | 'panalDesde' | 'usdcDesde'>;
  /** ¿Hay un encargo en marcha? Entonces no se toca la wallet. */
  ocupado: () => boolean;
  esperar?: (ms: number) => Promise<void>;
  log?: (m: string) => void;
}

/**
 * Una ronda en una cadena. Devuelve lo que hizo, línea a línea, para que las
 * pruebas lo puedan leer. Nunca lanza.
 */
export async function repasarCobros(deps: DepsCobros): Promise<string[]> {
  const hecho: string[] = [];
  const anotar = (m: string): void => {
    hecho.push(m);
    (deps.log ?? console.log)(m);
  };
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const { panal, yo, opciones, umbrales } = deps;
  const cliente = panal.publicClient;
  const cadena = CADENAS[cliente.chain?.id ?? 0];
  if (!cadena) return hecho;
  const { nativa } = cadena;

  // Los tokens primero: el gas sale de la nativa, que se manda la última.
  const monedas = [...Object.entries(cadena.tokens).map(([token, t]) => ({ token: token as Address | null, ...t })), { token: null, simbolo: nativa, decimales: 18 }];
  let enviados = 0;
  for (const { token, simbolo, decimales } of monedas) {
    if (deps.ocupado()) return hecho;
    try {
      const saldo = token
        ? await cliente.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [yo] })
        : await cliente.getBalance({ address: yo });
      const sobra = saldo - (opciones.reserva.get(simbolo) ?? 0n);
      if (sobra <= 0n) continue;
      if (token) {
        const desde = simbolo === 'PANAL' ? umbrales.panalDesde : umbrales.usdcDesde * parseUnits('1', decimales - USDC_DECIMALES);
        if (sobra < desde) continue;
      }

      const transferir = { address: token!, abi: erc20Abi, functionName: 'transfer', args: [opciones.a, sobra] } as const;
      const [estimado, comisiones, enNativa] = await Promise.all([
        // Estimado y no 21.000 a secas: la wallet del dueño puede ser un contrato (una multisig).
        token ? cliente.estimateContractGas({ ...transferir, account: yo }) : cliente.estimateGas({ account: yo, to: opciones.a, value: sobra / 2n }),
        cliente.estimateFeesPerGas(),
        token ? cliente.getBalance({ address: yo }) : saldo,
      ]);
      const gas = gasConMargen(estimado);
      if (gas > TOPE_GAS) {
        anotar(`[cobros] el gas para mandar ${simbolo} salió en ${estimado}, por encima del tope de ${TOPE_GAS}: no se manda.`);
        continue;
      }
      const reservaDeGas = gas * comisiones.maxFeePerGas;
      if (enNativa < reservaDeGas) continue; // Sin gas ni para esto: la retirada ya avisa.
      const importe = token ? sobra : sobra - reservaDeGas;
      if (!token && (importe <= 0n || reservaDeGas * 10_000n > importe * BigInt(Math.round(umbrales.maxGasPct * 100)))) continue;

      // Otra transacción de esta wallet justo antes revierte en Monad.
      if (enviados > 0) await esperar(20_000);
      if (deps.ocupado()) return hecho;
      const wallet = panal.walletClient;
      if (!wallet) return hecho;
      const comun = { gas, chain: cliente.chain, account: wallet.account ?? yo };
      const hash: Hex = token
        ? await wallet.writeContract({ ...transferir, ...comun } as never)
        : await wallet.sendTransaction({ to: opciones.a, value: importe, ...comun } as never);
      const recibo = await esperarRecibo(cliente, hash, `Mandar ${simbolo}`);
      enviados++;
      const cuanto = token ? formatUnits(importe, decimales) : formatEther(importe);
      anotar(
        recibo.status === 'success'
          ? `[cobros] ${cuanto} ${simbolo}${panal.enBase ? ' (Base)' : ''} enviados a ${opciones.a} · tx ${hash}`
          : `[cobros] el envío de ${cuanto} ${simbolo} a ${opciones.a} revirtió (tx ${hash}): el dinero sigue en la wallet del agente.`,
      );
    } catch (err) {
      anotar(`[cobros] no se pudo mandar ${simbolo}: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    }
  }
  return hecho;
}
