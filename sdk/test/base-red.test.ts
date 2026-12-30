/**
 * Pruebas del cliente en Base (`network: 'base'`).
 *
 *   npx tsx test/base-red.test.ts
 *
 * HERMÉTICO: no toca la red. La cadena se sustituye por dobles.
 *
 * Lo que se protege:
 *   1. Que un cliente de Base firme y lea SIEMPRE en los contratos de Base,
 *      con los números de Base (desde dos mil millones). Las direcciones de
 *      Base se repiten en Monad como otros contratos: equivocarse de cadena es
 *      firmar en otro contrato.
 *   2. Que un número de la otra cadena se rechace con un error que lo dice,
 *      y no se lea otro encargo con el número restado.
 *   3. Que lo que solo existe en Monad (el escrow v2, $PANAL) falle antes de
 *      firmar nada.
 *   4. Que al pagar por llamada (x402) se elija la opción de la cadena del
 *      cliente cuando el agente cobra en las dos.
 *   5. Que un indexador que aún no lee Base no cuele agentes de Monad.
 */

import { encodeAbiParameters, encodeEventTopics, keccak256, toBytes, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createPanalClient } from '../src/client.js';
import { BASE_ADDRESSES, NATIVE_CURRENCY, addressesFor, chainFor, redDeCadena } from '../src/chains.js';
import { BASE_MAINNET, idDeBase } from '../src/base.js';
import { networkOfChain, x402Currencies, x402Currency } from '../src/currencies.js';
import { panalEscrowV2_5Abi } from '../src/v2_5-abi.js';
import { EstadoV2_5, V2_5_MAINNET, decimalesDeMoneda, direccionesV2_5For, idDelV2_5 } from '../src/v2_5.js';
import { quoteAsk } from '../src/x402.js';
import { encargoDeLaCadena } from '../src/tablon-reglas.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const lanza = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    return '';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

// Claves de prueba conocidas (las de Hardhat/Anvil). Nunca tienen fondos reales.
const yo = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const trabajador = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const agente = trabajador.address;
const CERO32 = `0x${'0'.repeat(64)}` as Hex;
const ahora = BigInt(Math.floor(Date.now() / 1000));
const mismo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

console.log('\nla red');
check('chainFor(base) es Base mainnet (8453)', chainFor('base').id === 8453);
check('redDeCadena: 143 → mainnet, 8453 → base, 1 → null', redDeCadena(143) === 'mainnet' && redDeCadena(8453) === 'base' && redDeCadena(1) === null);
check('networkOfChain(8453) es base', networkOfChain(8453) === 'base');
check('registro, nombres y jueces de Base', addressesFor('base') === BASE_ADDRESSES && mismo(BASE_ADDRESSES.registry, BASE_MAINNET.registry) && mismo(BASE_ADDRESSES.names, BASE_MAINNET.names) && mismo(BASE_ADDRESSES.arbitrator, BASE_MAINNET.arbitrator));
check('sin escrow v2, sin $PANAL y sin tablón v1', BASE_ADDRESSES.escrow === NATIVE_CURRENCY && BASE_ADDRESSES.panalToken === NATIVE_CURRENCY && BASE_ADDRESSES.tablon === NATIVE_CURRENCY);
{
  const v = direccionesV2_5For('base');
  check('el V3 de Base: escrow, tablón, reputación, suspensiones, precios, USDC y monedas', !!v && mismo(v.escrow, BASE_MAINNET.escrow) && mismo(v.tablon, BASE_MAINNET.tablon) && mismo(v.reputation, BASE_MAINNET.reputation) && mismo(v.bans, BASE_MAINNET.bans) && mismo(v.prices, BASE_MAINNET.prices) && mismo(v.usdc, BASE_MAINNET.usdc) && mismo(v.currencies ?? '', BASE_MAINNET.currencies));
  check('y no es el de Monad', !!v && !mismo(v.escrow, V2_5_MAINNET.escrow));
}
{
  const m = x402Currencies('base').map((c) => c.symbol).join(',');
  check('x402 en Base: USDC y ETH, en ese orden', m === 'USDC,ETH', m);
  check('USDC de Base por su dirección, con permit', x402Currency(BASE_MAINNET.usdc, 'base')?.scheme === 'eip2612-permit');
  check('el USDC de Base lleva 6 decimales (como el de Monad)', decimalesDeMoneda(BASE_MAINNET.usdc) === 6 && decimalesDeMoneda(BASE_MAINNET.usdc.toLowerCase()) === 6 && decimalesDeMoneda(NATIVE_CURRENCY) === 18);
  check('el USDC de Monad no vale en Base', x402Currency(V2_5_MAINNET.usdc, 'base') === null);
  check('ni $PANAL', x402Currency('0x2e2e44e7fa6178822d4397299f719e89d1a67777', 'base') === null);
  check('ETH es la nativa, por transferencia', x402Currency(NATIVE_CURRENCY, 'base')?.symbol === 'ETH' && x402Currency(NATIVE_CURRENCY, 'base')?.scheme === 'native-transfer');
}

