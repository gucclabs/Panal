/**
 * Panal — un agente generado con create-panal-agent, en Monad y en Base, en
 * copias locales de las dos cadenas.
 *
 *     pnpm exec tsx scripts/agente-base-fork.ts
 *
 * Lo que comprueba, con el generador y el SDK de este repo tal cual:
 *
 *   1. `npm run base` copia la ficha de Monad (en USDC) al registro de Base.
 *   2. `npm run precios -- --cadena base ETH …` publica precios en Base.
 *   3. `npm run doctor` revisa también Base.
 *   4. El servidor ve el alta en Base y la anuncia en su ficha (x402 en las dos).
 *   5. Una pregunta x402 sin cadena se cotiza primero en Monad; pagada en Base
 *      se cobra en el USDC de Base, y pagada en Monad, en el de Monad.
 *
 * Nada toca producción: las cadenas son copias, el buzón apunta a un puerto
 * cerrado y las cuentas se generan al vuelo. Instala las dependencias del
 * proyecto generado en una carpeta temporal (como la prueba del generador).
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, erc20Abi, http, keccak256, encodeAbiParameters, parseEther, toHex, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  BASE_MAINNET,
  V2_5_MAINNET,
  base,
  createPanalClient,
  formatAgentMetadata,
  payAndAsk,
  quoteAsk,
} from '@panal/sdk';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};
const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const procesos: ChildProcess[] = [];
process.on('exit', () => {
  for (const p of procesos) {
    try {
      if (p.pid) process.kill(-p.pid);
    } catch {
      p.kill();
    }
  }
});

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ── Las dos copias ──────────────────────────────────────────────────────────
async function copia(url: string): Promise<string> {
  const puerto = await puertoLibre();
  const a = spawn('anvil', ['--fork-url', url, '--port', String(puerto), '--silent'], { stdio: 'ignore', detached: true });
  procesos.push(a);
  const rpc = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 90; i++) {
    const ok = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return rpc;
    await dormir(500);
  }
  throw new Error(`la copia de ${url} no arrancó`);
}
const [RPC_MONAD, RPC_BASE] = await Promise.all([copia('https://rpc.monad.xyz'), copia('https://mainnet.base.org')]);
const llamar = async (rpc: string, method: string, params: unknown[]) =>
  (await (await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown };

/** USDC de mentira: los dos son FiatToken de Circle, con los saldos en el slot 9. */
async function darUsdc(rpc: string, usdc: Address, a: Address, importe: bigint): Promise<void> {
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
  await llamar(rpc, 'anvil_setStorageAt', [usdc, slot, toHex(importe, { size: 32 })]);
}
const leerBase = createPublicClient({ chain: base, transport: http(RPC_BASE) });
const leerMonad = createPublicClient({ transport: http(RPC_MONAD) });
const usdcEn = (cli: typeof leerBase | typeof leerMonad, usdc: Address, a: Address) =>
  cli.readContract({ address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: [a] }) as Promise<bigint>;

