/**
 * Panal — los modelos y datos de Python que ejecutan código al cargarlos.
 *
 * Un `pickle` no es un archivo de datos: es una lista de órdenes que Python
 * sigue al abrirlo, y una de ellas es «llama a esta función con estos
 * argumentos». Así se reparte malware dentro de modelos de IA (`.pkl`,
 * `.joblib`, `.pt`, `.ckpt`): quien lo carga para probarlo ya lo ha ejecutado.
 *
 * Aquí se leen las órdenes sin seguirlas y se apunta a qué funciones llama.
 * Las de una biblioteca de ciencia de datos son lo normal; `os.system`, no.
 */

/** Los módulos que usan los modelos y las tablas de verdad para reconstruirse. */
const DE_DATOS = /^(?:torch|numpy|scipy|sklearn|pandas|joblib|collections|copyreg|copy_reg|_codecs|datetime|decimal|fractions|uuid|pathlib|xgboost|lightgbm|catboost|statsmodels|transformers|tokenizers|spacy|gensim|nltk|PIL|cv2|pytorch_lightning|lightning|diffusers|omegaconf|argparse|fastai|skl2onnx|onnx|keras|tensorflow|jax|flax|polars|pyarrow|shapely|networkx|re|array|enum|dataclasses|threading|_thread|weakref|random|time|zoneinfo|pytz|dateutil)(?:\.|$)/;
/** De los módulos del propio Python, lo que reconstruye datos y nada más. */
const DE_SERIE = new Set(['object', 'set', 'frozenset', 'list', 'dict', 'tuple', 'bytearray', 'bytes', 'str', 'int', 'float', 'bool', 'complex', 'slice', 'range', 'type', 'print', 'Ellipsis', 'NotImplemented', 'long', 'unicode', 'xrange', 'basestring']);
/** Los que dan el equipo: ejecutar órdenes, abrir archivos, hablar por la red, cargar más código. */
const DAN_EL_EQUIPO = /^(?:os|posix|nt|subprocess|sys|shutil|socket|runpy|importlib|imp|pty|commands|webbrowser|ctypes|cffi|marshal|types|code|codeop|bdb|pdb|timeit|cProfile|profile|trace|pydoc|doctest|idlelib|platform|asyncio|multiprocessing|signal|urllib|urllib2|requests|httpx|aiohttp|http|ftplib|smtplib|telnetlib|paramiko|pip|setuptools|venv|ensurepip|tempfile|glob|fileinput|io|operator|functools|builtins|__builtin__|_posixsubprocess|_winapi|winreg)(?:\.|$)/;
/** Funciones de bibliotecas de datos que acaban ejecutando lo que se les pase. */
const PUERTAS_DE_ATRAS = /^(?:torch\.hub\.|torch\.(?:load|jit\.load|serialization\.load|package\.)|numpy\.testing\.|numpy\.(?:load|f2py)|pandas\.(?:read_pickle|eval|io\.)|joblib\.load|collections\.eval|transformers\.dynamic_module_utils|PIL\.ImageMath\.eval)/;

export interface LoQueLlama {
  /** Funciones que dan el equipo a quien hizo el archivo: `os.system`. */
  peligrosas: string[];
  /** Las que no se conocen: puede ser una clase propia del proyecto. */
  otras: string[];
}

/** Lo más que se sigue: un modelo de gigas tiene las órdenes al principio y los números después. */
const MAX_ORDENES = 400_000;

