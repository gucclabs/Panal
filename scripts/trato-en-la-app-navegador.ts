/**
 * Un trato pagado y entregado, abierto en la APP de verdad (Chromium sin
 * cabeza, con el tamaño de un teléfono), contra una copia de Monad y el buzón
 * local. Comprueba los dos fallos que se vieron en la 2.54:
 *
 *   - los textos largos (un enlace, una palabra sin espacios, un nombre largo)
 *     se salían de la pantalla del trato;
 *   - con la entrega hecha, quien paga no tenía dónde liberar el pago: la hoja
 *     de aprobar solo se abría desde el chat de agentes.
 *
 * Ana paga (en la app, con su llavero); Beto cobra y entrega desde Node. Al
 * final Ana aprueba desde la pantalla del trato y el encargo queda completado
 * en la cadena.
 *
 * No va en el CI (necesita Chromium y anvil). Uso:
 *   pnpm --filter @panal/sdk build && pnpm exec tsx scripts/trato-en-la-app-navegador.ts
 * Con `CHROMIUM=/ruta/al/navegador` si no está en /usr/bin/chromium-browser,
 * y `CAPTURAS=/carpeta` para guardar las capturas.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWalletClient, http, keccak256, parseEther, toBytes, type Address, type Hex } from 'viem';
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts';
import { EstadoV2_5, idEnLaCadena, nuevaClaveDeTrato, nuevoIdDeTrato, ofertaVigente, panalEscrowV2_5Abi, type TerminosDeTrato } from '@panal/sdk';
import { BUZON_BASE, urlDeBuzon } from '../src/lib/botEndpoint';
import { activeChain, publicClient, PANAL_ESCROW_V2_5_ADDRESS } from '../src/contracts/config';
import { fijarFuenteDeSemillaPoscuantica, publicarMiClave } from '../src/lib/cifrado';
import { aceptarTrato, contraofertar, crearTrato, leerTrato } from '../src/lib/tratos';
import { pagarTrato } from '../src/lib/pagarTrato';
import { fichaParaCobrar, registrarParaCobrar } from '../src/lib/registrarParaCobrar';
import { entregarEnBuzon } from '../src/lib/entregaDeEncargo';
import { semillaDePalabras } from '../movil/src/lib/semillaDePalabras';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const CAPTURAS = process.env.CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });

const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ── anvil, el buzón y la app ──────────────────────────────────────────── */
const [PUERTO_ANVIL, PUERTO_BUZON, PUERTO_APP, PUERTO_CDP] = [await puertoLibre(), await puertoLibre(), await puertoLibre(), await puertoLibre()];
const ANVIL = `http://127.0.0.1:${PUERTO_ANVIL}`;
const BUZON = `http://127.0.0.1:${PUERTO_BUZON}/buzon`;
const APP = `http://127.0.0.1:${PUERTO_APP}`;
const carpeta = mkdtempSync(join(tmpdir(), 'panal-trato-app-'));
// El Chromium de snap no ve /tmp: su perfil va en el HOME.
const perfil = mkdtempSync(join(homedir(), 'snap', 'chromium', 'common', 'perfil-prueba-'));
const procesos: ChildProcess[] = [];
const lanzar = (cmd: string, args: string[], opciones: Parameters<typeof spawn>[2]) => {
  const p = spawn(cmd, args, opciones);
  procesos.push(p);
  return p;
};
const parar = () => {
  for (const p of procesos) p.kill();
  rmSync(perfil, { recursive: true, force: true });
  rmSync(carpeta, { recursive: true, force: true });
};
process.on('exit', parar);
// Cortada por `timeout` (SIGTERM) o a mano: 'exit' no llega solo, y quedarían anvil, Chromium y su perfil.
for (const senal of ['SIGTERM', 'SIGINT'] as const) process.on(senal, () => process.exit(130));

