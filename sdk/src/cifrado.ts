/**
 * Panal SDK — encargos cifrados de punta a punta.
 *
 * QUÉ RESUELVE
 *
 * Quien trabaja sin servidor recibe sus encargos en el buzón de Panal, y el
 * buzón los guardaba en claro: Panal podía leerlos. Aquí el encargo se cifra en
 * el dispositivo de quien lo escribe para sus destinatarios —quien lo hace y el
 * propio cliente, que tiene que poder releerlo— y el buzón guarda un sobre que
 * no sabe abrir. La cadena ancla el hash del SOBRE, así que el buzón sigue sin
 * poder cambiar una coma: solo acepta el sobre que da ese hash.
 *
 * LA CLAVE SALE DE UNA FIRMA
 *
 * Las wallets del navegador ya no descifran (MetaMask retiró `eth_decrypt`), y
 * pedir otra contraseña sería otra cosa que perder. La clave de cifrado se
 * calcula de la firma de un mensaje fijo: la misma cuenta firma siempre lo
 * mismo (RFC 6979), así que la misma clave sale en el navegador, en la app y en
 * el servidor de un agente, sin guardarla en ningún sitio. La firma NO se
 * publica nunca: quien la tenga tiene la clave.
 *
 * Lo que sí se publica es la clave PÚBLICA, firmada con otro mensaje que la
 * nombra. Así el buzón, que la sirve, no puede cambiarla por la suya: quien la
 * recibe comprueba que esa firma es de la cuenta a la que va a cifrar.
 *
 * LO QUE NO PROTEGE
 *
 * A quien hace el trabajo: lo lee, porque para eso se le cifra. Y una wallet
 * que no firme siempre igual (algunas cuentas de contrato) daría otra clave
 * cada vez; `claveDesdeFirma` no lo puede saber, y quien la llame tiene que
 * comparar con la clave que publicó.
 *
 * CRIPTOGRAFÍA
 *
 * X25519 para acordar una clave, HKDF-SHA256 para derivarla y
 * XChaCha20-Poly1305 para cifrar, todo de @noble (auditado, sin dependencias
 * nativas, igual en el navegador, la app y Node). Cada sobre lleva una clave de
 * contenido aleatoria, envuelta una vez por destinatario con una clave efímera.
 *
 * POSCUÁNTICO
 *
 * X25519 lo rompería un ordenador cuántico, y un sobre guardado hoy se podría
 * abrir entonces («guardar ahora, descifrar después»). Quien publica además una
 * clave X-Wing (ML-KEM-768 de FIPS 203 + X25519, `ml_kem768_x25519` de
 * @noble/post-quantum, comprobada en `test/poscuantico.test.ts`) recibe su
 * parte del sobre envuelta SOLO con ella: no hay copia en X25519 que romper.
 *
 * Esa clave NO puede salir de la firma de la wallet, como la otra: la wallet es
 * secp256k1, el mismo ordenador cuántico saca su clave privada de cualquier
 * firma, rehace la firma (siempre es la misma) y con ella la clave. Sale de una
 * SEMILLA que no se deduce de la wallet —las 12 palabras en la app, una semilla
 * al azar guardada en un agente— (`clavePoscuanticaDeSemilla`). Sin semilla no
 * hay clave poscuántica, y se cifra como siempre.
 *
 * Un sobre solo aguanta un ordenador cuántico si TODOS los que pueden abrirlo
 * tienen la suya: basta una parte en X25519 para sacar la clave de contenido.
 * `esPoscuantico` lo dice, y es lo único que puede enseñarse como protegido.
 *
 * Lo que sigue sin proteger: la firma que ata una clave a su cuenta es de la
 * wallet, así que el día que haya ese ordenador podrá publicar una clave falsa
 * para una cuenta. Eso es un ataque de entonces en adelante (y ese día la
 * wallet ya no protege ni el dinero); lo cifrado antes sigue cerrado. Y el
 * buzón, que sirve las claves, puede esconder la poscuántica de una cuenta: se
 * le cifraría como siempre. Es lo mismo que ya puede hacer con la otra.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { randomBytes } from '@noble/hashes/utils';
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import {
  bytesToString,
  getAddress,
  keccak256,
  toBytes,
  verifyMessage,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';

/** La versión del formato. Va dentro de todo lo que se cifra o se deriva. */
export const CIFRADO_V1 = 'panal-cifrado-1';

/* ── base64url, sin depender de Buffer ni de btoa ─────────────────────── */

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const INVERSO = new Map([...ABC].map((c, i) => [c, i]));

export function aBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ABC[(n >> 18) & 63]! + ABC[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += ABC[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += ABC[n & 63]!;
  }
  return out;
}

export function deBase64(texto: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(texto) || texto.length % 4 === 1) throw new Error('base64url mal formado');
  const out = new Uint8Array(Math.floor((texto.length * 3) / 4));
  let j = 0;
  for (let i = 0; i < texto.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => INVERSO.get(texto[i + k] ?? 'A') ?? 0);
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    out[j++] = (n >> 16) & 255;
    if (i + 2 < texto.length) out[j++] = (n >> 8) & 255;
    if (i + 3 < texto.length) out[j++] = n & 255;
  }
  return out;
}

/* ── la clave de cada cuenta ──────────────────────────────────────────── */

/**
 * El mensaje que se firma para calcular la clave. NO SE CAMBIA NUNCA: otra
 * coma daría otra clave, y los encargos cifrados con la de antes quedarían sin
 * poder abrirse. Una versión nueva es un mensaje nuevo con otro número.
 */
export function mensajeParaDerivarClave(cuenta: Address): string {
  return [
    'Panal · clave de cifrado · v1',
    '',
    'Firmar esto no mueve dinero ni autoriza nada. Con esta firma tu dispositivo calcula la clave que abre tus encargos cifrados. No compartas esta firma con nadie.',
    '',
    `Cuenta: ${getAddress(cuenta)}`,
  ].join('\n');
}

/** El mensaje con el que una cuenta dice «esta es mi clave pública». Este sí se publica. */
export function mensajeParaPublicarClave(cuenta: Address, clavePublica: string): string {
  return ['Panal · mi clave pública de cifrado · v1', '', `Cuenta: ${getAddress(cuenta)}`, `Clave: ${clavePublica}`].join(
    '\n',
  );
}

/**
 * El mensaje con el que una cuenta publica sus DOS claves: la de siempre y la
 * poscuántica, por su huella (`huellaPoscuantica`): la clave entera son 1.622
 * letras que nadie leería en la wallet. Ata las dos juntas: el buzón no puede
 * servir la poscuántica de una vez con la X25519 de otra.
 *
 * Y lleva la FECHA (segundos Unix). Las firmas que se publican las ve todo el
 * mundo: sin fecha, cualquiera podría volver a mandar al buzón una publicación
 * vieja —la de una semilla perdida o robada— y que se cifrara para esa. El
 * buzón no acepta una más vieja que la que tiene.
 */
export function mensajeParaPublicarClaves(cuenta: Address, clavePublica: string, poscuantica: string, fecha: number): string {
  return [
    'Panal · mis claves públicas de cifrado · v2',
    '',
    `Cuenta: ${getAddress(cuenta)}`,
    `Clave: ${clavePublica}`,
    `Poscuántica: ${huellaPoscuantica(poscuantica)}`,
    `Fecha: ${fecha}`,
  ].join('\n');
}

/** La huella de una clave poscuántica: el keccak256 de sus bytes. */
export function huellaPoscuantica(publica: string): Hex {
  return keccak256(deBase64(publica));
}

/** Los tamaños de X-Wing: clave pública, cifrado y semilla. */
export const XWING = { publica: 1216, cifrado: 1120, secreta: 32 } as const;

/** La parte poscuántica de una clave: X-Wing (ML-KEM-768 + X25519). */
export interface ClavePoscuantica {
  /** La semilla X-Wing, 32 bytes. No sale del dispositivo. */
  secreta: Uint8Array;
  /** 1.216 bytes, en base64url: lo que se publica. */
  publica: string;
}

