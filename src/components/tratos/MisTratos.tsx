/**
 * «Tus tratos en este navegador», para que se sepa cuál es cuál.
 *
 * Antes cada fila era el principio del id y una fecha: con dos tratos ya no se
 * distinguían. Ahora cada fila pide su trato al buzón (con la misma caché que
 * la página del trato) y descifra aquí, con la clave guardada en este
 * navegador, la descripción de la oferta que manda: la acordada si la hay, si
 * no la última. La clave no sale del navegador, igual que en la página.
 *
 * Se piden de diez en diez: se guardan hasta cien y no hace falta preguntar
 * por todos para enseñar los primeros.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueries } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { cadenaDeTerminos, descifrarOferta, ofertaVigente } from '@panal/sdk';
import type { Address } from 'viem';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { useWallet } from '@/hooks/useWallet';
import { useCaminoDelTrato } from '@/hooks/useCaminoDelTrato';
import { RayasDelTrato, SelloDelTrato } from '@/components/tratos/CaminoDelTrato';
import { diasLegibles, importeLegible, leerTrato, type TratoLeido } from '@/lib/tratos';
import { cn } from '@/lib/utils';

const POR_TANDA = 10;

type Guardado = { id: string; clave: string; ts: number };

export default function MisTratos({
  tratos,
  titulo = true,
  className = 'mt-10',
}: {
  tratos: Guardado[];
  /** El título «Tus tratos en este navegador». En el panel ya lo pone su sección. */
  titulo?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [cuantos, setCuantos] = useState(POR_TANDA);
  const visibles = tratos.slice(0, cuantos);
  const consultas = useQueries({
    queries: visibles.map((m) => ({
      queryKey: ['trato', m.id],
      queryFn: () => leerTrato(m.id),
      staleTime: 15_000,
      // En tiempo real: si la otra parte acepta o paga, la fila cambia sola.
      refetchInterval: 20_000,
      retry: 1,
    })),
  });

  return (
    <section className={className}>
      {titulo && <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink">{t('trato.mios')}</h2>}
      <ul className="flex flex-col gap-2">
        {visibles.map((m, i) => (
          <li key={m.id}>
            <Fila guardado={m} trato={consultas[i]?.data} cargando={consultas[i]?.isPending ?? true} />
          </li>
        ))}
      </ul>
      {tratos.length > cuantos && (
        <button
          type="button"
          onClick={() => setCuantos((c) => c + POR_TANDA)}
          className="btn btn-linea mt-3 w-full"
        >
          {t('trato.miosVerMas', { n: Math.min(POR_TANDA, tratos.length - cuantos) })}
        </button>
      )}
    </section>
  );
}

function Fila({
  guardado,
  trato,
  cargando,
}: {
  guardado: Guardado;
  /** undefined mientras llega (o si falló); null si el buzón ya no lo tiene. */
  trato: TratoLeido | null | undefined;
  cargando: boolean;
}) {
  const { t, i18n } = useTranslation();
  const idioma = i18n.language;
  const { address } = useWallet();
  const camino = useCaminoDelTrato(trato, address as Address | undefined);
  const oferta = trato
    ? ((trato.aceptado && trato.ofertas.find((o) => o.n === trato.aceptado!.n)) || ofertaVigente(trato))
    : null;
  const contenido = oferta ? descifrarOferta(oferta.sobre, guardado.clave, guardado.id) : null;
  // En una línea o dos: la descripción entera está en la página del trato.
  const descripcion = contenido?.descripcion.replace(/\s+/g, ' ').trim();

  const fecha = new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' }).format(guardado.ts);
  const aviso = trato === null ? t('trato.noExiste') : !trato && cargando ? t('trato.cargando') : null;

  return (
    <Link
      to={`/trato/${guardado.id}#k=${guardado.clave}`}
      className={cn(
        'tarjeta tarjeta-viva group flex items-center gap-3 px-4 py-3.5',
        trato === null && 'opacity-60',
      )}
    >
      <div className="min-w-0 flex-1">
        {descripcion ? (
          <p className="line-clamp-2 text-[0.9375rem] leading-snug text-ink">{descripcion}</p>
        ) : (
          <p className="font-mono text-[0.8125rem] text-ink-2">
            {t('trato.titulo')} {guardado.id.slice(0, 8)}…
          </p>
        )}
        {/* El estado, lo acordado y la fecha. Sin «·» entre todo: en un móvil
            la fecha baja de línea y el punto se quedaba suelto delante. */}
        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.75rem] text-ink-3">
          {camino && <SelloDelTrato camino={camino} />}
          {camino && <RayasDelTrato camino={camino} />}
          {oferta && <InsigniaDeCadena cadena={cadenaDeTerminos(oferta.terminos)} />}
          {oferta && (
            <span className="whitespace-nowrap">
              <span className="font-display text-[0.875rem] font-bold tabular-nums text-ink">{importeLegible(oferta.terminos, idioma)}</span>
              {' · '}
              {diasLegibles(oferta.terminos.plazoDias, idioma)}
            </span>
          )}
          {aviso && <span>{aviso}</span>}
          <span className="ms-auto whitespace-nowrap">{fecha}</span>
        </div>
      </div>
      <ChevronRight size={16} className="shrink-0 text-ink-3 transition-colors group-hover:text-monad-mist rtl:-scale-x-100" aria-hidden />
    </Link>
  );
}
