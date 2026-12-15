/**
 * Panal — la revisión de un archivo antes de abrirlo.
 *
 * Que un archivo esté verificado contra la cadena dice que es EL QUE SE ENVIÓ,
 * no que sea inofensivo. Entre personas eso importa: cualquiera puede mandar en
 * un encargo o en el chat un archivo hecho para atacar a quien lo abre. Esto lo
 * mira por dentro, en el dispositivo de quien lo recibe —también los cifrados,
 * una vez abiertos—, y dice qué ve.
 *
 * QUÉ BUSCA. Lo que se ejecuta al abrirlo: programas y scripts (también
 * disfrazados de otra cosa), documentos con macros, PDF con JavaScript o que
 * lanzan programas, páginas con código, accesos directos. Y, dentro de un ZIP,
 * el patrón de las «pruebas técnicas» falsas de las ofertas de trabajo: un
 * proyecto que ejecuta órdenes al instalarlo (`package.json` con `postinstall`),
 * al abrir la carpeta en el editor (`.vscode/tasks.json` con `folderOpen`), con
 * ganchos de git, o con código escondido: que se descifra o se baja de
 * internet y se ejecuta (`pareceOfuscado`, que también lee los scripts y las
 * páginas que llegan sueltos).
 *
 * LO QUE NO ES. No es un antivirus: no conoce firmas de malware —eso lo hace
 * el del servidor, sobre lo que no va cifrado— y no puede saber si un programa
 * es bueno o malo. Dice «sospechoso», nunca «seguro». Un agente que programa
 * entrega scripts a propósito: por eso esto avisa y pide confirmar, no bloquea.
 *
 * Funciona igual en el navegador, en la app y en Node: solo usa
 * `DecompressionStream`, que tienen los tres.
 */

/** Lo que encontró, por qué, y un detalle para enseñarlo (un nombre, un tipo). */
export type CodigoDeRevision =
  | 'programa'
  | 'script'
  | 'disfrazado'
  | 'nombreEnganoso'
  | 'macros'
  | 'pdfActivo'
  | 'paginaConCodigo'
  | 'accesoDirecto'
  | 'instalaAlAbrir'
  | 'codigoOfuscado'
  | 'comprimidoConProgramas'
  | 'comprimidoCerrado'
  | 'comprimidoOpaco'
  /** ZIP dentro de ZIP que la revisión no abrió (un tercer nivel, pasados diez o de más de 1 MB). */
  | 'comprimidoAnidado'
  | 'comprimidoBomba'
  | 'ilegible';

export interface MotivoDeRevision {
  codigo: CodigoDeRevision;
  /** Para la pantalla: «package.json: postinstall», «RAR», «2,1 GB»… */
  detalle?: string;
}

export interface RevisionDeArchivo {
  /** `limpio` no es «seguro»: es que no se vio nada de lo que se busca. */
  veredicto: 'limpio' | 'sospechoso';
  motivos: MotivoDeRevision[];
}

// ---------------------------------------------------------------------------
// Las listas
// ---------------------------------------------------------------------------