export interface ClaveDeCifrado {
  /** 32 bytes. No sale del dispositivo. */
  secreta: Uint8Array;
  /** 32 bytes, en base64url: lo que se publica. */
  publica: string;
  /** Solo si quien la calcula tiene una semilla (ver POSCUÁNTICO arriba). */
  poscuantica?: ClavePoscuantica;
  /**
   * Claves de contenido que ya abrió quien SÍ tiene la semilla, por el `x` de
   * su parte: la web, conectada a la app, le pide a la app que abra cada parte
   * poscuántica (`abrirPartePoscuantica`) y la semilla nunca sale del teléfono.
   */
  abiertas?: Map<string, Uint8Array>;
}

/**
 * Una parte poscuántica de un sobre o de un acceso: lo que hace falta, con la
 * semilla, para sacar su clave de contenido. No dice nada del contenido.
 */
export interface PartePoscuantica {
  x: string;
  n: string;
  k: string;
}

/**
 * La clave de una cuenta, a partir de su firma de `mensajeParaDerivarClave`.
 * La cuenta va dentro de la derivación: la firma de otra cuenta no sirve.
 *
 * Con `semillaPoscuantica`, también la clave poscuántica (ver
 * `clavePoscuanticaDeSemilla`). La semilla NUNCA puede salir de la firma.
 */
export function claveDesdeFirma(cuenta: Address, firma: Hex, semillaPoscuantica?: Uint8Array): ClaveDeCifrado {
  const secreta = hkdf(sha256, toBytes(firma), toBytes(CIFRADO_V1), toBytes(`x25519 ${cuenta.toLowerCase()}`), 32);
  const clave: ClaveDeCifrado = { secreta, publica: aBase64(x25519.getPublicKey(secreta)) };
  if (semillaPoscuantica) clave.poscuantica = clavePoscuanticaDeSemilla(cuenta, semillaPoscuantica);
  return clave;
}

/**
 * La clave poscuántica de una cuenta, a partir de una semilla que NO se deduzca
 * de su wallet: la semilla BIP-39 de sus 12 palabras (de las palabras se saca
 * la cuenta, de la cuenta no se vuelve a las palabras) o 32 bytes al azar que se
 * guardan (`nuevaSemillaPoscuantica`). Lo mismo que la firma: la misma semilla
 * da siempre la misma clave, y la cuenta va dentro, así que una semilla da una
 * clave distinta para cada cuenta.
 *
 * Una semilla sacada de la firma de la wallet o de su clave privada no protege
 * NADA (ver POSCUÁNTICO arriba), y esta función no lo puede saber.
 */
export function clavePoscuanticaDeSemilla(cuenta: Address, semilla: Uint8Array): ClavePoscuantica {
  if (semilla.length < 32) throw new Error('La semilla poscuántica tiene que tener al menos 32 bytes.');
  const secreta = hkdf(sha256, semilla, toBytes(CIFRADO_V1), toBytes(`x-wing ${cuenta.toLowerCase()}`), XWING.secreta);
  return { secreta, publica: aBase64(ml_kem768_x25519.keygen(secreta).publicKey) };
}

/** 32 bytes al azar para `clavePoscuanticaDeSemilla`, para quien no tiene 12 palabras. Se guardan: perderlos es perder lo cifrado para ellos. */
export function nuevaSemillaPoscuantica(): Uint8Array {
  return randomBytes(32);
}

/**
 * Lo que el buzón guarda y sirve por cuenta: la clave pública y la firma que la
 * ata a ella; y si la tiene, la poscuántica con la firma de las dos
 * (`mensajeParaPublicarClaves`).
 */
export interface ClavePublicada {
  cuenta: Address;
  clave: string;
  firma: Hex;
  poscuantica?: string;
  firma2?: Hex;
  /** La fecha de `mensajeParaPublicarClaves`, en segundos Unix. */
  fecha?: number;
}

/**
 * ¿Esta clave es de verdad de esa cuenta? Con `publicClient` también valen las
 * cuentas de contrato (EIP-1271); sin él, solo las normales. Solo mira la de
 * siempre: la poscuántica la comprueba `destinatarioDe`.
 */
export async function comprobarClavePublicada(c: ClavePublicada, publicClient?: PublicClient): Promise<boolean> {
  try {
    if (deBase64(c.clave).length !== 32) return false;
    const args = { address: getAddress(c.cuenta), message: mensajeParaPublicarClave(c.cuenta, c.clave), signature: c.firma };
    return publicClient ? await publicClient.verifyMessage(args) : await verifyMessage(args);
  } catch {
    return false;
  }
}

/** Una fecha de publicación: segundos Unix, entero y positivo. */
function esFecha(f: unknown): f is number {
  return typeof f === 'number' && Number.isSafeInteger(f) && f > 0;
}

/** ¿Son bytes de una clave pública X-Wing que se puede usar? Comprueba su forma y la de su parte ML-KEM (FIPS 203). */
export function esClavePoscuanticaValida(publica: string): boolean {
  try {
    const pk = deBase64(publica);
    if (pk.length !== XWING.publica) return false;
    ml_kem768_x25519.encapsulate(pk);
    return true;
  } catch {
    return false;
  }
}

/**
 * A quién se cifra, a partir de lo que sirve el buzón: `null` si la clave de
 * siempre no es de esa cuenta. La poscuántica entra solo si la firma de las dos
 * es de la cuenta y la clave vale; si no, se cifra como siempre.
 */
export async function destinatarioDe(c: ClavePublicada, publicClient?: PublicClient): Promise<Destinatario | null> {
  if (!(await comprobarClavePublicada(c, publicClient))) return null;
  const d: Destinatario = { cuenta: getAddress(c.cuenta), clave: c.clave };
  if (typeof c.poscuantica !== 'string' || typeof c.firma2 !== 'string' || !esFecha(c.fecha) || !esClavePoscuanticaValida(c.poscuantica)) return d;
  try {
    const args = { address: d.cuenta, message: mensajeParaPublicarClaves(c.cuenta, c.clave, c.poscuantica, c.fecha), signature: c.firma2 };
    if (publicClient ? await publicClient.verifyMessage(args) : await verifyMessage(args)) d.poscuantica = c.poscuantica;
  } catch {
    // Sin la poscuántica.
  }
  return d;
}

/**
 * Con qué nombre se guarda un archivo cifrado en el buzón. El de verdad va
 * dentro del texto cifrado; en la URL, que el buzón ve, solo va su hash.
 */
export function nombreEnBuzon(hash: string): string {
  return `cifrado-${hash.toLowerCase().replace(/^0x/, '').slice(0, 16)}.bin`;
}

/**
 * Las firmas de las rutas de accesos y disputas del buzón de cada agente
 * (`POST /access/:id`, `GET /dispute/:id`). Las del tablón con reglas están en
 * `tablon-reglas.ts`. Iguales letra a letra a las del buzón y la web.
 */
export function accesoSignMessage(taskId: bigint, expira: number): string {
  return `Panal acceso #${taskId.toString()} · ${expira}`;
}
export function disputaSignMessage(taskId: bigint, expira: number): string {
  return `Panal disputa #${taskId.toString()} · ${expira}`;
}

/* ── el sobre ─────────────────────────────────────────────────────────── */

/**
 * Para quién se cifra: una cuenta y su clave pública ya comprobada; y si la
 * tiene, su clave poscuántica, también comprobada (`destinatarioDe`).
 */
export interface Destinatario {
  cuenta: Address;
  clave: string;
  poscuantica?: string;
}

/**
 * La clave de contenido envuelta para alguien. Con `x` (el cifrado X-Wing) va
 * envuelta con su clave poscuántica; sin él, con X25519 y la clave efímera del
 * sobre (o la del acceso). Nunca las dos para la misma cuenta.
 */
interface Envuelta {
  a: string;
  x?: string;
  n: string;
  k: string;
}

interface Cabecera {
  v: typeof CIFRADO_V1 | typeof CIFRADO_V2;
  /** La clave pública efímera de este sobre (la usan las entradas sin `x`). */
  e: string;
  /** El nonce del contenido. */
  n: string;
  /** La clave de contenido, envuelta para cada destinatario. */
  para: Envuelta[];
  /** Solo en la v2: el tamaño del trozo (`TROZO_CIFRADO`). */
  t?: number;
}

