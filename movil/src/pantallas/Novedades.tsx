import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { DIBUJO_DE_LOGRO, describir, haceCuanto } from '@/components/campana/describir';
import { useNuevosMientrasMira } from '@/components/campana/usarNuevos';
import { useCampana, type Campana } from '@/hooks/useCampana';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { useWallet } from '@/hooks/useWallet';
import { estadoDeAnuncio, finDeAnuncio, textoDeAnuncio, type Anuncio } from '@/lib/anuncios';
import { CLASES_DE_AVISO, porDias, type AvisoDeCampana, type ClaseDeAviso } from '@/lib/campana';
import { diasQueQuedan } from '@/lib/recompensas';
import { diasLegibles } from '@/lib/tratos';
import { CabeceraInterior } from '~/componentes/Cabecera';
import { Cuenta } from '~/componentes/Campana';
import Cuadro from '~/componentes/Cuadro';
import Esqueletos from '~/componentes/Esqueletos';
import Frase from '~/componentes/Frase';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import Segmentos from '~/componentes/Segmentos';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import { HABLA_DE_LA_APP, abrirEnlace, anunciosDeAqui, rutaDe, seEnsena, traductor } from '~/lib/campana';
import { pedirPermiso, permisoDeAvisos } from '~/lib/avisos';
import { SIN_PAGOS } from '~/lib/canal';
import { COLOR } from '~/lib/colores';
import { useVolver } from '~/lib/volver';

type Pestana = 'avisos' | 'anuncios' | 'recompensas';
const PESTANAS: readonly Pestana[] = ['avisos', 'anuncios', 'recompensas'];

/**
 * Lo que hay de nuevo: los avisos, los anuncios de Panal y las recompensas. Lo
 * mismo que `/novedades` en la web, con los mismos datos (`useCampana`).
 *
 * La pestaña va en la dirección (`#anuncios`): así una notificación puede abrir
 * la suya y «atrás» desde una ficha vuelve a la que se estaba mirando.
 */
export default function Novedades(): React.ReactElement {
  const T = useTextos();
  const navegar = useNavigate();
  const { hash } = useLocation();
  const c = useCampana();
  const avisos = useMemo(() => c.avisos.filter(seEnsena), [c.avisos]);
  const pestana: Pestana = PESTANAS.find((p) => `#${p}` === hash) ?? 'avisos';
  const vistos = useNuevosMientrasMira(c, pestana === 'avisos');
  const n = avisos.filter((a) => vistos.has(a.id) || c.nuevos.has(a.id)).length;

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.campana.titulo} />} onVolver={useVolver()}>
        <button type="button" onClick={() => navegar('/avisos')} aria-label={T.campana.app.menu} className="pulsable redondo">
          <Icono nombre="ajustes" tamano={18} color={COLOR.tinta} grosor={2.1} />
        </button>
      </CabeceraInterior>
      <Segmentos
        rol="tab"
        etiqueta={T.campana.abrir}
        valor={pestana}
        onElegir={(p) => navegar({ hash: p }, { replace: true })}
        opciones={PESTANAS.map((p) => ({
          valor: p,
          texto: T.campana[p],
          insignia: p === 'avisos' && n > 0 ? <Cuenta n={n} clara={pestana === 'avisos'} /> : undefined,
        }))}
        className="mx-4 mb-3"
      />
      <div key={pestana} className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-7 pt-1">
        {pestana === 'avisos' && <Avisos c={c} avisos={avisos} vistos={vistos} />}
        {pestana === 'anuncios' && <Anuncios c={c} />}
        {pestana === 'recompensas' && <Recompensas c={c} />}
      </div>
    </div>
  );
}

/* ── los avisos ─────────────────────────────────────────────────────────── */

