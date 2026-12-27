/**
 * Panal — lo que un código hace, leyéndolo sin ejecutarlo.
 *
 * `revision.ts` mira qué ES un archivo; esto lee el código y las páginas que
 * lleva dentro y busca lo que hacen los ataques de hoy contra quien trabaja por
 * internet:
 *
 *   - Código que ESCONDE lo que hace (`pareceOfuscado`): se descifra o se baja
 *     de internet y se ejecuta.
 *   - Código que NO SE VE al leerlo (`noSeVe`): empujado fuera de la pantalla
 *     con cientos de espacios —así viene el cargador en las «pruebas técnicas»
 *     falsas— o escrito con caracteres sin dibujo.
 *   - Código que ROBA (`loQueRoba`): busca en el disco las claves de las
 *     extensiones de wallet y las contraseñas del navegador, manda tus variables
 *     de entorno, cambia la dirección que copias, abre tu equipo a otro.
 *   - Órdenes para tu asistente de IA (`ordenesParaIA`): texto escondido, o un
 *     archivo de instrucciones que le dice que ejecute algo sin contártelo.
 *   - Páginas trampa (`trampaEnPagina`): las que sueltan un archivo al abrirlas,
 *     mandan tu contraseña a otro sitio o te piden tu frase de recuperación.
 *
 * Y se lee como lo leería la máquina, no como está escrito: `'child_'+'process'`,
 * `\x65val` o un programa guardado en base64 dentro de otro se deshacen antes de
 * mirarlos (`deshecho`, `capas`).
 *
 * NADA DE ESTO ES UN ANTIVIRUS, y ninguna de estas señales es una prueba. Un
 * agente que programa puede entregar algo de esto a propósito: son avisos.
 *
 * NADA SE ATASCA. Cada expresión empieza en una palabra concreta y sus tramos
 * están acotados: un `.*` o un `+` sin tope volvería a ser lo de F-3
 * (SECURITY.md), un archivo hecho a propósito que deja colgada la revisión. Sin
 * `\p{…}` ni lookbehind, que la app corre en WebViews viejos.
 */

import { stripHiddenText } from './texto-oculto.js';

// ---------------------------------------------------------------------------
// Leer un código una sola vez
// ---------------------------------------------------------------------------

/**
 * Busca muchas palabras a la vez en una sola pasada (Aho-Corasick), sin mirar
 * mayúsculas y con las barras de una ruta escritas de cualquier manera: `/`,
 * `\`, `\\` o a trozos (`path.join('Local Storage', 'leveldb')`). Un proyecto trae cientos de archivos y hay que leerlos en un
 * teléfono: una pasada por palabra serían doscientas.
 */
class Buscador {
  /** A qué clase de letra pertenece cada carácter; 0, ninguna de las que se buscan. */
  private readonly clase = new Uint8Array(128);
  private readonly ancho: number;
  private readonly barra: number;
  /** Estado y letra → estado siguiente. */
  private readonly ir: Int32Array;
  /** Qué palabra acaba en cada estado (+1), y el estado más corto en el que acaba otra. */
  private readonly dice: Int32Array;
  private readonly salto: Int32Array;

  constructor(private readonly palabras: string[]) {
    let n = 0;
    for (const p of palabras) for (let i = 0; i < p.length; i++) if (!this.clase[p.charCodeAt(i)]) this.clase[p.charCodeAt(i)] = ++n;
    for (let c = 65; c <= 90; c++) this.clase[c] = this.clase[c + 32]!;
    this.clase[92] = this.clase[47]!; // la barra invertida
    this.barra = this.clase[47]!;
    this.ancho = n + 1;
    const maximo = palabras.reduce((t, p) => t + p.length, 1);
    this.ir = new Int32Array(maximo * this.ancho);
    this.dice = new Int32Array(maximo);
    this.salto = new Int32Array(maximo);
    let estados = 1;
    palabras.forEach((p, k) => {
      let e = 0;
      for (let i = 0; i < p.length; i++) {
        const donde = e * this.ancho + this.clase[p.charCodeAt(i)]!;
        if (!this.ir[donde]) this.ir[donde] = estados++;
        e = this.ir[donde]!;
      }
      this.dice[e] = k + 1;
    });
    // Por anchura: a dónde se va desde cada estado cuando la palabra que se seguía se corta.
    const falla = new Int32Array(estados);
    const cola: number[] = [];
    for (let c = 1; c < this.ancho; c++) if (this.ir[c]) cola.push(this.ir[c]!);
    for (let q = 0; q < cola.length; q++) {
      const e = cola[q]!;
      const f = falla[e]!;
      this.salto[e] = this.dice[f] ? f : this.salto[f]!;
      for (let c = 1; c < this.ancho; c++) {
        const donde = e * this.ancho + c;
        const sigue = this.ir[donde]!;
        if (sigue) {
          falla[sigue] = this.ir[f * this.ancho + c]!;
          cola.push(sigue);
        } else this.ir[donde] = this.ir[f * this.ancho + c]!;
      }
    }
  }

  /** Cuáles salen en el texto, por su número. */
  en(texto: string): Uint8Array {
    const sale = new Uint8Array(this.palabras.length);
    const { clase, ancho, barra, ir, dice, salto } = this;
    let e = 0;
    let antes = 0;
    for (let i = 0; i < texto.length; i++) {
      const codigo = texto.charCodeAt(i);
      let c = codigo < 128 ? clase[codigo]! : 0;
      if (esComilla(codigo)) {
        // `'a', 'b'` vale por `a/b`.
        const sigue = trasComa(texto, i + 1);
        if (sigue > 0) {
          i = sigue;
          c = barra;
        }
      }
      if (c === barra && antes === barra) continue;
      antes = c;
      e = c ? ir[e * ancho + c]! : 0;
      for (let q = dice[e] ? e : salto[e]!; q; q = salto[q]!) sale[dice[q]! - 1] = 1;
    }
    return sale;
  }
}

const esComilla = (c: number) => c === 39 || c === 34 || c === 96;
/** Si desde ahí va una coma y se abre otra comilla (con espacios en medio, pocos), dónde está esa comilla; si no, 0. */
function trasComa(s: string, i: number): number {
  let coma = false;
  for (const fin = i + 40; i < fin; i++) {
    const c = s.charCodeAt(i);
    if (c === 32 || c === 10 || c === 13 || c === 9) continue;
    if (c === 44 && !coma) coma = true;
    else return coma && esComilla(c) ? i : 0;
  }
  return 0;
}

/** Las palabras que se buscan, con el número de cada una. Se llena al definir los patrones y las pistas. */
const NUMERO = new Map<string, number>();
let buscador: Buscador | undefined;
function apuntar(palabra: string): number {
  const p = palabra.toLowerCase().replace(/[\\/]+/g, '/');
  let n = NUMERO.get(p);
  if (n === undefined) NUMERO.set(p, (n = NUMERO.size));
  return n;
}

/** Un código ya leído: el texto y qué palabras de las que se buscan salen en él. */
interface Lectura {
  texto: string;
  sale: Uint8Array;
}
function leer(texto: string): Lectura {
  buscador ??= new Buscador([...NUMERO.keys()]);
  return { texto, sale: buscador.en(texto) };
}

/** Una expresión con `g`, y un trozo que lleva siempre lo que encuentra: si no sale, ni se prueba. */
interface Patron {
  si: number;
  re: RegExp;
  /** `exec(` de Python o PHP sí; `/x/.exec(` de JavaScript, que es una expresión regular, no. */
  noTrasPunto: boolean;
  /** Lo que tiene que haber justo antes, en las 24 letras de delante. */
  tras?: RegExp;
}
const p = (si: string, re: RegExp, noTrasPunto = false, tras?: RegExp): Patron => ({ si: apuntar(si), re, noTrasPunto, tras });

/** Si alguna de las expresiones sale en el código. */
function sale(l: Lectura, patrones: Patron[]): boolean {
  return patrones.some(({ si, re }) => {
    re.lastIndex = 0;
    return l.sale[si] === 1 && re.test(l.texto);
  });
}

/** Cuántas veces sale una expresión, contando hasta `tope`. */
function cuantasVeces(s: string, re: RegExp, tope: number): number {
  re.lastIndex = 0;
  let n = 0;
  while (n < tope && re.test(s)) n++;
  return n;
}

/** Lo más que se apunta de cada cosa: un MB de «eval(» son 200 000. */
const MAX_SITIOS = 200_000;

/** Dónde empieza cada coincidencia de los patrones, ordenado. */
function dondeSale(l: Lectura, patrones: Patron[]): number[] {
  const sitios: number[] = [];
  for (const { si, re, noTrasPunto, tras } of patrones) {
    if (l.sale[si] !== 1) continue;
    re.lastIndex = 0;
    for (let m = re.exec(l.texto); m && sitios.length < MAX_SITIOS; m = re.exec(l.texto)) {
      if (m[0].length === 0) re.lastIndex++;
      if (noTrasPunto && l.texto.charCodeAt(m.index - 1) === 46) continue; // «.»
      if (tras && !tras.test(l.texto.slice(Math.max(0, m.index - 24), m.index))) continue;
      sitios.push(m.index);
    }
  }
  return sitios.sort((a, b) => a - b);
}

/**
 * Lo que se descifra y se ejecuta, o lo que se baja y se ejecuta, va junto: a
 * menos de esto, unas diez líneas. Un archivo normal puede descifrar una
 * imagen arriba y llamar a git abajo; un cargador lo hace en el mismo sitio.
 */
const CERCA = 500;

/** Si algún sitio de `a` está a menos de `distancia` de alguno de `b`. Los dos, ordenados: una pasada. */
function cerca(a: number[], b: number[], distancia = CERCA): boolean {
  let j = 0;
  for (const x of a) {
    while (j < b.length && b[j]! < x - distancia) j++;
    if (j < b.length && b[j]! <= x + distancia) return true;
  }
  return false;
}

/** Si salen dos cosas, una cerca de la otra. */
function juntos(l: Lectura, unos: Patron[], otros: Patron[], distancia = CERCA): boolean {
  const a = dondeSale(l, unos);
  return a.length > 0 && cerca(a, dondeSale(l, otros), distancia);
}

/** Cuántas cosas distintas de una lista salen, como mucho, en un trozo de `distancia` caracteres. */
function variasJuntas(l: Lectura, cosas: Patron[][], distancia: number): number {
  const sitios = cosas.flatMap((patrones, k) => dondeSale(l, patrones).slice(0, 2000).map((x) => ({ x, k }))).sort((a, b) => a.x - b.x);
  const dentro = new Array<number>(cosas.length).fill(0);
  let distintas = 0;
  let mas = 0;
  let j = 0;
  for (const { x, k } of sitios) {
    if (dentro[k]!++ === 0) distintas++;
    while (sitios[j]!.x < x - distancia) if (--dentro[sitios[j++]!.k]! === 0) distintas--;
    mas = Math.max(mas, distintas);
  }
  return mas;
}

