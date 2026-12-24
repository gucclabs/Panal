/**
 * Panal — lo que la wallet del teléfono acepta firmar.
 *
 * POR QUÉ EXISTE
 *
 * La wallet del teléfono firma sin pantalla propia: con el PIN puesto, lo que
 * llega al conector se firma. Las hojas de Panal hacen de esa pantalla, pero
 * el conector no sabía si lo que le pedían venía de una hoja o de cualquier
 * otro sitio. Un fallo, o código colado en la app, podía pedirle un `transfer`
 * a un desconocido o un permit por todo el saldo, y salía firmado.
 *
 * Esto es la lista de lo que SÍ firma. Todo lo demás se para aquí, antes de
 * tocar la clave:
 *
 *   - Transacciones a los escrows v2 y v2.5 (aprobar y pactar, solo lo que la
 *     pantalla acaba de enseñar: `permitirSoltar`), al
 *     registro (dar de alta y editar el agente propio), a PanalPrices (los
 *     precios propios en otras monedas) y a $PANAL o USDC solo `approve` con
 *     un escrow de beneficiario (USDC, solo al v2.5, que es el que lo cobra).
 *     `createTaskWithPermit` del v2.5 no: la app contrata con approve.
 *   - En los tablones con reglas (PanalTablon v2 y v2.5), lo que no pone
 *     dinero a favor de nadie: coger, ofertar, aprobar, disputar, cerrar,
 *     cobrar, pactar un reparto con quien ya lo tiene asignado… Publicar
 *     (`post`) y elegir una oferta (`choose`) solo los que la hoja acaba de
 *     enseñar, como un `createTask`: los dos dejan el dinero camino de un
 *     agente. Y el `approve` de $PANAL o USDC a un tablón, solo por lo que esa
 *     hoja confirmó y en esa moneda. Ni contratos nuevos, ni MON suelto, ni
 *     `transfer`: mandar a otra wallet va por `lib/enviar.ts`, con su propia
 *     pantalla de confirmar, y no pasa por el conector.
 *   - `createTask`, además, solo el que la persona acaba de confirmar en la
 *     hoja de encargar: mismo agente, mismo importe, misma moneda. Es la única
 *     llamada al escrow que pone dinero a favor de un tercero; uno hacia un
 *     desconocido le bloquearía el saldo, y si nadie disputa, a los tres días
 *     de «entregar» lo cobra.
 *   - Mensajes, solo los de Panal: `Panal brief #12`, `Panal resultado #12 · …`,
 *     los del buzón del tablón con reglas y los de subir y leer los archivos
 *     de un mensaje del chat. Los de un trato (ofrecer, aceptar, cancelar),
 *     solo el texto exacto que la pantalla del trato acaba de enseñar.
 *   - Datos tipados, solo el permit de x402 en una moneda que Panal acepta
 *     ($PANAL, GHO, USDC o AUSD), al agente, por el importe y EN LA MONEDA que
 *     enseñó la hoja del chat, y que caduque pronto.
 *   - Y el pago por mensaje en MON, que no se firma sino que se MANDA: una
 *     transferencia sin datos, al agente y por el importe exacto que enseñó
 *     la hoja del chat. El regalo de gas de un trato va igual: a quien cobra
 *     y por lo que enseñó el botón. Son el único MON suelto que sale por aquí.
 *
 * Lo que una hoja confirma se ARMA aquí justo antes de firmar y se GASTA al
 * firmar: vale para una firma y caduca a los pocos minutos.
 *
 * EN BASE (11-dic-2026), solo lo de los tratos: el escrow de Base (con el
 * mismo `createTask` armado por la hoja), el registro de Base (el alta de
 * quien cobra), el `approve` de USDC de Base a ese escrow y el regalo de gas
 * en ETH. Nada más: ni tablón, ni precios, ni nombres. Y todo se mira POR
 * CADENA, porque varias direcciones de Base son en Monad otros contratos (el
 * escrow de Base está donde la reputación del v2.5 de Monad): lo que se
 * permite en una no vale en la otra.
 *
 * Solo cubre la wallet del teléfono. Con una wallet de fuera (WalletConnect)
 * firma ella, con su pantalla, y lo armado aquí caduca sin usarse.
 */

