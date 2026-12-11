/**
 * Los tratos en Base, de punta a punta y atacados, con dinero de mentira en
 * una copia de Base mainnet (el escrow, el registro y los topes desplegados de
 * verdad) y el buzón de producción tal cual se arranca en el servidor.
 *
 *   npx tsx scripts/tratos-base-fork.ts
 *
 * NECESITA ANVIL (Foundry), y por eso no va en la CI. Arranca aquí dos anvil
 * (copias de Monad y de Base) y el buzón (`bot/src/index.ts` con
 * BOT_MODE=buzon y BASE_RPC_URL a la copia de Base), y los para al acabar.
 *
 *   Ana  — paga, en la web.
 *   Beto — cobra.
 *   Iris — una intrusa.
 *
 * El circuito: trato en USDC de Base → aceptado → Beto se da de alta EN BASE →
 * Ana paga en Base → el buzón lo da por pagado leyendo Base → Beto acepta y
 * entrega, Ana aprueba y Beto retira, todo en Base. Lo mismo en ETH. Y lo que
 * no debe pasar: pasar de los topes, apuntar a un trato de Base un encargo de
 * Monad (o al revés), uno de otro trato o uno que paga otra persona.
 *
 * Las cuentas son nuevas en cada pasada y solo tienen dinero en las copias.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  erc20Abi,
  http,
  keccak256,
  parseEther,
  toBytes,
  toHex,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  BASE_MAINNET,
  esDeBase,
  idEnLaCadena,
  nuevaClaveDeTrato,
  nuevoIdDeTrato,
  ofertaVigente,
  panalEscrowV2_5Abi,
  type TerminosDeTrato,
} from '@panal/sdk';
import { BUZON_BASE, urlDeBuzon } from '../src/lib/botEndpoint';
import { NATIVE_CURRENCY, activeChain, baseMainnet } from '../src/contracts/config';
import { publicarMiClave } from '../src/lib/cifrado';
import { aceptarTrato, apuntarEncargo, contraofertar, crearTrato, destinoDeTrato, leerTrato } from '../src/lib/tratos';
import { FueraDeLosTopes, comprobarPagoDeTrato, comprobarTopes, pagarTrato } from '../src/lib/pagarTrato';
import { buzonParaConversar, fichaParaCobrar, puedeCobrar, registrarParaCobrar } from '../src/lib/registrarParaCobrar';
import { llamadaDeEscrow, llamadaDeRetirar } from '../src/lib/escrow';
import { leerMisTareasDeBase } from '../src/lib/tareasDeBase';

/* ── anvil y el buzón ─────────────────────────────────────────────────── */
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
const [PUERTO_MONAD, PUERTO_BASE, PUERTO_BUZON] = [await puertoLibre(), await puertoLibre(), await puertoLibre()];
console.log(`puertos: monad ${PUERTO_MONAD} · base ${PUERTO_BASE} · buzón ${PUERTO_BUZON}`);
const MONAD = `http://127.0.0.1:${PUERTO_MONAD}`;
const BASE = `http://127.0.0.1:${PUERTO_BASE}`;
const BUZON = `http://127.0.0.1:${PUERTO_BUZON}/buzon`;
const carpeta = mkdtempSync(join(tmpdir(), 'panal-tratos-base-fork-'));
const anvilMonad = spawn('anvil', ['--fork-url', 'https://rpc.monad.xyz', '--port', String(PUERTO_MONAD), '--silent'], { stdio: 'ignore' });
const anvilBase = spawn('anvil', ['--fork-url', 'https://mainnet.base.org', '--port', String(PUERTO_BASE), '--silent'], { stdio: 'ignore' });
const buzon = spawn(join(RAIZ, 'node_modules/.bin/tsx'), [join(RAIZ, 'bot/src/index.ts')], {
  cwd: carpeta,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    BOT_MODE: 'buzon',
    RPC_URL: MONAD,
    BASE_RPC_URL: BASE,
    HOST: '127.0.0.1',
    BUZON_HTTP_PORT: String(PUERTO_BUZON),
    BUZON_DIR: join(carpeta, 'buzon'),
    BOT_HTTP_PORT: '0',
    INDEX_HTTP_PORT: '0',
  },
  stdio: ['ignore', 'ignore', 'pipe'],
});
const registroDelBuzon: string[] = [];
buzon.stderr!.on('data', (d: Buffer) => registroDelBuzon.push(d.toString()));
const parar = () => {
  buzon.kill();
  anvilMonad.kill();
  anvilBase.kill();
};
process.on('exit', parar);
const rpcA = async (url: string, method: string, params: unknown[]) =>
  (await (await fetchDeVerdad(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as {
    result?: unknown;
    error?: unknown;
  };
const fetchDeVerdad = globalThis.fetch;
const esperar = async (nombre: string, listo: () => Promise<boolean>) => {
  for (let i = 0; i < 240; i++) {
    if (await listo().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  parar();
  console.error(registroDelBuzon.join(''));
  throw new Error(`${nombre} no arranca`);
};
await esperar('anvil de Monad', async () => (await rpcA(MONAD, 'eth_chainId', [])).result === '0x8f');
await esperar('anvil de Base', async () => (await rpcA(BASE, 'eth_chainId', [])).result === '0x2105');
await esperar('el buzón', async () => (await fetchDeVerdad(`${BUZON}/health`)).ok);

/* ── el entorno: localStorage, el buzón local y las dos copias ────────── */
const almacen = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, String(v)),
  removeItem: (k: string) => void almacen.delete(k),
  clear: () => almacen.clear(),
};
const fuera: string[] = [];
const red = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
let siguienteIp = 1;
let ip = '';
const ipNueva = () => void (ip = `${red}.${siguienteIp++}`);
ipNueva();
const aBuzonLocal = (u: string) => (u.startsWith(BUZON_BASE) ? BUZON + u.slice(BUZON_BASE.length) : u);
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
  if (u.startsWith(BUZON_BASE) || u.startsWith(BUZON)) {
    const headers = new Headers(init?.headers);
    headers.set('x-forwarded-for', ip);
    return fetchDeVerdad(aBuzonLocal(u), { ...init, headers });
  }
  if (u.startsWith('https://rpc.monad.xyz') || u.startsWith(MONAD)) return fetchDeVerdad(MONAD, init);
  if (u.startsWith('https://mainnet.base.org') || u.startsWith(BASE)) return fetchDeVerdad(BASE, init);
  fuera.push(u);
  return Promise.reject(new Error(`sin red en la prueba: ${u}`));
}) as typeof fetch;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const lanza = async (f: () => Promise<unknown>): Promise<string | null> => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message || e.constructor.name : String(e);
  }
};

