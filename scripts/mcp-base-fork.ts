/**
 * Panal — el MCP lee un trato pagado en Base (en una copia local de Base).
 *
 *     pnpm exec tsx scripts/mcp-base-fork.ts
 *
 * Antes, `panal_get_task` con un número de Base (desde dos mil millones) leía
 * el escrow de Monad y contestaba «no existe»; y el SDK, con `getTask`, leía el
 * escrow v2 y devolvía una tarea vacía como si existiera. Aquí se paga un
 * encargo en una copia de Base (ETH, con la cuenta de pruebas de anvil), y se
 * le pregunta al MCP de verdad, por stdio, con `BASE_RPC_URL` apuntando a ella.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, keccak256, parseEther, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { BASE_MAINNET, PRIMER_ID_BASE, base, createPanalClient, panalEscrowV2_5Abi, registryAbi } from '@panal/sdk';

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
parar();
console.log(fallos === 0 ? '\n✅ El MCP y el SDK leen los tratos de Base\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
