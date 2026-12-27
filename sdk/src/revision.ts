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
 * ganchos de git, con las órdenes que obedece un asistente de IA (`.mcp.json`,
 * `.claude/settings.json`), o con código que se esconde, que no se ve o que roba
 * (`codigo.ts`, que también lee los scripts y las páginas que llegan sueltos).
 *
 * Y lo que se cuela por otros caminos: imágenes de disco (ISO, VHD, DMG), que
 * al abrirse se montan como una unidad que nadie revisa; documentos que bajan
 * una plantilla o un objeto de internet al abrirlos, o que llevan un archivo
 * dentro (Office y RTF); y comprimidos que escriben fuera de su carpeta al
 * descomprimirlos (`../`, rutas absolutas, enlaces). Dentro de un ZIP, un tar o
 * un tar.gz se mira lo que ES cada archivo, no solo cómo se llama —un programa
 * con nombre de foto, un PDF con JavaScript, un documento con macros, un modelo
 * de IA que ejecuta código al cargarlo—, y se abren los comprimidos de dentro
 * hasta tres niveles. Un ZIP armado para enseñar una cosa a quien lo revisa y
 * otra a quien lo abre —varios pegados, dos nombres para el mismo archivo, un ZIP
 * detrás de una foto— también se dice.
 *
 * LO QUE NO ES. No es un antivirus: no conoce firmas de malware —eso lo hace
 * el del servidor, sobre lo que no va cifrado— y no puede saber si un programa
 * es bueno o malo. Dice «sospechoso», nunca «seguro». Un agente que programa
 * entrega scripts a propósito: por eso esto avisa y pide confirmar, no bloquea.
 *
 * Funciona igual en el navegador, en la app y en Node: solo usa
 * `DecompressionStream`, que tienen los tres.
 */

import { direccionEscondida, leerCodigo, ordenesParaIA } from './codigo.js';
import {
  inflar,
  inicioDeDatos,
  lectorDe,
  lectorDeEntrada,
  leerDirectorio,
  leerEntrada,
  leerPrincipio,
  leerRar,
  leerTar,
  type Entrada,
  type LectorDeBytes,
} from './comprimidos.js';
import { esPickle, loQueLlama } from './pickle.js';
import { comandosPropios, esDeInstrucciones, esDisparador, loQueDispara, ordenesEn } from './proyecto.js';

export { pareceOfuscado } from './codigo.js';
export type { LectorDeBytes } from './comprimidos.js';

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
  /** Código que quien lo lee no ve: detrás de cientos de espacios, o en caracteres sin dibujo. */
  | 'codigoInvisible'
  /** Código que busca claves de wallets o contraseñas, manda tu entorno, cambia lo que copias… (`loQueRoba`). */
  | 'codigoDanino'
  /** Texto escondido, o instrucciones para el asistente de IA de quien abra la carpeta, que le mandan hacer algo a escondidas. */
  | 'ordenesParaIA'
  /** Una página que al abrirla suelta un archivo, manda tu contraseña a otro sitio o te hace pegar una orden. */
  | 'paginaTrampa'
  /** Un modelo o unos datos de Python (pickle): cargarlos ejecuta el código que lleven. */
  | 'cargaCodigo'
  | 'comprimidoConProgramas'
  | 'comprimidoCerrado'
  | 'comprimidoOpaco'
  /** Comprimidos dentro de un ZIP que la revisión no abrió: RAR, 7z, un cuarto nivel, pasados veinte o demasiado grandes. */
  | 'comprimidoAnidado'
  | 'comprimidoBomba'
  /** Al descomprimirlo escribiría fuera de su carpeta: `../`, una ruta absoluta o un enlace que sale. */
  | 'comprimidoConRutas'
  /** Armado para que quien lo revisa y quien lo abre vean cosas distintas: varios ZIP pegados, dos nombres para lo mismo, un ZIP detrás de una foto. */
  | 'comprimidoTrucado'
  /** Tanto código que no se leyó entero. */
  | 'revisionParcial'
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
  /**
   * Si alguno de los motivos es de los que un trabajo honrado casi nunca tiene
   * (`GRAVES`): código que roba, órdenes a escondidas para una IA, una página
   * trampa… O si van juntos dos que por separado son corrientes
   * (`ARRANCA_ESCONDIDO`). Sigue sin ser una prueba, pero se enseña con otra cara.
   */
  grave: boolean;
  /** Los graves, primero. */
  motivos: MotivoDeRevision[];
}

/** Lo que hacen los ataques y casi nunca un trabajo honrado. */
const GRAVES = new Set<CodigoDeRevision>(['malwareConocido', 'codigoDanino', 'codigoInvisible', 'ordenesParaIA', 'paginaTrampa', 'comprimidoTrucado']);
/**
 * Algo que arranca solo y, en el mismo proyecto, código que no se deja leer: así
 * vienen las pruebas técnicas falsas y los paquetes infectados. De un proyecto
 * honrado sale lo uno o lo otro.
 */
const ARRANCA_ESCONDIDO: CodigoDeRevision[] = ['instalaAlAbrir', 'codigoOfuscado'];

// ---------------------------------------------------------------------------
// Las listas
// ---------------------------------------------------------------------------

