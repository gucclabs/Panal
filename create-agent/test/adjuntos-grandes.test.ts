/**
 * Los adjuntos GRANDES que recibe un agente (template/src/adjuntos-grandes.ts).
 *
 *     npx tsx test/adjuntos-grandes.test.ts
 *
 * Sin red ni cadena: un buzón de mentira en local, que comprueba la firma de
 * quien baja como el de verdad, y un archivo cifrado por trozos con el SDK de
 * verdad para el agente y para quien paga. Lo que importa es lo que NO debe
 * quedar en disco: un archivo que no es el anunciado, uno cifrado para otro,
 * o uno que el buzón da con otro tamaño.
 */

import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyMessage, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  claveDesdeFirma,
  encargoSignMessage,
  fuenteDeBytes,
  mensajeParaDerivarClave,
  prepararArchivoGrande,
  type AttachedFile,
} from '@panal/sdk';
import {
  bajarAdjuntoGrande,
  configAdjuntosGrandes,
  parcialDe,
  problemaConGrandes,
  topeCifrado,
} from '../template/src/adjuntos-grandes.js';
import { leerAdjuntos } from '../template/src/adjuntos.js';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos += 1;
}
function lanza(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

const MB = 1024 * 1024;

console.log('\n── La configuración ──');
check('vacío, apagado', configAdjuntosGrandes({}) === null);
check('0 y off, apagado', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '0' }) === null && configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: 'off' }) === null);
check('300, en bytes', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '300' }) === 300 * MB);
check('26, el mínimo', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: ' 26 ' }) === 26 * MB);
check('25 no: eso ya llega por la subida de siempre', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '25' })));
check('301 no', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '301' })));
check('ni decimales ni letras', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '30.5' })) && lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: 'mucho' })));

console.log('\n── Lo que se acepta en un encargo ──');
const h = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const grande = (name: string, size: number, n = 1): AttachedFile => ({ name, size, hash: h(n), porTrozos: true });
const pequeno = (name: string, n = 9): AttachedFile => ({ name, size: 1000, hash: h(n) });
check(
  'el tope cifrado es el del buzón (300 MB + etiquetas + pie + cabecera)',
  topeCifrado(300 * MB) === 300 * MB + 300 * 16 + 20 + 256 * 1024,
);
check('sin grandes, nada que decir', problemaConGrandes([], [pequeno('a.pdf')], null) === null);
check('con grandes y apagado, se dice', problemaConGrandes([grande('audio.mp3', 40 * MB)], [], null)?.includes('25 MB') === true);
check('uno de 300 MB cifrado cabe en 300', problemaConGrandes([grande('v.mp4', topeCifrado(300 * MB))], [], 300 * MB) === null);
check('uno que pasa del tope del agente, no', problemaConGrandes([grande('v.mp4', topeCifrado(100 * MB) + 1)], [], 100 * MB)?.includes('100 MB') === true);
check(
  'seis entre pequeños y grandes, no',
  problemaConGrandes([grande('1.mp3', 30 * MB, 1), grande('2.mp3', 30 * MB, 2)], [1, 2, 3, 4].map((i) => pequeno(`${i}.txt`, 10 + i)), 300 * MB) !== null,
);
check('dos con el mismo nombre, no (se guardan por nombre)', problemaConGrandes([grande('Clase.MP3', 30 * MB)], [pequeno('clase.mp3')], 300 * MB) !== null);

console.log('\n── Lo que ve el modelo ──');
{
  let tocado = false;
  const leido = await leerAdjuntos([
    {
      name: 'clase.mp3',
      mime: 'audio/mpeg',
      ruta: '/no/existe/clase.mp3',
      size: 200 * MB,
      get bytes(): Uint8Array {
        tocado = true;
        throw new Error('no debía leerse');
      },
    },
    { name: 'nota.txt', bytes: new TextEncoder().encode('hola, transcribe la clase') },
  ]);
  check('un grande no se carga en memoria para el modelo', !tocado);
  check('se le nombra al modelo con su tamaño', leido.texto.includes('"clase.mp3"') && leido.texto.includes('200 MB'));
  check('y los pequeños se leen como siempre', leido.texto.includes('transcribe la clase'));
}

