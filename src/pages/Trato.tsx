/**
 * `/trato/:id#k=<clave>` — un trato entre dos personas.
 *
 * Lo que se ve depende de quién mira y de cómo va el trato:
 *
 *   negociando  a quien le toca, aceptar o contestar con otra oferta; a quien
 *               no, esperar (y el enlace para mandarlo, si aún no lo abrió nadie)
 *   aceptado    quien cobra activa su cuenta (ficha privada + clave de
 *               cifrado); quien paga, cuando la cuenta está lista, paga. Si
 *               quien cobra no tiene MON para el gas, quien paga se lo manda
 *   pagado      el encargo del escrow: a partir de aquí, el panel y el chat
 *               de siempre
 *
 * El buzón guarda las ofertas sin poder leerlas: la descripción se descifra
 * aquí con la clave del enlace (ver `lib/tratos.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSendTransaction, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi';
import { formatUnits, parseEther, type Address } from 'viem';
import { toast } from 'sonner';
import {
  CADUCIDAD_TRATO_DIAS,
  descifrarOferta,
  DECIMALES_DE_TRATO,
  cadenaDeTerminos,
  esClaveDeTrato,
  esIdDeTrato,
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
import { Check, Clock, Copy, Fuel, Inbox, KeyRound, Loader2, Lock, MessageSquare, Share2, ShieldAlert, Smartphone, TriangleAlert, User, Wallet } from 'lucide-react';
import AvisoDeCuenta from '@/components/AvisoDeCuenta';
import AvisoDeTexto from '@/components/AvisoDeTexto';
import ConversacionDelEncargo from '@/components/dashboard/ConversacionDelEncargo';
import EmptyState from '@/components/EmptyState';
import FormularioDeOferta, { type OfertaEscrita } from '@/components/tratos/FormularioDeOferta';
import { useWallet } from '@/hooks/useWallet';
import { useWalletDeContrato } from '@/hooks/useWalletDeContrato';
import AvisoWalletDeContrato from '@/components/AvisoWalletDeContrato';
import { ensureChain } from '@/lib/ensureChain';
import { enlaceTratoEnApp, esAndroid } from '@/lib/deepLinks';
import { activeChain, clienteDe, nativaDe } from '@/contracts/config';
import { prepararLogo } from '@/lib/logoImagen';
import { ESTADOS } from '@/lib/estados';
import { cn } from '@/lib/utils';
import {
  abrirInvitacion,
  aceptarTrato,
  apuntarEncargo,
  cancelarTrato,
  claveGuardada,
  contraofertar,
  diasLegibles,
  guardarClave,
  importeLegible,
  leerTrato,
  motivoConClave,
  TratoManipulado,
  type TratoLeido,
} from '@/lib/tratos';
import { esRechazoDeFirma, mensajeDeFallo } from '@/lib/fallosDeTrato';
import {
  AdjuntosParaOtros,
  FueraDeLosTopes,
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
import PagoEnviado from '@/components/tratos/PagoEnviado';
import AdjuntosDelPago from '@/components/tratos/AdjuntosDelPago';
import EtiquetaDeEstado from '@/components/tratos/EtiquetaDeEstado';
import Cifra from '@/components/piezas/Cifra';
import Celda from '@/components/piezas/Celda';
import CabeceraDelTrato from '@/components/tratos/CaminoDelTrato';
import Pieza from '@/components/piezas/Pieza';
import { HEX } from '@/components/piezas/hex';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { useCaminoDelTrato } from '@/hooks/useCaminoDelTrato';
import { useAdjuntosDelEncargo, type AvisoDeAdjuntos } from '@/hooks/useAdjuntosDelEncargo';
import { MAX_ADJUNTO_BYTES, tamanoLegible } from '@/lib/adjuntos';
import { claveDelFallo, claveDelFalloAlSubirAdjunto } from '@/lib/archivosGrandes';
import { numeroVisible, quePuede } from '@/lib/escrow';
import { hayEntrega } from '@/lib/expedientes';
import { rutaDelEncargo } from '@/lib/rutasDelPanel';
import { leerTareaV3 } from '@/hooks/useMyTasks';
import { useAhora } from '@/hooks/useAhora';
import AccionesDelEncargo from '@/components/chat/AccionesDelEncargo';
import {
  buzonParaConversar,
  fichaParaCobrar,
  puedeCobrar,
  registrarParaCobrar,
  regaloDeGas,
  reservaDeAlta,
  saldoJusto,
} from '@/lib/registrarParaCobrar';
import { tintaDeMoneda } from '@/components/piezas/tintas';
import Frase from '@/components/piezas/Frase';

const tarjeta = 'tarjeta p-5 sm:p-6';
const botonSecundario =
  'btn btn-linea';
const botonPrimario =
  'btn btn-miel';

export default function Trato() {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  const { hash, state } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { connected, connect, address, chainId } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const deContrato = useWalletDeContrato(address, chainId ?? activeChain.id);

  // La clave: la del enlace, la que este navegador guardó la última vez o, en
  // un trato dirigido, la que se acaba de sacar de su invitación.
  const deEnlace = new URLSearchParams(hash.replace(/^#/, '')).get('k');
  const [deInvitacion, setDeInvitacion] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const claveDada = deEnlace && esClaveDeTrato(deEnlace) ? deEnlace : (deInvitacion ?? claveGuardada(id));
  useEffect(() => {
    if (deEnlace && esClaveDeTrato(deEnlace) && esIdDeTrato(id)) guardarClave(id, deEnlace);
  }, [deEnlace, id]);

  useEffect(() => {
    document.title = t('trato.metaTitle');
  }, [t]);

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
  // Por dónde va: con el pago comprobado y el encargo leído en su cadena (misma
  // caché que «Pagado»).
  const camino = useCaminoDelTrato(trato, address as Address | undefined);

  if (manipulado) {
    return (
      <Centro>
        <div role="alert" className="flex flex-col items-center gap-5 py-20 text-center">
          <Celda Icono={ShieldAlert} color={ESTADOS.disputa.color} tamano={72} />
          <div className="flex flex-col gap-2">
            <p className="display-m">{t('trato.manipulado.titulo')}</p>
            <p className="max-w-md text-[0.875rem] text-ink-3">{t('trato.manipulado.texto')}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/tratos')}
            className="btn btn-linea"
          >
            {t('trato.otroTrato')}
          </button>
        </div>
      </Centro>
    );
  }

  if (!esIdDeTrato(id) || (consulta.isSuccess && !trato)) {
    return (
      <Centro>
        <EmptyState
          pagina
          title={t('trato.noExiste')}
          description={t('trato.noExisteTexto', { dias: CADUCIDAD_TRATO_DIAS })}
          actionLabel={t('trato.otroTrato')}
          onAction={() => navigate('/tratos')}
        />
      </Centro>
    );
  }
  if (consulta.isLoading) {
    return (
      <Centro cargando>
        <Loader2 size={28} className="animate-spin text-honey" aria-hidden />
        <p className="text-[0.875rem] text-ink-2">{t('trato.cargando')}</p>
      </Centro>
    );
  }
  if (!trato) {
    return (
      <Centro>
        <EmptyState
          pagina
          title={t('trato.errorCarga')}
          description=""
          actionLabel={t('trato.reintentar')}
          onAction={() => void consulta.refetch()}
        />
      </Centro>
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
    return t('trato.laOtraPersona');
  };
  const nombreDeLaOtra = miRol ? nombreDe(rolContrario(miRol)) : t('trato.laOtraPersona');
  const acordada = trato.aceptado ? trato.ofertas.find((o) => o.n === trato.aceptado!.n)! : null;
  const contenidoAcordado = acordada ? (contenidos[acordada.n - 1] ?? null) : null;

  return (
    // `overflow-wrap: anywhere` se hereda: un enlace o una palabra larga sin
    // espacios se parte en vez de salirse de la pantalla en un móvil.
    <div className="break-words pb-16 [overflow-wrap:anywhere] md:pb-24">
      {deContrato && (
        <div className="container-hive max-w-5xl pt-6">
          <AvisoWalletDeContrato />
        </div>
      )}
      {camino ? (
        <CabeceraDelTrato camino={camino} titulo={t('trato.titulo')} />
      ) : (
        <div className="container-hive flex max-w-5xl flex-wrap items-center justify-between gap-3 pt-8 md:pt-10">
          <h1 className="titulo-pagina">
            <Frase partes={['', t('trato.titulo')]} />
          </h1>
          <EtiquetaDeEstado estado={trato.estado} grande />
        </div>
      )}
      <div className="container-hive mt-4 grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 md:mt-6 lg:grid-cols-[minmax(0,1fr)_23.5rem] lg:gap-6">
        {/* En el teléfono esta columna se deshace: lo que toca hacer va justo
            después de la oferta, y las ofertas anteriores, al final. */}
        <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-4">

          {!clave && trato.invitacion && yo && miRol ? (
            // Dirigido a esta cuenta: la clave está en su invitación, cifrada para ella.
            <Aviso icono={<KeyRound size={16} aria-hidden />} tono="neutro">
              <strong className="block">{t('trato.invitacion.titulo')}</strong>
              {t('trato.invitacion.texto')}
              <button
                type="button"
                disabled={abriendo}
                onClick={() => {
                  setAbriendo(true);
                  abrirInvitacion(trato, yo, (message) => signMessageAsync({ message }))
                    .then((k) => (k ? setDeInvitacion(k) : toast.error(t('trato.bandeja.noAbre'))))
                    .catch((err: unknown) => toast.error(mensajeDeFallo(t, err)))
                    .finally(() => setAbriendo(false));
                }}
                className="btn btn-s btn-miel mt-3"
              >
                {abriendo && <Loader2 size={14} className="animate-spin" aria-hidden />}
                {t('trato.invitacion.abrir')}
              </button>
            </Aviso>
          ) : !clave ? (
            <Aviso icono={<Lock size={16} aria-hidden />}>
              <strong className="block">{t('trato.sinClave')}</strong>
              {t('trato.sinClaveTexto')}
            </Aviso>
          ) : null}

          {/* En Android, a la app: firma con la wallet del teléfono sin salir de
              ella. Lo que ya está cerrado no tiene nada que hacer allí. */}
          {clave && esAndroid() && trato.estado !== 'cancelado' && trato.estado !== 'caducado' && (
            <div className="flex flex-col items-start gap-1.5">
              <a href={enlaceTratoEnApp(id, clave)} className={botonSecundario}>
                <Smartphone size={15} aria-hidden />
                {t('trato.abrirEnApp')}
              </a>
              <p className="px-1 text-[0.75rem] leading-relaxed text-ink-3">{t('trato.abrirEnAppNota')}</p>
            </div>
          )}

          <TarjetaDeOferta
            oferta={vigente}
            contenido={contenidoVigente}
            hayClave={!!clave}
            titulo={trato.aceptado ? t('trato.acordado') : t('trato.sobreLaMesa')}
            nombrePaga={nombreDe('paga')}
            nombreCobra={nombreDe('cobra')}
            yoPago={!!yo && !!paga && paga.toLowerCase() === yo.toLowerCase()}
            yoCobro={!!yo && !!cobra && cobra.toLowerCase() === yo.toLowerCase()}
            esMia={!!yo && vigente.de.toLowerCase() === yo.toLowerCase()}
            apagada={trato.estado === 'cancelado' || trato.estado === 'caducado'}
            idioma={i18n.language}
          />

          {trato.ofertas.length > 1 && (
            <details className="tarjeta order-1 px-5 py-3.5 lg:order-none">
              <summary className="-my-3.5 cursor-pointer py-3.5 text-[0.8125rem] font-medium text-ink-2">
                {t('trato.historial', { n: trato.ofertas.length - 1 })}
              </summary>
              <ul className="mt-3 flex flex-col gap-3">
                {trato.ofertas.slice(0, -1).map((o, i) => (
                  <li key={o.n} className="border-t border-line pt-3 text-[0.8125rem] text-ink-2">
                    <span className="font-semibold text-ink">
                      {t('trato.oferta', { n: o.n })} · {contenidos[i]?.nombre ?? '—'}
                    </span>{' '}
                    · {importeLegible(o.terminos, i18n.language)} · {diasLegibles(o.terminos.plazoDias, i18n.language)}
                    {contenidos[i] && (
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink-3">{contenidos[i]!.descripcion}</p>
                    )}
                    {/* Lo de la otra parte, revisado; lo mío, no. */}
                    {contenidos[i] && !(yo && o.de.toLowerCase() === yo.toLowerCase()) && (
                      <AvisoDeTexto texto={contenidos[i]!.descripcion} nombre={contenidos[i]!.nombre} className="mt-2" />
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}

        </div>

        {/* Lo que toca hacer, al lado de la oferta y siempre a la vista. */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
          {trato.estado === 'negociando' && (
            <Negociando
              trato={trato}
              clave={clave}
              yo={yo}
              miRol={miRol}
              conectado={connected}
              conectar={connect}
              nombreDeLaOtra={nombreDeLaOtra}
              miNombre={miRol ? nombreDe(miRol) : ''}
              contenidoVigente={contenidoVigente}
              recienCreado={!!(state as { recienCreado?: boolean } | null)?.recienCreado}
              firmar={(message) => signMessageAsync({ message })}
              alCambiar={fijar}
            />
          )}

          {trato.estado === 'aceptado' && acordada && paga && cobra && (
            <>
              {!yo || !miRol ? (
                <Conectar conectado={connected} conectar={connect} />
              ) : miRol === 'cobra' ? (
                <PanelCobrar
                  yo={yo}
                  terminos={acordada.terminos}
                  nombre={nombreDe('cobra')}
                  nombreQuienPaga={nombreDe('paga')}
                  firmar={(message) => signMessageAsync({ message })}
                  escribir={async (ll) => {
                    const enLaSuya = cadenaDeTerminos(acordada.terminos);
                    if (!(await ensureChain({ connected, chainId, switchChainAsync }, enLaSuya))) throw new Error('red');
                    return writeContractAsync(ll as never);
                  }}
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
                  idioma={i18n.language}
                  firmar={(message) => signMessageAsync({ message })}
                  antesDeEscribir={() => ensureChain({ connected, chainId, switchChainAsync }, cadenaDeTerminos(acordada.terminos))}
                  escribir={(ll) => writeContractAsync(ll as never)}
                  regalar={(to) => {
                    const enLaSuya = cadenaDeTerminos(acordada.terminos);
                    return sendTransactionAsync({ to, value: parseEther(regaloDeGas(enLaSuya)), chainId: enLaSuya });
                  }}
                  alPagar={() => void consulta.refetch()}
                />
              )}
              {miRol && (
                <BotonCancelar id={id} yo={yo!} firmar={(message) => signMessageAsync({ message })} alCambiar={fijar} />
              )}
            </>
          )}

          {trato.estado === 'pagado' && trato.tarea && (
            <Pagado trato={trato} miRol={miRol} cobra={cobra} nombreDeQuienCobra={nombreDe('cobra')} />
          )}

          {(trato.estado === 'cancelado' || trato.estado === 'caducado') && (
            <div className={tarjeta}>
              <p className="text-[0.9375rem] leading-relaxed text-ink-2">
                {trato.estado === 'cancelado'
                  ? t('trato.cancelado')
                  : t('trato.caducado', { dias: CADUCIDAD_TRATO_DIAS })}
              </p>
              <Link to="/tratos" className={cn(botonSecundario, 'mt-4')}>
                {t('trato.otroTrato')}
              </Link>
            </div>
          )}
          <p className="px-1 pt-1 text-[0.8125rem] leading-relaxed text-ink-3">{t('trato.privacidad')}</p>
        </div>
      </div>
    </div>
  );
}

/* ── piezas ────────────────────────────────────────────────────────────── */

function Centro({ children, cargando = false }: { children: React.ReactNode; cargando?: boolean }) {
  return (
    <div
      className={cn(
        'container-hive flex flex-col items-center gap-3',
        // Mientras llega, alto de pantalla: si no, el pie sube y vuelve a bajar.
        cargando ? 'min-h-[100dvh] pt-32' : 'min-h-[60vh] justify-center py-24',
      )}
    >
      {children}
    </div>
  );
}

function Aviso({
  icono,
  children,
  tono = 'ambar',
  className,
}: {
  icono: React.ReactNode;
  children: React.ReactNode;
  tono?: 'ambar' | 'neutro';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 px-4 py-3.5 text-[0.875rem] leading-relaxed',
        tono === 'ambar' ? 'tarjeta-terra text-ink-2' : 'pozo text-ink-2',
        className,
      )}
    >
      <span className={cn('mt-0.5 shrink-0', tono === 'ambar' ? 'text-terra' : 'text-honey')}>{icono}</span>
      <div className="min-w-0 [&_strong]:text-ink">{children}</div>
    </div>
  );
}

function Conectar({ conectado, conectar }: { conectado: boolean; conectar: () => void }) {
  const { t } = useTranslation();
  if (conectado) {
    return <p className="text-[0.875rem] text-ink-3">{t('trato.acciones.noEresParte')}</p>;
  }
  return (
    <div className="tarjeta flex flex-col items-start gap-3 p-5">
      <p className="con-icono gap-2 text-[0.9375rem] text-ink-2">
        <Wallet size={16} aria-hidden />
        {t('trato.acciones.conecta')}
      </p>
      <button type="button" onClick={conectar} className={botonPrimario}>
        {t('nav.connect')}
      </button>
    </div>
  );
}

/** A partir de cuántos caracteres la descripción sale plegada, con «Ver todo». */
const PLIEGUE = 480;

/**
 * La oferta que manda (la acordada o la última): el importe grande con su
 * moneda y su cadena, quién paga y quién cobra con una flecha entre los dos, el
 * plazo, y la descripción —plegada si es larga—.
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
  apagada,
  idioma,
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
  /** Un trato cancelado o caducado: el precio deja de ir en verde. */
  apagada: boolean;
  idioma: string;
}) {
  const { t } = useTranslation();
  const [abierta, setAbierta] = useState(false);
  const cadena = cadenaDeTerminos(oferta.terminos);
  const moneda = oferta.terminos.moneda;
  const cantidad = new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(oferta.terminos.precio));
  const larga = !!contenido && (contenido.descripcion.length > PLIEGUE || contenido.descripcion.split('\n').length > 9);
  return (
    <div className="tarjeta overflow-hidden">
      <div className={cn('border-b-2 border-line px-5 pb-6 pt-5 sm:px-7 sm:pt-6', !apagada && 'celdas-en-la-esquina')}>
        <div className="flex items-center justify-between gap-3">
          <p className="rotulo min-w-0">
            {titulo}&nbsp;· {t('trato.oferta', { n: oferta.n })}
          </p>
          <InsigniaDeCadena cadena={cadena} />
        </div>
        {/* Un importe de muchas cifras (0,00000975 ETH) baja de tamaño para caber. */}
        <Cifra
          className={cn('mt-5 gap-x-3', cantidad.length > 7 ? '[--talla:clamp(1.625rem,4.6vw,2.375rem)]' : '[--talla:clamp(2.25rem,7vw,3.5rem)]')}
          claseNumero={apagada ? 'text-ink-2' : undefined}
          unidad={<span className={cn('text-[1.25rem] tracking-[-0.015em]', !apagada && tintaDeMoneda(moneda, cadena))}>{moneda}</span>}
        >
          {cantidad}
        </Cifra>
        <p className="chip mt-5 !text-[0.875rem]">
          <Clock size={14} aria-hidden />
          {t('trato.plazo')}: {diasLegibles(oferta.terminos.plazoDias, idioma)}
        </p>
      </div>

      {/* Quién paga → quién cobra. Un nombre largo se corta con «…» a las dos líneas. */}
      <div className="flex items-center gap-3 px-5 py-5 sm:px-7">
        <Parte rol={t('trato.partes.paga')} nombre={yoPago ? t('trato.partes.tu') : nombrePaga} color="#F4EFE6" />
        <span className="flex shrink-0 items-center rtl:-scale-x-100" aria-hidden>
          <span className="h-[5px] w-6 bg-honey sm:w-12" />
          <svg width="14" height="18" viewBox="0 0 8 10">
            <path d="M0 0 L8 5 L0 10 Z" fill="#E29A2E" />
          </svg>
        </span>
        <Parte rol={t('trato.partes.cobra')} nombre={yoCobro ? t('trato.partes.tu') : nombreCobra} color="#E29A2E" />
      </div>

      <div className="border-t-2 border-line px-5 py-5 sm:px-7">
        {contenido ? (
          <>
            <p className={cn('whitespace-pre-wrap text-[1rem] leading-relaxed text-ink-2', larga && !abierta && 'line-clamp-[8]')}>
              {contenido.descripcion}
            </p>
            {larga && (
              <button
                type="button"
                onClick={() => setAbierta((a) => !a)}
                className="enlace mt-2 text-[0.8125rem]"
              >
                {abierta ? t('trato.verMenos') : t('trato.verTodo')}
              </button>
            )}
            {/* Antes de pagar no hay archivos ni chat: si llega una estafa, llega por aquí. */}
            {!esMia && (
              <>
                <AvisoDeTexto texto={contenido.descripcion} nombre={contenido.nombre} />
                <AvisoDeCuenta cuenta={oferta.de} className="mt-3" />
              </>
            )}
          </>
        ) : (
          <p className="con-icono gap-2 text-[0.875rem] text-ink-3">
            <Lock size={14} aria-hidden />
            {hayClave ? t('trato.ilegible') : t('trato.sinClave')}
          </p>
        )}
      </div>
    </div>
  );
}

