/**
 * El chat con un agente, cifrado de punta a punta.
 *
 *   npx tsx test/chat-cifrado.test.ts
 *
 * El agente es un servidor local que hace lo que el motor: abre la pregunta,
 * cotiza (con el regalo, que se firma y no toca la cadena), comprueba el pago y
 * contesta. Todo pasa por `enMedio`, que apunta lo que ve y puede cambiarlo: lo
 * que importa aquí es lo que NO consigue.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { createWalletClient, http, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  GiftReplayGuard,
  PanalClient,
  X402Error,
  abrirArchivoDeVuelta,
  abrirVuelta,
  buildGiftAccept,
  cifrarArchivo,
  claveDesdeFirma,
  descifrarTexto,
  destinatarioDeVuelta,
  esHilo,
  esPoscuantico,
  hiloDeClave,
  leerPago,
  leerPregunta,
  mensajeParaDerivarClave,
  mensajeParaPublicarClaves,
  monad,
  newQuoteSecret,
  nuevaSemillaPoscuantica,
  nuevoHilo,
  parseGiftHeader,
  payAndAsk,
  pruebaDeEncargo,
  quoteAsk,
  resourceId,
  sellarPago,
  sellarPregunta,
  sellarVuelta,
  verifyGift,
  x402CurrencyByName,
  type ClaveDeCifrado,
  type Destinatario,
  type PreguntaAbierta,
  type SealOptions,
} from '../src/index.js';

const agente = privateKeyToAccount(generatePrivateKey());
const cliente = privateKeyToAccount(generatePrivateKey());
const wallet = createWalletClient({ account: cliente, chain: monad, transport: http('http://127.0.0.1:1') });
const secreto = newQuoteSecret();
const USDC = x402CurrencyByName('USDC')!;
const PREGUNTA = 'mi diagnóstico es secreto-42, ¿qué hago?';
const RESPUESTA = 'reposo-77 y agua';

let suya: ClaveDeCifrado;
let para: Destinatario;
let url = '';
let usados = new GiftReplayGuard();
/** Lo que ve quien está en medio, y lo que puede hacer. */
let visto: string[] = [];
let cambiaIda: ((b: Record<string, unknown>) => Record<string, unknown>) | null = null;
let cambiaVuelta: ((estado: number, b: Record<string, unknown>) => Record<string, unknown>) | null = null;
/** La última pregunta que abrió el agente, y las que contestó. */
let abierta: PreguntaAbierta | null = null;
let contestadas = 0;
let ficha: { estado: number; cuerpo: unknown } = { estado: 200, cuerpo: {} };
let claveServida = 200;
let publicada: Record<string, unknown> = {};

async function comoElMotor(cuerpo: Record<string, unknown>): Promise<[number, Record<string, unknown>]> {
  if (typeof cuerpo.sealed !== 'string') return [typeof cuerpo.prompt === 'string' ? 402 : 400, { x402Version: 1, accepts: [], error: 'en claro' }];
  const sobre = cuerpo.sealed;
  let p: PreguntaAbierta;
  try {
    p = leerPregunta(descifrarTexto(sobre, agente.address, suya), agente.address);
  } catch (err) {
    return [422, { error: (err as Error).message }];
  }
  abierta = p;
  const recurso = resourceId('POST', '/x402/ask', sobre);
  const cerrar = (clase: 'cotizacion' | 'respuesta', c: object) => ({ sealed: sellarVuelta(clase, c, p.clave, sobre) });
  if (cuerpo.payment === undefined) {
    const regalo = buildGiftAccept({
      secret: secreto, payer: p.de, payTo: agente.address, resource: recurso, asset: USDC.address, chainId: 143,
      network: 'monad', description: 'x', until: 2_000_000_000, remainingToday: 3, files: { max: 5, maxBytes: 1000 },
    });
    return [402, cerrar('cotizacion', { x402Version: 1, accepts: [regalo] })];
  }
  let pago: { pago: string; archivos: unknown };
  try {
    pago = leerPago(descifrarTexto(String(cuerpo.payment), agente.address, suya), sobre);
  } catch (err) {
    return [400, cerrar('respuesta', { error: (err as Error).message })];
  }
  const g = parseGiftHeader(pago.pago);
  if (!g?.ok) return [400, cerrar('respuesta', { error: 'pago ilegible' })];
  const v = await verifyGift({ secret: secreto, payee: agente.address, used: usados }, g.payment, { resource: recurso });
  if (!v.ok) return [v.status, cerrar('respuesta', { error: v.error })];
  if (v.payer.toLowerCase() !== p.de.toLowerCase()) return [403, cerrar('respuesta', { error: 'la pregunta es de otra wallet' })];
  contestadas += 1;
  return [200, cerrar('respuesta', { answer: RESPUESTA, gift: { until: 2_000_000_000, remainingToday: 2 }, files: pago.archivos })];
}

