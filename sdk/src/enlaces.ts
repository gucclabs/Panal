/**
 * Panal — la revisión de un texto que te ha escrito otro: sus enlaces y lo que pide.
 *
 * `revision.ts` mira por dentro los archivos; esto mira el texto: la
 * descripción de un trato, un mensaje de la conversación, una entrega. Por ahí
 * llegan las estafas que no necesitan archivo: un enlace a una página que
 * imita a Panal o a tu wallet, un acortador que esconde a dónde lleva, uno que
 * baja un programa, o alguien que te pide tus 12 palabras, que le pagues por
 * fuera del escrow o que pegues y ejecutes un comando.
 *
 * DÓNDE SE HACE. En el dispositivo de quien lee, como la de archivos: el buzón
 * no puede, porque lo de un trato y la conversación van cifrados y no tiene la
 * clave. Y no pregunta a nadie: ni listas negras de fuera ni una visita al
 * enlace. Mandar tus enlaces a un servicio para que los mire sería contarle con
 * quién tratas.
 *
 * LO QUE NO ES. No sabe si una página es mala: dice qué tiene de raro un
 * enlace —a dónde lleva DE VERDAD, si imita a otro, si baja un programa— y
 * nunca dice «seguro». Los enlaces de los textos de Panal no se pueden pulsar:
 * esto es para quien los va a copiar.
 *
 * Sin `\p{…}` ni lookbehind en las expresiones: la app corre en WebViews de
 * Android que no siempre los tienen, y una expresión que no compila tumba el
 * módulo entero.
 */

import { seEjecutaAlAbrir } from './revision.js';

/** Lo que tiene de raro un enlace. */
export type CodigoDeEnlace =
  // Graves: con uno, el texto es sospechoso.
  | 'imitaPanal'
  | 'imitaMarca'
  | 'letrasDeOtroAlfabeto'
  | 'acortador'
  | 'direccionIp'
  | 'descarga'
  | 'esquemaPeligroso'
  | 'usuarioEnElEnlace'
  | 'puertoRaro'
  // Para saberlo: se enseñan, pero solos no hacen sospechoso el texto.
  | 'sinCifrar'
  | 'archivosFuera'
  | 'mensajeria';

/** Lo que pide o hace el texto, aunque no lleve enlaces. */
export type CodigoDeTexto = 'pideSecretos' | 'pagarFuera' | 'pideEjecutar' | 'textoInvertido' | 'nombreOficial';

export interface MotivoDeEnlace {
  codigo: CodigoDeEnlace;
  /** Para la pantalla: la marca que imita («MetaMask»), la extensión («.exe»), el esquema («javascript:»). */
  detalle?: string;
}

export interface EnlaceRevisado {
  /** Como venía en el texto, recortado. */
  texto: string;
  /**
   * A dónde lleva de verdad: el dominio como lo pide el navegador, con
   * `xn--…` si usa letras de otro alfabeto. Es lo que hay que enseñar.
   */
  dominio: string;
  motivos: MotivoDeEnlace[];
  /** Si tiene algún motivo grave. */
  peligroso: boolean;
}

export interface RevisionDeTexto {
  /**
   * `limpio`: ni enlaces de fuera de panal.lat ni nada de lo que se busca.
   * `conEnlaces`: lleva enlaces, sin nada grave. `sospechoso`: algo grave en
   * un enlace o en el texto. `limpio` no es «seguro».
   */
  veredicto: 'limpio' | 'conEnlaces' | 'sospechoso';
  /** Los de fuera de panal.lat, los peligrosos primero. Como mucho `MAX_ENLACES`. */
  enlaces: EnlaceRevisado[];
  /** Los que no caben en `enlaces`. */
  masEnlaces: number;
  motivos: CodigoDeTexto[];
}

/** Los enlaces que se devuelven como mucho; del resto solo se cuenta cuántos hay. */
export const MAX_ENLACES = 30;
/** Lo que se lee de un texto. Una entrega puede ser larga; más allá no se mira. */
const MAX_TEXTO = 200_000;
/** Lo que se mira de cada palabra: una URL de verdad cabe de sobra. */
const MAX_PALABRA = 4_096;

