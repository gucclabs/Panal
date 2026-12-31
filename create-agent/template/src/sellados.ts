/**
 * Los encargos cifrados de punta a punta.
 *
 * Un encargo directo llegaba a este servidor por HTTPS y en claro por dentro:
 * lo podía leer quien estuviera en medio (un proxy, Cloudflare) y quien viera
 * el disco o una copia de seguridad. Cifrado, solo lo abren el cliente y este
 * agente, y la entrega vuelve igual.
 *
 * QUÉ CAMBIA Y QUÉ NO
 *
 *   - Lo que llega a `/brief` es un SOBRE (`cifrarTexto` del SDK), y su hash es
 *     el `taskHash` de la cadena. Se guarda en disco TAL CUAL: es lo anclado, y
 *     lo que hay que enseñar en una disputa. Se abre en memoria al usarlo.
 *   - Sus adjuntos llegan cifrados y así se quedan en disco: el hash que
 *     anuncia el encargo es el de los bytes cifrados.
 *   - La entrega se cifra para el cliente y para este agente, que tiene que
 *     poder releerla. Lo que se ancla es el hash del sobre.
 *   - Un archivo cifrado se guarda y se sirve con un nombre OPACO (sale de su
 *     hash): el de verdad va dentro del sobre. Los nombres también cuentan
 *     cosas, y viajarían en la dirección.
 *   - Un encargo en claro funciona como siempre, byte a byte.
 *
 * NUNCA SE ENTREGA EN CLARO LO QUE LLEGÓ CIFRADO. Si no se consigue la clave
 * del cliente, no se trabaja todavía: se mira ANTES de gastar el modelo, y el
 * vigilante lo vuelve a intentar.
 *
 * La clave es la que el agente publica en el buzón al arrancar, con su parte
 * poscuántica (semilla.ts). Sin la semilla, los encargos que falten por hacer
 * no se abren: por eso hay que copiarla con el `.env`.
 */

import {
  appendFilesManifest,
  cifrarArchivo,
  cifrarTexto,
  esArchivoCifrado,
  esTextoCifrado,
  nombreEnBuzon,
  puedeAbrir,
  sanitizeFileName,
  type DeliveredFile,
  type Destinatario,
} from '@panal/sdk';
import { keccak256, toBytes, type Address } from 'viem';
import type { TaskFile } from './agent.js';

/** ¿Este texto es un sobre? */
export const vaSellado = (texto: string): boolean => esTextoCifrado(texto);

/**
 * Lo más que ocupa cifrado un encargo de `chars` caracteres. Un carácter son
 * hasta 3 bytes de UTF-8 y tres bytes, cuatro letras de base64; los 32 KB
 * son la cabecera, con una clave poscuántica por destinatario (1,5 KB).
 */
export const topeSellado = (chars: number): number => chars * 4 + 32 * 1024;

/** El cliente mandó un encargo cifrado y su clave no se puede leer ahora. */
export class SinClaveDelCliente extends Error {
  constructor(cliente: Address) {
    super(
      `el encargo va cifrado y el buzón no da la clave de ${cliente}: la entrega no podría ir cifrada, ` +
        'y en claro no se entrega. Se vuelve a intentar más tarde',
    );
    this.name = 'SinClaveDelCliente';
  }
}

/** Lo que se usa del cliente de Panal (`PanalClient`). */
export interface ClaveDelAgente {
  decryptText(sobre: string): Promise<string>;
  decryptFile(bytes: Uint8Array): Promise<Uint8Array>;
  encryptionKey(): Promise<{ publica: string; poscuantica?: { publica: string } }>;
}

/** Cuántos encargos abiertos se recuerdan. Con uno se atiende a quien sube diez archivos seguidos. */
const MAX_ABIERTOS = 32;

export class Sellados {
  /** Lo ya abierto, por el hash de su sobre: cada parte de un archivo grande vuelve a preguntar por él. */
  private readonly abiertos = new Map<string, string>();

  constructor(
    private readonly yo: Address,
    private readonly panal: ClaveDelAgente,
  ) {}

  /** El texto que se lee: tal cual si va en claro, abierto si es un sobre. Lanza si no es para este agente. */
  async abrir(texto: string): Promise<string> {
    if (!vaSellado(texto)) return texto;
    const k = keccak256(toBytes(texto));
    const ya = this.abiertos.get(k);
    if (ya !== undefined) return ya;
    const claro = await this.panal.decryptText(texto);
    if (this.abiertos.size >= MAX_ABIERTOS) this.abiertos.delete(this.abiertos.keys().next().value!);
    this.abiertos.set(k, claro);
    return claro;
  }

  /** Un adjunto, abierto. Tal cual si no va cifrado. */
  abrirArchivo(bytes: Uint8Array): Promise<Uint8Array> {
    return this.panal.decryptFile(bytes);
  }

  /** ¿Este adjunto va cifrado, pero no para este agente? Mejor decirlo al subirlo que al ir a trabajar. */
  esDeOtro(bytes: Uint8Array): boolean {
    return esArchivoCifrado(bytes) && !puedeAbrir(bytes, this.yo);
  }

  /**
   * Para quién se cifra la entrega: el cliente y este agente. `claveDe` es
   * `getRecipient` del SDK, que comprueba que la clave es de esa cuenta.
   */
  async paraLaEntrega(cliente: Address, claveDe: (cuenta: Address) => Promise<Destinatario | null>): Promise<Destinatario[]> {
    const suya = await claveDe(cliente);
    if (!suya) throw new SinClaveDelCliente(cliente);
    const mia = await this.panal.encryptionKey();
    return [suya, { cuenta: this.yo, clave: mia.publica, ...(mia.poscuantica ? { poscuantica: mia.poscuantica.publica } : {}) }];
  }
}

/** Un archivo tal como lo ve quien no puede abrir el encargo: con su nombre opaco. */
export const sinNombre = <T extends { name: string; hash: string }>(f: T): T => ({ ...f, name: nombreEnBuzon(f.hash) });

/** Un aviso para el cliente, sin los nombres de verdad: la respuesta también pasa por quien esté en medio. */
export const ocultarNombres = (aviso: string, files: { name: string; hash: string }[]): string =>
  files.reduce((t, f) => t.replaceAll(`"${f.name}"`, `"${nombreEnBuzon(f.hash)}"`), aviso);

/**
 * La entrega, cifrada: el sobre que se guarda y se ancla, y los archivos como
 * van a disco. El manifiesto —con los nombres de verdad— queda DENTRO.
 */
export function sellarEntrega(
  taskId: bigint,
  texto: string,
  files: TaskFile[],
  para: Destinatario[],
): { texto: string; archivos: { nombre: string; bytes: Uint8Array }[] } {
  const archivos: { nombre: string; bytes: Uint8Array }[] = [];
  const manifiesto = files.map((f): DeliveredFile => {
    const claro = typeof f.data === 'string' ? new TextEncoder().encode(f.data) : new Uint8Array(f.data);
    const bytes = cifrarArchivo(claro, para);
    const hash = keccak256(bytes);
    const nombre = nombreEnBuzon(hash);
    archivos.push({ nombre, bytes });
    return {
      name: sanitizeFileName(f.name),
      size: bytes.byteLength,
      ...(f.mime ? { mime: f.mime } : {}),
      hash,
      path: `/files/${taskId}/${encodeURIComponent(nombre)}`,
    };
  });
  return { texto: cifrarTexto(appendFilesManifest(texto, manifiesto), para), archivos };
}
