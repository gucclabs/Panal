import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useWriteContract } from 'wagmi';
import { useRecibo } from '~/lib/usarRecibo';
import { parseUnits } from 'viem';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import { panalRegistryV2Abi } from '@/contracts/abis';
import {
  activeChain,
  CADENA_PRINCIPAL,
  CADENAS_DE_PANAL,
  clienteDe,
  currencySymbol,
  falloDePrecioEn,
  monedaEn,
  monedasDeLaCadena,
  nombreDeCadena,
  registroDe,
  simboloEn,
  type SimboloMoneda,
  cadenaDeTarea,
} from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { llamadaDeRetirar, numeroVisible, quePuede } from '@/lib/escrow';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { gasDeRetirada } from '@/lib/reservaDeGas';
import { ESTADO } from '@/lib/conversaciones';
import { getTaskBrief } from '@/lib/taskBriefs';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import Enlace from '~/componentes/Enlace';
import Segmentos from '~/componentes/Segmentos';
import Sello from '~/componentes/Sello';
import { ESTADOS, estadoDelEscrow } from '~/lib/estados';
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import CamposMarca from '~/componentes/CamposMarca';
import { CampoPrecio, CampoTexto } from '~/componentes/Campos';
import { Acciones, Interruptor, Problema } from '~/componentes/PiezasDeHoja';
import Plegable from '~/componentes/Plegable';
import { Cargando as Girando } from '~/componentes/VistoBueno';
import type { Marca } from '@/lib/marca';
import { falloDePregunta, resumirFicha } from '@/lib/agentMetadata';
import {
  EJEMPLOS_EDITABLES,
  falloDeEjemplo,
  leerNivelesDeMetadata,
  MAX_EJEMPLO,
  PLAZO_DE_PREGUNTA_HORAS,
} from '@panal/sdk';
import {
  armarFicha,
  claveDeTareas,
  direccionEscrow,
  esFichaDePersona,
  partirFicha,
  useFicha,
  usePendiente,
  useTareasDe,
  type Pendiente,
  type SaldoEnEscrow,
  type TareaDeAgente,
} from '~/lib/agentes';
import HojaConversacion from '~/componentes/HojaConversacion';
import HojaPruebas from '~/componentes/HojaPruebas';
import HojaEntregar from '~/componentes/HojaEntregar';
import { useAhora } from '@/hooks/useAhora';
import { esBuzon, extractBotUrl } from '@/lib/botEndpoint';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { esDelTablon } from '@/lib/tablonReglas';
import { revisar, cuantasUrgentes } from '~/lib/guardia';
import { monto } from '~/lib/formato';
import { comoPersona, etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';
import Desplazable from '~/componentes/Desplazable';
import Esqueletos from '~/componentes/Esqueletos';
import GraficaCobrado from '~/componentes/GraficaCobrado';
import BarraDeEstados from '~/componentes/BarraDeEstados';
import { COLOR_DE_ESTADO, ORDEN_DE_ESTADOS, casaConBusqueda, estadoDe, porEstado, resumenDeCuentas } from '~/lib/grafica';
import type { ClaveEstado } from '~/lib/grafica';
import { useCuentas } from '~/lib/usarCuentas';
import { listar } from '~/lib/llavero';
import { useCambio } from '~/lib/cambio';
import { importeCanonico, importeParaEscribir, unidadesParaEscribir } from '@/lib/importeEscrito';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import Cuadro from '~/componentes/Cuadro';
import Pieza, { Moneda, type NombrePieza } from '~/componentes/Pieza';
import Recado from '~/componentes/Recado';
import Vacio from '~/componentes/Vacio';
import { HEX } from '~/componentes/Celda';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { llana } from '~/lib/frase';

/**
 * El panel de un agente.
 *
 * La misma pantalla en los dos modos, y la diferencia es una sola cosa: si la
 * wallet conectada ES este agente, los controles firman; si no, se miran. No
 * son dos pantallas porque no es información distinta — es el mismo agente, y
 * fingir lo contrario haría creer que seguir enseña menos de lo que enseña.
 *
 * Lo primero es el dinero sin cobrar, y no un gráfico. Es lo único que esta app
 * le puede decir a un dueño que él no supiera ya.
 */
type Panel = 'cobrar' | 'precio' | 'estado' | 'ficha' | null;

/** Las tres partes del panel. */
type Vista = 'resumen' | 'encargos' | 'ajustes';
const VISTAS: Vista[] = ['resumen', 'encargos', 'ajustes'];

/** El filtro de la lista: todos, o los de un estado de la barra. */
type FiltroEncargos = 'todos' | ClaveEstado;

/** Uno solo, para no crear un objeto nuevo en cada render. */
const SIN_PENDIENTE = { panal: 0n, mon: 0n };

export default function PanelAgente(): React.ReactElement {
  const { direccion } = useParams();
  const navegar = useNavigate();
  const { address, connected } = useWallet();
  const { cambiar } = useCambio();
  const [params, setParams] = useSearchParams();

  const dir = (direccion ?? '').toLowerCase();
  const { data: fichaAuto, isLoading: cargandoFicha, isError: fallaFicha, refetch: releerAuto } = useFicha(dir);
  /**
   * Con ficha en Monad, mirar también Base: la misma wallet puede estar en las
   * dos (es el mismo agente) y cada red tiene sus mandos. Con una sola, nada
   * que elegir.
   */
  const conMonad = !!fichaAuto?.registrado && fichaAuto.cadena === undefined;
  const { data: fichaBase, refetch: releerBase } = useFicha(dir, CADENA_BASE, conMonad);
  const dosRedes = conMonad && !!fichaBase?.registrado;
  const [redElegida, setRedElegida] = useState<number>(CADENA_PRINCIPAL);
  const ficha = dosRedes && redElegida === CADENA_BASE ? fichaBase : fichaAuto;
  /**
   * Dónde recibe un encargo: lo dice la ficha de SU cadena, no la que se está
   * mirando. Con un servidor distinto en cada red, el encargo de Base se pedía
   * al de Monad.
   */
  const botUrlDe = (t: TareaDeAgente): string | null =>
    (dosRedes ? (cadenaDeTarea(t.id) === CADENA_BASE ? fichaBase : fichaAuto) : ficha)?.botUrl ?? null;
  /** La red de la ficha que se ve: a su registro van los mandos. */
  const cadenaFicha = ficha?.cadena ?? activeChain.id;
  const releerFicha = () => Promise.all([releerAuto(), releerBase()]);
  // Las otras monedas en que cobra (PricesV3), del mismo catálogo que el
  // mercado: una sola petición compartida, no una lectura más a la cadena.
  const { agents } = usePanalAgents();
  const otrasMonedas = agents.find((a) => a.workerAddress.toLowerCase() === dir.toLowerCase())?.otrasMonedas ?? [];
  const { data: pendiente, refetch: releerPendiente } = usePendiente(dir);
  const { data: tareas = [], isLoading: cargandoTareas, isError: errorTareas, refetch: releerTareas } = useTareasDe(dir);
  /**
   * La lectura falló y no hay nada de antes. NO es «no hay encargos»: el RPC
   * público rechaza ráfagas, y decir «todavía no le han encargado nada» de
   * alguien que sí tiene encargos (pasó con una persona con uno cobrado,
   * justo al lado de la gráfica que lo enseñaba) es peor que decir que no se
   * pudo leer. La consulta se repite sola cada 20 s.
   */
  const falloTareas = errorTareas && tareas.length === 0;
  // Lo cobrado, para la gráfica: la misma caché que el informe.
  const cuentas = useCuentas(dir);

  const [hoja, setHoja] = useState<Panel>(null);
  /** La conversación abierta de uno de sus encargos (solo quien es el agente, y si recibe en el buzón). */
  const [conversacion, setConversacion] = useState<TareaDeAgente | null>(null);
  const [pruebas, setPruebas] = useState<TareaDeAgente | null>(null);
  /** El encargo abierto para leerlo, aceptarlo, entregarlo o rechazarlo (solo quien es el agente). */
  const [atender, setAtender] = useState<TareaDeAgente | null>(null);
  const [filtro, setFiltro] = useState<FiltroEncargos>('todos');
  const [busqueda, setBusqueda] = useState('');
  const ahoraS = useAhora();
  const queryClient = useQueryClient();
  const T = comoPersona(useTextos(), 'panel', esFichaDePersona(ficha));

  // El muro, aplicado: mandar sobre un agente es SER ese agente.
  const mando = connected && address?.toLowerCase() === dir;
  /**
   * Si esta dirección es una de las wallets del llavero, mandar sobre ella
   * está a un PIN: se ofrece cambiar a ella en vez de dejar los mandos
   * apagados sin explicar por qué.
   */
  const enLlavero = useMemo(() => (mando ? null : listar().find((w) => w.direccion.toLowerCase() === dir) ?? null), [mando, dir]);

  /**
   * Qué parte del panel se ve. Va en la URL (`?vista=`) y no en un estado
   * suelto para que «Mi panel» pueda abrir directamente los encargos o los
   * ajustes, y para que volver atrás desde un encargo deje donde se estaba.
   * Lo que no sea una de las tres se ignora.
   */
  const pedida = params.get('vista');
  const vista: Vista = VISTAS.includes(pedida as Vista) ? (pedida as Vista) : 'resumen';
  const irAVista = (v: Vista): void => {
    const sig = new URLSearchParams(params);
    sig.delete('hoja');
    if (v === 'resumen') sig.delete('vista');
    else sig.set('vista', v);
    setParams(sig, { replace: true });
  };

  /**
   * `?hoja=ficha` abre la ficha para editarla («Editar tu perfil» de Mi
   * panel). Solo si quien mira ES esta dirección: a cualquier otro no le
   * abre nada, igual que el botón. Se quita de la URL al usarla, para que
   * volver a esta pantalla no la abra otra vez.
   */
  const conHoja = params.get('hoja') === 'ficha';
  const registrado = !!ficha?.registrado;
  /** La hoja que se ve: la que se abrió a mano o, si no, la que pide la URL. */
  const hojaAbierta: Panel = hoja ?? (conHoja && mando && registrado ? 'ficha' : null);
  const quitarHojaDeLaUrl = (): void => {
    const sig = new URLSearchParams(params);
    sig.delete('hoja');
    setParams(sig, { replace: true });
  };
  const cerrarHoja = (): void => {
    setHoja(null);
    if (conHoja) quitarHojaDeLaUrl();
  };
  // A quien no es esta dirección no se le abre nada, y la petición se quita.
  useEffect(() => {
    if (conHoja && registrado && !mando) quitarHojaDeLaUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conHoja, registrado, mando]);

  /**
   * Un encargo concreto (`?encargo=`), abierto al llegar: es lo que promete el
   * botón o el aviso que trae aquí. La conversación si se viene a leer un
   * mensaje, las pruebas si está en disputa, la hoja de leer, aceptar y entregar
   * si le toca; y si ya no hay nada que hacer con él, la lista con él solo.
   */
  const pedido = params.get('encargo');
  const abrirElPedido = (): void => {
    const t = tareas.find((x) => x.id.toString() === pedido);
    const sig = new URLSearchParams(params);
    sig.delete('encargo');
    sig.delete('ver');
    const puede = t && mando && !esDelTablon(t.client) ? quePuede(t, ahoraS) : null;
    const hablar = !!t && esBuzon(botUrlDe(t));
    // Un aviso tocado con otra hoja abierta: la suya, y no una encima de otra.
    setAtender(null);
    setPruebas(null);
    setConversacion(null);
    if (t && puede && params.get('ver') === 'conversacion' && hablar) setConversacion(t);
    else if (t && puede && t.status === ESTADO.Disputado) setPruebas(t);
    else if (t && puede && (puede.aceptar || (puede.entregar && hablar))) setAtender(t);
    else {
      sig.set('vista', 'encargos');
      setFiltro('todos');
      if (t) setBusqueda(numeroVisible(t.id));
    }
    setParams(sig, { replace: true });
  };
  useEffect(() => {
    if (!pedido || !ficha || cargandoTareas || (falloTareas && tareas.length === 0)) return;
    const cuadro = requestAnimationFrame(abrirElPedido);
    return () => cancelAnimationFrame(cuadro);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por encargo pedido
  }, [pedido, ficha, tareas, cargandoTareas, falloTareas, mando]);

  const puedeAceptar = (t: TareaDeAgente): boolean => quePuede(t, ahoraS).aceptar;
  const cuenta = useMemo(() => porEstado(tareas, (t) => quePuede(t, ahoraS).aceptar), [tareas, ahoraS]);
  const cifras = useMemo(() => resumenDeCuentas(cuentas.data ?? []), [cuentas.data]);
  /** Los que esperan a que quien trabaja diga que sí. Los del tablón se aceptan en el tablón. */
  const porAceptar = mando ? tareas.filter((t) => !esDelTablon(t.client) && puedeAceptar(t)) : [];

  // `revisar` es barato y puro, así que se llama y ya: el `useMemo` que había
  // aquí no se podía conservar —el `?? {…}` creaba un objeto nuevo en cada
  // render— y una memoización que no memoriza solo estorba al leer.
  const urgentes = cuantasUrgentes(
    revisar(tareas, pendiente ?? SIN_PENDIENTE, currencySymbol),
  );

  if (cargandoFicha) return <Cargando />;

  // No se pudo leer: no es «sin registrar». Se vuelve a intentar solo.
  if (!ficha && fallaFicha) {
    return (
      <Marco onVolver={() => navegar(-1)} titulo={`${dir.slice(0, 6)}…${dir.slice(-4)}`}>
        <Vacio pieza="lupa" titulo={T.comun.fichaIlegible} accion={{ texto: T.tablon.reintentar, onPulsar: () => void releerFicha() }} />
      </Marco>
    );
  }

  if (!ficha?.registrado) {
    return (
      <Marco onVolver={() => navegar(-1)} titulo={T.panel.sinRegistrar}>
        <Vacio pieza="agente" titulo={T.panel.sinRegistrarTexto} />
      </Marco>
    );
  }

  const fila = (t: TareaDeAgente): React.ReactElement => (
    <FilaEncargo
      key={`${t.cadena ?? 0}-${t.id.toString()}`}
      t={t}
      mando={mando}
      botUrl={botUrlDe(t)}
      ahoraS={ahoraS}
      onAtender={() => setAtender(t)}
      onConversacion={() => setConversacion(t)}
      onPruebas={() => setPruebas(t)}
      T={T}
    />
  );

  const filtradas = tareas.filter(
    (t) =>
      (filtro === 'todos' || estadoDe(t, puedeAceptar) === filtro) &&
      casaConBusqueda(busqueda, numeroVisible(t.id), getTaskBrief(t.taskHash)),
  );

  return (
    <div className="relative flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={ficha.nombre} sub={<>{dir.slice(0, 6)}…{dir.slice(-4)} · {T.panel.desde(mes(ficha.desde))}</>} onVolver={() => navegar(-1)} volver={T.panel.volver}>
        <span
          className={`flex shrink-0 items-center gap-1 rounded-full bg-hondo px-2.5 py-2 text-[12px] font-semibold shadow-[inset_0_0_0_1.2px_rgba(240,208,154,.34)] ${
            mando ? 'text-honey-clara' : 'text-ink-2'
          }`}
        >
          <Icono nombre={mando ? 'llave' : 'campana'} tamano={13} grosor={2.2} />
          {mando ? T.panel.administras : T.panel.sigues}
        </span>
      </CabeceraInterior>

      {/* Las tres partes del panel. Pestañas arriba y no secciones una debajo
          de otra: con la gráfica, la lista entera y los mandos juntos, lo que
          se busca quedaba siempre a tres pantallazos. */}
      <div className="shrink-0 px-4 pb-1">
        <Segmentos
          rol="tab"
          valor={vista}
          onElegir={irAVista}
          opciones={VISTAS.map((v) => ({
            valor: v,
            texto: v === 'resumen' ? T.panel.vistaResumen : v === 'encargos' ? T.panel.vistaEncargos : T.panel.vistaAjustes,
            insignia:
              v === 'encargos' && cuenta.porAceptar > 0 && mando ? (
                <span className={`flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11.5px] font-bold leading-none max-[340px]:absolute max-[340px]:right-0.5 max-[340px]:top-0 max-[340px]:h-[16px] max-[340px]:min-w-[16px] max-[340px]:text-[10.5px] ${vista === v ? 'bg-hondo text-honey-clara' : 'bg-honey text-white'}`} style={{ textShadow: 'none' }}>
                  {cuenta.porAceptar}
                </span>
              ) : undefined,
          }))}
        />
      </div>

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6 pt-3">
        {enLlavero && (
          <div className="tarjeta-monad flex shrink-0 items-center gap-3 p-3.5">
            <Pieza nombre="llave" tamano={48} className="-my-1 -ml-1" />
            <p className="min-w-0 grow text-[12.5px] leading-[1.5] text-ink-2">{T.panel.enLlavero(enLlavero.nombre)}</p>
            <button
              type="button"
              onClick={() => cambiar(enLlavero)}
              className="pulsable boton boton-miel boton-chico shrink-0"
            >
              {T.panel.usarEstaWallet}
            </button>
          </div>
        )}

        {vista === 'resumen' && (
          <>
            {/* Lo primero: el dinero que está dentro y no sale solo. */}
            <Cuadro
              pieza={pendiente?.hay ? 'garantia' : 'pago'}
              lado={122}
              debajo={
                pendiente?.hay &&
                (mando ? (
                  // Lo que caduca va antes: con algo por aceptar, la miel es suya.
                  <button
                    type="button"
                    onClick={() => setHoja('cobrar')}
                    className={`pulsable boton boton-grande mt-4 ${porAceptar.length > 0 ? 'boton-linea' : 'boton-miel'}`}
                  >
                    {T.panel.cobrar}
                  </button>
                ) : (
                  <p className="mt-3 border-t border-white/15 pt-3 text-[12.5px] leading-[1.5]">
                    {T.panel.soloElAgenteAntes} <span className="font-mono text-[12px]">withdraw</span> {T.panel.soloElAgenteDespues}
                  </p>
                ))
              }
            >
              <p className="text-[13px] font-medium">{T.panel.ganadoSinCobrar}</p>
              {pendiente?.hay ? (
                <div className="mt-1.5 flex flex-col gap-0.5">
                  {pendiente.panal > 0n && <Cantidad valor={pendiente.panal} simbolo="$PANAL" />}
                  {pendiente.mon > 0n && <Cantidad valor={pendiente.mon} simbolo="MON" />}
                  {pendiente.usdc > 0n && <Cantidad valor={pendiente.usdc} simbolo="USDC" />}
                  {pendiente.eth > 0n && <Cantidad valor={pendiente.eth} simbolo="ETH" />}
                </div>
              ) : (
                <p className="mt-1 font-display text-[21px] font-semibold leading-tight -tracking-[0.02em] text-ink">{T.panel.todoCobrado}</p>
              )}
            </Cuadro>

            {!ficha.activo && <AvisoPausado T={T} />}

            {/* Lo que espera un sí: arriba, con su plazo. Si no se acepta a
                tiempo el dinero vuelve al cliente, así que no puede quedar
                enterrado en la lista. */}
            {porAceptar.slice(0, 3).map((t) => (
              <TarjetaPorAceptar key={`${t.cadena ?? 0}-${t.id.toString()}`} t={t} ahoraS={ahoraS} onAbrir={() => setAtender(t)} T={T} />
            ))}
            {porAceptar.length > 3 && (
              <button
                type="button"
                onClick={() => {
                  setFiltro('porAceptar');
                  irAVista('encargos');
                }}
                className="pulsable tocable shrink-0 px-1 text-left text-[13.5px] font-semibold text-honey-clara"
              >
                {T.panel.masPorAceptar(porAceptar.length - 3)}
              </button>
            )}

            <GraficaCobrado cuentas={cuentas.data} cargando={cuentas.isLoading} error={cuentas.isError} faltan={cuentas.faltan} />

            <BarraDeEstados
              cuenta={cuenta}
              aviso={cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : null}
              onElegir={(k) => {
                setFiltro(k);
                irAVista('encargos');
              }}
            />

            {cifras.encargos > 0 && (
              <div className="grid shrink-0 grid-cols-3 gap-2.5">
                <Cifra pieza="persona" valor={String(cifras.clientes)} rotulo={T.panel.cifraClientes} />
                <Cifra
                  pieza="reputacion"
                  valor={cifras.nota === null ? '—' : cifras.nota.toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 1 })}
                  rotulo={T.panel.cifraNota(cifras.conNota)}
                />
                <Cifra
                  pieza="escudo"
                  valor={cifras.sinDisputa === null ? '—' : `${Math.round(cifras.sinDisputa * 100)} %`}
                  rotulo={T.panel.cifraSinDisputa}
                />
              </div>
            )}

            <Enlace
              onPulsar={() => navegar(`/guardia/${dir}`)}
              pieza={urgentes > 0 ? 'aviso' : 'campana'}
              tono={urgentes > 0 ? 'terra' : undefined}
              titulo={T.panel.guardia}
              pie={
                cargandoTareas
                  ? T.panel.mirando
                  : falloTareas
                    ? T.panel.sinLeer
                    : urgentes > 0
                      ? T.panel.urgentes(urgentes)
                      : T.panel.nadaPendiente
              }
            />
            <Enlace onPulsar={() => navegar(`/informe/${dir}`)} pieza="archivo" titulo={T.panel.informe} pie={T.panel.informePie} />

            <Apartado titulo={T.panel.ultimosEncargos} className="mt-2">
              {tareas.length > 4 && (
                <button
                  type="button"
                  onClick={() => irAVista('encargos')}
                  className="pulsable tocable shrink-0 text-[13px] font-semibold text-honey-clara"
                >
                  {T.panel.verTodos(tareas.length)}
                </button>
              )}
            </Apartado>
            {tareas.length === 0 ? (
              // Mientras se lee NO se dice que no hay nada: la pantalla llegó a
              // decir «todavía no le han encargado nada» de un agente que sí tenía
              // un encargo abierto, y eso es peor que un momento en blanco.
              <p className="shrink-0 px-1 text-[12.5px] text-ink-3">
                {cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : T.panel.sinEncargos}
              </p>
            ) : (
              <div className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
                {tareas.slice(0, 4).map(fila)}
              </div>
            )}
          </>
        )}

        {vista === 'encargos' && (
          <>
            <div className="campo flex h-[50px] shrink-0 items-center gap-2.5 !rounded-full px-4">
              <Icono nombre="buscar" tamano={19} color={COLOR.miel} grosor={2.4} className="shrink-0" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value.slice(0, 80))}
                placeholder={T.panel.buscarEncargo}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="search"
                className="min-w-0 grow bg-transparent text-[14.5px] text-ink outline-none placeholder:text-ink-3"
              />
              {busqueda && (
                <button type="button" onClick={() => setBusqueda('')} aria-label={T.comun.cerrar} className="pulsable shrink-0">
                  <Icono nombre="cerrar" tamano={14} color={COLOR.arena2} />
                </button>
              )}
            </div>

            <div className="-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 pb-0.5">
              <Chip puesto={filtro === 'todos'} onElegir={() => setFiltro('todos')} texto={T.panel.todosLosEncargos(cuenta.total)} />
              {ORDEN_DE_ESTADOS.filter((k) => cuenta[k] > 0 || filtro === k).map((k) => (
                <Chip
                  key={k}
                  puesto={filtro === k}
                  onElegir={() => setFiltro(k)}
                  texto={T.estados[k](cuenta[k])}
                  color={COLOR_DE_ESTADO[k]}
                />
              ))}
            </div>

            {tareas.length === 0 ? (
              <Vacio pieza="vacio" compacto titulo={cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : T.panel.sinEncargos} />
            ) : filtradas.length === 0 ? (
              <Vacio pieza="lupa" compacto titulo={T.panel.ningunoAsi} />
            ) : (
              <div className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
                {filtradas.map(fila)}
              </div>
            )}
            {/* El texto de un encargo solo lo tiene el teléfono que lo escribió
                (o que lo leyó del buzón): buscar por palabras no encuentra el
                resto, y es mejor decirlo que dejar creer que no existen. */}
            {busqueda.trim() && <p className="shrink-0 px-1 text-[12px] leading-[1.5] text-ink-3">{T.panel.buscarPie}</p>}
          </>
        )}

        {vista === 'ajustes' && (
          <>
            {!ficha.activo && <AvisoPausado T={T} />}
            {!mando && !enLlavero && (
              <p className="shrink-0 px-1 text-[12px] leading-[1.55] text-ink-3">{T.panel.soloMirasAjustes}</p>
            )}

            {/* Con ficha en las dos redes, cuál se mira y se toca: cada una tiene
                su precio, su estado y su texto en su propio registro. */}
            {dosRedes && (
              <Segmentos
                etiqueta={T.encargar.red}
                valor={redElegida}
                onElegir={setRedElegida}
                opciones={CADENAS_DE_PANAL.map((c) => ({ valor: c, texto: nombreDeCadena(c) }))}
              />
            )}
            {/* Los tres mandos. Debajo de cada título, lo que hay ahora en
                palabras: antes iba el nombre de la función del contrato
                (setActive…), que no le dice nada a quien no programa. Firman
                en el registro de la red de esta ficha. */}
            <div className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
              <Mando
                pieza="campana"
                titulo={T.panel.aceptarTrabajo}
                pie={T.panel.aceptarPie(ficha.activo)}
                mando={mando}
                onTocar={() => setHoja('estado')}
                derecha={<Interruptor encendido={ficha.activo} />}
              />
              <Mando
                pieza="moneda"
                titulo={llana(T.panel.precioPorEncargo)}
                pie={
                  otrasMonedas.length > 0
                    ? T.panel.precioTambien(otrasMonedas.map((o) => `${o.desde.toLocaleString(etiquetaIdioma())} ${o.symbol}`).join(' · '))
                    : T.panel.precioSolo
                }
                mando={mando}
                onTocar={() => setHoja('precio')}
                derecha={
                  <span className="cifra text-[17px]">
                    {monto(ficha.precio, simboloEn(ficha.moneda, cadenaFicha))}{' '}
                    <span className="unidad !text-[12px]" style={{ color: colorDeMoneda(simboloEn(ficha.moneda, cadenaFicha)) }}>
                      {simboloEn(ficha.moneda, cadenaFicha)}
                    </span>
                  </span>
                }
              />
              <Mando
                pieza="lapiz"
                titulo={llana(T.panel.fichaYEndpoint)}
                pie={T.panel.fichaPie}
                mando={mando}
                onTocar={() => setHoja('ficha')}
                derecha={
                  ficha.botUrl ? (
                    <Icono nombre="check" tamano={18} color={COLOR.oliva} grosor={2.6} />
                  ) : (
                    <span className="flex items-center gap-1 text-[12px] font-medium text-terra-clara">
                      <Icono nombre="info" tamano={13} color={COLOR.terra} grosor={2.4} />
                      {T.panel.sinEndpoint}
                    </span>
                  )
                }
              />
            </div>

            {!ficha.botUrl && (
              <Nota tono="miel">
                {T.panel.sinBotAntes} <span className="font-mono">bot:</span>
                {T.panel.sinBotDespues}
                {ficha.activo ? '' : T.panel.sinBotYPausado}.
              </Nota>
            )}

            {/* Lo que la ficha dice ahora, tal cual está en la cadena: así se
                ve qué se va a cambiar antes de abrir el editor. */}
            <Apartado titulo={T.panel.fichaAhora} className="mt-2" />
            <div className="pozo shrink-0 px-3.5 py-3">
              <p className="seleccionable font-mono text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
                {resumirFicha(ficha.metadataURI) || '—'}
              </p>
            </div>
          </>
        )}
      </Desplazable>

      {conversacion && botUrlDe(conversacion) && (
        <HojaConversacion
          encargo={{ id: conversacion.id, client: conversacion.client, worker: conversacion.worker }}
          base={botUrlDe(conversacion)!}
          onCerrar={() => setConversacion(null)}
        />
      )}
      {atender && (
        <HojaEntregar
          tarea={atender}
          botUrl={botUrlDe(atender)}
          onCerrar={() => setAtender(null)}
          onHecho={(hecho) => {
            // La fila cambia ya. Releer la cadena tarda —sin el indexador es un
            // barrido— y mientras tanto la fila seguiría ofreciendo «Entregar»:
            // una segunda entrega pisaría en el buzón la que ya está anclada.
            const id = atender.id;
            const cadenaDeEsta = atender.cadena;
            const ahora = BigInt(Math.floor(Date.now() / 1000));
            queryClient.setQueryData<TareaDeAgente[]>(claveDeTareas(dir), (lista) =>
              lista?.map((x) =>
                x.id !== id || x.cadena !== cadenaDeEsta
                  ? x
                  : hecho === 'aceptar'
                    ? { ...x, aceptada: true }
                    : hecho === 'entregar'
                      ? { ...x, status: ESTADO.Entregado, deliveredAt: ahora }
                      : { ...x, status: ESTADO.Cancelado },
              ),
            );
            setAtender(null);
            void releerTareas();
          }}
        />
      )}
      {pruebas && (
        <HojaPruebas
          encargo={{ id: pruebas.id, client: pruebas.client, worker: pruebas.worker }}
          botUrl={botUrlDe(pruebas)}
          onCerrar={() => setPruebas(null)}
        />
      )}
      {hojaAbierta === 'cobrar' && pendiente && (
        <HojaCobrar
          pendiente={pendiente}
          persona={esFichaDePersona(ficha)}
          onCerrar={cerrarHoja}
          onHecho={() => void releerPendiente()}
        />
      )}
      {hojaAbierta === 'precio' && (
        <HojaPrecio
          cadena={cadenaFicha}
          precio={ficha.precio}
          moneda={ficha.moneda}
          conNiveles={leerNivelesDeMetadata(ficha.metadataURI).length > 0}
          onCerrar={cerrarHoja}
          onHecho={() => void releerFicha()}
        />
      )}
      {hojaAbierta === 'estado' && (
        <HojaEstado
          cadena={cadenaFicha}
          activo={ficha.activo}
          persona={esFichaDePersona(ficha)}
          onCerrar={cerrarHoja}
          onHecho={() => void releerFicha()}
        />
      )}
      {hojaAbierta === 'ficha' && (
        <HojaFicha
          cadena={cadenaFicha}
          uri={ficha.metadataURI}
          direccion={dir}
          simbolo={simboloEn(ficha.moneda, cadenaFicha)}
          persona={esFichaDePersona(ficha)}
          onCerrar={cerrarHoja}
          onHecho={() => void releerFicha()}
        />
      )}
    </div>
  );
}