console.log('\n── Bajarlo del buzón ──');
const cuentaAgente = privateKeyToAccount(generatePrivateKey());
const cuentaCliente = privateKeyToAccount(generatePrivateKey());
const cuentaOtra = privateKeyToAccount(generatePrivateKey());
const clave = async (c: typeof cuentaAgente) => claveDesdeFirma(c.address, await c.signMessage({ message: mensajeParaDerivarClave(c.address) }));
const [kAgente, kCliente, kOtra] = await Promise.all([clave(cuentaAgente), clave(cuentaCliente), clave(cuentaOtra)]);

// Tres MiB y un poco: varios trozos, el último a medias.
const plano = new Uint8Array(3 * MB + 12345);
for (let i = 0; i < plano.length; i++) plano[i] = (i * 31 + 7) & 0xff;
const preparado = await prepararArchivoGrande(fuenteDeBytes(plano), [
  { cuenta: cuentaAgente.address, clave: kAgente.publica },
  { cuenta: cuentaCliente.address, clave: kCliente.publica },
]);
preparado.cifrado.reiniciar();
const cifrado = await preparado.cifrado.leer(preparado.size + 1);
check('el SDK lo cifra por trozos', cifrado.byteLength === preparado.size && preparado.size > plano.length);

// Otro archivo, bien cifrado para el agente y del mismo tamaño: solo el hash lo delata.
const otroPlano = new Uint8Array(plano.length).fill(7);
const otro = await prepararArchivoGrande(fuenteDeBytes(otroPlano), [{ cuenta: cuentaAgente.address, clave: kAgente.publica }, { cuenta: cuentaCliente.address, clave: kCliente.publica }]);
otro.cifrado.reiniciar();
const otroCifrado = await otro.cifrado.leer(otro.size + 1);

const TAREA = 1_000_000_077n;
const anunciado: AttachedFile = { name: 'clase.mp3', size: preparado.size, hash: preparado.hash, mime: 'audio/mpeg', porTrozos: true };

// El buzón de mentira: 404 hasta que «se sube»; comprueba la firma de leer el encargo.
const estado = { subido: false, servir: cifrado as Uint8Array, tamano: preparado.size, firmasMalas: 0, redirigir: false };
const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/r2/objeto') {
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end(Buffer.from(estado.servir));
    return;
  }
  const puerto = (servidor.address() as { port: number }).port;
  // Lo que contestaría el buzón de verdad, pero en otra dirección: si se
  // siguiera la redirección, la descarga saldría bien.
  if (url.pathname === '/otro-sitio') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ url: `http://127.0.0.1:${puerto}/r2/objeto`, size: estado.tamano }));
    return;
  }
  if (estado.redirigir && url.pathname.startsWith('/buzon/')) {
    res.writeHead(302, { location: `http://127.0.0.1:${puerto}/otro-sitio` }).end();
    return;
  }
  const m = /^\/buzon\/(0x[0-9a-fA-F]{40})\/grande\/(\d+)\/(0x[0-9a-f]{64})$/.exec(url.pathname);
  if (!m || url.searchParams.get('para') !== 'adjunto') {
    res.writeHead(400).end();
    return;
  }
  const quien = req.headers['x-panal-address'] as `0x${string}`;
  const firma = req.headers['x-panal-signature'] as Hex;
  const expira = Number(req.headers['x-panal-expira']);
  const ok =
    quien?.toLowerCase() === m[1]!.toLowerCase() &&
    expira > Date.now() / 1000 &&
    (await verifyMessage({ address: quien, message: encargoSignMessage(BigInt(m[2]!), expira), signature: firma }).catch(() => false));
  if (!ok) {
    estado.firmasMalas += 1;
    res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not a party' }));
    return;
  }
  if (!estado.subido || m[3] !== anunciado.hash.toLowerCase()) {
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not found' }));
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ url: `http://127.0.0.1:${(servidor.address() as { port: number }).port}/r2/objeto`, size: estado.tamano }));
});
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
const buzon = `http://127.0.0.1:${(servidor.address() as { port: number }).port}/buzon`;

