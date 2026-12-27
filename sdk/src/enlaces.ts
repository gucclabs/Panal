/**
 * Panal — la revisión de un texto que te ha escrito otro: sus enlaces y lo que pide.
 *
 * `revision.ts` mira por dentro los archivos; esto mira el texto: la
 * descripción de un trato, un mensaje de la conversación, una entrega. Por ahí
 * llegan las estafas que no necesitan archivo: un enlace a una página que
 * imita a Panal o a tu wallet, un acortador que esconde a dónde lleva, uno que
 * baja un programa, o alguien que te pide tus 12 palabras, que le pagues por
 * fuera del escrow, que pegues y ejecutes un comando, que apagues el antivirus
 * o que descargues un proyecto y lo arranques («prueba técnica»).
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

import { escondeTexto } from './codigo.js';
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
  | 'mensajeria'
  /** Pasa por una página conocida que manda a otra: lo que se ve no es a dónde lleva. */
  | 'redirige'
  /** No es una web publicada: es el equipo de alguien, abierto a internet un rato. */
  | 'tunel';

/** Lo que pide o hace el texto, aunque no lleve enlaces. */
export type CodigoDeTexto =
  | 'pideSecretos'
  | 'pagarFuera'
  | 'pideEjecutar'
  /** Que apagues el antivirus, el cortafuegos o los permisos del sistema. */
  | 'quitaProteccion'
  /** Que descargues un proyecto de fuera y lo arranques: la entrevista de trabajo falsa. */
  | 'pideProyecto'
  /** Que instales un programa de control remoto o compartas la pantalla. */
  | 'pideControl'
  /** Que conectes la wallet, o firmes, en una página que no es Panal. */
  | 'pideConectar'
  /** Que pagues una tasa o un depósito para poder trabajar o cobrar. */
  | 'pideTasa'
  | 'textoInvertido'
  /** Lleva un mensaje escrito con caracteres que no se ven. */
  | 'textoOculto'
  | 'nombreOficial';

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
/** Los enlaces distintos que se revisan. Un texto con más es para atascar a quien lo lee: del resto solo se dice cuántos hay. */
const MAX_MIRADOS = 1_500;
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
interface Marca {
  nombre: string;
  marca: string;
  oficiales: string[];
  /**
   * El nombre es una palabra corriente, o la marca tiene dominios de muchos
   * países: llamarse igual no basta, tiene que ir junto a un cebo.
   */
  comun?: true;
  /** Se usa para la videollamada falsa que pide «actualizar» algo: valen también los cebos de reunión. */
  reunion?: true;
}

const MARCAS: Marca[] = [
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
  { nombre: 'okx', marca: 'OKX', oficiales: ['okx.com'], comun: true },
  { nombre: 'exodus', marca: 'Exodus', oficiales: ['exodus.com', 'exodus.io'], comun: true },
  { nombre: 'solflare', marca: 'Solflare', oficiales: ['solflare.com'] },
  { nombre: 'etherscan', marca: 'Etherscan', oficiales: ['etherscan.io', 'etherscan.com'] },
  { nombre: 'basescan', marca: 'BaseScan', oficiales: ['basescan.org'] },
  { nombre: 'paypal', marca: 'PayPal', oficiales: ['paypal.com', 'paypal.me'] },
  { nombre: 'github', marca: 'GitHub', oficiales: ['github.com', 'github.io', 'githubusercontent.com', 'github.dev'] },
  { nombre: 'zoom', marca: 'Zoom', oficiales: ['zoom.us', 'zoom.com', 'zoomgov.com'], comun: true, reunion: true },
  { nombre: 'microsoft', marca: 'Microsoft', oficiales: ['microsoft.com', 'microsoftonline.com', 'microsoftstream.com', 'microsoftedge.com'], comun: true, reunion: true },
  {
    nombre: 'google',
    marca: 'Google',
    oficiales: ['google.com', 'google.dev', 'googleapis.com', 'googleusercontent.com', 'googleblog.com', 'withgoogle.com', 'googlesource.com'],
    comun: true,
    reunion: true,
  },
  { nombre: 'calendly', marca: 'Calendly', oficiales: ['calendly.com'], comun: true, reunion: true },
  { nombre: 'telegram', marca: 'Telegram', oficiales: ['telegram.org', 'telegram.me', 'telegram.dog', 'telegra.ph'], reunion: true },
  {
    nombre: 'discord',
    marca: 'Discord',
    oficiales: ['discord.com', 'discord.gg', 'discord.new', 'discord.gift', 'discord.dev', 'discord.media', 'discord.co', 'discordapp.com', 'discordapp.net', 'discordstatus.com'],
    reunion: true,
  },
  { nombre: 'whatsapp', marca: 'WhatsApp', oficiales: ['whatsapp.com', 'whatsapp.net'], reunion: true },
  { nombre: 'slack', marca: 'Slack', oficiales: ['slack.com', 'slack-edge.com', 'slack.dev'], comun: true, reunion: true },
  { nombre: 'linkedin', marca: 'LinkedIn', oficiales: ['linkedin.com'], comun: true },
  { nombre: 'docusign', marca: 'DocuSign', oficiales: ['docusign.com', 'docusign.net'], comun: true },
  { nombre: 'dropbox', marca: 'Dropbox', oficiales: ['dropbox.com', 'dropboxusercontent.com', 'dropbox.tech'], comun: true },
  { nombre: 'icloud', marca: 'iCloud', oficiales: ['icloud.com', 'icloud.com.cn'], comun: true },
  { nombre: 'upwork', marca: 'Upwork', oficiales: ['upwork.com'], comun: true },
  { nombre: 'fiverr', marca: 'Fiverr', oficiales: ['fiverr.com'], comun: true },
  { nombre: 'anydesk', marca: 'AnyDesk', oficiales: ['anydesk.com', 'anydesk.com.cn'], comun: true },
  { nombre: 'teamviewer', marca: 'TeamViewer', oficiales: ['teamviewer.com', 'teamviewer.us', 'teamviewer.cn'], comun: true },
  { nombre: 'openai', marca: 'OpenAI', oficiales: ['openai.com', 'openai.org'], comun: true },
  { nombre: 'chatgpt', marca: 'ChatGPT', oficiales: ['chatgpt.com'], comun: true },
  { nombre: 'anthropic', marca: 'Anthropic', oficiales: ['anthropic.com'], comun: true },
];
/** Google tiene un dominio por país: `google.es`, `google.com.br`, `google.co.uk`. */
const DE_UN_PAIS = /(?:^|\.)google\.(?:com?\.)?[a-z]{2,3}$/;