function Parte({ rol, nombre, color }: { rol: string; nombre: string; color: string }) {
  const { t } = useTranslation();
  // Aún no ha entrado nadie: una silueta, y no la «L» de «la otra persona»,
  // que se leía como la inicial de alguien.
  const nadie = nombre === t('trato.laOtraPersona');
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
      <span className="relative flex size-10 shrink-0 items-center justify-center font-display text-[1.0625rem] font-bold sm:size-12 sm:text-[1.125rem]" style={{ color }}>
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <polygon points={HEX} fill="#141120" stroke={color} strokeWidth={2.8} strokeLinejoin="round" />
        </svg>
        <span className="relative">{nadie ? <User size={20} strokeWidth={2.4} aria-hidden /> : (nombre.trim()[0] ?? '?').toUpperCase()}</span>
      </span>
      <div className="min-w-0">
        <p className="whitespace-nowrap text-[0.8125rem] text-ink-3">{rol}</p>
        <p className="line-clamp-2 font-display text-[1rem] font-semibold leading-tight text-ink [overflow-wrap:anywhere] first-letter:uppercase">
          {nombre}
        </p>
      </div>
    </div>
  );
}

/**
 * El trato pagado. Antes de decirle a nadie que empiece, se lee el encargo en
 * la cadena y se compara con lo acordado (`falloDelPago`): el buzón ya lo hizo,
 * pero esta página no se fía de él, y quien paga podría haber creado el
 * encargo a mano con menos plazo para recuperar el dinero.
 */
