/**
 * Lo que hace falta para fabricar los archivos de las pruebas de la revisión:
 * ZIP, tar, gzip y RAR hechos a mano, con las trampas que lleva cada uno.
 *
 * Nada de aquí es malware. Son archivos con la FORMA de los que se usan para
 * atacar, y no hacen nada: las direcciones son `.invalid`, que no existe. Las
 * palabras que buscan los antivirus van del revés (`r('…')`), para que nadie
 * marque este repositorio al descargarlo.
 */

import { deflateRawSync, gzipSync } from 'node:zlib';

export const t = (s: string): Uint8Array => new TextEncoder().encode(s);
/** Un texto escrito del revés, derecho. */
export const r = (s: string): string => [...s].reverse().join('');
const junta = (...trozos: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(trozos));

function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

export interface Dentro {
  nombre: string;
  datos: Uint8Array | string;
  comprimir?: boolean;
  /** El nombre que dice su propia cabecera, si no es el de la lista. */
  local?: string;
}

/** Un ZIP. `declara` cambia cuántos archivos dice que lleva. */
export function zip(entradas: Dentro[], { declara, comentario = '' }: { declara?: number; comentario?: string } = {}): Uint8Array {
  const locales: Uint8Array[] = [];
  const centrales: Uint8Array[] = [];
  let desde = 0;
  for (const e of entradas) {
    const datos = typeof e.datos === 'string' ? t(e.datos) : e.datos;
    const cuerpo = e.comprimir ? new Uint8Array(deflateRawSync(datos)) : datos;
    const cabecera = (nombre: Uint8Array, central: boolean) => {
      const b = Buffer.alloc((central ? 46 : 30) + nombre.length);
      b.writeUInt32LE(central ? 0x02014b50 : 0x04034b50, 0);
      const k = central ? 2 : 0;
      if (central) b.writeUInt16LE(20, 4);
      b.writeUInt16LE(20, 4 + k);
      b.writeUInt16LE(0x0800, 6 + k);
      b.writeUInt16LE(e.comprimir ? 8 : 0, 8 + k);
      b.writeUInt32LE(crc32(datos), 14 + k);
      b.writeUInt32LE(cuerpo.length, 18 + k);
      b.writeUInt32LE(datos.length, 22 + k);
      b.writeUInt16LE(nombre.length, 26 + k);
      if (central) b.writeUInt32LE(desde, 42);
      b.set(nombre, central ? 46 : 30);
      return new Uint8Array(b);
    };
    const local = cabecera(t(e.local ?? e.nombre), false);
    centrales.push(cabecera(t(e.nombre), true));
    locales.push(local, cuerpo);
    desde += local.length + cuerpo.length;
  }
  const directorio = junta(...centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(declara ?? entradas.length, 8);
  fin.writeUInt16LE(declara ?? entradas.length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desde, 16);
  fin.writeUInt16LE(comentario.length, 20);
  return junta(...locales, directorio, new Uint8Array(fin), t(comentario));
}

/** Un tar. `enlace` es a dónde apunta, si es un enlace. */
export function tar(entradas: { nombre: string; datos?: Uint8Array | string; enlace?: string }[]): Uint8Array {
  const trozos: Uint8Array[] = [];
  for (const e of entradas) {
    const datos = typeof e.datos === 'string' ? t(e.datos) : (e.datos ?? new Uint8Array(0));
    const b = Buffer.alloc(512);
    b.write(e.nombre.slice(0, 100), 0, 'utf8');
    b.write('0000644\0', 100);
    b.write(`${datos.length.toString(8).padStart(11, '0')}\0`, 124);
    b.write('        ', 148);
    b.write(e.enlace ? '2' : '0', 156);
    if (e.enlace) b.write(e.enlace.slice(0, 100), 157);
    b.write('ustar\x0000', 257, 'latin1');
    b.write(`${b.reduce((s, x) => s + x, 0).toString(8).padStart(6, '0')}\0 `, 148);
    trozos.push(new Uint8Array(b), datos, new Uint8Array((512 - (datos.length % 512)) % 512));
  }
  return junta(...trozos, new Uint8Array(1024));
}

export const gz = (b: Uint8Array | string): Uint8Array => new Uint8Array(gzipSync(b));

/** Un RAR 5 con los archivos guardados sin comprimir. */
export function rar5(entradas: { nombre: string; datos: Uint8Array | string }[]): Uint8Array {
  const v = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...v(n >>> 7)]);
  const bloque = (cuerpo: number[], datos = new Uint8Array(0)) => {
    const medida = v(cuerpo.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32LE(crc32(Uint8Array.from([...medida, ...cuerpo])), 0);
    return junta(new Uint8Array(crc), Uint8Array.from([...medida, ...cuerpo]), datos);
  };
  const trozos = [Uint8Array.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]), bloque([1, 0, 0])];
  for (const e of entradas) {
    const datos = typeof e.datos === 'string' ? t(e.datos) : e.datos;
    const nombre = [...t(e.nombre)];
    trozos.push(bloque([2, 2, ...v(datos.length), 0, ...v(datos.length), ...v(0x20), 0, 1, ...v(nombre.length), ...nombre], datos));
  }
  trozos.push(bloque([5, 0, 0]));
  return junta(...trozos);
}

/** Un RAR 4 con los archivos guardados sin comprimir. */
export function rar4(entradas: { nombre: string; datos: Uint8Array | string }[]): Uint8Array {
  const trozos = [Uint8Array.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00])];
  const inicio = Buffer.alloc(13);
  inicio[2] = 0x73;
  inicio.writeUInt16LE(13, 5);
  trozos.push(new Uint8Array(inicio));
  for (const e of entradas) {
    const datos = typeof e.datos === 'string' ? t(e.datos) : e.datos;
    const nombre = t(e.nombre);
    const b = Buffer.alloc(32 + nombre.length);
    b[2] = 0x74;
    b.writeUInt16LE(0x8000, 3);
    b.writeUInt16LE(b.length, 5);
    b.writeUInt32LE(datos.length, 7);
    b.writeUInt32LE(datos.length, 11);
    b[15] = 3;
    b.writeUInt32LE(crc32(datos), 16);
    b[24] = 29;
    b[25] = 0x30;
    b.writeUInt16LE(nombre.length, 26);
    b.writeUInt32LE(0x81a4, 28);
    b.set(nombre, 32);
    trozos.push(new Uint8Array(b), datos);
  }
  return junta(...trozos);
}

/** Un `.exe` de Windows que no hace nada: solo su cabecera. */
export function exe(): Uint8Array {
  const b = new Uint8Array(256);
  b.set([0x4d, 0x5a]);
  b[0x3c] = 0x80;
  b.set([0x50, 0x45, 0, 0], 0x80);
  return b;
}

/** Un pickle de Python que llama a una función con un texto. */
export function pickle(modulo: string, funcion: string, texto: string): Uint8Array {
  const s = t(texto);
  return junta(Uint8Array.from([0x80, 2]), t(`c${modulo}\n${funcion}\n`), Uint8Array.from([0x58, s.length, 0, 0, 0]), s, Uint8Array.from([0x85, 0x52, 0x2e]));
}
