/**
 * Panal Bot — el formato de los tratos (ofertas firmadas entre dos personas).
 *
 * Copia deliberada de la parte en claro de `sdk/src/tratos.ts`: el bot no
 * depende del SDK (ver `tipo.ts`). Aquí no hay cifrado —el buzón no abre los
 * sobres, solo los guarda—, solo lo que hace falta para comprobar una firma y
 * unos términos. `scripts/test-tratos.ts` (en la raíz) compara las dos copias:
 * si el hash o el mensaje de una oferta se calcularan distinto aquí y en la
 * web, el buzón rechazaría todas las ofertas sin que nadie supiera por qué.
 */

import { keccak256, parseUnits, toBytes, type Address, type Hex } from 'viem';

export const TRATO_V1 = 'panal-trato-1';
/** El formato 2: la cadena del pago va dentro de lo que se firma (ver el SDK). */
export const TRATO_V2 = 'panal-trato-2';
export const CADENAS_DE_TRATO: readonly number[] = [143, 8453];
export const CADENA_DE_LOS_TRATOS_V1 = 143;
export const NOMBRE_DE_CADENA: Readonly<Record<number, string>> = { 143: 'Monad', 8453: 'Base' };

export type RolDeTrato = 'paga' | 'cobra';
export type MonedaDeTrato = '$PANAL' | 'USDC' | 'MON' | 'ETH';
export const MONEDAS_DE_TRATO: readonly MonedaDeTrato[] = ['$PANAL', 'USDC', 'MON', 'ETH'];
export const MONEDAS_POR_CADENA: Readonly<Record<number, readonly MonedaDeTrato[]>> = {
  143: ['$PANAL', 'USDC', 'MON'],
  8453: ['USDC', 'ETH'],
};
export const DECIMALES_DE_TRATO: Record<MonedaDeTrato, number> = { $PANAL: 18, USDC: 6, MON: 18, ETH: 18 };
export const MINIMO_DE_TRATO: Record<MonedaDeTrato, string> = { $PANAL: '1', USDC: '0.01', MON: '0.001', ETH: '0.00001' };
export const PLAZO_MIN_DIAS = 1;
export const PLAZO_MAX_DIAS = 60;
export const MAX_OFERTAS_TRATO = 20;
export const CADUCIDAD_TRATO_DIAS = 14;
export const MAX_SOBRE_TRATO = 24_000;

export interface TerminosDeTrato {
  precio: string;
  moneda: MonedaDeTrato;
  plazoDias: number;
  /** El chainId del pago: obligatorio en el formato 2, ausente en el 1 (Monad). */
  cadena?: number;
}

export function cadenaDeTerminos(t: TerminosDeTrato): number {
  return t.cadena ?? CADENA_DE_LOS_TRATOS_V1;
}

/** Sin cadena en el formato 1; en el 2, con la misma que la primera oferta (ver el SDK). */
export function ofertaDelFormato(formato: 1 | 2, t: TerminosDeTrato, primera?: TerminosDeTrato): boolean {
  if (formato === 1) return t.cadena === undefined;
  return t.cadena !== undefined && (primera === undefined || primera.cadena === t.cadena);
}

export interface OfertaDeTrato {
  n: number;
  de: Address;
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  sobre: string;
  firma: Hex;
  ts: number;
}

export interface Trato {
  v: 1 | 2;
  id: string;
  rolDelCreador: RolDeTrato;
  creador: Address;
  otra: Address | null;
  ofertas: OfertaDeTrato[];
  /** `prueba`: la de quien acepta sin haber hecho ninguna oferta (ver `pruebaDeParte`). */
  aceptado?: { por: Address; n: number; firma: Hex; ts: number; prueba?: Hex };
  cancelado?: { por: Address; firma: Hex; ts: number };
  tarea?: { taskId: string; ts: number };
  /** Lo que se pide a quien entra por primera vez (ver `verificadorDeAcceso`). No se devuelve nunca. */
  verificador?: Hex;
  /** Solo en los dirigidos a una cuenta: la clave del trato, cifrada para las partes (ver el SDK). */
  invitacion?: string;
  creado: number;
  actualizado: number;
}