const GRAVES = new Set<CodigoDeEnlace>([
  'imitaPanal',
  'imitaMarca',
  'letrasDeOtroAlfabeto',
  'acortador',
  'direccionIp',
  'descarga',
  'esquemaPeligroso',
  'usuarioEnElEnlace',
  'puertoRaro',
]);

// ---------------------------------------------------------------------------
// Las listas
// ---------------------------------------------------------------------------

/** Los dominios de Panal: sus enlaces no se avisan. */
const PANAL = 'panal.lat';

/**
 * Lo que se imita para robar wallets, con sus dominios de verdad. Un dominio
 * que se llama casi igual, o que lleva el nombre junto a «verify» o «claim»,
 * y no es uno de estos, se avisa.
 */
const MARCAS: { nombre: string; marca: string; oficiales: string[] }[] = [
  { nombre: 'metamask', marca: 'MetaMask', oficiales: ['metamask.io'] },
  { nombre: 'trustwallet', marca: 'Trust Wallet', oficiales: ['trustwallet.com'] },
  { nombre: 'binance', marca: 'Binance', oficiales: ['binance.com', 'binance.us'] },
  { nombre: 'coinbase', marca: 'Coinbase', oficiales: ['coinbase.com'] },
  { nombre: 'phantom', marca: 'Phantom', oficiales: ['phantom.app', 'phantom.com'] },
  { nombre: 'monad', marca: 'Monad', oficiales: ['monad.xyz'] },
  { nombre: 'uniswap', marca: 'Uniswap', oficiales: ['uniswap.org'] },
  { nombre: 'opensea', marca: 'OpenSea', oficiales: ['opensea.io'] },
  { nombre: 'ledger', marca: 'Ledger', oficiales: ['ledger.com'] },
  { nombre: 'trezor', marca: 'Trezor', oficiales: ['trezor.io'] },
  { nombre: 'rabby', marca: 'Rabby', oficiales: ['rabby.io'] },
  { nombre: 'walletconnect', marca: 'WalletConnect', oficiales: ['walletconnect.com', 'walletconnect.network', 'walletconnect.org'] },
  { nombre: 'reown', marca: 'Reown', oficiales: ['reown.com'] },
  { nombre: 'bybit', marca: 'Bybit', oficiales: ['bybit.com'] },
  { nombre: 'kraken', marca: 'Kraken', oficiales: ['kraken.com'] },
  { nombre: 'paypal', marca: 'PayPal', oficiales: ['paypal.com', 'paypal.me'] },
  { nombre: 'github', marca: 'GitHub', oficiales: ['github.com', 'github.io', 'githubusercontent.com', 'github.dev'] },
];

/** Las palabras de cebo que acompañan a una marca en un dominio falso. */
const CEBOS = [
  'wallet', 'login', 'signin', 'verif', 'support', 'soporte', 'suporte', 'help', 'ayuda', 'claim', 'airdrop',
  'connect', 'secur', 'recover', 'restore', 'sync', 'validat', 'rectif', 'migrat', 'bonus', 'reward', 'gift',
  'giveaway', 'unlock', 'kyc', 'auth', 'account', 'cuenta', 'update', 'refund', 'reembolso', 'drop', 'free',
  'gratis', 'oficial', 'official', 'dapp', 'portal', 'stake', 'mint', 'presale',
];

/** Acortadores: esconden a dónde llevan. */
const ACORTADORES = [
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'v.gd', 'buff.ly', 'cutt.ly',
  'rebrand.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 's.id', 't.ly', 'lnkd.in', 'bl.ink', 'short.io', 'x.gd',
  'qrco.de', 'shorte.st', 'adf.ly', 'bc.vc', 'clck.ru', 'u.to', 'tinu.be', 'shorturl.com', 'urlz.fr',
];

/** Donde se dejan archivos y proyectos: lo que baje de ahí no pasa por la revisión de Panal. */
const ARCHIVOS_FUERA = [
  'drive.google.com', 'dropbox.com', 'dropboxusercontent.com', 'mega.nz', 'mega.io', 'mediafire.com',
  'wetransfer.com', 'we.tl', '1drv.ms', 'onedrive.live.com', 'gofile.io', 'pixeldrain.com', 'sendspace.com',
  'transfer.sh', 'catbox.moe', 'github.com', 'githubusercontent.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org',
];