function Avisos({ c, avisos, vistos }: { c: Campana; avisos: AvisoDeCampana[]; vistos: ReadonlySet<string> }): React.ReactElement {
  const T = useTextos();
  const { connect } = useWallet();
  const [filtro, setFiltro] = useState<'todo' | ClaseDeAviso>('todo');
  const hay = new Set(avisos.map((a) => a.clase));
  const filtros: ('todo' | ClaseDeAviso)[] = ['todo', ...CLASES_DE_AVISO.filter((x) => hay.has(x))];
  const puesto = filtros.includes(filtro) ? filtro : 'todo';
  const grupos = porDias(puesto === 'todo' ? avisos : avisos.filter((a) => a.clase === puesto), c.ahora);
  const nuevos = avisos.filter((a) => vistos.has(a.id)).length;

  return (
    <>
      <PedirPermiso />
      {filtros.length > 2 && (
        <div className="-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={T.campana.filtros.aria}>
          {filtros.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={puesto === f}
              onClick={() => setFiltro(f)}
              className={`pulsable min-h-[38px] shrink-0 rounded-full px-4 text-[13px] font-semibold ${
                puesto === f
                  ? 'bg-[#3a2a16] text-honey-clara shadow-[inset_0_0_0_1.5px_#e29a2e]'
                  : 'bg-[#0F0C1B] text-ink-2 shadow-[inset_0_0_0_1.5px_rgba(183,168,252,.24)]'
              }`}
            >
              {T.campana.filtros[f]}
            </button>
          ))}
        </div>
      )}
      {grupos.length === 0 &&
        (c.cargando ? (
          <Esqueletos cuantos={4} alto={92} />
        ) : (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <Pieza nombre="campana" tamano={132} />
            <h2 className="titulo-hoja mt-4">
              <Frase texto={T.campana.vacioTitulo} />
            </h2>
            <p className="mt-2 max-w-[290px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{T.campana.vacio}</p>
          </div>
        ))}
      {grupos.map((g, i) => (
        <section key={g.dia} className="shrink-0" aria-label={T.campana[g.dia]}>
          <div className={`mb-2.5 flex min-h-[26px] items-center justify-between gap-3 px-1 ${i > 0 ? 'mt-3' : ''}`}>
            <h2 className="titulo-tarjeta">{T.campana[g.dia]}</h2>
            {i === 0 && nuevos > 0 && <span className="text-[12.5px] font-semibold text-ink-3">{T.campana.sinLeer.replace('{{n}}', String(nuevos))}</span>}
          </div>
          <ul className="flex flex-col gap-2.5">
            {g.avisos.map((a) => (
              <li key={a.id}>
                <Aviso a={a} c={c} nuevo={vistos.has(a.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!c.conectada && (
        <div className="tarjeta mt-1 flex shrink-0 items-center gap-3 p-3.5">
          <Pieza nombre="wallet" tamano={58} className="-my-1" />
          <div className="min-w-0 grow">
            <p className="text-pretty text-[13px] leading-[1.5] text-ink-2">{T.campana.conecta}</p>
            <button type="button" onClick={connect} className="pulsable boton boton-miel boton-chico mt-2.5">
              {T.comun.conectarWallet}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Aviso({ a, c, nuevo }: { a: AvisoDeCampana; c: Campana; nuevo: boolean }): React.ReactElement {
  const T = useTextos();
  const navegar = useNavigate();
  const { address } = useWallet();
  const t = traductor(T);
  const d = describir(a, t, etiquetaIdioma(), c);
  return (
    <button
      type="button"
      onClick={() => (a.tipo === 'anuncio' ? abrirEnlace(a.anuncio.enlace, navegar) : navegar(rutaDe(a, address)))}
      className={`pulsable flex w-full items-start gap-3 p-3.5 text-left ${nuevo ? 'tarjeta !border-[1.5px] !border-honey' : 'tarjeta'}`}
    >
      <Pieza nombre={d.pieza} tamano={52} />
      <span className="min-w-0 grow">
        <span className="flex items-center gap-2 text-[12px] font-semibold text-honey-clara">
          <span className="min-w-0 truncate">{d.rotulo}</span>
          <span className="ml-auto shrink-0 font-medium text-ink-3">{haceCuanto(a.cuando, c.ahora, t, etiquetaIdioma())}</span>
          {nuevo && <span role="img" aria-label={T.campana.nuevo} className="h-2 w-2 shrink-0 rounded-full bg-honey" />}
        </span>
        <span className="nombre mt-1 block !text-[16px] leading-[1.26]">{d.titulo}</span>
        <span className="mt-1 block text-pretty text-[13px] leading-[1.45] text-ink-2">{d.texto}</span>
        {d.boton && <span className={`boton boton-chico mt-2.5 ${d.entrega ? 'boton-lechuga' : 'boton-miel'}`}>{d.boton}</span>}
      </span>
    </button>
  );
}

/** Si Android tiene callada a la app, se dice aquí, que es donde se nota. */
function PedirPermiso(): React.ReactElement | null {
  const T = useTextos();
  const [falta, setFalta] = useState(false);
  useEffect(() => {
    let vivo = true;
    void permisoDeAvisos().then((p) => vivo && setFalta(p === 'no'));
    return () => {
      vivo = false;
    };
  }, []);
  const navegar = useNavigate();
  if (!falta) return null;
  return (
    <div className="tarjeta-monad flex shrink-0 items-center gap-3 p-3.5">
      <Pieza nombre="campana" tamano={56} className="-my-1" />
      <div className="min-w-0 grow">
        <p className="nombre !text-[15.5px] leading-tight">{T.campana.app.permisoTitulo}</p>
        <p className="mt-1 text-pretty text-[12.5px] leading-[1.45] text-ink-2">{T.campana.app.permisoTexto}</p>
      </div>
      <button
        type="button"
        onClick={() => void pedirPermiso().then((si) => (si ? setFalta(false) : navegar('/avisos')))}
        className="pulsable boton boton-miel boton-chico shrink-0"
      >
        {T.campana.app.permisoBoton}
      </button>
    </div>
  );
}

/* ── los anuncios ───────────────────────────────────────────────────────── */

function Anuncios({ c }: { c: Campana }): React.ReactElement {
  const T = useTextos();
  const lista = useMemo(() => anunciosDeAqui(c.anuncios), [c.anuncios]);
  if (lista.length === 0) {
    return c.cargando ? (
      <Esqueletos cuantos={3} alto={120} />
    ) : (
      <div className="flex flex-col items-center px-4 py-10 text-center">
        <Pieza nombre="vacio" tamano={132} />
        <p className="mt-3 text-[13.5px] leading-[1.55] text-ink-2">{T.campana.anuncio.vacio}</p>
      </div>
    );
  }
  const grande = lista[0].imagen && estadoDeAnuncio(lista[0], c.ahora) !== 'terminado' ? lista[0] : null;
  return (
    <>
      {grande && <AnuncioGrande a={grande} c={c} />}
      {lista
        .filter((a) => a !== grande)
        .map((a) => (
          <AnuncioChico key={a.id} a={a} c={c} />
        ))}
    </>
  );
}

/** Hasta cuándo vale, o qué es si no tiene fechas. */
function useVale(a: Anuncio, ahora: number): { texto: string; abierto: boolean } {
  const T = useTextos();
  const t = traductor(T);
  const estado = estadoDeAnuncio(a, ahora);
  if (estado === 'terminado') return { texto: T.campana.anuncio.terminado, abierto: false };
  if (estado === 'pronto') {
    const dia = new Date(a.desde ?? ahora).toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'long' });
    return { texto: t('campana.anuncio.desde', { dia }), abierto: false };
  }
  const fin = finDeAnuncio(a, etiquetaIdioma(), ahora);
  if (fin) return { texto: fin.hoy ? T.campana.anuncio.hoy : t('campana.anuncio.hasta', { dia: fin.dia }), abierto: true };
  return { texto: a.clase === 'agente' ? T.campana.anuncio.agente : a.clase === 'evento' ? T.campana.anuncio.evento : T.campana.anuncio.novedad, abierto: false };
}

function AnuncioGrande({ a, c }: { a: Anuncio; c: Campana }): React.ReactElement {
  const navegar = useNavigate();
  const logoDe = useLogoDeAgente();
  const x = textoDeAnuncio(a, etiquetaIdioma());
  const vale = useVale(a, c.ahora);
  return (
    <article className="tarjeta shrink-0 overflow-hidden">
      <ImagenDeAnuncio nombre={a.imagen as string} pieza={a.pieza} />
      <div className="p-4">
        <span className={`inline-flex items-center gap-1.5 rounded-full bg-hondo px-3 py-1.5 text-[12px] font-semibold ${vale.abierto ? 'text-olive' : 'text-honey-clara'}`}>
          <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-current" />
          {vale.texto}
        </span>
        <h2 className="mt-3 text-balance font-display text-[26px] font-semibold leading-[1.1] -tracking-[0.03em] text-ink">
          <Frase texto={x.titulo} />
        </h2>
        <p className="mt-2 text-pretty text-[13.5px] leading-[1.55] text-ink-2">{x.texto}</p>
        {a.agentes.length > 0 && (
          <ul className="mt-3.5 flex flex-wrap gap-2">
            {a.agentes.map((w) => {
              const nombre = c.nombreDe(w) ?? '';
              return (
                <li key={w}>
                  <Link to={`/agente/${w}`} aria-label={nombre || w} className="pulsable block">
                    <Hexagono semilla={w} inicial={nombre.slice(0, 1) || '·'} tamano={42} logo={logoDe(w)} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {!HABLA_DE_LA_APP.test(a.enlace) && (
          <button type="button" onClick={() => abrirEnlace(a.enlace, navegar)} className="pulsable boton boton-miel mt-4">
            {x.boton}
          </button>
        )}
      </div>
    </article>
  );
}

/**
 * La imagen de un anuncio. La de un evento que ya se conocía viene dentro del
 * APK; la de uno posterior se pide a la web, y sin red queda su dibujo.
 */
function ImagenDeAnuncio({ nombre, pieza }: { nombre: string; pieza: Anuncio['pieza'] }): React.ReactElement {
  const [intento, setIntento] = useState(0);
  if (intento > 1) {
    return (
      <div className="flex aspect-[9/4] w-full items-center justify-center bg-hondo">
        <Pieza nombre={pieza} tamano={120} />
      </div>
    );
  }
  return (
    <img
      key={intento}
      src={`${intento === 0 ? '' : 'https://www.panal.lat'}/anuncios/${nombre}-movil.webp`}
      alt=""
      width={1260}
      height={560}
      draggable={false}
      onError={() => setIntento((i) => i + 1)}
      className="aspect-[9/4] w-full bg-hondo object-cover"
    />
  );
}

function AnuncioChico({ a, c }: { a: Anuncio; c: Campana }): React.ReactElement {
  const navegar = useNavigate();
  const x = textoDeAnuncio(a, etiquetaIdioma());
  const vale = useVale(a, c.ahora);
  return (
    <button
      type="button"
      onClick={() => abrirEnlace(a.enlace, navegar)}
      className={`tarjeta pulsable flex w-full shrink-0 items-start gap-3.5 p-4 text-left ${estadoDeAnuncio(a, c.ahora) === 'terminado' ? 'opacity-70' : ''}`}
    >
      <Pieza nombre={a.pieza} tamano={70} />
      <span className="min-w-0 grow">
        <span className={`block text-[12px] font-semibold ${vale.abierto ? 'text-olive' : 'text-honey-clara'}`}>{vale.texto}</span>
        <span className="nombre mt-1 block leading-[1.25]">
          <Frase texto={x.titulo} />
        </span>
        <span className="mt-1 block text-pretty text-[13px] leading-[1.5] text-ink-2">{x.texto}</span>
        {!HABLA_DE_LA_APP.test(a.enlace) && (
          <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-honey-clara">
            {x.boton}
            <Icono nombre="atras" tamano={13} color={COLOR.miel} grosor={2.4} className="rotate-180" />
          </span>
        )}
      </span>
    </button>
  );
}

/* ── las recompensas ────────────────────────────────────────────────────── */

function Recompensas({ c }: { c: Campana }): React.ReactElement {
  return (
    <>
      {/* El chat de regalo se gana comprando: en la app de Play no se compra. */}
      {!SIN_PAGOS && <ChatDeRegalo c={c} />}
      <Logros c={c} />
    </>
  );
}

function ChatDeRegalo({ c }: { c: Campana }): React.ReactElement {
  const T = useTextos();
  const t = traductor(T);
  const navegar = useNavigate();
  const logoDe = useLogoDeAgente();
  return (
    <Cuadro
      pieza="regalo"
      lado={104}
      debajo={
        c.regalos.length > 0 ? (
          <ul className="mt-3.5 flex flex-col gap-2">
            {c.regalos.map((r) => {
              const quedan = diasQueQuedan(r, c.ahora);
              return (
                <li key={r.agente}>
                  <Link to={`/chat/${r.agente}`} className="pulsable flex items-center gap-3 rounded-[17px] bg-[rgba(15,12,27,.78)] px-3 py-2.5">
                    <Hexagono semilla={r.agente} inicial={r.nombre.slice(0, 1)} tamano={42} logo={logoDe(r.agente)} />
                    <span className="min-w-0 grow">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <span className="nombre !text-[15.5px]">{r.nombre}</span>
                        <span className="text-[12.5px] font-semibold text-honey-clara">{t('campana.regalo.quedan', { dias: diasLegibles(quedan, etiquetaIdioma()) })}</span>
                      </span>
                      <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-hondo">
                        <span className="block h-full rounded-full bg-honey" style={{ width: `${Math.max(4, Math.min(100, (quedan / r.dias) * 100))}%` }} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-3.5 rounded-[17px] bg-[rgba(15,12,27,.78)] p-3.5">
            <p className="text-[13px] leading-[1.5] text-ink-2">{T.campana.regalo.vacio}</p>
            <button type="button" onClick={() => navegar('/mercado')} className="pulsable boton boton-miel boton-chico mt-2.5">
              {T.campana.regalo.boton}
            </button>
          </div>
        )
      }
    >
      <h2 className="titulo-hoja">
        <Frase texto={T.campana.regalo.titulo} />
      </h2>
      <p className="mt-1.5 text-pretty text-[13px] leading-[1.5]">{T.campana.regalo.texto}</p>
    </Cuadro>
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

function Logros({ c }: { c: Campana }): React.ReactElement {
  const T = useTextos();
  const t = traductor(T);
  const llenas = c.logros.filter((l) => l.cuando !== null).length;
  // La que se toca explica qué hace falta: en un teléfono no hay «pasar por encima».
  const [abierta, setAbierta] = useState<string | null>(null);
  const elegida = c.logros.find((l) => l.id === abierta) ?? null;
  return (
    <section className="tarjeta shrink-0 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="titulo-hoja">
          <Frase texto={T.campana.logros.titulo} />
        </h2>
        <p className="text-[12.5px] font-semibold text-honey-clara">{t('campana.logros.cuenta', { van: llenas, de: c.logros.length })}</p>
      </div>
      <ul className="panalito">
        {c.logros.map((l, i) => {
          const lleno = l.cuando !== null;
          const [x, y] = SITIOS[i] ?? [0, 0];
          return (
            <li key={l.id} className={`panalito-celda ${lleno ? 'panalito-llena' : ''}`} style={{ '--x': x, '--y': y } as React.CSSProperties}>
              <button type="button" aria-pressed={abierta === l.id} onClick={() => setAbierta(abierta === l.id ? null : l.id)} className="panalito-boton">
                <svg viewBox="0 0 100 86.6" aria-hidden>
                  <polygon points="1.5,43.3 25.75,1.3 74.25,1.3 98.5,43.3 74.25,85.3 25.75,85.3" />
                </svg>
                <img src={`/piezas/${DIBUJO_DE_LOGRO[l.id]}-s.webp`} alt="" draggable={false} className="panalito-dibujo" />
                <span className="panalito-nombre">{T.campana.logro[l.id].n}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-center text-[13px] leading-[1.5] text-ink-2" aria-live="polite">
        {elegida ? (
          <>
            {T.campana.logro[elegida.id].x}{' '}
            <span className="font-semibold text-honey-clara">
              {elegida.cuando !== null ? T.campana.logros.lleno : t('campana.logros.van', { van: elegida.van, de: elegida.de })}
            </span>
          </>
        ) : (
          T.campana.logros.pie
        )}
      </p>
    </section>
  );
}
