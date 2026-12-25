import { useTranslation } from 'react-i18next';
import { formatMon } from '@/data/agents';
import { finDeAnuncio } from '@/lib/anuncios';
import { porcentajeDeRebaja, type Rebaja } from '@/lib/rebajas';
import { cn } from '@/lib/utils';

/**
 * El descuento de un precio, junto al precio: cuánto baja, lo que costaba y,
 * con `conFin`, hasta cuándo. De dónde sale y cuándo no sale, en `lib/rebajas.ts`.
 *
 * Son `span` y no párrafos porque a veces van dentro de un enlace o un botón.
 */
export default function RebajaDePrecio({
  rebaja,
  simbolo,
  conFin = false,
  className,
}: {
  rebaja: Rebaja;
  simbolo: string;
  conFin?: boolean;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const fin = conFin ? finDeAnuncio(rebaja.anuncio, i18n.language) : null;
  return (
    <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] font-medium leading-none', className)}>
      {/* `bdi`: en árabe y urdu, el signo se iba al otro lado del número. */}
      <bdi className="rounded-[7px] bg-honey px-1.5 py-1 text-[0.75rem] font-bold !leading-none tabular-nums text-[#1a1430]">
        {porcentajeDeRebaja(rebaja.porcentaje, i18n.language)}
      </bdi>
      <span className="sr-only">{t('rebaja.normal')}</span>
      <s className="whitespace-nowrap tabular-nums text-ink-3 decoration-ink-2">
        {formatMon(rebaja.antes)} {simbolo}
      </s>
      {fin && <span className="leading-[1.3] text-[#f0d09a]">{fin.hoy ? t('campana.anuncio.hoy') : t('campana.anuncio.hasta', { dia: fin.dia })}</span>}
    </span>
  );
}
