/**
 * El chat cifrado desde la web y la app: cuándo se cifra, con qué secreto, de
 * qué encargos se puede hablar y que los archivos van y vuelven cerrados.
 *
 *   pnpm exec tsx scripts/test-cifrado-del-chat.ts
 *
 * El agente es un servidor de esta prueba que abre y cierra con el SDK, como el
 * motor (que tiene su propia prueba: `create-agent/test/chat-sellado.test.ts`).
 */
import http1, { createServer, type IncomingMessage } from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { createWalletClient, http, keccak256, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  GiftReplayGuard,
  buildGiftAccept,
  cifrarArchivo,
  claveDesdeFirma,
  descifrarArchivo,
  descifrarTexto,
  destinatarioDeVuelta,
  esArchivoCifrado,
  hiloDeClave,
  leerPago,
  leerPregunta,
  mensajeParaDerivarClave,
  mensajeParaPublicarClave,
  mensajeParaPublicarClaves,
  monad,
  newQuoteSecret,
  nuevaSemillaPoscuantica,
  parseConsultaFiles,
  parseGiftHeader,
  pruebaDeEncargo,
  resourceId,
  sellarVuelta,
  verifyGift,
  x402CurrencyByName,
  type PreguntaAbierta,
} from '@panal/sdk';
import { BUZON_BASE } from '../src/lib/botEndpoint';
import { bajarAdjunto, subirAdjuntos } from '../src/lib/archivosDelChat';
import { cotizar, enviarMensaje, leerCobroPorLlamada } from '../src/lib/chat';
import { miClave, tengoMiClave } from '../src/lib/cifrado';
import { encargosConocidos, hiloSecreto, selloDelChat } from '../src/lib/cifradoDelChat';
import { cifradoDeQuienTrabaja, yaAceptabaCifrado } from '../src/lib/cifradoDeQuienTrabaja';
import { borrarHilo } from '../src/lib/historial';
import { saveTaskBrief, saveTaskSobre } from '../src/lib/taskBriefs';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${String(detalle).slice(0, 300)}`}`);
  if (!ok) fallos++;
};
const cuentaNueva = () => privateKeyToAccount(generatePrivateKey());
const enc = (s: string) => new TextEncoder().encode(s);

const guardado = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => void guardado.set(k, v),
  removeItem: (k: string) => void guardado.delete(k),
  clear: () => guardado.clear(),
};

/* ── el agente ─────────────────────────────────────────────────────────── */
const agente = cuentaNueva();
const suya = claveDesdeFirma(agente.address, await agente.signMessage({ message: mensajeParaDerivarClave(agente.address) }), nuevaSemillaPoscuantica());
const USDC = x402CurrencyByName('USDC')!;
const secreto = newQuoteSecret();
const usados = new GiftReplayGuard();
const visto: string[] = [];
let abierta: PreguntaAbierta | null = null;
let encryptedChat: boolean | undefined = true;
/** El buzón: las claves publicadas y los archivos, por su hash. */
let claveServida = 200;
const pedidasLasClaves = { n: 0 };
const archivos = new Map<string, Uint8Array>();
const leer = async (req: IncomingMessage): Promise<string> => {
  let t = '';
  for await (const c of req) t += String(c);
  return t;
};
const servidor = createServer((req, res) => {
  void (async () => {
    const json = (s: number, c: unknown) => {
      visto.push(JSON.stringify(c));
      res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(c));
    };
    if (req.url === '/agent.json') {
      const x402Ask = { path: '/x402/ask', asset: USDC.address, amount: '50000', payTo: agente.address, otherChains: [{ chainId: 8453, asset: x402CurrencyByName('USDC', 'base')!.address, amount: '50000' }] };
      return json(200, { ...(encryptedChat === undefined ? {} : { encryptedChat }), endpoints: { x402Ask } });
    }
    const ida = await leer(req);
    visto.push(JSON.stringify(req.headers) + ida);
    const b = JSON.parse(ida) as { sealed?: string; payment?: string };
    if (!b.sealed) return json(400, { error: 'llegó en claro' });
    const p = leerPregunta(descifrarTexto(b.sealed, agente.address, suya), agente.address);
    abierta = p;
    const resource = resourceId('POST', '/x402/ask', b.sealed);
    if (!b.payment) {
      const accept = buildGiftAccept({
        secret: secreto, payer: p.de, payTo: agente.address, resource, asset: USDC.address, chainId: 143, network: 'monad', description: 'x', until: 2_000_000_000, remainingToday: 3,
        files: { max: 5, maxBytes: 1_000_000 },
      });
      return json(402, { sealed: sellarVuelta('cotizacion', { accepts: [accept] }, p.clave, b.sealed) });
    }
    const pago = leerPago(descifrarTexto(b.payment, agente.address, suya), b.sealed);
    const g = parseGiftHeader(pago.pago);
    const v = g?.ok ? await verifyGift({ secret: secreto, payee: agente.address, used: usados }, g.payment, { resource }) : null;
    if (!v?.ok) return json(402, { sealed: sellarVuelta('cotizacion', { error: 'no' }, p.clave, b.sealed) });
    const [suyo] = parseConsultaFiles(pago.archivos)!;
    const leido = suyo ? new TextDecoder().decode(descifrarArchivo(archivos.get(suyo.hash)!, agente.address, suya)) : '';
    const vuelta = new Uint8Array(cifrarArchivo(enc(`leí: ${leido}`), [destinatarioDeVuelta(p.clave)]));
    archivos.set(keccak256(vuelta), vuelta);
    const files = suyo ? [{ name: 'nota.txt', size: vuelta.byteLength, hash: keccak256(vuelta) }] : [];
    return json(200, { sealed: sellarVuelta('respuesta', { answer: 'RESPUESTA-77', gift: { until: 2_000_000_000, remainingToday: 2 }, files }, p.clave, b.sealed) });
  })();
});
await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
/**
 * El SDK solo pregunta por https y a direcciones públicas, y en Node se conecta
 * él mismo, sin `fetch`: la prueba lleva esa dirección a su servidor y no deja
 * salir ninguna otra.
 */
