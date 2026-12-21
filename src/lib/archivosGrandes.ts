/**
 * Panal — los archivos GRANDES en la web y la app: de 25 MB a 300 MB.
 *
 * No pasan por el buzón ni caben en la memoria de un teléfono: se cifran por
 * trozos mientras se leen del disco y se suben por partes directamente a
 * Cloudflare R2 (`sdk/src/archivos-grandes.ts`), y se bajan y se abren igual.
 * Ni R2 ni Panal pueden leerlos; al final se comprueba que lo abierto es lo
 * anunciado, y antes de guardarlo lo revisa este dispositivo (el antivirus del
 * servidor no ve dentro de lo cifrado).
 *
 * SOLO CIFRADOS. Este camino existe cuando las dos partes tienen su clave
 * publicada —en los tratos, siempre—. Sin eso, un archivo de más de 25 MB no
 * se puede mandar, y la pantalla lo dice.
 *
 * LAS FIRMAS CADUCAN. Subir 300 MB con una conexión lenta puede pasar de los
 * diez minutos que vale una firma del buzón: quien llama da una función que
 * devuelve una vigente (`CredencialQueSeRenueva`) y, si hace falta, la wallet
 * pide otra a mitad.
 *
 * Compartido con la app por el alias `@`.
 */

import {
  ErrorDeArchivoGrande,
  MAX_LARGE_FILE_BYTES,
  bajarArchivoGrande,
  esArchivoGrande,
  fuenteDeBlob,
  prepararArchivoGrande,
  subirArchivoGrande,
  subirArchivoGrandeAlAgente,
  urlDeArchivoGrande,
  type Acceso,
  type ClaveParaAbrir,
  type Destinatario,
  type GrandePreparado,
  type ParaQueGrande,
  type ProgresoDeArchivoGrande,
} from '@panal/sdk';
import type { Address } from 'viem';
import { limpiarNombre } from '@/lib/adjuntos';

export { ErrorDeArchivoGrande, esArchivoGrande, MAX_LARGE_FILE_BYTES as MAX_GRANDE_BYTES };
export type { ParaQueGrande, ProgresoDeArchivoGrande };

/** Un archivo grande elegido. No se lee hasta subirlo, y entonces a trozos. */
export interface Grande {
  name: string;
  size: number;
  mime?: string;
  archivo: Blob;
}

/** Lo que se anuncia de un grande subido: su hash por trozos y su tamaño cifrado. */
export interface GrandeSubido {
  name: string;
  size: number;
  hash: string;
  mime?: string;
}

/** Un archivo elegido, como grande. Lanza si pasa de 300 MB o su nombre se queda en nada. */
/** `tope`: el del buzón (300 MB) si no se dice; a un agente, el que anuncie. */
export function grandeDe(file: File, tope: number = MAX_LARGE_FILE_BYTES): Grande {
  if (file.size > tope) throw new ErrorDeArchivoGrande('grande', file.name);
  const name = limpiarNombre(file.name);
  if (!name) throw new Error('nombre');
  return { name, size: file.size, ...(file.type ? { mime: file.type } : {}), archivo: file };
}

/** Las cabeceras con que el buzón reconoce a quien sube o baja. */
export type DameCabeceras = () => Promise<Record<string, string>>;

/**
 * Una credencial del buzón que se vuelve a pedir cuando le queda poco: la
 * primera vez, o a mitad de una subida larga. `pedir` firma una nueva.
 */
export function credencialQueSeRenueva(
  yo: Address,
  pedir: () => Promise<{ firma: string; expira: number }>,
  margenS = 90,
): DameCabeceras & { actual: () => Promise<{ firma: string; expira: number }> } {
  let cred: { firma: string; expira: number } | null = null;
  let pidiendo: Promise<{ firma: string; expira: number }> | null = null;
  const actual = async () => {
    if (cred && cred.expira - margenS > Math.floor(Date.now() / 1000)) return cred;
    pidiendo ??= pedir().finally(() => {
      pidiendo = null;
    });
    cred = await pidiendo;
    return cred;
  };
  const cabeceras = async () => {
    const c = await actual();
    return { 'x-panal-address': yo, 'x-panal-signature': c.firma, 'x-panal-expira': String(c.expira) };
  };
  return Object.assign(cabeceras, { actual });
}

/**
 * Sube los grandes de una entrega o de un mensaje, uno detrás de otro, y
 * devuelve lo que hay que anunciar de cada uno. `alProgresar` recibe el
 * archivo y cuánto va (de 0 a 1, contando los que ya subieron).
 */
