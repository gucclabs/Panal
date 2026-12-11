/**
 * «Tus tratos en este teléfono», para que se sepa cuál es cuál y por dónde va.
 *
 * Antes cada fila era el principio del id y una fecha: con dos tratos ya no se
 * distinguían. Ahora cada fila pide su trato al buzón (con la caché de la
 * pantalla del trato), descifra aquí la descripción con la clave guardada en
 * este teléfono y enseña el importe con su moneda y su cadena, el estado y el
 * camino en cinco rayas (el de `caminoDelTrato`, como la pantalla del trato).
 *
 * Se piden de diez en diez: se guardan hasta cien.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import type { Address } from 'viem';
import { cadenaDeTerminos, descifrarOferta, ofertaVigente } from '@panal/sdk';
import { leerTrato, type TratoLeido } from '@/lib/tratos';
import { PASOS_DEL_TRATO } from '@/lib/caminoDelTrato';
import { useCaminoDelTrato } from '@/hooks/useCaminoDelTrato';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import Icono from '~/componentes/Icono';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { rutaDeTrato } from '~/lib/enlaceDeTrato';
import type { Textos } from '~/i18n/idiomas';

const POR_TANDA = 10;

type Guardado = { id: string; clave: string; ts: number };

export default function MisTratos({
  tratos,
  yo,
  idioma,
  T,
}: {
  tratos: Guardado[];
  yo: Address | undefined;
  idioma: string;
  T: Textos;
}): React.ReactElement {
  const [cuantos, setCuantos] = useState(POR_TANDA);
  const visibles = tratos.slice(0, cuantos);
  const consultas = useQueries({
    queries: visibles.map((m) => ({
      queryKey: ['trato', m.id],
      queryFn: () => leerTrato(m.id),
      staleTime: 15_000,
      // Si la otra parte acepta o paga, la fila cambia sola.
      refetchInterval: 20_000,
      retry: 1,
    })),
  });
  return (
    <section className="flex shrink-0 flex-col gap-2">
      <p className="mt-1 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">{T.trato.mios}</p>
      <ul className="flex flex-col gap-2">
        {visibles.map((m, i) => (
          <li key={m.id}>
            <Fila
              guardado={m}
              trato={consultas[i]?.data}
              cargando={consultas[i]?.isPending ?? true}
              yo={yo}
              idioma={idioma}
              T={T}
            />
          </li>
        ))}
      </ul>
      {tratos.length > cuantos && (
        <button
          type="button"
          onClick={() => setCuantos((c) => c + POR_TANDA)}
          className="pulsable rounded-full border border-line py-2.5 text-[13px] text-ink-2"
        >
          {T.trato.verTodo}
        </button>
      )}
    </section>
  );
}

function Fila({
  guardado,
  trato,
  cargando,
  yo,
  idioma,
  T,
}: {
  guardado: Guardado;
  /** undefined mientras llega (o si falló); null si el buzón ya no lo tiene. */
  trato: TratoLeido | null | undefined;
  cargando: boolean;
  yo: Address | undefined;
  idioma: string;
  T: Textos;
}): React.ReactElement {
  const navegar = useNavigate();
  const camino = useCaminoDelTrato(trato, yo);
  const oferta = trato ? ((trato.aceptado && trato.ofertas.find((o) => o.n === trato.aceptado!.n)) || ofertaVigente(trato)) : null;
  const contenido = oferta ? descifrarOferta(oferta.sobre, guardado.clave, guardado.id) : null;
  const descripcion = contenido?.descripcion.replace(/\s+/g, ' ').trim();
  const fecha = new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' }).format(guardado.ts);
  const moneda = oferta?.terminos.moneda ?? '';
  const color = colorDeMoneda(moneda);
  const terminado = camino?.hechos === PASOS_DEL_TRATO.length && camino.desvio === null;
  const apagado = !!camino?.desvio && camino.desvio !== 'disputa' && camino.desvio !== 'resuelto';

  return (
    <button
      type="button"
      onClick={() => navegar(rutaDeTrato(guardado.id, guardado.clave))}
      className={`pulsable flex w-full min-w-0 items-center gap-3 rounded-[14px] border border-line bg-cream px-3.5 py-3 text-left ${
        trato === null ? 'opacity-60' : ''
      }`}
    >
      <div className="min-w-0 grow">
        <div className="flex min-w-0 items-start justify-between gap-2">
          {descripcion ? (
            <p className="line-clamp-2 min-w-0 break-words text-[13.5px] leading-[1.4] text-ink [overflow-wrap:anywhere]">{descripcion}</p>
          ) : (
            <p className="font-mono text-[12.5px] text-ink-2">
              {trato === null ? T.trato.noExiste : !trato && cargando ? T.trato.cargando : `${T.trato.titulo} ${guardado.id.slice(0, 8)}…`}
            </p>
          )}
          {oferta && (
            <p className="shrink-0 whitespace-nowrap font-mono text-[13px] font-semibold" style={{ color }}>
              {new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(Number(oferta.terminos.precio))} {moneda}
            </p>
          )}
        </div>
        {camino && (
          <div className="mt-2 flex items-center gap-[3px]" role="img" aria-label={trato ? T.trato.estado[trato.estado] : undefined}>
            {PASOS_DEL_TRATO.map((p, i) => (
              <span
                key={p}
                className="h-[5px] flex-1 rounded-full"
                style={{
                  background:
                    i < camino.hechos
                      ? camino.desvio === 'disputa' && i === camino.hechos - 1
                        ? '#C9653B'
                        : apagado
                          ? '#948DAE'
                          : terminado
                            ? '#92A268'
                            : '#E29A2E'
                      : 'rgba(148,141,174,.2)',
                }}
              />
            ))}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-3">
          {camino && (
            <span
              className={`font-semibold ${
                terminado ? 'text-olive' : camino.desvio === 'disputa' || camino.desvio === 'devuelto' ? 'text-terra' : 'text-ink-2'
              }`}
            >
              {camino.desvio
                ? T.trato.camino.corto[camino.desvio]
                : T.trato.camino.pasos[PASOS_DEL_TRATO[Math.max(0, camino.hechos - 1)]!]}
            </span>
          )}
          {oferta && <InsigniaDeCadena cadena={cadenaDeTerminos(oferta.terminos)} />}
          <span className="ml-auto whitespace-nowrap">{fecha}</span>
        </div>
      </div>
      <Icono nombre="atras" tamano={15} color="#948DAE" className="shrink-0 rotate-180" />
    </button>
  );
}