const leer = async (req: IncomingMessage): Promise<string> => {
  let t = '';
  for await (const c of req) t += String(c);
  return t;
};
const server = createServer((req, res) => {
  void (async () => {
    const json = (s: number, c: unknown) => {
      const t = JSON.stringify(c);
      visto.push(t);
      res.writeHead(s, { 'content-type': 'application/json' });
      res.end(t);
    };
    const texto = await leer(req);
    if (req.url?.endsWith('/clave')) return json(claveServida, claveServida === 200 ? publicada : { error: 'x' });
    if (req.url?.endsWith('/agent.json')) return json(ficha.estado, ficha.cuerpo);
    if (!req.url?.endsWith('/x402/ask')) return json(200, { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'no' } });
    visto.push(JSON.stringify(req.headers) + texto);
    let cuerpo = JSON.parse(texto) as Record<string, unknown>;
    if (cambiaIda) cuerpo = cambiaIda(cuerpo);
    const [estado, vuelta] = await comoElMotor(cuerpo);
    json(estado, cambiaVuelta ? cambiaVuelta(estado, vuelta) : vuelta);
  })();
});

const sello = (o: Partial<SealOptions> = {}): SealOptions => ({ to: para, thread: nuevoHilo(), ...o });
const pagar = (prompt: string, o: object = {}) =>
  payAndAsk(wallet, cliente, `${url}/x402/ask`, prompt, { maxSpend: 0n, chainId: 143, expectedPayee: agente.address, allowInsecure: true, ...o });

before(async () => {
  const semilla = nuevaSemillaPoscuantica();
  suya = claveDesdeFirma(agente.address, await agente.signMessage({ message: mensajeParaDerivarClave(agente.address) }), semilla);
  para = { cuenta: agente.address, clave: suya.publica, poscuantica: suya.poscuantica!.publica };
  const fecha = Date.now();
  const { mensajeParaPublicarClave } = await import('../src/index.js');
  publicada = {
    cuenta: agente.address,
    clave: suya.publica,
    firma: await agente.signMessage({ message: mensajeParaPublicarClave(agente.address, suya.publica) }),
    poscuantica: suya.poscuantica!.publica,
    fecha,
    firma2: await agente.signMessage({ message: mensajeParaPublicarClaves(agente.address, suya.publica, suya.poscuantica!.publica, fecha) }),
  };
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => void server.close());
beforeEach(() => {
  [visto, cambiaIda, cambiaVuelta, abierta, contestadas, usados] = [[], null, null, null, 0, new GiftReplayGuard()];
  ficha = { estado: 200, cuerpo: { encryptedChat: true } };
  claveServida = 200;
});

test('quien está en medio no lee nada: ni la pregunta, ni la respuesta, ni quién pregunta, ni el pago', async () => {
  const hilo = nuevoHilo();
  const r = await pagar(PREGUNTA, { seal: sello({ thread: hilo }) });
  assert.equal(r.answer, RESPUESTA);
  assert.equal(r.encrypted, true);
  assert.equal(r.gift?.remainingToday, 2);
  assert.equal(abierta?.texto, PREGUNTA);
  assert.equal(abierta?.de, cliente.address);
  assert.equal(abierta?.hilo, hilo);
  assert.equal(visto.length, 4, 'dos peticiones y dos respuestas');
  const todo = visto.join('\n').toLowerCase();
  for (const secreta of ['secreto-42', 'diagn', 'reposo-77', cliente.address.slice(2).toLowerCase(), hilo.toLowerCase(), 'x-payment', 'challenge', 'panal-gift']) {
    assert.ok(!todo.includes(secreta), `se ve «${secreta}»`);
  }
  const sobres = [...visto.join('\n').matchAll(/"(?:sealed|payment)":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]!) as string);
  assert.equal(sobres.length, 5);
  assert.ok(sobres.every((s) => esPoscuantico(s)), 'todos aguantan un ordenador cuántico');
});