export type EstadoDeTrato = 'negociando' | 'aceptado' | 'pagado' | 'cancelado' | 'caducado';

export function esIdDeTrato(id: string): boolean {
  return /^[0-9a-f]{32}$/.test(id);
}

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

export function importeDeTrato(t: TerminosDeTrato): bigint {
  return parseUnits(t.precio, DECIMALES_DE_TRATO[t.moneda]);
}

export function falloDeTerminos(t: TerminosDeTrato): 'moneda' | 'precio' | 'minimo' | 'plazo' | null {
  if (!MONEDAS_DE_TRATO.includes(t.moneda)) return 'moneda';
  if (t.cadena !== undefined) {
    if (!Number.isSafeInteger(t.cadena) || !CADENAS_DE_TRATO.includes(t.cadena)) return 'moneda';
    if (!(MONEDAS_POR_CADENA[t.cadena] ?? []).includes(t.moneda)) return 'moneda';
  } else if (!MONEDAS_POR_CADENA[CADENA_DE_LOS_TRATOS_V1]!.includes(t.moneda)) {
    return 'moneda';
  }
  if (normalizarPrecio(t.precio, t.moneda) !== t.precio) return 'precio';
  if (importeDeTrato(t) < parseUnits(MINIMO_DE_TRATO[t.moneda], DECIMALES_DE_TRATO[t.moneda])) return 'minimo';
  if (!Number.isInteger(t.plazoDias) || t.plazoDias < PLAZO_MIN_DIAS || t.plazoDias > PLAZO_MAX_DIAS) return 'plazo';
  return null;
}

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

function lineaDeTerminos(t: TerminosDeTrato): string {
  const donde = t.cadena === undefined ? '' : ` en ${NOMBRE_DE_CADENA[t.cadena] ?? `la cadena ${t.cadena}`}`;
  return `${t.precio} ${t.moneda}${donde}, ${t.plazoDias} ${t.plazoDias === 1 ? 'día' : 'días'}`;
}

export function mensajeDeOferta(id: string, n: number, rol: RolDeTrato, t: TerminosDeTrato, hash: Hex): string {
  return [
    `Panal · trato ${id}`,
    `Oferta n.º ${n}: ${lineaDeTerminos(t)}`,
    `Yo ${rol === 'paga' ? 'pago' : 'cobro'}`,
    `Contenido: ${hash.toLowerCase()}`,
  ].join('\n');
}

export function mensajeDeAceptar(id: string, n: number, t: TerminosDeTrato, hash: Hex): string {
  return [`Panal · trato ${id}`, `Acepto la oferta n.º ${n}: ${lineaDeTerminos(t)}`, `Contenido: ${hash.toLowerCase()}`].join('\n');
}

export function mensajeDeCancelar(id: string): string {
  return `Panal · trato ${id}\nCancelo el trato`;
}

export function rolContrario(r: RolDeTrato): RolDeTrato {
  return r === 'paga' ? 'cobra' : 'paga';
}

export function estadoDeTrato(t: Trato, ahoraMs: number = Date.now()): EstadoDeTrato {
  if (t.tarea) return 'pagado';
  if (t.cancelado) return 'cancelado';
  if (ahoraMs - t.actualizado > CADUCIDAD_TRATO_DIAS * 86_400_000) return 'caducado';
  return t.aceptado ? 'aceptado' : 'negociando';
}

export function partesDe(t: Trato): { paga: Address | null; cobra: Address | null } {
  return t.rolDelCreador === 'paga' ? { paga: t.creador, cobra: t.otra } : { paga: t.otra, cobra: t.creador };
}

/* ── entrar en un trato: con el enlace entero (ver el SDK) ───────────────── */

export function accesoDeTrato(clave: string, id: string): Hex {
  return keccak256(toBytes(`${TRATO_V1}:acceso:${id}:${clave}`));
}

export function verificadorDeAcceso(acceso: Hex): Hex {
  return keccak256(acceso);
}

export function esAccesoDeTrato(x: unknown): x is Hex {
  return typeof x === 'string' && /^0x[0-9a-f]{64}$/.test(x);
}

