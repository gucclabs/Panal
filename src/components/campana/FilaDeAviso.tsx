import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Pieza from '@/components/piezas/Pieza';
import { describir, haceCuanto } from '@/components/campana/describir';
import type { Campana } from '@/hooks/useCampana';
import type { AvisoDeCampana } from '@/lib/campana';
import { cn } from '@/lib/utils';

/**
 * Un aviso: su dibujo, de qué va, qué ha pasado y cuándo. Toda la tarjeta lleva
 * a donde se resuelve; el botón solo sale en los que piden hacer algo.
 */
export default function FilaDeAviso({
  aviso,
  campana,
  nuevo,
  compacta = false,
  alAbrir,
}: {
  aviso: AvisoDeCampana;
  campana: Campana;
  nuevo: boolean;
  /** En el panel de la cabecera: sin botón. */
  compacta?: boolean;
  alAbrir?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const d = describir(aviso, t, i18n.language, campana);
  return (
    <Link
      to={d.ruta}
      onClick={alAbrir}
      className={cn('aviso group', nuevo && 'aviso-nuevo')}
    >
      <Pieza nombre={d.pieza} ancho={compacta ? 48 : 56} anchoMovil={48} className={cn('shrink-0', compacta ? 'w-12' : 'w-12 sm:w-14')} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[0.78125rem] font-semibold text-[#f0d09a]">
          <span className="min-w-0 truncate">{d.rotulo}</span>
          <span className="ms-auto shrink-0 font-medium text-ink-3">{haceCuanto(aviso.cuando, campana.ahora, t, i18n.language)}</span>
          {nuevo && <span className="size-2 shrink-0 rounded-full bg-honey" role="img" aria-label={t('campana.nuevo')} />}
        </span>
        <span className="aviso-titulo">{d.titulo}</span>
        <span className="mt-1 block text-[0.84375rem] leading-[1.45] text-ink-2">{d.texto}</span>
        {!compacta && d.boton && <span className={cn('btn btn-s mt-3', d.entrega ? 'btn-lechuga' : 'btn-miel')}>{d.boton}</span>}
      </span>
    </Link>
  );
}
