/**
 * Los adjuntos GRANDES del encargo: de más de 25 MB a lo que decidas tú.
 *
 * Un audio de una hora o un vídeo no caben en la subida de siempre
 * (`POST /upload/:taskId`, 25 MB, entera en memoria). Esos llegan DIRECTOS a
 * este servidor, sin pasar por Panal: la web y la app los cifran por trozos
 * solo para ti, con tu clave poscuántica (`prepararArchivoGrande` del SDK con
 * X-Wing; sin ella no los ofrecen), los anuncian en el encargo con un bloque
 * `[panal-attach/2]` y, ya pagado, los suben aquí en partes de 4 MB
 * (`subirArchivoGrandeAlAgente`). Si la conexión se corta, preguntan cuánto
 * tienes y siguen desde ahí.
 *
 * Aquí se reciben (`RecepcionDeGrandes`): cada parte se abre según llega, con
 * tu clave, directa al disco y sin tener el archivo entero en memoria. Al
 * final se comprueba que era el anunciado (su hash por trozos, el que se
 * ancló con el encargo); si no, se tira entero. Solo un archivo comprobado
 * llega a su nombre definitivo: lo que hay en `inbox/<tarea>/<nombre>` es
 * siempre lo pagado.
 *
 * CUÁNTO, LO DECIDES TÚ, y en dos sitios:
 *
 *   - `ADJUNTOS_GRANDES_MB`: lo más que aceptas en un encargo, todos los
 *     archivos juntos. Apagado de serie; encendido, tu ficha lo anuncia
 *     (`postAttachment.maxLargeAttachmentBytes`) y la web y la app los ofrecen.
 *   - Cada nivel, su tope (`maxAttachMB`, el séptimo campo de `nivel:` en la
 *     ficha on-chain, o en tus `NIVELES` de agent.ts): el básico 100 MB y el
 *     grande 2 GB, por ejemplo. Nunca pasa del de arriba.
 *
 * Piensa en tu disco: tu `handleTask` recibe cada adjunto con `ruta` (dónde
 * está en disco) y `bytes`, que se lee del disco la primera vez que lo tocas.
 * Tras entregar se borran.
 */

import { existsSync, statfsSync } from 'node:fs';
import { open, rename, rm, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Address } from 'viem';
import { AbrirArchivoGrande, MAX_AGENT_LARGE_FILE_BYTES, type AttachedFile, type ClaveParaAbrir } from '@panal/sdk';

const MB = 1024 * 1024;

/** Por debajo de esto no hay nada que encender: es la subida de siempre. */
const MIN_MB = 26;
/** Solo para cazar un cero de más: 1 TiB. El de verdad es tu disco. */
const MAX_MB = MAX_AGENT_LARGE_FILE_BYTES / MB;

/** Cuántos adjuntos como mucho en un encargo, pequeños y grandes juntos (como la web y el buzón). */
export const MAX_ADJUNTOS_POR_ENCARGO = 5;

/** Lo más que se acepta en una petición: lo que se tiene en memoria por subida. */
export const MAX_PARTE = 16 * MB;

/**
 * `ADJUNTOS_GRANDES_MB`: lo más que acepta un encargo, todos sus archivos
 * juntos, en bytes; `null` si está apagado (vacío, `0` u `off`). Lanza si no
 * es un número de 26 en adelante: mejor no arrancar que anunciar un tope que
 * no es el que crees.
 */
export function configAdjuntosGrandes(env: NodeJS.ProcessEnv): number | null {
  const crudo = env.ADJUNTOS_GRANDES_MB?.trim().toLowerCase() ?? '';
  if (crudo === '' || crudo === '0' || crudo === 'off') return null;
  if (!/^\d{1,7}$/.test(crudo)) throw new Error(`ADJUNTOS_GRANDES_MB="${crudo.slice(0, 20)}" no es un número de MB`);
  const mb = Number(crudo);
  if (mb < MIN_MB || mb > MAX_MB) {
    throw new Error(`ADJUNTOS_GRANDES_MB va de ${MIN_MB} a ${MAX_MB} (hasta 25 MB ya llegan por la subida de siempre)`);
  }
  return mb * MB;
}

