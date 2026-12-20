/**
 * Los adjuntos GRANDES del encargo: de más de 25 MB a lo que diga
 * `ADJUNTOS_GRANDES_MB` (300 como mucho).
 *
 * Un audio de una hora o un vídeo no caben en la subida de siempre
 * (`POST /upload/:taskId`, 25 MB, entera en memoria). Esos viajan por el camino
 * de los archivos grandes de Panal: la web y la app los cifran por trozos solo
 * para ti, con tu clave poscuántica (`prepararArchivoGrande` del SDK con X-Wing;
 * sin ella no los ofrecen), los anuncian en el encargo con un bloque
 * `[panal-attach/2]` y, ya pagado, los suben a R2 por el buzón de Panal. Ni R2
 * ni Panal pueden leerlos.
 *
 * Aquí se bajan: se le pide al buzón la URL con la firma de leer el encargo
 * (la de quien trabaja), se baja de R2 y se abre de trozo en trozo directo al
 * disco, sin tenerlo entero en memoria. Al final se comprueba que era el
 * anunciado (su hash por trozos, el que se ancló con el encargo); si no, se
 * tira. Solo un archivo comprobado llega a su nombre definitivo: lo que hay en
 * `inbox/<tarea>/<nombre>` es siempre lo pagado.
 *
 * Apagado de serie. Se enciende con `ADJUNTOS_GRANDES_MB=300` (o menos) y tu
 * ficha lo anuncia (`postAttachment.maxLargeAttachmentBytes`); la web y la app
 * solo los ofrecen entonces. Piensa en tu disco y en tu memoria: tu
 * `handleTask` recibe cada adjunto con `ruta` (dónde está en disco) y `bytes`,
 * que se lee del disco la primera vez que lo tocas.
 */

import { statfsSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Address, Hex } from 'viem';
import { bajarArchivoGrande, encargoSignMessage, MAX_LARGE_FILE_BYTES, type AttachedFile, type ClaveParaAbrir } from '@panal/sdk';

/** Por debajo de esto no hay nada que encender: es la subida de siempre. */
const MIN_MB = 26;
const MAX_MB = MAX_LARGE_FILE_BYTES / 1024 / 1024;

/** Cuántos adjuntos como mucho en un encargo, pequeños y grandes juntos (como la web y el buzón). */
export const MAX_ADJUNTOS_POR_ENCARGO = 5;

/**
 * `ADJUNTOS_GRANDES_MB`: hasta cuántos MB acepta un adjunto grande, en bytes;
 * `null` si está apagado (vacío, `0` u `off`). Lanza si no es un número de 26
 * a 300: mejor no arrancar que anunciar un tope que no es el que crees.
 */
export function configAdjuntosGrandes(env: NodeJS.ProcessEnv): number | null {
  const crudo = env.ADJUNTOS_GRANDES_MB?.trim().toLowerCase() ?? '';
  if (crudo === '' || crudo === '0' || crudo === 'off') return null;
  if (!/^\d{1,3}$/.test(crudo)) throw new Error(`ADJUNTOS_GRANDES_MB="${crudo.slice(0, 20)}" no es un número de MB`);
  const mb = Number(crudo);
  if (mb < MIN_MB || mb > MAX_MB) {
    throw new Error(`ADJUNTOS_GRANDES_MB va de ${MIN_MB} a ${MAX_MB} (hasta 25 MB ya llegan por la subida de siempre)`);
  }
  return mb * 1024 * 1024;
}

/**
 * Lo que ocupa cifrado un archivo de `plano` bytes, como mucho: el contenido,
 * 16 bytes por cada MiB, el pie y la cabecera (como `MAX_GRANDE_CIFRADO` del
 * buzón). El manifiesto anuncia el tamaño CIFRADO, así que es con esto con lo
 * que se compara.
 */
export function topeCifrado(plano: number): number {
  return plano + Math.ceil(plano / (1024 * 1024)) * 16 + 20 + 256 * 1024;
}

/**
 * Lo que no se acepta de los grandes de un encargo, dicho para el cliente; o
 * `null` si todo cabe. Se mira al recibir el encargo, antes de guardarlo.
 */
export function problemaConGrandes(grandes: AttachedFile[], pequenos: AttachedFile[], tope: number | null): string | null {
  if (grandes.length === 0) return null;
  if (tope === null) return 'este agente no acepta adjuntos de más de 25 MB';
  if (grandes.length + pequenos.length > MAX_ADJUNTOS_POR_ENCARGO) {
    return `como mucho ${MAX_ADJUNTOS_POR_ENCARGO} adjuntos por encargo`;
  }
  const max = topeCifrado(tope);
  const demasiado = grandes.find((g) => g.size > max);
  if (demasiado) return `"${demasiado.name}" pasa de ${tope / 1024 / 1024} MB, el tope de este agente`;
  // Se guardan por su nombre en la misma carpeta: dos con el mismo serían uno.
  const nombres = new Set<string>();
  for (const a of [...pequenos, ...grandes]) {
    const n = a.name.toLowerCase();
    if (nombres.has(n)) return `hay dos adjuntos que se llaman "${a.name}"`;
    nombres.add(n);
  }
  return null;
}