export async function subirGrandes(o: {
  base: string;
  taskId: bigint;
  para: ParaQueGrande;
  grandes: Grande[];
  destinatarios: Destinatario[];
  cabeceras: DameCabeceras;
  alProgresar?: (p: { nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number }) => void;
}): Promise<GrandeSubido[]> {
  const subidos: GrandeSubido[] = [];
  for (const g of o.grandes) {
    o.alProgresar?.({ nombre: g.name, fase: 'subiendo', parte: 0 });
    const { hash, size } = await subirArchivoGrande({
      base: o.base,
      taskId: o.taskId,
      para: o.para,
      archivo: fuenteDeBlob(g.archivo),
      destinatarios: o.destinatarios,
      cabeceras: o.cabeceras,
      alProgresar: (p) => o.alProgresar?.({ nombre: g.name, fase: p.fase, parte: p.total ? p.hechos / p.total : 0 }),
    });
    subidos.push({ name: g.name, size, hash, ...(g.mime ? { mime: g.mime } : {}) });
  }
  return subidos;
}

/* ── los adjuntos grandes del encargo ──────────────────────────────────── */
//
// Un adjunto se anuncia DENTRO del encargo, y el encargo se ancla al pagar:
// su hash tiene que saberse antes. Así que al elegirlo se cifra entero una vez
// (sin guardar nada) para sacar el hash, y después de pagar se vuelve a
// cifrar con las mismas claves para subirlo, que da los mismos bytes. A quien
// recibe en el buzón de Panal (una persona), cifrados para los dos y por el
// buzón, hasta 300 MB. A un agente con servidor propio, solo para él, con su
// clave poscuántica, y directos a su servidor, hasta lo que diga su dueño.

/** Un adjunto grande del encargo, ya preparado: lo que se anuncia y con qué subirlo. */
export interface AdjuntoGrande {
  name: string;
  /** Tamaño ya cifrado y hash por trozos: los que van en `[panal-attach/2]`. */
  size: number;
  hash: string;
  mime?: string;
  porTrozos: true;
  /** El tamaño del archivo elegido, para enseñarlo. */
  original: number;
  preparado: GrandePreparado;
  /** Para quién se cifró (`claveDePara`): con otros destinatarios no vale. */
  para: string;
}

/** Una huella de los destinatarios, para saber si un adjunto se preparó para estos. */
export function claveDePara(para: Destinatario[]): string {
  return para
    .map((d) => `${d.cuenta.toLowerCase()}:${d.clave}:${d.poscuantica ?? ''}`)
    .sort()
    .join(',');
}

/** Cifra una vez un archivo elegido para saber su hash. `alProgresar` va de 0 a 1. */
export async function prepararAdjuntoGrande(
  file: File,
  para: Destinatario[],
  alProgresar?: (parte: number) => void,
  tope: number = MAX_LARGE_FILE_BYTES,
): Promise<AdjuntoGrande> {
  const g = grandeDe(file, tope);
  const preparado = await prepararArchivoGrande(
    fuenteDeBlob(g.archivo),
    para,
    (p) => alProgresar?.(p.total ? p.hechos / p.total : 0),
    tope,
  );
  return {
    name: g.name,
    size: preparado.size,
    hash: preparado.hash,
    ...(g.mime ? { mime: g.mime } : {}),
    porTrozos: true,
    original: g.size,
    preparado,
    para: claveDePara(para),
  };
}

/**
 * Sube, después de pagar, los adjuntos grandes que anunció el encargo, uno
 * detrás de otro. Sigue con los demás si uno falla y devuelve cuáles subieron
 * y el primer fallo: un reintento solo tiene que subir los que faltan (y de
 * cada uno, en un agente, lo que le falte). `cabeceras` son las de la firma
 * con que se dejó el encargo.
 *
 * `alAgente`: `base` es el servidor del agente y van directos, por partes
 * (`subirArchivoGrandeAlAgente`). Si no, `base` es el buzón de quien recibe.
 */
export async function subirAdjuntosGrandes(o: {
  base: string;
  taskId: bigint;
  grandes: AdjuntoGrande[];
  cabeceras: DameCabeceras;
  alAgente?: boolean;
  yaSubidos?: ReadonlySet<string>;
  alProgresar?: (p: { nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number }) => void;
}): Promise<{ subidos: Set<string>; fallo: unknown }> {
  const subidos = new Set(o.yaSubidos ?? []);
  let fallo: unknown = null;
  for (const g of o.grandes) {
    if (subidos.has(g.hash)) continue;
    o.alProgresar?.({ nombre: g.name, fase: 'subiendo', parte: 0 });
    const alProgresar = (p: ProgresoDeArchivoGrande) =>
      o.alProgresar?.({ nombre: g.name, fase: p.fase, parte: p.total ? p.hechos / p.total : 0 });
    try {
      if (o.alAgente) {
        await subirArchivoGrandeAlAgente({ base: o.base, taskId: o.taskId, preparado: g.preparado, cabeceras: o.cabeceras, alProgresar });
      } else {
        await subirArchivoGrande({ base: o.base, taskId: o.taskId, para: 'adjunto', preparado: g.preparado, cabeceras: o.cabeceras, alProgresar });
      }
      subidos.add(g.hash);
    } catch (err) {
      fallo ??= err;
    }
  }
  return { subidos, fallo };
}