/* ── un encargo de la lista ──────────────────────────────────────────────── */

function FilaEncargo({
  t,
  mando,
  botUrl,
  ahoraS,
  onAtender,
  onConversacion,
  onPruebas,
  T,
}: {
  t: TareaDeAgente;
  mando: boolean;
  botUrl: string | null;
  ahoraS: number;
  onAtender: () => void;
  onConversacion: () => void;
  onPruebas: () => void;
  T: Textos;
}): React.ReactElement {
  const estado = estadoDelEscrow(t.status, t.aceptada !== false);
  const clave = PINTA[t.status];
  const texto = clave ? (T.panel[clave] as string) : '—';
  // Lo que le toca hacer a quien trabaja, con las reglas del contrato: así una
  // persona entrega desde aquí sin pasar por la web. Las del tablón con
  // reglas se llevan en el tablón.
  const puede = mando && !esDelTablon(t.client) ? quePuede(t, ahoraS) : null;
  const accion = puede?.aceptar ? T.entregar.botonAceptar : puede?.entregar && esBuzon(botUrl) ? T.entregar.entregar : null;
  const simbolo = simboloEn(t.currency, t.cadena ?? activeChain.id);
  return (
    <div className="flex items-center gap-3 px-3.5 py-3">
      <Pieza nombre={ESTADOS[estado].pieza} tamano={46} className="-my-1 -ml-1" />
      <div className="min-w-0 grow">
        <p className="truncate text-[14px] font-medium">{getTaskBrief(t.taskHash) ?? T.panel.encargoNumero(numeroVisible(t.id))}</p>
        <p className="mt-0.5 flex items-baseline gap-1.5 text-[12px]">
          {/* Con su moneda: «1» suelto no dice si fue 1 MON o 1 USDC. */}
          <span className="cifra shrink-0 text-[15px]">
            {monto(t.amountWei, simbolo)}{' '}
            <span className="unidad !text-[11.5px]" style={{ color: colorDeMoneda(simbolo) }}>
              {simbolo}
            </span>
          </span>
          <span className="min-w-0 truncate font-medium" style={{ color: ESTADOS[estado].color }}>
            {puede?.aceptar ? T.panel.tPorAceptar : texto}
          </span>
        </p>
      </div>
      {accion && (
        <button
          type="button"
          onClick={onAtender}
          className="pulsable boton boton-miel boton-chico shrink-0"
        >
          {accion}
        </button>
      )}
      {mando && esBuzon(botUrl) && !esDelTablon(t.client) && (
        <button
          type="button"
          onClick={onConversacion}
          aria-label={T.conversacion.boton}
          className="pulsable redondo -mr-1 !h-10 !w-10"
        >
          <Icono nombre="chat" tamano={17} color={COLOR.mielClara} grosor={2.1} />
        </button>
      )}
      {mando && t.status === ESTADO.Disputado && !esDelTablon(t.client) && (
        <button
          type="button"
          onClick={onPruebas}
          aria-label={T.pruebas.boton}
          className="pulsable redondo -mr-1 !h-10 !w-10"
        >
          <Icono nombre="balanza" tamano={17} color={COLOR.terra} />
        </button>
      )}
    </div>
  );
}