/** Programas e instaladores: abrirlos es ejecutarlos. */
const PROGRAMAS = new Set([
  'exe', 'msi', 'msix', 'msp', 'appx', 'com', 'scr', 'pif', 'cpl', 'dll', 'sys', 'so', 'dylib', 'app', 'dmg',
  'pkg', 'deb', 'rpm', 'apk', 'aab', 'xapk', 'ipa', 'appimage', 'run', 'jar', 'class', 'iso', 'img', 'vhd',
  'vhdx', 'gadget', 'xll',
]);
/** Scripts: el sistema los ejecuta con un doble clic o con un intérprete a mano. */
const SCRIPTS = new Set([
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe', 'js', 'jse', 'mjs', 'cjs', 'wsf', 'wsh', 'hta', 'sh',
  'bash', 'zsh', 'fish', 'command', 'py', 'pyw', 'pyc', 'rb', 'pl', 'php', 'lua', 'applescript', 'scpt', 'ahk',
]);
/** Dentro de un ZIP, lo que se lanza con un doble clic en Windows o macOS. Un .js o un .py en un proyecto es normal; esto no. */
const LANZABLES = new Set([
  'exe', 'msi', 'scr', 'com', 'pif', 'cpl', 'dll', 'lnk', 'bat', 'cmd', 'ps1', 'vbs', 'vbe', 'jse', 'wsf',
  'hta', 'jar', 'apk', 'app', 'dmg', 'pkg', 'command', 'appimage', 'reg', 'scf', 'url', 'iso', 'img',
]);
const MACROS = new Set(['docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppsm', 'sldm']);
const PAGINAS = new Set(['html', 'htm', 'xhtml', 'xht', 'shtml', 'mht', 'mhtml', 'svg', 'svgz']);
const ACCESOS = new Set(['lnk', 'url', 'reg', 'inf', 'scf', 'desktop', 'library-ms', 'settingcontent-ms', 'crx', 'xpi']);
/** Lo que se espera que sea inofensivo: si dentro hay un programa, está disfrazado. */
const INOCENTES = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'md', 'csv', 'json',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'mp3', 'mp4', 'mov', 'wav', 'ogg', 'webm', 'zip',
]);
/** De los inocentes, los que por dentro SON un ZIP: un .docx con forma de ZIP es lo normal. */
const ZIP_POR_DENTRO = new Set(['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);
/**
 * El código que se lee para ver si esconde algo (`pareceOfuscado`): dentro de
 * un ZIP, estas extensiones; suelto, además cualquier script o página.
 */
const CODIGO_QUE_SE_MIRA = new Set([
  'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx', 'py', 'sh', 'bash', 'zsh', 'ps1', 'psm1', 'php', 'phtml',
  'rb', 'pl', 'bat', 'cmd', 'vbs', 'html', 'htm', 'svg',
]);
/** Lo que se lee de un script o una página suelta: lo mismo que de una página (`revisarPagina`). */
const LIMITE_CODIGO_SUELTO = 5 * 1024 * 1024;
/** Scripts de npm que corren solos en `npm install`. */
const SCRIPTS_DE_INSTALACION = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'preprepare', 'postprepare'];

/** Caracteres que dan la vuelta al texto o se ven vacíos: esconden la extensión real («fac‮fdp.exe» se lee «facexe.pdf»). */
const ENGANOSOS = /[‪-‮⁦-⁩‎‏؜​]/;

const LIMITE_LECTURA = 1024 * 1024; // lo que se descomprime de una entrada para mirarla
const LIMITE_FICHEROS_DE_CODIGO = 200;
const LIMITE_BOMBA = 2 * 1024 * 1024 * 1024; // 2 GiB declarados al descomprimir

// ---------------------------------------------------------------------------
// La revisión
// ---------------------------------------------------------------------------

/**
 * Revisa un archivo por su nombre, su tipo y sus bytes. Nunca lanza: si algo no
 * se puede leer, lo dice como motivo.
 */
export async function revisarArchivo(nombre: string, bytes: Uint8Array, mime?: string): Promise<RevisionDeArchivo> {
  const motivos: MotivoDeRevision[] = [];
  try {
    await revisar(nombre, bytes, mime ?? '', motivos, 0);
  } catch {
    motivos.push({ codigo: 'ilegible' });
  }
  return veredictoDe(motivos);
}

/** De dónde se leen los bytes de un archivo grande, a pedazos (un Blob, un archivo del disco). */
export interface LectorDeBytes {
  readonly size: number;
  leer(desde: number, hasta: number): Promise<Uint8Array>;
}

/** Hasta cuánto un archivo se revisa entero; por encima, a pedazos. */
const REVISION_ENTERA = 32 * 1024 * 1024;
/** Lo que se mira del principio y del final de un archivo grande. */
const VENTANA = 8 * 1024 * 1024;

/**
 * Revisa un archivo GRANDE (hasta 300 MB) sin tenerlo entero en memoria: lo
 * mismo que `revisarArchivo`, pero leyendo solo lo que hace falta. Un ZIP se
 * lee como lo lee cualquier programa —su directorio, al final, y las pocas
 * entradas que se miran por dentro—; de un PDF, un documento antiguo o una
 * página, los primeros y los últimos 8 MB, que es donde se pone lo que se
 * ejecuta al abrirlos (un PDF cambiado añade lo nuevo al final).
 */
export async function revisarArchivoGrande(nombre: string, lector: LectorDeBytes, mime?: string): Promise<RevisionDeArchivo> {
  const motivos: MotivoDeRevision[] = [];
  try {
    if (lector.size <= REVISION_ENTERA) {
      await revisar(nombre, await lector.leer(0, lector.size), mime ?? '', motivos, 0);
    } else {
      const principio = await lector.leer(0, VENTANA);
      const final = await lector.leer(lector.size - VENTANA, lector.size);
      const muestra = new Uint8Array(principio.length + final.length);
      muestra.set(principio, 0);
      muestra.set(final, principio.length);
      await revisar(nombre, principio, mime ?? '', motivos, 0, { lector, muestra });
    }
  } catch {
    motivos.push({ codigo: 'ilegible' });
  }
  return veredictoDe(motivos);
}

function veredictoDe(motivos: MotivoDeRevision[]): RevisionDeArchivo {
  // Un motivo por código y detalle: el mismo hallazgo en dos sitios se dice una vez.
  const vistos = new Set<string>();
  const unicos = motivos.filter((m) => {
    const k = `${m.codigo}|${m.detalle ?? ''}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
  return { veredicto: unicos.length ? 'sospechoso' : 'limpio', motivos: unicos };
}

/**
 * `bytes` es el archivo entero o, si es grande (`grande`), su principio: lo
 * que hace falta para saber qué es. Entonces el ZIP se lee del `lector` y el
 * PDF y el OLE se miran en `muestra` (principio y final).
 */
async function revisar(
  nombre: string,
  bytes: Uint8Array,
  mime: string,
  motivos: MotivoDeRevision[],
  nivel: number,
  grande?: { lector: LectorDeBytes; muestra: Uint8Array },
): Promise<void> {
  const ext = extension(nombre);
  const penultima = extension(nombre.slice(0, Math.max(0, nombre.length - ext.length - 1)));
  const contenido = queEs(bytes);

  if (ENGANOSOS.test(nombre)) motivos.push({ codigo: 'nombreEnganoso' });

  // Lo que dice el contenido, se llame como se llame.
  if (contenido === 'programa') motivos.push({ codigo: 'programa' });
  if (contenido === 'acceso') motivos.push({ codigo: 'accesoDirecto' });
  if ((contenido === 'programa' || contenido === 'script') && INOCENTES.has(ext)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  }

  // Lo que dice el nombre.
  if (PROGRAMAS.has(ext) && contenido !== 'programa') motivos.push({ codigo: 'programa' });
  if (SCRIPTS.has(ext) || contenido === 'script') motivos.push({ codigo: 'script' });
  if (ACCESOS.has(ext) && contenido !== 'acceso') motivos.push({ codigo: 'accesoDirecto' });
  if (MACROS.has(ext)) motivos.push({ codigo: 'macros' });
  // `factura.pdf.exe`: el sistema mira la última; quien lo lee, la penúltima.
  if ((PROGRAMAS.has(ext) || SCRIPTS.has(ext) || LANZABLES.has(ext)) && INOCENTES.has(penultima)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${penultima}.${ext}` });
  }
  // Un ZIP con nombre de foto, de PDF o de texto: quien lo abre espera lo que
  // dice el nombre, y dentro puede ir cualquier cosa. Los documentos de Office
  // y de LibreOffice SÍ son ZIP por dentro: esos no se marcan.
  if (contenido === 'zip' && INOCENTES.has(ext) && !ZIP_POR_DENTRO.has(ext)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  }

  if (contenido === 'pdf') revisarPdf(grande?.muestra ?? bytes, motivos);
  const esPagina = PAGINAS.has(ext) || /html|svg|xhtml/i.test(mime) || contenido === 'pagina';
  if (esPagina) revisarPagina(bytes, motivos);
  // Un script o una página que llega suelto se lee igual que dentro de un ZIP.
  // Ya sale como `script` o `paginaConCodigo`; esto dice además si esconde lo
  // que hace, que es lo que distingue un script de trabajo de un cargador.
  // Solo si por dentro es texto: un `.js` que es un ZIP ya se ha dicho arriba.
  const esCodigo = esPagina || SCRIPTS.has(ext) || CODIGO_QUE_SE_MIRA.has(ext) || contenido === 'script';
  if (esCodigo && (contenido === 'otro' || contenido === 'script' || contenido === 'pagina')) {
    const texto = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, LIMITE_CODIGO_SUELTO));
    if (pareceOfuscado(texto)) motivos.push({ codigo: 'codigoOfuscado', detalle: nombre.split(/[/\\]/).pop() || nombre });
  }
  if (contenido === 'ole') revisarOle(grande?.muestra ?? bytes, motivos);
  if (contenido === 'zip') await revisarZip(nombre, grande?.lector ?? lectorDe(bytes), motivos, nivel);
  if (contenido === 'rar') motivos.push({ codigo: 'comprimidoOpaco', detalle: 'RAR' });
  if (contenido === '7z') motivos.push({ codigo: 'comprimidoOpaco', detalle: '7z' });
  if (contenido === 'gzip' || ext === 'tar' || ext === 'tgz') motivos.push({ codigo: 'comprimidoOpaco', detalle: ext === 'tgz' || ext === 'gz' ? 'tar.gz' : ext || 'gzip' });
}

