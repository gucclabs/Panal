/**
 * Panal — las cuentas de mandar dinero, sin red y sin pantalla.
 *
 * Aquí no se firma nada ni se llama a ningún sitio. Solo están las decisiones
 * que se pueden equivocar en silencio —cuánto es «todo», si la dirección vale,
 * si queda MON para la comisión—, para poder probarlas de verdad
 * (`movil/test/envio.test.mjs`).
 *
 * VIVE EN LA CAPA COMPARTIDA, y no en `movil/`, porque estas mismas cuentas
 * las necesitan las dos interfaces: la app manda desde una wallet del llavero
 * y el sitio manda desde la wallet conectada, pero «no te queda MON para la
 * comisión» es la misma regla en las dos. Dos copias acabarían discrepando, y
 * la que discrepe se lo va a decir a alguien que está a punto de firmar.
 *
 * Quien firma es otro archivo en cada sitio: `movil/src/lib/enviar.ts` con la
 * clave del teléfono, y `WalletCard` de la web con la wallet de fuera.
 */

import { parseUnits, type Address } from 'viem';
import { BASE_MAINNET, CADENA_BASE, x402Currencies } from '@panal/sdk';
import { esContratoConocido, leerDireccion } from '@/lib/direcciones';
import { importeCanonico } from '@/lib/importeEscrito';

/**
 * Lo que se puede mandar: en Monad, MON y las monedas de token de la lista de
 * Panal; en Base, ETH y USDC. «USDC» está en las dos, con contratos distintos:
 * por eso cada moneda va con su cadena y nunca se busca solo por el símbolo.
 */
export type Moneda = 'MON' | '$PANAL' | 'GHO' | 'USDC' | 'AUSD' | 'ETH';

/** Una moneda que se puede mandar: su token (`null` = la nativa), sus decimales y su cadena. */
export interface MonedaEnvio {
  simbolo: Moneda;
  token: Address | null;
  decimales: number;
  /** Chain ID: 143 (Monad) u 8453 (Base). */
  cadena: number;
}

/** Monad mainnet. Sin importar la configuración: este archivo no toca la red. */
export const CADENA_MONAD = 143;

/**
 * MON y las cuatro de token de la lista de x402: $PANAL, GHO, USDC y AUSD.
 * La misma lista con la que se paga por mensaje, con sus decimales de verdad
 * (6 en USDC y AUSD): mandar «1» USDC con 18 decimales serían un billón.
 */
export const MONEDAS_ENVIO: readonly MonedaEnvio[] = [
  { simbolo: 'MON', token: null, decimales: 18, cadena: CADENA_MONAD },
  ...x402Currencies()
    .filter((c) => c.scheme === 'eip2612-permit')
    .map((c) => ({ simbolo: c.symbol as Moneda, token: c.address, decimales: c.decimals, cadena: CADENA_MONAD })),
];

/** En Base: ETH (la nativa, que paga el gas) y el USDC de Circle de Base. */
export const MONEDAS_ENVIO_BASE: readonly MonedaEnvio[] = [
  { simbolo: 'ETH', token: null, decimales: 18, cadena: CADENA_BASE },
  { simbolo: 'USDC', token: BASE_MAINNET.usdc, decimales: 6, cadena: CADENA_BASE },
];

/** Las monedas que se pueden mandar en una cadena. */
export function monedasEnvioEn(cadena: number = CADENA_MONAD): readonly MonedaEnvio[] {
  return cadena === CADENA_BASE ? MONEDAS_ENVIO_BASE : MONEDAS_ENVIO;
}

/**
 * Una moneda en SU cadena. Si el símbolo no es de esa cadena (ETH en Monad,
 * $PANAL en Base), la nativa de esa cadena: nunca una moneda de la otra.
 */
export function monedaEnvio(m: Moneda, cadena: number = CADENA_MONAD): MonedaEnvio {
  const lista = monedasEnvioEn(cadena);
  return lista.find((x) => x.simbolo === m) ?? lista[0]!;
}

/** La nativa de una cadena, la que paga el gas: MON en Monad, ETH en Base. */
export function nativaDeEnvio(cadena: number = CADENA_MONAD): Moneda {
  return monedasEnvioEn(cadena)[0]!.simbolo;
}

/**
 * Lo que se deja quieto al mandar «todo» el MON.
 *
 * Una transferencia de MON son 21.000 de gas; una de $PANAL, unos 51.000. A
 * 100 gwei eso es 0,0021 y 0,0051 MON. Se reserva 0,005 —el doble de una
 * transferencia normal— porque quedarse corto no cuesta una comisión de más:
 * cuesta que la transacción no salga y que la persona se quede mirando una
 * pantalla que dice «enviando» sin que pase nada.
 *
 * No es una estimación: `enviar.ts` pide la de verdad antes de firmar. Esta es
 * la que usa el botón «Todo» para escribir un número en la casilla.
 */
export const RESERVA_GAS = 5_000_000_000_000_000n;

/**
 * En Base el gas es mucho más barato: una transferencia de USDC son unos
 * 60.000 de gas a céntimos de gwei, más la parte de L1, del orden de 0,000005
 * ETH. Se reserva 0,00003 ETH (unos céntimos), con margen de sobra por si la
 * red se pone cara, sin dejar quieto un dinero que se note.
 */
export const RESERVA_GAS_BASE = 30_000_000_000_000n;

