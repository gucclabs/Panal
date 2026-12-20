import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useWalletClient } from 'wagmi';
import { getAddress, keccak256 } from 'viem';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import { useMyTasks } from '@/hooks/useMyTasks';
import { anadirMensaje, leerHilo, nuevoId } from '@/lib/historial';
import { cotizar, enviarMensaje, fechaCorta, regaloVigente } from '@/lib/chat';
import {
  MAX_ADJUNTOS,
  MAX_BYTES_ADJUNTO,
  bajarAdjunto,
  problemaConAdjuntos,
  subirAdjuntos,
} from '@/lib/archivosDelChat';
import type { Adjunto, ProblemaConAdjuntos } from '@/lib/archivosDelChat';
import { formatBytes } from '@/lib/deliveredFiles';
import { subcontratosDeJson } from '@/lib/subcontratos';
import type { Mensaje } from '@/lib/historial';
import { FileVerificationError, X402_NATIVE_SCHEME, X402Error, CADENA_BASE, giftMessage, isGiftAccept } from '@panal/sdk';
import type { HashedFile } from '@panal/sdk';
import { encargosDelCliente, fusionarHilo, claveDeEntrada, ESTADO } from '@/lib/conversaciones';
import type { Entrada } from '@/lib/conversaciones';
import { currencySymbol, activeChain, cadenaDeTarea, nombreDeCadena } from '@/contracts/config';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import HojaPruebas from '~/componentes/HojaPruebas';
import { getTaskBrief } from '@/lib/taskBriefs';
import type { X402Accept } from '@panal/sdk';
import { useAgente } from '~/lib/agente';
import { avisandoAlFirmar } from '~/lib/firma';
import { permitirMensajeDeRegalo, permitirPago } from '~/lib/signingPolicy';
import { guardarArchivo } from '~/lib/copia';
import Hexagono from '~/componentes/Hexagono';
import Vacio from '~/componentes/Vacio';
import Icono from '~/componentes/Icono';
import Subcontratados from '~/componentes/Subcontratados';
import AvisoEjecutable from '~/componentes/AvisoEjecutable';
import HojaFirmar from '~/componentes/HojaFirmar';
import HojaEncargar from '~/componentes/HojaEncargar';
import HojaRevisar from '~/componentes/HojaRevisar';
import { monto } from '~/lib/formato';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { etiquetaTarea, numeroVisible } from '@/lib/escrow';
import { sinNombresInternos } from '@/lib/nombresDeContratos';

type Abierta = null | 'firmar' | 'encargar' | 'revisar';

/** Cómo va la bajada de cada archivo que devolvió el agente, por su hash. */
type Bajada = 'bajando' | 'ok' | 'nocuadra' | 'fallo';

/**
 * La conversación con un agente: los dos modelos del protocolo en un hilo.
 *
 * Los mensajes (x402) y los encargos (escrow) se cuentan juntos porque para
 * quien los usa son lo mismo —le pedí algo a alguien— y lo que cambia es qué
 * garantías tiene cada uno. Fusionarlos NO se hace aquí: es `fusionarHilo`,
 * compartido con la web.
 */