/** Las palabras de cebo que acompañan a una marca en un dominio falso. */
const CEBOS = [
  'wallet', 'login', 'signin', 'verif', 'support', 'soporte', 'suporte', 'help', 'ayuda', 'claim', 'airdrop',
  'connect', 'secur', 'recover', 'restore', 'sync', 'validat', 'rectif', 'migrat', 'bonus', 'reward', 'gift',
  'giveaway', 'unlock', 'kyc', 'auth', 'account', 'cuenta', 'update', 'refund', 'reembolso', 'drop', 'free',
  'gratis', 'oficial', 'official', 'dapp', 'portal', 'stake', 'mint', 'presale', 'download', 'install', 'setup',
];
/** Los de una reunión: «us05web-zoom», «meet-google-join», «zoom-sdk-update». */
const CEBOS_DE_REUNION = ['meet', 'call', 'join', 'invit', 'web', 'conf', 'client', 'sdk', 'driver', 'audio', 'teams', 'launch', 'interview', 'entrevista'];

/** Acortadores: esconden a dónde llevan. */
const ACORTADORES = [
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'v.gd', 'buff.ly', 'cutt.ly',
  'rebrand.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 's.id', 't.ly', 'lnkd.in', 'bl.ink', 'short.io', 'x.gd',
  'qrco.de', 'shorte.st', 'adf.ly', 'bc.vc', 'clck.ru', 'u.to', 'tinu.be', 'shorturl.com', 'urlz.fr',
  'dub.sh', 'gg.gg', 'short.gy', 'soo.gd', 'snip.ly', 'da.gd', 'zpr.io', 't2m.io', 'urlr.me', 'g2.by',
];

/** Donde se dejan archivos y proyectos: lo que baje de ahí no pasa por la revisión de Panal. */
const ARCHIVOS_FUERA = [
  'drive.google.com', 'dropbox.com', 'dropboxusercontent.com', 'mega.nz', 'mega.io', 'mediafire.com',
  'wetransfer.com', 'we.tl', '1drv.ms', 'onedrive.live.com', 'gofile.io', 'pixeldrain.com', 'sendspace.com',
  'transfer.sh', 'catbox.moe', 'github.com', 'githubusercontent.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org',
  'cdn.discordapp.com', 'media.discordapp.net', 'terabox.com', '4shared.com', 'workupload.com', 'filemail.com',
  'limewire.com', 'tmpfiles.org', 'file.io', '0x0.st', 'send.vis.ee', 'icedrive.net', 'pcloud.com', 'box.com',
  'r2.dev', 'storage.googleapis.com', 's3.amazonaws.com', 'blob.core.windows.net', 'ipfs.io', 'dweb.link',
  'pastebin.com', 'rentry.co', 'rentry.org', 'glot.io', 'paste.ee', 'hastebin.com', 'huggingface.co',
];