/**
 * Lo que ocupan cifrados `archivos` archivos que suman `plano` bytes, como
 * mucho: el contenido, 16 bytes por cada MiB, y el pie y la cabecera de cada
 * uno. El manifiesto anuncia el tamaño CIFRADO, así que es con esto con lo
 * que se compara.
 */
export function topeCifrado(plano: number, archivos = 1): number {
  return plano + Math.ceil(plano / MB) * 16 + archivos * (20 + 256 * 1024);
}

const enMB = (n: number): string => String(Math.round((n / MB) * 10) / 10);

/**
 * Lo que no se acepta de los adjuntos de un encargo, dicho para el cliente; o
 * `null` si todo cabe. Se mira al recibir el encargo, antes de guardarlo.
 *
 * `tope`: el de este agente (`ADJUNTOS_GRANDES_MB`), o `null` si no acepta
 * grandes. `nivel`: el del nivel pagado, si pone uno. Los dos cuentan TODOS los
 * archivos del encargo juntos, pequeños y grandes.
 */
export function problemaConGrandes(
  grandes: AttachedFile[],
  pequenos: AttachedFile[],
  tope: number | null,
  nivel: { mb: number | null; nombre?: string | null } | null = null,
): string | null {
  if (grandes.length > 0) {
    if (tope === null) return 'este agente no acepta adjuntos de más de 25 MB';
    if (grandes.length + pequenos.length > MAX_ADJUNTOS_POR_ENCARGO) {
      return `como mucho ${MAX_ADJUNTOS_POR_ENCARGO} adjuntos por encargo`;
    }
    // Se guardan por su nombre en la misma carpeta: dos con el mismo serían uno.
    const nombres = new Set<string>();
    for (const a of [...pequenos, ...grandes]) {
      const n = a.name.toLowerCase();
      if (nombres.has(n)) return `hay dos adjuntos que se llaman "${a.name}"`;
      nombres.add(n);
    }
  }
  const todos = [...pequenos, ...grandes];
  if (todos.length === 0) return null;
  const delNivel = nivel?.mb ? nivel.mb * MB : null;
  const max = Math.min(tope ?? Infinity, delNivel ?? Infinity);
  if (!Number.isFinite(max)) return null;
  const suma = todos.reduce((s, a) => s + a.size, 0);
  if (suma <= topeCifrado(max, todos.length)) return null;
  const quien =
    delNivel !== null && delNivel <= (tope ?? Infinity) ? `el nivel que pagaste (${nivel?.nombre || 'el básico'})` : 'este agente';
  return `los adjuntos suman ${enMB(suma)} MB y ${quien} acepta hasta ${enMB(max)} MB por encargo`;
}

/**
 * El archivo a medio recibir: en la misma carpeta (el `rename` final no copia)
 * y empezando por punto, que ningún adjunto puede (`sanitizeFileName` del
 * SDK). Así no pisa a otro adjunto aunque se llame «x.mp3.parcial».
 */
export function parcialDe(destino: string, hash: string): string {
  return join(dirname(destino), `.parcial-${hash.toLowerCase().slice(2, 18)}`);
}

/**
 * Si hay sitio en el disco para `size` bytes y que aún sobren `margen`. Sin
 * poder mirarlo (un sistema raro), se deja.
 */
export function hayDisco(carpeta: string, size: number, margen = 2 * 1024 ** 3): boolean {
  try {
    const d = statfsSync(carpeta);
    return d.bavail * d.bsize >= size + margen;
  } catch {
    return true;
  }
}

/** Un «no» al recibir, con lo que hay que contestar y cuánto se tiene. */
export class ErrorAlRecibir extends Error {
  constructor(
    readonly status: number,
    mensaje: string,
    readonly recibidos: number,
  ) {
    super(mensaje);
    this.name = 'ErrorAlRecibir';
  }
}