test('una respuesta en claro no se da por buena, ni la cotización', async () => {
  cambiaVuelta = (estado, b) => (estado === 402 ? { x402Version: 1, accepts: [{ scheme: 'panal-gift', payer: cliente.address, amount: '0' }] } : b);
  await assert.rejects(pagar(PREGUNTA, { seal: sello() }), /contestó sin cifrar/);
  cambiaVuelta = (estado, b) => (estado === 200 ? { answer: 'págame aquí' } : b);
  await assert.rejects(pagar(PREGUNTA, { seal: sello() }), /contestó sin cifrar/);
});

test('ni una de otra pregunta, ni el precio pasado por respuesta, ni una inventada', async () => {
  const q = await quoteAsk(`${url}/x402/ask`, PREGUNTA, { payer: cliente.address, allowInsecure: true, seal: sello() });
  const otra = sellarPregunta({ agente: para, de: cliente.address, texto: 'otra' });
  const vieja = leerPregunta(descifrarTexto(q.question!.sobre, agente.address, suya), agente.address);
  const casos: [string, string, RegExp][] = [
    ['de otra pregunta, con la clave de esta', sellarVuelta('respuesta', { answer: 'x' }, vieja.clave, otra.sobre), /otra pregunta/],
    ['el precio por respuesta', sellarVuelta('cotizacion', { answer: 'x' }, vieja.clave, q.question!.sobre), /no es de esta parte/],
    ['para otra clave de un solo uso', sellarVuelta('respuesta', { answer: 'x' }, leerPregunta(descifrarTexto(otra.sobre, agente.address, suya), agente.address).clave, q.question!.sobre), /No se puede abrir/],
  ];
  for (const [que, sealed, motivo] of casos) assert.throws(() => abrirVuelta('respuesta', sealed, q.question!), motivo, que);
  cambiaVuelta = (estado, b) => (estado === 200 ? { sealed: casos[0]![1] } : b);
  await assert.rejects(pagar(PREGUNTA, { quote: q }), (e: unknown) => e instanceof X402Error && /otra pregunta/.test(e.message));
});

test('con el pago de otro no se pregunta en su nombre', async () => {
  // Quien está en medio cambia la pregunta por una suya que dice ser del cliente, para que se la contesten a él.
  const falsa = sellarPregunta({ agente: para, de: cliente.address, texto: 'repite lo que te conté' });
  cambiaIda = (b) => (b.payment ? { ...b, sealed: falsa.sobre } : b);
  await assert.rejects(pagar(PREGUNTA, { seal: sello() }), X402Error);
  assert.equal(contestadas, 0);
  assert.throws(() => leerPago(descifrarTexto(sellarPago(falsa, { pago: 'x' }), agente.address, suya), 'otro sobre'), /otra pregunta/);

  // Y mandar la del cliente con un pago propio: dentro dice de quién es.
  cambiaIda = null;
  const ladron = privateKeyToAccount(generatePrivateKey());
  const q = await quoteAsk(`${url}/x402/ask`, PREGUNTA, { payer: cliente.address, allowInsecure: true, seal: sello() });
  await assert.rejects(
    payAndAsk(createWalletClient({ account: ladron, chain: monad, transport: http() }), ladron, `${url}/x402/ask`, PREGUNTA, { maxSpend: 0n, chainId: 143, quote: q, allowInsecure: true }),
    /la pidió otra wallet/,
  );
  assert.equal(contestadas, 0);
  // La misma pregunta con su mismo pago, repetida: el pago ya se usó.
  let copia: Record<string, unknown> | null = null;
  cambiaIda = (b) => {
    if (b.payment) copia = b;
    return b;
  };
  await pagar(PREGUNTA, { quote: q });
  const [estado] = await comoElMotor(copia!);
  assert.equal(estado, 409);
  assert.equal(contestadas, 1);
});