const ESCROW = BASE_MAINNET.escrow as Address;
const USDC = BASE_MAINNET.usdc as Address;
const leerBase = createPublicClient({ chain: baseMainnet, transport: http(BASE) });

type Cuenta = ReturnType<typeof privateKeyToAccount>;
const firmarCon = (c: Cuenta) => (m: string) => c.signMessage({ message: m });
/** Escribe en la cadena que diga la llamada, como la wallet después de `ensureChain`. */
const escribirCon = (c: Cuenta) => {
  const enBase = createWalletClient({ account: c, chain: baseMainnet, transport: http(BASE) });
  const enMonad = createWalletClient({ account: c, chain: activeChain, transport: http(MONAD) });
  return (ll: { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint; chainId?: number }) =>
    (ll.chainId === 8453 ? enBase : enMonad).writeContract({
      address: ll.address,
      abi: ll.abi as never,
      functionName: ll.functionName as never,
      args: ll.args as never,
      value: ll.value,
    } as never) as Promise<Hex>;
};
const okEnBase = async (h: Hex) => (await leerBase.waitForTransactionReceipt({ hash: h })).status === 'success';
const usdcDe = (a: Address) => leerBase.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [a] });
const pendiente = (moneda: Address, a: Address) =>
  leerBase.readContract({ address: ESCROW, abi: panalEscrowV2_5Abi, functionName: 'pendingWithdrawals', args: [moneda, a] }) as Promise<bigint>;

/** USDC de mentira en la copia: el saldo de FiatToken está en el slot 9 (con el bit alto de la lista negra a 0). */
async function darUsdc(a: Address, importe: bigint): Promise<void> {
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
  await rpcA(BASE, 'anvil_setStorageAt', [USDC, slot, toHex(importe, { size: 32 })]);
}