import { decodeFunctionData, erc20Abi, hexToString, isAddressEqual, isHex } from 'viem';
import type { Abi, Address, Hex, TypedDataDefinition } from 'viem';
import { panalEscrowV2Abi, panalRegistryV2Abi, panalTokenAbi } from '@/contracts/abis';
import {
  NATIVE_CURRENCY,
  PANAL_ESCROW_V2_5_ADDRESS,
  PANAL_ESCROW_V2_ADDRESS,
  PANAL_PRICES_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  PANAL_TABLON_ADDRESS,
  PANAL_TABLON_V2_5_ADDRESS,
  PANAL_TOKEN_ADDRESS,
  USDC_TOKEN_ADDRESS,
  V2_5_ENABLED,
  BASE_ENABLED,
  PANAL_ESCROW_BASE_ADDRESS,
  USDC_BASE_ADDRESS,
  activeChain,
  registroDe,
} from '@/contracts/config';
import {
  BASE_MAINNET,
  CADENA_BASE,
  X402_NATIVE,
  idDeBase,
  idDelV2_5,
  panalEscrowV2_5Abi,
  panalPricesAbi,
  panalTablonAbi,
  panalTablonV2_5Abi,
  x402Currency,
} from '@panal/sdk';
import { esFirmaDelCifrado } from '~/lib/firmaCifrado';
import { textos } from '~/i18n/idiomas';

/** Cuánto vale lo armado por una hoja. Da para minar un `approve` y volver. */
export const VIDA_PERMISO_MS = 5 * 60_000;

/**
 * El plazo más largo que se acepta en un permit. Las cotizaciones de x402
 * caducan a los 5 minutos (`QUOTE_TTL_S` del SDK); esto deja margen sin
 * firmar algo que siga valiendo mañana.
 */
export const PLAZO_MAX_PERMIT_S = 15 * 60;

/**
 * Los mensajes de Panal, enteros. Los arman `src/lib/botEndpoint.ts`,
 * `src/lib/conversacion.ts` y, los del tablón con reglas, `tablon-reglas.ts`
 * del SDK; la entrega lleva dentro el hash de lo entregado. `archivo` abre la
 * subida de los adjuntos del encargo o de los archivos de la entrega: sin él,
 * la app no podía mandar ningún archivo por el tablón.
 *
 * `conversación` abre la conversación de un encargo pagado (leer, escribir y
 * los archivos, también los grandes). Faltaba desde que la conversación llegó
 * a la app (6-nov-2026): con la wallet del teléfono se bloqueaba la firma y la
 * hoja no pasaba de «firmar». No mueve dinero ni abre nada que no sea de las
 * dos partes del encargo, y caduca a los 14 minutos.
 */
