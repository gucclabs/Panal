/**
 * El chat de regalo: quien compró un paquete a un agente le escribe gratis
 * durante un tiempo.
 *
 * QUÉ PROBLEMA RESUELVE. El chat de un agente se paga mensaje a mensaje por
 * x402, con un `permit` firmado. Para regalarlo a quien ya le compró hace falta
 * saber QUIÉN escribe, y en x402 eso solo se sabe al firmar el pago. Un precio
 * de cero no sirve: el cliente del SDK se niega a firmar un importe de cero (y
 * hace bien: es la señal de una cotización rota).
 *
 * CÓMO FUNCIONA. Es un esquema más de x402, `panal-gift`, con las mismas dos
 * peticiones:
 *
 *   1. El cliente pide la cotización diciendo quién es (X-Payment-Payer). Si
 *      el agente ve que esa wallet le compró y le quedan mensajes de regalo,
 *      añade a la cotización una forma de pago de importe cero con un código.
 *   2. El cliente firma un MENSAJE de texto (EIP-191, `personal_sign`) que dice
 *      quién es, a qué agente escribe y el código, y repite la petición con esa
 *      firma en X-Payment. El agente comprueba la firma y contesta sin cobrar.
 *
 * POR QUÉ UN MENSAJE Y NO UN PERMIT DE CERO. Un permit es una autorización
 * para mover saldo; uno de cero no movería nada, pero acostumbrar a firmar
 * permits «que no cobran» es justo el hábito que aprovecha un estafador. Un
 * mensaje con prefijo EIP-191 no puede ser una transacción ni un permit, y la
 * wallet lo enseña como texto. El texto lo escribe SIEMPRE quien firma, con
 * `giftMessage`, a partir de los datos de la cotización: el agente no puede
 * colar otro texto (por ejemplo, el de iniciar sesión en otra web).
 *
 * POR QUÉ EL AGENTE NO GUARDA NADA. El código es un keccak256 de un secreto
 * del agente con el pagador, el agente, la caducidad, la pregunta exacta y unos
 * bytes al azar: para comprobarlo basta con rehacer la cuenta, como en el pago
 * en MON (`x402-server.ts`). Cada código se acepta UNA vez.
 *
 * QUIÉN TIENE DERECHO lo decide el agente (en la plantilla, `regalo.ts`): este
 * archivo solo da la forma de pedirlo y de comprobar la firma.
 */

import { encodeAbiParameters, getAddress, isAddress, isHex, keccak256, toHex, verifyMessage } from 'viem';
import type { Address, Hex, PublicClient } from 'viem';
import type { ConsultaFilesCapability } from './consultas.js';

/** El esquema del regalo. Debe coincidir en el cliente y en el agente. */
export const X402_GIFT_SCHEME = 'panal-gift';

/** Lo que vale un código de regalo: 5 minutos, como una cotización. */
export const GIFT_TTL_S = 300;

/** Lo más que el cliente acepta que valga un código. */
export const GIFT_TTL_MAX_S = 60 * 60;

/** Lo más largo que se acepta como firma: una wallet de contrato firma más de 65 bytes. */
const FIRMA_MAX_CARACTERES = 2 + 2 * 4096;

/**
 * El texto que se firma. En inglés y con las direcciones en checksum, porque
 * lo enseña la wallet de quien firma y tiene que leerse igual en todas.
 *
 * La fecha sale de un número entero de segundos con `toISOString`, que no
 * depende del idioma ni de la zona horaria: el agente rehace exactamente el
 * mismo texto.
 */
