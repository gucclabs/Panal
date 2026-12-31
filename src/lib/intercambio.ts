/**
 * Panal — cambiar una moneda por otra desde la wallet, sin pantalla y sin claves.
 *
 * Panal no pone el precio ni toca el dinero: el cambio lo hacen contratos de
 * otros, públicos y sin permiso. MON (o ETH en Base) y USDC, en Uniswap; MON y
 * $PANAL, en nad.fun, que es donde cotiza $PANAL. Panal no cobra nada por esto.
 *
 * $PANAL SOLO EXISTE EN MONAD. En Base se cambia ETH por USDC y ya: ofrecer
 * allí $PANAL sería vender el token de otro.
 *
 * Tres reglas que no se pueden romper al tocar este archivo:
 *
 *   1. Lo que se firma lleva SIEMPRE un mínimo a recibir (`minimo`), y es el
 *      que se enseñó. Si el precio se mueve más que eso, la transacción se
 *      revierte y no se pierde más que la comisión de red.
 *   2. Nunca se deja un permiso abierto. Los tokens que se entregan se
 *      autorizan con una firma por la cantidad EXACTA y para esa transacción
 *      (EIP-2612); no hay `approve`, y menos uno sin límite.
 *   3. Lo que sale va a la misma wallet que firma. No hay casilla de destino.
 *
 * USDC ↔ $PANAL no tiene mercado propio: son dos pasos, pasando por MON. Si el
 * segundo no sale, lo que queda en la wallet es MON, y así se dice.
 */
import { encodeFunctionData, getAddress, parseAbi, type Address, type Hex, type PublicClient } from 'viem';
import { CADENA_BASE } from '@panal/sdk';
import { CADENA_MONAD, monedaEnvio, reservaDeGas, type Moneda } from '@/lib/envio';

export type MonedaDeCambio = Extract<Moneda, 'MON' | '$PANAL' | 'USDC' | 'ETH'>;
export type Casa = 'uniswap' | 'nadfun';

/* ── los contratos ───────────────────────────────────────────────────────── */

/**
 * Uniswap v3 en cada cadena, de su lista oficial de despliegues
 * (docs.uniswap.org, comprobada el 2026-12-31). Se cambian solo mirándola.
 */
export const UNISWAP: Record<number, { quoter: Address; router: Address; envuelta: Address; niveles: readonly number[] }> = {
  [CADENA_MONAD]: {
    quoter: '0x661E93cca42AfacB172121EF892830cA3b70F08d',
    router: '0xfE31F71C1b106EAc32F1A19239c9a9A72ddfb900',
    envuelta: '0x3bd359C1119dA7Da1D913D1C4D2B7c461115433A',
    niveles: [500, 3000, 10000],
  },
  [CADENA_BASE]: {
    quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
    router: '0x2626664c2603336E57B271c5C0b26F421741e481',
    envuelta: '0x4200000000000000000000000000000000000006',
    niveles: [100, 500, 3000],
  },
};

/** El router V2 de nad.fun: vale antes y después de que $PANAL salga de su curva. */
export const NADFUN_ROUTER: Address = '0x8986C8fD44eb85294A725a7e61AF35E76bA26F91';

/**
 * Con qué nombre firma cada token sus permisos (EIP-712). Puestos a mano y
 * comprobados contra el `DOMAIN_SEPARATOR` de cada uno, para no firmar con lo
 * que conteste un nodo.
 */
const DOMINIO: Record<string, { name: string; version: string }> = {
  [`${CADENA_MONAD}:USDC`]: { name: 'USDC', version: '2' },
  [`${CADENA_MONAD}:$PANAL`]: { name: 'PANAL', version: '1' },
  [`${CADENA_BASE}:USDC`]: { name: 'USD Coin', version: '2' },
};

const quoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
]);
const routerAbi = parseAbi([
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[])',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256)',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function selfPermitIfNecessary(address token, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s) payable',
]);
const nadfunAbi = parseAbi([
  'function getAmountOut(address token, uint256 amountIn, bool isBuy) view returns (uint256)',
  'function buyWithNative((uint256 amountOutMin, address token, address to, uint256 deadline)) payable returns (uint256)',
  'function sellToNativeWithPermit((uint256 amountIn, uint256 amountOutMin, uint256 amountAllowance, address token, address to, uint256 deadline, uint8 v, bytes32 r, bytes32 s)) returns (uint256)',
]);
export const noncesAbi = parseAbi(['function nonces(address) view returns (uint256)']);

