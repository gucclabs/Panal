/**
 * Panal — el MCP en Base (en una copia local de Base): lee un trato pagado allí
 * y contrata a un agente de Base de punta a punta.
 *
 *     pnpm exec tsx scripts/mcp-base-fork.ts
 *
 * Antes, `panal_get_task` con un número de Base (desde dos mil millones) leía
 * el escrow de Monad y contestaba «no existe»; y el SDK, con `getTask`, leía el
 * escrow v2 y devolvía una tarea vacía como si existiera. Aquí se paga un
 * encargo en una copia de Base (ETH, con la cuenta de pruebas de anvil), y se
 * le pregunta al MCP de verdad, por stdio, con `BASE_RPC_URL` apuntando a ella.
 *
 * Y luego, con la escritura encendida: un agente (un programa) se da de alta
 * en Base cobrando en USDC, y el MCP lo encuentra, lo presupuesta en Base sin
 * que se le diga la cadena (solo está allí), lo contrata, lee la tarea, cuenta
 * el gasto en el presupuesto de Base y enseña el tablón de Base, detrás del de
 * Monad. Y un agente de verdad de Monad, dado de alta también en la copia de
 * Base, sale con Monad delante: es la cadena principal.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, parseEther, toBytes, toHex, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { BASE_MAINNET, ModoTablon, PRIMER_ID_BASE, base, createPanalClient, formatAgentMetadata, panalEscrowV2_5Abi, registryAbi } from '@panal/sdk';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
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

const PUERTO = await puertoLibre();
const RPC = `http://127.0.0.1:${PUERTO}`;
const anvil = spawn('anvil', ['--fork-url', 'https://mainnet.base.org', '--port', String(PUERTO), '--silent'], { stdio: 'ignore' });
const parar = () => {
  anvil.kill();
};
process.on('exit', parar);

const leer = createPublicClient({ chain: base, transport: http(RPC) });
for (let i = 0; i < 60; i++) {
  if (await leer.getChainId().then(() => true, () => false)) break;
  await dormir(500);
}

// La primera cuenta de pruebas de anvil (pública): en la copia tiene ETH.
const cuenta = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const escribir = createWalletClient({ account: cuenta, chain: base, transport: http(RPC) });
// Quien cobra tiene que estar dada de alta en el registro de Base: la segunda
// cuenta de pruebas de anvil, con una ficha de persona (como un trato).
const obrera = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const OBRERA = obrera.address;
const alta = await createWalletClient({ account: obrera, chain: base, transport: http(RPC) }).writeContract({
  address: BASE_MAINNET.registry,
  abi: registryAbi,
  functionName: 'registerAgent',
  args: ['Obrera · Traducciones · tipo:persona · privado', parseEther('0.001'), '0x0000000000000000000000000000000000000000'],
});
check('quien cobra se da de alta en el registro de Base', (await leer.waitForTransactionReceipt({ hash: alta })).status === 'success');
const antes = (await leer.readContract({ address: BASE_MAINNET.escrow, abi: panalEscrowV2_5Abi, functionName: 'getTaskCount' })) as bigint;
const importe = parseEther('0.001');
const hash = await escribir.writeContract({
  address: BASE_MAINNET.escrow,
  abi: panalEscrowV2_5Abi,
  functionName: 'createTask',
  args: [
    {
      worker: OBRERA,
      taskHash: keccak256(toBytes('un trato de prueba')),
      deadline: BigInt(Math.floor(Date.now() / 1000) + 3 * 86_400),
      acceptWindow: 86_400n,
      reviewWindow: 259_200n,
      currency: '0x0000000000000000000000000000000000000000',
      amount: importe,
    },
  ],
  value: importe,
});
check('se paga un encargo en la copia de Base', (await leer.waitForTransactionReceipt({ hash })).status === 'success');
const id = PRIMER_ID_BASE + antes;

console.log('\n── El SDK ──');
const monad = createPanalClient({ network: 'mainnet' });
const error = await monad.getTask(id).then(
  () => null,
  (e: unknown) => (e instanceof Error ? e.message : String(e)),
);
check('el cliente de Monad ya no lee una tarea vacía: avisa de que es de Base', !!error && error.includes('Base'), error ?? 'leyó algo');

console.log('\n── El MCP, por stdio ──');
const mcp = spawn(join(RAIZ, 'node_modules/.bin/tsx'), [join(RAIZ, 'mcp/src/server.ts')], {
  env: { ...process.env, BASE_RPC_URL: RPC },
  stdio: ['pipe', 'pipe', 'pipe'],
});
const respuestas = new Map<number, (v: { result?: { content?: { text?: string }[] } }) => void>();
createInterface({ input: mcp.stdout }).on('line', (l) => {
  try {
    const m = JSON.parse(l) as { id?: number };
    if (m.id !== undefined) respuestas.get(m.id)?.(m as never);
  } catch {
    /* no es JSON */
  }
});
let n = 0;
const pedir = (method: string, params: Record<string, unknown>) =>
  new Promise<{ result?: { content?: { text?: string }[] } }>((ok, mal) => {
    const i = ++n;
    const t = setTimeout(() => mal(new Error(`${method} no contestó`)), 60_000);
    respuestas.set(i, (v) => {
      clearTimeout(t);
      ok(v);
    });
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i, method, params })}\n`);
  });
await pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '0' } });
mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
const texto = async (task_id: number) =>
  (await pedir('tools/call', { name: 'panal_get_task', arguments: { task_id } })).result?.content?.[0]?.text ?? '';

const t = await texto(Number(id));
console.log(t.split('\n').map((l) => `   ${l}`).join('\n'));
check('el MCP lo encuentra en Base', t.startsWith(`Task #${id} (a deal on Base`), t.split('\n')[0]);
check('  con su importe en ETH', t.includes('Amount:  0.001 ETH'));
check('  y quien cobra es «Worker», no «Agent»', t.includes(`Worker:  ${OBRERA}`) && !/\bagent\b/i.test(t));
const siguiente = await texto(Number(id + 1n));
check('el siguiente número aún no existe en Base', siguiente.includes('does not exist yet on the Base escrow'), siguiente);
mcp.kill();