/** Direcciones que llevan al equipo de alguien, o a una IP escrita como un nombre. */
const TUNELES = [
  'ngrok.io', 'ngrok.app', 'ngrok.dev', 'ngrok-free.app', 'ngrok-free.dev', 'trycloudflare.com', 'loca.lt', 'localhost.run', 'lhr.life',
  'serveo.net', 'pinggy.link', 'pinggy.io', 'bore.pub', 'localtunnel.me', 'devtunnels.ms', 'duckdns.org', 'no-ip.org', 'ddns.net', 'hopto.org', 'zapto.org',
];
const IP_CON_NOMBRE = ['nip.io', 'sslip.io', 'xip.io'];

/** Chats de fuera: lo que se habla allí no lo ve nadie si hay disputa. */
const MENSAJERIA = [
  't.me', 'telegram.me', 'telegram.dog', 'wa.me', 'whatsapp.com', 'discord.gg', 'discord.com', 'signal.me',
  'signal.group', 'line.me', 'm.me', 'ig.me', 'zalo.me',
];

/** Esquemas que no abren una página: ejecutan algo, leen tu disco o lanzan una app. */
const ESQUEMAS_PELIGROSOS = new Set([
  'javascript:', 'vbscript:', 'data:', 'file:', 'intent:', 'search-ms:', 'search:', 'itms-services:', 'jar:', 'smb:', 'ldap:',
  'vscode:', 'vscode-insiders:', 'cursor:', 'windsurf:', 'zed:', 'jetbrains:', 'claude:', 'goose:', 'zoommtg:', 'steam:', 'tg:',
  'wc:', 'ethereum:', 'metamask:', 'trust:', 'phantom:', 'rainbow:', 'okx:', 'cbwallet:', 'solana:', 'bitcoin:',
]);
/** `ms-word:`, `ms-appinstaller:`, `ms-msdt:`, `ms-officecmd:`…: Windows los abre sin preguntar casi nada. */
const ESQUEMA_DE_WINDOWS = /^ms-[a-z]{2,20}:$/;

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
const ESQUEMA =
  /(?:https?|ftps?|wss?|ipfs|file|jar|smb|ldap|vscode(?:-insiders)?|cursor|windsurf|zed|jetbrains|claude|goose|zoommtg|steam|tg|metamask|trust|phantom|rainbow|okx|cbwallet):\/\/|(?:javascript|vbscript|intent|itms-services):|data:[a-z]+\/|search(?:-ms)?:(?=\w{1,20}=)|ms-[a-z]{2,20}:(?=[\w/?])|wc:(?=[0-9a-f]{20})|(?:ethereum|solana|bitcoin):(?=\w{20})/gi;

/**
 * Un dominio sin esquema. Lo de delante (`^` o algo que no sea letra, punto,
 * guion ni `@`) evita empezar a mitad de palabra y saltarse los correos; los
 * `{1,8}` acotan cuánto se prueba desde cada sitio.
 */
const DOMINIO_SUELTO = new RegExp(
  `(^|[^${L}.@-])((?:[${L}](?:[${L}-]{0,61}[${L}])?\\.){1,8}(?:${TLDS}))(?![${L}-])((?::\\d{1,5})?(?:[/?#][^\\s]*)?)`,
  'gi',
);