/**
 * Adónde va el contenido abierto según sale de R2: a un Blob en la web
 * (`aBlob`), a un archivo del teléfono en la app (`guardarArchivoGrande`).
 * El trozo puede ser una vista sobre un buffer que se reutiliza: quien lo
 * guarde en memoria, que lo copie.
 */
export type Guardar = (contenido: Uint8Array) => Promise<void> | void;

/** Baja y abre un grande, dándole el contenido a `guardar`; lanza si no cuadra. */
export type Bajador = (guardar: Guardar) => Promise<void>;

/**
 * Un grande de R2 listo para bajar: con la URL firmada (de `urlDeGrande` o de
 * la ruta de las disputas) y la clave ya pedidas, que son lo que puede abrir
 * la wallet. Al final se comprueba contra el hash anunciado; si no cuadra,
 * lanza `ErrorDeArchivoGrande` con código `cambiado`, y lo ya guardado hay
 * que tirarlo.
 */
export function bajadorDeGrande(o: {
  url: string;
  archivo: { name: string; size: number; hash: string; mime?: string };
  yo: Address;
  secreta: ClaveParaAbrir;
  accesos?: Acceso[];
  alProgresar?: (parte: number) => void;
}): Bajador {
  return async (guardar) => {
    return bajarArchivoGrande({
      url: o.url,
      hash: o.archivo.hash,
      size: o.archivo.size,
      yo: o.yo,
      secreta: o.secreta,
      accesos: o.accesos ?? [],
      guardar,
      alProgresar: (p) => o.alProgresar?.(p.total ? p.hechos / p.total : 0),
    });
  };
}

/**
 * Cuánto se junta en memoria antes de pasarlo a un Blob: el navegador guarda
 * los Blobs grandes en disco si le hace falta, la memoria de la página no.
 */
const JUNTAR = 16 * 1024 * 1024;

/** Lo que da un `Bajador`, como un Blob: el camino de la web. */
export async function aBlob(bajar: Bajador, mime?: string): Promise<Blob> {
  const tipo = mime || 'application/octet-stream';
  let hecho = new Blob([], { type: tipo });
  let pendientes: Uint8Array[] = [];
  let enPendientes = 0;
  const volcar = () => {
    if (pendientes.length === 0) return;
    hecho = new Blob([hecho, ...(pendientes as BlobPart[])], { type: tipo });
    pendientes = [];
    enPendientes = 0;
  };
  await bajar((p) => {
    pendientes.push(p.slice());
    enPendientes += p.length;
    if (enPendientes >= JUNTAR) volcar();
  });
  volcar();
  return hecho;
}

/** Baja un archivo grande de R2 y lo abre a trozos, como Blob ya comprobado. */
export async function bajarGrande(o: Parameters<typeof bajadorDeGrande>[0]): Promise<Blob> {
  return aBlob(bajadorDeGrande(o), o.archivo.mime);
}

/** La URL firmada para bajar un grande de un encargo (una hora). */
export async function urlDeGrande(o: {
  base: string;
  taskId: bigint;
  hash: string;
  para: ParaQueGrande;
  cabeceras: DameCabeceras;
}): Promise<string> {
  return (await urlDeArchivoGrande(o)).url;
}

/** Un grande sin cifrado posible: la otra parte no ha publicado su clave. */
export class GrandesSinClave extends Error {
  constructor() {
    super('Los archivos de más de 25 MB solo viajan cifrados, y la otra parte no ha publicado su clave.');
    this.name = 'GrandesSinClave';
  }
}

/** Para enseñar un fallo: la clave de i18n que le toca (`grandes.error.*`). */
/**
 * Como `claveDelFallo`, para quien sube un adjunto que ya anunció: si cambió,
 * cambió en SU dispositivo desde que lo eligió, no es que alguien lo tocara.
 */
export function claveDelFalloAlSubirAdjunto(err: unknown): string {
  if (err instanceof ErrorDeArchivoGrande && err.codigo === 'cambiado') return 'grandes.error.cambiadoAlSubir';
  return claveDelFallo(err);
}

/**
 * El buzón no guarda nada en claro sin pasarlo por el antivirus: si ClamAV no
 * contesta, rechaza el archivo con un 503 «antivirus unavailable» y hay que
 * volver a mandarlo en unos minutos.
 */
export function esAntivirusCaido(err: unknown): boolean {
  return err instanceof Error && /antivirus unavailable/i.test(err.message);
}

export function claveDelFallo(err: unknown): string {
  if (esAntivirusCaido(err)) return 'grandes.error.antivirus';
  if (err instanceof GrandesSinClave) return 'grandes.error.sinClave';
  if (err instanceof ErrorDeArchivoGrande) return `grandes.error.${err.codigo}`;
  if (err instanceof Error && /reject|denied|user/i.test(err.message)) return 'grandes.error.firma';
  return 'grandes.error.red';
}

