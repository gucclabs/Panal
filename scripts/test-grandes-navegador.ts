/**
 * Los archivos grandes en un NAVEGADOR de verdad (Chromium sin cabeza), con el
 * SDK empaquetado como lo empaqueta la web, contra el buzón y un S3 de mentira
 * con el mismo CORS que hay que poner en el bucket de R2.
 *
 * Lo que las pruebas en Node no pueden ver y aquí se ve:
 *   - que el navegador deja leer la `ETag` de cada parte (si el bucket no la
 *     expone, la subida no se puede terminar);
 *   - que los `PUT` a R2 y el `Range` de la cabecera pasan el preflight;
 *   - que el hash por trozos usa el WebCrypto del navegador y da lo mismo;
 *   - que bajar y abrir a trozos funciona con el `ReadableStream` de `fetch`.
 *
 * No va en el CI (necesita Chromium). Uso:
 *   pnpm --filter @panal/sdk build && pnpm exec tsx scripts/test-grandes-navegador.ts
 * Con `CHROMIUM=/ruta/al/navegador` si no está en /usr/bin/chromium-browser.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, keccak256, toBytes, toHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import * as sdk from '@panal/sdk';
import {
  conversacionSignMessage,
  createBuzonServer,
  entregaSignMessage,
  resultSignMessageConCaducidad,
} from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../bot/src/chain';
import { almacenR2 } from '../bot/src/r2';
import { arrancarS3DePrueba } from '../bot/scripts/s3-de-prueba';

const esbuild = createRequire(import.meta.resolve('vite'))('esbuild') as typeof import('esbuild');

const cliente = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const persona = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const juez = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');

/** Lo que corre en la página: usa solo lo que exporta el SDK, como la web. */
const PAGINA = `
import * as sdk from '@panal/sdk';
const C = window.CFG;
const checks = [];
const check = (nombre, ok, detalle = '') => checks.push({ nombre, ok: !!ok, detalle: String(detalle) });
const hex = (h) => Uint8Array.from(h.slice(2).match(/../g).map((x) => parseInt(x, 16)));
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b))).map((x) => x.toString(16).padStart(2, '0')).join('');

(async () => {
  try {
    // 40 MB que no se repiten, hechos aquí.
    const plano = new Uint8Array(40 * 1024 * 1024 + 777);
    let x = 11;
    for (let i = 0; i < plano.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; plano[i] = x >>> 24; }
    const archivo = new Blob([plano]);
    const t0 = performance.now();
    const fases = new Set();
    const { hash, size } = await sdk.subirArchivoGrande({
      base: C.base, taskId: 7n, para: 'entrega',
      archivo: sdk.fuenteDeBlob(archivo),
      destinatarios: C.para,
      cabeceras: () => C.credEntrega,
      alProgresar: (p) => fases.add(p.fase),
    });
    check('sube 40 MB cifrados por partes desde el navegador (' + Math.round(performance.now() - t0) + ' ms)', /^0x[0-9a-f]{64}$/.test(hash) && size > plano.length);
    check('pasa por «comprobando»', fases.has('comprobando'));

    const { url } = await sdk.urlDeArchivoGrande({ base: C.base, taskId: 7n, hash, para: 'entrega', cabeceras: () => C.credResultado });
    const piezas = [];
    const t1 = performance.now();
    await sdk.bajarArchivoGrande({ url, hash, size, yo: C.cliente, secreta: hex(C.secretaCliente), guardar: (p) => { piezas.push(p.slice()); } });
    const bajado = new Blob(piezas);
    check('el cliente lo baja y lo abre a trozos (' + Math.round(performance.now() - t1) + ' ms)', bajado.size === plano.length && (await sha(await bajado.arrayBuffer())) === (await sha(plano)));

    const cabecera = await sdk.cabeceraDeArchivoGrande(url);
    check('la cabecera se lee con Range (pasa el preflight)', cabecera.length > 20 && cabecera.length < 4096);
    const acceso = sdk.concederAccesoAArchivo(hash, cabecera, C.cliente, hex(C.secretaCliente), C.juez);
    check('con ella se da acceso a un juez', sdk.puedeAbrirArchivo(hash, cabecera, C.juez.cuenta, [acceso]));

    const revision = await sdk.revisarArchivoGrande('video.mp4', sdk.fuenteDeBlob(bajado), 'video/mp4');
    check('la revisión a pedazos lee el Blob', revision.veredicto === 'limpio', JSON.stringify(revision.motivos));

    // Por la conversación, no: allí el tope volvió a 25 MB (los grandes van
    // en el encargo o en la entrega), y el buzón lo dice antes de subir nada.
    const foto = new Blob([plano.subarray(0, 30 * 1024 * 1024)]);
    const porLaConversacion = await sdk
      .subirArchivoGrande({ base: C.base, taskId: 7n, para: 'conversacion', archivo: sdk.fuenteDeBlob(foto), destinatarios: C.para, cabeceras: () => C.credConversacion })
      .then(() => 'subido', (e) => String(e && e.message));
    check('y 30 MB por la conversación, no: allí el tope es 25 MB', /403/.test(porLaConversacion), porLaConversacion);
  } catch (err) {
    check('sin excepciones', false, (err && err.stack) || err);
  }
  await fetch('/resultado', { method: 'POST', body: JSON.stringify(checks) });
})();
`;

