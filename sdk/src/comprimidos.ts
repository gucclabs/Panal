/**
 * Panal — leer un comprimido por dentro: ZIP, tar y gzip. De un RAR, los
 * nombres.
 *
 * Sin escribir nada en disco y sin descomprimir más de lo que se pide: el
 * archivo lo ha hecho otro, y puede decir que ocupa 1 KB y soltar gigas. Todo
 * tiene tope. Usa `DecompressionStream`, que está en el navegador, en la app y
 * en Node; en los móviles sin actualizar, que no saben abrir un ZIP con él,
 * descomprime a mano (`inflarAMano`).
 *
 * Un ZIP se lee por su directorio, al final, que es lo que leen los programas
 * que lo abren. Y se mira si está TRUCADO (`Directorio.trucos`): hecho para que
 * quien lo revisa y quien lo abre vean cosas distintas. Así reparte malware
 * Gootloader (cientos de ZIP pegados uno detrás de otro) y así se cuela un ZIP
 * detrás de una foto.
 */

/** De dónde se leen los bytes de un archivo, a pedazos (un Blob, un archivo del disco). */
export interface LectorDeBytes {
  readonly size: number;
  leer(desde: number, hasta: number): Promise<Uint8Array>;
}

export interface Entrada {
  nombre: string;
  metodo: number;
  cifrada: boolean;
  comprimido: number;
  descomprimido: number;
  /** Dónde está su cabecera local; si es `directa`, dónde empiezan sus datos. */
  desplazamiento: number;
  /** Un enlace (hecho en Unix): su contenido, o `destino`, es la ruta a la que apunta. */
  enlace: boolean;
  /** Los datos van justo en `desplazamiento`, sin cabecera delante (un tar, un gzip ya abierto). */
  directa?: boolean;
  /** En un tar o un RAR, a dónde apunta un enlace: lo dice su cabecera. */
  destino?: string;
  /** Un enlace duro: su destino se cuenta desde la raíz, no desde su carpeta. */
  duro?: boolean;
  /** El nombre que dice su cabecera local, si no es el del directorio. Se sabe al leerla. */
  otroNombre?: string;
}

export interface Directorio {
  entradas: Entrada[];
  /** Cuántas dice que hay: si son más que `entradas`, no se leyeron todas. */
  total: number;
  /**
   * Lo que tiene de raro su estructura, para enseñarlo: «ZIP + ZIP», un nombre
   * repetido… Vacío en uno normal.
   */
  trucos: string[];
  /** Lo que hay delante del primer archivo: en un ZIP normal, 0. */
  delante: number;
  /** Si acaba justo donde acaba el archivo. */
  alFinal: boolean;
}

/** Unos bytes que ya están en memoria, leídos como si fueran a pedazos. */
export function lectorDe(b: Uint8Array): LectorDeBytes {
  return { size: b.length, leer: async (desde, hasta) => b.subarray(Math.max(0, desde), Math.min(hasta, b.length)) };
}

/** Las entradas que se leen como mucho. */
const MAX_ENTRADAS = 20_000;

// ---------------------------------------------------------------------------
// Descomprimir con tope
// ---------------------------------------------------------------------------

/**
 * Descomprime sin pasar de `max` bytes, se declare lo que se declare: un
 * archivo hecho a propósito puede decir 1 KB y soltar gigas. `completo` dice
 * si llegó al final; si no, `bytes` es el principio (lo que se pidió, o lo que
 * salió de un trozo cortado).
 */