/** La última extensión, en minúsculas y sin espacios: la que decide el sistema. */
/**
 * Si una extensión es de algo que se ejecuta al abrirlo: un programa, un
 * instalador, un script del sistema, un acceso directo o un documento con
 * macros. La usa la revisión de enlaces (`enlaces.ts`) para avisar de los que
 * bajan uno, con las mismas listas que la de archivos.
 */
export function seEjecutaAlAbrir(ext: string): boolean {
  const e = ext.toLowerCase();
  return PROGRAMAS.has(e) || LANZABLES.has(e) || MACROS.has(e) || ACCESOS.has(e);
}

function extension(nombre: string): string {
  const base = nombre.split(/[/\\]/).pop() ?? '';
  const punto = base.lastIndexOf('.');
  return punto > 0 ? base.slice(punto + 1).trim().toLowerCase() : '';
}

type Contenido = 'programa' | 'script' | 'acceso' | 'pdf' | 'ole' | 'zip' | 'rar' | '7z' | 'gzip' | 'pagina' | 'otro';

/** Qué es por sus primeros bytes, que no dependen de cómo se llame. */
function queEs(b: Uint8Array): Contenido {
  const empieza = (...firma: number[]) => firma.every((x, i) => b[i] === x);
  // Windows: «MZ» y, donde dice su cabecera, «PE\0\0». Solo «MZ» sale en textos.
  if (empieza(0x4d, 0x5a) && b.length > 0x40) {
    const pe = b[0x3c]! | (b[0x3d]! << 8) | (b[0x3e]! << 16) | (b[0x3f]! << 24);
    if (pe > 0 && pe + 4 <= b.length && b[pe] === 0x50 && b[pe + 1] === 0x45 && b[pe + 2] === 0 && b[pe + 3] === 0) return 'programa';
  }
  if (empieza(0x7f, 0x45, 0x4c, 0x46)) return 'programa'; // ELF
  if (empieza(0xfe, 0xed, 0xfa, 0xce) || empieza(0xfe, 0xed, 0xfa, 0xcf) || empieza(0xce, 0xfa, 0xed, 0xfe) || empieza(0xcf, 0xfa, 0xed, 0xfe)) return 'programa'; // Mach-O
  if (empieza(0xca, 0xfe, 0xba, 0xbe)) return 'programa'; // Mach-O universal, o una clase de Java
  if (empieza(0x64, 0x65, 0x78, 0x0a)) return 'programa'; // dex de Android
  if (empieza(0x4c, 0x00, 0x00, 0x00, 0x01, 0x14, 0x02, 0x00)) return 'acceso'; // .lnk
  if (empieza(0x23, 0x21)) return 'script'; // «#!»
  if (empieza(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (empieza(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return 'ole';
  if (empieza(0x50, 0x4b, 0x03, 0x04) || empieza(0x50, 0x4b, 0x05, 0x06)) return 'zip';
  if (empieza(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07)) return 'rar';
  if (empieza(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)) return '7z';
  if (empieza(0x1f, 0x8b)) return 'gzip';
  const inicio = latin1(b.subarray(0, 512)).trimStart().toLowerCase();
  if (inicio.startsWith('<!doctype html') || inicio.startsWith('<html') || inicio.startsWith('<svg')) return 'pagina';
  return 'otro';
}

/** Bytes a texto 1:1, sin fallar con nada: para buscar marcas ASCII en binarios. */
function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

/** Un PDF puede ejecutar JavaScript, lanzar un programa o llevar archivos dentro. */
function revisarPdf(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  // Los nombres de un PDF se pueden escribir con «#xx» («/J#61vaScript»): se deshacen antes de buscar.
  const texto = latin1(bytes).replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)));
  const hay: string[] = [];
  if (/\/(JavaScript|JS)(?![A-Za-z0-9])/.test(texto)) hay.push('JavaScript');
  if (/\/Launch(?![A-Za-z0-9])/.test(texto)) hay.push('Launch');
  if (/\/EmbeddedFile(?![A-Za-z0-9])/.test(texto)) hay.push('EmbeddedFile');
  if (/\/RichMedia(?![A-Za-z0-9])/.test(texto)) hay.push('RichMedia');
  if (hay.length) motivos.push({ codigo: 'pdfActivo', detalle: hay.join(', ') });
}

/** Una página o un SVG con código que se ejecuta al abrirlo. */
function revisarPagina(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const texto = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 5 * 1024 * 1024));
  if (/<script\b|\son[a-z]+\s*=|javascript:|<iframe\b|<object\b|<embed\b|http-equiv\s*=\s*["']?refresh/i.test(texto)) {
    motivos.push({ codigo: 'paginaConCodigo' });
  }
}