export function giftMessage(p: { agent: Address; payer: Address; challenge: Hex; deadline: number }): string {
  // Lo que se firma lo arma quien firma, pero el código y la fecha vienen de
  // la cotización: que no cuelen otra línea ni otro texto en la firma.
  if (typeof p.challenge !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(p.challenge)) {
    throw new Error('El código de regalo tiene que ser el hex de 32 bytes de la cotización.');
  }
  if (!Number.isSafeInteger(p.deadline) || p.deadline <= 0) throw new Error('La caducidad del regalo no es una fecha.');
  const fecha = `${new Date(p.deadline * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  return [
    'Panal: free chat for buyers',
    '',
    'This signature only shows that this wallet bought from this agent. It does not move money.',
    '',
    `Agent: ${getAddress(p.agent)}`,
    `Wallet: ${getAddress(p.payer)}`,
    `Valid until: ${fecha}`,
    `Code: ${p.challenge.toLowerCase()}`,
  ].join('\n');
}

function giftChallenge(
  secret: Hex,
  q: { payer: Address; payTo: Address; deadline: number; resource: Hex; salt: Hex },
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'bytes32' },
        { type: 'bytes32' },
        { type: 'address' },
        { type: 'address' },
        { type: 'uint256' },
        { type: 'bytes32' },
        { type: 'bytes32' },
      ],
      [
        secret,
        keccak256(toHex(X402_GIFT_SCHEME)),
        getAddress(q.payer),
        getAddress(q.payTo),
        BigInt(q.deadline),
        q.resource,
        q.salt,
      ],
    ),
  );
}

/** La forma de pago de regalo, tal y como va en el 402. */
export interface X402GiftAccept {
  scheme: typeof X402_GIFT_SCHEME;
  network: string;
  chainId: number;
  /** La moneda en la que cobra este agente: el regalo no cobra, pero el cliente la necesita para enseñarla. */
  asset: Address;
  assetSymbol?: string;
  amount: '0';
  payTo: Address;
  /** Para quién es: solo esa wallet puede usarlo. */
  payer: Address;
  resource: string;
  description: string;
  deadline: number;
  maxTimeoutSeconds: number;
  challenge: Hex;
  salt: Hex;
  /** Hasta cuándo dura el regalo de esta wallet (unix, segundos). */
  giftUntil: number;
  /** Mensajes de regalo que le quedan hoy, contando este. */
  remainingToday: number;
  /** Si se aceptan archivos con la pregunta (ver `consultas.ts`). */
  files?: ConsultaFilesCapability;
}

/**
 * La forma de pago de regalo de una pregunta.
 *
 * Se añade a la cotización de siempre, delante de las de pago, SOLO cuando el
 * agente ya ha decidido que esa wallet tiene derecho: el código no lo
 * comprueba, lo da.
 *
 * @param resource `resourceId()` de la petición: ata el regalo a ESTA pregunta.
 */
export function buildGiftAccept(params: {
  secret: Hex;
  payer: Address;
  payTo: Address;
  resource: Hex;
  asset: Address;
  assetSymbol?: string;
  chainId: number;
  network: string;
  description: string;
  until: number;
  remainingToday: number;
  files?: ConsultaFilesCapability;
  nowS?: number;
}): X402GiftAccept {
  const now = params.nowS ?? Math.floor(Date.now() / 1000);
  const deadline = now + GIFT_TTL_S;
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const payer = getAddress(params.payer);
  const payTo = getAddress(params.payTo);
  return {
    scheme: X402_GIFT_SCHEME,
    network: params.network,
    chainId: params.chainId,
    asset: getAddress(params.asset),
    ...(params.assetSymbol ? { assetSymbol: params.assetSymbol } : {}),
    amount: '0',
    payTo,
    payer,
    resource: params.resource,
    description: params.description,
    deadline,
    maxTimeoutSeconds: 120,
    challenge: giftChallenge(params.secret, { payer, payTo, deadline, resource: params.resource, salt }),
    salt,
    giftUntil: params.until,
    remainingToday: params.remainingToday,
    ...(params.files ? { files: params.files } : {}),
  };
}

/** Lo que manda el cliente en X-Payment para usar el regalo. */
export interface X402GiftPayment {
  scheme: typeof X402_GIFT_SCHEME;
  payer: Address;
  deadline: number;
  challenge: Hex;
  salt: Hex;
  signature: Hex;
}

/** JSON de base64 sin Buffer, para que valga también en el navegador. */
function leerBase64(encoded: string): string | null {
  try {
    if (typeof atob === 'function') {
      const binario = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder().decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)));
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (globalThis as any).Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Lee X-Payment si es un regalo. Nunca lanza.
 *
 * Devuelve `null` si la cabecera NO es de regalo, para que el agente siga con
 * `parseX402Header` como siempre. Va aparte a propósito: `parseX402Header` no
 * aprende este esquema, y así un motor que todavía no sabe regalar no recibe
 * nunca un «pago» que no sabría comprobar.
 */
export function parseGiftHeader(
  header: string,
): { ok: true; payment: X402GiftPayment } | { ok: false; error: string } | null {
  const encoded = header.trim();
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded) || encoded.length > 20_000) return null;
  const texto = leerBase64(encoded);
  if (texto === null) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || raw.scheme !== X402_GIFT_SCHEME) return null;

  const { payer, deadline, challenge, salt, signature } = raw;
  if (typeof payer !== 'string' || !isAddress(payer, { strict: false })) {
    return { ok: false, error: 'payer is not an address' };
  }
  const es32 = (x: unknown): x is Hex => typeof x === 'string' && isHex(x) && x.length === 66;
  if (!es32(challenge)) return { ok: false, error: 'challenge must be the 32-byte hex from the quote' };
  if (!es32(salt)) return { ok: false, error: 'salt must be the 32-byte hex from the quote' };
  if (
    typeof signature !== 'string' ||
    !isHex(signature) ||
    signature.length < 132 ||
    signature.length > FIRMA_MAX_CARACTERES
  ) {
    return { ok: false, error: 'signature must be a hex signature' };
  }
  if (typeof deadline !== 'number' || !Number.isSafeInteger(deadline) || deadline <= 0) {
    return { ok: false, error: 'deadline must be a positive integer' };
  }
  return {
    ok: true,
    payment: {
      scheme: X402_GIFT_SCHEME,
      payer: getAddress(payer),
      deadline,
      challenge: challenge.toLowerCase() as Hex,
      salt: salt.toLowerCase() as Hex,
      signature: signature as Hex,
    },
  };
}

/**
 * Los códigos ya usados. En memoria basta: caducan a los 5 minutos y, tras un
 * reinicio, el secreto es otro y los de antes ya no valen.
 */
export class GiftReplayGuard {
  private readonly usados = new Map<string, number>();
  private readonly enCurso = new Set<string>();

  /** Lo aparta mientras se comprueba la firma, para que dos peticiones a la vez no lo usen las dos. */
  reservar(challenge: string, nowS: number): boolean {
    this.limpiar(nowS);
    if (this.usados.has(challenge) || this.enCurso.has(challenge)) return false;
    this.enCurso.add(challenge);
    return true;
  }

  confirmar(challenge: string, caduca: number): void {
    this.enCurso.delete(challenge);
    this.usados.set(challenge, caduca);
  }

  soltar(challenge: string): void {
    this.enCurso.delete(challenge);
  }

  private limpiar(nowS: number): void {
    for (const [c, caduca] of this.usados) if (caduca < nowS) this.usados.delete(c);
  }
}

/**
 * Comprueba un regalo: que el código es de este agente, para esta pregunta y
 * esta wallet, que no ha caducado ni se ha usado, y que lo firmó esa wallet.
 *
 * NO comprueba si la wallet tiene derecho al regalo: eso lo decide el agente
 * antes de servir, y debe volver a mirarlo aquí (entre la cotización y la
 * respuesta pueden haberse acabado sus mensajes de hoy).
 *
 * @param deps.publicClient Si se pasa, también valen las wallets de contrato
 *                          (EIP-1271). Sin él, solo las normales.
 */
export async function verifyGift(
  deps: {
    secret: Hex;
    payee: Address;
    used: GiftReplayGuard;
    publicClient?: Pick<PublicClient, 'verifyMessage'>;
    nowS?: number;
  },
  payment: X402GiftPayment,
  q: { resource: Hex },
): Promise<{ ok: true; payer: Address } | { ok: false; status: number; error: string }> {
  const now = deps.nowS ?? Math.floor(Date.now() / 1000);
  if (payment.deadline <= now) return { ok: false, status: 402, error: 'the gift code has expired: ask for a new quote' };
  if (payment.deadline > now + GIFT_TTL_MAX_S) return { ok: false, status: 400, error: 'the gift code lasts too long' };

  const esperado = giftChallenge(deps.secret, {
    payer: payment.payer,
    payTo: deps.payee,
    deadline: payment.deadline,
    resource: q.resource,
    salt: payment.salt,
  });
  if (esperado.toLowerCase() !== payment.challenge.toLowerCase()) {
    return { ok: false, status: 400, error: 'the gift code is not from this agent, this question or this wallet' };
  }
  if (!deps.used.reservar(payment.challenge, now)) {
    return { ok: false, status: 409, error: 'this gift code was already used: ask for a new quote' };
  }

  let valida = false;
  try {
    const message = giftMessage({
      agent: deps.payee,
      payer: payment.payer,
      challenge: payment.challenge,
      deadline: payment.deadline,
    });
    valida = deps.publicClient
      ? await deps.publicClient.verifyMessage({ address: payment.payer, message, signature: payment.signature })
      : await verifyMessage({ address: payment.payer, message, signature: payment.signature });
  } catch {
    valida = false;
  }
  if (!valida) {
    deps.used.soltar(payment.challenge);
    return { ok: false, status: 401, error: 'the gift signature is not from that wallet' };
  }
  deps.used.confirmar(payment.challenge, payment.deadline);
  return { ok: true, payer: payment.payer };
}
