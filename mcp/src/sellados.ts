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

/**
 * A quién se le ha visto aceptar encargos cifrados, en un archivo junto al de
 * gasto. Es lo que permite notar que a su ficha le quitaron el aviso por el
 * camino: este servidor arranca con cada conversación, y en memoria se olvidaba.
 */
export class QuienCifra {
  private readonly archivo: string;

  constructor(junto: string) {
    this.archivo = join(dirname(junto), 'cifran.json');
  }

  private leer(): string[] {
    try {
      const v = JSON.parse(readFileSync(this.archivo, 'utf8')) as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  yaLoVi(cuenta: string): boolean {
    return this.leer().includes(cuenta.toLowerCase());
  }

  /** Si no se puede escribir, solo se pierde poder notarlo la próxima vez. */
  recordar(cuenta: string): void {
    const c = cuenta.toLowerCase();
    const lista = this.leer();
    if (lista.includes(c)) return;
    try {
      mkdirSync(dirname(this.archivo), { recursive: true });
      writeFileSync(`${this.archivo}.tmp`, JSON.stringify([...lista, c]));
      renameSync(`${this.archivo}.tmp`, this.archivo);
    } catch {
      // Sin sitio o sin permiso.
    }
  }
}

/** Los que recuerda un agente de cada cliente. */
const MAX_DEL_CHAT = 20;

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

  /**
   * Los encargos cifrados que se le hicieron a un agente, para poder hablar con
   * él de ellos: en el chat hay que demostrar que se conoce su texto. Aparte de
   * las copias, que llevan dentro los adjuntos y pesan. Va también cerrado.
   */
  encargosDe(agente: string): { id: string; brief: string }[] {
    try {
      const v = JSON.parse(readFileSync(this.delChat(agente), 'utf8')) as { id: string; brief: string }[];
      return Array.isArray(v) ? v.filter((e) => /^\d+$/.test(e?.id ?? '') && typeof e.brief === 'string') : [];
    } catch {
      return [];
    }
  }

  apuntarParaElChat(agente: string, taskId: bigint, brief: string): void {
    const lista = [...this.encargosDe(agente).filter((e) => e.id !== taskId.toString()), { id: taskId.toString(), brief }];
    const destino = this.delChat(agente);
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(`${destino}.tmp`, JSON.stringify(lista.slice(-MAX_DEL_CHAT)));
    renameSync(`${destino}.tmp`, destino);
  }

  private delChat(agente: string): string {
    return join(this.dir, `chat-${agente.toLowerCase().replace(/[^a-z0-9]/g, '')}.json`);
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