/** Un documento de Office antiguo (o un .msi): sus macros viven en flujos con estos nombres, en UTF-16. */
function revisarOle(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const utf16 = (s: string) => Array.from(s).map((c) => `${c}\0`).join('');
  const texto = latin1(bytes);
  if (texto.includes(utf16('_VBA_PROJECT')) || texto.includes(utf16('Macros')) || texto.includes(utf16('VBA'))) {
    motivos.push({ codigo: 'macros' });
  }
}

// ---------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------

interface Entrada {
  nombre: string;
  metodo: number;
  cifrada: boolean;
  comprimido: number;
  descomprimido: number;
  desplazamiento: number;
}

/** Unos bytes que ya están en memoria, leídos como si fueran a pedazos. */
function lectorDe(b: Uint8Array): LectorDeBytes {
  return { size: b.length, leer: async (desde, hasta) => b.subarray(Math.max(0, desde), Math.min(hasta, b.length)) };
}

/** Lo más que se lee del directorio de un ZIP: miles de entradas caben en mucho menos. */
const LIMITE_DIRECTORIO = 32 * 1024 * 1024;

/** El directorio central de un ZIP: nombres y tamaños sin descomprimir nada. */
async function leerDirectorio(lector: LectorDeBytes): Promise<Entrada[] | null> {
  // El final del directorio está en los últimos 64 KB + 22.
  const desdeCola = Math.max(0, lector.size - 65_557);
  const cola = await lector.leer(desdeCola, lector.size);
  const dvCola = new DataView(cola.buffer, cola.byteOffset, cola.byteLength);
  let finEnCola = -1;
  for (let i = cola.length - 22; i >= 0; i--) {
    if (dvCola.getUint32(i, true) === 0x06054b50) {
      finEnCola = i;
      break;
    }
  }
  if (finEnCola < 0) return null;
  const total = dvCola.getUint16(finEnCola + 10, true);
  const inicio = dvCola.getUint32(finEnCola + 16, true);
  // Del principio del directorio al final del archivo, sin pasar del límite.
  const b = await lector.leer(inicio, Math.min(lector.size, inicio + LIMITE_DIRECTORIO));
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 0;
  const entradas: Entrada[] = [];
  for (let n = 0; n < total && n < 20_000; n++) {
    if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) return entradas.length ? entradas : null;
    const flags = dv.getUint16(p + 8, true);
    const largoNombre = dv.getUint16(p + 28, true);
    const largoExtra = dv.getUint16(p + 30, true);
    const largoComentario = dv.getUint16(p + 32, true);
    entradas.push({
      nombre: new TextDecoder().decode(b.subarray(p + 46, p + 46 + largoNombre)),
      metodo: dv.getUint16(p + 10, true),
      cifrada: (flags & 1) === 1,
      comprimido: dv.getUint32(p + 20, true),
      descomprimido: dv.getUint32(p + 24, true),
      desplazamiento: dv.getUint32(p + 42, true),
    });
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

/** Los bytes de una entrada, descomprimidos, o null si no se puede o pasa del límite. */
async function leerEntrada(lector: LectorDeBytes, e: Entrada): Promise<Uint8Array | null> {
  if (e.cifrada || e.descomprimido > LIMITE_LECTURA || e.comprimido > LIMITE_LECTURA) return null;
  const p = e.desplazamiento;
  const cabecera = await lector.leer(p, p + 30);
  const dv = new DataView(cabecera.buffer, cabecera.byteOffset, cabecera.byteLength);
  if (cabecera.length < 30 || dv.getUint32(0, true) !== 0x04034b50) return null;
  const inicio = p + 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
  const datos = await lector.leer(inicio, inicio + e.comprimido);
  if (e.metodo === 0) return datos;
  if (e.metodo !== 8 || typeof DecompressionStream === 'undefined') return null;
  // Una copia propia: el Blob no admite una vista sobre un buffer compartido.
  const flujo = new Blob([datos.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const salida = new Uint8Array(await new Response(flujo).arrayBuffer());
  return salida.byteLength > LIMITE_LECTURA ? null : salida;
}

async function revisarZip(nombre: string, b: LectorDeBytes, motivos: MotivoDeRevision[], nivel: number): Promise<void> {
  const entradas = await leerDirectorio(b);
  if (!entradas) {
    motivos.push({ codigo: 'ilegible' });
    return;
  }
  const nombres = entradas.map((e) => e.nombre);
  const ext = extension(nombre);

  // Un programa con forma de ZIP: Android, Java.
  if (nombres.includes('AndroidManifest.xml') && nombres.some((n) => n.endsWith('.dex'))) motivos.push({ codigo: 'programa' });
  if (nombres.includes('META-INF/MANIFEST.MF') && nombres.some((n) => n.endsWith('.class'))) motivos.push({ codigo: 'programa' });
  // Un documento de Office con macros.
  if (nombres.some((n) => /(^|\/)vbaProject\.bin$/i.test(n))) motivos.push({ codigo: 'macros' });
  // Un .docx o un .odt de verdad traen siempre su índice (`[Content_Types].xml`,
  // `mimetype`). Sin él es un ZIP cualquiera con nombre de documento.
  const faltaIndice =
    (['docx', 'xlsx', 'pptx'].includes(ext) && !nombres.includes('[Content_Types].xml')) ||
    (['odt', 'ods', 'odp'].includes(ext) && !nombres.includes('mimetype'));
  if (faltaIndice) motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  // Si es un documento de Office, lo demás no aplica: no es un proyecto.
  if (nombres.includes('[Content_Types].xml') && ext !== 'zip') return;

  if (entradas.some((e) => e.cifrada)) motivos.push({ codigo: 'comprimidoCerrado' });

  const declarado = entradas.reduce((s, e) => s + e.descomprimido, 0);
  const desmesurada = entradas.some((e) => e.descomprimido > 50 * 1024 * 1024 && e.descomprimido > e.comprimido * 100);
  if (declarado > LIMITE_BOMBA || desmesurada) motivos.push({ codigo: 'comprimidoBomba', detalle: tamano(declarado) });

  const lanzables = nombres.filter((n) => LANZABLES.has(extension(n)) && !n.endsWith('/'));
  if (lanzables.length) {
    motivos.push({ codigo: 'comprimidoConProgramas', detalle: resumen(lanzables) });
  }

  // El patrón de las pruebas técnicas falsas.
  const ganchos = nombres.filter((n) => /(^|\/)\.git\/hooks\/[^/]+$/.test(n) && !n.endsWith('.sample'));
  if (ganchos.length) motivos.push({ codigo: 'instalaAlAbrir', detalle: '.git/hooks' });

  for (const e of entradas) {
    if (/(^|\/)node_modules\//.test(e.nombre)) continue;
    if (/(^|\/)package\.json$/.test(e.nombre)) {
      const datos = await leerEntrada(b, e);
      if (!datos) continue;
      try {
        const pkg = JSON.parse(new TextDecoder().decode(datos)) as { scripts?: Record<string, unknown> };
        const corren = SCRIPTS_DE_INSTALACION.filter((s) => typeof pkg.scripts?.[s] === 'string');
        if (corren.length) motivos.push({ codigo: 'instalaAlAbrir', detalle: `${e.nombre}: ${corren.join(', ')}` });
      } catch {
        // Un package.json roto no se ejecuta.
      }
    }
    if (/(^|\/)\.vscode\/tasks\.json$/.test(e.nombre)) {
      const datos = await leerEntrada(b, e);
      if (datos && /["']?runOn["']?\s*:\s*["']folderOpen["']/.test(new TextDecoder().decode(datos))) {
        motivos.push({ codigo: 'instalaAlAbrir', detalle: `${e.nombre}: folderOpen` });
      }
    }
  }

  // Código que se descifra o se baja y se ejecuta: así esconden el cargador.
  // Los scripts primero y las páginas y los SVG después: un proyecto con 300
  // iconos no puede gastar el cupo antes de llegar al .js que importa.
  const deCodigo = entradas
    .filter((e) => !/(^|\/)node_modules\//.test(e.nombre) && CODIGO_QUE_SE_MIRA.has(extension(e.nombre)))
    .sort((x, y) => Number(PAGINAS.has(extension(x.nombre))) - Number(PAGINAS.has(extension(y.nombre))));
  let revisados = 0;
  for (const e of deCodigo) {
    if (revisados >= LIMITE_FICHEROS_DE_CODIGO) break;
    revisados++;
    const datos = await leerEntrada(b, e);
    if (datos && pareceOfuscado(new TextDecoder().decode(datos))) {
      motivos.push({ codigo: 'codigoOfuscado', detalle: e.nombre });
      break;
    }
  }

  // Un ZIP dentro de otro, un nivel y los diez primeros: con eso se mira lo
  // normal sin que un archivo hecho a propósito deje colgada la revisión. Lo
  // que se queda SIN MIRAR —un tercer nivel, pasados los diez, o uno de más
  // de 1 MB— se dice: no revisado no es lo mismo que limpio. Con su propio
  // código y no como un RAR (`comprimidoOpaco`), porque el de fuera sí se
  // revisó: un agente lo sigue abriendo. Los cifrados no, que ya salen como
  // `comprimidoCerrado`.
  const sinMirar: string[] = [];
  const anidados = entradas.filter((x) => extension(x.nombre) === 'zip' && !x.cifrada);
  for (const [i, e] of anidados.entries()) {
    const datos = nivel < 1 && i < 10 ? await leerEntrada(b, e) : null;
    if (datos) await revisar(e.nombre, datos, '', motivos, nivel + 1);
    else sinMirar.push(e.nombre);
  }
  if (sinMirar.length) motivos.push({ codigo: 'comprimidoAnidado', detalle: resumen(sinMirar) });
}

// ---------------------------------------------------------------------------
// Código escondido
// ---------------------------------------------------------------------------
//
// Cada expresión empieza en una palabra concreta («eval», «atob», «curl»…) y
// todos sus tramos están acotados: desde cada sitio donde aparece la palabra
// se prueba, como mucho, unos cientos de caracteres. Un `.*` o un `+` sin
// tope volvería a ser lo de F-3 (SECURITY.md): un archivo hecho a propósito
// con miles de comienzos que no terminan nunca deja colgada la revisión.
// Sin `\p{…}` ni lookbehind, que la app corre en WebViews viejos: lo de «no
// detrás de un punto» se mira a mano (`noTrasPunto`).

/** Una expresión con `g`, y si no cuenta cuando va justo detrás de un punto. */
interface Patron {
  re: RegExp;
  /** `exec(` de Python o PHP sí; `/x/.exec(` de JavaScript, que es una expresión regular, no. */
  noTrasPunto?: boolean;
}

/** Lo que ejecuta texto como código. */
const EJECUTA: Patron[] = [
  { re: /\beval\s{0,5}\(/g },
  { re: /\bnew\s{1,5}Function\s{0,5}\(/g },
  { re: /\bFunction\s{0,5}\(\s{0,5}["'`]/g },
  { re: /\bexec\s{0,5}\(/g, noTrasPunto: true },
  // PHP: `assert($codigo)` evalúa la cadena; con una constante es una comprobación.
  { re: /\bassert\s{0,5}\(\s{0,5}\$/g },
  { re: /\bcreate_function\s{0,5}\(/g },
  { re: /\b(?:iex|invoke-expression)\b/gi },
  // Shell: `eval "$(…)"` ejecuta lo que saque lo de dentro.
  { re: /\beval\s{1,5}["']?\$\(/g },
];

/**
 * Lo que descifra. `toString('base64')` CODIFICA y no está: en `Buffer.from`
 * cuenta solo un segundo argumento «base64» o «hex» de la misma llamada (el
 * primer argumento puede llevar un nivel de paréntesis, `x.slice(1)`).
 */
const DESCIFRA: Patron[] = [
  { re: /\batob\s{0,5}\(/g },
  { re: /\bBuffer\.from\s{0,5}\((?:[^()\n;]|\([^()\n;]{0,100}\)){0,300}?,\s{0,5}["'`](?:base64|base64url|hex)["'`]/g },
  // Sin `\b` delante: también `urlsafe_b64decode`.
  { re: /b64decode\s{0,5}\(/g },
  { re: /\bbase64_decode\s{0,5}\(/g },
  { re: /\bgzinflate\s{0,5}\(/g },
  { re: /\bstr_rot13\s{0,5}\(/g },
  { re: /\bfrombase64string\s{0,5}\(/gi },
  { re: /\bbase64\s{1,5}(?:-d|-D|--decode)\b/g },
];

/** Lo que lanza otro programa. */
const LANZA_PROCESO: Patron[] = [
  { re: /\bchild_process\b/g },
  { re: /\bspawn(?:Sync)?\s{0,5}\(/g },
  { re: /\bexecSync\s{0,5}\(/g },
  { re: /\bsubprocess\b/g },
  { re: /\bos\.system\s{0,5}\(/g },
  { re: /\bstart-process\b/gi },
  { re: /\bshell_exec\s{0,5}\(/g },
];

/** Lo que baja algo de internet. */
const BAJA: Patron[] = [
  { re: /\bfetch\s{0,5}\(/g },
  { re: /\baxios\b/g },
  { re: /\bhttps?\.get\s{0,5}\(/g },
  { re: /\brequests\.(?:get|post|request)\s{0,5}\(/g },
  { re: /\burlopen\s{0,5}\(/g },
  { re: /\b(?:invoke-webrequest|iwr)\b/gi },
  { re: /\bdownloadstring\s{0,5}\(/gi },
  { re: /\b(?:curl|wget)\b/g },
];

/** `base64 -d | sh`, con hasta dos órdenes en medio (`| gunzip |`). */
const BASE64_A_SHELL = /\bbase64\s{1,5}(?:-d|-D|--decode)\b[^\n|]{0,200}(?:\|[^\n|]{0,200}){0,2}\|\s{0,10}(?:sudo\s{1,10})?(?:ba|z|da)?sh\b/;

/**
 * PowerShell con el comando en base64: `-enc`, `-EncodedCommand` o cualquiera
 * de sus abreviaturas (PowerShell las acepta todas), y un bloque largo. Solo si
 * el archivo nombra PowerShell: `sed -e 's/…/…/'` también es «-e» y un tramo
 * de letras y barras.
 */
const NOMBRA_POWERSHELL = /\b(?:powershell|pwsh)\b/i;
const POWERSHELL_CODIFICADO = /-e[a-z]{0,14}\s{1,10}["']?[A-Za-z0-9+/]{100}/i;

/**
 * Lo que se descifra y se ejecuta, o lo que se baja y se ejecuta, va junto: a
 * menos de esto, unas diez líneas. Un archivo normal puede descifrar una
 * imagen arriba y llamar a git abajo; un cargador lo hace en el mismo sitio.
 */
const CERCA = 500;
/** Lo más que se apunta de cada cosa: un MB de «eval(» son 200 000. */
const MAX_SITIOS = 200_000;

/**
 * Si un código parece esconder lo que hace. Cinco formas:
 *
 *   1. PowerShell con el comando codificado (`powershell -enc JAB…`).
 *   2. Algo que se descifra y se pasa a otro programa (`child_process`,
 *      `subprocess`, `Start-Process`…) o a una shell (`base64 -d | sh`).
 *   3. Algo que se ejecuta (`eval`, `new Function`, `exec`, `iex`…) donde se
 *      descifra.
 *   4. Algo que se ejecuta donde se baja algo de internet: el cargador corto
 *      de las pruebas técnicas falsas (`axios.get(url)` y `eval(res.data)`).
 *   5. Algo que se ejecuta junto a un bloque enorme de base64 o hex, o a una
 *      línea de miles de caracteres.
 *
 * El código normal no se escribe así; el que se esconde, casi siempre. Es un
 * aviso: un agente que programa puede entregar algo de esto a propósito.
 */
export function pareceOfuscado(codigo: string): boolean {
  if (NOMBRA_POWERSHELL.test(codigo) && POWERSHELL_CODIFICADO.test(codigo)) return true;
  if (BASE64_A_SHELL.test(codigo)) return true;

  const descifra = dondeAparece(codigo, DESCIFRA);
  if (descifra.length && cerca(descifra, dondeAparece(codigo, LANZA_PROCESO))) return true;

  const ejecuta = dondeAparece(codigo, EJECUTA);
  if (!ejecuta.length) return false;
  if (cerca(ejecuta, descifra)) return true;
  if (cerca(ejecuta, dondeAparece(codigo, BAJA))) return true;

  const lineaEnorme = codigo.split('\n').some((l) => l.length > 5000);
  return lineaEnorme || hayBloqueCodificado(codigo);
}

/** Dónde empieza cada coincidencia de los patrones, ordenado. */
function dondeAparece(texto: string, patrones: Patron[]): number[] {
  const sitios: number[] = [];
  for (const { re, noTrasPunto } of patrones) {
    re.lastIndex = 0;
    for (let m = re.exec(texto); m && sitios.length < MAX_SITIOS; m = re.exec(texto)) {
      if (m[0].length === 0) re.lastIndex++;
      if (noTrasPunto && texto.charCodeAt(m.index - 1) === 46) continue; // «.»
      sitios.push(m.index);
    }
  }
  return sitios.sort((a, b) => a - b);
}

/** Si algún sitio de `a` está a menos de `CERCA` de alguno de `b`. Los dos, ordenados: una pasada. */
function cerca(a: number[], b: number[]): boolean {
  let j = 0;
  for (const x of a) {
    while (j < b.length && b[j]! < x - CERCA) j++;
    if (j < b.length && b[j]! <= x + CERCA) return true;
  }
  return false;
}

/**
 * ¿Hay 1500 caracteres de base64 seguidos, o 300 `\xHH` seguidos?
 *
 * Contando, en una sola pasada, y no con `/[A-Za-z0-9+/=]{1500,}/`: esa
 * expresión vuelve a empezar en cada carácter de cada tramo que se queda
 * corto, y 1 MB de tramos de 1499 tardaba 8 s. El archivo lo elige quien lo
 * manda, y un ZIP trae hasta 200: la revisión dejaba colgada la página.
 */
function hayBloqueCodificado(s: string): boolean {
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

function tamano(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(n / 1024 ** 2)} MB`;
}

/** «a.exe, b.bat y 3 más». */
function resumen(nombres: string[]): string {
  const cortos = nombres.slice(0, 3).map((n) => n.split('/').pop() ?? n);
  return nombres.length > 3 ? `${cortos.join(', ')} +${nombres.length - 3}` : cortos.join(', ');
}