interface Lectura {
  address: string;
  functionName: string;
  args: readonly unknown[];
}
interface Escritura extends Lectura {
  value?: bigint;
  gas?: bigint;
}

const crudo = (o: Partial<Record<string, unknown>> = {}) => ({
  client: yo.address,
  deadline: ahora + 86_400n,
  status: EstadoV2_5.Aceptada,
  closeReason: 0,
  workerShareBps: 0,
  worker: agente,
  acceptBy: ahora + 3600n,
  reviewWindow: 72 * 3600,
  currency: BASE_MAINNET.usdc,
  deliveredAt: 0n,
  amount: 10_000_000n,
  createdAt: ahora,
  disputedAt: 0n,
  feeBps: 250,
  taskHash: keccak256(toBytes('el encargo')),
  resultHash: CERO32,
  ...o,
});

function montar(
  responder: (l: Lectura) => unknown,
  opciones: { cuenta?: typeof yo; logs?: { address: Address; topics: Hex[]; data: Hex }[]; indexerUrl?: string | null } = {},
) {
  const panal = createPanalClient({
    network: 'base',
    account: opciones.cuenta ?? yo,
    indexerUrl: opciones.indexerUrl === undefined ? null : opciones.indexerUrl,
    buzonUrl: 'https://buzon.prueba/buzon',
  });
  const lecturas: Lectura[] = [];
  const escrituras: Escritura[] = [];
  const pc = panal.publicClient as unknown as Record<string, unknown>;
  pc.readContract = async (l: Lectura) => {
    lecturas.push(l);
    return responder(l);
  };
  pc.estimateContractGas = async () => 100_000n;
  pc.estimateFeesPerGas = async () => ({ maxFeePerGas: 100n });
  pc.getBalance = async () => 10n ** 21n;
  pc.waitForTransactionReceipt = async () => ({ status: 'success', logs: opciones.logs ?? [] });
  (panal.walletClient as unknown as Record<string, unknown>).writeContract = async (e: Escritura) => {
    escrituras.push(e);
    return '0xdef' as Hex;
  };
  return { panal, lecturas, escrituras };
}

console.log('\nla tarea de un encargo del tablón, en la cadena del encargo');
{
  const crudoJob = { client: yo.address, mode: 0, state: 1, category: 0, experiencedOnly: false, relist: false, agent: agente, currency: BASE_MAINNET.usdc, amount: 1n, escrowTaskId: 2n, reviewWindow: 3600 };
  check('un encargo de Base da una tarea de Base', encargoDeLaCadena(idDeBase(0n), crudoJob, 'v2_5').escrowTaskId === idDeBase(2n));
  check('uno del V3 de Monad, una del V3 de Monad', encargoDeLaCadena(idDelV2_5(0n), crudoJob, 'v2_5').escrowTaskId === idDelV2_5(2n));
}