const ana = privateKeyToAccount(generatePrivateKey());
const beto = privateKeyToAccount(generatePrivateKey());
const iris = privateKeyToAccount(generatePrivateKey());
for (const c of [ana, beto, iris]) {
  await rpcA(BASE, 'anvil_setBalance', [c.address, toHex(parseEther('1'))]);
  await rpcA(MONAD, 'anvil_setBalance', [c.address, toHex(parseEther('20'))]);
}
await darUsdc(ana.address, 10_000_000_000n);
await darUsdc(iris.address, 100_000_000n);

/** Un trato entre Ana (paga) y Beto (cobra), aceptado por Ana. */
async function tratoAceptado(terminos: TerminosDeTrato, descripcion: string) {
  const id = nuevoIdDeTrato();
  const clave = nuevaClaveDeTrato();
  const contenido = { nombre: 'Ana', descripcion };
  ipNueva();
  await crearTrato({ id, clave, de: ana.address, rol: 'paga', terminos, contenido, firmar: firmarCon(ana), para: (await destinoDeTrato(beto.address))! });
  ipNueva();
  await contraofertar({ trato: (await leerTrato(id))!, clave, de: beto.address, rol: 'cobra', terminos, contenido: { ...contenido, nombre: 'Beto' }, firmar: firmarCon(beto) });
  ipNueva();
  const aceptado = await aceptarTrato((await leerTrato(id))!, clave, ana.address, firmarCon(ana));
  return { id, clave, aceptado, contenido: { ...contenido, nombre: 'Beto' } };
}
async function pagar(t: Awaited<ReturnType<typeof tratoAceptado>>) {
  ipNueva();
  const aPagar = (await leerTrato(t.id))!;
  return pagarTrato({
    id: t.id,
    trato: aPagar,
    clave: t.clave,
    oferta: ofertaVigente(aPagar)!,
    contenido: t.contenido,
    yo: ana.address,
    cobra: beto.address,
    escribir: escribirCon(ana),
    firmar: firmarCon(ana),
    alAvanzar: () => undefined,
  });
}

console.log(`Ana ${ana.address.slice(0, 8)}… (paga) · Beto ${beto.address.slice(0, 8)}… (cobra) · Iris ${iris.address.slice(0, 8)}…`);

