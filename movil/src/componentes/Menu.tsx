import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '@/hooks/useWallet';
import { activeChain } from '@/contracts/config';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import { Interruptor } from '~/componentes/PiezasDeHoja';
import type { NombreIcono } from '~/componentes/Icono';
import { avisosEncendidos, encenderAvisos, hayAvisos, pedirPermiso } from '~/lib/avisos';
import { useSesion } from '~/lib/sesion';
import { enlaceDeVersion, useActualizacion } from '~/lib/actualizacion';
import { instalador, useInstalador } from '~/lib/instalador';
import { useCambio } from '~/lib/cambio';
import { abrirFuera } from '~/lib/wallets';
import { SIN_PAGOS } from '~/lib/canal';
import { salud } from '@/lib/expedientes';
import { IDIOMAS, cambiarIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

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
        <Icono nombre="menu" tamano={18} color="#CBC6DF" grosor={1.9} />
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
  const [avisos, setAvisos] = useState(() => avisosEncendidos());
  const [eligiendoIdioma, setEligiendoIdioma] = useState(false);
  // Se pregunta al abrir el menú, que es cuando este componente se monta.
  const nueva = useActualizacion();

  const ir = (a: string): void => {
    onCerrar();
    navegar(a);
  };

  /**
   * Encender pide permiso al sistema; apagar no pide nada.
   *
   * Si el sistema lo niega, el interruptor NO se queda encendido mintiendo:
   * vuelve a apagado, que es lo que va a pasar de verdad.
   */
  const cambiarAvisos = async (): Promise<void> => {
    if (avisos) {
      encenderAvisos(false);
      setAvisos(false);
      return;
    }
    const permiso = await pedirPermiso();
    encenderAvisos(permiso);
    setAvisos(permiso);
  };

  return (
    <div className="fixed inset-0 z-40">
      {/* Un velo flojo, no el de las hojas: esto no bloquea nada, solo separa
          el menú de lo que hay detrás para que se lea de una ojeada. */}
      <button
        type="button"
        aria-label={T.comun.cerrar}
        className="velo absolute inset-0 bg-[rgba(10,8,16,.62)]"
        onClick={onCerrar}
      />

      <div className="con-barra-arriba pointer-events-none absolute inset-x-0 top-0 flex justify-end px-4 pt-[60px]">
        <div className="desplegado pointer-events-auto flex max-h-[calc(100vh-96px)] w-[300px] flex-col overflow-y-auto rounded-[24px] border border-[rgba(183,168,252,.18)] bg-[#1A1728] shadow-hoja">
          {/* La wallet primero: es lo que decide si el resto se puede usar. */}
          <div className="m-2 rounded-[18px] bg-gradient-to-br from-[#33295C] to-[#221C3A] p-3.5">
            <div className="flex items-center gap-3">
              <Celda icono={!connected ? 'cartera' : sesion.abierta ? 'llave' : 'eslabon'} tamano={42} color={sesion.abierta ? '#E9A53A' : '#A894FF'} llena={connected} />
              <div className="min-w-0 grow">
                {connected ? (
                  <>
                    {/* El NOMBRE primero cuando lo hay. Con varias wallets en el
                        llavero, cuatro direcciones cortadas no se distinguen de un
                        vistazo, y ésta es la línea que contesta con cuál se paga. */}
                    {sesion.wallet ? <p className="truncate font-display text-[16px] font-semibold">{sesion.wallet.nombre}</p> : null}
                    <p className={`font-mono text-[13px] ${sesion.wallet ? 'text-ink-2' : 'font-medium'}`}>{addressShort}</p>
                    <p className="mt-0.5 text-[12px] text-ink-3">{sesion.abierta ? T.menu.firmaAqui : T.menu.firmaFuera}</p>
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
                  className="pulsable boton boton-violeta boton-chico grow basis-0"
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
                  className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
                >
                  <span className="grow text-[14.5px] font-medium">{i.nombre}</span>
                  {i.codigo === idioma && <Icono nombre="check" tamano={15} color="#A2B972" grosor={2.4} />}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setEligiendoIdioma(false)}
                className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
              >
                <Icono nombre="atras" tamano={15} color="#A39CBD" className="shrink-0" />
                <span className="grow text-[13.5px] text-ink-2">{T.comun.atras}</span>
              </button>
            </>
          ) : (
            <>
          {/* El archivo, primero: dejó la barra de abajo para hacer sitio a
              «Mi panel», y con él casi lleno es lo que hay que ver antes. */}
          <FilaArchivo onClick={() => ir('/archivo')} T={T} />
          <Fila icono="llave" texto={T.menu.llavero} onClick={() => ir('/llavero')} />
          {/* Un trato es pagar por el escrow: en la versión de Play no hay. */}
          {/* Los tratos están ya en la barra de abajo; aquí, el tablón, que dejó su sitio. */}
          {!SIN_PAGOS && <Fila icono="tablon" texto={T.pestanas.tablon} onClick={() => ir('/tablon')} />}
          {/* Los eventos (el regalo de Navidad): piden comprar, así que tampoco en la de Play. */}
          {!SIN_PAGOS && <Fila icono="regalo" texto={T.menu.eventos} onClick={() => ir('/eventos')} />}
          {/* «Ofrecer tu trabajo», «Tus agentes» y «Tu cartera» viven ahora en
              la pestaña «Mi panel», con todo lo de quien trabaja junto. */}

          <button
            type="button"
            onClick={() => setEligiendoIdioma(true)}
            className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
          >
            <Celda icono="mundo" tamano={32} />
            <span className="grow text-[14.5px] font-medium">{T.menu.idioma}</span>
            <span className="shrink-0 text-[12.5px] text-ink-3">
              {IDIOMAS.find((i) => i.codigo === idioma)?.nombre}
            </span>
          </button>

          {/* Solo dentro del APK: en el navegador no hay a quién pedirle
              permiso, y un interruptor que no puede hacer nada estorba. */}
          {hayAvisos() && (
            <button
              type="button"
              onClick={() => void cambiarAvisos()}
              className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
            >
              <Celda icono="campana" tamano={32} />
              <span className="grow text-[14.5px] font-medium">{T.menu.avisos}</span>
              <Interruptor encendido={avisos} />
            </button>
          )}


            </>
          )}

          <div className="mt-2 border-t border-[rgba(183,168,252,.1)] px-4 py-3.5">
            <p className="text-[12px] text-ink-3">{T.menu.red(activeChain.name, activeChain.id)}</p>
            <p className="mt-0.5 text-[12px] text-ink-3">{version(T)}</p>

            {/* Solo cuando de verdad hay una más nueva. No hay «estás al día»:
                una línea que aparece siempre deja de leerse, y entonces no se
                lee tampoco el día que dice algo. */}
            {nueva && <LineaVersion version={nueva} onCerrar={onCerrar} T={T} />}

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
              <button type="button" onClick={() => abrirFuera('https://www.panal.lat/terms')} className="pulsable tocable font-medium text-monad-mist">
                {T.menu.terminos}
              </button>
              <button type="button" onClick={() => abrirFuera('https://www.panal.lat/privacy')} className="pulsable tocable font-medium text-monad-mist">
                {T.menu.privacidad}
              </button>
            </p>
          </div>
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
      className="pulsable mt-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-honey"
    >
      <Icono nombre="bajar" tamano={13} color="#E29A2E" grosor={2} className="shrink-0" />
      {texto}
    </a>
  );

  if (!instalador.disponible) return conNavegador(T.menu.hayVersion(version));

  if (estado.fase === 'bajando') {
    return (
      <div className="mt-2" role="status" aria-live="polite">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-honey">
          <Icono nombre="bajar" tamano={13} color="#E29A2E" grosor={2} className="shrink-0" />
          <span className="grow">{T.menu.descargando(version)}</span>
          {estado.pct !== null && <span className="shrink-0 tabular-nums">{estado.pct} %</span>}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/30">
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
        <Icono nombre="bajar" tamano={14} color="#14111E" grosor={2.4} className="shrink-0" />
        {T.menu.lista(version)} · {T.menu.actualizar}
      </button>
    );
  }

  if (estado.fase === 'error' && estado.motivo === 'noEsNuestra') {
    return <p className="mt-2 text-[12.5px] leading-snug text-terra">{T.menu.noEsNuestra}</p>;
  }

  if (estado.fase === 'error') {
    return (
      <>
        <button
          type="button"
          onClick={descargar}
          className="pulsable mt-2 flex w-full items-start gap-1.5 text-left text-[12.5px] leading-snug text-terra"
        >
          <Icono nombre="bajar" tamano={13} color="#E0805A" grosor={2} className="mt-px shrink-0" />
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
      <Icono nombre="bajar" tamano={14} color="#14111E" grosor={2.4} className="shrink-0" />
      {T.menu.hayVersion(version)} · {T.menu.descargar}
    </button>
  );
}

function Fila({
  icono,
  texto,
  onClick,
}: {
  icono: NombreIcono;
  texto: string;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
    >
      <Celda icono={icono} tamano={32} />
      <span className="grow text-[14.5px] font-medium">{texto}</span>
      <Icono nombre="atras" tamano={13} color="#A39CBD" className="rotate-180" />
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
    <button
      type="button"
      onClick={onClick}
      className="pulsable flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left"
    >
      <Celda icono="carpeta" tamano={32} color={s.apretado ? '#E9A53A' : '#A894FF'} />
      <span className="min-w-0 grow">
        <span className="block text-[14.5px] font-medium">{T.pestanas.archivo}</span>
        <span className={`block text-[12px] ${s.apretado ? 'text-honey' : 'text-ink-3'}`}>
          {s.apretado ? T.menu.archivoLleno(s.briefs, s.briefsTope) : T.menu.archivoPie(s.briefs, s.briefsTope)}
        </span>
      </span>
      {s.apretado && <span className="h-2 w-2 shrink-0 rounded-full bg-honey" />}
      <Icono nombre="atras" tamano={13} color="#A39CBD" className="rotate-180" />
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
