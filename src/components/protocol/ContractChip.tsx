import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import type { ContractInfo } from '@/data/protocol';
import { cn } from '@/lib/utils';
import { TINTA_BASE, TINTA_MONAD } from '@/components/piezas/tintas';

export interface ContractChipProps {
  contract: ContractInfo;
  className?: string;
  /** El explorador de su cadena. Por defecto, MonadVision (los de Monad). */
  explorador?: { nombre: string; direccion: (addr: string) => string };
  /** Donde el nombre ya está escrito encima. */
  sinNombre?: boolean;
}

/** Dónde está un contrato: su dirección, que se copia, y su página en el explorador. */
export default function ContractChip({ contract, className, explorador, sinNombre }: ContractChipProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(contract.address);
    } catch {
      /* portapapeles no disponible: el toast igualmente confirma la acción */
    }
    setCopied(true);
    toast(t('activity.hashToast'), { icon: <Check size={14} className="text-olive" /> });
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className={cn('max-w-full', className)}>
      <div className="inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[12px] bg-sand px-3 py-1.5 text-[0.8125rem]">
        {!sinNombre && <span className="font-semibold text-ink">{contract.name}</span>}
        <button
          type="button"
          onClick={copy}
          className={cn(
            'inline-flex min-h-[26px] items-center gap-1.5 font-mono text-[0.75rem] transition-colors hover:text-honey',
            explorador?.nombre === 'Basescan' ? TINTA_BASE : TINTA_MONAD,
          )}
          aria-label={t('protocolPage.chip.copyAria', { name: contract.name })}
        >
          {contract.addressShort}
          {copied ? <Check size={13} className="text-olive" /> : <Copy size={13} />}
        </button>
        <a
          href={explorador ? explorador.direccion(contract.address) : `https://monadvision.com/address/${contract.address}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[26px] items-center gap-0.5 font-semibold transition-colors"
        >
          {explorador?.nombre ?? 'MonadVision'}
          <ArrowUpRight size={13} aria-hidden />
        </a>
      </div>
    </div>
  );
}
