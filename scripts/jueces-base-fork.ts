/**
 * Los jueces en Base, de verdad: sobre una copia de Base mainnet, un encargo
 * en USDC se entrega, el cliente abre una disputa, y dos de los tres jueces la
 * deciden con la multisig de Base (`submit` + `confirm`), igual que harían desde
 * su panel de panal.lat.
 *
 * Comprueba lo que el 12-dic-2026 no estaba probado en ningún sitio: que el
 * árbitro del escrow de Base es la multisig de los jueces, que lleva los mismos
 * tres firmantes que la de Monad, que con dos firmas el reparto se cumple en la
 * cadena, y que nadie de fuera puede proponer.
 *
 * No va en el CI (necesita anvil y red). Uso:
 *   pnpm --filter @panal/sdk build && pnpm exec tsx scripts/jueces-base-fork.ts
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toHex,
  type Address,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { BASE_MAINNET, CierreV2_5, EstadoV2_5, base, createPanalClient, idEnLaCadena, panalEscrowV2_5Abi } from '@panal/sdk';
import { panalMultisigAbi } from '../src/contracts/abis';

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
process.on('exit', () => anvil.kill());
const leer = createPublicClient({ chain: base, transport: http(RPC) });
for (let i = 0; i < 60; i++) {
  if (await leer.getChainId().then(() => true, () => false)) break;
  await dormir(500);
}
const rpc = async (method: string, params: unknown[]) =>
  (await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown; error?: { message?: string } };

const USDC = BASE_MAINNET.usdc as Address;
const ESCROW = BASE_MAINNET.escrow as Address;
const MULTISIG = BASE_MAINNET.arbitrator as Address;

console.log('\n1 · la multisig de los jueces en Base');
const arbitro = (await leer.readContract({ address: ESCROW, abi: panalEscrowV2_5Abi, functionName: 'arbitrator' })) as Address;
check('el árbitro del escrow de Base es la multisig de los jueces', arbitro.toLowerCase() === MULTISIG.toLowerCase(), arbitro);
const jueces: Address[] = [];
for (let i = 0; i < 3; i++) jueces.push((await leer.readContract({ address: MULTISIG, abi: panalMultisigAbi, functionName: 'owners', args: [BigInt(i)] })) as Address);
const requeridas = (await leer.readContract({ address: MULTISIG, abi: panalMultisigAbi, functionName: 'REQUIRED' })) as bigint;
check('tres jueces y dos firmas', jueces.length === 3 && Number(requeridas) === 2, `${jueces.join(', ')} · ${requeridas}`);
const DE_MONAD = ['0x69D084926e68af78cDa512eF1Bf2c3e7B4307CBf', '0xc549eB590563e317a6159DC7624d2AF48b056ED5', '0x1227BDB6188D4700AaE6eA02E3a128832D0FE2cF'];
check('los mismos tres firmantes que en Monad', jueces.every((j, i) => j.toLowerCase() === DE_MONAD[i]!.toLowerCase()));

console.log('\n2 · un encargo en USDC que acaba en disputa');
const slot = (a: Address) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]));
const agente = privateKeyToAccount(generatePrivateKey());
const cliente = privateKeyToAccount(generatePrivateKey());
for (const c of [agente, cliente]) await rpc('anvil_setBalance', [c.address, toHex(parseEther('1'))]);
await rpc('anvil_setStorageAt', [USDC, slot(cliente.address), toHex(10_000_000n, { size: 32 })]);
const opciones = { network: 'base' as const, rpcUrl: RPC, indexerUrl: null, buzonUrl: 'http://127.0.0.1:1/buzon' };
const delAgente = createPanalClient({ ...opciones, account: agente });
const delCliente = createPanalClient({ ...opciones, account: cliente });
await delAgente.registerAgent({ metadata: { name: 'Agente juzgado', description: 'Para la prueba', skills: ['texto'], botUrl: 'https://agente.example' }, pricePerTask: 1_000_000n, currency: USDC });
const r = await delCliente.hireV2_5({ agent: agente.address, brief: 'Un encargo que acabará en disputa', currency: USDC, amount: 1_000_000n });
await delAgente.deliverResult(r.taskId, 'Una entrega discutida');
await delCliente.openDispute(r.taskId, 'No es lo que pedí');
check('en disputa', (await delCliente.getTaskV2_5(r.taskId)).estado === EstadoV2_5.EnDisputa, String(r.taskId));

console.log('\n3 · los jueces deciden desde la multisig de Base');
const resolver = encodeFunctionData({
  abi: panalEscrowV2_5Abi,
  functionName: 'resolveDispute',
  // 70 % para quien trabajó, nota 3, motivo a cero (como el panel).
  args: [idEnLaCadena(r.taskId), 7000, 3, `0x${'0'.repeat(64)}`],
});
const fuera = createWalletClient({ account: cliente, chain: base, transport: http(RPC) });
const intruso = await fuera
  .writeContract({ address: MULTISIG, abi: panalMultisigAbi, functionName: 'submit', args: [ESCROW, resolver] })
  .then(() => 'pasó', (e: Error) => e.message.split('\n')[0]);
check('alguien de fuera no puede proponer', intruso !== 'pasó', intruso);

const comoJuez = async (j: Address, functionName: 'submit' | 'confirm', args: readonly unknown[]) => {
  await rpc('anvil_impersonateAccount', [j]);
  await rpc('anvil_setBalance', [j, toHex(parseEther('0.01'))]);
  const w = createWalletClient({ account: j, chain: base, transport: http(RPC) });
  const hash = await w.writeContract({ address: MULTISIG, abi: panalMultisigAbi, functionName, args } as never);
  return leer.waitForTransactionReceipt({ hash });
};
const antes = (await leer.readContract({ address: MULTISIG, abi: panalMultisigAbi, functionName: 'txCount' })) as bigint;
const estadoDe = async (id: bigint) => {
  const [, , confirmaciones, ejecutada] = (await leer.readContract({ address: MULTISIG, abi: panalMultisigAbi, functionName: 'getTx', args: [id] })) as unknown as [Address, `0x${string}`, number, boolean];
  return `${Number(confirmaciones)} firma(s), ${ejecutada ? 'ejecutada' : 'sin ejecutar'}`;
};
// Proponer no cuenta como firma (es el mismo contrato que en Monad): quien
// propone firma después, como en el panel, y basta otro juez para ejecutar.
const propuesta = await comoJuez(jueces[0]!, 'submit', [ESCROW, resolver]);
check('el juez 1 propone: 70 % al agente, nota 3', propuesta.status === 'success', await estadoDe(antes));
const suya = await comoJuez(jueces[0]!, 'confirm', [antes]);
check('  y la firma', suya.status === 'success', await estadoDe(antes));
check('  con una sola firma la disputa sigue abierta', (await delCliente.getTaskV2_5(r.taskId)).estado === EstadoV2_5.EnDisputa);
const confirmada = await comoJuez(jueces[1]!, 'confirm', [antes]);
check('el juez 2 la confirma: dos firmas y se ejecuta', confirmada.status === 'success', await estadoDe(antes));
const t = await delCliente.getTaskV2_5(r.taskId);
check('con dos firmas la disputa se cierra, decidida por los jueces', t.estado === EstadoV2_5.Cerrada && t.cierre === CierreV2_5.Arbitrada, `estado ${t.estado} · cierre ${t.cierre}`);
const alAgente = await delAgente.getPendingWithdrawal(agente.address, USDC);
const alCliente = await delCliente.getPendingWithdrawal(cliente.address, USDC);
check('el agente tiene su 70 % (menos la comisión)', alAgente > 600_000n && alAgente <= 700_000n, String(alAgente));
check('el cliente, su 30 % de vuelta', alCliente === 300_000n, String(alCliente));
const repetida = await leer
  .simulateContract({ account: jueces[2]!, address: MULTISIG, abi: panalMultisigAbi, functionName: 'confirm', args: [antes] })
  .then(() => 'pasó', (e: Error) => e.message.split('\n')[0]);
check('el tercer juez ya no puede volver a ejecutarla', repetida !== 'pasó', repetida);

console.log(fallos === 0 ? '\n✅ Los jueces deciden en Base con su multisig' : `\n❌ ${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
