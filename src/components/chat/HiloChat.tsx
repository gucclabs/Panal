/**
 * Panal — el hilo de conversación con un agente.
 *
 * Cada mensaje se paga por x402: se pide precio (gratis), se firma un permiso
 * y el agente cobra y responde en la misma llamada. Ni gas, ni esperar
 * bloques, ni aprobar nada.
 *
 * Tres cosas de esta pantalla no son decorativas:
 *
 *   1. EL PRECIO SIEMPRE A LA VISTA. Un chat que cobra sin recordarlo se
 *      siente como una trampa. Va bajo el campo de escribir, siempre.
 *   2. LA COTIZACIÓN SE PIDE ANTES DE FIRMAR, no se usa la de la tarjeta. Un
 *      agente puede subir su precio entre que se cargó la ficha y que se
 *      escribe el mensaje, y lo que se enseña tiene que ser lo que se firma.
 *   3. SI FALLA, SE DICE SI SE COBRÓ. Es siempre la primera pregunta de quien
 *      ve un error, y callarla es lo que convierte un fallo en desconfianza.
 *
 * Con el mensaje pueden ir archivos (ver `lib/archivosDelChat.ts`). Se suben
 * al buzón ANTES de firmar el pago, y el agente los comprueba antes de cobrar:
 * si algo falla por el camino, no se ha pagado nada.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useSwitchChain, useWalletClient } from 'wagmi';
import { formatUnits } from 'viem';
import { Download, FileText, Gift, Loader2, Paperclip, Send, TriangleAlert, X } from 'lucide-react';
import { FileVerificationError, type HashedFile, type X402Accept } from '@panal/sdk';
import {
  cotizar,
  enviarMensaje,
  esDeRegalo,
  fechaCorta,
  leerCobroPorLlamada,
  motivoLegible,
  regaloParaTodos,
  regaloPorComprar,
  regaloVigente,
  ultimoDia,
  type CobroPorLlamada,
} from '@/lib/chat';
import {
  MAX_ADJUNTOS,
  MAX_BYTES_ADJUNTO,
  bajarAdjunto,
  problemaConAdjuntos,
  subirAdjuntos,
  type Adjunto,
  type ProblemaConAdjuntos,
} from '@/lib/archivosDelChat';
import { diasLegibles } from '@/lib/tratos';
import { formatBytes } from '@/lib/deliveredFiles';
import { subcontratosDeJson } from '@/lib/subcontratos';
import SubcontratosDeLaEntrega from '@/components/dashboard/SubcontratosDeLaEntrega';
import AvisoEjecutable from '@/components/AvisoEjecutable';
import BotonVer from '@/components/BotonVer';
import { guardarComoArchivo } from '@/lib/archivosTablon';
import { anadirMensaje, leerHilo, nuevoId, type Mensaje } from '@/lib/historial';
import { claveDeEntrada, encargosDelCliente, fusionarHilo } from '@/lib/conversaciones';
import { getTaskBrief } from '@/lib/taskBriefs';
import { selloDelChat } from '@/lib/cifradoDelChat';
import { useCifradoDelChat } from '@/hooks/useCifradoDelChat';
import { useAltoDelTexto } from '@/hooks/useAltoDelTexto';
import { useMyTasks } from '@/hooks/useMyTasks';
import { activeChain, currencySymbol } from '@/contracts/config';
import { ensureChain } from '@/lib/ensureChain';
import { InsigniaDeCadena } from '@/components/Cadenas';
import Pieza from '@/components/piezas/Pieza';
import { useWallet } from '@/hooks/useWallet';
import { cn } from '@/lib/utils';
import AvisoDelChat from '@/components/chat/AvisoDelChat';
import FirmarMensajeDialog from '@/components/chat/FirmarMensajeDialog';
import TarjetaEncargo from '@/components/chat/TarjetaEncargo';
import AvisoDeTexto from '@/components/AvisoDeTexto';
import TextoDelAgente from '@/components/TextoDelAgente';
import { keccak256, type Address } from 'viem';

export interface HiloChatProps {
  /** Dirección on-chain del agente. Es la mitad de la clave del hilo. */
  agente: string;
  nombre: string;
  /** Su endpoint publicado en el registro. Sin esto no hay con quién hablar. */
  botUrl: string | null;
  /**
   * Abrir el diálogo de contratación.
   *
   * Existe porque hay agentes que NO cobran por mensaje: sólo aceptan encargos
   * del escrow. Con ésos esta pantalla decía "no cobra por mensaje" y ahí se
   * acababa —un callejón sin salida en la única pantalla donde alguien ya
   * había decidido tratar con ese agente—. Los dos modelos son del mismo hilo,
   * así que la otra vía tiene que estar aquí.
   */
  onEncargar?: () => void;
}