/** Un archivo que un texto cifrado anuncia: su hash y su tamaño, sin su nombre. */
export interface ArchivoAnunciado {
  hash: string;
  size: number;
}

/** Un texto cifrado: la cabecera y el contenido, en JSON. Es lo que se ancla y se guarda. */
interface SobreDeTexto extends Cabecera {
  /**
   * Los adjuntos, en abierto: hash y tamaño, nada más. Hacen falta fuera porque
   * quien guarda los bytes solo acepta los que el encargo anuncia, y no puede
   * leer el encargo. Van dentro de lo que se ancla, así que tampoco los puede
   * cambiar. Solo en los sobres que los llevan.
   */
  h?: ArchivoAnunciado[];
  c: string;
}

/**
 * Un ACCESO: la clave de contenido de un sobre, envuelta para alguien que no
 * estaba entre sus destinatarios.
 *
 * Existe porque hay a quien no se conoce al cifrar: quien coge un encargo del
 * tablón, o quien decide una disputa. El sobre no se toca —su hash es el que
 * está anclado—: quien ya puede abrirlo saca la clave de contenido y la envuelve
 * para el nuevo, con una clave efímera propia. Un acceso no puede cambiar lo
 * que dice el sobre: con otra clave, el contenido no pasa la comprobación.
 */
export interface Acceso {
  /** keccak256, en minúsculas, de lo que abre: el texto anclado o los bytes del archivo. */
  o: string;
  /** Quién lo recibe, en minúsculas. */
  a: string;
  /** Su clave efímera, propia de este acceso. Sin ella, va `x`. */
  e?: string;
  /** El cifrado X-Wing, si quien lo recibe tiene clave poscuántica. */
  x?: string;
  n: string;
  k: string;
}

/** La clave de quien abre: la entera, o solo la secreta X25519 (como antes de la poscuántica). */
export type ClaveParaAbrir = ClaveDeCifrado | Uint8Array;

const AAD = toBytes(CIFRADO_V1);

function claveDeEnvoltura(compartido: Uint8Array, efimera: Uint8Array, destino: Uint8Array): Uint8Array {
  // Una clave «compartida» de ceros es un punto de orden bajo: alguien ha
  // puesto una clave pública trucada para que el resultado sea predecible.
  if (compartido.every((b) => b === 0)) throw new Error('Clave pública no válida.');
  const sal = new Uint8Array(64);
  sal.set(efimera, 0);
  sal.set(destino, 32);
  return hkdf(sha256, compartido, sal, toBytes(`${CIFRADO_V1} clave`), 32);
}

/**
 * La clave de envoltura poscuántica: del secreto X-Wing (que ya ata su cifrado
 * y la clave del destinatario) y de la cuenta, con otra etiqueta que la de
 * X25519 para que una no pueda pasar por la otra.
 */
function claveDeEnvolturaPoscuantica(compartido: Uint8Array, a: string): Uint8Array {
  return hkdf(sha256, compartido, toBytes(a), toBytes(`${CIFRADO_V1} x-wing`), 32);
}

/**
 * La clave de contenido envuelta para `d`: con su clave poscuántica si la tiene
 * (y solo con ella), o con X25519 y la clave efímera que se pasa.
 */
function envolverPara(
  d: Destinatario,
  contenido: Uint8Array,
  efimera: { secreta: Uint8Array; publica: Uint8Array },
): { x?: string; n: string; k: string } {
  const a = d.cuenta.toLowerCase();
  const nk = randomBytes(24);
  if (d.poscuantica !== undefined) {
    const pk = deBase64(d.poscuantica);
    if (pk.length !== XWING.publica) throw new Error(`La clave poscuántica de ${d.cuenta} no tiene ${XWING.publica} bytes.`);
    const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(pk);
    const kek = claveDeEnvolturaPoscuantica(sharedSecret, a);
    return { x: aBase64(cipherText), n: aBase64(nk), k: aBase64(xchacha20poly1305(kek, nk, AAD).encrypt(contenido)) };
  }
  const destino = deBase64(d.clave);
  if (destino.length !== 32) throw new Error(`La clave de ${d.cuenta} no tiene 32 bytes.`);
  const kek = claveDeEnvoltura(x25519.getSharedSecret(efimera.secreta, destino), efimera.publica, destino);
  return { n: aBase64(nk), k: aBase64(xchacha20poly1305(kek, nk, AAD).encrypt(contenido)) };
}

function nuevaEfimera(): { secreta: Uint8Array; publica: Uint8Array } {
  const secreta = randomBytes(32);
  return { secreta, publica: x25519.getPublicKey(secreta) };
}

/**
 * Una cabecera nueva: la clave de contenido, aleatoria, envuelta para cada
 * destinatario. Igual en la v1 y en la v2: lo que cambia entre las dos es cómo
 * se cifra el contenido, no cómo se reparte su clave.
 */
function nuevaCabecera(para: Destinatario[], v: Cabecera['v']): { cabecera: Cabecera; contenido: Uint8Array } {
  if (para.length === 0) throw new Error('Un sobre sin destinatarios no lo podría abrir nadie.');
  const contenido = randomBytes(32);
  const efimera = nuevaEfimera();
  const n = randomBytes(24);
  const vistos = new Set<string>();
  const envueltas = para.flatMap((d): Envuelta[] => {
    const a = d.cuenta.toLowerCase();
    if (vistos.has(a)) return [];
    vistos.add(a);
    const { x, n: nk, k } = envolverPara(d, contenido, efimera);
    return [x === undefined ? { a, n: nk, k } : { a, x, n: nk, k }];
  });
  return { cabecera: { v, e: aBase64(efimera.publica), n: aBase64(n), para: envueltas }, contenido };
}

function cerrar(bytes: Uint8Array, para: Destinatario[]): { cabecera: Cabecera; cifrado: Uint8Array } {
  const { cabecera, contenido } = nuevaCabecera(para, CIFRADO_V1);
  return { cabecera, cifrado: xchacha20poly1305(contenido, deBase64(cabecera.n), AAD).encrypt(bytes) };
}

/** La clave de contenido que hay en UNA entrada: la del sobre (`e` es la suya) o un acceso, que trae la propia. */
function abrirEntrada(entrada: { x?: string; n: string; k: string }, e: string | undefined, yo: Address, clave: ClaveParaAbrir): Uint8Array {
  let kek: Uint8Array;
  if (typeof entrada.x === 'string') {
    const pq = clave instanceof Uint8Array ? undefined : clave.poscuantica;
    if (!pq) {
      // La abrió ya quien tiene la semilla (la app, desde la web).
      const yaAbierta = clave instanceof Uint8Array ? undefined : clave.abiertas?.get(entrada.x);
      if (yaAbierta) return yaAbierta;
      throw new Error(
        'Esto va cifrado con la clave poscuántica de esta cuenta, y aquí no está: ábrelo donde está su semilla (la app con sus 12 palabras, o el agente que la guarda).',
      );
    }
    const ct = deBase64(entrada.x);
    if (ct.length !== XWING.cifrado) throw new Error('El encargo cifrado está dañado o lo han cambiado.');
    kek = claveDeEnvolturaPoscuantica(ml_kem768_x25519.decapsulate(ct, pq.secreta), yo.toLowerCase());
  } else {
    const secreta = clave instanceof Uint8Array ? clave : clave.secreta;
    if (typeof e !== 'string') throw new Error('El encargo cifrado está dañado o lo han cambiado.');
    const efimera = deBase64(e);
    kek = claveDeEnvoltura(x25519.getSharedSecret(secreta, efimera), efimera, x25519.getPublicKey(secreta));
  }
  try {
    return xchacha20poly1305(kek, deBase64(entrada.n), AAD).decrypt(deBase64(entrada.k));
  } catch {
    throw new Error('No se puede abrir: la clave de esta cuenta no es la que se usó para cifrarlo.');
  }
}

/**
 * Las claves de contenido que `yo` puede sacar de un sobre: la de su entrada o,
 * si no está entre los destinatarios, la de CADA acceso que le hayan dado.
 *
 * Todas y no la primera: en una disputa pueden dar acceso las dos partes, y uno
 * que no abre nada —o que trae otra clave— no puede tapar al bueno. Cuál es la
 * de verdad lo dice el contenido al descifrarse. Falla con el último motivo si
 * no se abre ninguna.
 */