/** Programas e instaladores: abrirlos es ejecutarlos. */
const PROGRAMAS = new Set([
  'exe', 'msi', 'msix', 'msixbundle', 'msp', 'appx', 'appxbundle', 'com', 'scr', 'pif', 'cpl', 'dll', 'ocx', 'sys',
  'so', 'dylib', 'app', 'pkg', 'deb', 'rpm', 'apk', 'aab', 'xapk', 'ipa', 'appimage', 'run', 'jar', 'class',
  'gadget', 'xll', 'wll', 'diagcab', 'vsix', 'xbap', 'application', 'apks', 'apkm', 'mpkg', 'snap', 'flatpak',
  'ppkg', 'mst', 'msu', 'saver', 'a3x', 'mcpb', 'dxt',
]);
/** Imágenes de disco: con un doble clic se montan como una unidad, y lo de dentro no pasa por ninguna revisión. */
const IMAGENES = new Set(['iso', 'img', 'vhd', 'vhdx', 'dmg', 'udf']);
/** Scripts: el sistema los ejecuta con un doble clic o con un intérprete a mano. */
const SCRIPTS = new Set([
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'psc1', 'vbs', 'vbe', 'js', 'jse', 'mjs', 'cjs', 'wsf', 'wsh', 'ws', 'wsc',
  'sct', 'hta', 'chm', 'msc', 'sh', 'bash', 'zsh', 'fish', 'command', 'py', 'pyw', 'pyc', 'pyz', 'rb', 'pl', 'php',
  'lua', 'applescript', 'scpt', 'scptd', 'ahk', 'au3', 'vb', 'terminal', 'workflow',
]);
/** Dentro de un ZIP, lo que se lanza con un doble clic en Windows, macOS o Linux. Un .js o un .py en un proyecto es normal; esto no. */
const LANZABLES = new Set([
  'exe', 'msi', 'msix', 'msp', 'appx', 'scr', 'com', 'pif', 'cpl', 'dll', 'ocx', 'lnk', 'bat', 'cmd', 'ps1', 'psm1',
  'psc1', 'vbs', 'vbe', 'jse', 'wsf', 'wsc', 'sct', 'hta', 'chm', 'msc', 'jar', 'apk', 'app', 'pkg', 'deb', 'rpm',
  'run', 'command', 'appimage', 'reg', 'scf', 'url', 'inf', 'desktop', 'gadget', 'xll', 'diagcab', 'vsix',
  'appref-ms', 'appinstaller', 'rdp', 'iqy', 'slk', 'jnlp', 'website', 'library-ms', 'settingcontent-ms',
  'search-ms', 'searchconnector-ms', 'wll', 'application', 'apks', 'apkm', 'mpkg', 'snap', 'flatpak', 'ppkg', 'mst',
  'msu', 'saver', 'scpt', 'scptd', 'ahk', 'au3', 'a3x', 'terminal', 'webloc', 'fileloc', 'inetloc', 'mobileconfig',
  'theme', 'themepack', 'deskthemepack', 'wsb', 'mcpb', 'dxt', 'shortcut',
]);
/** Documentos con macros. Los de Access son un programa entero: arrancan solos al abrirlos. */
const MACROS = new Set([
  'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'xla', 'pptm', 'potm', 'ppsm', 'ppam', 'ppa', 'sldm', 'mdb', 'mde', 'accdb',
  'accde', 'accdr', 'ade', 'adp',
]);
const PAGINAS = new Set(['html', 'htm', 'xhtml', 'xht', 'shtml', 'mht', 'mhtml', 'svg', 'svgz']);
const ACCESOS = new Set([
  'lnk', 'url', 'reg', 'inf', 'scf', 'desktop', 'library-ms', 'settingcontent-ms', 'search-ms', 'searchconnector-ms',
  'appref-ms', 'appinstaller', 'website', 'rdp', 'iqy', 'slk', 'jnlp', 'crx', 'xpi', 'webloc', 'fileloc', 'inetloc',
  'mobileconfig', 'theme', 'themepack', 'deskthemepack', 'wsb', 'shortcut',
]);
/** Comprimidos que esta revisión no sabe abrir (de un RAR, solo los nombres): dentro de otro, se dicen como no revisados. */
const OPACOS = new Set([
  'rar', '7z', 'bz2', 'tbz', 'tbz2', 'xz', 'txz', 'zst', 'lz', 'lzma', 'cab', 'arj', 'lzh',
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
 * El código que se lee para ver si esconde algo, no se ve o roba (`codigo.ts`):
 * dentro de un ZIP, estas extensiones; suelto, además cualquier script o página.
 */
const CODIGO_QUE_SE_MIRA = new Set([
  'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx', 'vue', 'svelte', 'astro', 'py', 'pyw', 'ipynb', 'sh', 'bash',
  'zsh', 'command', 'ps1', 'psm1', 'php', 'phtml', 'rb', 'pl', 'lua', 'bat', 'cmd', 'vbs', 'vbe', 'jse', 'wsf', 'hta',
  'applescript', 'ahk', 'au3', 'go', 'rs', 'java', 'kt', 'cs', 'c', 'cpp', 'swift', 'html', 'htm', 'xhtml', 'svg',
]);
/** Los documentos que también lee un asistente de IA: solo se miran las órdenes escondidas. */
const TEXTOS = new Set(['md', 'mdx', 'mdc', 'txt', 'rst']);
/** Formatos que nunca son texto: si por dentro son código, alguien lo ha guardado ahí para que no se mire. */
const NUNCA_TEXTO = new Set([
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'icns', 'heic',
  'mp3', 'mp4', 'm4a', 'mov', 'wav', 'ogg', 'webm', 'pdf', 'docx', 'xlsx', 'pptx',
]);
/** Modelos y datos de Python que se cargan con `pickle`: cargarlos es seguir lo que digan. */
const MODELOS = new Set(['pkl', 'pickle', 'joblib', 'pt', 'pth', 'ckpt', 'dill', 'mar']);
/** Lo que se lee de un código, suelto o dentro de un comprimido. */
const LIMITE_CODIGO = 5 * 1024 * 1024;

/**
 * Caracteres que dan la vuelta al texto o se ven vacíos: esconden la extensión
 * real («fac\u202efdp.exe» se lee «facexe.pdf»). Y una fila de espacios, que la
 * empuja fuera de la vista: «foto.jpg            .exe».
 */
// eslint-disable-next-line no-control-regex -- son justo los que hay que ver
const ENGANOSOS = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\u200b\u2800\u3164\u0000-\u001f]|[ \u00a0\u2000-\u200a\u3000]{6}/;

const LIMITE_LECTURA = 1024 * 1024; // lo que se descomprime de una entrada para mirarla
const LIMITE_BOMBA = 2 * 1024 * 1024 * 1024; // 2 GiB declarados al descomprimir

/**
 * Lo que se gasta en mirar los archivos de dentro de un ZIP, para TODA la
 * revisión (también los ZIP de dentro): un archivo hecho a propósito con miles
 * de entradas o de comprimidos anidados no puede dejarla colgada.
 */
interface Presupuesto {
  /** Entradas de las que aún se puede leer el principio para ver qué son. */
  olfateos: number;
  /** Archivos de código que aún se pueden leer, y sus bytes. */
  codigos: number;
  bytesDeCodigo: number;
  /** Archivos de configuración que aún se pueden leer (`proyecto.ts`), y documentos. */
  disparadores: number;
  textos: number;
  /** Comprimidos de dentro que aún se pueden abrir. */
  anidados: number;
  /** Bytes que aún se pueden descomprimir para mirarlos (PDF, documentos, ZIP de dentro). */
  bytes: number;
}
const presupuestoNuevo = (): Presupuesto => ({
  olfateos: 600,
  codigos: 2000,
  bytesDeCodigo: 24 * 1024 * 1024,
  disparadores: 300,
  textos: 100,
  anidados: 20,
  bytes: 96 * 1024 * 1024,
});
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
  // Lo grave, delante: es lo que hay que leer antes de decidir.
  const van = ARRANCA_ESCONDIDO.every((c) => unicos.some((m) => m.codigo === c));
  const pesa = (m: MotivoDeRevision) => GRAVES.has(m.codigo) || (van && ARRANCA_ESCONDIDO.includes(m.codigo));
  const graves = unicos.filter(pesa);
  return {
    veredicto: unicos.length ? 'sospechoso' : 'limpio',
    grave: graves.length > 0,
    motivos: [...graves, ...unicos.filter((m) => !pesa(m))],
  };
}