export async function inflar(
  datos: Uint8Array | LectorDeBytes,
  formato: 'deflate' | 'deflate-raw' | 'gzip',
  max: number,
): Promise<{ bytes: Uint8Array; completo: boolean } | null> {
  if (max <= 0) return null;
  const ds = descompresor(formato);
  if (!ds) return formato === 'deflate-raw' && datos instanceof Uint8Array ? inflarAMano(datos, max) : null;
  const escritor = ds.writable.getWriter();
  const lector = ds.readable.getReader();
  let parar = false;
  if (datos instanceof Uint8Array) {
    // Una copia propia: no se admite una vista sobre un buffer compartido.
    escritor.write(datos.slice()).catch(() => {});
    escritor.close().catch(() => {});
  } else {
    // A pedazos: cada uno espera a que se haya leído lo que suelta el anterior.
    void (async () => {
      try {
        for (let p = 0; p < datos.size && !parar; p += 1024 * 1024) await escritor.write((await datos.leer(p, Math.min(datos.size, p + 1024 * 1024))).slice());
        await escritor.close();
      } catch {
        // Roto, cortado, o ya se leyó bastante: lo que salga por el otro lado es lo que vale.
        escritor.abort().catch(() => {});
      }
    })();
  }
  const partes: Uint8Array[] = [];
  let total = 0;
  let completo = false;
  try {
    for (;;) {
      const { value, done } = await lector.read();
      if (done) {
        completo = true;
        break;
      }
      partes.push(value);
      total += value.byteLength;
      if (total > max) break;
    }
  } catch {
    // Datos rotos o cortados: vale lo que salió hasta ahí.
  }
  parar = true;
  lector.cancel().catch(() => {});
  if (!partes.length) return completo ? { bytes: new Uint8Array(0), completo } : null;
  const salida = new Uint8Array(Math.min(total, max));
  let o = 0;
  for (const p of partes) {
    if (o >= salida.length) break;
    const trozo = p.subarray(0, salida.length - o);
    salida.set(trozo, o);
    o += trozo.length;
  }
  return { bytes: salida, completo: completo && total <= max };
}

/** El del navegador, o null si no lo tiene: `deflate-raw` llegó en Chrome 103, y hay WebViews más viejos. */
function descompresor(formato: 'deflate' | 'deflate-raw' | 'gzip'): DecompressionStream | null {
  try {
    return new DecompressionStream(formato);
  } catch {
    return null;
  }
}

/** Cuánto suman las longitudes y las distancias de un deflate, y cuántos bits más llevan (RFC 1951, 3.2.5). */
const LARGOS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LARGOS_MAS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const LEJOS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const LEJOS_MAS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDEN_DE_LARGOS = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Un código de Huffman: cuántos hay de cada largo y a qué símbolo corresponde cada uno. */
interface Huffman {
  cuantos: Uint16Array;
  simbolos: Uint16Array;
}

function huffman(largos: ArrayLike<number>): Huffman {
  const cuantos = new Uint16Array(16);
  for (let i = 0; i < largos.length; i++) cuantos[largos[i]!]!++;
  cuantos[0] = 0;
  const sitio = new Uint16Array(16);
  for (let l = 1; l < 15; l++) sitio[l + 1] = sitio[l]! + cuantos[l]!;
  const simbolos = new Uint16Array(largos.length);
  for (let i = 0; i < largos.length; i++) if (largos[i]) simbolos[sitio[largos[i]!]!++] = i;
  return { cuantos, simbolos };
}

/**
 * Deflate a mano, con el mismo tope que el otro. Solo hace falta en un WebView
 * sin actualizar: sin esto, allí no se vería nada de lo que hay en un ZIP.
 * Exportado para probarlo: en Node siempre está el del sistema.
 */