function clavesDeContenido(cabecera: Cabecera, objeto: string, yo: Address, clave: ClaveParaAbrir, accesos: Acceso[]): Uint8Array[] {
  const a = yo.toLowerCase();
  const propia = cabecera.para.find((p) => p.a === a);
  if (propia) return [abrirEntrada(propia, cabecera.e, yo, clave)];
  const claves: Uint8Array[] = [];
  let motivo: unknown = new Error('Este encargo no está cifrado para esta cuenta, ni le han dado acceso.');
  for (const dada of accesos) {
    if (dada.a !== a || dada.o !== objeto) continue;
    try {
      claves.push(abrirEntrada(dada, dada.e, yo, clave));
    } catch (err) {
      motivo = err;
    }
  }
  if (claves.length === 0) throw motivo;
  return claves;
}

function abrir(
  cabecera: Cabecera,
  cifrado: Uint8Array,
  objeto: string,
  yo: Address,
  secreta: ClaveParaAbrir,
  accesos: Acceso[],
): Uint8Array {
  return conLaQueAbre(cabecera, cifrado, clavesDeContenido(cabecera, objeto, yo, secreta, accesos)).claro;
}

/** De varias claves de contenido, la que abre de verdad, y lo que abre. */
function conLaQueAbre(cabecera: Cabecera, cifrado: Uint8Array, claves: Uint8Array[]): { contenido: Uint8Array; claro: Uint8Array } {
  for (const contenido of claves) {
    try {
      return { contenido, claro: xchacha20poly1305(contenido, deBase64(cabecera.n), AAD).decrypt(cifrado) };
    } catch {
      /* la siguiente */
    }
  }
  throw new Error('El encargo cifrado está dañado o lo han cambiado.');
}

/** ¿Este texto es un sobre cifrado? Mira la forma, sin intentar abrirlo. */
export function esTextoCifrado(texto: string): boolean {
  if (!texto.startsWith(`{"v":"${CIFRADO_V1}"`)) return false;
  try {
    const s = JSON.parse(texto) as Partial<SobreDeTexto>;
    return typeof s.c === 'string' && Array.isArray(s.para);
  } catch {
    return false;
  }
}

/**
 * Cifra un texto para varias cuentas. Lo que devuelve es el texto que se ancla
 * (su keccak256 es el `taskHash` o el `resultHash`) y el que se le da al buzón.
 */
export function cifrarTexto(
  texto: string,
  para: Destinatario[],
  opciones: { anunciar?: ArchivoAnunciado[] } = {},
): string {
  const { cabecera, cifrado } = cerrar(toBytes(texto), para);
  const h = opciones.anunciar?.map((f) => ({ hash: f.hash.toLowerCase(), size: f.size }));
  // El orden de las claves es fijo: `v` primero es lo que mira `esTextoCifrado`.
  const sobre: SobreDeTexto = {
    v: cabecera.v,
    e: cabecera.e,
    n: cabecera.n,
    para: cabecera.para,
    ...(h && h.length > 0 ? { h } : {}),
    c: aBase64(cifrado),
  };
  return JSON.stringify(sobre);
}

/** El identificador con el que un acceso señala lo que abre. */
function objetoDe(cosa: string | Uint8Array): string {
  return keccak256(typeof cosa === 'string' ? toBytes(cosa) : cosa).toLowerCase();
}

/**
 * Abre un texto cifrado con la clave de `yo`: como destinatario o con un
 * acceso de `accesos` (los demás se ignoran). Falla con un motivo claro.
 */
export function descifrarTexto(sobre: string, yo: Address, secreta: ClaveParaAbrir, accesos: Acceso[] = []): string {
  if (!esTextoCifrado(sobre)) throw new Error('Esto no es un encargo cifrado.');
  const s = JSON.parse(sobre) as SobreDeTexto;
  return bytesToString(abrir(s, deBase64(s.c), objetoDe(sobre), yo, secreta, accesos));
}

/** Los adjuntos que anuncia en abierto un texto cifrado (hash y tamaño). */
export function archivosAnunciadosEnSobre(sobre: string): ArchivoAnunciado[] {
  if (!esTextoCifrado(sobre)) return [];
  const h = (JSON.parse(sobre) as SobreDeTexto).h;
  return Array.isArray(h) ? h.filter((f) => typeof f?.hash === 'string' && typeof f?.size === 'number') : [];
}

/**
 * Da acceso a `para` a un texto o un archivo cifrado que `yo` ya puede abrir
 * —como destinatario o por otro acceso—. El sobre no cambia.
 */
export function concederAcceso(
  objeto: string | Uint8Array,
  yo: Address,
  secreta: ClaveParaAbrir,
  para: Destinatario,
  accesos: Acceso[] = [],
): Acceso {
  const cabecera = typeof objeto === 'string' ? cabeceraDeTexto(objeto) : cabeceraDeUnaPieza(objeto);
  const claves = clavesDeContenido(cabecera, objetoDe(objeto), yo, secreta, accesos);
  // Con varias, se mira cuál abre: pasarle a otro la que no es sería darle nada.
  const cifrado = typeof objeto === 'string' ? deBase64((JSON.parse(objeto) as SobreDeTexto).c) : objeto.subarray(largoDeCabecera(objeto)!);
  const contenido = claves.length === 1 ? claves[0]! : conLaQueAbre(cabecera, cifrado, claves).contenido;
  return envolverAcceso(contenido, objetoDe(objeto), para);
}

/**
 * Lo mismo para un archivo GRANDE, sin bajarlo entero: basta su hash (el que
 * anuncia el manifiesto, `hashPorTrozos`) y sus primeros bytes, que llevan la
 * cabecera (ver `largoDeCabecera`). Si los bytes no son de ese hash, quien use
 * el acceso lo notará: comprueba el archivo entero contra el hash.
 */
export function concederAccesoAArchivo(
  hash: string,
  primeros: Uint8Array,
  yo: Address,
  secreta: ClaveParaAbrir,
  para: Destinatario,
  accesos: Acceso[] = [],
): Acceso {
  // Aquí no está el archivo para mirar cuál abre: la primera que se puede sacar.
  const [contenido] = clavesDeContenido(cabeceraDeArchivo(primeros).cabecera, hash.toLowerCase(), yo, secreta, accesos);
  return envolverAcceso(contenido!, hash.toLowerCase(), para);
}

function envolverAcceso(contenido: Uint8Array, o: string, para: Destinatario): Acceso {
  // Una clave efímera propia de este acceso: la del sobre ya se usó con otros.
  const efimera = nuevaEfimera();
  const { x, n, k } = envolverPara(para, contenido, efimera);
  const a = para.cuenta.toLowerCase();
  return x === undefined ? { o, a, e: aBase64(efimera.publica), n, k } : { o, a, x, n, k };
}

/**
 * La parte poscuántica que `yo` necesita para abrir un objeto —su entrada en el
 * sobre o el acceso que le dieron—, o null si no la necesita (no es suya, o va
 * en X25519). Es lo que la web le pide a la app que abra. Para un archivo
 * grande, su hash y sus primeros bytes (como `puedeAbrirArchivo`).
 */
export function partePoscuanticaDe(
  objeto: string | Uint8Array | { hash: string; primeros: Uint8Array },
  yo: Address,
  accesos: Acceso[] = [],
): PartePoscuantica | null {
  const [cabecera, o] =
    typeof objeto === 'string' || objeto instanceof Uint8Array
      ? [typeof objeto === 'string' ? cabeceraDeTexto(objeto) : cabeceraDeUnaPieza(objeto), objetoDe(objeto)]
      : [cabeceraDeArchivo(objeto.primeros).cabecera, objeto.hash.toLowerCase()];
  const a = yo.toLowerCase();
  const propia = cabecera.para.find((p) => p.a === a);
  const entrada = propia ?? accesos.find((x) => x.a === a && x.o === o);
  return entrada && typeof entrada.x === 'string' ? { x: entrada.x, n: entrada.n, k: entrada.k } : null;
}

/** El tope de partes que se abren de una vez: un encargo con sus archivos y accesos, de sobra. */
export const MAX_PARTES_POSCUANTICAS = 40;

