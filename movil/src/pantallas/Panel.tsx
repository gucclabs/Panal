import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useWaitForTransactionReceipt, useWriteContract } from 'wagmi';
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
} from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { llamadaDeRetirar, numeroVisible, quePuede } from '@/lib/escrow';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { gasDeRetirada } from '@/lib/reservaDeGas';
import { ESTADO } from '@/lib/conversaciones';
import { getTaskBrief } from '@/lib/taskBriefs';
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import CamposMarca from '~/componentes/CamposMarca';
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
  const { data: fichaAuto, isLoading: cargandoFicha, refetch: releerAuto } = useFicha(dir);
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

  if (!ficha?.registrado) {
    return (
      <Marco onVolver={() => navegar(-1)} titulo={T.panel.sinRegistrar}>
        <p className="px-5 text-[13.5px] leading-[1.55] text-ink-2">{T.panel.sinRegistrarTexto}</p>
      </Marco>
    );
  }

  const fila = (t: TareaDeAgente): React.ReactElement => (
    <FilaEncargo
      key={`${t.cadena ?? 0}-${t.id.toString()}`}
      t={t}
      mando={mando}
      botUrl={ficha.botUrl ?? null}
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
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        <button
          type="button"
          onClick={() => navegar(-1)}
          className="pulsable tocable -ml-1 flex h-9 w-9 items-center justify-center"
          aria-label={T.panel.volver}
        >
          <Icono nombre="atras" tamano={19} color="#F2EFFA" />
        </button>
        <div className="min-w-0 grow">
          <h1 className="truncate font-display text-[19px] font-semibold -tracking-[0.015em]">
            {ficha.nombre}
          </h1>
          <p className="truncate font-mono text-[11px] text-ink-3">
            {dir.slice(0, 6)}…{dir.slice(-4)} · {T.panel.desde(mes(ficha.desde))}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] ${
            mando ? 'border-monad text-monad-mist' : 'border-line text-ink-3'
          }`}
        >
          {mando ? T.panel.administras : T.panel.sigues}
        </span>
      </header>

      {/* Las tres partes del panel. Pestañas arriba y no secciones una debajo
          de otra: con la gráfica, la lista entera y los mandos juntos, lo que
          se busca quedaba siempre a tres pantallazos. */}
      <div className="flex shrink-0 gap-1 border-b border-line px-4 py-2" role="tablist">
        {VISTAS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={vista === v}
            onClick={() => irAVista(v)}
            className={`pulsable tocable grow basis-0 rounded-full py-2 text-[12.5px] font-semibold ${
              vista === v ? 'bg-honey-soft text-honey' : 'text-ink-3'
            }`}
          >
            {v === 'resumen' ? T.panel.vistaResumen : v === 'encargos' ? T.panel.vistaEncargos : T.panel.vistaAjustes}
            {v === 'encargos' && cuenta.porAceptar > 0 && mando && (
              <span className="ml-1.5 rounded-full bg-monad px-1.5 py-px text-[10.5px] text-ink">{cuenta.porAceptar}</span>
            )}
          </button>
        ))}
      </div>

      <Desplazable className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 py-4">
        {enLlavero && (
          <div className="flex shrink-0 items-center gap-3 rounded-[14px] border border-monad/50 bg-monad/10 p-3.5">
            <Icono nombre="llave" tamano={17} color="#B7A8FC" className="shrink-0" />
            <p className="min-w-0 grow text-[12.5px] leading-[1.5] text-ink-2">{T.panel.enLlavero(enLlavero.nombre)}</p>
            <button
              type="button"
              onClick={() => cambiar(enLlavero)}
              className="pulsable shrink-0 rounded-full border border-monad px-3 py-1.5 text-[12px] font-semibold text-monad-mist"
            >
              {T.panel.usarEstaWallet}
            </button>
          </div>
        )}

        {vista === 'resumen' && (
          <>
            {/* Lo primero: el dinero que está dentro y no sale solo. */}
            <div className="shrink-0 rounded-[18px] border border-honey-line bg-honey-soft p-[18px]">
              <p className="text-[11.5px] uppercase tracking-[0.06em] text-honey">
                {T.panel.ganadoSinCobrar}
              </p>
              {pendiente?.hay ? (
                <>
                  <div className="mt-2.5 flex flex-col gap-1.5">
                    {pendiente.panal > 0n && <Cantidad valor={pendiente.panal} simbolo="$PANAL" />}
                    {pendiente.mon > 0n && <Cantidad valor={pendiente.mon} simbolo="MON" />}
                    {pendiente.usdc > 0n && <Cantidad valor={pendiente.usdc} simbolo="USDC" />}
                    {pendiente.eth > 0n && <Cantidad valor={pendiente.eth} simbolo="ETH" />}
                  </div>
                  {mando ? (
                    <button
                      type="button"
                      onClick={() => setHoja('cobrar')}
                      className="pulsable tocable mt-3.5 w-full rounded-full bg-miel py-3 text-[15px] font-semibold text-noche shadow-miel"
                    >
                      {T.panel.cobrar}
                    </button>
                  ) : (
                    <p className="mt-3 text-[11.5px] leading-[1.5] text-ink-3">
                      {T.panel.soloElAgenteAntes} <span className="font-mono">withdraw</span>{' '}
                      {T.panel.soloElAgenteDespues}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-2 text-[13px] text-ink-2">{T.panel.todoCobrado}</p>
              )}
            </div>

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
                className="pulsable shrink-0 px-1 text-left text-[12.5px] font-semibold text-monad-mist"
              >
                {T.panel.masPorAceptar(porAceptar.length - 3)}
              </button>
            )}

            <GraficaCobrado cuentas={cuentas.data} cargando={cuentas.isLoading} error={cuentas.isError} />

            <BarraDeEstados
              cuenta={cuenta}
              aviso={cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : null}
              onElegir={(k) => {
                setFiltro(k);
                irAVista('encargos');
              }}
            />

            {cifras.encargos > 0 && (
              <div className="grid shrink-0 grid-cols-3 gap-2">
                <Cifra valor={String(cifras.clientes)} rotulo={T.panel.cifraClientes} />
                <Cifra
                  valor={cifras.nota === null ? '—' : cifras.nota.toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 1 })}
                  rotulo={T.panel.cifraNota(cifras.conNota)}
                />
                <Cifra
                  valor={cifras.sinDisputa === null ? '—' : `${Math.round(cifras.sinDisputa * 100)} %`}
                  rotulo={T.panel.cifraSinDisputa}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => navegar(`/guardia/${dir}`)}
              className="pulsable flex shrink-0 items-center gap-3 rounded-[14px] border border-line p-3.5 text-left"
            >
              <Icono
                nombre="escudo"
                tamano={18}
                color={urgentes > 0 ? '#C9653B' : '#948DAE'}
                className="shrink-0"
              />
              <div className="min-w-0 grow">
                <p className="text-[13.5px] font-medium">{T.panel.guardia}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-3">
                  {cargandoTareas
                    ? T.panel.mirando
                    : falloTareas
                      ? T.panel.sinLeer
                      : urgentes > 0
                      ? T.panel.urgentes(urgentes)
                      : T.panel.nadaPendiente}
                </p>
              </div>
              <Icono nombre="atras" tamano={15} color="#948DAE" className="rotate-180 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => navegar(`/informe/${dir}`)}
              className="pulsable flex shrink-0 items-center gap-3 rounded-[14px] border border-line p-3.5 text-left"
            >
              <Icono nombre="hoja" tamano={18} color="#948DAE" className="shrink-0" />
              <div className="min-w-0 grow">
                <p className="text-[13.5px] font-medium">{T.panel.informe}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-3">{T.panel.informePie}</p>
              </div>
              <Icono nombre="atras" tamano={15} color="#948DAE" className="rotate-180 shrink-0" />
            </button>

            <div className="mt-1 flex shrink-0 items-baseline justify-between gap-2">
              <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.panel.ultimosEncargos}</p>
              {tareas.length > 4 && (
                <button type="button" onClick={() => irAVista('encargos')} className="pulsable text-[12px] text-honey">
                  {T.panel.verTodos(tareas.length)}
                </button>
              )}
            </div>
            {tareas.length === 0 ? (
              // Mientras se lee NO se dice que no hay nada: la pantalla llegó a
              // decir «todavía no le han encargado nada» de un agente que sí tenía
              // un encargo abierto, y eso es peor que un momento en blanco.
              <p className="shrink-0 px-1 text-[12.5px] text-ink-3">
                {cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : T.panel.sinEncargos}
              </p>
            ) : (
              <div className="shrink-0 divide-y divide-line overflow-hidden rounded-[14px] border border-line">
                {tareas.slice(0, 4).map(fila)}
              </div>
            )}
          </>
        )}

        {vista === 'encargos' && (
          <>
            <div className="flex shrink-0 items-center gap-2 rounded-[12px] border border-line bg-sand px-3 py-2.5 focus-within:border-honey">
              <Icono nombre="buscar" tamano={15} color="#948DAE" className="shrink-0" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value.slice(0, 80))}
                placeholder={T.panel.buscarEncargo}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="search"
                className="min-w-0 grow bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
              />
              {busqueda && (
                <button type="button" onClick={() => setBusqueda('')} aria-label={T.comun.cerrar} className="pulsable shrink-0">
                  <Icono nombre="cerrar" tamano={14} color="#948DAE" />
                </button>
              )}
            </div>

            <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-0.5">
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
              <p className="shrink-0 px-1 text-[12.5px] text-ink-3">
                {cargandoTareas ? T.panel.leyendoCadena : falloTareas ? T.panel.noSeLeyeron : T.panel.sinEncargos}
              </p>
            ) : filtradas.length === 0 ? (
              <p className="shrink-0 px-1 text-[12.5px] text-ink-3">{T.panel.ningunoAsi}</p>
            ) : (
              <div className="shrink-0 divide-y divide-line overflow-hidden rounded-[14px] border border-line">
                {filtradas.map(fila)}
              </div>
            )}
            {/* El texto de un encargo solo lo tiene el teléfono que lo escribió
                (o que lo leyó del buzón): buscar por palabras no encuentra el
                resto, y es mejor decirlo que dejar creer que no existen. */}
            {busqueda.trim() && <p className="shrink-0 px-1 text-[11.5px] leading-[1.5] text-ink-3">{T.panel.buscarPie}</p>}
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
              <div className="grid shrink-0 grid-cols-2 gap-2" role="radiogroup" aria-label={T.encargar.red}>
                {CADENAS_DE_PANAL.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={redElegida === c}
                    onClick={() => setRedElegida(c)}
                    className={`pulsable tocable rounded-[12px] border py-2 text-[13px] font-semibold ${
                      redElegida === c ? 'border-honey bg-honey-soft text-honey' : 'border-line text-ink-2'
                    }`}
                  >
                    {nombreDeCadena(c)}
                  </button>
                ))}
              </div>
            )}
            {/* Los tres mandos. Debajo de cada título, lo que hay ahora en
                palabras: antes iba el nombre de la función del contrato
                (setActive…), que no le dice nada a quien no programa. Firman
                en el registro de la red de esta ficha. */}
            <div className="shrink-0 divide-y divide-line overflow-hidden rounded-[14px] border border-line">
              <Mando
                icono="reloj"
                titulo={T.panel.aceptarTrabajo}
                pie={T.panel.aceptarPie(ficha.activo)}
                mando={mando}
                onTocar={() => setHoja('estado')}
                derecha={
                  <span
                    className={`block h-6 w-[42px] rounded-full p-[3px] transition-colors ${
                      ficha.activo ? 'bg-olive' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`block h-[18px] w-[18px] rounded-full bg-ink transition-transform ${
                        ficha.activo ? 'translate-x-[18px]' : ''
                      }`}
                    />
                  </span>
                }
              />
              <Mando
                icono="cartera"
                titulo={T.panel.precioPorEncargo}
                pie={
                  otrasMonedas.length > 0
                    ? T.panel.precioTambien(otrasMonedas.map((o) => `${o.desde.toLocaleString(etiquetaIdioma())} ${o.symbol}`).join(' · '))
                    : T.panel.precioSolo
                }
                mando={mando}
                onTocar={() => setHoja('precio')}
                derecha={
                  <span className="font-mono text-[13px] text-ink-2">
                    {monto(ficha.precio, simboloEn(ficha.moneda, cadenaFicha))} {simboloEn(ficha.moneda, cadenaFicha)}
                  </span>
                }
              />
              <Mando
                icono="lapiz"
                titulo={T.panel.fichaYEndpoint}
                pie={T.panel.fichaPie}
                mando={mando}
                onTocar={() => setHoja('ficha')}
                derecha={
                  ficha.botUrl ? (
                    <Icono nombre="check" tamano={14} color="#92A268" grosor={2.4} />
                  ) : (
                    <span className="flex items-center gap-1 text-[11.5px] text-terra">
                      <Icono nombre="info" tamano={12} color="#C9653B" grosor={2.4} />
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
            <div className="shrink-0 rounded-[14px] border border-line p-3.5">
              <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.panel.fichaAhora}</p>
              <p className="seleccionable mt-1.5 font-mono text-[11.5px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
                {resumirFicha(ficha.metadataURI) || '—'}
              </p>
            </div>
          </>
        )}
      </Desplazable>

      {conversacion && ficha.botUrl && (
        <HojaConversacion
          encargo={{ id: conversacion.id, client: conversacion.client, worker: conversacion.worker }}
          base={ficha.botUrl}
          onCerrar={() => setConversacion(null)}
        />
      )}
      {atender && (
        <HojaEntregar
          tarea={atender}
          botUrl={ficha.botUrl ?? null}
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
          botUrl={ficha.botUrl}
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
  const e = pinta(t.status, T);
  // Lo que le toca hacer a quien trabaja, con las reglas del contrato: así una
  // persona entrega desde aquí sin pasar por la web. Las del tablón con
  // reglas se llevan en el tablón.
  const puede = mando && !esDelTablon(t.client) ? quePuede(t, ahoraS) : null;
  const accion = puede?.aceptar ? T.entregar.botonAceptar : puede?.entregar && esBuzon(botUrl) ? T.entregar.entregar : null;
  const simbolo = simboloEn(t.currency, t.cadena ?? activeChain.id);
  return (
    <div className="flex items-center gap-2.5 px-3.5 py-3">
      <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: e.color }} />
      <div className="min-w-0 grow">
        <p className="truncate text-[13px]">{getTaskBrief(t.taskHash) ?? T.panel.encargoNumero(numeroVisible(t.id))}</p>
        <p className="mt-0.5 text-[11px] text-ink-3">{puede?.aceptar ? T.panel.tPorAceptar : e.texto}</p>
      </div>
      {/* Con su moneda: «1» suelto no dice si fue 1 MON o 1 USDC. */}
      <span className="shrink-0 font-mono text-[12.5px]" style={{ color: e.color }}>
        {monto(t.amountWei, simbolo)} <span className="text-[11px] text-ink-3">{simbolo}</span>
      </span>
      {accion && (
        <button
          type="button"
          onClick={onAtender}
          className="pulsable shrink-0 rounded-full bg-miel px-3 py-1.5 text-[12px] font-semibold text-noche"
        >
          {accion}
        </button>
      )}
      {mando && esBuzon(botUrl) && !esDelTablon(t.client) && (
        <button
          type="button"
          onClick={onConversacion}
          aria-label={T.conversacion.boton}
          className="pulsable tocable -mr-1 flex h-9 w-9 shrink-0 items-center justify-center"
        >
          <Icono nombre="chat" tamano={17} color="#B7A8FC" />
        </button>
      )}
      {mando && t.status === ESTADO.Disputado && !esDelTablon(t.client) && (
        <button
          type="button"
          onClick={onPruebas}
          aria-label={T.pruebas.boton}
          className="pulsable tocable -mr-1 flex h-9 w-9 shrink-0 items-center justify-center"
        >
          <Icono nombre="escudo" tamano={17} color="#C9653B" />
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
    <div className="shrink-0 rounded-[16px] border border-monad/50 bg-monad/10 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-monad-mist">{T.panel.porAceptarTitulo}</p>
        {queda !== null && (
          <p className="shrink-0 text-[11.5px] font-semibold text-honey">
            {T.panel.aceptarEn(Math.floor(queda / 3600), Math.max(1, Math.ceil((queda % 3600) / 60)))}
          </p>
        )}
      </div>
      <p className="mt-2 line-clamp-2 text-[14px] font-medium">
        {getTaskBrief(t.taskHash) ?? T.panel.encargoNumero(numeroVisible(t.id))}
      </p>
      <p className="mt-1 font-mono text-[12.5px] text-ink-2">
        {T.panel.yaEnDeposito(`${monto(t.amountWei, simbolo)} ${simbolo}`)}
      </p>
      <p className="mt-2 text-[11.5px] leading-[1.5] text-ink-3">{T.entregar.aceptarNota}</p>
      <button
        type="button"
        onClick={onAbrir}
        className="pulsable tocable mt-3 w-full rounded-full bg-miel py-2.5 text-[14px] font-semibold text-noche shadow-miel"
      >
        {T.panel.verYAceptar}
      </button>
    </div>
  );
}

function AvisoPausado({ T }: { T: Textos }): React.ReactElement {
  return (
    <div className="shrink-0 rounded-[14px] border border-terra/40 bg-terra/10 p-3.5">
      <div className="flex items-center gap-2">
        <Icono nombre="info" tamano={15} color="#C9653B" grosor={2.2} />
        <p className="text-[13px] font-semibold text-terra">{T.panel.pausadoTitulo}</p>
      </div>
      <p className="mt-1.5 text-[12px] leading-[1.55] text-ink-2">{T.panel.pausadoTexto}</p>
    </div>
  );
}

function Cifra({ valor, rotulo }: { valor: string; rotulo: string }): React.ReactElement {
  return (
    <div className="rounded-[14px] border border-line bg-cream px-3 py-3">
      <p className="font-mono text-[18px] font-medium leading-none text-ink">{valor}</p>
      <p className="mt-1.5 text-[11px] leading-[1.35] text-ink-3">{rotulo}</p>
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
      className={`pulsable flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] ${
        puesto ? 'border-honey bg-honey-soft font-semibold text-honey' : 'border-line text-ink-3'
      }`}
    >
      {color && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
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
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadenaEnCurso });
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
    <Hoja abierta titulo={T.panel.cobrarTitulo} onCerrar={onCerrar} bloqueada={trabajando}>
      <Nota>{T.panel.cobrarNota}</Nota>
      {sinFirmar && <p className="mt-2 px-1 text-[12px] leading-[1.5] text-terra">{T.panel.retiradaNoSeFirmo}</p>}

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

      <p className="mt-3.5 text-[11.5px] leading-[1.5] text-ink-3">
        {T.panel.vaASuDireccion}
      </p>

      <div className="mt-4">
        <Boton variante="secundario" onClick={onCerrar} disabled={trabajando}>
          {T.comun.cerrar}
        </Boton>
      </div>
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
    <div className="flex items-center gap-3 rounded-[14px] border border-line p-3.5">
      <div className="min-w-0 grow">
        <p className="font-mono text-[17px] text-ink">
          {monto(valor, simbolo)} <span className="text-[13px] text-ink-2">{simbolo}</span>
        </p>
        <p className="mt-0.5 text-[11px] text-ink-3">
          {escrow ? `${T.panel.unaFirma} · escrow ${escrow}` : T.panel.unaFirma}
        </p>
      </div>
      <button
        type="button"
        onClick={onSacar}
        disabled={deshabilitado}
        className="pulsable tocable shrink-0 rounded-full bg-miel px-4 py-2 text-[13.5px] font-semibold text-noche disabled:opacity-40"
      >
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
  const [texto, setTexto] = useState(() => monto(precio, actual).replace(/\./g, ''));
  /** La moneda del registro: una de las de su red. */
  const [simbolo, setSimbolo] = useState<SimboloMoneda | 'ETH'>(actual);
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const enSuCadena = useEnSuCadena();
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);

  useEffect(() => {
    if (!recibo.isSuccess) return;
    onHecho();
    onCerrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  const nuevo = parsear(texto, simbolo, cadena);
  const fallo = texto.trim() ? falloDePrecioEn(texto, simbolo, cadena) : null;
  const trabajando = isPending || recibo.isLoading;
  const T = useTextos();

  return (
    <Hoja abierta titulo={T.panel.precioPorEncargo} onCerrar={onCerrar} bloqueada={trabajando}>
      <p className="mt-2 text-[12.5px] leading-[1.55] text-ink-2">{T.panel.precioTexto}</p>

      <div className="mt-3.5 flex items-center gap-2.5 rounded-[14px] border border-line p-3.5">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          inputMode="decimal"
          className="min-w-0 grow bg-transparent font-mono text-[22px] text-ink outline-none"
        />
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {monedasDeLaCadena(cadena).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setSimbolo(m)}
              className={`rounded-full border px-2.5 py-1 text-[11.5px] ${
                simbolo === m
                  ? 'border-honey bg-honey-soft text-honey'
                  : 'border-line text-ink-3'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {fallo && (
        <p className="mt-2 px-1 text-[11.5px] leading-[1.45] text-terra">
          {fallo === 'minimo' ? T.pregunta.campoMinimo : T.pregunta.campoError}
        </p>
      )}

      {/* Los niveles se escriben sin moneda: son de la del registro. */}
      {conNiveles && simbolo !== actual && (
        <p className="mt-2 px-1 text-[11.5px] leading-[1.45] text-honey">{T.panel.monedaCambiaNiveles(simbolo)}</p>
      )}

      <Nota>{T.panel.precioNota}</Nota>

      <div className="mt-4 flex gap-2.5">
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
        >
          {trabajando ? T.panel.firmando : T.panel.firmarCambio}
        </Boton>
      </div>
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
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadena });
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
      titulo={activo ? T.panel.pausarTitulo : T.panel.reactivarTitulo}
      onCerrar={onCerrar}
      bloqueada={trabajando}
    >
      <p className="mt-2 text-[12.5px] leading-[1.55] text-ink-2">
        {activo ? T.panel.pausarTexto : T.panel.reactivarTexto}
      </p>

      <div className="mt-4 flex gap-2.5">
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
        >
          {trabajando ? T.panel.firmando : activo ? T.panel.pausar : T.panel.reactivar}
        </Boton>
      </div>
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
  const [precioPregunta, setPrecioPregunta] = useState(inicial.pregunta);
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
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadena });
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
    precioPregunta.replace(',', '.'),
    inicial.privado,
  );
  const trabajando = isPending || recibo.isLoading;
  const T = comoPersona(useTextos(), 'panel', persona);

  return (
    <Hoja abierta titulo={T.panel.fichaYEndpoint} onCerrar={onCerrar} bloqueada={trabajando}>
      <Campo etiqueta={T.panel.nombre} valor={nombre} onCambio={setNombre} />
      <Campo etiqueta={T.panel.queHace} valor={descripcion} onCambio={setDescripcion} />
      {/* Una persona recibe en su buzón de Panal: si lo cambiara dejaría de
          recibir los tratos y las conversaciones, así que no se enseña. */}
      {!(persona && esBuzon(extractBotUrl(uri))) && (
        <Campo
          etiqueta={T.panel.dondeEscucha}
          valor={bot}
          onCambio={setBot}
          marcador={T.panel.dondeEscuchaHueco}
          mono
        />
      )}

      {!bot.trim() && (
        <Nota tono="miel">
          {T.panel.sinBotFichaAntes} <span className="font-mono">bot:</span>{' '}
          {T.panel.sinBotFichaDespues}
        </Nota>
      )}

      <CamposMarca marca={marca} onCambio={setMarca} semilla={direccion} />

      {/* Solo a una persona: un programa contesta al momento por el chat de pago. */}
      {inicial.tipo === 'persona' && (
        <>
          <Campo etiqueta={T.pregunta.campo} valor={precioPregunta} onCambio={setPrecioPregunta} marcador="0.5" mono />
          <p className={`mt-1 text-[11.5px] leading-[1.45] ${falloPregunta ? 'text-terra' : 'text-ink-3'}`}>
            {falloPregunta === 'minimo'
              ? T.pregunta.campoMinimo
              : falloPregunta === 'precio'
                ? T.pregunta.campoError
                : T.pregunta.campoPie(simbolo, PLAZO_DE_PREGUNTA_HORAS)}
          </p>
        </>
      )}

      <p className="mt-3.5 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.panel.ejemplos}</p>
      <p className="mt-1 text-[12px] leading-[1.45] text-ink-3">{T.panel.ejemplosNota}</p>
      {ejemplos.map((ejemplo, i) => (
        <div key={i} className="mt-2">
          <input
            value={ejemplo}
            onChange={(e) => setEjemplos((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
            placeholder={T.panel.ejemploHueco(i + 1)}
            maxLength={MAX_EJEMPLO + 1}
            className={`w-full rounded-[11px] border bg-sand px-3 py-2.5 text-[13.5px] text-ink outline-none placeholder:text-ink-3 focus:border-honey ${
              fallosEjemplos[i] ? 'border-terra' : 'border-line'
            }`}
          />
          {fallosEjemplos[i] === 'separador' && (
            <p className="mt-1 text-[11.5px] text-terra">{T.panel.ejemploSeparador}</p>
          )}
          {fallosEjemplos[i] === 'largo' && (
            <p className="mt-1 text-[11.5px] text-terra">{T.panel.ejemploLargo(MAX_EJEMPLO)}</p>
          )}
        </div>
      ))}

      <p className="mt-3.5 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
        {T.panel.loQueSeEscribe}
      </p>
      {/* Se enseña literalmente: la ficha es texto libre separado por «·», no
          un JSON, y descubrir el formato al ver tu agente mal listado es peor. */}
      <p className="seleccionable mt-1.5 break-all rounded-[11px] border border-line bg-sand px-3 py-2.5 font-mono text-[11.5px] leading-[1.5] text-ink-2">
        {resumirFicha(nueva) || '—'}
      </p>

      <div className="mt-4 flex gap-2.5">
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
        >
          {trabajando ? T.panel.firmando : T.panel.firmar}
        </Boton>
      </div>
    </Hoja>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

function Campo({
  etiqueta,
  valor,
  onCambio,
  marcador,
  mono,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  marcador?: string;
  mono?: boolean;
}): React.ReactElement {
  return (
    <div className="mt-3.5">
      <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{etiqueta}</p>
      <input
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        placeholder={marcador}
        spellCheck={false}
        autoCapitalize="none"
        className={`mt-1.5 w-full rounded-[11px] border border-line bg-sand px-3 py-2.5 text-[13.5px] text-ink outline-none placeholder:text-ink-3 focus:border-honey ${
          mono ? 'font-mono text-[12.5px]' : ''
        }`}
      />
    </div>
  );
}

function Mando({
  icono,
  titulo,
  pie,
  mando,
  onTocar,
  derecha,
}: {
  icono: 'reloj' | 'cartera' | 'fuera' | 'lapiz';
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
      className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left disabled:opacity-70"
    >
      <Icono nombre={icono} tamano={17} color="#948DAE" className="shrink-0" />
      <div className="min-w-0 grow">
        <p className="text-[13.5px] font-medium">{titulo}</p>
        <p className="mt-0.5 truncate text-[11.5px] text-ink-3">{pie}</p>
      </div>
      <span className="shrink-0">{derecha}</span>
    </button>
  );
}

function Cantidad({ valor, simbolo }: { valor: bigint; simbolo: string }): React.ReactElement {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-mono text-[26px] font-medium leading-none text-honey">
        {monto(valor, simbolo)}
      </span>
      <span className="text-[13px] font-semibold text-honey">{simbolo}</span>
    </div>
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
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        <button
          type="button"
          onClick={onVolver}
          className="pulsable tocable -ml-1 flex h-9 w-9 items-center justify-center"
          aria-label={T.panel.volver}
        >
          <Icono nombre="atras" tamano={19} color="#F2EFFA" />
        </button>
        <h1 className="font-display text-[19px] font-semibold -tracking-[0.015em]">{titulo}</h1>
      </header>
      <div className="grow pt-4">{children}</div>
    </div>
  );
}

function Cargando(): React.ReactElement {
  const T = useTextos();
  return (
    <div className="flex min-h-0 grow flex-col gap-3 px-5 py-4">
      <p className="sr-only">{T.panel.leyendoRegistro}</p>
      <Esqueletos cuantos={4} alto={88} />
    </div>
  );
}

const PINTA: Record<number, { clave: keyof Textos['panel']; color: string }> = {
  [ESTADO.Abierto]: { clave: 'tAbierto', color: '#B7A8FC' },
  [ESTADO.Entregado]: { clave: 'tEntregado', color: '#E29A2E' },
  [ESTADO.Completado]: { clave: 'tCompletado', color: '#92A268' },
  [ESTADO.Disputado]: { clave: 'tDisputado', color: '#C9653B' },
  [ESTADO.Cancelado]: { clave: 'tCancelado', color: '#948DAE' },
};

const pinta = (estado: number, T: Textos): { texto: string; color: string } => {
  const p = PINTA[estado];
  return p ? { texto: T.panel[p.clave] as string, color: p.color } : { texto: '—', color: '#948DAE' };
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
  const limpio = texto.trim().replace(',', '.');
  if (falloDePrecioEn(limpio, simbolo, cadena) !== null) return null;
  return parseUnits(limpio, simbolo === 'USDC' ? 6 : 18);
}
