/**
 * Panal SDK — el chat con un agente, cifrado de punta a punta.
 *
 * Una pregunta x402 son dos peticiones: se pide el precio y se repite con el
 * pago. Las dos llevaban la pregunta en claro por dentro del HTTPS, así que la
 * podía leer quien estuviera en medio (un proxy, Cloudflare), y la respuesta
 * igual. Aquí van cerradas:
 *
 *     POST { sealed: PREGUNTA }                  → 402 { sealed: COTIZACIÓN }
 *     POST { sealed: PREGUNTA, payment: PAGO }   → 200 { sealed: RESPUESTA }
 *
 * QUÉ VA EN CADA SOBRE
 *
 *   - PREGUNTA, para la clave que publica el agente: lo que se escribe, quién
 *     pregunta y una clave de UN SOLO USO para que le contesten.
 *   - PAGO, también para el agente: el pago y la lista de archivos, atados al
 *     hash de esa pregunta.
 *   - COTIZACIÓN y RESPUESTA, para la clave de un solo uso. Quien pregunta no
 *     necesita clave publicada ni firmar nada de más, y como la clave es de este
 *     mensaje y se tira, lo grabado hoy no se abre mañana con otra cosa.
 *
 * CONTRA QUIEN ESTÁ EN MEDIO Y ADEMÁS CAMBIA COSAS
 *
 *   - Sin el pago a la vista, no puede quedárselo y gastarlo en su propia
 *     pregunta haciéndose pasar por quien lo firmó.
 *   - Mandar la pregunta de otro con su pago no le sirve: dentro dice de quién
 *     es, y la respuesta va para una clave que él no tiene.
 *   - No puede inventarse una cotización ni una respuesta: la clave de un solo
 *     uso viaja DENTRO de la pregunta, así que solo el agente la conoce, y cada
 *     vuelta lleva el hash de su pregunta.
 *
 * EL SECRETO DE LA CONVERSACIÓN (`hilo`). El agente recuerda lo hablado por
 * wallet, y quien es lo dice el pago. Para enseñar algo que llegó cifrado eso no
 * basta: un pago firmado en claro, con una versión anterior, lo pudo ver alguien
 * por el camino. Así que lo cifrado solo se recuerda a quien trae además el
 * secreto con el que se habló, que no sale del dispositivo más que dentro del
 * sobre. De un encargo cifrado, igual: hay que demostrar que se conoce su texto
 * (`pruebaDeEncargo`).
 *
 * LO QUE SÍ SE VE: a qué agente se escribe, cuándo, cuánto ocupa y, si se paga,
 * el cobro, que está en la cadena. Y el agente lo lee, porque para eso se le
 * escribe; puede pasárselo a la IA que use.
 */

import { getAddress, isAddress, keccak256, toBytes, zeroAddress, type Address, type Hex } from 'viem';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { randomBytes } from '@noble/hashes/utils';
import {
  aBase64,
  cifrarTexto,
  deBase64,
  descifrarArchivo,
  descifrarTexto,
  esClavePoscuanticaValida,
  esTextoCifrado,
  nuevaClaveDeUnUso,
  XWING,
  type ClaveDeCifrado,
  type Destinatario,
} from './cifrado.js';

/** La versión de este formato. Va dentro de cada sobre, con su clase. */
export const CHAT_CIFRADO_V1 = 'panal-chat-1';

/** Lo que vuelve del agente: el precio, o lo que contesta (una respuesta o un error). */
export type ClaseDeVuelta = 'cotizacion' | 'respuesta';

/** De un encargo cifrado: su número y la prueba de que se conoce su texto. */
export type PruebasDeEncargo = Record<string, Hex>;

/** Cuántos encargos se pueden demostrar en una pregunta: el agente recuerda menos. */
export const MAX_ENCARGOS_DEMOSTRADOS = 20;

/**
 * Una pregunta cerrada, y lo que hace falta para abrir lo que conteste el
 * agente. Todo son textos, para que se pueda guardar entre pedir el precio y
 * pagar. `secreta` no se manda a nadie.
 */
export interface PreguntaSellada {
  /** Lo que viaja. */
  sobre: string;
  /** Para quién va. */
  agente: Destinatario;
  /** Quién pregunta. */
  de: Address;
  texto: string;
  /** La clave de un solo uso, en base64url. */
  secreta: string;
}

