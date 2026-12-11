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
import { PASOS_DEL_TRATO, type CaminoDelTrato } from '@/lib/caminoDelTrato';
import EtiquetaDeEstado from '@/components/tratos/EtiquetaDeEstado';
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
          className="mt-3 w-full rounded-xl border border-line py-2.5 text-[0.8125rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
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
        'group flex items-center gap-3 rounded-xl border border-line bg-paper px-4 py-3 transition-colors hover:border-honey',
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
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-ink-3">
          {trato && <EtiquetaDeEstado estado={trato.estado} className="px-2.5 py-0.5 text-[0.6875rem]" />}
          {camino && <Progreso camino={camino} />}
          {oferta && <InsigniaDeCadena cadena={cadenaDeTerminos(oferta.terminos)} />}
          {oferta && (
            <span className="whitespace-nowrap">
              <span className="font-mono font-medium text-ink-2">{importeLegible(oferta.terminos, idioma)}</span>
              {' · '}
              {diasLegibles(oferta.terminos.plazoDias, idioma)}
            </span>
          )}
          {aviso && <span>{aviso}</span>}
          <span className="ml-auto whitespace-nowrap">{fecha}</span>
        </div>
      </div>
      <ChevronRight size={16} className="shrink-0 text-ink-3 transition-colors group-hover:text-honey-deep" aria-hidden />
    </Link>
  );
}

/**
 * Por dónde va, en cinco rayas: el mismo camino que la página del trato
 * (`caminoDelTrato`). Miel mientras avanza, verde al terminar, gris si se
 * canceló o se devolvió, y la raya de la entrega en terracota si hay disputa.
 */
function Progreso({ camino }: { camino: CaminoDelTrato }) {
  const { t } = useTranslation();
  const { hechos, desvio } = camino;
  const terminado = hechos === PASOS_DEL_TRATO.length && desvio === null;
  const apagado = desvio === 'cancelado' || desvio === 'caducado' || desvio === 'devuelto';
  const etiqueta = desvio ? t(`trato.camino.corto.${desvio}`) : t(`trato.camino.pasos.${PASOS_DEL_TRATO[Math.max(0, hechos - 1)]}`);
  return (
    <span className="flex items-center gap-0.5" role="img" aria-label={etiqueta} title={etiqueta}>
      {PASOS_DEL_TRATO.map((p, i) => (
        <span
          key={p}
          className={cn(
            'h-1 w-4 rounded-full',
            i >= hechos
              ? 'bg-line'
              : desvio === 'disputa' && i === hechos - 1
                ? 'bg-terra'
                : apagado
                  ? 'bg-ink-3'
                  : terminado
                    ? 'bg-olive'
                    : 'bg-honey',
          )}
        />
      ))}
    </span>
  );
}
