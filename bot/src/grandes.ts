/**
 * Panal — las reglas de los archivos grandes del buzón (más de 25 MB, hasta
 * 300 MB), y la comprobación de lo que llega a R2.
 *
 * CÓMO VA UNA SUBIDA
 *
 *   1. Quien sube pide permiso al buzón con su firma de siempre (la de
 *      entregar quien trabaja, la de dejar el encargo quien paga) y el tamaño. El buzón comprueba que
 *      es parte del encargo y que cabe, abre una subida en partes en R2 y le
 *      da una URL firmada por parte, cada una para un tamaño exacto.
 *   2. Sube las partes directamente a R2. Este servidor no ve esos bytes.
 *   3. Le dice al buzón que ha terminado, con las etiquetas de las partes y el
 *      hash. El buzón cierra la subida en R2, la lee entera, comprueba el
 *      tamaño, que es un archivo cifrado por trozos y que su hash es el
 *      anunciado, y solo entonces la apunta en el encargo. Si algo no cuadra,
 *      la borra.
 *
 * Bajar es pedirle al buzón, con la misma firma que para los pequeños, una URL
 * firmada que dura una hora.
 *
 * QUÉ ACEPTA: solo archivos cifrados por trozos (`sdk/src/cifrado.ts`, v2). Ni
 * R2 ni este servidor pueden leerlos; el antivirus no los ve por dentro y los
 * revisa el dispositivo de quien los abre. Un archivo en claro de más de 25 MB
 * no tiene camino: la web y la app solo usan este cuando las dos partes tienen
 * su clave publicada, y en los tratos la tienen siempre.
 *
 * Las constantes de formato son copia de las del SDK (`sdk/src/cifrado.ts`):
 * el bot no puede importarlo (ver `tratos-formato.ts`). `scripts/test-tratos.ts`
 * y `bot/scripts/test-grandes.ts` comprueban que dan lo mismo.
 */

import { createHash, randomBytes } from 'node:crypto';
import { keccak256, toBytes, type Hex } from 'viem';

/** Lo más grande que sube una persona: 300 MB de contenido. */
export const MAX_GRANDE_PLANO = 300 * 1024 * 1024;

/** El trozo del cifrado v2 y de su hash: 1 MiB. */
export const TROZO = 1024 * 1024;

/** La cabecera de un archivo cifrado no pasa de esto (igual que en el SDK). */
export const MAX_CABECERA = 256 * 1024;

/** Lo más grande que acepta el buzón, ya cifrado: el contenido, sus etiquetas y la cabecera. */
export const MAX_GRANDE_CIFRADO = MAX_GRANDE_PLANO + Math.ceil(MAX_GRANDE_PLANO / TROZO) * 16 + 20 + MAX_CABECERA;

/** Las partes de una subida. R2 pide al menos 5 MiB por parte salvo la última. */
export const PARTE = 16 * 1024 * 1024;

/** Cuánto vale una URL de subida o de bajada. */
export const VIDA_URL_SUBIDA_S = 4 * 3600;
export const VIDA_URL_BAJADA_S = 3600;

/**
 * Los cupos. Por encargo, cinco grandes y 1 GB entre todos en el ENCARGO (los
 * adjuntos de quien paga) y otros tantos en la ENTREGA, para que quien adjunta
 * mucho no le deje sin sitio a quien entrega; lo que se está subiendo cuenta.
 * Por cuenta: 3 GB al día. Y un techo para todo el bucket,
 * `R2_TOPE_GB` (50 GB si no se dice), para que nadie llene la cuenta de
 * Cloudflare abriendo encargos baratos contra sí mismo.
 */
export const MAX_GRANDES_POR_ENCARGO = 5;
export const MAX_BYTES_GRANDES_POR_ENCARGO = 1024 * 1024 * 1024;
export const MAX_BYTES_GRANDES_POR_CUENTA_Y_DIA = 3 * 1024 * 1024 * 1024;
export const TOPE_TOTAL_POR_DEFECTO_GB = 50;

const MARCA_V2 = toBytes('panal-cifrado-2\n');
const MARCA_TROZOS = toBytes('panal-trozos-1');

/**
 * El hash por trozos (copia de `hashPorTrozos` del SDK): keccak256 de la marca
 * y del sha256 de cada MiB. Aquí con el sha256 de Node, de una pasada sobre lo
 * que llega de R2, sin guardarlo. Devuelve también el tamaño y el principio.
 */