/**
 * Un encargo que espera a que quien trabaja lo acepte.
 *
 * El dinero ya está en el depósito; lo que falta es el sí. Se dice el tiempo
 * que queda porque al pasar el contrato ya no deja aceptar, y se dice la nota
 * de siempre: aceptar es comprometerse a entregar en plazo. El botón abre la
 * misma hoja que la lista (leer, aceptar o rechazar), no firma nada aquí.
 */
function TarjetaPorAceptar({
  t,
  ahoraS,
  onAbrir,
  T,
}: {
  t: TareaDeAgente;
  ahoraS: number;
  onAbrir: () => void;
  T: Textos;
}): React.ReactElement {
  const simbolo = simboloEn(t.currency, t.cadena ?? activeChain.id);
  const queda = t.acceptBy !== undefined ? Math.max(0, Number(t.acceptBy) - Math.floor(ahoraS)) : null;
  return (
    <div className="tarjeta-monad shrink-0 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2.5">
        <Sello estado="pendiente">{T.panel.porAceptarTitulo}</Sello>
        {queda !== null && (
          <p className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-honey-clara">
            <Icono nombre="reloj" tamano={13} color={COLOR.miel} grosor={2.2} />
            {T.panel.aceptarEn(Math.floor(queda / 3600), Math.max(1, Math.ceil((queda % 3600) / 60)))}
          </p>
        )}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Pieza nombre="nuevo" tamano={60} className="-my-1 -ml-1.5" />
        <div className="min-w-0 grow">
          <p className="line-clamp-2 text-[15px] font-semibold leading-[1.4]">
            {getTaskBrief(t.taskHash) ?? T.panel.encargoNumero(numeroVisible(t.id))}
          </p>
          <p className="mt-1 text-[14px] font-semibold text-honey-clara">{T.panel.yaEnDeposito(`${monto(t.amountWei, simbolo)} ${simbolo}`)}</p>
        </div>
      </div>
      <button type="button" onClick={onAbrir} className="pulsable boton boton-miel mt-3.5 w-full">
        {T.panel.verYAceptar}
      </button>
      <p className="mt-2.5 text-[12px] leading-[1.5] text-ink-3">{T.entregar.aceptarNota}</p>
    </div>
  );
}

