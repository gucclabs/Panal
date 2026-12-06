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
 * CRIPTOGRAFÍA
 *
 * XChaCha20-Poly1305 de @noble, como el resto del cifrado de Panal, con una
 * clave aleatoria de 32 bytes por trato y el id del trato como dato asociado:
 * un sobre de un trato no se puede pegar en otro.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { randomBytes } from '@noble/hashes/utils';
import { getAddress, keccak256, parseUnits, toBytes, type Address, type Hex } from 'viem';
import { aBase64, deBase64 } from './cifrado.js';

/** La versión del formato. Va dentro del hash de cada oferta y del cifrado. */
export const TRATO_V1 = 'panal-trato-1';

/** Lo que hace en el trato quien firma: pagar o cobrar. */
export type RolDeTrato = 'paga' | 'cobra';

/** Las monedas del escrow V3. */
export type MonedaDeTrato = '$PANAL' | 'USDC' | 'MON';
export const MONEDAS_DE_TRATO: readonly MonedaDeTrato[] = ['$PANAL', 'USDC', 'MON'];

export const DECIMALES_DE_TRATO: Record<MonedaDeTrato, number> = { $PANAL: 18, USDC: 6, MON: 18 };

/** Los mínimos del escrow V3 (`MIN_AMOUNT_*`): por debajo, pagar revierte. */
export const MINIMO_DE_TRATO: Record<MonedaDeTrato, string> = { $PANAL: '1', USDC: '0.01', MON: '0.001' };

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

/** Qué falla en unos términos, o null si valen. */
export function falloDeTerminos(t: TerminosDeTrato): 'moneda' | 'precio' | 'minimo' | 'plazo' | null {
  if (!MONEDAS_DE_TRATO.includes(t.moneda)) return 'moneda';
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
  v: 1;
  id: string;
  /** Lo que hace quien lo abrió. La otra parte hace lo contrario. */
  rolDelCreador: RolDeTrato;
  creador: Address;
  /** La otra parte: queda fijada con su primera oferta o al aceptar. Hasta entonces, cualquiera con el enlace. */
  otra: Address | null;
  ofertas: OfertaDeTrato[];
  aceptado?: { por: Address; n: number; firma: Hex; ts: number };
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

/** El hash que firma quien hace una oferta: cubre los términos y el sobre, en un orden fijo. */
export function hashDeOferta(
  id: string,
  n: number,
  de: Address,
  rol: RolDeTrato,
  terminos: TerminosDeTrato,
  sobre: string,
): Hex {
  const canonico = JSON.stringify({
    v: TRATO_V1,
    id,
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

function lineaDeTerminos(t: TerminosDeTrato): string {
  return `${t.precio} ${t.moneda}, ${t.plazoDias} ${t.plazoDias === 1 ? 'día' : 'días'}`;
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
  monedas: Record<MonedaDeTrato, Address>,
): FalloDelPago | null {
  const acordada = t.aceptado ? t.ofertas.find((o) => o.n === t.aceptado!.n) : undefined;
  if (!t.aceptado || !acordada) return 'sin-acuerdo';
  const { paga, cobra } = partesDe(t);
  if (!paga || !cobra || e.client.toLowerCase() !== paga.toLowerCase() || e.worker.toLowerCase() !== cobra.toLowerCase()) {
    return 'partes';
  }
  if (e.currency.toLowerCase() !== monedas[acordada.terminos.moneda].toLowerCase()) return 'moneda';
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
