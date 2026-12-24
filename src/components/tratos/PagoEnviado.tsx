/**
 * Lo que se enseña entre firmar y que la cadena conteste: «tu pago ya salió»,
 * con su transacción, y sin botón de pagar. Solo si la red dice que no conoce
 * la transacción se ofrece intentarlo otra vez, después de mirar la wallet.
 */
import { useTranslation } from 'react-i18next';
import { Loader2, TriangleAlert } from 'lucide-react';
import TxHash from '@/components/TxHash';
import type { PagoEnMarchaVisto } from '@/hooks/usePagoEnMarcha';
import { cn } from '@/lib/utils';

export default function PagoEnviado({
  pago,
  titulo,
  texto,
  paso = null,
  alVolverAMirar,
  className,
}: {
  pago: PagoEnMarchaVisto;
  titulo: string;
  texto: string | null;
  /** Lo que se está haciendo ahora, ya confirmado el pago. */
  paso?: string | null;
  alVolverAMirar: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!pago.enCurso) return null;
  return (
    <div role="status" className={cn('pozo flex flex-col gap-2.5 px-4 py-3.5 text-[0.875rem] leading-relaxed text-ink-2', className)}>
      <p className="flex items-start gap-2.5 font-medium text-ink">
        {pago.noAparece ? (
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-terra" aria-hidden />
        ) : (
          <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-honey" aria-hidden />
        )}
        {pago.noAparece ? t('enCurso.noAparece') : (paso ?? titulo)}
      </p>
      {pago.noAparece ? <p>{t('enCurso.noApareceTexto')}</p> : texto && <p>{texto}</p>}
      {pago.tarda && !pago.noAparece && !paso && <p>{t('enCurso.tarda')}</p>}
      <TxHash hash={pago.enCurso.tx} cadena={pago.enCurso.cadena} />
      {pago.noAparece && (
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button type="button" className="btn btn-linea" onClick={alVolverAMirar}>
            {t('enCurso.volverAMirar')}
          </button>
          <button type="button" className="btn btn-linea" onClick={pago.olvidar}>
            {t('enCurso.otraVez')}
          </button>
        </div>
      )}
    </div>
  );
}