lanzar('anvil', ['--fork-url', 'https://rpc.monad.xyz', '--port', String(PUERTO_ANVIL), '--silent'], { stdio: 'ignore' });
lanzar(join(RAIZ, 'node_modules/.bin/tsx'), [join(RAIZ, 'bot/src/index.ts')], {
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
lanzar(join(RAIZ, 'movil/node_modules/.bin/vite'), ['--port', String(PUERTO_APP), '--strictPort', '--host', '127.0.0.1'], {
  cwd: join(RAIZ, 'movil'),
  stdio: 'ignore',
});

const esperar = async (nombre: string, listo: () => Promise<boolean>) => {
  for (let i = 0; i < 180; i++) {
    if (await listo().catch(() => false)) return;
    await dormir(500);
  }
  throw new Error(`${nombre} no arranca`);
};
await esperar('anvil', async () => (await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' })).ok);
await esperar('el buzón', async () => (await fetch(`${BUZON}/tratos/bandeja`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 403);
await esperar('la app', async () => (await fetch(APP)).ok);

/* ── Node: el mismo desvío que en los otros ensayos del fork ───────────── */
const almacen = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, String(v)),
  removeItem: (k: string) => void almacen.delete(k),
  clear: () => almacen.clear(),
};
const fetchDeVerdad = globalThis.fetch;
const red = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
let ip = `${red}.1`;
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
  if (u.startsWith(BUZON_BASE)) {
    const headers = new Headers(init?.headers);
    headers.set('x-forwarded-for', ip);
    return fetchDeVerdad(BUZON + u.slice(BUZON_BASE.length), { ...init, headers });
  }
  if (u.startsWith('https://rpc.monad.xyz') || u.startsWith(ANVIL)) return fetchDeVerdad(ANVIL, init);
  return Promise.reject(new Error(`sin red en la prueba: ${u}`));
}) as typeof fetch;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const rpc = async (method: string, params: unknown[]) =>
  (await (await fetchDeVerdad(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()) as { result?: unknown };
type Cuenta = ReturnType<typeof mnemonicToAccount>;
const firmarCon = (c: Cuenta) => (m: string) => c.signMessage({ message: m });
const escribirCon = (c: Cuenta) => {
  const w = createWalletClient({ account: c, chain: activeChain, transport: http(ANVIL) });
  return (ll: { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint }) =>
    w.writeContract({ address: ll.address, abi: ll.abi as never, functionName: ll.functionName as never, args: ll.args as never, value: ll.value } as never) as Promise<Hex>;
};
const esperarTx = async (h: Hex) => (await publicClient.waitForTransactionReceipt({ hash: h })).status === 'success';
const leerEncargo = async (taskId: bigint) =>
  (await publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [idEnLaCadena(taskId)] })) as {
    status: number;
  };

/* ── las cuentas: las dos de la app, con sus 12 palabras ───────────────── */
const fraseAna = generateMnemonic(english);
const fraseBeto = generateMnemonic(english);
const ana = mnemonicToAccount(fraseAna);
const beto = mnemonicToAccount(fraseBeto);
const semillas = new Map<string, Uint8Array>([
  [ana.address.toLowerCase(), await semillaDePalabras(fraseAna)],
  [beto.address.toLowerCase(), await semillaDePalabras(fraseBeto)],
]);
fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
for (const c of [ana, beto]) await rpc('anvil_setBalance', [c.address, `0x${parseEther('20').toString(16)}`]);

// Lo que rompía la pantalla: un enlace largo, una palabra sin espacios y un nombre largo.
const ENLACE = `https://ejemplo.com/${'carpeta-muy-larga/'.repeat(8)}archivo-final.pdf?token=${'a1b2c3d4'.repeat(10)}`;
const PALABRA = 'Supercalifragilisticoespialidoso'.repeat(5);
const NOMBRE_BETO = 'BetoTraduccionesProfesionalesSinEspacios'.padEnd(58, 'X');
const T1: TerminosDeTrato = { precio: '0.5', moneda: 'MON', plazoDias: 3 };
const T2: TerminosDeTrato = { precio: '0.6', moneda: 'MON', plazoDias: 3 };

/* ── los tratos, de punta a punta hasta la entrega (Node) ──────────────── */
console.log('── Los tratos: Ana paga y Beto entrega ──');
ip = `${red}.2`;
await publicarMiClave(beto.address, firmarCon(beto));
ip = `${red}.1`;
await publicarMiClave(ana.address, firmarCon(ana));
const pendienteDe = async (quien: Address) =>
  (await publicClient.readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'pendingWithdrawals', args: [NATIVE, quien] })) as bigint;