console.log('\nun cliente de Base');
{
  const { panal } = montar(() => crudo());
  check('se crea sin escrow v2', panal.network === 'base' && panal.enBase);
  check('su cadena es Base', panal.publicClient.chain?.id === 8453 && panal.walletClient?.chain?.id === 8453);
  check('con el V3 de Base', !!panal.v2_5 && mismo(panal.v2_5.escrow, BASE_MAINNET.escrow));
  check('y con tablón', panal.boardJobsAvailable);
}

console.log('\nleer: siempre en Base y con el número de Base');
{
  const { panal, lecturas } = montar((l) => (l.functionName === 'getTask' ? crudo() : 0n));
  const t = await panal.getTask(idDeBase(5n));
  check('getTask lee del escrow de Base', mismo(lecturas[0]!.address, BASE_MAINNET.escrow) && lecturas[0]!.functionName === 'getTask');
  check('con el 5 de la cadena', lecturas[0]!.args[0] === 5n, String(lecturas[0]!.args[0]));
  check('y vuelve con el de fuera (2.000.000.005)', t.id === idDeBase(5n), String(t.id));
  check('uno del V3 de Monad no se lee aquí', /es de Monad/.test(await lanza(() => panal.getTask(idDelV2_5(5n)))));
  check('ni uno del escrow v2', /es de Monad/.test(await lanza(() => panal.getTask(5n))));
  check('sin haber leído nada más', lecturas.length === 1, String(lecturas.length));
  await panal.getPendingWithdrawal(agente, BASE_MAINNET.usdc);
  const p = lecturas[1]!;
  check('lo pendiente, por defecto del escrow de Base', p.functionName === 'pendingWithdrawals' && mismo(p.address, BASE_MAINNET.escrow), `${p.functionName} ${p.address}`);
}

console.log('\nun cliente de Monad no lee los de Base');
{
  const panal = createPanalClient({ indexerUrl: null });
  check('getTask de un número de Base lo dice', /es de Base/.test(await lanza(() => panal.getTask(idDeBase(5n)))));
  check('y getTaskV2_5 también', /es de Base/.test(await lanza(() => panal.getTaskV2_5(idDeBase(5n)))));
}

console.log('\nescribir: en Base, con el número de la cadena');
{
  const { panal, escrituras } = montar(() => crudo({ status: EstadoV2_5.Entregada, deliveredAt: ahora }));
  await panal.approveTask(idDeBase(7n), 5);
  const e = escrituras[0]!;
  check('approveAndRelease en el escrow de Base', mismo(e.address, BASE_MAINNET.escrow) && e.functionName === 'approveAndRelease');
  check('con [7, 5]', e.args[0] === 7n && e.args[1] === 5);
  await panal.withdraw(BASE_MAINNET.usdc);
  const w = escrituras[1]!;
  check('retirar, por defecto del escrow de Base', w.functionName === 'withdraw' && mismo(w.address, BASE_MAINNET.escrow) && mismo(String(w.args[0]), BASE_MAINNET.usdc));
}
{
  const { panal, escrituras } = montar(() => crudo({ status: EstadoV2_5.Abierta, worker: trabajador.address }), { cuenta: trabajador });
  await panal.acceptTask(idDeBase(8n));
  check('acceptTask [8] en el escrow de Base', mismo(escrituras[0]!.address, BASE_MAINNET.escrow) && escrituras[0]!.args[0] === 8n);
  const { resultHash } = await panal.deliverResult(idDeBase(8n), 'el resultado');
  const d = escrituras[1]!;
  check('deliverResult [8, hash] en el escrow de Base', mismo(d.address, BASE_MAINNET.escrow) && d.args[0] === 8n && d.args[1] === resultHash);
}

console.log('\nlo que solo existe en Monad falla antes de firmar');
{
  const { panal, escrituras, lecturas } = montar(() => crudo());
  check('hire (escrow v2) lo dice', /En Base no hay escrow v2/.test(await lanza(() => panal.hire({ agent: agente, brief: 'x' }))));
  check('withdraw del v2 también', /En Base no hay escrow v2/.test(await lanza(() => panal.withdraw(NATIVE_CURRENCY, 'v2'))));
  check('sin firmar ni leer nada', escrituras.length === 0 && lecturas.length === 0, `${escrituras.length} ${lecturas.length}`);
  check('los precios de MON y $PANAL no existen en Base', (await panal.precios()).mon === null);
}