interface EnCurso {
  archivo: AttachedFile;
  /** Quien lo sube (el cliente de la tarea), en minúsculas. */
  cliente: string;
  destino: string;
  recibidos: number;
  abrir: AbrirArchivoGrande;
  fh: FileHandle;
  ocupada: boolean;
  tocada: number;
}

/**
 * Los adjuntos grandes que están llegando, uno por (tarea, hash).
 *
 * Cada parte tiene que empezar donde acabó la anterior: así una parte repetida
 * o fuera de orden no se cuela, y quien sube sabe siempre desde dónde seguir
 * (`estado`). Lo que se está abriendo vive en memoria: si el agente se
 * reinicia a medias, ese archivo vuelve a empezar desde cero.
 */
export class RecepcionDeGrandes {
  private readonly vivas = new Map<string, EnCurso>();

  constructor(
    private readonly o: {
      /** Este agente: para quien va cifrado. */
      yo: Address;
      /** Su clave de cifrado (`panal.encryptionKey()`), con la parte poscuántica. */
      secreta: () => Promise<ClaveParaAbrir>;
      /** Cuántos archivos a medias a la vez, de todos los encargos. */
      maxVivas?: number;
      /**
       * Y de un mismo cliente: sin esto, uno solo con unos cuantos encargos
       * baratos y una parte en cada uno ocuparía todos los huecos.
       */
      maxPorCliente?: number;
      ahora?: () => number;
    },
  ) {}

  private ahora(): number {
    return (this.o.ahora ?? Date.now)();
  }

  /** Cuánto se tiene de un archivo. `completo` si ya está a su nombre, comprobado. */
  estado(clave: string, archivo: AttachedFile, destino: string): { recibidos: number; completo: boolean } {
    if (existsSync(destino)) return { recibidos: archivo.size, completo: true };
    return { recibidos: this.vivas.get(clave)?.recibidos ?? 0, completo: false };
  }

  /**
   * Una parte, que empieza en `desde`. Lanza `ErrorAlRecibir` con lo que hay
   * que contestar: 409 si no empieza donde toca (con `recibidos`, para seguir
   * desde ahí), 413 si se pasa del tamaño anunciado, 422 si no se abre o no es
   * el anunciado (se tira entero y se vuelve a empezar).
   */
  async recibir(o: { clave: string; cliente: string; archivo: AttachedFile; destino: string; desde: number; bytes: Uint8Array }): Promise<{
    recibidos: number;
    completo: boolean;
  }> {
    if (existsSync(o.destino)) return { recibidos: o.archivo.size, completo: true };
    let v = this.vivas.get(o.clave);
    const tiene = v?.recibidos ?? 0;
    if (v?.ocupada) throw new ErrorAlRecibir(409, 'ya está llegando otra parte de este archivo', tiene);
    if (o.desde !== tiene) throw new ErrorAlRecibir(409, `se esperaba la parte que empieza en el byte ${tiene}`, tiene);
    if (o.bytes.length === 0) throw new ErrorAlRecibir(400, 'una parte vacía', tiene);
    if (o.desde + o.bytes.length > o.archivo.size) {
      throw new ErrorAlRecibir(413, `"${o.archivo.name}" se anunció de ${o.archivo.size} bytes y esto pasa de ahí`, tiene);
    }
    if (!v) {
      if (this.vivas.size >= (this.o.maxVivas ?? 20)) {
        throw new ErrorAlRecibir(429, 'hay demasiados archivos llegando a la vez: prueba en un rato', 0);
      }
      const cliente = o.cliente.toLowerCase();
      let suyos = 0;
      for (const x of this.vivas.values()) if (x.cliente === cliente) suyos++;
      if (suyos >= (this.o.maxPorCliente ?? 3)) {
        throw new ErrorAlRecibir(429, 'ya tienes otros archivos a medias en este agente: termina esos primero', 0);
      }
      const fh = await open(parcialDe(o.destino, o.archivo.hash), 'w', 0o600);
      v = {
        archivo: o.archivo,
        cliente,
        destino: o.destino,
        recibidos: 0,
        // Solo X-Wing: la web y la app nunca lo mandan de otra forma, y uno
        // con una entrada clásica no sería poscuántico.
        abrir: new AbrirArchivoGrande({
          yo: this.o.yo,
          secreta: await this.o.secreta(),
          accesos: [],
          hash: o.archivo.hash,
          size: o.archivo.size,
          soloPoscuantico: true,
        }),
        fh,
        ocupada: false,
        tocada: this.ahora(),
      };
      this.vivas.set(o.clave, v);
    }
    v.ocupada = true;
    v.tocada = this.ahora();
    try {
      let abiertos: Uint8Array[];
      try {
        abiertos = await v.abrir.empujar(o.bytes);
      } catch (err) {
        throw await this.mal(o.clave, o.archivo, err);
      }
      for (const p of abiertos) await v.fh.write(p);
      v.recibidos += o.bytes.length;
      if (v.recibidos < o.archivo.size) return { recibidos: v.recibidos, completo: false };

      // La última: el hash de todo lo que llegó tiene que ser el anunciado.
      let ultimos: Uint8Array[];
      try {
        ultimos = await v.abrir.terminar();
      } catch (err) {
        throw await this.mal(o.clave, o.archivo, err);
      }
      for (const p of ultimos) await v.fh.write(p);
      await v.fh.close();
      await rename(parcialDe(o.destino, o.archivo.hash), o.destino);
      this.vivas.delete(o.clave);
      return { recibidos: o.archivo.size, completo: true };
    } catch (err) {
      if (err instanceof ErrorAlRecibir) throw err;
      // El disco (lleno, sin permiso): no es culpa de quien sube, pero lo
      // escrito ya no se sabe si está entero. Se vuelve a empezar.
      await this.olvidar(o.clave);
      throw new ErrorAlRecibir(507, `no se pudo guardar "${o.archivo.name}" en este servidor: prueba más tarde`, 0);
    } finally {
      v.ocupada = false;
    }
  }

