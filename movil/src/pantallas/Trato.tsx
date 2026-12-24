import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { useChainId, useSendTransaction, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi';
import { parseEther, type Address } from 'viem';
import {
  CADUCIDAD_TRATO_DIAS,
  cadenaDeTerminos,
  descifrarOferta,
  enlaceDeTrato,
  esClaveDeTrato,
  esIdDeTrato,
  importeDeTrato,
  leTocaA,
  ofertaVigente,
  partesDe,
  rolContrario,
  rolDe,
  type ContenidoDeOferta,
  type OfertaDeTrato,
  type RolDeTrato,
  type TerminosDeTrato,
  type Trato,
} from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { activeChain, cadenaDeTarea, clienteDe, monedaEn, nativaDe, simboloEn } from '@/contracts/config';
import { ensureChain } from '@/lib/ensureChain';
import { prepararLogo } from '@/lib/logoImagen';
import {
  aceptarTrato,
  apuntarEncargo,
  cancelarTrato,
  claveGuardada,
  contraofertar,
  guardarClave,
  leerTrato,
  motivoConClave,
  TratoManipulado,
  type TratoLeido,
} from '@/lib/tratos';
import {
  AdjuntosParaOtros,
  PagoEnMarcha,
  PagoNoHecho,
  SinClaveDeQuienCobra,
  comprobarPagoDeTrato,
  destinatariosDelTrato,
  pagarTrato,
  retomarPago,
  type PagoHecho,
  type PasoDePago,
} from '@/lib/pagarTrato';
import { esperarRecibo, oLaQuizaEnviada, TxNoAparece } from '@/lib/esperarRecibo';
import { claveDePagoDeTrato, claveDeRegaloDeGas, leerEnCurso } from '@/lib/pagosEnCurso';
import { usePagoEnMarcha } from '@/hooks/usePagoEnMarcha';
import PagoEnviado from '~/componentes/PagoEnviado';
import { MAX_ADJUNTO_BYTES, tamanoLegible } from '@/lib/adjuntos';
import { useAdjuntosDelEncargo, type AvisoDeAdjuntos } from '@/hooks/useAdjuntosDelEncargo';
import { CabeceraInterior } from '~/componentes/Cabecera';
import AvisoDeTexto from '~/componentes/AvisoDeTexto';
import { numeroVisible } from '@/lib/escrow';
import HojaConversacion from '~/componentes/HojaConversacion';
import HojaRevisar from '~/componentes/HojaRevisar';
import HojaPruebas from '~/componentes/HojaPruebas';
import AccionDelEncargo from '~/componentes/AccionDelEncargo';
import { leerTareaV3 } from '@/hooks/useMyTasks';
import type { EncargoEnHilo } from '@/lib/conversaciones';
import { useEncargoPorRevisar } from '~/lib/revisarEntrega';
import AdjuntosDelTrato from '~/componentes/AdjuntosDelTrato';
import { textoDelFallo, textoDelFalloAlSubir } from '~/lib/guardarGrande';
import {
  regaloDeGas,
  saldoJusto,
  fichaParaCobrar,
  puedeCobrar,
  registrarParaCobrar,
  buzonParaConversar,
  reservaDeAlta,
} from '@/lib/registrarParaCobrar';
import FormularioDeOferta, { type OfertaEscrita } from '~/componentes/FormularioDeOferta';
import Hexagono from '~/componentes/Hexagono';
import CaminoDelTrato, { SelloDelTrato } from '~/componentes/CaminoDelTrato';
import Celda from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import Plegable from '~/componentes/Plegable';
import { Panal } from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { useCaminoDelTrato } from '@/hooks/useCaminoDelTrato';
import Icono from '~/componentes/Icono';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { permitirEncargo, permitirRegaloDeGas } from '~/lib/signingPolicy';
import { copiar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos, type Textos } from '~/i18n/idiomas';

/**
 * `/trato/:id#k=<clave>` — un trato entre dos personas, en la app.
 *
 * Lo mismo que la página de la web (`src/pages/Trato.tsx`), con su lógica
 * compartida en `@/lib/…`:
 *
 *   negociando  a quien le toca, aceptar o contestar con otra oferta; a quien
 *               no, esperar (y el enlace para mandarlo, si aún no lo abrió nadie)
 *   aceptado    quien cobra activa su cuenta (ficha privada + clave de
 *               cifrado); quien paga, cuando la cuenta está lista, paga. Si
 *               quien cobra no tiene MON para el gas, quien paga se lo manda
 *   pagado      el encargo del escrow: el chat y el panel de siempre
 *
 * Lo que es de la app: cada firma de un trato se arma antes (`firmaDeTrato`),
 * el `createTask` se arma con lo que enseña la pantalla y el regalo de gas
 * también. Sin eso, la wallet del teléfono no firmaría nada de esto.
 */

type Firmar = (m: string) => Promise<`0x${string}`>;

/** «7 días», «1 día», «7 days»: con la unidad de cada idioma, sin plurales a mano. */
function dias(n: number, idioma: string): string {
  try {
    return new Intl.NumberFormat(idioma, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n);
  } catch {
    return `${n} d`;
  }
}

function importe(t: TerminosDeTrato, idioma: string): string {
  return `${new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(t.precio))} ${t.moneda}`;
}

/** `TaskStatus.Disputed`: en disputa (el V3 lo da así en `comoTask`). */
const ESTADO_EN_DISPUTA = 3;

const TARJETA = 'tarjeta shrink-0 p-4';
const PRINCIPAL =
  'pulsable boton boton-grande boton-miel';
const SECUNDARIO = 'pulsable boton boton-linea !min-h-[48px] w-full';

export default function Trato(): React.ReactElement {
  const T = useTextos();
  const idioma = useIdioma();
  const { id = '' } = useParams();
  const { hash, state } = useLocation();
  const navegar = useNavigate();
  const queryClient = useQueryClient();
  const { connected, connect, connecting, address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const { switchChainAsync } = useSwitchChain();
  /**
   * Antes de firmar nada de un trato, la wallet a SU cadena: un trato de Base
   * se paga y se cobra en Base. Sin el cambio, wagmi no firmaría (la wallet
   * estaría en otra red).
   */
  const aLaCadena = async (cadena: number): Promise<void> => {
    if (!(await ensureChain({ connected, chainId: null, switchChainAsync }, cadena))) throw new Error('red');
  };
  // Al salir de la pantalla, la wallet vuelve a Monad: el resto de la app
  // firma allí, y una wallet que se queda en Base lo rompería sin avisar.
  const chainId = useChainId();
  const cadenaAlSalir = useRef(chainId);
  useEffect(() => {
    cadenaAlSalir.current = chainId;
  }, [chainId]);
  useEffect(
    () => () => {
      if (cadenaAlSalir.current !== activeChain.id) void switchChainAsync({ chainId: activeChain.id }).catch(() => undefined);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // La clave: la del enlace, o la que este teléfono guardó la última vez.
  const deEnlace = new URLSearchParams(hash.replace(/^#/, '')).get('k');
  const claveDada = deEnlace && esClaveDeTrato(deEnlace) ? deEnlace : claveGuardada(id);
  useEffect(() => {
    if (deEnlace && esClaveDeTrato(deEnlace) && esIdDeTrato(id)) guardarClave(id, deEnlace);
  }, [deEnlace, id]);

  const consulta = useQuery({
    queryKey: ['trato', id],
    queryFn: () => leerTrato(id),
    enabled: esIdDeTrato(id),
    // Un trato que no cuadra con sus firmas no se arregla reintentando.
    retry: (veces, err) => !(err instanceof TratoManipulado) && veces < 3,
    // Mientras se negocia, la otra persona puede contestar en cualquier momento.
    refetchInterval: (q) => {
      const e = q.state.data?.estado;
      return e === 'negociando' || e === 'aceptado' ? 10_000 : false;
    },
  });
  const trato = consulta.data ?? null;
  const fijar = (nuevo: TratoLeido) => queryClient.setQueryData(['trato', id], nuevo);

  // Lo que solo se comprueba con la clave: que cada sobre se abre con ella y que
  // quien aceptó sin ofertar demostró tenerla. Las firmas ya las miró `leerTrato`.
  const motivoDeLaClave = useMemo(
    () => (trato && claveDada ? motivoConClave(trato, claveDada) : null),
    [trato, claveDada],
  );
  // Una clave que no abre ni la oferta del creador es la de otro enlace: como no tenerla.
  const clave = motivoDeLaClave === 'clave' ? null : claveDada;
  const manipulado = consulta.error instanceof TratoManipulado || (motivoDeLaClave !== null && motivoDeLaClave !== 'clave');

  const contenidos = useMemo(
    () => (trato && clave ? trato.ofertas.map((o) => descifrarOferta(o.sobre, clave, id)) : []),
    [trato, clave, id],
  );

  // Por dónde va (arriba de la pantalla): con el pago comprobado y el encargo
  // leído en su cadena, con la misma caché que `Pagado`.
  const camino = useCaminoDelTrato(consulta.data, address as Address | undefined);

  const firmar: Firmar = (message) => signMessageAsync({ message });
  const firmarTrato = firmaDeTrato(firmar);

  const cabecera = (
    <CabeceraInterior titulo={T.trato.titulo} onVolver={() => (window.history.length > 1 ? navegar(-1) : navegar('/tratos'))} volver={T.comun.atras}>
        {camino && !manipulado && <SelloDelTrato camino={camino} T={T} />}
      </CabeceraInterior>
  );

  if (manipulado) {
    return (
      <div className="flex min-h-0 grow flex-col">
        {cabecera}
        <div role="alert" className="aparecer flex grow flex-col items-center justify-center gap-3 px-8 pb-10 text-center">
          <Celda icono="info" color="#E0805A" tamano={72} llena />
          <p className="mt-2 font-display text-[20px] font-semibold text-terra">{T.trato.manipuladoTitulo}</p>
          <p className="text-[14px] leading-[1.55] text-ink-2">{T.trato.manipuladoTexto}</p>
          <button
            type="button"
            onClick={() => navegar('/tratos')}
            className="pulsable boton boton-linea mt-2"
          >
            {T.trato.otroTrato}
          </button>
        </div>
      </div>
    );
  }

  if (!esIdDeTrato(id) || (consulta.isSuccess && !trato) || consulta.isLoading || !trato) {
    const noExiste = !esIdDeTrato(id) || (consulta.isSuccess && !trato);
    return (
      <div className="flex min-h-0 grow flex-col">
        {cabecera}
        <div className="flex grow flex-col items-center justify-center gap-3 px-8 text-center">
          {consulta.isLoading ? (
            <>
              <Cargando tamano={44} color="#A894FF" />
              <p className="text-[13px] text-ink-3">{T.trato.cargando}</p>
            </>
          ) : (
            <>
              <Panal icono="apreton" tamano={150} />
              <p className="font-display text-[19px] font-semibold">{noExiste ? T.trato.noExiste : T.trato.errorCarga}</p>
              {noExiste && <p className="max-w-[280px] text-[14px] leading-[1.55] text-ink-2">{T.trato.noExisteTexto(CADUCIDAD_TRATO_DIAS)}</p>}
              <button
                type="button"
                onClick={() => (noExiste ? navegar('/tratos') : void consulta.refetch())}
                className="pulsable boton boton-violeta mt-2"
              >
                {noExiste ? T.trato.otroTrato : T.trato.reintentar}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const yo = (address ?? null) as Address | null;
  const miRol = yo ? rolDe(trato, yo) : null;
  const vigente = ofertaVigente(trato)!;
  const contenidoVigente = contenidos[trato.ofertas.length - 1] ?? null;
  const { paga, cobra } = partesDe(trato);

  /** El nombre con que firmó cada parte su última oferta. */
  const nombreDe = (rol: RolDeTrato): string => {
    for (let i = trato.ofertas.length - 1; i >= 0; i--) {
      if (trato.ofertas[i]!.rol === rol && contenidos[i]?.nombre) return contenidos[i]!.nombre;
    }
    return T.trato.laOtraPersona;
  };
  const acordada = trato.aceptado ? trato.ofertas.find((o) => o.n === trato.aceptado!.n)! : null;
  const contenidoAcordado = acordada ? (contenidos[acordada.n - 1] ?? null) : null;

  const conectar = (
    <div className={TARJETA}>
      {connected ? (
        <p className="text-[13px] leading-[1.55] text-ink-2">{T.trato.acciones.noEresParte}</p>
      ) : (
        <>
          <p className="text-[13.5px] leading-[1.55] text-ink-2">{T.trato.acciones.conecta}</p>
          <button type="button" onClick={connect} disabled={connecting} className={`${PRINCIPAL} mt-3`}>
            {connecting ? T.comun.conectando : T.trato.conectar}
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 grow flex-col">
      {cabecera}
      {/* `overflow-wrap: anywhere` se hereda: un enlace o una palabra larga sin
          espacios en la descripción o en un nombre se parte en vez de ensanchar
          la tarjeta más que la pantalla (pasaba en la 2.54). */}
      <div className="flex min-h-0 min-w-0 grow flex-col gap-3 overflow-y-auto overflow-x-hidden break-words px-5 pb-6 pt-2 [overflow-wrap:anywhere]">
        {!clave && (
          <div className="tarjeta-miel flex shrink-0 items-start gap-3 p-4 text-[13px] leading-[1.55]">
            <Celda icono="llave" color="#E9A53A" tamano={36} />
            <div className="min-w-0 grow">
              <p className="text-[14px] font-semibold">{T.trato.sinClave}</p>
              <p className="mt-1 text-ink-2">{T.trato.sinClaveTexto}</p>
            </div>
          </div>
        )}

        {camino && <CaminoDelTrato camino={camino} T={T} />}

        <TarjetaDeOferta
          oferta={vigente}
          contenido={contenidoVigente}
          hayClave={!!clave}
          titulo={trato.aceptado ? T.trato.acordado : T.trato.sobreLaMesa}
          nombrePaga={nombreDe('paga')}
          nombreCobra={nombreDe('cobra')}
          yoPago={!!yo && !!paga && paga.toLowerCase() === yo.toLowerCase()}
          yoCobro={!!yo && !!cobra && cobra.toLowerCase() === yo.toLowerCase()}
          esMia={!!yo && vigente.de.toLowerCase() === yo.toLowerCase()}
          idioma={idioma}
          T={T}
        />

        {trato.ofertas.length > 1 && (
          <Plegable icono="reloj" color="#A39CBD" titulo={T.trato.historial(trato.ofertas.length - 1)}>
            <ul className="divide-y divide-[rgba(183,168,252,.1)]">
              {trato.ofertas.slice(0, -1).map((o, i) => (
                <li key={o.n} className="p-3.5 text-[13px] leading-[1.5] text-ink-2">
                  <span className="font-semibold text-ink">
                    {T.trato.oferta(o.n)} · {contenidos[i]?.nombre ?? '—'}
                  </span>{' '}
                  · {importe(o.terminos, idioma)} · {dias(o.terminos.plazoDias, idioma)}
                  {contenidos[i] && <p className="mt-1 whitespace-pre-wrap break-words text-ink-3 [overflow-wrap:anywhere]">{contenidos[i]!.descripcion}</p>}
                  {/* Lo de la otra parte, revisado; lo mío, no. */}
                  {contenidos[i] && !(yo && o.de.toLowerCase() === yo.toLowerCase()) && (
                    <AvisoDeTexto texto={contenidos[i]!.descripcion} nombre={contenidos[i]!.nombre} T={T} className="mt-2" />
                  )}
                </li>
              ))}
            </ul>
          </Plegable>
        )}

        {trato.estado === 'negociando' &&
          (!yo || !miRol ? (
            conectar
          ) : (
            <Negociando
              trato={trato}
              clave={clave}
              yo={yo}
              miRol={miRol}
              nombreDeLaOtra={nombreDe(rolContrario(miRol))}
              miNombre={nombreDe(miRol)}
              contenidoVigente={contenidoVigente}
              recienCreado={!!(state as { recienCreado?: boolean } | null)?.recienCreado}
              firmar={firmarTrato}
              alCambiar={fijar}
              T={T}
            />
          ))}

        {trato.estado === 'aceptado' && acordada && paga && cobra && (
          <>
            {!yo || !miRol ? (
              conectar
            ) : miRol === 'cobra' ? (
              <PanelCobrar
                yo={yo}
                terminos={acordada.terminos}
                nombre={nombreDe('cobra')}
                nombreQuienPaga={nombreDe('paga')}
                firmar={firmar}
                escribir={async (ll) => {
                  await aLaCadena(ll.chainId);
                  return writeContractAsync(ll as never);
                }}
                T={T}
              />
            ) : (
              <PanelPagar
                key={`${id}:${yo}`}
                id={id}
                trato={trato}
                clave={clave}
                yo={yo}
                cobra={cobra}
                oferta={acordada}
                contenido={contenidoAcordado}
                nombreQuienCobra={nombreDe('cobra')}
                idioma={idioma}
                firmar={firmar}
                escribir={async (ll) => {
                  await aLaCadena(ll.chainId);
                  // El `createTask` que se firma es el que enseña esta pantalla:
                  // a quien cobra, por lo acordado, en su moneda y en su cadena.
                  // El permiso sale de los términos firmados y no de lo que se
                  // va a mandar: si lo armado no coincide, la firma se para.
                  if (ll.functionName === 'createTask') {
                    const cadena = cadenaDeTerminos(acordada.terminos);
                    permitirEncargo({
                      worker: cobra,
                      amount: importeDeTrato(acordada.terminos),
                      currency: monedaEn(cadena, acordada.terminos.moneda),
                      cadena,
                    });
                  }
                  return writeContractAsync(ll as never);
                }}
                regalar={async (to) => {
                  const cadena = cadenaDeTerminos(acordada.terminos);
                  await aLaCadena(cadena);
                  const value = parseEther(regaloDeGas(cadena));
                  permitirRegaloDeGas({ destino: to, value, cadena });
                  return sendTransactionAsync({ to, value, chainId: cadena });
                }}
                alPagar={() => void consulta.refetch()}
                T={T}
              />
            )}
            {miRol && <BotonCancelar id={id} yo={yo!} firmar={firmarTrato} alCambiar={fijar} T={T} />}
          </>
        )}

        {trato.estado === 'pagado' && trato.tarea && (
          <Pagado
            trato={trato}
            miRol={miRol}
            yo={yo}
            cobra={cobra}
            nombreDeQuienCobra={nombreDe('cobra')}
            navegar={navegar}
            T={T}
          />
        )}

        {(trato.estado === 'cancelado' || trato.estado === 'caducado') && (
          <div className={TARJETA}>
            <p className="text-[13px] leading-[1.55] text-ink-2">
              {trato.estado === 'cancelado' ? T.trato.cancelado : T.trato.caducado(CADUCIDAD_TRATO_DIAS)}
            </p>
            <button type="button" onClick={() => navegar('/tratos')} className={`${SECUNDARIO} mt-3`}>
              {T.trato.otroTrato}
            </button>
          </div>
        )}

        <p className="mt-2 flex shrink-0 items-start gap-2 px-1 text-[12px] leading-[1.55] text-ink-3">
          <Icono nombre="candado" tamano={14} color="#8F88AA" className="mt-0.5 shrink-0" />
          <span className="min-w-0">{T.trato.privacidad}</span>
        </p>
      </div>
    </div>
  );
}

/* ── piezas ────────────────────────────────────────────────────────────── */

/** A partir de cuántos caracteres la descripción sale plegada, con «Ver todo». */
const PLIEGUE = 360;

/**
 * La oferta que manda (la acordada o la última): el importe grande con su
 * moneda y su cadena, quién paga y quién cobra con una flecha entre los dos, el
 * plazo, y la descripción —plegada si es larga, para que el camino y los
 * botones no queden tres pantallas más abajo—.
 */
function TarjetaDeOferta({
  oferta,
  contenido,
  hayClave,
  titulo,
  nombrePaga,
  nombreCobra,
  yoPago,
  yoCobro,
  esMia,
  idioma,
  T,
}: {
  oferta: OfertaDeTrato;
  contenido: ContenidoDeOferta | null;
  hayClave: boolean;
  titulo: string;
  nombrePaga: string;
  nombreCobra: string;
  yoPago: boolean;
  yoCobro: boolean;
  esMia: boolean;
  idioma: string;
  T: Textos;
}): React.ReactElement {
  const [abierta, setAbierta] = useState(false);
  const cadena = cadenaDeTerminos(oferta.terminos);
  const moneda = oferta.terminos.moneda;
  const color = colorDeMoneda(moneda);
  const cantidad = new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(oferta.terminos.precio));
  const larga = !!contenido && (contenido.descripcion.length > PLIEGUE || contenido.descripcion.split('\n').length > 7);
  return (
    <div className="tarjeta shrink-0 overflow-hidden">
      <div
        className="px-4 pb-4 pt-3.5"
        style={{ background: `radial-gradient(120% 90% at 100% 0%, ${color}22 0%, transparent 60%)` }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[13px] text-ink-2">
            {titulo} · {T.trato.oferta(oferta.n)}
          </p>
          <InsigniaDeCadena cadena={cadena} />
        </div>
        <p className="mt-2.5 flex min-w-0 flex-wrap items-baseline gap-x-2 font-display">
          <span className="text-[40px] font-semibold leading-none -tracking-[0.03em]">{cantidad}</span>
          <span className="text-[19px] font-semibold" style={{ color }}>
            {moneda}
          </span>
        </p>
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1.5 text-[12.5px] text-ink-2">
          <Icono nombre="reloj" tamano={12} color="#A39CBD" />
          {T.trato.plazo}: {dias(oferta.terminos.plazoDias, idioma)}
        </p>
      </div>

      {/* Quién paga → quién cobra. Los nombres son los que firmó cada parte;
          uno largo se corta con «…» y no ensancha la tarjeta. */}
      <div className="flex items-center gap-2 border-t border-[rgba(183,168,252,.1)] px-4 py-3">
        <Parte rol={T.trato.partes.paga} nombre={yoPago ? T.trato.partes.tu : nombrePaga} semilla={`paga${nombrePaga}`} />
        <span className="flex shrink-0 items-center" aria-hidden>
          <span className="h-[2px] w-4 rounded-full" style={{ background: color }} />
          <svg width="8" height="10" viewBox="0 0 8 10">
            <path d="M0 0 L8 5 L0 10 Z" fill={color} />
          </svg>
        </span>
        <Parte rol={T.trato.partes.cobra} nombre={yoCobro ? T.trato.partes.tu : nombreCobra} semilla={`cobra${nombreCobra}`} />
      </div>

      <div className="border-t border-[rgba(183,168,252,.1)] px-4 py-3.5">
        {contenido ? (
          <>
            <p
              className={`whitespace-pre-wrap break-words text-[14.5px] leading-[1.55] [overflow-wrap:anywhere] ${
                larga && !abierta ? 'line-clamp-6' : ''
              }`}
            >
              {contenido.descripcion}
            </p>
            {larga && (
              <button
                type="button"
                onClick={() => setAbierta((a) => !a)}
                className="pulsable tocable mt-1.5 text-[13px] font-semibold text-monad-mist"
              >
                {abierta ? T.trato.verMenos : T.trato.verTodo}
              </button>
            )}
            {/* Antes de pagar no hay archivos ni chat: si llega una estafa, llega por aquí. */}
            {!esMia && <AvisoDeTexto texto={contenido.descripcion} nombre={contenido.nombre} T={T} />}
          </>
        ) : (
          <p className="flex items-center gap-2 text-[12.5px] text-ink-3">
            <Icono nombre="candado" tamano={14} color="#A39CBD" />
            {hayClave ? T.trato.ilegible : T.trato.sinClave}
          </p>
        )}
      </div>
    </div>
  );
}

function Parte({ rol, nombre, semilla }: { rol: string; nombre: string; semilla: string }): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Hexagono semilla={semilla} inicial={(nombre.trim()[0] ?? '?').toUpperCase()} tamano={36} />
      <div className="min-w-0">
        <p className="text-[12px] text-ink-3">{rol}</p>
        <p className="truncate text-[14px] font-semibold text-ink">{nombre}</p>
      </div>
    </div>
  );
}

/**
 * El trato pagado. Antes de decirle a nadie que empiece, se lee el encargo en
 * la cadena y se compara con lo acordado (`falloDelPago`): el buzón ya lo hizo,
 * pero la app no se fía de él, y quien paga podría haber creado el encargo a
 * mano con menos plazo para recuperar el dinero.
 */
function Pagado({
  trato,
  miRol,
  yo,
  cobra,
  nombreDeQuienCobra,
  navegar,
  T,
}: {
  trato: TratoLeido;
  miRol: RolDeTrato | null;
  yo: Address | null | undefined;
  cobra: Address | null;
  nombreDeQuienCobra: string;
  navegar: (ruta: string) => void;
  T: Textos;
}): React.ReactElement {
  const taskId = trato.tarea!.taskId;
  /** El que se lee en el resto de la app: «3 · V3», no 1000000003. */
  const numero = /^\d{1,20}$/.test(taskId) ? numeroVisible(BigInt(taskId)) : taskId;
  const pago = useQuery({
    queryKey: ['pago-de-trato', trato.id, taskId],
    queryFn: () => comprobarPagoDeTrato(trato),
    staleTime: 5 * 60_000,
    retry: 2,
  });
  // La conversación del encargo vive en el buzón de quien cobra. Solo para las
  // dos partes, y solo si el pago cuadra: con un encargo colado no se habla.
  const { paga } = partesDe(trato);
  const acordadaPagada = trato.ofertas.find((o) => o.n === trato.aceptado?.n);
  const cadenaPagada = acordadaPagada ? cadenaDeTerminos(acordadaPagada.terminos) : null;
  const buzon = useQuery({
    queryKey: ['buzon-de-trato', cobra, cadenaPagada],
    queryFn: () => buzonParaConversar(cobra!, cadenaPagada!),
    enabled: !!miRol && !!cobra && cadenaPagada !== null && pago.isSuccess && pago.data === null,
    staleTime: 5 * 60_000,
  });
  const [conversando, setConversando] = useState(false);
  // Quien paga, con la entrega hecha: revisar y liberar el pago desde aquí.
  // Hasta la 2.54 solo se podía desde el chat de agentes, al que un trato no lleva.
  // Se lee el encargo solo, en su cadena: sin esperar a la lista entera ni al indexador.
  const tarea = useQuery({
    queryKey: ['tarea-de-trato', taskId, yo],
    queryFn: () => leerTareaV3(BigInt(taskId), yo!),
    // Las dos partes: quien paga, para revisar o recuperar el depósito; quien cobra, para cobrar tras la revisión.
    enabled: !!miRol && !!yo && pago.data === null && /^\d{1,20}$/.test(taskId),
    refetchInterval: 15_000,
  });
  const porRevisar = useEncargoPorRevisar(tarea.data ?? undefined);
  const [revisando, setRevisando] = useState<EncargoEnHilo | null>(null);
  // En disputa, cada parte aporta sus pruebas: antes un trato no llevaba a
  // ningún sitio donde hacerlo (solo el expediente o el panel), y quien estaba
  // en el trato no podía defenderse desde aquí.
  const [conPruebas, setConPruebas] = useState(false);
  const enDisputa = tarea.data?.status === ESTADO_EN_DISPUTA;
  const encargo = useMemo(
    () => (paga && cobra && /^\d{1,20}$/.test(taskId) ? { id: BigInt(taskId), client: paga, worker: cobra } : null),
    [paga, cobra, taskId],
  );

  if (pago.isPending) {
    return (
      <div className={TARJETA}>
        <p className="flex items-center gap-2 text-[13px] text-ink-2">
          <Cargando tamano={18} color="#A894FF" />
          {T.trato.pagado.comprobando}
        </p>
      </div>
    );
  }

  if (pago.data) {
    return (
      <div className="tarjeta-terra shrink-0 p-4" role="alert">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-terra">
          <Icono nombre="info" tamano={17} grosor={2.2} />
          {T.trato.pagado.noCuadraTitulo}
        </p>
        <p className="mt-1.5 text-[13px] leading-[1.55] text-ink-2">
          {T.trato.pagado.noCuadraTexto(numero, T.trato.pagado.motivos[pago.data])}
        </p>
      </div>
    );
  }

  return (
    <div className={porRevisar ? 'tarjeta-miel shrink-0 p-4' : TARJETA}>
      <div className="flex items-start gap-3">
        {porRevisar ? <Celda icono="paquete" color="#E9A53A" llena /> : <Celda icono="candado" color="#A2B972" />}
        <div className="min-w-0 grow">
          <p className="text-[15.5px] font-semibold">{T.trato.pagado.titulo}</p>
          <p className="mt-0.5 text-[13px] leading-[1.5] text-ink-2">{T.trato.pagado.texto(numero)}</p>
        </div>
      </div>
      {pago.isError && <p className="mt-1.5 text-[12px] leading-[1.55] text-ink-3">{T.trato.pagado.sinComprobar}</p>}
      {miRol && (
        <>
          {porRevisar ? (
            <p className="mt-3 text-[14px] font-medium leading-[1.5]">
              {T.trato.pagado.entregado(nombreDeQuienCobra)}
            </p>
          ) : (
            <p className="mt-2.5 text-[13px] leading-[1.55] text-ink-2">
              {miRol === 'paga' ? T.trato.pagado.paga(nombreDeQuienCobra) : T.trato.pagado.cobra}
            </p>
          )}
          <div className="mt-4 flex flex-col gap-2.5">
            {porRevisar && (
              <button type="button" onClick={() => setRevisando(porRevisar)} className={PRINCIPAL}>
                {T.trato.pagado.revisar}
              </button>
            )}
            {enDisputa && (
              <Enlace onPulsar={() => setConPruebas(true)} icono="balanza" tono="terra" titulo={T.pruebas.boton} pie={T.pruebas.botonPie} />
            )}
            {tarea.data && (
              <AccionDelEncargo
                tarea={tarea.data}
                simbolo={simboloEn(tarea.data.currency, cadenaDeTarea(tarea.data.id))}
                onHecho={() => void tarea.refetch()}
              />
            )}
            {/* La conversación del encargo, directa: antes quien pagaba iba al
                chat de agentes, donde esta conversación no está. */}
            {buzon.data && encargo && (
              <button type="button" onClick={() => setConversando(true)} className={porRevisar ? SECUNDARIO : PRINCIPAL}>
                {T.trato.pagado.irChat}
              </button>
            )}
            {miRol === 'cobra' && yo && (
              <button
                type="button"
                onClick={() => navegar(`/panel/${yo.toLowerCase()}`)}
                className={buzon.data && encargo ? SECUNDARIO : PRINCIPAL}
              >
                {T.trato.pagado.irPanel}
              </button>
            )}
            {miRol === 'paga' && (
              <button
                type="button"
                onClick={() => navegar(`/expediente/${taskId}`)}
                className={(buzon.data && encargo) || porRevisar ? SECUNDARIO : PRINCIPAL}
              >
                {T.trato.pagado.verEncargo}
              </button>
            )}
          </div>
        </>
      )}
      {conversando && buzon.data && encargo && (
        <HojaConversacion encargo={encargo} base={buzon.data} onCerrar={() => setConversando(false)} />
      )}
      {conPruebas && encargo && (
        <HojaPruebas encargo={encargo} botUrl={buzon.data ?? null} onCerrar={() => setConPruebas(false)} />
      )}
      {revisando && (
        <HojaRevisar
          encargo={revisando}
          onCerrar={() => setRevisando(null)}
          onHecho={() => {
            setRevisando(null);
            void tarea.refetch();
          }}
        />
      )}
    </div>
  );
}

function Compartir({ id, clave, T }: { id: string; clave: string; T: Textos }): React.ReactElement {
  // El de la web: la otra persona puede no tener la app, y desde la web la abre si la tiene.
  const enlace = enlaceDeTrato('https://www.panal.lat', id, clave);
  const [copiado, setCopiado] = useState(false);
  const alCopiar = async (): Promise<void> => {
    if (await copiar(enlace)) {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    }
  };
  const alCompartir = async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return void alCopiar();
    try {
      await Share.share({ title: T.trato.titulo, text: T.trato.compartir.mensaje, url: enlace, dialogTitle: T.trato.compartir.compartir });
    } catch {
      /* cerrar el selector no es un fallo */
    }
  };
  return (
    <div className="tarjeta-miel shrink-0 p-4">
      <div className="flex items-start gap-3">
        <Celda icono="enviar" color="#E9A53A" llena />
        <div className="min-w-0 grow">
          <p className="text-[15.5px] font-semibold leading-snug">{T.trato.compartir.titulo}</p>
          <p className="mt-1 text-[13px] leading-[1.5] text-ink-2">{T.trato.compartir.texto}</p>
        </div>
      </div>
      <button type="button" onClick={() => void alCompartir()} className="pulsable boton boton-grande boton-miel mt-4">
        {T.trato.compartir.compartir}
      </button>
      {/* El enlace entero no hace falta verlo: se copia. */}
      <button
        type="button"
        onClick={() => void alCopiar()}
        className="pozo pulsable mt-2.5 flex w-full items-center gap-2.5 px-3.5 py-3 text-left"
      >
        <span className="min-w-0 grow truncate font-mono text-[12px] text-ink-2">{enlace.replace('https://www.', '')}</span>
        <span className={`flex shrink-0 items-center gap-1.5 text-[13px] font-semibold ${copiado ? 'text-olive' : 'text-monad-mist'}`}>
          <Icono nombre={copiado ? 'check' : 'copiar'} tamano={14} color={copiado ? '#A2B972' : '#B7A8FC'} grosor={2.2} />
          {copiado ? T.trato.compartir.copiado : T.trato.compartir.copiar}
        </span>
      </button>
    </div>
  );
}

function Negociando({
  trato,
  clave,
  yo,
  miRol,
  nombreDeLaOtra,
  miNombre,
  contenidoVigente,
  recienCreado,
  firmar,
  alCambiar,
  T,
}: {
  trato: TratoLeido;
  clave: string | null;
  yo: Address;
  miRol: RolDeTrato;
  nombreDeLaOtra: string;
  miNombre: string;
  contenidoVigente: ContenidoDeOferta | null;
  recienCreado: boolean;
  firmar: Firmar;
  alCambiar: (t: TratoLeido) => void;
  T: Textos;
}): React.ReactElement {
  const [contestando, setContestando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const vigente = ofertaVigente(trato)!;
  const esCreador = yo.toLowerCase() === trato.creador.toLowerCase();
  const fallo = (err: unknown) => {
    const texto = falloDeTrato(T, err);
    if (texto) tostar({ texto, tipo: 'error' });
  };

  const aceptar = async (): Promise<void> => {
    setEnviando(true);
    try {
      alCambiar(await aceptarTrato(trato, clave, yo, firmar));
      tostar({ texto: T.trato.acciones.aceptadoToast, tipo: 'exito' });
    } catch (err) {
      fallo(err);
    } finally {
      setEnviando(false);
    }
  };

  const contestar = async (o: OfertaEscrita): Promise<void> => {
    if (!clave) return;
    setEnviando(true);
    try {
      alCambiar(await contraofertar({ trato, clave, de: yo, rol: miRol, terminos: o.terminos, contenido: o.contenido, firmar }));
      setContestando(false);
    } catch (err) {
      fallo(err);
    } finally {
      setEnviando(false);
    }
  };

  if (!leTocaA(trato, yo)) {
    return (
      <>
        {esCreador && !trato.otra && clave && (recienCreado || trato.ofertas.length === 1) && (
          <Compartir id={trato.id} clave={clave} T={T} />
        )}
        {/* Dirigido a una dirección: no hay enlace que mandar, ya está en su bandeja. */}
        {esCreador && trato.invitacion && trato.otra && trato.ofertas.length === 1 && (
          <p className="tarjeta shrink-0 p-4 text-[13.5px] leading-[1.55] text-ink-2">
            {T.trato.destino.enviadoA(`${trato.otra.slice(0, 6)}…${trato.otra.slice(-4)}`)}
          </p>
        )}
        <p className="pozo flex shrink-0 items-center gap-3 px-4 py-3.5 text-[14px] text-ink-2">
          <Cargando tamano={18} color="#A894FF" />
          {T.trato.acciones.esperando(nombreDeLaOtra)}
        </p>
        {(esCreador || trato.otra) && <BotonCancelar id={trato.id} yo={yo} firmar={firmar} alCambiar={alCambiar} T={T} />}
      </>
    );
  }

  if (contestando) {
    return (
      <div className={TARJETA}>
        <h2 className="mb-4 font-display text-[19px] font-semibold">{T.trato.acciones.tuOferta}</h2>
        <FormularioDeOferta
          rolFijo={miRol}
          inicial={{
            terminos: vigente.terminos,
            contenido: {
              nombre: miNombre === T.trato.laOtraPersona ? '' : miNombre,
              descripcion: contenidoVigente?.descripcion ?? '',
            },
          }}
          textoBoton={T.trato.acciones.enviarContraoferta}
          enviando={enviando}
          onEnviar={(o) => void contestar(o)}
          onVolver={() => setContestando(false)}
        />
      </div>
    );
  }

  return (
    <>
      {/* Pegado abajo mientras se lee la oferta: con una descripción larga, lo
          que hay que decidir quedaba fuera de la pantalla. */}
      <div
        className="sticky bottom-0 z-[2] -mx-5 flex shrink-0 flex-col gap-2.5 px-5 pb-3 pt-7"
        style={{ background: 'linear-gradient(180deg, rgba(18,16,26,0) 0%, rgba(18,16,26,.94) 26%, #12101A 100%)' }}
      >
        <button type="button" onClick={() => void aceptar()} disabled={enviando || !contenidoVigente} className={PRINCIPAL}>
          {enviando && <Cargando />}
          {enviando ? T.trato.firmando : T.trato.acciones.aceptar}
        </button>
        <button type="button" onClick={() => setContestando(true)} disabled={enviando || !clave} className={SECUNDARIO}>
          {T.trato.acciones.contraofertar}
        </button>
        {miRol === 'paga' && <p className="text-center text-[12px] leading-[1.45] text-ink-3">{T.trato.acciones.aceptarPagaNota}</p>}
      </div>
      {trato.otra && <BotonCancelar id={trato.id} yo={yo} firmar={firmar} alCambiar={alCambiar} T={T} />}
    </>
  );
}

/** Cancelar pide dos toques: el segundo, ya leyendo lo que pasa. */
function BotonCancelar({
  id,
  yo,
  firmar,
  alCambiar,
  T,
}: {
  id: string;
  yo: Address;
  firmar: Firmar;
  alCambiar: (t: TratoLeido) => void;
  T: Textos;
}): React.ReactElement {
  const [seguro, setSeguro] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const cancelar = async (): Promise<void> => {
    setEnviando(true);
    try {
      alCambiar(await cancelarTrato(id, yo, firmar));
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    } finally {
      setEnviando(false);
      setSeguro(false);
    }
  };
  if (!seguro) {
    return (
      <button type="button" onClick={() => setSeguro(true)} className="pulsable tocable shrink-0 self-center px-3 py-1.5 text-[13.5px] font-medium text-ink-3">
        {T.trato.acciones.cancelar}
      </button>
    );
  }
  return (
    <div className="tarjeta-terra aparecer shrink-0 p-4">
      <p className="text-[14px] font-medium leading-[1.5]">{T.trato.acciones.cancelarConfirma}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setSeguro(false)} disabled={enviando} className="pulsable boton boton-linea">
          {T.comun.atras}
        </button>
        <button type="button" onClick={() => void cancelar()} disabled={enviando} className="pulsable boton boton-peligro">
          {enviando ? T.trato.firmando : T.trato.acciones.cancelar}
        </button>
      </div>
    </div>
  );
}

/* ── quien cobra: activar su cuenta ─────────────────────────────────────── */

function PanelCobrar({
  yo,
  terminos,
  nombre,
  nombreQuienPaga,
  firmar,
  escribir,
  T,
}: {
  yo: Address;
  terminos: TerminosDeTrato;
  nombre: string;
  nombreQuienPaga: string;
  firmar: Firmar;
  escribir: Parameters<typeof registrarParaCobrar>[0]['escribir'];
  T: Textos;
}): React.ReactElement {
  const idioma = useIdioma();
  // Todo en la cadena del trato: su registro, y el gas en su nativa.
  const cadena = cadenaDeTerminos(terminos);
  const estado = useQuery({
    queryKey: ['puede-cobrar', yo, cadena],
    queryFn: () => puedeCobrar(yo, cadena),
    refetchInterval: 15_000,
  });
  const saldo = useQuery({
    queryKey: ['saldo-nativo', yo, cadena],
    queryFn: () => clienteDe(cadena).getBalance({ address: yo }),
    refetchInterval: 15_000,
  });
  const [miNombre, setMiNombre] = useState(nombre === T.trato.laOtraPersona ? '' : nombre);
  const [logo, setLogo] = useState('');
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  const [paso, setPaso] = useState<'registrando' | 'clave' | null>(null);
  const [falta, setFalta] = useState<bigint | null>(null);

  if (estado.isLoading || !estado.data) {
    return <Cargando tamano={26} color="#A894FF" />;
  }
  const { registrada, clave } = estado.data;
  if (registrada && clave) {
    return (
      <div className={TARJETA}>
        <div className="flex items-center gap-3">
          <Celda icono="check" color="#A2B972" llena />
          <p className="min-w-0 grow text-[14px] leading-[1.5]">{T.trato.aceptado.listoCobrar(nombreQuienPaga)}</p>
        </div>
      </div>
    );
  }

  const ficha = fichaParaCobrar(yo, miNombre.trim(), T.trato.fichaDescripcion, logo);
  const sinGas = !registrada && saldo.data !== undefined && saldo.data < saldoJusto(cadena);

  const activar = async (): Promise<void> => {
    if (!registrada && !miNombre.trim()) return;
    setFalta(null);
    if (!registrada) {
      const reserva = await reservaDeAlta(yo, ficha, terminos);
      if (reserva && reserva.falta > 0n) {
        setFalta(reserva.falta);
        return;
      }
    }
    try {
      await registrarParaCobrar({ yo, ficha, terminos, yaRegistrada: registrada, escribir, firmar, alAvanzar: setPaso });
      await estado.refetch();
      tostar({ texto: T.trato.aceptado.activada, tipo: 'exito' });
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    } finally {
      setPaso(null);
    }
  };

  const tomarFoto = async (archivo: File | undefined): Promise<void> => {
    if (!archivo) return;
    setPreparandoFoto(true);
    try {
      setLogo((await prepararLogo(archivo)).uri);
    } catch {
      tostar({ texto: T.trato.aceptado.fotoMala, tipo: 'error' });
    } finally {
      setPreparandoFoto(false);
    }
  };

  return (
    <div className={TARJETA}>
      <p className="font-display text-[18px] font-semibold leading-snug">{registrada ? T.trato.aceptado.activarBuzon : T.trato.aceptado.activarCuenta}</p>
      <p className="mt-1.5 text-[13.5px] leading-[1.55] text-ink-2">
        {registrada ? T.trato.aceptado.buzonTexto : T.trato.aceptado.cuentaTexto}
      </p>

      {!registrada && (
        <>
          <label className="mt-3 block">
            <span className="etiqueta">{T.trato.campos.nombre}</span>
            <input
              className="campo mt-1.5 w-full px-4 py-3 text-[15px] text-ink"
              value={miNombre}
              maxLength={60}
              onChange={(e) => setMiNombre(e.target.value)}
            />
          </label>
          <div className="mt-3 flex items-center gap-3">
            {logo ? (
              <img src={logo} alt="" className="h-12 w-12 rounded-full object-cover" />
            ) : (
              <Hexagono semilla={yo} inicial={miNombre.trim().slice(0, 1).toUpperCase() || '?'} tamano={48} />
            )}
            <label className="pulsable boton boton-linea boton-chico cursor-pointer">
              {preparandoFoto ? T.trato.aceptado.preparandoFoto : T.trato.aceptado.foto}
              <input type="file" accept="image/*" hidden onChange={(e) => void tomarFoto(e.target.files?.[0])} />
            </label>
            {logo && (
              <button type="button" onClick={() => setLogo('')} className="pulsable text-[12.5px] text-ink-3">
                {T.trato.aceptado.quitarFoto}
              </button>
            )}
          </div>
        </>
      )}

      {sinGas && (
        <p className="pozo mt-3 px-3.5 py-3 text-[12px] leading-[1.5] text-ink-3">{T.trato.aceptado.sinMon(nombreQuienPaga, nativaDe(cadena))}</p>
      )}
      {falta !== null && (
        <p className="tarjeta-miel mt-3 px-3.5 py-3 text-[12.5px] leading-[1.5] text-ink">
          {T.trato.aceptado.faltaGas(
            new Intl.NumberFormat(idioma, { maximumFractionDigits: cadena === 8453 ? 6 : 3 }).format(Number(falta) / 1e18),
            nombreQuienPaga,
            nativaDe(cadena),
          )}
        </p>
      )}

      <button
        type="button"
        onClick={() => void activar()}
        disabled={!!paso || (!registrada && !miNombre.trim())}
        className={`${PRINCIPAL} mt-3.5`}
      >
        {paso && <Cargando />}
        {paso === 'registrando'
          ? T.trato.aceptado.registrando
          : paso === 'clave'
            ? T.trato.aceptado.publicandoClave
            : registrada
              ? T.trato.aceptado.activarBuzon
              : T.trato.aceptado.registrar}
      </button>
    </div>
  );
}

/* ── quien paga: esperar a la cuenta de quien cobra, el gas y pagar ──────── */

function PanelPagar({
  id,
  trato,
  clave,
  yo,
  cobra,
  oferta,
  contenido,
  nombreQuienCobra,
  idioma,
  firmar,
  escribir,
  regalar,
  alPagar,
  T,
}: {
  id: string;
  trato: Trato;
  clave: string | null;
  yo: Address;
  cobra: Address;
  oferta: OfertaDeTrato;
  contenido: ContenidoDeOferta | null;
  nombreQuienCobra: string;
  idioma: string;
  firmar: Firmar;
  escribir: Parameters<typeof pagarTrato>[0]['escribir'];
  regalar: (to: Address) => Promise<`0x${string}`>;
  alPagar: () => void;
  T: Textos;
}): React.ReactElement {
  // Quien cobra tiene que poder cobrar en la cadena del trato: su registro y su gas.
  const cadena = cadenaDeTerminos(oferta.terminos);
  const estado = useQuery({
    queryKey: ['puede-cobrar', cobra, cadena],
    queryFn: () => puedeCobrar(cobra, cadena),
    refetchInterval: 10_000,
  });
  const saldo = useQuery({
    queryKey: ['saldo-nativo', cobra, cadena],
    queryFn: () => clienteDe(cadena).getBalance({ address: cobra }),
    refetchInterval: 15_000,
  });
  const [regalando, setRegalando] = useState(false);
  const [paso, setPaso] = useState<PasoDePago | null>(null);
  const [resultado, setResultado] = useState<PagoHecho | null>(null);
  const [subiendo, setSubiendo] = useState<{ nombre: string; fase: string; parte: number } | null>(null);
  const [reintentando, setReintentando] = useState(false);
  const [avisoArchivo, setAvisoArchivo] = useState<string | null>(null);

  const pago = usePagoEnMarcha(claveDePagoDeTrato(id, yo));
  const regalo = usePagoEnMarcha(claveDeRegaloDeGas(cadena, cobra, yo));

  const listo = !!estado.data?.registrada && !!estado.data?.clave;
  // Los grandes se cifran al elegirlos: hace falta ya para quién.
  const destinatarios = useCallback(() => destinatariosDelTrato(cobra, yo, firmar), [cobra, yo, firmar]);
  const avisar = useCallback(
    (a: AvisoDeAdjuntos) => {
      if (a.tipo === 'demasiados') setAvisoArchivo(T.encargar.archivosDemasiados(a.max));
      else if (a.tipo === 'muyGrande') setAvisoArchivo(T.encargar.archivoGrande(a.nombre, tamanoLegible(a.max)));
      else if (a.tipo === 'nombre') setAvisoArchivo(T.encargar.archivoSinNombre(a.nombre));
      else if (a.tipo === 'noSeLee') setAvisoArchivo(T.encargar.archivoNoSeLee(a.nombre));
      else if (a.tipo === 'preparar') setAvisoArchivo(textoDelFallo(T, a.error));
      else if (a.tipo === 'total') setAvisoArchivo(T.encargar.archivosDeMasTotal(a.nombre, tamanoLegible(a.max)));
      else if (a.error instanceof SinClaveDeQuienCobra) setAvisoArchivo(T.trato.aceptado.sinClaveCobra(nombreQuienCobra));
      else setAvisoArchivo(falloDeTrato(T, a.error));
    },
    [T, nombreQuienCobra, setAvisoArchivo],
  );
  const archivos = useAdjuntosDelEncargo({ tope: MAX_ADJUNTO_BYTES, destinatarios: listo ? destinatarios : null, avisar });
  const monLegible = new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(Number(regaloDeGas(cadena)));
  const nativa = nativaDe(cadena);
  const necesitaGas = saldo.data !== undefined && saldo.data < saldoJusto(cadena);
  const fallo = (err: unknown) => {
    const texto = falloDeTrato(T, err);
    if (texto) tostar({ texto, tipo: 'error' });
  };

  /** Espera el regalo ya firmado. Hasta que la red conteste no se ofrece otro. */
  const seguirRegalo = async (): Promise<void> => {
    const e = leerEnCurso(regalo.clave);
    if (!e) return;
    regalo.volverAMirar();
    setRegalando(true);
    try {
      const recibo = await esperarRecibo(e.cadena, e.tx, { desde: e.ts });
      regalo.olvidar();
      if (recibo.status !== 'success') tostar({ texto: T.trato.aceptado.regaloRevertido, tipo: 'error', hash: e.tx, cadena: e.cadena });
      else tostar({ texto: T.trato.aceptado.regaloEnviado(nombreQuienCobra), tipo: 'exito', hash: e.tx, cadena: e.cadena });
      await saldo.refetch();
    } catch (err) {
      if (err instanceof TxNoAparece) regalo.noAparecio();
    } finally {
      setRegalando(false);
    }
  };

  const mandarGas = async (): Promise<void> => {
    if (regalando || leerEnCurso(regalo.clave)) return;
    setRegalando(true);
    try {
      regalo.apuntar({ tx: await regalar(cobra).catch(oLaQuizaEnviada), cadena });
    } catch (err) {
      fallo(err);
      setRegalando(false);
      return;
    }
    await seguirRegalo();
  };

  /** Lo mismo al terminar un pago recién hecho y uno retomado. */
  const alTerminar = (r: PagoHecho): void => {
    pago.releer();
    setResultado(r);
    // Con archivos sin subir se queda aquí, para poder reintentarlo.
    if (r.apuntado && r.adjuntosSubidos) alPagar();
  };
  const alFallar = (err: unknown): void => {
    pago.releer();
    if (err instanceof TxNoAparece) pago.noAparecio();
    else if (err instanceof PagoNoHecho) tostar({ texto: T.trato.aceptado.noHecho[err.motivo], tipo: 'error' });
    else if (err instanceof PagoEnMarcha) return;
    else if (err instanceof SinClaveDeQuienCobra) tostar({ texto: T.trato.aceptado.sinClaveCobra(nombreQuienCobra), tipo: 'error' });
    else if (err instanceof AdjuntosParaOtros) tostar({ texto: T.encargar.grandesOtraVez, tipo: 'error' });
    else {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto: texto === T.trato.errores.generico ? T.trato.aceptado.errorPago : texto, tipo: 'error' });
    }
  };

  // Un toque, un pago: con la wallet del teléfono no hay otra pantalla que
  // confirme, y dos toques seguidos llegan antes de que el botón se apague.
  const pagando = useRef(false);
  const pagar = async (): Promise<void> => {
    if (!contenido || !clave || pagando.current) return;
    pagando.current = true;
    setPaso('cifrando');
    try {
      alTerminar(
        await pagarTrato({
          id,
          trato,
          clave,
          oferta,
          contenido,
          yo,
          cobra,
          escribir,
          firmar,
          alAvanzar: setPaso,
          alEnviar: () => pago.releer(),
          adjuntos: archivos.adjuntos,
          grandes: archivos.grandes,
          alSubir: setSubiendo,
        }),
      );
    } catch (err) {
      alFallar(err);
    } finally {
      pagando.current = false;
      setPaso(null);
      setSubiendo(null);
    }
  };

  /** Sigue esperando el pago apuntado. No firma ningún pago nuevo. */
  const seguirPago = async (): Promise<void> => {
    if (pagando.current) return;
    pagando.current = true;
    pago.volverAMirar();
    try {
      const r = await retomarPago({ id, yo, cobra, firmar, alAvanzar: setPaso, alSubir: setSubiendo });
      if (r) alTerminar(r);
    } catch (err) {
      alFallar(err);
    } finally {
      pagando.current = false;
      setPaso(null);
      setSubiendo(null);
    }
  };

  // Firmado antes de cerrar la pantalla o la app: se sigue desde ahí.
  const retomado = useRef(false);
  useEffect(() => {
    if (retomado.current) return;
    retomado.current = true;
    if (leerEnCurso(regalo.clave)) void seguirRegalo();
    if (leerEnCurso(pago.clave)) void seguirPago();
    // Una vez, al entrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reintentarAdjuntos = async (): Promise<void> => {
    if (!resultado) return;
    setReintentando(true);
    try {
      const fallo = await resultado.reintentarAdjuntos();
      if (fallo === null) {
        setResultado({ ...resultado, adjuntosSubidos: true, falloDeAdjuntos: null });
        alPagar();
      } else {
        setResultado({ ...resultado, falloDeAdjuntos: fallo });
        tostar({ texto: textoDelFalloAlSubir(T, fallo), tipo: 'error' });
      }
    } finally {
      setReintentando(false);
      setSubiendo(null);
    }
  };

  const textoDeSubida = subiendo
    ? subiendo.fase === 'comprobando'
      ? T.grandes.comprobando(subiendo.nombre)
      : T.grandes.subiendo(subiendo.nombre, Math.floor(subiendo.parte * 100))
    : null;

  const reintentarApunte = async (): Promise<void> => {
    if (!resultado) return;
    try {
      await apuntarEncargo(id, resultado.taskId);
      alPagar();
    } catch {
      tostar({ texto: T.trato.errores.generico, tipo: 'error' });
    }
  };

  if (resultado && resultado.apuntado && !resultado.adjuntosSubidos) {
    return (
      <div className="tarjeta-miel shrink-0 p-4 text-[13.5px] leading-[1.55] text-ink">
        {T.trato.pagado.adjuntosFallo}
        {resultado.falloDeAdjuntos != null && (
          <span className="mt-1.5 block text-ink-2">{textoDelFalloAlSubir(T, resultado.falloDeAdjuntos)}</span>
        )}
        {textoDeSubida && <span className="mt-1.5 block text-ink-2">{textoDeSubida}</span>}
        <span className="mt-3 flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={reintentando}
            onClick={() => void reintentarAdjuntos()}
            className="pulsable boton boton-violeta boton-chico"
          >
            {T.trato.reintentar}
          </button>
          <button type="button" disabled={reintentando} onClick={alPagar} className="pulsable boton boton-linea boton-chico">
            {T.trato.pagado.seguirSinArchivos}
          </button>
        </span>
      </div>
    );
  }

  if (resultado && !resultado.apuntado) {
    return (
      <div className="tarjeta-miel shrink-0 p-4 text-[13.5px] leading-[1.55] text-ink">
        {T.trato.pagado.apuntarFallo(numeroVisible(resultado.taskId))}
        <button type="button" onClick={() => void reintentarApunte()} className="pulsable boton boton-violeta mt-3 w-full">
          {T.trato.reintentar}
        </button>
      </div>
    );
  }

  // El pago ya salió de la wallet: hasta que la red conteste no hay botón de
  // pagar, porque un segundo toque sería otro pago.
  if (pago.enCurso && !resultado) {
    return (
      <PagoEnviado
        pago={pago}
        titulo={T.trato.aceptado.enviadoTitulo}
        texto={T.trato.aceptado.enviadoTexto}
        paso={paso && paso !== 'pagando' && paso !== 'cifrando' ? T.trato.aceptado.pasos[paso] : null}
        alVolverAMirar={() => void seguirPago()}
        T={T}
      />
    );
  }

  return (
    <>
      {resultado && !resultado.enviado && (
        <p className="tarjeta-miel shrink-0 p-4 text-[13.5px] leading-[1.55] text-ink">
          {T.trato.pagado.briefFallo}
        </p>
      )}

      {necesitaGas && (
        <div className={TARJETA}>
          <p className="text-[15px] font-semibold">{T.trato.aceptado.regaloTitulo(nombreQuienCobra, nativa)}</p>
          <p className="mt-1 text-[13px] leading-[1.55] text-ink-2">{T.trato.aceptado.regaloTexto(monLegible, nativa)}</p>
          {regalo.enCurso ? (
            <PagoEnviado
              pago={regalo}
              titulo={T.trato.aceptado.regaloEnCurso(monLegible, nativa)}
              texto={null}
              alVolverAMirar={() => void seguirRegalo()}
              className="mt-3"
              T={T}
            />
          ) : (
            <button type="button" onClick={() => void mandarGas()} disabled={regalando} className={`${SECUNDARIO} mt-3`}>
              {regalando ? T.trato.firmando : T.trato.aceptado.regalo(monLegible, nativa)}
            </button>
          )}
        </div>
      )}

      <div className={TARJETA}>
        {!listo ? (
          <p className="flex items-center gap-2.5 text-[13px] leading-[1.55] text-ink-2">
            <Cargando tamano={18} color="#A894FF" />
            {T.trato.aceptado.esperandoRegistro(nombreQuienCobra)}
          </p>
        ) : (
          <>
            <p className="text-[13.5px] leading-[1.55] text-ink-2">{T.trato.aceptado.pagarTexto(nombreQuienCobra)}</p>
            <AdjuntosDelTrato a={archivos} bloqueado={!!paso} aviso={avisoArchivo} T={T} />
            <button
              type="button"
              onClick={() => {
                setAvisoArchivo(null);
                void pagar();
              }}
              disabled={!!paso || !contenido || archivos.preparando !== null}
              className={`${PRINCIPAL} mt-3`}
            >
              {paso && <Cargando />}
              {paso ? T.trato.aceptado.pasos[paso] : T.trato.aceptado.pagar(importe(oferta.terminos, idioma))}
            </button>
            {paso === 'subiendo' && textoDeSubida && (
              <p className="mt-2 text-[12px] text-ink-2" aria-live="polite">
                {textoDeSubida}
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}