/** Chats de fuera: lo que se habla allí no lo ve nadie si hay disputa. */
const MENSAJERIA = [
  't.me', 'telegram.me', 'telegram.dog', 'wa.me', 'whatsapp.com', 'discord.gg', 'discord.com', 'signal.me',
  'signal.group', 'line.me', 'm.me', 'ig.me', 'zalo.me',
];

/** Esquemas que no abren una página: ejecutan algo, leen tu disco o lanzan una app. */
const ESQUEMAS_PELIGROSOS = new Set(['javascript:', 'vbscript:', 'data:', 'file:', 'intent:']);

/** Comprimidos: por enlace, lo habitual para colar un programa. */
const COMPRIMIDOS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'cab']);

/**
 * Las terminaciones con las que se reconoce un dominio escrito sin `https://`.
 * Faltan a propósito las que son también extensiones de archivo corrientes
 * (`.py`, `.sh`, `.md`, `.rs`, `.pl`, `.zip`, `.mov`, `.so`, `.ps`, `.cc`):
 * «main.py» no es un enlace. Con `https://` delante se reconoce cualquiera.
 */
const TLDS = [
  'com', 'net', 'org', 'io', 'xyz', 'me', 'ly', 'app', 'link', 'info', 'lat', 'co', 'dev', 'ai', 'site', 'online',
  'la', 'top', 'club', 'shop', 'store', 'live', 'pro', 'biz', 'us', 'uk', 'ru', 'cn', 'de', 'fr', 'es', 'br', 'mx', 'ar',
  'bo', 'cl', 'pe', 'uy', 'ec', 've', 'in', 'tk', 'ml', 'ga', 'cf', 'gq', 'ws', 'to', 'gg', 'vip', 'fun', 'icu',
  'cyou', 'buzz', 'win', 'bid', 'loan', 'click', 'tech', 'space', 'website', 'page', 'eu', 'tv', 'gl', 'su', 'nl',
  'be', 'it', 'jp', 'kr', 'tw', 'hk', 'sg', 'id', 'ph', 'vn', 'th', 'my', 'ng', 'ke', 'za', 'au', 'ca', 'nz', 'cz',
  'ua', 'kz', 'tr', 'ir', 'sa', 'ae', 'pk', 'bd', 'lk', 'np', 'gov', 'edu', 'cfd', 'sbs', 'bond', 'rest', 'quest',
  'support', 'help', 'services', 'digital', 'zone', 'world', 'email', 'one', 'finance', 'exchange', 'money',
  'network', 'today', 'cloud', 'host', 'cam', 'monster', 'ink', 'run', 'wiki', 'news', 'blog', 'social', 'chat',
]
  .sort((a, b) => b.length - a.length)
  .join('|');

/**
 * Las letras de un nombre de dominio que se miran: las latinas (también con
 * tilde), las griegas y las cirílicas, que son las que se confunden. Las
 * chinas o las árabes cortan, como un espacio: en «请访问evil.com登录» el
 * enlace es «evil.com».
 */
const L = 'a-z0-9\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f\\u0370-\\u03ff\\u0400-\\u04ff\\u1e00-\\u1eff\\uff10-\\uff19\\uff21-\\uff3a\\uff41-\\uff5a';

/** Dónde empieza un enlace con esquema. */
const ESQUEMA = /(?:https?|ftps?|wss?|ipfs|file):\/\/|(?:javascript|vbscript|intent):|data:[a-z]+\//gi;

/**
 * Un dominio sin esquema. Lo de delante (`^` o algo que no sea letra, punto,
 * guion ni `@`) evita empezar a mitad de palabra y saltarse los correos; los
 * `{1,8}` acotan cuánto se prueba desde cada sitio.
 */
const DOMINIO_SUELTO = new RegExp(
  `(^|[^${L}.@-])((?:[${L}](?:[${L}-]{0,61}[${L}])?\\.){1,8}(?:${TLDS}))(?![${L}-])((?::\\d{1,5})?(?:[/?#][^\\s]*)?)`,
  'gi',
);

/** Una IP sin esquema, con puerto o ruta: «185.22.3.4/login». Sin nada detrás es una versión o un número. */
const IP_SUELTA = /(^|[^0-9.])((?:\d{1,3}\.){3}\d{1,3})((?::\d{1,5})(?:\/[^\s]*)?|\/[^\s]*)/g;

