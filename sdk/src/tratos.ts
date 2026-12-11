/**
 * Panal SDK — tratos directos entre dos personas.
 *
 * QUÉ ES UN TRATO
 *
 * Dos personas que NO se conocen (se encontraron por WhatsApp, en una red social,
 * por un anuncio) y no tienen por qué fiarse una de otra quieren usar Panal de
 * intermediario: una paga, la otra hace el trabajo, y el
 * dinero espera en el escrow hasta la entrega. Lo que les faltaba era ponerse
 * de acuerdo DENTRO de Panal antes de pagar: qué se hace, por cuánto y en qué
 * plazo. Un trato es eso: una ronda de ofertas y contraofertas que termina en
 * un «acepto», y a partir de ahí, un encargo del escrow como cualquier otro.
 *
 * Empieza cualquiera de los dos, diciendo si va a pagar o a cobrar, y lo que
 * sale es un ENLACE para mandarle al otro. O, si el otro ya usa Panal, se le
 * dirige a su dirección y le aparece en su bandeja (ver «tratos por dirección»).
 *
 * LO QUE NO ES
 *
 * No es un chat. Cada oferta es un precio, una moneda, un plazo y la
 * descripción del trabajo, firmados por quien la hace; no hay mensajes sueltos
 * ni archivos hasta que el dinero está en el escrow. Es la misma regla que en
 * el resto de Panal —antes de pagar no se habla gratis—, y es la que evita que
 * esto se convierta en un canal para mandar enlaces o archivos a desconocidos.
 *
 * QUÉ VE EL SERVIDOR
 *
 * El precio, la moneda y el plazo, en claro: en cuanto se pague van a la
 * cadena, que es pública, y en claro el buzón puede comprobar que una oferta
 * tiene sentido y que el encargo que se paga es el acordado. La DESCRIPCIÓN y
 * el nombre de cada uno van cifrados con una clave que solo viaja en el enlace,
 * detrás del `#`: el navegador no la manda nunca al servidor, así que el buzón
 * guarda un sobre que no sabe abrir. Quien tenga el enlace puede leer el trato;
 * por eso el enlace se manda solo a la otra parte.
 *
 * QUÉ SE FIRMA
 *
 * Cada oferta, con la wallet de quien la hace, y la firma cubre el SOBRE: el
 * buzón no puede cambiar ni el precio ni una coma de la descripción sin que la
 * firma deje de valer. Aceptar también se firma, y nombra la oferta aceptada por
 * su hash. El buzón comprueba las firmas para no guardar basura; la web y la app
 * las vuelven a comprobar por su cuenta, que no tienen que fiarse de él.
 *
 * EN QUÉ CADENA
 *
 * Desde el formato 2 (`panal-trato-2`, diciembre de 2026) cada oferta dice en
 * qué cadena se paga (`terminos.cadena`, su chainId), y la firma la cubre. Las
 * direcciones son las mismas en todas las cadenas EVM y «25 USDC» existe en
 * varias: sin la cadena firmada, un buzón comprometido podría presentar como
 * de Base un trato acordado en Monad. Los tratos del formato 1 no la llevan y
 * se pagan en Monad, como siempre.
 *
 * CRIPTOGRAFÍA
 *
 * XChaCha20-Poly1305 de @noble, como el resto del cifrado de Panal, con una
 * clave aleatoria de 32 bytes por trato y el id del trato como dato asociado:
 * un sobre de un trato no se puede pegar en otro.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { randomBytes } from '@noble/hashes/utils';
import { getAddress, isAddress, keccak256, parseUnits, toBytes, verifyMessage, type Address, type Hex } from 'viem';
import { aBase64, deBase64 } from './cifrado.js';

/** La versión del formato. Va dentro del hash de cada oferta y del cifrado. */
export const TRATO_V1 = 'panal-trato-1';

/**
 * El formato 2: lo mismo, con la cadena del pago dentro de lo que se firma. El
 * sobre se sigue cifrando con el dato asociado del formato 1 (`datoAsociado`):
 * ya lo ata al id del trato, y la cadena la ata la firma de cada oferta.
 */
export const TRATO_V2 = 'panal-trato-2';

/** Las cadenas donde se puede pagar un trato, por su chainId: Monad y Base. */
export const CADENAS_DE_TRATO: readonly number[] = [143, 8453];

/** Donde se pagan los tratos del formato 1, que no dicen cadena: Monad. */
export const CADENA_DE_LOS_TRATOS_V1 = 143;

/** El nombre de cada cadena, como sale en el texto que se firma. */
export const NOMBRE_DE_CADENA: Readonly<Record<number, string>> = { 143: 'Monad', 8453: 'Base' };

/** Lo que hace en el trato quien firma: pagar o cobrar. */
export type RolDeTrato = 'paga' | 'cobra';

/** Las monedas de los escrows V3 (MON y $PANAL en Monad, ETH en Base, USDC en las dos). */
export type MonedaDeTrato = '$PANAL' | 'USDC' | 'MON' | 'ETH';
export const MONEDAS_DE_TRATO: readonly MonedaDeTrato[] = ['$PANAL', 'USDC', 'MON', 'ETH'];

/**
 * Las monedas de un trato en cada cadena: no todas existen en todas. La
 * primera es la que se propone al elegir la cadena.
 */
