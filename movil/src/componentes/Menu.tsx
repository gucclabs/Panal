import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { activeChain } from '@/contracts/config';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from '~/componentes/Icono';
import { useSesion } from '~/lib/sesion';
import { enlaceDeVersion, useActualizacion, type Busqueda } from '~/lib/actualizacion';
import { instalador, useInstalador } from '~/lib/instalador';
import { useCambio } from '~/lib/cambio';
import { abrirFuera } from '~/lib/wallets';
import { SIN_PAGOS } from '~/lib/canal';
import { salud } from '@/lib/expedientes';
import { IDIOMAS, cambiarIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { Marca } from '~/componentes/Opciones';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';

/**
 * El menú de la app.
 *
 * Lo que había antes era esto: para llegar al llavero, a los agentes o a la
 * cartera había que pasar por Saldo, porque colgaban de allí. Tenía su lógica
 * —las tres cosas son wallets— pero significaba que media app estaba a dos
 * toques de distancia y detrás de una pestaña que se llama otra cosa.
 *
 * Baja del botón y no sube desde abajo como las demás hojas a propósito: una
 * hoja es para decidir algo —firmar, pagar, borrar— y esto no decide nada,
 * lleva a sitios. Mezclar los dos gestos hace que el que importa deje de
 * significar «cuidado».
 *
 * NO HAY UN SOLO SITIO MUERTO AQUÍ. Cada fila lleva a algo que existe o cambia
 * algo de verdad; un menú con opciones que no hacen nada es peor que no tener
 * menú, porque el que lo abre deja de fiarse del resto.
 */
export default function Menu(): React.ReactElement {
  const [abierto, setAbierto] = useState(false);
  const T = useTextos();
  /**
   * El archivo casi lleno se dice en el propio botón, con un punto: desde que
   * «Archivo» no es una pestaña, un aviso que solo saliera al abrir el menú
   * no lo vería nadie a tiempo. Se mira al montar y al cerrar el menú (por si
   * se acaba de sacar la copia): `salud()` lee localStorage, es barato.
   */
  const [lleno, setLleno] = useState(() => salud().apretado);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label={lleno ? `${T.comun.menu} · ${T.menu.archivoCasiLleno}` : T.comun.menu}
        className="pulsable redondo relative"
      >
        <Icono nombre="menu" tamano={18} color={COLOR.tinta} grosor={2.2} />
        {lleno && <span className="absolute right-[7px] top-[7px] h-2.5 w-2.5 rounded-full border-2 border-paper bg-honey" />}
      </button>

      {abierto && (
        <Panel
          onCerrar={() => {
            setAbierto(false);
            setLleno(salud().apretado);
          }}
        />
      )}
    </>
  );
}

