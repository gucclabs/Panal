/**
 * Los encargos contratados CIFRADOS, tal como se anclaron y se subieron.
 *
 * Un encargo cifrado no se puede volver a componer desde su texto: el cifrado
 * es aleatorio y daría otro hash. Hace falta la copia sellada para dos cosas
 * que pueden llegar días después y con el servidor reiniciado entremedias:
 * reenviarlo si no llegó (`panal_send_brief`) y dar acceso a quien decide si
 * se disputa (`panal_open_dispute`).
 *
 * Se guarda ANTES de pagar, con el hash que se va a anclar (`taskHash`), y al
 * saber el número de la tarea se le pone. Así, si el pago queda sin confirmar,
 * la copia existe: el número se sabrá después, y el hash está en la cadena.
 *
 * Va en disco junto al registro de gasto, un archivo por tarea. Es texto y
 * bytes CIFRADOS: quien lea la carpeta no lee el encargo.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AttachedFile } from '@panal/sdk';
import type { Hex } from 'viem';

export interface Sellado {
  brief: string;
  archivos: { file: AttachedFile; bytes: Uint8Array }[];
  /** Solo los del tablón: el anuncio público, que también hay que volver a mandar. */
  anuncio?: string;
}

interface EnDisco {
  anuncio?: string;
  brief: string;
  archivos: { file: AttachedFile; bytes: string }[];
}

export class Sellados {
  private readonly dir: string;

  /** `junto` es el archivo de gasto: la carpeta va a su lado. */
  constructor(junto: string) {
    this.dir = join(dirname(junto), 'sellados');
  }

  /** `clave`: el hash que se ancla, antes de pagar. */
  guardar(clave: Hex, s: Sellado): void {
    mkdirSync(this.dir, { recursive: true });
    const datos: EnDisco = {
      ...(s.anuncio !== undefined ? { anuncio: s.anuncio } : {}),
      brief: s.brief,
      archivos: s.archivos.map((a) => ({ file: a.file, bytes: Buffer.from(a.bytes).toString('base64') })),
    };
    // Escritura atómica: un corte a medias no deja una copia rota que luego no cuadre.
    const destino = this.ruta(clave);
    writeFileSync(`${destino}.tmp`, JSON.stringify(datos));
    renameSync(`${destino}.tmp`, destino);
  }

  /** Ya se sabe el número: la copia pasa a llamarse como la tarea. */
  ponerNumero(hash: Hex, taskId: bigint): void {
    renameSync(this.ruta(hash), this.ruta(taskId));
  }

  /**
   * La copia de una tarea. Con `hash` (el `taskHash` de la cadena) también la
   * de un pago que quedó sin confirmar y apareció después.
   */
  leer(taskId: bigint, hash?: Hex): Sellado | null {
    return this.abrir(taskId) ?? (hash ? this.abrir(hash) : null);
  }

  /** Una del tablón: van siempre por su hash (su número se confundiría con el de una tarea). */
  leerAnclado(hash: Hex): Sellado | null {
    return this.abrir(hash);
  }

  private ruta(clave: bigint | Hex): string {
    return join(this.dir, `${clave.toString().toLowerCase()}.json`);
  }

  private abrir(clave: bigint | Hex): Sellado | null {
    try {
      const datos = JSON.parse(readFileSync(this.ruta(clave), 'utf8')) as EnDisco;
      return {
        ...(typeof datos.anuncio === 'string' ? { anuncio: datos.anuncio } : {}),
        brief: datos.brief,
        archivos: datos.archivos.map((a) => ({ file: a.file, bytes: new Uint8Array(Buffer.from(a.bytes, 'base64')) })),
      };
    } catch {
      return null;
    }
  }
}