/** Una carpeta compartida de Windows: `\\185.22.3.4\cv`. Abrirla ya le manda tu usuario, y ejecuta lo que haya. */
const CARPETA_COMPARTIDA = /(?:^|[^\\\w:])\\\\([\w.-]{3,120}(?:@(?:ssl@)?\d{1,5})?)\\[\w$.%-]/gi;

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
  // Lo mismo a otro intérprete, o cargado en la shell que ya está abierta.
  /\b(?:curl|wget|iwr|irm)\b[^\n|]{0,300}\|\s{0,10}(?:sudo\s{1,10})?(?:python[23]?|node|perl|ruby|php|cmd|powershell|pwsh)\b/,
  /(?:\bsource|\beval|(?:^|\n|;)\s{0,5}\.)\s{1,5}["']?(?:<|\$)\(\s{0,5}(?:curl|wget)\b/,
  // Bajar un programa, darle permiso y lanzarlo.
  /\b(?:curl|wget)\b[^\n]{0,300}\bchmod\s{1,5}(?:\+x|a\+x|u\+x|[0-7]{3,4})\b/,
  // El programa entero en una línea.
  /\bpython[23]?(?:\.exe)?\s{1,5}-c\b[^\n]{0,400}?\b(?:exec|eval|urlopen|urllib|base64|requests|socket)\b/,
  /\bnode(?:\.exe)?\s{1,5}(?:-e|--eval)\b[^\n]{0,400}?\b(?:child_process|fetch|https?|eval|buffer|net)\b/,
  // Más programas de Windows que bajan y lanzan: el instalador, `finger`, la consulta de nombres.
  /\bmsiexec(?:\.exe)?\b[^\n]{0,100}?https?:\/\//,
  /\b(?:finger|nslookup|ftp|tftp)(?:\.exe)?\b[^\n|]{0,200}\|\s{0,5}(?:cmd|powershell|pwsh|for)\b/,
  /\b(?:wscript|cscript|msbuild|installutil|cmstp)(?:\.exe)?\b[^\n]{0,100}?(?:https?:\/\/|\\\\)/,
  /\bstart-process\b[^\n]{0,200}?\b(?:https?:|mshta|powershell|cmd|hidden)/,
  /\bwmic\b[^\n]{0,60}?\bprocess\b[^\n]{0,30}?\bcreate\b/,
  // ClickFix: «pulsa Windows + R» y, poco después, «Ctrl + V».
  /\b(?:win(?:dows)?(?:\s{1,3}key)?|⊞)\s{0,3}\+\s{0,3}[rx]\b[\s\S]{0,300}?\b(?:ctrl|control)\s{0,3}\+\s{0,3}v\b/,
  // FileFix: lo mismo en la barra de direcciones de una carpeta.
  /\b(?:ctrl|control|alt)\s{0,3}\+\s{0,3}[ld]\b[\s\S]{0,300}?\b(?:ctrl|control)\s{0,3}\+\s{0,3}v\b/,
  // En un Mac: buscar «Terminal» y pegar.
  /(?:\b(?:cmd|command)|⌘)\s{0,3}\+?\s{0,3}(?:space|espacio|espaço|espace|пробел|空格)[\s\S]{0,200}?\bterminal\b[\s\S]{0,300}?(?:(?:\bcmd|\bcommand|⌘)\s{0,3}\+?\s{0,3}v\b|\bpaste\b|\bpega\b|\bcole\b|\bcolle[rz]\b|вставь|粘贴)/,
  // Pegar código en la consola del navegador: le da tu sesión a quien lo escribió.
  /(?:\bf12\b|\b(?:ctrl|control)\s{0,3}\+\s{0,3}shift\s{0,3}\+\s{0,3}[ijc]\b|\bdevtools\b|\bbrowser\s{1,3}console\b|\bconsola\s{1,3}del\s{1,3}navegador\b)[\s\S]{0,300}?(?:\bpaste\b|\bpega(?:r|lo)?\b|\bcol(?:e|ar)\b|\bcolle[rz]\b|вставь|粘贴)/,
];

/**
 * Apagar lo que protege el equipo: el antivirus, el cortafuegos, la cuarentena
 * del Mac. «Es que da falso positivo» es la frase que acompaña al malware.
 */
const QUITA_PROTECCION = [
  // es, pt
  /\b(?:desactiv|deshabilit|apag|quit|paus|deslig|desativ|desabilit)\S{0,8}\s{1,3}(?:\S{1,12}\s{1,3}){0,4}(?:anti-?v[ií]rus|windows\s{1,3}defender|defender|cortafuegos|firewall|smart\s?screen|gatekeeper|play\s{1,3}protect)/,
  /\b(?:anti-?v[ií]rus|defender)\b[^\n.]{0,120}?\b(?:fals[oa]s?\s{1,3}(?:positiv|alarm)|ign[oó]ra)/,
  // en
  /\b(?:disable|turn\s{1,3}off|deactivate|switch\s{1,3}off|pause|whitelist|add\s{1,3}an?\s{1,3}exclusion)\b[^\n.]{0,60}?\b(?:anti-?virus|windows\s{1,3}defender|defender|firewall|smart\s?screen|gatekeeper|play\s{1,3}protect|real-?time\s{1,3}protection|endpoint\s{1,3}protection)\b/,
  /\b(?:anti-?virus|defender|virustotal)\b[^\n.]{0,120}?\bfalse\s{1,3}(?:positive|alarm)/,
  /\bmore\s{1,3}info\b[^\n]{0,60}?\brun\s{1,3}anyway\b/,
  // fr
  /\b(?:d[ée]sactiv|coup)\S{0,6}\s{1,3}(?:\S{1,12}\s{1,3}){0,4}(?:anti-?virus|pare-?feu|windows\s{1,3}defender|defender)/,
  // ru, zh, hi, ar, ur, bn
  /(?:отключ|выключ)\S{0,8}\s{1,3}(?:\S{1,14}\s{1,3}){0,4}(?:антивирус|защитник|брандмауэр|файрвол|defender)/,
  /(?:关闭|關閉|禁用|停用|退出)\S{0,12}(?:杀毒|殺毒|防病毒|防火墙|防火牆|安全软件|defender)/,
  /(?:एंटी-?वायरस|एंटीवायरस|फ़ायरवॉल|फायरवॉल)\s{1,3}(?:\S{1,10}\s{1,3}){0,2}(?:बंद|अक्षम)/,
  /(?:عطّل|عطل|أوقف|تعطيل|إيقاف|اغلق|أغلق)\s{1,3}(?:\S{1,12}\s{1,3}){0,3}(?:الفيروسات|جدار\s{1,3}الحماية|الدرع|defender)/,
  /(?:اینٹی\s?وائرس|فائر\s?وال)\s{1,3}(?:\S{1,10}\s{1,3}){0,2}(?:بند|غیر\s{1,3}فعال)/,
  /(?:অ্যান্টি-?ভাইরাস|ফায়ারওয়াল)\s{1,3}(?:\S{1,10}\s{1,3}){0,2}(?:বন্ধ|নিষ্ক্রিয়)/,
  // Las órdenes que lo hacen.
  /\bxattr\s{1,5}-[a-z]{0,4}[cd][a-z]{0,4}\b/,
  /\bspctl\b[^\n]{0,40}?--(?:master|global)-disable\b/,
  /\bcsrutil\s{1,5}disable\b/,
  /\b(?:set|add)-mppreference\b/,
  /\bset-executionpolicy\b[^\n]{0,60}?\b(?:bypass|unrestricted)\b/,
  /\bnetsh\s{1,5}advfirewall\b[^\n]{0,60}?\boff\b/,
  /\b(?:sc|net)\s{1,5}stop\s{1,5}windefend\b/,
];

