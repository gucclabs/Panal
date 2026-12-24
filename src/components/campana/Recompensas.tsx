import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import HexAvatar from '@/components/HexAvatar';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';
import { DIBUJO_DE_LOGRO } from '@/components/campana/describir';
import type { Campana } from '@/hooks/useCampana';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { diasQueQuedan, type Logro, type RegaloDeChat } from '@/lib/recompensas';
import { diasLegibles } from '@/lib/tratos';
import { cn } from '@/lib/utils';

/** La pestaña de las recompensas: el chat de regalo y las siete celdas. */
export default function Recompensas({ campana, compacta = false, alAbrir }: { campana: Campana; compacta?: boolean; alAbrir?: () => void }) {
  return (
    <div className={cn('grid', compacta ? 'gap-3' : 'gap-5 lg:grid-cols-2')}>
      <ChatDeRegalo campana={campana} compacta={compacta} alAbrir={alAbrir} />
      <Logros logros={campana.logros} compacta={compacta} />
    </div>
  );
}

function ChatDeRegalo({ campana, compacta, alAbrir }: { campana: Campana; compacta: boolean; alAbrir?: () => void }) {
  const { t } = useTranslation();
  return (
    <section className={cn('cuadro cuadro-monad', compacta ? '!rounded-[22px]' : 'md:!p-7')}>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-ink', compacta ? 'aviso-titulo !mt-0 !text-[1.1875rem]' : 'titulo-seccion')}>
            <Frase texto={t('campana.regalo.titulo')} />
          </h2>
          <p className={cn('mt-2 leading-relaxed', compacta ? 'text-[0.8125rem]' : 'text-[0.9375rem]')}>{t('campana.regalo.texto')}</p>
        </div>
        <Pieza nombre="regalo" ancho={compacta ? 64 : 104} anchoMovil={72} className={cn('shrink-0', compacta ? 'w-16' : 'w-[4.5rem] md:w-[6.5rem]')} />
      </div>
      {campana.regalos.length > 0 ? (
        <ul className="mt-5 flex flex-col gap-2.5">
          {campana.regalos.map((r) => (
            <li key={r.agente}>
              <Regalo regalo={r} ahora={campana.ahora} alAbrir={alAbrir} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 flex flex-1 flex-wrap items-center gap-x-5 gap-y-3 rounded-[18px] bg-[rgba(11,9,23,.72)] px-4 py-3.5">
          <p className="min-w-[12rem] flex-1 text-[0.875rem] leading-relaxed text-ink-2">{t('campana.regalo.vacio')}</p>
          <Link to="/mercado" onClick={alAbrir} className="btn btn-s btn-miel">
            {t('campana.regalo.boton')}
          </Link>
        </div>
      )}
    </section>
  );
}

function Regalo({ regalo: r, ahora, alAbrir }: { regalo: RegaloDeChat; ahora: number; alAbrir?: () => void }) {
  const { t, i18n } = useTranslation();
  const logoDe = useLogoDeAgente();
  const quedan = diasQueQuedan(r, ahora);
  return (
    <Link
      to={`/chat/onchain-${r.agente}`}
      onClick={alAbrir}
      className="flex items-center gap-3 rounded-[18px] bg-[rgba(11,9,23,.72)] px-3.5 py-3 transition-colors hover:bg-[rgba(11,9,23,.95)]"
    >
      <HexAvatar seed={r.agente} logo={logoDe(r.agente)} alt="" size={44} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="nombre font-display font-medium text-ink">{r.nombre}</span>
          <span className="text-[0.84375rem] font-semibold text-[#f0d09a]">{t('campana.regalo.quedan', { dias: diasLegibles(quedan, i18n.language) })}</span>
        </span>
        <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#0b0917]" aria-hidden>
          <span className="block h-full rounded-full bg-honey" style={{ width: `${Math.max(4, Math.min(100, (quedan / r.dias) * 100))}%` }} />
        </span>
      </span>
    </Link>
  );
}

/** Dónde va cada celda, contando desde la del centro: en anchos y altos de una. */
const SITIOS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -1],
  [0.78, -0.5],
  [0.78, 0.5],
  [0, 1],
  [-0.78, 0.5],
  [-0.78, -0.5],
];

/** El hexágono de cada celda, con las puntas a los lados como el del logo. */
const CELDA = '1.5,43.3 25.75,1.3 74.25,1.3 98.5,43.3 74.25,85.3 25.75,85.3';

export function Logros({ logros, compacta }: { logros: readonly Logro[]; compacta: boolean }) {
  const { t } = useTranslation();
  const llenas = logros.filter((l) => l.cuando !== null).length;
  return (
    <section className={cn('tarjeta flex flex-col', compacta ? 'rounded-[22px] p-4' : 'p-5 md:p-7')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className={compacta ? 'aviso-titulo !mt-0 !text-[1.1875rem]' : 'titulo-seccion !text-ink'}>
          <Frase texto={t('campana.logros.titulo')} />
        </h2>
        <p className="text-[0.84375rem] font-semibold text-[#f0d09a]">{t('campana.logros.cuenta', { van: llenas, de: logros.length })}</p>
      </div>
      {/* El panal no se le da la vuelta en árabe y en urdu: es un dibujo. */}
      <ul dir="ltr" className={cn('panalito', compacta && 'panalito-chico')}>
        {logros.map((l, i) => {
          const lleno = l.cuando !== null;
          const [x, y] = SITIOS[i] ?? [0, 0];
          const nombre = t(`campana.logro.${l.id}.n`);
          const pista = `${nombre}. ${t(`campana.logro.${l.id}.x`)} ${lleno ? t('campana.logros.lleno') : t('campana.logros.van', { van: l.van, de: l.de })}`;
          return (
            <li key={l.id} className={cn('panalito-celda', lleno && 'panalito-llena')} style={{ '--x': x, '--y': y } as React.CSSProperties} title={pista}>
              <svg viewBox="0 0 100 86.6" aria-hidden>
                <polygon points={CELDA} />
              </svg>
              <Pieza nombre={DIBUJO_DE_LOGRO[l.id]} ancho={64} className="panalito-dibujo" />
              <span className="panalito-nombre">{nombre}</span>
              {!lleno && l.de > 1 && l.van > 0 && <span className="panalito-van">{t('campana.logros.van', { van: l.van, de: l.de })}</span>}
              <span className="sr-only">{pista}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-auto pt-3 text-center text-[0.84375rem] leading-relaxed text-ink-2">{t('campana.logros.pie')}</p>
    </section>
  );
}
