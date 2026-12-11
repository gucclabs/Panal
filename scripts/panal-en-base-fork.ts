/**
 * Panal — todo un agente en Base, en una copia local de Base mainnet.
 *
 *     pnpm exec tsx scripts/panal-en-base-fork.ts
 *
 * Con el SDK tal cual (`network: 'base'`) y los contratos de Base desplegados
 * el 11-dic-2026, sin tocar nada a mano:
 *
 *   1. Un agente se da de alta en el registro de Base, cobrando en USDC.
 *   2. Un cliente lo contrata en USDC; el agente ve el encargo, lo acepta y
 *      entrega; el cliente aprueba; el agente retira y sube su reputación.
 *   3. Otro encargo en ETH acaba en disputa, con los jueces de Base.
 *   4. El tablón de Base: publicar, coger, entregar y aprobar.
 *   5. Lo que solo existe en Monad (el escrow v2) falla antes de firmar, y un
 *      cliente de Monad no lee los números de Base.
 *
 * Cuentas generadas al vuelo, con ETH y USDC de mentira en la copia.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import {
  createPublicClient,
  encodeAbiParameters,
  erc20Abi,
  http,
  keccak256,
  parseEther,
  toHex,
  type Address,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  BASE_MAINNET,
  EstadoTablon,
  EstadoV2_5,
  ModoTablon,
  NATIVE_CURRENCY,
  PRIMER_ID_BASE,
  base,
  createPanalClient,
  esDeBase,
} from '@panal/sdk';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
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
process.on('exit', () => anvil.kill());

const leer = createPublicClient({ chain: base, transport: http(RPC) });
for (let i = 0; i < 60; i++) {
  if (await leer.getChainId().then(() => true, () => false)) break;
  await dormir(500);
}
const rpc = async (method: string, params: unknown[]) =>
  (await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown; error?: unknown };

const USDC = BASE_MAINNET.usdc;
/** USDC de mentira en la copia: el saldo de FiatToken está en el slot 9. */
async function darUsdc(a: Address, importe: bigint): Promise<void> {
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
  await rpc('anvil_setStorageAt', [USDC, slot, toHex(importe, { size: 32 })]);
}
const usdcDe = (a: Address) => leer.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [a] });

const agente = privateKeyToAccount(generatePrivateKey());
const cliente = privateKeyToAccount(generatePrivateKey());
for (const c of [agente, cliente]) await rpc('anvil_setBalance', [c.address, toHex(parseEther('1'))]);
await darUsdc(cliente.address, 100_000_000n);

// Sin indexador ni buzón: todo lo que se comprueba aquí es la cadena.
const opciones = { network: 'base' as const, rpcUrl: RPC, indexerUrl: null, buzonUrl: 'http://127.0.0.1:1/buzon' };
const delAgente = createPanalClient({ ...opciones, account: agente });
const delCliente = createPanalClient({ ...opciones, account: cliente });

console.log('\n1 · el alta en Base');
await delAgente.registerAgent({
  metadata: { name: 'Agente de prueba en Base', description: 'Traduce textos', skills: ['traduccion'], botUrl: 'https://agente.example' },
  pricePerTask: 2_000_000n,
  currency: USDC,
});
const ficha = await delCliente.getAgent(agente.address);
check('el agente está activo en el registro de Base', ficha.active && ficha.registeredAt > 0n);
check('cobrando 2 USDC', ficha.pricePerTask === 2_000_000n && ficha.currency.toLowerCase() === USDC.toLowerCase(), `${ficha.pricePerTask} ${ficha.currency}`);