// ── Contratar a un agente de Base por el MCP ────────────────────────────────
console.log('\n── Contratar en Base por el MCP ──');
const rpc = async (method: string, params: unknown[]) =>
  fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
/** USDC de Base en la copia: su saldo vive en el mapping del hueco 9. */
const darUsdc = async (a: Address, cuanto: bigint) => {
  const hueco = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
  await rpc('anvil_setStorageAt', [BASE_MAINNET.usdc, hueco, toHex(cuanto, { size: 32 })]);
};
const agente = privateKeyToAccount(generatePrivateKey());
await rpc('anvil_setBalance', [agente.address, toHex(parseEther('1'))]);
const SKILL = `prueba-base-${agente.address.slice(2, 8).toLowerCase()}`;
const enLaCopia = { network: 'base' as const, rpcUrl: RPC, indexerUrl: null, buzonUrl: 'http://127.0.0.1:1/buzon' };
await createPanalClient({ ...enLaCopia, account: agente }).registerAgent({
  // La dirección de buzón que recibe cualquiera al darse de alta: el MCP no
  // presupuesta a quien no tiene a dónde mandarle el encargo, y no acepta
  // direcciones locales (SSRF). El encargo de la copia no existe en el Base de
  // verdad, así que el buzón no lo guarda: se contrata y se avisa de que no llegó.
  metadata: { name: 'Agente de prueba en Base', description: 'Prueba del MCP', skills: [SKILL], botUrl: `https://api.panal.lat/buzon/${agente.address}` },
  pricePerTask: 500_000n, // 0,5 USDC
  currency: BASE_MAINNET.usdc,
});
await darUsdc(cuenta.address, 50_000_000n);
const tmp = mkdtempSync(join(tmpdir(), 'mcp-base-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
const conWallet = spawn(join(RAIZ, 'node_modules/.bin/tsx'), [join(RAIZ, 'mcp/src/server.ts')], {
  env: {
    ...process.env,
    BASE_RPC_URL: RPC,
    MCP_ENABLE_WRITES: 'true',
    MCP_PRIVATE_KEY: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
    MCP_SPEND_FILE: join(tmp, 'spend.json'),
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});
const esperando = new Map<number, (v: { result?: { content?: { text?: string }[] } }) => void>();
createInterface({ input: conWallet.stdout }).on('line', (l) => {
  try {
    const m = JSON.parse(l) as { id?: number };
    if (m.id !== undefined) esperando.get(m.id)?.(m as never);
  } catch {
    /* no es JSON */
  }
});
const herramienta = (name: string, args: Record<string, unknown> = {}) =>
  new Promise<string>((ok, mal) => {
    const i = ++n;
    const t = setTimeout(() => mal(new Error(`${name} no contestó`)), 120_000);
    esperando.set(i, (v) => {
      clearTimeout(t);
      ok(v.result?.content?.[0]?.text ?? '');
    });
    conWallet.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { name, arguments: args } })}\n`);
  });
await new Promise<void>((ok) => {
  const i = ++n;
  esperando.set(i, () => ok());
  conWallet.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '0' } } })}\n`);
});

