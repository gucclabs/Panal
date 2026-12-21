/**
 * Los adjuntos GRANDES que recibe un agente (template/src/adjuntos-grandes.ts).
 *
 *     npx tsx test/adjuntos-grandes.test.ts
 *
 * Sin cadena: un archivo cifrado por trozos con el SDK de verdad solo para el
 * agente, subido con `subirArchivoGrandeAlAgente` del SDK a un servidor local
 * que hace con `RecepcionDeGrandes` lo mismo que la ruta `/grande/…` del motor.
 * Lo que importa es lo que NO debe quedar en disco: un archivo que no es el
 * anunciado, uno cifrado para otro, o partes fuera de orden.
 */

import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  ErrorDeArchivoGrande,
  claveDesdeFirma,
  fuenteDeBytes,
  mensajeParaDerivarClave,
  prepararArchivoGrande,
  subirArchivoGrandeAlAgente,
  type AttachedFile,
} from '@panal/sdk';
import {
  ErrorAlRecibir,
  MAX_PARTE,
  RecepcionDeGrandes,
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
async function status(p: Promise<unknown>): Promise<number | null> {
  try {
    await p;
    return null;
  } catch (err) {
    return err instanceof ErrorAlRecibir ? err.status : -1;
  }
}

const MB = 1024 * 1024;

console.log('\n── La configuración: la decide el dueño ──');
check('vacío, apagado', configAdjuntosGrandes({}) === null);
check('0 y off, apagado', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '0' }) === null && configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: 'off' }) === null);
check('300, en bytes', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '300' }) === 300 * MB);
check('2048 (2 GB) también: ya no hay techo de 300', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '2048' }) === 2048 * MB);
check('26, el mínimo', configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: ' 26 ' }) === 26 * MB);
check('25 no: eso ya llega por la subida de siempre', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '25' })));
check('más de 1 TiB es un cero de más', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '2000000' })));
check('ni decimales ni letras', lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: '30.5' })) && lanza(() => configAdjuntosGrandes({ ADJUNTOS_GRANDES_MB: 'mucho' })));

console.log('\n── Lo que se acepta en un encargo, y en cada nivel ──');
const h = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const grande = (name: string, size: number, n = 1): AttachedFile => ({ name, size, hash: h(n), porTrozos: true });
const pequeno = (name: string, n = 9, size = 1000): AttachedFile => ({ name, size, hash: h(n) });
check('el tope cifrado suma etiquetas, pie y cabecera por archivo', topeCifrado(300 * MB) === 300 * MB + 300 * 16 + 20 + 256 * 1024);
check('sin grandes ni nivel, nada que decir', problemaConGrandes([], [pequeno('a.pdf')], null) === null);
check('con grandes y apagado, se dice', problemaConGrandes([grande('audio.mp3', 40 * MB)], [], null)?.includes('25 MB') === true);
check('uno de 2 GB cifrado cabe en 2 GB', problemaConGrandes([grande('v.mp4', topeCifrado(2048 * MB))], [], 2048 * MB) === null);
check('uno que pasa del tope del agente, no', problemaConGrandes([grande('v.mp4', topeCifrado(100 * MB) + 1)], [], 100 * MB)?.includes('100 MB') === true);
check(
  'el tope es de TODO el encargo: dos de 60 en un agente de 100, no',
  problemaConGrandes([grande('1.mp4', 60 * MB, 1), grande('2.mp4', 60 * MB, 2)], [], 100 * MB) !== null,
);
{
  const nivel = { mb: 100, nombre: 'Básico' };
  const r = problemaConGrandes([grande('v.mp4', 300 * MB)], [], 2048 * MB, nivel);
  check('el nivel baja el tope: 300 MB en el básico de 100, no', r?.includes('Básico') === true && r.includes('100 MB'), r ?? '');
  check('y en el grande de 2 GB, sí', problemaConGrandes([grande('v.mp4', 300 * MB)], [], 2048 * MB, { mb: 2048, nombre: 'Grande' }) === null);
  check(
    'un nivel no promete más que el servidor: 5000 en un agente de 300 son 300',
    problemaConGrandes([grande('v.mp4', 400 * MB)], [], 300 * MB, { mb: 5000, nombre: 'X' })?.includes('este agente') === true,
  );
  check(
    'el del nivel cuenta también los pequeños, aunque el agente no acepte grandes',
    problemaConGrandes([], [pequeno('a.pdf', 9, 20 * MB), pequeno('b.pdf', 10, 20 * MB)], null, { mb: 30, nombre: 'Mini' }) !== null &&
      problemaConGrandes([], [pequeno('a.pdf', 9, 20 * MB)], null, { mb: 30, nombre: 'Mini' }) === null,
  );
}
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

