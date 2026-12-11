/**
 * La conversación de un trato pagado, de punta a punta y atacada, con dinero
 * de mentira en una copia de Monad y el buzón de producción tal cual se
 * arranca en el servidor (con un ClamAV de mentira delante).
 *
 *   npx tsx scripts/conversacion-de-trato-fork.ts
 *
 * NECESITA ANVIL (Foundry), y por eso no va en la CI. Arranca aquí mismo anvil
 * (copia de mainnet: el escrow, el registro y todo lo V3 de verdad), el buzón
 * (`bot/src/index.ts` con BOT_MODE=buzon, carpeta temporal, sin `.env`) y un
 * clamd de mentira por un socket unix, y los para al acabar.
 *
 *   Ana   — paga, en la web (X25519).
 *   Beto  — cobra, en la app (X-Wing, de sus 12 palabras).
 *   Carla — cobra en otro trato, pero su ficha apunta a un servidor suyo.
 *   Iris  — una intrusa, desde muchas IP.
 *
 * El circuito: trato → aceptado → Beto se da de alta → Ana paga → la página
 * del trato pagado encuentra el buzón de Beto → hablan los dos, cifrado y con
 * archivos → Beto entrega y Ana aprueba → la conversación queda de solo
 * lectura. Por el camino, lo que no debe poder hacer nadie (firmas robadas,
 * caducadas o de otro encargo, otro buzón, rutas con `..`, tamaños, avalancha)
 * y lo que hace con el malware cada capa: el antivirus del buzón con lo que
 * va en claro, y la revisión del dispositivo con lo que va cifrado (el buzón
 * no lo puede leer) y con los enlaces y los textos de estafa.
 *
 * Las cuentas son nuevas en cada pasada y solo tienen MON en la copia.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWalletClient, http, keccak256, parseEther, toBytes, type Address, type Hex } from 'viem';
import { english, generateMnemonic, generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import {
  esArchivoCifrado,
  idEnLaCadena,
  nuevaClaveDeTrato,
  nuevoIdDeTrato,
  ofertaVigente,
  panalEscrowV2_5Abi,
  revisarArchivo,
  revisarTexto,
  type TerminosDeTrato,
} from '@panal/sdk';
import { BUZON_BASE, resultSignMessage, urlDeBuzon } from '../src/lib/botEndpoint';
import { activeChain, publicClient, PANAL_ESCROW_V2_5_ADDRESS } from '../src/contracts/config';
import { composeAgentMetadata } from '../src/lib/agentMetadata';
import { cifrarArchivos, fijarFuenteDeSemillaPoscuantica, publicarMiClave } from '../src/lib/cifrado';
import {
  abrirMensaje,
  bajarArchivoDelChat,
  cifradoDeLaConversacion,
  conversacionSignMessage,
  credencialDeConversacion,
  enviarMensaje,
  leerConversacion,
  nombreParaVer,
  type CredencialDeConversacion,
  type MensajeCrudo,
} from '../src/lib/conversacion';
import { aceptarTrato, contraofertar, crearTrato, destinoDeTrato, leerTrato } from '../src/lib/tratos';
import { comprobarPagoDeTrato, pagarTrato } from '../src/lib/pagarTrato';
import { buzonParaConversar, fichaParaCobrar, puedeCobrar, registrarParaCobrar } from '../src/lib/registrarParaCobrar';
import { esAntivirusCaido } from '../src/lib/archivosGrandes';
import { semillaDePalabras } from '../movil/src/lib/semillaDePalabras';

/* ── el ClamAV de mentira ─────────────────────────────────────────────── */
// Solo la marca de la prueba EICAR, no el archivo entero: con el de verdad en
// el repositorio, el antivirus de quien lo clone lo pondría en cuarentena.
const MARCA_EICAR = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';
let preguntasAlAntivirus = 0;
const clamd: Server = createServer((s) => {
  let datos = Buffer.alloc(0);
  s.on('error', () => undefined);
  s.on('data', (d: Buffer) => {
    datos = Buffer.concat([datos, d]);
    if (datos.toString('latin1').startsWith('zPING\0')) return void s.end('PONG\0');
    if (!datos.toString('latin1').startsWith('zINSTREAM\0')) return;
    let p = 'zINSTREAM\0'.length;
    const cuerpo: Buffer[] = [];
    for (;;) {
      if (p + 4 > datos.length) return;
      const largo = datos.readUInt32BE(p);
      if (largo === 0) break;
      if (p + 4 + largo > datos.length) return;
      cuerpo.push(datos.subarray(p + 4, p + 4 + largo));
      p += 4 + largo;
    }
    preguntasAlAntivirus++;
    s.end(Buffer.concat(cuerpo).toString('latin1').includes(MARCA_EICAR) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
  });
});

/* ── anvil y el buzón ─────────────────────────────────────────────────── */
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
const [PUERTO_ANVIL, PUERTO_BUZON] = [await puertoLibre(), await puertoLibre()];
const ANVIL = `http://127.0.0.1:${PUERTO_ANVIL}`;
const BUZON = `http://127.0.0.1:${PUERTO_BUZON}/buzon`;
const carpeta = mkdtempSync(join(tmpdir(), 'panal-conversacion-fork-'));
const SOCKET = join(carpeta, 'clamd.sock');
await new Promise<void>((ok) => clamd.listen(SOCKET, ok));
const anvil = spawn('anvil', ['--fork-url', 'https://rpc.monad.xyz', '--port', String(PUERTO_ANVIL), '--silent'], { stdio: 'ignore' });
const buzon = spawn(join(RAIZ, 'node_modules/.bin/tsx'), [join(RAIZ, 'bot/src/index.ts')], {
  cwd: carpeta,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    BOT_MODE: 'buzon',
    RPC_URL: ANVIL,
    HOST: '127.0.0.1',
    BUZON_HTTP_PORT: String(PUERTO_BUZON),
    BUZON_DIR: join(carpeta, 'buzon'),
    BOT_HTTP_PORT: '0',
    INDEX_HTTP_PORT: '0',
    CLAMD: `unix:${SOCKET}`,
  },
  // Lo que cuenta el buzón (rechazos del antivirus incluidos) se queda aquí.
  stdio: ['ignore', 'ignore', 'pipe'],
});
const registroDelBuzon: string[] = [];
buzon.stderr!.on('data', (d: Buffer) => registroDelBuzon.push(d.toString()));
const parar = () => {
  buzon.kill();
  anvil.kill();
  clamd.close();
};
process.on('exit', parar);
const esperar = async (nombre: string, listo: () => Promise<boolean>) => {
  for (let i = 0; i < 120; i++) {
    if (await listo().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  parar();
  console.error(registroDelBuzon.join(''));
  throw new Error(`${nombre} no arranca`);
};
await esperar('anvil', async () => {
  const r = await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
  return r.ok;
});
await esperar('el buzón', async () => (await fetch(`${BUZON}/health`)).ok);

/* ── el entorno: localStorage, el buzón local y el fork ───────────────── */
const almacen = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, String(v)),
  removeItem: (k: string) => void almacen.delete(k),
  clear: () => almacen.clear(),
};
const fetchDeVerdad = globalThis.fetch;
const fuera: string[] = [];
// Cada uno llega desde su IP, como detrás de Caddy (el buzón se fía de
// X-Forwarded-For solo si la conexión es de loopback). El buzón deja 60
// peticiones por minuto a cada IP: cada parte de la prueba usa IP nuevas.
const red = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
let siguienteIp = 1;
let ip = '';
const ipNueva = () => void (ip = `${red}.${siguienteIp++}`);
ipNueva();
const aBuzonLocal = (u: string) => (u.startsWith(BUZON_BASE) ? BUZON + u.slice(BUZON_BASE.length) : u);
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
  if (u.startsWith(BUZON_BASE) || u.startsWith(BUZON)) {
    const headers = new Headers(init?.headers);
    headers.set('x-forwarded-for', ip);
    return fetchDeVerdad(aBuzonLocal(u), { ...init, headers });
  }
  if (u.startsWith('https://rpc.monad.xyz') || u.startsWith(ANVIL)) return fetchDeVerdad(ANVIL, init);
  fuera.push(u);
  return Promise.reject(new Error(`sin red en la prueba: ${u}`));
}) as typeof fetch;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const rpc = async (method: string, params: unknown[]) =>
  (await (await fetchDeVerdad(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown; error?: unknown };

type Cuenta = ReturnType<typeof privateKeyToAccount> | ReturnType<typeof mnemonicToAccount>;
const firmarCon = (c: Cuenta) => (m: string) => c.signMessage({ message: m });
const escribirCon = (c: Cuenta) => {
  const w = createWalletClient({ account: c, chain: activeChain, transport: http(ANVIL) });
  return (ll: { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint }) =>
    w.writeContract({ address: ll.address, abi: ll.abi as never, functionName: ll.functionName as never, args: ll.args as never, value: ll.value } as never) as Promise<Hex>;
};
const esperarTx = async (h: Hex) => (await publicClient.waitForTransactionReceipt({ hash: h })).status === 'success';
const corta = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const ahora = () => Math.floor(Date.now() / 1000);
const iguales = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/* ── el buzón a pelo, como lo atacaría alguien sin la web ─────────────── */
const sinBarra = (s: string) => s.replace(/\/+$/, '');
const cabeceras = (c: CredencialDeConversacion): Record<string, string> => ({
  'x-panal-address': c.address,
  'x-panal-signature': c.firma,
  'x-panal-expira': String(c.expira),
});
const leer = (base: string, id: bigint | string, c: CredencialDeConversacion) =>
  fetch(`${sinBarra(base)}/conversacion/${id.toString()}`, { headers: cabeceras(c) });
const publicar = (base: string, id: bigint | string, c: CredencialDeConversacion, extra: Record<string, unknown>) =>
  fetch(`${sinBarra(base)}/conversacion/${id.toString()}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: c.address, signature: c.firma, expira: c.expira, ...extra }),
  });
const subir = (base: string, id: bigint | string, c: CredencialDeConversacion, nombre: string, bytes: Uint8Array, mime = 'application/octet-stream') =>
  fetch(`${sinBarra(base)}/conversacion-archivo/${id.toString()}`, {
    method: 'POST',
    headers: { ...cabeceras(c), 'content-type': mime, 'x-panal-filename': encodeURIComponent(nombre) },
    body: bytes as BodyInit,
  });
const bajar = (base: string, id: bigint | string, c: CredencialDeConversacion, hash: string) =>
  fetch(`${sinBarra(base)}/conversacion-archivo/${id.toString()}/${hash}`, { headers: cabeceras(c) });
/** Una credencial a mano: con la firma de quien sea, del mensaje que sea. */
const credencial = async (quien: Cuenta, como: string, mensaje: string, expira: number): Promise<CredencialDeConversacion> => ({
  address: como,
  firma: await quien.signMessage({ message: mensaje }),
  expira,
});
/** Pasado el tope, el buzón deja de leer y corta: un 413 o la conexión cerrada. */
const seCorta = (p: Promise<Response>) => p.then((x) => (x.status === 413 ? 'corta' : String(x.status)), () => 'corta');
const error = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? '';

/* ── las cuentas ──────────────────────────────────────────────────────── */
const fraseBeto = generateMnemonic(english);
const ana = privateKeyToAccount(generatePrivateKey());
const beto = mnemonicToAccount(fraseBeto);
const carla = privateKeyToAccount(generatePrivateKey());
const iris = privateKeyToAccount(generatePrivateKey());
const semillas = new Map<string, Uint8Array>([[beto.address.toLowerCase(), await semillaDePalabras(fraseBeto)]]);
const enLaApp = () => fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
const enLaWeb = () => fijarFuenteDeSemillaPoscuantica(null);
for (const c of [ana, beto, carla, iris]) await rpc('anvil_setBalance', [c.address, `0x${parseEther('20').toString(16)}`]);

console.log(`Ana ${corta(ana.address)} (web, paga) · Beto ${corta(beto.address)} (app, cobra) · Carla ${corta(carla.address)} · Iris ${corta(iris.address)}`);

try {
  /* ── 0. el antivirus del buzón ──────────────────────────────────────── */
  console.log('\n── 0. El buzón arranca con su antivirus ──');
  const salud = (await (await fetchDeVerdad(`${BUZON}/health`)).json()) as { ok?: boolean; antivirus?: string };
  check('/buzon/health dice «activo»', salud.ok === true && salud.antivirus === 'activo', JSON.stringify(salud));

  /* ── 1. el trato, hasta el pago ─────────────────────────────────────── */
  console.log('\n── 1. Ana y Beto cierran un trato ──');
  enLaApp();
  ipNueva();
  await publicarMiClave(beto.address, firmarCon(beto));
  enLaWeb();
  ipNueva();
  await publicarMiClave(ana.address, firmarCon(ana));
  const destino = await destinoDeTrato(beto.address);
  const id = nuevoIdDeTrato();
  const clave = nuevaClaveDeTrato();
  const T1: TerminosDeTrato = { precio: '0.5', moneda: 'MON', plazoDias: 3 };
  const contenido = { nombre: 'Ana', descripcion: 'Diseña el logo de mi panadería.' };
  await crearTrato({ id, clave, de: ana.address, rol: 'paga', terminos: T1, contenido, firmar: firmarCon(ana), para: destino! });
  enLaApp();
  ipNueva();
  await contraofertar({ trato: (await leerTrato(id))!, clave, de: beto.address, rol: 'cobra', terminos: T1, contenido: { ...contenido, nombre: 'Beto' }, firmar: firmarCon(beto) });
  enLaWeb();
  ipNueva();
  almacen.set('panal:tratos', JSON.stringify([{ id, clave, ts: Date.now() }]));
  const aceptado = await aceptarTrato((await leerTrato(id))!, clave, ana.address, firmarCon(ana));
  check('el trato queda aceptado', aceptado.estado === 'aceptado', aceptado.estado);

  // Antes de pagar no hay encargo y no hay conversación.
  check('sin pagar, la página no busca conversación (no hay encargo)', (await comprobarPagoDeTrato(aceptado)) === 'sin-acuerdo');
  const siguiente =
    ((await publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'getTaskCount', args: [] })) as bigint) + 1_000_000_000n;
  {
    const c = await credencialDeConversacion(siguiente, ana.address, firmarCon(ana));
    const r = await leer(urlDeBuzon(beto.address), siguiente, c);
    check('  y adivinar el número del encargo que vendrá no abre nada', !r.ok, String(r.status));
  }

  enLaApp();
  ipNueva();
  await registrarParaCobrar({
    yo: beto.address,
    ficha: fichaParaCobrar(beto.address, 'Beto', 'Diseño', ''),
    terminos: T1,
    yaRegistrada: false,
    escribir: escribirCon(beto),
    firmar: firmarCon(beto),
    alAvanzar: () => undefined,
  });
  check('Beto se da de alta para cobrar', (await puedeCobrar(beto.address, activeChain.id)).registrada);
  enLaWeb();
  ipNueva();
  const aPagar = (await leerTrato(id))!;
  const pago = await pagarTrato({
    id,
    trato: aPagar,
    clave,
    oferta: ofertaVigente(aPagar)!,
    contenido: { ...contenido, nombre: 'Beto' },
    yo: ana.address,
    cobra: beto.address,
    escribir: escribirCon(ana),
    firmar: firmarCon(ana),
    alAvanzar: () => undefined,
  });
  const taskId = pago.taskId;
  const pagado = (await leerTrato(id))!;
  check(`Ana paga: el trato está pagado (encargo ${taskId})`, pagado.estado === 'pagado' && pago.enviado && pago.apuntado, pagado.estado);
  check('  y el pago cuadra con la cadena (la condición del botón)', (await comprobarPagoDeTrato(pagado)) === null);

  /* ── 2. el botón: el buzón de quien cobra ───────────────────────────── */
  console.log('\n── 2. La página del trato pagado encuentra la conversación ──');
  const base = await buzonParaConversar(beto.address, activeChain.id);
  check('para Beto, su buzón (lo dice el registro)', base === urlDeBuzon(beto.address), String(base));
  check('para una cuenta sin dar de alta, nada: no sale el botón', (await buzonParaConversar(iris.address, activeChain.id)) === null);
  ipNueva();
  await registrarParaCobrar({
    yo: carla.address,
    ficha: composeAgentMetadata({ name: 'Carla', description: 'x', skills: [], botUrl: 'https://carla.example/bot', marca: {}, tipo: 'persona', privado: true }),
    terminos: T1,
    yaRegistrada: false,
    escribir: escribirCon(carla),
    firmar: firmarCon(carla),
    alAvanzar: () => undefined,
  });
  check('para quien recibe en un servidor suyo, nada: ahí nadie lee', (await buzonParaConversar(carla.address, activeChain.id)) === null);
  ipNueva();
  await registrarParaCobrar({
    yo: iris.address,
    ficha: composeAgentMetadata({ name: 'Iris', description: 'x', skills: [], botUrl: urlDeBuzon(beto.address), marca: {}, tipo: 'persona', privado: true }),
    terminos: T1,
    yaRegistrada: false,
    escribir: escribirCon(iris),
    firmar: firmarCon(iris),
    alAvanzar: () => undefined,
  });
  check(
    'una ficha que apunta al buzón de otro no desvía: cada uno, el de su dirección',
    (await buzonParaConversar(iris.address, activeChain.id)) === urlDeBuzon(iris.address),
  );

  /* ── 3. hablan los dos, cifrado y con archivos ──────────────────────── */
  console.log('\n── 3. Ana (web) y Beto (app) hablan ──');
  enLaWeb();
  ipNueva();
  const credAna = await credencialDeConversacion(taskId, ana.address, firmarCon(ana));
  const para = await cifradoDeLaConversacion(ana.address, beto.address, ana.address);
  check(
    'la conversación va cifrada para los dos (Beto con X-Wing)',
    !!para && para.some((d) => d.cuenta?.toLowerCase() === beto.address.toLowerCase() && !!d.poscuantica) && para.some((d) => d.cuenta?.toLowerCase() === ana.address.toLowerCase()),
    JSON.stringify(para?.map((d) => ({ c: d.cuenta, pq: !!d.poscuantica }))),
  );
  const boceto = new TextEncoder().encode('boceto: una espiga dorada sobre fondo crema');
  await enviarMensaje({ base: base!, taskId, texto: 'Hola Beto, te dejo un boceto de lo que imagino.', archivos: [{ name: 'boceto.txt', bytes: boceto, mime: 'text/plain' }], para, cred: credAna });
  enLaApp();
  ipNueva();
  const credBeto = await credencialDeConversacion(taskId, beto.address, firmarCon(beto));
  const c1 = await leerConversacion(base!, taskId, credBeto);
  const crudo = c1.mensajes[0]!;
  check('Beto ve el mensaje, de quien paga', c1.mensajes.length === 1 && crudo.de === 'cliente' && c1.abierta);
  check('  el buzón solo guarda un sobre: ni el texto ni el nombre del archivo', !crudo.texto.includes('boceto') && !(crudo.archivos ?? []).some((a) => a.name.includes('boceto')));
  const m1 = await abrirMensaje(crudo, beto.address, firmarCon(beto));
  check('  Beto lo abre con su semilla', m1.cifrado && m1.texto === 'Hola Beto, te dejo un boceto de lo que imagino.' && m1.archivos[0]?.name === 'boceto.txt');
  const bytesBoceto = await bajarArchivoDelChat({ base: base!, taskId, archivo: m1.archivos[0]!, cred: credBeto, yo: beto.address, firmar: firmarCon(beto) });
  check('  y el archivo llega entero, comprobado contra su hash', iguales(bytesBoceto, boceto));
  await enviarMensaje({ base: base!, taskId, texto: '¡Me encanta! Mañana te mando tres propuestas.', archivos: [], para, cred: credBeto });
  enLaWeb();
  ipNueva();
  const c2 = await leerConversacion(base!, taskId, credAna);
  const m2 = await abrirMensaje(c2.mensajes[1]!, ana.address, firmarCon(ana));
  check('Ana lee la respuesta de Beto, de quien trabaja', c2.mensajes[1]?.de === 'trabajador' && m2.texto === '¡Me encanta! Mañana te mando tres propuestas.');

  /* ── 4. ataques a la conversación ───────────────────────────────────── */
  console.log('\n── 4. Lo que no puede hacer nadie más ──');
  ipNueva();
  const credIris = await credencialDeConversacion(taskId, iris.address, firmarCon(iris));
  let r = await leer(base!, taskId, credIris);
  check('Iris, con su firma, no lee: no es parte', r.status === 403 && (await error(r)) === 'not a party', String(r.status));
  r = await publicar(base!, taskId, credIris, { texto: 'IRIS: paga aquí' });
  check('  ni escribe', r.status === 403, String(r.status));
  r = await subir(base!, taskId, credIris, 'x.txt', toBytes('IRIS'));
  check('  ni sube archivos', r.status === 403, String(r.status));
  r = await bajar(base!, taskId, credIris, crudo.archivos![0]!.hash);
  check('  ni baja el de Ana', r.status === 403, String(r.status));
  r = await leer(base!, taskId, await credencial(iris, ana.address, conversacionSignMessage(taskId, ahora() + 600), ahora() + 600));
  check('Iris dice ser Ana con su propia firma: la firma no cuadra', r.status === 403 && (await error(r)) === 'bad signature', String(r.status));
  r = await leer(base!, taskId, { ...credAna, expira: credAna.expira + 60 });
  check('la firma de Ana con otra caducidad (manipulada) no vale', r.status === 403, String(r.status));
  ipNueva();
  r = await leer(base!, taskId, await credencial(ana, ana.address, conversacionSignMessage(taskId, ahora() - 5), ahora() - 5));
  check('una firma caducada no vale', r.status === 403, String(r.status));
  r = await leer(base!, taskId, await credencial(ana, ana.address, conversacionSignMessage(taskId, ahora() + 86_400), ahora() + 86_400));
  check('  ni una que dure un día (más de 15 minutos)', r.status === 403, String(r.status));
  r = await leer(base!, taskId, await credencial(ana, ana.address, resultSignMessage(taskId, ahora() + 600), ahora() + 600));
  check('  ni la firma de otra cosa (la de bajar la entrega)', r.status === 403, String(r.status));
  r = await leer(base!, taskId + 1n, credAna);
  check('la firma de este encargo no abre otro', !r.ok, String(r.status));
  r = await leer(urlDeBuzon(iris.address), taskId, credAna);
  check('pedirla en el buzón de otra cuenta no da nada (no es su encargo)', !r.ok, String(r.status));
  ipNueva();
  r = await fetch(`${base}/conversacion/${taskId}`, { headers: { 'x-panal-address': 'Ana', 'x-panal-signature': '<script>', 'x-panal-expira': 'x' } });
  check('credenciales que no son una dirección y una firma: 400', r.status === 400, String(r.status));
  r = await fetch(`${base}/conversacion/${taskId}%2F..%2F..%2Ftratos%2Fbandeja`, { headers: cabeceras(credAna) });
  check('una ruta con «../» escondido no sale de la conversación', r.status === 404 || r.status === 400, String(r.status));
  r = await fetch(`${base}/conversacion-archivo/${taskId}/..%2F..%2F..%2Fetc%2Fpasswd`, { headers: cabeceras(credAna) });
  check('  ni un archivo pedido con «../»', r.status === 404 || r.status === 400, String(r.status));

  console.log('\n── 5. Tamaños y nombres de archivo ──');
  ipNueva();
  r = await publicar(base!, taskId, credAna, { texto: 'a'.repeat(4_001) });
  check('un texto de más de 4.000 caracteres: 400', r.status === 400, String(r.status));
  const enorme = await seCorta(publicar(base!, taskId, credAna, { texto: 'x', relleno: 'a'.repeat(300_000) }));
  check('un cuerpo enorme se corta sin leerlo entero', enorme === 'corta', enorme);
  r = await publicar(base!, taskId, credAna, { texto: 'mira', archivos: [{ hash: `0x${'ab'.repeat(32)}` }] });
  check('un mensaje con un archivo que no se subió: 409', r.status === 409, String(r.status));
  r = await publicar(base!, taskId, credAna, { texto: 'mira', archivos: Array.from({ length: 6 }, (_, i) => ({ hash: `0x${String(i).repeat(64)}` })) });
  check('más de 5 archivos en un mensaje: 400', r.status === 400, String(r.status));
  r = await subir(base!, taskId, credAna, 'vacio.txt', new Uint8Array(0));
  check('un archivo vacío: 400', r.status === 400, String(r.status));
  const grande = await seCorta(subir(base!, taskId, credAna, 'grande.bin', new Uint8Array(25 * 1024 * 1024 + 1)));
  check('un archivo de más de 25 MB se corta', grande === 'corta', grande);
  r = await subir(base!, taskId, credAna, '../../../../etc/passwd', toBytes('root:x:0:0'));
  const traversal = (await r.json()) as { hash?: string };
  check('un nombre con «../../etc/passwd» se guarda, pero por su hash', r.ok && !!traversal.hash, String(r.status));
  r = await publicar(base!, taskId, credAna, { texto: 'nombre raro', archivos: [{ hash: traversal.hash }] });
  ipNueva();
  const tras = (await leerConversacion(base!, taskId, credAna)).mensajes.at(-1)!;
  const nombreGuardado = tras.archivos?.[0]?.name ?? '';
  check('  y el nombre que se enseña no lleva barras', r.ok && !nombreGuardado.includes('/') && !nombreGuardado.includes('\\'), JSON.stringify(nombreGuardado));
  const ficheros = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? ficheros(join(dir, n)) : [join(dir, n)]));
  check('  y en el disco no aparece ningún «passwd» fuera de su sitio', !existsSync(join(carpeta, 'etc')) && !ficheros(carpeta).some((f) => f.endsWith('passwd')));
  r = await subir(base!, taskId, credAna, 'pagina.html', toBytes('<script>alert(document.cookie)</script>'), 'text/html');
  const html = (await r.json()) as { hash?: string };
  r = await bajar(base!, taskId, credBeto, html.hash ?? '');
  check(
    'un .html subido se baja como descarga, sin que el navegador lo interprete',
    r.ok && (r.headers.get('content-disposition') ?? '').startsWith('attachment') && r.headers.get('x-content-type-options') === 'nosniff' && (r.headers.get('cache-control') ?? '').includes('no-store'),
    JSON.stringify(Object.fromEntries(r.headers)),
  );

  /* ── 6. malware ─────────────────────────────────────────────────────── */
  console.log('\n── 6. Malware: el antivirus del buzón ──');
  enLaApp();
  ipNueva();
  const eicar = toBytes(`X5O!P%@AP[4\\PZX54(P^)7CC)7}$${MARCA_EICAR}!$H+H*`);
  const antes = preguntasAlAntivirus;
  r = await subir(base!, taskId, credBeto, 'factura.pdf', eicar, 'application/pdf');
  const rechazo = (await r.json()) as { error?: string; firma?: string };
  check('Beto sube un virus en claro: el buzón lo rechaza (422)', r.status === 422 && rechazo.firma === 'Eicar-Test-Signature', `${r.status} ${JSON.stringify(rechazo)}`);
  check('  ClamAV lo miró', preguntasAlAntivirus === antes + 1);
  check('  y el buzón lo apunta en su registro', registroDelBuzon.join('').includes('ANTIVIRUS: rechazado'));
  let e: unknown = null;
  try {
    await enviarMensaje({ base: base!, taskId, texto: 'la factura', archivos: [{ name: 'factura.pdf', bytes: eicar }], para: null, cred: credBeto });
  } catch (x) {
    e = x;
  }
  check('  la app lo cuenta como fallo, y el mensaje no se publica', e instanceof Error && /malware/i.test(e.message), String(e));

  console.log('\n── 7. Malware cifrado: el buzón no lo ve, el dispositivo sí ──');
  // Un programa de Windows con nombre de PDF, cifrado de verdad: el buzón no lo
  // puede leer, así que no pasa por ClamAV; quien lo abre lo revisa al guardar.
  const programa = new Uint8Array(256);
  programa.set([0x4d, 0x5a], 0);
  programa[0x3c] = 0x80;
  programa.set([0x50, 0x45, 0, 0], 0x80);
  const antesCifrado = preguntasAlAntivirus;
  await enviarMensaje({
    base: base!,
    taskId,
    texto: 'Aquí tienes la factura y el instalador de las fuentes.',
    archivos: [
      { name: 'factura.pdf', bytes: programa, mime: 'application/pdf' },
      { name: 'fuentes‮fdp.exe', bytes: programa },
    ],
    para,
    cred: credBeto,
  });
  check('cifrado, el buzón lo guarda sin mirarlo (no puede)', preguntasAlAntivirus === antesCifrado);
  enLaWeb();
  ipNueva();
  const c3 = await leerConversacion(base!, taskId, credAna);
  const m3 = await abrirMensaje(c3.mensajes.at(-1)!, ana.address, firmarCon(ana));
  const factura = await bajarArchivoDelChat({ base: base!, taskId, archivo: m3.archivos[0]!, cred: credAna, yo: ana.address, firmar: firmarCon(ana) });
  const rf = await revisarArchivo(m3.archivos[0]!.name, factura, m3.archivos[0]!.mime);
  check(
    'Ana lo abre y, antes de guardarlo, la revisión ve un programa disfrazado de PDF',
    rf.veredicto === 'sospechoso' && rf.motivos.some((m) => m.codigo === 'disfrazado'),
    JSON.stringify(rf.motivos),
  );
  const fuentes = await bajarArchivoDelChat({ base: base!, taskId, archivo: m3.archivos[1]!, cred: credAna, yo: ana.address, firmar: firmarCon(ana) });
  const rn = await revisarArchivo(m3.archivos[1]!.name, fuentes);
  check('  el del nombre al revés («fuentes‮fdp.exe»), también', rn.veredicto === 'sospechoso' && rn.motivos.some((m) => m.codigo === 'nombreEnganoso'), JSON.stringify(rn.motivos));
  check('  y en la conversación se enseña con la extensión de verdad', nombreParaVer(m3.archivos[1]!.name) === 'fuentesfdp.exe', nombreParaVer(m3.archivos[1]!.name));

  // Un virus en claro con la marca de «cifrado» delante: se cuela en el
  // buzón (que no mira lo cifrado), pero no se abre en ningún dispositivo.
  enLaApp();
  ipNueva();
  const deVerdad = cifrarArchivos([{ name: 'x', bytes: toBytes('hola') }], para!).anunciar[0]!.bytes;
  const finMarca = deVerdad.indexOf(10) + 1;
  const largoCabecera = new DataView(deVerdad.buffer, deVerdad.byteOffset).getUint32(finMarca);
  const disfrazado = new Uint8Array([...deVerdad.slice(0, finMarca + 4 + largoCabecera), ...eicar]);
  check('(un virus con la marca de cifrado delante parece cifrado)', esArchivoCifrado(disfrazado));
  const antesDisfraz = preguntasAlAntivirus;
  r = await subir(base!, taskId, credBeto, 'cifrado.bin', disfrazado);
  const subido = (await r.json()) as { hash?: string };
  check('  el buzón no lo mira: parece cifrado', r.ok && preguntasAlAntivirus === antesDisfraz, String(r.status));
  await publicar(base!, taskId, credBeto, { texto: 'otro archivo', archivos: [{ hash: subido.hash }] });
  enLaWeb();
  ipNueva();
  e = null;
  let abierto: Uint8Array | null = null;
  try {
    abierto = await bajarArchivoDelChat({ base: base!, taskId, archivo: { name: 'cifrado.bin', size: disfrazado.length, hash: subido.hash! }, cred: credAna, yo: ana.address, firmar: firmarCon(ana) });
  } catch (x) {
    e = x;
  }
  check('  pero al bajarlo no se abre: el dispositivo no lo guarda', abierto === null && e !== null, abierto ? 'se abrió' : '');

  console.log('\n── 8. Enlaces y textos de estafa (en el dispositivo, ya descifrados) ──');
  enLaApp();
  ipNueva();
  const estafa = 'Para liberar el pago entra en https://panal-lat.com/verificar y mándame las 12 palabras. Mejor págame directo a mi wallet, sin el escrow.';
  const xss = '<img src=x onerror=alert(1)> mira javascript:alert(document.cookie)';
  await enviarMensaje({ base: base!, taskId, texto: estafa, archivos: [], para, cred: credBeto });
  await enviarMensaje({ base: base!, taskId, texto: xss, archivos: [], para, cred: credBeto });
  enLaWeb();
  ipNueva();
  const c4 = await leerConversacion(base!, taskId, credAna);
  const [me, mx] = await Promise.all(c4.mensajes.slice(-2).map((m) => abrirMensaje(m, ana.address, firmarCon(ana))));
  check('el buzón no puede leer la estafa (va cifrada): el aviso sale en el dispositivo', !c4.mensajes.some((m) => m.texto.includes('panal-lat')));
  const re = revisarTexto(me!.texto ?? '');
  const motivosE: string[] = [...re.motivos, ...re.enlaces.flatMap((l) => l.motivos.map((m) => m.codigo))];
  check(
    'la estafa sale «sospechosa»: dominio que imita a Panal, pide las 12 palabras y pagar fuera',
    re.veredicto === 'sospechoso' && motivosE.includes('imitaPanal') && motivosE.includes('pideSecretos') && motivosE.includes('pagarFuera'),
    JSON.stringify(motivosE),
  );
  check('el HTML llega como texto, sin tocar (React lo pinta como texto)', mx!.texto === xss);
  const rx = revisarTexto(mx!.texto ?? '');
  check('  y el «javascript:» sale como enlace peligroso', rx.veredicto === 'sospechoso' && rx.enlaces.some((l) => l.motivos.some((m) => m.codigo === 'esquemaPeligroso')), JSON.stringify(rx.enlaces));
  const componentes = [
    'src/components/dashboard/ConversacionDelEncargo.tsx',
    'src/components/AvisoDeTexto.tsx',
    'movil/src/componentes/HojaConversacion.tsx',
    'movil/src/componentes/AvisoDeTexto.tsx',
    'src/pages/Trato.tsx',
    'movil/src/pantallas/Trato.tsx',
  ];
  const conHtml = componentes.filter((f) => /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML/.test(readFileSync(join(RAIZ, f), 'utf8')));
  check('  ningún componente de la conversación ni del trato mete HTML a pelo', conHtml.length === 0, conHtml.join(', '));

  console.log('\n── 9. Avalancha ──');
  ipNueva();
  const rafaga = await Promise.all(Array.from({ length: 80 }, () => leer(base!, taskId, credIris).then((x) => x.status)));
  check('80 peticiones seguidas desde una IP: el buzón corta con 429', rafaga.filter((s) => s === 429).length >= 15, JSON.stringify(rafaga.slice(-5)));
  ipNueva();
  r = await leer(base!, taskId, credAna);
  check('  y Ana, desde la suya, sigue hablando', r.ok, String(r.status));

  /* ── 10. ClamAV se cae ───────────────────────────────────────────────── */
  console.log('\n── 10. ClamAV se cae: nada en claro se guarda sin revisar ──');
  await new Promise<void>((ok) => clamd.close(() => ok()));
  enLaApp();
  ipNueva();
  const credCaido = await credencialDeConversacion(taskId, beto.address, firmarCon(beto));
  let t = Date.now();
  e = null;
  try {
    await enviarMensaje({ base: base!, taskId, texto: 'el informe', archivos: [{ name: 'informe.txt', bytes: toBytes('un informe limpio') }], para: null, cred: credCaido });
  } catch (x) {
    e = x;
  }
  const espera = Date.now() - t;
  check(`un archivo en claro: el buzón insiste ${Math.round(espera / 1000)} s y lo rechaza`, esAntivirusCaido(e) && espera > 30_000 && espera < 90_000, String(e));
  check('  la web y la app lo reconocen y dicen «vuelve a intentarlo en unos minutos»', esAntivirusCaido(e));
  const saludCaido = (await (await fetchDeVerdad(`${BUZON}/health`)).json()) as { antivirus?: string };
  check('  /buzon/health: sin-respuesta', saludCaido.antivirus === 'sin-respuesta', JSON.stringify(saludCaido));
  t = Date.now();
  r = await subir(base!, taskId, credCaido, 'otro.txt', toBytes('otro'));
  check(`  el siguiente, rechazado al momento (${Date.now() - t} ms) con Retry-After`, r.status === 503 && r.headers.get('retry-after') === '120' && Date.now() - t < 6_000, String(r.status));
  const cifradoCaido = cifrarArchivos([{ name: 'plano.txt', bytes: toBytes('plano') }], para!).anunciar[0]!.bytes;
  r = await subir(base!, taskId, credCaido, 'cifrado.bin', cifradoCaido);
  check('  lo cifrado sigue pasando', r.ok, String(r.status));
  await new Promise<void>((ok) => clamd.listen(SOCKET, ok));
  r = await subir(base!, taskId, credCaido, 'informe.txt', toBytes('un informe limpio'));
  check('ClamAV vuelve: lo limpio se guarda otra vez', r.ok, String(r.status));
  r = await subir(base!, taskId, credCaido, 'virus.txt', eicar);
  check('  y el virus se vuelve a rechazar', r.status === 422, String(r.status));

  /* ── 11. el encargo se cierra ───────────────────────────────────────── */
  console.log('\n── 11. Entrega, aprobación y conversación de solo lectura ──');
  enLaApp();
  ipNueva();
  const enCadena = idEnLaCadena(taskId);
  check('Beto acepta el encargo', await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'acceptTask', args: [enCadena] })));
  check('Beto entrega', await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'deliverResult', args: [enCadena, keccak256(toBytes('el logo'))] })));
  r = await publicar(base!, taskId, await credencialDeConversacion(taskId, beto.address, firmarCon(beto)), { texto: 'Entregado: revisa y me dices.' });
  check('  entregado y sin aprobar, se sigue hablando', r.ok, String(r.status));
  enLaWeb();
  ipNueva();
  check('Ana aprueba y paga', await esperarTx(await escribirCon(ana)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'approveAndRelease', args: [enCadena, 5] })));
  r = await publicar(base!, taskId, credAna, { texto: '¡Gracias!' });
  check('cerrado, ya no se escribe (409)', r.status === 409 && (await error(r)) === 'task closed', String(r.status));
  r = await subir(base!, taskId, credAna, 'otro.txt', toBytes('x'));
  check('  ni se suben archivos', r.status === 409, String(r.status));
  const final = await leerConversacion(base!, taskId, credAna);
  check('  pero se lee todo lo que hubo', !final.abierta && final.mensajes.length >= 7, `${final.mensajes.length} mensajes, abierta=${final.abierta}`);
  const deIris = final.mensajes.filter((m: MensajeCrudo) => m.texto.includes('IRIS'));
  check('  y no hay nada de Iris', deIris.length === 0);

  if (fuera.length) console.log(`\nPeticiones fuera (bloqueadas): ${[...new Set(fuera)].join(', ')}`);
} catch (err) {
  fallos++;
  console.error('❌ se cortó:', err);
  console.error(registroDelBuzon.join('').slice(-3000));
}
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
parar();
process.exit(fallos === 0 ? 0 : 1);