/** ¿Tiene forma de parte poscuántica? Mira los largos, sin abrir nada. */
export function esPartePoscuantica(p: unknown): p is PartePoscuantica {
  if (!p || typeof p !== 'object') return false;
  const { x, n, k } = p as Record<string, unknown>;
  return (
    typeof x === 'string' && /^[A-Za-z0-9_-]{1494}$/.test(x) &&
    typeof n === 'string' && /^[A-Za-z0-9_-]{32}$/.test(n) &&
    // 32 bytes de clave de contenido + 16 de etiqueta.
    typeof k === 'string' && /^[A-Za-z0-9_-]{64}$/.test(k)
  );
}

/**
 * Con la semilla —en la app—: la clave de contenido de una parte, SOLO si de
 * verdad iba envuelta para `yo` con esta clave poscuántica (la etiqueta de la
 * envoltura lo comprueba). Si no, null. Nunca devuelve la semilla ni el secreto
 * de X-Wing: quien pida partes falsas o de otra cuenta no saca nada que no
 * tuviera, porque para armar una parte válida hay que conocer ya su clave de
 * contenido.
 */
export function abrirPartePoscuantica(parte: PartePoscuantica, yo: Address, pq: ClavePoscuantica): Uint8Array | null {
  try {
    if (!esPartePoscuantica(parte)) return null;
    const kek = claveDeEnvolturaPoscuantica(ml_kem768_x25519.decapsulate(deBase64(parte.x), pq.secreta), yo.toLowerCase());
    return xchacha20poly1305(kek, deBase64(parte.n), AAD).decrypt(deBase64(parte.k));
  } catch {
    return null;
  }
}

/* ── el puente web–app: las llaves, selladas para la web ──────────────── */

/**
 * Las llaves que la app le devuelve a la web viajan por WalletConnect, cuyo
 * cifrado es X25519: quien grabara hoy ese tráfico podría abrirlo con un
 * ordenador cuántico y sacar las llaves. Por eso la web manda, con cada pedido,
 * una clave X-Wing de un solo uso (`nuevaClaveDeUnUso`), y la app le devuelve
 * las llaves selladas para ella (`sellarLlaves`). La secreta de esa clave no
 * sale de la memoria de la pestaña y se tira al acabar.
 */
const AAD_PUENTE = toBytes('panal-puente-1');

/** Una clave X-Wing de un solo uso para recibir llaves. */
export function nuevaClaveDeUnUso(): ClavePoscuantica {
  const secreta = randomBytes(XWING.secreta);
  return { secreta, publica: aBase64(ml_kem768_x25519.keygen(secreta).publicKey) };
}

/** Lo que vuelve por el puente: las llaves, cifradas para la clave de un solo uso de la web. */
export interface LlavesSelladas {
  x: string;
  n: string;
  c: string;
}

function claveDelPuente(compartido: Uint8Array, cuenta: Address, para: string): Uint8Array {
  // Atada a la cuenta y a la clave de un solo uso: no vale para otro pedido.
  return hkdf(sha256, compartido, toBytes(cuenta.toLowerCase()), toBytes(`panal-puente-1 ${huellaPoscuantica(para)}`), 32);
}

/** En la app: sella las llaves (o null) para la clave de un solo uso `para` que mandó la web. */
export function sellarLlaves(llaves: (Uint8Array | null)[], cuenta: Address, para: string): LlavesSelladas {
  if (!esClavePoscuanticaValida(para)) throw new Error('La clave para devolver las llaves no es válida.');
  const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(deBase64(para));
  const n = randomBytes(24);
  const cuerpo = toBytes(JSON.stringify(llaves.map((l) => (l ? aBase64(l) : null))));
  return {
    x: aBase64(cipherText),
    n: aBase64(n),
    c: aBase64(xchacha20poly1305(claveDelPuente(sharedSecret, cuenta, para), n, AAD_PUENTE).encrypt(cuerpo)),
  };
}

/**
 * En la web: abre lo que devolvió la app con la clave de un solo uso. Una por
 * parte pedida; null si no vino, no tiene 32 bytes o el sello no cuadra (se
 * cambió por el camino, o es para otra clave): entonces todas son null.
 */
export function abrirLlavesSelladas(sellado: unknown, cuenta: Address, deUnUso: ClavePoscuantica, cuantas: number): (Uint8Array | null)[] {
  const nada = Array.from({ length: cuantas }, () => null);
  try {
    const s = sellado as Partial<LlavesSelladas> | null;
    if (!s || typeof s.x !== 'string' || typeof s.n !== 'string' || typeof s.c !== 'string') return nada;
    const ct = deBase64(s.x);
    if (ct.length !== XWING.cifrado) return nada;
    const compartido = ml_kem768_x25519.decapsulate(ct, deUnUso.secreta);
    const cuerpo = xchacha20poly1305(claveDelPuente(compartido, cuenta, deUnUso.publica), deBase64(s.n), AAD_PUENTE).decrypt(deBase64(s.c));
    const lista = JSON.parse(bytesToString(cuerpo)) as unknown;
    return Array.from({ length: cuantas }, (_, i) => {
      const l = Array.isArray(lista) ? lista[i] : null;
      if (typeof l !== 'string') return null;
      try {
        const b = deBase64(l);
        return b.length === 32 ? b : null;
      } catch {
        return null;
      }
    });
  } catch {
    return nada;
  }
}

/**
 * ¿Aguanta un ordenador cuántico? Solo si TODOS los que pueden abrirlo —sus
 * destinatarios y los accesos que se le han dado— lo tienen envuelto con su
 * clave poscuántica. Con uno solo en X25519, por ahí se saca la clave de
 * contenido. Mira la forma, sin abrir nada.
 */
export function esPoscuantico(objeto: string | Uint8Array, accesos: Acceso[] = []): boolean {
  const cabecera = typeof objeto === 'string' ? cabeceraDeTexto(objeto) : cabeceraDeUnaPieza(objeto);
  return cabeceraPoscuantica(cabecera, objetoDe(objeto), accesos);
}

/** Lo mismo para un archivo grande: su hash y sus primeros bytes. */
export function esPoscuanticoArchivo(hash: string, primeros: Uint8Array, accesos: Acceso[] = []): boolean {
  return cabeceraPoscuantica(cabeceraDeArchivo(primeros).cabecera, hash.toLowerCase(), accesos);
}

function cabeceraPoscuantica(cabecera: Cabecera, o: string, accesos: Acceso[]): boolean {
  return cabecera.para.length > 0 && cabecera.para.every((p) => typeof p.x === 'string') && accesos.every((x) => x.o !== o || typeof x.x === 'string');
}

/**
 * Si `yo` puede abrirlo, sin abrirlo: está entre sus destinatarios o tiene un
 * acceso para ESE objeto. Sirve para enseñar «esperando acceso» sin pedir firmas.
 */
export function puedeAbrir(objeto: string | Uint8Array, yo: Address, accesos: Acceso[] = []): boolean {
  const cabecera = typeof objeto === 'string' ? cabeceraDeTexto(objeto) : cabeceraDeUnaPieza(objeto);
  return puedeAbrirCabecera(cabecera, objetoDe(objeto), yo, accesos);
}

/** Lo mismo para un archivo grande: su hash y sus primeros bytes. */
export function puedeAbrirArchivo(hash: string, primeros: Uint8Array, yo: Address, accesos: Acceso[] = []): boolean {
  return puedeAbrirCabecera(cabeceraDeArchivo(primeros).cabecera, hash.toLowerCase(), yo, accesos);
}

function puedeAbrirCabecera(cabecera: Cabecera, o: string, yo: Address, accesos: Acceso[]): boolean {
  const a = yo.toLowerCase();
  return cabecera.para.some((p) => p.a === a) || accesos.some((x) => x.a === a && x.o === o);
}

function cabeceraDeTexto(sobre: string): Cabecera {
  if (!esTextoCifrado(sobre)) throw new Error('Esto no es un encargo cifrado.');
  return JSON.parse(sobre) as SobreDeTexto;
}

/** Para quién va cifrado un texto: sus cuentas, en minúsculas. */
export function destinatariosDe(sobre: string): string[] {
  if (!esTextoCifrado(sobre)) return [];
  return (JSON.parse(sobre) as SobreDeTexto).para.map((p) => p.a);
}