console.log('\n── Recibirlo directo, por partes ──');
const cuentaAgente = privateKeyToAccount(generatePrivateKey());
const cuentaOtra = privateKeyToAccount(generatePrivateKey());
const semilla = (n: number) => new Uint8Array(64).fill(n);
const clave = async (c: typeof cuentaAgente, n: number) =>
  claveDesdeFirma(c.address, await c.signMessage({ message: mensajeParaDerivarClave(c.address) }), semilla(n));
const [kAgente, kOtra] = await Promise.all([clave(cuentaAgente, 1), clave(cuentaOtra, 2)]);
const paraAgente = [{ cuenta: cuentaAgente.address, clave: kAgente.publica, poscuantica: kAgente.poscuantica!.publica }];

// Tres MiB y un poco: varios trozos, el último a medias.
const plano = new Uint8Array(3 * MB + 12345);
for (let i = 0; i < plano.length; i++) plano[i] = (i * 31 + 7) & 0xff;
const preparado = await prepararArchivoGrande(fuenteDeBytes(plano), paraAgente);
check('el SDK lo cifra por trozos, solo para el agente y poscuántico', preparado.size > plano.length && !!kAgente.poscuantica);

const dir = mkdtempSync(join(tmpdir(), 'panal-grandes-'));
const CLIENTE = '0x00000000000000000000000000000000000000c1';
const TAREA = 1_000_000_077n;
const anunciado: AttachedFile = { name: 'clase.mp3', size: preparado.size, hash: preparado.hash, mime: 'audio/mpeg', porTrozos: true };
const destino = join(dir, 'clase.mp3');
const recepcion = new RecepcionDeGrandes({ yo: cuentaAgente.address, secreta: async () => kAgente });

// Lo que hace la ruta del motor, sin cadena ni firmas: GET dice cuánto, PUT trae una parte.
let cortarLaTercera = true;
let puts = 0;
const servidor = createServer(async (req, res) => {
  const enviar = (s: number, cuerpo: unknown) => {
    res.writeHead(s, { 'content-type': 'application/json' });
    res.end(JSON.stringify(cuerpo));
  };
  const m = /^\/grande\/(\d+)\/(0x[0-9a-f]{64})$/.exec(new URL(req.url ?? '/', 'http://x').pathname);
  if (!m || m[2] !== anunciado.hash.toLowerCase()) return enviar(404, { error: 'no anunciado' });
  const k = `${m[1]}:${m[2]}`;
  if (req.method === 'GET') return enviar(200, recepcion.estado(k, anunciado, destino));
  const trozos: Buffer[] = [];
  for await (const t of req) trozos.push(t as Buffer);
  puts++;
  // La tercera parte se corta a medias: la conexión se cae sin respuesta.
  if (puts === 3 && cortarLaTercera) {
    cortarLaTercera = false;
    req.socket.destroy();
    return;
  }
  try {
    enviar(200, await recepcion.recibir({ cliente: CLIENTE, clave: k, archivo: anunciado, destino, desde: Number(req.headers['x-panal-offset']), bytes: new Uint8Array(Buffer.concat(trozos)) }));
  } catch (err) {
    if (err instanceof ErrorAlRecibir) return enviar(err.status, { error: err.message, recibidos: err.recibidos });
    enviar(500, { error: String(err) });
  }
});
await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;

{
  const progreso: number[] = [];
  await subirArchivoGrandeAlAgente({
    base,
    taskId: TAREA,
    preparado,
    cabeceras: () => ({ 'x-panal-address': '0x0', 'x-panal-signature': '0x0' }),
    alProgresar: (p) => progreso.push(p.hechos),
    parte: 512 * 1024,
  });
  check('llega entero aunque se corte una parte', existsSync(destino) && Buffer.compare(readFileSync(destino), Buffer.from(plano)) === 0);
  check('sin dejar el archivo a medias', !existsSync(parcialDe(destino, anunciado.hash)) && recepcion.aMedias === 0);
  check('y el estado lo da por completo', recepcion.estado(`${TAREA}:${anunciado.hash.toLowerCase()}`, anunciado, destino).completo);
  check('con su barra de progreso', progreso.length > 3 && progreso.at(-1) === preparado.size);
  const antes = puts;
  await subirArchivoGrandeAlAgente({ base, taskId: TAREA, preparado, cabeceras: () => ({}), parte: 512 * 1024 });
  check('un reintento con el archivo ya dentro no manda nada', puts === antes);
}
servidor.close();

