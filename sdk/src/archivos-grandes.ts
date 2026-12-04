/**
 * Panal SDK — los archivos GRANDES: de más de 25 MB a 300 MB.
 *
 * Un archivo así no cabe en la memoria de un teléfono, ni pasa por el buzón:
 * se cifra por trozos (`cifrado.ts`, v2) mientras se lee del disco, se sube
 * por partes directamente a Cloudflare R2 con las URLs firmadas que da el
 * buzón, y se baja y se abre igual, de trozo en trozo, comprobando al final
 * que es el anunciado (su hash por trozos). Ni R2 ni Panal pueden leerlo.
 *
 * Solo van cifrados: este camino existe cuando las dos partes tienen su clave
 * publicada (en los tratos, siempre). Un archivo en claro de más de 25 MB no
 * tiene camino.
 *
 * El buzón decide quién sube y quién baja con las MISMAS firmas que para los
 * archivos pequeños: la de entregar (quien trabaja, para la entrega), la de
 * dejar el encargo (quien paga, para sus adjuntos), y para bajar lo de la
 * entrega o del encargo las de siempre (`resultSignMessageConCaducidad` el
 * cliente, la de leer el encargo quien trabaja). Esas cabeceras las pone quien llama (`cabeceras`), porque cada
 * sitio ya tiene su forma de pedir la firma.
 */

import type { Hex } from 'viem';
import {
  AbrirArchivoGrande,
  ArchivoCambiado,
  CifradoPorTrozos,
  largoDeCabecera,
  type Acceso,
  type ClaveParaAbrir,
  type Destinatario,
  type FuenteDeBytes,
} from './cifrado.js';
import { MAX_FILE_BYTES } from './files.js';

/** Lo más grande que se sube: 300 MB de contenido (cifrado ocupa un poco más). */
export const MAX_LARGE_FILE_BYTES = 300 * 1024 * 1024;

/**
 * Desde cuánto un archivo va por este camino. Un poco por debajo de los 25 MB
 * del camino de siempre, que cuenta los bytes ya cifrados: así un archivo de
 * justo 25 MB, que cifrado de una pieza pasaría del tope, va por aquí.
 */
export const LARGE_FILE_THRESHOLD = MAX_FILE_BYTES - 64 * 1024;

/** ¿Este archivo (su tamaño sin cifrar) va por el camino de los grandes? */
export function esArchivoGrande(size: number): boolean {
  return size > LARGE_FILE_THRESHOLD;
}

/**
 * Para qué es un archivo grande: la entrega (sube quien trabaja) o un adjunto
 * del encargo (sube quien paga, con el hash ya anunciado en el encargo).
 *
 * `conversacion` solo queda para BAJAR lo que se mandó así con el APK 2.45.0:
 * el buzón ya no acepta grandes nuevos en la conversación. Lo que vale como
 * prueba en una disputa es lo que va anclado —el encargo y la entrega—, y la
 * conversación no lo está: en ella, hasta 25 MB.
 */
export type ParaQueGrande = 'entrega' | 'adjunto' | 'conversacion';

export interface ProgresoDeArchivoGrande {
  fase: 'preparando' | 'subiendo' | 'comprobando' | 'bajando';
  /** Bytes hechos y total (cifrados). */
  hechos: number;
  total: number;
}

/** Un fallo con el código del buzón, para enseñarlo bien a quien lo sufre. */
export class ErrorDeArchivoGrande extends Error {
  constructor(
    readonly codigo:
      | 'apagado'
      | 'grande'
      | 'lleno'
      | 'cupo'
      | 'demasiados'
      | 'cerrado'
      | 'permiso'
      | 'red'
      | 'rechazado'
      | 'cambiado',
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ErrorDeArchivoGrande';
  }
}

type Cabeceras = Record<string, string>;
type DameCabeceras = () => Cabeceras | Promise<Cabeceras>;