export function inflarAMano(b: Uint8Array, max: number): { bytes: Uint8Array; completo: boolean } | null {
  let salida = new Uint8Array(Math.min(max, Math.max(1024, b.length * 4)));
  let n = 0;
  let p = 0;
  let guardado = 0;
  let cuantosBits = 0;
  const CORTADO = new Error('cortado');
  const bits = (cuantos: number): number => {
    while (cuantosBits < cuantos) {
      if (p >= b.length) throw CORTADO;
      guardado |= b[p++]! << cuantosBits;
      cuantosBits += 8;
    }
    const v = guardado & ((1 << cuantos) - 1);
    guardado >>>= cuantos;
    cuantosBits -= cuantos;
    return v;
  };
  const simbolo = (h: Huffman): number => {
    let codigo = 0;
    let primero = 0;
    let sitio = 0;
    for (let l = 1; l < 16; l++) {
      codigo |= bits(1);
      const hay = h.cuantos[l]!;
      if (codigo - hay < primero) return h.simbolos[sitio + codigo - primero]!;
      sitio += hay;
      primero = (primero + hay) << 1;
      codigo <<= 1;
    }
    throw CORTADO;
  };
  const pon = (v: number): void => {
    if (n >= max) throw CORTADO;
    if (n === salida.length) {
      const mas = new Uint8Array(Math.min(max, salida.length * 2));
      mas.set(salida);
      salida = mas;
    }
    salida[n++] = v;
  };
  const trozo = (letras: Huffman, lejos: Huffman): void => {
    for (;;) {
      const s = simbolo(letras);
      if (s < 256) pon(s);
      else if (s === 256) return;
      else {
        if (s > 285) throw CORTADO;
        const largo = LARGOS[s - 257]! + bits(LARGOS_MAS[s - 257]!);
        const d = simbolo(lejos);
        if (d > 29) throw CORTADO;
        const atras = LEJOS[d]! + bits(LEJOS_MAS[d]!);
        if (atras > n) throw CORTADO;
        for (let i = 0; i < largo; i++) pon(salida[n - atras]!);
      }
    }
  };
  let completo = false;
  try {
    for (let ultimo = 0; !ultimo; ) {
      ultimo = bits(1);
      const tipo = bits(2);
      if (tipo === 0) {
        guardado = 0;
        cuantosBits = 0;
        if (p + 4 > b.length) throw CORTADO;
        const largo = b[p]! | (b[p + 1]! << 8);
        p += 4;
        for (let i = 0; i < largo; i++) {
          if (p >= b.length) throw CORTADO;
          pon(b[p++]!);
        }
      } else if (tipo === 1) {
        const fijos = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
        trozo(huffman(fijos), huffman(new Uint8Array(30).fill(5)));
      } else if (tipo === 2) {
        const letras = bits(5) + 257;
        const lejos = bits(5) + 1;
        const deLargos = new Uint8Array(19);
        for (let i = bits(4) + 4, k = 0; k < i; k++) deLargos[ORDEN_DE_LARGOS[k]!] = bits(3);
        const h = huffman(deLargos);
        const largos = new Uint8Array(letras + lejos);
        for (let i = 0; i < largos.length; ) {
          const s = simbolo(h);
          if (s < 16) largos[i++] = s;
          else {
            const veces = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
            const v = s === 16 ? (largos[i - 1] ?? 0) : 0;
            for (let k = 0; k < veces && i < largos.length; k++) largos[i++] = v;
          }
        }
        trozo(huffman(largos.subarray(0, letras)), huffman(largos.subarray(letras)));
      } else throw CORTADO;
    }
    completo = true;
  } catch {
    // Cortado, roto o por encima del tope: vale lo que salió hasta ahí.
  }
  return n || completo ? { bytes: salida.slice(0, n), completo } : null;
}

// ---------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------

/** Lo más que se lee del directorio de un ZIP: miles de entradas caben en mucho menos. */
const LIMITE_DIRECTORIO = 32 * 1024 * 1024;
const FIN = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const LOCALIZADOR_64 = 0x07064b50;
const FIN_64 = 0x06064b50;

const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** Un entero de 8 bytes. Los de un archivo de verdad caben de sobra en un número. */
const grande = (dv: DataView, p: number) => dv.getUint32(p, true) + dv.getUint32(p + 4, true) * 2 ** 32;

/** La firma de 4 bytes que hay en `p`, o -1 si no cabe. */
async function firmaEn(lector: LectorDeBytes, p: number): Promise<number> {
  if (p < 0 || p + 4 > lector.size) return -1;
  const b = await lector.leer(p, p + 4);
  return b.length < 4 ? -1 : vista(b).getUint32(0, true);
}

interface Fin {
  /** Dónde está, en el archivo. */
  p: number;
  total: number;
  largo: number;
  inicio: number;
  /** Si su comentario llega justo al final del archivo, como en uno normal. */
  cuadra: boolean;
}

/** Los finales de directorio que hay en los últimos 64 KB, del último al primero. */
async function finales(lector: LectorDeBytes): Promise<Fin[]> {
  const desdeCola = Math.max(0, lector.size - 65_557);
  const cola = await lector.leer(desdeCola, lector.size);
  const dv = vista(cola);
  const salida: Fin[] = [];
  for (let i = cola.length - 22; i >= 0 && salida.length < 8; i--) {
    if (cola[i] !== 0x50 || dv.getUint32(i, true) !== FIN) continue;
    const f: Fin = {
      p: desdeCola + i,
      total: dv.getUint16(i + 10, true),
      largo: dv.getUint32(i + 12, true),
      inicio: dv.getUint32(i + 16, true),
      cuadra: i + 22 + dv.getUint16(i + 20, true) === cola.length,
    };
    // ZIP64: los números de verdad están en otro registro, justo delante.
    if (i >= 20 && dv.getUint32(i - 20, true) === LOCALIZADOR_64) {
      const p64 = grande(dv, i - 20 + 8);
      const r = p64 + 56 <= lector.size ? await lector.leer(p64, p64 + 56) : new Uint8Array(0);
      if (r.length === 56 && vista(r).getUint32(0, true) === FIN_64) {
        f.total = grande(vista(r), 32);
        f.largo = grande(vista(r), 40);
        f.inicio = grande(vista(r), 48);
        f.p = p64;
      }
    }
    salida.push(f);
  }
  return salida;
}

