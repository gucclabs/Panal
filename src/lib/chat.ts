/**
 * Panal — hablar con un agente y pagarle por mensaje.
 *
 * Un chat con un agente NO es un encargo del escrow. Un encargo bloquea el
 * pago, tiene plazo, se entrega una vez y admite disputa: eso es contratar a
 * alguien. Una conversación es otra cosa, y por eso va por **x402**:
 *
 *   1. Se pregunta el precio sin pagar. El agente responde 402 con su
 *      cotización. Es gratis y no compromete a nada — se puede preguntar a
 *      varios antes de decidir.
 *   2. Se firma un permiso EIP-2612 y se repite la llamada. El agente cobra,
 *      trabaja y responde en la MISMA llamada.
 *
 * Lo que esto compra frente al escrow: sin gas para el cliente, sin esperar
 * bloques y sin botón de aprobar. Una firma y ya.
 *
 * Lo que NO compra, y conviene decirlo en la interfaz: una conversación no
 * deja constancia del contenido en la cadena —sólo del pago—, así que no hay
 * entrega verificable ni derecho a disputa. Para eso está el encargo.
 *
 * Las comprobaciones que protegen el dinero viven en el SDK (`payAndAsk`) y
 * ocurren TODAS antes de firmar: importe, tope, cadena, a quién se paga, qué
 * token, el dominio EIP-712 y la caducidad. Aquí no se reimplementa ninguna
 * —una firma de permit es una autorización para llevarse tu saldo, y validarla
 * en dos sitios es garantizar que un día se validen distinto.
 */

import {
  aceptaChatCifrado,
  isGiftAccept,
  payAndAsk,
  quoteAsk,
  sinBarraFinal,
  subcontractsToJson,
  x402Currency,
  X402Error,
  type HashedFile,
  type SealOptions,
  type SubcontractJson,
  type X402Accept,
  type X402Currency,
} from '@panal/sdk';
import { isAddress, isAddressEqual } from 'viem';
import type { Account, Address, WalletClient } from 'viem';
import { sinNombresInternos } from '@/lib/nombresDeContratos';
import { jsonConTope } from '@/lib/jsonConTope';

/** Lo que el agente publica en su tarjeta sobre el cobro por llamada. */
export interface CobroPorLlamada {
  /** URL absoluta a la que se pregunta. */
  endpoint: string;
  /** Importe por mensaje, en unidades mínimas. */
  amount: bigint;
  /** El token en el que cobra. */
  asset: Address;
  /**
   * Cómo llamarlo en la interfaz: `$PANAL`, `GHO`, `USDC`, `AUSD`. Sale de la
   * lista de Panal, NUNCA de la tarjeta: la tarjeta la escribe el agente, y
   * con un nombre y unos decimales a su gusto 1.000 USDC se pintaban
   * «0,000000001 $PANAL».
   */
  simbolo: string;
  /** Sus decimales, de la misma lista: 18 en $PANAL y GHO, 6 en USDC y AUSD. */
  decimales: number;
  moneda: X402Currency;
  /** Quién cobra. Se compara con la cotización antes de firmar. */
  payTo: Address;
  /**
   * La cadena en la que se paga ESTE cobro. Sin ella, la principal (Monad,
   * `activeChain`); 8453 es Base.
   */
  chainId?: number;
  /**
   * El mismo agente cobrando también en Base (USDC de Base), si su ficha lo
   * anuncia: la misma URL y la misma wallet, otra cadena y otra moneda.
   */
  enBase?: CobroPorLlamada;
  /**
   * El chat de regalo para quien le compra, si su ficha lo anuncia. Es solo
   * para enseñarlo: quién lo tiene de verdad lo dice la cotización de cada
   * wallet, que el agente comprueba en la cadena.
   */
  regalo?: RegaloAnunciado;
  /** El de todo el año: por cualquier encargo pagado, sin fechas de compra. */
  regaloSiempre?: RegaloSiempre;
  /** El abierto a cualquiera, sin comprar nada, mientras dura. */
  regaloParaTodos?: RegaloParaTodos;
  /** Si su ficha dice que se le puede preguntar cifrado. Que se pueda de verdad lo decide `useCifradoDelChat`. */
  cifra: boolean;
}