/** Si un motivo, él solo, es de los que casi nunca tiene un trabajo honrado: la pantalla lo pinta de otra manera. */
export function esGrave(codigo: CodigoDeRevision): boolean {
  return GRAVES.has(codigo);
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
  const lector = grande?.lector ?? lectorDe(bytes);
  if (nivel > 0) return abrir(contenido, nombre, lector, motivos, nivel, presupuesto);

  if (ENGANOSOS.test(nombre)) motivos.push({ codigo: 'nombreEnganoso' });

  // Lo que dice el contenido, se llame como se llame.
  if (contenido === 'programa') motivos.push({ codigo: 'programa' });
  if (contenido === 'acceso') motivos.push({ codigo: 'accesoDirecto' });
  if (contenido === 'imagen') motivos.push({ codigo: 'imagenDeDisco', detalle: tipoDeImagen(bytes, final) });
  const esCodigoEscondido = contenido === 'otro' && NUNCA_TEXTO.has(ext) && pareceTextoDeCodigo(bytes);
  if (((contenido === 'programa' || contenido === 'script' || contenido === 'imagen' || contenido === 'guion') && INOCENTES.has(ext)) || esCodigoEscondido) {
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
  // que hace o si roba, que es lo que distingue un script de trabajo de uno
  // hecho para atacar. Solo si por dentro es texto: un `.js` que es un ZIP ya
  // se ha dicho arriba.
  const esCodigo = esPagina || SCRIPTS.has(ext) || CODIGO_QUE_SE_MIRA.has(ext) || contenido === 'script' || esCodigoEscondido;
  const suelto = base(nombre);
  if (contenido === 'otro' || contenido === 'script' || contenido === 'pagina') {
    if (esCodigo) mirarCodigo(suelto, aTexto(bytes.subarray(0, LIMITE_CODIGO)), esPagina, motivos, new Map());
    else mirarTexto(suelto, ext, bytes, motivos);
    // Un archivo de configuración suelto («pega esto en tu proyecto»).
    if (esDisparador(suelto)) {
      const texto = aTexto(bytes.subarray(0, LIMITE_CODIGO));
      const que = loQueDispara(suelto, texto);
      for (const detalle of que) motivos.push({ codigo: 'instalaAlAbrir', detalle });
      if (que.length && !esCodigo) mirarCodigo(suelto, ordenesEn(suelto, texto), false, motivos, new Map());
    }
  }
  if (contenido === 'ole') revisarOle(grande?.muestra ?? bytes, motivos, nombre);
  if (contenido === 'rtf') revisarRtf(grande?.muestra ?? bytes, motivos);
  if (contenido === 'onenote') revisarOneNote(grande?.muestra ?? bytes, motivos);
  if (contenido === 'pickle' || (contenido === 'otro' && MODELOS.has(ext))) revisarPickle(suelto, bytes, motivos);

  if (COMPRIMIDOS.has(contenido)) return abrir(contenido, nombre, lector, motivos, nivel, presupuesto);
  if (contenido === 'otro' && ['tar', 'tgz', 'gz'].includes(ext)) {
    // Un tar de los antiguos, sin marca: se intenta. Si no, no se sabe qué es.
    const entradas = ext === 'tar' ? await leerTar(lector) : null;
    if (entradas) await revisarEntradas(lector, entradas, motivos, nivel, presupuesto);
    else motivos.push({ codigo: 'comprimidoOpaco', detalle: ext === 'tgz' ? 'tar.gz' : ext === 'gz' ? 'gzip' : 'tar' });
    return;
  }
  // Un ZIP pegado detrás de otra cosa: quien lo mira ve una foto o un PDF; quien
  // sabe lo que hay lo abre como un ZIP. Un programa sí lo lleva a veces (un
  // instalador que se descomprime solo), y ese ya sale como programa.
  if (contenido !== 'programa' && contenido !== 'script' && (NUNCA_TEXTO.has(ext) || contenido === 'pdf' || contenido === 'pagina' || INOCENTES.has(ext))) {
    const detras = await leerDirectorio(lector);
    if (detras?.entradas.length && (detras.alFinal || contenido === 'otro')) {
      motivos.push({ codigo: 'comprimidoTrucado', detalle: `${(ext || contenido).toUpperCase()} + ZIP` });
      await revisarEntradas(lector, detras.entradas, motivos, nivel, presupuesto);
    }
  }
}

/** Lo que se sabe abrir, del todo o al menos por su lista de nombres. */
const COMPRIMIDOS = new Set<Contenido>(['zip', 'gzip', 'tar', 'rar', '7z', 'cab', 'xz', 'bz2', 'zstd']);

/** Lo más que se descomprime de un `.gz` o un `.tar.gz` para mirarlo. */
const LIMITE_GZIP = 64 * 1024 * 1024;

/**
 * Abre un comprimido y revisa lo que lleva. El que no se sabe abrir se dice
 * (`comprimidoOpaco`): no revisado no es lo mismo que limpio.
 */
async function abrir(contenido: Contenido, nombre: string, lector: LectorDeBytes, motivos: MotivoDeRevision[], nivel: number, presupuesto: Presupuesto): Promise<void> {
  if (contenido === 'zip') return revisarZip(nombre, lector, motivos, nivel, presupuesto);
  if (contenido === 'tar') {
    const entradas = await leerTar(lector);
    if (entradas) await revisarEntradas(lector, entradas, motivos, nivel, presupuesto);
    else motivos.push({ codigo: 'ilegible' });
    return;
  }
  if (contenido === 'gzip') return revisarGzip(nombre, lector, motivos, nivel, presupuesto);
  if (contenido === 'rar') {
    const r = await leerRar(lector);
    if (r?.cerrado || r?.entradas.some((e) => e.cifrada)) motivos.push({ codigo: 'comprimidoCerrado' });
    if (r?.escondidos.length) {
      motivos.push({ codigo: 'comprimidoTrucado', detalle: 'NTFS' }, { codigo: 'comprimidoConRutas', detalle: resumen(r.escondidos.map((x) => x.replace(/\\/g, '/'))) });
    }
    if (r?.entradas.length) await revisarEntradas(lector, r.entradas, motivos, nivel, presupuesto);
    // Los guardados sin comprimir sí se han leído: solo es opaco si queda algo.
    if (r?.entradas.length && r.entradas.every((e) => e.metodo === 0 && !e.cifrada)) return;
  }
  // De los de dentro ya lo dice el de fuera, con su nombre (`comprimidoAnidado`).
  if (nivel === 0) motivos.push({ codigo: 'comprimidoOpaco', detalle: OPACO_POR_CONTENIDO[contenido] ?? contenido });
}

/** Un `.gz`: si dentro hay un tar, sus archivos; si no, el único que lleva. */
async function revisarGzip(nombre: string, lector: LectorDeBytes, motivos: MotivoDeRevision[], nivel: number, presupuesto: Presupuesto): Promise<void> {
  // El tamaño de lo que lleva dentro va al final, en cuatro bytes. Puede mentir: solo sirve para avisar.
  const cola = await lector.leer(lector.size - 4, lector.size);
  const declarado = cola.length === 4 ? new DataView(cola.buffer, cola.byteOffset, 4).getUint32(0, true) : 0;
  const r = await inflar(lector, 'gzip', Math.min(LIMITE_GZIP, presupuesto.bytes));
  if (!r) {
    motivos.push({ codigo: 'ilegible' });
    return;
  }
  presupuesto.bytes -= r.bytes.length;
  const grande = Math.max(declarado, r.bytes.length);
  if (grande > 50 * 1024 * 1024 && grande > lector.size * 100) motivos.push({ codigo: 'comprimidoBomba', detalle: tamano(grande) });
  const dentro = lectorDe(r.bytes);
  const interior = base(nombre).replace(/\.t?gz$/i, '') || 'gzip';
  const entradas = (await leerTar(dentro)) ?? [
    { nombre: interior, metodo: 0, cifrada: false, comprimido: r.bytes.length, descomprimido: r.bytes.length, desplazamiento: 0, directa: true, enlace: false },
  ];
  await revisarEntradas(dentro, entradas, motivos, nivel, presupuesto);
  // Cortado en el límite, o con algo pegado detrás: hay una parte que no se ha visto.
  if (!r.completo) motivos.push({ codigo: 'revisionParcial', detalle: base(nombre) });
}

/** Los comprimidos que se reconocen por dentro pero no se abren, con el nombre que se enseña. */
const OPACO_POR_CONTENIDO: Partial<Record<Contenido, string>> = {
  rar: 'RAR',
  '7z': '7z',
  cab: 'CAB',
  xz: 'xz',
  bz2: 'bzip2',
  zstd: 'zstd',
};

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

/** La última extensión, en minúsculas y sin espacios: la que decide el sistema. */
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
  | 'onenote'
  | 'pickle'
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
  if (empieza(0xe4, 0x52, 0x5c, 0x7b, 0x8c, 0xd8, 0xa7, 0x4d)) return 'onenote';
  if (esPickle(b)) return 'pickle';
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

/**
 * Los nombres de un PDF se pueden escribir con «#xx» («/J#61vaScript»): se
 * deshacen antes de buscar. Un paréntesis escrito así es parte de un nombre, no
 * abre ningún texto: se cambia por otra letra.
 */
const sinAlmohadillas = (texto: string) =>
  texto.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)).replace(/[()<>\\\r\n]/, '_'));