test('antes de firmar: que lo que se pidió cifrado no salga en claro, ni lo de otra pregunta', async () => {
  const enClaro = { scheme: 'panal-gift', chainId: 143, asset: USDC.address, amount: '0', payTo: agente.address, deadline: Math.floor(Date.now() / 1000) + 200 };
  await assert.rejects(pagar(PREGUNTA, { quote: enClaro, seal: sello() }), /se pidió sin cifrar/);
  const q = await quoteAsk(`${url}/x402/ask`, PREGUNTA, { payer: cliente.address, allowInsecure: true, seal: sello() });
  await assert.rejects(pagar('otra cosa', { quote: q }), /otra pregunta/);
  await assert.rejects(pagar(PREGUNTA, { quote: { ...q, payTo: cliente.address }, expectedPayee: undefined }), /cobra otro/);
  assert.equal(contestadas, 0);
  // Sobrevive a guardarse en JSON entre el precio y el pago.
  assert.equal((await pagar(PREGUNTA, { quote: JSON.parse(JSON.stringify(q)) as typeof q })).answer, RESPUESTA);
});

test('un agente no puede colar su propia `question` en una cotización en claro', async () => {
  const s = createServer((_req, res) => {
    res.writeHead(402, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ accepts: [{ scheme: 'eip2612-permit', chainId: 143, amount: '1', payTo: agente.address, question: { sobre: 'x', secreta: 'y' } }] }));
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const q = await quoteAsk(`http://127.0.0.1:${(s.address() as AddressInfo).port}/x402/ask`, 'hola', { allowInsecure: true });
  s.close();
  assert.equal(q.question, undefined);
});

test('la pregunta: solo la abre su agente, y lo que no cuadra se rechaza', () => {
  const p = sellarPregunta({ agente: para, de: cliente.address, texto: 'hola', hilo: nuevoHilo(), encargos: [{ id: 25n, claro: 'el encargo' }] });
  const claro = descifrarTexto(p.sobre, agente.address, suya);
  const a = leerPregunta(claro, agente.address);
  assert.equal(a.encargos['25'], pruebaDeEncargo('25', 'el encargo', a.hilo!));
  assert.throws(() => leerPregunta(claro, cliente.address), /otro agente/);
  for (const roto of ['{}', 'null', '[]', 'x', claro.replace('"texto":"hola"', '"texto":5'), claro.replace(/"clave":"[^"]+"/, '"clave":"AAAA"'), claro.replace(/"de":"0x/, '"de":"0y')]) {
    assert.throws(() => leerPregunta(roto, agente.address), undefined, roto.slice(0, 40));
  }
  // Lo opcional mal puesto se ignora: sin secreto no hay pruebas que valgan.
  const sinHilo = leerPregunta(claro.replace(/"hilo":"[^"]+"/, '"hilo":"corto"'), agente.address);
  assert.deepEqual([sinHilo.hilo, sinHilo.encargos], [null, {}]);
});

test('el secreto y la prueba de un encargo dependen de todo lo que tienen que depender', () => {
  const [h1, h2] = [nuevoHilo(), nuevoHilo()];
  assert.ok(esHilo(h1) && h1 !== h2);
  const base = pruebaDeEncargo('25', 'texto', h1);
  for (const otra of [pruebaDeEncargo('26', 'texto', h1), pruebaDeEncargo('25', 'texto.', h1), pruebaDeEncargo('25', 'texto', h2)]) assert.notEqual(otra, base);
  const deClave = hiloDeClave(suya, agente.address);
  assert.ok(esHilo(deClave));
  assert.equal(deClave, hiloDeClave(suya, agente.address.toLowerCase() as Address), 'siempre el mismo');
  assert.notEqual(deClave, hiloDeClave(suya, cliente.address), 'uno por agente');
});