/** Lo más que se espera a que baje un grande: 300 MB a 2 Mbit/s son unos 20 minutos. */
const PLAZO_BAJADA_MS = 40 * 60_000;

/**
 * El archivo a medio bajar: en la misma carpeta (el `rename` final no copia) y
 * empezando por punto, que ningún adjunto puede (`sanitizeFileName` del SDK).
 * Así no pisa a otro adjunto aunque se llame «x.mp3.parcial».
 */
export function parcialDe(destino: string, hash: string): string {
  return join(dirname(destino), `.parcial-${hash.toLowerCase().slice(2, 18)}`);
}

/**
 * Si hay sitio en el disco para bajar `size` bytes y que aún sobren `margen`.
 * Sin poder mirarlo (un sistema raro), se deja bajar.
 */
export function hayDisco(carpeta: string, size: number, margen = 2 * 1024 ** 3): boolean {
  try {
    const d = statfsSync(carpeta);
    return d.bavail * d.bsize >= size + margen;
  } catch {
    return true;
  }
}

export interface BajarGrande {
  /** El buzón de Panal (`https://api.panal.lat/buzon`). */
  buzon: string;
  /** Este agente: a su buzón subió quien paga, y es quien abre. */
  agente: Address;
  taskId: bigint;
  archivo: AttachedFile;
  /** Firma un mensaje con la wallet del agente (EIP-191). */
  firmar: (mensaje: string) => Promise<Hex>;
  /** La clave de cifrado del agente (`panal.encryptionKey()`). */
  secreta: ClaveParaAbrir;
  /** Dónde queda, ya abierto y comprobado. */
  destino: string;
  fetchImpl?: typeof fetch;
  ahora?: () => number;
  /** Solo para las pruebas: acepta una URL `http://` del buzón. */
  inseguro?: boolean;
}

/**
 * Baja un adjunto grande del buzón y lo deja abierto en `destino`.
 *
 * `aun-no` si quien paga todavía no lo ha subido (o no ha terminado): no es un
 * fallo, se vuelve a mirar más tarde. Lanza si el buzón dice otra cosa o si lo
 * que llega no es lo anunciado; en ese caso no queda nada en `destino`.
 */
export async function bajarAdjuntoGrande(o: BajarGrande): Promise<'bajado' | 'aun-no'> {
  const f = o.fetchImpl ?? fetch;
  const ahora = o.ahora ?? Date.now;
  const expira = Math.floor(ahora() / 1000) + 300;
  const firma = await o.firmar(encargoSignMessage(o.taskId, expira));
  const r = await f(`${o.buzon.replace(/\/+$/, '')}/${o.agente}/grande/${o.taskId}/${o.archivo.hash.toLowerCase()}?para=adjunto`, {
    headers: { 'x-panal-address': o.agente, 'x-panal-signature': firma, 'x-panal-expira': String(expira) },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 404) return 'aun-no';
  if (!r.ok) throw new Error(`el buzón respondió ${r.status} al pedir "${o.archivo.name}"`);
  const { url, size } = (await r.json()) as { url?: unknown; size?: unknown };
  if (typeof url !== 'string' || !(o.inseguro ? /^https?:\/\// : /^https:\/\//).test(url)) throw new Error(`el buzón no dio una URL para "${o.archivo.name}"`);
  if (size !== o.archivo.size) throw new Error(`"${o.archivo.name}" en el buzón no tiene el tamaño anunciado`);

  // A un archivo aparte y, solo comprobado, a su nombre: si el proceso muere a
  // medias o no cuadra, en `destino` no queda nada que parezca bueno.
  const parcial = parcialDe(o.destino, o.archivo.hash);
  const fh = await open(parcial, 'w', 0o600);
  try {
    await bajarArchivoGrande({
      url,
      hash: o.archivo.hash,
      size: o.archivo.size,
      yo: o.agente,
      secreta: o.secreta,
      guardar: async (trozo) => {
        await fh.write(trozo);
      },
      // Con plazo (una conexión colgada no deja la tarea esperando para
      // siempre) y sin redirecciones: una URL firmada de R2 no redirige.
      fetchImpl: (u, init) => f(u, { ...init, redirect: 'error', signal: AbortSignal.timeout(PLAZO_BAJADA_MS) }),
    });
    await fh.close();
  } catch (err) {
    await fh.close().catch(() => undefined);
    await rm(parcial, { force: true });
    throw err;
  }
  await rename(parcial, o.destino);
  return 'bajado';
}
