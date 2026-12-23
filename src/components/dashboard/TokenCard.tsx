/**
 * Panal — TokenCard: tarjeta del token oficial $PANAL (solo mainnet).
 * Datos 100 % on-chain: totalSupply + balanceOf de la wallet conectada.
 * Acciones: ver contrato en el explorer, copiar dirección, añadir a MetaMask
 * (wallet_watchAsset via wagmi useWatchAsset).
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Pieza from '@/components/piezas/Pieza';
import { Check, Copy, ExternalLink, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useReadContract, useWatchAsset } from 'wagmi';
import { formatUnits } from 'viem';
import { panalTokenAbi } from '@/contracts/abis';
import {
  EXPLORER_ADDRESS,
  IS_MAINNET,
  PANAL_TOKEN_ADDRESS,
  activeChain,
} from '@/contracts/config';
import { useWallet } from '@/hooks/useWallet';
import { compacto } from '@/lib/numeros';

export default function TokenCard() {
  const { t } = useTranslation();
  const { connected, address } = useWallet();
  const addr = (address ?? null) as `0x${string}` | null;
  const [copied, setCopied] = useState(false);

  const { data: supply } = useReadContract({
    address: PANAL_TOKEN_ADDRESS,
    abi: panalTokenAbi,
    functionName: 'totalSupply',
    chainId: activeChain.id,
    query: { enabled: IS_MAINNET, staleTime: 300_000, retry: 1 },
  });

  const { data: balance } = useReadContract({
    address: PANAL_TOKEN_ADDRESS,
    abi: panalTokenAbi,
    functionName: 'balanceOf',
    args: addr ? [addr] : undefined,
    chainId: activeChain.id,
    query: { enabled: IS_MAINNET && !!addr, refetchInterval: 15_000, retry: 1 },
  });

  const { watchAsset, isPending: watching } = useWatchAsset({
    mutation: {
      onSuccess: () => toast(t('token.addedToast')),
      onError: (e) =>
        toast.error(
          e.message.includes('User rejected') ? t('hire.step3.rejected') : e.message.split('\n')[0],
        ),
    },
  });

  if (!IS_MAINNET) return null;

  const copy = async () => {
    await navigator.clipboard.writeText(PANAL_TOKEN_ADDRESS);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const addToWallet = () =>
    watchAsset({
      type: 'ERC20',
      options: { address: PANAL_TOKEN_ADDRESS, symbol: 'PANAL', decimals: 18 },
    });

  const short = `${PANAL_TOKEN_ADDRESS.slice(0, 8)}…${PANAL_TOKEN_ADDRESS.slice(-6)}`;

  return (
    <div className="tarjeta flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between md:p-6">
      {/* Identidad + supply + balance */}
      <div className="flex items-center gap-4">
        <Pieza nombre="moneda" ancho={96} className="-my-1 w-20 shrink-0 md:w-24" />
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-[1.375rem] font-bold tracking-[-0.03em] text-ink">
            $PANAL <span className="font-body text-[0.8125rem] font-normal text-coal-mute">· {t('token.official')}</span>
          </p>
          <p className="text-[0.8125rem] text-coal-mute">
            {t('token.supply')}: <span className="text-coal-text">{supply !== undefined ? compacto(Number(formatUnits(supply, 18))) : '…'}</span>
            {connected && (
              <>
                {'  ·  '}
                {t('token.yourBalance')}: <span className="text-honey">{balance !== undefined ? compacto(Number(formatUnits(balance, 18))) : '…'}</span>
              </>
            )}
          </p>
          <div className="flex items-center gap-2">
            <a
              href={EXPLORER_ADDRESS(PANAL_TOKEN_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-[12px] text-coal-mute transition-colors hover:text-honey"
            >
              {short} <ExternalLink size={11} aria-hidden />
            </a>
            <button
              type="button"
              onClick={copy}
              aria-label={t('token.copy')}
              className="btn-icono h-8 w-8"
            >
              {copied ? <Check size={11} className="text-olive" /> : <Copy size={11} />}
            </button>
          </div>
        </div>
      </div>

      {/* Añadir a MetaMask */}
      <button
        type="button"
        onClick={addToWallet}
        disabled={watching}
        className="btn btn-miel w-full md:w-auto md:shrink-0"
      >
        {watching ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} aria-hidden />}
        {t('token.addToWallet')}
      </button>
    </div>
  );
}