// Los bytes cifrados, para mandarlos a mano.
preparado.cifrado.reiniciar();
const cifrado = await preparado.cifrado.leer(preparado.size + 1);
const otroDestino = join(dir, 'otra.mp3');
const k2 = `${TAREA}:otra`;
const otroAnunciado: AttachedFile = { ...anunciado, name: 'otra.mp3' };
{
  check(
    'una parte que no empieza donde toca: 409, con lo que tiene',
    (await status(recepcion.recibir({ cliente: CLIENTE, clave: k2, archivo: otroAnunciado, destino: otroDestino, desde: 1000, bytes: cifrado.subarray(1000, 2000) }))) === 409,
  );
  await recepcion.recibir({ cliente: CLIENTE, clave: k2, archivo: otroAnunciado, destino: otroDestino, desde: 0, bytes: cifrado.subarray(0, 600_000) });
  check('el estado dice cuánto tiene', recepcion.estado(k2, otroAnunciado, otroDestino).recibidos === 600_000);
  check('la misma parte otra vez: 409', (await status(recepcion.recibir({ cliente: CLIENTE, clave: k2, archivo: otroAnunciado, destino: otroDestino, desde: 0, bytes: cifrado.subarray(0, 600_000) }))) === 409);
  check(
    'pasarse del tamaño anunciado: 413',
    (await status(recepcion.recibir({ cliente: CLIENTE, clave: k2, archivo: otroAnunciado, destino: otroDestino, desde: 600_000, bytes: new Uint8Array(cifrado.length) }))) === 413,
  );
  check('a medias, con nombre oculto y sin pisar a nadie', existsSync(parcialDe(otroDestino, otroAnunciado.hash)) && !existsSync(otroDestino));
  recepcion.olvidarTarea(TAREA);
  await new Promise((r) => setTimeout(r, 50));
  check('al cerrarse la tarea se borra lo que había llegado', !existsSync(parcialDe(otroDestino, otroAnunciado.hash)) && recepcion.aMedias === 0);
}

{
  // Un byte cambiado en medio: la etiqueta del trozo no cuadra.
  const trucado = new Uint8Array(cifrado);
  trucado[2 * MB] = trucado[2 * MB]! ^ 1;
  const d = join(dir, 'trucado.mp3');
  const a: AttachedFile = { ...anunciado, name: 'trucado.mp3' };
  let s = null as number | null;
  for (let desde = 0; desde < trucado.length && s === null; desde += 1024 * 1024) {
    s = await status(recepcion.recibir({ cliente: CLIENTE, clave: 'x:1', archivo: a, destino: d, desde, bytes: trucado.subarray(desde, desde + 1024 * 1024) }));
  }
  await new Promise((r) => setTimeout(r, 50));
  check('un byte cambiado: 422, y no queda nada', s === 422 && !existsSync(d) && !existsSync(parcialDe(d, a.hash)));
}

{
  // Bien cifrado, pero para otro: el agente no lo abre.
  const ajeno = await prepararArchivoGrande(fuenteDeBytes(plano), [{ cuenta: cuentaOtra.address, clave: kOtra.publica, poscuantica: kOtra.poscuantica!.publica }]);
  ajeno.cifrado.reiniciar();
  const bytes = await ajeno.cifrado.leer(ajeno.size + 1);
  const d = join(dir, 'ajeno.mp3');
  const a: AttachedFile = { name: 'ajeno.mp3', size: ajeno.size, hash: ajeno.hash, porTrozos: true };
  const s = await status(recepcion.recibir({ cliente: CLIENTE, clave: 'x:2', archivo: a, destino: d, desde: 0, bytes: bytes.subarray(0, MAX_PARTE) }));
  await new Promise((r) => setTimeout(r, 50));
  check('cifrado para otra cuenta: 422, y no queda nada', s === 422 && !existsSync(d) && !existsSync(parcialDe(d, a.hash)));
}

{
  // Otro archivo, bien cifrado para el agente y del MISMO tamaño: solo el hash lo delata.
  const otro = await prepararArchivoGrande(fuenteDeBytes(new Uint8Array(plano.length).fill(7)), paraAgente);
  otro.cifrado.reiniciar();
  const bytes = await otro.cifrado.leer(otro.size + 1);
  const d = join(dir, 'cambiado.mp3');
  const a: AttachedFile = { ...anunciado, name: 'cambiado.mp3' };
  const s = await status(recepcion.recibir({ cliente: CLIENTE, clave: 'x:3', archivo: a, destino: d, desde: 0, bytes }));
  await new Promise((r) => setTimeout(r, 50));
  check('otro archivo con el hash anunciado de otro: 422, y no queda nada', bytes.length === anunciado.size && s === 422 && !existsSync(d));
}