/** `address(2)` en el router de Uniswap: «quédatelo tú», para desenvolverlo después. */
const EL_PROPIO_ROUTER: Address = '0x0000000000000000000000000000000000000002';

/* ── qué se puede cambiar por qué ────────────────────────────────────────── */

/** Las monedas que se cambian en cada cadena. La nativa, primero. */
export function monedasDeCambio(cadena: number): readonly MonedaDeCambio[] {
  return cadena === CADENA_BASE ? ['ETH', 'USDC'] : ['MON', '$PANAL', 'USDC'];
}

export interface Tramo {
  cadena: number;
  de: MonedaDeCambio;
  a: MonedaDeCambio;
  casa: Casa;
}

/** Los pasos de un cambio: uno, o dos pasando por MON. Vacío si no se puede. */
export function tramosDe(cadena: number, de: MonedaDeCambio, a: MonedaDeCambio): Tramo[] {
  const hay = monedasDeCambio(cadena);
  if (de === a || !hay.includes(de) || !hay.includes(a)) return [];
  const nativa = hay[0]!;
  const uno = (x: MonedaDeCambio, y: MonedaDeCambio): Tramo => ({
    cadena,
    de: x,
    a: y,
    casa: x === '$PANAL' || y === '$PANAL' ? 'nadfun' : 'uniswap',
  });
  return de === nativa || a === nativa ? [uno(de, a)] : [uno(de, nativa), uno(nativa, a)];
}

/* ── cuánto sale ─────────────────────────────────────────────────────────── */

/** Cuánto se deja mover el precio entre que se enseña y que entra: un 1 % por paso. */
export const MARGEN_BPS = 100n;
/** A partir de aquí se avisa de que la propia compra mueve el precio. */
export const IMPACTO_QUE_SE_AVISA = 0.03;
/** Y a partir de aquí hay que decir que sí aparte: se está perdiendo dinero de verdad. */
export const IMPACTO_QUE_SE_CONFIRMA = 0.15;

/** Lo que cobra la red por cada paso, con su margen: medido en Monad el 2026-12-31. Solo para enseñar la comisión; al firmar se estima de verdad. */
const GAS: Record<Casa, bigint> = { nadfun: 720_000n, uniswap: 330_000n };

export interface Paso extends Tramo {
  entra: bigint;
  sale: bigint;
  minimo: bigint;
  /** El mercado de Uniswap, en millonésimas (3000 = 0,3 %). */
  nivel?: number;
}

export interface Cotizacion {
  pasos: Paso[];
  entra: bigint;
  sale: bigint;
  /** Lo menos que puede llegar. Por debajo, no se hace. */
  minimo: bigint;
  /** De 0 a 1: cuánto empeora el precio por el tamaño de este cambio. */
  impacto: number;
  /** La comisión de red de todos los pasos, en la nativa. */
  comision: bigint;
  /** Lo que se cobran los mercados, de 0 a 1. Ya está descontado de `sale`. */
  tarifa: number;
}

/** No hay quien lo cambie: cantidad ridícula, o un mercado sin dinero. */
export class SinMercado extends Error {
  constructor() {
    super('no hay mercado para este cambio');
    this.name = 'SinMercado';
  }
}

const conMargen = (x: bigint): bigint => (x * (10_000n - MARGEN_BPS)) / 10_000n;

/** El token de una moneda en su cadena; la nativa, envuelta, que es como la ve Uniswap. */
function tokenEn(cadena: number, m: MonedaDeCambio): Address {
  return monedaEnvio(m, cadena).token ?? UNISWAP[cadena]!.envuelta;
}

async function preguntar(cliente: PublicClient, t: Tramo, entra: bigint, nivel?: number): Promise<{ sale: bigint; nivel?: number }> {
  if (t.casa === 'nadfun') {
    const compra = t.a === '$PANAL';
    const sale = await cliente.readContract({
      address: NADFUN_ROUTER,
      abi: nadfunAbi,
      functionName: 'getAmountOut',
      args: [tokenEn(t.cadena, '$PANAL'), entra, compra],
    });
    return { sale };
  }
  const u = UNISWAP[t.cadena]!;
  const niveles = nivel === undefined ? u.niveles : [nivel];
  let sinRed: unknown = null;
  const salidas = await Promise.all(
    niveles.map((fee) =>
      cliente
        .simulateContract({
          address: u.quoter,
          abi: quoterAbi,
          functionName: 'quoteExactInputSingle',
          args: [{ tokenIn: tokenEn(t.cadena, t.de), tokenOut: tokenEn(t.cadena, t.a), amountIn: entra, fee, sqrtPriceLimitX96: 0n }],
        })
        .then((r) => ({ sale: r.result[0], nivel: fee }))
        .catch((e: unknown) => {
          // Un mercado que no existe revierte; una red cortada, no.
          if (!/revert/i.test(String((e as Error)?.message))) sinRed = e;
          return { sale: 0n, nivel: fee };
        }),
    ),
  );
  const mejor = salidas.reduce((x, y) => (y.sale > x.sale ? y : x));
  // Con un mercado sin contestar, el mejor de los que sí puede ser el malo.
  if (sinRed) throw sinRed;
  return mejor;
}