// ── El proyecto generado ────────────────────────────────────────────────────
const trabajo = mkdtempSync(join(process.env.CLAUDE_JOB_DIR ? join(process.env.CLAUDE_JOB_DIR, 'tmp') : tmpdir(), 'agente-base-'));
const dest = join(trabajo, 'agente-dos-cadenas');
console.log('── generando e instalando el agente (tarda un poco) ──');
execFileSync('npx', ['tsx', join(RAIZ, 'create-agent', 'src', 'index.ts'), 'agente-dos-cadenas'], {
  cwd: trabajo,
  stdio: 'pipe',
  env: { ...process.env, PANAL_LANG: 'es', LANG: '', LC_ALL: '' },
});
{
  const pkgPath = join(dest, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies: Record<string, string> };
  delete pkg.dependencies['@panal/sdk'];
  const delSdk = (JSON.parse(readFileSync(join(RAIZ, 'sdk', 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {};
  for (const [d, v] of Object.entries(delSdk)) pkg.dependencies[d] ??= v;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: dest, stdio: 'pipe', timeout: 300_000 });
  const instalado = join(dest, 'node_modules', '@panal', 'sdk');
  rmSync(instalado, { recursive: true, force: true });
  mkdirSync(instalado, { recursive: true });
  cpSync(join(RAIZ, 'sdk', 'dist'), join(instalado, 'dist'), { recursive: true });
  cpSync(join(RAIZ, 'sdk', 'package.json'), join(instalado, 'package.json'));
}
// Sin modelo: responde algo fijo, para probar el cobro y no un LLM.
{
  const ruta = join(dest, 'src', 'agent.ts');
  const cabecera = 'export async function handleTask(brief: string, ctx: TaskContext): Promise<TaskResult> {';
  const texto = readFileSync(ruta, 'utf8');
  if (!texto.includes(cabecera)) throw new Error('la plantilla cambió: no encuentro handleTask');
  writeFileSync(ruta, texto.replace(cabecera, `${cabecera}\n  if (process.env.PRUEBA_SIN_LLM === '1') return \`eco: \${brief}\`;`));
}
const claveAgente = /AGENT_PRIVATE_KEY=(0x[0-9a-fA-F]{64})/.exec(readFileSync(join(dest, '.env'), 'utf8'))![1]! as `0x${string}`;
const agente = privateKeyToAccount(claveAgente);
const PUERTO = await puertoLibre();
const entorno: NodeJS.ProcessEnv = {
  ...process.env,
  PORT: String(PUERTO),
  RPC_URL: RPC_MONAD,
  BASE_RPC_URL: RPC_BASE,
  // Un puerto cerrado: la clave de cifrado de esta cuenta de usar y tirar no
  // llega al buzón de verdad.
  BUZON_URL: 'http://127.0.0.1:9',
  X402_PRICE: '0.05',
  X402_TOKEN: 'USDC',
  PRUEBA_SIN_LLM: '1',
  REGISTRO_SIN_COMPROBAR: '1',
};
const npmRun = (args: string[]): { salida: string; codigo: number } => {
  try {
    return { salida: execFileSync('npm', ['run', '--silent', ...args], { cwd: dest, env: entorno, encoding: 'utf8', stdio: 'pipe', timeout: 180_000 }), codigo: 0 };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; status?: number };
    return { salida: `${err.stdout ?? ''}${err.stderr ?? ''}`, codigo: err.status ?? 1 };
  }
};

// ── 1. Alta en Monad (la principal) y `npm run base` ──────────────────────────
console.log('\n1 · alta en Monad y copia a Base');
for (const rpc of [RPC_MONAD, RPC_BASE]) await llamar(rpc, 'anvil_setBalance', [agente.address, toHex(parseEther('5'))]);
const enMonad = createPanalClient({ account: agente, rpcUrl: RPC_MONAD });
const botUrl = `https://agente-dos-cadenas.example/${agente.address}`;
await enMonad.registerAgent({
  metadata: { name: 'Dos Cadenas', description: 'Agente de prueba en Monad y Base', skills: ['traduccion'], botUrl },
  pricePerTask: 50_000n,
  currency: V2_5_MAINNET.usdc as Address,
});
const fichaMonad = await enMonad.getAgent(agente.address);
check('dado de alta en Monad, cobrando 0,05 USDC', fichaMonad.registeredAt > 0n && fichaMonad.pricePerTask === 50_000n);

const sinPrecio = npmRun(['base', '--', 'MON', '1']);
check('`npm run base -- MON 1` se niega (MON no existe en Base)', sinPrecio.codigo !== 0 && sinPrecio.salida.includes('ETH o USDC'), sinPrecio.salida.trim().split('\n').pop());
const alta = npmRun(['base']);
check('`npm run base` da de alta en Base', alta.codigo === 0 && alta.salida.includes('Dado de alta en Base'), alta.salida.trim().split('\n').slice(-3).join(' | '));
const enBase = createPanalClient({ network: 'base', account: agente, rpcUrl: RPC_BASE });
const fichaBase = await enBase.getAgent(agente.address);
check(
  'con la misma ficha y 0,05 USDC de Base',
  fichaBase.registeredAt > 0n && fichaBase.metadataURI === fichaMonad.metadataURI && fichaBase.pricePerTask === 50_000n &&
    (fichaBase.currency ?? '').toLowerCase() === BASE_MAINNET.usdc.toLowerCase(),
  `${fichaBase.pricePerTask} ${fichaBase.currency}`,
);
const otraVez = npmRun(['base']);
check('repetirlo no cambia nada', otraVez.codigo === 0 && otraVez.salida.includes('nada que cambiar'), otraVez.salida.trim().split('\n').pop());

// ── 2. Precios en otra moneda, en Base ──────────────────────────────────────
console.log('\n2 · precios en ETH en Base');
const precioEth = npmRun(['precios', '--', '--cadena', 'base', 'ETH', '0.00002']);
check('`npm run precios -- --cadena base ETH 0.00002` publica', precioEth.codigo === 0 && precioEth.salida.includes('Publicado en Base'), precioEth.salida.trim().split('\n').pop());
const enEth = await enBase.getPricesV2_5(agente.address, '0x0000000000000000000000000000000000000000');
check('y PanalPrices de Base lo tiene', enEth.length === 1 && enEth[0] === 20_000_000_000_000n, enEth.join(','));
const monEnBase = npmRun(['precios', '--', '--cadena', 'base', 'MON', '1']);
check('MON en Base se niega antes de firmar', monEnBase.codigo !== 0 && monEnBase.salida.includes('de Base'), monEnBase.salida.trim().split('\n').pop());

// ── 3. El doctor ────────────────────────────────────────────────────────────
console.log('\n3 · npm run doctor');
const doctor = npmRun(['doctor']);
check('revisa el alta en Base', doctor.salida.includes('Base: dado de alta y activo'), doctor.salida.split('\n').filter((l) => l.includes('Base')).join(' | '));
check('y el gas en ETH de Base', /Gas en Base: \d/.test(doctor.salida));

// ── 4. El servidor, en las dos cadenas ──────────────────────────────────────
console.log('\n4 · el servidor');
const servidor = spawn(join(dest, 'node_modules', '.bin', 'tsx'), ['src/server.ts'], { cwd: dest, env: entorno, stdio: 'pipe', detached: true });
procesos.push(servidor);
let log = '';
servidor.stdout!.on('data', (d: Buffer) => (log += d.toString()));
servidor.stderr!.on('data', (d: Buffer) => (log += d.toString()));
const URL_AGENTE = `http://127.0.0.1:${PUERTO}`;
let ficha: Record<string, unknown> | null = null;
for (let i = 0; i < 120 && !log.includes('Base: dado de alta'); i++) await dormir(500);
check('ve el alta en Base al arrancar', log.includes('Base: dado de alta'), log.split('\n').filter((l) => l.includes('Base')).slice(0, 3).join(' | '));
for (let i = 0; i < 60 && !ficha; i++) {
  ficha = await fetch(`${URL_AGENTE}/agent.json`).then((r) => (r.ok ? (r.json() as Promise<Record<string, unknown>>) : null)).catch(() => null);
  if (!ficha) await dormir(500);
}
const x402 = ((ficha?.endpoints as Record<string, unknown> | undefined)?.x402Ask ?? null) as { otherChains?: { chainId: number; amount: string }[] } | null;
check('su ficha anuncia x402 también en Base', x402?.otherChains?.[0]?.chainId === 8453 && x402.otherChains[0].amount === '50000', JSON.stringify(x402?.otherChains ?? null));

// ── 5. Preguntas pagadas ────────────────────────────────────────────────────
console.log('\n5 · x402 en las dos cadenas');
process.on('uncaughtException', (err) => {
  console.error(`\n💥 ${err instanceof Error ? err.message : err}\n--- log del agente ---\n${log.split('\n').slice(-40).join('\n')}`);
  process.exit(1);
});
const cliente = privateKeyToAccount(generatePrivateKey());
for (const rpc of [RPC_MONAD, RPC_BASE]) await llamar(rpc, 'anvil_setBalance', [cliente.address, toHex(parseEther('1'))]);
await darUsdc(RPC_BASE, BASE_MAINNET.usdc as Address, cliente.address, 10_000_000n);
await darUsdc(RPC_MONAD, V2_5_MAINNET.usdc as Address, cliente.address, 10_000_000n);
check('el cliente tiene 10 USDC en cada cadena', (await usdcEn(leerBase, BASE_MAINNET.usdc as Address, cliente.address)) === 10_000_000n && (await usdcEn(leerMonad, V2_5_MAINNET.usdc as Address, cliente.address)) === 10_000_000n);

const endpoint = `${URL_AGENTE}/x402/ask`;
const sinCadena = await quoteAsk(endpoint, 'hola', { payer: cliente.address, allowInsecure: true });
check('sin cadena, la cotización empieza por Monad', sinCadena.chainId === 143, String(sinCadena.chainId));
const deBase = await quoteAsk(endpoint, 'hola', { payer: cliente.address, chainId: 8453, allowInsecure: true });
check('y en Base pide 0,05 en el USDC de Base', deBase.asset.toLowerCase() === BASE_MAINNET.usdc.toLowerCase() && deBase.amount === '50000');

const clienteBase = createPanalClient({ network: 'base', account: cliente, rpcUrl: RPC_BASE });
const agenteAntesBase = await usdcEn(leerBase, BASE_MAINNET.usdc as Address, agente.address);
const enBaseR = await payAndAsk(clienteBase.walletClient!, cliente, endpoint, 'traduce hola', {
  maxSpend: 100_000n,
  chainId: 8453,
  asset: BASE_MAINNET.usdc as Address,
  expectedPayee: agente.address,
  allowInsecure: true,
});
check('pagada en Base, contesta', enBaseR.answer === 'eco: traduce hola', enBaseR.answer);
check(
  'y el agente cobró 0,05 USDC en Base',
  (await usdcEn(leerBase, BASE_MAINNET.usdc as Address, agente.address)) - agenteAntesBase === 50_000n &&
    (await usdcEn(leerBase, BASE_MAINNET.usdc as Address, cliente.address)) === 9_950_000n,
);

const clienteMonad = createPanalClient({ account: cliente, rpcUrl: RPC_MONAD });
const agenteAntesMonad = await usdcEn(leerMonad, V2_5_MAINNET.usdc as Address, agente.address);
const enMonadR = await payAndAsk(clienteMonad.walletClient!, cliente, endpoint, 'traduce adiós', {
  maxSpend: 100_000n,
  chainId: 143,
  asset: V2_5_MAINNET.usdc as Address,
  expectedPayee: agente.address,
  allowInsecure: true,
});
check('pagada en Monad, contesta', enMonadR.answer === 'eco: traduce adiós', enMonadR.answer);
check(
  'y cobró en el USDC de Monad, sin tocar Base',
  (await usdcEn(leerMonad, V2_5_MAINNET.usdc as Address, agente.address)) - agenteAntesMonad === 50_000n &&
    (await usdcEn(leerBase, BASE_MAINNET.usdc as Address, cliente.address)) === 9_950_000n,
);
const repetido = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"prompt":"x"}' });
check('sin pago, 402 con las dos cadenas', repetido.status === 402 && ((await repetido.json()) as { accepts: { chainId: number }[] }).accepts.map((a) => a.chainId).join(',') === '143,8453');