/**
 * Si lo que hay en `i` va dentro de un texto entre paréntesis: el enlace
 * `(https://…/Web/JavaScript/…)` de un informe no ejecuta nada. Un paréntesis
 * puesto a propósito en un comentario necesita un salto de línea para acabarlo,
 * y uno en medio de unos datos, un «<<» para volver a empezar: con cualquiera
 * de los dos ya no cuenta como texto.
 */
function dentroDeUnTexto(t: string, i: number): boolean {
  const antes = t.slice(Math.max(0, i - 1000), i);
  const abre = antes.lastIndexOf('(');
  return abre >= 0 && /^(?:[^()\\\r\n<>]|\\[^\r\n])*$/.test(antes.slice(abre + 1));
}

/**
 * `/JS` son tres letras, y en los datos de una foto salen por azar: en un PDF
 * de diez megas, casi una vez de cada dos. Solo es la orden si detrás va su
 * valor (un texto o una referencia) y delante se abrió un diccionario.
 */
const esLaOrden = (t: string, i: number) =>
  /^\/JS\s{0,9}(?:\(|<|\/|%|\d{1,9}\s{1,9}\d{1,5}\s{1,9}R)/.test(t.slice(i, i + 40)) && t.slice(Math.max(0, i - 400), i).includes('<<');

/** Lo que un PDF hace al abrirlo, en un trozo de su texto. */
function marcasEnTexto(texto: string, hay: Set<string>): void {
  const t = sinAlmohadillas(texto);
  let enTextos = 0;
  for (const m of t.matchAll(/\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|GoToE)(?![A-Za-z0-9])/g)) {
    if (m[1] === 'JS' && !esLaOrden(t, m.index)) continue;
    const que = m[1] === 'JS' ? 'JavaScript' : m[1]!;
    // Doscientos enlaces así ya no son un informe.
    if (!hay.has(que) && (enTextos++ > 200 || !dentroDeUnTexto(t, m.index))) hay.add(que);
  }
  // Abre una página nada más abrirse el PDF, sin pulsar nada.
  if (/\/OpenAction\s{0,20}<<[^>]{0,300}\/URI(?![A-Za-z0-9])/.test(t)) hay.add('OpenAction → URI');
  // Un archivo de otro equipo de la red (`\\\\servidor`): Windows le manda la contraseña cifrada al pedirlo.
  if (/\/F\s{0,5}\(\\{2,8}[A-Za-z0-9]/.test(t)) hay.add('UNC');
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
  const texto = aTexto(bytes.subarray(0, LIMITE_CODIGO));
  if (/<script\b|\son[a-z]+\s*=|javascript:|<iframe\b|<object\b|<embed\b|http-equiv\s*=\s*["']?refresh/i.test(texto)) {
    motivos.push({ codigo: 'paginaConCodigo' });
  }
}

/**
 * Bytes a texto, también si está en UTF-16: PowerShell, los scripts de Windows
 * y los navegadores lo leen igual, y quien buscara en él letra a letra no
 * encontraría nada.
 */
function aTexto(b: Uint8Array): string {
  let tabla = 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) tabla = 'utf-16le';
  else if (b[0] === 0xfe && b[1] === 0xff) tabla = 'utf-16be';
  else if (b.length >= 40) {
    // Sin marca: las letras corrientes dejan un cero en cada par.
    let pares = 0;
    let impares = 0;
    for (let i = 0; i < 40; i += 2) {
      if (b[i] === 0) pares++;
      if (b[i + 1] === 0) impares++;
    }
    if (impares >= 16 && pares <= 2) tabla = 'utf-16le';
    else if (pares >= 16 && impares <= 2) tabla = 'utf-16be';
  }
  try {
    return new TextDecoder(tabla).decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}

/** Si el principio de un archivo es texto con pinta de código. Un puntero de git-lfs o un aviso en texto no lo son. */
function pareceTextoDeCodigo(b: Uint8Array): boolean {
  const n = Math.min(b.length, 2048);
  if (n < 20) return false;
  let raros = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i]!;
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) raros++;
  }
  if (raros > 2) return false;
  const texto = new TextDecoder().decode(b.subarray(0, n));
  return /\b(?:require|function|import|const|var|let|eval|exec|spawn|process|subprocess|powershell|curl|bash)\b/.test(texto) && /[;(){}]/.test(texto);
}

// ---------------------------------------------------------------------------
// Código, textos y datos que se cargan
// ---------------------------------------------------------------------------

/** Cuántas veces se ha dicho ya cada cosa: con un archivo de ejemplo basta. */
type YaDicho = Map<CodigoDeRevision, number>;
/** De lo que roba se enseñan hasta tres archivos: es lo que más ayuda a ver de qué va. */
const VECES: Partial<Record<CodigoDeRevision, number>> = { codigoDanino: 3, instalaAlAbrir: 6 };

function decir(codigo: CodigoDeRevision, detalle: string, motivos: MotivoDeRevision[], dicho: YaDicho): void {
  const n = dicho.get(codigo) ?? 0;
  if (n >= (VECES[codigo] ?? 1)) return;
  dicho.set(codigo, n + 1);
  motivos.push({ codigo, detalle });
}

/**
 * Lee un código y apunta lo que ve. `deOtro` es para lo que viene de fuera del
 * proyecto (`node_modules`): ahí hay código minificado de todo tipo y solo
 * cuenta que robe.
 */