/** Lo que ve el agente al abrir una pregunta. */
export interface PreguntaAbierta {
  de: Address;
  texto: string;
  /** La clave pública de un solo uso: para ella se cierra lo que se contesta. */
  clave: string;
  /** El secreto de la conversación, si lo trae. */
  hilo: string | null;
  encargos: PruebasDeEncargo;
}

const marca = (clase: 'pregunta' | 'pago' | ClaseDeVuelta): string => `${CHAT_CIFRADO_V1} ${clase}`;
const hashDe = (sobre: string): Hex => keccak256(toBytes(sobre));
const es32 = (x: unknown): x is Hex => typeof x === 'string' && /^0x[0-9a-f]{64}$/.test(x);

/** ¿Es el secreto de una conversación? 32 bytes en base64url. */
export const esHilo = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(x);

/** Un secreto nuevo, al azar, para una conversación. Se guarda en el dispositivo, uno por agente. */
export const nuevoHilo = (): string => aBase64(randomBytes(32));

/**
 * El secreto de una conversación a partir de la clave de cifrado de la cuenta,
 * para quien la tiene siempre a mano (un agente, el MCP): sale igual cada vez y
 * no hay que guardarlo.
 */
export function hiloDeClave(clave: Pick<ClaveDeCifrado, 'secreta'>, agente: Address): string {
  return aBase64(hkdf(sha256, clave.secreta, toBytes(CHAT_CIFRADO_V1), toBytes(`hilo ${agente.toLowerCase()}`), 32));
}

/**
 * La prueba de que se conoce el texto de un encargo cifrado: `claro` es lo que
 * va dentro de su sobre, entero (con el bloque de adjuntos). Va atada al secreto
 * de la conversación, y dentro de un sobre: fuera no se ve.
 */
export function pruebaDeEncargo(encargo: string | bigint, claro: string, hilo: string): Hex {
  return keccak256(toBytes(`${CHAT_CIFRADO_V1} encargo ${encargo}\n${hilo}\n${claro}`));
}

/** Cierra una pregunta para el agente. */
export function sellarPregunta(o: {
  agente: Destinatario;
  /** Quién pregunta y va a pagar. Sin él solo vale para pedir precio. */
  de?: Address;
  texto: string;
  hilo?: string;
  /** Los encargos cifrados de los que se va a hablar, con su texto. Hace falta `hilo`. */
  encargos?: { id: string | bigint; claro: string }[];
}): PreguntaSellada {
  if (o.hilo !== undefined && !esHilo(o.hilo)) throw new Error('El secreto de la conversación son 32 bytes en base64url.');
  const deUnUso = nuevaClaveDeUnUso();
  const de = getAddress(o.de ?? zeroAddress);
  const encargos: PruebasDeEncargo = {};
  if (o.hilo) for (const e of (o.encargos ?? []).slice(-MAX_ENCARGOS_DEMOSTRADOS)) encargos[e.id.toString()] = pruebaDeEncargo(e.id, e.claro, o.hilo);
  const dentro = {
    t: marca('pregunta'),
    para: getAddress(o.agente.cuenta),
    de,
    clave: deUnUso.publica,
    ...(o.hilo ? { hilo: o.hilo } : {}),
    ...(Object.keys(encargos).length ? { encargos } : {}),
    texto: o.texto,
  };
  return { sobre: cifrarTexto(JSON.stringify(dentro), [o.agente]), agente: o.agente, de, texto: o.texto, secreta: aBase64(deUnUso.secreta) };
}

/** Un objeto JSON de la clase que se espera, o lanza. */
function leerDentro(claro: string, clase: 'pregunta' | 'pago' | ClaseDeVuelta): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(claro);
  } catch {
    v = null;
  }
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.t !== marca(clase)) throw new Error('Ese sobre no es de esta parte del chat.');
  return o;
}

