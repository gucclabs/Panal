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
 * Y lo que se cuela por otros caminos: imágenes de disco (ISO, VHD, DMG), que
 * al abrirse se montan como una unidad que nadie revisa; documentos que bajan
 * una plantilla o un objeto de internet al abrirlos, o que llevan un archivo
 * dentro (Office y RTF); y comprimidos que escriben fuera de su carpeta al
 * descomprimirlos (`../`, rutas absolutas, enlaces). Dentro de un ZIP se mira
 * lo que ES cada archivo, no solo cómo se llama —un programa con nombre de
 * foto, un PDF con JavaScript, un documento con macros—, y se abren los
 * comprimidos de dentro hasta tres niveles.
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
  /** Comprimidos dentro de un ZIP que la revisión no abrió: RAR, 7z, un cuarto nivel, pasados veinte o demasiado grandes. */
  | 'comprimidoAnidado'
  | 'comprimidoBomba'
  /** Al descomprimirlo escribiría fuera de su carpeta: `../`, una ruta absoluta o un enlace que sale. */
  | 'comprimidoConRutas'
  /** ISO, IMG, VHD, VHDX o DMG: se montan como una unidad y lo de dentro no se revisa. */
  | 'imagenDeDisco'
  /** Un documento que baja algo al abrirlo (plantilla, objeto) o lleva un archivo dentro. */
  | 'documentoConObjetos'
  /**
   * El antivirus del buzón ya lo rechazó como malware. No lo pone esta
   * revisión: lo añaden la web y la app con lo que contesta el buzón.
   */
  | 'malwareConocido'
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
  'exe', 'msi', 'msix', 'msixbundle', 'msp', 'appx', 'appxbundle', 'com', 'scr', 'pif', 'cpl', 'dll', 'ocx', 'sys',
  'so', 'dylib', 'app', 'pkg', 'deb', 'rpm', 'apk', 'aab', 'xapk', 'ipa', 'appimage', 'run', 'jar', 'class',
  'gadget', 'xll', 'diagcab', 'vsix', 'xbap',
]);
/** Imágenes de disco: con un doble clic se montan como una unidad, y lo de dentro no pasa por ninguna revisión. */
const IMAGENES = new Set(['iso', 'img', 'vhd', 'vhdx', 'dmg', 'udf']);
/** Scripts: el sistema los ejecuta con un doble clic o con un intérprete a mano. */
const SCRIPTS = new Set([
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'psc1', 'vbs', 'vbe', 'js', 'jse', 'mjs', 'cjs', 'wsf', 'wsh', 'ws', 'wsc',
  'sct', 'hta', 'chm', 'msc', 'sh', 'bash', 'zsh', 'fish', 'command', 'py', 'pyw', 'pyc', 'pyz', 'rb', 'pl', 'php',
  'lua', 'applescript', 'scpt', 'ahk',
]);
/** Dentro de un ZIP, lo que se lanza con un doble clic en Windows, macOS o Linux. Un .js o un .py en un proyecto es normal; esto no. */
const LANZABLES = new Set([
  'exe', 'msi', 'msix', 'msp', 'appx', 'scr', 'com', 'pif', 'cpl', 'dll', 'ocx', 'lnk', 'bat', 'cmd', 'ps1', 'psm1',
  'psc1', 'vbs', 'vbe', 'jse', 'wsf', 'wsc', 'sct', 'hta', 'chm', 'msc', 'jar', 'apk', 'app', 'pkg', 'deb', 'rpm',
  'run', 'command', 'appimage', 'reg', 'scf', 'url', 'inf', 'desktop', 'gadget', 'xll', 'diagcab', 'vsix',
  'appref-ms', 'appinstaller', 'rdp', 'iqy', 'slk', 'jnlp', 'website', 'library-ms', 'settingcontent-ms',
  'search-ms', 'searchconnector-ms',
]);
const MACROS = new Set(['docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'xla', 'pptm', 'potm', 'ppsm', 'ppam', 'ppa', 'sldm']);
const PAGINAS = new Set(['html', 'htm', 'xhtml', 'xht', 'shtml', 'mht', 'mhtml', 'svg', 'svgz']);
const ACCESOS = new Set([
  'lnk', 'url', 'reg', 'inf', 'scf', 'desktop', 'library-ms', 'settingcontent-ms', 'search-ms', 'searchconnector-ms',
  'appref-ms', 'appinstaller', 'website', 'rdp', 'iqy', 'slk', 'jnlp', 'crx', 'xpi',
]);
/** Comprimidos que esta revisión no sabe abrir: dentro de un ZIP, se dicen como no revisados. */
const OPACOS = new Set([
  'rar', '7z', 'gz', 'tgz', 'tar', 'bz2', 'tbz', 'tbz2', 'xz', 'txz', 'zst', 'lz', 'lzma', 'cab', 'arj', 'lzh',
  'lha', 'ace', 'cpio', 'wim',
]);
/** Lo que se espera que sea inofensivo: si dentro hay un programa, está disfrazado. */
const INOCENTES = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'md', 'csv', 'json',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'mp3', 'mp4', 'mov', 'wav', 'ogg', 'webm', 'zip',
]);
/** De los inocentes, los que por dentro SON un ZIP: un .docx con forma de ZIP es lo normal. */
const ZIP_POR_DENTRO = new Set(['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);
/** Lo que por dentro es un ZIP aunque no se llame así: se abre como uno si está dentro de otro. */
const CON_FORMA_DE_ZIP = new Set([...ZIP_POR_DENTRO, ...MACROS, 'jar', 'apk', 'aab', 'xapk', 'vsix', 'xpi', 'whl', 'nupkg', 'epub']);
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

/**
 * Lo que se gasta en mirar los archivos de dentro de un ZIP, para TODA la
 * revisión (también los ZIP de dentro): un archivo hecho a propósito con miles
 * de entradas o de comprimidos anidados no puede dejarla colgada.
 */
interface Presupuesto {
  /** Entradas de las que aún se puede leer el principio para ver qué son. */
  olfateos: number;
  /** Comprimidos de dentro que aún se pueden abrir. */
  anidados: number;
  /** Bytes que aún se pueden descomprimir para mirarlos (PDF, documentos, ZIP de dentro). */
  bytes: number;
}
const presupuestoNuevo = (): Presupuesto => ({ olfateos: 600, anidados: 20, bytes: 96 * 1024 * 1024 });
/** Lo que se lee del principio de cada entrada para saber qué es. */
const OLFATEO = 4096;
/** Los niveles de comprimidos que se abren: el de fuera y dos más dentro. */
const NIVELES = 3;
/** Lo más que se descomprime de un ZIP de dentro; uno guardado sin comprimir se lee a pedazos, sea del tamaño que sea. */
const LIMITE_ANIDADO = 8 * 1024 * 1024;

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
    await revisar(nombre, bytes, mime ?? '', motivos, 0, presupuestoNuevo());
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
      await revisar(nombre, await lector.leer(0, lector.size), mime ?? '', motivos, 0, presupuestoNuevo());
    } else {
      const principio = await lector.leer(0, VENTANA);
      const final = await lector.leer(lector.size - VENTANA, lector.size);
      const muestra = new Uint8Array(principio.length + final.length);
      muestra.set(principio, 0);
      muestra.set(final, principio.length);
      await revisar(nombre, principio, mime ?? '', motivos, 0, presupuestoNuevo(), { lector, muestra });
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
  presupuesto: Presupuesto,
  grande?: { lector: LectorDeBytes; muestra: Uint8Array },
): Promise<void> {
  const ext = extension(nombre);
  const penultima = extension(nombre.slice(0, Math.max(0, nombre.length - ext.length - 1)));
  // Lo que se mira del final: el de un archivo grande está en su muestra.
  const final = (grande?.muestra ?? bytes).subarray(Math.max(0, (grande?.muestra ?? bytes).length - 512));
  const contenido = queEs(bytes, final);

  // Un comprimido dentro de otro: lo que dice su nombre ya lo dijo el de fuera
  // (`comprimidoConProgramas`, `macros`…). Aquí solo se abre.
  if (nivel > 0) {
    if (contenido === 'zip') await revisarZip(nombre, grande?.lector ?? lectorDe(bytes), motivos, nivel, presupuesto);
    return;
  }

  if (ENGANOSOS.test(nombre)) motivos.push({ codigo: 'nombreEnganoso' });

  // Lo que dice el contenido, se llame como se llame.
  if (contenido === 'programa') motivos.push({ codigo: 'programa' });
  if (contenido === 'acceso') motivos.push({ codigo: 'accesoDirecto' });
  if (contenido === 'imagen') motivos.push({ codigo: 'imagenDeDisco', detalle: tipoDeImagen(bytes, final) });
  if ((contenido === 'programa' || contenido === 'script' || contenido === 'imagen' || contenido === 'guion') && INOCENTES.has(ext)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  }

  // Lo que dice el nombre.
  if (PROGRAMAS.has(ext) && contenido !== 'programa') motivos.push({ codigo: 'programa' });
  if (IMAGENES.has(ext) && contenido !== 'imagen') motivos.push({ codigo: 'imagenDeDisco', detalle: `.${ext}` });
  if (SCRIPTS.has(ext) || contenido === 'script') motivos.push({ codigo: 'script' });
  if (ACCESOS.has(ext) && contenido !== 'acceso') motivos.push({ codigo: 'accesoDirecto' });
  if (MACROS.has(ext)) motivos.push({ codigo: 'macros' });
  // `factura.pdf.exe`: el sistema mira la última; quien lo lee, la penúltima.
  if ((PROGRAMAS.has(ext) || SCRIPTS.has(ext) || LANZABLES.has(ext) || IMAGENES.has(ext)) && INOCENTES.has(penultima)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${penultima}.${ext}` });
  }
  // Un ZIP con nombre de foto, de PDF o de texto: quien lo abre espera lo que
  // dice el nombre, y dentro puede ir cualquier cosa. Los documentos de Office
  // y de LibreOffice SÍ son ZIP por dentro: esos no se marcan.
  if (contenido === 'zip' && INOCENTES.has(ext) && !ZIP_POR_DENTRO.has(ext)) {
    motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  }

  if (contenido === 'pdf') {
    const hay = await marcasDePdf(grande?.muestra ?? bytes, presupuesto);
    if (hay.length) motivos.push({ codigo: 'pdfActivo', detalle: hay.join(', ') });
  }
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
  if (contenido === 'rtf') revisarRtf(grande?.muestra ?? bytes, motivos);
  if (contenido === 'zip') await revisarZip(nombre, grande?.lector ?? lectorDe(bytes), motivos, nivel, presupuesto);
  const opaco = OPACO_POR_CONTENIDO[contenido];
  if (opaco) motivos.push({ codigo: 'comprimidoOpaco', detalle: opaco === 'gzip' && (ext === 'tgz' || penultima === 'tar') ? 'tar.gz' : opaco });
  else if (contenido === 'otro' && (ext === 'tar' || ext === 'tgz')) motivos.push({ codigo: 'comprimidoOpaco', detalle: ext === 'tgz' ? 'tar.gz' : 'tar' });
}

/** Los comprimidos que se reconocen por dentro pero no se abren, con el nombre que se enseña. */
const OPACO_POR_CONTENIDO: Partial<Record<Contenido, string>> = {
  rar: 'RAR',
  '7z': '7z',
  gzip: 'gzip',
  tar: 'tar',
  cab: 'CAB',
  xz: 'xz',
  bz2: 'bzip2',
  zstd: 'zstd',
};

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

type Contenido =
  | 'programa'
  | 'script'
  | 'acceso'
  | 'imagen'
  | 'pdf'
  | 'ole'
  | 'rtf'
  | 'zip'
  | 'rar'
  | '7z'
  | 'gzip'
  | 'tar'
  | 'cab'
  | 'xz'
  | 'bz2'
  | 'zstd'
  | 'pagina'
  /**
   * Texto que un programa sigue como órdenes: una lista de reproducción
   * (`#EXTM3U`; ffmpeg abre lo que diga, también archivos del equipo) o un
   * dibujo de ImageMagick (MVG). Con nombre de vídeo o de foto, es un engaño.
   */
  | 'guion'
  | 'otro';

/** Si `b` trae `firma` (ASCII) a partir de `desde`. */
function trae(b: Uint8Array, desde: number, firma: string): boolean {
  if (desde < 0 || desde + firma.length > b.length) return false;
  for (let i = 0; i < firma.length; i++) if (b[desde + i] !== firma.charCodeAt(i)) return false;
  return true;
}

/**
 * Qué es por sus primeros bytes, que no dependen de cómo se llame. `final`
 * son los últimos 512: una imagen de disco de macOS (DMG) o un VHD fijo se
 * reconocen por su cola.
 */
function queEs(b: Uint8Array, final: Uint8Array = new Uint8Array(0)): Contenido {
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
  if (trae(b, 0, 'ITSF')) return 'script'; // ayuda de Windows (.chm): ejecuta lo que lleva al abrirla
  if (empieza(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (empieza(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return 'ole';
  // Word abre como RTF todo lo que empieza por «{\rt», aunque siga otra cosa.
  if (trae(b, 0, '{\\rt')) return 'rtf';
  if (empieza(0x50, 0x4b, 0x03, 0x04) || empieza(0x50, 0x4b, 0x05, 0x06)) return 'zip';
  if (empieza(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07)) return 'rar';
  if (empieza(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)) return '7z';
  if (empieza(0x1f, 0x8b)) return 'gzip';
  if (trae(b, 0, 'MSCF')) return 'cab';
  if (empieza(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00)) return 'xz';
  if (trae(b, 0, 'BZh') && b[3]! >= 0x31 && b[3]! <= 0x39) return 'bz2';
  if (empieza(0x28, 0xb5, 0x2f, 0xfd)) return 'zstd';
  if (tipoDeImagen(b, final)) return 'imagen';
  if (trae(b, 257, 'ustar')) return 'tar';
  const inicio = latin1(b.subarray(0, 512)).replace(/^\xef\xbb\xbf/, '').trimStart().toLowerCase();
  if (inicio.startsWith('<!doctype html') || inicio.startsWith('<html') || inicio.startsWith('<svg')) return 'pagina';
  if (inicio.startsWith('#extm3u') || inicio.startsWith('push graphic-context') || inicio.startsWith('viewbox ')) return 'guion';
  return 'otro';
}

/** Qué imagen de disco es, por sus marcas, o '' si no lo es. */
function tipoDeImagen(b: Uint8Array, final: Uint8Array): string {
  if (trae(b, 0, 'vhdxfile')) return 'VHDX';
  // Un VHD dinámico lleva una copia del pie al principio; uno fijo, solo al final.
  if (trae(b, 0, 'conectix') || trae(final, final.length - 512, 'conectix') || trae(final, final.length - 511, 'conectix')) return 'VHD';
  if (trae(final, final.length - 512, 'koly')) return 'DMG';
  // ISO 9660 y UDF: su primer descriptor va en el sector 16 (32 768) o en los dos siguientes.
  for (const sector of [0x8001, 0x8801, 0x9001]) {
    if (trae(b, sector, 'CD001')) return 'ISO';
    if (trae(b, sector, 'BEA01') || trae(b, sector, 'NSR02') || trae(b, sector, 'NSR03')) return 'UDF';
  }
  return '';
}

/** Bytes a texto 1:1, sin fallar con nada: para buscar marcas ASCII en binarios. */
function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

/** Los nombres de un PDF se pueden escribir con «#xx» («/J#61vaScript»): se deshacen antes de buscar. */
const sinAlmohadillas = (texto: string) => texto.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)));

/** Lo que un PDF hace al abrirlo, en un trozo de su texto. */
function marcasEnTexto(texto: string, hay: Set<string>): void {
  const t = sinAlmohadillas(texto);
  if (/\/(JavaScript|JS)(?![A-Za-z0-9])/.test(t)) hay.add('JavaScript');
  if (/\/Launch(?![A-Za-z0-9])/.test(t)) hay.add('Launch');
  if (/\/EmbeddedFile(?![A-Za-z0-9])/.test(t)) hay.add('EmbeddedFile');
  if (/\/RichMedia(?![A-Za-z0-9])/.test(t)) hay.add('RichMedia');
}

/** Lo más que se abre de los flujos de objetos de un PDF. */
const FLUJOS_DE_OBJETOS = 64;
const LIMITE_FLUJO = 4 * 1024 * 1024;

/**
 * Un PDF puede ejecutar JavaScript, lanzar un programa o llevar archivos
 * dentro. Desde PDF 1.5 los objetos pueden ir comprimidos dentro de otros
 * (`/ObjStm`), y entonces «/JavaScript» no se ve en el archivo: esos flujos se
 * descomprimen —los primeros 64, hasta 4 MB cada uno— y se buscan igual.
 */
async function marcasDePdf(bytes: Uint8Array, presupuesto: Presupuesto): Promise<string[]> {
  const texto = latin1(bytes);
  const hay = new Set<string>();
  marcasEnTexto(texto, hay);
  // Cada «stream» mira solo los 2000 caracteres de antes, y se miran como
  // mucho 20 000: un archivo lleno de «stream» sin «<<» no la deja colgada.
  let abiertos = 0;
  let vistos = 0;
  let i = texto.indexOf('stream');
  while (i >= 0 && abiertos < FLUJOS_DE_OBJETOS && vistos < 20_000) {
    vistos++;
    const antes = texto.slice(Math.max(0, i - 2000), i);
    const dicc = antes.lastIndexOf('<<');
    const cabecera = dicc >= 0 && !antes.endsWith('end') ? sinAlmohadillas(antes.slice(dicc)) : '';
    if (!/\/Type\s{0,5}\/ObjStm\b/.test(cabecera) || !/\/FlateDecode\b/.test(cabecera)) {
      i = texto.indexOf('stream', i + 6);
      continue;
    }
    let desde = i + 6;
    if (texto[desde] === '\r') desde++;
    if (texto[desde] === '\n') desde++;
    const hasta = texto.indexOf('endstream', desde);
    if (hasta < 0) break; // si no está este, tampoco los de después
    if (hasta - desde <= LIMITE_FLUJO && presupuesto.bytes > 0) {
      abiertos++;
      const dentro = await inflar(bytes.subarray(desde, hasta), 'deflate', Math.min(LIMITE_FLUJO, presupuesto.bytes));
      if (dentro) {
        presupuesto.bytes -= dentro.bytes.length;
        marcasEnTexto(latin1(dentro.bytes), hay);
      }
    }
    i = texto.indexOf('stream', hasta + 9);
  }
  return [...hay];
}

/** Una página o un SVG con código que se ejecuta al abrirlo. */
function revisarPagina(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const texto = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 5 * 1024 * 1024));
  if (/<script\b|\son[a-z]+\s*=|javascript:|<iframe\b|<object\b|<embed\b|http-equiv\s*=\s*["']?refresh/i.test(texto)) {
    motivos.push({ codigo: 'paginaConCodigo' });
  }
}

const utf16 = (s: string) => Array.from(s).map((c) => `${c}\0`).join('');

/**
 * Un documento de Office antiguo (o un .msi): sus macros viven en flujos con
 * estos nombres, en UTF-16. `Ole10Native` es un archivo cualquiera metido
 * dentro (el «haz doble clic en el icono»), y `Equation Native` el editor de
 * ecuaciones antiguo, que es por donde entraron muchos exploits de Office.
 */
function revisarOle(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const texto = latin1(bytes);
  if (texto.includes(utf16('_VBA_PROJECT')) || texto.includes(utf16('Macros')) || texto.includes(utf16('VBA'))) {
    motivos.push({ codigo: 'macros' });
  }
  const objetos = objetosEnOle(texto);
  if (objetos.length) motivos.push({ codigo: 'documentoConObjetos', detalle: objetos.join(', ') });
}

function objetosEnOle(texto: string): string[] {
  const hay: string[] = [];
  if (texto.includes(utf16('Ole10Native'))) hay.push('Ole10Native');
  if (texto.includes(utf16('Equation Native'))) hay.push('Equation Native');
  return hay;
}

/**
 * Un RTF con objetos: `\objdata` lleva uno dentro, y `\objupdate` lo carga
 * solo al abrir, sin pulsar nada. Así llegan los exploits del editor de
 * ecuaciones y los que bajan una página. `DDEAUTO` lanza un programa.
 */
function revisarRtf(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const texto = latin1(bytes);
  const hay: string[] = [];
  const m = /\\(objdata|objupdate|objautlink|objlink|objocx|objhtml)(?![a-z])/.exec(texto);
  if (m) hay.push(`\\${m[1]}`);
  if (/\bDDE(?:AUTO)?\b/.test(texto) && /\\fldinst/.test(texto)) hay.push('DDE');
  if (hay.length) motivos.push({ codigo: 'documentoConObjetos', detalle: hay.join(', ') });
}

/**
 * Descomprime sin pasar de `max` bytes, se declare lo que se declare: un
 * archivo hecho a propósito puede decir 1 KB y soltar gigas. `completo` dice
 * si llegó al final; si no, `bytes` es el principio (lo que se pidió, o lo que
 * salió de un trozo cortado).
 */
async function inflar(
  datos: Uint8Array,
  formato: 'deflate' | 'deflate-raw',
  max: number,
): Promise<{ bytes: Uint8Array; completo: boolean } | null> {
  if (typeof DecompressionStream === 'undefined' || max <= 0) return null;
  const ds = new DecompressionStream(formato);
  const escritor = ds.writable.getWriter();
  const lector = ds.readable.getReader();
  // Una copia propia: no se admite una vista sobre un buffer compartido.
  escritor.write(datos.slice()).catch(() => {});
  escritor.close().catch(() => {});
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
  /** Un enlace simbólico (hecho en Unix): su contenido es la ruta a la que apunta. */
  enlace: boolean;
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
    // Hecho en Unix (3) y con modo de enlace simbólico en los atributos.
    const enUnix = dv.getUint8(p + 5) === 3;
    const modo = dv.getUint32(p + 38, true) >>> 16;
    entradas.push({
      nombre: new TextDecoder().decode(b.subarray(p + 46, p + 46 + largoNombre)),
      metodo: dv.getUint16(p + 10, true),
      cifrada: (flags & 1) === 1,
      comprimido: dv.getUint32(p + 20, true),
      descomprimido: dv.getUint32(p + 24, true),
      desplazamiento: dv.getUint32(p + 42, true),
      enlace: enUnix && (modo & 0o170000) === 0o120000,
    });
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

/** Dónde empiezan los datos de una entrada, tras su cabecera local, o null si la cabecera no está. */
async function inicioDeDatos(lector: LectorDeBytes, e: Entrada): Promise<number | null> {
  const p = e.desplazamiento;
  const cabecera = await lector.leer(p, p + 30);
  if (cabecera.length < 30) return null;
  const dv = new DataView(cabecera.buffer, cabecera.byteOffset, cabecera.byteLength);
  if (dv.getUint32(0, true) !== 0x04034b50) return null;
  return p + 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
}

/** Los bytes de una entrada, descomprimidos, o null si no se puede o pasa de `max`. */
async function leerEntrada(lector: LectorDeBytes, e: Entrada, max = LIMITE_LECTURA): Promise<Uint8Array | null> {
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
async function leerPrincipio(lector: LectorDeBytes, e: Entrada, max: number): Promise<Uint8Array | null> {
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
async function lectorDeEntrada(lector: LectorDeBytes, e: Entrada): Promise<LectorDeBytes | null> {
  if (e.cifrada || e.metodo !== 0) return null;
  const inicio = await inicioDeDatos(lector, e);
  if (inicio === null) return null;
  const size = Math.max(0, Math.min(e.comprimido, lector.size - inicio));
  return { size, leer: (desde, hasta) => lector.leer(inicio + Math.max(0, desde), inicio + Math.min(hasta, size)) };
}

/**
 * Si una ruta sale de la carpeta donde se descomprime: absoluta (`/`, `\`,
 * `C:`) o con más `..` que carpetas. `desde` es la carpeta de la que parte
 * (para un enlace, la suya). Un `..` que se queda dentro es normal.
 */
function saleDeLaCarpeta(ruta: string, desde: string[] = []): boolean {
  if (/^(?:[/\\]|[a-zA-Z]:)/.test(ruta)) return true;
  const pila = [...desde];
  for (const parte of ruta.split(/[/\\]/)) {
    if (parte === '..') {
      if (!pila.length) return true;
      pila.pop();
    } else if (parte && parte !== '.') {
      pila.push(parte);
    }
  }
  return false;
}

/** El nombre sin carpetas, para enseñarlo. */
const base = (n: string) => n.split(/[/\\]/).pop() || n;

async function revisarZip(nombre: string, b: LectorDeBytes, motivos: MotivoDeRevision[], nivel: number, presupuesto: Presupuesto): Promise<void> {
  const entradas = await leerDirectorio(b);
  if (!entradas) {
    motivos.push({ codigo: 'ilegible' });
    return;
  }
  const nombres = entradas.map((e) => e.nombre);
  const ext = extension(nombre);

  // Un programa con forma de ZIP: Android, Java. Dentro de otro ZIP se dice
  // como lo que es: un programa dentro, con su nombre.
  const esPrograma =
    (nombres.includes('AndroidManifest.xml') && nombres.some((n) => n.endsWith('.dex'))) ||
    (nombres.includes('META-INF/MANIFEST.MF') && nombres.some((n) => n.endsWith('.class')));
  if (esPrograma && nivel === 0) motivos.push({ codigo: 'programa' });
  else if (esPrograma && !LANZABLES.has(ext)) motivos.push({ codigo: 'comprimidoConProgramas', detalle: base(nombre) });
  // Un documento de Office con macros: VBA, o las de Excel 4.0 en hojas de macros.
  if (nombres.some((n) => /(^|\/)vbaProject\.bin$/i.test(n) || /^xl\/macrosheets\//i.test(n))) motivos.push({ codigo: 'macros' });
  // Uno de LibreOffice, con las suyas.
  if (nombres.includes('mimetype') && nombres.some((n) => /^(?:Basic|Scripts)\/[^/]/.test(n))) motivos.push({ codigo: 'macros' });
  // Un .docx o un .odt de verdad traen siempre su índice (`[Content_Types].xml`,
  // `mimetype`). Sin él es un ZIP cualquiera con nombre de documento.
  const faltaIndice =
    (['docx', 'xlsx', 'pptx'].includes(ext) && !nombres.includes('[Content_Types].xml')) ||
    (['odt', 'ods', 'odp'].includes(ext) && !nombres.includes('mimetype'));
  if (faltaIndice) motivos.push({ codigo: 'disfrazado', detalle: `.${ext}` });
  // Si es un documento de Office, lo demás no aplica: no es un proyecto. Se
  // mira lo que un documento puede hacer al abrirse.
  if (nombres.includes('[Content_Types].xml') && ext !== 'zip') {
    await revisarOffice(b, entradas, motivos, presupuesto);
    return;
  }

  if (entradas.some((e) => e.cifrada)) motivos.push({ codigo: 'comprimidoCerrado' });
  if (nombres.some((n) => ENGANOSOS.test(n))) motivos.push({ codigo: 'nombreEnganoso' });

  const declarado = entradas.reduce((s, e) => s + e.descomprimido, 0);
  const desmesurada = entradas.some((e) => e.descomprimido > 50 * 1024 * 1024 && e.descomprimido > e.comprimido * 100);
  if (declarado > LIMITE_BOMBA || desmesurada) motivos.push({ codigo: 'comprimidoBomba', detalle: tamano(declarado) });

  // Lo que al descomprimirse escribiría fuera de su carpeta («zip slip»): una
  // ruta absoluta, más `..` que carpetas, o un enlace que apunta fuera (el
  // siguiente archivo que «entra» en él se escribe donde apunte).
  const fuera = nombres.filter((n) => saleDeLaCarpeta(n));
  const enlaces: string[] = [];
  for (const e of entradas.filter((x) => x.enlace).slice(0, 200)) {
    const destino = await leerEntrada(b, e, 4096);
    const ruta = destino ? new TextDecoder().decode(destino) : '';
    if (ruta && saleDeLaCarpeta(ruta, e.nombre.split(/[/\\]/).slice(0, -1).filter((x) => x && x !== '.'))) {
      enlaces.push(`${base(e.nombre)} → ${ruta.slice(0, 80)}`);
    }
  }
  if (fuera.length || enlaces.length) {
    const detalle = [fuera.length ? resumen(fuera) : '', ...enlaces.slice(0, 2), enlaces.length > 2 ? `+${enlaces.length - 2}` : '']
      .filter(Boolean)
      .join(', ');
    motivos.push({ codigo: 'comprimidoConRutas', detalle });
  }

  const lanzables = nombres.filter((n) => LANZABLES.has(extension(n)) && !n.endsWith('/'));
  // Lo que es una imagen de disco por el nombre; las de por dentro se ven al olfatear.
  const imagenes = nombres.filter((n) => IMAGENES.has(extension(n)) && !n.endsWith('/'));
  if (nombres.some((n) => MACROS.has(extension(n)))) motivos.push({ codigo: 'macros' });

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
    // PHP: Composer corre estos al instalar.
    if (/(^|\/)composer\.json$/.test(e.nombre)) {
      const datos = await leerEntrada(b, e);
      if (!datos) continue;
      try {
        const pkg = JSON.parse(new TextDecoder().decode(datos)) as { scripts?: Record<string, unknown> };
        const corren = SCRIPTS_DE_COMPOSER.filter((s) => pkg.scripts?.[s] !== undefined);
        if (corren.length) motivos.push({ codigo: 'instalaAlAbrir', detalle: `${e.nombre}: ${corren.join(', ')}` });
      } catch {
        // Roto: Composer no lo lee.
      }
    }
    if (/(^|\/)\.vscode\/tasks\.json$/.test(e.nombre)) {
      const datos = await leerEntrada(b, e);
      if (datos && /["']?runOn["']?\s*:\s*["']folderOpen["']/.test(new TextDecoder().decode(datos))) {
        motivos.push({ codigo: 'instalaAlAbrir', detalle: `${e.nombre}: folderOpen` });
      }
    }
    // Un contenedor de desarrollo: `initializeCommand` corre en TU equipo, no
    // en el contenedor, al abrir la carpeta en el editor.
    if (/(^|\/)\.devcontainer(?:\/[^/]{1,100})?\/?devcontainer\.json$|(^|\/)\.devcontainer\.json$/.test(e.nombre)) {
      const datos = await leerEntrada(b, e);
      if (datos && /["']initializeCommand["']\s{0,5}:/.test(new TextDecoder().decode(datos))) {
        motivos.push({ codigo: 'instalaAlAbrir', detalle: `${e.nombre}: initializeCommand` });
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

  // Lo que ES cada archivo, se llame como se llame: un programa con nombre de
  // foto, un PDF con JavaScript, un documento con macros, otro comprimido. Se
  // lee el principio de cada uno —primero los que tienen nombre de inocentes
  // o no tienen extensión, que es donde se esconde algo— hasta el presupuesto,
  // que es de toda la revisión. El código ya se leyó arriba; `node_modules` y
  // los objetos de git, que son miles, no se olfatean.
  const sinMirar: string[] = [];
  const porOlfatear = entradas
    .filter(
      (e) =>
        !e.nombre.endsWith('/') &&
        !e.enlace &&
        !e.cifrada &&
        e.descomprimido > 0 &&
        !CODIGO_QUE_SE_MIRA.has(extension(e.nombre)) &&
        !/(^|\/)(?:node_modules|\.git)\//.test(e.nombre),
    )
    .sort((x, y) => prioridad(x.nombre) - prioridad(y.nombre));
  const anidados: Entrada[] = [];
  for (const e of porOlfatear) {
    if (presupuesto.olfateos <= 0) {
      // Sin presupuesto: lo que por el nombre es un comprimido se dice como no
      // revisado; lo demás, como siempre, por su nombre.
      if (CON_FORMA_DE_ZIP.has(extension(e.nombre)) || OPACOS.has(extension(e.nombre))) sinMirar.push(e.nombre);
      continue;
    }
    presupuesto.olfateos--;
    const cabeza = await leerPrincipio(b, e, OLFATEO);
    if (!cabeza) continue;
    const ext = extension(e.nombre);
    const que = queEs(cabeza);
    if ((que === 'programa' && !esBiblioteca(e.nombre)) || que === 'acceso') {
      if (!lanzables.includes(e.nombre)) lanzables.push(e.nombre);
      if (INOCENTES.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
    } else if (que === 'pdf' || que === 'ole' || que === 'rtf') {
      const datos = presupuesto.bytes > 0 ? await leerPrincipio(b, e, Math.min(LIMITE_LECTURA, presupuesto.bytes)) : null;
      if (!datos) continue;
      presupuesto.bytes -= datos.length;
      if (que === 'pdf') {
        const hay = await marcasDePdf(datos, presupuesto);
        if (hay.length) motivos.push({ codigo: 'pdfActivo', detalle: `${base(e.nombre)}: ${hay.join(', ')}` });
      } else if (que === 'ole') {
        revisarOle(datos, motivos);
      } else {
        revisarRtf(datos, motivos);
      }
    } else if (que === 'guion') {
      if (INOCENTES.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
    } else if (que === 'zip') {
      if (INOCENTES.has(ext) && !ZIP_POR_DENTRO.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
      anidados.push(e);
    } else if (OPACO_POR_CONTENIDO[que] || (que === 'otro' && OPACOS.has(ext))) {
      sinMirar.push(e.nombre);
    }
  }
  if (lanzables.length) motivos.push({ codigo: 'comprimidoConProgramas', detalle: resumen(lanzables) });
  if (imagenes.length) motivos.push({ codigo: 'imagenDeDisco', detalle: resumen(imagenes) });

  // Los comprimidos de dentro, hasta tres niveles y veinte en toda la
  // revisión: con eso se mira lo normal sin que un archivo hecho a propósito
  // deje colgada la revisión. Uno guardado sin comprimir se lee a pedazos; uno
  // comprimido se descomprime si no pasa de 8 MB. Lo que se queda SIN MIRAR se
  // dice: no revisado no es lo mismo que limpio. Con su propio código y no
  // como un RAR (`comprimidoOpaco`), porque el de fuera sí se revisó.
  for (const e of anidados) {
    let revisado = false;
    if (nivel + 1 < NIVELES && presupuesto.anidados > 0) {
      const directo = await lectorDeEntrada(b, e);
      if (directo) {
        presupuesto.anidados--;
        revisado = true;
        await revisar(e.nombre, await directo.leer(0, Math.min(directo.size, OLFATEO)), '', motivos, nivel + 1, presupuesto, {
          lector: directo,
          muestra: new Uint8Array(0),
        });
      } else if (e.descomprimido <= LIMITE_ANIDADO && presupuesto.bytes > 0) {
        const datos = await leerEntrada(b, e, Math.min(LIMITE_ANIDADO, presupuesto.bytes));
        if (datos) {
          presupuesto.anidados--;
          presupuesto.bytes -= datos.length;
          revisado = true;
          await revisar(e.nombre, datos, '', motivos, nivel + 1, presupuesto);
        }
      }
    }
    if (!revisado) sinMirar.push(e.nombre);
  }
  if (sinMirar.length) motivos.push({ codigo: 'comprimidoAnidado', detalle: resumen(sinMirar) });
}

/**
 * Código que no se abre con un doble clic: lo carga otro programa (Java,
 * Python, Node). En un proyecto es lo normal y no se avisa al olfatear; un
 * `.dll` sí, que está en `LANZABLES`.
 */
const BIBLIOTECAS = new Set(['class', 'so', 'dylib', 'node', 'pyd', 'o', 'a', 'lib', 'obj', 'ko', 'wasm', 'dex', 'odex', 'oat']);
const esBiblioteca = (nombre: string) => BIBLIOTECAS.has(extension(nombre)) || /\.so(?:\.\d{1,6}){1,4}$/.test(nombre);

/** El orden en que se olfatean las entradas: primero las que pueden esconder algo. */
function prioridad(nombre: string): number {
  const ext = extension(nombre);
  if (!ext || INOCENTES.has(ext) || CON_FORMA_DE_ZIP.has(ext) || OPACOS.has(ext)) return 0;
  return 1;
}

/** Composer (PHP) corre estos scripts al instalar o actualizar. */
const SCRIPTS_DE_COMPOSER = ['pre-install-cmd', 'post-install-cmd', 'pre-update-cmd', 'post-update-cmd', 'post-autoload-dump', 'post-root-package-install', 'post-create-project-cmd'];

/** Los tipos de relación de Office que cargan algo al abrir el documento, si apuntan fuera. */
const RELACIONES_QUE_CARGAN = /\/(?:attachedTemplate|oleObject|frame|subDocument|externalLinkPath)$/;
/** Destinos que salen del equipo, o protocolos que lanzan programas (`ms-msdt:` fue «Follina»). */
const DESTINO_REMOTO = /^\s{0,10}(?:https?:|\\\\|\/\/|file:\/\/(?![a-zA-Z]:)[^/]|file:\/{4}|webdav)/i;
const PROTOCOLO_QUE_LANZA = /^\s{0,10}(?:mhtml:|ms-[a-z-]{1,40}:|search-ms:|its:|mk:)/i;

/**
 * Lo que un documento de Office (docx, xlsx, pptx) puede hacer al abrirlo sin
 * macros: bajar una plantilla o un objeto de internet (así entran las macros
 * y los exploits en un .docx «limpio»), lanzar un protocolo del sistema,
 * campos DDE que ejecutan un programa, o un archivo metido dentro como objeto.
 */
async function revisarOffice(b: LectorDeBytes, entradas: Entrada[], motivos: MotivoDeRevision[], presupuesto: Presupuesto): Promise<void> {
  const hay = new Set<string>();
  let leidos = 0;
  for (const e of entradas) {
    if (leidos >= 100 || presupuesto.bytes <= 0) break;
    const n = e.nombre;
    const esRelaciones = /(^|\/)_rels\/[^/]{1,200}\.rels$/i.test(n);
    const esEnlaceExterno = /^xl\/externalLinks\/[^/]{1,200}\.xml$/i.test(n);
    const esObjeto = /(^|\/)embeddings\/[^/]{1,200}\.bin$/i.test(n);
    const esDocumento = /^word\/document\.xml$/i.test(n);
    if (!esRelaciones && !esEnlaceExterno && !esObjeto && !esDocumento) continue;
    leidos++;
    // Las relaciones ocupan poco: 256 KB bastan, y acotan lo que cuesta mirarlas.
    const datos = await leerPrincipio(b, e, Math.min(esRelaciones ? 256 * 1024 : LIMITE_LECTURA, presupuesto.bytes));
    if (!datos) continue;
    presupuesto.bytes -= datos.length;
    const texto = latin1(datos);
    if (esRelaciones) {
      for (const m of texto.matchAll(/<Relationship\b[^>]{0,1000}>/g)) {
        const atributo = (a: string) => new RegExp(`\\b${a}\\s{0,3}=\\s{0,3}["']([^"']{0,2000})["']`).exec(m[0])?.[1] ?? '';
        const tipo = atributo('Type');
        const destino = atributo('Target');
        const externo = /^External$/i.test(atributo('TargetMode'));
        // Un hipervínculo solo se abre si se pulsa: esos no cuentan.
        if (/\/hyperlink$/.test(tipo)) continue;
        if (PROTOCOLO_QUE_LANZA.test(destino)) hay.add(destino.trim().split(':')[0]! + ':');
        else if (externo && RELACIONES_QUE_CARGAN.test(tipo) && DESTINO_REMOTO.test(destino)) hay.add(tipo.split('/').pop()!);
      }
    } else if (esEnlaceExterno) {
      if (/<ddeLink\b/.test(texto)) hay.add('DDE');
      if (/<oleLink\b/.test(texto)) hay.add('oleLink');
    } else if (esObjeto) {
      for (const o of objetosEnOle(texto)) hay.add(o);
    } else if (/\bDDEAUTO\b/.test(texto) || /<w:instrText\b[^>]{0,200}>\s{0,20}DDE\s/.test(texto) || /\bw:instr="\s{0,20}DDE(?:AUTO)?\s/.test(texto)) {
      hay.add('DDE');
    }
  }
  if (hay.size) motivos.push({ codigo: 'documentoConObjetos', detalle: [...hay].slice(0, 4).join(', ') });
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
 * de sus abreviaturas (PowerShell las acepta todas), y un bloque de 40 letras,
 * que ya es una orden de quince. Solo si
 * el archivo nombra PowerShell: `sed -e 's/…/…/'` también es «-e» y un tramo
 * de letras y barras.
 */
const NOMBRA_POWERSHELL = /\b(?:powershell|pwsh)\b/i;
const POWERSHELL_CODIFICADO = /-e[a-z]{0,14}\s{1,10}["']?[A-Za-z0-9+/]{40}/i;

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