function Pagado({
  trato,
  miRol,
  cobra,
  nombreDeQuienCobra,
}: {
  trato: TratoLeido;
  miRol: RolDeTrato | null;
  cobra: Address | null;
  nombreDeQuienCobra: string;
}) {
  const { t } = useTranslation();
  const taskId = trato.tarea!.taskId;
  // El que ve la gente («16 · V3»), no el interno («1000000016»).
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
  // El encargo tal como está ahora: de él salen los botones de lo que toca.
  const { address } = useWallet();
  const tarea = useQuery({
    queryKey: ['tarea-de-trato', taskId, address],
    queryFn: () => leerTareaV3(BigInt(taskId), address as Address),
    enabled: !!miRol && !!address && /^\d{1,20}$/.test(taskId) && pago.isSuccess && pago.data === null,
    refetchInterval: 30_000,
  });
  const ahoraS = useAhora();
  const puede = miRol === 'cobra' && tarea.data ? quePuede(tarea.data, ahoraS) : null;
  const leToca = puede?.aceptar ? 'aceptar' : puede?.entregar ? 'entregar' : null;
  const porRevisar = miRol === 'paga' && !!tarea.data && quePuede(tarea.data, ahoraS).aprobar;
  const encargo = useMemo(
    () => (paga && cobra && /^\d{1,20}$/.test(taskId) ? { id: BigInt(taskId), client: paga, worker: cobra } : null),
    [paga, cobra, taskId],
  );

  if (pago.isPending) {
    return (
      <div className={tarjeta}>
        <p className="con-icono gap-2 text-[0.9375rem] text-ink-2">
          <Loader2 size={16} className="animate-spin" aria-hidden />
          {t('trato.pagado.comprobando')}
        </p>
      </div>
    );
  }

  if (pago.data) {
    return (
      <div className="tarjeta-terra p-5 sm:p-6" role="alert">
        <p className="con-icono gap-2 titulo-ficha">
          <TriangleAlert size={18} className="text-terra" aria-hidden />
          {t('trato.pagado.noCuadraTitulo')}
        </p>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">
          {t('trato.pagado.noCuadraTexto', { taskId: numero, motivo: t(`trato.pagado.motivos.${pago.data}`) })}
        </p>
      </div>
    );
  }

  return (
    <div className={tarjeta}>
      <p className="con-icono gap-2 titulo-ficha">
        <Check size={18} className="text-olive" aria-hidden />
        {t('trato.pagado.titulo')}
      </p>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t('trato.pagado.texto', { taskId: numero })}</p>
      {pago.isError && (
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-3">{t('trato.pagado.sinComprobar')}</p>
      )}
      {miRol && (
        <>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">
            {miRol !== 'paga'
              ? t('trato.pagado.cobra')
              : t(porRevisar ? 'trato.pagado.entregado' : 'trato.pagado.paga', { nombre: nombreDeQuienCobra })}
          </p>
          {/* Quien paga ve la entrega, la aprueba o la disputa aquí mismo: antes
              solo tenía «Ir a mi panel», y allí había que buscar el encargo. */}
          {miRol === 'paga' && tarea.data && hayEntrega(tarea.data.resultHash) && (
            <div className="mt-4">
              <AccionesDelEncargo tarea={tarea.data} onCambio={() => void tarea.refetch()} enPagina />
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            {leToca && (
              <Link to={rutaDelEncargo(taskId, leToca)} className={botonPrimario}>
                {t(leToca === 'aceptar' ? 'tasks.accept' : 'tasks.deliver')}
              </Link>
            )}
            {/* La conversación del encargo, directa: antes se mandaba al chat de
                agentes, donde esta conversación no está. */}
            {buzon.data && encargo && (
              <button type="button" onClick={() => setConversando(true)} className={cn(porRevisar || leToca ? botonSecundario : botonPrimario, 'gap-2')}>
                <MessageSquare size={15} aria-hidden />
                {t('trato.pagado.irChat')}
              </button>
            )}
            <Link to={rutaDelEncargo(taskId)} className={porRevisar || leToca || (buzon.data && encargo) ? botonSecundario : botonPrimario}>
              {t('trato.pagado.irPanel')}
            </Link>
          </div>
        </>
      )}
      <ConversacionDelEncargo
        task={conversando && buzon.data ? encargo : null}
        base={buzon.data ?? null}
        onClose={() => setConversando(false)}
      />
    </div>
  );
}

function Compartir({ id, clave }: { id: string; clave: string }) {
  const { t } = useTranslation();
  const enlace = `${window.location.origin}/trato/${id}#k=${clave}`;
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado(true);
      toast(t('trato.compartir.copiado'));
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin portapapeles: el enlace está a la vista para copiarlo a mano.
    }
  };
  const compartir = async () => {
    try {
      await navigator.share({ title: t('trato.metaTitle'), url: enlace });
    } catch {
      // Cerrado sin compartir: no es un fallo.
    }
  };
  return (
    <div className="tarjeta-miel p-5">
      <p className="text-[0.9375rem] font-semibold text-ink">{t('trato.compartir.titulo')}</p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">{t('trato.compartir.texto')}</p>
      <p className="pozo mt-3 break-all px-3 py-2.5 font-mono text-[0.75rem] text-ink-2">{enlace}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copiar()} className={botonPrimario}>
          {copiado ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
          {t('trato.compartir.copiar')}
        </button>
        {typeof navigator !== 'undefined' && 'share' in navigator && (
          <button type="button" onClick={() => void compartir()} className={botonSecundario}>
            <Share2 size={15} aria-hidden />
            {t('trato.compartir.compartir')}
          </button>
        )}
      </div>
    </div>
  );
}

