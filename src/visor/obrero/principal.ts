/**
 * El obrero del cuarto: lee un archivo que ha mandado otro y devuelve lo que se
 * ve. Un archivo por obrero; cuando se cierra el visor, muere con él.
 *
 * El formato lo dicen los bytes, no el nombre: con el nombre solo se elige entre
 * formatos que por dentro son texto (HTML, SVG, CSV). Los PDF los lee otro
 * (`pdf.ts`), que pesa mucho más y solo se carga si hace falta.
 */
import { esCabeceraDeTar, inflar, leerDirectorio, leerEntrada, leerRar, leerTar, type Entrada, type LectorDeBytes } from '@panal/sdk/comprimidos';
import { FalloAlVer, TOPES, type Vista } from '../tipos';
import { aPixeles, cabeceraDeImagen } from './imagen';
import { atender } from './mensajes';
import { claseDeOficina, leerOficina } from './oficina';
import { aTexto, conLoInvisible, filasDeCsv, pareceTexto, textoALaVista, textoDeRtf } from './texto';

const MB = 1024 * 1024;
/** Lo más que se saca de un comprimido para enseñarlo aparte. */
const TOPE_ENTRADA = 64 * MB;

let lector: LectorDeBytes | null = null;
let entradas: Entrada[] = [];
let imagenes: Entrada[] = [];

const deBlob = (b: Blob): LectorDeBytes => ({ size: b.size, leer: async (desde, hasta) => new Uint8Array(await b.slice(Math.max(0, desde), Math.max(desde, Math.min(hasta, b.size))).arrayBuffer()) });
const deBytes = (b: Uint8Array): LectorDeBytes => ({ size: b.length, leer: async (desde, hasta) => b.subarray(Math.max(0, desde), Math.min(hasta, b.length)) });
const extension = (n: string): string => /\.([a-z0-9]{1,10})\s*$/i.exec(n)?.[1]?.toLowerCase() ?? '';
const latin = (b: Uint8Array, p: number, n: number): string => String.fromCharCode(...b.subarray(p, p + n));

