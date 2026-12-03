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
  subirArchivoGrande,
  urlDeArchivoGrande,
  type Acceso,
  type Destinatario,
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
export function grandeDe(file: File): Grande {
  if (file.size > MAX_LARGE_FILE_BYTES) throw new ErrorDeArchivoGrande('grande', file.name);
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
  secreta: Uint8Array;
  accesos?: Acceso[];
  alProgresar?: (parte: number) => void;
}): Bajador {
  return (guardar) =>
    bajarArchivoGrande({
      url: o.url,
      hash: o.archivo.hash,
      size: o.archivo.size,
      yo: o.yo,
      secreta: o.secreta,
      accesos: o.accesos ?? [],
      guardar,
      alProgresar: (p) => o.alProgresar?.(p.total ? p.hechos / p.total : 0),
    });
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
export function claveDelFallo(err: unknown): string {
  if (err instanceof GrandesSinClave) return 'grandes.error.sinClave';
  if (err instanceof ErrorDeArchivoGrande) return `grandes.error.${err.codigo}`;
  if (err instanceof Error && /reject|denied|user/i.test(err.message)) return 'grandes.error.firma';
  return 'grandes.error.red';
}

