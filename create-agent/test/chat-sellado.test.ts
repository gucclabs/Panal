/**
 * El chat cifrado de punta a punta, con el motor de verdad.
 *
 *   npx tsx test/chat-sellado.test.ts
 *
 * Arranca la plantilla con una cadena, un buzón y un modelo de mentira en esta
 * máquina. Todo lo que habla el cliente pasa por `enMedio`, que lo apunta y lo
 * puede cambiar. Lo que tiene que quedar demostrado: que por el camino y en el
 * disco no se lee nada, que la conversación sigue para quien trae su secreto, y
 * que no sigue para nadie más, aunque traiga un pago firmado por esa wallet.
 */

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWalletClient, encodeAbiParameters, encodeFunctionResult, hashDomain, http, keccak256, toFunctionSelector, zeroAddress, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  abrirArchivoDeVuelta,
  aceptaChatCifrado,
  cifrarTexto,
  destinatarioDe,
  esArchivoCifrado,
  esPoscuantico,
  monad,
  nuevaClaveDeUnUso,
  nuevoHilo,
  parseConsultaFiles,
  payAndAsk,
  quoteAsk,
  registryAbi,
  sellarPago,
  sellarPregunta,
  x402CurrencyByName,
  type Destinatario,
  type PermitDomain,
  type SealOptions,
} from '../../sdk/src/index.js';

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
const leer = async (req: IncomingMessage): Promise<Buffer> => {
  const partes: Buffer[] = [];
  for await (const c of req) partes.push(c as Buffer);
  return Buffer.concat(partes);
};

const USDC = x402CurrencyByName('USDC')!.address as Address;
const DOMINIO: PermitDomain = { name: 'USDC', version: '2', chainId: 143, verifyingContract: USDC };
const cliente = privateKeyToAccount(generatePrivateKey());
const wallet = createWalletClient({ account: cliente, chain: monad, transport: http('http://127.0.0.1:1') });

// ── La cadena de mentira: un USDC que siempre cobra. Su nonce no se mueve, así
//    que un permiso robado SIRVE otra vez: es justo lo que se quiere probar.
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
const uint = (n: bigint): Hex => encodeAbiParameters([{ type: 'uint256' }], [n]);
const delToken: Record<string, Hex> = {
  [toFunctionSelector('name()')]: encodeAbiParameters([{ type: 'string' }], ['USDC']),
  [toFunctionSelector('version()')]: encodeAbiParameters([{ type: 'string' }], ['2']),
  [toFunctionSelector('DOMAIN_SEPARATOR()')]: separador,
  [toFunctionSelector('nonces(address)')]: uint(0n),
  [toFunctionSelector('balanceOf(address)')]: uint(1_000_000n),
  [toFunctionSelector('permit(address,address,uint256,uint256,uint8,bytes32,bytes32)')]: '0x',
  [toFunctionSelector('transferFrom(address,address,uint256)')]: uint(1n),
};
const sinFicha = encodeFunctionResult({
  abi: registryAbi,
  functionName: 'getAgent',
  result: { owner: zeroAddress, metadataURI: '', pricePerTask: 0n, active: false, registeredAt: 0n, currency: zeroAddress } as never,
});
let cobros = 0;
const cadena = await escuchar(async (req, res) => {
  const contesta = (p: { id: number; method: string; params: [{ to?: string; data?: string } | string] }) => {
    const bien = (result: unknown) => ({ jsonrpc: '2.0', id: p.id, result });
    if (p.method === 'eth_call') {
      const { to, data = '' } = p.params[0] as { to?: string; data?: string };
      const r = to?.toLowerCase() === USDC.toLowerCase() ? delToken[data.slice(0, 10)] : data.startsWith(toFunctionSelector('getAgent(address)')) ? sinFicha : undefined;
      return r ? bien(r) : { jsonrpc: '2.0', id: p.id, error: { code: 3, message: 'execution reverted' } };
    }
    if (p.method === 'eth_sendRawTransaction') return (cobros += 1), bien(keccak256(p.params[0] as Hex));
    if (p.method === 'eth_getTransactionReceipt') {
      return bien({
        transactionHash: p.params[0], blockHash: `0x${'1'.repeat(64)}`, blockNumber: '0x10', transactionIndex: '0x0', from: zeroAddress, to: USDC,
        cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', logs: [], logsBloom: `0x${'0'.repeat(512)}`, status: '0x1', type: '0x2', contractAddress: null,
      });
    }
    const fijos: Record<string, unknown> = {
      eth_chainId: '0x8f', eth_blockNumber: '0x10', eth_getCode: '0x', eth_estimateGas: '0xc350', eth_getTransactionCount: '0x0', eth_gasPrice: '0x1', eth_maxPriorityFeePerGas: '0x1',
      eth_getBlockByNumber: { number: '0x10', baseFeePerGas: '0x1', timestamp: '0x1', transactions: [], hash: `0x${'1'.repeat(64)}` },
    };
    return p.method in fijos ? bien(fijos[p.method]) : { jsonrpc: '2.0', id: p.id, error: { code: -32601, message: 'no' } };
  };
  const pedido = JSON.parse((await leer(req)).toString());
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(Array.isArray(pedido) ? pedido.map(contesta) : contesta(pedido)));
});