/**
 * El directorio central de un ZIP: nombres y tamaños sin descomprimir nada, y
 * lo que tenga de trucado. `null` si no es un ZIP que se pueda leer.
 */
export async function leerDirectorio(lector: LectorDeBytes): Promise<Directorio | null> {
  const candidatos = await finales(lector);
  const trucos: string[] = [];
  // El que usan los programas: el último cuyo directorio está donde dice, o
  // justo delante si el ZIP va pegado detrás de otra cosa.
  let elegido: { fin: Fin; prefijo: number } | null = null;
  let validos = 0;
  for (const fin of candidatos) {
    const real = fin.p - fin.largo;
    const dondeDice = fin.total === 0 ? fin.largo === 0 : (await firmaEn(lector, fin.inicio)) === CENTRAL;
    const delante = real !== fin.inicio && fin.total > 0 && real > 0 && (await firmaEn(lector, real)) === CENTRAL;
    if (!dondeDice && !delante) continue;
    // Un ZIP guardado dentro de otro deja su propio final en medio del archivo:
    // no llega hasta el fin del archivo, y ese no cuenta.
    if (fin.cuadra || !elegido) validos++;
    if (!elegido) elegido = { fin, prefijo: dondeDice && !delante ? 0 : real - fin.inicio };
    // Donde dice hay un directorio y pegado a su final hay otro: son dos.
    if (dondeDice && delante && real !== fin.inicio) trucos.push('ZIP + ZIP');
  }
  if (!elegido) return null;
  if (validos > 1) trucos.push('ZIP + ZIP');

  const { fin, prefijo } = elegido;
  const inicio = fin.inicio + prefijo;
  // Del principio del directorio a su final, sin pasar del límite.
  const b = await lector.leer(inicio, Math.min(fin.p, inicio + LIMITE_DIRECTORIO));
  const dv = vista(b);
  let p = 0;
  const entradas: Entrada[] = [];
  while (entradas.length < MAX_ENTRADAS && p + 46 <= b.length && dv.getUint32(p, true) === CENTRAL) {
    const flags = dv.getUint16(p + 8, true);
    const largoNombre = dv.getUint16(p + 28, true);
    const largoExtra = dv.getUint16(p + 30, true);
    const largoComentario = dv.getUint16(p + 32, true);
    // Hecho en Unix (3) y con modo de enlace simbólico en los atributos.
    const enUnix = dv.getUint8(p + 5) === 3;
    const modo = dv.getUint32(p + 38, true) >>> 16;
    const e: Entrada = {
      nombre: new TextDecoder().decode(b.subarray(p + 46, p + 46 + largoNombre)),
      metodo: dv.getUint16(p + 10, true),
      cifrada: (flags & 1) === 1,
      comprimido: dv.getUint32(p + 20, true),
      descomprimido: dv.getUint32(p + 24, true),
      desplazamiento: dv.getUint32(p + 42, true),
      enlace: enUnix && (modo & 0o170000) === 0o120000,
    };
    ampliar64(e, b.subarray(p + 46 + largoNombre, p + 46 + largoNombre + largoExtra));
    e.desplazamiento += prefijo;
    entradas.push(e);
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  if (!entradas.length && fin.total > 0) return null;

  // Más archivos de los que dice su final: los programas que cuentan no los
  // ven. Los que pasan de 65 535 sin ser ZIP64 dan la vuelta al contador: esos no.
  if (entradas.length > fin.total && entradas.length < MAX_ENTRADAS && (entradas.length - fin.total) % 65_536 !== 0) {
    trucos.push(`${entradas.length} > ${fin.total}`);
  }
  const repetido = nombreRepetido(entradas);
  if (repetido) trucos.push(`2 × ${repetido}`);
  const delante = entradas.reduce((m, e) => Math.min(m, e.desplazamiento), entradas.length ? Number.MAX_SAFE_INTEGER : 0);
  if (delante > 0 && entradas.length && (await firmaEn(lector, 0)) === LOCAL) trucos.push('ZIP + ZIP');
  return { entradas, total: Math.max(fin.total, entradas.length), trucos: [...new Set(trucos)], delante, alFinal: fin.cuadra };
}

/** En ZIP64, los tamaños y el sitio de una entrada grande van en un campo aparte. */
function ampliar64(e: Entrada, extra: Uint8Array): void {
  const MAX = 0xffffffff;
  if (e.descomprimido !== MAX && e.comprimido !== MAX && e.desplazamiento !== MAX) return;
  const dv = vista(extra);
  for (let p = 0; p + 4 <= extra.length; p += 4 + dv.getUint16(p + 2, true)) {
    if (dv.getUint16(p, true) !== 1) continue;
    let q = p + 4;
    const siguiente = () => {
      const n = q + 8 <= extra.length ? grande(dv, q) : MAX;
      q += 8;
      return n;
    };
    if (e.descomprimido === MAX) e.descomprimido = siguiente();
    if (e.comprimido === MAX) e.comprimido = siguiente();
    if (e.desplazamiento === MAX) e.desplazamiento = siguiente();
    return;
  }
}

/** El primer archivo que sale dos veces con la misma ruta: cuál se abre depende del programa. */
function nombreRepetido(entradas: Entrada[]): string | null {
  const vistos = new Set<string>();
  for (const e of entradas) {
    if (e.nombre.endsWith('/')) continue;
    const ruta = e.nombre.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (vistos.has(ruta)) return ruta.split('/').pop() || ruta;
    vistos.add(ruta);
  }
  return null;
}

/** Lo que se compara de un nombre: sus letras ASCII. El resto cambia con la codificación de cada programa. */
const esqueleto = (s: string): string => s.replace(/[^\x21-\x7e]+/g, '').replace(/\\/g, '/');

/** Dónde empiezan los datos de una entrada, tras su cabecera local, o null si la cabecera no está. */
export async function inicioDeDatos(lector: LectorDeBytes, e: Entrada): Promise<number | null> {
  const p = e.desplazamiento;
  if (e.directa) return p;
  // La cabecera y el nombre de una vez: así se compara con el del directorio sin leer más.
  const cabecera = await lector.leer(p, p + 30 + Math.min(4096, e.nombre.length * 4 + 64));
  if (cabecera.length < 30) return null;
  const dv = vista(cabecera);
  if (dv.getUint32(0, true) !== LOCAL) return null;
  const largoNombre = dv.getUint16(26, true);
  if (30 + largoNombre <= cabecera.length) {
    const nombre = new TextDecoder().decode(cabecera.subarray(30, 30 + largoNombre));
    if (esqueleto(nombre) !== esqueleto(e.nombre)) e.otroNombre = nombre;
  } else if (cabecera.length === 30 + Math.min(4096, e.nombre.length * 4 + 64)) {
    e.otroNombre = '…';
  }
  return p + 30 + largoNombre + dv.getUint16(28, true);
}

/** Los bytes de una entrada, descomprimidos, o null si no se puede o pasa de `max`. */
export async function leerEntrada(lector: LectorDeBytes, e: Entrada, max: number): Promise<Uint8Array | null> {
  if (e.cifrada || e.descomprimido > max || e.comprimido > max) return null;
  const inicio = await inicioDeDatos(lector, e);
  if (inicio === null) return null;
  const datos = await lector.leer(inicio, inicio + e.comprimido);
  if (e.metodo === 0) return datos;
  if (e.metodo !== 8) return null;
  // El tamaño declarado puede mentir: se corta en `max`, no en lo que diga.
  const r = await inflar(datos, 'deflate-raw', max);
  return r?.completo ? r.bytes : null;
}

/** El principio de una entrada, hasta `max` bytes, sin descomprimirla entera. */
export async function leerPrincipio(lector: LectorDeBytes, e: Entrada, max: number): Promise<Uint8Array | null> {
  if (e.cifrada) return null;
  const inicio = await inicioDeDatos(lector, e);
  if (inicio === null) return null;
  const datos = await lector.leer(inicio, inicio + Math.min(e.comprimido, max));
  if (e.metodo === 0) return datos;
  if (e.metodo !== 8) return null;
  return (await inflar(datos, 'deflate-raw', max))?.bytes ?? null;
}

/**
 * Una entrada guardada sin comprimir, leída como un archivo aparte: un ZIP
 * dentro de otro se puede revisar así a pedazos, sea del tamaño que sea.
 */
export async function lectorDeEntrada(lector: LectorDeBytes, e: Entrada): Promise<LectorDeBytes | null> {
  if (e.cifrada || e.metodo !== 0) return null;
  const inicio = await inicioDeDatos(lector, e);
  if (inicio === null) return null;
  const size = Math.max(0, Math.min(e.comprimido, lector.size - inicio));
  return { size, leer: (desde, hasta) => lector.leer(inicio + Math.max(0, desde), inicio + Math.min(hasta, size)) };
}

// ---------------------------------------------------------------------------
// tar
// ---------------------------------------------------------------------------

/** Un trozo ya leído, para no pedir al disco cada cabecera de 512 bytes. */
function conVentana(lector: LectorDeBytes, ventana = 256 * 1024): LectorDeBytes {
  let desdeV = 0;
  let v = new Uint8Array(0);
  return {
    size: lector.size,
    leer: async (desde, hasta) => {
      if (hasta - desde > ventana) return lector.leer(desde, hasta);
      if (desde < desdeV || hasta > desdeV + v.length) {
        desdeV = desde;
        v = (await lector.leer(desde, Math.min(lector.size, desde + ventana))) as Uint8Array<ArrayBuffer>;
      }
      return v.subarray(desde - desdeV, hasta - desdeV);
    },
  };
}

const hastaCero = (b: Uint8Array): string => {
  const fin = b.indexOf(0);
  return new TextDecoder().decode(fin < 0 ? b : b.subarray(0, fin));
};

/** Un número de una cabecera de tar: octal en texto o, si es enorme, en binario. */
function numeroDeTar(b: Uint8Array): number {
  if ((b[0] ?? 0) & 0x80) {
    let n = (b[0]! & 0x7f);
    for (let i = 1; i < b.length; i++) n = n * 256 + b[i]!;
    return n;
  }
  const n = Number.parseInt(hastaCero(b).trim() || '0', 8);
  return Number.isFinite(n) ? n : -1;
}

/** Si unos bytes empiezan por una cabecera de tar: su suma de control cuadra. */
export function esCabeceraDeTar(b: Uint8Array): boolean {
  if (b.length < 512 || b[0] === 0) return false;
  let suma = 0;
  for (let i = 0; i < 512; i++) suma += i >= 148 && i < 156 ? 32 : b[i]!;
  return numeroDeTar(b.subarray(148, 156)) === suma;
}

/** Lo que dice un registro PAX: `«largo clave=valor\n»`, uno tras otro. */
function camposPax(texto: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const linea of texto.split('\n')) {
    const igual = linea.indexOf('=');
    const espacio = linea.indexOf(' ');
    if (igual > 0 && espacio > 0 && espacio < igual) m.set(linea.slice(espacio + 1, igual), linea.slice(igual + 1));
  }
  return m;
}

