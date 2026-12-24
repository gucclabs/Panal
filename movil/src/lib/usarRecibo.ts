/**
 * El recibo de lo que se acaba de firmar, sin rendirse.
 *
 * `useWaitForTransactionReceipt` de wagmi da ERROR si no puede leer el recibo
 * —un límite del RPC, tres minutos sin red—, y con ese error las hojas volvían
 * a enseñar su botón con la transacción ya mandada: el siguiente toque era otro
 * pago. Y no distinguía ese caso del único que sí permite repetir: que la
 * cadena la haya revertido.
 *
 * Aquí `isError` es SOLO «la cadena la revirtió». No poder leer es seguir
 * esperando (`useTxReceipt`, el mismo de la web).
 */
import type { Hash, TransactionReceipt } from 'viem';
import { useTxReceipt } from '@/hooks/useTxReceipt';

export interface Recibo {
  /** En la cadena, y bien. */
  isSuccess: boolean;
  /** En la cadena, y revertida: gastó gas y no hizo nada. */
  isError: boolean;
  /** Mandada y sin confirmar. */
  isLoading: boolean;
  /** El recibo, solo si salió bien. */
  data: TransactionReceipt | undefined;
}

export function useRecibo({ hash, chainId }: { hash: Hash | undefined; chainId?: number }): Recibo {
  const r = useTxReceipt(hash, chainId);
  return { isSuccess: r.mined, isError: r.reverted, isLoading: r.confirming, data: r.mined ? r.receipt : undefined };
}