export default function Hilo(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const agente = (id ?? '').toLowerCase();
  const navegar = useNavigate();
  const { address, connected, connect } = useWallet();
  const { tasks, refetch } = useMyTasks();
  /*
   * `cargando` importa tanto como `datos`. Mientras la ficha viaja, `datos` es
   * `undefined` y todo lo que preguntara por `datos?.cobro` caía al caso «no
   * cobra por mensaje» — o sea que la app AFIRMABA «este agente no cobra por
   * mensaje» y «solo acepta encargos» antes de saberlo. Con un RPC lento eso
   * dura lo suficiente para leerlo, y quien lo lee se va.
   *
   * No saber no es lo mismo que saber que no. Mientras no se sabe, se calla.
   */
  /** La red en que se contrata, si el agente está en las dos y se elige otra. */
  const [cadenaElegida, setCadenaElegida] = useState<number | undefined>(undefined);
  const { data: datos, isPending: cargandoFicha } = useAgente(agente, cadenaElegida);
  const { data: walletClient } = useWalletClient();

  const [mensajes, setMensajes] = useState(() => (address ? leerHilo(address, agente) : []));
  /** Los archivos elegidos para el próximo mensaje. Viajan al buzón antes del pago. */
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);

  /**
   * Releer el hilo cuando cambia de quién es.
   *
   * ESTO ARREGLA UN FALLO DE VERDAD. El estado de arriba se calcula UNA vez,
   * al montar, y al abrir la app la dirección todavía no está: wagmi está
   * reconectando, o el llavero espera el PIN. Así que se inicializaba vacío y
   * ahí se quedaba — abrías una conversación de meses y salía «todavía no
   * habéis hablado».
   *
   * Se ajusta EN EL RENDER y no en un efecto, que es lo que React recomienda
   * para esto: el efecto pintaría primero la lista vieja y la corregiría
   * después, un parpadeo que aquí se vería como un hilo vacío que se llena
   * solo. Así el primer pintado ya es el bueno.
   */
  const dueno = `${address ?? ''}|${agente}`;
  const [ultimoDueno, setUltimoDueno] = useState(dueno);
  if (ultimoDueno !== dueno) {
    setUltimoDueno(dueno);
    setMensajes(address ? leerHilo(address, agente) : []);
    setAdjuntos([]);
  }
  const [borrador, setBorrador] = useState('');
  const [hoja, setHoja] = useState<Abierta>(null);
  const [cotizacion, setCotizacion] = useState<X402Accept | null>(null);
  /**
   * Ocupado PIDIENDO PRECIO O FIRMANDO. Deja de estarlo en cuanto se firma.
   *
   * Antes esto se llamaba `enviando` y duraba hasta que contestaba el agente,
   * que es lo que dejaba la hoja de firmar puesta y bloqueada todo el rato.
   */
  const [ocupado, setOcupado] = useState(false);
  /**
   * El mensaje ya firmado y mandado, esperando respuesta.
   *
   * Vive AQUÍ y no en el historial a propósito. Lo que se guarda en disco es
   * lo que pasó de verdad —un mensaje y lo que costó—, y hasta que el agente
   * conteste no se sabe lo segundo. Guardarlo antes dejaría en el hilo un
   * mensaje sin precio, que no se distingue de uno gratis.
   */
  const [enVuelo, setEnVuelo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Tras un mensaje de regalo: los gratis que quedan hoy. */
  const [quedanDeRegalo, setQuedanDeRegalo] = useState<number | null>(null);
  const T = useTextos();
  const [encargoRevisando, setEncargoRevisando] = useState<string | null>(null);
  // El encargo en disputa cuyas pruebas se están aportando desde el hilo.
  const [pruebasDe, setPruebasDe] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  /**
   * Pagar los mensajes en Base en vez de en Monad (la principal). Solo cuenta
   * si el agente cobra también allí; si no, se paga en Monad como siempre.
   */
  const [chatEnBase, setChatEnBase] = useState(false);
  const cobro = chatEnBase && datos?.cobro?.enBase ? datos.cobro.enBase : (datos?.cobro ?? null);
  // El regalo es del agente, no de la cadena del pago: el de la ficha principal.
  const regaloAnunciado = datos?.cobro?.regalo && regaloVigente(datos.cobro.regalo) ? datos.cobro.regalo : null;
  const idioma = etiquetaIdioma();
  const cadenaDelChat = cobro?.chainId ?? activeChain.id;
  const [descargas, setDescargas] = useState<Record<string, Bajada>>({});
  const elegir = useRef<HTMLInputElement>(null);

  /**
   * Se entró pulsando «Encargar» en la ficha del agente: se abre la hoja sola.
   *
   * La ficha navega a `/chat/:dir?encargar=1` desde siempre, y aquí NADIE leía
   * ese parámetro: pulsar «Encargar» te dejaba en el chat sin que pasara nada,
   * y había que volver a buscar el mismo botón en la cabecera. Dos veces el
   * mismo gesto para una sola intención.
   *
   * Se limpia de la URL en cuanto se usa. Si no, volver atrás desde el chat y
   * entrar otra vez reabriría la hoja sin que nadie la haya pedido, y un
   * recargar la dejaría puesta para siempre.
   */
  const [params, setParams] = useSearchParams();
  /** Si la hoja de encargar se abre para una pregunta de pago (`?pregunta=1`, desde la ficha). */
  const [modoPregunta, setModoPregunta] = useState(false);
  useEffect(() => {
    const encargar = params.get('encargar') === '1';
    const preguntar = params.get('pregunta') === '1';
    if (!encargar && !preguntar) return;
    setParams({}, { replace: true });
    setModoPregunta(preguntar);
    if (connected) setHoja('encargar');
    else void connect();
  }, [params, setParams, connected, connect]);

  const encargos = useMemo(
    () =>
      encargosDelCliente(
        tasks.filter((t) => t.worker.toLowerCase() === agente),
        currencySymbol,
        getTaskBrief,
      ),
    [tasks, agente],
  );

  const entradas = useMemo(() => fusionarHilo(mensajes, encargos), [mensajes, encargos]);

  /** Pide el precio ANTES de enseñar la hoja: se firma lo que se ve. */
  const abrirFirma = useCallback(async () => {
    if (!connected) return connect();
    if (!cobro || !address || !borrador.trim()) return;
    setError(null);
    setOcupado(true);
    try {
      const q = await cotizar(cobro, borrador.trim(), address as `0x${string}`);
      // Si no acepta estos archivos, se dice aquí: sin subir nada ni abrir la hoja.
      const problema = problemaConAdjuntos(q, adjuntos);
      if (problema) {
        setError(textoDelProblema(problema, datos?.nombre ?? T.copia.elAgente, T));
        return;
      }
      setCotizacion(q);
      setHoja('firmar');
    } catch (err) {
      setError(motivo(err, T));
    } finally {
      setOcupado(false);
    }
  }, [address, adjuntos, borrador, cobro, connect, connected, datos, T]);

  /** Lo elegido se lee entero aquí: lo que pasa de los topes ni se añade. */
  const alElegir = async (lista: FileList | null): Promise<void> => {
    if (!lista?.length) return;
    setError(null);
    const nuevos: Adjunto[] = [];
    for (const f of Array.from(lista)) {
      if (adjuntos.length + nuevos.length >= MAX_ADJUNTOS) {
        setError(T.hilo.demasiados(MAX_ADJUNTOS));
        break;
      }
      if (f.size > MAX_BYTES_ADJUNTO) {
        setError(T.hilo.muyGrande(f.name, Math.floor(MAX_BYTES_ADJUNTO / 1024 / 1024)));
        continue;
      }
      try {
        // Uno de Drive que aún no está en el teléfono tiene nombre pero no se
        // deja leer: se dice en vez de mandarlo vacío.
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (bytes.byteLength === 0) throw new Error('vacío');
        nuevos.push({ name: f.name, bytes, ...(f.type ? { mime: f.type } : {}) });
      } catch {
        setError(T.hilo.noSeLee(f.name));
      }
    }
    setAdjuntos((a) => [...a, ...nuevos]);
  };

  /** Un archivo que devolvió el agente: del buzón, comprobado, y al teléfono. */
  const bajar = async (archivo: HashedFile): Promise<void> => {
    if (!walletClient || !address) return;
    setDescargas((d) => ({ ...d, [archivo.hash]: 'bajando' }));
    try {
      const bytes = await bajarAdjunto({
        yo: address as Address,
        archivo,
        firmar: (message) => walletClient.signMessage({ account: walletClient.account, message }),
      });
      const r = await guardarArchivo(
        archivo.name,
        new Blob([bytes as BlobPart], { type: archivo.mime || 'application/octet-stream' }),
      );
      setDescargas((d) => {
        const resto = { ...d };
        // No guardarlo tras el aviso lo decidió la persona: el botón vuelve a su sitio.
        if (!r.ok && r.cancelado) delete resto[archivo.hash];
        else resto[archivo.hash] = r.ok ? 'ok' : 'fallo';
        return resto;
      });
    } catch (err) {
      setDescargas((d) => ({ ...d, [archivo.hash]: err instanceof FileVerificationError ? 'nocuadra' : 'fallo' }));
    }
  };

  const confirmarFirma = useCallback(async () => {
    if (!cobro || !walletClient || !address || !cotizacion) return;
    const gratis = isGiftAccept(cotizacion);
    setOcupado(true);
    setError(null);
    const texto = borrador.trim();
    const conArchivos = adjuntos;
    /** Cuándo salió. Lo pone el aviso de la firma; hasta entonces, ahora. */
    let mandado = Date.now();
    try {
      // Primero los archivos, al buzón, y con la wallet SIN el aviso de la
      // firma: esas firmas no son el pago. Si esto falla, no se ha pagado nada.
      let archivos: HashedFile[] = [];
      if (conArchivos.length) {
        setSubiendo(true);
        archivos = await subirAdjuntos({
          agente: getAddress(agente),
          yo: address as Address,
          adjuntos: conArchivos,
          firmar: (message) => walletClient.signMessage({ account: walletClient.account, message }),
        });
        setSubiendo(false);
      }
      if (gratis) {
        // El mensaje de regalo que enseña la hoja, el mismo texto que firma el
        // SDK: el conector no firma otro, ni a nombre de otra wallet.
        permitirMensajeDeRegalo(
          giftMessage({
            agent: getAddress(cotizacion.payTo),
            payer: address as Address,
            challenge: cotizacion.challenge as `0x${string}`,
            deadline: cotizacion.deadline,
          }),
        );
      } else {
        // El permit que esta hoja enseña: a quién y cuánto. Con la wallet del
        // teléfono, es lo único que el conector acepta firmar como pago. Después
        // de subir: el permiso caduca, y unos vídeos tardan en subir.
        permitirPago({
          spender: getAddress(cotizacion.payTo),
          value: BigInt(cotizacion.amount),
          token: getAddress(cotizacion.asset),
          // La del cobro elegido: un permit de Base no se firma armado para Monad.
          cadena: cadenaDelChat,
        });
      }
      const res = await enviarMensaje({
        cobro,
        mensaje: texto,
        // En cuanto la firma está hecha, la hoja sobra: lo que queda es esperar
        // al agente, y eso se espera EN EL HILO, viendo el mensaje mandado. La
        // hoja tapaba justo eso hasta que llegaba la respuesta.
        wallet: avisandoAlFirmar(
          walletClient,
          () => {
            setOcupado(false);
            setHoja(null);
            setCotizacion(null);
            setBorrador('');
            setAdjuntos([]);
            mandado = Date.now();
            setEnVuelo(texto);
          },
          // En un regalo lo que se firma es un mensaje, no un permiso.
          { mensajes: gratis },
        ),
        account: walletClient.account,
        // El tope es lo que dijo la cotización que se está enseñando: si el
        // agente sube el precio entre la firma y el cobro, el SDK no firma.
        topeMaximo: BigInt(cotizacion.amount),
        cotizacion,
        chainId: cadenaDelChat,
        archivos,
      });

      let lista = anadirMensaje(address, agente, {
        id: nuevoId(),
        de: 'yo',
        texto,
        // La de mandarlo, no la de que contesten. Con un agente que tarda un
        // minuto, las dos burbujas salían con la misma hora y la conversación
        // parecía instantánea.
        cuando: mandado,
        pagado: res.pagado.toString(),
        simbolo: cobro.simbolo,
        // De lo que mandaste queda la lista, con el hash de lo que tú tenías.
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
      });
      lista = anadirMensaje(address, agente, {
        id: nuevoId(),
        de: 'agente',
        texto: res.texto,
        cuando: Date.now(),
        ...(res.archivos.length ? { archivos: res.archivos } : {}),
        ...(res.subcontratos.length ? { subcontratos: res.subcontratos } : {}),
      });
      setMensajes(lista);
      setHoja(null);
      setCotizacion(null);
      setQuedanDeRegalo(res.regalo ? res.regalo.quedanHoy : null);
    } catch (err) {
      setError(motivo(err, T));
      setHoja(null);
      // El borrador vuelve al hueco si ya se había vaciado al firmar: sin esto,
      // un fallo después de la firma se lleva por delante lo que escribiste.
      setBorrador((b) => (b.trim() ? b : texto));
      // Y los archivos con él, si se habían quitado al firmar.
      setAdjuntos((a) => (a.length ? a : conArchivos));
    } finally {
      setSubiendo(false);
      setOcupado(false);
      setEnVuelo(null);
    }
  }, [address, adjuntos, agente, borrador, cadenaDelChat, cobro, cotizacion, walletClient, T]);

  const enRevision = encargos.find((e) => e.id === encargoRevisando) ?? null;

  /**
   * Bajar al final cuando entra algo nuevo.
   *
   * Sin esto, al mandar un mensaje la respuesta —lo que acabas de PAGAR— entra
   * por debajo del borde y la pantalla no se mueve: parece que no ha pasado
   * nada. Se hace con un ancla al final y no tocando `scrollTop`, que en un
   * WebView con la lista todavía creciendo se queda corto.
   */
  const finDelHilo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    finDelHilo.current?.scrollIntoView({ block: 'end' });
    // `enVuelo` también: la burbuja que espera entra por debajo del borde igual
    // que lo hacía la respuesta, y sin esto habría que bajar a mano para ver
    // que el mensaje salió.
  }, [entradas.length, enVuelo]);

  return (
    <div className="relative flex min-h-0 grow flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-noche px-4 pb-3 pt-4">
        <button
          type="button"
          onClick={() => navegar('/chats')}
          aria-label={T.hilo.volver}
          className="pulsable flex h-11 w-8 items-center"
        >
          <Icono nombre="atras" tamano={24} color="#C8C3DC" grosor={2} />
        </button>
        <Link to={`/agente/${agente}`} className="pulsable flex min-w-0 grow items-center gap-3">
          <Hexagono semilla={agente} inicial={(datos?.nombre ?? 'A').slice(0, 1)} tamano={34} />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">{datos?.nombre ?? '…'}</p>
            {/* Igual que en el mercado: la cifra en mono, la explicación no.
                «solo acepta encargos» en monoespaciada parecía un dato. */}
            <p className="text-[11.5px] text-ink-3">
              {cargandoFicha ? (
                '…'
              ) : cobro ? (
                <>
                  <span className="font-mono text-ink-2">
                    {monto(cobro.amount, cobro.decimales)} {cobro.simbolo}
                  </span>{' '}
                  {T.hilo.porMensaje}
                </>
              ) : (
                T.hilo.soloEncargos
              )}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => {
            setModoPregunta(false);
            if (connected) setHoja('encargar');
            else void connect();
          }}
          className="pulsable h-[34px] shrink-0 rounded-full border border-honey px-3.5 text-[12px] font-semibold text-honey"
        >
          {T.hilo.encargar}
        </button>
      </header>

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-3.5 py-4">
        {/* `enVuelo` cuenta: con el primer mensaje ya mandado y esperando
            respuesta, «todavía no habéis hablado» contradice a la burbuja que
            hay justo debajo. */}
        {entradas.length === 0 && enVuelo === null && (
          // Sin botón: lo que hay que hacer es escribir, y la caja está justo debajo.
          <Vacio icono="chat" titulo={T.hilo.sinHablarTitulo} texto={T.hilo.sinHablar} />
        )}
        {entradas.map((e, i) => (
          <Fragment key={claveDeEntrada(e)}>
            {/* Un separador cuando cambia el día. En una herramienta de
                trabajo lo primero que se busca de un mensaje es CUÁNDO, y el
                hilo no lo decía en ninguna parte: cuarenta burbujas iguales
                sin una sola fecha. */}
            {cambiaElDia(entradas[i - 1], e) && <Dia cuando={e.cuando} />}
            <EntradaHilo
              entrada={e}
              descargas={descargas}
              onBajar={(a) => void bajar(a)}
              onRevisar={() => setEncargoRevisando(e.clase === 'encargo' ? e.encargo.id : null)}
              onVerExpediente={() => {
                if (e.clase === 'encargo') navegar(`/expediente/${e.encargo.id}`);
              }}
              onPruebas={() => setPruebasDe(e.clase === 'encargo' ? e.encargo.id : null)}
              T={T}
            />
          </Fragment>
        ))}
        {/* Lo que se ve mientras el agente trabaja. Antes esto no existía: la
            hoja de firmar tapaba el hilo hasta que llegaba la respuesta, así
            que el mensaje que acababas de pagar no aparecía por ningún lado. */}
        {enVuelo !== null && <Esperando texto={enVuelo} T={T} />}
        <div ref={finDelHilo} />
      </div>

      {error && (
        <p className="shrink-0 bg-terra/15 px-4 py-2.5 text-[12.5px] leading-snug text-terra">
          {error}
        </p>
      )}

      {/* El regalo: lo que queda hoy tras uno gratis o, si no, la promoción de la ficha. */}
      {!error && (quedanDeRegalo !== null || regaloAnunciado) && (
        <p className="shrink-0 bg-olive/15 px-4 py-2 text-[12px] leading-snug text-olive">
          {quedanDeRegalo !== null
            ? quedanDeRegalo > 0
              ? T.regalo.enviado(quedanDeRegalo)
              : T.regalo.ultimo
            : regaloAnunciado
              ? T.regalo.pista(
                  regaloAnunciado.dias,
                  fechaCorta(regaloAnunciado.desde, idioma),
                  fechaCorta(regaloAnunciado.hasta, idioma),
                  regaloAnunciado.porDia,
                )
              : null}
        </p>
      )}

      <div className="con-barra-abajo shrink-0 border-t border-line bg-noche px-3 pt-2.5">
        {adjuntos.length > 0 && (
          <ul className="mb-2 flex flex-col gap-1.5">
            {adjuntos.map((a, i) => (
              <li
                key={`${a.name}-${i}`}
                className="flex items-center gap-2 rounded-[11px] border border-line bg-sand px-3 py-2"
              >
                <Icono nombre="hoja" tamano={15} color="#948DAE" grosor={1.8} />
                <span className="min-w-0 grow truncate text-[12.5px] text-ink">{a.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-ink-3">{formatBytes(a.bytes.byteLength)}</span>
                <button
                  type="button"
                  onClick={() => setAdjuntos((l) => l.filter((_, j) => j !== i))}
                  disabled={ocupado || enVuelo !== null}
                  aria-label={T.hilo.quitarAdjunto(a.name)}
                  className="pulsable -mr-1 shrink-0 p-1"
                >
                  <Icono nombre="cerrar" tamano={14} color="#948DAE" grosor={2} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2.5">
          <input
            ref={elegir}
            type="file"
            multiple
            hidden
            onChange={(ev) => {
              void alElegir(ev.target.files);
              // Para que elegir el MISMO archivo otra vez vuelva a disparar el evento.
              ev.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => elegir.current?.click()}
            disabled={!datos?.cobro || ocupado || enVuelo !== null || adjuntos.length >= MAX_ADJUNTOS}
            aria-label={T.hilo.adjuntar}
            className="pulsable flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line disabled:opacity-40"
          >
            <Icono nombre="eslabon" tamano={18} color="#C8C3DC" grosor={2} />
          </button>
          <input
            value={borrador}
            onChange={(ev) => setBorrador(ev.target.value)}
            placeholder={cargandoFicha ? '…' : datos?.cobro ? T.hilo.escribeHueco : T.hilo.sinCobroHueco}
            disabled={!datos?.cobro || ocupado || enVuelo !== null}
            className="seleccionable h-11 grow rounded-full border border-line bg-sand px-4 text-[14px] text-ink outline-none placeholder:text-ink-3 disabled:opacity-60"
          />
          <button
            type="button"
            onClick={abrirFirma}
            disabled={!datos?.cobro || !borrador.trim() || ocupado || enVuelo !== null}
            aria-label={T.hilo.enviar}
            className="pulsable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-miel shadow-miel disabled:opacity-40"
          >
            <Icono nombre="atras" tamano={19} color="#14111E" grosor={2.2} className="rotate-180" />
          </button>
        </div>
        {/* Si el agente cobra también en Base: en qué red se pagan los mensajes.
            Monad, la principal, primero y por defecto. */}
        {datos?.cobro?.enBase && (
          <div className="mt-2 flex items-center gap-2 pl-1.5" role="radiogroup" aria-label={T.encargar.red}>
            <span className="text-[11px] uppercase tracking-[0.06em] text-ink-3">{T.encargar.red}</span>
            {[activeChain.id, CADENA_BASE].map((c) => {
              const activa = c === cadenaDelChat;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  disabled={ocupado || enVuelo !== null}
                  onClick={() => {
                    setChatEnBase(c === CADENA_BASE);
                    setCotizacion(null);
                  }}
                  className={`pulsable h-8 rounded-lg border px-3 text-[12px] font-semibold disabled:opacity-40 ${
                    activa
                      ? c === CADENA_BASE
                        ? 'border-[#0052FF] bg-[#0052FF]/10 text-ink'
                        : 'border-monad bg-monad/15 text-ink'
                      : 'border-line text-ink-2'
                  }`}
                >
                  {nombreDeCadena(c)}
                </button>
              );
            })}
          </div>
        )}
        <p className="mt-2 pl-1.5 text-[11.5px] text-ink-3">
          {cargandoFicha
            ? '…'
            : cobro
              ? (cobro.moneda.scheme === X402_NATIVE_SCHEME ? T.hilo.piePrecioMon : T.hilo.piePrecio)(
                  monto(cobro.amount, cobro.decimales),
                  cobro.simbolo,
                )
              : T.hilo.sinCobroPie}
        </p>
      </div>

      <HojaFirmar
        abierta={hoja === 'firmar'}
        cobro={cobro}
        cotizacion={cotizacion}
        enviando={ocupado}
        archivos={adjuntos.length}
        subiendo={subiendo}
        onCerrar={() => setHoja(null)}
        onConfirmar={confirmarFirma}
      />

      {/* Se monta solo cuando toca: al cerrarse pierde su estado, que es como
          se evita que la siguiente vez aparezca con lo de la anterior. */}
      {hoja === 'encargar' && (
      <HojaEncargar
        abierta
        agente={agente}
        datos={datos ?? null}
        pregunta={modoPregunta}
        onCadena={setCadenaElegida}
        onCerrar={() => {
          setHoja(null);
          setModoPregunta(false);
        }}
        onHecho={() => {
          setHoja(null);
          refetch();
        }}
      />
      )}

      {pruebasDe && address && (
        <HojaPruebas
          encargo={{ id: BigInt(pruebasDe), client: address as Address, worker: agente as Address }}
          botUrl={datos?.botUrl ?? null}
          onCerrar={() => setPruebasDe(null)}
        />
      )}

      {enRevision && (
      <HojaRevisar
        encargo={enRevision}
        onCerrar={() => setEncargoRevisando(null)}
        onHecho={() => {
          setEncargoRevisando(null);
          refetch();
        }}
      />
      )}
    </div>
  );
}

/**
 * El mensaje firmado y mandado, y el agente trabajando.
 *
 * La burbuja es la misma que la de un mensaje propio, con una diferencia
 * deliberada: donde va la hora pone «Enviado». Una hora es un hecho y esto
 * todavía no lo es del todo — si el agente falla, esta burbuja desaparece y el
 * texto vuelve al hueco de escribir.
 */
function Esperando({ texto, T }: { texto: string; T: Textos }): React.ReactElement {
  return (
    <>
      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <div className="seleccionable max-w-[82%] shrink-0 self-end rounded-2xl rounded-br-[5px] border border-[#4A3E75] bg-[#2A2340] px-3.5 py-2.5 opacity-70">
          <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.5]">{texto}</p>
        </div>
        <span className="px-1 text-[10.5px] text-ink-3">{T.hilo.enviado}</span>
      </div>

      <div className="flex shrink-0 flex-col items-start gap-0.5">
        <div className="flex shrink-0 items-center gap-2 self-start rounded-2xl rounded-bl-[5px] border border-line bg-cream px-3.5 py-3">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-3"
              style={{ animationDelay: `${i * 180}ms` }}
            />
          ))}
        </div>
        <span className="px-1 text-[10.5px] text-ink-3">{T.hilo.agenteTrabaja}</span>
      </div>
    </>
  );
}