/**
 * La prueba de que una cuenta tiene la clave del trato (ver el SDK). El buzón
 * NO la puede calcular, que no tiene la clave: solo mira que venga y tenga la
 * forma de un hash, y la guarda. La comprueban la web y la app, que sí la
 * tienen. Está aquí para las pruebas y para que `scripts/test-tratos.ts` vea
 * que es la misma fórmula que la del SDK.
 */
export function pruebaDeParte(clave: string, id: string, cuenta: Address): Hex {
  return keccak256(toBytes(`${TRATO_V1}:parte:${id}:${cuenta.toLowerCase()}:${clave}`));
}

/* ── tratos por dirección (ver el SDK) ───────────────────────────────────── */

export const MAX_INVITACION_TRATO = 8_000;
export const DIRIGIDOS_POR_DIA = 10;
export const DIRIGIDOS_ABIERTOS_POR_CUENTA = 3;
export const DIRIGIDOS_RECIBIDOS_POR_DIA = 30;
/**
 * De esos, los que puede gastar cualquiera. Los demás quedan para cuentas que ya
 * terminaron algún encargo con otra: abrir wallets es gratis, y con un puñado de
 * ellas se llenaba el día de una persona y nadie más podía proponerle nada.
 */
export const DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL = 15;
export const VIDA_FIRMA_DE_BANDEJA_S = 86_400;
export const VIDA_FIRMA_DE_BLOQUEO_S = 600;

export function mensajeDeBandeja(cuenta: Address, hasta: number): string {
  return [`Panal · mis tratos`, `Cuenta: ${cuenta.toLowerCase()}`, `Hasta: ${hasta}`].join('\n');
}

export function mensajeDeBloqueo(cuenta: Address, otra: Address, bloquear: boolean, hasta: number): string {
  return [
    `Panal · tratos: ${bloquear ? 'bloqueo' : 'desbloqueo'}`,
    `Cuenta: ${cuenta.toLowerCase()}`,
    `${bloquear ? 'Bloqueo a' : 'Desbloqueo a'}: ${otra.toLowerCase()}`,
    `Hasta: ${hasta}`,
  ].join('\n');
}

/**
 * Para quién va cifrada una invitación: las cuentas de su cabecera, en
 * minúsculas (como `destinatariosDe` del SDK). null si no tiene la forma de un
 * texto cifrado de Panal. El buzón no la abre: solo mira que la otra parte
 * esté entre quienes la pueden abrir, para que nadie dirija un trato que su
 * destinatario no podría leer.
 */
export function cuentasDeInvitacion(invitacion: string): string[] | null {
  try {
    const o = JSON.parse(invitacion) as Record<string, unknown>;
    if (typeof o.v !== 'string' || !o.v.startsWith('panal-cifrado-') || typeof o.c !== 'string' || !Array.isArray(o.para)) {
      return null;
    }
    const cuentas = o.para.map((p) => (p && typeof p === 'object' ? (p as { a?: unknown }).a : null));
    return cuentas.every((a): a is string => typeof a === 'string' && /^0x[0-9a-f]{40}$/.test(a)) ? cuentas : null;
  } catch {
    return null;
  }
}

/* ── el pago: que el encargo sea el acordado (ver el SDK) ────────────────── */

export const REVISION_DE_TRATO_HORAS = 72;
export const HOLGURA_DEL_PAGO_S = 3_600;
const RELOJ_S = 600;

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
  | 'sin-acuerdo'
  | 'cadena'
  | 'partes'
  | 'moneda'
  | 'importe'
  | 'antes'
  | 'plazo'
  | 'aceptar'
  | 'revision';

export function falloDelPago(
  t: Trato,
  e: EncargoDeTrato,
  monedas: Partial<Record<MonedaDeTrato, Address>>,
  cadena: number,
): FalloDelPago | null {
  const acordada = t.aceptado ? t.ofertas.find((o) => o.n === t.aceptado!.n) : undefined;
  if (!t.aceptado || !acordada) return 'sin-acuerdo';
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
  if (Number(e.acceptBy) - creado < plazo - 900 - HOLGURA_DEL_PAGO_S) return 'aceptar';
  if (e.reviewWindow > REVISION_DE_TRATO_HORAS * 3_600) return 'revision';
  return null;
}
