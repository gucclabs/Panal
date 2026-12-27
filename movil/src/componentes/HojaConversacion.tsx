/**
 * La conversación de un encargo, en la app. La misma que la del panel de la web
 * (`src/components/dashboard/ConversacionDelEncargo.tsx`) y sobre la misma
 * librería (`src/lib/conversacion.ts`): entre el cliente y quien trabaja, con
 * el dinero ya bloqueado, una firma que vale 14 minutos, cifrada si las dos
 * partes tienen clave, y los archivos que llegan pasan por la revisión antes
 * de guardarse (`guardarRecibido`).
 *
 * Cifrada, admite archivos de hasta 300 MB: se cifran y suben a trozos a R2
 * y se bajan directamente a un archivo del teléfono (`guardarArchivoGrande`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address } from 'viem';
import { useSignMessage } from 'wagmi';
import type { Destinatario } from '@panal/sdk';
import { useAlFinal } from '@/hooks/useAlFinal';
import { useWallet } from '@/hooks/useWallet';
import {
  abrirMensaje,
  bajadorDeGrandeDelChat,
  bajarArchivoDelChat,
  cifradoDeLaConversacion,
  credencialDeConversacion,
  enviarMensaje,
  leerConversacion,
  sigueValiendo,
  type ArchivoDelChat,
  type CredencialDeConversacion,
  type MensajeLegible,
  nombreParaVer,
} from '@/lib/conversacion';
import { formatBytes } from '@/lib/deliveredFiles';
import { ErrorDeArchivoGrande, esAntivirusCaido, esArchivoGrande } from '@/lib/archivosGrandes';
import { guardarRecibido } from '~/lib/copia';
import { MAX_PARA_VER, NoSeEscribe, guardarArchivoGrande, textoDelFallo } from '~/lib/guardarGrande';
import { numeroVisible } from '@/lib/escrow';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import AvisoDeCuenta from './AvisoDeCuenta';
import AvisoDeTexto from './AvisoDeTexto';
import BotonDenunciar from './BotonDenunciar';
import Hoja from '~/componentes/Hoja';
import { AbrirConFirma, Espera, FilaDeArchivo, Problema } from '~/componentes/PiezasDeHoja';
import Vacio from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import Icono from './Icono';
import { sinNombresInternos } from '@/lib/nombresDeContratos';
import TextoDelAgente from '@/components/TextoDelAgente';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';

const MAX_ARCHIVOS = 5;
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_CHARS = 4000;
const CADA_MS = 15_000;

export default function HojaConversacion({
  encargo,
  base,
  onCerrar,
}: {
  encargo: { id: bigint; client: Address; worker: Address };
  /** El buzón de quien hace el trabajo. */
  base: string;
  onCerrar: () => void;
}): React.ReactElement {
  const T = useTextos();
  const C = T.conversacion;
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const firmar = useCallback((mensaje: string) => signMessageAsync({ message: mensaje }), [signMessageAsync]);

  const [cred, setCred] = useState<CredencialDeConversacion | null>(null);
  const [estado, setEstado] = useState<'inicio' | 'firmando' | 'cargando' | 'listo' | 'caducada' | 'error'>('inicio');
  const [mensajes, setMensajes] = useState<MensajeLegible[]>([]);
  const [abierta, setAbierta] = useState(true);
  const [para, setPara] = useState<Destinatario[] | null | undefined>(undefined);
  const [borrador, setBorrador] = useState('');
  const [adjuntos, setAdjuntos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [bajando, setBajando] = useState<string | null>(null);
  /** Cuánto va lo que se sube o se baja de un archivo grande. */
  const [avance, setAvance] = useState<number | null>(null);
  /**
   * Mientras sube un grande, la firma puede caducar y renovarse dentro de
   * `enviarMensaje`: el reloj de «caducada» no debe cerrar la hoja a mitad.
   */
  const enviandoRef = useRef(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const elegir = useRef<HTMLInputElement>(null);

  const miRol = (address ?? '').toLowerCase() === encargo.client.toLowerCase() ? 'cliente' : 'trabajador';

  const cargar = useCallback(
    async (c: CredencialDeConversacion) => {
      if (!address) return;
      const r = await leerConversacion(base, encargo.id, c);
      setMensajes(await Promise.all(r.mensajes.map((m) => abrirMensaje(m, address as Address, firmar))));
      setAbierta(r.abierta);
    },
    [address, base, encargo.id, firmar],
  );

  const empezar = async (): Promise<void> => {
    if (!address) return;
    setAviso(null);
    setEstado('firmando');
    try {
      const c = await credencialDeConversacion(encargo.id, address, firmar);
      setCred(c);
      setEstado('cargando');
      const [destinatarios] = await Promise.all([cifradoDeLaConversacion(encargo.client, encargo.worker, address as Address), cargar(c)]);
      setPara(destinatarios);
      setEstado('listo');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setEstado(/reject|denied|user/i.test(msg) ? 'inicio' : 'error');
    }
  };

  useEffect(() => {
    if (estado !== 'listo' || !cred) return;
    const id = setInterval(() => {
      if (enviandoRef.current) return;
      if (!sigueValiendo(cred)) {
        setEstado('caducada');
        return;
      }
      void cargar(cred).catch(() => undefined);
    }, CADA_MS);
    return () => clearInterval(id);
  }, [estado, cred, cargar]);

  const conversando = estado === 'listo' || estado === 'caducada';
  useAlFinal(cuerpo, conversando ? mensajes.length : -1);

  const anadir = (lista: FileList | null): void => {
    if (!lista) return;
    const nuevos = [...adjuntos, ...Array.from(lista)];
    if (nuevos.length > MAX_ARCHIVOS) {
      setAviso(C.maxArchivos(MAX_ARCHIVOS));
      return;
    }
    // Hasta 25 MB (cifrado ocupa un poco más: se mira con el umbral de los
    // grandes). Lo que pesa más va en el encargo o en la entrega, que son lo
    // que ven los jueces si hay disputa.
    const grande = nuevos.find((f) => f.size > MAX_BYTES || esArchivoGrande(f.size));
    if (grande) {
      setAviso(C.archivoGrande(grande.name));
      return;
    }
    setAviso(null);
    setAdjuntos(nuevos);
  };

  const enviar = async (): Promise<void> => {
    if (!cred || !address || enviando) return;
    const texto = borrador.trim();
    if (!texto && adjuntos.length === 0) return;
    if (!sigueValiendo(cred)) {
      setEstado('caducada');
      return;
    }
    setEnviando(true);
    enviandoRef.current = true;
    setAviso(null);
    try {
      const archivos = await Promise.all(
        adjuntos.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), ...(f.type ? { mime: f.type } : {}) })),
      );
      await enviarMensaje({
        base,
        taskId: encargo.id,
        texto: texto || '📎',
        archivos,
        para: para ?? null,
        cred,
      });
      setBorrador('');
      setAdjuntos([]);
      await cargar(cred);
    } catch (err) {
      const detalle = err instanceof Error ? (err.message.split('\n')[0] ?? '') : '';
      setAviso(
        /^malware/i.test(detalle)
          ? C.malware(detalle)
          : esAntivirusCaido(err)
            ? C.antivirusCaido
            : C.errorEnviar(sinNombresInternos(detalle)),
      );
    } finally {
      setEnviando(false);
      enviandoRef.current = false;
    }
  };

  const bajar = async (a: ArchivoDelChat, mio: boolean, ver = false): Promise<void> => {
    if (!cred || !address) return;
    setBajando(a.hash);
    const como = { ver, ...(mio ? {} : { origen: { base, tarea: encargo.id, hash: a.hash } }) };
    setAviso(null);
    try {
      if (a.grande) {
        // De R2 a un archivo del teléfono, a trozos; se revisa leyendo del disco.
        const bajar = await bajadorDeGrandeDelChat({
          base,
          taskId: encargo.id,
          archivo: a,
          cred,
          yo: address as Address,
          firmar,
          alProgresar: setAvance,
        });
        const r = await guardarArchivoGrande({ nombre: a.name, mime: a.mime, bajar, ...como });
        if (!r.ok && !r.cancelado) setAviso(r.porque);
        return;
      }
      const bytes = await bajarArchivoDelChat({ base, taskId: encargo.id, archivo: a, cred, yo: address as Address, firmar });
      // Pasa por la revisión: si es sospechoso, la hoja de aviso pregunta antes.
      const r = await guardarRecibido(a.name, bytes, a.mime, como);
      if (!r.ok && !r.cancelado) setAviso(r.porque);
    } catch (err) {
      setAviso(
        err instanceof ErrorDeArchivoGrande || err instanceof NoSeEscribe ? textoDelFallo(T, err) : C.archivoError(nombreParaVer(a.name)),
      );
    } finally {
      setBajando(null);
      setAvance(null);
    }
  };

  const pie = conversando && (
    <div className="flex flex-col gap-3 pb-2">
      {aviso && <Problema className="">{aviso}</Problema>}
      {estado === 'caducada' ? (
        <button
          type="button"
          onClick={() => void empezar()}
          className="pulsable boton boton-miel boton-grande"
        >
          {C.firmarOtraVez}
        </button>
      ) : abierta ? (
        <>
          {adjuntos.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {adjuntos.map((f, i) => (
                <button
                  key={`${f.name}-${i}`}
                  type="button"
                  onClick={() => setAdjuntos(adjuntos.filter((_, j) => j !== i))}
                  aria-label={C.quitar(f.name)}
                  className="pulsable boton boton-linea boton-chico"
                >
                  <span className="max-w-[9rem] truncate">{f.name}</span>
                  <Icono nombre="cerrar" tamano={11} color={COLOR.arena2} />
                </button>
              ))}
            </div>
          )}
          <div className="campo flex items-end gap-1.5 p-1.5">
            <input ref={elegir} type="file" multiple hidden onChange={(e) => anadir(e.target.files)} />
            <button
              type="button"
              onClick={() => elegir.current?.click()}
              aria-label={C.adjuntar}
              className="pulsable flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            >
              <Icono nombre="clip" tamano={19} color={COLOR.miel} grosor={2} />
            </button>
            <textarea
              value={borrador}
              onChange={(e) => setBorrador(e.target.value.slice(0, MAX_CHARS))}
              rows={2}
              placeholder={C.escribe}
              className="min-w-0 grow resize-none bg-transparent py-2 text-[15px] leading-[1.45] outline-none placeholder:text-ink-3"
            />
            <button
              type="button"
              // Sin quitarle el foco a lo que se escribe: el teclado se queda para el siguiente.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void enviar()}
              disabled={enviando || (!borrador.trim() && adjuntos.length === 0)}
              aria-label={enviando ? C.enviando : C.enviar}
              className="pulsable redondo redondo-miel disabled:opacity-45"
            >
              {enviando ? <Cargando color="#fff" /> : <Icono nombre="subir" tamano={20} color="#fff" grosor={2.8} />}
            </button>
          </div>
        </>
      ) : (
        <p className="pozo px-3.5 py-3 text-[13px] text-ink-2">{C.cerrada}</p>
      )}
      <div className="sin-teclado">
        <BotonDenunciar que={{ base, tarea: encargo.id }} />
      </div>
    </div>
  );

  return (
    <Hoja
      abierta
      // Cerrada, el dibujo ya sale en grande debajo: dos veces sobra.
      pieza={['inicio', 'firmando', 'error'].includes(estado) ? undefined : 'chat'}
      titulo={<Frase texto={C.titulo(numeroVisible(encargo.id))} />}
      onCerrar={onCerrar}
      cuerpo={cuerpo}
      pie={pie}
    >
      <p className="text-[13px] leading-[1.5] text-ink-2">{C.desc}</p>
      <AvisoDeCuenta cuenta={miRol === 'cliente' ? encargo.worker : encargo.client} className="mt-3" />

      {estado === 'inicio' || estado === 'firmando' || estado === 'error' ? (
        <AbrirConFirma
          pieza="chat"
          texto={C.abrirNota}
          boton={estado === 'firmando' ? C.firmando : C.abrir}
          cargando={estado === 'firmando'}
          error={estado === 'error' ? C.errorCargar : undefined}
          onPulsar={() => void empezar()}
        />
      ) : estado === 'cargando' ? (
        <Espera texto={C.cargando} />
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {para !== undefined && (
            <p className={`flex items-start gap-2 text-[12.5px] leading-[1.45] ${para ? 'text-olive' : 'text-terra-clara'}`}>
              <Icono nombre={para ? 'candado' : 'info'} tamano={14} grosor={2} className="mt-px shrink-0" />
              {para ? C.cifrada : C.sinCifrar}
            </p>
          )}
          {/* Sin su propio desplazamiento: una caja que se desliza dentro de otra
              se pelea con el dedo, y con el teclado fuera no quedaba sitio. */}
          <div className="pozo min-h-[9rem] p-3">
            {mensajes.length === 0 ? (
              <Vacio compacto pieza="chat" titulo={C.vacia} />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {mensajes.map((m, i) => {
                  const mio = m.de === miRol;
                  return (
                    <li key={`${m.ts}-${i}`} className={`flex flex-col ${mio ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[88%] px-3.5 py-2.5 text-[14px] leading-[1.5] ${mio ? 'burbuja-mia' : 'burbuja-suya'}`}
                      >
                        {m.texto === null ? (
                          <span className="italic text-ink-3">{C.noLegible}</span>
                        ) : (
                          <>
                            {mio ? <span className="whitespace-pre-wrap break-words">{m.texto}</span> : <TextoDelAgente texto={m.texto} />}
                            {!mio && <AvisoDeTexto texto={m.texto} T={T} className="mt-2" />}
                          </>
                        )}
                        {m.archivos.map((a) => (
                          <div key={a.hash} className="mt-2 min-w-[210px] text-ink">
                            <FilaDeArchivo
                              grande={!!a.grande}
                              nombre={nombreParaVer(a.name)}
                              tamano={formatBytes(a.size)}
                              onPulsar={() => void bajar(a, mio)}
                              onVer={mio || a.size > MAX_PARA_VER ? undefined : () => void bajar(a, mio, true)}
                              bajando={bajando === a.hash}
                              avance={bajando === a.hash ? avance : null}
                              disabled={bajando === a.hash}
                            />
                          </div>
                        ))}
                      </div>
                      <span className="mt-1 px-1 text-[12px] text-honey-clara">
                        {mio ? C.tu : m.de === 'cliente' ? C.cliente : C.trabajador} ·{' '}
                        {new Date(m.ts).toLocaleString(etiquetaIdioma(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Hoja>
  );
}
