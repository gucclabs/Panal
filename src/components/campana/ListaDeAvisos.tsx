import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import FilaDeAviso from '@/components/campana/FilaDeAviso';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';
import { Switch } from '@/components/ui/switch';
import { usePreferenciasDeAvisos, type Campana } from '@/hooks/useCampana';
import { useWallet } from '@/hooks/useWallet';
import { CLASES_DE_AVISO, porDias, type ClaseDeAviso } from '@/lib/campana';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

type Filtro = 'todo' | ClaseDeAviso;

/** La pestaña de los avisos, en su página: por días, con sus filtros. */
export default function ListaDeAvisos({ campana, vistos }: { campana: Campana; vistos: ReadonlySet<string> }) {
  const { t } = useTranslation();
  const { connect } = useWallet();
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const { avisos, ahora } = campana;
  const hay = useMemo(() => new Set(avisos.map((a) => a.clase)), [avisos]);
  // Solo se ofrecen los filtros que enseñan algo.
  const filtros: Filtro[] = ['todo', ...CLASES_DE_AVISO.filter((c) => hay.has(c))];
  const puesto = filtros.includes(filtro) ? filtro : 'todo';
  const grupos = porDias(puesto === 'todo' ? avisos : avisos.filter((a) => a.clase === puesto), ahora);
  const nuevos = avisos.filter((a) => vistos.has(a.id)).length;

  return (
    <div>
      {filtros.length > 2 && (
        <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label={t('campana.filtros.aria')}>
          {filtros.map((f) => (
            <button key={f} type="button" aria-pressed={puesto === f} onClick={() => setFiltro(f)} className={cn('filtro-de-aviso', puesto === f && 'filtro-puesto')}>
              {t(`campana.filtros.${f}`)}
            </button>
          ))}
        </div>
      )}

      {grupos.length === 0 ? (
        campana.cargando ? (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-ink-3" aria-hidden />
          </div>
        ) : (
          <div className="tarjeta flex flex-col items-center px-6 py-12 text-center">
            <Pieza nombre="vacio" ancho={160} className="w-36" />
            <h2 className="titulo-seccion mt-4">
              <Frase texto={t('campana.vacioTitulo')} />
            </h2>
            <p className="texto-ficha mt-3 max-w-md text-ink-2">{t('campana.vacio')}</p>
          </div>
        )
      ) : (
        <div className={cn('grid gap-x-5 gap-y-9', grupos.length > 1 && 'lg:grid-cols-2')}>
          {grupos.map((g, i) => (
            <section key={g.dia} aria-label={t(`campana.${g.dia}`)} className="min-w-0">
              <div className="mb-3 flex min-h-8 items-center justify-between gap-3">
                <h2 className="titulo-ficha text-honey">{t(`campana.${g.dia}`)}</h2>
                {i === 0 && nuevos > 0 && <span className="text-[0.8125rem] font-semibold text-ink-3">{t('campana.sinLeer', { n: nuevos })}</span>}
              </div>
              <ul className="flex flex-col gap-3">
                {g.avisos.map((a) => (
                  <li key={a.id}>
                    <FilaDeAviso aviso={a} campana={campana} nuevo={vistos.has(a.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {!campana.conectada && (
        <div className="tarjeta mt-6 flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
          <Pieza nombre="wallet" ancho={72} className="w-16 shrink-0" />
          <p className="texto-ficha min-w-0 flex-1 text-ink-2">{t('campana.conecta')}</p>
          <button type="button" onClick={connect} className="btn btn-miel shrink-0">
            {t('nav.connect')}
          </button>
        </div>
      )}

      <Ajustes />
    </div>
  );
}

const DIBUJO: Record<ClaseDeAviso, NombreDePieza> = {
  dinero: 'pago',
  mensajes: 'chat',
  eventos: 'regalo',
  recompensas: 'reputacion',
  panal: 'telefono',
};

/** Qué cuenta en la campana, y hasta dónde llega un aviso en la web. */
function Ajustes() {
  const { t } = useTranslation();
  const [preferencias, poner] = usePreferenciasDeAvisos();
  return (
    <section id="ajustes" className="mt-12 scroll-mt-28 lg:grid lg:grid-cols-[1fr_1.1fr] lg:items-start lg:gap-10">
      <div>
        <h2 className="titulo-seccion">
          <Frase texto={t('campana.clases.titulo')} />
        </h2>
        <p className="texto-ficha mt-3 max-w-md text-ink-2">{t('campana.clases.texto')}</p>
        <p className="texto-ficha mt-3 max-w-md text-ink-2">{t('campana.limite')}</p>
        <Link to="/app" className="btn btn-miel mt-5">
          {t('campana.verApp')}
        </Link>
      </div>
      <ul className="tarjeta mt-6 overflow-hidden lg:mt-0">
        {CLASES_DE_AVISO.map((c, i) => (
          <li key={c}>
            <label className={cn('flex cursor-pointer items-center gap-3.5 px-4 py-3', i > 0 && 'border-t border-raya')}>
              <Pieza nombre={DIBUJO[c]} ancho={48} className="w-11 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="nombre block font-display font-medium text-ink">{t(`campana.clases.${c}.n`)}</span>
                <span className="mt-0.5 block text-[0.84375rem] leading-snug text-ink-2">{t(`campana.clases.${c}.x`)}</span>
              </span>
              <Switch checked={preferencias[c]} onCheckedChange={(v) => poner(c, v)} aria-label={t(`campana.clases.${c}.n`)} />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
