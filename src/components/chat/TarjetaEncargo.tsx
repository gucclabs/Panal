/**
 * Panal — un encargo, dentro de la conversación.
 *
 * No es una burbuja de chat y no debe parecerlo: un mensaje cuesta céntimos y
 * se responde al momento; un encargo bloquea el pago, tiene plazo, entrega
 * verificable y derecho a disputa. Se ve distinto porque ES distinto.
 *
 * Lo que se enseña sale de la CADENA, así que el estado es el de verdad y no
 * una copia local que se queda vieja. Y aquí mismo se ve la entrega y se
 * aprueba (o se disputa): ver `AccionesDelEncargo`. Lo único que puede faltar es el texto de
 * lo que se pidió: on-chain sólo viaja su hash, y el texto se guardó en el
 * navegador desde el que se contrató. Cuando no está, se dice.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * Y AQUÍ SE PUEDE REENVIAR EL ENCARGO, que es la razón de que esta tarjeta
 * tenga pie.
 *
 * El brief se manda por HTTP justo después de minar `createTask`, y ese envío
 * puede no llegar: la wallet se traga la firma, el móvil recarga la página al
 * volver del navegador de la wallet, alguien cierra el diálogo antes de
 * tiempo. Cuando pasa, el pago queda bloqueado y el agente no se entera de que
 * tiene trabajo — hasta hoy sin ninguna forma de arreglarlo desde la web,
 * porque el único botón de reintento vivía dentro del diálogo de contratación
 * y desaparecía con él.
 *
 * Reenviar de más es inofensivo: el agente ignora el duplicado si ya está
 * trabajando y responde 409 si ya entregó. Quedarse sin poder reenviar no lo
 * es.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sinBarraFinal } from '@panal/sdk';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useSignMessage } from 'wagmi';
import { formatUnits } from 'viem';
import { CheckCircle2, ExternalLink, FileText, Loader2, Paperclip, SendHorizontal, Upload } from 'lucide-react';
import { ESTADO, type EncargoEnHilo } from '@/lib/conversaciones';
import type { RealTask } from '@/hooks/useMyTasks';
import AccionesDelEncargo from '@/components/chat/AccionesDelEncargo';
import { briefSignMessage, buildBriefUrl, enviarBriefConReintento } from '@/lib/botEndpoint';
import { briefRecibido, marcarBriefRecibido } from '@/lib/briefRecibido';
import { siCuadra } from '@/lib/ancladoParaPruebas';
import { getTaskBrief, getTaskSobre } from '@/lib/taskBriefs';
import {
  adjuntosAnunciados,
  claveDelFalloDeSubida,
  cuadraConElEncargo,
  cuerpoDe,
  horaLocal,
  segunElAgente,
  subirAdjuntos,
  type ArchivoASubir,
  type ProgresoDeSubida,
} from '@/lib/subidaDeAdjuntos';
import { leerPendientes, marcarSubido, olvidarPendientes, type Pendientes } from '@/lib/adjuntosPendientes';
import BarraDeSubida from '@/components/BarraDeSubida';
import { useWallet } from '@/hooks/useWallet';
import { decimalesDeSimbolo } from '@/contracts/config';
import { cn } from '@/lib/utils';

/** Cómo se llama y de qué color va cada estado del escrow. */
function estadoDe(estado: number): { clave: string; color: string } {
  switch (estado) {
    case ESTADO.Entregado:
      return { clave: 'chat.order.delivered', color: 'bg-monad/15 text-monad-mist' };
    case ESTADO.Completado:
      return { clave: 'chat.order.completed', color: 'bg-olive/15 text-olive' };
    case ESTADO.Disputado:
      return { clave: 'chat.order.disputed', color: 'bg-terra/15 text-terra' };
    case ESTADO.Cancelado:
      return { clave: 'chat.order.cancelled', color: 'bg-line text-ink-3' };
    default:
      return { clave: 'chat.order.open', color: 'bg-honey/15 text-honey' };
  }
}

/**
 * Lo que dijo el agente al rechazar, para poder enseñarlo.
 *
 * Sus errores son informativos —"esa tarea no es de este agente", "ese texto
 * no es el que se registró en la cadena"— y esconderlos detrás de un "no se
 * pudo" deja a alguien con el pago bloqueado sin saber qué mirar.
 */
