/**
 * Panal — Pagos REALES (PanalEscrow, pagos pull).
 * Bloque grande con `pendingWithdrawals(me)` y botón Withdraw que firma
 * `withdraw()` (patrón de escritura obligatorio; deshabilitado si es 0).
 * Historial: eventos Withdrawal reales del usuario (useWithdrawals, ventanas
 * auto-detectadas por el límite de eth_getLogs). Sin filas mock ni CSV fake.
 */

import { motion } from 'framer-motion';
import { ArrowDownLeft, ExternalLink, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatEther } from 'viem';
import { toast } from 'sonner';
import { gasDeRetirada } from '@/lib/reservaDeGas';
import { panalEscrowV2_5Abi } from '@panal/sdk';
import type { Address } from 'viem';
import { useReadContract } from 'wagmi';
import TxHash from '@/components/TxHash';
import Pieza from '@/components/piezas/Pieza';
import Celda from '@/components/piezas/Celda';
import { ESTADOS } from '@/lib/estados';
import { cn } from '@/lib/utils';
import { useWallet } from '@/hooks/useWallet';
import { useContractAction } from '@/hooks/useContractAction';
import { useWithdrawals } from '@/hooks/useWithdrawals';
import { usePendientes, type Pendiente } from '@/hooks/usePendientes';
import {
  EXPLORER_TX,
  PANAL_ESCROW_ADDRESS,
  V2_ENABLED,
  activeChain,
  clienteDe,
  simboloEn,
  enUnidades,
  escrowV3De,
  explorerTxEn,
  nombreDeCadena,
  publicClient,
  type SimboloMoneda,
} from '@/contracts/config';
import { panalEscrowAbi } from '@/contracts/abis';
import { escrowDe } from '@/lib/escrow';
import { formatImporte } from './data';
import { Dinero } from '@/components/piezas/Pinta';
import { tintaDeCadena, tintaDeMoneda } from '@/components/piezas/tintas';

/** La etiqueta de cada moneda. */
const ETIQUETA: Record<SimboloMoneda | 'ETH', string> = {
  MON: 'payments.rowNative',
  ETH: 'payments.rowEth',
  $PANAL: 'payments.rowToken',
  USDC: 'payments.rowUsdc',
};

/**
 * Fila de pendiente por moneda y escrow: pendingWithdrawals(token, me) y
 * botón withdraw(token) con el patrón de escritura obligatorio. Cada escrow
 * guarda su saldo, así que se retira de cada uno por separado.
 */