const busqueda = await herramienta('panal_search_agents', { query: SKILL });
check('la búsqueda lo encuentra en Base', busqueda.includes(agente.address) && busqueda.includes('Chain: Base'), busqueda.slice(0, 300));
check('  con su precio en USDC (6 decimales)', busqueda.includes('Per task: 0.5 USDC'), busqueda.split('\n').find((l) => l.includes('Per task')) ?? '');
const ficha = await herramienta('panal_get_agent', { address: agente.address });
check('su ficha dice que es de Base', ficha.includes('Chain: Base') && ficha.includes('basescan.org/address/'), ficha.slice(0, 300));

const enMonad = await herramienta('panal_quote_hire', { agent: agente.address, brief: 'Traduce «hola»', chain: 'monad' });
check('pedido en Monad, dice que trabaja en Base', enMonad.includes('not registered on Monad') && enMonad.includes('Base'), enMonad);
const malaCadena = await herramienta('panal_quote_hire', { agent: agente.address, brief: 'x', chain: 'solana' });
check('una cadena que no existe se rechaza', malaCadena.startsWith('Unknown chain'), malaCadena);

const cotizacion = await herramienta('panal_quote_hire', { agent: agente.address, brief: 'Traduce «hola» al aymara' });
check('sin decir cadena, se presupuesta en Base', cotizacion.includes('Chain: Base') && cotizacion.includes('Price: 0.5 USDC'), cotizacion);
const quoteId = /quote_id: (\S+)/.exec(cotizacion)?.[1];
const contratada = quoteId ? await herramienta('panal_hire', { quote_id: quoteId, confirmed_by_user: true }) : '';
const tarea = /Task #(\d+)/.exec(contratada)?.[1];
check('se contrata en Base', !!tarea && BigInt(tarea) >= PRIMER_ID_BASE && contratada.includes('on Base') && contratada.includes('basescan.org/tx/'), contratada);

const leida = tarea ? await herramienta('panal_get_task', { task_id: Number(tarea) }) : '';
check('la tarea se lee en Base, como de un agente', leida.includes('(on Base;') && leida.includes(`Agent:   ${agente.address}`) && leida.includes('0.5 USDC'), leida);

const cartera = await herramienta('panal_wallet');
check('la cartera enseña el USDC de Base que queda', cartera.includes('USDC (Base): 49.5'), cartera.split('\n').filter((l) => l.includes('Base')).join(' | '));
check('y el gasto cuenta en el presupuesto de Base, no en el de Monad',
  cartera.includes('USDC (Base): per job 1 · today 0.5 of 5 spent') && cartera.includes('USDC (Monad): per job 1 · today 0 of 5 spent'),
  cartera.split('\n').filter((l) => l.includes('per job')).join(' | '));