/** Las entradas de un tar, o null si no lo es. */
export async function leerTar(crudo: LectorDeBytes): Promise<Entrada[] | null> {
  const lector = conVentana(crudo);
  const entradas: Entrada[] = [];
  let nombreLargo: string | null = null;
  let enlaceLargo: string | null = null;
  let p = 0;
  for (let vueltas = 0; vueltas < MAX_ENTRADAS * 3 && entradas.length < MAX_ENTRADAS && p + 512 <= lector.size; vueltas++) {
    const c = (await lector.leer(p, p + 512)).slice();
    if (!esCabeceraDeTar(c)) {
      if (p === 0) return null;
      break; // Los bloques de ceros del final, o algo roto: hasta aquí.
    }
    const tipo = String.fromCharCode(c[156] || 48);
    const largo = Math.max(0, numeroDeTar(c.subarray(124, 136)));
    const datos = p + 512;
    p = datos + Math.ceil(largo / 512) * 512;
    if (tipo === 'L' || tipo === 'K' || tipo === 'x') {
      const texto = largo <= 64 * 1024 ? new TextDecoder().decode(await lector.leer(datos, datos + largo)) : '';
      if (tipo === 'L') nombreLargo = texto.replace(/\0+$/, '');
      else if (tipo === 'K') enlaceLargo = texto.replace(/\0+$/, '');
      else {
        const campos = camposPax(texto);
        nombreLargo = campos.get('path') ?? nombreLargo;
        enlaceLargo = campos.get('linkpath') ?? enlaceLargo;
      }
      continue;
    }
    if (tipo === 'g') continue;
    const esUstar = c[257] === 0x75 && c[258] === 0x73;
    const prefijo = esUstar ? hastaCero(c.subarray(345, 500)) : '';
    const corto = hastaCero(c.subarray(0, 100));
    const nombre: string = nombreLargo ?? (prefijo ? `${prefijo}/${corto}` : corto);
    const esEnlace = tipo === '1' || tipo === '2';
    entradas.push({
      nombre: tipo === '5' && !nombre.endsWith('/') ? `${nombre}/` : nombre,
      metodo: 0,
      cifrada: false,
      comprimido: esEnlace ? 0 : largo,
      descomprimido: esEnlace ? 0 : largo,
      desplazamiento: datos,
      directa: true,
      enlace: esEnlace,
      ...(esEnlace ? { destino: enlaceLargo ?? hastaCero(c.subarray(157, 257)) } : {}),
      ...(tipo === '1' ? { duro: true } : {}),
    });
    nombreLargo = null;
    enlaceLargo = null;
  }
  return entradas.length ? entradas : null;
}