/** Un audio o un vídeo, por sus primeros bytes. */
function medio(b: Uint8Array, ext: string): { video: boolean; mime: string } | null {
  const a = latin(b, 0, 4);
  if (latin(b, 4, 4) === 'ftyp') {
    const audio = /^M4[AB]/.test(latin(b, 8, 4)) || ext === 'm4a';
    return { video: !audio, mime: audio ? 'audio/mp4' : 'video/mp4' };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { video: true, mime: 'video/webm' };
  if (a === 'OggS') return { video: false, mime: 'audio/ogg' };
  if (a === 'RIFF' && latin(b, 8, 4) === 'WAVE') return { video: false, mime: 'audio/wav' };
  if (a === 'fLaC') return { video: false, mime: 'audio/flac' };
  if (a.startsWith('ID3') || (b[0] === 0xff && (b[1]! & 0xe6) === 0xe2)) return { video: false, mime: 'audio/mpeg' };
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return { video: false, mime: 'audio/aac' };
  return null;
}

function comprimido(lista: Entrada[], total: number, seAbre: boolean): Vista {
  entradas = lista.filter((e) => !e.nombre.endsWith('/') && !e.enlace).slice(0, TOPES.entradas);
  return {
    tipo: 'comprimido',
    total: Math.max(total, entradas.length),
    entradas: entradas.map((e) => ({ nombre: conLoInvisible(e.nombre.slice(0, TOPES.nombre)).texto, tamano: e.descomprimido, cerrada: !seAbre || e.cifrada || e.descomprimido > TOPE_ENTRADA })),
  };
}

async function abrir(l: LectorDeBytes, nombre: string, lado: number): Promise<{ vista: Vista; pasar?: Transferable[] }> {
  lector = l;
  const ext = extension(nombre);
  const b = await l.leer(0, Math.min(l.size, 65_536));
  if (!l.size) return { vista: { tipo: 'texto', texto: '', cortado: false, raros: false } };

  const c = cabeceraDeImagen(b);
  if (c) {
    if (l.size > 60 * MB) throw new FalloAlVer('grande');
    const mapa = await aPixeles(l.size > b.length ? await l.leer(0, l.size) : b, c, lado);
    return { vista: { tipo: 'imagen', mapa, ancho: c.ancho, alto: c.alto, animada: c.animada }, pasar: [mapa] };
  }

  if (b[0] === 0x50 && b[1] === 0x4b) {
    const d = await leerDirectorio(l);
    if (!d) throw new FalloAlVer('roto');
    const clase = claseDeOficina(d);
    if (clase) {
      const doc = await leerOficina(clase, l, d);
      imagenes = doc.imagenes;
      return { vista: doc.vista };
    }
    return { vista: comprimido(d.entradas, d.total, true) };
  }
  if (b[0] === 0x1f && b[1] === 0x8b) {
    const r = await inflar(l, 'gzip', TOPE_ENTRADA);
    if (!r) throw new FalloAlVer('roto');
    if (!esCabeceraDeTar(r.bytes)) return abrir(deBytes(r.bytes), nombre.replace(/\.gz\s*$/i, ''), lado);
    lector = deBytes(r.bytes);
    const t = (await leerTar(lector)) ?? [];
    return { vista: comprimido(t, t.length, true) };
  }
  if (esCabeceraDeTar(b)) {
    const t = (await leerTar(l)) ?? [];
    return { vista: comprimido(t, t.length, true) };
  }
  if (latin(b, 0, 4) === 'Rar!') {
    // De un RAR solo se saben los nombres: abrirlo haría falta otro programa entero.
    const r = await leerRar(l);
    if (!r || r.cerrado) throw new FalloAlVer(r ? 'cerrado' : 'roto');
    return { vista: comprimido(r.entradas, r.entradas.length, false) };
  }
  const m = medio(b, ext);
  if (m) return { vista: { tipo: 'medio', ...m } };
  if (latin(b, 0, 5) === '{\\rtf') {
    const { texto, raros } = conLoInvisible(textoDeRtf(latin1(await l.leer(0, Math.min(l.size, 20 * MB)))));
    return { vista: { tipo: 'texto', texto: texto.trim(), cortado: l.size > 20 * MB, raros } };
  }
  if (!pareceTexto(b)) throw new FalloAlVer('formato');

  const tope = 4 * MB;
  const bytes = l.size > b.length ? await l.leer(0, Math.min(l.size, tope)) : b;
  if (ext === 'csv' || ext === 'tsv') {
    const { texto } = conLoInvisible(aTexto(bytes));
    const { filas, cortada } = filasDeCsv(texto);
    return { vista: { tipo: 'hojas', cortado: false, hojas: [{ nombre: '', filas, cortada: cortada || l.size > tope }] } };
  }
  const v = textoALaVista(bytes, l.size <= tope);
  // La página se pinta con el texto tal cual: marcar lo invisible es para leer el código.
  const svg = ext === 'svg' || (ext !== 'html' && ext !== 'htm' && /^\s*(?:<\?xml[^>]{0,200}>\s*)?(?:<!--[^]{0,2000}?-->\s*)?(?:<!DOCTYPE svg[^>]{0,400}>\s*)?<svg[\s>]/i.test(v.texto.slice(0, 4_000)));
  if (svg || /^(?:x?html?|xht)$/.test(ext) || /^\s*<(?:!doctype html|html)[\s>]/i.test(v.texto.slice(0, 1_000))) {
    return { vista: { tipo: 'pagina', fuente: v.texto, svg, cortado: v.cortado, raros: v.raros } };
  }
  return { vista: { tipo: 'texto', ...v } };
}

/** Un byte, una letra: para lo que es ASCII con códigos (RTF). */
function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

atender(async (p) => {
  const i = typeof p.i === 'number' ? p.i : -1;
  const lado = typeof p.lado === 'number' ? Math.min(TOPES.lado, Math.max(64, p.lado)) : 2_000;
  if (p.que === 'abrir' && p.archivo instanceof Blob) {
    const r = await abrir(deBlob(p.archivo), String(p.nombre ?? ''), lado);
    return { dato: r.vista, pasar: r.pasar };
  }
  if (p.que === 'imagen' && lector && imagenes[i]) {
    const b = await leerEntrada(lector, imagenes[i], 40 * MB);
    const c = b && cabeceraDeImagen(b);
    if (!c) throw new FalloAlVer('formato');
    const mapa = await aPixeles(b, c, lado);
    return { dato: mapa, pasar: [mapa] };
  }
  if (p.que === 'entrada' && lector && entradas[i]) {
    const b = await leerEntrada(lector, entradas[i], TOPE_ENTRADA);
    if (!b) throw new FalloAlVer('roto');
    const bytes = b.slice().buffer;
    return { dato: { nombre: entradas[i].nombre.replace(/\\/g, '/').split('/').pop() ?? '', bytes }, pasar: [bytes] };
  }
  throw new FalloAlVer('formato');
});