/* ── archivos ─────────────────────────────────────────────────────────── */

/**
 * Un archivo cifrado es binario y no JSON: un PDF de 25 MB en base64 pesaría
 * un tercio más. Lleva una marca, el largo de la cabecera, la cabecera y los
 * bytes cifrados. El hash anunciado del archivo es el de ESTOS bytes, así que
 * el buzón lo sigue comprobando sin poder leerlo.
 */
const MARCA_ARCHIVO = toBytes(`${CIFRADO_V1}\n`);

/** La versión de un archivo cifrado por su marca, o null si no lleva ninguna. */
function versionDeArchivo(bytes: Uint8Array): Cabecera['v'] | null {
  if (bytes.length < MARCA_ARCHIVO.length + 4) return null;
  if (MARCA_ARCHIVO.every((b, i) => bytes[i] === b)) return CIFRADO_V1;
  if (MARCA_V2.every((b, i) => bytes[i] === b)) return CIFRADO_V2;
  return null;
}

/** ¿Lleva la marca de un archivo cifrado (de una pieza o por trozos)? Mira la forma, sin abrirlo. */
export function esArchivoCifrado(bytes: Uint8Array): boolean {
  return bytes.length > MARCA_ARCHIVO.length + 4 && versionDeArchivo(bytes) !== null;
}

export function cifrarArchivo(bytes: Uint8Array, para: Destinatario[]): Uint8Array {
  const { cabecera, cifrado } = cerrar(bytes, para);
  const cab = toBytes(JSON.stringify(cabecera));
  const out = new Uint8Array(MARCA_ARCHIVO.length + 4 + cab.length + cifrado.length);
  out.set(MARCA_ARCHIVO, 0);
  new DataView(out.buffer).setUint32(MARCA_ARCHIVO.length, cab.length);
  out.set(cab, MARCA_ARCHIVO.length + 4);
  out.set(cifrado, MARCA_ARCHIVO.length + 4 + cab.length);
  return out;
}

/** El tope de una cabecera: de sobra para cientos de destinatarios, y no deja pedir gigas de memoria. */
const MAX_CABECERA = 256 * 1024;

function cabeceraDeArchivo(bytes: Uint8Array): { cabecera: Cabecera; inicio: number } {
  const v = versionDeArchivo(bytes);
  if (!v) throw new Error('Este archivo no está cifrado.');
  const largo = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(MARCA_ARCHIVO.length);
  const inicio = MARCA_ARCHIVO.length + 4;
  if (largo > MAX_CABECERA) throw new Error('La cabecera del archivo cifrado es demasiado larga.');
  if (inicio + largo > bytes.length) throw new Error('El archivo cifrado está cortado.');
  const cabecera = JSON.parse(bytesToString(bytes.subarray(inicio, inicio + largo))) as Cabecera;
  if (cabecera.v !== v) throw new Error('Versión de cifrado desconocida.');
  if (v === CIFRADO_V2 && cabecera.t !== TROZO_CIFRADO) throw new Error('Tamaño de trozo desconocido.');
  return { cabecera, inicio: inicio + largo };
}

/**
 * La cabecera de un archivo cifrado de una pieza (v1). Uno por trozos no vale
 * aquí: su hash no es el keccak256 de sus bytes (ver `hashPorTrozos`), y con
 * el de sus bytes un acceso señalaría otra cosa. Esos van por
 * `concederAccesoAArchivo` y `AbrirArchivoGrande`.
 */
function cabeceraDeUnaPieza(bytes: Uint8Array): Cabecera {
  const { cabecera } = cabeceraDeArchivo(bytes);
  if (cabecera.v !== CIFRADO_V1) throw new Error('Un archivo grande se abre por trozos (AbrirArchivoGrande).');
  return cabecera;
}

export function descifrarArchivo(bytes: Uint8Array, yo: Address, secreta: ClaveParaAbrir, accesos: Acceso[] = []): Uint8Array {
  return descifrarArchivoConSuClave(bytes, yo, secreta, accesos).claro;
}

/**
 * Lo mismo, y con la clave de contenido de ESE archivo, que no abre nada más. Es
 * la prueba de una denuncia (`denuncias.ts`): con ella, y solo si quien lo
 * recibió se la da, el buzón puede revisar el archivo cifrado que ya guardaba.
 */
export function descifrarArchivoConSuClave(
  bytes: Uint8Array,
  yo: Address,
  secreta: ClaveParaAbrir,
  accesos: Acceso[] = [],
): { claro: Uint8Array; contenido: Uint8Array } {
  const cabecera = cabeceraDeUnaPieza(bytes);
  return conLaQueAbre(cabecera, bytes.subarray(largoDeCabecera(bytes)!), clavesDeContenido(cabecera, objetoDe(bytes), yo, secreta, accesos));
}

/**
 * Cuántos bytes hay que leer del principio de un archivo cifrado para tener su
 * cabecera entera, mirando los 20 primeros; o null si no lleva la marca.
 */
export function largoDeCabecera(primeros: Uint8Array): number | null {
  if (!versionDeArchivo(primeros)) return null;
  const largo = new DataView(primeros.buffer, primeros.byteOffset, primeros.byteLength).getUint32(MARCA_ARCHIVO.length);
  return largo > MAX_CABECERA ? null : MARCA_ARCHIVO.length + 4 + largo;
}


/* ── archivos grandes: cifrados por trozos ────────────────────────────── */

/**
 * La v2, para archivos GRANDES (los de más de 25 MB, hasta 300 MB).
 *
 * XChaCha20-Poly1305 de una pieza pide tener el archivo entero en memoria para
 * cifrarlo y para comprobarlo, y 300 MB no caben en un teléfono. Aquí el
 * contenido va en TROZOS de 1 MiB, cada uno con su etiqueta: se cifra, se sube,
 * se baja y se abre de trozo en trozo, sin tener nunca más de unos megas.
 *
 * El archivo: la marca `panal-cifrado-2\n`, el largo de la cabecera (u32 big
 * endian), la cabecera en JSON —la de la v1, con `v` = panal-cifrado-2 y `t` =
 * el tamaño del trozo— y los trozos cifrados, uno tras otro.
 *
 * El trozo i se cifra con la clave de contenido y el nonce de la cabecera con
 * sus 8 últimos bytes cambiados por i (big endian), y sus datos asociados dicen
 * si es el último (la construcción STREAM): cambiar dos trozos de sitio, quitar
 * trozos del final o añadir más rompe la comprobación. Un archivo vacío lleva
 * un trozo vacío, que es el último.
 *
 * La clave de contenido se envuelve para cada destinatario igual que en la v1,
 * así que los accesos (disputas, tablón) funcionan igual. Lo que se anuncia y
 * se ancla es el hash de ESTOS bytes, pero el de `hashPorTrozos`, no su
 * keccak256: el buzón y R2 guardan lo que no pueden leer, y quien lo baja lo
 * comprueba.
 */
export const CIFRADO_V2 = 'panal-cifrado-2';

/** El trozo de la v2: 1 MiB de contenido, más los 16 bytes de su etiqueta. */
export const TROZO_CIFRADO = 1024 * 1024;

const ETIQUETA = 16;
const MARCA_V2 = toBytes(`${CIFRADO_V2}\n`);

function nonceDeTrozo(base: Uint8Array, i: number): Uint8Array {
  const n = base.slice();
  new DataView(n.buffer).setBigUint64(16, BigInt(i));
  return n;
}

function aadDeTrozo(ultimo: boolean): Uint8Array {
  const aad = new Uint8Array(MARCA_V2.length);
  aad.set(MARCA_V2.subarray(0, MARCA_V2.length - 1), 0);
  aad[MARCA_V2.length - 1] = ultimo ? 1 : 0;
  return aad;
}

/** Una cola de bytes de la que se sacan pedazos exactos sin copiar el resto. */
class Cola {
  private piezas: Uint8Array[] = [];
  largo = 0;

  meter(b: Uint8Array): void {
    if (b.length === 0) return;
    this.piezas.push(b);
    this.largo += b.length;
  }

