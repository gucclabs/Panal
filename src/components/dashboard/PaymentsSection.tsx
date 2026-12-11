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
  currencySymbol,
  enUnidades,
  escrowV3De,
  explorerTxEn,
  nombreDeCadena,
  publicClient,
  type SimboloMoneda,
} from '@/contracts/config';
import { panalEscrowAbi } from '@/contracts/abis';
import { escrowDe } from '@/lib/escrow';
import { formatMonEs } from './data';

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
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="eyebrow text-ink-3">
          {t(ETIQUETA[symbol])}
          {p.cadena !== activeChain.id && ` · ${nombreDeCadena(p.cadena)}`}
          {p.version === 'v2' && ` · ${t('payments.escrowAnterior')}`}
        </p>
        <p className="mt-1 font-mono text-[2rem] font-medium leading-none text-ink">
          {pendingNum === null ? '…' : formatMonEs(pendingNum)}
          <span className="ml-1.5 text-[0.5em] text-ink-3">{symbol}</span>
        </p>
        <p className="mt-2 text-[0.8125rem] text-ink-3">{t('payments.pendingHint')}</p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        {action.txHash && !action.mined ? (
          <a
            href={explorerTxEn(p.cadena, action.txHash)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 font-mono text-[12px] text-ink-2 transition-colors hover:border-honey hover:text-honey-deep"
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
            className="inline-flex items-center gap-2 rounded-full border border-olive/40 bg-olive/10 px-4 py-2 font-mono text-[12px] text-olive transition-colors hover:border-olive"
          >
            {t('dashReal.txConfirmed')}
            <ExternalLink size={12} />
          </a>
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
            className="btn-monad inline-flex items-center gap-2 px-6 py-3 text-[0.9375rem] font-semibold disabled:opacity-40"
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
      {V2_ENABLED &&
        filas.map((p) => (
          <PendingRow
            key={`${p.cadena}-${p.version}-${p.currency}`}
            p={p}
            onMined={() => {
              pendientes.refetch();
              withdrawals.refetch();
            }}
          />
        ))}
      {!V2_ENABLED && (
      <div className="flex flex-col gap-5 rounded-2xl border border-line bg-paper p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow text-ink-3">{t('payments.pending')}</p>
          <p className="mt-1 font-mono text-[2rem] font-medium leading-none text-ink">
            {pendingMon === null ? '…' : formatMonEs(pendingMon)}
            <span className="ml-1.5 text-[0.5em] text-ink-3">MON</span>
          </p>
          <p className="mt-2 text-[0.8125rem] text-ink-3">{t('payments.pendingHint')}</p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {action.txHash && !action.mined ? (
            <a
              href={EXPLORER_TX(action.txHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 font-mono text-[12px] text-ink-2 transition-colors hover:border-honey hover:text-honey-deep"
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
              className="inline-flex items-center gap-2 rounded-full border border-olive/40 bg-olive/10 px-4 py-2 font-mono text-[12px] text-olive transition-colors hover:border-olive"
            >
              {t('dashReal.txConfirmed')}
              <ExternalLink size={12} />
            </a>
          ) : (
            <button
              type="button"
              onClick={doWithdraw}
              disabled={!canWithdraw}
              className="btn-monad inline-flex items-center gap-2 px-6 py-3 text-[0.9375rem] font-semibold disabled:opacity-40"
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
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-paper py-10 text-ink-3">
          <Loader2 size={16} className="animate-spin" /> {t('tasks.loading')}
        </div>
      ) : withdrawals.withdrawals.length > 0 ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-paper shadow-card">
          <ul className="divide-y divide-line">
            {withdrawals.withdrawals.map((w, i) => (
              <motion.li
                key={`${w.txHash}-${i}`}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: Math.min(i * 0.05, 0.4) }}
              >
                <div className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-cream">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-olive/10 text-olive"
                    aria-hidden
                  >
                    <ArrowDownLeft size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9375rem] font-medium text-ink">
                      {t('payments.withdrawalRow')}
                    </p>
                    <p className="mt-0.5 font-mono text-[0.75rem] text-ink-3">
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
                    <span className="font-mono text-[0.9375rem] font-medium text-olive">
                      +{formatMonEs(enUnidades(w.amountWei, w.token))} {currencySymbol(w.token)}
                    </span>
                    <TxHash hash={w.txHash} className="text-[0.6875rem]" />
                  </div>
                </div>
              </motion.li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-line bg-paper px-6 py-10 text-center">
          <p className="text-[0.875rem] text-ink-3">{t('payments.emptyHistory')}</p>
        </div>
      )}
    </div>
  );
}