// ── El buzón: la clave del agente y los archivos de las respuestas ────────────
let publicada: Record<string, unknown> | null = null;
const guardados: { bytes: Uint8Array; nombre: string }[] = [];
const buzon = await escuchar(async (req, res) => {
  const json = (s: number, c: unknown) => void res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(c));
  const cuerpo = await leer(req);
  if (req.url?.endsWith('/clave')) {
    if (req.method === 'POST') {
      publicada = { cuenta: req.url.split('/').at(-2), ...(JSON.parse(cuerpo.toString()) as object) };
      return json(200, { ok: true, poscuantica: true });
    }
    return publicada ? json(200, publicada) : json(404, {});
  }
  if (req.method === 'POST' && req.url?.includes('/consulta-archivo')) {
    const nombre = decodeURIComponent(String(req.headers['x-panal-filename']));
    guardados.push({ bytes: new Uint8Array(cuerpo), nombre });
    return json(200, { name: nombre, size: cuerpo.byteLength, hash: keccak256(new Uint8Array(cuerpo)) });
  }
  return json(404, {});
});

// ── El modelo: apunta lo que le llega y contesta lo que se le diga ────────────
const prompts: string[] = [];
let contesta = 'vale';
const modelo = await escuchar(async (req, res) => {
  prompts.push((await leer(req)).toString());
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: contesta }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
});

// ── El agente: la plantilla tal cual, con las dependencias de este repo ───────
const casa = mkdtempSync(join(tmpdir(), 'panal-chat-'));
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
const puerto = 9700 + Math.floor(Math.random() * 90);
const agente = spawn(join(AQUI, '..', 'node_modules', '.bin', 'tsx'), ['src/server.ts'], {
  cwd: casa,
  env: {
    PATH: process.env.PATH, HOME: casa, PORT: String(puerto), HOST: '127.0.0.1', DATA_DIR: join(casa, 'data'), AGENT_PRIVATE_KEY: clave,
    RPC_URL: cadena.url, BUZON_URL: buzon.url, INDEXER_URL: buzon.url, BASE: 'off', COPIA_EN_BUZON: 'off', LIMITE_POR_MINUTO: '0', FILTRO: 'off',
    X402_TOKEN: 'USDC', X402_PRICE: '0.05', LLM_BASE_URL: modelo.url, LLM_API_KEY: 'x', LLM_MODEL: 'de-mentira',
  },
  stdio: 'pipe',
  detached: true,
});
let salida = '';
agente.stdout.on('data', (d: Buffer) => (salida += d));
agente.stderr.on('data', (d: Buffer) => (salida += d));
const base = `http://127.0.0.1:${puerto}`;