try {
  /* ── 0. lo desplegado ───────────────────────────────────────────────── */
  console.log('\n── 0. El escrow de Base, con sus topes ──');
  const [maxPorEncargo, maxTotal] = (await leerBase.readContract({
    address: ESCROW,
    abi: [{ type: 'function', name: 'limits', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint128' }, { type: 'uint128' }] }] as const,
    functionName: 'limits',
    args: [USDC],
  })) as readonly [bigint, bigint];
  check('USDC: 2.000 por encargo y 10.000 en total', maxPorEncargo === 2_000_000_000n && maxTotal === 10_000_000_000n, `${maxPorEncargo} / ${maxTotal}`);
  check('Ana tiene USDC de mentira en la copia', (await usdcDe(ana.address)) === 10_000_000_000n);

  /* ── 1. un trato en USDC de Base, hasta el pago ─────────────────────── */
  console.log('\n── 1. Ana y Beto cierran un trato en USDC de Base ──');
  ipNueva();
  await publicarMiClave(beto.address, firmarCon(beto));
  ipNueva();
  await publicarMiClave(ana.address, firmarCon(ana));
  const T5: TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 3, cadena: 8453 };
  const t1 = await tratoAceptado(T5, 'Traduce mi menú al inglés.');
  check('el trato queda aceptado, con la cadena firmada', t1.aceptado.estado === 'aceptado' && t1.aceptado.v === 2, `${t1.aceptado.estado} v${t1.aceptado.v}`);
  check('sin pagar, no hay encargo que comprobar', (await comprobarPagoDeTrato(t1.aceptado)) === 'sin-acuerdo');

  ipNueva();
  await registrarParaCobrar({
    yo: beto.address,
    ficha: fichaParaCobrar(beto.address, 'Beto', 'Traducciones', ''),
    terminos: T5,
    yaRegistrada: false,
    escribir: escribirCon(beto),
    firmar: firmarCon(beto),
    alAvanzar: () => undefined,
  });
  check('Beto se da de alta para cobrar EN BASE', (await puedeCobrar(beto.address, 8453)).registrada);
  check('  y no en Monad: el alta es de la cadena del trato', !(await puedeCobrar(beto.address, activeChain.id)).registrada);

  const antes = await usdcDe(ana.address);
  const pago = await pagar(t1);
  const taskId = pago.taskId;
  const pagado = (await leerTrato(t1.id))!;
  check(`Ana paga en Base (encargo ${taskId}, número de Base)`, esDeBase(taskId) && pagado.estado === 'pagado' && pago.enviado && pago.apuntado, `${pagado.estado} ${String(taskId)}`);
  check('  el buzón lo dio por pagado leyendo Base', pagado.tarea?.taskId === taskId.toString(), JSON.stringify(pagado.tarea));
  check('  y el pago cuadra con la cadena del trato', (await comprobarPagoDeTrato(pagado)) === null);
  check('  salieron 5 USDC de Ana', antes - (await usdcDe(ana.address)) === 5_000_000n);
  const enLaCadena = (await leerBase.readContract({ address: ESCROW, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [idEnLaCadena(taskId)] })) as unknown as {
    client: Address;
    worker: Address;
    amount: bigint;
    currency: Address;
  };
  check(
    '  el encargo en Base es de Ana a Beto, por 5 USDC',
    enLaCadena.client === ana.address && enLaCadena.worker === beto.address && enLaCadena.amount === 5_000_000n && enLaCadena.currency.toLowerCase() === USDC.toLowerCase(),
  );

  console.log('\n── 2. Los paneles lo encuentran ──');
  const deAna = await leerMisTareasDeBase(ana.address);
  const deBeto = await leerMisTareasDeBase(beto.address);
  check('en el panel de Ana (paga)', deAna.some((t) => t.id === taskId && t.client === ana.address));
  check('en el de Beto (cobra)', deBeto.some((t) => t.id === taskId && t.worker === beto.address));
  check('en el de Iris, nada', (await leerMisTareasDeBase(iris.address)).length === 0);
  check('la conversación, en el buzón de Beto', (await buzonParaConversar(beto.address, 8453)) === urlDeBuzon(beto.address));

  /* ── 3. aceptar, entregar, aprobar y retirar, en Base ───────────────── */
  console.log('\n── 3. El encargo, de principio a fin en Base ──');
  const aceptar = llamadaDeEscrow(taskId, { tipo: 'aceptar' });
  check('las llamadas van al escrow de Base, en Base', aceptar.address === ESCROW && aceptar.chainId === 8453, `${aceptar.address} ${aceptar.chainId}`);
  check('Beto acepta', await okEnBase(await escribirCon(beto)(aceptar as never)));
  const resultHash = keccak256(toBytes('la entrega de Beto'));
  check('Beto entrega', await okEnBase(await escribirCon(beto)(llamadaDeEscrow(taskId, { tipo: 'entregar', resultHash }) as never)));
  check('Ana aprueba', await okEnBase(await escribirCon(ana)(llamadaDeEscrow(taskId, { tipo: 'aprobar', nota: 5 }) as never)));
  const debe = await pendiente(USDC, beto.address);
  check('a Beto le toca lo acordado menos la comisión', debe > 4_800_000n && debe < 5_000_000n, String(debe));
  const retirar = llamadaDeRetirar('v2_5', USDC, 8453);
  check('retirar va al escrow de Base, en Base', retirar.address === ESCROW && retirar.chainId === 8453);
  const antesBeto = await usdcDe(beto.address);
  check('Beto retira', await okEnBase(await escribirCon(beto)(retirar as never)));
  check('  y le llega a su dirección, en Base', (await usdcDe(beto.address)) - antesBeto === debe && (await pendiente(USDC, beto.address)) === 0n);

  /* ── 4. en ETH ──────────────────────────────────────────────────────── */
  console.log('\n── 4. Un trato en ETH de Base ──');
  const TE: TerminosDeTrato = { precio: '0.001', moneda: 'ETH', plazoDias: 3, cadena: 8453 };
  const t2 = await tratoAceptado(TE, 'Revisa mi contrato.');
  const pagoEth = await pagar(t2);
  const tareaEth = (await leerBase.readContract({ address: ESCROW, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [idEnLaCadena(pagoEth.taskId)] })) as unknown as {
    amount: bigint;
    currency: Address;
  };
  check('pagado en ETH: el encargo es en la nativa de Base', tareaEth.currency === NATIVE_CURRENCY && tareaEth.amount === parseEther('0.001'));
  check('  y el trato, pagado y cuadrado', (await leerTrato(t2.id))!.estado === 'pagado' && (await comprobarPagoDeTrato((await leerTrato(t2.id))!)) === null);

  /* ── 5. los topes ───────────────────────────────────────────────────── */
  console.log('\n── 5. Los topes del escrow, antes de firmar ──');
  const fuera1 = await comprobarTopes(8453, USDC, 2_500_000_000n, 'USDC');
  check('2.500 USDC: pasa del tope por encargo', fuera1 instanceof FueraDeLosTopes && fuera1.tope === 'encargo' && fuera1.cabe === 2_000_000_000n);
  check('1.000 USDC: cabe', (await comprobarTopes(8453, USDC, 1_000_000_000n, 'USDC')) === null);
  check('en Monad no hay topes que mirar', (await comprobarTopes(activeChain.id, USDC, 2_500_000_000n, 'USDC')) === null);
  const t3 = await tratoAceptado({ precio: '2500', moneda: 'USDC', plazoDias: 3, cadena: 8453 }, 'Un encargo grande.');
  const nonce = await leerBase.getTransactionCount({ address: ana.address });
  const porEncima = await lanza(() => pagar(t3));
  check('pagar un trato por encima del tope se para antes de firmar', porEncima !== null && (await leerBase.getTransactionCount({ address: ana.address })) === nonce, String(porEncima));

  /* ── 6. lo que no debe colar ────────────────────────────────────────── */
  console.log('\n── 6. Encargos que no son el del trato ──');
  const t4 = await tratoAceptado({ precio: '5', moneda: 'USDC', plazoDias: 3, cadena: 8453 }, 'Otro trato en Base.');
  ipNueva();
  check('a un trato de Base, un encargo de Monad: no', (await lanza(() => apuntarEncargo(t4.id, 1_000_000_001n))) !== null);
  ipNueva();
  check('ni el encargo (de Base) de otro trato, creado antes de aceptarlo', (await lanza(() => apuntarEncargo(t4.id, taskId))) !== null);

  // Iris paga a Beto lo mismo, en Base, y lo apunta al trato de Ana.
  const deIris = escribirCon(iris);
  await okEnBase(await deIris({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [ESCROW, 5_000_000n], chainId: 8453 }));
  const cuenta = (await leerBase.readContract({ address: ESCROW, abi: panalEscrowV2_5Abi, functionName: 'getTaskCount' })) as bigint;
  await okEnBase(
    await deIris({
      address: ESCROW,
      abi: panalEscrowV2_5Abi,
      functionName: 'createTask',
      args: [
        {
          worker: beto.address,
          taskHash: keccak256(toBytes('colado')),
          deadline: BigInt(Math.floor(Date.now() / 1000) + 3 * 86_400),
          acceptWindow: 86_400n,
          reviewWindow: 259_200n,
          currency: USDC,
          amount: 5_000_000n,
        },
      ],
      chainId: 8453,
    }),
  );
  ipNueva();
  check('ni uno que paga otra persona (Iris) a Beto, por lo mismo', (await lanza(() => apuntarEncargo(t4.id, 2_000_000_000n + cuenta))) !== null);
  check('  y el trato sigue sin pagar', (await leerTrato(t4.id))!.estado === 'aceptado');

  const t5 = await tratoAceptado({ precio: '0.5', moneda: 'MON', plazoDias: 3, cadena: activeChain.id }, 'Un trato de Monad.');
  ipNueva();
  check('a un trato de Monad, un encargo de Base: no', (await lanza(() => apuntarEncargo(t5.id, pagoEth.taskId))) !== null);

  check('nada salió a la red de verdad', fuera.length === 0, fuera.join(', '));
} catch (e) {
  fallos++;
  console.error('❌ la prueba se rompió:', e);
  console.error(registroDelBuzon.join('').slice(-3000));
}

parar();
console.log(fallos ? `\n${fallos} fallo(s).\n` : '\n✅ Los tratos se pagan, se cumplen y se cobran en Base, y nada se cuela\n');
process.exit(fallos ? 1 : 0);