function Negociando({
  trato,
  clave,
  yo,
  miRol,
  conectado,
  conectar,
  nombreDeLaOtra,
  miNombre,
  contenidoVigente,
  recienCreado,
  firmar,
  alCambiar,
}: {
  trato: TratoLeido;
  clave: string | null;
  yo: Address | null;
  miRol: RolDeTrato | null;
  conectado: boolean;
  conectar: () => void;
  nombreDeLaOtra: string;
  miNombre: string;
  contenidoVigente: ContenidoDeOferta | null;
  recienCreado: boolean;
  firmar: (m: string) => Promise<`0x${string}`>;
  alCambiar: (t: TratoLeido) => void;
}) {
  const { t } = useTranslation();
  const [contestando, setContestando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const vigente = ofertaVigente(trato)!;
  const esCreador = !!yo && yo.toLowerCase() === trato.creador.toLowerCase();

  if (!yo || !miRol) {
    return (
      <>
        <Conectar conectado={conectado} conectar={conectar} />
      </>
    );
  }

  const meToca = leTocaA(trato, yo);

  const aceptar = async () => {
    setEnviando(true);
    try {
      alCambiar(await aceptarTrato(trato, clave, yo, firmar));
      toast(t('trato.acciones.aceptadoToast'));
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setEnviando(false);
    }
  };

  const contestar = async (o: OfertaEscrita) => {
    if (!clave) return;
    setEnviando(true);
    try {
      alCambiar(
        await contraofertar({
          trato,
          clave,
          de: yo,
          rol: miRol,
          terminos: o.terminos,
          contenido: o.contenido,
          firmar,
        }),
      );
      setContestando(false);
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setEnviando(false);
    }
  };

  if (!meToca) {
    return (
      <>
        {esCreador && !trato.otra && clave && (recienCreado || trato.ofertas.length === 1) && (
          <Compartir id={trato.id} clave={clave} />
        )}
        {esCreador && trato.invitacion && trato.otra && trato.ofertas.length === 1 && (
          <Aviso icono={<Inbox size={16} aria-hidden />} tono="neutro">
            {t('trato.destino.enviadoA', { quien: `${trato.otra.slice(0, 6)}…${trato.otra.slice(-4)}` })}
          </Aviso>
        )}
        <div className="tarjeta flex items-center gap-4 p-5">
          <Pieza nombre="plazo" ancho={88} className="w-[4.5rem] shrink-0" />
          <p className="text-[1rem] font-semibold leading-snug text-ink">{t('trato.acciones.esperando', { nombre: nombreDeLaOtra })}</p>
        </div>
        {esCreador || trato.otra ? (
          <BotonCancelar id={trato.id} yo={yo} firmar={firmar} alCambiar={alCambiar} />
        ) : null}
      </>
    );
  }

  if (contestando) {
    return (
      <div className={tarjeta}>
        <p className="mb-4 text-[0.9375rem] font-semibold text-ink">{t('trato.acciones.tuOferta')}</p>
        <FormularioDeOferta
          rolFijo={miRol}
          inicial={{
            terminos: vigente.terminos,
            contenido: { nombre: miNombre === t('trato.laOtraPersona') ? '' : miNombre, descripcion: contenidoVigente?.descripcion ?? '' },
          }}
          textoBoton={t('trato.acciones.enviarContraoferta')}
          enviando={enviando}
          onEnviar={(o) => void contestar(o)}
          onVolver={() => setContestando(false)}
        />
      </div>
    );
  }

  return (
    <>
      <div className={cn(tarjeta, 'flex flex-col gap-3')}>
        <button
          type="button"
          onClick={() => void aceptar()}
          disabled={enviando || !contenidoVigente}
          className={cn(botonPrimario, 'btn-l w-full')}
        >
          {enviando ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Check size={18} aria-hidden />}
          {t('trato.acciones.aceptar')}
        </button>
        <button
          type="button"
          onClick={() => setContestando(true)}
          disabled={enviando || !clave}
          className={cn(botonSecundario, 'w-full')}
        >
          {t('trato.acciones.contraofertar')}
        </button>
        {miRol === 'paga' && <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-3">{t('trato.acciones.aceptarPagaNota')}</p>}
      </div>
      {trato.otra && <BotonCancelar id={trato.id} yo={yo} firmar={firmar} alCambiar={alCambiar} />}
    </>
  );
}

function BotonCancelar({
  id,
  yo,
  firmar,
  alCambiar,
}: {
  id: string;
  yo: Address;
  firmar: (m: string) => Promise<`0x${string}`>;
  alCambiar: (t: TratoLeido) => void;
}) {
  const { t } = useTranslation();
  const [enviando, setEnviando] = useState(false);
  const cancelar = async () => {
    if (!window.confirm(t('trato.acciones.cancelarConfirma'))) return;
    setEnviando(true);
    try {
      alCambiar(await cancelarTrato(id, yo, firmar));
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void cancelar()}
      disabled={enviando}
      className="btn btn-s btn-linea self-start"
    >
      {t('trato.acciones.cancelar')}
    </button>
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
}: {
  yo: Address;
  terminos: TerminosDeTrato;
  nombre: string;
  nombreQuienPaga: string;
  firmar: (m: string) => Promise<`0x${string}`>;
  escribir: Parameters<typeof registrarParaCobrar>[0]['escribir'];
}) {
  const { t, i18n } = useTranslation();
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
  const [miNombre, setMiNombre] = useState(nombre === t('trato.laOtraPersona') ? '' : nombre);
  const [logo, setLogo] = useState('');
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  const [paso, setPaso] = useState<'registrando' | 'clave' | null>(null);
  const [falta, setFalta] = useState<bigint | null>(null);

  if (estado.isLoading || !estado.data) {
    return <Loader2 size={20} className="animate-spin text-ink-3" aria-hidden />;
  }
  const { registrada, clave } = estado.data;
  if (registrada && clave) {
    return (
      <div className={tarjeta}>
        <p className="con-icono gap-2 text-[0.9375rem] text-ink-2">
          <Check size={16} className="text-olive" aria-hidden />
          {t('trato.aceptado.listoCobrar', { nombre: nombreQuienPaga })}
        </p>
      </div>
    );
  }

  const ficha = fichaParaCobrar(yo, miNombre.trim(), t('trato.fichaDescripcion'), logo);

  const activar = async () => {
    if (!miNombre.trim()) return;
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
      toast(t('trato.aceptado.activada'));
    } catch (err) {
      if (!esRechazoDeFirma(err)) toast.error(t('trato.errores.generico'));
    } finally {
      setPaso(null);
    }
  };

  const tomarFoto = async (archivo: File | undefined) => {
    if (!archivo) return;
    setPreparandoFoto(true);
    try {
      setLogo((await prepararLogo(archivo)).uri);
    } catch {
      toast.error(t('trato.aceptado.fotoMala'));
    } finally {
      setPreparandoFoto(false);
    }
  };

  const sinGas = !registrada && saldo.data !== undefined && saldo.data < saldoJusto(cadena);

  return (
    <div className={tarjeta}>
      <p className="titulo-ficha">
        {registrada ? t('trato.aceptado.activarBuzon') : t('trato.aceptado.activarCuenta')}
      </p>
      <p className="mt-1.5 text-[0.875rem] leading-relaxed text-ink-2">
        {registrada ? t('trato.aceptado.buzonTexto') : t('trato.aceptado.cuentaTexto')}
      </p>

      {!registrada && (
        <div className="mt-4 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[0.875rem] font-semibold text-ink">{t('trato.campos.nombre')}</span>
            <input
              className="campo w-full px-3.5 py-2.5 text-[0.9375rem] text-ink"
              value={miNombre}
              maxLength={60}
              onChange={(e) => setMiNombre(e.target.value)}
            />
          </label>
          <div className="flex items-center gap-3">
            {logo ? (
              <img src={logo} alt="" className="size-12 rounded-full object-cover" />
            ) : (
              <span className="flex size-12 items-center justify-center rounded-full bg-sand text-[0.75rem] text-ink-3">
                {miNombre.trim().slice(0, 1).toUpperCase() || '?'}
              </span>
            )}
            <label className={cn(botonSecundario, 'cursor-pointer')}>
              {preparandoFoto && <Loader2 size={14} className="animate-spin" aria-hidden />}
              {t('trato.aceptado.foto')}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => void tomarFoto(e.target.files?.[0])}
              />
            </label>
            {logo && (
              <button type="button" onClick={() => setLogo('')} className="text-[0.8125rem] text-ink-3 hover:text-ink">
                {t('trato.aceptado.quitarFoto')}
              </button>
            )}
          </div>
        </div>
      )}

      {sinGas && (
        <Aviso icono={<Fuel size={16} aria-hidden />} tono="neutro" className="mb-4">
          {t('trato.aceptado.sinMon', { nombre: nombreQuienPaga, moneda: nativaDe(cadena) })}
        </Aviso>
      )}
      {falta !== null && (
        <Aviso icono={<TriangleAlert size={16} aria-hidden />} className="mb-4">
          {t('trato.aceptado.faltaGas', {
            falta: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: cadena === 8453 ? 6 : 3 }).format(Number(falta) / 1e18),
            nombre: nombreQuienPaga,
            moneda: nativaDe(cadena),
          })}
        </Aviso>
      )}

      <button
        type="button"
        onClick={() => void activar()}
        disabled={!!paso || (!registrada && !miNombre.trim())}
        className={cn(botonPrimario, 'mt-4')}
      >
        {paso && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {paso === 'registrando'
          ? t('trato.aceptado.registrando')
          : paso === 'clave'
            ? t('trato.aceptado.publicandoClave')
            : registrada
              ? t('trato.aceptado.activarBuzon')
              : t('trato.aceptado.registrar')}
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
  antesDeEscribir,
  escribir,
  regalar,
  alPagar,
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
  firmar: (m: string) => Promise<`0x${string}`>;
  antesDeEscribir: () => Promise<boolean>;
  escribir: Parameters<typeof pagarTrato>[0]['escribir'];
  regalar: (to: Address) => Promise<`0x${string}`>;
  alPagar: () => void;
}) {
  const { t } = useTranslation();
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

  const pago = usePagoEnMarcha(claveDePagoDeTrato(id, yo));
  const regalo = usePagoEnMarcha(claveDeRegaloDeGas(cadena, cobra, yo));

  const listo = !!estado.data?.registrada && !!estado.data?.clave;
  // Los archivos del encargo: los grandes se cifran al elegirlos, así que
  // hace falta ya para quién (quien cobra tiene que tener su clave publicada).
  const destinatarios = useCallback(() => destinatariosDelTrato(cobra, yo, firmar), [cobra, yo, firmar]);
  const avisar = useCallback(
    (a: AvisoDeAdjuntos) => {
      if (a.tipo === 'demasiados') toast.error(t('hire.attach.tooMany', { max: a.max }));
      else if (a.tipo === 'muyGrande') toast.error(t('hire.attach.tooBig', { name: a.nombre, max: tamanoLegible(a.max) }));
      else if (a.tipo === 'nombre') toast.error(t('hire.attach.badName', { name: a.nombre }));
      else if (a.tipo === 'noSeLee') toast.error(t('hire.attach.noSeLee', { name: a.nombre }));
      else if (a.tipo === 'preparar') toast.error(t(claveDelFallo(a.error)));
      else if (a.tipo === 'total') toast.error(t('hire.attach.tooMuchTotal', { name: a.nombre, max: tamanoLegible(a.max) }));
      else if (a.error instanceof SinClaveDeQuienCobra) toast.error(t('trato.aceptado.sinClaveCobra', { nombre: nombreQuienCobra }));
      else if (!esRechazoDeFirma(a.error)) toast.error(t('trato.errores.generico'));
    },
    [t, nombreQuienCobra],
  );
  const archivos = useAdjuntosDelEncargo({ tope: MAX_ADJUNTO_BYTES, destinatarios: listo ? destinatarios : null, avisar });
  const monLegible = new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(Number(regaloDeGas(cadena)));
  const nativa = nativaDe(cadena);
  const necesitaGas = saldo.data !== undefined && saldo.data < saldoJusto(cadena);

  /** Espera el regalo ya firmado. Hasta que la red conteste no se ofrece otro. */
  const seguirRegalo = async () => {
    const e = leerEnCurso(regalo.clave);
    if (!e) return;
    setRegalando(true);
    try {
      const recibo = await esperarRecibo(e.cadena, e.tx, { desde: e.ts });
      regalo.olvidar();
      if (recibo.status !== 'success') toast.error(t('trato.aceptado.regaloRevertido'));
      else toast(t('trato.aceptado.regaloEnviado', { nombre: nombreQuienCobra }));
      await saldo.refetch();
    } catch (err) {
      if (err instanceof TxNoAparece) regalo.noAparecio();
    } finally {
      setRegalando(false);
    }
  };

  const mandarGas = async () => {
    if (leerEnCurso(regalo.clave) || !(await antesDeEscribir())) return;
    setRegalando(true);
    try {
      regalo.apuntar({ tx: await regalar(cobra).catch(oLaQuizaEnviada), cadena });
    } catch (err) {
      if (!esRechazoDeFirma(err)) toast.error(t('trato.errores.generico'));
      setRegalando(false);
      return;
    }
    await seguirRegalo();
  };

  /** Lo mismo al terminar un pago recién hecho y uno retomado. */
  const alTerminar = (r: PagoHecho) => {
    pago.releer();
    setResultado(r);
    // Con archivos sin subir se queda aquí, para poder reintentarlo.
    if (r.apuntado && r.adjuntosSubidos) alPagar();
  };
  const alFallar = (err: unknown) => {
    pago.releer();
    if (err instanceof TxNoAparece) pago.noAparecio();
    else if (err instanceof PagoNoHecho) toast.error(t(`trato.aceptado.noHecho.${err.motivo}`));
    else if (err instanceof PagoEnMarcha) return;
    else if (err instanceof SinClaveDeQuienCobra) toast.error(t('trato.aceptado.sinClaveCobra', { nombre: nombreQuienCobra }));
    else if (err instanceof TratoManipulado) toast.error(t('trato.errores.manipulado'));
    else if (err instanceof AdjuntosParaOtros) toast.error(t('hire.attach.grandesOtraVez'));
    else if (err instanceof FueraDeLosTopes) {
      toast.error(
        t(err.tope === 'encargo' ? 'trato.campos.fallo.tope' : 'trato.campos.fallo.topeTotal', {
          maximo: new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(
            Number(formatUnits(err.cabe, DECIMALES_DE_TRATO[oferta.terminos.moneda])),
          ),
          moneda: oferta.terminos.moneda,
        }),
      );
    } else if (!esRechazoDeFirma(err)) toast.error(t('trato.aceptado.errorPago'));
  };

  // Un clic, un pago: dos seguidos llegan antes de que el botón se apague.
  const pagando = useRef(false);
  const pagar = async () => {
    if (!contenido || !clave || pagando.current) return;
    pagando.current = true;
    try {
      if (!(await antesDeEscribir())) return;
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
  const seguirPago = async () => {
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

  // Firmado antes de cerrar o recargar la página: se sigue desde ahí.
  const retomado = useRef(false);
  useEffect(() => {
    if (retomado.current) return;
    retomado.current = true;
    void Promise.resolve().then(() => {
      if (leerEnCurso(regalo.clave)) void seguirRegalo();
      if (leerEnCurso(pago.clave)) void seguirPago();
    });
    // Una vez, al entrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reintentarAdjuntos = async () => {
    if (!resultado) return;
    setReintentando(true);
    try {
      const fallo = await resultado.reintentarAdjuntos();
      if (fallo === null) {
        setResultado({ ...resultado, adjuntosSubidos: true, falloDeAdjuntos: null });
        alPagar();
      } else {
        setResultado({ ...resultado, falloDeAdjuntos: fallo });
        toast.error(t(claveDelFalloAlSubirAdjunto(fallo)));
      }
    } finally {
      setReintentando(false);
      setSubiendo(null);
    }
  };

  const reintentarApunte = async () => {
    if (!resultado) return;
    try {
      await apuntarEncargo(id, resultado.taskId);
      alPagar();
    } catch {
      toast.error(t('trato.errores.generico'));
    }
  };

  if (resultado && resultado.apuntado && !resultado.adjuntosSubidos) {
    return (
      <Aviso icono={<TriangleAlert size={16} aria-hidden />}>
        {t('trato.pagado.adjuntosFallo')}
        {resultado.falloDeAdjuntos != null && (
          <span className="mt-1.5 block text-[0.8125rem]">{t(claveDelFalloAlSubirAdjunto(resultado.falloDeAdjuntos))}</span>
        )}
        {subiendo && (
          <span className="mt-2 block text-[0.8125rem]">
            {t('grandes.subiendo', { name: subiendo.nombre, pct: Math.floor(subiendo.parte * 100) })}
          </span>
        )}
        <span className="mt-2 flex flex-wrap gap-4">
          <button type="button" disabled={reintentando} onClick={() => void reintentarAdjuntos()} className="font-semibold underline disabled:opacity-50">
            {t('trato.reintentar')}
          </button>
          <button type="button" disabled={reintentando} onClick={alPagar} className="underline disabled:opacity-50">
            {t('trato.pagado.seguirSinArchivos')}
          </button>
        </span>
      </Aviso>
    );
  }

  if (resultado && !resultado.apuntado) {
    return (
      <Aviso icono={<TriangleAlert size={16} aria-hidden />}>
        {t('trato.pagado.apuntarFallo', { taskId: numeroVisible(resultado.taskId) })}
        <button type="button" onClick={() => void reintentarApunte()} className="mt-2 block font-semibold underline">
          {t('trato.reintentar')}
        </button>
      </Aviso>
    );
  }

  // El pago ya salió de la wallet: hasta que la red conteste no hay botón de
  // pagar, porque un segundo toque sería otro pago.
  if (pago.enCurso && !resultado) {
    return (
      <PagoEnviado
        pago={pago}
        titulo={t('trato.aceptado.enviadoTitulo')}
        texto={t('trato.aceptado.enviadoTexto')}
        alVolverAMirar={() => void seguirPago()}
        paso={paso && paso !== 'pagando' ? t(`trato.aceptado.pasos.${paso}`) : null}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {resultado && !resultado.enviado && (
        <Aviso icono={<TriangleAlert size={16} aria-hidden />}>{t('trato.pagado.briefFallo')}</Aviso>
      )}

      {necesitaGas && (
        <div className="tarjeta p-5">
          <p className="con-icono gap-2 text-[0.9375rem] font-semibold text-ink">
            <Fuel size={16} aria-hidden />
            {t('trato.aceptado.regaloTitulo', { nombre: nombreQuienCobra, moneda: nativa })}
          </p>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">
            {t('trato.aceptado.regaloTexto', { mon: monLegible, moneda: nativa })}
          </p>
          {regalo.enCurso ? (
            <PagoEnviado
              pago={regalo}
              titulo={t('trato.aceptado.regaloEnCurso', { mon: monLegible, moneda: nativa })}
              texto={null}
              alVolverAMirar={() => {
                regalo.volverAMirar();
                void seguirRegalo();
              }}
              className="mt-3"
            />
          ) : (
            <button type="button" onClick={() => void mandarGas()} disabled={regalando} className={cn(botonSecundario, 'mt-3')}>
              {regalando && <Loader2 size={14} className="animate-spin" aria-hidden />}
              {t('trato.aceptado.regalo', { mon: monLegible, moneda: nativa })}
            </button>
          )}
        </div>
      )}

      <div className={tarjeta}>
        {!listo ? (
          <p className="con-icono gap-2 text-[0.9375rem] text-ink-2">
            <Loader2 size={16} className="animate-spin text-ink-3" aria-hidden />
            {t('trato.aceptado.esperandoRegistro', { nombre: nombreQuienCobra })}
          </p>
        ) : (
          <>
            <p className="text-[0.875rem] leading-relaxed text-ink-2">
              {t('trato.aceptado.pagarTexto', { nombre: nombreQuienCobra })}
            </p>
            <AdjuntosDelPago a={archivos} bloqueado={!!paso} />
            <button
              type="button"
              onClick={() => void pagar()}
              disabled={!!paso || !contenido || archivos.preparando !== null}
              className={cn(botonPrimario, 'mt-4 w-full sm:w-auto')}
            >
              {paso && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {paso ? t(`trato.aceptado.pasos.${paso}`) : t('trato.aceptado.pagar', { importe: importeLegible(oferta.terminos, idioma) })}
            </button>
            {paso === 'subiendo' && subiendo && (
              <p className="mt-2 text-[0.8125rem] text-ink-2">
                {subiendo.fase === 'comprobando'
                  ? t('grandes.comprobando', { name: subiendo.nombre })
                  : t('grandes.subiendo', { name: subiendo.nombre, pct: Math.floor(subiendo.parte * 100) })}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
