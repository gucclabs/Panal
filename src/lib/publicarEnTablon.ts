/**
 * Publicar en el tablón, del hash en adelante. Compartido por la web y la app.
 *
 * El depósito sale con `post()`. A partir de ahí la página puede cerrarse, el
 * RPC fallar o el bloque tardar, y nada de eso puede acabar en «no se pudo» con
 * el formulario activo: el segundo intento sería otro depósito, y el primero se
 * quedaría sin texto. Por eso los textos se apuntan junto al hash ANTES de
 * esperar, y desde aquí se sigue igual recién firmado que al volver.
 */
import { parseEventLogs, type Address, type Hex } from 'viem';
import { panalTablonAbi, panalTablonV2_5Abi, type ArchivoParaSubir } from '@panal/sdk';
import { guardarPendientes, leerPendientes, olvidarPendientes } from '@/lib/adjuntosPendientes';
import { esperarRecibo } from '@/lib/esperarRecibo';
import { apuntarEnCurso, claveDePublicacion, leerEnCurso, olvidarEnCurso } from '@/lib/pagosEnCurso';
import { guardarTextos, idDelPublicado, subirArchivosDelTablon, TxRevertida } from '@/lib/tablonReglas';

export type PasoDePublicar = 'publicando' | 'textos' | 'archivos';

/** Lo publicado, y qué falta por dejar en el buzón. */
export interface Publicado {
  jobId: bigint;
  hash: Hex;
  cadena: number;
  textos: boolean;
  archivos: boolean;
  anuncio: string;
  encargo: string;
  adjuntos: ArchivoParaSubir[];
}

/** Justo antes de firmar: los archivos, que son los bytes exactos que se anuncian. */
export async function guardarAntesDePublicar(taskHash: Hex, archivos: readonly ArchivoParaSubir[]): Promise<void> {
  if (archivos.length === 0) return;
  await guardarPendientes(
    taskHash,
    archivos.map((a) => ({ name: a.name, bytes: new Uint8Array(a.bytes) })),
  ).catch(() => undefined);
}

/** Recién firmado: el hash y los textos, antes de esperar a la cadena. */
export function apuntarPublicacion(p: {
  yo: Address;
  tx: Hex;
  cadena: number;
  taskHash: Hex;
  anuncio: string;
  encargo: string;
  version: string;
  archivos: readonly ArchivoParaSubir[];
}): void {
  const mimes = Object.fromEntries(p.archivos.filter((a) => a.mime).map((a) => [a.name, a.mime!]));
  apuntarEnCurso(claveDePublicacion(p.yo), {
    tx: p.tx,
    cadena: p.cadena,
    ts: Date.now(),
    taskHash: p.taskHash,
    publicacion: { anuncio: p.anuncio, encargo: p.encargo, version: p.version, mimes, archivos: p.archivos.length },
  });
}

/**
 * Espera la publicación apuntada y deja sus textos y archivos. `null` si no hay
 * ninguna. Lanza `TxRevertida` o `TxNoAparece`; lo que falle después de la
 * cadena no lanza: se dice en el resultado, y se puede reintentar.
 */
export async function terminarPublicacion(p: {
  yo: Address;
  firmar: (mensaje: string) => Promise<Hex>;
  alAvanzar: (paso: PasoDePublicar) => void;
}): Promise<Publicado | null> {
  const clave = claveDePublicacion(p.yo);
  const e = leerEnCurso(clave);
  if (!e?.publicacion) return null;
  const { anuncio, encargo, version, mimes, archivos: cuantos = 0 } = e.publicacion;
  p.alAvanzar('publicando');
  const recibo = await esperarRecibo(e.cadena, e.tx, { desde: e.ts });
  // El número del encargo: +1e9 en el v2.5 de Monad, +2e9 en Base.
  const enLaCadena =
    version === 'v2_5'
      ? parseEventLogs({ abi: panalTablonV2_5Abi, logs: recibo.logs, eventName: 'JobPosted' })[0]?.args.jobId
      : parseEventLogs({ abi: panalTablonAbi, logs: recibo.logs, eventName: 'JobPosted' })[0]?.args.jobId;
  if (recibo.status !== 'success' || enLaCadena === undefined) {
    // Revertida, o cambiada por otra en la wallet: no hay depósito.
    olvidarEnCurso(clave);
    void olvidarPendientes(e.taskHash);
    throw new TxRevertida(e.tx);
  }
  const jobId = idDelPublicado(enLaCadena, e.cadena);
  const copia = await leerPendientes(e.taskHash).catch(() => null);
  const adjuntos: ArchivoParaSubir[] = (copia?.archivos ?? []).map((a) => ({
    name: a.name,
    bytes: a.bytes,
    ...(mimes?.[a.name] ? { mime: mimes[a.name] } : {}),
  }));

  p.alAvanzar('textos');
  const textos = await guardarTextos(jobId, anuncio, encargo).then(
    () => true,
    () => false,
  );
  // Los bytes, después del encargo: el buzón solo acepta los que anuncia.
  // Si este dispositivo ya no tiene la copia de alguno, no se da por subido.
  let archivos = cuantos === 0;
  if (textos && !archivos && adjuntos.length === cuantos) {
    p.alAvanzar('archivos');
    archivos = await subirArchivosDelTablon(jobId, adjuntos, p.yo, p.firmar).then(
      () => true,
      () => false,
    );
  }
  if (textos && archivos) publicacionCompleta(p.yo, e.taskHash);
  return { jobId, hash: e.tx, cadena: e.cadena, textos, archivos, anuncio, encargo, adjuntos };
}

/** Ya está todo en el buzón (o quien publica decide seguir sin ello). */
export function publicacionCompleta(yo: Address, taskHash?: Hex): void {
  const hash = taskHash ?? leerEnCurso(claveDePublicacion(yo))?.taskHash;
  olvidarEnCurso(claveDePublicacion(yo));
  void olvidarPendientes(hash);
}