async function main() {
  // 1. El SDK de la web, empaquetado para el navegador.
  const paquete = await esbuild.build({
    stdin: { contents: PAGINA, resolveDir: process.cwd(), loader: 'js' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    external: ['node:*'],
    logLevel: 'error',
  });
  const js = paquete.outputFiles[0]!.text;

  // 2. El buzón con R2 de mentira.
  const s3 = await arrancarS3DePrueba();
  const store = new BuzonStore(mkdtempSync(join(tmpdir(), 'panal-grandes-nav-')));
  const tarea: Task = {
    client: cliente.address,
    worker: persona.address,
    amount: 10n ** 18n,
    taskHash: keccak256(toBytes('el encargo')),
    resultHash: ('0x' + '00'.repeat(32)) as Hex,
    deadline: 1_900_000_000n,
    createdAt: 1_899_000_000n,
    status: TaskStatus.Open,
    currency: NATIVE_CURRENCY,
  };
  const buzon = createBuzonServer({
    store,
    grandes: { almacen: almacenR2(s3.cfg), topeTotalBytes: 10 * 1024 ** 3 },
    fetchTask: async () => tarea,
    fetchAgent: async () => ({ owner: persona.address, metadataURI: 'Marta', pricePerTask: 1n, active: true }) as never,
    fetchArbitros: async () => [juez.address],
    contratos: {
      escrow: getAddress('0xe138A9A492CFe27A13f8b7A6D312DA831791bCe9'),
      registry: getAddress('0x89a812BFb1c35fc814ef25a3E6Ca75068B16Ac51'),
      token: getAddress('0x2e2e44e7fa6178822d4397299f719e89d1a67777'),
    },
    simboloDe: () => 'MON',
    indexer: 'https://api.panal.lat',
    allowLocalhostOrigin: true,
  });
  await new Promise<void>((r) => buzon.listen(0, '127.0.0.1', r));
  const dirBuzon = buzon.address();
  if (!dirBuzon || typeof dirBuzon === 'string') throw new Error('sin puerto');

  // 3. Las firmas y las claves, hechas aquí: la página no necesita ninguna clave privada.
  const clave = async (c: typeof cliente) =>
    sdk.claveDesdeFirma(c.address, await c.signMessage({ message: sdk.mensajeParaDerivarClave(c.address) }));
  const [kc, kp, kj] = await Promise.all([clave(cliente), clave(persona), clave(juez)]);
  const e = Math.floor(Date.now() / 1000) + 600;
  const cred = async (c: typeof cliente, m: string) => ({
    'x-panal-address': c.address,
    'x-panal-signature': await c.signMessage({ message: m }),
    'x-panal-expira': String(e),
  });
  const CFG = {
    base: `http://127.0.0.1:${dirBuzon.port}/buzon/${persona.address}`,
    cliente: cliente.address,
    secretaCliente: toHex(kc.secreta),
    para: [
      { cuenta: cliente.address, clave: kc.publica },
      { cuenta: persona.address, clave: kp.publica },
    ],
    juez: { cuenta: juez.address, clave: kj.publica },
    credEntrega: await cred(persona, entregaSignMessage(7n, e)),
    credResultado: await cred(cliente, resultSignMessageConCaducidad(7n, e)),
    credConversacion: await cred(cliente, conversacionSignMessage(7n, e)),
  };

  // 4. La página, desde localhost (otro origen que el buzón y que R2, como en producción).
  let resolver: (r: { nombre: string; ok: boolean; detalle: string }[]) => void = () => undefined;
  const resultado = new Promise<{ nombre: string; ok: boolean; detalle: string }[]>((r) => (resolver = r));
  const web = createServer(async (req, res) => {
    if (req.url === '/resultado' && req.method === 'POST') {
      let cuerpo = '';
      for await (const t of req) cuerpo += t;
      res.writeHead(204).end();
      resolver(JSON.parse(cuerpo));
      return;
    }
    if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(js);
      return;
    }
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><script>window.CFG=${JSON.stringify(CFG)}</script><script type="module" src="/app.js"></script>`);
  });
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
  const dirWeb = web.address();
  if (!dirWeb || typeof dirWeb === 'string') throw new Error('sin puerto');

  const perfil = mkdtempSync(join(tmpdir(), 'panal-chromium-'));
  const navegador = spawn(
    process.env.CHROMIUM ?? '/usr/bin/chromium-browser',
    ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${perfil}`, `http://localhost:${dirWeb.port}/`],
    { stdio: 'ignore' },
  );
  const tope = setTimeout(() => resolver([{ nombre: 'el navegador contesta en 3 minutos', ok: false, detalle: '' }]), 180_000);
  const checks = await resultado;
  clearTimeout(tope);
  navegador.kill();

  let fallos = 0;
  for (const c of checks) {
    console.log(`${c.ok ? '✅' : '❌'} ${c.nombre}${!c.ok && c.detalle ? ` — ${c.detalle}` : ''}`);
    if (!c.ok) fallos++;
  }
  if (s3.rechazos.length) {
    console.log(`❌ R2 rechazó firmas: ${s3.rechazos.join(', ')}`);
    fallos++;
  }
  buzon.close();
  web.close();
  await s3.cerrar();
  rmSync(perfil, { recursive: true, force: true });
  console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