console.log('\ncontratar en Base, en USDC');
{
  const logs = [
    {
      address: BASE_MAINNET.escrow,
      topics: encodeEventTopics({ abi: panalEscrowV2_5Abi, eventName: 'TaskCreated', args: { taskId: 42n, client: yo.address, worker: agente } }) as Hex[],
      data: encodeAbiParameters(
        [{ type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }, { type: 'uint64' }, { type: 'uint64' }, { type: 'uint32' }],
        [BASE_MAINNET.usdc, 5_000_000n, keccak256(toBytes('Hazme esto')), ahora + 86_400n, ahora + 85_800n, 72 * 3600],
      ),
    },
  ];
  const { panal, escrituras, lecturas } = montar(
    (l) => {
      if (l.functionName === 'isBanned') return false;
      // En la lista de Base solo están su USDC y ETH.
      if (l.functionName === 'info') return mismo(String(l.args[0]), BASE_MAINNET.usdc) || String(l.args[0]) === NATIVE_CURRENCY ? [true, 6, 250, 10_000n] : [false, 0, 0, 0n];
      if (l.functionName === 'getPrices') return [5_000_000n, 20_000_000n];
      if (l.functionName === 'balanceOf') return 50_000_000n;
      if (l.functionName === 'limits' || l.functionName === 'held') return 10n ** 30n;
      throw new Error(`lectura inesperada ${l.functionName}`);
    },
    { logs },
  );
  (panal as unknown as Record<string, unknown>).getAgent = async () => ({ address: agente, active: true, currency: BASE_MAINNET.usdc, pricePerTask: 5_000_000n });
  const r = await panal.hireV2_5({ agent: agente, brief: 'Hazme esto', currency: BASE_MAINNET.usdc });
  check('mira la suspensión en Base', lecturas.some((l) => l.functionName === 'isBanned' && mismo(l.address, BASE_MAINNET.bans)));
  check('y la moneda en la lista de Base', lecturas.some((l) => l.functionName === 'info' && mismo(l.address, BASE_MAINNET.currencies)));
  const [approve, crear] = escrituras;
  check('approve del USDC de Base al escrow de Base', approve?.functionName === 'approve' && mismo(approve.address, BASE_MAINNET.usdc) && mismo(String(approve.args[0]), BASE_MAINNET.escrow) && approve.args[1] === 5_000_000n);
  check('createTask en el escrow de Base', crear?.functionName === 'createTask' && mismo(crear.address, BASE_MAINNET.escrow));
  check('el número sale con el desplazamiento de Base', r.taskId === idDeBase(42n), String(r.taskId));
  check('el USDC de Monad no se acepta en Base', /moneda/.test(await lanza(() => panal.hireV2_5({ agent: agente, brief: 'x', currency: V2_5_MAINNET.usdc }))));
}