async function fallo(r: Response, que: string): Promise<ErrorDeArchivoGrande> {
  const error = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? '';
  const codigo =
    r.status === 503
      ? 'apagado'
      : r.status === 413
        ? 'grande'
        : r.status === 507
          ? 'lleno'
          : r.status === 429
            ? 'cupo'
            : r.status === 409 && error === 'task closed'
              ? 'cerrado'
              : r.status === 409
                ? 'demasiados'
                : r.status === 403 || r.status === 400
                  ? 'permiso'
                  : 'red';
  return new ErrorDeArchivoGrande(codigo, `${que}: ${r.status} ${error}`.trim());
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Un archivo grande ya cifrado una vez, para anunciarlo antes de subirlo.
 *
 * Los adjuntos del encargo se anuncian DENTRO del encargo, y el encargo se
 * ancla al pagar; los bytes solo se pueden subir después, con la tarea ya
 * creada. Así que se cifra una vez para saber su hash, se anuncia, y al subir
 * se vuelve a cifrar con las mismas claves (`CifradoPorTrozos.reiniciar`). Si
 * el archivo cambió entre medias, la subida lo dice (`cambiado`) en vez de
 * dejar un archivo que no es el pagado.
 */
export interface GrandePreparado {
  readonly cifrado: CifradoPorTrozos;
  /** Su hash por trozos y su tamaño, ya cifrado: lo que se anuncia. */
  readonly hash: Hex;
  readonly size: number;
}

/** Lo que se cifra de una vez al prepararlo: lo mismo que se sube de una vez. */
const PARTE_AL_PREPARAR = 16 * 1024 * 1024;

/** Cifra un archivo grande entero, sin guardar nada, para saber su hash. */
export async function prepararArchivoGrande(
  archivo: FuenteDeBytes,
  destinatarios: Destinatario[],
  alProgresar?: (p: ProgresoDeArchivoGrande) => void,
): Promise<GrandePreparado> {
  if (archivo.size > MAX_LARGE_FILE_BYTES) {
    throw new ErrorDeArchivoGrande('grande', `Pasa de ${MAX_LARGE_FILE_BYTES / 1024 / 1024} MB.`);
  }
  const cifrado = new CifradoPorTrozos(archivo, destinatarios);
  while (cifrado.leidos < cifrado.size) {
    const leido = await cifrado.leer(PARTE_AL_PREPARAR).catch((err: unknown) => {
      throw err instanceof ArchivoCambiado ? new ErrorDeArchivoGrande('cambiado', err.message) : err;
    });
    if (leido.length === 0) throw new ErrorDeArchivoGrande('cambiado', 'El archivo se acabó antes de tiempo.');
    alProgresar?.({ fase: 'preparando', hechos: cifrado.leidos, total: cifrado.size });
  }
  return { cifrado, hash: await cifrado.hash(), size: cifrado.size };
}

/**
 * Sube un archivo grande al buzón de `base` (`https://…/buzon/0x<agente>`):
 * lo cifra por trozos para `destinatarios` mientras lo lee, lo sube a R2 por
 * partes de 16 MB (reintentando cada una) y espera a que el buzón lo compruebe.
 * Devuelve su hash por trozos y su tamaño cifrado, que son los que se anuncian.
 * Nunca tiene en memoria más que una parte.
 */
export async function subirArchivoGrande(
  o: {
    base: string;
    taskId: bigint;
    para: ParaQueGrande;
    cabeceras: DameCabeceras;
    alProgresar?: (p: ProgresoDeArchivoGrande) => void;
    fetchImpl?: typeof fetch;
  } & (
    | { archivo: FuenteDeBytes; destinatarios: Destinatario[]; preparado?: undefined }
    /** Uno ya anunciado: se cifra igual que al prepararlo, y tiene que dar su hash. */
    | { preparado: GrandePreparado; archivo?: undefined; destinatarios?: undefined }
  ),
): Promise<{ hash: Hex; size: number }> {
  const f = o.fetchImpl ?? fetch;
  if (o.archivo && o.archivo.size > MAX_LARGE_FILE_BYTES) {
    throw new ErrorDeArchivoGrande('grande', `Pasa de ${MAX_LARGE_FILE_BYTES / 1024 / 1024} MB.`);
  }
  const base = o.base.replace(/\/+$/, '');
  let c: CifradoPorTrozos;
  if (o.preparado) {
    c = o.preparado.cifrado;
    c.reiniciar();
  } else {
    c = new CifradoPorTrozos(o.archivo, o.destinatarios);
  }
  const inicio = await f(`${base}/grande/${o.taskId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(await o.cabeceras()) },
    body: JSON.stringify({ para: o.para, size: c.size }),
  });
  if (!inicio.ok) throw await fallo(inicio, 'empezar la subida');
  const { subida, partes } = (await inicio.json()) as { subida: string; partes: { n: number; largo: number; url: string }[] };
  // Si algo falla antes de terminarla, se le dice al buzón: así deja de
  // ocupar sitio en el encargo ahora, y no dentro de unas horas.
  const cancelar = async () => {
    await f(`${base}/grande/${o.taskId}/${subida}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await o.cabeceras()) },
      body: JSON.stringify({ cancelar: true }),
    }).catch(() => undefined);
  };
  const etags: { n: number; etag: string }[] = [];
  let hash: Hex;
  try {
    for (const p of partes) {
      const bytes = await c.leer(p.largo);
      if (bytes.length !== p.largo) throw new ErrorDeArchivoGrande('cambiado', 'El archivo cambió mientras se subía.');
      let etag: string | null = null;
      for (let intento = 0; intento < 4 && !etag; intento++) {
        if (intento > 0) await espera(1000 * 2 ** intento);
        try {
          const r = await f(p.url, { method: 'PUT', body: bytes as Uint8Array<ArrayBuffer> });
          if (r.ok) etag = r.headers.get('etag');
          else if (r.status === 403) break; // URL caducada o parte de otro tamaño: reintentar no cambia nada
        } catch {
          /* la red: otro intento */
        }
      }
      if (!etag) throw new ErrorDeArchivoGrande('red', `No se pudo subir la parte ${p.n} de ${partes.length}.`);
      etags.push({ n: p.n, etag });
      o.alProgresar?.({ fase: 'subiendo', hechos: c.leidos, total: c.size });
    }
    hash = await c.hash();
    // Uno anunciado tiene que ser el anunciado: si el archivo cambió desde que
    // se preparó, no se cierra la subida.
    if (o.preparado && hash.toLowerCase() !== o.preparado.hash.toLowerCase()) {
      throw new ErrorDeArchivoGrande('cambiado', 'El archivo cambió desde que se eligió.');
    }
  } catch (err) {
    await cancelar();
    if (err instanceof ArchivoCambiado) throw new ErrorDeArchivoGrande('cambiado', err.message);
    throw err;
  }

  o.alProgresar?.({ fase: 'comprobando', hechos: c.size, total: c.size });
  const fin = await f(`${base}/grande/${o.taskId}/${subida}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(await o.cabeceras()) },
    body: JSON.stringify({ partes: etags, hash }),
  });
  if (!fin.ok) throw await fallo(fin, 'terminar la subida');
  let estado = (await fin.json()) as { estado: string; error?: string };
  // El buzón lee de R2 lo que llegó: con 300 MB, un rato.
  for (let i = 0; estado.estado === 'comprobando' && i < 600; i++) {
    await espera(i < 10 ? 1000 : 3000);
    const r = await f(`${base}/grande/${o.taskId}/${subida}`, { headers: await o.cabeceras() });
    if (!r.ok) throw await fallo(r, 'ver la subida');
    estado = (await r.json()) as typeof estado;
  }
  if (estado.estado !== 'lista') {
    throw new ErrorDeArchivoGrande('rechazado', `El buzón no aceptó el archivo (${estado.error ?? estado.estado}).`);
  }
  return { hash, size: c.size };
}

/** La URL para bajar un archivo grande del encargo, de R2, que vale una hora. */
export async function urlDeArchivoGrande(o: {
  base: string;
  taskId: bigint;
  hash: string;
  para: ParaQueGrande;
  cabeceras: DameCabeceras;
  fetchImpl?: typeof fetch;
}): Promise<{ url: string; size: number }> {
  const f = o.fetchImpl ?? fetch;
  const r = await f(`${o.base.replace(/\/+$/, '')}/grande/${o.taskId}/${o.hash.toLowerCase()}?para=${o.para}`, {
    headers: await o.cabeceras(),
  });
  if (!r.ok) throw await fallo(r, 'pedir el archivo');
  return (await r.json()) as { url: string; size: number };
}

/**
 * Baja de R2 un archivo grande, lo abre de trozo en trozo y le da el
 * contenido a `guardar` según sale. Al final comprueba que era el anunciado
 * (`hash` y `size`, del manifiesto o del mensaje): si `terminar` falla, lo que
 * se guardó hay que tirarlo, y esta función lanza.
 */
export async function bajarArchivoGrande(o: {
  url: string;
  hash: string;
  size: number;
  yo: `0x${string}`;
  secreta: ClaveParaAbrir;
  accesos?: Acceso[];
  guardar: (contenido: Uint8Array) => void | Promise<void>;
  alProgresar?: (p: ProgresoDeArchivoGrande) => void;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const f = o.fetchImpl ?? fetch;
  const r = await f(o.url);
  if (!r.ok || !r.body) throw new ErrorDeArchivoGrande('red', `No se pudo bajar el archivo: ${r.status}.`);
  const abrir = new AbrirArchivoGrande({ yo: o.yo, secreta: o.secreta, accesos: o.accesos ?? [], hash: o.hash, size: o.size });
  const lector = r.body.getReader();
  let hechos = 0;
  let ultimoAviso = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    hechos += value.length;
    for (const p of await abrir.empujar(value)) await o.guardar(p);
    if (hechos - ultimoAviso > 1024 * 1024) {
      ultimoAviso = hechos;
      o.alProgresar?.({ fase: 'bajando', hechos, total: o.size });
    }
  }
  try {
    for (const p of await abrir.terminar()) await o.guardar(p);
  } catch (err) {
    throw new ErrorDeArchivoGrande('cambiado', err instanceof Error ? err.message : String(err));
  }
  o.alProgresar?.({ fase: 'bajando', hechos, total: o.size });
}

/**
 * Los primeros bytes de un archivo grande, hasta el final de su cabecera: lo
 * que hace falta para darle a alguien acceso (`concederAccesoAArchivo`) sin
 * bajarlo entero. Dos peticiones como mucho, con `Range`.
 */
export async function cabeceraDeArchivoGrande(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const pedir = async (hasta: number) => {
    const r = await fetchImpl(url, { headers: { range: `bytes=0-${hasta - 1}` } });
    if (!r.ok) throw new ErrorDeArchivoGrande('red', `No se pudo leer el principio del archivo: ${r.status}.`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const primeros = await pedir(64 * 1024);
  const largo = largoDeCabecera(primeros);
  if (largo === null) throw new ErrorDeArchivoGrande('cambiado', 'No es un archivo cifrado por trozos.');
  return largo <= primeros.length ? primeros.subarray(0, largo) : (await pedir(largo)).subarray(0, largo);
}