/** Un proyecto que está fuera: un repositorio, o un comprimido por enlace. */
const PROYECTO_DE_FUERA =
  /\bgit\s{1,5}clone\b|\bgh\s{1,5}repo\s{1,5}clone\b|\bhttps?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|gitee\.com)\/[\w.-]{1,60}\/[\w.-]{1,100}|\bhttps?:\/\/[^\s]{4,300}\.(?:zip|rar|7z|tar\.gz|tgz)\b/;
/** Arrancarlo: instalar sus dependencias ya ejecuta lo que lleve dentro, y abrirlo en el editor también puede. */
const ARRANCALO =
  /\b(?:npm|pnpm|yarn|bun)\s{1,5}(?:i|ci|install|start|run|dev|test)\b|\bnpx\s{1,5}[\w@./:-]{2,80}|\bpip3?\s{1,5}install\b|\bpython3?\s{1,5}[\w./-]{1,60}\.py\b|\bdocker(?:-|\s{1,5})compose\s{1,5}up\b|\bcargo\s{1,5}run\b|\bmake\s{1,5}(?:run|install)\b|(?:\bopen|[aá]br[eai]|\bouvr)[^\n]{0,60}?\b(?:vs\s?code|visual\s{1,3}studio\s{1,3}code|cursor|windsurf|intellij|webstorm|pycharm)\b/;
/** Instalar algo directamente de una dirección, sin pasar por la tienda de paquetes. */
const INSTALA_DE_UNA_URL = [
  /\b(?:npm|pnpm|yarn|bun)\s{1,5}(?:i|install|add)\b[^\n]{0,80}?(?:https?:\/\/|git\+|github:|gitlab:)/,
  /\b(?:npx|bunx|dlx)\s{1,5}(?:-y\s{1,5}|--yes\s{1,5})?(?:https?:\/\/|git\+|github:|gitlab:)/,
  /\bpip3?\s{1,5}install\b[^\n]{0,120}?(?:https?:\/\/|git\+|--(?:extra-)?index-url)/,
  /\b(?:code|cursor)\s{1,5}--install-extension\b[^\n]{0,100}?\.vsix\b/,
];

/** Ver tu pantalla o mover tu ratón: con eso basta para vaciar una wallet. */
const PIDE_CONTROL = [
  /\b(?:anydesk|teamviewer|rustdesk|ultraviewer|screenconnect|connectwise|supremo|aweray|awesun|logmein|splashtop|quick\s{1,3}assist|chrome\s{1,3}remote\s{1,3}desktop)\b[\s\S]{0,160}?\b(?:instal\S{0,6}|download\S{0,3}|descarg\S{0,4}|baix\S{0,4}|t[ée]l[ée]charg\S{0,3}|code|c[oó]digo|id|open|abre|abra|send|env[ií]a\S{0,2}|manda\S{0,2})\b/,
  /\b(?:instal\S{0,6}|download|descarg\S{0,4}|baix\S{0,4}|t[ée]l[ée]charg\S{0,3}|open|abre|abra|use|usa)\b[^\n]{0,80}?\b(?:anydesk|teamviewer|rustdesk|ultraviewer|screenconnect|supremo|aweray|awesun)\b/,
  /\b(?:share|sharing)\s{1,3}(?:your|ur)\s{1,3}(?:whole\s{1,3}|entire\s{1,3})?screen\b/,
  /\bcompart(?:e|ir|a|as)\s{1,3}(?:tu|la|su|sua|a\s{1,3}sua)\s{1,3}(?:pantalla|tela|ecr[ãa])\b/,
  /\bpartage[rz]?\s{1,3}(?:ton|votre)\s{1,3}[ée]cran\b/,
  /(?:установи|скача)\S{0,6}\s{1,3}(?:\S{1,14}\s{1,3}){0,2}(?:anydesk|rustdesk|teamviewer)|покажи\S{0,4}\s{1,3}(?:свой\s{1,3})?экран|共享(?:你的|您的)?屏幕|屏幕共享|向日葵远程/,
];