// ---------------------------------------------------------------------------
// RAR: solo los nombres
// ---------------------------------------------------------------------------

/** El método de una entrada que se ve pero no se sabe descomprimir. */
const NO_SE_ABRE = 255;

export interface DirectorioRar {
  entradas: Entrada[];
  /** Con los nombres también cifrados: no se ve nada. */
  cerrado: boolean;
  /**
   * Flujos escondidos de Windows que escribirían fuera de la carpeta (`..`).
   * Así entró en 2025 un exploit de WinRAR: se veía un PDF y se instalaba un
   * programa que arranca con el equipo.
   */
  escondidos: string[];
}

/**
 * Lo que dice un RAR de lo que lleva dentro. Descomprimirlo no se sabe (es un
 * formato cerrado), pero su lista de archivos va en claro: con los nombres se
 * ve si lleva un programa o rutas que se salen de la carpeta.
 */
export async function leerRar(crudo: LectorDeBytes): Promise<DirectorioRar | null> {
  const firma = await crudo.leer(0, 8);
  if (firma.length < 7 || String.fromCharCode(...firma.subarray(0, 6)) !== 'Rar!\x1a\x07') return null;
  const lector = conVentana(crudo);
  return firma[6] === 1 ? rar5(lector) : firma[6] === 0 ? rar4(lector) : null;
}