export default function HiloChat({ agente, nombre, botUrl, onEncargar }: HiloChatProps) {
  const { t, i18n } = useTranslation();
  const { address, connected, connect, chainId } = useWallet();
  const { data: walletClient } = useWalletClient();
  const { switchChainAsync } = useSwitchChain();
  const { tasks, refetch } = useMyTasks();

  /**
   * Lo que le has ENCARGADO a este agente, que también es la conversación.
   *
   * Sale del escrow y no del historial local: el encargo ya está en la
   * cadena, copiarlo aquí sólo serviría para que se quedara viejo. Por eso
   * aparece aunque contrataras desde otro navegador.
   */
  const encargos = useMemo(
    () =>
      encargosDelCliente(tasks, currencySymbol, getTaskBrief).filter(
        (e) => e.agente.toLowerCase() === agente.toLowerCase(),
      ),
    [tasks, agente],
  );
  /** Cada encargo con su tarea del escrow: la tarjeta la necesita para ver la entrega y aprobarla. */
  const tareaPorId = useMemo(() => new Map(tasks.map((tk) => [tk.id.toString(), tk])), [tasks]);

  /**
   * Todo lo que depende de CON QUIÉN se habla y COMO QUIÉN.
   *
   * Se reinicia comparando la clave en el render y no desde un efecto: hacerlo
   * en un efecto encadena un render de más y, sobre todo, deja un instante en
   * el que se enseña el hilo de la wallet ANTERIOR. En una app donde la wallet
   * es la identidad, ese instante es enseñarle a alguien una conversación que
   * no es suya.
   */
  const claveHilo = `${address ?? ''}|${agente}|${botUrl ?? ''}`;
  const [clavePrevia, setClavePrevia] = useState(claveHilo);
  const [mensajes, setMensajes] = useState<Mensaje[]>(() => (address ? leerHilo(address, agente) : []));
  /** `undefined` = todavía no se sabe · `null` = no cobra por llamada. */
  const [cobroLeido, setCobro] = useState<CobroPorLlamada | null | undefined>(botUrl ? undefined : null);
  /**
   * Pagar los mensajes en Base en vez de en Monad (la principal). Solo cuenta
   * si el agente cobra también allí.
   */
  const [chatEnBase, setChatEnBase] = useState(false);
  const cobro = cobroLeido && chatEnBase && cobroLeido.enBase ? cobroLeido.enBase : cobroLeido;
  const cadenaDelChat = cobro?.chainId ?? activeChain.id;
  /** Si los mensajes van cifrados de punta a punta: lo dice la ficha y se comprueba con su clave. */
  const cifrado = useCifradoDelChat(agente, cobroLeido?.cifra);
  const { paraMandar } = cifrado;
  const [borrador, setBorrador] = useState('');
  const cuadro = useAltoDelTexto(borrador);
  const [cotizacion, setCotizacion] = useState<X402Accept | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  /** Mientras se suben los archivos, antes de firmar el pago. */
  const [subiendo, setSubiendo] = useState(false);
  /** El hash del archivo que se está bajando, para el spinner de su botón. */
  const [bajando, setBajando] = useState<string | null>(null);
  const finRef = useRef<HTMLDivElement>(null);
  const elegirRef = useRef<HTMLInputElement>(null);

  if (clavePrevia !== claveHilo) {
    setClavePrevia(claveHilo);
    setMensajes(address ? leerHilo(address, agente) : []);
    setCobro(botUrl ? undefined : null);
    setChatEnBase(false);
    setCotizacion(null);
    // Al conectar la wallet es la misma persona: los archivos que eligió se quedan.
    if (clavePrevia !== `|${agente}|${botUrl ?? ''}`) setAdjuntos([]);
  }

  const entradas = useMemo(() => fusionarHilo(mensajes, encargos), [mensajes, encargos]);

  const estadoCobro = cobro === undefined ? 'leyendo' : cobro === null ? 'sin' : 'listo';

  // ¿Cobra por llamada este agente? Hay agentes que sólo aceptan encargos del
  // escrow: con esos no se puede chatear, y es mejor decirlo que ofrecer un
  // campo de texto que no va a poder enviarse.
  useEffect(() => {
    if (!botUrl) return;
    let vigente = true;
    void leerCobroPorLlamada(botUrl, agente as Address).then((c) => {
      if (vigente) setCobro(c);
    });
    return () => {
      vigente = false;
    };
  }, [botUrl, agente]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [entradas.length, enviando]);

  const precio = cobro ? `${formatUnits(cobro.amount, cobro.decimales)} ${cobro.simbolo}` : '';
  // El regalo es del agente, no de la cadena del pago: se anuncia igual en Base.
  // Primero lo que se gana comprando hoy; si no hay nada, el de quien compró en el evento.
  // Con el abierto a cualquiera en marcha se anuncia ese: no hay que comprar nada.
  const gratisHoy = regaloParaTodos(cobroLeido);
  const regalo = regaloPorComprar(cobroLeido) ?? (cobroLeido?.regalo && regaloVigente(cobroLeido.regalo) ? { evento: cobroLeido.regalo } : null);

  const textoDelProblema = useCallback(
    (p: ProblemaConAdjuntos): string => {
      if (p.tipo === 'noAcepta') return t('chat.files.noAccept', { name: nombre });
      if (p.tipo === 'demasiados') return t('chat.files.tooMany', { max: p.max });
      return t('chat.files.tooBig', { name: p.nombre, mb: Math.floor(p.maxBytes / 1024 / 1024) });
    },
    [t, nombre],
  );

  /** Paso 1: pedir el precio de ESTE mensaje. Gratis, y no compromete a nada. */
  const pedirCotizacion = useCallback(async () => {
    if (!cobro || !address || !borrador.trim()) return;
    setPidiendo(true);
    try {
      // Al pedir el precio ya viaja la pregunta: si no se pudo comprobar el
      // cifrado, no sale nada hasta que se decida (`AvisoDelChat`).
      const clave = await paraMandar();
      if (clave === 'decidir') {
        toast.error(t('chat.cifrado.decide'));
        return;
      }
      const sello =
        clave &&
        (await selloDelChat({
          cuenta: address as Address,
          agente: agente as Address,
          clave,
          tareas: tasks,
          firmar: async (message) => {
            if (!walletClient) throw new Error('sin wallet');
            return walletClient.signMessage({ account: walletClient.account, message });
          },
        }));
      const cot = await cotizar(cobro, borrador.trim(), address as `0x${string}`, sello);
      // Si no acepta estos archivos, se dice aquí: sin subir nada ni pedir firmas.
      const problema = problemaConAdjuntos(cot, adjuntos);
      if (problema) toast.error(t('chat.files.cantSend'), { description: textoDelProblema(problema) });
      else setCotizacion(cot);
    } catch (err) {
      toast.error(t('chat.quoteFailed'), { description: motivoLegible(err, t) });
    } finally {
      setPidiendo(false);
    }
  }, [cobro, address, agente, borrador, adjuntos, paraMandar, tasks, textoDelProblema, t, walletClient]);

  /** Lo elegido se lee entero aquí: lo que pasa de los topes ni se añade. */
  const alElegir = async (lista: FileList | null) => {
    if (!lista?.length) return;
    const nuevos: Adjunto[] = [];
    for (const f of Array.from(lista)) {
      if (adjuntos.length + nuevos.length >= MAX_ADJUNTOS) {
        toast.error(t('chat.files.tooMany', { max: MAX_ADJUNTOS }));
        break;
      }
      if (f.size === 0) continue;
      if (f.size > MAX_BYTES_ADJUNTO) {
        toast.error(t('chat.files.tooBig', { name: f.name, mb: Math.floor(MAX_BYTES_ADJUNTO / 1024 / 1024) }));
        continue;
      }
      nuevos.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), ...(f.type ? { mime: f.type } : {}) });
    }
    setAdjuntos((a) => [...a, ...nuevos]);
  };

  /** Un archivo que devolvió el agente: se baja del buzón, se comprueba y se guarda. */
  const bajar = async (archivo: HashedFile, llave: string | undefined, ver = false) => {
    if (!walletClient || !address) return;
    setBajando(archivo.hash);
    try {
      const bytes = await bajarAdjunto({
        yo: address as Address,
        archivo,
        llave,
        firmar: (message) => walletClient.signMessage({ account: walletClient.account, message }),
      });
      await guardarComoArchivo(archivo.name, bytes, archivo.mime, { ver });
    } catch (err) {
      toast.error(
        err instanceof FileVerificationError ? t('chat.files.notMatch') : t('chat.files.downloadFailed'),
        { description: motivoLegible(err, t) },
      );
    } finally {
      setBajando(null);
    }
  };

  /** Paso 2: firmar y enviar. Aquí es donde se cobra. */
  const confirmar = useCallback(async () => {
    if (!cobro || !cotizacion || !walletClient || !address) return;
    // Un mensaje de regalo se firma como texto, sin red: no hace falta cambiarla.
    const gratis = esDeRegalo(cotizacion);
    // La wallet en la red del pago: MetaMask no firma un permiso de otra
    // cadena que la que tiene puesta. Si no cambia, no se firma nada.
    if (!gratis && !(await ensureChain({ connected, chainId: chainId ?? activeChain.id, switchChainAsync }, cadenaDelChat))) {
      toast.error(t('chat.sendFailed'), { description: t('wallet.wrongChainToastDesc', { network: cadenaDelChat === activeChain.id ? 'Monad' : 'Base' }) });
      return;
    }
    const texto = borrador.trim();
    const conArchivos = adjuntos;
    setCotizacion(null);
    setEnviando(true);

    // El mensaje propio se pinta y se guarda ANTES de la respuesta: si el
    // agente tarda o falla, lo que se escribió no se pierde de la pantalla.
    // De los archivos queda la lista, con el hash de lo que tú tenías.
    const mio: Mensaje = {
      id: nuevoId(),
      de: 'yo',
      texto,
      cuando: Date.now(),
      ...(conArchivos.length
        ? {
            archivos: conArchivos.map((a) => ({
              name: a.name,
              size: a.bytes.byteLength,
              hash: keccak256(a.bytes),
              ...(a.mime ? { mime: a.mime } : {}),
            })),
          }
        : {}),
    };
    setMensajes(anadirMensaje(address, agente, mio));
    setBorrador('');
    setAdjuntos([]);

    try {
      // Primero los archivos, al buzón: si esto falla, todavía no se ha
      // firmado el pago.
      let archivos: HashedFile[] = [];
      if (conArchivos.length) {
        setSubiendo(true);
        archivos = await subirAdjuntos({
          agente: agente as Address,
          yo: address as Address,
          adjuntos: conArchivos,
          clave: cotizacion.question?.agente,
          firmar: (message) => walletClient.signMessage({ account: walletClient.account, message }),
        });
        setSubiendo(false);
      }
      const res = await enviarMensaje({
        cobro,
        mensaje: texto,
        wallet: walletClient,
        account: walletClient.account,
        // Lo que enseñó la hoja de firmar, como en la app. Con el precio de la
        // tarjeta, un agente que cobra en MON no se podía pagar nunca: su
        // cotización lleva unos wei de más para reconocer el pago, y el SDK
        // la rechazaba por pasarse del tope.
        topeMaximo: BigInt(cotizacion.amount),
        cotizacion,
        chainId: cadenaDelChat,
        archivos,
      });
      setMensajes(
        anadirMensaje(address, agente, {
          id: nuevoId(),
          de: 'agente',
          texto: res.texto,
          cuando: Date.now(),
          pagado: res.pagado.toString(),
          simbolo: cobro.simbolo,
          ...(res.archivos.length ? { archivos: res.archivos } : {}),
          ...(res.llave ? { llave: res.llave } : {}),
          ...(res.subcontratos.length ? { subcontratos: res.subcontratos } : {}),
        }),
      );
      if (res.regalo) {
        toast.success(res.regalo.quedanHoy > 0 ? t('chat.gift.sent', { count: res.regalo.quedanHoy }) : t('chat.gift.sentLast'));
      }
    } catch (err) {
      toast.error(t('chat.sendFailed'), { description: motivoLegible(err, t, true) });
      // El borrador vuelve para que no haya que reescribirlo, y los archivos con él.
      setBorrador(texto);
      setAdjuntos(conArchivos);
    } finally {
      setSubiendo(false);
      setEnviando(false);
    }
  }, [cobro, cotizacion, walletClient, address, borrador, adjuntos, agente, t, connected, chainId, switchChainAsync, cadenaDelChat]);

  const puedeEnviar = estadoCobro === 'listo' && connected && borrador.trim().length > 0 && !enviando && !pidiendo;

  return (
    <div className="flex flex-1 flex-col">
      {/* Los mensajes */}
      <div className="flex-1 space-y-3 overflow-y-auto px-1 py-5 lg:px-5">
        {entradas.length === 0 && (
          <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center md:py-14">
            <Pieza nombre="chat" ancho={190} className="w-36 md:w-48" />
            <p className="titulo-ficha mt-5 text-balance text-[1.125rem] md:text-[1.25rem]">
              {t(gratisHoy ? 'chat.gift.openEmpty' : 'chat.empty', { name: nombre })}
            </p>
          </div>
        )}

        {/* Mensajes y encargos, en el orden en que pasaron. */}
        {entradas.map((e) =>
          e.clase === 'encargo' ? (
            <TarjetaEncargo
              key={claveDeEntrada(e)}
              encargo={e.encargo}
              botUrl={botUrl}
              tarea={tareaPorId.get(e.encargo.id)}
              onCambio={refetch}
            />
          ) : (
            <div
              key={claveDeEntrada(e)}
              className={cn(
                'w-fit max-w-[86%] rounded-[22px] px-[1.125rem] py-3 text-[0.9375rem] leading-[1.55] md:max-w-[78%]',
                e.mensaje.de === 'yo'
                  ? 'ms-auto rounded-ee-[6px] border-e-[4px] border-honey bg-[#3B2F73] text-ink'
                  : 'me-auto rounded-es-[6px] bg-[#241F3C] text-ink',
              )}
            >
              {/* Lo tuyo, tal como lo escribiste; lo del agente, con sus títulos y negritas. */}
              {e.mensaje.de === 'agente' ? (
                <>
                  <TextoDelAgente texto={e.mensaje.texto} />
                  <AvisoDeTexto texto={e.mensaje.texto} soloPeligro />
                </>
              ) : (
                <p className="whitespace-pre-wrap break-words">{e.mensaje.texto}</p>
              )}
              {e.mensaje.archivos?.length ? (
                <ul className="mt-2 flex flex-col gap-1.5">
                  {e.mensaje.archivos.map((a) =>
                    // Los tuyos solo se enumeran: los tienes tú, y en el buzón
                    // van cifrados para el agente. Los del agente se bajan.
                    e.mensaje.de === 'agente' ? (
                      <li key={a.hash}>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void bajar(a, e.mensaje.llave)}
                            disabled={bajando !== null}
                            aria-label={t('chat.files.download', { name: a.name })}
                            className="btn btn-s btn-miel min-w-0"
                          >
                            {bajando === a.hash ? (
                              <Loader2 size={15} className="animate-spin" aria-hidden />
                            ) : (
                              <Download size={15} aria-hidden />
                            )}
                            <span className="truncate">{a.name}</span>
                            <span className="shrink-0 font-medium text-[#5C4409]">{formatBytes(a.size)}</span>
                          </button>
                          <BotonVer nombre={a.name} onClick={() => void bajar(a, e.mensaje.llave, true)} disabled={bajando !== null} />
                        </div>
                        <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                      </li>
                    ) : (
                      <li key={a.hash} className="flex items-center gap-1.5 text-[0.8125rem] text-ink-2">
                        <Paperclip size={14} className="shrink-0" aria-hidden />
                        <span className="truncate">{a.name}</span>
                        <span className="shrink-0">{formatBytes(a.size)}</span>
                      </li>
                    ),
                  )}
                </ul>
              ) : null}
              {/* A quién pagó el agente para contestar. Solo en sus respuestas:
                  uno propio no puede traerlo. */}
              {e.mensaje.de === 'agente' && e.mensaje.subcontratos?.length ? (
                <div className="mt-2.5">
                  <SubcontratosDeLaEntrega delChat={subcontratosDeJson(e.mensaje.subcontratos)} />
                </div>
              ) : null}
            </div>
          ),
        )}

        {enviando && (
          <div className="me-auto flex w-fit max-w-[86%] items-center gap-2.5 rounded-[22px] rounded-es-[6px] bg-[#262238] px-[1.125rem] py-3.5 text-[0.9375rem] text-ink-2">
            <Loader2 className="size-4 animate-spin text-honey" aria-hidden />
            {subiendo ? t('chat.files.uploading') : t('chat.working', { name: nombre })}
          </div>
        )}
        <div ref={finRef} />
      </div>

      {/* Escribir. Fijo abajo y por encima de lo que se desliza. Lleva detrás una
          franja del color del suelo: sin ella, las tarjetas asomaban por debajo
          de la barra y por sus esquinas. */}
      <div className="sobre-el-teclado sticky bottom-0 z-10 -mb-3 pb-3">
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-9 bg-paper lg:bg-[#141120]" />
        <div className="hoja relative rounded-[24px] px-3 py-3 md:p-4">
          {estadoCobro === 'sin' ? (
            <div className="flex flex-col gap-3 px-1 py-2">
              <p className="flex items-start gap-2.5 text-[0.9375rem] leading-relaxed text-ink-2">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-honey" aria-hidden />
                {t('chat.noPerCall', { name: nombre })}
              </p>
              {onEncargar && (
                <button
                  type="button"
                  onClick={onEncargar}
                  className="btn btn-miel w-full"
                >
                  <FileText className="size-4" aria-hidden />
                  {t('chat.commission')}
                </button>
              )}
            </div>
          ) : (
            <>
              {cifrado.estado === 'sinComprobar' && <AvisoDelChat cifrado={cifrado} nombre={nombre} />}
              {adjuntos.length > 0 && (
                <ul className="mb-2 flex flex-wrap gap-1.5 px-1">
                  {adjuntos.map((a, i) => (
                    <li
                      key={`${a.name}-${i}`}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#2d2941] py-1 ps-3 pe-1 text-[0.8125rem] text-ink"
                    >
                      <Paperclip size={12} className="shrink-0" aria-hidden />
                      <span className="truncate">{a.name}</span>
                      <span className="shrink-0 text-ink-3">{formatBytes(a.bytes.byteLength)}</span>
                      <button
                        type="button"
                        onClick={() => setAdjuntos((l) => l.filter((_, j) => j !== i))}
                        disabled={enviando}
                        aria-label={t('chat.files.remove', { name: a.name })}
                        className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors hover:text-ink"
                      >
                        <X size={12} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-end gap-2">
                <input
                  ref={elegirRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void alElegir(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => elegirRef.current?.click()}
                  disabled={estadoCobro !== 'listo' || enviando || adjuntos.length >= MAX_ADJUNTOS}
                  aria-label={t('chat.files.attach')}
                  title={t('chat.files.attach')}
                  className="btn-icono size-12 shrink-0"
                >
                  <Paperclip className="size-5" aria-hidden />
                </button>
                <textarea
                  ref={cuadro}
                  value={borrador}
                  onChange={(e) => setBorrador(e.target.value)}
                  rows={1}
                  placeholder={t('chat.placeholder')}
                  disabled={estadoCobro === 'leyendo' || enviando}
                  className="campo max-h-32 min-h-12 w-full flex-1 resize-none px-4 py-3 text-[0.9375rem] text-ink"
                />
                <button
                  type="button"
                  onClick={() => (connected ? void pedirCotizacion() : connect())}
                  disabled={connected && !puedeEnviar}
                  aria-label={t('chat.send')}
                  className="btn btn-miel size-12 shrink-0 p-0"
                >
                  {pidiendo || enviando ? (
                    <Loader2 className="size-5 animate-spin" aria-hidden />
                  ) : (
                    <Send className="size-5 rtl:-scale-x-100" aria-hidden />
                  )}
                </button>
              </div>

              {/* Si el agente cobra también en Base: en qué red se pagan los
                  mensajes. Monad, la principal, primero y por defecto. */}
              {cobroLeido?.enBase && (
                <div className="sin-teclado mt-2 flex items-center gap-2 px-1" role="radiogroup" aria-label={t('hire.red')}>
                  <span className="text-[0.75rem] text-ink-3">{t('hire.red')}</span>
                  {[activeChain.id, cobroLeido.enBase.chainId!].map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={c === cadenaDelChat}
                      disabled={enviando || pidiendo}
                      onClick={() => {
                        setChatEnBase(c !== activeChain.id);
                        setCotizacion(null);
                      }}
                      className={cn(
                        'inline-flex items-center rounded-full px-3 py-1 text-[0.8125rem] font-semibold transition-colors',
                        c === cadenaDelChat
                          ? 'opcion-puesta'
                          : 'opcion',
                      )}
                    >
                      <InsigniaDeCadena cadena={c} suelta />
                    </button>
                  ))}
                </div>
              )}
              {/* El regalo abierto a cualquiera, antes que el precio: es lo que va a pagar hoy. */}
              {gratisHoy && (
                <p className="sin-teclado mt-2.5 flex items-start gap-1.5 px-1 text-[0.8125rem] font-medium leading-snug text-olive">
                  <Gift className="mt-px size-4 shrink-0" aria-hidden />
                  {[
                    t('chat.gift.openUntil', { until: ultimoDia(gratisHoy.hasta, i18n.language) }),
                    t('chat.gift.openPerDay', { perDay: gratisHoy.porDia }),
                    gratisHoy.encargosPorDia ? t('chat.gift.openJobs', { jobs: gratisHoy.encargosPorDia }) : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              )}
              {/* El precio, siempre. Y la limitación del historial, dicha una vez. */}
              <p className="mt-2.5 px-1 text-[0.8125rem] leading-snug text-ink-3">
                {estadoCobro === 'leyendo'
                  ? t('chat.loadingPrice')
                  : t(gratisHoy ? 'chat.gift.openPrice' : 'chat.perMessage', { price: precio })}
                {' · '}
                {t('chat.localHistory')}
              </p>
              {cifrado.estado !== 'sinComprobar' && <AvisoDelChat cifrado={cifrado} nombre={nombre} />}
              {/* El regalo para quien compró: lo decide la cotización, esto solo lo cuenta. */}
              {!gratisHoy && regalo && (
                <p className="sin-teclado mt-1 flex items-start gap-1.5 px-1 text-[0.75rem] leading-snug text-olive">
                  <Gift className="mt-px size-3.5 shrink-0" aria-hidden />
                  {'evento' in regalo
                    ? t('chat.gift.hint', {
                        days: regalo.evento.dias,
                        from: fechaCorta(regalo.evento.desde, i18n.language),
                        until: fechaCorta(regalo.evento.hasta, i18n.language),
                        perDay: regalo.evento.porDia,
                      })
                    : t('chat.gift.siempreHint', { dias: diasLegibles(regalo.siempre.dias, i18n.language), perDay: regalo.siempre.porDia })}
                </p>
              )}

              {/* Y la otra vía, discreta: hablar es barato, encargar deja prueba. */}
              {onEncargar && (
                <button
                  type="button"
                  onClick={onEncargar}
                  className="enlace sin-teclado -mb-1.5 min-h-[36px] px-1 text-[0.875rem]"
                >
                  {t('chat.commission')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <FirmarMensajeDialog
        open={cotizacion !== null}
        onOpenChange={(abierto) => !abierto && setCotizacion(null)}
        cotizacion={cotizacion}
        nombre={nombre}
        archivos={adjuntos.length}
        onConfirmar={() => void confirmar()}
      />
    </div>
  );
}