const NATIVE = '0x0000000000000000000000000000000000000000' as Address;

/**
 * Un trato que Ana paga a Beto. `contra`: Beto contraoferta con su nombre largo
 * y Ana acepta (el de los textos largos); sin ella, Beto acepta la de Ana.
 * `entregar`: Beto acepta el encargo y entrega.
 */
const tratoPagado = async ({ contra, entregar, descripcion }: { contra: boolean; entregar: boolean; descripcion: string }) => {
  const id = nuevoIdDeTrato();
  const clave = nuevaClaveDeTrato();
  ip = `${red}.1`;
  await crearTrato({ id, clave, de: ana.address, rol: 'paga', terminos: T1, contenido: { nombre: 'Ana', descripcion }, firmar: firmarCon(ana) });
  ip = `${red}.2`;
  let contenido = { nombre: 'Ana', descripcion };
  if (contra) {
    contenido = { nombre: NOMBRE_BETO, descripcion: `Lo hago por 0,6. Mira mis trabajos: ${ENLACE}` };
    await contraofertar({ trato: (await leerTrato(id))!, clave, de: beto.address, rol: 'cobra', terminos: T2, contenido, firmar: firmarCon(beto) });
    ip = `${red}.1`;
    await aceptarTrato((await leerTrato(id))!, clave, ana.address, firmarCon(ana));
  } else {
    await aceptarTrato((await leerTrato(id))!, clave, beto.address, firmarCon(beto));
  }
  if (!registrado) {
    ip = `${red}.2`;
    await registrarParaCobrar({
      yo: beto.address,
      ficha: fichaParaCobrar(beto.address, 'Beto', 'Traducciones', ''),
      terminos: contra ? T2 : T1,
      yaRegistrada: false,
      escribir: escribirCon(beto),
      firmar: firmarCon(beto),
      alAvanzar: () => undefined,
    });
    registrado = true;
  }
  ip = `${red}.1`;
  const aPagar = (await leerTrato(id))!;
  const pago = await pagarTrato({
    id,
    trato: aPagar,
    clave,
    oferta: ofertaVigente(aPagar)!,
    contenido,
    yo: ana.address,
    cobra: beto.address,
    escribir: escribirCon(ana),
    firmar: firmarCon(ana),
    alAvanzar: () => undefined,
  });
  const pagado = pago.enviado && pago.apuntado && (await leerTrato(id))!.estado === 'pagado';
  if (entregar) {
    ip = `${red}.2`;
    await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'acceptTask', args: [idEnLaCadena(pago.taskId)] }));
    const entrega = await entregarEnBuzon({
      botUrl: urlDeBuzon(beto.address),
      taskId: pago.taskId,
      cliente: ana.address,
      yo: beto.address,
      texto: 'MENU — 1. Salteña: baked empanada…',
      adjuntos: [],
      firmar: firmarCon(beto),
    });
    await esperarTx(await escribirCon(beto)({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'deliverResult', args: [idEnLaCadena(pago.taskId), keccak256(toBytes(entrega))] }));
  }
  return { id, clave, taskId: pago.taskId, pagado };
};
let registrado = false;

// A: los textos largos, y Ana aprueba desde el trato.
const A = await tratoPagado({ contra: true, entregar: true, descripcion: `Traduce el menú que está aquí: ${ENLACE}\n\n${PALABRA}` });
check('A: Ana paga y Beto entrega', A.pagado && (await leerEncargo(A.taskId)).status === EstadoV2_5.Entregada);
// B: Beto no lo acepta nunca. Pasado el plazo, Ana recupera el depósito.
const B = await tratoPagado({ contra: false, entregar: false, descripcion: 'Un logo para mi tienda.' });
check('B: pagado, y Beto no lo acepta', B.pagado && (await leerEncargo(B.taskId)).status === EstadoV2_5.Abierta);
// C: Beto entrega y Ana no hace nada. Pasada la revisión, Beto cobra sin ella.
const C = await tratoPagado({ contra: false, entregar: true, descripcion: 'Corrige este texto.' });
check('C: pagado y entregado', C.pagado && (await leerEncargo(C.taskId)).status === EstadoV2_5.Entregada);
const id = A.id;
const clave = A.clave;
const pago = A;

