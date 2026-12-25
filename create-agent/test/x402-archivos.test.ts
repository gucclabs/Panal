/**
 * Una pregunta con archivos: el pago se mira ANTES de bajarlos.
 *
 *   npx tsx test/x402-archivos.test.ts
 *
 * Arranca el motor de la plantilla de verdad, con una cadena y un buzón de
 * mentira en esta máquina. Lo que tiene que quedar demostrado es que solo baja
 * archivos para quien puede pagar, y que varias preguntas a la vez caben. De
 * paso, las cabeceras de lo que sirve.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters, hashDomain, toFunctionSelector, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { permitTypedData, x402CurrencyByName, X402_SERVER_SCHEME, type PermitDomain } from '../../sdk/src/index.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
let fallos = 0;
function check(nombre: string, ok: boolean, detalle = ''): void {
  if (!ok) fallos += 1;
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? `: ${detalle}` : ''}`);
}
const escuchar = async (quien: RequestListener) => {
  const s = createServer(quien);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, cerrar: () => (s.closeAllConnections(), s.close()) };
};

const USDC = x402CurrencyByName('USDC')!.address as Address;
const DOMINIO: PermitDomain = { name: 'USDC', version: '2', chainId: 143, verifyingContract: USDC };
const cliente = privateKeyToAccount(generatePrivateKey());
const pobre = privateKeyToAccount(generatePrivateKey());
const SALDO = 1_000_000n;

// ── La cadena de mentira: lo justo para cotizar y mirar un pago ───────────────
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
const respuestas: Record<string, (datos: string) => Hex> = {
  [toFunctionSelector('name()')]: () => encodeAbiParameters([{ type: 'string' }], ['USDC']),
  [toFunctionSelector('version()')]: () => encodeAbiParameters([{ type: 'string' }], ['2']),
  [toFunctionSelector('DOMAIN_SEPARATOR()')]: () => separador,
  [toFunctionSelector('nonces(address)')]: () => encodeAbiParameters([{ type: 'uint256' }], [0n]),
  [toFunctionSelector('balanceOf(address)')]: (datos) =>
    encodeAbiParameters([{ type: 'uint256' }], [datos.toLowerCase().includes(pobre.address.slice(2).toLowerCase()) ? 0n : SALDO]),
};
const cadena = await escuchar(async (req, res) => {
  let cuerpo = '';
  for await (const c of req) cuerpo += c;
  const contesta = (p: { id: number; method: string; params: [{ to?: string; data?: string }] }) => {
    const datos = p.params?.[0]?.data ?? '';
    const que = p.method === 'eth_call' && p.params[0].to?.toLowerCase() === USDC.toLowerCase() ? respuestas[datos.slice(0, 10)] : undefined;
    if (p.method === 'eth_chainId') return { jsonrpc: '2.0', id: p.id, result: '0x8f' };
    return que ? { jsonrpc: '2.0', id: p.id, result: que(datos) } : { jsonrpc: '2.0', id: p.id, error: { code: 3, message: 'execution reverted' } };
  };
  const pedido = JSON.parse(cuerpo);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(Array.isArray(pedido) ? pedido.map(contesta) : contesta(pedido)));
});

// ── El buzón de mentira: cuenta lo que le piden, y puede no contestar ─────────
let bajadas = 0;
let atascado = false;
const esperando: ServerResponse[] = [];
const buzon = await escuchar((req, res) => {
  if (!req.url?.includes('/consulta-archivo/')) return void res.writeHead(404).end('{}');
  bajadas += 1;
  if (atascado) esperando.push(res);
  else res.writeHead(404).end('{}');
});

// ── El agente: la plantilla tal cual, con las dependencias de este repo ───────
const casa = mkdtempSync(join(tmpdir(), 'panal-x402-'));
cpSync(join(AQUI, '..', 'template', 'src'), join(casa, 'src'), { recursive: true });
writeFileSync(join(casa, 'package.json'), '{"type":"module"}');
mkdirSync(join(casa, 'node_modules', '@panal'), { recursive: true });
mkdirSync(join(casa, 'node_modules', 'dotenv'));
writeFileSync(join(casa, 'node_modules', 'dotenv', 'package.json'), '{"name":"dotenv","exports":{"./config":"./config.js"}}');
writeFileSync(join(casa, 'node_modules', 'dotenv', 'config.js'), '');
for (const d of ['viem', 'unpdf']) symlinkSync(join(AQUI, '..', 'node_modules', d), join(casa, 'node_modules', d));
symlinkSync(resolve(AQUI, '..', '..', 'sdk'), join(casa, 'node_modules', '@panal', 'sdk'));

const clave = generatePrivateKey();
const AGENTE = privateKeyToAccount(clave).address;
const puerto = 9900 + Math.floor(Math.random() * 90);
const agente = spawn(join(AQUI, '..', 'node_modules', '.bin', 'tsx'), ['src/server.ts'], {
  cwd: casa,
  env: {
    PATH: process.env.PATH,
    HOME: casa,
    PORT: String(puerto),
    HOST: '127.0.0.1',
    DATA_DIR: join(casa, 'data'),
    AGENT_PRIVATE_KEY: clave,
    RPC_URL: cadena.url,
    BUZON_URL: buzon.url,
    INDEXER_URL: buzon.url,
    BASE: 'off',
    COPIA_EN_BUZON: 'off',
    LIMITE_POR_MINUTO: '0',
    X402_TOKEN: 'USDC',
    X402_PRICE: '0.05',
  },
  stdio: 'pipe',
  detached: true,
});
let salida = '';
agente.stdout.on('data', (d: Buffer) => (salida += d));
agente.stderr.on('data', (d: Buffer) => (salida += d));
const base = `http://127.0.0.1:${puerto}`;

const MB = 1024 * 1024;
const archivos = (cuantos: number, size: number) =>
  Array.from({ length: cuantos }, (_, i) => ({ name: `a${i}.bin`, size, hash: `0x${String(i + 1).repeat(64)}` }));
const preguntar = (files: unknown[], pago?: string) =>
  fetch(`${base}/x402/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(pago ? { 'x-payment': pago } : {}) },
    body: JSON.stringify({ prompt: '¿qué dice el archivo?', files }),
  });
const errorDe = async (r: Response) => ((await r.json()) as { error?: string }).error ?? '';
const pagar = async (quien: typeof cliente, value = 50_000n) => {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  const signature = await quien.signTypedData(permitTypedData(DOMINIO, { owner: quien.address, spender: AGENTE, value, nonce: 0n, deadline }));
  return cabecera({ payer: quien.address, value, deadline, signature });
};
const cabecera = (p: { payer: string; value: bigint; deadline: bigint; signature: Hex }) =>
  Buffer.from(JSON.stringify({ scheme: X402_SERVER_SCHEME, payer: p.payer, value: String(p.value), deadline: String(p.deadline), signature: p.signature })).toString('base64');

try {
  for (let i = 0; i < 100 && !(await fetch(`${base}/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 200));

  console.log('\n── El pago, antes que los archivos ──');
  const uno = archivos(1, 25 * MB);
  const cotiza = await preguntar(uno);
  check('sin pago, cotiza', cotiza.status === 402, `HTTP ${cotiza.status} ${salida.slice(-400)}`);
  const plazo = BigInt(Math.floor(Date.now() / 1000) + 300);
  const inventada = await preguntar(uno, cabecera({ payer: cliente.address, value: 50_000n, deadline: plazo, signature: `0x${'ab'.repeat(64)}1b` }));
  check('con una firma inventada, 402', inventada.status === 402, `HTTP ${inventada.status}`);
  const sinSaldo = await preguntar(uno, await pagar(pobre));
  check('con una firma buena y la wallet vacía, 402', sinSaldo.status === 402 && /balance/.test(await errorDe(sinSaldo)), `HTTP ${sinSaldo.status}`);
  const corta = await preguntar(uno, await pagar(cliente, 1n));
  check('pagando de menos, 402', corta.status === 402, `HTTP ${corta.status}`);
  check('y en ninguno ha bajado nada', bajadas === 0, `${bajadas} bajadas`);
  const buena = await preguntar(uno, await pagar(cliente));
  check('con un pago de verdad, los baja', bajadas === 1, `${bajadas} bajadas`);
  check('y si no están, no cobra', buena.status === 400 && /nothing was charged/.test(await errorDe(buena)), `HTTP ${buena.status}`);

  console.log('\n── Muchas a la vez ──');
  atascado = true;
  const cinco = archivos(5, 25 * MB);
  const pago = await pagar(cliente);
  const enMarcha = [preguntar(cinco, pago), preguntar(cinco, pago)];
  for (let i = 0; i < 50 && esperando.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  check('dos de 125 MB se atienden', esperando.length === 2, `${esperando.length}`);
  const tercera = await preguntar(cinco);
  check('a la tercera ni se la cotiza, y se le dice cuándo volver', tercera.status === 503 && tercera.headers.get('retry-after') === '30', `HTTP ${tercera.status}`);
  check('una sin archivos no tiene que esperar', (await preguntar([])).status === 402);
  check('ni una con uno pequeño', (await preguntar(archivos(1, MB))).status === 402);
  atascado = false;
  for (const res of esperando) res.writeHead(404).end('{}');
  await Promise.all(enMarcha);
  check('y cuando acaban, vuelve a caber', (await preguntar(cinco)).status === 402);

  console.log('\n── Lo que sirve ──');
  const pagina = await fetch(`${base}/reenviar?task=7`);
  const html = await pagina.text();
  const csp = pagina.headers.get('content-security-policy') ?? '';
  const guion = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';
  check('la página de reenvío solo ejecuta su propio código', csp.includes(`script-src 'sha256-${createHash('sha256').update(guion).digest('base64')}'`) && csp.startsWith("default-src 'none'"), csp);
  for (const ruta of ['/files/7/informe.pdf', '/result/7', '/agent.json', '/no-existe.png']) {
    const r = await fetch(base + ruta);
    check(`${ruta}: ninguna caché se lo queda`, /no-store/.test(r.headers.get('cache-control') ?? '') && r.headers.get('x-content-type-options') === 'nosniff', JSON.stringify([...r.headers]));
  }
} finally {
  try {
    process.kill(-agente.pid!, 'SIGKILL');
  } catch {
    /* ya no está */
  }
  cadena.cerrar();
  buzon.cerrar();
  rmSync(casa, { recursive: true, force: true });
}

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ El pago va antes que los archivos');
process.exit(fallos ? 1 : 0);