function EntradaHilo({
  entrada,
  descargas,
  onBajar,
  onRevisar,
  onVerExpediente,
  onPruebas,
  T,
}: {
  entrada: Entrada;
  descargas: Record<string, Bajada>;
  onBajar: (archivo: HashedFile) => void;
  onRevisar: () => void;
  /** Abrir el expediente del encargo: lo pedido, el estado y lo entregado. */
  onVerExpediente: () => void;
  /** En disputa: aportar pruebas (la hoja de pruebas). */
  onPruebas: () => void;
  T: Textos;
}): React.ReactElement {
  if (entrada.clase === 'mensaje') {
    const mio = entrada.mensaje.de === 'yo';
    return (
      <div
        className={`flex shrink-0 flex-col gap-0.5 ${mio ? 'items-end' : 'items-start'}`}
      >
      <div
        className={`seleccionable max-w-[82%] shrink-0 rounded-2xl border px-3.5 py-2.5 ${
          mio
            ? 'self-end rounded-br-[5px] border-[#4A3E75] bg-[#2A2340]'
            : 'self-start rounded-bl-[5px] border-line bg-cream'
        }`}
      >
        <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.5]">
          {entrada.mensaje.texto}
        </p>
        {entrada.mensaje.archivos?.length ? (
          <ArchivosDelMensaje mensaje={entrada.mensaje} descargas={descargas} onBajar={onBajar} T={T} />
        ) : null}
        {/* A quién pagó el agente para contestar. Solo en sus respuestas. */}
        {!mio && entrada.mensaje.subcontratos?.length ? (
          <Subcontratados lista={subcontratosDeJson(entrada.mensaje.subcontratos)} pie={T.hilo.subcontratadoPie} />
        ) : null}
      </div>
        {/* La hora, fuera de la burbuja y en pequeño: se consulta, no se lee. */}
        <span className="px-1 font-mono text-[10.5px] text-ink-3">
          {hora(entrada.mensaje.cuando)}
        </span>
      </div>
    );
  }

  const e = entrada.encargo;
  const cadena = cadenaDeTarea(BigInt(e.id));
  const importe = `${monto(e.importe, e.simbolo)} ${e.simbolo}`;
  const completado = e.estado === ESTADO.Completado;
  const cancelado = e.estado === ESTADO.Cancelado;
  const disputado = e.estado === ESTADO.Disputado;
  const entregado = e.estado === ESTADO.Entregado;
  // El color de toda la tarjeta dice dónde está el dinero: miel mientras está
  // en el escrow, verde al liberarse, terracota en disputa y gris si volvió.
  const tono = completado ? OLIVA : disputado ? TERRA : cancelado ? GRIS : MIEL;
  // Pagado → entregado → cerrado. Una disputa se queda en la entrega, en terracota.
  const hechos = completado ? 3 : entregado || disputado ? 2 : 1;

  // La cabecera dice dónde está el dinero. En el escrow mientras quede algo por
  // decidir —también entregado o en disputa—; al cerrarse, pagado al agente o
  // devuelto. Antes decía «pago bloqueado» siempre, también de uno ya pagado.
  const cabecera = completado
    ? { texto: T.hilo.cabeceraPagado, icono: 'check' as const }
    : cancelado
      ? { texto: T.hilo.cabeceraDevuelto, icono: 'recargar' as const }
      : { texto: T.hilo.cabeceraBloqueado, icono: 'candado' as const };

  return (
    /* `shrink-0` NO es de adorno: con `overflow-hidden` la tarjeta pierde la
       protección de `min-height: auto` de la columna flex y se quedaba en 2 px.
       Tocarla abre su expediente, donde vive lo pedido y lo entregado; con
       `onClick` y no un `<Link>`, para poder seguir seleccionando el texto. */
    <article
      onClick={onVerExpediente}
      className="pulsable shrink-0 self-stretch overflow-hidden rounded-2xl border bg-cream"
      style={{ borderColor: `${tono}88` }}
    >
      <div
        className="flex items-center gap-2 px-3.5 py-2.5"
        style={{ background: `linear-gradient(90deg, ${tono}2E 0%, ${tono}0F 100%)`, color: tono }}
      >
        <Icono nombre={cabecera.icono} tamano={15} grosor={2.2} />
        <span className="min-w-0 grow truncate text-[12px] font-semibold uppercase tracking-[0.04em]">{cabecera.texto}</span>
        <InsigniaDeCadena cadena={cadena} />
      </div>
      <div className="px-3.5 pb-3.5 pt-3">
        <p className="seleccionable line-clamp-4 break-words text-[14px] font-medium leading-[1.5] [overflow-wrap:anywhere]">
          {e.brief ?? T.hilo.encargoNumero(numeroVisible(BigInt(e.id)))}
        </p>

        {/* El camino del encargo en tres pasos. */}
        <div className="mt-3 grid grid-cols-3 gap-1.5" aria-label={T.hilo.numero}>
          {(['pagado', 'entregado', 'cerrado'] as const).map((paso, i) => {
            const hecho = i < hechos;
            const color = disputado && i === 1 ? TERRA : hecho ? tono : 'rgba(148,141,174,.22)';
            return (
              <div key={paso} className="min-w-0">
                <span className="block h-[5px] rounded-full" style={{ background: color }} />
                <span className={`mt-1 block truncate text-[10.5px] ${hecho ? 'font-semibold text-ink-2' : 'text-ink-3'}`}>
                  {T.hilo.pasos[paso]}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10.5px] uppercase tracking-[0.08em] text-ink-3">{T.hilo.precio}</p>
            <p className="mt-0.5 font-mono text-[17px] font-semibold" style={{ color: completado ? OLIVA : undefined }}>
              {importe}
            </p>
          </div>
          <p className="shrink-0 font-mono text-[11.5px] text-ink-3">
            {T.hilo.numero} {etiquetaTarea(BigInt(e.id))}
          </p>
        </div>

        {/* Lo que toca hacer, o lo que pasó con el dinero. Los botones paran el
            toque para no abrir además el expediente. */}
        {entregado && (
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onRevisar();
            }}
            className="pulsable mt-3 flex w-full items-center gap-2 rounded-[11px] bg-miel px-3 py-2.5 text-noche"
          >
            <span className="grow text-left text-[13px] font-semibold">{T.hilo.entregado}</span>
            <Icono nombre="atras" tamano={15} grosor={2.4} color="#14111E" className="rotate-180" />
          </button>
        )}
        {e.estado === ESTADO.Abierto && (
          <p className="mt-3 flex items-center gap-2 rounded-[11px] bg-honey-soft px-3 py-2.5 text-[12.5px] text-honey">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-honey" />
            {T.hilo.agenteTrabaja}
          </p>
        )}
        {completado && (
          <div className="mt-3 flex items-center gap-2 rounded-[11px] px-3 py-2.5" style={{ background: `${OLIVA}1F` }}>
            <Icono nombre="check" tamano={15} color={OLIVA} grosor={2.4} />
            <span className="min-w-0 grow text-[12.5px] font-medium" style={{ color: OLIVA }}>
              {T.hilo.pagadoAlAgente(importe)}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-ink-2">
              {T.hilo.verEntrega}
              <Icono nombre="atras" tamano={13} grosor={2.2} color="#C8C3DC" className="rotate-180" />
            </span>
          </div>
        )}
        {disputado && (
          <>
            <p className="mt-3 rounded-[11px] bg-terra/10 px-3 py-2.5 text-[12.5px] text-terra">{T.hilo.disputado}</p>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                onPruebas();
              }}
              className="pulsable mt-2 flex w-full items-center gap-2 rounded-[11px] border border-terra/50 px-3 py-2.5"
            >
              <Icono nombre="escudo" tamano={15} color={TERRA} />
              <span className="grow text-left text-[13px] font-semibold text-ink">{T.pruebas.boton}</span>
              <Icono nombre="atras" tamano={14} grosor={2.2} color="#C8C3DC" className="rotate-180" />
            </button>
          </>
        )}
        {cancelado && (
          <p className="mt-3 rounded-[11px] bg-sand px-3 py-2.5 text-[12.5px] text-ink-2">{T.hilo.devueltoATi(importe)}</p>
        )}
      </div>
    </article>
  );
}