/** Lo que separa palabras: espacios, comillas, paréntesis y la puntuación china. */
const SEPARADORES = /[\s<>"'`«»“”‘’()[\]{}，。：；！？、「」『』（）【】]+/;

/** Lo que se queda pegado al final de un enlace al terminar la frase. */
const COLA = /[.,;:!?…*_~]+$/;

// ---------------------------------------------------------------------------
// Lo que pide el texto
// ---------------------------------------------------------------------------

/**
 * Hablar de tus 12 palabras o de tu clave privada: nadie las necesita para un
 * trabajo. En los idiomas de la web; son pistas, no un traductor.
 */
const PIDE_SECRETOS = [
  // es
  /frase\s+(semilla|secreta|de\s+recuperaci[oó]n|de\s+respaldo|mnem[oó]nica)/,
  /\b(12|24|doce|veinticuatro)\s+palabras/,
  /\b(clave|llave)\s+privada/,
  // en
  /seed\s*phrase/,
  /\b(secret|recovery|backup|wallet)\s+(recovery\s+)?phrase/,
  /mnemonic/,
  /private\s*key/,
  /\b(12|24|twelve|twenty[\s-]?four)[\s-]+(secret\s+)?words\b/,
  // pt
  /frase\s+(semente|secreta|de\s+recupera[cç][aã]o)/,
  /\b(12|24|doze|vinte\s+e\s+quatro)\s+palavras/,
  /chave\s+privada/,
  // fr
  /phrase\s+(secr[eè]te|de\s+r[ée]cup[ée]ration|mn[ée]monique)/,
  /cl[ée]\s+priv[ée]e/,
  /\b(12|24|douze|vingt-quatre)\s+mots\b/,
  // zh
  /助记词|助記詞|私钥|私鑰|恢复短语|恢復短語|种子短语|種子短語/,
  // ru
  /сид[\s-]?фраз|секретн\S*\s+фраз|фраз\S*\s+восстановлени|приватн\S*\s+ключ|(12|24)\s+слов/,
  // hi
  /निजी\s*कुंजी|प्राइवेट\s*की|सीड\s*फ्रेज|रिकवरी\s*फ्रेज|(12|24)\s*शब्द/,
  // ar
  /عبارة\s*(الاسترداد|الاسترجاع|البذور|السر)|المفتاح\s*الخاص|(12|24)\s*كلمة/,
  // ur
  /نجی\s*کلید|پرائیویٹ\s*کی|سیڈ\s*فریز|ریکوری\s*فریز|(12|24)\s*الفاظ/,
  // bn
  /প্রাইভেট\s*কী|ব্যক্তিগত\s*কী|সিড\s*ফ্রেজ|রিকভারি\s*ফ্রেজ|(12|24)\s*টি?\s*শব্দ/,
];

/**
 * Pagar por fuera del escrow: es como se roba en un trato que ya se ha
 * acordado dentro. Solo lo explícito —«fuera de Panal», «sin escrow», «a mi
 * wallet»—: «pago por adelantado» es justo lo que hace el escrow.
 */
const PAGAR_FUERA = [
  // es
  /fuera\s+de(l)?\s+panal/,
  /sin\s+(usar\s+|pasar\s+por\s+)?(el\s+)?(escrow|panal)\b/,
  /p[aá]game\s+(directo|directamente|por\s+fuera|a\s+mi)/,
  /(pago|paga|pagar|transfi[eé]re(me)?|transferencia|env[ií]a(me)?|manda(me)?)\s+(directo|directamente|por\s+fuera)/,
  /a\s+mi\s+(wallet|billetera|cartera|cuenta\s+bancaria)/,
  // en
  /outside\s+(of\s+)?panal/,
  /off[\s-]panal/,
  /without\s+(the\s+|using\s+)?(escrow|panal)\b/,
  /pay\s+(me\s+)?(directly|outside)/,
  /send\s+(it\s+|the\s+(money|payment|funds)\s+)?(directly|to\s+my\s+(wallet|address|account))/,
  // pt
  /fora\s+d[oa]\s+panal/,
  /sem\s+(usar\s+|passar\s+pelo\s+)?(o\s+)?(escrow|panal)\b/,
  /pag(ue|a|ar)(-me)?\s+(direto|diretamente|por\s+fora)/,
  /pagamento\s+direto/,
  // fr
  /(en\s+)?dehors\s+de\s+panal/,
  /hors\s+de\s+panal/,
  /sans\s+(l'|le\s+)?(escrow|panal)\b/,
  /pay(ez|e)(-moi)?\s+directement/,
  // zh
  /私下(交易|付款|转账|轉賬)|绕过托管|繞過託管|直接(转账|付款|轉賬)给我/,
  // ru
  /вне\s+panal|без\s+эскроу|оплат\S*\s+напрямую|переве\S*\s+напрямую/,
];

/**
 * Pegar y ejecutar un comando que baja o descifra código: así se instala
 * malware sin archivo de por medio. Es la «verificación» falsa que pide abrir
 * Ejecutar y pegar (ClickFix), el «instala esto para la prueba técnica»
 * (`curl … | sh`) y los comandos de Windows que bajan y lanzan algo con
 * programas del propio sistema (`mshta`, `certutil`, `regsvr32`, `bitsadmin`).
 * Hablar de `curl`, de PowerShell o de Ctrl + V no basta: cuenta la receta.
 *
 * El texto llega en minúsculas. Cada expresión empieza en el nombre de la
 * orden y sus tramos están acotados (como en `revision.ts`, ver F-3 en
 * SECURITY.md): un texto con miles de «curl» sin tubería tarda lo mismo que uno
 * normal de su tamaño.
 */
const PIDE_EJECUTAR = [
  // PowerShell con el comando en base64 (`-enc`, `-EncodedCommand` o sus abreviaturas).
  /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,200}?\s-e[a-z]{0,14}\s{1,10}["']?[a-z0-9+/]{40}/,
  // Bajar con PowerShell y ejecutar lo bajado, en cualquier orden.
  /\b(?:iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b[\s\S]{0,300}?\b(?:iex|invoke-expression)\b/,
  /\b(?:iex|invoke-expression)\b[\s\S]{0,300}?\b(?:iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b/,
  // Lo que baja curl o wget, o lo que descifra base64, a una shell: `| sh`, `| sudo bash`, `bash <(curl …)`.
  /\b(?:curl|wget)\b[^\n|]{0,300}\|\s{0,10}(?:sudo\s{1,10}(?:-[a-z]{1,10}\s{1,10}){0,3})?(?:ba|z|da)?sh\b/,
  /\bbase64\s{1,5}(?:-d|--decode)\b[^\n|]{0,300}\|\s{0,10}(?:sudo\s{1,10}(?:-[a-z]{1,10}\s{1,10}){0,3})?(?:ba|z|da)?sh\b/,
  /\b(?:ba|z|da)?sh\s{1,5}<\(\s{0,5}(?:curl|wget)\b/,
  // `sh -c "$(curl …)"`.
  /\b(?:ba|z|da)?sh\s{1,5}-c\s{1,5}["']?\$\(\s{0,5}(?:curl|wget)\b/,
  // Programas de Windows que bajan o lanzan código.
  /\bmshta(?:\.exe)?\b[^\n]{0,100}?(?:https?:\/\/|vbscript:|javascript:)/,
  /\bcertutil(?:\.exe)?\b[^\n]{0,100}?[-/](?:urlcache|decodehex|decode)\b/,
  /\b(?:regsvr32|rundll32)(?:\.exe)?\b[^\n]{0,200}?(?:https?:\/\/|javascript:|scrobj)/,
  /\bbitsadmin(?:\.exe)?\b[^\n]{0,100}?[-/]transfer\b/,
  /\bosascript\s{1,10}-e\b/,
  // ClickFix: «pulsa Windows + R» y, poco después, «Ctrl + V».
  /\bwin(?:dows)?(?:\s{1,3}key)?\s{0,3}\+\s{0,3}r\b[\s\S]{0,300}?\b(?:ctrl|control)\s{0,3}\+\s{0,3}v\b/,
];

/** Los caracteres que dan la vuelta al texto: lo que se lee no es lo que hay. */
const INVIERTEN = /[‪-‮⁦-⁩]/;

/** Un nombre que se hace pasar por Panal o por su soporte. Panal no abre tratos ni escribe por aquí. */
const NOMBRE_OFICIAL =
  /\b(soporte|support|suporte|admin|administrador|administrator|moderador|moderator|staff|oficial|official|helpdesk)\b|客服|管理员|管理員|官方|поддержк|админ|модератор/;

// ---------------------------------------------------------------------------
// La revisión
// ---------------------------------------------------------------------------

/**
 * Revisa un texto escrito por otro. `nombre`, si lo hay, es el que dice tener
 * quien lo escribe (el de un trato): se avisa si se hace pasar por Panal.
 *
 * No lanza nunca, y con textos enormes o hechos para atascarla tarda lo mismo
 * que con uno normal de su tamaño.
 */
export function revisarTexto(texto: string, nombre?: string): RevisionDeTexto {
  const corto = (typeof texto === 'string' ? texto : '').slice(0, MAX_TEXTO);
  const enlaces: EnlaceRevisado[] = [];
  const vistos = new Set<string>();
  for (const bruto of extraerEnlaces(corto)) {
    const e = revisarEnlace(bruto);
    if (!e) continue;
    const clave = `${e.dominio}|${e.texto}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    enlaces.push(e);
  }
  enlaces.sort((a, b) => Number(b.peligroso) - Number(a.peligroso));

  const motivos: CodigoDeTexto[] = [];
  const bajo = corto.toLowerCase();
  if (PIDE_SECRETOS.some((r) => r.test(bajo))) motivos.push('pideSecretos');
  if (PAGAR_FUERA.some((r) => r.test(bajo))) motivos.push('pagarFuera');
  if (PIDE_EJECUTAR.some((r) => r.test(bajo))) motivos.push('pideEjecutar');
  if (INVIERTEN.test(corto) || (nombre !== undefined && INVIERTEN.test(nombre))) motivos.push('textoInvertido');
  if (nombre !== undefined && pareceOficial(nombre)) motivos.push('nombreOficial');

  const veredicto =
    motivos.length > 0 || enlaces.some((e) => e.peligroso) ? 'sospechoso' : enlaces.length > 0 ? 'conEnlaces' : 'limpio';
  return { veredicto, enlaces: enlaces.slice(0, MAX_ENLACES), masEnlaces: Math.max(0, enlaces.length - MAX_ENLACES), motivos };
}

/** Si un nombre se hace pasar por Panal o por su soporte. */
function pareceOficial(nombre: string): boolean {
  const bajo = nombre.toLowerCase();
  return NOMBRE_OFICIAL.test(bajo) || esqueletos(bajo.replace(/\s+/g, '')).some((s) => s.includes('panal'));
}

/** Los enlaces de un texto, tal cual, sin la puntuación que se les queda pegada. */
function extraerEnlaces(texto: string): string[] {
  const fuera: string[] = [];
  for (const entera of texto.split(SEPARADORES)) {
    if (!entera) continue;
    const palabra = entera.slice(0, MAX_PALABRA);
    // Con esquema: desde cada uno hasta el siguiente («https://a.com,https://b.com»).
    const inicios: number[] = [];
    ESQUEMA.lastIndex = 0;
    for (let m = ESQUEMA.exec(palabra); m; m = ESQUEMA.exec(palabra)) inicios.push(m.index);
    if (inicios.length > 0) {
      inicios.forEach((ini, i) => {
        const e = palabra.slice(ini, inicios[i + 1] ?? palabra.length);
        // «javascript:» suelto, al hablar del lenguaje, no es un enlace.
        if (!/^[a-z]+:\/*[.,;:!?…*_~]*$/i.test(e)) fuera.push(e.replace(COLA, ''));
      });
      continue;
    }
    DOMINIO_SUELTO.lastIndex = 0;
    for (let m = DOMINIO_SUELTO.exec(palabra); m; m = DOMINIO_SUELTO.exec(palabra)) {
      fuera.push((m[2]! + m[3]!).replace(COLA, ''));
      // Una coincidencia vacía no avanza sola.
      if (m[0].length === 0) DOMINIO_SUELTO.lastIndex++;
    }
    IP_SUELTA.lastIndex = 0;
    for (let m = IP_SUELTA.exec(palabra); m; m = IP_SUELTA.exec(palabra)) fuera.push((m[2]! + m[3]!).replace(COLA, ''));
  }
  return fuera;
}

/** Un enlace, revisado. null si es de panal.lat o no se puede leer como enlace. */
function revisarEnlace(bruto: string): EnlaceRevisado | null {
  const conEsquema = /^[a-z][a-z0-9+.-]*:/i.test(bruto);
  let u: URL;
  try {
    u = new URL(conEsquema ? bruto : `https://${bruto}`);
  } catch {
    return null;
  }
  const texto = bruto.length > 200 ? `${bruto.slice(0, 199)}…` : bruto;
  const esquema = u.protocol.toLowerCase();
  const motivos: MotivoDeEnlace[] = [];

  if (ESQUEMAS_PELIGROSOS.has(esquema)) {
    motivos.push({ codigo: 'esquemaPeligroso', detalle: esquema });
    return { texto, dominio: u.hostname || esquema, motivos, peligroso: true };
  }

  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return null;
  const usuario = u.username !== '' || u.password !== '';
  if (!usuario && u.port === '' && esDe(host, PANAL)) return null;

  if (esquema === 'http:' || esquema === 'ftp:' || esquema === 'ws:') motivos.push({ codigo: 'sinCifrar' });
  if (usuario) motivos.push({ codigo: 'usuarioEnElEnlace' });
  if (u.port !== '') motivos.push({ codigo: 'puertoRaro', detalle: u.port });
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) motivos.push({ codigo: 'direccionIp' });

  // Las letras, del host como se escribió: el de `URL` ya viene en `xn--`.
  const escrito = hostEscrito(bruto, conEsquema);
  const etiquetas = escrito.split('.').filter(Boolean);
  if (escrito.includes('xn--') || etiquetas.some(mezclaAlfabetos)) motivos.push({ codigo: 'letrasDeOtroAlfabeto' });

  const imita = queImita(host, etiquetas);
  if (imita === 'Panal') motivos.push({ codigo: 'imitaPanal' });
  else if (imita) motivos.push({ codigo: 'imitaMarca', detalle: imita });

  if (ACORTADORES.some((d) => esDe(host, d))) motivos.push({ codigo: 'acortador' });

  const ext = extensionDeRuta(u.pathname);
  if (ext && ext !== 'com' && (seEjecutaAlAbrir(ext) || COMPRIMIDOS.has(ext))) motivos.push({ codigo: 'descarga', detalle: `.${ext}` });

  if (ARCHIVOS_FUERA.some((d) => esDe(host, d))) motivos.push({ codigo: 'archivosFuera' });
  if (MENSAJERIA.some((d) => esDe(host, d))) motivos.push({ codigo: 'mensajeria' });

  return { texto, dominio: host, motivos, peligroso: motivos.some((m) => GRAVES.has(m.codigo)) };
}

function esDe(host: string, dominio: string): boolean {
  return host === dominio || host.endsWith(`.${dominio}`);
}

/** El host tal como se escribió, en minúsculas: sin esquema, usuario, puerto ni ruta. */
function hostEscrito(bruto: string, conEsquema: boolean): string {
  let s = conEsquema ? bruto.replace(/^[a-z][a-z0-9+.-]*:\/*/i, '') : bruto;
  s = s.split(/[/?#\\]/)[0] ?? '';
  const arroba = s.lastIndexOf('@');
  if (arroba >= 0) s = s.slice(arroba + 1);
  return s.replace(/:\d*$/, '').normalize('NFKC').toLowerCase();
}

/** La extensión del último trozo de la ruta, o ''. */
function extensionDeRuta(ruta: string): string {
  let ultimo = ruta.split('/').pop() ?? '';
  try {
    ultimo = decodeURIComponent(ultimo);
  } catch {
    // Mal codificada: se mira tal cual.
  }
  const punto = ultimo.lastIndexOf('.');
  return punto > 0 ? ultimo.slice(punto + 1).trim().toLowerCase() : '';
}

/* ── las letras que se confunden ─────────────────────────────────────────── */

/** Letras griegas y cirílicas que se ven como latinas. */
const PARECIDAS: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ӏ: 'l',
  ԛ: 'q', ԝ: 'w', ɡ: 'g', ı: 'i', α: 'a', ο: 'o', ρ: 'p', ν: 'v', ι: 'i', κ: 'k', χ: 'x', υ: 'u', ε: 'e',
};
/** Números y signos que se leen como letras: «c0inbase». El «1», aparte: se lee «l» o «i». */
const COMO_LETRAS: Record<string, string> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', $: 's' };

/**
 * Cómo se LEE una etiqueta: sin tildes, con las letras de otros alfabetos y los
 * números cambiados por las latinas a las que se parecen, y sin guiones. Varias
 * lecturas: el «1» como «l» y como «i», y con «rn» como «m» y «vv» como «w».
 */
function esqueletos(etiqueta: string): string[] {
  const base = Array.from(
    etiqueta.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
    (c) => PARECIDAS[c] ?? (c === '1' ? '#' : COMO_LETRAS[c]) ?? c,
  )
    .join('')
    .replace(/-/g, '');
  const lecturas = new Set<string>();
  for (const uno of ['l', 'i']) {
    // El «#» marca dónde había un «1»: en un dominio no puede haber ninguno.
    const s = base.split('#').join(uno);
    lecturas.add(s);
    lecturas.add(s.replace(/rn/g, 'm').replace(/vv/g, 'w'));
  }
  return [...lecturas];
}

/**
 * Una etiqueta que mezcla letras latinas con griegas o cirílicas, o que es
 * entera de letras griegas o cirílicas que pasan por latinas («аррӏе»). Las
 * de un dominio ruso o griego de verdad no se avisan.
 */
function mezclaAlfabetos(etiqueta: string): boolean {
  const otras = etiqueta.match(/[Ͱ-ϿЀ-ӿԀ-ԯ]/g);
  if (!otras) return false;
  if (/[a-z]/.test(etiqueta)) return true;
  return otras.every((c) => PARECIDAS[c] !== undefined);
}

/**
 * La marca que imita un dominio, o null. `host` es el de `URL` (para comparar
 * con los oficiales, que son ASCII); `etiquetas`, las escritas (para leerlas).
 * Cuenta cualquier etiqueta menos la última: en «panal.lat.cobrar.com» la que
 * engaña es la primera.
 *
 * Se lee igual que la marca, o la lleva dentro junto a un cebo («verify»,
 * «claim»…). A una letra de distancia solo cuentan los nombres de siete letras
 * o más: «panel», «canal», «tabby» o «renown» son palabras, no imitaciones.
 * Panal, además, cuenta dentro de cualquier dominio, y con una letra de más o
 * dos letras cambiadas de sitio («pannal», «pnaal»).
 */
function queImita(host: string, etiquetas: string[]): string | null {
  const miradas = etiquetas.length > 1 ? etiquetas.slice(0, -1) : etiquetas;
  const lecturas = miradas.flatMap(esqueletos).filter((s) => s.length > 0);
  if (!esDe(host, PANAL)) {
    if (lecturas.some((s) => s.includes('panal') || (s.length === 6 && aUnaLetra(s, 'panal')) || esTrasposicion(s, 'panal'))) {
      return 'Panal';
    }
  }
  const hayCebo = lecturas.some((s) => CEBOS.some((c) => s.includes(c)));
  for (const m of MARCAS) {
    if (m.oficiales.some((d) => esDe(host, d))) continue;
    const parecida = (s: string) =>
      s === m.nombre || (m.nombre.length >= 7 && aUnaLetra(s, m.nombre)) || (hayCebo && s.includes(m.nombre));
    if (lecturas.some(parecida)) return m.marca;
  }
  return null;
}

/** Dos letras seguidas cambiadas de sitio, y nada más. */
function esTrasposicion(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  const distintas: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) distintas.push(i);
  return (
    distintas.length === 2 &&
    distintas[1] === distintas[0]! + 1 &&
    a[distintas[0]!] === b[distintas[1]!] &&
    a[distintas[1]!] === b[distintas[0]!]
  );
}

/**
 * A una letra de distancia: cambiar, quitar, poner o dar la vuelta a dos
 * seguidas («metamsk», «binanse», «coinbsae»).
 */
function aUnaLetra(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  // Damerau-Levenshtein restringida, con dos filas atrás.
  let antes2: number[] = [];
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      const coste = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(antes[j]! + 1, fila[j - 1]! + 1, antes[j - 1]! + coste);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes2[j - 2]! + 1);
      fila.push(v);
    }
    antes2 = antes;
    antes = fila;
  }
  return antes[b.length]! <= 1;
}
