import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Check, Copy, FileCode2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ContractInfo } from '@/data/protocol';
import { cn } from '@/lib/utils';

export interface ContractChipProps {
  contract: ContractInfo;
  className?: string;
  /** El explorador de su cadena. Por defecto, MonadVision (los de Monad). */
  explorador?: { nombre: string; direccion: (addr: string) => string };
}

/**
 * Chip de contrato (protocolo.md S1): pill mono con hairline, icono FileCode2,
 * copy de la dirección (toast) y link a MonadVision. Hover: y -2 + borde honey.
 */
export default function ContractChip({ contract, className, explorador }: ContractChipProps) {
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
    <div className={cn('inline-flex', className)}>
      <div className="btn btn-s btn-linea flex-wrap gap-x-2 gap-y-1 transition-[transform,border-color] hover:-translate-y-0.5">
        <FileCode2 size={14} className="text-monad-mist" aria-hidden />
        <span className="font-semibold text-ink">{contract.name}</span>
        <span className="text-ink-3">{contract.addressShort}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center text-ink-3 transition-colors hover:text-monad-mist"
          aria-label={t('protocolPage.chip.copyAria', { name: contract.name })}
        >
          {copied ? <Check size={12} className="text-olive" /> : <Copy size={12} />}
        </button>
        <span className="h-3.5 w-px bg-line" aria-hidden />
        <a
          href={explorador ? explorador.direccion(contract.address) : `https://monadvision.com/address/${contract.address}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-monad-mist transition-colors hover:text-monad-mist"
        >
          {explorador?.nombre ?? 'MonadVision'}
          <ArrowUpRight size={11} aria-hidden />
        </a>
      </div>
    </div>
  );
}
