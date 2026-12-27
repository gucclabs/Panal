/**
 * Una imagen, convertida en píxeles dentro del cuarto.
 *
 * Antes de descodificarla se lee su tamaño en la cabecera: una de 200 KB puede
 * declarar cien mil píxeles de lado y llenar la memoria al abrirse. A la página
 * le llega un mapa de bits, no el archivo: lo que llevara dentro además del
 * dibujo (datos, código, otro archivo pegado detrás) se queda aquí.
 */
import { FalloAlVer, TOPES } from '../tipos';

export interface Cabecera {
  mime: string;
  ancho: number;
  alto: number;
  animada: boolean;
}

const letras = (b: Uint8Array, p: number, n: number): string => String.fromCharCode(...b.subarray(p, p + n));

/** Dónde está una palabra dentro de los primeros bytes, o -1. */
function buscar(b: Uint8Array, palabra: string, hasta: number): number {
  const fin = Math.min(b.length, hasta) - palabra.length;
  busca: for (let i = 0; i <= fin; i++) {
    for (let j = 0; j < palabra.length; j++) if (b[i + j] !== palabra.charCodeAt(j)) continue busca;
    return i;
  }
  return -1;
}

export function cabeceraDeImagen(b: Uint8Array): Cabecera | null {
  if (b.length < 26) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) === 0x89504e47) {
    return { mime: 'image/png', ancho: v.getUint32(16), alto: v.getUint32(20), animada: buscar(b, 'acTL', 4096) > 0 };
  }
  if (letras(b, 0, 4) === 'GIF8') {
    return { mime: 'image/gif', ancho: v.getUint16(6, true), alto: v.getUint16(8, true), animada: buscar(b, 'NETSCAPE2.0', 4096) > 0 };
  }
  if (letras(b, 0, 2) === 'BM') {
    return { mime: 'image/bmp', ancho: Math.abs(v.getInt32(18, true)), alto: Math.abs(v.getInt32(22, true)), animada: false };
  }
  if (letras(b, 0, 4) === 'RIFF' && letras(b, 8, 4) === 'WEBP' && b.length >= 30) {
    const clase = letras(b, 12, 4);
    if (clase === 'VP8X') {
      const tres = (p: number) => 1 + b[p]! + (b[p + 1]! << 8) + (b[p + 2]! << 16);
      return { mime: 'image/webp', ancho: tres(24), alto: tres(27), animada: (b[20]! & 2) !== 0 };
    }
    if (clase === 'VP8L') {
      const n = v.getUint32(21, true);
      return { mime: 'image/webp', ancho: 1 + (n & 0x3fff), alto: 1 + ((n >>> 14) & 0x3fff), animada: false };
    }
    return { mime: 'image/webp', ancho: v.getUint16(26, true) & 0x3fff, alto: v.getUint16(28, true) & 0x3fff, animada: false };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    // De marcador en marcador hasta el que dice el tamaño (SOF).
    for (let p = 2; p + 9 < b.length; ) {
      if (b[p] !== 0xff) return null;
      const m = b[p + 1]!;
      if (m === 0xff) {
        p++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { mime: 'image/jpeg', alto: v.getUint16(p + 5), ancho: v.getUint16(p + 7), animada: false };
      if (m === 0xda) return null;
      p += m === 0x01 || (m >= 0xd0 && m <= 0xd8) ? 2 : 2 + v.getUint16(p + 2);
    }
    return null;
  }
  if (letras(b, 4, 4) === 'ftyp' && /^(?:avif|avis|heic|heix|mif1|msf1)/.test(letras(b, 8, 4))) {
    // Su tamaño va en cajas `ispe`, una por cada parte: manda la mayor.
    let ancho = 0;
    let alto = 0;
    const fin = Math.min(b.length - 16, 65_536);
    for (let p = 0; p < fin; p++) {
      if (b[p] !== 0x69 || v.getUint32(p) !== 0x69737065) continue;
      ancho = Math.max(ancho, v.getUint32(p + 8));
      alto = Math.max(alto, v.getUint32(p + 12));
    }
    return ancho ? { mime: /^avi/.test(letras(b, 8, 4)) || buscar(b, 'avif', 64) > 0 ? 'image/avif' : 'image/heic', ancho, alto, animada: letras(b, 8, 4) === 'avis' } : null;
  }
  if (v.getUint32(0, true) === 0x00010000 && v.getUint16(4, true) > 0) return { mime: 'image/x-icon', ancho: b[6]! || 256, alto: b[7]! || 256, animada: false };
  return null;
}

/** El dibujo, con el lado más largo en `lado` píxeles como mucho. */
export async function aPixeles(b: Uint8Array, c: Cabecera, lado: number): Promise<ImageBitmap> {
  if (!c.ancho || !c.alto) throw new FalloAlVer('roto');
  if (c.ancho > 30_000 || c.alto > 30_000 || c.ancho * c.alto > 120_000_000) throw new FalloAlVer('grande');
  const tope = Math.min(lado, TOPES.lado);
  const archivo = new Blob([b as BlobPart], { type: c.mime });
  const opciones: ImageBitmapOptions = {};
  if (Math.max(c.ancho, c.alto) > tope) {
    opciones.resizeQuality = 'high';
    if (c.ancho >= c.alto) opciones.resizeWidth = tope;
    else opciones.resizeHeight = tope;
  }
  let mapa: ImageBitmap;
  try {
    mapa = await createImageBitmap(archivo, opciones);
  } catch {
    throw new FalloAlVer('roto');
  }
  // Una foto girada (su cabecera lo dice) sale con los lados cambiados: puede pasarse del tope.
  if (mapa.width <= TOPES.lado && mapa.height <= TOPES.lado) return mapa;
  const k = tope / Math.max(mapa.width, mapa.height);
  return createImageBitmap(mapa, { resizeWidth: Math.max(1, Math.round(mapa.width * k)), resizeHeight: Math.max(1, Math.round(mapa.height * k)), resizeQuality: 'high' });
}
