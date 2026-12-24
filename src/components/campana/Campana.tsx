import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, SlidersHorizontal } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import FilaDeAviso from '@/components/campana/FilaDeAviso';
import ListaDeAnuncios from '@/components/campana/ListaDeAnuncios';
import BarraDePestanas from '@/components/campana/BarraDePestanas';
import type { Pestana } from '@/components/campana/pestanas';
import Recompensas from '@/components/campana/Recompensas';
import { useNuevosMientrasMira } from '@/components/campana/usarNuevos';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';
import { HEX } from '@/components/piezas/hex';
import { useCampana } from '@/hooks/useCampana';
import { cn } from '@/lib/utils';

/** Los que caben en el panel; el resto, en su página. */
const EN_EL_PANEL = 5;

/**
 * La campana de la cabecera, con lo último en un panel. En la propia página de
 * lo nuevo es un enlace: abriría lo mismo encima de sí mismo.
 */
export default function Campana({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const c = useCampana();
  const [abierta, setAbierta] = useState(false);
  const [pestana, setPestana] = useState<Pestana>('avisos');
  const vistos = useNuevosMientrasMira(c, abierta && pestana === 'avisos');
  const n = c.nuevos.size;
  const nombre = n > 0 ? t('campana.abrirConNuevos', { n }) : t('campana.abrir');
  const cerrar = () => setAbierta(false);

  const dentro = (
    <>
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon points={HEX} />
      </svg>
      <Bell size={18} strokeWidth={2.1} className="relative" aria-hidden />
      {n > 0 && <span className="cuenta-de-avisos cuenta-de-campana">{n > 9 ? '9+' : n}</span>}
    </>
  );

  if (pathname === '/novedades') {
    return (
      <Link to="/novedades#avisos" aria-label={nombre} title={t('campana.avisos')} className={cn('boton-hex boton-hex-puesto', className)}>
        {dentro}
      </Link>
    );
  }

  return (
    <Popover
      open={abierta}
      onOpenChange={(v) => {
        setAbierta(v);
        // Se abre por los avisos; sin nada que contar, por los anuncios.
        if (v) setPestana(c.avisos.length > 0 || c.anuncios.length === 0 ? 'avisos' : 'anuncios');
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={nombre} title={t('campana.avisos')} className={cn('boton-hex', abierta && 'boton-hex-puesto', className)}>
          {dentro}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={12}
        collisionPadding={12}
        // Sin esto la primera pestaña sale con el cerco del teclado al abrir con el ratón.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus();
        }}
        className="panel-de-campana flex w-[min(27rem,calc(100vw-1.5rem))] flex-col rounded-[26px] border-[1.5px] p-[1.125rem]"
        aria-label={t('campana.avisos')}
        data-lenis-prevent
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="aviso-titulo !mt-0 !text-[1.3125rem]">
            <Frase texto={t('campana.titulo')} />
          </h2>
          <Link to="/novedades#ajustes" onClick={cerrar} aria-label={t('campana.ajustes')} title={t('campana.ajustes')} className="boton-hex">
            <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
              <polygon points={HEX} />
            </svg>
            <SlidersHorizontal size={16} strokeWidth={2.1} className="relative" aria-hidden />
          </Link>
        </div>
        <BarraDePestanas puesta={pestana} poner={setPestana} nuevos={vistos.size || n} idDeCuerpo="cuerpo-de-campana" className="mt-3" />
        <div id="cuerpo-de-campana" role="tabpanel" className="cuerpo-de-campana">
          {pestana === 'avisos' &&
            (c.avisos.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <Pieza nombre="campana" ancho={96} className="w-24" />
                <p className="texto-ficha mt-3 text-ink-2">{c.conectada ? t('campana.vacio') : t('campana.conecta')}</p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {c.avisos.slice(0, EN_EL_PANEL).map((a) => (
                  <li key={a.id}>
                    <FilaDeAviso aviso={a} campana={c} nuevo={vistos.has(a.id)} compacta alAbrir={cerrar} />
                  </li>
                ))}
              </ul>
            ))}
          {pestana === 'anuncios' && <ListaDeAnuncios campana={c} compacta alAbrir={cerrar} />}
          {pestana === 'recompensas' && <Recompensas campana={c} compacta alAbrir={cerrar} />}
        </div>
        <Link to={`/novedades#${pestana}`} onClick={cerrar} className="btn btn-miel mx-auto mt-4 flex w-fit">
          {t('campana.verTodo')}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