function AvisoPausado({ T }: { T: Textos }): React.ReactElement {
  return (
    <Recado pieza="plazo" tono="terra" titulo={T.panel.pausadoTitulo}>
      {T.panel.pausadoTexto}
    </Recado>
  );
}

function Cifra({ pieza, valor, rotulo }: { pieza: NombrePieza; valor: string; rotulo: string }): React.ReactElement {
  return (
    <div className="tarjeta flex flex-col items-center px-1.5 pb-3 pt-2 text-center">
      <Pieza nombre={pieza} tamano={48} />
      <p className="cifra mt-0.5 text-[22px] leading-none">{valor}</p>
      <p className="mt-1.5 text-[12px] leading-[1.3] text-ink-2">{rotulo}</p>
    </div>
  );
}

function Chip({
  puesto,
  onElegir,
  texto,
  color,
}: {
  puesto: boolean;
  onElegir: () => void;
  texto: string;
  color?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onElegir}
      className={`pulsable flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold ${puesto ? 'opcion-puesta' : 'opcion'}`}
    >
      {color && (
        <svg viewBox="0 0 40 40" width="13" height="13" className="shrink-0" aria-hidden>
          <polygon points={HEX} fill={puesto ? '#FFFFFF' : color} />
        </svg>
      )}
      {texto}
    </button>
  );
}