export async function hashPorTrozosDe(
  pedazos: AsyncIterable<Uint8Array>,
  principio = MAX_CABECERA + 20,
): Promise<{ hash: Hex; size: number; primeros: Uint8Array }> {
  const hashes: Buffer[] = [];
  let actual = createHash('sha256');
  let enActual = 0;
  let size = 0;
  const inicio: Uint8Array[] = [];
  let enInicio = 0;
  for await (const p of pedazos) {
    let b = p instanceof Uint8Array ? p : new Uint8Array(p as ArrayBuffer);
    size += b.length;
    if (enInicio < principio) {
      const toma = b.subarray(0, principio - enInicio);
      inicio.push(toma.slice());
      enInicio += toma.length;
    }
    while (b.length > 0) {
      const toma = Math.min(b.length, TROZO - enActual);
      actual.update(b.subarray(0, toma));
      enActual += toma;
      b = b.subarray(toma);
      if (enActual === TROZO) {
        hashes.push(actual.digest());
        actual = createHash('sha256');
        enActual = 0;
      }
    }
  }
  if (enActual > 0 || hashes.length === 0) hashes.push(actual.digest());
  const todo = new Uint8Array(MARCA_TROZOS.length + 32 * hashes.length);
  todo.set(MARCA_TROZOS, 0);
  hashes.forEach((h, i) => todo.set(h, MARCA_TROZOS.length + 32 * i));
  const primeros = new Uint8Array(enInicio);
  let j = 0;
  for (const x of inicio) {
    primeros.set(x, j);
    j += x.length;
  }
  return { hash: keccak256(todo), size, primeros };
}

/**
 * ¿Empieza como un archivo cifrado por trozos? La marca, una cabecera que cabe
 * y que es el JSON de la v2 con destinatarios. No lo abre (no puede): solo
 * comprueba la forma, para que en R2 no acabe nada en claro.
 */
export function pareceCifradoPorTrozos(primeros: Uint8Array, size: number): boolean {
  if (primeros.length < 20 || !MARCA_V2.every((b, i) => primeros[i] === b)) return false;
  const largo = new DataView(primeros.buffer, primeros.byteOffset, primeros.byteLength).getUint32(16);
  if (largo > MAX_CABECERA || 20 + largo > primeros.length || 20 + largo + 16 > size) return false;
  try {
    const c = JSON.parse(new TextDecoder().decode(primeros.subarray(20, 20 + largo))) as Record<string, unknown>;
    if (c.v !== 'panal-cifrado-2' || c.t !== TROZO || typeof c.e !== 'string' || typeof c.n !== 'string') return false;
    if (!Array.isArray(c.para) || c.para.length === 0) return false;
    // Lo que queda son trozos enteros de TROZO + 16 y un último que lleva al
    // menos su etiqueta.
    const resto = size - 20 - largo;
    const trozos = Math.max(1, Math.ceil(resto / (TROZO + 16)));
    return resto - (trozos - 1) * (TROZO + 16) >= 16;
  } catch {
    return false;
  }
}

/** Cuántas partes y de qué tamaño, para `size` bytes. */
export function partesDe(size: number): number[] {
  const n = Math.max(1, Math.ceil(size / PARTE));
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? PARTE : size - PARTE * (n - 1)));
}

/** Un id de subida nuevo: 32 hex al azar. */
export function nuevoIdDeSubida(): string {
  return randomBytes(16).toString('hex');
}

/** La clave en R2: por agente y encargo, con un nombre al azar. Nada sale de quien sube. */
export function claveEnR2(agente: string, taskId: bigint, id: string): string {
  return `g/${agente.toLowerCase()}/${taskId.toString()}/${id}`;
}

/** El cupo diario por cuenta, en memoria (un reinicio lo vacía; el total de R2 sigue). */
export class CupoDiario {
  private usos = new Map<string, { dia: number; bytes: number }>();
  private dia = 0;

  constructor(private readonly tope: number) {}

  /** Reserva `bytes` para `cuenta` hoy, o false si no caben. */
  reservar(cuenta: string, bytes: number, ahora = Date.now()): boolean {
    const dia = Math.floor(ahora / 86_400_000);
    // Lo de ayer ya no cuenta: sin tirarlo, crecería con cada cuenta nueva.
    if (dia !== this.dia) {
      this.usos.clear();
      this.dia = dia;
    }
    const u = this.usos.get(cuenta.toLowerCase());
    const usado = u && u.dia === dia ? u.bytes : 0;
    if (usado + bytes > this.tope) return false;
    this.usos.set(cuenta.toLowerCase(), { dia, bytes: usado + bytes });
    return true;
  }

  /** Lo reservado que al final no se usó. `cuando` es cuándo se reservó: lo de ayer no se devuelve hoy. */
  devolver(cuenta: string, bytes: number, cuando = Date.now()): void {
    const u = this.usos.get(cuenta.toLowerCase());
    if (!u || u.dia !== Math.floor(cuando / 86_400_000)) return;
    u.bytes = Math.max(0, u.bytes - bytes);
  }
}
