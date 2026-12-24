/**
 * Panal — Esperar una transacción SIN dar por buena la que revierte.
 *
 * Una tx que revierte también se mina, también entra en un bloque y también
 * gasta gas: simplemente no hace nada. Lo que distingue una cosa de otra es
 * `receipt.status`. Aquí se mira una vez y se devuelve ya masticado, para no
 * volver a confundirlos.
 *
 * El recibo se pide a viem y no a `useWaitForTransactionReceipt` de wagmi. El
 * de wagmi, cuando el recibo viene revertido, repite la llamada para sacar el
 * motivo y LANZA: el resultado no llega nunca, `reverted` se quedaba en falso y
 * la ventana giraba en «Confirmando…» para siempre. viem devuelve el recibo tal
 * cual, revertido o no.
 *
 * Ya costó un registro de agente en el otro sentido: la web enseñó el tick
 * verde y «registrado con éxito» para una transacción revertida por `already
 * registered`, y el agente no existía en ninguna parte.
 */

import { useQuery } from '@tanstack/react-query';
import type { Hash, TransactionReceipt } from 'viem';
import { activeChain, clienteDe } from '@/contracts/config';

export interface TxReceiptState {
  /** La tx está en vuelo, esperando recibo. */
  confirming: boolean;
  /** Minada Y ejecutada bien. Esto es lo que debe abrir una pantalla de éxito. */
  mined: boolean;
  /** Minada pero revertida: gastó gas y no hizo nada. */
  reverted: boolean;
  /** El recibo crudo (para leer `logs`, por ejemplo). */
  receipt: TransactionReceipt | undefined;
}

export function useTxReceipt(hash: Hash | undefined, chainId?: number): TxReceiptState {
  // Sin cadena, la activa (Monad); una tx de Base se espera en Base.
  const cadena = chainId ?? activeChain.id;
  const { data } = useQuery({
    queryKey: ['recibo', cadena, hash],
    enabled: hash !== undefined,
    // Sin tope de tiempo: una transacción lenta no es una fallida.
    queryFn: () => clienteDe(cadena).waitForTransactionReceipt({ hash: hash as Hash, timeout: 0 }),
    // Un corte de red no la pierde: se sigue preguntando, cada vez más espaciado.
    // También con el teléfono «sin conexión»: en pausa, la espera se daría por
    // terminada y el botón volvería a ofrecer firmar.
    retry: true,
    networkMode: 'always',
    // Un recibo no cambia.
    staleTime: Infinity,
  });
  return {
    // Hay hash y no hay recibo: se está esperando, falle lo que falle al leer.
    confirming: hash !== undefined && data === undefined,
    mined: data?.status === 'success',
    reverted: data?.status === 'reverted',
    receipt: data,
  };
}