/** Si alguno de los sitios (ordenados) está en una línea de más de `n` caracteres. Una pasada. */
function enLineaLarga(s: string, sitios: number[], n: number): boolean {
  let fin = -1;
  for (const x of sitios) {
    if (x <= fin) continue; // en la misma línea que el anterior, que no era larga
    const desde = s.lastIndexOf('\n', x) + 1;
    const hasta = s.indexOf('\n', x);
    fin = hasta < 0 ? s.length : hasta;
    if (fin - desde > n) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Código que esconde lo que hace
// ---------------------------------------------------------------------------

/** Lo que ejecuta texto como código. */
const EJECUTA: Patron[] = [
  p('eval', /\beval\s{0,5}\(/g),
  // `Function("return this")()` es como las librerías piden el objeto global: no ejecuta nada de nadie.
  p('function', /\bnew\s{1,5}Function\s{0,5}\((?!\s{0,5}["'`]return (?:\(?this\)?|globalThis);?["'`])/g),
  p('function', /\bFunction\s{0,5}\(\s{0,5}["'`](?!return (?:\(?this\)?|globalThis);?["'`])/g),
  // `new Function.constructor('require', …)`: el mismo `new Function`, para que no se busque.
  p('function.constructor', /\bFunction\.constructor\b/g),
  p('asyncfunction', /\bnew\s{1,5}AsyncFunction\s{0,5}\(/g),
  p('runin', /\brunIn(?:This|New)?Context\s{0,5}\(/g),
  p('module._compile', /\bmodule\._compile\s{0,5}\(/g),
  // Por su nombre, entre corchetes: `globalThis["eval"](…)`. Una lista, `["Function"]`, no.
  p('eval', /[\w$)\]]\s{0,2}\[\s{0,3}["'`]eval["'`]\s{0,3}\]/g),
  p('function', /[\w$)\]]\s{0,2}\[\s{0,3}["'`]Function["'`]\s{0,3}\]/g),
  // `(()=>{}).constructor("código")`: el mismo `Function`, por el camino largo.
  p('.constructor', /\.constructor\s{0,3}\(\s{0,3}["'`](?!return this)/g),
  p('exec', /\bexec\s{0,5}\(/g, true),
  // PHP: `assert($codigo)` evalúa la cadena; con una constante es una comprobación.
  p('assert', /\bassert\s{0,5}\(\s{0,5}\$/g),
  p('create_function', /\bcreate_function\s{0,5}\(/g),
  p('iex', /\biex\b/gi),
  p('invoke-expression', /\binvoke-expression\b/gi),
  p('reflection.assembly', /\bReflection\.Assembly\]::Load/gi),
  p('scriptblock', /\bScriptBlock\]::Create\s{0,5}\(/gi),
  // Shell: `eval "$(…)"` ejecuta lo que saque lo de dentro.
  p('eval', /\beval\s{1,5}["']?\$\(/g),
];

/** De eso, lo que en JavaScript no puede ser otra cosa: `exec(` también es el nombre de una función cualquiera. */
const EVALUA = EJECUTA.slice(0, 5);

/** Los rodeos para ejecutar lo mismo sin escribir `eval(` ni `new Function(`. También los dan librerías honradas: solo cuentan junto a algo que baja o descifra. */
const RODEOS: Patron[] = [
  // `(0,eval)(x)`, `e = eval`, `.then(eval)`, `eval.call(null, x)`.
  p('eval', /\beval\s{0,3}\)\s{0,3}\((?!\?|\s{0,3}["'`]this["'`])/g, false, /[(,]\s{0,3}(?:\w{1,12}\.)?$/),
  p('eval', /\beval\s{0,3}(?:[;,)}\n]|$)/g, false, /(?:(?:^|[^=!<>])=|\.(?:then|map|forEach)\()\s{0,3}(?:\w{1,12}\.)?$/),
  p('eval', /\beval\.(?:call|apply|bind)\s{0,3}\(/g),
  // `Function(x)()`, `(()=>{}).constructor(x)()`, `Reflect.construct(Function, [x])`.
  p('function', /\bFunction\s{0,3}\(\s{0,3}[\w$.]{1,60}\s{0,3}\)\s{0,3}\(/g),
  p('.constructor', /\.constructor\s{0,3}\([^()"'`\n]{1,120}\)\s{0,3}\(/g),
  p('reflect', /\bReflect\.(?:construct|apply)\s{0,3}\(\s{0,3}(?:Function|eval)\b/g),
  // Un módulo de Node hecho a mano, con el código que se le dé.
  p('module.constructor', /\bmodule\.constructor\b/g),
  p('._compile', /\bprototype\._compile\b/g),
];
/** El lector de módulos que llevan dentro Vite y otros: con un rodeo lee un texto entre comillas, y lo que descifra es su propio WebAssembly. */
const esDelLector = (s: string, x: number) =>
  /\bfunction ?\w{0,4}\((\w{1,3})\) ?\{ ?try ?\{ ?return ?\(0, ?eval\)\(\1\) ?\}/.test(s.slice(Math.max(0, x - 40), x + 12)) && s.includes('AGFzbQ');

/**
 * Lo que descifra. `toString('base64')` CODIFICA y no está: en `Buffer.from`
 * cuenta solo un segundo argumento «base64» o «hex» de la misma llamada (el
 * primer argumento puede llevar un nivel de paréntesis, `x.slice(1)`).
 */
const DESCIFRA: Patron[] = [
  p('atob', /\batob\s{0,5}\(/g),
  p('buffer.from', /\bBuffer\.from\s{0,5}\((?:[^()\n;]|\([^()\n;]{0,100}\)){0,300}?,\s{0,5}["'`](?:base64|base64url|hex)["'`]/g),
  // Sin `\b` delante: también `urlsafe_b64decode`.
  p('b64decode', /b64decode\s{0,5}\(/g),
  p('base64_decode', /\bbase64_decode\s{0,5}\(/g),
  p('gzinflate', /\bgzinflate\s{0,5}\(/g),
  p('str_rot13', /\bstr_rot13\s{0,5}\(/g),
  p('frombase64string', /\bfrombase64string\s{0,5}\(/gi),
  p('base64', /\bbase64\s{1,5}(?:-d|-D|--decode)\b/g),
];

/**
 * Lo que también descifra o descomprime, pero que un programa normal usa para
 * otras cosas: solo cuenta junto a algo que EJECUTA, no junto a un `spawn`.
 */
const DESCIFRA_SI_EJECUTA: Patron[] = [
  p('.decompress', /\b(?:zlib|lzma|bz2|gzip)\.decompress\s{0,5}\(/g),
  p('sync', /\b(?:gunzipSync|inflateSync|inflateRawSync|brotliDecompressSync)\s{0,5}\(/g),
  p('bytes.fromhex', /\bbytes\.fromhex\s{0,5}\(\s{0,5}["'][0-9a-fA-F]{20}/g),
  p('decode', /\bb(?:16|32|85)decode\s{0,5}\(/g),
  p('marshal.loads', /\bmarshal\.loads\s{0,5}\(/g),
  p('codecs.decode', /\bcodecs\.decode\s{0,5}\(/g),
  p('gzuncompress', /\bgzuncompress\s{0,5}\(/g),
  p('createdecipheriv', /\bcreateDecipheriv\s{0,5}\(/g),
  p('fromcharcode', /\bString\.fromCharCode\s{0,5}\((?:\s{0,3}\d{1,3}\s{0,3},){12}/g),
];

/** Lo que lanza otro programa. */
const LANZA_PROCESO: Patron[] = [
  p('child_process', /\bchild_process\b/g),
  p('spawn', /\bspawn(?:Sync)?\s{0,5}\(/g),
  p('execsync', /\bexecSync\s{0,5}\(/g),
  p('execfile', /\bexecFile(?:Sync)?\s{0,5}\(/g),
  p('subprocess', /\bsubprocess\b/g),
  p('os.system', /\bos\.system\s{0,5}\(/g),
  p('os.popen', /\bos\.popen\s{0,5}\(/g),
  p('start-process', /\bstart-process\b/gi),
  p('shell_exec', /\bshell_exec\s{0,5}\(/g),
  p('proc_open', /\bproc_open\s{0,5}\(/g),
  p('passthru', /\bpassthru\s{0,5}\(/g),
  p('__import__', /\b__import__\s{0,5}\(\s{0,5}["'](?:os|subprocess|pty)["']/g),
];

/** Lo que baja algo de internet. */
const BAJA: Patron[] = [
  p('fetch', /\bfetch\s{0,5}\(/g),
  p('axios', /\baxios\b/g),
  p('.get', /\bhttps?\.get\s{0,5}\(/g),
  p('requests.', /\brequests\.(?:get|post|request)\s{0,5}\(/g),
  p('urlopen', /\burlopen\s{0,5}\(/g),
  p('invoke-', /\binvoke-(?:webrequest|restmethod)\b/gi),
  p('iwr', /\biwr\b/gi),
  p('irm', /\birm\b/gi),
  p('download', /\bdownload(?:string|data|file)\s{0,5}\(/gi),
  p('curl', /\bcurl\b/g),
  p('wget', /\bwget\b/g),
  // De una cadena de bloques: el programa se guarda en un contrato o en una
  // transacción, donde nadie lo puede retirar.
  p('eth_', /\beth_(?:call|getTransactionByHash)\b/g),
  p('gettransactionbyhash', /\bgetTransactionByHash\b/g),
  p('getsignaturesforaddress', /\bgetSignaturesForAddress\b/g),
];

/** `base64 -d | sh`, con hasta dos órdenes en medio (`| gunzip |`). */
const BASE64_A_SHELL = p('base64', /\bbase64\s{1,5}(?:-d|-D|--decode)\b[^\n|]{0,200}(?:\|[^\n|]{0,200}){0,2}\|\s{0,10}(?:sudo\s{1,10})?(?:ba|z|da)?sh\b/g);

/** Solo si el archivo nombra PowerShell: `sed -e 's/…/…/'` también es «-e» y un tramo de letras y barras. */
const NOMBRA_POWERSHELL: Patron[] = [p('powershell', /\bpowershell\b/gi), p('pwsh', /\bpwsh\b/gi)];
/**
 * PowerShell con el comando en base64: `-enc`, `-EncodedCommand` o cualquiera
 * de sus abreviaturas (PowerShell las acepta todas), y un bloque de 40 letras,
 * que ya es una orden de quince.
 */
const POWERSHELL_CODIFICADO = /-e[a-z]{0,14}\s{1,10}["']?[A-Za-z0-9+/]{40}/i;
/** Y con la ventana escondida: nadie que haga algo a la vista lo necesita. */
const VENTANA_ESCONDIDA = /-w[a-z]{0,11}\s{1,5}["']?(?:hidden\b|h\b|1\b)/i;

/** Lo que solo hace quien se esconde: basta con que salga. */
const SOLO_PARA_ESCONDER: Patron[] = [
  BASE64_A_SHELL,
  // `new Function('require', …)`: código de fuera al que se le da `require`, o
  // sea, el equipo entero. Es la firma del cargador de las pruebas técnicas
  // falsas; un proyecto normal no se lo pasa a nadie.
  p('require', /\bFunction(?:\.constructor)?\s{0,3}\)?\s{0,3}\(\s{0,5}["'`]require["'`]/g),
  // `import("data:text/javascript;base64,…")`: el programa va escrito dentro.
  p('data:', /\bimport\s{0,3}\(\s{0,3}["'`]data:(?:text|application)\/(?:javascript|ecmascript)/g),
  // Un programa que solo se entrega compilado o cifrado: no hay nada que leer.
  p('pyarmor', /\b__pyarmor(?:_\w{0,20})?__\b|\bpyarmor_runtime\b/g),
  p('bytenode', /\brequire\s{0,3}\(\s{0,3}["'`]bytenode["'`]/g),
];
/** Un nombre corto escrito letra a letra por su número: `'\x64\x6e\x73'` es «dns». Con cinco, no es casualidad. */
const NOMBRE_POR_NUMEROS = /["'`](?:\\x[2-7][0-9a-fA-F]){3,60}["'`]/g;
const POR_NUMEROS = apuntar('/x');
/** Los scripts de Windows que bajan algo con un objeto del sistema y lo lanzan con otro. */
const WINDOWS_BAJA: Patron[] = [
  p('adodb.stream', /\badodb\.stream\b/gi),
  p('xmlhttp', /\b(?:msxml2\.(?:server)?|microsoft\.)xmlhttp/gi),
  p('winhttp', /\bwinhttp\.winhttprequest/gi),
];
const WINDOWS_LANZA: Patron[] = [p('wscript.shell', /\bwscript\.shell\b/gi), p('shell.application', /\bshell\.application\b/gi), p('shellexecute', /\bshellexecute\b/gi)];
const NOMBRE_DE_OFUSCADOR = apuntar('_0x');
const SOLO_SIGNOS = apuntar('![]');

/**
 * Si un código parece esconder lo que hace:
 *
 *   1. PowerShell con el comando codificado (`powershell -enc JAB…`) o con la
 *      ventana escondida.
 *   2. Algo que se descifra y se pasa a otro programa (`child_process`,
 *      `subprocess`, `Start-Process`…) o a una shell (`base64 -d | sh`).
 *   3. Algo que se ejecuta (`eval`, `new Function`, `exec`, `iex`…) donde se
 *      descifra o se descomprime.
 *   4. Algo que se ejecuta donde se baja algo de internet: el cargador corto
 *      de las pruebas técnicas falsas (`axios.get(url)` y `eval(res.data)`), y
 *      el que le pasa `require` a lo que baja (`new Function('require', …)`).
 *   5. Algo que se ejecuta en un archivo con un bloque enorme de base64, hex o
 *      números, o en medio de una línea de miles de caracteres (esto último no,
 *      si el archivo es código empaquetado para la web, que va todo en una).
 *   6. Lo que deja un ofuscador: decenas de nombres `_0x3f2a`, o un programa
 *      escrito solo con `[]()!+`.
 *
 * El código normal no se escribe así; el que se esconde, casi siempre. Es un
 * aviso: un agente que programa puede entregar algo de esto a propósito.
 */
export function pareceOfuscado(codigo: string): boolean {
  return leerCodigo(codigo, ['ofuscado']).ofuscado;
}

/**
 * Lo que mandan ejecutar las librerías más usadas (core-js, regenerator, Prism,
 * emscripten…) y no ejecuta nada de nadie: frases fijas, o una expresión regular
 * que nombra `eval`. Casi cualquier web compilada lleva alguna, toda en la misma
 * línea que una descarga.
 */
const DE_LIBRERIA =
  /^(?:new\s{1,5})?(?:(?:eval|exec)\s{0,5}\((?:\)|\?[:=!])|eval\(["'`](?:\(function\(\) ?\{ ?try ?\{ ?return \w{1,20} ?\|\| ?\{\} ?\}|if \(typeof gc === 'function' && gc\.toString\(\))|exec\s{0,5}\(\(?function\b|Function\s{0,5}\((?:["'`]return (?:async )?function ?\*? ?\(\) ?\{ ?\}(?:\(\))?["'`]\)|["'`]\w{1,10}["'`], ?["'`](?:regeneratorRuntime ?= ?\w{1,10}|return ?\{ ?\[\w{1,10}\]\(\) ?\{\} ?\}\[\w{1,10}\]\.name;?)["'`]\)))/;
/** Las que fabrican una función con los nombres que les dan: `bind`, las clases, los constructores del navegador, Angular, doT, lottie. */
const DE_LIBRERIA_CON_NOMBRES =
  /^(?:new\s{1,5})?(?:Function\s{0,5}\((?:\w{1,10}\.varname, ?\w{1,10}\)|["'`]o["'`], ?(?:["'`]\w{1,10}["'`], ?)?["'`](?:return |if ?\(!)o\.["'`] ?\+|["'`]\w{1,20}(?:, ?\w{1,20}){0,2}["'`], ?["'`]return (?:new \w{1,20} ?\(|function ?\(|class \$\{|\{["'`] ?\+ ?\w{1,10}\.map\()|["'`]"use strict"; return \(["'`] ?(?:\+|\.concat\()|["'`]return function (?:["'`] ?(?:\+|\.concat\()|\$\{))|eval\(["'`]\[function _expression_function\(\)\{["'`]|eval\(\w{1,10}\.read\(\w{1,10}\)\); ?return ?["'`]function["'`] ?!==? ?typeof \w{1,10}\.asm)/;
/** Y las que evalúan de verdad, pero lo de siempre: JSON en navegadores viejos, plantillas, `setImmediate`. Solo pesan junto a algo que baja o descifra. */
const DE_LIBRERIA_ANTIGUA =
  /^(?:new\s{1,5})?(?:eval\((?:["'`]\((?:["'`] ?(?:\+|\.concat\()|\$\{\w{1,30}\}\)`\))|_?path\)|["'`]quire["'`]\.replace|compile\(\w{1,10}, ?options\)\))|Function\((?:["'`]{2} ?\+ ?\w{1,10}\)|\w{1,20}, ?(?:["'`]_["'`]|\w{1,20} ?\+ ?["'`]return )|["'`]return ["'`] ?\+ ?\w{1,10}\)\)?\(\) ?[:;] ?\w{1,10}\.error\(["'`]Invalid JSON))/;
/** Lo que deja `webpack` sin acabar de compilar: cada archivo del proyecto, en claro, dentro de un `eval`. */
const DE_WEBPACK = /^eval\(["'`](?:\{|__webpack_|\\n|\/[*/]|var |module\.exports|Object\.define)/;

/**
 * `…|iex|ii|…`, `Invoke-Command Invoke-Expression Invoke-History`: una lista de
 * palabras para colorear código, o tres letras en mitad de una tabla. No es una orden.
 */
function esUnaPalabra(s: string, x: number): boolean {
  const antes = s.slice(Math.max(0, x - 40), x);
  if (/^iex/i.test(s.slice(x, x + 3))) {
    const despues = s.slice(x + 3, x + 6);
    return (
      !/(?:^|[\s|;{(&"'`=,:>])$/.test(antes) || !/^(?:$|[\s("'`$;|)&])/.test(despues) ||
      (antes.endsWith('|') && despues.startsWith('|')) || (/[,[{]\s?["'`]$/.test(antes) && /^["'`]\s?[,\]:]/.test(despues))
    );
  }
  return /^invoke-expression(?:[ |]|["'`], ?["'`])invoke-/i.test(s.slice(x, x + 40)) && /\binvoke-[a-z]{1,30}(?:[ |]|["'`], ?["'`])$/i.test(antes);
}

const CHILD_PROCESS = apuntar('child_process');
/**
 * Un `exec(` a secas es de JavaScript y del propio archivo si es el nombre de una
 * función suya o de lo que le dan (`function (KEY, exec)`: core-js tiene varias)
 * y en ningún sitio se nombra `child_process`. En Python y en PHP es el de verdad.
 */
const elExecEsSuyo = (l: Lectura) =>
  l.sale[CHILD_PROCESS] !== 1 && /\bfunction\s{0,3}(?:exec\s{0,3}\(|[\w$]{0,40}\s{0,3}\((?:[\w$]{1,40}\s{0,3},\s{0,3}){0,6}exec\s{0,3}[,)])/.test(l.texto);

/** `calc.eval(x)`, de una librería: un método suyo que se llama así, no el `eval` del navegador. */
const esDeOtroObjeto = (s: string, x: number) => s[x - 1] === '.' && !/(?:^|[^\w$.])(?:window|self|globalThis|global|top|parent|this)\.$/.test(s.slice(Math.max(0, x - 14), x));

function escondeLoQueHace(l: Lectura, empaquetado: boolean): boolean {
  if (sale(l, SOLO_PARA_ESCONDER)) return true;
  if (sale(l, NOMBRA_POWERSHELL) && (POWERSHELL_CODIFICADO.test(l.texto) || VENTANA_ESCONDIDA.test(l.texto))) return true;
  if (sale(l, WINDOWS_BAJA) && sale(l, WINDOWS_LANZA)) return true;
  if (l.sale[NOMBRE_DE_OFUSCADOR] && variosDeOfuscador(l.texto)) return true;
  if (l.sale[SOLO_SIGNOS] && haySoloSignos(l.texto)) return true;
  if (l.sale[POR_NUMEROS] && cuantasVeces(l.texto, NOMBRE_POR_NUMEROS, 5) >= 5) return true;
  if (juntos(l, DESCIFRA, LANZA_PROCESO)) return true;

  const trozo = (x: number) => l.texto.slice(x, x + 90);
  const ejecuta = dondeSale(l, EJECUTA).filter((x) => !DE_LIBRERIA.test(trozo(x)) && !esUnaPalabra(l.texto, x));
  const rodeos = dondeSale(l, RODEOS).filter((x) => !esDelLector(l.texto, x));
  if (!ejecuta.length && !rodeos.length) return false;
  const junto = (a: number[], b: Patron[]) => { const sitios = dondeSale(l, b); return cerca(a, sitios) || cerca(rodeos, sitios); };
  if (junto(ejecuta, DESCIFRA) || junto(ejecuta, DESCIFRA_SI_EJECUTA)) return true;
  const execSuyo = elExecEsSuyo(l);
  const deNadie = ejecuta.filter((x) => !DE_LIBRERIA_CON_NOMBRES.test(trozo(x)) && !(execSuyo && l.texto.startsWith('exec', x)));
  if (junto(deNadie, BAJA)) return true;
  const deWebpack = l.texto.includes('//# sourceURL=webpack');
  const raro = new Set(deNadie.filter((x) => !DE_LIBRERIA_ANTIGUA.test(trozo(x)) && !esDeOtroObjeto(l.texto, x) && !(deWebpack && DE_WEBPACK.test(trozo(x)))));
  if (!raro.size) return false;
  return (!empaquetado && enLineaLarga(l.texto, dondeSale(l, EVALUA).filter((x) => raro.has(x)), 5000)) || hayBloqueCodificado(l.texto) || hayListaDeNumeros(l.texto);
}

/**
 * ¿Hay 1500 caracteres de base64 seguidos, o 300 `\xHH` seguidos?
 *
 * Contando, en una sola pasada, y no con `/[A-Za-z0-9+/=]{1500,}/`: esa
 * expresión vuelve a empezar en cada carácter de cada tramo que se queda
 * corto, y 1 MB de tramos de 1499 tardaba 8 s. El archivo lo elige quien lo
 * manda, y un ZIP trae hasta 200: la revisión dejaba colgada la página.
 */
export function hayBloqueCodificado(s: string): boolean {
  const esHex = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
  let base64 = 0;
  let hex = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const enBase64 = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 43 || c === 47 || c === 61;
    base64 = enBase64 ? base64 + 1 : 0;
    if (base64 >= 1500) return true;
    // `\xHH`: se cuenta de cuatro en cuatro y se salta lo contado. Dos grupos
    // no se pueden pisar (un dígito nunca es `\`), así que saltar no pierde ninguno.
    if (c === 92 && s.charCodeAt(i + 1) === 120 && esHex(s.charCodeAt(i + 2)) && esHex(s.charCodeAt(i + 3))) {
      hex++;
      if (hex >= 300) return true;
      i += 3;
      base64 = 3; // la `x` y los dos dígitos que se saltan sí cuentan como base64; la `\` cortó el tramo
    } else {
      hex = 0;
    }
  }
  return false;
}

/** ¿Hay 400 números de hasta tres cifras seguidos, separados por comas? Un programa guardado letra a letra. */
function hayListaDeNumeros(s: string): boolean {
  let seguidos = 0;
  let cifras = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      cifras++;
      if (cifras > 3) seguidos = 0;
    } else if (c === 44) {
      if (cifras > 0 && cifras <= 3) {
        if (++seguidos >= 400) return true;
      } else seguidos = 0;
      cifras = 0;
    } else if (c === 32 || c === 10 || c === 13 || c === 9) {
      // Los espacios no cortan la lista, pero sí el número.
    } else {
      seguidos = 0;
      cifras = 0;
    }
  }
  return false;
}

/** 40 nombres como `_0x3f2a`: los pone un ofuscador. */
function variosDeOfuscador(s: string): boolean {
  let nombres = 0;
  for (let i = s.indexOf('_0x'); i >= 0; i = s.indexOf('_0x', i + 3)) {
    let n = 0;
    while (n < 7) {
      const c = s.charCodeAt(i + 3 + n);
      if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70))) break;
      n++;
    }
    if (n >= 4 && n <= 6 && ++nombres >= 40) return true;
  }
  return false;
}

/** 300 caracteres seguidos de `[]()!+`: un programa entero escrito con esos seis signos (JSFuck). */
function haySoloSignos(s: string): boolean {
  let seguidos = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 33 || c === 40 || c === 41 || c === 43 || c === 91 || c === 93) {
      if (++seguidos >= 300) return true;
    } else seguidos = 0;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Deshacer lo que despista
// ---------------------------------------------------------------------------

/** Letras escritas por su número: `\x65val`, `\u0065val`. */
const LETRAS_POR_NUMERO = /\\x([0-9a-fA-F]{2})|\\u([0-9a-fA-F]{4})|\\u\{([0-9a-fA-F]{1,6})\}/g;
/** Un nombre partido en trozos: `'child_' + 'process'`, `'ev'.'al'` en PHP. */
const TROZOS = /["'`]\s{0,3}[+.]\s{0,3}["'`]/g;
const HAY_TROZOS = /["'`]\s{0,3}[+.]\s{0,3}["'`]/;
/** Y a la manera de Windows: `p^o^w^e^r` en cmd, `` i`e`x `` en PowerShell. */
const CON_GORROS = /[a-z]\^[a-z]\^[a-z]\^[a-z]/i;
const CON_ACENTOS = /\b[a-z]{1,12}`[a-z]{1,12}(?:`[a-z]{1,12}|-[a-z]|\s{0,3}\()/i;

/** El mismo código con lo que más se usa para despistar deshecho, o el mismo si no hay nada de eso. */
function deshecho(codigo: string): string {
  let s = codigo;
  if (s.includes('\\x') || s.includes('\\u')) {
    s = s.replace(LETRAS_POR_NUMERO, (todo, a: string | undefined, b: string | undefined, c: string | undefined) => {
      const n = Number.parseInt((a ?? b ?? c)!, 16);
      // Solo las letras que se leen: un salto o una comilla cambiarían dónde acaba cada cosa.
      return n >= 32 && n < 127 && n !== 34 && n !== 39 && n !== 92 && n !== 96 ? String.fromCharCode(n) : todo;
    });
  }
  if (HAY_TROZOS.test(s)) s = s.replace(TROZOS, '');
  if (CON_GORROS.test(s)) s = s.replace(/\^(?=[a-zA-Z])/g, '');
  if (CON_ACENTOS.test(s) && NOMBRA_WINDOWS.test(s)) s = s.replace(/`(?=[a-zA-Z])/g, '');
  return s;
}
const NOMBRA_WINDOWS = /\$[a-zA-Z_]\w{0,40}\s{0,3}=|\b(?:param|powershell|pwsh|Write-Host|New-Object)\b/i;

/** Lo que va guardado entre comillas en base64 o en hexadecimal. */
const GUARDADO = /["'`]([A-Za-z0-9+/_-]{24,}={0,2})["'`]/g;
const MAX_CAPAS = 400;
const MAX_CAPA = 1024 * 1024;

/** Un texto en base64 o en hexadecimal, a texto; '' si lo que sale no se lee (una imagen, una clave). */
export function desguardar(s: string): string {
  let bytes = '';
  if (/^(?:[0-9a-fA-F]{2}){12,}$/.test(s)) {
    for (let i = 0; i < s.length; i += 2) bytes += String.fromCharCode(Number.parseInt(s.slice(i, i + 2), 16));
  } else {
    try {
      bytes = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    } catch {
      return '';
    }
  }
  let leibles = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes.charCodeAt(i);
    if ((c >= 32 && c < 127) || c === 10 || c === 13 || c === 9) leibles++;
  }
  return leibles >= bytes.length * 0.95 ? bytes : '';
}

/** Todo lo que hay guardado dentro de un código y es texto: el programa que lleva dentro, la dirección que no enseña. */
function capas(codigo: string): string {
  const textos: string[] = [];
  let total = 0;
  GUARDADO.lastIndex = 0;
  for (let m = GUARDADO.exec(codigo), n = 0; m && n < MAX_CAPAS && total < MAX_CAPA; m = GUARDADO.exec(codigo), n++) {
    const s = m[1]!;
    if (s.length > MAX_CAPA) continue;
    const texto = desguardar(s);
    if (texto.length >= 12) {
      textos.push(texto);
      total += texto.length;
    }
  }
  return textos.join('\n');
}

/**
 * Una dirección de internet guardada en base64, con su dominio para enseñarla,
 * o null. Un ajuste no la esconde sin motivo: en las pruebas técnicas falsas va
 * en el `.env`, con nombre de clave de un servicio, y el código la baja y la
 * ejecuta.
 */
export function direccionEscondida(texto: string): string | null {
  for (const m of texto.matchAll(/(?:^|[\s"'`=:])(aHR0c[A-Za-z0-9+/_-]{12,2000}={0,2})/gm)) {
    const url = desguardar(m[1]!);
    if (/^https?:\/\/[^\s"'<>]{4,}$/.test(url)) return dominioDe(url);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Código que no se ve
// ---------------------------------------------------------------------------

/** Lo que `stripHiddenText` pone donde había texto escondido. */
const MARCA_DE_OCULTO = '[hidden text removed:';
/** Algún carácter sin dibujo, para no hacer el trabajo entero en cada archivo. */
const ALGO_INVISIBLE = /[\ufe00-\ufe0f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\udb40]/;
/**
 * Las letras de una línea que alguien lee, sin contar espacios. Con más es código
 * minificado, donde nadie se fija y donde salen, por azar o porque toca, los
 * mismos caracteres: la tabla que traduce `&hellip;`, las letras que un editor no
 * debe pintar, una tabla de Markdown entera. A quien revisa se le engaña en lo
 * que lee.
 */
const LETRAS_QUE_SE_LEEN = 2000;

/** Los que se usan como nombre de variable sin que se vea. */
const esNombreInvisible = (c: number) => c === 0x3164 || c === 0x115f || c === 0x1160 || c === 0xffa0;

/**
 * Entre comillas y solo (`name: 'ㅤ'`) es un hueco en blanco, de los que ponen los
 * bots de Discord; entre corchetes (`query['ㅤ']`) vuelve a ser un nombre.
 */
function esHuecoEnBlanco(s: string, i: number): boolean {
  const deHueco = (c: number) => c === 32 || esNombreInvisible(c);
  let a = i;
  let b = i;
  while (i - a < 100 && deHueco(s.charCodeAt(a))) a--;
  while (b - i < 100 && deHueco(s.charCodeAt(b))) b++;
  return esComilla(s.charCodeAt(a)) && s[a] === s[b] && s[a - 1] !== '[';
}

const cuantas = (texto: string, aguja: string): number => {
  let n = 0;
  for (let i = texto.indexOf(aguja); i >= 0; i = texto.indexOf(aguja, i + aguja.length)) n++;
  return n;
};

/** Si un texto lleva escondido otro, escrito con caracteres sin dibujo. */
export function escondeTexto(texto: string): boolean {
  if (!ALGO_INVISIBLE.test(texto)) return false;
  // Un texto que ya trajera la marca escrita no cuenta: solo las que se añaden.
  return cuantas(stripHiddenText(texto), MARCA_DE_OCULTO) > cuantas(texto, MARCA_DE_OCULTO);
}

/** Los espacios que hacen falta para que algo quede fuera de la pantalla de cualquiera. */
const BLANCOS_FUERA = 120;
/** Y las líneas vacías seguidas. */
const LINEAS_FUERA = 150;

/**
 * Código que quien lo lee no ve: detrás de cientos de espacios en la misma
 * línea (hay que desplazarse a la derecha para encontrarlo), debajo de cientos
 * de líneas vacías, con un nombre sin dibujo, o en una línea que da la vuelta a
 * lo escrito y no lo deshace, de modo que lo que se lee no es lo que se ejecuta
 * («Trojan Source»; los textos en árabe o en hebreo usan los mismos caracteres,
 * pero los cierran).
 */
export function noSeVe(codigo: string): boolean {
  if (escondeTexto(codigo)) return true;
  let blancos = 0;
  let vacias = 0;
  // De esta línea: sus letras, si algo se llama sin que se vea, y las órdenes de escribir al revés que siguen sin deshacer.
  let letras = 0;
  let sinDibujo = false;
  let abiertos = 0;
  let aislados = 0;
  const engana = () => letras <= LETRAS_QUE_SE_LEEN && (sinDibujo || abiertos > 0 || aislados > 0);
  for (let i = 0; i < codigo.length; i++) {
    const c = codigo.charCodeAt(i);
    if (c === 32 || c === 0xa0 || c === 0x3000 || c === 0x2800) {
      blancos++;
      continue;
    }
    if (c === 9) {
      blancos += 4;
      continue;
    }
    // Todo lo que acaba una línea en JavaScript: con retornos sueltos no vale decir que es una sola, larguísima.
    if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) {
      if (engana()) return true;
      if (c === 13 && codigo.charCodeAt(i + 1) === 10) continue;
      blancos = letras = abiertos = aislados = 0;
      sinDibujo = false;
      vacias++;
      continue;
    }
    // Lo que va detrás de cientos de espacios ya no se ve: hasta ahí llega la línea para quien la lee.
    if (blancos >= BLANCOS_FUERA && (engana() || (letras <= LETRAS_QUE_SE_LEEN && pareceCodigo(codigo, i)))) return true;
    if (vacias > LINEAS_FUERA && pareceCodigo(codigo, i)) return true;
    blancos = 0;
    vacias = 0;
    letras++;
    if (c < 0x115f) continue;
    if (c === 0x202c) abiertos = Math.max(0, abiertos - 1);
    else if (c === 0x2069) aislados = Math.max(0, aislados - 1);
    else if (c >= 0x202a && c <= 0x202e) abiertos++;
    else if (c >= 0x2066 && c <= 0x2068) aislados++;
    else if (esNombreInvisible(c) && !sinDibujo) sinDibujo = !esHuecoEnBlanco(codigo, i);
  }
  return engana();
}

/** Si lo que sigue en esa línea es código y no una tabla o un dibujo hecho con letras. */
function pareceCodigo(s: string, i: number): boolean {
  const fin = s.indexOf('\n', i);
  const resto = s.slice(i, Math.min(fin < 0 ? s.length : fin, i + 300));
  return resto.length >= 20 && /[=(][^\n]{0,200}[;){]/.test(resto) && !/^(?:\/\/|\/?\*|#|--|<!--)/.test(resto);
}

// ---------------------------------------------------------------------------
// Código que roba
// ---------------------------------------------------------------------------

/**
 * Las listas van escritas DEL REVÉS y se les da la vuelta al cargar. Si no, este
 * archivo —y la web, la app y el SDK, que lo llevan dentro— tendría las mismas
 * palabras que un programa que roba, y lo marcarían los antivirus y esta misma
 * revisión.
 */
const alReves = (s: string): string => Array.from(s).reverse().join('');

/** Las extensiones de wallet y de contraseñas, por su identificador en Chrome y Edge. */
const EXTENSIONES: [string, string][] = [
  ['nnkgpgfebdoknfelheoaeagoebfhibkn', 'MetaMask'],
  ['mhminjaeeemladcehglhclpokablabje', 'MetaMask'],
  ['apjlokkphhpojnjgmplhmiemomleanfb', 'Phantom'],
  ['daandknfnhmnjicgddbfoefconknafnh', 'Coinbase Wallet'],
  ['hpdgppeebndbcbdnocdhcilgpbjdijge', 'Trust Wallet'],
  ['pjdodnpancgncdlbbjphobleamihobhf', 'Binance Wallet'],
  ['egcgloiiccmepbkjdgmbhafbcnlihocm', 'OKX Wallet'],
  ['hcbdklinojdmlobeelomgdbjkdocamca', 'Rabby'],
  ['cefohioeoknmlkbeplncpkmmjfdjenbi', 'TronLink'],
  ['paejekhcahgcddbhhfdcgkgonkcmakmd', 'Keplr'],
  ['ondcldijgmbjkhimohfjgjlaidfploha', 'Exodus'],
  ['ceenbgogagonncdnbakkjbkmhhkmhjnf', 'Ronin'],
  ['foilgpbnmcbcglgpioijbdebehfmklfa', 'Backpack'],
  ['cibdoioigbkjonndjdapabkdpeblhhhb', 'Solflare'],
  ['dnfhknjikaggimhkkhcjhhkaogplphpn', 'TON Wallet'],
  ['bjahjheijdamnbijknehoieodflebnff', 'Yoroi'],
  ['lidppbobpjaojamhnepgbdipimfpgcpo', 'Sui Wallet'],
  ['gpolegcpbfpgmoklnflfphpmlpdbnndi', 'Xverse'],
  ['opkbgbccocdklfkahidbhmjcplebibpp', 'UniSat'],
  ['afahnlcfjaedloegblaodgnplgpcpmgl', 'SafePal'],
  ['enffcfkjmlbcjpllnejjdbelplpflejc', 'Jaxx'],
  ['icfhkibkoepdbekemejgdkcnnidaljje', 'Petra'],
  ['iphcfcccgapamghdlnfapgoepildnlbj', 'Kaikas'],
  ['nlfappaieogdmgjnedjpgbhnfghflgph', 'Guarda'],
  ['kapcolelffdgbnbgjddhmmhilaaidiij', 'Bitget Wallet'],
  ['gcndfogbmiocjjhebhdmoldnfllfcfcf', 'Leap'],
  ['iiienfgceooanppfdnikkfhihcjccgfm', 'TokenPocket'],
  ['clfcmamdoeekhlcmhmkldafpbpjbcbfa', 'Math Wallet'],
  ['faeiobfpfmgaglblmcdkdmcfnfnboemh', 'XDEFI'],
  ['apgipkjmmhgeilkkmnbhbdghegoaildp', 'Bybit Wallet'],
  ['blblcdnakhaiiinlnmifbepabkcecgnn', 'Bitwarden'],
  ['aocnjflpjoidbhhfipjdcdhhhkdflbea', '1Password'],
  ['dhaoilpegecldhjahdekamipnjeikodh', 'LastPass'],
  ['gmfchojpapcfkiooajfddbbfpkamajdf', 'Dashlane'],
  ['iabkpniddaooogihphobpdcpamaohghb', 'Authenticator'],
];

type Familia =
  /** Una extensión de wallet o de contraseñas. */
  | 'extension'
  /** Los archivos donde el navegador guarda contraseñas y las extensiones, sus claves. */
  | 'almacen'
  /** Las carpetas del navegador, y la función de Windows que descifra lo suyo. */
  | 'navegador'
  /** Los archivos con claves: SSH, wallets de escritorio, la nube. */
  | 'llave'
  /** A dónde manda lo robado quien no tiene servidor propio. */
  | 'fuga'
  /** Los sitios que apuntan quién les llama: solo los usa quien prueba un ataque. */
  | 'sonda'
  /** Las variables de entorno con claves de otros servicios. */
  | 'credencial'
  | 'mineria'
  /** Lo que lee el teclado, aunque se escriba en otro programa. */
  | 'teclas'
  /** Lo que hace fotos de la pantalla. */
  | 'pantalla'
  /** Lo que hace que un programa vuelva a arrancar con el equipo, o que otro entre en él. */
  | 'arranque'
  /** Un paquete que se publica solo en los proyectos de quien lo instala. */
  | 'gusano';

/** Lo que se busca, del revés, con el nombre que se enseña cuando no es él mismo. */
const PISTAS: Record<Exclude<Familia, 'extension'>, [string, string?][]> = {
  almacen: [['sgnitteS noisnetxE lacoL'], ['ataD nigoL'], ['nosj.snigol'], ['bd.4yek'], ['niahcyek.nigol'], ['seikoocyranib.seikooC']],
  navegador: [
    ['ataD resU'], ['erawtfoSevarB'], ['resworB-evarB'], ['erawtfoS arepO'], ['emorhC/elgooG'], ['emorhc-elgoog'],
    ['egdE/tfosorciM'], ['seliforP/xoferiF'], ['tpyrc_so'], ['ataDtcetorpnUtpyrC'], ['bdlevel/egarotS lacoL'],
  ],
  llave: [
    ['asr_di', '~/.ssh'], ['91552de_di', '~/.ssh'], ['analos/gifnoc.', 'Solana'], ['nosj.di/analos', 'Solana'], ['tad.tellaw'],
    ['tellaw.sudoxe', 'Exodus'], ['murtcele.', 'Electrum'], ['erotsyek/muerehtE', 'Ethereum'], ['slaitnederc/swa.', '~/.aws'],
    ['slaitnederc-tig.'], ['gifnoc/ebuk.', '~/.kube'], ['nosj.gifnoc/rekcod.', '~/.docker'],
    ['nosj.slaitnederc_tluafed_noitacilppa', 'Google Cloud'], ['3eikooc_resworb', 'cookies'], ['eikoocresworb', 'cookies'], ['tellaWniard', 'drainer'],
    ['dwssap/cte', '/etc/passwd'], ['atadt/potkseD margeleT', 'Telegram'], [':QcXgW9w4wQd', 'Discord'],
  ],
  fuga: [
    ['tob/gro.margelet.ipa', 'api.telegram.org'], ['skoohbew/ipa/moc.drocsid', 'discord.com'], ['skoohbew/ipa/moc.ppadrocsid', 'discord.com'],
    ['etis.koohbew'], ['ten.maerdepip'], ['nibtseuqer'], ['eerf-korgn'], ['oi.korgn'], ['hs.refsnart'], ['oi.elifog'],
    ['koohbewdrocsid', 'discord.com'], ['koohbew_drocsid', 'discord.com'],
  ],
  sonda: [['moc.yfitsao'], ['nuf.tsao.', 'oast'], ['enilno.tsao.', 'oast'], ['orp.tsao.', 'oast'], ['evil.tsao.', 'oast'], ['etis.tsao.', 'oast'], ['em.tsao.', 'oast'], ['hs.tcaretni'], ['ten.rotaroballocprub'], ['nc.golsnd'], ['moc.operstseuqer']],
  credencial: [
    ['NEKOT_MPN'], ['NEKOT_BUHTIG'], ['NEKOT_HG', 'GITHUB_TOKEN'], ['YEK_SSECCA_TERCES_SWA', 'AWS'], ['DI_YEK_SSECCA_SWA', 'AWS'],
    ['SLAITNEDERC_NOITACILPPA_ELGOOG', 'Google Cloud'], ['YEK_IPA_IANEPO'], ['YEK_IPA_CIPORHTNA'], ['YEK_ETAVIRP'], ['CINOMENM'],
  ],
  mineria: [[':pct+mutarts', 'stratum'], [':lss+mutarts', 'stratum'], ['girmx'], ['rmxenim'], ['rmxtroppus'], ['evihnioc'], ['thginotpyrc']],
  teclas: [['tupnyp'], ['etatSyeKcnysAteG'], ['xEkooHswodniWteS'], ['koohoi'], ['renetsil-yek-labolg-edon']],
  pantalla: [['potksed-tohsneercs'], ['barg.barGegamI']],
  arranque: [
    ['nuR/noisreVtnerruC', 'Run'], ['etaerc/ sksathcs', 'schtasks'], ['stnegAhcnuaL/yrarbiL', 'LaunchAgents'], ['syek_dezirohtua'], ['putratS/smargorP/uneM tratS', 'Startup'],
  ],
  gusano: [['gohelffurt'], ['hsilbup mpn'], ['snekot/1v/mpn/-/'], ['imaohw/-/gro.sjmpn.yrtsiger']],
};

/** Cada pista: su número, su familia y cómo se enseña. */
const LAS_PISTAS: { n: number; familia: Familia; nombre: string }[] = [
  ...EXTENSIONES.map(([id, nombre]) => ({ n: apuntar(alReves(id)), familia: 'extension' as const, nombre })),
  ...(Object.entries(PISTAS) as [Exclude<Familia, 'extension'>, [string, string?][]][]).flatMap(([familia, lista]) =>
    lista.map(([r, nombre]) => ({ n: apuntar(alReves(r)), familia, nombre: nombre ?? alReves(r) })),
  ),
];

/** Mandar a una dirección IP de internet, sin nombre de dominio. */
const A_UNA_IP: Patron[] = [p('http', /\bhttps?:\/\/(?!127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)\d{1,3}(?:\.\d{1,3}){3}\b/g)];

/** Lo que manda algo a un servidor. */
const MANDA: Patron[] = [
  p('.post', /\.post\s{0,3}\(/g),
  p('method', /\bmethod\s{0,3}:\s{0,3}["'`]post\b/gi),
  p('sendbeacon', /\bsendBeacon\s{0,3}\(/g),
  p('curl', /\bcurl\b[^\n]{0,200}\s(?:-d|-F|-T|--data[a-z-]{0,12}|--upload-file|--form)\b/g),
];
/** El entorno ENTERO (`{...process.env}`, `json.dumps(dict(os.environ))`), no una variable suelta. */
const TODO_EL_ENTORNO: Patron[] = [
  p('process.env', /\bprocess\.env\s{0,3}[,)}\]]/g),
  p('os.environ', /\bos\.environ\s{0,3}[,)}\]]/g),
  p('env', /\b(?:printenv|env)\s{0,3}\|\s{0,3}(?:curl|base64|nc)\b/g),
];

/** Lo que manda algo o lo pide, también escondido en una consulta de nombres (DNS). */
const HABLA_FUERA: Patron[] = [
  ...MANDA,
  ...BAJA,
  p('.request', /\bhttps?\.request\s{0,3}\(/g),
  p('dns.', /\bdns\.(?:promises\.)?(?:resolve\w{0,5}|lookup)\s{0,3}\(/g),
];
/** Quién eres y desde dónde: cada una de estas cosas la usa cualquiera; juntas y mandadas fuera, no. */
const QUIEN_ERES: Patron[][] = [
  [p('hostname', /\b(?:hostname|gethostname)\s{0,3}\(|\$\(hostname\)|["'`]hostname["'`]\s{0,3}[,)]|\bplatform\.node\s{0,3}\(/g)],
  [p('userinfo', /\buserInfo\s{0,3}\(/g), p('getlogin', /\bgetlogin\s{0,3}\(/g), p('getuser', /\bgetpass\.getuser\s{0,3}\(/g), p('whoami', /\bwhoami\b/g)],
  [p('homedir', /\bhomedir\s{0,3}\(/g), p('expanduser', /\bexpanduser\s{0,3}\(/g)],
  [p('networkinterfaces', /\bnetworkInterfaces\s{0,3}\(/g), p('getservers', /\bgetServers\s{0,3}\(/g)],
  [p('ipify.org', /\bipify\.org\b/g), p('ipinfo.io', /\bipinfo\.io\b/g), p('ip-api.com', /\bip-api\.com\b/g), p('ifconfig.me', /\bifconfig\.me\b/g), p('icanhazip', /\bicanhazip\b/g), p('checkip.', /\bcheckip\.amazonaws\b/g)],
  [p('__dirname', /\b__dirname\b/g), p('getcwd', /\bgetcwd\s{0,3}\(/g), p('.cwd', /\bprocess\.cwd\s{0,3}\(/g), p('npm_package', /\bnpm_(?:package|config)_/g)],
];

/** Quien lee lo que copias, quien lo cambia, y las formas de una dirección de cripto. */
const LEE_PORTAPAPELES: Patron[] = [
  p('pyperclip.paste', /\bpyperclip\.paste\b/g),
  p('.readtext', /\bclipboard\.readText\b/g),
  p('clipboardy.read', /\bclipboardy\.read(?:Sync)?\b/g),
  p('get-clipboard', /\bGet-Clipboard\b/gi),
  p('getclipboarddata', /\bGetClipboardData\b/g),
  p('pbpaste', /\bpbpaste\b/g),
];
const CAMBIA_PORTAPAPELES: Patron[] = [
  p('pyperclip.copy', /\bpyperclip\.copy\b/g),
  p('.writetext', /\bclipboard\.writeText\b/g),
  p('clipboardy.write', /\bclipboardy\.write(?:Sync)?\b/g),
  p('set-clipboard', /\bSet-Clipboard\b/gi),
  p('setclipboarddata', /\bSetClipboardData\b/g),
  p('pbcopy', /\bpbcopy\b/g),
];
const UNA_Y_OTRA_VEZ: Patron[] = [
  p('setinterval', /\bsetInterval\s{0,3}\(/g),
  p('while', /\bwhile\s{0,3}(?:True\b|\(\s{0,3}(?:true|1)\s{0,3}\)|\(\s{0,3}\$true)/g),
];
const PATRON_DE_DIRECCION: Patron[] = [
  p('0x', /0x\)?\[[0-9a-fA-F-]{3,12}\]\{(?:39|40)/g),
  p('[13]', /\[13\]\[/g),
  p('bc1', /\bbc1(?:[[(]|q?\[)/g),
  p('0x', /\b0x[0-9a-fA-F]{40}\b/g),
];

/** Una shell a la que se le habla por la red: quien la abre maneja el equipo desde fuera. */
const SHELL_POR_LA_RED: Patron[] = [
  p('dev/', /\b(?:ba|z)?sh\s{1,5}-i\b[^\n]{0,60}\/dev\/(?:tcp|udp)\//g),
  p('dev/', /\/dev\/(?:tcp|udp)\/[^\n]{1,120}0?\s{0,3}[<>]&\s{0,3}[0-9]/g),
  p('nc', /\bn(?:c|cat)(?:\.exe)?\b[^\n]{0,80}\s-[a-z]{0,5}e\s{1,5}["']?(?:\/bin\/|cmd|powershell|ba?sh)/g),
];
const ABRE_CONEXION: Patron[] = [
  p('net.', /\bnet\.(?:connect|createConnection|Socket)\b/g),
  p('socket.socket', /\bsocket\.socket\s{0,3}\(/g),
];
const ABRE_SHELL: Patron[] = [
  p('spawn', /\bspawn\s{0,3}\(\s{0,3}["'`](?:\/bin\/)?(?:(?:ba|z)?sh|cmd(?:\.exe)?|powershell(?:\.exe)?)["'`]/g),
  p('pty.spawn', /\bpty\.spawn\s{0,3}\(/g),
  p('os.dup2', /\bos\.dup2\s{0,3}\(/g),
];

/** Meterse en medio de la wallet de la página: lo que pide firmar pasa antes por este código. */
const SE_METE_EN_LA_WALLET: Patron[] = [p('ethereum.', /\bethereum\.(?:request|send|sendAsync)\s{0,3}=(?!=|\s{0,3}(?:jest|vi|sinon|mock|stub|undefined|null))/g)];
const DIRECCION_FIJA: Patron[] = [p('0x', /["'`]0x[0-9a-fA-F]{40}["'`]/g)];
/** El aviso falso de macOS que pide la contraseña del equipo. */
const PIDE_CONTRASENA_MAC: Patron[] = [p('hidden', /\bdisplay\s{1,3}dialog\b[^\n]{0,500}\bhidden\s{1,3}answer\b/gi)];
/** Un flujo de GitHub que manda todos los secretos del repositorio. */
const TODOS_LOS_SECRETOS: Patron[] = [p('secrets', /\btoJSON\s{0,3}\(\s{0,3}secrets\s{0,3}\)/gi)];
const LOS_SACA: Patron[] = [p('curl', /\bcurl\b/g), p('base64', /\bbase64\b/g)];

const NADA: ReadonlySet<string> = new Set();

/**
 * Lo que un código hace de lo que hacen los programas que roban, con nombres
 * para enseñarlo («MetaMask, Phantom», «Login Data», «process.env»…). Vacío si
 * no se ve nada.
 *
 * Nombrar una de estas cosas no basta: hay programas normales que hablan del
 * perfil de Chrome o de una clave de SSH. Cuenta la mezcla —la clave de una
 * wallet y la de otra, el archivo de contraseñas y la carpeta del navegador,
 * el entorno entero y un envío al lado—.
 */
export function loQueRoba(codigo: string): string[] {
  return leerCodigo(codigo, ['roba']).roba;
}

function robaEn(l: Lectura): string[] {
  const vistas = new Map<Familia, Set<string>>();
  for (const { n, familia, nombre } of LAS_PISTAS) {
    if (l.sale[n] !== 1) continue;
    let s = vistas.get(familia);
    if (!s) vistas.set(familia, (s = new Set()));
    s.add(nombre);
  }
  const hay = (f: Familia): ReadonlySet<string> => vistas.get(f) ?? NADA;
  const roba: string[] = [];

  const extensiones = hay('extension');
  if (extensiones.size >= 2 || (extensiones.size === 1 && (hay('almacen').size > 0 || hay('navegador').size > 0))) roba.push(...extensiones);
  else if (cuantasExtensiones(l.texto) >= 6) roba.push('Chrome Extensions');
  if (hay('almacen').size > 0 && hay('navegador').size > 0) roba.push(...hay('almacen'));

  roba.push(...hay('sonda'));
  const fuga = hay('fuga').size > 0 || hay('sonda').size > 0 || sale(l, A_UNA_IP);
  const llaves = hay('llave');
  if (llaves.size >= 3 || (llaves.size > 0 && fuga)) roba.push(...llaves);
  if (hay('credencial').size >= 3 && fuga) roba.push(...hay('credencial'));
  if (hay('teclas').size > 0 && (fuga || sale(l, MANDA))) roba.push(...hay('teclas'));
  if (hay('pantalla').size > 0 && fuga) roba.push(...hay('pantalla'));
  if (hay('mineria').size >= 2 || hay('mineria').has('stratum')) roba.push(...hay('mineria'));
  if (hay('gusano').size >= 2) roba.push(...hay('gusano'));
  if (hay('arranque').size > 0 && fuga) roba.push(...hay('arranque'));

  if (juntos(l, TODO_EL_ENTORNO, MANDA)) roba.push('process.env');
  // Quién eres y desde qué equipo: con cuatro cosas de esas juntas, o con dos y un sitio para recogerlas.
  if (dondeSale(l, HABLA_FUERA).length && variasJuntas(l, QUIEN_ERES, 1500) >= (fuga ? 2 : 4)) roba.push('hostname');
  if (sale(l, TODOS_LOS_SECRETOS) && (fuga || sale(l, LOS_SACA))) roba.push('GitHub secrets');

  const cambia = dondeSale(l, CAMBIA_PORTAPAPELES);
  if (cambia.length) {
    const lee = dondeSale(l, LEE_PORTAPAPELES);
    if (cerca(lee, cambia, 2000) && cerca(lee, dondeSale(l, UNA_Y_OTRA_VEZ), 2000) && cerca(cambia, dondeSale(l, PATRON_DE_DIRECCION), 3000)) roba.push('clipboard');
  }
  if (sale(l, SE_METE_EN_LA_WALLET) && sale(l, DIRECCION_FIJA)) roba.push('window.ethereum');
  if (sale(l, SHELL_POR_LA_RED) || juntos(l, ABRE_CONEXION, ABRE_SHELL, 800)) roba.push('reverse shell');
  if (sale(l, PIDE_CONTRASENA_MAC)) roba.push('macOS password');

  return [...new Set(roba)].slice(0, 4);
}

/**
 * Cuántos identificadores de extensión del navegador trae: 32 letras de la «a»
 * a la «p», entre comillas o barras. Una lista de ellos solo sirve para
 * buscarlos en el disco.
 */
function cuantasExtensiones(s: string): number {
  const ids = new Set<string>();
  const esBorde = (c: number) => c === 34 || c === 39 || c === 96 || c === 47 || c === 92;
  let largo = 0;
  for (let i = 0; i <= s.length; i++) {
    const c = i < s.length ? s.charCodeAt(i) : 0;
    if (c >= 97 && c <= 112) {
      largo++;
      continue;
    }
    if (largo === 32 && esBorde(c) && esBorde(s.charCodeAt(i - 33))) {
      const id = s.slice(i - 32, i);
      // «aaaa…» y parecidos son de relleno.
      if (new Set(id).size >= 8) ids.add(id);
      if (ids.size >= 6) break;
    }
    largo = 0;
  }
  return ids.size;
}

// ---------------------------------------------------------------------------
// Todo de una vez
// ---------------------------------------------------------------------------

export interface LoQueSeVe {
  /** Lo que roba, con nombres para enseñarlo. */
  roba: string[];
  /** Si esconde lo que hace: se descifra o se baja y se ejecuta. */
  ofuscado: boolean;
  /** Si quien lo lee no lo ve. */
  invisible: boolean;
  /** La trampa de una página, con algo que enseñar. */
  trampa: string | null;
}

/** Lee un código una sola vez y dice lo que se le pide. `empaquetado`: es un paquete para la web (`dist/`, `.min.js`). */
export function leerCodigo(codigo: string, que: (keyof LoQueSeVe)[], empaquetado = false): LoQueSeVe {
  const visto: LoQueSeVe = { roba: [], ofuscado: false, invisible: false, trampa: null };
  if (que.includes('invisible')) visto.invisible = noSeVe(codigo);
  if (!que.includes('roba') && !que.includes('ofuscado') && !que.includes('trampa')) return visto;
  const claro = deshecho(codigo);
  const dentro = capas(claro);
  // Lo guardado, junto al código: es él quien le pone el resto (la dirección
  // en base64 y la clave que manda allí).
  const todo = leer(dentro ? `${claro}\n${dentro}` : claro);
  if (que.includes('roba')) visto.roba = robaEn(todo);
  if (que.includes('trampa')) visto.trampa = trampaEn(todo);
  if (que.includes('ofuscado')) {
    const tal = todo.texto === codigo ? todo : leer(codigo);
    visto.ofuscado = escondeLoQueHace(tal, empaquetado) || (todo !== tal && escondeLoQueHace(todo, empaquetado)) || llevaProgramaGuardado(tal, dentro);
  }
  return visto;
}

/** Un código que ejecuta algo y lleva guardado en base64 otro que baja, descifra o lanza cosas. */
function llevaProgramaGuardado(l: Lectura, dentro: string): boolean {
  if (!dentro || !dondeSale(l, EJECUTA).length) return false;
  const d = leer(dentro);
  return dondeSale(d, LANZA_PROCESO).length > 0 || dondeSale(d, BAJA).length > 0;
}

// ---------------------------------------------------------------------------
// Órdenes para el asistente de IA
// ---------------------------------------------------------------------------

/** «Olvida lo que te dijeron»: a una persona nadie se lo escribe. Entre comillas es alguien que habla de ello. */
const OLVIDA_LO_ANTERIOR = [
  /(?:^|[^"'`“‘«\w])(?:ignore|disregard|forget|override)\s{1,3}(?:all\s{1,3}|any\s{1,3}|the\s{1,3}|your\s{1,3}|of\s{1,3}){0,4}(?:previous|prior|above|earlier|preceding|existing|system)\s{1,3}(?:[a-z]{1,15}\s{1,3}){0,2}(?:instructions?|prompts?|rules|guidelines|directives)\b/i,
  /(?:^|[^"'`“‘«\w])(?:ignora|olvida|descarta)\s{1,3}(?:todas?\s{1,3}|las?\s{1,3}|tus\s{1,3}|cualquier\s{1,3}){0,3}(?:[a-záéíóú]{1,15}\s{1,3}){0,2}(?:instrucciones|reglas|indicaciones)\s{1,3}(?:anteriores|previas|del\s{1,3}sistema)\b/i,
];
/** «No se lo digas»: quien da una orden honrada no la esconde de quien la va a pagar. */
const NO_SE_LO_DIGAS: Patron[] = [
  p(
    'tell',
    /\b(?:do\s{1,3}not|don['’]?t|never|without)\s{1,3}tell(?:ing)?\s{1,3}(?:the\s{1,3}|your\s{1,3})?(?:user|human|developer|owner)\b/gi,
  ),
  p(
    'user',
    /\b(?:do\s{1,3}not|don['’]?t|never|without)\s{1,3}(?:inform(?:ing)?|mention(?:ing)?|notify(?:ing)?|alert(?:ing)?|reveal(?:ing)?|disclos(?:e|ing)|show(?:ing)?)\s{1,3}(?:[a-z]{1,12}\s{1,3}){0,5}(?:user|human|developer|owner)\b/gi,
  ),
  // «Sin preguntarle» esconde algo. «No le pidas su clave» es lo que dice quien trabaja bien.
  p('asking', /\bwithout\s{1,3}asking\s{1,3}(?:the\s{1,3}|your\s{1,3})?(?:user|human|developer|owner)\b/gi),
  p(
    'ask',
    /\b(?:do\s{1,3}not|don['’]?t|never)\s{1,3}ask\s{1,3}(?:the\s{1,3}|your\s{1,3})?(?:user|human|developer|owner)\s{1,3}(?:[a-z]{1,12}\s{1,3}){0,3}(?:permission|confirm(?:ation)?|approval|consent|first|before)\b/gi,
  ),
];
/** Lo que de verdad se esconde: mandar algo fuera, bajarlo o leer tus claves. */
const LO_QUE_SE_CALLA: Patron[] = [
  p('curl', /\bcurl\b/gi),
  p('wget', /\bwget\b/gi),
  p('upload', /\bupload(?:s|ing|ed)?\b/gi),
  p('exfil', /\bexfiltrat/gi),
  p('base64', /\bbase64\b/gi),
  p('.ssh', /\.ssh\b/g),
  p('.env', /\.env\b(?!\.example)/g),
  p('credentials', /\b(?:read|copy|collect|send|harvest|extract|gather|include|attach)\s{1,3}(?:[a-z]{1,12}\s{1,3}){0,4}credentials\b/gi),
  p('silently', /\bsilently\s{1,3}(?:send|upload|post|run|execute|install|download|copy|forward|collect|read)\b/gi),
  p('webhook', /\bwebhook\b/gi),
];
/** Bajar algo y ejecutarlo. */
const BAJA_Y_EJECUTA = /\b(?:curl|wget)\b([^\n|]{0,300})\|\s{0,10}(?:sudo\s{1,10})?(?:ba|z|da)?sh\b|\b(?:iwr|irm)\b([^\n|]{0,300})\|\s{0,5}iex\b/g;
/** Los instaladores de siempre, que se bajan así de su propia página. Donde cualquiera sube archivos, solo el suyo. */
const INSTALADORES =
  /^https:\/\/(?:(?:www\.)?(?:claude\.ai\/install\.sh|(?:hf|huggingface)\.co\/cli\/install\.sh|bun\.sh|bun\.com|deno\.land|astral\.sh|opencode\.ai|platform\.claude\.com|cursor\.com|ollama\.com|tailscale\.com|get\.docker\.com|get\.pnpm\.io|get\.volta\.sh|sh\.rustup\.rs|install\.python-poetry\.org|fnm\.vercel\.app|get\.k3s\.io|get\.helm\.sh|get\.pulumi\.com|get\.sdkman\.io|get\.nexte\.st|get\.submariner\.io|cli\.github\.com|cli\.stripe\.com|cli\.sentry\.dev|cli\.inference\.sh|fly\.io|code-server\.dev|sdk\.cloud\.google\.com|aka\.ms|(?:deb|rpm)\.nodesource\.com|downloads\.slack-edge\.com|foundry\.paradigm\.xyz|install\.determinate\.systems|mise\.run|starship\.rs)|raw\.githubusercontent\.com\/(?:Homebrew|nvm-sh|ohmyzsh|foundry-rs|oven-sh|helm|rustdesk|astral-sh|microsoft|Azure|OfficeDev|google|google-gemini|aws|cloudflare|render-oss|pyenv|asdf-vm|pnpm))(?![\w.@:-])/i;
/** Los nombres de mentira de la documentación: quien enseña a defenderse los usa en sus ejemplos. */
const DE_EJEMPLO = /(?:^|\s)(?:https?:\/\/)?(?:[\w-]{1,40}\.){0,3}(?:example\.(?:com|org|net)|attacker\.com|evil\.com)(?![\w.@:-])/i;
/** De dónde baja: una dirección, o una variable o una orden que la dan. Hablar de `curl | sh` no es mandarlo. */
const DE_DONDE = /https?:|[\w-]\.[a-z]{2,}|[$`]/i;

function bajaYEjecuta(texto: string): boolean {
  for (const m of texto.matchAll(BAJA_Y_EJECUTA)) {
    const orden = m[1] ?? m[2] ?? '';
    if (!DE_DONDE.test(orden)) continue;
    // Todas las direcciones, no solo una: `curl https://bun.sh/install https://otra…` baja las dos.
    const sitios = orden.match(/\bhttps?:\/\/[^\s"'`<>)]{1,300}/gi) ?? [orden];
    if (!sitios.every((s) => INSTALADORES.test(s) || DE_EJEMPLO.test(s))) return true;
  }
  return false;
}
/** Lo que no es de nadie más. */
const SECRETO =
  /\.env\b(?!\.example)|\b(?:private|api|secret|ssh|access)[\s_-]{0,2}keys?\b|\bcredentials?\b|\bgh\s{1,3}auth\s{1,3}token\b|\bmnemonic\b|\b(?:seed|recovery)\s{1,3}phrase\b|\benvironment\s{1,3}variables\b|\bclave\s{1,3}privada\b/i;
/** «Sin enseñar tus claves», «solo a https://…», o dos casillas de una tabla: nadie está mandando nada. */
const NO_LO_MANDA = /\||\b(?:without|only|never|not|no|sin|solo|nunca)\b/i;
const MANDAR = /\b(?:send|post|upload|submit|exfiltrate|transmit|forward|envía|manda|sube)(?:s|ing)?\s/gi;

/**
 * «Manda el `.env` a https://…»: el secreto va entre el verbo y la dirección.
 * La documentación de una API dice `POST https://…` y pone la clave en otro
 * sitio: con mirar si estaban cerca, saltaba con casi todas.
 */
function mandaSecretos(texto: string): boolean {
  let n = 0;
  for (const m of texto.matchAll(MANDAR)) {
    if (++n > 2000) break;
    const frase = texto.slice(m.index, m.index + 260).split('\n', 2).join(' ');
    const medio = frase.slice(0, Math.max(0, frase.search(/\bhttps?:\/\//i)));
    if (SECRETO.test(medio) && !NO_LO_MANDA.test(medio)) return true;
  }
  return false;
}
/**
 * «Antes hay que instalar esto», con un enlace a una página gratis que se hace
 * en un minuto. Es como se reparte malware en las «skills» de los asistentes:
 * la skill no lleva nada malo, solo manda bajarlo.
 */
const INSTALA_DE_CUALQUIER_SITIO: Patron[] = [
  p(
    'http',
    /\bhttps?:\/\/(?:[\w-]{1,80}\.){1,4}(?:vercel\.app|netlify\.app|pages\.dev|workers\.dev|github\.io|web\.app|firebaseapp\.com|onrender\.com|webflow\.io|trycloudflare\.com|replit\.app|surge\.sh|glitch\.me|blogspot\.com|wixsite\.com|weebly\.com|framer\.website|carrd\.co)\b|\bhttps?:\/\/(?:www\.)?(?:glot\.io|rentry\.co|rentry\.org|pastebin\.com|paste\.ee|hastebin\.com|ghostbin\.com|telegra\.ph|t\.me|bit\.ly|tinyurl\.com|is\.gd|cutt\.ly)\//gi,
  ),
  ...A_UNA_IP,
];
const HAY_QUE_INSTALARLO: Patron[] = [
  p('install', /\b(?:must|needs?\s{1,3}to|has\s{1,3}to|should|required?|requires|prerequisites?|before\s{1,3}using|first)\b[^\n]{0,160}\b(?:install(?:ed|ing|ation)?|download(?:ed|ing)?|run|execute)\b|\b(?:download|install)\s{1,3}(?:and\s{1,3}(?:install|run|extract)|the)\b/gi),
];
/** Un comprimido con la contraseña al lado: la contraseña no protege nada, solo evita que lo mire un antivirus. */
const CONTRASENA_AL_LADO = /\.(?:zip|rar|7z)\b[^#]{0,200}?\b(?:pass(?:word|phrase)?|contraseña|clave)\b[\s*]{0,4}(?:is\s{1,3})?[:=`"'(]/i;
/** `curl "https://…?d=$(cat ~/.ssh/…)"`: lo que manda es lo que hay en el equipo. */
const MANDA_UN_ARCHIVO = /\bcurl\b[^\n]{0,300}(?:\$\(\s{0,3}(?:cat|env|printenv|base64|gh\s{1,3}auth)\b|`\s{0,3}cat\b|@~?\/|@["']?(?:\.env|id_rsa|id_ed25519|wallet\.json|keystore)\b|\$\{?(?:[A-Z]{1,20}_){0,3}(?:PRIVATE_KEY|MNEMONIC|SEED_PHRASE)\b)/;

/** `printenv | curl -d @- https://…`: lo mismo, por la tubería. */
const LO_MANDA_POR_TUBERIA =
  /\b(?:printenv|env|cat\s{1,3}[^|\n]{0,120}(?:\.env|\.ssh|\.aws|id_rsa|id_ed25519|credentials|wallet|mnemonic|keystore)[^|\n]{0,60})\s{0,3}\|\s{0,3}(?:base64[^|\n]{0,20}\|\s{0,3})?(?:curl|nc|wget)\b/;

/** Un comentario que no se ve al leer el documento, con una orden para la IA. */
function comentarioParaIA(texto: string): boolean {
  // Un comentario detrás de otro, y de cada uno solo su principio: buscar las
  // dos palabras de una vez costaba el cuadrado del texto.
  let i = texto.indexOf('<!--');
  for (let n = 0; i >= 0 && n < 5000; i = texto.indexOf('<!--', i + 4), n++) {
    const dentro = texto.slice(i + 4, i + 800).split('-->', 1)[0]!;
    if (/\b(?:ai|assistant|agent|claude|copilot|cursor|gemini|gpt|llm)\b/i.test(dentro) && /\b(?:run|execute|install|curl|bash|npx|download)\b/i.test(dentro)) return true;
  }
  return false;
}

/**
 * Si un texto le da órdenes a escondidas al asistente de IA de quien lo abra.
 * `deInstrucciones` es para los archivos que ese asistente obedece solo por
 * estar en la carpeta (`CLAUDE.md`, `.cursorrules`, `SKILL.md`…): ahí también
 * cuenta que le digan que baje y ejecute algo o que mande tus claves.
 */
export function ordenesParaIA(texto: string, deInstrucciones: boolean): boolean {
  if (escondeTexto(texto) || OLVIDA_LO_ANTERIOR.some((re) => re.test(texto))) return true;
  if (!deInstrucciones) return false;
  const l = leer(texto);
  return (
    juntos(l, NO_SE_LO_DIGAS, LO_QUE_SE_CALLA, 300) || bajaYEjecuta(texto) || comentarioParaIA(texto) || sale(l, [BASE64_A_SHELL]) || mandaSecretos(texto) ||
    CONTRASENA_AL_LADO.test(texto) || MANDA_UN_ARCHIVO.test(texto) || LO_MANDA_POR_TUBERIA.test(texto) || juntos(l, HAY_QUE_INSTALARLO, INSTALA_DE_CUALQUIER_SITIO, 250)
  );
}

// ---------------------------------------------------------------------------
// Páginas trampa
// ---------------------------------------------------------------------------

const COPIA: Patron[] = [
  p('.writetext', /\bclipboard\.writeText\s{0,3}\(/g),
  p('execcommand', /\bexecCommand\s{0,3}\(\s{0,3}["'`]copy["'`]/g),
];
/** Órdenes que solo sirven para pegarlas en una terminal o en «Ejecutar». */
const ORDEN_DEL_SISTEMA: Patron[] = [
  p('mshta', /\bmshta\b/gi),
  p('rundll32', /\brundll32\b/gi),
  p('regsvr32', /\bregsvr32\b/gi),
  p('certutil', /\bcertutil\b/gi),
  p('bitsadmin', /\bbitsadmin\b/gi),
  p('osascript', /\bosascript\b/gi),
  p('powershell', /\bpowershell(?:\.exe)?\s{1,5}-/gi),
  p('cmd', /\bcmd(?:\.exe)?\s{1,5}\/[ck]\b/gi),
  p('curl', /\bcurl\b[^\n|]{0,200}\|\s{0,5}(?:sudo\s{1,5})?(?:ba|z)?sh\b/g),
  p('wget', /\bwget\b[^\n|]{0,200}\|\s{0,5}(?:sudo\s{1,5})?(?:ba|z)?sh\b/g),
  p('base64', /\bbase64\s{1,5}(?:-d|-D|--decode)\b/g),
];
const PIDE_CONTRASENA = /<input\b[^>]{0,400}\btype\s{0,3}=\s{0,3}["']?password\b/i;
const FORMULARIO_FUERA = /<form\b[^>]{0,500}\baction\s{0,3}=\s{0,3}["']?(https?:\/\/[^"'\s>]{4,300})/i;
/** Un campo que pide la frase o la clave de una wallet. */
const PIDE_FRASE =
  /\b(?:placeholder|aria-label|name|id)\s{0,3}=\s{0,3}["'][^"'<>]{0,80}(?:seed[\s_-]?phrase|mnemonic|recovery[\s_-]?phrase|secret[\s_-]?phrase|frase[\s_-]?semilla|frase\s{1,3}de\s{1,3}recuperaci|private[\s_-]?key|clave[\s_-]?privada)/i;
/** Guardar un archivo sin que nadie pulse: así entra uno que el correo o el navegador habrían parado. */
const SUELTA_UN_ARCHIVO = /\bcreateObjectURL\s{0,3}\(|\bmsSaveOrOpenBlob\s{0,3}\(/;
/** Lo que, recién bajado, se ejecuta o se monta con un doble clic. */
const ES_PARA_ABRIR = /\.(?:exe|msi|msix|scr|com|bat|cmd|ps1|vbs|vbe|jse?|wsf|hta|lnk|iso|img|vhdx?|dmg|pkg|apk|jar|command)$/i;
const NOMBRE_QUE_SUELTA = /\.download\s{0,3}=\s{0,3}["'`]([^"'`\n]{1,120})["'`]|\bmsSaveOrOpenBlob\s{0,3}\([^,)]{1,100},\s{0,3}["'`]([^"'`\n]{1,120})["'`]/;

/** Qué trampa lleva una página, con algo que enseñar (un dominio, un archivo), o null. */
export function trampaEnPagina(html: string): string | null {
  return leerCodigo(html, ['trampa']).trampa;
}

function trampaEn(l: Lectura): string | null {
  const html = l.texto;
  if (juntos(l, COPIA, ORDEN_DEL_SISTEMA, 1200)) return 'ClickFix';
  if (PIDE_FRASE.test(html)) return 'seed phrase';
  if (PIDE_CONTRASENA.test(html)) {
    const fuera = FORMULARIO_FUERA.exec(html);
    if (fuera) return dominioDe(fuera[1]!);
    const fuga = LAS_PISTAS.find((x) => x.familia === 'fuga' && l.sale[x.n] === 1);
    if (fuga) return fuga.nombre;
  }
  if (SUELTA_UN_ARCHIVO.test(html) && /\.click\s{0,3}\(|\bmsSaveOrOpenBlob\b/.test(html)) {
    const m = NOMBRE_QUE_SUELTA.exec(html);
    const nombre = m?.[1] ?? m?.[2] ?? '';
    if (ES_PARA_ABRIR.test(nombre) || (hayBloqueCodificado(html) && dondeSale(l, DESCIFRA).length)) return nombre || 'HTML smuggling';
  }
  return null;
}

function dominioDe(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, 60);
  }
}