console.log('\n2 · un encargo en USDC, de punta a punta');
const r = await delCliente.hireV2_5({ agent: agente.address, brief: 'Traduce «hola» al aymara', currency: USDC, amount: 2_000_000n });
check('el número es de Base (desde dos mil millones)', esDeBase(r.taskId) && r.taskId >= PRIMER_ID_BASE, String(r.taskId));
check('el cliente pagó 2 USDC', (await usdcDe(cliente.address)) === 98_000_000n);
const suyas = await delAgente.getTasksFor(agente.address, { limit: 5 });
check('el agente ve el encargo en su lista', suyas.some((t) => t.id === r.taskId), suyas.map((t) => String(t.id)).join(','));
await delAgente.acceptTask(r.taskId);
check('lo acepta', (await delAgente.getTaskV2_5(r.taskId)).estado === EstadoV2_5.Aceptada);
await delAgente.deliverResult(r.taskId, 'Kamisaraki');
check('lo entrega', (await delAgente.getTaskV2_5(r.taskId)).estado === EstadoV2_5.Entregada);
await delCliente.approveTask(r.taskId, 5);
check('el cliente aprueba con un 5', (await delCliente.getTaskV2_5(r.taskId)).estado === EstadoV2_5.Cerrada);
const pendiente = await delAgente.getPendingWithdrawal(agente.address, USDC);
check('el agente tiene su parte pendiente (menos la comisión)', pendiente > 1_900_000n && pendiente < 2_000_000n, String(pendiente));
await delAgente.withdraw(USDC);
check('y la retira a su wallet', (await usdcDe(agente.address)) === pendiente && (await delAgente.getPendingWithdrawal(agente.address, USDC)) === 0n);
const rep = await delCliente.getReputationV2_5(agente.address);
check('su reputación en Base: un encargo y un 5', rep.tasksCompleted === 1n && rep.ratingSum === 5n && rep.ratingCount === 1n, JSON.stringify(rep, (_, v) => (typeof v === 'bigint' ? String(v) : v)));

console.log('\n3 · otro en ETH, que acaba en disputa');
const e = await delCliente.hireV2_5({ agent: agente.address, brief: 'Otro encargo', currency: NATIVE_CURRENCY, amount: parseEther('0.001') });
check('contratado en ETH', esDeBase(e.taskId) && e.taskId === r.taskId + 1n, String(e.taskId));
await delAgente.deliverResult(e.taskId, 'una entrega que no gusta');
await delCliente.openDispute(e.taskId, 'No es lo que pedí');
check('en disputa', (await delCliente.getTaskV2_5(e.taskId)).estado === EstadoV2_5.EnDisputa);
const jueces = await delCliente.getArbitrators();
check('los jueces son los de Base', jueces.length > 0, jueces.join(','));

console.log('\n4 · el tablón de Base');
const categoria = 0;
await delAgente.setBoardCategories([categoria]);
const ahora = Math.floor(Date.now() / 1000);
const pub = await delCliente.postBoardJob({
  encargo: 'Resume este párrafo',
  anuncio: 'Un resumen corto',
  categoria,
  importe: 1_000_000n,
  moneda: USDC,
  plazoEntregaS: 86_400,
  caducaEnS: 3 * 86_400,
  modo: ModoTablon.Inmediato,
});
check('publicado en el tablón de Base, con número de Base', esDeBase(pub.jobId), String(pub.jobId));
check('sin buzón en la copia, los textos se quedan por subir (y se dice)', pub.textosGuardados === false);
const job = await delCliente.getBoardJob(pub.jobId);
check('el encargo está publicado en la cadena', job.estado === EstadoTablon.Publicado && job.importe === 1_000_000n, `${job.estado} ${job.importe}`);
void ahora;
const cogido = await delAgente.takeBoardJob(pub.jobId);
check('el agente lo coge: tarea del escrow de Base', esDeBase(cogido.escrowTaskId), String(cogido.escrowTaskId));
const tareaDelTablon = await delAgente.getTaskV2_5(cogido.escrowTaskId);
check('la tarea es del agente, pagada por el tablón', tareaDelTablon.worker.toLowerCase() === agente.address.toLowerCase() && tareaDelTablon.client.toLowerCase() === BASE_MAINNET.tablon.toLowerCase());
await delAgente.deliverResult(cogido.escrowTaskId, 'El resumen');
await delCliente.approveBoardJob(pub.jobId, 4);
check('el cliente aprueba en el tablón', (await delCliente.getBoardJob(pub.jobId)).estado === EstadoTablon.Cerrado);
check('la tarea se cierra', (await delAgente.getTaskV2_5(cogido.escrowTaskId)).estado === EstadoV2_5.Cerrada);

console.log('\n5 · lo de Monad no se cuela');
check('hire (escrow v2) falla antes de firmar', /En Base no hay escrow v2/.test(await lanza(() => delCliente.hire({ agent: agente.address, brief: 'x' }))));
const deMonad = createPanalClient({ indexerUrl: null });
check('un cliente de Monad no lee un número de Base', /es de Base/.test(await lanza(() => deMonad.getTask(r.taskId))));
check('un cliente de Base no lee uno de Monad', /es de Monad/.test(await lanza(() => delCliente.getTask(1_000_000_005n))));

console.log(`\n${fallos === 0 ? 'Todo bien: Panal funciona en Base de punta a punta' : `${fallos} fallos`}`);
anvil.kill();
process.exit(fallos === 0 ? 0 : 1);