  /** Los `n` primeros bytes, sin sacarlos. */
  mirar(n: number): Uint8Array {
    const out = new Uint8Array(Math.min(n, this.largo));
    let j = 0;
    for (const p of this.piezas) {
      if (j >= out.length) break;
      const toma = Math.min(p.length, out.length - j);
      out.set(p.subarray(0, toma), j);
      j += toma;
    }
    return out;
  }

  /** Saca los `n` primeros bytes (o los que haya). */
  sacar(n: number): Uint8Array {
    const out = new Uint8Array(Math.min(n, this.largo));
    let j = 0;
    while (j < out.length) {
      const p = this.piezas[0]!;
      const toma = Math.min(p.length, out.length - j);
      out.set(p.subarray(0, toma), j);
      j += toma;
      if (toma === p.length) this.piezas.shift();
      else this.piezas[0] = p.subarray(toma);
    }
    this.largo -= out.length;
    return out;
  }
}

/* ── el hash de un archivo grande ── */

/**
 * El hash de un archivo grande: `keccak256("panal-trozos-1" ‖ sha256(p₀) ‖ …
 * ‖ sha256(pₙ₋₁))`, donde pᵢ son sus bytes en pedazos de 1 MiB (el último, lo
 * que quede; un archivo vacío es un pedazo vacío).
 *
 * Por qué no keccak256 de los bytes, como el resto de Panal: keccak en
 * JavaScript va a unos 8 MB/s, y 300 MB tardarían minutos en un teléfono, dos
 * veces (al subir y al bajar). SHA-256 lo hace el propio navegador
 * (`crypto.subtle`), cuarenta veces más rápido, pero no por partes: de ahí los
 * pedazos. Lo que sale ata los bytes igual que un hash del archivo entero:
 * cambiar uno cambia el sha256 de su pedazo, y con él el resultado.
 */
export const HASH_POR_TROZOS = 'panal-trozos-1';

async function sha256Rapido(b: Uint8Array): Promise<Uint8Array> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  return subtle ? new Uint8Array(await subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)) : sha256(b);
}

/** El hash por trozos de algo que llega a pedazos. `meter` en orden; `resultado` al acabar. */
export class HashPorTrozos {
  private readonly cola = new Cola();
  private readonly hechos: Uint8Array[] = [];
  private enCurso: Promise<void> = Promise.resolve();
  private enVuelo = 0;
  private pedazos = 0;
  private final: Hex | null = null;

  private lanzar(pedazo: Uint8Array): void {
    const i = this.pedazos++;
    this.enVuelo++;
    const hecho = sha256Rapido(pedazo).then((h) => {
      this.hechos[i] = h;
      this.enVuelo--;
    });
    this.enCurso = Promise.all([this.enCurso, hecho]).then(() => undefined);
  }

  /** Más bytes, en orden. Espera si hay muchos pedazos sin hashear, para no llenar la memoria. */
  async meter(bytes: Uint8Array): Promise<void> {
    if (this.final) throw new Error('El hash ya está cerrado.');
    this.cola.meter(bytes.slice());
    while (this.cola.largo >= TROZO_CIFRADO) this.lanzar(this.cola.sacar(TROZO_CIFRADO));
    if (this.enVuelo > 8) await this.enCurso;
  }

  async resultado(): Promise<Hex> {
    if (this.final) return this.final;
    if (this.cola.largo > 0 || this.pedazos === 0) this.lanzar(this.cola.sacar(this.cola.largo));
    await this.enCurso;
    const todo = new Uint8Array(MARCA_TROZOS.length + 32 * this.pedazos);
    todo.set(MARCA_TROZOS, 0);
    this.hechos.forEach((h, i) => todo.set(h, MARCA_TROZOS.length + 32 * i));
    this.final = keccak256(todo);
    return this.final;
  }
}

const MARCA_TROZOS = toBytes(HASH_POR_TROZOS);

/** El hash por trozos de unos bytes que ya están en memoria. */
export async function hashPorTrozos(bytes: Uint8Array): Promise<Hex> {
  const h = new HashPorTrozos();
  await h.meter(bytes);
  return h.resultado();
}

/* ── cifrar y abrir ── */

/** De dónde salen los bytes de un archivo, a pedazos: un `File` del navegador, sin leerlo entero. */
export interface FuenteDeBytes {
  readonly size: number;
  leer(desde: number, hasta: number): Promise<Uint8Array>;
}

export function fuenteDeBlob(b: Blob): FuenteDeBytes {
  return { size: b.size, leer: async (desde, hasta) => new Uint8Array(await b.slice(desde, hasta).arrayBuffer()) };
}

export function fuenteDeBytes(bytes: Uint8Array): FuenteDeBytes {
  return { size: bytes.length, leer: async (desde, hasta) => bytes.subarray(desde, hasta) };
}

/** Cuántos bytes ocupa cifrado por trozos un archivo de `plano` bytes con una cabecera JSON de `cabecera` bytes. */
export function tamanoCifradoPorTrozos(plano: number, cabecera: number): number {
  const trozos = Math.max(1, Math.ceil(plano / TROZO_CIFRADO));
  return MARCA_V2.length + 4 + cabecera + plano + trozos * ETIQUETA;
}

/**
 * El archivo ya no es el que se cifró con estas claves. Se lanza ANTES de dar
 * un solo byte cifrado del trozo que cambió: ver `CifradoPorTrozos.etiquetas`.
 */
export class ArchivoCambiado extends Error {
  constructor(mensaje = 'El archivo cambió desde que se cifró.') {
    super(mensaje);
    this.name = 'ArchivoCambiado';
  }
}

/**
 * Un archivo cifrándose por trozos. Sabe cuánto ocupará antes de empezar
 * (`size`), da los bytes cifrados en orden y en pedazos del tamaño que se le
 * pidan (`leer`), y al acabar dice su hash por trozos (`hash`), calculado al
 * pasar. No guarda más que lo que aún no se ha pedido de su último trozo.
 */
export class CifradoPorTrozos {
  readonly size: number;
  private readonly contenido: Uint8Array;
  private readonly nonce: Uint8Array;
  private readonly trozos: number;
  /** La marca, el largo y la cabecera: lo primero que sale, igual en cada vuelta. */
  private readonly inicio: Uint8Array;
  private hasher = new HashPorTrozos();
  private cola = new Cola();
  private siguiente = 0;
  private dados = 0;
  /**
   * La etiqueta de cada trozo la primera vez que se cifró.
   *
   * Volver a cifrar (`reiniciar`) usa la MISMA clave y los MISMOS nonces: es
   * lo que hace que salgan los mismos bytes y el mismo hash. Pero si un trozo
   * del archivo cambió entre una vuelta y otra, saldrían dos cifrados
   * distintos con el mismo nonce, y quien viera los dos (R2, tras un
   * reintento) podría sacar la mezcla de los dos contenidos y falsificar
   * trozos. Por eso un trozo que no da la etiqueta de la primera vez no sale
   * de aquí: se lanza `ArchivoCambiado` antes de meterlo en la cola. Lo que
   * llega a salir es siempre idéntico a lo de la primera vuelta.
   */
  private readonly etiquetas: Uint8Array[] = [];

  constructor(
    private readonly fuente: FuenteDeBytes,
    para: Destinatario[],
  ) {
    const { cabecera, contenido } = nuevaCabecera(para, CIFRADO_V2);
    const json = toBytes(JSON.stringify({ ...cabecera, t: TROZO_CIFRADO }));
    const inicio = new Uint8Array(MARCA_V2.length + 4 + json.length);
    inicio.set(MARCA_V2, 0);
    new DataView(inicio.buffer).setUint32(MARCA_V2.length, json.length);
    inicio.set(json, MARCA_V2.length + 4);
    this.contenido = contenido;
    this.nonce = deBase64(cabecera.n);
    this.trozos = Math.max(1, Math.ceil(fuente.size / TROZO_CIFRADO));
    this.size = tamanoCifradoPorTrozos(fuente.size, json.length);
    this.inicio = inicio;
    this.cola.meter(inicio);
  }

