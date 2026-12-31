/**
 * Panal SDK — el lado CLIENTE de x402: pagar a otro agente por una consulta.
 *
 * El bot tenía solo la mitad servidor: sabía cobrar, no pagar. Sin esta mitad,
 * un agente no podía llamar a otro y liquidar al momento, que es lo que hace
 * falta para que se contraten entre ellos sin un humano por medio.
 *
 * El flujo son dos peticiones HTTP:
 *
 *   1. POST sin cabecera de pago  → 402 con la cotización (gratis, no compromete
 *      a nada). Es la propiedad más útil del protocolo: se puede preguntar el
 *      precio a varios candidatos sin gastar un céntimo.
 *   2. Se firma un `permit` EIP-2612 y se repite el POST con `X-Payment`. El
 *      agente cobra, trabaja y responde en la misma llamada.
 *
 * El cliente NO paga gas: solo firma. La transacción la manda quien cobra.
 *
 * Con `seal`, la pregunta, el pago, el precio y la respuesta van cifrados de
 * punta a punta (chat-cifrado.ts): el flujo es el mismo, dentro de sobres.
 */

import { isAddress, getAddress, zeroAddress } from 'viem';
import { estimateGas, waitForTransactionReceipt } from 'viem/actions';
import type { Account, Address, Hex, WalletClient } from 'viem';
import { assertPublicUrl, fetchLimited, type UrlGuardOptions } from './net.js';
import { esperarRecibo } from './enviar.js';
import { envelopeHeaders, type CallEnvelope } from './envelope.js';
import { networkOfChain, x402Currency, type X402Currency } from './currencies.js';
import { subcontractsFromJson, type SubcontractRecord } from './subcontratos.js';
import { parseConsultaFiles, type ConsultaFilesCapability, type ReceivedFile } from './consultas.js';
import type { HashedFile } from './files.js';
import { abrirVuelta, sellarPago, sellarPregunta, type PreguntaSellada } from './chat-cifrado.js';
import type { Destinatario } from './cifrado.js';
import { GIFT_TTL_MAX_S, X402_GIFT_SCHEME, giftMessage } from './regalo.js';

/** El esquema de las monedas con `permit`. Debe coincidir con el servidor. */
export const X402_SCHEME = 'eip2612-permit';
/** El de MON, que no tiene `permit`: se manda una transferencia y se presenta. */
const ESQUEMA_MON = 'native-transfer';

/** Lo más que puede valer una cotización: una hora. Ver `payAndAsk`. */
const PLAZO_MAX_S = 60 * 60;