function mirarCodigo(ruta: string, codigo: string, esPagina: boolean, motivos: MotivoDeRevision[], dicho: YaDicho, deOtro = false): void {
  const falta = (c: CodigoDeRevision) => (dicho.get(c) ?? 0) < (VECES[c] ?? 1);
  const texto = extension(ruta) === 'ipynb' ? codigoDeCuaderno(codigo) : codigo;
  const visto = leerCodigo(texto, [
    ...(falta('codigoDanino') ? (['roba'] as const) : []),
    ...(!deOtro && falta('codigoInvisible') ? (['invisible'] as const) : []),
    ...(!deOtro && falta('codigoOfuscado') ? (['ofuscado'] as const) : []),
    ...(!deOtro && esPagina && falta('paginaTrampa') ? (['trampa'] as const) : []),
  ], EMPAQUETADO.test(conBarras(ruta)));
  if (visto.roba.length) decir('codigoDanino', `${ruta}: ${visto.roba.join(', ')}`, motivos, dicho);
  if (visto.invisible) decir('codigoInvisible', ruta, motivos, dicho);
  if (visto.trampa) decir('paginaTrampa', `${ruta}: ${visto.trampa}`, motivos, dicho);
  if (visto.ofuscado) decir('codigoOfuscado', ruta, motivos, dicho);
  else if (!deOtro && falta('codigoOfuscado')) {
    const escondida = direccionEscondida(texto);
    if (escondida) decir('codigoOfuscado', `${ruta}: ${escondida}`, motivos, dicho);
  }
}

/** Un cuaderno de Jupyter es un JSON con el código en trozos: se juntan los de las celdas. */
function codigoDeCuaderno(texto: string): string {
  try {
    const celdas = (JSON.parse(texto) as { cells?: { source?: unknown }[] }).cells ?? [];
    return celdas.map((c) => (Array.isArray(c.source) ? c.source.join('') : typeof c.source === 'string' ? c.source : '')).join('\n');
  } catch {
    return texto;
  }
}

/** Los ajustes de un proyecto, donde se guardan claves y direcciones. */
const DE_AJUSTES = /(^|\/)(?:\.env(?:\.[\w.-]{1,40})?|[^/]{0,60}\.env|\.?config(?:\.[\w-]{1,40})?\.(?:json|ya?ml|toml|ini))$/i;

/** Lo que se busca en un texto que no es código: órdenes para una IA, fórmulas que salen de la hoja, direcciones escondidas. */
function mirarTexto(ruta: string, ext: string, bytes: Uint8Array, motivos: MotivoDeRevision[], dicho: YaDicho = new Map()): void {
  const deInstrucciones = esDeInstrucciones(ruta);
  const esTabla = ext === 'csv' || ext === 'tsv';
  const deAjustes = DE_AJUSTES.test(ruta);
  if (!deInstrucciones && !TEXTOS.has(ext) && !esTabla && !deAjustes) return;
  const texto = aTexto(bytes.subarray(0, LIMITE_LECTURA));
  if ((deInstrucciones || TEXTOS.has(ext)) && ordenesParaIA(texto, deInstrucciones)) decir('ordenesParaIA', ruta, motivos, dicho);
  if (esTabla) {
    const formula = FORMULA_QUE_SALE.exec(texto);
    if (formula) decir('documentoConObjetos', formula[1] ? formula[1].toUpperCase() : 'DDE', motivos, dicho);
  }
  if (deAjustes) {
    const escondida = direccionEscondida(texto);
    if (escondida) decir('codigoOfuscado', `${ruta}: ${escondida}`, motivos, dicho);
  }
}

/**
 * Una celda de un CSV que al abrirlo en Excel lanza un programa
 * (`=cmd|'/C calc'!A0`) o manda la hoja a un servidor (`=WEBSERVICE("http…`).
 */