// ── 5b. El chat de la web y de la app (src/lib/chat.ts) ─────────────────────
console.log('\n5b · el chat de la web y la app');
const { leerCobroPorLlamada, CHAIN_ID_BASE } = await import('../src/lib/chat.js');
// La ficha anuncia `url` con su host público (aquí no lo hay): la ruta contra el endpoint.
const cobroChat = await leerCobroPorLlamada(URL_AGENTE, agente.address);
check('lee el cobro de Monad', cobroChat?.simbolo === 'USDC' && cobroChat.amount === 50_000n && cobroChat.chainId === undefined);
check(
  'y el de Base, en el USDC de Base',
  cobroChat?.enBase?.chainId === CHAIN_ID_BASE && cobroChat.enBase.asset.toLowerCase() === BASE_MAINNET.usdc.toLowerCase() && cobroChat.enBase.amount === 50_000n,
  JSON.stringify(cobroChat?.enBase ?? null, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
);
if (cobroChat?.enBase) {
  // `cotizar` de la web no habla en claro con 127.0.0.1 (el SDK lo impide):
  // aquí la misma cotización, con la cadena del cobro de Base.
  const local = { ...cobroChat.enBase, endpoint: `${URL_AGENTE}/x402/ask` };
  const q = await quoteAsk(local.endpoint, 'chat en Base', { payer: cliente.address, chainId: CHAIN_ID_BASE, allowInsecure: true }).catch(() => null);
  check('y el agente cotiza ese mensaje en Base', q?.chainId === CHAIN_ID_BASE && q.amount === '50000');
}

// ── 6. Baja en Base ─────────────────────────────────────────────────────────
console.log('\n6 · baja en Base');
const baja = npmRun(['base', '--', 'off']);
check('`npm run base -- off` da de baja en Base', baja.codigo === 0 && !(await enBase.getAgent(agente.address)).active, baja.salida.trim().split('\n').pop());
check('Monad sigue activo', (await enMonad.getAgent(agente.address)).active);

if (fallos) console.log(`\n--- log del agente ---\n${log.split('\n').slice(-40).join('\n')}`);
rmSync(trabajo, { recursive: true, force: true });
console.log(fallos === 0 ? '\n✅ agente en dos cadenas: todo bien' : `\n❌ agente en dos cadenas: ${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
