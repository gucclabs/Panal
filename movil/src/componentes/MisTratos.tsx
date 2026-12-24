/**
 * «Tus tratos en este teléfono», para que se sepa cuál es cuál y por dónde va.
 *
 * Antes cada fila era el principio del id y una fecha: con dos tratos ya no se
 * distinguían. Ahora cada fila pide su trato al buzón (con la caché de la
 * pantalla del trato), descifra aquí la descripción con la clave guardada en
 * este teléfono y enseña el importe con su moneda y su cadena, el estado y el
 * camino en cinco celdillas (el de `caminoDelTrato`, como la pantalla del trato).
 *
 * Se piden de diez en diez: se guardan hasta cien.
 */
import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import type { Address } from 'viem';
import { cadenaDeTerminos, descifrarOferta, ofertaVigente } from '@panal/sdk';
import { leerTrato, type TratoLeido } from '@/lib/tratos';
import { PASOS_DEL_TRATO } from '@/lib/caminoDelTrato';
import { useCaminoDelTrato } from '@/hooks/useCaminoDelTrato';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import { Apartado } from '~/componentes/Cabecera';
import { SelloDelTrato } from '~/componentes/CaminoDelTrato';
import { estadoDelTrato } from '~/lib/estadoDelTrato';
import { HEX } from '~/componentes/Celda';
import Pieza, { Moneda } from '~/componentes/Pieza';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { ESTADOS } from '~/lib/estados';
import { rutaDeTrato } from '~/lib/enlaceDeTrato';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { llana } from '~/lib/frase';
import CifraJusta from '~/componentes/CifraJusta';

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
      <Apartado titulo={T.trato.mios} className="mt-2" />
      <ul className="en-cascada flex flex-col gap-3">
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
          className="pulsable boton boton-linea"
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
  const color = camino ? ESTADOS[estadoDelTrato(camino)].color : COLOR.arena2;

  return (
    <button
      type="button"
      onClick={() => navegar(rutaDeTrato(guardado.id, guardado.clave))}
      className={`tarjeta pulsable block w-full min-w-0 p-4 text-left ${trato === null ? 'opacity-60' : ''}`}
    >
      {!trato && cargando ? (
        <>
          <span className="esqueleto block h-7 w-32 rounded-full" />
          <span className="esqueleto mt-3 block h-4 w-4/5 rounded" />
          <span className="esqueleto mt-3 block h-6 w-32 rounded" />
          <span className="sr-only">{T.trato.cargando}</span>
        </>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <Pieza nombre={camino ? ESTADOS[estadoDelTrato(camino)].pieza : 'trato'} tamano={60} className="-ml-1 -mt-1" />
            <div className="min-w-0 grow">
              <div className="flex min-h-[28px] items-center justify-between gap-2">
                {camino ? <SelloDelTrato camino={camino} T={T} /> : <span />}
                <span className="shrink-0 text-[12px] text-ink-3">{fecha}</span>
              </div>
              {descripcion ? (
                <p className="mt-2 line-clamp-2 min-w-0 break-words text-[14.5px] font-medium leading-[1.42] [overflow-wrap:anywhere]">{descripcion}</p>
              ) : (
                <p className="mt-1.5 text-[13px] text-ink-2">
                  {trato === null ? T.trato.noExiste : `${llana(T.trato.titulo)} ${guardado.id.slice(0, 8)}…`}
                </p>
              )}
            </div>
          </div>
          {oferta && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <Moneda simbolo={moneda} tamano={30} />
                <span className="flex items-baseline gap-1.5">
                  <CifraJusta
                    texto={new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(Number(oferta.terminos.precio))}
                    tamano={22}
                    hueco="100vw - 232px"
                    className="!leading-none"
                  />
                  <span className="unidad !text-[13px]" style={{ color: colorDeMoneda(moneda) }}>
                    {moneda}
                  </span>
                </span>
              </span>
              <InsigniaDeCadena cadena={cadenaDeTerminos(oferta.terminos)} />
            </div>
          )}
          {/* Los cinco pasos, en celdillas: el nombre del paso ya lo dice el sello. */}
          {camino && (
            <span className="mt-3.5 flex items-center" role="img" aria-label={trato ? T.trato.estado[trato.estado] : undefined}>
              {PASOS_DEL_TRATO.map((p, i) => (
                <Fragment key={p}>
                  {i > 0 && (
                    <span
                      className="h-[3px] min-w-0 grow"
                      style={{ background: i < camino.hechos ? color : COLOR.falta }}
                    />
                  )}
                  <svg viewBox="0 0 40 40" className="-mx-px h-[17px] w-[17px] shrink-0" aria-hidden>
                    <polygon
                      points={HEX}
                      fill={i < camino.hechos ? color : COLOR.hondo}
                      stroke={i < camino.hechos ? color : '#6A5F92'}
                      strokeWidth="4"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Fragment>
              ))}
            </span>
          )}
        </>
      )}
    </button>
  );
}