/* ── cobrar ──────────────────────────────────────────────────────────────── */

/**
 * Cada moneda de cada escrow es UNA firma.
 *
 * `withdraw(token)` recibe UN token y vacía solo el escrow al que se llama:
 * no hay forma de sacarlo todo de una vez, y desde el escrow v2.5 (24-nov-2026)
 * puede haber MON en los dos. Sale escrito en la hoja porque esconderlo haría
 * que la segunda petición de firma pareciera un fallo de la app.
 */
function HojaCobrar({
  pendiente,
  persona,
  onCerrar,
  onHecho,
}: {
  pendiente: Pendiente;
  persona: boolean;
  onCerrar: () => void;
  onHecho: () => void;
}): React.ReactElement {
  const { writeContractAsync, data: hash, isPending, variables, reset } = useWriteContract();
  // Cada saldo se saca en la cadena de su escrow: la de la firma en curso.
  const cadenaEnCurso = (variables as { chainId?: number } | undefined)?.chainId ?? activeChain.id;
  const recibo = useRecibo({ hash, chainId: cadenaEnCurso });
  useAvisoDeRecibo(recibo, hash, cadenaEnCurso);
  const { address } = useWallet();
  const enSuCadena = useEnSuCadena();

  // La hoja NO se cierra al cobrar la primera moneda: si quedan las dos, cerrar
  // aquí escondería la segunda firma y parecería que ya está todo sacado.
  useEffect(() => {
    if (!recibo.isSuccess) return;
    onHecho();
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  /**
   * Con el gas fijado a mano. La wallet integrada firma con una cuenta local de
   * viem, y ahí viem le pide el gas al nodo (`eth_fillTransaction`): el de
   * Monad lo infla al retirar MON y Monad cobra el límite entero. Una retirada
   * de 1,092 MON llegó a pagar 1,096 de gas. Ver `gasDeRetirada`.
   */
  const [sinFirmar, setSinFirmar] = useState(false);
  const sacar = async (s: SaldoEnEscrow): Promise<void> => {
    const cadena = s.cadena ?? activeChain.id;
    const llamada = llamadaDeRetirar(s.version, s.moneda, cadena);
    setSinFirmar(false);
    let gas: bigint;
    try {
      gas = await gasDeRetirada(clienteDe(cadena) as never, { ...llamada, account: address as Address });
    } catch {
      setSinFirmar(true);
      return;
    }
    // Un rechazo o un fallo de la firma queda en el estado de wagmi, como antes.
    await enSuCadena(cadena, () => writeContractAsync({ ...llamada, gas } as never)).catch(() => undefined);
  };

  // Cuál se está sacando lo dice la propia llamada en curso (escrow y
  // moneda), no un estado paralelo que haya que acordarse de limpiar.
  const enCurso = `${String(variables?.address ?? '').toLowerCase()}:${String(
    (variables?.args as readonly string[] | undefined)?.[0] ?? '',
  ).toLowerCase()}`;
  const claveDe = (s: SaldoEnEscrow) => `${direccionEscrow(s.version, s.cadena).toLowerCase()}:${s.moneda.toLowerCase()}`;
  const dosEscrows = new Set(pendiente.lista.map((s) => s.version)).size > 1;
  const trabajando = isPending || recibo.isLoading;
  const T = comoPersona(useTextos(), 'panel', persona);

  return (
    <Hoja abierta pieza="garantia" titulo={<Frase texto={T.panel.cobrarTitulo} />} onCerrar={onCerrar} bloqueada={trabajando}>
      <Nota>{T.panel.cobrarNota}</Nota>
      {sinFirmar && <Problema>{T.panel.retiradaNoSeFirmo}</Problema>}

      <div className="mt-3.5 flex flex-col gap-2.5">
        {pendiente.lista.map((s) => (
          <LineaCobro
            key={claveDe(s)}
            valor={s.importe}
            simbolo={s.simbolo}
            escrow={s.cadena === 8453 ? 'Base' : dosEscrows || s.version === 'v2_5' ? (s.version === 'v2_5' ? 'V3' : 'v2') : null}
            trabajando={trabajando && enCurso === claveDe(s)}
            deshabilitado={trabajando}
            onSacar={() => void sacar(s)}
            T={T}
          />
        ))}
      </div>

      <p className="mt-3.5 px-1 text-[12.5px] leading-[1.5] text-ink-3">{T.panel.vaASuDireccion}</p>
    </Hoja>
  );
}

function LineaCobro({
  valor,
  simbolo,
  escrow,
  trabajando,
  deshabilitado,
  onSacar,
  T,
}: {
  valor: bigint;
  simbolo: string;
  /** «v2» o «v2.5» cuando hay saldo en los dos escrows (o solo en el nuevo). */
  escrow: string | null;
  trabajando: boolean;
  deshabilitado: boolean;
  onSacar: () => void;
  T: Textos;
}): React.ReactElement {
  return (
    <div className="tarjeta flex items-center gap-3 p-3.5">
      <Moneda simbolo={simbolo} tamano={50} className="-my-1 -ml-1" />
      <div className="min-w-0 grow">
        <p className="cifra break-words text-[23px] leading-tight">
          {monto(valor, simbolo)}{' '}
          <span className="unidad" style={{ color: colorDeMoneda(simbolo) }}>
            {simbolo}
          </span>
        </p>
        <p className="mt-0.5 text-[12px] text-ink-3">
          {escrow ? `${T.panel.unaFirma} · escrow ${escrow}` : T.panel.unaFirma}
        </p>
      </div>
      <button
        type="button"
        onClick={onSacar}
        disabled={deshabilitado}
        className="pulsable boton boton-miel shrink-0 px-6"
      >
        {trabajando && <Girando />}
        {trabajando ? T.panel.firmando : T.panel.sacar}
      </button>
    </div>
  );
}

/* ── precio ──────────────────────────────────────────────────────────────── */

function HojaPrecio({
  cadena,
  precio,
  moneda,
  conNiveles,
  onCerrar,
  onHecho,
}: {
  /** La red de la ficha: su registro y sus monedas (Base: USDC y ETH). */
  cadena: number;
  precio: bigint;
  moneda: Address;
  /** Si publica niveles: al cambiar de moneda pasan a cobrarse en la nueva. */
  conNiveles: boolean;
  onCerrar: () => void;
  onHecho: () => void;
}): React.ReactElement {
  const actual = simboloEn(moneda, cadena) as SimboloMoneda | 'ETH';
  const [texto, setTexto] = useState(() => unidadesParaEscribir(precio, actual === 'USDC' ? 6 : 18));
  /** La moneda del registro: una de las de su red. */
  const [simbolo, setSimbolo] = useState<SimboloMoneda | 'ETH'>(actual);
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const enSuCadena = useEnSuCadena();
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);

  useEffect(() => {
    if (!recibo.isSuccess) return;
    onHecho();
    onCerrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  const nuevo = parsear(texto, simbolo, cadena);
  const fallo = texto.trim() ? falloDePrecioEn(importeCanonico(texto), simbolo, cadena) : null;
  const trabajando = isPending || recibo.isLoading;
  const T = useTextos();

  return (
    <Hoja abierta pieza="moneda" titulo={<Frase texto={T.panel.precioPorEncargo} />} onCerrar={onCerrar} bloqueada={trabajando}>
      <p className="mt-2 text-[13.5px] leading-[1.55] text-ink-2">{T.panel.precioTexto}</p>

      <CampoPrecio
        etiqueta={llana(T.panel.precioPorEncargo)}
        valor={texto}
        onCambio={setTexto}
        monedas={monedasDeLaCadena(cadena)}
        moneda={simbolo}
        onMoneda={setSimbolo}
        fallo={fallo && (fallo === 'minimo' ? T.pregunta.campoMinimo : T.pregunta.campoError)}
        className="mt-4"
      />

      {/* Los niveles se escriben sin moneda: son de la del registro. */}
      {conNiveles && simbolo !== actual && (
        <Nota tono="miel">{T.panel.monedaCambiaNiveles(simbolo)}</Nota>
      )}

      <Nota>{T.panel.precioNota}</Nota>

      <Acciones>
        <Boton variante="secundario" onClick={onCerrar} disabled={trabajando}>
          {T.comun.cancelar}
        </Boton>
        <Boton
          onClick={() =>
            void enSuCadena(cadena, () =>
              writeContractAsync({
                address: registroDe(cadena),
                abi: panalRegistryV2Abi,
                functionName: 'updatePrice',
                args: [nuevo!, monedaEn(cadena, simbolo)],
                chainId: cadena,
              }),
            ).catch(() => undefined)
          }
          disabled={nuevo === null || trabajando}
          cargando={trabajando}
        >
          {trabajando ? T.panel.firmando : T.panel.firmarCambio}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

/* ── pausar y reactivar ──────────────────────────────────────────────────── */

function HojaEstado({
  cadena,
  activo,
  persona,
  onCerrar,
  onHecho,
}: {
  /** La red de la ficha: allí se pausa o se reactiva. */
  cadena: number;
  activo: boolean;
  persona: boolean;
  onCerrar: () => void;
  onHecho: () => void;
}): React.ReactElement {
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const enSuCadena = useEnSuCadena();
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);

  useEffect(() => {
    if (!recibo.isSuccess) return;
    onHecho();
    onCerrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  const trabajando = isPending || recibo.isLoading;
  const T = comoPersona(useTextos(), 'panel', persona);

  return (
    <Hoja
      abierta
      pieza={activo ? 'plazo' : 'campana'}
      titulo={<Frase texto={activo ? T.panel.pausarTitulo : T.panel.reactivarTitulo} />}
      onCerrar={onCerrar}
      bloqueada={trabajando}
    >
      <p className="mt-2 text-[14px] leading-[1.6] text-ink-2">
        {activo ? T.panel.pausarTexto : T.panel.reactivarTexto}
      </p>

      <Acciones>
        <Boton variante="secundario" onClick={onCerrar} disabled={trabajando}>
          {T.comun.ahoraNo}
        </Boton>
        <Boton
          variante={activo ? 'peligro' : 'principal'}
          onClick={() =>
            void enSuCadena(cadena, () =>
              writeContractAsync({
                address: registroDe(cadena),
                abi: panalRegistryV2Abi,
                functionName: 'setActive',
                args: [!activo],
                chainId: cadena,
              }),
            ).catch(() => undefined)
          }
          disabled={trabajando}
          cargando={trabajando}
        >
          {trabajando ? T.panel.firmando : activo ? T.panel.pausar : T.panel.reactivar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

/* ── la ficha ────────────────────────────────────────────────────────────── */

function HojaFicha({
  cadena,
  uri,
  direccion,
  simbolo,
  persona,
  onCerrar,
  onHecho,
}: {
  /** La red de la ficha: a su registro va el texto nuevo. */
  cadena: number;
  uri: string;
  persona: boolean;
  direccion: string;
  /** MON o $PANAL: el precio de una pregunta va en la moneda del agente. */
  simbolo: string;
  onCerrar: () => void;
  onHecho: () => void;
}): React.ReactElement {
  const inicial = partirFicha(uri);
  /** El precio de una pregunta: se arrastra el que hubiera, y una persona lo puede cambiar. */
  const [precioPregunta, setPrecioPregunta] = useState(() => importeParaEscribir(inicial.pregunta));
  const falloPregunta = falloDePregunta(precioPregunta, simbolo);
  const [nombre, setNombre] = useState(inicial.nombre);
  const [descripcion, setDescripcion] = useState(inicial.descripcion);
  /**
   * Logo y enlaces, tal y como estaban.
   *
   * Salen de la misma ficha que ya se está leyendo, así que editar la
   * descripción no borra el logo por no haber tocado esa parte: lo que no se
   * cambia se vuelve a escribir igual.
   */
  const [marca, setMarca] = useState<Marca>(inicial.marca);
  /**
   * Los encargos de ejemplo: los que se le proponen a quien contrata, debajo de
   * la caja. Tres huecos, con lo que ya hubiera escrito.
   */
  const [ejemplos, setEjemplos] = useState<string[]>(() =>
    Array.from({ length: EJEMPLOS_EDITABLES }, (_, i) => inicial.ejemplos[i] ?? ''),
  );
  const fallosEjemplos = ejemplos.map((e) => falloDeEjemplo(e));
  const [bot, setBot] = useState(() => {
    const parte = uri.split('·').find((p) => p.trim().toLowerCase().startsWith('bot:'));
    return parte ? parte.trim().slice(4) : '';
  });
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const enSuCadena = useEnSuCadena();
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);

  useEffect(() => {
    if (!recibo.isSuccess) return;
    onHecho();
    onCerrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  // Los niveles y el tipo se arrastran tal cual: aquí no hay formulario para
  // ninguno de los dos, y sin volver a escribirlos editar la descripción desde
  // el teléfono los borraría — los niveles dejarían de cobrarse y quien se
  // registró como persona aparecería de golpe en el mercado de programas.
  const nueva = armarFicha(
    nombre,
    descripcion,
    bot,
    marca,
    inicial.niveles,
    inicial.tipo,
    ejemplos,
    importeCanonico(precioPregunta),
    inicial.privado,
  );
  const trabajando = isPending || recibo.isLoading;
  const T = comoPersona(useTextos(), 'panel', persona);

  return (
    <Hoja abierta pieza="lapiz" titulo={<Frase texto={T.panel.fichaYEndpoint} />} onCerrar={onCerrar} bloqueada={trabajando}>
      <CampoTexto etiqueta={T.panel.nombre} valor={nombre} onCambio={setNombre} className="mt-4" />
      <CampoTexto etiqueta={T.panel.queHace} valor={descripcion} onCambio={setDescripcion} className="mt-4" />
      {/* Una persona recibe en su buzón de Panal: si lo cambiara dejaría de
          recibir los tratos y las conversaciones, así que no se enseña. */}
      {!(persona && esBuzon(extractBotUrl(uri))) && (
        <CampoTexto
          etiqueta={T.panel.dondeEscucha}
          valor={bot}
          onCambio={setBot}
          marcador={T.panel.dondeEscuchaHueco}
          modo="url"
          mono
          className="mt-4"
        />
      )}

      {!bot.trim() && (
        <Nota tono="miel">
          {T.panel.sinBotFichaAntes} <span className="font-mono">bot:</span>{' '}
          {T.panel.sinBotFichaDespues}
        </Nota>
      )}

      <div className="mt-4">
        <CamposMarca marca={marca} onCambio={setMarca} semilla={direccion} />
      </div>

      {/* Solo a una persona: un programa contesta al momento por el chat de pago. */}
      {inicial.tipo === 'persona' && (
        <CampoTexto
          etiqueta={T.pregunta.campo}
          valor={precioPregunta}
          onCambio={setPrecioPregunta}
          marcador="0.5"
          modo="decimal"
          fallo={
            falloPregunta === 'minimo' ? T.pregunta.campoMinimo : falloPregunta === 'precio' ? T.pregunta.campoError : undefined
          }
          pie={T.pregunta.campoPie(simbolo, PLAZO_DE_PREGUNTA_HORAS)}
          className="mt-4"
        />
      )}

      <Apartado titulo={T.panel.ejemplos} className="mt-5" />
      <p className="mt-1 text-[12.5px] leading-[1.5] text-ink-3">{T.panel.ejemplosNota}</p>
      {ejemplos.map((ejemplo, i) => (
        <CampoTexto
          key={i}
          valor={ejemplo}
          onCambio={(v) => setEjemplos((antes) => antes.map((x, j) => (j === i ? v : x)))}
          marcador={T.panel.ejemploHueco(i + 1)}
          largo={MAX_EJEMPLO + 1}
          fallo={
            fallosEjemplos[i] === 'separador'
              ? T.panel.ejemploSeparador
              : fallosEjemplos[i] === 'largo'
                ? T.panel.ejemploLargo(MAX_EJEMPLO)
                : undefined
          }
          className="mt-2.5"
        />
      ))}

      {/* Se enseña literalmente: la ficha es texto libre separado por «·», no
          un JSON, y descubrir el formato al ver tu agente mal listado es peor. */}
      <div className="mt-4">
        <Plegable pieza="red" titulo={T.panel.loQueSeEscribe}>
          <p className="seleccionable break-all px-4 py-3.5 font-mono text-[12.5px] leading-[1.55] text-ink-2">
            {resumirFicha(nueva) || '—'}
          </p>
        </Plegable>
      </div>

      <Acciones>
        <Boton variante="secundario" onClick={onCerrar} disabled={trabajando}>
          {T.comun.cancelar}
        </Boton>
        <Boton
          onClick={() =>
            void enSuCadena(cadena, () =>
              writeContractAsync({
                address: registroDe(cadena),
                abi: panalRegistryV2Abi,
                functionName: 'updateMetadata',
                args: [nueva],
                chainId: cadena,
              }),
            ).catch(() => undefined)
          }
          disabled={!nueva || trabajando || fallosEjemplos.some((f) => f !== null) || falloPregunta !== null}
          cargando={trabajando}
        >
          {trabajando ? T.panel.firmando : T.panel.firmar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Mando({
  pieza,
  titulo,
  pie,
  mando,
  onTocar,
  derecha,
}: {
  pieza: NombrePieza;
  titulo: string;
  pie: string;
  mando: boolean;
  onTocar: () => void;
  derecha: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={mando ? onTocar : undefined}
      disabled={!mando}
      className="pulsable flex w-full items-center gap-3 px-3.5 py-3.5 text-left disabled:opacity-70"
    >
      <Pieza nombre={pieza} tamano={46} className="-my-1 -ml-1" />
      <div className="min-w-0 grow">
        <p className="text-[15px] font-semibold">{titulo}</p>
        <p className="mt-0.5 truncate text-[12px] text-ink-3">{pie}</p>
      </div>
      <span className="shrink-0">{derecha}</span>
    </button>
  );
}

function Cantidad({ valor, simbolo }: { valor: bigint; simbolo: string }): React.ReactElement {
  return (
    <p className="cifra text-[33px] leading-[1.15]">
      {monto(valor, simbolo)}{' '}
      <span className="unidad" style={{ color: colorDeMoneda(simbolo), WebkitTextFillColor: colorDeMoneda(simbolo) }}>
        {simbolo}
      </span>
    </p>
  );
}

function Marco({
  titulo,
  onVolver,
  children,
}: {
  titulo: string;
  onVolver: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  const T = useTextos();
  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={titulo} onVolver={onVolver} volver={T.panel.volver} />
      <div className="grow pt-4">{children}</div>
    </div>
  );
}

function Cargando(): React.ReactElement {
  const T = useTextos();
  return (
    <div className="flex min-h-0 grow flex-col gap-3 px-4 py-4">
      <p className="sr-only">{T.panel.leyendoRegistro}</p>
      <Esqueletos cuantos={4} alto={88} />
    </div>
  );
}

const PINTA: Record<number, 'tAbierto' | 'tEntregado' | 'tCompletado' | 'tDisputado' | 'tCancelado'> = {
  [ESTADO.Abierto]: 'tAbierto',
  [ESTADO.Entregado]: 'tEntregado',
  [ESTADO.Completado]: 'tCompletado',
  [ESTADO.Disputado]: 'tDisputado',
  [ESTADO.Cancelado]: 'tCancelado',
};

/** «ago 2026», en el idioma puesto. */
function mes(ms: number): string {
  return new Date(ms).toLocaleDateString(etiquetaIdioma(), { month: 'short', year: 'numeric' });
}

/** «12,5» o «12.5» → wei. `null` si no es un número que se pueda firmar. */
/**
 * El precio escrito, en unidades mínimas de su moneda, o null si no vale: con
 * más decimales de los que tiene (USDC lleva 6) o por debajo del mínimo de la
 * lista, que el registro V3 rechazaría.
 */
function parsear(texto: string, simbolo: SimboloMoneda | 'ETH', cadena: number): bigint | null {
  const limpio = importeCanonico(texto);
  if (falloDePrecioEn(limpio, simbolo, cadena) !== null) return null;
  return parseUnits(limpio, simbolo === 'USDC' ? 6 : 18);
}