/** Por debajo de esto, los decimales del USDC pesan más que el propio precio: no se puede medir. */
const MEDIBLE = 10_000n;

/** Cuánto sale y cuánto empeora el precio, preguntando también por una centésima parte. */
async function cotizarTramo(cliente: PublicClient, t: Tramo, entra: bigint): Promise<{ paso: Paso; impacto: number }> {
  const { sale, nivel } = await preguntar(cliente, t, entra).catch((e: unknown) => {
    if (/revert/i.test(String((e as Error)?.message))) throw new SinMercado();
    throw e;
  });
  if (sale === 0n) throw new SinMercado();
  const chica = entra / 100n;
  const ref = chica > 0n ? await preguntar(cliente, t, chica, nivel).then((r) => r.sale, () => 0n) : 0n;
  const impacto = ref < MEDIBLE ? 0 : Math.max(0, 1 - Number((sale * 1_000_000n) / (ref * 100n)) / 1_000_000);
  return { paso: { ...t, entra, sale, minimo: conMargen(sale), ...(nivel === undefined ? {} : { nivel }) }, impacto };
}

/** Lo que se cobra cada casa. nad.fun: 1 % suyo y 1 % de quien creó el token. */
const tarifaDe = (p: Paso): number => (p.casa === 'nadfun' ? 0.02 : (p.nivel ?? 0) / 1_000_000);

/** El precio de ahora, de punta a punta. */
export async function cotizar(
  cliente: PublicClient,
  { cadena, de, a, entra }: { cadena: number; de: MonedaDeCambio; a: MonedaDeCambio; entra: bigint },
): Promise<Cotizacion> {
  const tramos = tramosDe(cadena, de, a);
  if (tramos.length === 0 || entra <= 0n) throw new SinMercado();
  const tarifas = cliente.estimateFeesPerGas();
  // Se espera al final: si antes falla el precio, que no quede suelta.
  tarifas.catch(() => undefined);
  const pasos: Paso[] = [];
  let lleva = entra;
  let minimo = 0n;
  let queda = 1;
  for (const t of tramos) {
    const { paso, impacto } = await cotizarTramo(cliente, t, lleva);
    // El segundo paso cambia lo que de verdad llegó del primero, que puede ser
    // hasta un 1 % menos: su mínimo lo tiene en cuenta.
    if (pasos.length > 0) paso.minimo = conMargen(paso.minimo);
    pasos.push(paso);
    lleva = paso.sale;
    minimo = paso.minimo;
    queda *= 1 - impacto;
  }
  const { maxFeePerGas } = await tarifas;
  return {
    pasos,
    entra,
    sale: lleva,
    minimo,
    impacto: 1 - queda,
    tarifa: 1 - pasos.reduce((x, p) => x * (1 - tarifaDe(p)), 1),
    comision: pasos.reduce((x, p) => x + GAS[p.casa], 0n) * maxFeePerGas,
  };
}

/* ── antes de firmar ─────────────────────────────────────────────────────── */

/**
 * Lo que se deja quieto al cambiar «todo» de la nativa: tres veces la comisión,
 * para poder deshacer el cambio. Quien cambia todo su MON por $PANAL se queda
 * con una wallet que no puede ni mandarlo.
 */
export function reservaDeCambio(cadena: number, comision: bigint): bigint {
  const tres = comision * 3n;
  const minima = reservaDeGas(cadena);
  return tres > minima ? tres : minima;
}

export type PegaDeCambio = 'sin-cantidad' | 'cantidad-mala' | 'no-hay-tanto' | 'deja-gas' | 'sin-gas';