const dir = mkdtempSync(join(tmpdir(), 'grandes-'));
const destino = join(dir, 'clase.mp3');
const bajar = (o: Partial<Parameters<typeof bajarAdjuntoGrande>[0]> = {}) =>
  bajarAdjuntoGrande({
    buzon,
    agente: cuentaAgente.address,
    taskId: TAREA,
    archivo: anunciado,
    firmar: (message) => cuentaAgente.signMessage({ message }),
    secreta: kAgente,
    destino,
    inseguro: true,
    ...o,
  });
const nadaEnDisco = () => !existsSync(destino) && readdirSync(dir).length === 0;

try {
  check('antes de que lo suban: «aún no», sin fallo', (await bajar()) === 'aun-no' && nadaEnDisco());
  check('con la firma de leer el encargo (el buzón no rechazó ninguna)', estado.firmasMalas === 0);

  estado.subido = true;
  estado.servir = new Uint8Array(cifrado);
  estado.servir[Math.floor(cifrado.length / 2)] ^= 1;
  check('un byte cambiado: lanza y no queda nada', await bajar().then(() => false, () => true) && nadaEnDisco());

  estado.servir = cifrado;
  estado.tamano = preparado.size + 1;
  check('el buzón dice otro tamaño: no se baja', await bajar().then(() => false, () => true) && nadaEnDisco());
  estado.tamano = preparado.size;

  check(
    'abierto con la clave de otra cuenta: lanza y no queda nada',
    (await bajar({ secreta: kOtra }).then(() => false, () => true)) && nadaEnDisco(),
  );

  estado.servir = otroCifrado;
  check(
    'otro archivo bien cifrado y del mismo tamaño: lanza por el hash y no queda nada',
    otroCifrado.byteLength === cifrado.byteLength && (await bajar().then(() => false, () => true)) && nadaEnDisco(),
  );
  estado.servir = cifrado;

  estado.redirigir = true;
  check('el buzón no puede mandarlo a otro sitio con una redirección', (await bajar().then(() => false, () => true)) && nadaEnDisco());
  estado.redirigir = false;

  check(
    'una URL de R2 que no es https se rechaza fuera de las pruebas',
    (await bajar({ inseguro: false }).then(() => false, () => true)) && nadaEnDisco(),
  );

  const r = await bajar();
  const leido = existsSync(destino) ? readFileSync(destino) : Buffer.alloc(0);
  check('el bueno se baja, abierto y entero', r === 'bajado' && Buffer.compare(leido, Buffer.from(plano)) === 0, `${leido.length} B`);
  check('sin restos a medias', readdirSync(dir).length === 1);

  // El temporal empieza por punto: ningún adjunto puede llamarse así.
  const otraCarpeta = mkdtempSync(join(tmpdir(), 'grandes-'));
  const vecino = join(otraCarpeta, 'clase.mp3.parcial');
  writeFileSync(vecino, 'otro adjunto');
  check('el temporal no se llama como un adjunto', parcialDe(join(otraCarpeta, 'clase.mp3'), anunciado.hash).split('/').pop()!.startsWith('.'));
  const r2 = await bajar({ destino: join(otraCarpeta, 'clase.mp3') });
  check('y no pisa a un adjunto llamado «clase.mp3.parcial»', r2 === 'bajado' && readFileSync(vecino, 'utf8') === 'otro adjunto');
  rmSync(otraCarpeta, { recursive: true, force: true });
} finally {
  servidor.close();
  rmSync(dir, { recursive: true, force: true });
}

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ Los adjuntos grandes solo llegan a disco si son los anunciados');
process.exit(fallos ? 1 : 0);