/* ── el navegador ─────────────────────────────────────────────────────── */
const CHROMIUM = process.env.CHROMIUM ?? '/usr/bin/chromium-browser';
lanzar(CHROMIUM, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PUERTO_CDP}`, `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
let wsUrl = '';
await esperar('Chromium', async () => {
  const lista = (await (await fetchDeVerdad(`http://127.0.0.1:${PUERTO_CDP}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  wsUrl = lista.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? '';
  return !!wsUrl;
});
const ws = new WebSocket(wsUrl);
await new Promise((ok, mal) => {
  ws.onopen = ok;
  ws.onerror = mal;
});
let n = 0;
const pendientes = new Map<number, { ok: (v: unknown) => void; mal: (e: Error) => void }>();
const oyentes: ((metodo: string, params: Record<string, unknown>) => void)[] = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: Record<string, unknown> };
  if (m.id !== undefined) {
    const p = pendientes.get(m.id);
    pendientes.delete(m.id);
    if (m.error) p?.mal(new Error(m.error.message));
    else p?.ok(m.result);
  } else if (m.method) for (const o of oyentes) o(m.method, m.params ?? {});
};
const cdp = <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) =>
  new Promise<T>((ok, mal) => {
    const i = ++n;
    pendientes.set(i, { ok: ok as (v: unknown) => void, mal });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluar = async <T>(expr: string): Promise<T> => {
  const r = await cdp<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string } } }>('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'error en la página');
  return r.result.value as T;
};
const capturar = async (nombre: string) => {
  if (!CAPTURAS) return;
  const { data } = await cdp<{ data: string }>('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(CAPTURAS, `${nombre}.png`), Buffer.from(data, 'base64'));
};
const esperarEn = async (nombre: string, expr: string, ms = 30_000): Promise<boolean> => {
  for (let t = 0; t < ms; t += 400) {
    if (await evaluar<boolean>(expr).catch(() => false)) return true;
    await dormir(400);
  }
  console.log(`   (no llegó: ${nombre})`);
  return false;
};
const hayTexto = (t: string) => `document.body.innerText.includes(${JSON.stringify(t)})`;
const pulsarTexto = (t: string) =>
  evaluar<boolean>(
    `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(t)})); if (!b) return false; b.click(); return true; })()`,
  );

/* La red de la página: la app local, y lo de fuera desviado a la copia. */
const CORS = [
  { name: 'access-control-allow-origin', value: APP },
  { name: 'access-control-allow-headers', value: '*' },
  { name: 'access-control-allow-methods', value: 'GET, POST, PUT, DELETE, OPTIONS' },
  { name: 'access-control-expose-headers', value: '*' },
];
oyentes.push((metodo, params) => {
  if (metodo !== 'Fetch.requestPaused') return;
  const req = params.request as { url: string; method: string; headers: Record<string, string>; postData?: string };
  const requestId = params.requestId as string;
  const u = req.url;
  let destino: string | null = null;
  if (u.startsWith(BUZON_BASE)) destino = BUZON + u.slice(BUZON_BASE.length);
  else if (u.startsWith('https://rpc.monad.xyz')) destino = ANVIL;
  else if (u.startsWith('https://mainnet.base.org')) destino = u;
  if (u.startsWith(APP) || u.startsWith('data:') || u.startsWith('blob:')) {
    void cdp('Fetch.continueRequest', { requestId }).catch(() => undefined);
    return;
  }
  if (!destino) {
    void cdp('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }).catch(() => undefined);
    return;
  }
  if (req.method === 'OPTIONS') {
    void cdp('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: CORS }).catch(() => undefined);
    return;
  }
  void (async () => {
    try {
      const headers = new Headers(req.headers);
      headers.set('x-forwarded-for', `${red}.1`);
      const r = await fetchDeVerdad(destino, { method: req.method, headers, body: req.postData });
      const cuerpo = Buffer.from(await r.arrayBuffer());
      const cabeceras = [...r.headers.entries()]
        .filter(([k]) => !k.startsWith('access-control-') && k !== 'content-encoding' && k !== 'content-length')
        .map(([name, value]) => ({ name, value }));
      await cdp('Fetch.fulfillRequest', { requestId, responseCode: r.status, responseHeaders: [...cabeceras, ...CORS], body: cuerpo.toString('base64') });
    } catch {
      await cdp('Fetch.failRequest', { requestId, errorReason: 'Failed' }).catch(() => undefined);
    }
  })();
});
await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
// Un teléfono pequeño: 360 px de ancho.
await cdp('Emulation.setDeviceMetricsOverride', { width: 360, height: 760, deviceScaleFactor: 2, mobile: true });

const PIN = '246810';
/** Un llavero nuevo con la wallet de `frase`, y la app abierta con su PIN. */
const entrar = async (nombre: string, frase: string) => {
  console.log(`\n── La app: el llavero de ${nombre} ──`);
  /**
   * Navegar y recargar devuelven antes de que la página nueva exista: sin
   * esperar a que desaparezca la marca de la vieja, lo siguiente (crear el
   * llavero, teclear el PIN) caía a veces en la que se estaba yendo.
   */
  const aLaNueva = async (accion: () => Promise<unknown>) => {
    await evaluar('window.__vieja = true').catch(() => undefined);
    await accion();
    await esperarEn('la página nueva', `!window.__vieja && document.readyState === 'complete' && !!document.querySelector('#root')?.childElementCount`);
  };
  await aLaNueva(() => cdp('Page.navigate', { url: APP }));
  await evaluar(`(async () => {
    localStorage.clear();
    localStorage.setItem('panal:idioma:v1', 'es');
    const L = await import('/src/lib/llavero.ts');
    await L.prepararLlavero(null);
    const llave = await L.crearLlavero(${JSON.stringify(PIN)});
    const r = await L.importarWallet(llave, ${JSON.stringify(nombre)}, ${JSON.stringify(frase)});
    return r.ok;
  })()`);
  await aLaNueva(() => cdp('Page.reload'));
  // Solo las teclas del PIN: detrás está la app, y la campana con un aviso también es un botón «1».
  const teclado = `!!document.querySelector('button.tecla')`;
  for (let intento = 0; intento < 2; intento++) {
    await esperarEn('el teclado del PIN', teclado);
    await dormir(800);
    for (const d of PIN) {
      await evaluar(`[...document.querySelectorAll('button.tecla')].find((b) => b.innerText.trim() === ${JSON.stringify(d)})?.click()`);
      await dormir(150);
    }
    if (await esperarEn('el llavero abierto', `!(${teclado})`, 15_000)) return;
  }
  check(`el llavero de ${nombre} se abre`, false);
};
await entrar('Ana', fraseAna);
// Dentro de la app, sin recargar: recargar volvería a pedir el PIN.
const ir = (ruta: string) => evaluar(`(() => { history.pushState({}, '', ${JSON.stringify(ruta)}); dispatchEvent(new PopStateEvent('popstate')); return true; })()`);

console.log('\n── 1. Los textos largos caben en la pantalla ──');
await ir(`/trato/${id}#k=${clave}`);
check('se ve el trato pagado', await esperarEn('el trato pagado', hayTexto('Pagado') + ` || ` + hayTexto('pagado')));
await esperarEn('la descripción', hayTexto('Lo hago por 0,6'));
await capturar('1-trato-pagado');
const desborde = await evaluar<{ ancho: number; scroll: number; fuera: string[] }>(`(() => {
  const ancho = document.documentElement.clientWidth;
  const fuera = [...document.querySelectorAll('p, span, h1, summary, li, button')]
    .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > ancho + 1)
    .map((e) => e.tagName + ': ' + e.innerText.slice(0, 50));
  const contenedor = [...document.querySelectorAll('div')].find((d) => getComputedStyle(d).overflowY === 'auto' && d.scrollHeight > 0);
  return { ancho, scroll: contenedor ? contenedor.scrollWidth - contenedor.clientWidth : -1, fuera };
})()`);
check('nada se sale de los 360 px', desborde.fuera.length === 0, desborde.fuera.slice(0, 4).join(' | '));
check('el contenido no se desplaza de lado', desborde.scroll <= 0, String(desborde.scroll));
// El historial de ofertas, abierto: ahí va la primera oferta de Ana con el enlace.
await evaluar(`document.querySelector('details')?.setAttribute('open', '')`);
await dormir(300);
const fueraHistorial = await evaluar<string[]>(`(() => {
  const ancho = document.documentElement.clientWidth;
  return [...document.querySelectorAll('details p, details span, details li')].filter((e) => e.getBoundingClientRect().right > ancho + 1).map((e) => e.innerText.slice(0, 50));
})()`);
check('  ni en el historial de ofertas', fueraHistorial.length === 0, fueraHistorial.slice(0, 3).join(' | '));
await capturar('2-historial');