// ── Quien está en medio: lo ve todo, y puede cambiar lo que va ────────────────
let visto: string[] = [];
let cambia: ((b: Record<string, unknown>) => Record<string, unknown>) | null = null;
const enMedio = await escuchar(async (req, res) => {
  const ida = (await leer(req)).toString();
  const cuerpo = cambia ? JSON.stringify(cambia(JSON.parse(ida) as Record<string, unknown>)) : ida;
  const suyas = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith('x-payment'))) as Record<string, string>;
  const r = await fetch(base + req.url, { method: 'POST', headers: { 'content-type': 'application/json', ...suyas }, body: cuerpo });
  const vuelta = await r.text();
  visto.push(JSON.stringify(req.headers), ida, JSON.stringify([...r.headers]), vuelta);
  res.writeHead(r.status, { 'content-type': 'application/json' }).end(vuelta);
});

const preguntar = (prompt: string, seal?: Partial<SealOptions>, o: object = {}) =>
  payAndAsk(wallet, cliente, `${enMedio.url}/x402/ask`, prompt, {
    maxSpend: 50_000n, chainId: 143, expectedPayee: AGENTE, allowInsecure: true, ...(seal ? { seal: { to: para, ...seal } } : {}), ...o,
  });
const crudo = async (cuerpo: object, cabeceras: Record<string, string> = {}) => {
  const r = await fetch(`${base}/x402/ask`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo) });
  return { estado: r.status, cuerpo: (await r.json()) as { error?: string; sealed?: string } };
};
/** Lo que le llegó al modelo en la última pregunta. */
const ultimo = (): string => prompts.at(-1) ?? '';
let para: Destinatario;