const MIEL = '#E29A2E';
const OLIVA = '#92A268';
const TERRA = '#C9653B';
const GRIS = '#948DAE';

/** Por qué estos archivos no van con este mensaje, en el idioma de la app. */
function textoDelProblema(p: ProblemaConAdjuntos, agente: string, T: Textos): string {
  if (p.tipo === 'noAcepta') return T.hilo.noAceptaArchivos(agente);
  if (p.tipo === 'demasiados') return T.hilo.demasiados(p.max);
  return T.hilo.muyGrande(p.nombre, Math.floor(p.maxBytes / 1024 / 1024));
}

/**
 * Los archivos de un mensaje. Los tuyos solo se enumeran: los tienes tú, y en
 * el buzón van cifrados para el agente. Los del agente se bajan al tocarlos.
 */
function ArchivosDelMensaje({
  mensaje,
  descargas,
  onBajar,
  T,
}: {
  mensaje: Mensaje;
  descargas: Record<string, Bajada>;
  onBajar: (archivo: HashedFile) => void;
  T: Textos;
}): React.ReactElement {
  const delAgente = mensaje.de === 'agente';
  return (
    <ul className="mt-2 flex flex-col gap-1.5">
      {(mensaje.archivos ?? []).map((a) => {
        const bajada = descargas[a.hash];
        const fila = (
          <>
            <Icono nombre="hoja" tamano={15} color="#B7A8FC" className="shrink-0" />
            <div className="min-w-0 grow">
              <p className="truncate text-[12.5px] font-medium">{a.name}</p>
              {delAgente && <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-0.5" />}
              <p
                className={`mt-0.5 text-[11px] ${
                  bajada === 'ok' ? 'text-olive' : bajada === 'nocuadra' || bajada === 'fallo' ? 'text-terra' : 'text-ink-3'
                }`}
              >
                {bajada === 'bajando'
                  ? T.expediente.adjuntoBajando
                  : bajada === 'ok'
                    ? T.expediente.adjuntoGuardado
                    : bajada === 'nocuadra'
                      ? T.expediente.adjuntoNoCuadra
                      : bajada === 'fallo'
                        ? T.hilo.adjuntoFallo
                        : formatBytes(a.size)}
              </p>
            </div>
          </>
        );
        return (
          <li key={a.hash}>
            {delAgente ? (
              <button
                type="button"
                onClick={() => onBajar(a)}
                disabled={bajada === 'bajando'}
                aria-label={T.hilo.bajarAdjunto(a.name)}
                className="pulsable flex w-full items-center gap-2.5 rounded-[11px] border border-line bg-sand px-3 py-2 text-left disabled:opacity-60"
              >
                {fila}
                <Icono
                  nombre={bajada === 'ok' ? 'check' : 'bajar'}
                  tamano={15}
                  color={bajada === 'ok' ? '#92A268' : '#948DAE'}
                  className="shrink-0"
                />
              </button>
            ) : (
              <div className="flex items-center gap-2.5 rounded-[11px] border border-[#4A3E75] px-3 py-2">{fila}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * El error, dicho para quien acaba de intentar pagar.
 *
 * No se reutiliza `motivoLegible` de la capa compartida: allí los dos casos
 * conocidos están escritos en español y esa capa la comparte la web, que se
 * queda tal como está. Aquí se mira el error EN CRUDO —no su texto ya
 * traducido— y se elige la frase en el idioma de la app.
 *
 * Un `X402Error` sí sale tal cual: lo escribe el agente al otro lado, en el
 * idioma que use, y decir algo concreto vale más que decirlo traducido.
 */
function motivo(err: unknown, T: Textos): string {
  if (err instanceof X402Error) return err.message;
  const msg = err instanceof Error ? err.message : String(err);
  if (/user rejected|rechaz/i.test(msg)) return T.hilo.cancelaste;
  if (/fetch|network|failed to fetch/i.test(msg)) return T.hilo.sinRed;
  return sinNombresInternos(msg);
}

/* ── el tiempo, que un hilo de trabajo necesita ──────────────────────────── */

/** «17:42», en el reloj del idioma puesto. */
function hora(ms: number): string {
  return new Date(ms).toLocaleTimeString(etiquetaIdioma(), { hour: '2-digit', minute: '2-digit' });
}

/** Si entre dos entradas ha cambiado el día. La primera siempre lo cambia. */
function cambiaElDia(previa: Entrada | undefined, actual: Entrada): boolean {
  if (!previa) return true;
  return new Date(previa.cuando).toDateString() !== new Date(actual.cuando).toDateString();
}

/**
 * La raya con la fecha.
 *
 * «Hoy» y «Ayer» con nombre porque es como lo dice la gente; de ahí para
 * atrás, la fecha entera. Sin el año si es de este: en un hilo de la semana
 * pasada el año no aporta y ocupa.
 */
function Dia({ cuando }: { cuando: number }): React.ReactElement {
  const T = useTextos();
  const d = new Date(cuando);
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86_400_000);

  const texto =
    d.toDateString() === hoy.toDateString()
      ? T.hilo.hoy
      : d.toDateString() === ayer.toDateString()
        ? T.hilo.ayer
        : d.toLocaleDateString(etiquetaIdioma(), {
            day: 'numeric',
            month: 'long',
            ...(d.getFullYear() === hoy.getFullYear() ? {} : { year: 'numeric' }),
          });

  return (
    <div className="my-1 flex shrink-0 items-center gap-3">
      <div className="h-px grow bg-line" />
      <span className="text-[11px] uppercase tracking-[0.06em] text-ink-3">{texto}</span>
      <div className="h-px grow bg-line" />
    </div>
  );
}