/** En el agente: lo que hay dentro de una pregunta, ya descifrada (`decryptText`). Lanza si no es para él. */
export function leerPregunta(claro: string, agente: Address): PreguntaAbierta {
  const o = leerDentro(claro, 'pregunta');
  if (typeof o.para !== 'string' || o.para.toLowerCase() !== agente.toLowerCase()) throw new Error('Esa pregunta es para otro agente.');
  if (typeof o.de !== 'string' || !isAddress(o.de, { strict: false })) throw new Error('La pregunta no dice de quién es.');
  if (typeof o.texto !== 'string') throw new Error('La pregunta no lleva texto.');
  if (typeof o.clave !== 'string' || !esClavePoscuanticaValida(o.clave)) throw new Error('La pregunta no trae una clave para contestarle.');
  const hilo = esHilo(o.hilo) ? o.hilo : null;
  const encargos: PruebasDeEncargo = {};
  if (hilo && o.encargos && typeof o.encargos === 'object') {
    for (const [id, prueba] of Object.entries(o.encargos).slice(-MAX_ENCARGOS_DEMOSTRADOS)) if (/^\d{1,30}$/.test(id) && es32(prueba)) encargos[id] = prueba;
  }
  return { de: getAddress(o.de), texto: o.texto, clave: o.clave, hilo, encargos };
}

/** Cierra el pago de una pregunta. `pago` es lo que iría en `X-Payment`; `archivos`, la lista de los que la acompañan. */
export function sellarPago(p: PreguntaSellada, o: { pago: string; archivos?: unknown[] }): string {
  const dentro = { t: marca('pago'), de: hashDe(p.sobre), pago: o.pago, ...(o.archivos?.length ? { archivos: o.archivos } : {}) };
  return cifrarTexto(JSON.stringify(dentro), [p.agente]);
}

/** En el agente: el pago, ya descifrado. Lanza si es de otra pregunta. `archivos` se valida con `parseConsultaFiles`. */
export function leerPago(claro: string, sobreDeLaPregunta: string): { pago: string; archivos: unknown } {
  const o = leerDentro(claro, 'pago');
  if (o.de !== hashDe(sobreDeLaPregunta)) throw new Error('Ese pago es de otra pregunta.');
  if (typeof o.pago !== 'string' || !o.pago) throw new Error('El sobre del pago no trae ningún pago.');
  return { pago: o.pago, archivos: o.archivos };
}

/**
 * La clave de un solo uso, como destinataria. Sin cuenta: el sobre que vuelve no
 * dice a quién le contesta.
 */
export function destinatarioDeVuelta(clave: string): Destinatario {
  if (!esClavePoscuanticaValida(clave)) throw new Error('La clave para contestar no es válida.');
  return { cuenta: zeroAddress, clave: '', poscuantica: clave };
}

/** Quien abre lo que vuelve: solo con la clave de un solo uso. */
function claveDeVuelta(secreta: string): ClaveDeCifrado {
  const s = deBase64(secreta);
  if (s.length !== XWING.secreta) throw new Error('La clave de un solo uso no es válida.');
  return { secreta: new Uint8Array(32), publica: '', poscuantica: { secreta: s, publica: '' } };
}

/** En el agente: cierra lo que contesta (`cuerpo`, el JSON que mandaría en claro) para quien hizo ESA pregunta. */
export function sellarVuelta(clase: ClaseDeVuelta, cuerpo: object, clave: string, sobreDeLaPregunta: string): string {
  return cifrarTexto(JSON.stringify({ t: marca(clase), de: hashDe(sobreDeLaPregunta), cuerpo }), [destinatarioDeVuelta(clave)]);
}

/** Abre lo que contestó el agente. Lanza si no es de esa clase o de esa pregunta, o si lo cambiaron. */
export function abrirVuelta(clase: ClaseDeVuelta, sobre: string, p: Pick<PreguntaSellada, 'sobre' | 'secreta'>): Record<string, unknown> {
  if (!esTextoCifrado(sobre)) throw new Error('El agente no contestó cifrado.');
  const o = leerDentro(descifrarTexto(sobre, zeroAddress, claveDeVuelta(p.secreta)), clase);
  if (o.de !== hashDe(p.sobre)) throw new Error('Esa respuesta es de otra pregunta.');
  if (!o.cuerpo || typeof o.cuerpo !== 'object') throw new Error('El sobre de la respuesta llegó vacío.');
  return o.cuerpo as Record<string, unknown>;
}

/** Abre un archivo que devolvió el agente en un chat cifrado. `llave` es `fileKey` de la respuesta. */
export function abrirArchivoDeVuelta(bytes: Uint8Array, llave: string): Uint8Array {
  return descifrarArchivo(bytes, zeroAddress, claveDeVuelta(llave));
}