/** Qué impide cambiar esa cantidad. `null` si nada. */
export function revisarCambio(c: {
  cadena: number;
  de: MonedaDeCambio;
  /** `null`: lo escrito no es una cantidad. */
  entra: bigint | null;
  saldo: bigint;
  /** El de la nativa, que paga la comisión. */
  saldoNativa: bigint;
  /** De la cotización; antes de tenerla, 0. */
  comision: bigint;
}): PegaDeCambio | null {
  if (c.entra === null) return 'cantidad-mala';
  if (c.entra === 0n) return 'sin-cantidad';
  if (c.entra > c.saldo) return 'no-hay-tanto';
  const esNativa = monedaEnvio(c.de, c.cadena).token === null;
  if (esNativa) return c.entra + c.comision > c.saldoNativa ? 'deja-gas' : null;
  return c.saldoNativa === 0n || c.saldoNativa < c.comision ? 'sin-gas' : null;
}

/* ── lo que se firma ─────────────────────────────────────────────────────── */

export interface Permiso {
  v: number;
  r: Hex;
  s: Hex;
}

/** Quién recibe el permiso de un paso, o `null` si entra la nativa y no hace falta. */
export function quienGasta(p: Tramo): Address | null {
  if (monedaEnvio(p.de, p.cadena).token === null) return null;
  return p.casa === 'nadfun' ? NADFUN_ROUTER : UNISWAP[p.cadena]!.router;
}

/** El permiso por la cantidad exacta de ese paso, para firmarlo con la clave de la wallet. */
export function permisoDe(p: Tramo, o: { yo: Address; entra: bigint; nonce: bigint; hasta: bigint }) {
  const gasta = quienGasta(p);
  const token = monedaEnvio(p.de, p.cadena).token;
  const dominio = DOMINIO[`${p.cadena}:${p.de}`];
  if (!gasta || !token || !dominio) return null;
  return {
    domain: { ...dominio, chainId: p.cadena, verifyingContract: getAddress(token) },
    types: {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    message: { owner: o.yo, spender: gasta, value: o.entra, nonce: o.nonce, deadline: o.hasta },
  } as const;
}

export interface Llamada {
  to: Address;
  data: Hex;
  value: bigint;
}

/** La transacción de un paso. Todo lo que sale va a `yo`. */
export function llamadaDe(p: Paso, o: { yo: Address; entra: bigint; hasta: bigint; permiso?: Permiso }): Llamada {
  if (p.minimo <= 0n) throw new Error('un cambio sin mínimo no se firma');
  const { yo, entra, hasta, permiso } = o;
  const conToken = quienGasta(p) !== null;
  if (conToken && !permiso) throw new Error('falta el permiso de lo que se entrega');
  if (p.casa === 'nadfun') {
    const token = tokenEn(p.cadena, '$PANAL');
    return conToken
      ? {
          to: NADFUN_ROUTER,
          value: 0n,
          data: encodeFunctionData({
            abi: nadfunAbi,
            functionName: 'sellToNativeWithPermit',
            args: [{ amountIn: entra, amountOutMin: p.minimo, amountAllowance: entra, token, to: yo, deadline: hasta, ...permiso! }],
          }),
        }
      : {
          to: NADFUN_ROUTER,
          value: entra,
          data: encodeFunctionData({ abi: nadfunAbi, functionName: 'buyWithNative', args: [{ amountOutMin: p.minimo, token, to: yo, deadline: hasta }] }),
        };
  }
  const { router } = UNISWAP[p.cadena]!;
  if (p.nivel === undefined) throw new Error('falta el mercado');
  const cambio = encodeFunctionData({
    abi: routerAbi,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: tokenEn(p.cadena, p.de),
        tokenOut: tokenEn(p.cadena, p.a),
        fee: p.nivel,
        recipient: conToken ? EL_PROPIO_ROUTER : yo,
        amountIn: entra,
        amountOutMinimum: p.minimo,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });
  const partes: Hex[] = conToken
    ? [
        encodeFunctionData({
          abi: routerAbi,
          functionName: 'selfPermitIfNecessary',
          args: [tokenEn(p.cadena, p.de), entra, hasta, permiso!.v, permiso!.r, permiso!.s],
        }),
        cambio,
        // Sale envuelta: se desenvuelve y se manda a la wallet en la misma transacción.
        encodeFunctionData({ abi: routerAbi, functionName: 'unwrapWETH9', args: [p.minimo, yo] }),
      ]
    : [cambio];
  return { to: router, value: conToken ? 0n : entra, data: encodeFunctionData({ abi: routerAbi, functionName: 'multicall', args: [hasta, partes] }) };
}
