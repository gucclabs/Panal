import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Loader2 } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';
import type { Traducir } from '@/components/campana/describir';
import type { Campana } from '@/hooks/useCampana';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { estadoDeAnuncio, finDeAnuncio, textoDeAnuncio, type Anuncio } from '@/lib/anuncios';
import { cn } from '@/lib/utils';

/** Cuándo vale, en una frase, y si está abierto (en oliva) o no. */
function cuandoVale(a: Anuncio, t: Traducir, idioma: string, ahora: number): { texto: string; abierto: boolean } {
  const estado = estadoDeAnuncio(a, ahora);
  if (estado === 'terminado') return { texto: t('campana.anuncio.terminado'), abierto: false };
  if (estado === 'pronto') {
    const dia = new Date(a.desde ?? ahora).toLocaleDateString(idioma, { day: 'numeric', month: 'long' });
    return { texto: t('campana.anuncio.desde', { dia }), abierto: false };
  }
  const fin = finDeAnuncio(a, idioma, ahora);
  if (fin) return { texto: fin.hoy ? t('campana.anuncio.hoy') : t('campana.anuncio.hasta', { dia: fin.dia }), abierto: true };
  return { texto: t(a.clase === 'agente' ? 'campana.anuncio.agente' : a.clase === 'evento' ? 'campana.anuncio.evento' : 'campana.anuncio.novedad'), abierto: false };
}

/** La pestaña de los anuncios. En `compacta`, la del panel de la cabecera. */
export default function ListaDeAnuncios({ campana, compacta = false, alAbrir }: { campana: Campana; compacta?: boolean; alAbrir?: () => void }) {
  const { t } = useTranslation();
  const { anuncios } = campana;
  if (anuncios.length === 0) {
    return campana.cargando ? (
      <div className="flex justify-center py-16">
        <Loader2 className="size-6 animate-spin text-ink-3" aria-hidden />
      </div>
    ) : (
      <div className="flex flex-col items-center px-6 py-10 text-center">
        <Pieza nombre="vacio" ancho={140} className="w-28" />
        <p className="texto-ficha mt-4 text-ink-2">{t('campana.anuncio.vacio')}</p>
      </div>
    );
  }
  // El primero, en grande si trae su imagen: es lo que hay abierto ahora.
  const grande = !compacta && anuncios[0].imagen && estadoDeAnuncio(anuncios[0], campana.ahora) !== 'terminado' ? anuncios[0] : null;
  const resto = anuncios.filter((a) => a !== grande);
  return (
    <div className={cn('flex flex-col', compacta ? 'gap-2.5' : 'gap-5')}>
      {grande && <Grande anuncio={grande} campana={campana} />}
      <ul className={cn('grid', compacta ? 'gap-2.5' : 'gap-5', !compacta && resto.length > 1 && 'lg:grid-cols-2')}>
        {resto.map((a) => (
          <li key={a.id}>
            <Chico anuncio={a} campana={campana} compacta={compacta} alAbrir={alAbrir} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Grande({ anuncio: a, campana }: { anuncio: Anuncio; campana: Campana }) {
  const { t, i18n } = useTranslation();
  const logoDe = useLogoDeAgente();
  const x = textoDeAnuncio(a, i18n.language);
  const v = cuandoVale(a, t, i18n.language, campana.ahora);
  return (
    <article className="tarjeta overflow-hidden rounded-[28px]">
      <picture>
        <source media="(max-width: 640px)" srcSet={`/anuncios/${a.imagen}-movil.webp`} width={1260} height={560} />
        <img src={`/anuncios/${a.imagen}.webp`} alt="" width={2400} height={800} decoding="async" className="aspect-[9/4] w-full object-cover min-[641px]:aspect-[3/1]" />
      </picture>
      <div className="p-5 md:p-8">
        <Vale {...v} grande />
        <h2 className="display-l mt-4">
          <Frase texto={x.titulo} />
        </h2>
        <p className="bajada mt-3 max-w-2xl">{x.texto}</p>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-5">
          {a.agentes.length > 0 && (
            <ul className="flex flex-wrap gap-2.5">
              {a.agentes.map((w) => {
                const nombre = campana.nombreDe(w) ?? '';
                return (
                  <li key={w}>
                    <Link to={`/agente/onchain-${w.toLowerCase()}`} aria-label={nombre || w} title={nombre} className="block transition-transform duration-200 hover:-translate-y-0.5">
                      <HexAvatar seed={w.toLowerCase()} logo={logoDe(w)} alt={nombre} size={46} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <Link to={a.enlace} className="btn btn-miel">
            {x.boton}
          </Link>
        </div>
      </div>
    </article>
  );
}

function Chico({ anuncio: a, campana, compacta, alAbrir }: { anuncio: Anuncio; campana: Campana; compacta: boolean; alAbrir?: () => void }) {
  const { t, i18n } = useTranslation();
  const x = textoDeAnuncio(a, i18n.language);
  const v = cuandoVale(a, t, i18n.language, campana.ahora);
  const terminado = estadoDeAnuncio(a, campana.ahora) === 'terminado';
  return (
    <Link to={a.enlace} onClick={alAbrir} className={cn('aviso group h-full', !compacta && 'aviso-amplio', terminado && 'opacity-70')}>
      <Pieza nombre={a.pieza} ancho={compacta ? 52 : 72} anchoMovil={56} className={cn('shrink-0', compacta ? 'w-13' : 'w-14 sm:w-[4.5rem]')} />
      <span className="min-w-0 flex-1">
        <Vale {...v} />
        <span className="aviso-titulo">
          <Frase texto={x.titulo} />
        </span>
        <span className="mt-1.5 block text-[0.875rem] leading-[1.5] text-ink-2">{compacta ? x.aviso : x.texto}</span>
        <span className="mt-2 inline-flex items-center gap-1 text-[0.875rem] font-semibold text-[#f0d09a] transition-colors group-hover:text-honey">
          {x.boton}
          <ChevronRight size={16} strokeWidth={2.4} className="rtl:-scale-x-100" aria-hidden />
        </span>
      </span>
    </Link>
  );
}

function Vale({ texto, abierto, grande = false }: { texto: string; abierto: boolean; grande?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-2 font-semibold',
        abierto ? 'text-[#a9bd78]' : 'text-[#f0d09a]',
        grande ? 'rounded-full bg-[#141120] px-3.5 py-1.5 text-[0.84375rem]' : 'text-[0.78125rem]',
      )}
    >
      {grande && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {texto}
    </span>
  );
}