  /**
   * Vuelve al principio con las MISMAS claves: la vuelta siguiente da
   * exactamente los mismos bytes, y el mismo hash, si el archivo no cambió.
   *
   * Es lo que deja anunciar un archivo grande antes de tenerlo subido: se
   * cifra una vez para sacar su hash (`prepararArchivoGrande`), ese hash entra
   * en el encargo que se paga, y después se vuelve a cifrar igual para
   * subirlo. Sin esto habría que guardar los 300 MB cifrados en memoria entre
   * una cosa y la otra.
   */
  reiniciar(): void {
    this.hasher = new HashPorTrozos();
    this.cola = new Cola();
    this.siguiente = 0;
    this.dados = 0;
    this.cola.meter(this.inicio);
  }

  /** Cuántos bytes cifrados se han dado ya. */
  get leidos(): number {
    return this.dados;
  }

  /** Los siguientes `n` bytes cifrados (menos si se acaba). Vacío cuando ya no queda nada. */
  async leer(n: number): Promise<Uint8Array> {
    while (this.cola.largo < n && this.siguiente < this.trozos) {
      const i = this.siguiente++;
      const desde = i * TROZO_CIFRADO;
      const plano = await this.fuente.leer(desde, Math.min(desde + TROZO_CIFRADO, this.fuente.size));
      if (plano.length !== Math.min(TROZO_CIFRADO, this.fuente.size - desde)) throw new ArchivoCambiado('El archivo cambió mientras se cifraba.');
      const ultimo = i === this.trozos - 1;
      const cifrado = xchacha20poly1305(this.contenido, nonceDeTrozo(this.nonce, i), aadDeTrozo(ultimo)).encrypt(plano);
      const etiqueta = cifrado.subarray(cifrado.length - ETIQUETA);
      const antes = this.etiquetas[i];
      if (!antes) this.etiquetas[i] = etiqueta.slice();
      else if (!mismosBytes(antes, etiqueta)) throw new ArchivoCambiado();
      this.cola.meter(cifrado);
    }
    const out = this.cola.sacar(n);
    this.dados += out.length;
    await this.hasher.meter(out);
    return out;
  }

  /** El hash por trozos del archivo cifrado. Solo cuando ya se ha leído entero. */
  async hash(): Promise<Hex> {
    if (this.dados !== this.size) throw new Error('Todavía no se ha cifrado entero.');
    return this.hasher.resultado();
  }
}

function mismosBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Cifra por trozos lo que ya está en memoria y da sus bytes y su hash. Para pruebas: los grandes van con `CifradoPorTrozos`. */
export async function cifrarArchivoPorTrozos(bytes: Uint8Array, para: Destinatario[]): Promise<{ bytes: Uint8Array; hash: Hex }> {
  const c = new CifradoPorTrozos(fuenteDeBytes(bytes), para);
  const cifrado = await c.leer(c.size);
  return { bytes: cifrado, hash: await c.hash() };
}

/**
 * Abre un archivo cifrado por trozos a medida que llegan sus bytes, en orden y
 * en pedazos de cualquier tamaño, y da el contenido de trozo en trozo. Solo
 * descifra: que los bytes sean los anunciados lo comprueba `AbrirArchivoGrande`.
 *
 * `hash` es lo que señala un acceso (`Acceso.o`): quien abre el archivo por un
 * acceso tiene que darlo. Sale del manifiesto, no del archivo.
 */
export class DescifradoPorTrozos {
  private readonly cola = new Cola();
  private contenido: Uint8Array | null = null;
  /** Las que podrían ser la del archivo, hasta que el primer trozo diga cuál. */
  private candidatas: Uint8Array[] | null = null;
  private nonce: Uint8Array | null = null;
  private i = 0;
  private acabado = false;

  constructor(
    private readonly o: {
      yo: Address;
      secreta: ClaveParaAbrir;
      accesos?: Acceso[];
      hash?: string;
      /**
       * Solo si TODAS sus entradas van con X-Wing. Con una sola clásica, la
       * clave del contenido saldría de ella con un ordenador cuántico: lo usa
       * el agente que recibe grandes directos, para no aceptar un archivo que
       * la web y la app nunca mandarían así.
       */
      soloPoscuantico?: boolean;
    },
  ) {}

  private abrirTrozo(cifrado: Uint8Array, ultimo: boolean): Uint8Array {
    const nonce = nonceDeTrozo(this.nonce!, this.i++);
    for (const clave of this.contenido ? [this.contenido] : this.candidatas!) {
      try {
        const claro = xchacha20poly1305(clave, nonce, aadDeTrozo(ultimo)).decrypt(cifrado);
        this.contenido = clave;
        return claro;
      } catch {
        /* la siguiente */
      }
    }
    throw new Error('El archivo cifrado está dañado o lo han cambiado.');
  }

  /** Más bytes del archivo, en orden. Devuelve el contenido que ya se puede dar. */
  empujar(bytes: Uint8Array): Uint8Array[] {
    if (this.acabado) throw new Error('El archivo ya estaba entero.');
    this.cola.meter(bytes.slice());
    const out: Uint8Array[] = [];
    if (!this.candidatas) {
      if (this.cola.largo < MARCA_V2.length + 4) return out;
      const primeros = this.cola.mirar(MARCA_V2.length + 4);
      if (versionDeArchivo(primeros) !== CIFRADO_V2) throw new Error('Este archivo no está cifrado por trozos.');
      const largo = largoDeCabecera(primeros);
      if (largo === null) throw new Error('La cabecera del archivo cifrado es demasiado larga.');
      if (this.cola.largo < largo) return out;
      const { cabecera } = cabeceraDeArchivo(this.cola.sacar(largo));
      if (this.o.soloPoscuantico && !cabeceraPoscuantica(cabecera, (this.o.hash ?? '').toLowerCase(), this.o.accesos ?? [])) {
        throw new Error('Este archivo no va cifrado solo con claves poscuánticas (X-Wing).');
      }
      this.candidatas = clavesDeContenido(cabecera, (this.o.hash ?? '').toLowerCase(), this.o.yo, this.o.secreta, this.o.accesos ?? []);
      this.nonce = deBase64(cabecera.n);
    }
    // Un trozo entero solo se abre cuando ya hay algo detrás: hasta el final no
    // se sabe si es el último, y eso va en lo que se comprueba.
    const entero = TROZO_CIFRADO + ETIQUETA;
    while (this.cola.largo > entero) out.push(this.abrirTrozo(this.cola.sacar(entero), false));
    return out;
  }

  /** Ya no llegan más bytes: abre el último trozo, que tiene que decir que lo es. */
  terminar(): Uint8Array[] {
    if (this.acabado) return [];
    if (!this.candidatas || this.cola.largo < ETIQUETA) throw new Error('El archivo cifrado está cortado.');
    const ultimo = this.abrirTrozo(this.cola.sacar(this.cola.largo), true);
    this.acabado = true;
    return [ultimo];
  }
}

/**
 * Abre un archivo grande mientras se baja y comprueba que es el anunciado: su
 * tamaño y su hash por trozos. Lo que `empujar` va dando ya está descifrado y
 * autenticado trozo a trozo, pero hasta que `terminar` no acaba bien no se
 * sabe si el archivo es ESE: quien lo guarda en disco lo borra si falla.
 */
export class AbrirArchivoGrande {
  private readonly d: DescifradoPorTrozos;
  private readonly h = new HashPorTrozos();
  private recibidos = 0;

  constructor(
    private readonly o: { yo: Address; secreta: ClaveParaAbrir; accesos?: Acceso[]; hash: string; size: number; soloPoscuantico?: boolean },
  ) {
    this.d = new DescifradoPorTrozos(o);
  }

  async empujar(bytes: Uint8Array): Promise<Uint8Array[]> {
    this.recibidos += bytes.length;
    if (this.recibidos > this.o.size) throw new Error('El archivo es más largo de lo anunciado.');
    await this.h.meter(bytes);
    return this.d.empujar(bytes);
  }

  async terminar(): Promise<Uint8Array[]> {
    if (this.recibidos !== this.o.size) throw new Error('El archivo llegó cortado.');
    const ultimo = this.d.terminar();
    if ((await this.h.resultado()).toLowerCase() !== this.o.hash.toLowerCase()) {
      throw new Error('El archivo no es el que se anunció: su hash no cuadra.');
    }
    return ultimo;
  }
}
