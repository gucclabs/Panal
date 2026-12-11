import AvisoDeTexto from './AvisoDeTexto';
import { useEffect, useState } from 'react';
import { useSignMessage, useWaitForTransactionReceipt, useWriteContract } from 'wagmi';
import { keccak256, toBytes, type Address } from 'viem';
import { parseAttachmentsManifest, parseLargeAttachmentsManifest, stripFilesManifest } from '@panal/sdk';
import { cadenaDeTarea, simboloEn } from '@/contracts/config';
import { useEnSuCadena } from '~/lib/enSuCadena';
import { useWallet } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import { llamadaDeEscrow, numeroVisible, quePuede } from '@/lib/escrow';
import { cabecerasFirma, esBuzon } from '@/lib/botEndpoint';
import { miClave } from '@/lib/cifrado';
import { MAX_ADJUNTO_BYTES, MAX_ADJUNTOS, describirArchivo, tamanoLegible, type Adjunto } from '@/lib/adjuntos';
import { bajarArchivoDelEncargo, entregarEnBuzon, leerLoPedido, type LoPedido } from '@/lib/entregaDeEncargo';
import {
  ErrorDeArchivoGrande,
  GrandesSinClave,
  MAX_GRANDE_BYTES,
  bajadorDeGrande,
  esArchivoGrande,
  grandeDe,
  urlDeGrande,
  type Grande,
  type ProgresoDeArchivoGrande,
} from '@/lib/archivosGrandes';
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import AvisoEjecutable from '~/componentes/AvisoEjecutable';
import { guardarArchivo } from '~/lib/copia';
import { NoSeEscribe, guardarArchivoGrande, textoDelFallo } from '~/lib/guardarGrande';
import { monto } from '~/lib/formato';
import type { TareaDeAgente } from '~/lib/agentes';
import { tostar, useAvisoDeRecibo } from '~/lib/tostada';
import { useIdioma, useTextos } from '~/i18n/idiomas';

/**
 * Un encargo para quien trabaja: leer lo que le piden, aceptarlo, entregarlo
 * o rechazarlo.
 *
 * Leer y entregar, para quien recibe en el buzón de Panal —una persona dada de
 * alta en la app o por un trato—: un agente con su propio bot lee y entrega
 * desde su bot, y aquí solo acepta o rechaza. El cifrado es el de la web, con
 * el mismo código (`@/lib/entregaDeEncargo`).
 *
 * Leer pide una firma, y por eso va con un botón y no al abrir la hoja: una
 * ventana de firma que salta sola por mirar un encargo enseña a firmar sin leer.
 *
 * Entregar va en dos pasos y en este orden: primero el buzón, luego la cadena.
 * Si el buzón falla no se ha anclado nada y se puede reintentar; al revés,
 * quien pagó tendría una entrega anclada que no puede bajarse.
 */
type Pedido =
  | { estado: 'sinLeer' }
  | { estado: 'leyendo' }
  | { estado: 'error' }
  | ({ estado: 'leido' } & LoPedido);

export type Accion = 'aceptar' | 'entregar' | 'rechazar';