/** Lo que se deja para el gas en una cadena. */
export function reservaDeGas(cadena: number = CADENA_MONAD): bigint {
  return cadena === CADENA_BASE ? RESERVA_GAS_BASE : RESERVA_GAS;
}

/* ── lo que se escribe en la casilla ─────────────────────────────────────── */

/**
 * «1,5» → 1500000000000000000n. `null` si eso no es una cantidad.
 *
 * Se acepta la coma porque la app está en español y el teclado numérico de
 * Android saca coma: rechazar «1,5» por no ser «1.5» sería culpar a la persona
 * de la tecla que le pusimos delante.
 */
export function aWei(texto: string, decimales = 18): bigint | null {
  const limpio = importeCanonico(texto);
  if (!limpio || limpio === '.' || !/^\d*\.?\d*$/.test(limpio)) return null;
  try {
    return parseUnits(limpio, decimales);
  } catch {
    return null;
  }
}

/**
 * Cuánto se puede mandar como mucho, dejando el gas si hace falta.
 *
 * @param saldo El de la moneda que se manda. En MON es el mismo `saldoMon`.
 */
export function maximo(moneda: Moneda, saldoMon: bigint, saldo: bigint, cadena: number = CADENA_MONAD): bigint {
  // `saldoMon` es el de la nativa de la cadena: MON en Monad, ETH en Base.
  if (monedaEnvio(moneda, cadena).token !== null) return saldo;
  const reserva = reservaDeGas(cadena);
  return saldoMon > reserva ? saldoMon - reserva : 0n;
}

/* ── revisar antes de firmar ─────────────────────────────────────────────── */

export interface Envio {
  moneda: Moneda;
  /** Tal cual está escrito en la casilla. */
  importe: string;
  destino: string;
  /** La wallet que manda. */
  mio: string;
  /**
   * El de la nativa de la cadena (MON en Monad, ETH en Base), que paga el gas
   * se mande lo que se mande. Se llama así por lo de antes de Base.
   */
  saldoMon: bigint;
  /** El saldo de la moneda que se manda. En la nativa es el mismo `saldoMon`. */
  saldo: bigint;
  /** La cadena por la que sale. Sin ella, Monad. */
  cadena?: number;
}

/**
 * Qué es lo que impide firmar, o lo que conviene saber.
 *
 * Claves y no frases: esta función decide si un envío se puede firmar, y esa
 * decisión es la misma en los cuatro idiomas. Con la frase dentro, el test
 * comprobaba la redacción en vez de la regla. La pantalla las escribe.
 */
export type Pega =
  | 'sin-destino'
  | 'destino-malo'
  | 'destino-contrato'
  | 'destino-soy-yo'
  | 'sin-cantidad'
  | 'cantidad-mala'
  | 'cantidad-cero'
  | 'no-hay-tanto'
  | 'deja-gas'
  | 'sin-mon-para-gas';

export type AvisoEnvio = 'poco-mon';

export interface Revision {
  /** Si se puede firmar. */
  ok: boolean;
  /** La cantidad ya en unidades mínimas; 0n si no se entiende. */
  wei: bigint;
  /** Lo que lo impide. `null` si no hay nada. */
  pega: Pega | null;
  /** Lo que conviene saber pero no lo impide. */
  aviso: AvisoEnvio | null;
}

/**
 * Todo lo que puede salir mal, en el orden en que le importa a quien manda.
 *
 * Primero el destino: equivocarse ahí es lo único irreversible de esta
 * pantalla. Después la cantidad. Y al final el gas, que es el fallo que más
 * desconcierta —tener 1.000 $PANAL y que no salgan porque faltan dos céntimos
 * de MON— y por eso se dice con todas las letras en vez de dejar que reviente
 * el nodo.
 */
export function revisar(e: Envio): Revision {
  const cadena = e.cadena ?? CADENA_MONAD;
  const { decimales, token } = monedaEnvio(e.moneda, cadena);
  // Un símbolo que no es de esta cadena (ETH en Monad) no se manda: sería otra moneda.
  if (!monedasEnvioEn(cadena).some((m) => m.simbolo === e.moneda)) {
    return { ok: false, wei: 0n, pega: 'cantidad-mala', aviso: null };
  }
  const esNativa = token === null;
  const wei = aWei(e.importe, decimales) ?? 0n;
  const saldo = esNativa ? e.saldoMon : e.saldo;
  const no = (pega: Pega): Revision => ({ ok: false, wei, pega, aviso: null });

  const destino = e.destino.trim();
  if (!destino) return no('sin-destino');
  if (!leerDireccion(destino)) return no('destino-malo');
  if (esContratoConocido(destino)) return no('destino-contrato');
  if (destino.toLowerCase() === e.mio.trim().toLowerCase()) return no('destino-soy-yo');

  if (!e.importe.trim()) return no('sin-cantidad');
  if (aWei(e.importe, decimales) === null) return no('cantidad-mala');
  if (wei === 0n) return no('cantidad-cero');
  if (wei > saldo) return no('no-hay-tanto');

  // El gas se paga en la nativa siempre (MON o ETH), se mande lo que se mande.
  if (esNativa && wei > maximo(e.moneda, e.saldoMon, e.saldoMon, cadena)) return no('deja-gas');
  if (!esNativa && e.saldoMon === 0n) return no('sin-mon-para-gas');

  const aviso: AvisoEnvio | null = !esNativa && e.saldoMon < reservaDeGas(cadena) ? 'poco-mon' : null;

  return { ok: true, wei, pega: null, aviso };
}