const MENSAJES_DE_PANAL =
  /^Panal (brief #\d+|(resultado|encargo|entrega|conversación) #\d+ · \d+|tablón con reglas · ((encargo|resultado|archivo) #\d+|entrega #\d+ · 0x[0-9a-f]{64}) · \d+)$/;

/**
 * Los del buzón para los archivos de un mensaje del chat (x402): dejar uno a
 * nombre del agente y leer los que devolvió. Los arma el SDK
 * (`sdk/src/consultas.ts`). No mueven dinero ni abren nada que no sea de esta
 * cuenta o vaya para ella, y caducan a los pocos minutos.
 */
const MENSAJES_DE_ARCHIVOS = [
  /^Panal: dejo un archivo para 0x[0-9a-fA-F]{40}\nhash: 0x[0-9a-f]{64}\nexpira: \d+$/,
  /^Panal: leer el archivo 0x[0-9a-f]{64}\nexpira: \d+$/,
];

/**
 * Lo demás que se firma en PanalTablon. Nada de esto pone dinero nuevo a favor
 * de nadie; `approve` y los pactos, que sueltan el que ya estaba, pasan además
 * por `revisarSuelta`.
 */
const TABLON_SIN_HOJA = new Set([
  'take',
  'applyFor',
  'withdrawOffer',
  'setCategories',
  'withdrawJob',
  'approve',
  'dispute',
  'settle',
  'expire',
  'autoAssign',
  'claim',
  // Solo en el v2.5: ampliar el plazo y pactar un reparto con quien ya lo
  // tiene asignado (el dinero ya iba para él si se aprobaba).
  'extendDeadline',
  'proposeSettlement',
  'acceptSettlement',
]);

/* ── los contratos de Panal, por versión ────────────────────────────────── */

/** Los escrows: el v2 y, donde está desplegado, el v2.5 (24-nov-2026). */
export function esEscrow(a: Address): 'v2' | 'v2_5' | null {
  if (isAddressEqual(a, PANAL_ESCROW_V2_ADDRESS)) return 'v2';
  if (V2_5_ENABLED && isAddressEqual(a, PANAL_ESCROW_V2_5_ADDRESS)) return 'v2_5';
  return null;
}

/** Los tablones con reglas: el v2 y el v2.5. */
export function esTablon(a: Address): 'v2' | 'v2_5' | null {
  if (isAddressEqual(a, PANAL_TABLON_ADDRESS)) return 'v2';
  if (V2_5_ENABLED && isAddressEqual(a, PANAL_TABLON_V2_5_ADDRESS)) return 'v2_5';
  return null;
}

/** Los tokens que se aprueban a un escrow o a un tablón: $PANAL y, en el v2.5, USDC. */
export function esTokenDePago(a: Address): boolean {
  return isAddressEqual(a, PANAL_TOKEN_ADDRESS) || (V2_5_ENABLED && isAddressEqual(a, USDC_TOKEN_ADDRESS));
}

export function abiDelEscrow(v: 'v2' | 'v2_5'): Abi {
  return (v === 'v2_5' ? panalEscrowV2_5Abi : panalEscrowV2Abi) as unknown as Abi;
}

export function abiDelTablon(v: 'v2' | 'v2_5'): Abi {
  return (v === 'v2_5' ? panalTablonV2_5Abi : panalTablonAbi) as unknown as Abi;
}

/**
 * Los datos de un `createTask`, sea del v2 (argumentos sueltos) o del v2.5
 * (una tupla con las ventanas de aceptar y de revisión).
 */
export function datosDeCreateTask(
  v: 'v2' | 'v2_5',
  args: readonly unknown[],
): { worker: Address; currency: Address; amount: bigint } {
  if (v === 'v2_5') {
    const [p] = args as readonly [{ worker: Address; currency: Address; amount: bigint }];
    return { worker: p.worker, currency: p.currency, amount: p.amount };
  }
  const [worker, , , currency, amount] = args as readonly [Address, Hex, bigint, Address, bigint];
  return { worker, currency, amount };
}

/** La forma de EIP-2612. Con otros campos, la misma firma significaría otra cosa. */
const CAMPOS_PERMIT = [
  ['owner', 'address'],
  ['spender', 'address'],
  ['value', 'uint256'],
  ['nonce', 'uint256'],
  ['deadline', 'uint256'],
];

/** Una firma que la wallet del teléfono se niega a hacer. */
export class FirmaBloqueada extends Error {
  /** Qué se pidió, para el registro; a la persona le llega el texto traducido. */
  readonly detalle: string;

  constructor(detalle: string) {
    super(textos().comun.firmaBloqueada);
    this.name = 'FirmaBloqueada';
    this.detalle = detalle;
  }
}

function bloquear(detalle: string): never {
  console.warn('[panal] firma bloqueada:', detalle);
  throw new FirmaBloqueada(detalle);
}

/* ── lo que arman las hojas ─────────────────────────────────────────────── */

interface EncargoArmado {
  worker: Address;
  amount: bigint;
  currency: Address;
  /** La cadena donde se paga: un encargo armado para Base no se firma en Monad, ni al revés. */
  cadena: number;
  vence: number;
}

interface PagoArmado {
  spender: Address;
  value: bigint;
  /** El token que enseñó la hoja: un permit en otro, aunque sea por lo mismo, no es lo confirmado. */
  token: Address;
  /** La cadena del pago: el regalo de gas de un trato de Base va en ETH, en Base. */
  cadena: number;
  vence: number;
}

interface TablonArmado {
  funcion: 'post' | 'choose';
  /** Al publicar, el depósito; al elegir, la diferencia que se pone (0 si no pide más). */
  amount: bigint;
  currency: Address;
  /** Al elegir: qué encargo y a quién. */
  jobId?: bigint;
  agente?: Address;
  /** La cadena del tablón (sin ella, Monad): lo armado para Base no se gasta en Monad. */
  cadena?: number;
  vence: number;
}

/** Una llamada que suelta el dinero de un encargo, tal como la enseñó la pantalla. */
interface SueltaArmada {
  a: Address;
  funcion: string;
  /** Los argumentos en texto: el número, y la nota o el reparto. */
  args: string;
  cadena: number;
  vence: number;
}

let encargo: EncargoArmado | null = null;
let pago: PagoArmado | null = null;
let tablon: TablonArmado | null = null;
let suelta: SueltaArmada | null = null;
let mensajeDeTrato: { texto: string; vence: number } | null = null;
let mensajeDeRegalo: { texto: string; vence: number } | null = null;

/** La hoja de encargar, justo antes de pedir el `createTask`. */
export function permitirEncargo(
  e: { worker: Address; amount: bigint; currency: Address; cadena?: number },
  ahora = Date.now(),
): void {
  encargo = { ...e, cadena: e.cadena ?? activeChain.id, vence: ahora + VIDA_PERMISO_MS };
}

/** La hoja del chat, justo antes de firmar el permit de x402. */
export function permitirPago(
  p: { spender: Address; value: bigint; token: Address; cadena?: number },
  ahora = Date.now(),
): void {
  pago = { ...p, cadena: p.cadena ?? activeChain.id, vence: ahora + VIDA_PERMISO_MS };
}

/** La hoja del tablón, justo antes de publicar o de elegir una oferta. */
export function permitirTablon(t: Omit<TablonArmado, 'vence'>, ahora = Date.now()): void {
  tablon = { ...t, vence: ahora + VIDA_PERMISO_MS };
}

/**
 * Lo que suelta el dinero de un encargo a la otra parte: aprobar y pactar. En el
 * escrow y en los tablones, con las mismas palabras que el contrato.
 */
const SUELTA_DINERO = new Set(['approveAndRelease', 'approve', 'proposeSettlement', 'acceptSettlement']);

/**
 * La pantalla de aprobar o la de pactar, justo antes de firmar. Pasa solo esa
 * llamada: el mismo encargo, con esa nota o ese reparto, en su cadena, y una vez.
 */
export function permitirSoltar(
  ll: { address: Address; functionName: string; args?: readonly unknown[]; chainId?: number },
  ahora = Date.now(),
): void {
  suelta = {
    a: ll.address,
    funcion: ll.functionName,
    args: (ll.args ?? []).map(String).join(','),
    cadena: ll.chainId ?? activeChain.id,
    vence: ahora + VIDA_PERMISO_MS,
  };
}

/** Si la llamada suelta dinero, tiene que ser la que se acaba de enseñar. Se gasta aquí. */
function revisarSuelta(a: Address, funcion: string, args: readonly unknown[] | undefined, cadena: number, ahora: number): void {
  if (!SUELTA_DINERO.has(funcion)) return;
  const s = suelta;
  const pedido = (args ?? []).map(String).join(',');
  if (!s || s.vence < ahora || s.cadena !== cadena || !isAddressEqual(s.a, a) || s.funcion !== funcion || s.args !== pedido) {
    bloquear(`${funcion}(${pedido}) que ninguna pantalla ha confirmado`);
  }
  suelta = null;
}

/**
 * El regalo de gas de un trato: quien paga le manda MON a quien cobra para que
 * pueda darse de alta. Es una transferencia suelta, así que pasa por la misma
 * puerta que el MON por mensaje: sin datos, a esa cuenta y por ese importe.
 */
export function permitirRegaloDeGas(r: { destino: Address; value: bigint; cadena?: number }, ahora = Date.now()): void {
  permitirPago({ spender: r.destino, value: r.value, token: X402_NATIVE, cadena: r.cadena }, ahora);
}

/**
 * La pantalla del trato, justo antes de firmar una oferta, una aceptación o
 * una cancelación. No mueven dinero, pero comprometen: la oferta aceptada es
 * lo que después se paga. Por eso no basta con la forma: pasa solo este
 * texto, entero, y una vez.
 */
export function permitirMensajeDeTrato(texto: string, ahora = Date.now()): void {
  mensajeDeTrato = { texto, vence: ahora + VIDA_PERMISO_MS };
}

/**
 * La hoja del chat, justo antes de firmar un mensaje de regalo (`giftMessage`
 * del SDK): quien compró a un agente demuestra que la wallet es suya y
 * pregunta gratis. No mueve dinero, pero pasa solo el texto que la hoja acaba
 * de enseñar, entero y una vez, como los de un trato.
 */
export function permitirMensajeDeRegalo(texto: string, ahora = Date.now()): void {
  mensajeDeRegalo = { texto, vence: ahora + VIDA_PERMISO_MS };
}

/** Al cerrar la sesión no queda nada armado para la siguiente. */
export function olvidarPermisos(): void {
  encargo = null;
  pago = null;
  tablon = null;
  suelta = null;
  mensajeDeTrato = null;
  mensajeDeRegalo = null;
}

/* ── las comprobaciones ─────────────────────────────────────────────────── */

function decodificar(abi: Abi, datos: Hex, contrato: string) {
  try {
    return decodeFunctionData({ abi, data: datos });
  } catch {
    return bloquear(`una llamada que ${contrato} no tiene (${datos.slice(0, 10)})`);
  }
}

/**
 * Una transacción en una cadena (sin decirla, Monad). Lanza `FirmaBloqueada`
 * si no es de las que se firman ahí.
 */
export function revisarTransaccion(
  t: { to?: Address; data?: Hex; value?: bigint },
  ahora = Date.now(),
  cadena: number = activeChain.id,
): void {
  if (!t.to) bloquear('crear un contrato');
  if (cadena === CADENA_BASE) return revisarEnBase(t as { to: Address; data?: Hex; value?: bigint }, ahora);
  if (cadena !== activeChain.id) bloquear(`una transacción en la cadena ${cadena}`);
  const valor = t.value ?? 0n;
  const datos = t.data ?? '0x';

  // MON por mensaje: la transferencia que la hoja del chat acaba de enseñar.
  // Sin datos —una transferencia, no una llamada—, al agente y por el importe
  // exacto, que lleva unas unidades al azar y no se repite. El regalo de gas de
  // un trato entra por aquí también (`permitirRegaloDeGas`).
  const p = pago;
  if (p && p.vence >= ahora && p.cadena === cadena && isAddressEqual(p.token, X402_NATIVE) && isAddressEqual(t.to, p.spender)) {
    if (datos !== '0x' || valor !== p.value) {
      bloquear(`un pago en MON a ${t.to} por ${valor}, y la hoja confirmó ${p.value} sin datos`);
    }
    pago = null;
    return;
  }

  const escrow = esEscrow(t.to);
  if (escrow) {
    const llamada = decodificar(abiDelEscrow(escrow), datos, 'el escrow');
    // Con permit, el dinero sale sin un approve que la hoja enseñe: la app no lo usa.
    if (llamada.functionName === 'createTaskWithPermit') bloquear('createTaskWithPermit: la app contrata con approve');
    if (llamada.functionName !== 'createTask') {
      if (valor !== 0n) bloquear(`MON a ${llamada.functionName}, que no lo cobra`);
      revisarSuelta(t.to, llamada.functionName, llamada.args, cadena, ahora);
      return;
    }
    const { worker, currency, amount } = datosDeCreateTask(escrow, llamada.args ?? []);
    const e = encargo;
    if (!e || e.vence < ahora || e.cadena !== cadena) bloquear('un createTask que ninguna hoja ha confirmado');
    if (!isAddressEqual(worker, e.worker) || !isAddressEqual(currency, e.currency) || amount !== e.amount) {
      bloquear(`un createTask a ${worker} por ${amount}, y la hoja confirmó ${e.worker} por ${e.amount}`);
    }
    if (valor !== (isAddressEqual(currency, NATIVE_CURRENCY) ? amount : 0n)) {
      bloquear(`un createTask que manda ${valor} wei de MON por un encargo de ${amount}`);
    }
    encargo = null;
    return;
  }

  const tablonV = esTablon(t.to);
  if (tablonV) return revisarEnElTablon(t.to, abiDelTablon(tablonV), tablonV === 'v2_5' ? idDelV2_5 : (n) => n, datos, valor, ahora, cadena);

  // El registro V3 (interfaz del v2). El V2 ya no: lo que se escribiera ahí
  // después de que el agente tocara el V3 no lo vería nadie.
  if (isAddressEqual(t.to, PANAL_REGISTRY_V3_ADDRESS)) {
    decodificar(panalRegistryV2Abi, datos, 'el registro');
    if (valor !== 0n) bloquear('MON al registro');
    return;
  }

  // Los precios propios en otras monedas (v2.5): no mueven dinero de nadie.
  if (V2_5_ENABLED && isAddressEqual(t.to, PANAL_PRICES_ADDRESS)) {
    const llamada = decodificar(panalPricesAbi as unknown as Abi, datos, 'PanalPrices');
    if (llamada.functionName !== 'setPrices') bloquear(`PanalPrices.${llamada.functionName}`);
    if (valor !== 0n) bloquear('MON a PanalPrices');
    return;
  }

  if (esTokenDePago(t.to)) {
    const esUsdc = !isAddressEqual(t.to, PANAL_TOKEN_ADDRESS);
    const nombre = esUsdc ? 'USDC' : '$PANAL';
    const llamada = decodificar((esUsdc ? erc20Abi : panalTokenAbi) as Abi, datos, nombre);
    const [beneficiario, cuanto] = (llamada.args ?? []) as readonly [Address, bigint];
    if (llamada.functionName !== 'approve') bloquear(`${nombre}.${llamada.functionName}: solo se firma approve`);
    const aEscrow = esEscrow(beneficiario);
    if (esTablon(beneficiario)) {
      // A un tablón, solo lo que la hoja enseñó en esa moneda. No se gasta
      // aquí: detrás viene el `post` o el `choose`, que es lo que lo consume.
      const a = tablon;
      if (!a || a.vence < ahora || (a.cadena ?? activeChain.id) !== activeChain.id || !isAddressEqual(a.currency, t.to) || cuanto !== a.amount) {
        bloquear(`aprobar ${cuanto} ${nombre} al tablón, y ninguna hoja lo ha confirmado`);
      }
    } else if (!aEscrow || (esUsdc && aEscrow !== 'v2_5')) {
      // USDC solo lo cobra el escrow v2.5: aprobárselo al v2 no sirve de nada.
      bloquear(`${nombre}.approve a ${beneficiario}: solo se aprueba a un escrow o a un tablón que lo cobre`);
    }
    if (valor !== 0n) bloquear(`MON a ${nombre}`);
    return;
  }

  bloquear(`una transacción a ${t.to}, que no es un contrato de Panal`);
}

/**
 * Una llamada a un tablón con reglas, en su cadena. Publicar y elegir mueven
 * dinero: pasan solo si una hoja lo acaba de enseñar, por ese importe, en esa
 * moneda y EN ESA CADENA. Lo demás de `TABLON_SIN_HOJA` no cobra nada.
 *
 * `deFuera` pasa el número de la cadena al de fuera, que es el que arman las
 * hojas: tal cual en el v2, +1e9 en el v2.5 de Monad, +2e9 en Base.
 */
function revisarEnElTablon(
  contrato: Address,
  abi: Abi,
  deFuera: (enLaCadena: bigint) => bigint,
  datos: Hex,
  valor: bigint,
  ahora: number,
  cadena: number,
): void {
  const nativa = cadena === CADENA_BASE ? 'ETH' : 'MON';
  const llamada = decodificar(abi, datos, 'el tablón');
  const fn = llamada.functionName;
  if (fn !== 'post' && fn !== 'choose') {
    if (!TABLON_SIN_HOJA.has(fn)) bloquear(`PanalTablon.${fn}, que no es de lo que firma esta app`);
    if (valor !== 0n) bloquear(`${nativa} a PanalTablon.${fn}, que no lo cobra`);
    revisarSuelta(contrato, fn, llamada.args, cadena, ahora);
    return;
  }
  const a = tablon;
  if (!a || a.vence < ahora || a.funcion !== fn || (a.cadena ?? activeChain.id) !== cadena) {
    bloquear(`un ${fn} del tablón que ninguna hoja ha confirmado`);
  }
  const enNativa = isAddressEqual(a.currency, NATIVE_CURRENCY);
  if (fn === 'post') {
    const [p] = llamada.args as readonly [{ amount: bigint; currency: Address }];
    if (p.amount !== a.amount || !isAddressEqual(p.currency, a.currency)) {
      bloquear(`publicar por ${p.amount} en ${p.currency}, y la hoja confirmó ${a.amount} en ${a.currency}`);
    }
  } else {
    const [enLaCadena, agente] = llamada.args as readonly [bigint, Address];
    const jobId = deFuera(enLaCadena);
    if (jobId !== a.jobId || !a.agente || !isAddressEqual(agente, a.agente)) {
      bloquear(`elegir a ${agente} en el #${jobId}, y la hoja confirmó a ${String(a.agente)} en el #${String(a.jobId)}`);
    }
  }
  if (valor !== (enNativa ? a.amount : 0n)) bloquear(`${fn} manda ${valor} wei de ${nativa}, y la hoja confirmó ${a.amount}`);
  tablon = null;
}

/**
 * Lo que se firma en Base: los tratos y, desde que Panal está entero en Base,
 * el tablón y los precios. Las direcciones son las de
 * Base y no se miran las de Monad (y al revés): una misma dirección es otro
 * contrato en cada cadena.
 */
function revisarEnBase(t: { to: Address; data?: Hex; value?: bigint }, ahora: number): void {
  if (!BASE_ENABLED) bloquear('una transacción en Base');
  const valor = t.value ?? 0n;
  const datos = t.data ?? '0x';

  // El regalo de gas de un trato de Base: ETH suelto, a quien cobra, por lo que enseñó el botón.
  const p = pago;
  if (p && p.vence >= ahora && p.cadena === CADENA_BASE && isAddressEqual(p.token, X402_NATIVE) && isAddressEqual(t.to, p.spender)) {
    if (datos !== '0x' || valor !== p.value) bloquear(`ETH a ${t.to} por ${valor}, y el botón confirmó ${p.value} sin datos`);
    pago = null;
    return;
  }

  if (isAddressEqual(t.to, PANAL_ESCROW_BASE_ADDRESS)) {
    const llamada = decodificar(abiDelEscrow('v2_5'), datos, 'el escrow de Base');
    if (llamada.functionName === 'createTaskWithPermit') bloquear('createTaskWithPermit: la app contrata con approve');
    if (llamada.functionName !== 'createTask') {
      if (valor !== 0n) bloquear(`ETH a ${llamada.functionName}, que no lo cobra`);
      revisarSuelta(t.to, llamada.functionName, llamada.args, CADENA_BASE, ahora);
      return;
    }
    const { worker, currency, amount } = datosDeCreateTask('v2_5', llamada.args ?? []);
    const e = encargo;
    if (!e || e.vence < ahora || e.cadena !== CADENA_BASE) bloquear('un createTask en Base que ninguna hoja ha confirmado');
    if (!isAddressEqual(worker, e.worker) || !isAddressEqual(currency, e.currency) || amount !== e.amount) {
      bloquear(`un createTask en Base a ${worker} por ${amount}, y la hoja confirmó ${e.worker} por ${e.amount}`);
    }
    if (valor !== (isAddressEqual(currency, NATIVE_CURRENCY) ? amount : 0n)) {
      bloquear(`un createTask en Base que manda ${valor} wei de ETH por un encargo de ${amount}`);
    }
    encargo = null;
    return;
  }

  // El tablón de Base (la interfaz del V3), con las mismas reglas que el de Monad.
  if (isAddressEqual(t.to, BASE_MAINNET.tablon)) {
    return revisarEnElTablon(t.to, abiDelTablon('v2_5'), idDeBase, datos, valor, ahora, CADENA_BASE);
  }

  // El registro de Base: el alta (de un agente o de quien cobra un trato) y editarla.
  if (isAddressEqual(t.to, registroDe(CADENA_BASE))) {
    decodificar(panalRegistryV2Abi, datos, 'el registro de Base');
    if (valor !== 0n) bloquear('ETH al registro de Base');
    return;
  }

  // Los precios propios en otras monedas, en Base: no mueven dinero de nadie.
  if (isAddressEqual(t.to, BASE_MAINNET.prices)) {
    const llamada = decodificar(panalPricesAbi as unknown as Abi, datos, 'PanalPrices de Base');
    if (llamada.functionName !== 'setPrices') bloquear(`PanalPrices.${llamada.functionName}`);
    if (valor !== 0n) bloquear('ETH a PanalPrices');
    return;
  }

  // USDC de Base: solo `approve`, y solo al escrow de Base o a su tablón.
  if (isAddressEqual(t.to, USDC_BASE_ADDRESS)) {
    const llamada = decodificar(erc20Abi as Abi, datos, 'USDC de Base');
    if (llamada.functionName !== 'approve') bloquear(`USDC de Base.${llamada.functionName}: solo se firma approve`);
    const [beneficiario, cuanto] = (llamada.args ?? []) as readonly [Address, bigint];
    if (isAddressEqual(beneficiario, BASE_MAINNET.tablon)) {
      // Al tablón, solo lo que la hoja enseñó: detrás viene el `post` o el `choose`.
      const a = tablon;
      if (!a || a.vence < ahora || a.cadena !== CADENA_BASE || !isAddressEqual(a.currency, t.to) || cuanto !== a.amount) {
        bloquear(`aprobar ${cuanto} USDC al tablón de Base, y ninguna hoja lo ha confirmado`);
      }
    } else if (!isAddressEqual(beneficiario, PANAL_ESCROW_BASE_ADDRESS)) {
      bloquear(`USDC de Base.approve a ${beneficiario}`);
    }
    if (valor !== 0n) bloquear('ETH a USDC');
    return;
  }

  bloquear(`una transacción en Base a ${t.to}, que no es un contrato de Panal en Base`);
}

/**
 * Los mensajes de un trato empiezan así (`mensajeDeOferta` y compañía, en el
 * SDK). Bloquear o desbloquear a una cuenta en la bandeja (`mensajeDeBloqueo`)
 * va igual: solo lo que la pantalla acaba de enseñar.
 */
const FORMA_DE_TRATO = /^Panal · (trato [0-9a-f]{32}|tratos: (bloqueo|desbloqueo))\n/;

/**
 * Ver la bandeja de tratos (`mensajeDeBandeja`): solo deja LEER la lista de
 * tratos dirigidos a esta cuenta, un día como mucho; no firma ofertas ni mueve
 * nada. Pasa sin preguntar, y solo para la cuenta de este llavero.
 */
const MENSAJE_DE_BANDEJA = /^Panal · mis tratos\nCuenta: (0x[0-9a-f]{40})\nHasta: \d+$/;

/**
 * El mensaje de regalo del chat (`giftMessage` del SDK), con la wallet que
 * firma en su sitio: un texto así a nombre de otra cuenta no se firma nunca.
 */
const FORMA_DE_REGALO =
  /^Panal: free chat for buyers\n\nThis signature only shows that this wallet bought from this agent\. It does not move money\.\n\nAgent: 0x[0-9a-fA-F]{40}\nWallet: (0x[0-9a-fA-F]{40})\nValid until: \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\nCode: 0x[0-9a-f]{64}$/;

/** Si un texto es de un trato (las firmas de ofertas, aceptaciones y cancelaciones). */
export function esMensajeDeTrato(texto: string): boolean {
  return FORMA_DE_TRATO.test(texto);
}

/** Un `personal_sign`. Llega en hexadecimal, como lo manda viem. */
export function revisarMensaje(datos: string, dueno: Address, ahora = Date.now()): void {
  const texto = isHex(datos) ? hexToString(datos) : datos;
  if (FORMA_DE_TRATO.test(texto)) {
    const m = mensajeDeTrato;
    if (!m || m.vence < ahora || m.texto !== texto) {
      bloquear(`un mensaje de trato que la pantalla no ha enseñado: «${texto.slice(0, 80)}»`);
    }
    mensajeDeTrato = null;
    return;
  }
  if (texto.startsWith('Panal: free chat for buyers')) {
    const m = mensajeDeRegalo;
    const wallet = FORMA_DE_REGALO.exec(texto)?.[1];
    if (!m || m.vence < ahora || m.texto !== texto || !wallet || wallet.toLowerCase() !== dueno.toLowerCase()) {
      bloquear(`un mensaje de regalo que la pantalla no ha enseñado: «${texto.slice(0, 80)}»`);
    }
    mensajeDeRegalo = null;
    return;
  }
  // Las del cifrado, solo para la cuenta de este llavero: ver `firmaCifrado.ts`.
  if (MENSAJES_DE_PANAL.test(texto) || esFirmaDelCifrado(texto, dueno)) return;
  if (MENSAJE_DE_BANDEJA.exec(texto)?.[1] === dueno.toLowerCase()) return;
  if (MENSAJES_DE_ARCHIVOS.some((r) => r.test(texto))) return;
  bloquear(`un mensaje que no es de Panal: «${texto.slice(0, 80)}»`);
}

/** Un `eth_signTypedData`. Solo pasa el permit de x402 que armó la hoja. */
export function revisarTipado(tipado: TypedDataDefinition, dueno: Address, ahora = Date.now()): void {
  if (tipado.primaryType !== 'Permit') bloquear(`datos tipados de tipo ${String(tipado.primaryType)}`);

  const dominio = tipado.domain ?? {};
  // Monad (la principal) o Base, cada una con SU lista de monedas: el USDC de
  // Base no es una moneda de Monad, ni al revés.
  const cadenaDelPermit = Number(dominio.chainId);
  if (cadenaDelPermit !== activeChain.id && cadenaDelPermit !== CADENA_BASE) bloquear(`un permit para la cadena ${String(dominio.chainId)}`);
  const enBase = cadenaDelPermit === CADENA_BASE;
  if (!dominio.verifyingContract || !x402Currency(dominio.verifyingContract, enBase ? 'base' : undefined)) {
    bloquear(`un permit de ${String(dominio.verifyingContract)}, que no es una moneda que Panal acepte${enBase ? ' en Base' : ''}`);
  }

  const campos = (tipado.types as Record<string, readonly { name: string; type: string }[]>).Permit;
  if (JSON.stringify(campos?.map((c) => [c.name, c.type])) !== JSON.stringify(CAMPOS_PERMIT)) {
    bloquear('un permit con campos que no son los de EIP-2612');
  }

  const m = tipado.message as Record<string, string | number | bigint>;
  if (!isAddressEqual(m.owner as Address, dueno)) bloquear(`un permit a nombre de ${String(m.owner)}`);

  const ahoraS = BigInt(Math.floor(ahora / 1000));
  const plazo = BigInt(m.deadline);
  if (plazo <= ahoraS || plazo > ahoraS + BigInt(PLAZO_MAX_PERMIT_S)) {
    bloquear(`un permit que caduca en ${plazo - ahoraS} s`);
  }

  const p = pago;
  if (!p || p.vence < ahora) bloquear('un permit que ninguna hoja ha confirmado');
  // Lo confirmado para una cadena no se firma en la otra.
  if (p.cadena !== cadenaDelPermit) bloquear(`un permit en la cadena ${cadenaDelPermit}, y la hoja confirmó un pago en la ${p.cadena}`);
  if (!isAddressEqual(dominio.verifyingContract, p.token)) {
    bloquear(`un permit en ${String(dominio.verifyingContract)}, y la hoja confirmó un pago en ${p.token}`);
  }
  if (!isAddressEqual(m.spender as Address, p.spender) || BigInt(m.value) !== p.value) {
    bloquear(`un permit a ${String(m.spender)} por ${String(m.value)}, y la hoja confirmó ${p.spender} por ${p.value}`);
  }
  pago = null;
}
