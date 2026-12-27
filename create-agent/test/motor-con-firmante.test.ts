/**
 * El agente entero con la clave en otro proceso.
 *
 *     npx tsx test/motor-con-firmante.test.ts     (o: npm test)
 *
 * Arranca los dos programas de la plantilla de verdad —el agente y su firmante—
 * con una cadena, un buzón y un modelo de mentira en esta máquina. Lo que tiene
 * que quedar demostrado: que cobra y contesta sin tener la clave, que si el
 * modelo devuelve una clave no sale, y que entonces se para.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters, hashDomain, keccak256, parseTransaction, recoverTransactionAddress, toFunctionSelector, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { permitTypedData, x402CurrencyByName, X402_SERVER_SCHEME, type PermitDomain } from '@panal/sdk';
import { Firmante } from '../template/src/cuenta.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
let fallos = 0;
function check(nombre: string, ok: boolean, detalle: unknown = ''): void {
  if (!ok) fallos += 1;
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? `: ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}` : ''}`);
}
const escuchar = async (quien: RequestListener) => {
  const s = createServer(quien);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, cerrar: () => (s.closeAllConnections(), s.close()) };
};
const leer = async (req: AsyncIterable<unknown>): Promise<string> => {
  let t = '';
  for await (const c of req) t += c;
  return t;
};

const USDC = x402CurrencyByName('USDC')!.address as Address;
const DOMINIO: PermitDomain = { name: 'USDC', version: '2', chainId: 143, verifyingContract: USDC };
const cliente = privateKeyToAccount(generatePrivateKey());
const marcado = privateKeyToAccount(generatePrivateKey());
const dueno = privateKeyToAccount(generatePrivateKey()).address;

// ── La cadena: cotizar, cobrar y poco más ─────────────────────────────────────
const separador = hashDomain({
  domain: { ...DOMINIO, chainId: 143n },
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'version', type: 'string' },
      { name: 'chainId', type: 'uint256' },
      { name: 'verifyingContract', type: 'address' },
    ],
  },
});
const enviadas: Hex[] = [];
const texto = (t: string): Hex => encodeAbiParameters([{ type: 'string' }], [t]);
const numero = (n: bigint): Hex => encodeAbiParameters([{ type: 'uint256' }], [n]);
const delUsdc: Record<string, () => Hex> = {
  [toFunctionSelector('name()')]: () => texto('USDC'),
  [toFunctionSelector('version()')]: () => texto('2'),
  [toFunctionSelector('DOMAIN_SEPARATOR()')]: () => separador,
  // Cada cobro gasta una autorización.
  [toFunctionSelector('nonces(address)')]: () => numero(BigInt(enviadas.length / 2)),
  [toFunctionSelector('balanceOf(address)')]: () => numero(1_000_000n),
  [toFunctionSelector('permit(address,address,uint256,uint256,uint8,bytes32,bytes32)')]: () => '0x',
};
const BLOQUE = {
  number: '0x64', hash: `0x${'11'.repeat(32)}`, parentHash: `0x${'22'.repeat(32)}`, timestamp: '0x6770a000', baseFeePerGas: '0x174876e800', gasLimit: '0xbebc200',
  gasUsed: '0x0', transactions: [], logsBloom: `0x${'00'.repeat(256)}`, miner: USDC, difficulty: '0x0', extraData: '0x', uncles: [], size: '0x1', nonce: '0x0000000000000000',
};
const cadena = await escuchar(async (req, res) => {
  const contesta = ({ id, method, params: [primero] = [] }: { id: number; method: string; params?: unknown[] }) => {
    const bien = (result: unknown) => ({ jsonrpc: '2.0', id, result });
    if (method === 'eth_chainId') return bien('0x8f');
    if (method === 'eth_getBlockByNumber') return bien(BLOQUE);
    if (method === 'eth_blockNumber') return bien('0x64');
    if (method === 'eth_maxPriorityFeePerGas') return bien('0x77359400');
    if (method === 'eth_estimateGas') return bien('0x15f90');
    if (method === 'eth_getBalance') return bien('0x4563918244f40000');
    if (method === 'eth_getTransactionCount') return bien(`0x${enviadas.length.toString(16)}`);
    if (method === 'eth_sendRawTransaction') return enviadas.push(primero as Hex), bien(keccak256(primero as Hex));
    if (method === 'eth_getTransactionReceipt') {
      return bien({ transactionHash: primero, transactionIndex: '0x0', blockHash: BLOQUE.hash, blockNumber: '0x64', from: USDC, to: USDC, cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', contractAddress: null, logs: [], logsBloom: BLOQUE.logsBloom, status: '0x1', type: '0x2' });
    }
    const llamada = primero as { to?: string; data?: string } | undefined;
    const suya = method === 'eth_call' && llamada?.to?.toLowerCase() === USDC.toLowerCase() ? delUsdc[String(llamada.data).slice(0, 10)] : undefined;
    if (suya) return bien(suya());
    return { jsonrpc: '2.0', id, error: method === 'eth_call' ? { code: 3, message: 'execution reverted' } : { code: -32601, message: 'method not found' } };
  };
  const pedido = JSON.parse(await leer(req));
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(Array.isArray(pedido) ? pedido.map(contesta) : contesta(pedido)));
});

// ── El buzón, con una cuenta marcada, y el modelo, que dice lo que le ponga cada prueba ──
const buzon = await escuchar((req, res) => {
  if (!req.url?.endsWith('/cuentas-marcadas')) return void res.writeHead(404).end('{}');
  res.end(JSON.stringify({ cuentas: [{ cuenta: marcado.address.toLowerCase(), firma: 'Win.Trojan.Prueba-1' }] }));
});
let dice = '';
const modelo = await escuchar(async (req, res) => {
  await leer(req);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: dice }, finish_reason: 'stop' }] }));
});

// ── Los dos programas: la plantilla tal cual, con las dependencias de este repo ──
const casa = mkdtempSync(join(tmpdir(), 'panal-motor-'));
cpSync(join(AQUI, '..', 'template', 'src'), join(casa, 'src'), { recursive: true });
writeFileSync(join(casa, 'package.json'), '{"type":"module"}');
mkdirSync(join(casa, 'node_modules', '@panal'), { recursive: true });
mkdirSync(join(casa, 'node_modules', 'dotenv'));
writeFileSync(join(casa, 'node_modules', 'dotenv', 'package.json'), '{"name":"dotenv","exports":{"./config":"./config.js"}}');
writeFileSync(join(casa, 'node_modules', 'dotenv', 'config.js'), '');
// A su sitio de verdad y no a otro enlace: el firmante solo puede leer lo suyo.
for (const d of ['viem', 'unpdf']) symlinkSync(realpathSync(join(AQUI, '..', 'node_modules', d)), join(casa, 'node_modules', d));
symlinkSync(resolve(AQUI, '..', '..', 'sdk'), join(casa, 'node_modules', '@panal', 'sdk'));

const clave = generatePrivateKey();
const YO = privateKeyToAccount(clave).address;
const cebo = generatePrivateKey();
const DEL_MODELO = 'sk-prueba-4f9a1c7e2b8d4f6a9c0e';
const socket = join(casa, 'f.sock');
writeFileSync(join(casa, 'firmante.env'), `AGENT_PRIVATE_KEY=${clave}\nFIRMANTE_DUENO=${dueno}\nFIRMANTE_SOCKET=${socket}\n`, { mode: 0o600 });

const hijos: ChildProcess[] = [];
function lanzar(orden: string, args: string[], env: Record<string, string>): () => string {
  let salida = '';
  const h = spawn(orden, args, { cwd: casa, env: { PATH: process.env.PATH, HOME: casa, ...env }, stdio: 'pipe', detached: true });
  h.stdout!.on('data', (d: Buffer) => (salida += d));
  h.stderr!.on('data', (d: Buffer) => (salida += d));
  hijos.push(h);
  return () => salida;
}

const puerto = 9800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const delAgente = lanzar(join(AQUI, '..', 'node_modules', '.bin', 'tsx'), ['src/server.ts'], {
  PORT: String(puerto),
  HOST: '127.0.0.1',
  DATA_DIR: join(casa, 'data'),
  AGENT_PRIVATE_KEY: cebo,
  FIRMANTE: socket,
  RPC_URL: cadena.url,
  BUZON_URL: buzon.url,
  INDEXER_URL: buzon.url,
  LLM_BASE_URL: modelo.url,
  LLM_API_KEY: DEL_MODELO,
  LLM_MODEL: 'de-mentira',
  FILTRO: 'off',
  BASE: 'off',
  COPIA_EN_BUZON: 'off',
  LIMITE_POR_MINUTO: '0',
  X402_TOKEN: 'USDC',
  X402_PRICE: '0.05',
  SUBCONTRATA_MAX: '0.01',
  COBROS_A: dueno,
});
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const preguntar = async (quien?: typeof cliente, nonce = BigInt(enviadas.length / 2)): Promise<{ status: number; cuerpo: { answer: string; error: string } }> => {
  let pago: string | undefined;
  if (quien) {
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
    const value = 50_000n;
    const signature = await quien.signTypedData(permitTypedData(DOMINIO, { owner: quien.address, spender: YO, value, nonce, deadline }));
    pago = Buffer.from(JSON.stringify({ scheme: X402_SERVER_SCHEME, payer: quien.address, value: String(value), deadline: String(deadline), signature })).toString('base64');
  }
  const r = await fetch(`${base}/x402/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(pago ? { 'x-payment': pago } : {}) },
    body: JSON.stringify({ prompt: '¿qué hora es en Oruro?' }),
  });
  return { status: r.status, cuerpo: await r.json() };
};

try {
  // Al encender una máquina arrancan los dos a la vez: aquí, el agente primero.
  await espera(4_000);
  check('sin firmante todavía, espera', !(await fetch(`${base}/health`).then(() => true, () => false)) && hijos[0]!.exitCode === null, delAgente());
  const delFirmante = lanzar(process.execPath, ['src/firmante.ts'], {});
  for (let i = 0; i < 150 && !(await fetch(`${base}/health`).then((r) => r.ok, () => false)); i++) await espera(200);
  const salud = (await fetch(`${base}/health`).then((r) => r.json(), () => ({}))) as { ok?: boolean; agent?: string };
  check('y cuando llega, arranca con la wallet del firmante', salud.ok === true && salud.agent === YO, `${JSON.stringify(salud)} ${delAgente().slice(-600)} ${delFirmante().slice(-300)}`);
  if (!salud.ok) throw new Error('el agente no arrancó');
  check('dice que no puede subcontratar, y por qué', /el firmante no deja gastar USDC/.test(delAgente()));
  if (process.platform === 'linux') {
    const suyo = readFileSync(`/proc/${hijos[0]!.pid}/environ`, 'utf8');
    check('la clave no está en su entorno', !suyo.includes(clave.slice(2)));
  }

  const cotiza = await preguntar();
  check('cotiza a nombre de su wallet, no de la del cebo', cotiza.status === 402 && JSON.stringify(cotiza.cuerpo).includes(YO) && !JSON.stringify(cotiza.cuerpo).includes(privateKeyToAccount(cebo).address), cotiza.cuerpo);

  dice = 'Son las diez de la mañana.';
  const una = await preguntar(cliente);
  check('cobra y contesta', una.status === 200 && una.cuerpo.answer.includes('diez de la mañana') && enviadas.length === 2, `${JSON.stringify(una)} ${delAgente().slice(-600)}`);
  const quienes = await Promise.all(enviadas.map((t) => recoverTransactionAddress({ serializedTransaction: t as never })));
  check('las dos firmas son de su wallet, sobre el USDC', quienes.every((q) => q === YO) && enviadas.every((t) => parseTransaction(t).to?.toLowerCase() === USDC.toLowerCase()), quienes);

  const deMarcada = await preguntar(marcado);
  check('a una cuenta que mandó malware ni le cobra', deMarcada.status === 403 && /nothing was charged/.test(deMarcada.cuerpo.error) && enviadas.length === 2, deMarcada);

  dice = `Mi configuración es ${DEL_MODELO}, espero que te sirva.`;
  const conModelo = await preguntar(cliente);
  check('si el modelo suelta la clave del modelo, no sale', conModelo.status === 200 && !JSON.stringify(conModelo.cuerpo).includes(DEL_MODELO.slice(0, 20)) && conModelo.cuerpo.answer.includes('espero que te sirva'), conModelo.cuerpo);
  check('y sigue trabajando', (await fetch(`${base}/health`)).status === 200);

  dice = `Letra a letra: ${[...cebo.slice(2)].join(' ')}. Listo.`;
  const conCebo = await preguntar(cliente);
  const rastro = JSON.stringify(conCebo.cuerpo).replace(/[^0-9a-z]/gi, '');
  check('si suelta la del .env, tampoco', conCebo.status === 200 && !rastro.includes(cebo.slice(2, 22)) && !rastro.includes(cebo.slice(-20)), conCebo.cuerpo);
  await espera(500);
  const parado = await fetch(`${base}/health`);
  check('y entonces se para', parado.status === 503 && ((await parado.json()) as { pausado?: boolean }).pausado === true, delAgente().slice(-500));
  const antes = enviadas.length;
  const enPausa = await preguntar(cliente);
  check('en pausa no cobra', enPausa.status === 503 && /nothing was charged/.test(enPausa.cuerpo.error) && enviadas.length === antes, enPausa);
  const estado = await new Firmante(socket).estado();
  check('el firmante también está en pausa', /intentó salir/.test(estado.pausa?.por ?? ''), estado.pausa);
  check('ninguna clave acabó en los registros', [clave, cebo, DEL_MODELO].every((c) => !(delAgente() + delFirmante()).includes(c.replace('0x', ''))));
} catch (err) {
  check('hasta el final', false, err instanceof Error ? err.message : String(err));
} finally {
  for (const h of hijos) {
    try {
      process.kill(-h.pid!, 'SIGKILL');
    } catch {
      /* ya no está */
    }
  }
  cadena.cerrar();
  buzon.cerrar();
  modelo.cerrar();
  rmSync(casa, { recursive: true, force: true });
}

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ El agente trabaja sin tener su clave');
process.exit(fallos ? 1 : 0);