{
  // Un adjunto pequeño que se llama como el parcial de antes no se pisa.
  const d = join(dir, 'clase2.mp3');
  writeFileSync(join(dir, 'clase2.mp3.parcial'), 'mío');
  const a: AttachedFile = { ...anunciado, name: 'clase2.mp3' };
  await recepcion.recibir({ cliente: CLIENTE, clave: 'x:4', archivo: a, destino: d, desde: 0, bytes: cifrado });
  check('el parcial no pisa a un adjunto llamado «clase2.mp3.parcial»', readFileSync(join(dir, 'clase2.mp3.parcial'), 'utf8') === 'mío' && existsSync(d));
}

{
  // Quien empezó y se fue: el barrido lo tira.
  let ahora = 1_000_000;
  const r = new RecepcionDeGrandes({ yo: cuentaAgente.address, secreta: async () => kAgente, ahora: () => ahora, maxVivas: 1 });
  const d = join(dir, 'abandonado.mp3');
  const a: AttachedFile = { ...anunciado, name: 'abandonado.mp3' };
  await r.recibir({ cliente: CLIENTE, clave: 'y:1', archivo: a, destino: d, desde: 0, bytes: cifrado.subarray(0, 100_000) });
  check(
    'uno a medias de más: 429',
    (await status(r.recibir({ cliente: CLIENTE, clave: 'y:2', archivo: { ...a, name: 'b.mp3' }, destino: join(dir, 'b.mp3'), desde: 0, bytes: cifrado.subarray(0, 10) }))) === 429,
  );
  ahora += 3 * 60 * 60_000;
  r.barrer(2 * 60 * 60_000);
  await new Promise((r2) => setTimeout(r2, 50));
  check('tras dos horas sin moverse se tira', r.aMedias === 0 && !existsSync(parcialDe(d, a.hash)));
}

{
  // Cifrado para el agente, pero solo con su clave clásica: no es poscuántico.
  const clasico = await prepararArchivoGrande(fuenteDeBytes(plano), [{ cuenta: cuentaAgente.address, clave: kAgente.publica }]);
  clasico.cifrado.reiniciar();
  const bytes = await clasico.cifrado.leer(clasico.size + 1);
  const d = join(dir, 'clasico.mp3');
  const a: AttachedFile = { name: 'clasico.mp3', size: clasico.size, hash: clasico.hash, porTrozos: true };
  let mensaje = '';
  const s = await recepcion
    .recibir({ cliente: CLIENTE, clave: 'x:5', archivo: a, destino: d, desde: 0, bytes: bytes.subarray(0, MAX_PARTE) })
    .then(() => 200)
    .catch((e: unknown) => {
      mensaje = e instanceof Error ? e.message : String(e);
      return e instanceof ErrorAlRecibir ? e.status : 500;
    });
  check('cifrado solo con la clave clásica: 422 (no es poscuántico), y no queda nada', s === 422 && /poscuántic/.test(mensaje) && !existsSync(parcialDe(d, a.hash)), mensaje);
}

{
  // Un mismo cliente no ocupa todos los huecos; otro cliente sí entra.
  const r = new RecepcionDeGrandes({ yo: cuentaAgente.address, secreta: async () => kAgente, maxPorCliente: 2 });
  const parte = cifrado.subarray(0, 100_000);
  const uno = (k: string, quien: string) =>
    status(r.recibir({ cliente: quien, clave: k, archivo: { ...anunciado, name: `${k}.mp3` }, destino: join(dir, `cupo-${k}.mp3`), desde: 0, bytes: parte }));
  const a1 = await uno('c1', CLIENTE);
  const a2 = await uno('c2', CLIENTE.toUpperCase().replace('0X', '0x'));
  const a3 = await uno('c3', CLIENTE);
  const b1 = await uno('c4', '0x00000000000000000000000000000000000000d2');
  check('un cliente con 2 a medias no abre un tercero (429), y otro cliente sí entra', a1 === null && a2 === null && a3 === 429 && b1 === null, `${a1} ${a2} ${a3} ${b1}`);
  check('lo que falta por llegar cuenta como disco prometido', r.pendiente === 3 * (anunciado.size - 100_000), String(r.pendiente));
  for (const k of ['c1', 'c2', 'c4']) await r.olvidar(k);
  check('y al olvidarlos deja de contar', r.pendiente === 0 && r.aMedias === 0);
}

check('en la carpeta solo quedan los buenos', readdirSync(dir).sort().join(',') === 'clase.mp3,clase2.mp3,clase2.mp3.parcial', readdirSync(dir).sort().join(','));
check('ErrorDeArchivoGrande sigue exportado para quien suba', typeof ErrorDeArchivoGrande === 'function');
rmSync(dir, { recursive: true, force: true });

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ Los adjuntos grandes solo llegan a disco si son los anunciados');
process.exit(fallos ? 1 : 0);