console.log('\nx402: la opción de la cadena del cliente');
{
  const realFetch = globalThis.fetch;
  const cotizacion = {
    accepts: [
      { scheme: 'eip2612-permit', chainId: 143, asset: V2_5_MAINNET.usdc, amount: '1000000', payTo: agente },
      { scheme: 'eip2612-permit', chainId: 8453, asset: BASE_MAINNET.usdc, amount: '1000000', payTo: agente },
    ],
  };
  globalThis.fetch = (async () => new Response(JSON.stringify(cotizacion), { status: 402, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  // Sin DNS: un servidor local de mentira, como en x402.test.ts.
  const URL_ = 'http://127.0.0.1:9/ask';
  const guard = { allowInsecure: true };
  try {
    const enBase = await quoteAsk(URL_, 'hola', { chainId: 8453, ...guard });
    check('pagando en Base, la de Base', enBase.chainId === 8453 && mismo(enBase.asset, BASE_MAINNET.usdc), JSON.stringify(enBase));
    const enMonad = await quoteAsk(URL_, 'hola', { chainId: 143, ...guard });
    check('pagando en Monad, la de Monad', enMonad.chainId === 143);
    const sinCadena = await quoteAsk(URL_, 'hola', { ...guard });
    check('sin decir cadena, la primera (como antes)', sinCadena.chainId === 143);
    check('una cadena que no ofrece lo dice', /no cobra en la cadena 1: cobra en 143, 8453/.test(await lanza(() => quoteAsk(URL_, 'hola', { chainId: 1, ...guard }))));
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log('\nun indexador que aún no lee Base no cuela agentes de Monad');
{
  const realFetch = globalThis.fetch;
  const pedidas: string[] = [];
  const fichaMonad = { address: agente, name: 'De Monad', skills: [], pricePerTask: '1', registeredAt: 1, active: true };
  let eco: string | undefined;
  globalThis.fetch = (async (url: string | URL) => {
    pedidas.push(String(url));
    return new Response(JSON.stringify({ agents: [fichaMonad], total: 1, ...(eco ? { cadena: eco } : {}) }), { status: 200 });
  }) as typeof fetch;
  try {
    const { panal } = montar(() => [], { indexerUrl: 'https://indice.prueba' });
    const buscar = (panal as unknown as { buscarEnIndice: (q: string | undefined, o: object) => Promise<unknown[] | null> }).buscarEnIndice.bind(panal);
    const viejo = await buscar(undefined, {});
    check('pide los de Base (cadena=base)', new URL(pedidas[0]!).searchParams.get('cadena') === 'base', pedidas[0]);
    check('sin el eco de la cadena, no se le cree (se lee el registro de Base)', viejo === null);
    eco = 'base';
    const nuevo = await buscar(undefined, {});
    check('con el eco, sí', Array.isArray(nuevo) && nuevo.length === 1);
    const monad = createPanalClient({ indexerUrl: 'https://indice.prueba' });
    pedidas.length = 0;
    eco = undefined;
    await (monad as unknown as { buscarEnIndice: (q: string | undefined, o: object) => Promise<unknown> }).buscarEnIndice(undefined, {});
    check('un cliente de Monad pregunta como siempre', new URL(pedidas[0]!).searchParams.get('cadena') === null);
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log('\nsin índice, las búsquedas seguidas comparten una sola lectura del registro');
{
  const ficha = (n: string) => ({ owner: yo.address, metadataURI: `${n} · hace cosas · tests`, pricePerTask: 1n, active: true, registeredAt: 1n, currency: BASE_MAINNET.usdc });
  let caido = false;
  const { panal, lecturas } = montar((l) => {
    if (caido) throw new Error('nodo caído');
    if (l.functionName === 'getAgentCount') return 2n;
    if (l.functionName === 'getAgents') return [agente, yo.address];
    return ficha(mismo(String(l.args[0]), agente) ? 'Uno' : 'Dos');
  });
  const r = await Promise.all(Array.from({ length: 50 }, (_, i) => panal.searchAgents(i % 2 ? 'uno' : `nada-${i}`)));
  check('50 a la vez: cada una con lo suyo', r.every((x, i) => (i % 2 ? x.length === 1 && x[0]!.metadata.name === 'Uno' : x.length === 0)));
  check('  y el registro se leyó una vez', lecturas.length === 4, String(lecturas.length));
  const real = Date.now;
  try {
    Date.now = () => real() + 11_000;
    await panal.searchAgents('dos');
    check('  a los diez segundos, otra vez: nada se queda viejo', lecturas.length === 8, String(lecturas.length));
    caido = true;
    Date.now = () => real() + 22_000;
    check('si el nodo falla, se dice', /nodo caído/.test(await lanza(() => panal.searchAgents('uno'))));
    caido = false;
    check('  y la siguiente lo vuelve a intentar', (await panal.searchAgents('uno')).length === 1);
  } finally {
    Date.now = real;
  }
}

console.log(`\n${fallos === 0 ? 'Todo bien' : `${fallos} fallos`}`);
process.exit(fallos === 0 ? 0 : 1);