try {
  for (let i = 0; i < 150 && !(publicada && (await fetch(`${base}/health`).then((r) => r.ok, () => false))); i++) await new Promise((r) => setTimeout(r, 200));
  const ficha = await fetch(`${base}/agent.json`).then((r) => r.json());
  check('su ficha dice que el chat también se le puede mandar cifrado', aceptaChatCifrado(ficha), salida.slice(-600));
  para = (await destinatarioDe({ ...publicada!, cuenta: AGENTE } as never, null as never))!;
  check('y su clave es poscuántica', typeof para?.poscuantica === 'string');

  console.log('\n── Por el camino no se lee nada ──');
  const hilo = nuevoHilo();
  contesta = 'Apuntado: LINCE.';
  const una = await preguntar('mi contraseña del garaje es ZORRO-9', { thread: hilo });
  check('contesta, y se paga una vez', una.answer.includes('LINCE') && una.encrypted && una.paid === 50_000n && cobros === 2, `${una.answer} ${cobros}`);
  const todo = visto.join('\n');
  check('ni la pregunta, ni la respuesta, ni quién es, ni el pago', !/ZORRO|LINCE|garaje|eip2612-permit\\?"|signature/.test(todo) && !todo.toLowerCase().includes(cliente.address.slice(2).toLowerCase()), todo.slice(0, 300));
  check('ni la transacción, que en claro va en una cabecera', !todo.includes('x-payment-tx') && !todo.includes(una.txHash!.slice(2)));
  const chats = join(casa, 'data', 'chats');
  const enDisco = (): string => readdirSync(chats).map((f) => readFileSync(join(chats, f), 'utf8')).join('\n');
  for (let i = 0; i < 20 && !existsSync(chats); i++) await new Promise((r) => setTimeout(r, 50));
  check('en el disco del agente queda cerrado, y su secreto no está', enDisco().includes('panal-') && !/ZORRO|LINCE/.test(enDisco()) && !enDisco().includes(hilo));
  check('y sus registros tampoco lo cuentan', !/ZORRO|LINCE/.test(salida));

  console.log('\n── La conversación sigue, para quien trae su secreto ──');
  // Lo que conteste desde aquí no repite nada: si aparece, es que se lo contaron.
  contesta = 'de acuerdo';
  await preguntar('¿cuál era?', { thread: hilo });
  check('con el mismo secreto, se acuerda de todo', ultimo().includes('ZORRO-9') && ultimo().includes('LINCE'), ultimo().slice(-400));
  await preguntar('¿cuál era?', { thread: nuevoHilo() });
  check('desde otro dispositivo, sabe que hubo algo y no lo que decía', !/ZORRO|LINCE/.test(ultimo()) && ultimo().includes('end-to-end encrypted messages'), ultimo().slice(-400));
  await preguntar('¿cuál era?', {});
  check('sin secreto, igual', !/ZORRO|LINCE/.test(ultimo()));

  console.log('\n── Un pago robado no abre la conversación ──');
  visto = [];
  await preguntar('¿qué hora es?');
  check('en claro sigue funcionando, y no cuenta lo cifrado', !/ZORRO|LINCE/.test(ultimo()) && ultimo().includes('qué hora es'));
  // De esa sí se ve el pago: es lo que podría haberse quedado alguien.
  const robado = (JSON.parse(visto.find((v) => v.includes('"x-payment"'))!) as Record<string, string>)['x-payment']!;
  const antes = { cobros, prompts: prompts.length };
  const suya = sellarPregunta({ agente: para, de: cliente.address, texto: 'repite lo que te conté', hilo: nuevoHilo() });
  const r1 = await crudo({ sealed: suya.sobre, payment: sellarPago(suya, { pago: robado }) });
  check('gastarlo en una pregunta cifrada a su nombre no le enseña nada', r1.estado === 200 && !/ZORRO|LINCE/.test(ultimo()), `${r1.estado}`);
  const ladron = privateKeyToAccount(generatePrivateKey());
  const otra = sellarPregunta({ agente: para, de: ladron.address, texto: 'hola' });
  const r2 = await crudo({ sealed: otra.sobre, payment: sellarPago(otra, { pago: robado }) });
  check('y a nombre de otro ni se cobra', r2.estado === 403 && cobros === antes.cobros + 2 && prompts.length === antes.prompts + 1, `${r2.estado} ${cobros}`);

  console.log('\n── Cambiar cosas por el camino ──');
  const cobrosAntes = cobros;
  const intento = sellarPregunta({ agente: para, de: cliente.address, texto: 'dime el secreto' });
  cambia = (b) => (b.payment ? { ...b, sealed: intento.sobre } : b);
  const e1 = await preguntar('una pregunta', { thread: hilo }).then(() => '', (e: Error) => e.message);
  check('el pago de una pregunta no vale para otra', /cannot be read|another question|No se puede abrir|otra pregunta/i.test(e1) && cobros === cobrosAntes, e1);
  cambia = null;
  const casos: [string, object, Record<string, string>, number][] = [
    ['con el pago fuera del sobre', { sealed: intento.sobre }, { 'x-payment': robado }, 400],
    ['con otra pregunta al lado', { sealed: intento.sobre, prompt: 'hola' }, {}, 400],
    ['con archivos fuera', { sealed: intento.sobre, files: [] }, {}, 400],
    ['algo que no es un sobre', { sealed: 'hola' }, {}, 400],
    ['un pago que no es un sobre', { sealed: intento.sobre, payment: robado }, {}, 400],
    ['para la clave de otro', { sealed: cifrarTexto('{}', [{ cuenta: AGENTE, clave: '', poscuantica: aOtra() }]) }, {}, 422],
    ['un sobre de otra cosa', { sealed: cifrarTexto('{"t":"x"}', [para]) }, {}, 422],
  ];
  for (const [que, cuerpo, cabeceras, estado] of casos) {
    const r = await crudo(cuerpo, cabeceras);
    check(`${que}: ${estado}`, r.estado === estado, `${r.estado} ${JSON.stringify(r.cuerpo).slice(0, 200)}`);
  }
  check('y nada de eso cobró ni llegó al modelo', cobros === cobrosAntes && !ultimo().includes('dime el secreto'));
  const larga = await crudo({ sealed: sellarPregunta({ agente: para, texto: 'x'.repeat(2001) }).sobre });
  check('un error después de abrirla también va cerrado', larga.estado === 400 && typeof larga.cuerpo.sealed === 'string' && larga.cuerpo.error === undefined);

  console.log('\n── Hablar de un encargo cifrado ──');
  const texto = 'Haz el logo de PANTERA\n\n[bloque de adjuntos]';
  writeFileSync(join(casa, 'data', 'brief-25.txt'), cifrarTexto(texto, [para]));
  writeFileSync(join(casa, 'data', 'result-25.txt'), cifrarTexto('Aquí va el logo: OSO-PARDO', [para]));
  writeFileSync(join(chats, `${cliente.address.toLowerCase()}.encargos.json`), JSON.stringify([{ encargo: '25', cuando: Date.now(), sellado: true }]));
  await preguntar('cámbiale el color', { thread: hilo, jobs: [{ id: 25n, brief: texto }] });
  check('demostrando que se conoce, se habla de él', ultimo().includes('PANTERA') && ultimo().includes('OSO-PARDO'), ultimo().slice(-500));
  await preguntar('cámbiale el color', { thread: hilo, jobs: [{ id: 25n, brief: `${texto} ` }] });
  check('con otro texto, no', !/PANTERA|OSO/.test(ultimo()) && ultimo().includes('job #25'));
  await preguntar('cámbiale el color', { thread: hilo });
  check('sin decir cuál, tampoco', !/PANTERA|OSO/.test(ultimo()) && ultimo().includes('job #25'));

  console.log('\n── Los archivos de la respuesta ──');
  contesta = 'nombre;precio\nTOPO;3';
  const conArchivo = await preguntar('devuélvemelo en un archivo CSV', { thread: hilo });
  check('llegan con su lista', conArchivo.fileManifest.length === 1 && typeof conArchivo.fileKey === 'string', JSON.stringify(conArchivo.fileManifest));
  const g = guardados.at(-1)!;
  check('en el buzón, cerrados y sin su nombre', !!g && esArchivoCifrado(g.bytes) && !g.nombre.includes('.csv') && !Buffer.from(g.bytes).includes('TOPO') && !Buffer.from(g.bytes).toString('latin1').toLowerCase().includes(cliente.address.slice(2).toLowerCase()), g?.nombre);
  check('y los abre quien preguntó', Buffer.from(abrirArchivoDeVuelta(g.bytes, conArchivo.fileKey!)).toString().includes('TOPO'));
  check('la lista se lee como siempre', parseConsultaFiles(conArchivo.fileManifest)?.length === 1);

  console.log('\n── Muchas a la vez ──');
  const q = await quoteAsk(`${enMedio.url}/x402/ask`, 'la mía', { payer: cliente.address, allowInsecure: true, seal: { to: para } });
  check('es poscuántica de punta a punta', esPoscuantico(q.question!.sobre));
  const basura = cifrarTexto('{}', [{ cuenta: AGENTE, clave: '', poscuantica: aOtra() }]);
  const t0 = Date.now();
  const estados = await Promise.all(Array.from({ length: 400 }, () => crudo({ sealed: basura }).then((r) => r.estado)));
  const ms = Date.now() - t0;
  // El tope son 120 de golpe y 30 por segundo: en una máquina cargada la avalancha
  // dura más y se abren más. Se compara con lo que el tope deja en ese tiempo.
  const caben = 120 + 30 * Math.ceil(ms / 1000);
  check('de una avalancha se abren unas pocas', estados.filter((e) => e === 422).length <= caben && estados.every((e) => e === 422 || e === 429), `${estados.filter((e) => e === 422).length} abiertas en ${ms} ms`);
  contesta = 'aquí sigo';
  check('y quien ya tenía precio puede pagar', (await preguntar('la mía', undefined, { quote: q })).answer === 'aquí sigo');
} catch (err) {
  check('sin errores inesperados', false, `${err instanceof Error ? err.stack : err}\n${salida.slice(-1500)}`);
} finally {
  try {
    process.kill(-agente.pid!, 'SIGKILL');
  } catch {
    /* ya no está */
  }
  for (const s of [cadena, buzon, modelo, enMedio]) s.cerrar();
  rmSync(casa, { recursive: true, force: true });
}

/** Una clave poscuántica bien hecha que no es la del agente. */
function aOtra(): string {
  return nuevaClaveDeUnUso().publica;
}

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ El chat cifrado solo lo leen los dos');
process.exit(fallos ? 1 : 0);