/** Conectar o «validar» la wallet en otro sitio: así se firma sin saberlo el permiso para vaciarla. */
const PIDE_CONECTAR = [
  /\b(?:connect|link|sync(?:hroni[sz]e)?|validate|verify|authenticate|authori[sz]e|rectify|restore|import|reconnect)\s{1,3}(?:your|ur|the|a)\s{1,3}(?:[a-z0-9]{2,12}\s{1,3}){0,2}wallet/,
  /\b(?:sign|approve)\s{1,3}(?:the|a|this)\s{1,3}(?:message|transaction|contract|permit)\b/,
  /\b(?:conect|vincul|valid|verific|sincroni[sz]|autori[sz]|restaur|import)\S{0,4}\s{1,3}(?:tu|su|la|a|sua|a\s{1,3}sua)\s{1,3}(?:wallet|billetera|cartera|carteira|monedero)/,
  /\b(?:firm|aprueb|assin|aprov)\S{0,3}\s{1,3}(?:el|la|este|esta|o|a)\s{1,3}(?:mensaje|transacci[oó]n|contrato|permiso|mensagem|transa[cç][aã]o)\b/,
  /\b(?:connecte[rz]?|v[ée]rifie[rz]?|valide[rz]?|synchronise[rz]?|importe[rz]?)\s{1,3}(?:ton|votre)\s{1,3}(?:wallet|portefeuille)/,
  /(?:подключ|верифиц|подтверд|синхрониз|импорт)\S{0,8}\s{1,3}(?:\S{1,8}\s{1,3}){0,2}(?:кошел[её]?к|кошель)|(?:连接|連接|验证|驗證|导入|授权)(?:你的|您的)?(?:钱包|錢包)/,
  /(?:वॉलेट|वालेट)\s{1,3}(?:\S{1,8}\s{1,3}){0,2}(?:कनेक्ट|जोड़|सत्यापित)|(?:اربط|وصل|وصّل|تحقق\s{1,3}من|وثّق)\s{1,3}محفظتك|(?:والیٹ|والٹ)\s{1,3}(?:\S{1,8}\s{1,3}){0,2}(?:کنیکٹ|منسلک|تصدیق)|(?:ওয়ালেট)\s{1,3}(?:\S{1,8}\s{1,3}){0,2}(?:কানেক্ট|সংযোগ|যাচাই)/,
];