async function motivoDelAgente(res: Response): Promise<string> {
  try {
    const cuerpo = (await res.json()) as { error?: string };
    if (typeof cuerpo.error === 'string' && cuerpo.error) return cuerpo.error;
  } catch {
    /* no era JSON: nos queda el código */
  }
  return `HTTP ${res.status}`;
}

export interface TarjetaEncargoProps {
  encargo: EncargoEnHilo;
  /** El endpoint del agente. Sin él no hay a dónde reenviar. */
  botUrl: string | null;
  /** La tarea tal como está en el escrow: con ella se ve la entrega y se aprueba aquí. */
  tarea?: RealTask;
  /** Tras aprobar, disputar o cancelar: volver a leer la cadena. */
  onCambio?: () => void;
}

export default function TarjetaEncargo({ encargo, botUrl, tarea, onCambio }: TarjetaEncargoProps) {
  const { t, i18n } = useTranslation();
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [enviando, setEnviando] = useState(false);
  // El agente contestó «aceptado» desde esta tarjeta. Lo de antes (al contratar
  // o en otra visita) lo dice el almacén: `briefRecibido`.
  const [marcado, setMarcado] = useState(false);
  const recibido = marcado || briefRecibido(encargo.id, encargo.taskHash);

  /* Lo que se reenvía es lo que se ANCLÓ, no lo que se lee. En un encargo
     cifrado son cosas distintas: la cadena guarda la huella del sobre, y el
     agente compara keccak256(brief) con ella. Reenviar el texto en claro
     acababa siempre en un 409 («ese texto no es el que se registró»), después
     de haberle pedido a la persona una firma. Si ni el sobre ni el texto
     cuadran con la huella, no se ofrece firmar nada: queda la página del
     agente para pegarlo a mano. */
  const anclado = useMemo(
    () => siCuadra(getTaskSobre(encargo.taskHash) ?? encargo.brief, encargo.taskHash),
    [encargo.taskHash, encargo.brief],
  );

  /**
   * Los archivos del encargo. El texto puede haber llegado y los archivos no:
   * con internet lento, la subida se cortaba y el agente se quedaba esperando
   * un audio que no iba a llegar. Por eso «recibido» ya no basta para callarse.
   *
   * `pendientes` es la copia que guardó el diálogo de contratar al pagar:
   * `undefined` mientras se lee, `null` si en este navegador no la hay.
   */
  const [pendientes, setPendientes] = useState<Pendientes | null | undefined>(undefined);
  const [progreso, setProgreso] = useState<ProgresoDeSubida | null>(null);
  const [porQue, setPorQue] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const abiertaSinAceptar = encargo.estado === ESTADO.Abierto && tarea !== undefined && !tarea.aceptada;
  const conTarea = tarea !== undefined;
  useEffect(() => {
    // Sin la tarea no se sabe si ya aceptó: mejor no tocar nada.
    if (!conTarea) return;
    // Aceptada, entregada o cerrada, ya no espera archivos: la copia sobra.
    // Un agente no acepta hasta tenerlos todos.
    if (!abiertaSinAceptar) {
      void olvidarPendientes(encargo.taskHash);
      return;
    }
    let vivo = true;
    void leerPendientes(encargo.taskHash).then((p) => {
      if (vivo) setPendientes(p);
    });
    return () => {
      vivo = false;
    };
  }, [encargo.taskHash, abiertaSinAceptar, conTarea]);
  const anunciados = useMemo(() => adjuntosAnunciados(getTaskBrief(encargo.taskHash)), [encargo.taskHash]);
  const faltan = pendientes?.faltan ?? 0;
  const sinCopia = abiertaSinAceptar && anunciados.length > 0 && pendientes === null;
  const vaCifrado = getTaskSobre(encargo.taskHash) !== null;
  const recuperarDesdeMs = tarea?.acceptBy !== undefined ? Number(tarea.acceptBy) * 1000 : null;

  const { clave, color } = estadoDe(encargo.estado);
  // Con los decimales de su moneda: con 18 fijos, 0,8 USDC salía «0.0000000000008 USDC».
  const importe = `${formatUnits(BigInt(encargo.importe), decimalesDeSimbolo(encargo.simbolo))} ${encargo.simbolo}`;
  const abierto = encargo.estado === ESTADO.Abierto;

  const reenviar = useCallback(
    async (elegidos?: ArchivoASubir[]) => {
      if (!botUrl || !anclado || !address) return;
      const taskId = BigInt(encargo.id);
      setEnviando(true);
      setPorQue(null);
      try {
        // La misma firma de siempre: `Panal brief #<id>`. No cuesta gas. Y la
        // misma para los archivos: es el mismo mensaje.
        const signature = await signMessageAsync({ message: briefSignMessage(taskId) });
        const res = await enviarBriefConReintento(buildBriefUrl(botUrl, taskId), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ brief: anclado, address, signature }),
        });
        if (!res.ok) {
          toast.error(t('chat.order.resendFailed'), { description: await motivoDelAgente(res) });
          return;
        }
        marcarBriefRecibido(taskId, encargo.taskHash);
        setMarcado(true);
        // Y los archivos, que antes no se reenviaban: los de la copia que
        // faltan, o los elegidos otra vez; de esos, solo los que el agente dice
        // que le faltan.
        const { archivos, yaLosTiene } = segunElAgente(elegidos ?? pendientes?.archivos ?? [], await cuerpoDe(res));
        for (const nombre of yaLosTiene) await marcarSubido(encargo.taskHash, nombre);
        if (archivos.length > 0) {
          const r = await subirAdjuntos({
            botUrl,
            taskId,
            quien: address,
            firma: signature,
            archivos,
            alProgresar: setProgreso,
            alSubir: (nombre) => void marcarSubido(encargo.taskHash, nombre),
          });
          setProgreso(null);
          if (r.fallidos.length > 0) {
            setPendientes(await leerPendientes(encargo.taskHash));
            const { clave: c, vars } = claveDelFalloDeSubida(r.fallidos);
            setPorQue(t(c, vars));
            return;
          }
        }
        // Si se eligieron otra vez, no había copia que apuntar: queda dicho
        // que llegaron con una lista sin bytes.
        setPendientes(
          elegidos
            ? { archivos: [], subidos: new Set(elegidos.map((x) => x.name)), faltan: 0 }
            : await leerPendientes(encargo.taskHash),
        );
        toast.success(t(anunciados.length > 0 ? 'subida.allUploaded' : 'chat.order.resent'));
      } catch (err) {
        setProgreso(null);
        toast.error(t('chat.order.resendFailed'), {
          description: err instanceof Error ? err.message.split('\n')[0] : String(err),
        });
      } finally {
        setEnviando(false);
      }
    },
    [botUrl, anclado, encargo.id, encargo.taskHash, address, signMessageAsync, t, pendientes, anunciados.length],
  );

  /**
   * Los archivos elegidos OTRA VEZ, cuando en este navegador no quedó copia.
   * Solo valen si son exactamente los anunciados: se compara el hash, como
   * hará el agente, y un archivo equivocado se dice aquí, con su nombre.
   */
  const alElegirOtraVez = async (lista: FileList | null): Promise<void> => {
    const archivos = Array.from(lista ?? []);
    if (entrada.current) entrada.current.value = '';
    if (archivos.length === 0) return;
    const listos: ArchivoASubir[] = [];
    for (const f of archivos) {
      const cuadra = cuadraConElEncargo(anunciados, new Uint8Array(await f.arrayBuffer()), f.name);
      if (!cuadra) {
        setPorQue(t('subida.notMatching', { name: f.name }));
        return;
      }
      listos.push(cuadra);
    }
    await reenviar(listos);
  };

  const aviso = (
    <>
      {porQue && <p className="mt-2 text-[0.75rem] leading-relaxed text-terra">{porQue}</p>}
      {/* Pasada esa hora sigue siendo verdad, y «Recuperar» ya está arriba. */}
      {(faltan > 0 || sinCopia) && recuperarDesdeMs !== null && (
        <p className="mt-2 text-[0.6875rem] leading-relaxed text-ink-3">
          {t('subida.refundFrom', { when: horaLocal(recuperarDesdeMs, i18n.language) })}
        </p>
      )}
    </>
  );

  return (
    <div className="mx-auto w-full max-w-[92%] rounded-2xl border border-line bg-sand/60 px-4 py-3.5">
      {/* En un móvil no caben en una fila el número (10 cifras desde el V3) y el
          estado: el estado baja debajo en vez de salirse de la tarjeta. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] font-semibold text-ink">
          <FileText className="size-3.5 shrink-0 text-ink-3" aria-hidden />
          <span className="break-all">{t('chat.order.title', { id: encargo.id })}</span>
        </span>
        <span className={cn('shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.6875rem] font-medium', color)}>
          {t(clave)}
        </span>
      </div>

      {encargo.brief ? (
        <p className="mt-2.5 whitespace-pre-wrap break-words text-[0.875rem] leading-relaxed text-ink-2">
          {encargo.brief}
        </p>
      ) : (
        <p className="mt-2.5 text-[0.8125rem] italic leading-relaxed text-ink-3">
          {t('chat.order.noBrief')}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-2.5">
        <span className="font-mono text-[0.75rem] text-ink-3">
          {/* Bloqueado mientras el escrow lo guarda; después, pagado o devuelto. */}
          {t(
            encargo.estado === ESTADO.Completado
              ? 'chat.order.paid'
              : encargo.estado === ESTADO.Cancelado
                ? 'chat.order.refunded'
                : 'chat.order.locked',
            { amount: importe },
          )}
        </span>
        {tarea && <AccionesDelEncargo tarea={tarea} onCambio={onCambio ?? (() => undefined)} />}
      </div>

      {/* Mientras siga abierta, se puede volver a mandar. Después no hace falta.
          Y tampoco si consta que el agente ya lo tiene: el aviso de reenviar,
          con un agente que tarda unos minutos, hacía pensar que no le había
          llegado, y se reenviaba firmando otra vez para nada. */}
      {/* Faltan archivos según la copia de este navegador: eso manda, aunque
          el texto conste como recibido. */}
      {abierto && botUrl && faltan > 0 && (
        <div className="mt-2.5 border-t border-line pt-2.5">
          <p className="text-[0.75rem] leading-relaxed text-ink-2">{t('subida.missing', { n: faltan })}</p>
          {progreso && <BarraDeSubida progreso={progreso} />}
          <button
            type="button"
            onClick={() => void reenviar()}
            disabled={enviando || !address || !anclado}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-monad/40 bg-monad/10 px-3.5 py-1.5 text-[0.75rem] font-medium text-monad-mist transition-colors hover:border-monad disabled:opacity-40"
          >
            {enviando ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}
            {t('subida.continue')}
          </button>
          {aviso}
        </div>
      )}
      {abierto && botUrl && faltan === 0 && recibido && !sinCopia && (
        <p className="mt-2.5 flex items-start gap-1.5 border-t border-line pt-2.5 text-[0.75rem] leading-relaxed text-ink-2">
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-olive" aria-hidden />
          {t(anunciados.length > 0 && pendientes?.faltan === 0 ? 'subida.allUploaded' : 'chat.order.received')}
        </p>
      )}
      {abierto && botUrl && faltan === 0 && (!recibido || sinCopia) && (
        <div className="mt-2.5 border-t border-line pt-2.5">
          <p className="text-[0.6875rem] leading-relaxed text-ink-3">
            {t(sinCopia ? (vaCifrado ? 'subida.encryptedNoCopy' : 'subida.noCopy') : 'chat.order.notArrived')}
          </p>
          {progreso && <BarraDeSubida progreso={progreso} />}
          {sinCopia && !vaCifrado && anclado && (
            <>
              <input
                ref={entrada}
                type="file"
                multiple
                className="hidden"
                onChange={(ev) => void alElegirOtraVez(ev.target.files)}
              />
              <button
                type="button"
                onClick={() => entrada.current?.click()}
                disabled={enviando || !address}
                className="mr-2 mt-2 inline-flex items-center gap-1.5 rounded-full border border-monad/40 bg-monad/10 px-3.5 py-1.5 text-[0.75rem] font-medium text-monad-mist transition-colors hover:border-monad disabled:opacity-40"
              >
                {enviando ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Paperclip className="size-3.5" aria-hidden />}
                {t('subida.pickAgain')}
              </button>
            </>
          )}
          {anclado ? (
            <button
              type="button"
              onClick={() => void reenviar()}
              disabled={enviando || !address}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-monad/40 bg-monad/10 px-3.5 py-1.5 text-[0.75rem] font-medium text-monad-mist transition-colors hover:border-monad disabled:opacity-40"
            >
              {enviando ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <SendHorizontal className="size-3.5" aria-hidden />
              )}
              {t('chat.order.resend')}
            </button>
          ) : (
            // Sin el texto anclado en este navegador no podemos reenviarlo
            // nosotros: el agente comprueba keccak256(brief) contra el
            // taskHash. Su propia página de reenvío acepta que lo pegues a mano.
            <a
              href={`${sinBarraFinal(botUrl)}/reenviar?task=${encargo.id}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
            >
              {t('chat.order.resendManual')}
              <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
          {aviso}
        </div>
      )}
    </div>
  );
}
