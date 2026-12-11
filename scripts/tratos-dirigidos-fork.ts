/**
 * Tratos por dirección de punta a punta, con dinero de mentira en una copia de
 * Monad y el buzón de producción tal cual se arranca en el servidor.
 *
 *   npx tsx scripts/tratos-dirigidos-fork.ts
 *
 * NECESITA ANVIL (Foundry), y por eso no va en la CI. Arranca aquí mismo dos
 * procesos en puertos libres y los para al acabar:
 *   - anvil, con una copia de mainnet (el escrow, el registro y todo lo V3
 *     desplegado de verdad);
 *   - el buzón (`bot/src/index.ts` con BOT_MODE=buzon), leyendo esa copia,
 *     con una carpeta temporal y sin ningún `.env`.
 * La web y la app son su código de verdad (`src/lib/*`): se pasa de una a otra
 * cambiando de dónde sale la semilla poscuántica, como en
 * `test-poscuantico-web.ts`. Cada persona llega al buzón desde su IP.
 *
 *   Ana   — la web con una wallet de navegador (sin semilla: X25519).
 *   Beto  — la app, con 12 palabras (X-Wing).
 *   Carla — otra cuenta de la app, para un trato de app a app.
 *   Iris  — una intrusa.
 *
 * El circuito: Ana dirige un trato a la dirección de Beto → Beto lo ve en su
 * bandeja, abre la invitación y contraoferta → Ana acepta → Beto se da de alta
 * para cobrar → Ana paga en el escrow → Beto lee el encargo y entrega → Ana
 * comprueba la entrega con la cadena, la abre y aprueba → Beto cobra. Por el
 * camino, lo que no debe poder hacer Iris; y al final, un trato de app a app
 * poscuántico entero y un bloqueo.
 *
 * Las cuentas son nuevas en cada pasada y solo tienen MON en la copia.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWalletClient, http, keccak256, parseEther, toBytes, type Address, type Hex } from 'viem';
import { english, generateMnemonic, mnemonicToAccount, privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import {
  descifrarOferta,
  esPoscuantico,
  idEnLaCadena,
  nuevaClaveDeTrato,
  nuevoIdDeTrato,
  ofertaVigente,
  panalEscrowV2_5Abi,
  type TerminosDeTrato,
} from '@panal/sdk';
import { BUZON_BASE, buildResultUrl, cabecerasFirma, expiraEn, resultSignMessage, urlDeBuzon } from '../src/lib/botEndpoint';
import { activeChain, publicClient, PANAL_ESCROW_V2_5_ADDRESS } from '../src/contracts/config';
import { abrirTexto, fijarFuenteDeSemillaPoscuantica, miClave, publicarMiClave, tieneClavePublicada } from '../src/lib/cifrado';
import {
  abrirInvitacion,
  aceptarTrato,
  bloquearCuenta,
  claveGuardada,
  contraofertar,
  crearTrato,
  destinoDeTrato,
  ErrorDeTrato,
  hayFirmaDeBandeja,
  leerBandeja,
  leerTrato,
} from '../src/lib/tratos';
import { falloDeDirigido } from '../src/lib/fallosDeTrato';
import { pagarTrato } from '../src/lib/pagarTrato';
import { fichaParaCobrar, puedeCobrar, registrarParaCobrar } from '../src/lib/registrarParaCobrar';
import { entregarEnBuzon, leerLoPedido } from '../src/lib/entregaDeEncargo';
import { semillaDePalabras } from '../movil/src/lib/semillaDePalabras';

/* ── anvil y el buzón ───────────────────────────────────────────────── */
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
const carpeta = mkdtempSync(join(tmpdir(), 'panal-tratos-fork-'));
const anvil = spawn('anvil', ['--fork-url', 'https://rpc.monad.xyz', '--port', String(PUERTO_ANVIL), '--silent'], { stdio: 'ignore' });
// En una carpeta vacía: dotenv lee el `.env` de donde arranca, y aquí no hay ninguno.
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
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const parar = () => {
  buzon.kill();
  anvil.kill();
};
process.on('exit', parar);
const esperar = async (nombre: string, listo: () => Promise<boolean>) => {
  for (let i = 0; i < 120; i++) {
    if (await listo().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  parar();
  throw new Error(`${nombre} no arranca`);
};
await esperar('anvil', async () => {
  const r = await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
  return r.ok;
});
// Contesta 403 a una bandeja sin firma: está en marcha y con los tratos encendidos.
await esperar('el buzón', async () => (await fetch(`${BUZON}/tratos/bandeja`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 403);

/* ── el entorno: localStorage, el buzón local y el fork ─────────────────── */
const almacen = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, String(v)),
  removeItem: (k: string) => void almacen.delete(k),
  clear: () => almacen.clear(),
};
const fetchDeVerdad = globalThis.fetch;
const fuera: string[] = [];
// Cada persona llega desde su IP, como detrás de Caddy (el buzón se fía de
// X-Forwarded-For solo si la conexión es de loopback). Una red por pasada,
// para que los límites por IP de una pasada no cuenten en la siguiente.
const red = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
let ip = `${red}.1`;
const desde = (n: number) => void (ip = `${red}.${n}`);
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
  if (u.startsWith(BUZON_BASE)) {
    const headers = new Headers(init?.headers);
    headers.set('x-forwarded-for', ip);
    return fetchDeVerdad(BUZON + u.slice(BUZON_BASE.length), { ...init, headers });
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
const firmas: Record<string, string[]> = {};
const firmarCon = (c: Cuenta) => (m: string) => {
  (firmas[c.address] ??= []).push(m.split('\n')[0]!);
  return c.signMessage({ message: m });
};
const escribirCon = (c: Cuenta) => {
  const w = createWalletClient({ account: c, chain: activeChain, transport: http(ANVIL) });
  return (ll: { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint }) =>
    w.writeContract({ address: ll.address, abi: ll.abi as never, functionName: ll.functionName as never, args: ll.args as never, value: ll.value } as never) as Promise<Hex>;
};
const esperarTx = async (h: Hex) => (await publicClient.waitForTransactionReceipt({ hash: h })).status === 'success';
const partesDe = (sobre: string) => (JSON.parse(sobre) as { para: { a: string; x?: string }[] }).para;
const corta = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/* ── las cuentas ───────────────────────────────────────────────────────── */
const fraseBeto = generateMnemonic(english);
const fraseCarla = generateMnemonic(english);
const ana = privateKeyToAccount(generatePrivateKey());
const beto = mnemonicToAccount(fraseBeto);
const carla = mnemonicToAccount(fraseCarla);
const iris = privateKeyToAccount(generatePrivateKey());
const semillas = new Map<string, Uint8Array>([
  [beto.address.toLowerCase(), await semillaDePalabras(fraseBeto)],
  [carla.address.toLowerCase(), await semillaDePalabras(fraseCarla)],
]);
const enLaApp = () => fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
const enLaWeb = () => fijarFuenteDeSemillaPoscuantica(null);
const ANA = 1, BETO = 2, CARLA = 3, IRIS = 4, DORA = 5;
for (const c of [ana, beto, carla, iris]) await rpc('anvil_setBalance', [c.address, `0x${parseEther('20').toString(16)}`]);

console.log(`Ana ${corta(ana.address)} (web) · Beto ${corta(beto.address)} (app) · Carla ${corta(carla.address)} (app) · Iris ${corta(iris.address)}`);

try {
  /* ── 1. Beto ya usa Panal en la app ─────────────────────────────────── */
  console.log('\n── 1. Beto usa Panal en la app: publica sus claves ──');
  enLaApp();
  desde(BETO);
  // La bandeja enseña «Recibe tratos en tu dirección» solo con un «no» del buzón.
  check('sin clave, el buzón dice que no tiene (y la bandeja avisa)', (await tieneClavePublicada(beto.address)) === false);
  const pb = await publicarMiClave(beto.address, firmarCon(beto));
  check('  y tras publicarla, que sí (el aviso se va)', (await tieneClavePublicada(beto.address)) === true);
  check('Beto publica la clave de siempre y la poscuántica', pb.poscuantica && !!pb.yo.poscuantica);
  enLaWeb();
  check('Ana todavía no tiene clave: no usa Panal para recibir', (await destinoDeTrato(ana.address)) === null);
  {
    // Con el buzón inalcanzable no se sabe, y no es un «no»: no se avisa en falso.
    const antes = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
    const sinBuzon = await tieneClavePublicada(ana.address).finally(() => void (globalThis.fetch = antes));
    check('  con el buzón caído, «no se sabe» (null), no un «no»', sinBuzon === null);
  }

  /* ── 2. Ana, en la web, le manda un trato a su dirección ─────────────── */
  console.log('\n── 2. Ana le manda un trato a la dirección de Beto ──');
  desde(ANA);
  const destino = await destinoDeTrato(beto.address);
  check('la web ve que Beto usa Panal, con clave poscuántica', !!destino && typeof destino.poscuantica === 'string');
  const id = nuevoIdDeTrato();
  const clave = nuevaClaveDeTrato();
  const T1: TerminosDeTrato = { precio: '0.5', moneda: 'MON', plazoDias: 3 };
  const creado = await crearTrato({
    id,
    clave,
    de: ana.address,
    rol: 'paga',
    terminos: T1,
    contenido: { nombre: 'Ana', descripcion: 'Traduce mi menú al inglés, 40 platos.' },
    firmar: firmarCon(ana),
    para: destino!,
  });
  check('el buzón lo acepta, con Beto fijado como la otra parte', creado.otra === beto.address && creado.estado === 'negociando');
  const inv = partesDe(creado.invitacion!);
  check('la invitación va para Beto con X-Wing (parte poscuántica)', inv.some((p) => p.a === beto.address.toLowerCase() && typeof p.x === 'string'));
  check('  y no lleva ni la clave ni la descripción a la vista', !creado.invitacion!.includes(clave) && !creado.invitacion!.includes('menú'));
  check('Ana guarda la clave en su navegador', claveGuardada(id) === clave);

  /* ── 3. Beto lo ve en su bandeja de la app ───────────────────────────── */
  console.log('\n── 3. Beto lo ve en su bandeja y lo abre ──');
  enLaApp();
  desde(BETO);
  almacen.clear(); // otro aparato: el teléfono de Beto no tiene nada de Ana
  const b1 = await leerBandeja(beto.address, firmarCon(beto));
  check('el trato de Ana está en la bandeja de Beto', !!b1?.tratos.some((t) => t.id === id));
  const antes = (firmas[beto.address] ?? []).length;
  check('  la firma de la bandeja queda guardada un día', hayFirmaDeBandeja(beto.address));
  const b2 = await leerBandeja(beto.address);
  check('  y mirarla otra vez no pide firma', !!b2 && (firmas[beto.address] ?? []).length === antes);
  const recibido = b1!.tratos.find((t) => t.id === id)!;
  const deLaInvitacion = await abrirInvitacion(recibido, beto.address, firmarCon(beto));
  check('Beto abre la invitación con su semilla y saca la clave del trato', deLaInvitacion === clave);
  const contenido = descifrarOferta(ofertaVigente(recibido)!.sobre, deLaInvitacion!, id);
  check('  y lee lo que pide Ana', contenido?.descripcion === 'Traduce mi menú al inglés, 40 platos.');

  /* ── 4. ataques ──────────────────────────────────────────────────────── */
  console.log('\n── 4. Lo que no puede hacer nadie más ──');
  enLaWeb();
  desde(IRIS);
  almacen.clear(); // el navegador de Iris no tiene la firma de Beto
  let e: unknown = null;
  try {
    await leerBandeja(beto.address, async (m) => iris.signMessage({ message: m }));
  } catch (x) {
    e = x;
  }
  check('Iris no lee la bandeja de Beto firmando ella', e instanceof ErrorDeTrato && e.status === 403);
  almacen.clear();
  check('Iris no abre la invitación', (await abrirInvitacion(recibido, iris.address, firmarCon(iris))) === null);
  e = null;
  try {
    await contraofertar({ trato: recibido, clave, de: iris.address, rol: 'cobra', terminos: T1, contenido: { nombre: 'Iris', descripcion: 'yo lo hago' }, firmar: firmarCon(iris) });
  } catch (x) {
    e = x;
  }
  check('  ni con la clave entera entra en el trato: ya es de Beto', e instanceof ErrorDeTrato && e.status === 403);
  e = null;
  try {
    await crearTrato({ id: nuevoIdDeTrato(), clave: nuevaClaveDeTrato(), de: iris.address, rol: 'paga', terminos: T1, contenido: { nombre: 'x', descripcion: 'x' }, firmar: firmarCon(iris), para: { ...destino!, cuenta: ana.address } });
  } catch (x) {
    e = x;
  }
  check(
    'a quien no usa Panal no se le dirige: la web dice «no tiene clave»',
    e instanceof ErrorDeTrato && falloDeDirigido(e.codigo) === 'sinClaveDestino',
    e instanceof ErrorDeTrato ? `${e.status} ${e.codigo}` : String(e),
  );

  /* ── 5. negocian ─────────────────────────────────────────────────────── */
  console.log('\n── 5. Beto contraoferta en la app y Ana acepta en la web ──');
  enLaApp();
  desde(BETO);
  const T2: TerminosDeTrato = { precio: '0.6', moneda: 'MON', plazoDias: 3 };
  const tras = await contraofertar({
    trato: (await leerTrato(id))!,
    clave,
    de: beto.address,
    rol: 'cobra',
    terminos: T2,
    contenido: { nombre: 'Beto', descripcion: 'Traduce mi menú al inglés, 40 platos.' },
    firmar: firmarCon(beto),
  });
  check('la contraoferta de Beto entra (sin el acceso del enlace: ya es la otra parte)', tras.ofertas.length === 2);
  enLaWeb();
  desde(ANA);
  almacen.set('panal:tratos', JSON.stringify([{ id, clave, ts: Date.now() }]));
  const aceptado = await aceptarTrato((await leerTrato(id))!, clave, ana.address, firmarCon(ana));
  check('Ana acepta: el trato queda cerrado en 0,6 MON', aceptado.estado === 'aceptado');

  /* ── 6. Beto se da de alta para cobrar ───────────────────────────────── */
  console.log('\n── 6. Beto se da de alta para cobrar (registro V3 del fork) ──');
  enLaApp();
  desde(BETO);
  await registrarParaCobrar({
    yo: beto.address,
    ficha: fichaParaCobrar(beto.address, 'Beto', 'Traducciones', ''),
    terminos: T2,
    yaRegistrada: false,
    escribir: escribirCon(beto),
    firmar: firmarCon(beto),
    alAvanzar: () => undefined,
  });
  const pc = await puedeCobrar(beto.address, activeChain.id);
  check('Beto queda activo en el registro y con su clave', pc.registrada && pc.clave);

  /* ── 7. Ana paga por el escrow ───────────────────────────────────────── */
  console.log('\n── 7. Ana paga en el escrow V3 ──');
  enLaWeb();
  desde(ANA);
  const aPagar = (await leerTrato(id))!;
  const vigente = ofertaVigente(aPagar)!;
  const pago = await pagarTrato({
    id,
    trato: aPagar,
    clave,
    oferta: vigente,
    contenido: { nombre: 'Beto', descripcion: 'Traduce mi menú al inglés, 40 platos.' },
    yo: ana.address,
    cobra: beto.address,
    escribir: escribirCon(ana),
    firmar: firmarCon(ana),
    alAvanzar: () => undefined,
  });
  check('createTask en el fork, el encargo al buzón y el número al trato', pago.enviado && pago.apuntado, JSON.stringify({ e: pago.enviado, a: pago.apuntado }));
  const tPagado = (await leerTrato(id))!;
  check('el buzón comprobó el pago en la cadena: el trato está pagado', tPagado.estado === 'pagado', tPagado.estado);
  const fila = (await publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [idEnLaCadena(pago.taskId)] })) as {
    client: Address;
    worker: Address;
    amount: bigint;
  };
  check('en la cadena: Ana paga 0,6 MON a Beto', fila.client === ana.address && fila.worker === beto.address && fila.amount === parseEther('0.6'));

  const almacenDeAna = new Map(almacen);

  /* ── 8. Beto lee el encargo y entrega ────────────────────────────────── */
  console.log('\n── 8. Beto lee el encargo en la app, acepta y entrega ──');
  enLaApp();
  desde(BETO);
  const pedido = await leerLoPedido({ botUrl: urlDeBuzon(beto.address), taskId: pago.taskId, yo: beto.address, firmar: firmarCon(beto) });
  check('Beto lee el encargo cifrado', pedido.cifrado && !!pedido.texto?.includes('Traduce mi menú'));
  enLaWeb();
  const sobres = JSON.parse(almacenDeAna.get('panal:taskSobres:v1') ?? '{}') as Record<string, string>;
  const sobreEncargo = Object.values(sobres)[0] ?? '';
  const pEnc = partesDe(sobreEncargo);
  check(
    'el encargo: la parte de Beto con X-Wing; la de Ana (web), en X25519',
    pEnc.some((p) => p.a === beto.address.toLowerCase() && typeof p.x === 'string') && pEnc.some((p) => p.a === ana.address.toLowerCase() && p.x === undefined),
  );
  enLaApp();
  check('Beto acepta el encargo', await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'acceptTask', args: [idEnLaCadena(pago.taskId)] })));
  const entrega = await entregarEnBuzon({
    botUrl: urlDeBuzon(beto.address),
    taskId: pago.taskId,
    cliente: ana.address,
    yo: beto.address,
    texto: 'MENU — 1. Salteña: baked empanada…',
    adjuntos: [],
    firmar: firmarCon(beto),
  });
  const pe = partesDe(entrega);
  check('la entrega va cifrada para Ana y Beto', pe.some((p) => p.a === ana.address.toLowerCase()) && pe.some((p) => p.a === beto.address.toLowerCase()));
  check('  la parte de Beto con X-Wing', pe.some((p) => p.a === beto.address.toLowerCase() && typeof p.x === 'string'));
  check(
    'Beto marca la entrega en la cadena',
    await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'deliverResult', args: [idEnLaCadena(pago.taskId), keccak256(toBytes(entrega))] })),
  );

  /* ── 9. Ana la abre, la comprueba y aprueba ──────────────────────────── */
  console.log('\n── 9. Ana abre la entrega en la web, la comprueba y paga ──');
  enLaWeb();
  desde(ANA);
  const expira = expiraEn();
  const firmaR = await firmarCon(ana)(resultSignMessage(pago.taskId, expira));
  const res = await fetch(buildResultUrl(urlDeBuzon(beto.address), pago.taskId), { headers: cabecerasFirma(ana.address, firmaR, expira) });
  const texto = ((await res.json()) as { resultText?: string }).resultText ?? '';
  const enCadena = (await publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [idEnLaCadena(pago.taskId)] })) as { resultHash: Hex };
  check('lo que da el buzón es lo anclado en la cadena', keccak256(toBytes(texto)) === enCadena.resultHash);
  check('Ana la abre con su clave', (await abrirTexto(texto, ana.address, firmarCon(ana))).legible?.startsWith('MENU — 1. Salteña') === true);
  desde(IRIS);
  const resIris = await fetch(buildResultUrl(urlDeBuzon(beto.address), pago.taskId), {
    headers: cabecerasFirma(iris.address, await iris.signMessage({ message: resultSignMessage(pago.taskId, expira) }), expira),
  });
  check('Iris no baja la entrega', resIris.status === 403 || resIris.status === 401, String(resIris.status));
  desde(ANA);
  const NATIVO = '0x0000000000000000000000000000000000000000' as Address;
  const pendiente = () =>
    publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'pendingWithdrawals', args: [NATIVO, beto.address] }) as Promise<bigint>;
  const saldoAntes = await publicClient.getBalance({ address: beto.address });
  const pendienteAntes = await pendiente();
  check('Ana aprueba y libera el pago', await esperarTx(await escribirCon(ana)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'approveAndRelease', args: [idEnLaCadena(pago.taskId), 5] })));
  const cobrado = (await pendiente()) - pendienteAntes;
  if (cobrado > 0n) await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'withdraw', args: [NATIVO] }));
  const saldoDespues = await publicClient.getBalance({ address: beto.address });
  const neto = saldoDespues - saldoAntes;
  check(
    `Beto cobra ${(Number(cobrado || neto) / 1e18).toFixed(4)} MON (0,6 menos la comisión) y le llegan a la wallet`,
    neto > parseEther('0.5') && neto <= parseEther('0.6'),
    `pendiente ${cobrado} · neto ${neto}`,
  );

  /* ── 10. de app a app: todo poscuántico ──────────────────────────────── */
  console.log('\n── 10. De app a app: poscuántico entero ──');
  enLaApp();
  desde(CARLA);
  await publicarMiClave(carla.address, firmarCon(carla));
  desde(BETO);
  const id2 = nuevoIdDeTrato();
  const clave2 = nuevaClaveDeTrato();
  const t2 = await crearTrato({
    id: id2,
    clave: clave2,
    de: beto.address,
    rol: 'cobra',
    terminos: { precio: '2', moneda: 'MON', plazoDias: 5 },
    contenido: { nombre: 'Beto', descripcion: 'Te diseño el logo.' },
    firmar: firmarCon(beto),
    para: (await destinoDeTrato(carla.address))!,
  });
  check('la invitación de Beto a Carla es poscuántica entera (las dos partes con X-Wing)', esPoscuantico(t2.invitacion!));
  almacen.clear();
  desde(CARLA);
  const bc = await leerBandeja(carla.address, firmarCon(carla));
  check('Carla lo abre desde su bandeja', (await abrirInvitacion(bc!.tratos.find((t) => t.id === id2)!, carla.address, firmarCon(carla))) === clave2);
  almacen.clear();
  desde(BETO);
  const bb = await leerBandeja(beto.address, firmarCon(beto));
  check('Beto, desde otro teléfono, también lo abre (su parte va en la invitación)', (await abrirInvitacion(bb!.tratos.find((t) => t.id === id2)!, beto.address, firmarCon(beto))) === clave2);

  /* ── 11. bloquear ────────────────────────────────────────────────────── */
  console.log('\n── 11. Carla bloquea a Beto ──');
  desde(CARLA);
  const lista = await bloquearCuenta(carla.address, beto.address, true, firmarCon(carla));
  check('Carla bloquea a Beto', lista.includes(beto.address));
  desde(BETO);
  e = null;
  try {
    await crearTrato({ id: nuevoIdDeTrato(), clave: nuevaClaveDeTrato(), de: beto.address, rol: 'cobra', terminos: { precio: '1', moneda: 'MON', plazoDias: 5 }, contenido: { nombre: 'Beto', descripcion: 'otra vez' }, firmar: firmarCon(beto), para: (await destinoDeTrato(carla.address))! });
  } catch (x) {
    e = x;
  }
  check('Beto ya no le puede mandar más', e instanceof ErrorDeTrato && falloDeDirigido(e.codigo) === 'bloqueado');
  almacen.clear();
  desde(CARLA);
  const bcb = await leerBandeja(carla.address, firmarCon(carla));
  check('  y su trato desaparece de la bandeja de Carla', !bcb!.tratos.some((t) => t.id === id2) && bcb!.bloqueados.includes(beto.address));

  /* ── 12. firmas ──────────────────────────────────────────────────────── */
  console.log('\n── 12. La clave de cifrado pedida dos veces a la vez sale de una firma ──');
  enLaWeb();
  desde(DORA);
  const dora = privateKeyToAccount(generatePrivateKey());
  await Promise.all([miClave(dora.address, firmarCon(dora)), miClave(dora.address, firmarCon(dora))]);
  check('una sola firma', (firmas[dora.address] ?? []).length === 1, String((firmas[dora.address] ?? []).length));

  console.log('\nFirmas de cada uno:');
  for (const [c, l] of Object.entries(firmas)) console.log(`  ${corta(c)}: ${l.length} — ${[...new Set(l)].join(' | ')}`);
  if (fuera.length) console.log(`\nPeticiones fuera (bloqueadas): ${[...new Set(fuera)].join(', ')}`);
} catch (err) {
  fallos++;
  console.error('❌ se cortó:', err);
}
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
parar();
process.exit(fallos === 0 ? 0 : 1);