const U = 'https://192.88.98.1';
const AQUI = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
https.request = ((destino: URL, opciones: object) => {
  if (destino.origin !== U) throw new Error(`la prueba no sale a internet: ${destino.origin}`);
  return http1.request(AQUI + destino.pathname, { ...opciones, lookup: undefined });
}) as unknown as typeof https.request;
syncBuiltinESMExports();

const fecha = Math.floor(Date.now() / 1000);
const publicada = {
  cuenta: agente.address,
  clave: suya.publica,
  firma: await agente.signMessage({ message: mensajeParaPublicarClave(agente.address, suya.publica) }),
  poscuantica: suya.poscuantica!.publica,
  firma2: await agente.signMessage({ message: mensajeParaPublicarClaves(agente.address, suya.publica, suya.poscuantica!.publica, fecha) }),
  fecha,
};
const nombresEnElBuzon: string[] = [];
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (!u.startsWith(BUZON_BASE)) return fetchDeVerdad(u.startsWith(U) ? AQUI + u.slice(U.length) : u, init);
  if (u.endsWith('/clave')) {
    pedidasLasClaves.n += 1;
    return new Response(JSON.stringify(claveServida === 200 ? publicada : {}), { status: claveServida });
  }
  if (init?.method === 'POST') {
    const bytes = new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer());
    const nombre = decodeURIComponent(new Headers(init.headers).get('x-panal-filename') ?? '');
    archivos.set(keccak256(bytes), bytes);
    nombresEnElBuzon.push(nombre);
    return new Response(JSON.stringify({ name: nombre, size: bytes.byteLength, hash: keccak256(bytes) }), { status: 200 });
  }
  const hash = /0x[0-9a-f]{64}/.exec(u.split('/').at(-1) ?? '')?.[0];
  const bytes = hash ? archivos.get(hash) : undefined;
  return bytes ? new Response(bytes as BodyInit, { status: 200 }) : new Response('{}', { status: 404 });
}) as typeof fetch;

const yo = cuentaNueva();
const wallet = createWalletClient({ account: yo, chain: monad, transport: http('http://127.0.0.1:1') });
let firmas = 0;
const firmar = (m: string) => ((firmas += 1), yo.signMessage({ message: m }));
const mirar = (anuncia: boolean | undefined) => cifradoDeQuienTrabaja({ cuenta: agente.address, enBuzon: false, ...(anuncia === undefined ? {} : { anuncia }), que: 'chat' });