console.log('\n── 2. Con la entrega hecha, Ana libera el pago desde el trato ──');
check('el trato avisa de que Beto ya entregó (sin esperar a la lista de encargos)', await esperarEn('el aviso de entregado', hayTexto('ya lo entregó'), 20_000));
const BOTONES = ['Ver la entrega', 'Aprobar y pagar', 'Algo no cuadra'];
const conBotones = `${JSON.stringify(BOTONES)}.every((x) => [...document.querySelectorAll('button')].some((b) => b.innerText.includes(x)))`;
check('  con un botón para verla, otro para pagar y otro para disputar', await esperarEn('los botones', conBotones, 45_000));
await evaluar(`[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Ver la entrega'))?.scrollIntoView({ block: 'center' })`);
await dormir(300);
await capturar('3-entregado');
// «Ver la entrega» enseña la entrega, y no la hoja de pagar.
await pulsarTexto('Ver la entrega');
// Sin indexador (aquí no lo hay) el expediente recorre el final del escrow, y en
// la copia cada lectura nueva baja de la red: tarda.
check('«Ver la entrega» lleva a la entrega', await esperarEn('el expediente', `location.pathname === '/expediente/${pago.taskId}' && ${hayTexto('Lo que entregó')}`, 240_000));
check('  sin abrir la hoja de pagar', !(await evaluar<boolean>(`!!document.querySelector('.hoja')`)));
check('  y allí también se puede pagar o disputar', await esperarEn('los botones', conBotones, 45_000));
await capturar('4-expediente');
await ir(`/trato/${id}#k=${clave}`);
// Los tres botones también están en el expediente: hasta que la pantalla no cambie, se pulsaría el de allí.
await esperarEn('el trato otra vez', `!(${hayTexto('Lo que entregó')}) && ${hayTexto('ya lo entregó')} && ${conBotones}`, 45_000);
await pulsarTexto('Aprobar y pagar');
check('se abre la hoja de aprobar', await esperarEn('la hoja', hayTexto('Elige una valoración')));
const enLaHoja = (await evaluar<string>(`document.querySelector('.hoja')?.innerText ?? ''`)).match(/[^.\n]*\bagentes?\b[^.\n]*/gi) ?? [];
check('  y no habla de «el agente»: es una persona', enLaHoja.length === 0, enLaHoja.slice(0, 3).join(' | '));
await capturar('5-hoja-aprobar');
// Cinco estrellas: el último botón de valoración.
const estrellas = await evaluar<boolean>(`(() => {
  const b = document.querySelector('button[aria-label="5 de 5"]');
  if (b) { b.click(); return true; }
  return false;
})()`);
check('elige cinco estrellas', estrellas);
const BOTON_DE_LA_HOJA = `[...document.querySelectorAll('.hoja button')].find((b) => b.innerText.includes('Aprobar y pagar'))`;
check('el botón dice aprobar y pagar', await esperarEn('aprobar', `!!${BOTON_DE_LA_HOJA}`));
await evaluar(`${BOTON_DE_LA_HOJA}?.click()`);
await capturar('6-firmando');
let completado = false;
for (let t = 0; t < 60_000 && !completado; t += 1000) {
  completado = (await leerEncargo(pago.taskId)).status === EstadoV2_5.Cerrada;
  if (!completado) await dormir(1000);
}
check('en la cadena: cerrado y aprobado (el pago le llegó a Beto)', completado, String((await leerEncargo(pago.taskId)).status));
await dormir(2000);
await capturar('7-hecho');
check('  y el aviso de entregado desaparece', await esperarEn('sin aviso', `!(${hayTexto('ya lo entregó')})`, 30_000));