function PendingRow({ p, onMined }: { p: Pendiente; onMined: () => void }) {
  const { t } = useTranslation();
  const { address } = useWallet();
  const pending = p.cantidad;

  const action = useContractAction({ onMined });

  const pendingNum = pending !== undefined ? enUnidades(pending, p.currency) : null;
  const canWithdraw = pending !== undefined && pending > 0n && !action.busy;
  const symbol = p.simbolo;
  const token = p.currency;

  return (
    <li
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4',
        // Con algo que retirar, la fila se enciende: es lo que se viene a hacer.
        canWithdraw && 'bg-honey-soft',
      )}
    >
      <div className="min-w-0">
        <p className="text-[0.8125rem] text-ink-3">
          {t(ETIQUETA[symbol])}
          {p.cadena !== activeChain.id && (
            <>
              {' · '}
              <span className={tintaDeCadena(p.cadena)}>{nombreDeCadena(p.cadena)}</span>
            </>
          )}
          {p.version === 'v2' && ` · ${t('payments.escrowAnterior')}`}
        </p>
        <p className={cn('mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[1.25rem] font-bold leading-tight tabular-nums', pending ? 'text-honey' : 'text-ink-3')}>
          {pendingNum === null ? '…' : formatImporte(pendingNum)}
          <span className={cn('whitespace-nowrap text-[0.6em] font-semibold', tintaDeMoneda(symbol, p.cadena))}>{symbol}</span>
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        {action.txHash && !action.mined && !action.reverted ? (
          <a
            href={explorerTxEn(p.cadena, action.txHash)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-s btn-linea"
          >
            <Loader2 size={13} className="animate-spin" aria-hidden />
            {t('hire.step3.confirming')}
            <ExternalLink size={12} />
          </a>
        ) : action.mined && action.txHash ? (
          <a
            href={explorerTxEn(p.cadena, action.txHash)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-s btn-linea"
          >
            {t('dashReal.txConfirmed', { red: nombreDeCadena(p.cadena) })}
            <ExternalLink size={12} />
          </a>
        ) : pending === 0n ? (
          <span className="text-[0.8125rem] text-ink-3">{t('payments.nothingToWithdraw')}</span>
        ) : (
          <button
            type="button"
            onClick={async () => {
              // Gas fijado a mano: sin él, Monad puede cobrar por retirar más
              // de lo que se retira. Ver `gasDeRetirada`.
              // Cada escrow en su cadena: el de Base se retira en Base.
              const enBase = p.cadena !== activeChain.id;
              const llamada = {
                ...(enBase ? { address: escrowV3De(p.cadena), abi: panalEscrowV2_5Abi } : escrowDe(p.version)),
                functionName: 'withdraw',
                args: [token],
              } as const;
              try {
                const gas = await gasDeRetirada(clienteDe(p.cadena) as never, { ...llamada, account: address as Address });
                void action.run({ ...llamada, gas, chainId: p.cadena });
              } catch {
                toast(t('dashReal.txFailed'), { description: t('dashReal.gasFueraDeRango') });
              }
            }}
            disabled={!canWithdraw}
            className="btn btn-miel"
          >
            {action.signing && <Loader2 size={15} className="animate-spin" aria-hidden />}
            {action.signing ? t('hire.step3.signing') : t('payments.withdraw')}
          </button>
        )}
      </div>
    </li>
  );
}