const FORMULA_QUE_SALE = /(?:^|[,;\t"])[ \t]{0,5}[=+@-][^,;\t\n|]{0,60}(?:\|[^\n!]{1,200}![A-Z$]{1,4}\d|\b(WEBSERVICE|IMPORTXML|IMPORTDATA|IMPORTHTML|IMPORTFEED|IMAGE)\s{0,3}\(\s{0,3}["']{1,2}https?:)/im;

/** Lo que haría un modelo de IA o unos datos de Python al cargarlos. */
function revisarPickle(ruta: string, bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const llama = loQueLlama(bytes);
  if (!llama) return;
  if (llama.peligrosas.length) motivos.push({ codigo: 'codigoDanino', detalle: `${ruta}: ${llama.peligrosas.slice(0, 3).join(', ')}` });
  else if (llama.otras.length) motivos.push({ codigo: 'cargaCodigo', detalle: `${ruta}: ${llama.otras.slice(0, 3).join(', ')}` });
}

// ---------------------------------------------------------------------------
// Documentos
// ---------------------------------------------------------------------------

const utf16 = (s: string) => Array.from(s).map((c) => `${c}\0`).join('');

/** El identificador de un instalador de Windows (.msi), que por dentro es como un .doc antiguo. */
const ES_INSTALADOR = '\x84\x10\x0c\0\0\0\0\0\xc0\0\0\0\0\0\0\x46';

/**
 * Un documento de Office antiguo (o un .msi): sus macros viven en flujos con
 * estos nombres, en UTF-16. `Ole10Native` es un archivo cualquiera metido
 * dentro (el «haz doble clic en el icono»), y `Equation Native` el editor de
 * ecuaciones antiguo, que es por donde entraron muchos exploits de Office. Uno
 * con contraseña (`EncryptedPackage`) no se puede mirar, y Excel abre solo,
 * sin preguntar, los que llevan una contraseña que él ya conoce.
 */
function revisarOle(bytes: Uint8Array, motivos: MotivoDeRevision[], nombre = ''): void {
  const texto = latin1(bytes);
  if (texto.includes(utf16('_VBA_PROJECT')) || texto.includes(utf16('Macros')) || texto.includes(utf16('VBA'))) {
    motivos.push({ codigo: 'macros' });
  }
  if (texto.includes(ES_INSTALADOR) && INOCENTES.has(extension(nombre))) {
    motivos.push({ codigo: 'programa' }, { codigo: 'disfrazado', detalle: `.${extension(nombre)}` });
  }
  if (texto.includes(utf16('EncryptedPackage'))) motivos.push({ codigo: 'comprimidoCerrado' });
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
  // La plantilla que se baja al abrirlo: `{\*\template http://…}`.
  if (/\\template\s{0,5}[^{}\\]{0,20}(?:https?:|\\\\\\\\)/i.test(texto)) hay.push('\\template');
  if (hay.length) motivos.push({ codigo: 'documentoConObjetos', detalle: hay.join(', ') });
}

/** Cómo empieza cada archivo metido en un cuaderno de OneNote: un identificador, su largo y los datos. */
const ADJUNTO_DE_ONENOTE = '\xe7\x16\xe3\xbd\x65\x26\x11\x45\xa4\xc4\x8d\x4d\x0b\x7a\x9e\xac';

/** Un cuaderno de OneNote con un archivo dentro que se ejecuta al pulsarlo. Las fotos también van así: esas no cuentan. */
function revisarOneNote(bytes: Uint8Array, motivos: MotivoDeRevision[]): void {
  const texto = latin1(bytes);
  for (let i = texto.indexOf(ADJUNTO_DE_ONENOTE), n = 0; i >= 0 && n < 200; i = texto.indexOf(ADJUNTO_DE_ONENOTE, i + 16), n++) {
    const datos = bytes.subarray(i + 36, i + 36 + OLFATEO);
    const que = queEs(datos);
    if (['programa', 'acceso', 'script', 'pagina', 'ole', 'zip'].includes(que) || pareceTextoDeCodigo(datos) || /^\s{0,20}@echo\b/i.test(latin1(datos.subarray(0, 60)))) {
      motivos.push({ codigo: 'documentoConObjetos', detalle: 'OneNote' });
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Lo de dentro de un comprimido
// ---------------------------------------------------------------------------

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
/** La ruta con barras normales: los ZIP hechos en Windows traen las suyas. */
const conBarras = (n: string) => n.replace(/\\/g, '/');
/**
 * Lo que un proyecto lleva dentro sin ser suyo: las dependencias, y el propio
 * Yarn, que va minificado y ocupa de 2 a 6 MB. Uno pequeño con su nombre no es
 * Yarn: ese se mira como el resto.
 */
const esDeOtro = (e: Entrada) => {
  const n = conBarras(e.nombre);
  return /(^|\/)node_modules\//.test(n) || (e.descomprimido > 1024 * 1024 && /(^|\/)\.yarn\/releases\/yarn-[\w.-]{1,60}\.[cm]?js$/.test(n));
};
/** Lo que guardan las pruebas de Jest y de Rust para comparar: texto, con la misma extensión que los programas de Ubuntu. */
const esDePruebas = (n: string) => /(^|\/)(?:__snapshots__|snapshots)\/[^/]{1,200}\.snap$/.test(n);

async function revisarZip(nombre: string, b: LectorDeBytes, motivos: MotivoDeRevision[], nivel: number, presupuesto: Presupuesto): Promise<void> {
  const directorio = await leerDirectorio(b);
  if (!directorio) {
    motivos.push({ codigo: 'ilegible' });
    return;
  }
  const { entradas, trucos } = directorio;
  const nombres = entradas.map((e) => e.nombre);
  const ext = extension(nombre);

  // Hecho para que cada programa vea una cosa: varios ZIP pegados, un archivo
  // repetido, o un nombre en la lista y otro en el propio archivo.
  for (const e of entradas.slice(0, 400)) {
    await inicioDeDatos(b, e);
    if (e.otroNombre !== undefined) {
      trucos.push(`${base(e.nombre)} ≠ ${base(e.otroNombre)}`);
      break;
    }
  }
  if (trucos.length) motivos.push({ codigo: 'comprimidoTrucado', detalle: trucos.slice(0, 2).join(', ').slice(0, 120) });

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
  if (nombres.includes('[Content_Types].xml') && ext !== 'zip' && !['nupkg', 'vsix'].includes(ext)) {
    await revisarOffice(b, entradas, motivos, presupuesto);
    return;
  }
  // Un modelo de Keras con una capa «Lambda»: es código de Python, y se ejecuta al cargarlo.
  if (ext === 'keras') {
    const indice = entradas.find((e) => e.nombre === 'config.json');
    const datos = indice ? await leerPrincipio(b, indice, LIMITE_CODIGO) : null;
    if (datos && /"class_name"\s{0,3}:\s{0,3}"Lambda"/.test(aTexto(datos))) motivos.push({ codigo: 'cargaCodigo', detalle: `${base(nombre)}: Lambda` });
  }

  await revisarEntradas(b, entradas, motivos, nivel, presupuesto);
  if (directorio.total > entradas.length) motivos.push({ codigo: 'revisionParcial', detalle: `+${directorio.total - entradas.length}` });
}

/** Lo que hay dentro de un comprimido, sea del formato que sea: rutas, programas, código, y los comprimidos de dentro. */
async function revisarEntradas(b: LectorDeBytes, entradas: Entrada[], motivos: MotivoDeRevision[], nivel: number, presupuesto: Presupuesto): Promise<void> {
  const nombres = entradas.map((e) => e.nombre);
  const dicho: YaDicho = new Map();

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
    const ruta = e.destino ?? new TextDecoder().decode((await leerEntrada(b, e, 4096)) ?? new Uint8Array(0));
    const suCarpeta = e.duro ? [] : e.nombre.split(/[/\\]/).slice(0, -1).filter((x) => x && x !== '.');
    if (ruta && saleDeLaCarpeta(ruta, suCarpeta)) enlaces.push(`${base(e.nombre)} → ${ruta.slice(0, 80)}`);
  }
  if (fuera.length || enlaces.length) {
    const detalle = [fuera.length ? resumen(fuera) : '', ...enlaces.slice(0, 2), enlaces.length > 2 ? `+${enlaces.length - 2}` : '']
      .filter(Boolean)
      .join(', ');
    motivos.push({ codigo: 'comprimidoConRutas', detalle });
  }

  const lanzables = nombres.filter((n) => (LANZABLES.has(extension(n)) || /\.app\/Contents\/MacOS\/[^/]+$/.test(n)) && !n.endsWith('/') && !esDePruebas(conBarras(n)));
  // Lo que es una imagen de disco por el nombre; las de por dentro se ven al olfatear.
  const imagenes = nombres.filter((n) => IMAGENES.has(extension(n)) && !n.endsWith('/'));
  if (nombres.some((n) => MACROS.has(extension(n)))) motivos.push({ codigo: 'macros' });

  // El patrón de las pruebas técnicas falsas: lo que el proyecto ejecuta solo
  // (`proyecto.ts`), los archivos de más arriba primero.
  const archivos = entradas.filter((e) => !e.nombre.endsWith('/') && !e.enlace);
  const ganchos = nombres.filter((n) => /(^|\/)\.git\/hooks\/[^/]+$/.test(n) && !n.endsWith('.sample'));
  if (ganchos.length) motivos.push({ codigo: 'instalaAlAbrir', detalle: '.git/hooks' });
  const hondura = (e: Entrada) => e.nombre.split(/[/\\]/).length;
  const paquetes: { ruta: string; texto: string }[] = [];
  for (const e of archivos.filter((x) => esDisparador(conBarras(x.nombre)) && !esDeOtro(x)).sort((x, y) => hondura(x) - hondura(y))) {
    if (presupuesto.disparadores-- <= 0 || presupuesto.bytes <= 0) break;
    const datos = await leerPrincipio(b, e, Math.min(LIMITE_CODIGO, presupuesto.bytes));
    if (!datos) continue;
    presupuesto.bytes -= datos.length;
    const texto = aTexto(datos);
    const que = loQueDispara(conBarras(e.nombre), texto);
    if (/(^|[/\\])package\.json$/.test(e.nombre)) paquetes.push({ ruta: conBarras(e.nombre), texto });
    for (const detalle of que) decir('instalaAlAbrir', detalle, motivos, dicho);
    // Lo que ejecuta va escrito ahí mismo: se lee como el código que es.
    if (que.length && !CODIGO_QUE_SE_MIRA.has(extension(e.nombre))) mirarCodigo(e.nombre, ordenesEn(conBarras(e.nombre), texto), false, motivos, dicho);
  }

  for (const detalle of comandosPropios(paquetes)) decir('instalaAlAbrir', detalle, motivos, dicho);

  // El código: si esconde lo que hace, si no se ve o si roba (`codigo.ts`). Los
  // archivos por los que arranca un proyecto primero, y las páginas y los SVG
  // después: uno con 300 iconos no puede gastar el cupo antes de llegar al .js
  // que importa.
  const deCodigo = archivos
    .filter((e) => CODIGO_QUE_SE_MIRA.has(extension(e.nombre)) || /(^|\/)\.github\/workflows\/[^/]{1,200}\.ya?ml$/.test(conBarras(e.nombre)))
    .sort((x, y) => ordenDeCodigo(x) - ordenDeCodigo(y));
  let sinLeer = 0;
  for (const e of deCodigo) {
    if (presupuesto.codigos <= 0 || presupuesto.bytesDeCodigo <= 0) {
      sinLeer++;
      continue;
    }
    presupuesto.codigos--;
    const max = Math.min(LIMITE_CODIGO, presupuesto.bytesDeCodigo);
    const datos = await leerPrincipio(b, e, max);
    if (!datos) continue;
    presupuesto.bytesDeCodigo -= datos.length;
    // Más largo de lo que se lee: puede llevar lo malo al final.
    if (datos.length >= max || e.descomprimido > datos.length) sinLeer++;
    if (queEs(datos) === 'programa') lanzables.push(e.nombre);
    else mirarCodigo(e.nombre, aTexto(datos), PAGINAS.has(extension(e.nombre)), motivos, dicho, esDeOtro(e));
  }

  // Los textos: los que obedece un asistente de IA, primero.
  const deTexto = archivos
    .filter((e) => {
      const n = conBarras(e.nombre);
      return !esDeOtro(e) && !CODIGO_QUE_SE_MIRA.has(extension(n)) && (esDeInstrucciones(n) || DE_AJUSTES.test(n) || TEXTOS.has(extension(n)) || ['csv', 'tsv'].includes(extension(n)));
    })
    .sort((x, y) => Number(esDeInstrucciones(conBarras(y.nombre))) - Number(esDeInstrucciones(conBarras(x.nombre))) || hondura(x) - hondura(y));
  for (const e of deTexto) {
    if (presupuesto.textos-- <= 0 || presupuesto.bytes <= 0) break;
    const datos = await leerPrincipio(b, e, Math.min(256 * 1024, presupuesto.bytes));
    if (!datos) continue;
    presupuesto.bytes -= datos.length;
    mirarTexto(conBarras(e.nombre), extension(e.nombre), datos, motivos, dicho);
  }

  // Lo que ES cada archivo, se llame como se llame: un programa con nombre de
  // foto, un PDF con JavaScript, un documento con macros, otro comprimido. Se
  // lee el principio de cada uno —primero los que tienen nombre de inocentes
  // o no tienen extensión, que es donde se esconde algo— hasta el presupuesto,
  // que es de toda la revisión. El código ya se leyó arriba; `node_modules` y
  // los objetos de git, que son miles, no se olfatean.
  const sinMirar: string[] = [];
  const porOlfatear = archivos
    .filter((e) => !e.cifrada && e.descomprimido > 0 && !CODIGO_QUE_SE_MIRA.has(extension(e.nombre)) && !/(^|\/)(?:node_modules|\.git)\//.test(e.nombre))
    .sort((x, y) => prioridad(x.nombre) - prioridad(y.nombre));
  const anidados: Entrada[] = [];
  for (const e of porOlfatear) {
    const ext = extension(e.nombre);
    if (presupuesto.olfateos <= 0) {
      // Sin presupuesto: lo que por el nombre es un comprimido se dice como no
      // revisado; lo demás, como siempre, por su nombre.
      if (CON_FORMA_DE_ZIP.has(ext) || OPACOS.has(ext) || ABRIBLES.has(ext)) sinMirar.push(e.nombre);
      continue;
    }
    presupuesto.olfateos--;
    const cabeza = await leerPrincipio(b, e, OLFATEO);
    if (!cabeza) continue;
    const que = queEs(cabeza);
    if ((que === 'programa' && !esBiblioteca(e.nombre)) || que === 'acceso') {
      if (!lanzables.includes(e.nombre)) lanzables.push(e.nombre);
      if (INOCENTES.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
    } else if (que === 'pdf' || que === 'ole' || que === 'rtf' || que === 'onenote' || que === 'pickle') {
      const datos = presupuesto.bytes > 0 ? await leerPrincipio(b, e, Math.min(LIMITE_LECTURA, presupuesto.bytes)) : null;
      if (!datos) continue;
      presupuesto.bytes -= datos.length;
      if (que === 'pdf') {
        const hay = await marcasDePdf(datos, presupuesto);
        if (hay.length) motivos.push({ codigo: 'pdfActivo', detalle: `${base(e.nombre)}: ${hay.join(', ')}` });
      } else if (que === 'ole') {
        revisarOle(datos, motivos, e.nombre);
      } else if (que === 'rtf') {
        revisarRtf(datos, motivos);
      } else if (que === 'onenote') {
        revisarOneNote(datos, motivos);
      } else {
        revisarPickle(base(e.nombre), datos, motivos);
      }
    } else if (que === 'guion') {
      if (INOCENTES.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
    } else if (que === 'zip') {
      if (INOCENTES.has(ext) && !ZIP_POR_DENTRO.has(ext)) motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
      anidados.push(e);
    } else if (que === 'gzip' || que === 'tar' || que === 'rar') {
      anidados.push(e);
      if (que === 'rar') sinMirar.push(e.nombre);
    } else if (OPACO_POR_CONTENIDO[que] || (que === 'otro' && (OPACOS.has(ext) || ABRIBLES.has(ext)))) {
      sinMirar.push(e.nombre);
    } else if (que === 'otro' && NUNCA_TEXTO.has(ext) && pareceTextoDeCodigo(cabeza)) {
      // Un programa guardado como tipo de letra o como foto: el proyecto lo
      // ejecuta con `node logo.woff2`, y quien lo revisa no lo abre.
      motivos.push({ codigo: 'disfrazado', detalle: base(e.nombre) });
      const datos = await leerPrincipio(b, e, Math.min(LIMITE_CODIGO, Math.max(0, presupuesto.bytesDeCodigo)));
      if (datos) mirarCodigo(e.nombre, aTexto(datos), false, motivos, dicho);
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
    if (!revisado && !sinMirar.includes(e.nombre)) sinMirar.push(e.nombre);
  }
  if (sinMirar.length) motivos.push({ codigo: 'comprimidoAnidado', detalle: resumen(sinMirar) });
  if (sinLeer) motivos.push({ codigo: 'revisionParcial', detalle: String(sinLeer) });
}

/** Código que ha hecho otro o que ya está empaquetado para la web: va todo en una línea. */
const EMPAQUETADO =
  /(^|\/)(?:vendor|third_party|dist|build|umd|bundles?|static|assets|chunks?|_next|_nuxt|_astro|_app)\/|\.(?:min|bundle|chunk)\.[cm]?js$|[.-][0-9a-f]{8,40}\.[cm]?js$|-(?=[\w-]{0,7}[A-Z0-9])[\w-]{8}\.[cm]?js$/;
/** Los comprimidos que se abren y no tienen forma de ZIP. */
const ABRIBLES = new Set(['gz', 'tgz', 'tar']);

/**
 * El orden en que se lee el código: primero lo que arranca solo o por donde
 * empieza un proyecto, luego el resto, y al final las páginas y lo que ha hecho
 * otro (dependencias, código ya empaquetado).
 */
function ordenDeCodigo(e: Entrada): number {
  if (esDeOtro(e)) return 5;
  const ruta = conBarras(e.nombre);
  if (EMPAQUETADO.test(ruta)) return 4;
  const ext = extension(ruta);
  if (PAGINAS.has(ext)) return 3;
  if (['sh', 'bash', 'zsh', 'command', 'ps1', 'psm1', 'bat', 'cmd', 'vbs', 'vbe', 'jse', 'wsf', 'hta', 'applescript'].includes(ext)) return 0;
  if (/(^|\/)(?:index|main|app|server|setup|install|preinstall|postinstall|start|run|bootstrap|loader|config|auth|utils?|__init__|manage|[^/]{1,60}\.config)\.[a-z]{1,5}$/i.test(ruta)) return 1;
  return 2;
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
  if (!ext || INOCENTES.has(ext) || CON_FORMA_DE_ZIP.has(ext) || OPACOS.has(ext) || ABRIBLES.has(ext) || MODELOS.has(ext) || NUNCA_TEXTO.has(ext)) return 0;
  return 1;
}

/** Los tipos de relación de Office que cargan algo al abrir el documento, si apuntan fuera. */
const RELACIONES_QUE_CARGAN = /\/(?:attachedTemplate|oleObject|frame|subDocument|externalLinkPath)$/;
/** Destinos que salen del equipo, o protocolos que lanzan programas (`ms-msdt:` fue «Follina»). */
const DESTINO_REMOTO = /^\s{0,10}(?:https?:|\\\\|\/\/|file:\/\/(?![a-zA-Z]:)[^/]|file:\/{4}|webdav)/i;
/** Un archivo de otro equipo de la red: Windows le manda la contraseña cifrada al pedirlo, aunque sea una foto. */
const DESTINO_DE_RED = /^\s{0,10}(?:\\\\|file:\/\/(?![a-zA-Z]:)[^/]|file:\/{4})/i;
/** Word y PowerPoint para Mac escriben así las rutas de su propio disco: con cuatro barras, o con `localhost`. */
const DEL_PROPIO_DISCO = /^\s{0,10}file:\/\/(?:localhost\/|\/\/(?:Users|Volumes|Applications|Library|System|private|var|tmp|home)\/)/i;
const PROTOCOLO_QUE_LANZA = /^\s{0,10}(?:mhtml:|ms-[a-z-]{1,40}:|search-ms:|its:|mk:)/i;

/**
 * Lo que un documento de Office (docx, xlsx, pptx) puede hacer al abrirlo sin
 * macros: bajar una plantilla o un objeto de internet (así entran las macros
 * y los exploits en un .docx «limpio»), lanzar un protocolo del sistema,
 * campos DDE que ejecutan un programa, o un archivo metido dentro como objeto.
 */
async function revisarOffice(b: LectorDeBytes, entradas: Entrada[], motivos: MotivoDeRevision[], presupuesto: Presupuesto): Promise<void> {
  const hay = new Set<string>();
  // Un documento no lleva programas ni otros documentos con macros.
  const programas = entradas.map((e) => e.nombre).filter((n) => LANZABLES.has(extension(n)) || SCRIPTS.has(extension(n)));
  if (programas.length) motivos.push({ codigo: 'comprimidoConProgramas', detalle: resumen(programas) });
  if (entradas.some((e) => MACROS.has(extension(e.nombre)))) motivos.push({ codigo: 'macros' });
  if (entradas.some((e) => /(^|\/)activeX\/[^/]{1,200}\.(?:xml|bin)$/i.test(e.nombre))) hay.add('ActiveX');
  let leidos = 0;
  for (const e of entradas) {
    if (leidos >= 100 || presupuesto.bytes <= 0) break;
    const n = e.nombre;
    const esRelaciones = /(^|\/)_rels\/[^/]{1,200}\.rels$/i.test(n);
    const esEnlaceExterno = /^xl\/externalLinks\/[^/]{1,200}\.xml$/i.test(n);
    const esObjeto = /(^|\/)embeddings\/[^/]{1,200}\.bin$/i.test(n);
    const esDocumento = /^word\/document\.xml$/i.test(n);
    const esConexion = /^xl\/connections\.xml$/i.test(n);
    // Otro documento pegado dentro (`altChunk`): Word lo abre con él, y puede ser un RTF con un exploit.
    const esTrozo = /(^|\/)afchunk[^/]{0,100}$/i.test(n) || /^word\/[^/]{1,100}\.(?:rtf|mht|dat)$/i.test(n);
    if (!esRelaciones && !esEnlaceExterno && !esObjeto && !esDocumento && !esConexion && !esTrozo) continue;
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
        else if (DEL_PROPIO_DISCO.test(destino)) continue;
        else if (externo && RELACIONES_QUE_CARGAN.test(tipo) && DESTINO_REMOTO.test(destino)) hay.add(tipo.split('/').pop()!);
        else if (externo && DESTINO_DE_RED.test(destino)) hay.add('UNC');
      }
    } else if (esEnlaceExterno) {
      if (/<ddeLink\b/.test(texto)) hay.add('DDE');
      if (/<oleLink\b/.test(texto)) hay.add('oleLink');
    } else if (esObjeto) {
      for (const o of objetosEnOle(texto)) hay.add(o);
    } else if (esConexion) {
      if (/\brefreshOnLoad="(?:1|true)"/.test(texto)) hay.add('refreshOnLoad');
    } else if (esTrozo) {
      if (trae(datos, 0, '{\\rt')) revisarRtf(datos, motivos);
    } else {
      if (/\bDDEAUTO\b/.test(texto) || /<w:instrText\b[^>]{0,200}>\s{0,20}DDE\s/.test(texto) || /\bw:instr="\s{0,20}DDE(?:AUTO)?\s/.test(texto)) hay.add('DDE');
      // Lo que se le escribe a la IA de quien lo lea, en letra blanca o de un punto.
      if (ordenesParaIA(aTexto(datos).replace(/<[^>]{0,2000}>/g, ''), false)) motivos.push({ codigo: 'ordenesParaIA', detalle: base(n) });
    }
  }
  if (hay.size) motivos.push({ codigo: 'documentoConObjetos', detalle: [...hay].slice(0, 4).join(', ') });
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