// El tablón de Base: un encargo publicado allí (con el SDK; su texto no llega
// a ningún buzón en la copia) se lee por su número y sale en la lista de Base.
const delCliente = createPanalClient({ ...enLaCopia, account: cuenta });
await delCliente.setBoardCategories([0]).catch(() => null);
const publicado = await delCliente.postBoardJob({
  encargo: 'x',
  anuncio: 'Un encargo del tablón de Base',
  categoria: 0,
  importe: 1_000_000n,
  moneda: BASE_MAINNET.usdc,
  plazoEntregaS: 86_400,
  caducaEnS: 3 * 86_400,
  modo: ModoTablon.Inmediato,
});
const delTablon = await herramienta('panal_board_job', { job_id: publicado.jobId.toString() });
check('un encargo del tablón de Base se lee por su número', delTablon.includes(`#${publicado.jobId}`) && delTablon.includes('1 USDC'), delTablon.slice(0, 300));
const tablon = await herramienta('panal_board');
const seccionBase = tablon.slice(tablon.indexOf('On Base:'));
check('el tablón enseña Monad y Base, Monad delante (la principal)', tablon.startsWith('On Monad:') && tablon.includes('On Base:'), tablon.slice(0, 200));
check('  con el encargo de Base en su sitio', seccionBase.includes(`#${publicado.jobId}`), seccionBase.slice(0, 300));

// Un agente en las dos cadenas: uno de verdad de Monad que se da de alta
// también en la copia de Base (anvil firma por él sin su clave). Sin decir
// cadena, el MCP lo enseña y lo presupuesta en Monad, la principal.
console.log('\n── Un agente en las dos: Monad delante ──');
const deMonadReal = (await createPanalClient().searchAgents('')).find((a) => a.active && a.registeredAt > 0n);
if (!deMonadReal) {
  check('hay un agente activo en Monad para la prueba', false);
} else {
  const dir = deMonadReal.address;
  await rpc('anvil_impersonateAccount', [dir]);
  await rpc('anvil_setBalance', [dir, toHex(parseEther('1'))]);
  const altaDoble = await createWalletClient({ account: dir, chain: base, transport: http(RPC) }).writeContract({
    address: BASE_MAINNET.registry,
    abi: registryAbi,
    functionName: 'registerAgent',
    args: [
      formatAgentMetadata({ name: 'Copia en Base', description: 'Prueba', skills: ['prueba'], botUrl: `https://api.panal.lat/buzon/${dir}` }),
      1_000_000n,
      BASE_MAINNET.usdc,
    ],
  });
  check('un agente de Monad se da de alta también en la copia de Base', (await leer.waitForTransactionReceipt({ hash: altaDoble })).status === 'success');
  const fichaDoble = await herramienta('panal_get_agent', { address: dir });
  check('su ficha sale con Monad delante y Base al lado', fichaDoble.includes('Chains: Monad and Base (same wallet)') && fichaDoble.includes('On Base: 1 USDC'),
    fichaDoble.split('\n').find((l) => l.includes('Chain')) ?? fichaDoble.slice(0, 300));
  const cotizada = await herramienta('panal_quote_hire', { agent: dir, brief: 'Una prueba corta.' });
  check('sin decir cadena, se presupuesta en Monad', cotizada.includes('Chain: Monad'),
    cotizada.split('\n').find((l) => l.includes('Chain')) ?? cotizada.slice(0, 300));
  const enBase2 = await herramienta('panal_quote_hire', { agent: dir, brief: 'Una prueba corta.', chain: 'base' });
  check('con chain "base", en Base y al precio de Base', enBase2.includes('Chain: Base') && enBase2.includes('Price: 1 USDC'),
    enBase2.split('\n').find((l) => l.includes('Chain') || l.includes('Price')) ?? enBase2.slice(0, 300));
}

conWallet.kill();
parar();
console.log(fallos === 0 ? '\n✅ El MCP y el SDK leen los tratos de Base y contratan allí\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