const entradaDeRar = (nombre: string, datos: number, comprimido: number, descomprimido: number, seLee: boolean, cifrada: boolean): Entrada => ({
  nombre,
  metodo: seLee ? 0 : NO_SE_ABRE,
  cifrada,
  comprimido,
  descomprimido,
  desplazamiento: datos,
  directa: true,
  enlace: false,
});

/** RAR 5: bloques con números de largo variable (7 bits por byte). */
async function rar5(lector: LectorDeBytes): Promise<DirectorioRar> {
  const salida: DirectorioRar = { entradas: [], cerrado: false, escondidos: [] };
  let p = 8;
  for (let n = 0; n < MAX_ENTRADAS && p + 7 < lector.size; n++) {
    const b = (await lector.leer(p, Math.min(lector.size, p + 64 * 1024))).slice();
    let q = 4; // la suma de control
    const v = (): number => {
      let r = 0;
      for (let i = 0; i < 9 && q < b.length; i++) {
        const c = b[q++]!;
        r += (c & 0x7f) * 2 ** (7 * i);
        if (!(c & 0x80)) return r;
      }
      return r;
    };
    const largo = v();
    const finCabecera = q + largo;
    const tipo = v();
    const marcas = v();
    const extra = marcas & 1 ? v() : 0;
    const datos = marcas & 2 ? v() : 0;
    if (largo < 1 || finCabecera > b.length || tipo === 5) break;
    if (tipo === 4) {
      salida.cerrado = true;
      break;
    }
    if (tipo === 2 || tipo === 3) {
      const deArchivo = v();
      const descomprimido = v();
      v(); // atributos
      if (deArchivo & 2) q += 4;
      if (deArchivo & 4) q += 4;
      const compresion = v();
      v(); // sistema
      const largoNombre = v();
      const nombre = new TextDecoder().decode(b.subarray(q, Math.min(q + largoNombre, finCabecera)));
      // Lo que va detrás: cifrado (1), enlace (5), datos de un servicio (7).
      let cifrada = false;
      let destino: string | undefined;
      let duro = false;
      let deServicio = '';
      for (q = Math.max(q, finCabecera - extra); q < finCabecera; ) {
        const largoCampo = v();
        const finCampo = q + largoCampo;
        if (largoCampo < 1 || finCampo > finCabecera) break;
        const que = v();
        if (que === 1) cifrada = true;
        else if (que === 5) {
          duro = v() === 4;
          v();
          const l = v();
          destino = new TextDecoder().decode(b.subarray(q, Math.min(q + l, finCampo)));
        } else if (que === 7) deServicio = new TextDecoder().decode(b.subarray(q, finCampo));
        q = finCampo;
      }
      if (tipo === 2) {
        const e = entradaDeRar(deArchivo & 1 ? `${nombre}/` : nombre, p + finCabecera, datos, descomprimido, (compresion & 0x380) === 0, cifrada);
        salida.entradas.push(destino === undefined ? e : { ...e, enlace: true, destino, ...(duro ? { duro } : {}) });
      } else if (nombre === 'STM' && /(?:^|[\\/:])\.\.[\\/]/.test(deServicio)) {
        salida.escondidos.push(deServicio.replace(/\0/g, ''));
      }
    }
    p += finCabecera + datos;
  }
  return salida;
}