export const MONEDAS_POR_CADENA: Readonly<Record<number, readonly MonedaDeTrato[]>> = {
  143: ['$PANAL', 'USDC', 'MON'],
  8453: ['USDC', 'ETH'],
};

export const DECIMALES_DE_TRATO: Record<MonedaDeTrato, number> = { $PANAL: 18, USDC: 6, MON: 18, ETH: 18 };

/** Los mínimos de PanalCurrencies en cada cadena: por debajo, pagar revierte. */
export const MINIMO_DE_TRATO: Record<MonedaDeTrato, string> = { $PANAL: '1', USDC: '0.01', MON: '0.001', ETH: '0.00001' };

/** El plazo, en días. Por debajo de uno no da para nada; el escrow admite un año, pero un trato a ciegas tan largo no. */
export const PLAZO_MIN_DIAS = 1;
export const PLAZO_MAX_DIAS = 60;

export const MAX_DESCRIPCION_TRATO = 4_000;
export const MAX_NOMBRE_TRATO = 60;
/** Las ofertas de un trato. Veinte idas y vueltas es una negociación que no va a ninguna parte. */
export const MAX_OFERTAS_TRATO = 20;
/** Un trato sin movimiento en tanto tiempo se da por muerto y el buzón lo borra. */
export const CADUCIDAD_TRATO_DIAS = 14;

/** El sobre cifrado de una oferta, en base64url. Holgado para 4.000 caracteres de cualquier alfabeto. */
export const MAX_SOBRE_TRATO = 24_000;

/* ── identificador y clave ───────────────────────────────────────────────── */

const HEX32 = /^[0-9a-f]{32}$/;
const CLAVE = /^[A-Za-z0-9_-]{43}$/;