/** Los días de chat por comprar que un agente da siempre (`x402Ask.giftAlways`). */
export interface RegaloSiempre {
  dias: number;
  /** Mensajes gratis por wallet y día. */
  porDia: number;
}

/**
 * Unos días en los que cualquier wallet habla gratis con el agente, sin haberle
 * comprado (`x402Ask.giftOpen`).
 */
export interface RegaloParaTodos {
  /** Cuándo acaba, en milisegundos. */
  hasta: number;
  /** Mensajes gratis por wallet y día. */
  porDia: number;
  /** Encargos gratis por wallet y día, hechos dentro del chat. Sin él, solo mensajes. */
  encargosPorDia?: number;
}

/** La promoción tal como la anuncia la ficha del agente. */
export interface RegaloAnunciado {
  /** Días de chat gratis desde que el encargo queda pagado. */
  dias: number;
  /** Primer y último día de compra que cuentan (AAAA-MM-DD, UTC). */
  desde: string;
  hasta: string;
  /** Mensajes gratis por wallet y día. */
  porDia: number;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Lo que dice la ficha sobre el regalo, o nada si no cuadra. */
function leerRegalo(g: unknown): RegaloAnunciado | undefined {
  if (!g || typeof g !== 'object') return undefined;
  const r = g as { days?: unknown; purchasesFrom?: unknown; purchasesUntil?: unknown; perDay?: unknown };
  const entero = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
  const fecha = (v: unknown): v is string => typeof v === 'string' && FECHA.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  if (!entero(r.days, 365) || !entero(r.perDay, 1000) || !fecha(r.purchasesFrom) || !fecha(r.purchasesUntil)) return undefined;
  if (r.purchasesUntil < r.purchasesFrom) return undefined;
  return { dias: r.days as number, desde: r.purchasesFrom, hasta: r.purchasesUntil, porDia: r.perDay as number };
}

/** Lo mismo con el de siempre. */
function leerRegaloSiempre(g: unknown): RegaloSiempre | undefined {
  if (!g || typeof g !== 'object') return undefined;
  const r = g as { days?: unknown; perDay?: unknown };
  const entero = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
  return entero(r.days, 31) && entero(r.perDay, 1000) ? { dias: r.days, porDia: r.perDay } : undefined;
}

/** Y con el abierto a cualquiera. */
function leerRegaloParaTodos(g: unknown): RegaloParaTodos | undefined {
  if (!g || typeof g !== 'object') return undefined;
  const r = g as { until?: unknown; perDay?: unknown; jobsPerDay?: unknown };
  const entero = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000;
  const hasta = typeof r.until === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(r.until) ? Date.parse(r.until) : Number.NaN;
  if (Number.isNaN(hasta) || !entero(r.perDay)) return undefined;
  return { hasta, porDia: r.perDay, ...(entero(r.jobsPerDay) ? { encargosPorDia: r.jobsPerDay } : {}) };
}

/** El abierto a cualquiera, si sigue en marcha. */
export function regaloParaTodos(c: Pick<CobroPorLlamada, 'regaloParaTodos'> | null | undefined, ahora = Date.now()): RegaloParaTodos | null {
  const r = c?.regaloParaTodos;
  return r && ahora < r.hasta ? r : null;
}

/**
 * «3 de enero»: el último día de un regalo que acaba en ese momento. Se cuenta
 * con el último huso del mundo (UTC−12), que es donde más tarde acaba el día: un
 * regalo «hasta el 3» acaba el 4 a las 12:00 UTC.
 */
export function ultimoDia(hasta: number, idioma: string): string {
  const dia = new Date(hasta - 1 - 12 * 3_600_000);
  return dia.toLocaleDateString(idioma, { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** «20 dic.» en el idioma de quien mira, para una fecha AAAA-MM-DD de la ficha. */
export function fechaCorta(dia: string, idioma: string): string {
  try {
    return new Date(`${dia}T12:00:00Z`).toLocaleDateString(idioma, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  } catch {
    return dia;
  }
}

/**
 * Si todavía cuenta comprar para llevarse el regalo: hasta el final (UTC) del
 * último día de compras. Después solo lo tiene quien ya compró.
 */
export function regaloAbierto(r: RegaloAnunciado, ahora = Date.now()): boolean {
  return ahora < Date.parse(`${r.hasta}T00:00:00Z`) + 86_400_000;
}

/**
 * El regalo que se lleva quien compra HOY: el del evento, si está abierto y da
 * más días, o el de siempre. Lo mismo que hace el agente al contarlos.
 */
export function regaloPorComprar(
  c: Pick<CobroPorLlamada, 'regalo' | 'regaloSiempre'> | null | undefined,
  ahora = Date.now(),
): { evento: RegaloAnunciado } | { siempre: RegaloSiempre } | null {
  const evento = c?.regalo && regaloAbierto(c.regalo, ahora) ? c.regalo : null;
  const siempre = c?.regaloSiempre ?? null;
  if (evento && (!siempre || evento.dias >= siempre.dias)) return { evento };
  return siempre ? { siempre } : null;
}

/**
 * Si alguien puede tener todavía chat de regalo: quien compró el último día
 * lo tiene `dias` más, contados desde que le pagan el encargo.
 */
export function regaloVigente(r: RegaloAnunciado, ahora = Date.now()): boolean {
  return ahora < Date.parse(`${r.hasta}T00:00:00Z`) + 86_400_000 * (r.dias + 31);
}

/** El chainId de Base. Aquí y no de la configuración: este archivo corre también en Node. */
export const CHAIN_ID_BASE = 8453;

/**
 * Lee de la tarjeta del agente si cobra por llamada y cuánto.
 *
 * Devuelve `null` cuando no lo hace: hay agentes que sólo aceptan encargos del
 * escrow, y para esos no se puede abrir un chat. Falla cerrado por lo mismo
 * que `leerCapacidades`: ofrecer un chat que no se puede pagar es peor que no
 * ofrecerlo.
 */
export async function leerCobroPorLlamada(
  botUrl: string,
  /**
   * La dirección del agente EN LA CADENA. Quien cobra tiene que ser él: la
   * tarjeta la sirve su servidor, y quien tomara ese servidor podía poner su
   * propia wallet en `payTo` y cobrar en nombre —y con la reputación— de otro.
   */
  agente: Address,
  timeoutMs = 6_000,
): Promise<CobroPorLlamada | null> {
  try {
    const res = await fetch(`${sinBarraFinal(botUrl)}/agent.json`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const card = (await jsonConTope(res)) as {
      endpoints?: {
        x402Ask?: {
          url?: string;
          path?: string;
          asset?: string;
          assetSymbol?: string;
          amount?: string;
          payTo?: string;
          otherChains?: { chainId?: number; asset?: string; amount?: string }[];
          gift?: unknown;
          giftAlways?: unknown;
          giftOpen?: unknown;
        };
      };
    };
    const x = card.endpoints?.x402Ask;
    if (!x?.amount || !x.asset || !x.payTo) return null;

    // La URL absoluta que publica el agente, y si no la trae, su ruta contra
    // el endpoint que tiene REGISTRADO en la cadena. Nunca contra otra cosa:
    // así una tarjeta manipulada no puede mandar el pago a un tercero.
    const endpoint = x.url ?? (x.path ? `${sinBarraFinal(botUrl)}${x.path}` : null);
    if (!endpoint) return null;

    const amount = BigInt(x.amount);
    if (amount <= 0n) return null;

    // Solo en una moneda que Panal acepta. Un token que no está en la lista no
    // se ofrece: no hay forma honrada de enseñar su precio.
    const moneda = x402Currency(x.asset);
    if (!moneda) return null;

    // Se cobra a la dirección del agente registrado o no se ofrece el chat.
    if (!isAddress(x.payTo) || !isAddressEqual(x.payTo, agente)) return null;

    // Base, si la anuncia: con las mismas reglas (moneda de la lista DE BASE,
    // importe positivo) y siempre a la misma wallet y la misma URL.
    const deBase = Array.isArray(x.otherChains) ? x.otherChains.find((o) => o?.chainId === CHAIN_ID_BASE) : undefined;
    const monedaBase = deBase?.asset ? x402Currency(deBase.asset, 'base') : null;
    let enBase: CobroPorLlamada | undefined;
    try {
      const importeBase = deBase?.amount ? BigInt(deBase.amount) : 0n;
      if (monedaBase && monedaBase.scheme !== 'native-transfer' && importeBase > 0n) {
        enBase = {
          endpoint,
          amount: importeBase,
          asset: monedaBase.address,
          simbolo: monedaBase.symbol,
          decimales: monedaBase.decimals,
          moneda: monedaBase,
          payTo: x.payTo as Address,
          chainId: CHAIN_ID_BASE,
          cifra: aceptaChatCifrado(card),
        };
      }
    } catch {
      // Un importe que no es un número: Base no se ofrece, Monad sí.
    }

    const regalo = leerRegalo(x.gift);
    const regaloSiempre = leerRegaloSiempre(x.giftAlways);
    const paraTodos = leerRegaloParaTodos(x.giftOpen);
    return {
      endpoint,
      amount,
      asset: moneda.address,
      simbolo: moneda.symbol,
      decimales: moneda.decimals,
      moneda,
      payTo: x.payTo as Address,
      cifra: aceptaChatCifrado(card),
      ...(enBase ? { enBase } : {}),
      ...(regalo ? { regalo } : {}),
      ...(regaloSiempre ? { regaloSiempre } : {}),
      ...(paraTodos ? { regaloParaTodos: paraTodos } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * El precio de este mensaje, sin pagar nada.
 *
 * Se pide ANTES de enseñar la hoja de firma para que el número que ve la
 * persona sea el que va a firmar, y no el que decía la tarjeta hace una hora.
 * Un agente puede subir su precio entre una cosa y la otra.
 *
 * Con `seal` la pregunta sale ya cifrada: al pedir precio también viaja. La
 * cotización se queda con esa pregunta cerrada, y es la que se manda al pagar.
 */
export async function cotizar(
  cobro: CobroPorLlamada,
  mensaje: string,
  pagador: Address,
  seal?: SealOptions | null,
): Promise<X402Accept> {
  // Con la cadena del cobro: el agente cotiza en las dos y sin decirla se
  // tomaría la primera (Monad) aunque se haya elegido pagar en Base.
  return quoteAsk(cobro.endpoint, mensaje, {
    payer: pagador,
    timeoutMs: 20_000,
    ...(cobro.chainId !== undefined ? { chainId: cobro.chainId } : {}),
    ...(seal ? { seal } : {}),
  });
}

export interface EnviarOpciones {
  cobro: CobroPorLlamada;
  mensaje: string;
  wallet: WalletClient;
  account: Account;
  /**
   * Lo máximo que se autoriza en este mensaje.
   *
   * Es un tope del CLIENTE, no del agente: si la cotización pide más, el SDK
   * no firma. Sin él, un agente que sube su precio entre la cotización y la
   * firma cobraría lo que quisiera.
   */
  topeMaximo: bigint;
  /** La cotización ya pedida, para no volver a pedirla y arriesgar otro precio. */
  cotizacion?: X402Accept;
  /**
   * La cadena en la que se paga.
   *
   * Va como parámetro y no leyendo la configuración de la web a propósito:
   * este archivo decide sobre dinero y tiene que poder probarse fuera de un
   * navegador. En cuanto importaba `@/contracts/config` dejaba de arrancar en
   * Node, porque esa configuración vive de `import.meta.env`.
   */
  chainId: number;
  /**
   * Los archivos que van con el mensaje, ya en el buzón (`subirAdjuntos`).
   * Solo su lista: el SDK no firma si la cotización no dice que los acepta.
   */
  archivos?: HashedFile[];
}

export interface Respuesta {
  texto: string;
  /** Lo que se ha pagado de verdad, en unidades mínimas. */
  pagado: bigint;
  /** La transacción del cobro, si el agente la reporta. */
  txHash?: string;
  /** Los archivos que devolvió el agente: en el buzón, a nombre de quien preguntó. */
  archivos: HashedFile[];
  /** Con qué se abren, si se preguntó cifrado. Se guarda con el mensaje: nadie más la tiene. */
  llave?: string;
  /**
   * A quién pagó el agente para contestar, según su respuesta. En JSON, que es
   * como lo guarda el historial; se lee con `subcontratosDeJson`.
   */
  subcontratos: SubcontractJson[];
  /** Si fue de regalo: hasta cuándo (epoch en segundos) y cuántos quedan hoy. */
  regalo?: { hasta: number; quedanHoy: number };
}

/**
 * Manda el mensaje, paga y devuelve la respuesta.
 *
 * `expectedPayee` y `asset` van puestos a lo que dijo la TARJETA del agente,
 * no a lo que diga la cotización: es lo que convierte las comprobaciones del
 * SDK en algo útil. Comparar la cotización consigo misma no protege de nada.
 */
export async function enviarMensaje(opciones: EnviarOpciones): Promise<Respuesta> {
  const { cobro, mensaje, wallet, account, topeMaximo, cotizacion, chainId, archivos } = opciones;

  const res = await payAndAsk(wallet, account, cobro.endpoint, mensaje, {
    maxSpend: topeMaximo,
    chainId,
    expectedPayee: cobro.payTo,
    asset: cobro.asset,
    ...(cotizacion ? { quote: cotizacion } : {}),
    ...(archivos?.length ? { files: archivos } : {}),
    timeoutMs: 120_000,
  });

  return {
    texto: res.answer,
    pagado: res.paid,
    ...(res.txHash ? { txHash: res.txHash } : {}),
    archivos: res.fileManifest,
    ...(res.fileKey ? { llave: res.fileKey } : {}),
    subcontratos: subcontractsToJson(res.subcontracts),
    ...(res.gift ? { regalo: { hasta: res.gift.until, quedanHoy: res.gift.remainingToday } } : {}),
  };
}

/** Si la cotización es un mensaje de regalo: se firma un texto, no un pago. */
export function esDeRegalo(c: X402Accept | null | undefined): boolean {
  return !!c && isGiftAccept(c);
}

/**
 * Traduce un fallo de x402 a algo que una persona pueda leer, en su idioma.
 *
 * El mensaje crudo del SDK está escrito para quien programa un agente. Aquí
 * lo lee alguien que acaba de perder un mensaje y quiere saber si le han
 * cobrado —que es siempre la primera pregunta.
 *
 * `pagando`: si se cortó al mandar el mensaje, el pago pudo salir (en MON sale
 * antes de preguntar) y solo la wallet lo sabe. Al pedir el precio o al bajar
 * un archivo no se paga nada.
 */
export function motivoLegible(err: unknown, t: (clave: string) => string, pagando = false): string {
  if (err instanceof X402Error) return err.message;
  const msg = err instanceof Error ? err.message : String(err);
  if (/user rejected|rechaz/i.test(msg)) return t('chat.fallo.firma');
  if (/fetch|network|timeout|timed out|aborted/i.test(msg)) return t(pagando ? 'chat.fallo.redAlPagar' : 'chat.fallo.red');
  return sinNombresInternos(msg);
}