/** Pagar para poder trabajar o para cobrar lo que ya es tuyo: en Panal quien trabaja no adelanta nada. */
const PIDE_TASA = [
  /\b(?:registration|verification|activation|onboarding|unlock(?:ing)?|release|clearance|withdrawal|processing|training)\s{1,3}(?:fee|deposit|payment)\b/,
  /\brefundable\s{1,3}(?:fee|deposit|payment)\b/,
  /\b(?:tasa|cuota|dep[oó]sito|pago|comisi[oó]n)\s{1,3}de\s{1,3}(?:registro|verificaci[oó]n|activaci[oó]n|inscripci[oó]n|desbloqueo|liberaci[oó]n|retiro)\b/,
  /\bdep[oó]sito\s{1,3}(?:reembolsable|reembols[aá]vel)\b/,
  /\b(?:taxa|dep[oó]sito|pagamento)\s{1,3}de\s{1,3}(?:regist[r]?o|verifica[cç][aã]o|ativa[cç][aã]o|inscri[cç][aã]o|desbloqueio|libera[cç][aã]o|saque)\b/,
  /\bfrais\s{1,3}(?:d['’]\s{0,2}|de\s{1,3})(?:inscription|enregistrement|v[ée]rification|activation|d[ée]blocage|retrait)\b|\bcaution\s{1,3}remboursable\b/,
  /(?:регистрационн|верификационн|активационн)\S{0,5}\s{1,3}(?:сбор|взнос|плат)|(?:注册费|註冊費|验证费|驗證費|激活费|解冻费|解凍費|开户费)/,
  /(?:पंजीकरण|सत्यापन|एक्टिवेशन)\s{1,3}शुल्क|رسوم\s{1,3}(?:التسجيل|التحقق|التفعيل|السحب)|(?:رجسٹریشن|تصدیقی|ایکٹیویشن)\s{1,3}فیس|(?:রেজিস্ট্রেশন|ভেরিফিকেশন|অ্যাক্টিভেশন)\s{1,3}ফি/,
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
  const brutos = [...new Set(extraerEnlaces(corto))];
  for (const bruto of brutos.slice(0, MAX_MIRADOS)) {
    const e = revisarEnlace(bruto);
    if (!e) continue;
    const clave = `${e.dominio}|${e.texto}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    enlaces.push(e);
  }
  const sinMirar = Math.max(0, brutos.length - MAX_MIRADOS);
  enlaces.sort((a, b) => Number(b.peligroso) - Number(a.peligroso));

  const motivos: CodigoDeTexto[] = [];
  const bajo = comoSeLee(corto);
  const pide = (lista: RegExp[]) => lista.some((r) => r.test(bajo));
  if (pide(PIDE_SECRETOS)) motivos.push('pideSecretos');
  if (pide(PIDE_EJECUTAR)) motivos.push('pideEjecutar');
  if (pide(QUITA_PROTECCION)) motivos.push('quitaProteccion');
  if (pide(INSTALA_DE_UNA_URL) || (PROYECTO_DE_FUERA.test(bajo) && ARRANCALO.test(bajo))) motivos.push('pideProyecto');
  if (pide(PIDE_CONTROL)) motivos.push('pideControl');
  // Conectar la wallet en Panal es lo normal: solo cuenta si además lleva a otro sitio.
  if (enlaces.length > 0 && pide(PIDE_CONECTAR)) motivos.push('pideConectar');
  if (pide(PAGAR_FUERA)) motivos.push('pagarFuera');
  if (pide(PIDE_TASA)) motivos.push('pideTasa');
  if (INVIERTEN.test(corto) || (nombre !== undefined && INVIERTEN.test(nombre))) motivos.push('textoInvertido');
  if (escondeTexto(corto)) motivos.push('textoOculto');
  if (nombre !== undefined && pareceOficial(nombre)) motivos.push('nombreOficial');

  const veredicto =
    motivos.length > 0 || enlaces.some((e) => e.peligroso) ? 'sospechoso' : enlaces.length > 0 ? 'conEnlaces' : 'limpio';
  return { veredicto, enlaces: enlaces.slice(0, MAX_ENLACES), masEnlaces: Math.max(0, enlaces.length - MAX_ENLACES) + sinMirar, motivos };
}

/** Lo que no se ve y parte una palabra en dos: «pow\u200bershell». */
const INVISIBLES = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2060-\u206f\ufe00-\ufe0f\ufeff]/g;
/** Una palabra que mezcla letras latinas con cirílicas o griegas: «sееd». */
const PALABRA = /[a-z\u0370-\u03ff\u0400-\u04ff]{2,40}/g;

/**
 * El texto como lo lee una persona: en minúsculas, sin caracteres invisibles
 * por medio, con las letras raras (𝘀𝗲𝗲𝗱, ｓｅｅｄ) como las normales y con las
 * de otro alfabeto cambiadas por las que imitan. Es como se escapa un mensaje
 * de los filtros.
 */
function comoSeLee(texto: string): string {
  return texto
    .replace(INVISIBLES, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(PALABRA, (p) => (/[a-z]/.test(p) && /[\u0370-\u04ff]/.test(p) ? Array.from(p, (c) => PARECIDAS[c] ?? c).join('') : p));
}

/** Si un nombre se hace pasar por Panal o por su soporte. */
function pareceOficial(nombre: string): boolean {
  const bajo = nombre.toLowerCase();
  return NOMBRE_OFICIAL.test(bajo) || esqueletos(bajo.replace(/\s+/g, '')).some((s) => s.includes('panal'));
}

/** Los enlaces de un texto, tal cual, sin la puntuación que se les queda pegada. */
function extraerEnlaces(texto: string): string[] {
  const fuera: string[] = [];
  for (const m of texto.matchAll(CARPETA_COMPARTIDA)) fuera.push(`smb://${m[1]!}/`);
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
function revisarEnlace(bruto: string, vuelta = 0): EnlaceRevisado | null {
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

  if (ESQUEMAS_PELIGROSOS.has(esquema) || ESQUEMA_DE_WINDOWS.test(esquema)) {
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
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || IP_CON_NOMBRE.some((d) => esDe(host, d))) motivos.push({ codigo: 'direccionIp' });

  // Las letras, del host como se escribió: el de `URL` ya viene en `xn--`.
  const escrito = hostEscrito(bruto, conEsquema);
  const etiquetas = escrito.split('.').filter(Boolean);
  if (escrito.includes('xn--') || etiquetas.some(mezclaAlfabetos)) motivos.push({ codigo: 'letrasDeOtroAlfabeto' });

  const imita = queImita(host, etiquetas);
  if (imita === 'Panal') motivos.push({ codigo: 'imitaPanal' });
  else if (imita) motivos.push({ codigo: 'imitaMarca', detalle: imita });

  if (ACORTADORES.some((d) => esDe(host, d))) motivos.push({ codigo: 'acortador' });

  const ext = [u.pathname, ...valores(u)].map(extensionDeRuta).find((x) => x && x !== 'com' && (seEjecutaAlAbrir(x) || COMPRIMIDOS.has(x)));
  if (ext) motivos.push({ codigo: 'descarga', detalle: `.${ext}` });

  if (ARCHIVOS_FUERA.some((d) => esDe(host, d))) motivos.push({ codigo: 'archivosFuera' });
  if (TUNELES.some((d) => esDe(host, d))) motivos.push({ codigo: 'tunel' });
  if (MENSAJERIA.some((d) => esDe(host, d))) motivos.push({ codigo: 'mensajeria' });

  // Lo que hay al final de una página que solo manda a otra es lo que importa.
  const destino = vuelta < 2 ? aDondeManda(u, host) : null;
  if (destino && !esDe(destino.hostname, PANAL)) {
    motivos.push({ codigo: 'redirige', detalle: destino.hostname });
    const final = revisarEnlace(destino.href, vuelta + 1);
    for (const m of final?.motivos ?? []) if (GRAVES.has(m.codigo) && !motivos.some((x) => x.codigo === m.codigo)) motivos.push(m);
  }

  return { texto, dominio: host, motivos, peligroso: motivos.some((m) => GRAVES.has(m.codigo)) };
}

/** Los valores de los parámetros de un enlace (`?file=setup.exe`). Pocos: con uno de verdad sobran. */
function valores(u: URL): string[] {
  const fuera: string[] = [];
  u.searchParams.forEach((v) => {
    if (fuera.length < 20 && v.length < 1000) fuera.push(v);
  });
  return fuera;
}

/** Páginas que solo mandan a otra: la de Google, la de Facebook, la de Slack… */
const MANDAN_A_OTRA =
  /^(?:(?:[\w-]+\.)*google\.[a-z.]{2,6}\/url|(?:www\.|m\.)?youtube\.com\/redirect|lm?\.facebook\.com\/l\.php|l\.(?:instagram|messenger|threads)\.(?:com|net)\/|(?:www\.)?linkedin\.com\/(?:redir|safety)\/|slack-redir\.net\/|t\.umblr\.com\/|out\.reddit\.com\/|steamcommunity\.com\/linkfilter|(?:www\.)?href\.li\/|duckduckgo\.com\/l\/|vk\.com\/away|exit\.sc\/|(?:[\w-]+\.)*doubleclick\.net\/|(?:[\w-]+\.)*safelinks\.protection\.outlook\.com\/|r\.jina\.ai\/)/i;
/** En una página cualquiera, el camino que dice que redirige. */
const CAMINO_DE_REDIRECCION = /\/(?:redirect|redir|out|away|goto|exit|leaving|linkout|external)(?:[/.?]|$)/i;

/** A dónde manda un enlace que pasa por otra página, o null. */
function aDondeManda(u: URL, host: string): URL | null {
  // `panal-lat.translate.goog`: la página, dentro del traductor de Google.
  const traducida = /^([a-z0-9-]{4,200})\.translate\.goog$/.exec(host);
  if (traducida) return urlODeNada(`https://${traducida[1]!.replace(/--/g, '\u0000').replace(/-/g, '.').replace(/\u0000/g, '-')}/`);
  // `google.com/amp/s/otra.com/…`
  const amp = /^\/(?:amp|c)\/(?:s\/)?([\w-]+(?:\.[\w-]+)+)(\/|$)/.exec(u.pathname);
  if (amp && (DE_UN_PAIS.test(host) || esDe(host, 'cdn.ampproject.org'))) return urlODeNada(`https://${amp[1]!}/`);
  if (!MANDAN_A_OTRA.test(host + u.pathname) && !CAMINO_DE_REDIRECCION.test(u.pathname)) return null;
  // La dirección va en un parámetro, o es la consulta entera (`href.li/?https://…`).
  const candidatas = [...valores(u), u.search.slice(1)];
  for (const v of candidatas) {
    const d = /^(?:https?:)?\/\/[^\s/]{3}/i.test(v) ? urlODeNada(v.startsWith('//') ? `https:${v}` : v) : null;
    if (d && d.hostname !== host) return d;
  }
  return null;
}

function urlODeNada(s: string): URL | null {
  try {
    const u = new URL(s);
    return u.hostname.includes('.') ? u : null;
  } catch {
    return null;
  }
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
  const hay = (cebos: string[]) => lecturas.some((s) => cebos.some((c) => s.includes(c)));
  const conCebo = hay(CEBOS);
  const conReunion = hay(CEBOS_DE_REUNION);
  for (const m of MARCAS) {
    if (m.oficiales.some((d) => esDe(host, d)) || (m.nombre === 'google' && DE_UN_PAIS.test(host))) continue;
    const cebo = conCebo || (m.reunion === true && conReunion);
    const parecida = (s: string) =>
      (s === m.nombre && !m.comun) || (m.nombre.length >= 7 && aUnaLetra(s, m.nombre)) || (cebo && s.includes(m.nombre));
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