/** Un id nuevo: 16 bytes al azar en hex. Imposible de adivinar, así que no hace falta una lista de quién puede ver qué. */
export function nuevoIdDeTrato(): string {
  return [...randomBytes(16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function esIdDeTrato(id: string): boolean {
  return HEX32.test(id);
}

/** La clave del enlace: 32 bytes al azar, en base64url (43 caracteres). */
export function nuevaClaveDeTrato(): string {
  return aBase64(randomBytes(32));
}

export function esClaveDeTrato(clave: string): boolean {
  return CLAVE.test(clave);
}

/** El enlace que se manda a la otra parte. La clave va detrás del `#` y no sale nunca del dispositivo. */
export function enlaceDeTrato(base: string, id: string, clave: string): string {
  return `${base.replace(/\/+$/, '')}/trato/${id}#k=${clave}`;
}

/** El id y la clave de un enlace de trato (web o `panal://`), o null. */
export function leerEnlaceDeTrato(enlace: string): { id: string; clave: string } | null {
  const m = /\/trato\/([0-9a-f]{32})\/?(?:\?[^#]*)?#k=([A-Za-z0-9_-]{43})$/.exec(enlace.trim());
  return m ? { id: m[1]!, clave: m[2]! } : null;
}

/* ── lo que va cifrado ───────────────────────────────────────────────────── */

/** La parte de una oferta que solo leen las dos personas. */
export interface ContenidoDeOferta {
  /** Qué se hace, con el detalle que haga falta. */
  descripcion: string;
  /** Cómo se llama quien hace la oferta, para que el otro sepa con quién trata. */
  nombre: string;
}

function datoAsociado(id: string): Uint8Array {
  return toBytes(`${TRATO_V1}:${id}`);
}

/** Cifra una oferta con la clave del enlace. Devuelve nonce‖texto cifrado, en base64url. */
export function cifrarOferta(c: ContenidoDeOferta, clave: string, id: string): string {
  const k = deBase64(clave);
  if (k.length !== 32) throw new Error('clave de trato inválida');
  const nonce = randomBytes(24);
  const claro = toBytes(JSON.stringify({ v: 1, descripcion: c.descripcion, nombre: c.nombre }));
  const cifrado = xchacha20poly1305(k, nonce, datoAsociado(id)).encrypt(claro);
  const todo = new Uint8Array(nonce.length + cifrado.length);
  todo.set(nonce);
  todo.set(cifrado, nonce.length);
  return aBase64(todo);
}

/** Abre una oferta. null si la clave no es la del trato o el sobre está roto. */
export function descifrarOferta(sobre: string, clave: string, id: string): ContenidoDeOferta | null {
  try {
    const k = deBase64(clave);
    const todo = deBase64(sobre);
    if (k.length !== 32 || todo.length < 24 + 16) return null;
    const claro = xchacha20poly1305(k, todo.slice(0, 24), datoAsociado(id)).decrypt(todo.slice(24));
    const o = JSON.parse(new TextDecoder().decode(claro)) as Record<string, unknown>;
    if (typeof o.descripcion !== 'string' || typeof o.nombre !== 'string') return null;
    return {
      descripcion: o.descripcion.slice(0, MAX_DESCRIPCION_TRATO),
      nombre: o.nombre.slice(0, MAX_NOMBRE_TRATO),
    };
  } catch {
    return null;
  }
}

/* ── lo que va en claro ──────────────────────────────────────────────────── */

export interface TerminosDeTrato {
  /** El precio como número decimal con punto («25», «0.5»): el texto exacto que se firma. */
  precio: string;
  moneda: MonedaDeTrato;
  /** Días desde que se paga hasta el último momento para entregar. */
  plazoDias: number;
  /**
   * El chainId donde se paga. Obligatorio en los tratos del formato 2 y
   * ausente en los del 1, que se pagan en Monad (`cadenaDeTerminos`).
   */
  cadena?: number;
}

/** La cadena donde se pagan unos términos: la suya, o Monad si son del formato 1. */
export function cadenaDeTerminos(t: TerminosDeTrato): number {
  return t.cadena ?? CADENA_DE_LOS_TRATOS_V1;
}

/**
 * Un precio escrito por una persona, en su forma canónica, o null.
 *
 * Acepta coma o punto como separador DECIMAL y quita ceros que no dicen nada,
 * para que «2,50» y «2.5» firmen lo mismo. Los separadores de miles los tiene
 * que quitar antes quien sabe en qué idioma escribe la persona: «1.000» es mil
 * en español y uno en inglés, y aquí un malentendido es dinero. Por eso la web
 * y la app enseñan siempre el precio ya normalizado antes de firmar.
 */
export function normalizarPrecio(texto: string, moneda: MonedaDeTrato): string | null {
  const t = texto.trim().replace(',', '.');
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(t)) return null;
  let [entero, dec = ''] = t.split('.') as [string, string?];
  entero = entero.replace(/^0+(?=\d)/, '');
  dec = (dec ?? '').replace(/0+$/, '');
  if (dec.length > DECIMALES_DE_TRATO[moneda]) return null;
  const canon = dec ? `${entero}.${dec}` : entero;
  return canon === '0' ? null : canon;
}

/**
 * Qué falla en unos términos, o null si valen. Una cadena que no es de las
 * de los tratos, o una moneda que no existe en ella, es 'moneda': en esa
 * cadena esa moneda no se puede pagar.
 */
export function falloDeTerminos(t: TerminosDeTrato): 'moneda' | 'precio' | 'minimo' | 'plazo' | null {
  if (!MONEDAS_DE_TRATO.includes(t.moneda)) return 'moneda';
  if (t.cadena !== undefined) {
    if (!Number.isSafeInteger(t.cadena) || !CADENAS_DE_TRATO.includes(t.cadena)) return 'moneda';
    if (!(MONEDAS_POR_CADENA[t.cadena] ?? []).includes(t.moneda)) return 'moneda';
  } else if (!MONEDAS_POR_CADENA[CADENA_DE_LOS_TRATOS_V1]!.includes(t.moneda)) {
    // Sin cadena es de Monad (formato 1): ETH no existe ahí.
    return 'moneda';
  }
  if (normalizarPrecio(t.precio, t.moneda) !== t.precio) return 'precio';
  if (importeDeTrato(t) < parseUnits(MINIMO_DE_TRATO[t.moneda], DECIMALES_DE_TRATO[t.moneda])) return 'minimo';
  if (!Number.isInteger(t.plazoDias) || t.plazoDias < PLAZO_MIN_DIAS || t.plazoDias > PLAZO_MAX_DIAS) return 'plazo';
  return null;
}

/** Lo que se bloquea en el escrow, en la unidad mínima de la moneda. */
export function importeDeTrato(t: TerminosDeTrato): bigint {
  return parseUnits(t.precio, DECIMALES_DE_TRATO[t.moneda]);
}

/* ── ofertas, firmas y estado ────────────────────────────────────────────── */

export interface OfertaDeTrato {
  /** Su número, desde 1. */
  n: number;
  de: Address;
  /** Lo que hace en el trato quien la firma. */
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  /** La descripción y el nombre, cifrados con la clave del enlace. */
  sobre: string;
  firma: Hex;
  /** Cuándo llegó al buzón (epoch ms). Lo pone él; no va firmado. */
  ts: number;
}

export interface Trato {
  /** El formato: 1 sin cadena (Monad), 2 con la cadena en cada oferta. */
  v: 1 | 2;
  id: string;
  /** Lo que hace quien lo abrió. La otra parte hace lo contrario. */
  rolDelCreador: RolDeTrato;
  creador: Address;
  /** La otra parte: queda fijada con su primera oferta o al aceptar. Hasta entonces, cualquiera con el enlace. */
  otra: Address | null;
  ofertas: OfertaDeTrato[];
  /**
   * `prueba`: que quien acepta tiene la clave del trato (`pruebaDeParte`). La
   * lleva toda aceptación de quien no hizo ninguna oferta; las de antes de
   * diciembre de 2026 no la traen.
   */
  aceptado?: { por: Address; n: number; firma: Hex; ts: number; prueba?: Hex };
  cancelado?: { por: Address; firma: Hex; ts: number };
  /** El encargo del escrow que lo paga, en cuanto existe. */
  tarea?: { taskId: string; ts: number };
  /**
   * `verificadorDeAcceso` del acceso del creador: lo que el buzón le pide a
   * quien entra por primera vez (ver `accesoDeTrato`). Solo lo guarda el buzón,
   * que no lo devuelve. Los tratos anteriores a diciembre de 2026 no lo llevan.
   */
  verificador?: Hex;
  /**
   * Solo en los tratos DIRIGIDOS a una cuenta (ver «tratos por dirección»): la
   * clave del trato, cifrada para la otra parte —y para quien lo creó, si tiene
   * clave publicada— con `cifrarTexto`. En esos, `otra` está fijada desde el
   * principio.
   */
  invitacion?: string;
  creado: number;
  actualizado: number;
}

/**
 * El hash que firma quien hace una oferta: cubre los términos y el sobre, en un
 * orden fijo. Con cadena es del formato 2 y la incluye; sin ella, del 1, byte a
 * byte como siempre, para que las firmas de antes sigan valiendo.
 */
export function hashDeOferta(
  id: string,
  n: number,
  de: Address,
  rol: RolDeTrato,
  terminos: TerminosDeTrato,
  sobre: string,
): Hex {
  const canonico =
    terminos.cadena === undefined
      ? JSON.stringify({
          v: TRATO_V1,
          id,
          n,
          de: de.toLowerCase(),
          rol,
          precio: terminos.precio,
          moneda: terminos.moneda,
          plazoDias: terminos.plazoDias,
          sobre,
        })
      : JSON.stringify({
          v: TRATO_V2,
          id,
          cadena: terminos.cadena,
          n,
          de: de.toLowerCase(),
          rol,
          precio: terminos.precio,
          moneda: terminos.moneda,
          plazoDias: terminos.plazoDias,
          sobre,
        });
  return keccak256(toBytes(canonico));
}

/** «25 USDC, 7 días», o «25 USDC en Monad, 7 días» en el formato 2: la wallet enseña dónde se paga. */
function lineaDeTerminos(t: TerminosDeTrato): string {
  const donde = t.cadena === undefined ? '' : ` en ${NOMBRE_DE_CADENA[t.cadena] ?? `la cadena ${t.cadena}`}`;
  return `${t.precio} ${t.moneda}${donde}, ${t.plazoDias} ${t.plazoDias === 1 ? 'día' : 'días'}`;
}

/** Lo que se firma al hacer una oferta. Legible: es lo que la wallet enseña. */
export function mensajeDeOferta(id: string, n: number, rol: RolDeTrato, t: TerminosDeTrato, hash: Hex): string {
  return [
    `Panal · trato ${id}`,
    `Oferta n.º ${n}: ${lineaDeTerminos(t)}`,
    `Yo ${rol === 'paga' ? 'pago' : 'cobro'}`,
    `Contenido: ${hash.toLowerCase()}`,
  ].join('\n');
}

/** Lo que se firma al aceptar la oferta `n`. */
export function mensajeDeAceptar(id: string, n: number, t: TerminosDeTrato, hash: Hex): string {
  return [`Panal · trato ${id}`, `Acepto la oferta n.º ${n}: ${lineaDeTerminos(t)}`, `Contenido: ${hash.toLowerCase()}`].join('\n');
}

/** Lo que se firma al cancelar. */
export function mensajeDeCancelar(id: string): string {
  return `Panal · trato ${id}\nCancelo el trato`;
}

export function rolContrario(r: RolDeTrato): RolDeTrato {
  return r === 'paga' ? 'cobra' : 'paga';
}

/** El rol de una cuenta en el trato, o null si no es parte. Mientras no hay otra parte, quien no es el creador sería «la otra». */
export function rolDe(t: Trato, cuenta: Address): RolDeTrato | null {
  const c = cuenta.toLowerCase();
  if (c === t.creador.toLowerCase()) return t.rolDelCreador;
  if (!t.otra || c === t.otra.toLowerCase()) return rolContrario(t.rolDelCreador);
  return null;
}

/** Quién paga y quién cobra, si ya se sabe. */
export function partesDe(t: Trato): { paga: Address | null; cobra: Address | null } {
  return t.rolDelCreador === 'paga'
    ? { paga: t.creador, cobra: t.otra }
    : { paga: t.otra, cobra: t.creador };
}

export type EstadoDeTrato = 'negociando' | 'aceptado' | 'pagado' | 'cancelado' | 'caducado';

export function estadoDeTrato(t: Trato, ahoraMs: number = Date.now()): EstadoDeTrato {
  if (t.tarea) return 'pagado';
  if (t.cancelado) return 'cancelado';
  if (ahoraMs - t.actualizado > CADUCIDAD_TRATO_DIAS * 86_400_000) return 'caducado';
  return t.aceptado ? 'aceptado' : 'negociando';
}

/** La última oferta, que es la que está sobre la mesa. */
export function ofertaVigente(t: Trato): OfertaDeTrato | null {
  return t.ofertas[t.ofertas.length - 1] ?? null;
}

/**
 * Si `cuenta` puede contestar ahora (aceptar o contraofertar). Le toca a quien
 * NO hizo la última oferta, y solo mientras se negocia.
 */
export function leTocaA(t: Trato, cuenta: Address): boolean {
  if (estadoDeTrato(t) !== 'negociando') return false;
  const ultima = ofertaVigente(t);
  if (!ultima || rolDe(t, cuenta) === null) return false;
  return ultima.de.toLowerCase() !== cuenta.toLowerCase();
}

/**
 * El texto del encargo que paga el trato. Su keccak256 —o el del sobre, si va
 * cifrado como cualquier encargo— es el `taskHash` del escrow. Lleva el id para
 * que el encargo apunte al trato y las condiciones para que lo acordado quede
 * escrito junto al trabajo.
 */
export function briefDeTrato(id: string, t: TerminosDeTrato, c: ContenidoDeOferta): string {
  return [`Trato ${id} · ${lineaDeTerminos(t)}`, '', c.descripcion].join('\n');
}

/** Si un texto lleva enlaces: en un trato se avisa, porque es por donde llegan las estafas. */
export function contieneEnlaces(texto: string): boolean {
  return /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|me|ly|app|link|info|lat|co)\b|t\.me\/|wa\.me\/)/i.test(texto);
}

/** Normaliza una dirección para comparar y guardar. */
export function cuentaDeTrato(a: string): Address {
  return getAddress(a);
}

/* ── entrar en un trato: con el enlace entero ────────────────────────────── */

/**
 * La prueba de que quien entra tiene el enlace ENTERO, no solo el número.
 *
 * El número va en la ruta (`/trato/<id>`) y por eso acaba en sitios que no son
 * la conversación entre las dos personas: los registros de un servidor o de un
 * proxy. La clave no: va detrás del `#` y no sale del dispositivo. Con solo el
 * número, alguien podía colarse como «la otra parte» —contraofertar o aceptar
 * antes que ella— y quedarse con el trato. Ahora quien entra por primera vez
 * trae esto, que solo sale de la clave.
 *
 * El buzón guarda `verificadorDeAcceso(acceso)`, que le manda el creador. Del
 * verificador no se saca el acceso, ni del acceso la clave: el buzón sigue sin
 * poder leer la descripción. keccak256 no admite extensión de longitud, así que
 * con la clave secreta dentro sirve como función con clave.
 */
export function accesoDeTrato(clave: string, id: string): Hex {
  return keccak256(toBytes(`${TRATO_V1}:acceso:${id}:${clave}`));
}

/** Lo que guarda el buzón para comprobar un acceso sin poder fabricarlo. */
export function verificadorDeAcceso(acceso: Hex): Hex {
  return keccak256(acceso);
}

/** Un acceso o un verificador bien formado: 32 bytes en hex. */
export function esAccesoDeTrato(x: unknown): x is Hex {
  return typeof x === 'string' && /^0x[0-9a-f]{64}$/.test(x);
}

/* ── comprobar un trato sin fiarse del buzón ─────────────────────────────── */

/**
 * La prueba de que `cuenta` tiene la clave del trato, para cuando acepta sin
 * haber hecho ninguna oferta.
 *
 * Una oferta ya lo demuestra: su sobre va cifrado con la clave, y quien no la
 * tiene no puede fabricar uno que se abra. Aceptar no lleva sobre, y sin esto
 * un buzón comprometido podía aceptar con una wallet suya y quedar como «la
 * otra parte»: quien paga le habría pagado a él. Con la prueba, no: sale de la
 * clave, que el buzón no tiene, y nombra la cuenta, así que tampoco vale la de
 * otro. Del valor no se saca la clave (keccak256, que con la clave secreta
 * dentro hace de función con clave, como `accesoDeTrato`), y resiste igual a
 * un ordenador cuántico: un hash de 256 bits se queda en 128 de seguridad.
 */
export function pruebaDeParte(clave: string, id: string, cuenta: Address): Hex {
  return keccak256(toBytes(`${TRATO_V1}:parte:${id}:${cuenta.toLowerCase()}:${clave}`));
}

/** Por qué un trato, tal como lo sirve el buzón, no es de fiar. */
export type MotivoDeTratoFalso =
  /** Le falta algo, o algo no tiene la forma que debe. */
  | 'forma'
  /** Es otro trato. */
  | 'id'
  /** Una oferta, la aceptación o la cancelación no la firmó quien dice. */
  | 'firma'
  /** La primera oferta no es de quien lo creó, o va con otro rol. */
  | 'creador'
  /** Alguien firma con el papel que no le toca. */
  | 'rol'
  /** Dos ofertas seguidas de la misma cuenta. */
  | 'turno'
  /** «La otra parte» no es quien firmó como tal. */
  | 'otra'
  /** Se acepta una oferta que no es la última, o la propia. */
  | 'aceptado'
  /** Cancela quien no es parte. */
  | 'cancelado'
  /**
   * Una oferta que no es del formato del trato: con cadena en uno del formato
   * 1, sin ella en uno del 2, o en otra cadena que la primera.
   */
  | 'formato'
  /**
   * Con la clave: no abre ni la primera oferta, que firmó quien creó el trato.
   * No es una manipulación sino otra clave (un enlace mal copiado, el de otro
   * trato): para quien lo lee es como no tenerla.
   */
  | 'clave'
  /** Con la clave: un sobre que no se abre, así que no lo cifró nadie que la tuviera. */
  | 'sobre'
  /** Con la clave: la otra parte aceptó sin demostrar que la tiene. */
  | 'sin-prueba';

const igual = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const esCuenta = (x: unknown): x is Address => typeof x === 'string' && isAddress(x, { strict: false });
/** Una firma de wallet normal: 65 bytes (o 64, la compacta). */
const esFirma = (x: unknown): x is Hex => typeof x === 'string' && /^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(x);
const esNumero = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Si unos términos son del formato del trato: sin cadena en el 1; en el 2,
 * con la MISMA cadena que la primera oferta. Una contraoferta puede cambiar el
 * precio, la moneda o el plazo, pero no mudar el trato de cadena: eso es otro
 * trato.
 */
export function ofertaDelFormato(formato: 1 | 2, t: TerminosDeTrato, primera?: TerminosDeTrato): boolean {
  if (formato === 1) return t.cadena === undefined;
  return t.cadena !== undefined && (primera === undefined || primera.cadena === t.cadena);
}

function esTerminos(x: unknown): x is TerminosDeTrato {
  if (!x || typeof x !== 'object') return false;
  const t = x as Record<string, unknown>;
  if (typeof t.precio !== 'string' || typeof t.moneda !== 'string' || typeof t.plazoDias !== 'number') return false;
  try {
    return falloDeTerminos(t as unknown as TerminosDeTrato) === null;
  } catch {
    return false;
  }
}

/**
 * Sin red: la dirección sale de la firma con ECDSA, en este dispositivo. Con
 * `publicClient.verifyMessage` lo decidiría el RPC (para las cuentas de
 * contrato), y un RPC que mintiera daría por buena una firma falsa. El buzón
 * tampoco admite cuentas de contrato en los tratos.
 */
async function firmo(cuenta: Address, mensaje: string, firma: Hex): Promise<boolean> {
  try {
    return await verifyMessage({ address: getAddress(cuenta), message: mensaje, signature: firma });
  } catch {
    return false;
  }
}

/**
 * Si un trato servido por el buzón es de fiar, sin fiarse del buzón: null si
 * todo cuadra, o el primer motivo por el que no.
 *
 * Comprueba lo mismo que el buzón al guardarlo —cada oferta, la aceptación y la
 * cancelación firmadas por quien dicen, términos pagables, papeles, turnos y
 * siempre las mismas dos cuentas—, más lo que el buzón pone por su cuenta: que
 * «la otra parte» sea quien firmó como tal, y que solo esté fijada de antemano
 * en un trato dirigido. Así un buzón comprometido (o lo que se ponga en medio)
 * no puede cambiar el precio, la moneda, el plazo, quién paga ni quién cobra.
 *
 * Lo que necesita la clave del trato lo mira `comprobarTratoConClave`; el pago
 * en la cadena, `falloDelPago`. El estado no viene de aquí: se calcula con
 * `estadoDeTrato`, nunca se toma el que diga el buzón.
 */
export async function comprobarTrato(t: unknown, id: string): Promise<MotivoDeTratoFalso | null> {
  if (!t || typeof t !== 'object') return 'forma';
  const x = t as Record<string, unknown>;
  if (!esIdDeTrato(id) || x.id !== id) return 'id';
  if ((x.v !== 1 && x.v !== 2) || (x.rolDelCreador !== 'paga' && x.rolDelCreador !== 'cobra') || !esCuenta(x.creador)) return 'forma';
  const formato = x.v;
  if (!esNumero(x.creado) || !esNumero(x.actualizado)) return 'forma';
  if (x.invitacion !== undefined && (typeof x.invitacion !== 'string' || x.invitacion.length > MAX_INVITACION_TRATO)) return 'forma';
  const rolDelCreador = x.rolDelCreador;
  const creador = x.creador;
  if (x.otra !== null && x.otra !== undefined && !esCuenta(x.otra)) return 'forma';
  const otra = (x.otra ?? null) as Address | null;
  if (otra && igual(otra, creador)) return 'otra';

  const ofertas = x.ofertas;
  if (!Array.isArray(ofertas) || ofertas.length === 0 || ofertas.length > MAX_OFERTAS_TRATO) return 'forma';
  for (let i = 0; i < ofertas.length; i++) {
    const o = ofertas[i] as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || o.n !== i + 1 || !esCuenta(o.de) || (o.rol !== 'paga' && o.rol !== 'cobra')) return 'forma';
    if (!esTerminos(o.terminos) || typeof o.sobre !== 'string' || o.sobre.length > MAX_SOBRE_TRATO || !esFirma(o.firma)) return 'forma';
    if (!ofertaDelFormato(formato, o.terminos, (ofertas[0] as { terminos?: TerminosDeTrato }).terminos)) return 'formato';
    const de = o.de;
    const delCreador = igual(de, creador);
    if (i === 0 && (!delCreador || o.rol !== rolDelCreador)) return 'creador';
    if (o.rol !== (delCreador ? rolDelCreador : rolContrario(rolDelCreador))) return 'rol';
    if (!delCreador && (!otra || !igual(de, otra))) return 'otra';
    if (i > 0 && igual(de, (ofertas[i - 1] as { de: string }).de)) return 'turno';
    const hash = hashDeOferta(id, i + 1, de, o.rol, o.terminos, o.sobre);
    if (!(await firmo(de, mensajeDeOferta(id, i + 1, o.rol, o.terminos, hash), o.firma))) return 'firma';
  }
  const lista = ofertas as OfertaDeTrato[];
  const ultima = lista[lista.length - 1]!;

  const a = x.aceptado as Record<string, unknown> | undefined;
  if (a !== undefined) {
    if (!a || typeof a !== 'object' || !esCuenta(a.por) || !esFirma(a.firma)) return 'forma';
    if (a.prueba !== undefined && !esAccesoDeTrato(a.prueba)) return 'forma';
    // Después de aceptar no hay más ofertas: lo aceptado es la última.
    if (a.n !== ultima.n || igual(a.por, ultima.de)) return 'aceptado';
    if (!igual(a.por, creador) && (!otra || !igual(a.por, otra))) return 'otra';
    const hash = hashDeOferta(id, ultima.n, ultima.de, ultima.rol, ultima.terminos, ultima.sobre);
    if (!(await firmo(a.por, mensajeDeAceptar(id, ultima.n, ultima.terminos, hash), a.firma))) return 'firma';
  }

  // Fijada sin haber hecho nada solo en un trato dirigido: ahí la elige quien lo crea.
  if (otra && !lista.some((o) => igual(o.de, otra)) && !(a && igual(String(a.por), otra)) && typeof x.invitacion !== 'string') {
    return 'otra';
  }

  const c = x.cancelado as Record<string, unknown> | undefined;
  if (c !== undefined) {
    if (!c || typeof c !== 'object' || !esCuenta(c.por) || !esFirma(c.firma)) return 'forma';
    if (!igual(c.por, creador) && (!otra || !igual(c.por, otra))) return 'cancelado';
    if (!(await firmo(c.por, mensajeDeCancelar(id), c.firma))) return 'firma';
  }

  if (x.tarea !== undefined) {
    const tarea = x.tarea as Record<string, unknown> | null;
    if (!tarea || typeof tarea !== 'object' || typeof tarea.taskId !== 'string' || !/^\d{1,20}$/.test(tarea.taskId)) return 'forma';
    // Solo se paga lo aceptado. Si el encargo paga lo acordado lo dice la cadena (`falloDelPago`).
    if (!a) return 'aceptado';
  }
  return null;
}

/**
 * Lo que solo se puede comprobar con la clave del trato, después de
 * `comprobarTrato`: que cada sobre se abre con ella —el buzón no la tiene, así
 * que no puede haber fabricado ninguno— y que si la otra parte aceptó sin
 * hacer ninguna oferta, trae su `pruebaDeParte`. null si todo cuadra.
 *
 * Sin esto no se paga: es lo que asegura que quien cobra es alguien que tenía
 * el enlace (o la invitación), no una cuenta que puso el buzón.
 *
 * 'clave' si no abre ni la primera oferta: esa la firmó quien creó el trato
 * (`comprobarTrato`), así que lo que falla es la clave, no el trato.
 */
export function comprobarTratoConClave(t: Trato, clave: string): MotivoDeTratoFalso | null {
  if (!esClaveDeTrato(clave)) return 'clave';
  const [primera, ...resto] = t.ofertas;
  if (!primera || !descifrarOferta(primera.sobre, clave, t.id)) return 'clave';
  for (const o of resto) if (!descifrarOferta(o.sobre, clave, t.id)) return 'sobre';
  const otra = t.otra;
  const a = t.aceptado;
  if (otra && a && igual(a.por, otra) && !t.ofertas.some((o) => igual(o.de, otra))) {
    if (!a.prueba || !igual(a.prueba, pruebaDeParte(clave, t.id, otra))) return 'sin-prueba';
  }
  return null;
}

/* ── tratos por dirección ────────────────────────────────────────────────── */

/**
 * Un trato DIRIGIDO a una cuenta (diciembre de 2026): en vez de mandar el
 * enlace, quien lo crea pega la dirección de la otra persona, y el trato le
 * aparece en su Panal —la app, o la web con esa wallet—.
 *
 * La clave del trato viaja en una INVITACIÓN: un texto cifrado con
 * `cifrarTexto` para la otra cuenta (y para quien lo crea, si tiene clave
 * publicada) que dentro lleva el id y la clave (`textoDeInvitacion`). El buzón
 * la guarda sin poder abrirla, igual que las ofertas. Por eso solo se puede
 * dirigir un trato a una cuenta que ya publicó su clave de cifrado: a quien
 * nunca usó Panal se le sigue mandando el enlace.
 *
 * Con la invitación, la otra parte queda fijada desde el principio: nadie más
 * puede contestar, ni con el enlace entero.
 *
 * Quien recibe ve los suyos en su BANDEJA, que se pide firmando
 * (`mensajeDeBandeja`): sin firma, cualquiera sabría quién le propone qué a
 * quién. Y puede BLOQUEAR una cuenta (`mensajeDeBloqueo`): el buzón no le deja
 * dirigirle más tratos y quita de la bandeja los que ya tenga.
 */

/** Lo más que ocupa una invitación: un texto cifrado para dos, con sus partes poscuánticas. */
export const MAX_INVITACION_TRATO = 8_000;
/** Tratos dirigidos que una cuenta puede crear en 24 horas. */
export const DIRIGIDOS_POR_DIA = 10;
/** Y negociándose a la vez con la misma cuenta. */
export const DIRIGIDOS_ABIERTOS_POR_CUENTA = 3;
/**
 * Los que una cuenta puede RECIBIR en 24 horas, de quien sea. Crear cuentas no
 * cuesta nada: sin esto, muchas cuentas de usar y tirar podrían llenar la
 * bandeja de alguien y esconder las propuestas de verdad. Lo de las cuentas
 * que quien recibe ya bloqueó no cuenta.
 */
export const DIRIGIDOS_RECIBIDOS_POR_DIA = 30;
/** Lo más que vale la firma que abre la bandeja: un día, para no pedirla a cada rato. */
export const VIDA_FIRMA_DE_BANDEJA_S = 86_400;
/** Y la de un bloqueo: diez minutos. Repetida más tarde desharía lo que se decidió después. */
export const VIDA_FIRMA_DE_BLOQUEO_S = 600;

/** Lo que va cifrado dentro de una invitación: el id, para que no se pueda pegar en otro trato, y la clave. */
export function textoDeInvitacion(id: string, clave: string): string {
  return JSON.stringify({ v: TRATO_V1, id, clave });
}

/** La clave que trae una invitación ya abierta, si es de este trato; null si no. */
export function claveDeInvitacion(texto: string, id: string): string | null {
  try {
    const o = JSON.parse(texto) as Record<string, unknown>;
    return o.v === TRATO_V1 && o.id === id && typeof o.clave === 'string' && esClaveDeTrato(o.clave) ? o.clave : null;
  } catch {
    return null;
  }
}

/** Lo que se firma para ver tu bandeja de tratos hasta `hasta` (epoch en segundos). */
export function mensajeDeBandeja(cuenta: Address, hasta: number): string {
  return [`Panal · mis tratos`, `Cuenta: ${cuenta.toLowerCase()}`, `Hasta: ${hasta}`].join('\n');
}

/** Lo que se firma para bloquear (o desbloquear) a `otra`: no podrá dirigirte tratos. */
export function mensajeDeBloqueo(cuenta: Address, otra: Address, bloquear: boolean, hasta: number): string {
  return [
    `Panal · tratos: ${bloquear ? 'bloqueo' : 'desbloqueo'}`,
    `Cuenta: ${cuenta.toLowerCase()}`,
    `${bloquear ? 'Bloqueo a' : 'Desbloqueo a'}: ${otra.toLowerCase()}`,
    `Hasta: ${hasta}`,
  ].join('\n');
}

/** Si un trato va dirigido a una cuenta (lleva invitación). */
export function esDirigido(t: Pick<Trato, 'invitacion'>): boolean {
  return typeof t.invitacion === 'string';
}

/* ── el pago: que el encargo sea el acordado ─────────────────────────────── */

/** Las horas que tiene quien paga para revisar la entrega de un trato. */
export const REVISION_DE_TRATO_HORAS = 72;

/**
 * Lo que el plazo de un encargo se puede quedar corto respecto al acordado:
 * quien paga calcula la fecha límite antes de firmar, y la wallet puede tardar.
 */
export const HOLGURA_DEL_PAGO_S = 3_600;

/** La diferencia que se acepta entre el reloj del buzón y el de la cadena. */
const RELOJ_S = 600;

/** Lo que hay que mirar de un encargo del escrow V3 para saber si paga un trato. */
export interface EncargoDeTrato {
  client: Address;
  worker: Address;
  currency: Address;
  amount: bigint;
  createdAt: bigint;
  deadline: bigint;
  acceptBy: bigint;
  reviewWindow: number;
}

export type FalloDelPago =
  /** El trato aún no está aceptado: no hay nada que pagar. */
  | 'sin-acuerdo'
  /** El encargo está en otra cadena que la acordada. */
  | 'cadena'
  /** No es de quien paga a quien cobra. */
  | 'partes'
  | 'moneda'
  | 'importe'
  /** Se creó antes de aceptar el trato: es otro encargo. */
  | 'antes'
  /** Menos plazo para entregar del acordado. */
  | 'plazo'
  /** Menos tiempo para aceptarlo: quien paga podría recuperar el dinero antes de tiempo. */
  | 'aceptar'
  /** Más revisión de la normal: quien cobra esperaría más a cobrar. */
  | 'revision';

/**
 * Si un encargo del escrow paga de verdad lo que el trato acordó, o qué falla.
 *
 * Lo comprueban el buzón antes de dar el trato por pagado y la web y la app
 * antes de decirle a nadie que empiece a trabajar: quien paga crea el encargo
 * con su wallet, y podría crearlo a mano con un plazo de una hora en vez de
 * siete días para recuperar el dinero en cuanto venza.
 *
 * Solo mira lo que no cambia después: un encargo ya entregado o cerrado sigue
 * siendo el que pagó el trato. Que no se use el mismo encargo para dos tratos
 * lo comprueba el buzón, que los ve todos.
 */
export function falloDelPago(
  t: Trato,
  e: EncargoDeTrato,
  monedas: Partial<Record<MonedaDeTrato, Address>>,
  /** El chainId de la cadena de donde se leyó el encargo. */
  cadena: number,
): FalloDelPago | null {
  const acordada = t.aceptado ? t.ofertas.find((o) => o.n === t.aceptado!.n) : undefined;
  if (!t.aceptado || !acordada) return 'sin-acuerdo';
  // Lo primero: un encargo de otra cadena no paga el trato aunque cuadre todo lo demás.
  if (cadenaDeTerminos(acordada.terminos) !== cadena) return 'cadena';
  const { paga, cobra } = partesDe(t);
  if (!paga || !cobra || e.client.toLowerCase() !== paga.toLowerCase() || e.worker.toLowerCase() !== cobra.toLowerCase()) {
    return 'partes';
  }
  const moneda = monedas[acordada.terminos.moneda];
  if (!moneda || e.currency.toLowerCase() !== moneda.toLowerCase()) return 'moneda';
  if (e.amount !== importeDeTrato(acordada.terminos)) return 'importe';
  const creado = Number(e.createdAt);
  if (creado * 1000 < t.aceptado.ts - RELOJ_S * 1000) return 'antes';
  const plazo = acordada.terminos.plazoDias * 86_400;
  if (Number(e.deadline) - creado < plazo - HOLGURA_DEL_PAGO_S) return 'plazo';
  // Quien paga bien da para aceptar el plazo menos un cuarto de hora.
  if (Number(e.acceptBy) - creado < plazo - 900 - HOLGURA_DEL_PAGO_S) return 'aceptar';
  if (e.reviewWindow > REVISION_DE_TRATO_HORAS * 3_600) return 'revision';
  return null;
}