  /**
   * No se abre o no es el anunciado: se tira entero, para volver a empezar.
   * Se espera a borrarlo antes de contestar: si no, el 422 sale con el
   * parcial aún en disco.
   */
  private async mal(clave: string, archivo: AttachedFile, err: unknown): Promise<ErrorAlRecibir> {
    await this.olvidar(clave);
    const por = err instanceof Error ? err.message : String(err);
    return new ErrorAlRecibir(422, `"${archivo.name}" no es el archivo anunciado o no va cifrado para este agente (${por})`, 0);
  }

  /** Deja de recibir un archivo y borra lo que había llegado. */
  async olvidar(clave: string): Promise<void> {
    const v = this.vivas.get(clave);
    if (!v) return;
    this.vivas.delete(clave);
    await v.fh.close().catch(() => undefined);
    await rm(parcialDe(v.destino, v.archivo.hash), { force: true });
  }

  /** Los de una tarea (`<tarea>:…`): al entregar, al rehusar o al cerrarse. */
  olvidarTarea(taskId: bigint): void {
    for (const clave of [...this.vivas.keys()]) if (clave.startsWith(`${taskId}:`)) void this.olvidar(clave);
  }

  /** Los que llevan `ms` sin recibir nada: quien subía se fue. */
  barrer(ms: number): void {
    const antes = this.ahora() - ms;
    for (const [clave, v] of this.vivas) if (!v.ocupada && v.tocada < antes) void this.olvidar(clave);
  }

  /** Cuántos hay a medias (para el doctor y las pruebas). */
  get aMedias(): number {
    return this.vivas.size;
  }

  /**
   * Lo que aún falta por llegar de los que están a medias, en bytes: el disco
   * que ya está prometido. `hayDisco` lo suma, para que diez subidas a la vez
   * no pasen cada una la cuenta con el mismo sitio libre.
   */
  get pendiente(): number {
    let n = 0;
    for (const v of this.vivas.values()) n += v.archivo.size - v.recibidos;
    return n;
  }
}