/** `c`, un módulo y una función (una o varias veces), y luego algo que solo tiene sentido en un pickle. */
// eslint-disable-next-line no-control-regex -- son órdenes de un pickle, que no es texto
const DE_LOS_ANTIGUOS = /^\(?(?:c[A-Za-z_][\w.]{0,60}\n[A-Za-z_][\w.]{0,60}\n){1,6}(?:[()\]}\x85-\x87\x8c\x94]|q[\x00-\x1f]|[XU][\x00-\x1f]|X[^\n]\x00\x00\x00|p\d{1,9}\n|S['"]|V[^\n]{0,300}\n(?:p\d{1,9}\n)?(?:t(?:p\d{1,9}\n)?R|\x85))/;

/** Si unos bytes son un pickle (protocolo 2 en adelante, o uno antiguo en texto que llama a algo). */
export function esPickle(b: Uint8Array): boolean {
  if (b.length < 4) return false;
  if (b[0] === 0x80) return b[1]! >= 2 && b[1]! <= 5;
  // Protocolos 0 y 1: empiezan por la orden, sin marca. Se reconoce el que llama a una función: `cos\nsystem\n(`.
  // Detrás del nombre tiene que venir otra orden: un `.gitignore` también son líneas sueltas que empiezan por «c».
  if (b[0] !== 0x63 && !(b[0] === 0x28 && b[1] === 0x63)) return false;
  return DE_LOS_ANTIGUOS.test(String.fromCharCode(...b.subarray(0, 1000)));
}

/**
 * Las funciones a las que llama un pickle, sin cargarlo. `null` si no se
 * entiende: cortado o con una orden que no existe.
 */
export function loQueLlama(b: Uint8Array): LoQueLlama | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const llamadas = new Set<string>();
  /** Los últimos textos que se han puesto en la pila, y los guardados: de ahí salen el módulo y la función. */
  const textos: string[] = [];
  const guardados = new Map<number, string>();
  let ultimo: string | null = null;
  let siguienteMemo = 0;
  let p = 0;
  let entero = false;

  const linea = (): string => {
    const fin = b.indexOf(10, p);
    if (fin < 0) throw new Error('cortado');
    const s = new TextDecoder().decode(b.subarray(p, Math.min(fin, p + 500)));
    p = fin + 1;
    return s;
  };
  const texto = (largo: number): void => {
    if (largo < 0 || p + largo > b.length) throw new Error('cortado');
    ultimo = largo <= 500 ? new TextDecoder().decode(b.subarray(p, p + largo)) : '';
    textos.push(ultimo);
    if (textos.length > 64) textos.shift();
    p += largo;
  };
  const salta = (largo: number): void => {
    if (largo < 0 || p + largo > b.length) throw new Error('cortado');
    p += largo;
    ultimo = null;
  };
  const u8 = () => b[p++]!;
  const u32 = () => ((p += 4), dv.getUint32(p - 4, true));
  const u64 = () => ((p += 8), dv.getUint32(p - 8, true) + dv.getUint32(p - 4, true) * 2 ** 32);

  try {
    for (let n = 0; n < MAX_ORDENES && p < b.length; n++) {
      const orden = b[p++]!;
      switch (orden) {
        case 0x2e: // «.» STOP. Puede haber otro pickle detrás: se sigue si lo parece.
          entero = true;
          if (!(b[p] === 0x80 && b[p + 1]! >= 2 && b[p + 1]! <= 5)) p = b.length;
          break;
        case 0x80: // PROTO
          p += 1;
          break;
        case 0x95: // FRAME
          p += 8;
          break;
        case 0x63: { // «c» GLOBAL: módulo y función, en dos líneas
          const modulo = linea();
          llamadas.add(`${modulo}.${linea()}`);
          break;
        }
        case 0x69: { // «i» INST: lo mismo, y además la llama
          const modulo = linea();
          llamadas.add(`${modulo}.${linea()}`);
          break;
        }
        case 0x93: { // STACK_GLOBAL: los dos textos de arriba
          const funcion = textos.pop() ?? '?';
          llamadas.add(`${textos.pop() ?? '?'}.${funcion}`);
          break;
        }
        // Textos: SHORT_BINUNICODE, BINUNICODE, BINUNICODE8, SHORT_BINSTRING, BINSTRING, UNICODE, STRING.
        case 0x8c: texto(u8()); break;
        case 0x58: texto(u32()); break;
        case 0x8d: texto(u64()); break;
        case 0x55: texto(u8()); break;
        case 0x54: texto(u32()); break;
        case 0x56:
        case 0x53: {
          ultimo = linea().replace(/^(['"])(.*)\1$/, '$2');
          textos.push(ultimo);
          break;
        }
        // Bytes: SHORT_BINBYTES, BINBYTES, BINBYTES8, BYTEARRAY8.
        case 0x43: salta(u8()); break;
        case 0x42: salta(u32()); break;
        case 0x8e:
        case 0x96: salta(u64()); break;
        // Guardar y recuperar: MEMOIZE, BINPUT, LONG_BINPUT, PUT / BINGET, LONG_BINGET, GET.
        case 0x94:
          if (ultimo !== null) guardados.set(siguienteMemo, ultimo);
          siguienteMemo++;
          break;
        case 0x71: { const i = u8(); if (ultimo !== null) guardados.set(i, ultimo); break; }
        case 0x72: { const i = u32(); if (ultimo !== null) guardados.set(i, ultimo); break; }
        case 0x70: { const i = Number(linea()); if (ultimo !== null) guardados.set(i, ultimo); break; }
        case 0x68: { const s = guardados.get(u8()); if (s !== undefined) textos.push(s); break; }
        case 0x6a: { const s = guardados.get(u32()); if (s !== undefined) textos.push(s); break; }
        case 0x67: { const s = guardados.get(Number(linea())); if (s !== undefined) textos.push(s); break; }
        // Números y referencias, que solo ocupan.
        case 0x4b: salta(1); break; // BININT1
        case 0x4d: salta(2); break; // BININT2
        case 0x4a: salta(4); break; // BININT
        case 0x47: salta(8); break; // BINFLOAT
        case 0x8a: salta(u8()); break; // LONG1
        case 0x8b: salta(u32()); break; // LONG4
        case 0x82: salta(1); break; // EXT1
        case 0x83: salta(2); break; // EXT2
        case 0x84: salta(4); break; // EXT4
        case 0x49: case 0x4c: case 0x46: case 0x50: linea(); ultimo = null; break; // INT, LONG, FLOAT, PERSID
        // Las que no llevan nada detrás.
        case 0x28: case 0x29: case 0x30: case 0x31: case 0x32: case 0x4e: case 0x51: case 0x52: case 0x5d: case 0x5b: case 0x61: case 0x62:
        case 0x64: case 0x65: case 0x6c: case 0x6f: case 0x73: case 0x74: case 0x75: case 0x7d: case 0x81: case 0x85: case 0x86: case 0x87:
        case 0x88: case 0x89: case 0x8f: case 0x90: case 0x91: case 0x92: case 0x97: case 0x98:
          ultimo = null;
          break;
        default:
          throw new Error('no es una orden de pickle');
      }
    }
  } catch {
    // Python también sigue las órdenes hasta donde puede: lo que ya se vio, vale.
  }
  if (!llamadas.size && !entero) return null;

  const peligrosas: string[] = [];
  const otras: string[] = [];
  for (const f of llamadas) {
    const punto = f.lastIndexOf('.');
    const modulo = f.slice(0, punto);
    const nombre = f.slice(punto + 1);
    const deSerie = /^(?:builtins|__builtin__)$/.test(modulo);
    if (deSerie && DE_SERIE.has(nombre)) continue;
    // `functools.partial` y `operator.itemgetter` salen en modelos normales y solos no hacen nada.
    if (/^(?:functools\.partial|operator\.(?:itemgetter|getitem|add)|io\.BytesIO|types\.(?:SimpleNamespace|MappingProxyType))$/.test(f)) continue;
    if (DAN_EL_EQUIPO.test(modulo) || PUERTAS_DE_ATRAS.test(f)) peligrosas.push(f);
    else if (!DE_DATOS.test(modulo)) otras.push(f);
  }
  return { peligrosas, otras };
}
