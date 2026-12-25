import { finDeAnuncio } from '@/lib/anuncios';
import { porcentajeDeRebaja, type Rebaja } from '@/lib/rebajas';
import { precio } from '~/lib/formato';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';

/**
 * El descuento de un precio, junto al precio: cuánto baja, lo que costaba y,
 * con `conFin`, hasta cuándo. De dónde sale y cuándo no sale, en `lib/rebajas.ts`.
 */
export default function RebajaDePrecio({
  rebaja,
  simbolo,
  conFin = false,
  className = '',
}: {
  rebaja: Rebaja;
  /** Sin él, la cifra tachada va sola y la primera, pegada al precio que lleva la moneda. */
  simbolo?: string;
  conFin?: boolean;
  className?: string;
}): React.ReactElement {
  const T = useTextos();
  const fin = conFin ? finDeAnuncio(rebaja.anuncio, etiquetaIdioma()) : null;
  return (
    <span className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] font-medium leading-none ${className}`}>
      <span className="shrink-0 whitespace-nowrap rounded-[7px] bg-honey px-1.5 py-1 text-[12px] font-bold tabular-nums text-[#1a1430]">
        {porcentajeDeRebaja(rebaja.porcentaje, etiquetaIdioma())}
      </span>
      <span className="sr-only">{T.eventos.precioNormal}</span>
      <s className={`whitespace-nowrap tabular-nums ${simbolo ? 'text-ink-3 decoration-ink-2' : '-order-1 text-[15px] text-ink-2 decoration-honey-clara'}`}>
        {precio(rebaja.antes)}
        {simbolo ? ` ${simbolo}` : ''}
      </s>
      {fin && (
        <span className="leading-[1.3] text-honey-clara">
          {fin.hoy ? T.campana.anuncio.hoy : T.campana.anuncio.hasta.replace('{{dia}}', fin.dia)}
        </span>
      )}
    </span>
  );
}