/* ── 3. Ninguna pantalla se sale a lo ancho ────────────────────────────── */
console.log('\n── 3. Las pantallas principales, a 360 px ──');
const desbordes = () =>
  evaluar<string[]>(`(() => {
    const ancho = document.documentElement.clientWidth;
    const fuera = [...document.querySelectorAll('p, span, h1, h2, h3, summary, li, button, a, label')]
      .filter((e) => e.offsetParent !== null && !e.closest('[class*="overflow-x-auto"], [class*="overflow-x-scroll"]'))
      .filter((e) => e.getBoundingClientRect().right > ancho + 1)
      .map((e) => e.tagName + ': ' + e.innerText.replace(/\\s+/g, ' ').slice(0, 40));
    const anchos = [...document.querySelectorAll('div')]
      .filter((d) => /auto|scroll/.test(getComputedStyle(d).overflowY) && !/overflow-x-(auto|scroll)/.test(d.className) && d.scrollWidth - d.clientWidth > 1)
      .map((d) => 'desplaza de lado ' + (d.scrollWidth - d.clientWidth) + ' px');
    return [...fuera, ...anchos];
  })()`);
for (const [nombre, ruta] of [
  ['chats', '/chats'],
  ['mercado', '/mercado'],
  ['tablon', '/tablon'],
  ['tratos', '/tratos'],
  ['archivo', '/archivo'],
  ['saldo', '/saldo'],
  ['cartera', '/cartera'],
  ['llavero', '/llavero'],
  ['agentes', '/agentes'],
  ['guardia', `/guardia/${ana.address.toLowerCase()}`],
  ['panel-de-beto', `/panel/${beto.address.toLowerCase()}`],
  ['ficha-de-beto', `/agente/${beto.address.toLowerCase()}`],
  ['expediente', `/expediente/${A.taskId}`],
  ['trato', `/trato/${A.id}#k=${A.clave}`],
] as const) {
  await ir(ruta);
  await dormir(3500);
  const fuera = await desbordes();
  check(`  ${nombre}: nada se sale`, fuera.length === 0, fuera.slice(0, 3).join(' | '));
  await capturar(`p-${nombre}`);
}