function Panel({ onCerrar }: { onCerrar: () => void }): React.ReactElement {
  const navegar = useNavigate();
  const { connected, addressShort, connect, disconnect } = useWallet();
  const sesion = useSesion();
  const { cambiar } = useCambio();
  const T = useTextos();
  const idioma = useIdioma();
  const [eligiendoIdioma, setEligiendoIdioma] = useState(false);
  // Se pregunta al abrir el menú, que es cuando este componente se monta.
  const { nueva, busqueda, buscar } = useActualizacion();

  const ir = (a: string): void => {
    onCerrar();
    navegar(a);
  };

  return (
    <div className="fixed inset-0 z-40">
      {/* Un velo flojo, no el de las hojas: esto no bloquea nada, solo separa
          el menú de lo que hay detrás para que se lea de una ojeada. */}
      <button
        type="button"
        aria-label={T.comun.cerrar}
        className="velo absolute inset-0 bg-[rgba(9,6,22,.7)]"
        onClick={onCerrar}
      />

      <div className="con-barra-arriba pointer-events-none absolute inset-x-0 top-0 flex justify-end px-4 pt-[60px]">
        <div className="desplegado alto-del-menu pointer-events-auto flex w-[min(336px,100%)] flex-col overflow-y-auto rounded-[26px] border border-[rgba(183,168,252,.26)] bg-franja p-2 shadow-hoja">
          {/* La wallet primero: es lo que decide si el resto se puede usar. */}
          <div className="cuadro shrink-0 !rounded-[20px] !p-3.5">
            <div className="flex items-center gap-3">
              <Pieza nombre="wallet" tamano={64} className="-my-1.5 -ml-1" />
              <div className="min-w-0 grow">
                {connected ? (
                  <>
                    {/* El NOMBRE primero cuando lo hay. Con varias wallets en el
                        llavero, cuatro direcciones cortadas no se distinguen de un
                        vistazo, y ésta es la línea que contesta con cuál se paga. */}
                    {sesion.wallet ? <p className="nombre truncate">{sesion.wallet.nombre}</p> : null}
                    <p className={`font-mono text-[13px] ${sesion.wallet ? 'text-honey-clara' : 'font-medium'}`}>{addressShort}</p>
                    <p className="mt-0.5 text-[12px] leading-[1.35] text-ink-2">{sesion.abierta ? T.menu.firmaAqui : T.menu.firmaFuera}</p>
                  </>
                ) : (
                  <p className="text-[13.5px] leading-[1.45] text-ink-2">{T.menu.sinWallet}</p>
                )}
              </div>
            </div>
            {connected ? (
              // Dos botones y no uno. Antes solo estaba «Desconectar», y para
              // cambiarse había que pulsarlo: un botón que dice que te saca de
              // la app no es donde se busca «quiero pagar con la otra».
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCerrar();
                    cambiar();
                  }}
                  className="pulsable boton boton-linea boton-chico grow basis-0"
                >
                  {T.menu.cambiarWallet}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCerrar();
                    disconnect();
                  }}
                  className="pulsable boton boton-linea boton-chico grow basis-0"
                >
                  {T.comun.desconectar}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onCerrar();
                  connect();
                }}
                className="pulsable boton boton-miel mt-3 w-full"
              >
                {T.comun.conectarWallet}
              </button>
            )}
          </div>

          {/* El idioma reemplaza el contenido del panel en vez de abrir otra
              cosa encima: son cuatro filas y volver tiene que costar un toque. */}
          {eligiendoIdioma ? (
            <>
              {IDIOMAS.map((i) => (
                <button
                  key={i.codigo}
                  type="button"
                  onClick={() => {
                    cambiarIdioma(i.codigo);
                    setEligiendoIdioma(false);
                    // Y se cierra el menú entero: si se queda abierto, tapa
                    // justo la pantalla que la persona acaba de cambiar.
                    onCerrar();
                  }}
                  className="pulsable flex min-h-[54px] w-full items-center gap-3 px-3 py-2 text-left"
                >
                  <Marca puesta={i.codigo === idioma} />
                  <span className={`grow text-[15px] ${i.codigo === idioma ? 'font-semibold' : 'font-medium text-ink-2'}`}>{i.nombre}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setEligiendoIdioma(false)}
                className="pulsable flex min-h-[54px] w-full items-center gap-3 px-3 py-2 text-left"
              >
                <span className="flex w-6 shrink-0 justify-center">
                  <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} />
                </span>
                <span className="grow text-[14px] text-ink-2">{T.comun.atras}</span>
              </button>
            </>
          ) : (
            <>
          {/* El archivo, primero: dejó la barra de abajo para hacer sitio a
              «Mi panel», y con él casi lleno es lo que hay que ver antes. */}
          <FilaArchivo onClick={() => ir('/archivo')} T={T} />
          <Fila pieza="llave" texto={T.menu.llavero} onClick={() => ir('/llavero')} />
          {/* Un trato es pagar por el escrow: en la versión de Play no hay. */}
          {/* Los tratos están ya en la barra de abajo; aquí, el tablón, que dejó su sitio. */}
          {!SIN_PAGOS && <Fila pieza="tablon" texto={T.pestanas.tablon} onClick={() => ir('/tablon')} />}
          {/* «Ofrecer tu trabajo», «Tus agentes» y «Tu cartera» viven ahora en
              la pestaña «Mi panel», con todo lo de quien trabaja junto. */}

          <button
            type="button"
            onClick={() => setEligiendoIdioma(true)}
            className={FILA}
          >
            <Pieza nombre="mundo" tamano={42} />
            <span className="grow text-[15px] font-medium">{T.menu.idioma}</span>
            <span className="shrink-0 text-[12.5px] font-medium text-honey-clara">
              {IDIOMAS.find((i) => i.codigo === idioma)?.nombre}
            </span>
          </button>

          <Fila pieza="campana" texto={T.campana.app.menu} onClick={() => ir('/avisos')} />
          <Fila pieza="chat" texto={T.ayuda.menu} onClick={() => ir('/ayuda')} />
            </>
          )}

          <div className="mt-2 border-t border-[rgba(183,168,252,.16)] px-3 pb-2 pt-3.5">
            <p className="text-[12px] text-ink-3">{T.menu.red(activeChain.name, activeChain.id)}</p>
            <p className="mt-0.5 text-[12px] text-ink-3">{version(T)}</p>

            {/* La versión nueva, solo cuando de verdad la hay. «Ya tienes la
                última» sale únicamente si la persona pregunta: una línea que
                aparece siempre deja de leerse, también el día que dice algo. */}
            {nueva ? (
              <LineaVersion version={nueva} onCerrar={onCerrar} T={T} />
            ) : (
              buscar && <BuscarVersion busqueda={busqueda} onBuscar={buscar} T={T} />
            )}

            {/* La regla de propiedad, como en el README y en las releases: la
                licencia MIT cubre el código, no el nombre ni el logo. Son dos
                frases, cada una en su línea (el texto lleva un salto): seguidas,
                el panel las partía por la mitad y la segunda parecía cortada. */}
            <p className="mt-2 whitespace-pre-line text-[12px] leading-snug text-ink-3">{T.menu.propiedad}</p>

            {/* Con www delante a propósito: el WebView ya se llama panal.lat, y
                una dirección de ese mismo dominio se abriría dentro de la app
                como una ruta suya. Con www sale al navegador y el 301 la deja
                en panal.lat. */}
            <p className="mt-2.5 flex gap-4 text-[12.5px]">
              <button type="button" onClick={() => abrirFuera('https://www.panal.lat/terms')} className="pulsable tocable font-semibold text-honey-clara">
                {T.menu.terminos}
              </button>
              <button type="button" onClick={() => abrirFuera('https://www.panal.lat/privacy')} className="pulsable tocable font-semibold text-honey-clara">
                {T.menu.privacidad}
              </button>
            </p>
          </div>

          {/* En un teléfono pequeño el menú tapa casi toda la pantalla y no
              queda velo que tocar para cerrarlo. Va pegado al pie: a la vista
              aunque el menú se deslice, también al elegir idioma. */}
          <button
            type="button"
            onClick={onCerrar}
            className="pulsable sticky -bottom-2 z-[1] -mx-2 -mb-2 flex min-h-[50px] shrink-0 items-center justify-center gap-2 border-t border-[rgba(183,168,252,.16)] bg-franja text-[14px] font-semibold text-honey-clara"
          >
            <Icono nombre="desplegar" tamano={15} color={COLOR.miel} grosor={2.6} className="rotate-180" />
            {T.menu.contraer}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * La versión nueva: bajarla y actualizar desde aquí mismo.
 *
 * En el APK directo (`lib/instalador.ts`), «Descargar» baja el APK DENTRO de
 * la app, con el progreso a la vista, y al terminar abre el instalador de
 * Android solo. Si la persona no instala entonces, aquí mismo, donde estaba
 * «Descargar», queda «Versión X lista · Actualizar» hasta que la instale. El
 * menú no se cierra al descargar: es donde se ve cómo va. Si se cierra, la
 * descarga sigue, y al volver a abrirlo se ve por dónde iba.
 *
 * Donde no hay actualizador —el navegador— o si la descarga falla, queda el
 * enlace de siempre: el archivo, que el navegador baja a Descargas. Si lo que
 * falla es la firma, en cambio, no se ofrece: vendría del mismo sitio.
 */
function LineaVersion({
  version,
  onCerrar,
  T,
}: {
  version: string;
  onCerrar: () => void;
  T: Textos;
}): React.ReactElement {
  const estado = useInstalador();
  const descargar = (): void => void instalador.descargar(version);
  const instalar = (): void => void instalador.instalar(version);

  // Si la app se cerró con la versión ya bajada, que diga «Actualizar» y no
  // «Descargar». Pregunta al lado nativo; no baja nada.
  useEffect(() => {
    void instalador.mirar(version);
  }, [version]);

  // `_blank` sale al navegador del teléfono, como los enlaces de la ficha de
  // un agente. El enlace ES el APK, servido desde nuestro dominio con el
  // content-type de Android.
  const conNavegador = (texto: string): React.ReactElement => (
    <a
      href={enlaceDeVersion(version)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onCerrar}
      className="pulsable mt-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-honey-clara"
    >
      <Icono nombre="bajar" tamano={13} color={COLOR.miel} grosor={2} className="shrink-0" />
      {texto}
    </a>
  );

  if (!instalador.disponible) return conNavegador(T.menu.hayVersion(version));

  if (estado.fase === 'bajando') {
    return (
      <div className="mt-2" role="status" aria-live="polite">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-honey-clara">
          <Icono nombre="bajar" tamano={13} color={COLOR.miel} grosor={2} className="shrink-0" />
          <span className="grow">{T.menu.descargando(version)}</span>
          {estado.pct !== null && <span className="shrink-0 tabular-nums">{estado.pct} %</span>}
        </p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-hondo shadow-[inset_0_0_0_1px_rgba(183,168,252,.16)]">
          <div
            className={`h-full rounded-full bg-honey transition-[width] ${estado.pct === null ? 'w-1/3 animate-pulse' : ''}`}
            style={estado.pct === null ? undefined : { width: `${estado.pct}%` }}
          />
        </div>
      </div>
    );
  }

  if (estado.fase === 'lista') {
    return (
      <button
        type="button"
        onClick={instalar}
        className="pulsable boton boton-miel boton-chico mt-3 w-full"
      >
        <Icono nombre="bajar" tamano={14} grosor={2.4} className="shrink-0" />
        {T.menu.lista(version)} · {T.menu.actualizar}
      </button>
    );
  }

  if (estado.fase === 'error' && estado.motivo === 'noEsNuestra') {
    return <p className="mt-2 text-[12.5px] leading-snug text-terra-clara">{T.menu.noEsNuestra}</p>;
  }

  if (estado.fase === 'error') {
    return (
      <>
        <button
          type="button"
          onClick={descargar}
          className="pulsable mt-2 flex w-full items-start gap-1.5 text-left text-[12.5px] leading-snug text-terra-clara"
        >
          <Icono nombre="bajar" tamano={13} color={COLOR.terra} grosor={2} className="mt-px shrink-0" />
          {T.menu.falloDescarga}
        </button>
        {conNavegador(T.menu.conNavegador)}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={descargar}
      className="pulsable boton boton-miel boton-chico mt-3 w-full"
    >
      <Icono nombre="bajar" tamano={14} grosor={2.4} className="shrink-0" />
      {T.menu.hayVersion(version)} · {T.menu.descargar}
    </button>
  );
}

/** «Buscar actualización», y debajo de lo que se tocó, lo que ha contestado. */
function BuscarVersion({ busqueda, onBuscar, T }: { busqueda: Busqueda; onBuscar: () => void; T: Textos }): React.ReactElement {
  if (busqueda === 'al-dia') {
    return (
      <p role="status" className="mt-2 text-[12.5px] font-semibold text-olive">
        {T.menu.alDia}
      </p>
    );
  }
  const buscando = busqueda === 'buscando';
  return (
    <button
      type="button"
      onClick={onBuscar}
      disabled={buscando}
      className={`pulsable tocable mt-1.5 flex min-h-[32px] items-center gap-1.5 text-left text-[12.5px] font-semibold ${busqueda === 'fallo' ? 'text-terra-clara' : 'text-honey-clara'}`}
    >
      {buscando ? (
        <Cargando tamano={13} color={COLOR.miel} />
      ) : (
        <Icono nombre="recargar" tamano={13} color={busqueda === 'fallo' ? COLOR.terra : COLOR.miel} grosor={2.2} className="shrink-0" />
      )}
      <span role="status">{buscando ? T.menu.buscandoVersion : busqueda === 'fallo' ? T.menu.sinComprobar : T.menu.buscarVersion}</span>
    </button>
  );
}

/** Una fila del menú: su dibujo, su nombre y a dónde lleva. */
const FILA = 'pulsable flex min-h-[56px] w-full shrink-0 items-center gap-3 rounded-[16px] px-3 py-1.5 text-left';

function Fila({
  pieza,
  texto,
  onClick,
}: {
  pieza: NombrePieza;
  texto: string;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button type="button" onClick={onClick} className={FILA}>
      <Pieza nombre={pieza} tamano={42} />
      <span className="grow text-[15px] font-medium">{texto}</span>
      <Icono nombre="atras" tamano={14} color={COLOR.miel} grosor={2.4} className="rotate-180" />
    </button>
  );
}

/**
 * La fila del archivo: con cuántos encargos guarda el teléfono y, si está casi
 * lleno, en miel y con su punto, como el botón del menú.
 */
function FilaArchivo({ onClick, T }: { onClick: () => void; T: Textos }): React.ReactElement {
  const s = salud();
  return (
    <button type="button" onClick={onClick} className={`${FILA} mt-1.5`}>
      <Pieza nombre="archivo" tamano={42} />
      <span className="min-w-0 grow">
        <span className="block text-[15px] font-medium">{T.pestanas.archivo}</span>
        <span className={`block text-[12px] ${s.apretado ? 'font-semibold text-honey-clara' : 'text-ink-3'}`}>
          {s.apretado ? T.menu.archivoLleno(s.briefs, s.briefsTope) : T.menu.archivoPie(s.briefs, s.briefsTope)}
        </span>
      </span>
      {s.apretado && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-honey" />}
      <Icono nombre="atras" tamano={14} color={COLOR.miel} grosor={2.4} className="rotate-180" />
    </button>
  );
}

/**
 * La versión que se está usando.
 *
 * Sale de `VITE_VERSION`, que el flujo del APK rellena con el mismo número que
 * `versionName`. Sin ella —al compilar a mano— no se inventa nada: se dice que
 * es una compilación de desarrollo, que es lo que es.
 */
function version(T: Textos): string {
  const v = import.meta.env.VITE_VERSION?.trim();
  return v ? T.menu.version(v) : T.menu.sinVersion;
}