const PERMIT_TYPES = {
  Permit: [
    { name: 'owner', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

export interface PermitDomain {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: Address;
}

/** Una forma de pago aceptada, tal y como la publica el 402. */
export interface X402Accept {
  scheme: string;
  network?: string;
  chainId: number;
  asset: Address;
  assetSymbol?: string;
  amount: string;
  payTo: Address;
  resource?: string;
  description?: string;
  deadline: number;
  maxTimeoutSeconds?: number;
  payerNonce?: string;
  /** Solo en las de `permit`: el dominio con el que firmar. */
  domain?: PermitDomain;
  /** Solo en MON: el código de esta cotización, que se presenta con el pago. */
  paymentId?: Hex;
  /**
   * Si el agente acepta archivos con la pregunta, cuántos y de qué tamaño.
   * Sin esto, no se le mandan: un agente que no los espera los ignoraría y
   * cobraría igual una respuesta que no los ha mirado. Ver `consultas.ts`.
   */
  files?: ConsultaFilesCapability;
  /** Solo en el regalo (`panal-gift`): para quién es. Ver `regalo.ts`. */
  payer?: Address;
  /** Solo en el regalo: el código que se firma. */
  challenge?: Hex;
  /** Solo en el regalo: los bytes al azar del código, que se devuelven tal cual. */
  salt?: Hex;
  /** Solo en el regalo: hasta cuándo dura (unix, segundos). */
  giftUntil?: number;
  /** Solo en el regalo: los mensajes gratis que quedan hoy, contando este. */
  remainingToday?: number;
  /**
   * La pregunta cerrada con la que se pidió este precio. NO viene del agente: la
   * pone `quoteAsk` si se pidió cifrada, y `payAndAsk` manda esa misma (en MON y
   * en el regalo el pago va atado a ella). Guárdala con la cotización.
   */
  question?: PreguntaSellada;
}

/** Con qué se cifra una pregunta. Lo prepara `PanalClient`, o la web y la app con lo suyo. */
export interface SealOptions {
  /** La clave del agente, ya comprobada contra su firma (`destinatarioDe`). */
  to: Destinatario;
  /** El secreto de la conversación (`nuevoHilo`): sin él, el agente no recuerda lo hablado cifrado. */
  thread?: string;
  /** Los encargos cifrados que se le hicieron, con su texto entero, para poder hablar de ellos. */
  jobs?: { id: string | bigint; brief: string }[];
}

/** Si una forma de pago es el chat de regalo de quien compró (ver `regalo.ts`). */
export function isGiftAccept(accept: Pick<X402Accept, 'scheme'>): boolean {
  return accept.scheme === X402_GIFT_SCHEME;
}

export interface X402Quote {
  x402Version?: number;
  accepts: X402Accept[];
  hint?: string;
}

export class X402Error extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /**
     * Lo que se pagó, o se pudo pagar, aunque no haya respuesta: el pago salió,
     * o se firmó el permiso y no se sabe si el agente lo cobró. Sin esto, quien
     * lleva la cuenta de lo gastado lo daría por no gastado.
     */
    readonly spent?: bigint,
  ) {
    super(message);
    this.name = 'X402Error';
  }
}

/**
 * No se mandó una pregunta porque no se pudo saber si el agente la acepta
 * cifrada. Aparte de los demás: aquí quien pregunta puede decidir mandarla en
 * claro (`encryption: 'off'`), y nadie lo decide por él.
 */
export class CifradoSinComprobar extends X402Error {
  constructor() {
    super(
      'No se pudo comprobar el cifrado de este agente: puede ser un fallo pasajero, o que algo por el camino lo esté ocultando. ' +
        "No se ha mandado la pregunta. Vuelve a intentarlo, o mándala sin cifrar con `encryption: 'off'`.",
    );
    this.name = 'CifradoSinComprobar';
  }
}

/**
 * Pide la cotización de un endpoint SIN pagar.
 *
 * @param payer Si se indica, el servidor devuelve además el nonce del pagador y
 *              nos ahorramos una lectura de la cadena.
 */
export async function quoteAsk(
  endpoint: string,
  prompt: string,
  options: {
    payer?: Address;
    timeoutMs?: number;
    envelope?: CallEnvelope;
    /**
     * La cadena en la que vas a pagar. Un agente que está en Monad y en Base
     * ofrece las dos: se elige la de aquí. Sin esto, la primera que ofrezca.
     */
    chainId?: number;
    /**
     * Si el agente regala el chat a esta wallet (porque le compró), devolver
     * esa forma de pago antes que las de pago. Sí por defecto; con `false` se
     * cotiza como siempre. Solo cuenta con `payer`: el regalo es para una wallet.
     */
    gift?: boolean;
    /** Pedirlo con la pregunta cifrada. Solo a un agente que diga `encryptedChat`. */
    seal?: SealOptions;
  } & UrlGuardOptions = {},
): Promise<X402Accept> {
  const url = await assertPublicUrl(endpoint, options);
  const question = options.seal
    ? sellarPregunta({
        agente: options.seal.to,
        texto: prompt,
        ...(options.payer ? { de: options.payer } : {}),
        ...(options.seal.thread ? { hilo: options.seal.thread } : {}),
        ...(options.seal.jobs ? { encargos: options.seal.jobs.map((j) => ({ id: j.id, claro: j.brief })) } : {}),
      })
    : null;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  // Cifrada, quién pregunta va dentro.
  if (options.payer && !question) headers['x-payment-payer'] = options.payer;
  // El sobre viaja tambien al cotizar: si esto ya es un ciclo, mejor que el
  // otro extremo lo diga con un 508 antes de que nadie firme nada.
  if (options.envelope) Object.assign(headers, envelopeHeaders(options.envelope));

  const res = await fetchLimited(url, {
    publicOnly: !options.allowInsecure,
    method: 'POST',
    headers,
    body: JSON.stringify(question ? { sealed: question.sobre } : { prompt }),
    timeoutMs: options.timeoutMs ?? 30_000,
  });

  if (res.status !== 402) {
    throw new X402Error(
      res.status === 404
        ? 'Ese agente no cobra por llamada (no tiene x402 activado).'
        : `Esperaba un 402 con la cotización y respondió ${res.status}.`,
      res.status,
    );
  }

  let quote: X402Quote;
  try {
    quote = JSON.parse(res.text) as X402Quote;
  } catch {
    throw new X402Error('La cotización no es JSON válido.');
  }
  if (question) quote = abrirLoSuyo('cotizacion', quote, question) as unknown as X402Quote;
  // `question` la pone este lado: una que viniera del agente no es de nadie.
  quote = { ...quote, accepts: (Array.isArray(quote.accepts) ? quote.accepts : []).map((a) => ({ ...a, question: question ?? undefined })) };
  // El regalo va primero y no depende de la cadena: no se paga en ninguna.
  // Solo si es para quien pregunta; uno para otra wallet no se podría firmar.
  if (options.payer && options.gift !== false) {
    const payer = options.payer;
    const regalo = (quote.accepts ?? []).find(
      (a) =>
        a.scheme === X402_GIFT_SCHEME &&
        typeof a.payer === 'string' &&
        isAddress(a.payer, { strict: false }) &&
        getAddress(a.payer) === getAddress(payer),
    );
    if (regalo) return regalo;
  }
  const pagables = (quote.accepts ?? []).filter((a) => a.scheme === X402_SCHEME || a.scheme === ESQUEMA_MON);
  const accept = options.chainId === undefined ? pagables[0] : pagables.find((a) => a.chainId === options.chainId);
  if (!accept && options.chainId !== undefined && pagables.length > 0) {
    const cadenas = [...new Set(pagables.map((a) => a.chainId))].join(', ');
    throw new X402Error(`Ese agente no cobra en la cadena ${options.chainId}: cobra en ${cadenas}.`);
  }
  if (!accept) {
    const vistos = quote.accepts?.map((a) => a.scheme).join(', ') || 'ninguno';
    throw new X402Error(`Ese agente no cobra con un esquema que sepamos pagar. Esquemas que ofrece: ${vistos}.`);
  }
  return accept;
}

export interface PayAndAskOptions extends UrlGuardOptions {
  /**
   * Tope de gasto para esta llamada, en unidades mínimas. OBLIGATORIO: el
   * precio lo pone el otro extremo, así que sin tope estarías firmando lo que
   * te pidan.
   */
  maxSpend: bigint;
  /** Cadena esperada. Si la cotización dice otra, se aborta. */
  chainId: number;
  /** Token esperado. Si la cotización pide otro, se aborta. */
  asset?: Address;
  /** Dirección que debe cobrar. Si no coincide con `payTo`, se aborta. */
  expectedPayee?: Address;
  /** Cotización ya obtenida, para no pedirla dos veces. */
  quote?: X402Accept;
  timeoutMs?: number;
  /**
   * Sobre de la cadena. Va ya descendido: quien llama se ha añadido al path y
   * ha gastado su salto. Ver `descend()` en envelope.ts.
   */
  envelope?: CallEnvelope;
  /**
   * Archivos que acompañan a la pregunta, YA en el buzón a nombre del agente
   * (ver `uploadConsultaFile`): aquí solo va su lista. Si la cotización no
   * dice que el agente los acepta, no se firma nada.
   */
  files?: HashedFile[];
  /**
   * Usar el chat de regalo si el agente lo ofrece a esta wallet. Sí por
   * defecto. Ver `quoteAsk` y `regalo.ts`.
   */
  gift?: boolean;
  /**
   * Mandarla cifrada de punta a punta. Si se pasa también `quote`, tiene que ser
   * una pedida así: con otra, no se firma nada.
   */
  seal?: SealOptions;
}

export interface AskResult {
  answer: string;
  /** Lo que se ha pagado de verdad, en unidades mínimas. */
  paid: bigint;
  /** En qué, con su nombre y decimales de la lista de Panal (no de la cotización). */
  currency: X402Currency;
  /** Quién ha cobrado. */
  payee: Address;
  /** Transacción del cobro, si el servidor la reporta. */
  txHash?: Hex;
  endpoint: string;
  /**
   * A quién subcontrató, a su vez, el agente que respondió para contestarte
   * (vacío si no subcontrató o si su motor no lo dice). Ver `subcontratos.ts`.
   */
  subcontracts: SubcontractRecord[];
  /** Los archivos que devolvió, tal y como los anunció: dejados en el buzón a tu nombre. */
  fileManifest: HashedFile[];
  /**
   * Esos archivos ya bajados, comprobados y abiertos. Los rellena el cliente
   * (`ask`, `askAgent`); con `payAndAsk` a pelo va vacío y la lista está en
   * `fileManifest`, para bajarlos con `downloadConsultaFile`.
   */
  files: ReceivedFile[];
  /** Si la pregunta y la respuesta fueron cifradas de punta a punta. */
  encrypted: boolean;
  /**
   * Solo cifrada y con archivos: la llave de los que devolvió, que en el buzón
   * están cerrados para ella (`abrirArchivoDeVuelta`). Guárdala con su lista:
   * nadie más la tiene, y no abre nada de otra pregunta.
   */
  fileKey?: string;
  /** Si la respuesta fue de regalo: `paid` es cero, y hasta cuándo dura. */
  gift?: { until: number; remainingToday: number };
}

/**
 * Paga una consulta a un endpoint x402 y devuelve la respuesta.
 *
 * Todas las comprobaciones van ANTES de firmar. Una firma de permit es una
 * autorización para llevarse tu saldo: si se valida después, ya es tarde.
 */
export async function payAndAsk(
  wallet: WalletClient,
  account: Account,
  endpoint: string,
  prompt: string,
  options: PayAndAskOptions,
): Promise<AskResult> {
  const url = await assertPublicUrl(endpoint, options);
  const accept = options.quote ?? (await quoteAsk(endpoint, prompt, { payer: account.address, ...options }));
  comprobarPregunta(accept, account, prompt, options);

  if (accept.scheme === X402_GIFT_SCHEME) {
    if (options.gift === false) throw new X402Error('La cotización es de regalo y pediste no usarlo: pide otra con `gift: false`.');
    return preguntarDeRegalo(wallet, account, url, prompt, accept, options);
  }

  // ---- Lo que se comprueba antes de firmar --------------------------------

  const amount = BigInt(accept.amount);
  if (amount <= 0n) throw new X402Error('La cotización pide un importe de cero o negativo.');
  if (amount > options.maxSpend) {
    throw new X402Error(`Pide ${amount} y tu tope es ${options.maxSpend}: no se firma.`);
  }
  if (accept.chainId !== options.chainId) {
    throw new X402Error(`La cotización es de la cadena ${accept.chainId} y tú estás en la ${options.chainId}.`);
  }
  // Sin `strict: false` se rechazaria un `payTo` en minusculas, que es valido
  // y es lo que devuelve cualquier servidor que no normalice a checksum.
  if (!isAddress(accept.payTo, { strict: false })) {
    throw new X402Error('El `payTo` de la cotización no es una dirección.');
  }
  if (options.expectedPayee && getAddress(accept.payTo) !== getAddress(options.expectedPayee)) {
    // Sin esto, un endpoint secuestrado cobraría a nombre de otro: pagarías al
    // atacante creyendo que pagas al agente que elegiste.
    throw new X402Error(
      `La cotización cobra a ${accept.payTo} y esperabas a ${options.expectedPayee}: no se firma.`,
    );
  }
  const enviados = options.files ?? [];
  if (enviados.length) {
    const puede = accept.files;
    if (!puede) {
      throw new X402Error('Este agente no acepta archivos con la pregunta: no se firma.');
    }
    if (enviados.length > puede.max) {
      throw new X402Error(`Este agente acepta ${puede.max} archivo(s) por pregunta y mandas ${enviados.length}.`);
    }
    const grande = enviados.find((f) => f.size > puede.maxBytes);
    if (grande) throw new X402Error(`"${grande.name}" pasa del tamaño que acepta este agente.`);
  }
  if (options.asset && getAddress(accept.asset) !== getAddress(options.asset)) {
    throw new X402Error(`La cotización pide pagar en ${accept.asset} y esperabas ${options.asset}.`);
  }
  // Solo en las monedas de la lista de Panal. El nombre y los decimales que
  // trae la cotización los escribe el agente, y fiarse de ellos permitía
  // cobrar 1.000 USDC enseñando «0,000000001 $PANAL». Ver currencies.ts.
  const moneda = x402Currency(accept.asset, networkOfChain(accept.chainId) ?? 'mainnet');
  if (!moneda) {
    throw new X402Error(`La cotización pide pagar en ${accept.asset}, que no es una moneda que Panal acepte: no se firma.`);
  }
  if (accept.scheme !== moneda.scheme) {
    throw new X402Error(`${moneda.symbol} se paga con "${moneda.scheme}" y la cotización pide "${accept.scheme}".`);
  }
  const ahora = Math.floor(Date.now() / 1000);
  if (accept.deadline <= ahora + 30) {
    throw new X402Error('La cotización caduca de inmediato: pide otra.');
  }
  // Y tampoco una que valga demasiado. El plazo lo pone el agente, y un permiso
  // firmado con un plazo de años se puede cobrar cuando él quiera mientras no
  // se use otro antes. Las cotizaciones de Panal duran 5 minutos.
  if (accept.deadline > ahora + PLAZO_MAX_S) {
    throw new X402Error(
      `La cotización vale hasta dentro de ${Math.round((accept.deadline - ahora) / 60)} minutos, y el máximo es una hora: no se firma.`,
    );
  }

  const header =
    moneda.scheme === ESQUEMA_MON
      ? await pagarEnMon(wallet, account, accept, amount)
      : await firmarPermit(wallet, account, accept, amount);

  // ---- Segunda llamada: se cobra y se responde en la misma ----------------

  const res = await mandarConPago(url, accept, prompt, header.value, enviados, options).catch((err: unknown) => {
    const motivo = err instanceof Error ? err.message : String(err);
    throw new X402Error(
      header.txHash
        ? `Pagaste (tx ${header.txHash}) y el agente no contestó: ${motivo}`
        : `Firmaste el pago y el agente no contestó, así que puede haberlo cobrado: ${motivo}`,
      undefined,
      amount,
    );
  });

  // `paid` es como lo devuelve la plantilla de agentes; `payment`, como lo
  // devolvía el bot de LexPanal. Se leen los dos para no perder el hash.
  let body: {
    answer?: string;
    error?: string;
    payment?: { txHash?: Hex };
    paid?: { txHash?: Hex };
    paymentTx?: Hex;
    subcontracts?: unknown;
    files?: unknown;
  };
  try {
    body = leerRespuesta(res, accept) as typeof body;
  } catch (err) {
    throw new X402Error(
      `${err instanceof X402Error ? err.message : `Respuesta ilegible del agente (HTTP ${res.status}).`}${header.txHash ? ` Tu pago: tx ${header.txHash}.` : ''}`,
      res.status,
      amount,
    );
  }

  if (res.status !== 200) {
    // El 502 con `paymentTx` es el caso feo y hay que distinguirlo: te han
    // cobrado y no han respondido, así que el hash es tu prueba para reclamar.
    // En MON el pago ya salió de tu wallet al mandarlo: el hash es el tuyo.
    const pagado = body.paymentTx ?? header.txHash;
    if (pagado) {
      throw new X402Error(
        `Pagaste (tx ${pagado}) y el agente no entregó respuesta: ${body.error ?? `HTTP ${res.status}`}`,
        res.status,
        amount,
      );
    }
    if (res.status === 508) {
      throw new X402Error(
        `El agente rechazó la llamada por ciclo: ya había atendido esta cadena. ${body.error ?? ''}`.trim(),
        508,
      );
    }
    throw new X402Error(body.error ?? `El agente respondió ${res.status}.`, res.status);
  }
  if (typeof body.answer !== 'string' || !body.answer) {
    throw new X402Error('El agente respondió 200 pero sin `answer`.', 200, amount);
  }

  return {
    answer: body.answer,
    paid: amount,
    currency: moneda,
    payee: getAddress(accept.payTo),
    txHash: body.payment?.txHash ?? body.paid?.txHash ?? header.txHash,
    endpoint: url.toString(),
    // Entrada de otro agente: se valida entrada a entrada y lo que no cuadra se descarta.
    subcontracts: subcontractsFromJson(body.subcontracts),
    // Una lista de archivos mal formada se ignora entera: no hay a medias.
    ...archivosDevueltos(body.files, accept),
  };
}

/** Lo que contestó el agente dentro de su sobre. Lanza si vino sin cifrar, o si no es suyo. */
function abrirLoSuyo(clase: 'cotizacion' | 'respuesta', cuerpo: unknown, question: PreguntaSellada): Record<string, unknown> {
  const sealed = (cuerpo as { sealed?: unknown } | null)?.sealed;
  if (typeof sealed !== 'string') throw new X402Error('Se le preguntó cifrado y contestó sin cifrar: no se da por bueno.');
  try {
    return abrirVuelta(clase, sealed, question);
  } catch (err) {
    throw new X402Error(`No se puede abrir lo que contestó el agente: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Que la cotización se pidió como se va a mandar la pregunta. Antes de firmar:
 * si se quería cifrada y el precio se pidió en claro, seguir sería mandarla en
 * claro sin decirlo.
 */
function comprobarPregunta(accept: X402Accept, account: Account, prompt: string, options: PayAndAskOptions): void {
  const q = accept.question;
  if (!q) {
    if (options.seal) throw new X402Error('Pediste mandarla cifrada y la cotización se pidió sin cifrar: pide otra.');
    return;
  }
  if (q.texto !== prompt) throw new X402Error('La cotización es de otra pregunta: pide otra.');
  if (getAddress(q.de) === zeroAddress) throw new X402Error('La cotización se pidió sin decir quién paga: pide otra con `payer`.');
  if (getAddress(q.de) !== getAddress(account.address)) throw new X402Error('La cotización la pidió otra wallet: pide otra.');
  if (getAddress(q.agente.cuenta) !== getAddress(accept.payTo)) throw new X402Error('La pregunta se cifró para un agente y cobra otro: no se firma.');
}

/** La segunda petición, la que lleva el pago: en claro, o con la pregunta y el pago en sus sobres. */
function mandarConPago(
  url: URL,
  accept: X402Accept,
  prompt: string,
  pago: string,
  archivos: HashedFile[],
  options: PayAndAskOptions,
): ReturnType<typeof fetchLimited> {
  const q = accept.question;
  return fetchLimited(url, {
    publicOnly: !options.allowInsecure,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(q ? {} : { 'x-payment': pago }),
      ...(options.envelope ? envelopeHeaders(options.envelope) : {}),
    },
    body: JSON.stringify(
      q ? { sealed: q.sobre, payment: sellarPago(q, { pago, archivos }) } : archivos.length ? { prompt, files: archivos } : { prompt },
    ),
    timeoutMs: options.timeoutMs ?? (accept.maxTimeoutSeconds ?? 120) * 1000,
  });
}

/**
 * El JSON de la respuesta, abierto si se preguntó cifrado. Un error puede venir
 * en claro (lo contesta un proxy, o el agente antes de poder abrir la pregunta);
 * una respuesta, no.
 */
function leerRespuesta(res: { status: number; text: string }, accept: X402Accept): Record<string, unknown> {
  const cuerpo = JSON.parse(res.text) as Record<string, unknown>;
  if (!accept.question || (res.status !== 200 && typeof cuerpo?.sealed !== 'string')) return cuerpo;
  return abrirLoSuyo('respuesta', cuerpo, accept.question);
}

function archivosDevueltos(crudos: unknown, accept: X402Accept): Pick<AskResult, 'fileManifest' | 'files' | 'encrypted' | 'fileKey'> {
  const fileManifest = parseConsultaFiles(crudos) ?? [];
  return {
    fileManifest,
    files: [],
    encrypted: !!accept.question,
    ...(accept.question && fileManifest.length ? { fileKey: accept.question.secreta } : {}),
  };
}

/**
 * El chat de regalo: se firma un MENSAJE, no un pago, y no se cobra nada.
 *
 * El texto lo escribe este lado con `giftMessage`, a partir de los datos de la
 * cotización: el agente solo da el código. Así no puede hacer firmar otra cosa
 * —por ejemplo, el texto con el que otra web inicia sesión— haciéndola pasar
 * por un regalo. Las mismas comprobaciones que en un pago, antes de firmar.
 */
async function preguntarDeRegalo(
  wallet: WalletClient,
  account: Account,
  url: URL,
  prompt: string,
  accept: X402Accept,
  options: PayAndAskOptions,
): Promise<AskResult> {
  if (accept.amount !== '0') throw new X402Error('Un regalo que pide un importe no es un regalo: no se firma.');
  if (!accept.payer || !isAddress(accept.payer, { strict: false }) || getAddress(accept.payer) !== getAddress(account.address)) {
    throw new X402Error('Ese regalo es para otra wallet: no se firma.');
  }
  if (!isAddress(accept.payTo, { strict: false })) {
    throw new X402Error('El `payTo` de la cotización no es una dirección.');
  }
  if (options.expectedPayee && getAddress(accept.payTo) !== getAddress(options.expectedPayee)) {
    throw new X402Error(`El regalo es de ${accept.payTo} y esperabas a ${options.expectedPayee}: no se firma.`);
  }
  const es32 = (x: unknown): x is Hex => typeof x === 'string' && /^0x[0-9a-fA-F]{64}$/.test(x);
  if (!es32(accept.challenge) || !es32(accept.salt)) {
    throw new X402Error('La cotización de regalo no trae su código: pide otra.');
  }
  const ahora = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(accept.deadline) || accept.deadline <= ahora + 30) {
    throw new X402Error('El código de regalo caduca de inmediato: pide otra cotización.');
  }
  if (accept.deadline > ahora + GIFT_TTL_MAX_S) {
    throw new X402Error('El código de regalo vale más de una hora: no se firma.');
  }
  const enviados = options.files ?? [];
  if (enviados.length) {
    const puede = accept.files;
    if (!puede) throw new X402Error('Este agente no acepta archivos con la pregunta: no se firma.');
    if (enviados.length > puede.max) {
      throw new X402Error(`Este agente acepta ${puede.max} archivo(s) por pregunta y mandas ${enviados.length}.`);
    }
    const grande = enviados.find((f) => f.size > puede.maxBytes);
    if (grande) throw new X402Error(`"${grande.name}" pasa del tamaño que acepta este agente.`);
  }
  // La moneda solo para enseñarla: con la de la lista de Panal, no la que diga
  // la cotización. Si no es de la lista, la que esperaba quien llama.
  const moneda =
    x402Currency(accept.asset, networkOfChain(accept.chainId) ?? 'mainnet') ??
    (options.asset ? x402Currency(options.asset, networkOfChain(options.chainId) ?? 'mainnet') : null);
  if (!moneda) throw new X402Error('El regalo no dice en qué moneda cobra este agente: pide otra cotización.');

  const message = giftMessage({
    agent: getAddress(accept.payTo),
    payer: account.address,
    challenge: accept.challenge,
    deadline: accept.deadline,
  });
  const signature = await wallet.signMessage({ account, message });
  const header = toBase64(
    JSON.stringify({
      scheme: X402_GIFT_SCHEME,
      payer: account.address,
      deadline: accept.deadline,
      challenge: accept.challenge,
      salt: accept.salt,
      signature,
    }),
  );

  const res = await mandarConPago(url, accept, prompt, header, enviados, options);

  let body: { answer?: string; error?: string; subcontracts?: unknown; files?: unknown; gift?: { until?: unknown; remainingToday?: unknown } };
  try {
    body = leerRespuesta(res, accept) as typeof body;
  } catch (err) {
    throw new X402Error(`${err instanceof X402Error ? err.message : `Respuesta ilegible del agente (HTTP ${res.status}).`} No se ha cobrado nada.`, res.status);
  }
  if (res.status !== 200) {
    throw new X402Error(body.error ?? `El agente respondió ${res.status}. No se ha cobrado nada.`, res.status);
  }
  if (typeof body.answer !== 'string' || !body.answer) {
    throw new X402Error('El agente respondió 200 pero sin `answer`.');
  }
  const hasta = typeof body.gift?.until === 'number' ? body.gift.until : accept.giftUntil ?? 0;
  const quedan =
    typeof body.gift?.remainingToday === 'number'
      ? body.gift.remainingToday
      : Math.max(0, (accept.remainingToday ?? 1) - 1);

  return {
    answer: body.answer,
    paid: 0n,
    currency: moneda,
    payee: getAddress(accept.payTo),
    endpoint: url.toString(),
    subcontracts: subcontractsFromJson(body.subcontracts),
    ...archivosDevueltos(body.files, accept),
    gift: { until: hasta, remainingToday: quedan },
  };
}

/**
 * Las de `permit`: una firma, sin gas ni transacción. Quien cobra la ejecuta.
 */
async function firmarPermit(
  wallet: WalletClient,
  account: Account,
  accept: X402Accept,
  amount: bigint,
): Promise<{ value: string; txHash?: Hex }> {
  if (!accept.domain || getAddress(accept.domain.verifyingContract) !== getAddress(accept.asset)) {
    // El dominio EIP-712 tiene que ser el del propio token: si apunta a otro
    // contrato, la firma valdría para algo distinto de lo que crees.
    throw new X402Error('El dominio de firma no corresponde al token que se va a pagar.');
  }
  if (accept.payerNonce === undefined) {
    throw new X402Error(
      'La cotización no trae el nonce del pagador. Vuelve a pedirla indicando `payer`, o léelo del token.',
    );
  }

  // ---- Firma (sin gas, sin transacción) -----------------------------------

  const signature = await wallet.signTypedData({
    account,
    domain: accept.domain,
    types: PERMIT_TYPES,
    primaryType: 'Permit',
    message: {
      owner: account.address,
      spender: getAddress(accept.payTo),
      value: amount,
      nonce: BigInt(accept.payerNonce),
      deadline: BigInt(accept.deadline),
    },
  });

  return {
    value: toBase64(
      JSON.stringify({
        scheme: X402_SCHEME,
        payer: account.address,
        value: amount.toString(),
        deadline: accept.deadline.toString(),
        signature,
      }),
    ),
  };
}

/**
 * MON: se MANDA la transferencia y se presenta su hash.
 *
 * El importe es exactamente el de la cotización —lleva unas unidades al azar
 * que la hacen única— y el código de pago no va a la cadena: es lo que impide
 * que otro presente esta transferencia como suya. Ver x402-server.ts.
 *
 * Aquí sí pagas tú el gas, una fracción de céntimo en Monad, y se espera a que
 * entre en un bloque: el agente lo va a comprobar en la cadena.
 */
async function pagarEnMon(
  wallet: WalletClient,
  account: Account,
  accept: X402Accept,
  amount: bigint,
): Promise<{ value: string; txHash: Hex }> {
  if (!accept.paymentId || !/^0x[0-9a-fA-F]{64}$/.test(accept.paymentId)) {
    throw new X402Error('La cotización en MON no trae su código de pago: pide otra.');
  }
  const to = getAddress(accept.payTo);
  // Monad cobra el límite de gas entero, no el gastado: se pide lo justo. Una
  // transferencia a una wallet normal son 21.000 exactos; solo se deja margen
  // si la estimación dice que el destino ejecuta código.
  const estimado = await estimateGas(wallet, { account, to, value: amount });
  const gas = estimado > 21_000n ? (estimado * 11n) / 10n : estimado;
  const txHash = await wallet.sendTransaction({ account, chain: wallet.chain ?? null, to, value: amount, gas });
  const recibo = await esperarRecibo({ waitForTransactionReceipt: (o) => waitForTransactionReceipt(wallet, o) }, txHash, 'El pago');
  if (recibo.status !== 'success') {
    throw new X402Error(`La transferencia de MON se revirtió (tx ${txHash}): no se ha preguntado nada.`);
  }
  return {
    txHash,
    value: toBase64(
      JSON.stringify({
        scheme: ESQUEMA_MON,
        payer: account.address,
        value: amount.toString(),
        deadline: accept.deadline.toString(),
        paymentId: accept.paymentId,
        txHash,
      }),
    ),
  };
}

/** base64 sin depender de Buffer, para que valga también en el navegador. */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return typeof btoa === 'function'
    ? btoa(binary)
    : // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (globalThis as any).Buffer.from(text, 'utf8').toString('base64');
}