/** RAR 4 y anteriores: cabeceras de largo fijo. */
async function rar4(lector: LectorDeBytes): Promise<DirectorioRar> {
  const salida: DirectorioRar = { entradas: [], cerrado: false, escondidos: [] };
  let p = 7;
  for (let n = 0; n < MAX_ENTRADAS && p + 7 <= lector.size; n++) {
    const b = (await lector.leer(p, Math.min(lector.size, p + 64 * 1024))).slice();
    const dv = vista(b);
    const tipo = b[2]!;
    const marcas = dv.getUint16(3, true);
    const largo = dv.getUint16(5, true);
    if (largo < 7 || tipo === 0x7b) break;
    // 0x73 es la cabecera del archivo: con 0x80, los nombres también van cifrados.
    if (tipo === 0x73 && marcas & 0x80) {
      salida.cerrado = true;
      break;
    }
    let datos = 0;
    if ((tipo === 0x74 || tipo === 0x7a) && b.length >= 32) {
      const altos = marcas & 0x100 && b.length >= 40;
      datos = dv.getUint32(7, true) + (altos ? dv.getUint32(32, true) * 2 ** 32 : 0);
      const descomprimido = dv.getUint32(11, true) + (altos ? dv.getUint32(36, true) * 2 ** 32 : 0);
      const metodo = b[25]!;
      const largoNombre = dv.getUint16(26, true);
      const atributos = dv.getUint32(28, true);
      const desde = altos ? 40 : 32;
      if (tipo === 0x74 && desde + largoNombre <= b.length) {
        // El nombre en claro y, tras un cero, otra copia en su propio Unicode: vale la primera.
        const nombre = hastaCero(b.subarray(desde, desde + largoNombre)).replace(/\\/g, '/');
        const carpeta = (marcas & 0xe0) === 0xe0;
        const e = entradaDeRar(carpeta ? `${nombre}/` : nombre, p + largo, datos, descomprimido, metodo === 0x30, (marcas & 4) !== 0);
        // Hecho en Unix (3) y con modo de enlace: su contenido es la ruta.
        salida.entradas.push(b[15] === 3 && (atributos & 0o170000) === 0o120000 ? { ...e, enlace: true } : e);
      }
    } else if (marcas & 0x8000 && b.length >= 11) {
      datos = dv.getUint32(7, true);
    }
    p += largo + datos;
  }
  return salida;
}