export default function PaymentsSection() {
  const { t, i18n } = useTranslation();
  const { address } = useWallet();
  const addr = (address ?? null) as `0x${string}` | null;

  const withdrawals = useWithdrawals();
  const pendientes = usePendientes();
  /**
   * Qué filas se enseñan: del v2.5 (donde va todo lo nuevo), MON y $PANAL
   * siempre y USDC si hay algo; del v2, solo lo que quede por retirar.
   */
  const filas = pendientes.pendientes.filter(
    (p) =>
      (p.version === 'v2_5' && p.cadena === activeChain.id && p.simbolo !== 'USDC') ||
      (p.cantidad !== undefined && p.cantidad > 0n),
  );

  const { data: pending, refetch: refetchPending } = useReadContract({
    address: PANAL_ESCROW_ADDRESS,
    abi: panalEscrowAbi,
    functionName: 'pendingWithdrawals',
    args: addr ? [addr] : undefined,
    chainId: activeChain.id,
    query: { enabled: !!addr, refetchInterval: 15_000, retry: 1 },
  });

  // Tras minarse withdraw(): refresca pendiente + historial.
  const action = useContractAction({
    onMined: () => {
      withdrawals.refetch();
      void refetchPending();
    },
  });

  const pendingMon = pending !== undefined ? Number(formatEther(pending)) : null;
  const canWithdraw = pending !== undefined && pending > 0n && !action.busy;

  const doWithdraw = async () => {
    const llamada = { address: PANAL_ESCROW_ADDRESS, abi: panalEscrowAbi, functionName: 'withdraw' } as const;
    try {
      const gas = await gasDeRetirada(publicClient as never, { ...llamada, account: address as Address });
      void action.run({ ...llamada, gas });
    } catch {
      toast(t('dashReal.txFailed'), { description: t('dashReal.gasFueraDeRango') });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Pendiente de retiro + Withdraw real (v2: una fila por moneda) */}
      {V2_ENABLED && filas.length > 0 && (
        <div className="tarjeta overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            <Pieza nombre="pago" ancho={72} className="-my-2 w-16 shrink-0" />
            <div className="min-w-0">
              <h3 className="titulo-ficha">{t('payments.pending')}</h3>
              <p className="text-[0.8125rem] text-ink-3">{t('payments.pendingHint')}</p>
            </div>
          </div>
          <ul className="divide-y divide-line">
            {filas.map((p) => (
              <PendingRow
                key={`${p.cadena}-${p.version}-${p.currency}`}
                p={p}
                onMined={() => {
                  pendientes.refetch();
                  withdrawals.refetch();
                }}
              />
            ))}
          </ul>
        </div>
      )}
      {!V2_ENABLED && (
      <div className="flex flex-col gap-5 tarjeta p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow text-ink-3">{t('payments.pending')}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 tabular-nums text-[1.625rem] font-medium leading-none text-honey">
            {pendingMon === null ? '…' : formatImporte(pendingMon)}
            <span className={cn('text-[0.5em]', tintaDeMoneda('MON'))}>MON</span>
          </p>
          <p className="mt-2 text-[0.8125rem] text-ink-3">{t('payments.pendingHint')}</p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {action.txHash && !action.mined && !action.reverted ? (
            <a
              href={EXPLORER_TX(action.txHash)}
              target="_blank"
              rel="noreferrer"
              className="btn btn-s btn-linea"
            >
              <Loader2 size={13} className="animate-spin" aria-hidden />
              {t('hire.step3.confirming')}
              <ExternalLink size={12} />
            </a>
          ) : action.mined && action.txHash ? (
            <a
              href={EXPLORER_TX(action.txHash)}
              target="_blank"
              rel="noreferrer"
              className="btn btn-s btn-linea"
            >
              {t('dashReal.txConfirmed', { red: nombreDeCadena(activeChain.id) })}
              <ExternalLink size={12} />
            </a>
          ) : (
            <button
              type="button"
              onClick={doWithdraw}
              disabled={!canWithdraw}
              className="btn btn-miel"
            >
              {action.signing && <Loader2 size={15} className="animate-spin" aria-hidden />}
              {action.signing ? t('hire.step3.signing') : t('payments.withdraw')}
            </button>
          )}
          {pending !== undefined && pending === 0n && (
            <span className="text-[0.75rem] text-ink-3">{t('payments.nothingToWithdraw')}</span>
          )}
        </div>
      </div>
      )}

      {/* Historial real de retiros */}
      {withdrawals.loading ? (
        <div className="flex items-center justify-center gap-2 tarjeta py-10 text-ink-3">
          <Loader2 size={16} className="animate-spin" /> {t('tasks.loading')}
        </div>
      ) : withdrawals.withdrawals.length > 0 ? (
        <div className="overflow-hidden tarjeta">
          <ul className="divide-y divide-line">
            {withdrawals.withdrawals.map((w, i) => (
              <motion.li
                key={`${w.txHash}-${i}`}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: Math.min(i * 0.05, 0.4) }}
              >
                <div className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-honey-soft">
                  <Celda Icono={ArrowDownLeft} color={ESTADOS.aprobado.color} tamano={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9375rem] font-medium text-ink">
                      {t('payments.withdrawalRow')}
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-ink-3">
                      {w.timestamp > 0
                        ? new Date(w.timestamp * 1000).toLocaleString(i18n.language, {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : `#${w.blockNumber.toString()}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[1rem] font-bold tabular-nums">
                      <Dinero cantidad={`+${formatImporte(enUnidades(w.amountWei, w.token))}`} simbolo={simboloEn(w.token, w.cadena)} />
                    </span>
                    <TxHash hash={w.txHash} cadena={w.cadena} className="text-[0.6875rem]" />
                  </div>
                </div>
              </motion.li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="tarjeta flex flex-col items-center gap-3 px-6 py-8 text-center">
          <Pieza nombre="wallet" ancho={128} className="w-28" />
          <p className="text-[0.9375rem] text-ink-2">{t('payments.emptyHistory')}</p>
        </div>
      )}
    </div>
  );
}