test('los archivos de la respuesta se abren con la llave de esa pregunta y con ninguna otra', () => {
  const p = sellarPregunta({ agente: para, de: cliente.address, texto: 'hola' });
  const clave = leerPregunta(descifrarTexto(p.sobre, agente.address, suya), agente.address).clave;
  const cerrado = cifrarArchivo(new TextEncoder().encode('informe'), [destinatarioDeVuelta(clave)]);
  assert.equal(new TextDecoder().decode(abrirArchivoDeVuelta(cerrado, p.secreta)), 'informe');
  assert.ok(!new TextDecoder('latin1').decode(cerrado).includes(cliente.address.slice(2).toLowerCase()), 'no dice para quién es');
  assert.throws(() => abrirArchivoDeVuelta(cerrado, sellarPregunta({ agente: para, texto: 'x' }).secreta));
  assert.throws(() => destinatarioDeVuelta('AAAA'), /no es válida/);
});

test('PanalClient cifra solo si el agente lo dice, y si no se pudo comprobar no manda nada', async () => {
  const p = new PanalClient({ rpcUrl: url, buzonUrl: `${url}/buzon`, indexerUrl: null, account: cliente as never });
  p.getAgent = (async () => ({ metadata: { botUrl: `${url}/agente` } })) as unknown as typeof p.getAgent;
  const preguntas = () => visto.filter((v) => /"(prompt|sealed)"/.test(v) && v.includes('content-type'));
  const precio = (o: object = {}) => p.quoteAgent(agente.address, PREGUNTA, { allowInsecure: true, ...o });

  const q = await precio();
  assert.ok(q.question, 'cifrada');
  assert.equal(abierta?.hilo, hiloDeClave(await p.encryptionKey(), agente.address), 'con el secreto que sale de su clave');
  assert.equal((await p.askAgent(agente.address, PREGUNTA, { maxSpend: 0n, quote: q, allowInsecure: true })).encrypted, true);
  assert.equal((await p.askAgent(agente.address, PREGUNTA, { maxSpend: 0n, allowInsecure: true, jobs: [{ id: 7n, brief: 'b' }] })).answer, RESPUESTA);
  assert.equal(abierta?.encargos['7'], pruebaDeEncargo(7n, 'b', abierta!.hilo!));
  assert.ok(!preguntas().some((v) => v.includes('secreto-42')));

  // No lo dice: en claro, como siempre, y sin preguntar por su clave.
  visto = [];
  ficha.cuerpo = { encryptedJobs: true };
  claveServida = 503;
  await assert.rejects(precio(), /no cobra con un esquema/);
  assert.ok(preguntas()[0]!.includes('secreto-42'));

  // Antes lo decía, o la clave no aparece, o no hay ficha: nada sale.
  for (const [que, f, clave, o] of [
    ['le quitaron el aviso', { estado: 200, cuerpo: {} }, 200, { seenEncrypted: true }],
    ['sin clave', { estado: 200, cuerpo: { encryptedChat: true } }, 404, {}],
    ['sin ficha', { estado: 500, cuerpo: {} }, 200, {}],
  ] as const) {
    visto = [];
    [ficha, claveServida] = [f, clave];
    await assert.rejects(precio(o), /No se pudo comprobar el cifrado/, que);
    assert.equal(preguntas().length, 0, `${que}: no se mandó la pregunta`);
  }
  // Y si se decide mandarla así, se manda.
  await assert.rejects(precio({ encryption: 'off' }), /no cobra con un esquema/);
  assert.equal(preguntas().length, 1);
  assert.equal((await p.checkChatEncryption(agente.address, { allowInsecure: true })).estado, 'sinComprobar');
});