try {
  console.log('\n─── cuándo se cifra ───');
  encryptedChat = undefined;
  let cobro = (await leerCobroPorLlamada(U, agente.address))!;
  check('una ficha que no lo dice es que no', cobro.cifra === false && cobro.enBase?.cifra === false);
  check('y si nunca lo dijo, no se pregunta ni por su clave', (await mirar(cobro.cifra)).estado === 'no' && pedidasLasClaves.n === 0);
  encryptedChat = true;
  cobro = (await leerCobroPorLlamada(U, agente.address))!;
  check('la que lo dice, sí, en las dos cadenas', cobro.cifra && cobro.enBase?.cifra === true);
  claveServida = 503;
  check('lo dice y su clave no aparece: no se da por «no»', (await mirar(true)).estado === 'sinComprobar');
  claveServida = 200;
  const bien = await mirar(true);
  check('con su clave, se cifra', bien.estado === 'si' && bien.clave?.poscuantica === suya.poscuantica!.publica);
  check('se recuerda, y aparte de los encargos', yaAceptabaCifrado(agente.address, 'chat') && !yaAceptabaCifrado(agente.address));
  check('si después alguien le quita el aviso, se nota', (await mirar(false)).estado === 'sinComprobar');

  console.log('\n─── el secreto de la conversación ───');
  const otroAgente = cuentaNueva().address;
  const uno = await hiloSecreto(yo.address, agente.address, firmar);
  check('se guarda y es el mismo, se escriba como se escriba la dirección', uno === (await hiloSecreto(yo.address.toLowerCase() as Address, agente.address.toLowerCase() as Address, firmar)));
  check('uno por agente y por wallet', new Set([uno, await hiloSecreto(yo.address, otroAgente, firmar), await hiloSecreto(cuentaNueva().address, agente.address, firmar)]).size === 3);
  check('y no pide ninguna firma', firmas === 0 && !tengoMiClave(yo.address));
  borrarHilo(yo.address, agente.address);
  const nuevo = await hiloSecreto(yo.address, agente.address, firmar);
  check('al borrar la conversación, empieza otro', nuevo !== uno);
  const mia = await miClave(yo.address, firmar);
  check('puesto uno, no cambia porque aparezca la clave', (await hiloSecreto(yo.address, agente.address, firmar)) === nuevo);
  borrarHilo(yo.address, agente.address);
  const deClave = await hiloSecreto(yo.address, agente.address, firmar);
  check('con la clave a mano sale de ella: el mismo en otro dispositivo', deClave === hiloDeClave(mia, agente.address) && firmas === 1);

  console.log('\n─── de qué encargos se puede hablar ───');
  const h = (n: number): Hex => `0x${String(n).padStart(64, '0')}`;
  const tarea = (id: bigint, worker: string) => ({ id, worker, taskHash: h(Number(id)) });
  const tareas = [tarea(3n, agente.address), tarea(1n, agente.address.toLowerCase()), tarea(2n, agente.address), tarea(4n, otroAgente), tarea(5n, agente.address)];
  for (const n of [1, 2, 3, 4]) saveTaskBrief(h(n), `texto ${n}`);
  for (const n of [1, 3, 4, 5]) saveTaskSobre(h(n), `sobre ${n}`);
  const conocidos = encargosConocidos(tareas, agente.address);
  check('los suyos, cifrados y con su texto aquí; ni los de otro agente ni los que fueron en claro', JSON.stringify(conocidos.map((c) => [String(c.id), c.brief])) === '[["1","texto 1"],["3","texto 3"]]', JSON.stringify(conocidos.map(String)));
  check('no más de los que él recuerda', encargosConocidos(Array.from({ length: 50 }, () => tarea(1n, agente.address)), agente.address).length === 20);

  console.log('\n─── un mensaje entero, con archivos ───');
  visto.length = 0;
  const sello = await selloDelChat({ cuenta: yo.address, agente: agente.address, clave: bien.clave!, tareas, firmar });
  const mensaje = 'PREGUNTA-42 sobre mi casa';
  const cot = await cotizar(cobro, mensaje, yo.address, sello);
  check('la cotización se queda con la pregunta cerrada', cot.question?.texto === mensaje && cot.question.agente.cuenta === agente.address);
  claveServida = 404; // Lo que se sube va para la clave de la pregunta, aunque ahora el buzón la calle.
  const subidos = await subirAdjuntos({ agente: agente.address, yo: yo.address, adjuntos: [{ name: 'plano-secreto.txt', bytes: enc('tres dormitorios') }], firmar, clave: cot.question?.agente });
  const res = await enviarMensaje({ cobro, mensaje, wallet, account: yo, topeMaximo: BigInt(cot.amount), cotizacion: cot, chainId: 143, archivos: subidos });
  check('contesta', res.texto === 'RESPUESTA-77' && res.regalo?.quedanHoy === 2);
  check('el agente la abrió, con su secreto y la prueba del encargo', abierta?.texto === mensaje && abierta.hilo === deClave && abierta.encargos['3'] === pruebaDeEncargo('3', 'texto 3', deClave));
  check('por el camino no se lee nada', !/PREGUNTA-42|RESPUESTA-77|plano-secreto|panal-gift/.test(visto.join()) && !visto.join().toLowerCase().includes(yo.address.slice(2).toLowerCase()));
  check('ni en el buzón', [...archivos.values()].every((b) => esArchivoCifrado(b)) && nombresEnElBuzon.every((n) => !n.includes('plano')));
  check('la respuesta trae la llave de su archivo', typeof res.llave === 'string' && res.archivos.length === 1);
  const bajado = await bajarAdjunto({ yo: yo.address, archivo: res.archivos[0]!, firmar, llave: res.llave });
  check('y con ella se abre', new TextDecoder().decode(bajado) === 'leí: tres dormitorios', new TextDecoder().decode(bajado));
  check('sin ella, no', await bajarAdjunto({ yo: yo.address, archivo: res.archivos[0]!, firmar }).then(() => false, () => true));
} catch (err) {
  check('sin errores inesperados', false, err instanceof Error ? err.stack : err);
} finally {
  servidor.closeAllConnections();
  servidor.close();
}
console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ el chat de la web y la app va cifrado');
process.exit(fallos ? 1 : 0);