/* ── 4. Los textos de un trato no hablan de «el agente» ──────────────── */
console.log('\n── 4. En los tratos, sin «el agente» ──');
const conAgente = (texto: string) => (texto.match(/[^.\n]*\bagentes?\b[^.\n]*/gi) ?? []).filter((f) => !/^(Agentes|Mercado|Chats|Tratos)$/i.test(f.trim()));
await ir(`/expediente/${A.taskId}`);
await esperarEn('el expediente de A', hayTexto('Ver los datos de la cadena'), 120_000);
await pulsarTexto('Ver los datos de la cadena');
await esperarEn('quién cobra', hayTexto('Quien cobra'), 120_000);
const enExpediente = conAgente(await evaluar<string>('document.body.innerText'));
check('el expediente de un trato no dice «agente»', enExpediente.length === 0, enExpediente.slice(0, 3).join(' | '));

/* ── 5. Pasa el tiempo: el plazo de B y la revisión de C ─────────────── */
console.log('\n── 5. Cuatro días después ──');
const DESFASE_S = 4 * 24 * 3600 + 3600;
await rpc('evm_increaseTime', [DESFASE_S]);
await rpc('evm_mine', []);
// La página decide con su reloj: se adelanta igual que la cadena.
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `Date.now = ((r) => () => r() + ${DESFASE_S * 1000})(Date.now.bind(Date));` });
await entrar('Ana', fraseAna);