export default function HojaEntregar({
  tarea,
  botUrl,
  onCerrar,
  onHecho,
}: {
  tarea: TareaDeAgente;
  /** El buzón de quien trabaja; `null` (o un bot propio) si no recibe en el de Panal. */
  botUrl: string | null;
  onCerrar: () => void;
  /** Confirmado en la cadena: qué se firmó, para que el panel lo apunte ya. */
  onHecho: (hecho: Accion) => void;
}): React.ReactElement {
  const T = useTextos();
  const E = T.entregar;
  const idioma = useIdioma();
  const ahoraS = useAhora();
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync, data: hash, isPending, reset } = useWriteContract();
  // Se firma en la cadena del encargo: Base, si es de un trato de Base.
  const cadena = cadenaDeTarea(tarea.id);
  const recibo = useWaitForTransactionReceipt({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);
  const enSuCadena = useEnSuCadena();

  const [pedido, setPedido] = useState<Pedido>({ estado: 'sinLeer' });
  const [bajando, setBajando] = useState<string | null>(null);
  /** Cuánto va la bajada de un adjunto grande (0 a 1). */
  const [avanceBajada, setAvanceBajada] = useState<number | null>(null);
  const [texto, setTexto] = useState('');
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  /** Los de más de 25 MB: no se leen al elegirlos, se cifran y suben a trozos al entregar. */
  const [grandes, setGrandes] = useState<Grande[]>([]);
  const [progreso, setProgreso] = useState<{ nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [rechazando, setRechazando] = useState(false);

  const yo = address as Address;
  const buzon = esBuzon(botUrl) ? botUrl : null;
  const firmar = (message: string) => signMessageAsync({ message });
  const puede = quePuede(tarea, ahoraS);
  const trabajando = subiendo || isPending || recibo.isLoading;
  const simbolo = simboloEn(tarea.currency, cadena);
  const cuando = (s: bigint) => new Intl.DateTimeFormat(idioma, { dateStyle: 'medium', timeStyle: 'short' }).format(Number(s) * 1000);

  // Confirmado en la cadena: el panel vuelve a leer y la hoja se cierra.
  useEffect(() => {
    if (recibo.isSuccess && accion) onHecho(accion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  const leer = async (): Promise<void> => {
    if (!buzon) return;
    setPedido({ estado: 'leyendo' });
    try {
      setPedido({ estado: 'leido', ...(await leerLoPedido({ botUrl: buzon, taskId: tarea.id, yo, firmar })) });
    } catch {
      setPedido({ estado: 'error' });
    }
  };

  const bajar = async (archivo: { name: string; size: number; hash: string; mime?: string }): Promise<void> => {
    if (pedido.estado !== 'leido' || !buzon) return;
    setBajando(archivo.hash);
    try {
      const bytes = await bajarArchivoDelEncargo({
        botUrl: buzon,
        taskId: tarea.id,
        archivo,
        cifrado: pedido.cifrado,
        cred: pedido.cred,
        yo,
        firmar,
      });
      // `guardarArchivo` lo revisa antes de guardarlo: lo que manda otro puede ser una trampa.
      const r = await guardarArchivo(archivo.name, new Blob([bytes], { type: archivo.mime || 'application/octet-stream' }));
      if (!r.ok && !r.cancelado) tostar({ texto: E.archivoNoBaja(archivo.name), tipo: 'error' });
    } catch {
      tostar({ texto: E.archivoNoBaja(archivo.name), tipo: 'error' });
    } finally {
      setBajando(null);
    }
  };

  /**
   * Un adjunto GRANDE del encargo (hasta 300 MB): de R2 a un archivo del
   * teléfono, a trozos y comprobado, con la misma firma con que se leyó el
   * encargo. Antes de ofrecerlo, `guardarArchivoGrande` lo revisa leyendo del disco.
   */
  const bajarGrande = async (archivo: { name: string; size: number; hash: string; mime?: string }): Promise<void> => {
    if (pedido.estado !== 'leido' || !buzon) return;
    const cred = pedido.cred;
    setBajando(archivo.hash);
    setAvanceBajada(0);
    try {
      const url = await urlDeGrande({
        base: buzon,
        taskId: tarea.id,
        hash: archivo.hash,
        para: 'adjunto',
        cabeceras: async () => cabecerasFirma(yo, cred.firma, cred.expira),
      });
      const clave = await miClave(yo, firmar);
      const bajar = bajadorDeGrande({ url, archivo, yo, secreta: clave, alProgresar: setAvanceBajada });
      const r = await guardarArchivoGrande({ nombre: archivo.name, mime: archivo.mime, bajar });
      if (!r.ok && !r.cancelado) tostar({ texto: r.porque ?? E.archivoNoBaja(archivo.name), tipo: 'error' });
    } catch (err) {
      tostar({
        texto: err instanceof ErrorDeArchivoGrande || err instanceof NoSeEscribe ? textoDelFallo(T, err) : E.archivoNoBaja(archivo.name),
        tipo: 'error',
      });
    } finally {
      setBajando(null);
      setAvanceBajada(null);
    }
  };

  /**
   * Lo pequeño se lee entero aquí; lo de más de 25 MB (hasta 300 MB) solo se
   * apunta, y se cifra y se sube a trozos al entregar. Lo que pasa de los
   * topes ni se añade.
   */
  const anadir = async (lista: FileList | null): Promise<void> => {
    if (!lista?.length) return;
    setAviso(null);
    const nuevos: Adjunto[] = [];
    const nuevosGrandes: Grande[] = [];
    for (const f of Array.from(lista)) {
      if (adjuntos.length + grandes.length + nuevos.length + nuevosGrandes.length >= MAX_ADJUNTOS) {
        setAviso(T.hilo.demasiados(MAX_ADJUNTOS));
        break;
      }
      if (f.size > MAX_GRANDE_BYTES) {
        setAviso(T.grandes.demasiadoGrande(f.name));
        continue;
      }
      if (esArchivoGrande(f.size)) {
        try {
          const g = grandeDe(f);
          const repetido = (b: Grande) => b.name === g.name && b.size === g.size;
          if (!grandes.some(repetido) && !nuevosGrandes.some(repetido)) nuevosGrandes.push(g);
        } catch {
          setAviso(T.hilo.noSeLee(f.name));
        }
        continue;
      }
      if (f.size > MAX_ADJUNTO_BYTES) {
        setAviso(T.hilo.muyGrande(f.name, Math.floor(MAX_ADJUNTO_BYTES / 1024 / 1024)));
        continue;
      }
      try {
        const a = await describirArchivo(f);
        // Uno de Drive que aún no está en el teléfono tiene nombre pero no se deja leer.
        if (a.size === 0) throw new Error('vacío');
        if (!adjuntos.some((b) => b.hash === a.hash) && !nuevos.some((b) => b.hash === a.hash)) nuevos.push(a);
      } catch {
        setAviso(T.hilo.noSeLee(f.name));
      }
    }
    setAdjuntos((a) => [...a, ...nuevos]);
    setGrandes((g) => [...g, ...nuevosGrandes]);
  };

  const firmarEnCadena = (a: Accion, ll: ReturnType<typeof llamadaDeEscrow>): void => {
    setAccion(a);
    reset();
    // `llamadaDeEscrow` ya lleva el escrow y la cadena del encargo. Un rechazo
    // o un fallo de la firma queda en el estado de wagmi, como antes.
    void enSuCadena(cadena, () => writeContractAsync(ll as never)).catch(() => undefined);
  };

  const entregar = async (): Promise<void> => {
    if (!buzon || (!texto.trim() && adjuntos.length === 0 && grandes.length === 0)) return;
    setAviso(null);
    setSubiendo(true);
    let anclado: string;
    try {
      // UNA firma para los archivos y el texto, cifrados para quien pagó si
      // publicó su clave, con el manifiesto dentro de lo que se ancla. Los
      // grandes, a R2 por partes; si la subida dura más que la firma, se pide
      // otra a mitad.
      anclado = await entregarEnBuzon({
        botUrl: buzon,
        taskId: tarea.id,
        cliente: tarea.client,
        yo,
        texto: texto.trim(),
        adjuntos,
        grandes,
        alProgresar: setProgreso,
        firmar,
      });
    } catch (err) {
      const deGrandes = err instanceof GrandesSinClave || err instanceof ErrorDeArchivoGrande;
      setAviso(deGrandes ? textoDelFallo(T, err) : E.buzonFallo);
      setSubiendo(false);
      setProgreso(null);
      return;
    }
    setSubiendo(false);
    setProgreso(null);
    firmarEnCadena('entregar', llamadaDeEscrow(tarea.id, { tipo: 'entregar', resultHash: keccak256(toBytes(anclado)) }));
  };

  const textoDelBoton = (a: Accion, normal: string): string =>
    accion === a && (isPending || recibo.isLoading) ? E.firmando : normal;

  if (rechazando) {
    return (
      <Hoja abierta titulo={E.rechazarTitulo} onCerrar={() => setRechazando(false)} bloqueada={trabajando}>
        <p className="mt-1.5 text-[13.5px] leading-[1.55] text-ink-2">
          {E.rechazarTexto(monto(tarea.amountWei, simbolo), simbolo)}
        </p>
        <div className="mt-[18px] flex gap-2.5 pb-1">
          <div className="grow">
            <Boton variante="secundario" onClick={() => setRechazando(false)} disabled={trabajando}>
              {T.comun.ahoraNo}
            </Boton>
          </div>
          <div className="grow-[1.4]">
            <Boton
              variante="peligro"
              onClick={() => firmarEnCadena('rechazar', llamadaDeEscrow(tarea.id, { tipo: 'rechazar' }))}
              disabled={trabajando}
            >
              {textoDelBoton('rechazar', E.rechazar)}
            </Boton>
          </div>
        </div>
      </Hoja>
    );
  }

  const archivos = pedido.estado === 'leido' && pedido.texto ? parseAttachmentsManifest(pedido.texto) : [];
  // Los grandes del encargo (`[panal-attach/2]`): solo existen cifrados, en R2.
  const archivosGrandes = pedido.estado === 'leido' && pedido.texto ? parseLargeAttachmentsManifest(pedido.texto) : [];
  const sinAceptar = tarea.version === 'v2_5' && puede.aceptar;

  return (
    <Hoja abierta titulo={E.titulo(numeroVisible(tarea.id))} onCerrar={onCerrar} bloqueada={trabajando}>
      <p className="mt-1 font-mono text-[13px] text-ink-2">
        {monto(tarea.amountWei, simbolo)} {simbolo} · {E.plazo(cuando(tarea.deadline))}
      </p>

      {/* Lo que le piden. Sin el buzón de Panal, lo lee y lo entrega su propio servidor. */}
      {!buzon ? (
        <Nota>{E.sinBuzon}</Nota>
      ) : (
      <div className="mt-3.5 rounded-[14px] border border-line px-4 py-3">
        <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{E.loQueTePiden}</p>
        {pedido.estado === 'leido' ? (
          pedido.texto === null ? (
            <p className="mt-1.5 text-[13px] leading-[1.5] text-ink-3">{E.nadaEnBuzon}</p>
          ) : (
            <>
              <p className="seleccionable mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-[1.5] text-ink-2">
                {stripFilesManifest(pedido.texto)}
              </p>
              {/* El texto de un desconocido que ya ha pagado: también se revisa. */}
              <AvisoDeTexto texto={stripFilesManifest(pedido.texto)} T={T} />
              {pedido.cifrado && (
                <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ink-3">
                  <Icono nombre="candado" tamano={13} color="#948DAE" />
                  {E.cifrado}
                </p>
              )}
              {archivos.map((a) => (
                <div key={a.hash} className="mt-2">
                  <button
                    type="button"
                    onClick={() => void bajar(a)}
                    disabled={bajando !== null}
                    className="pulsable flex w-full items-center gap-2 rounded-[10px] border border-line px-3 py-2 text-left disabled:opacity-50"
                  >
                    <Icono nombre={bajando === a.hash ? 'reloj' : 'bajar'} tamano={14} color="#B7A8FC" className="shrink-0" />
                    <span className="min-w-0 grow truncate text-[12.5px]">{a.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(a.size)}</span>
                  </button>
                  <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                </div>
              ))}
              {archivosGrandes.map((a) => (
                <div key={a.hash} className="mt-2">
                  <button
                    type="button"
                    onClick={() => void bajarGrande(a)}
                    disabled={bajando !== null}
                    className="pulsable flex w-full items-center gap-2 rounded-[10px] border border-line px-3 py-2 text-left disabled:opacity-50"
                  >
                    <Icono nombre={bajando === a.hash ? 'reloj' : 'candado'} tamano={14} color="#92A268" className="shrink-0" />
                    <span className="min-w-0 grow truncate text-[12.5px]">{a.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-ink-3">
                      {bajando === a.hash && avanceBajada !== null ? `${Math.floor(avanceBajada * 100)} %` : tamanoLegible(a.size)}
                    </span>
                  </button>
                  <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-1 px-1" />
                </div>
              ))}
            </>
          )
        ) : (
          <>
            <p className="mt-1.5 text-[12.5px] leading-[1.5] text-ink-3">
              {pedido.estado === 'error' ? E.leerFallo : E.leerPie}
            </p>
            <button
              type="button"
              onClick={() => void leer()}
              disabled={pedido.estado === 'leyendo'}
              className="pulsable mt-2.5 w-full rounded-full border border-honey py-2.5 text-[13.5px] font-semibold text-honey disabled:opacity-50"
            >
              {pedido.estado === 'leyendo' ? E.leyendo : E.leer}
            </button>
          </>
        )}
      </div>
      )}

      {sinAceptar && <Nota tono="miel">{E.aceptarNota}</Nota>}

      {sinAceptar && (
        <div className="mt-3.5">
          <Boton
            onClick={() => firmarEnCadena('aceptar', llamadaDeEscrow(tarea.id, { tipo: 'aceptar' }))}
            disabled={trabajando}
          >
            {textoDelBoton('aceptar', E.aceptar)}
          </Boton>
        </div>
      )}

      {buzon && puede.entregar && (
        <div className="mt-4">
          <p className="text-[13.5px] font-semibold">{E.entregarTitulo}</p>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={E.textoHueco}
            disabled={trabajando}
            className="mt-2 min-h-[110px] w-full rounded-[11px] border border-line bg-sand px-3 py-2.5 text-[13.5px] leading-[1.5] text-ink outline-none placeholder:text-ink-3 focus:border-honey"
          />
          {adjuntos.map((a) => (
            <div key={a.hash} className="mt-2 flex items-center gap-2 rounded-[10px] border border-line px-3 py-2">
              <Icono nombre="hoja" tamano={14} color="#948DAE" className="shrink-0" />
              <span className="min-w-0 grow truncate text-[12.5px]">{a.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(a.size)}</span>
              <button
                type="button"
                onClick={() => setAdjuntos((l) => l.filter((b) => b.hash !== a.hash))}
                disabled={trabajando}
                aria-label={E.quitarArchivo}
                className="pulsable -mr-1 flex h-7 w-7 shrink-0 items-center justify-center"
              >
                <Icono nombre="cerrar" tamano={13} color="#948DAE" />
              </button>
            </div>
          ))}
          {grandes.map((g) => (
            <div key={`${g.name}-${g.size}`} className="mt-2 flex items-center gap-2 rounded-[10px] border border-line px-3 py-2">
              <Icono nombre="candado" tamano={14} color="#92A268" className="shrink-0" />
              <div className="min-w-0 grow">
                <p className="truncate text-[12.5px]">{g.name}</p>
                <p className="text-[10.5px] text-olive">{T.grandes.etiqueta}</p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(g.size)}</span>
              <button
                type="button"
                onClick={() => setGrandes((l) => l.filter((b) => b !== g))}
                disabled={trabajando}
                aria-label={E.quitarArchivo}
                className="pulsable -mr-1 flex h-7 w-7 shrink-0 items-center justify-center"
              >
                <Icono nombre="cerrar" tamano={13} color="#948DAE" />
              </button>
            </div>
          ))}
          {grandes.length > 0 && <p className="mt-2 text-[11.5px] leading-[1.45] text-ink-3">{T.grandes.notaEntrega}</p>}
          {adjuntos.length + grandes.length < MAX_ADJUNTOS && (
            <label className="pulsable mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-full border border-dashed border-line py-2.5 text-[13px] text-ink-2">
              <Icono nombre="mas" tamano={14} color="#948DAE" />
              {T.hilo.adjuntar}
              <input
                type="file"
                multiple
                hidden
                disabled={trabajando}
                onChange={(e) => {
                  void anadir(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          )}
          {progreso && (
            <p className="mt-2 break-words text-[12px] text-ink-2" aria-live="polite">
              {progreso.fase === 'comprobando'
                ? T.grandes.comprobando(progreso.nombre)
                : T.grandes.subiendo(progreso.nombre, Math.floor(progreso.parte * 100))}
            </p>
          )}
          {aviso && <p className="mt-2 text-[12px] text-terra">{aviso}</p>}
          <Nota>{E.entregarNota}</Nota>
          <div className="mt-3.5">
            <Boton
              onClick={() => void entregar()}
              disabled={trabajando || (!texto.trim() && adjuntos.length === 0 && grandes.length === 0)}
            >
              {subiendo ? E.subiendo : textoDelBoton('entregar', E.entregar)}
            </Boton>
          </div>
        </div>
      )}

      {!sinAceptar && !(buzon && puede.entregar) && !puede.rechazar && <Nota>{E.nadaQueHacer}</Nota>}

      {puede.rechazar && (
        <button
          type="button"
          onClick={() => setRechazando(true)}
          disabled={trabajando}
          className="pulsable mt-3 w-full py-2 text-[12.5px] text-ink-3 underline underline-offset-2 disabled:opacity-50"
        >
          {E.rechazar}
        </button>
      )}
      <div className="pb-1" />
    </Hoja>
  );
}
