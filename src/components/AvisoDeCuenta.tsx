/**
 * Panal — con quién se está tratando: en rojo, si esa cuenta mandó un archivo que el
 * antivirus reconoció como malware; sin alarma, si todavía no ha terminado nada con
 * nadie. Casi siempre, nada. Ver `useAvisoDeCuenta`. La app tiene el suyo en
 * `movil/src/componentes/AvisoDeCuenta.tsx`.
 */
import { Info, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAvisoDeCuenta } from '@/hooks/useAvisoDeCuenta';
import { cn } from '@/lib/utils';

export default function AvisoDeCuenta({
  cuenta,
  soloMarca,
  className,
}: {
  cuenta: string | null | undefined;
  /** Donde su historial ya está a la vista (la página de un agente), solo lo rojo. */
  soloMarca?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { marca, nueva } = useAvisoDeCuenta(cuenta, soloMarca);
  if (marca === null && !nueva) return null;
  return (
    <div
      role={marca === null ? undefined : 'alert'}
      className={cn(
        'flex items-start gap-2.5 px-4 py-3 text-start text-[0.8125rem] leading-relaxed text-ink-2',
        marca === null ? 'pozo' : 'rounded-2xl border-2 border-[#FF8F7A] bg-[#3B1D17]',
        className,
      )}
    >
      {marca === null ? (
        <Info size={15} className="mt-0.5 shrink-0 text-honey" aria-hidden />
      ) : (
        <ShieldAlert size={15} className="mt-0.5 shrink-0 text-[#FF8F7A]" aria-hidden />
      )}
      <span className="min-w-0 break-words">
        <strong className="block font-semibold text-ink">{marca === null ? t('cuentaAviso.nueva') : t('cuentaAviso.marcada', { firma: marca })}</strong>
        {t(marca === null ? 'cuentaAviso.nuevaNota' : 'cuentaAviso.marcadaNota')}
      </span>
    </div>
  );
}