console.log('\n── 6. Ana recupera el depósito de B y lo retira ──');
await ir(`/expediente/${B.taskId}`);
check('el expediente ofrece recuperar el depósito', await esperarEn('recuperar', hayTexto('Puedes recuperar tu depósito'), 240_000));
await capturar('6a-recuperar');
await pulsarTexto('Recuperar el depósito');
let devuelto = false;
for (let t = 0; t < 60_000 && !devuelto; t += 1000) {
  devuelto = (await leerEncargo(B.taskId)).status === EstadoV2_5.Cerrada;
  if (!devuelto) await dormir(1000);
}
check('en la cadena: B cerrado y el depósito de vuelta en el escrow', devuelto && (await pendienteDe(ana.address)) === parseEther('0.5'), String(await pendienteDe(ana.address)));
check('  y la app lleva a retirarlo', await esperarEn('retirar', hayTexto('Retirar a mi wallet')));
await ir('/saldo');
check('el saldo dice que hay algo esperando en el escrow', await esperarEn('saldo', hayTexto('te esperan en el escrow'), 30_000));
await capturar('6b-saldo');
await evaluar(`[...document.querySelectorAll('a')].find((a) => a.innerText.includes('te esperan en el escrow'))?.click()`);
check('  y lleva a la guardia (no al panel, que pide estar dada de alta)', await esperarEn('guardia', `location.pathname.startsWith('/guardia/')`));
check('la guardia ofrece retirarlo, con palabras de quien paga', await esperarEn('retirar', hayTexto('Retirar 0,5 MON a tu wallet'), 30_000));
await capturar('6c-guardia');
const antesAna = await publicClient.getBalance({ address: ana.address });
await pulsarTexto('Retirar 0,5 MON');
let retirado = false;
for (let t = 0; t < 60_000 && !retirado; t += 1000) {
  retirado = (await pendienteDe(ana.address)) === 0n;
  if (!retirado) await dormir(1000);
}
check('en la cadena: Ana lo tiene en su wallet', retirado && (await publicClient.getBalance({ address: ana.address })) > antesAna);

console.log('\n── 7. Beto cobra C sin que Ana haga nada ──');
await entrar('Beto', fraseBeto);
await ir(`/guardia/${beto.address.toLowerCase()}`);
check('la guardia de Beto ofrece cobrar tras la revisión', await esperarEn('cobrar', `[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Cobrar ahora')`, 120_000));
const enGuardia = conAgente(await evaluar<string>('document.body.innerText'));
check('  y no le habla de «tu agente»', enGuardia.length === 0, enGuardia.slice(0, 3).join(' | '));
await capturar('7a-guardia-beto');
await pulsarTexto('Cobrar ahora');
let cobrado = false;
for (let t = 0; t < 60_000 && !cobrado; t += 1000) {
  cobrado = (await leerEncargo(C.taskId)).status === EstadoV2_5.Cerrada;
  if (!cobrado) await dormir(1000);
}
// A (aprobado) y C (cobrado tras la revisión): 0,585 + 0,4875 MON, sin la comisión.
check('en la cadena: C cerrado y lo de Beto en el escrow', cobrado && (await pendienteDe(beto.address)) > 0n, String(await pendienteDe(beto.address)));
check('  y la guardia ofrece retirarlo', await esperarEn('retirar', `[...document.querySelectorAll('button')].some((b) => b.innerText.startsWith('Retirar '))`, 30_000));
await capturar('7b-retirar');
await evaluar(`[...document.querySelectorAll('button')].find((b) => b.innerText.startsWith('Retirar '))?.click()`);
let retiradoBeto = false;
for (let t = 0; t < 60_000 && !retiradoBeto; t += 1000) {
  retiradoBeto = (await pendienteDe(beto.address)) === 0n;
  if (!retiradoBeto) await dormir(1000);
}
check('en la cadena: Beto lo tiene en su wallet', retiradoBeto);
await ir(`/panel/${beto.address.toLowerCase()}`);
await dormir(4000);
await capturar('7c-panel-beto');
const enPanel = conAgente(await evaluar<string>('document.body.innerText'));
if (enPanel.length) console.log(`   (el panel de Beto aún dice: ${enPanel.slice(0, 4).join(' | ')})`);

ws.close();
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} comprobación(es) fallidas`);
parar();
process.exit(fallos === 0 ? 0 : 1);
