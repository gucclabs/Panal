/**
 * Guardar un archivo grande en el teléfono, sin teléfono.
 *
 * Lo nativo (escribir en la caché, leer por rangos, el menú de compartir) solo
 * se puede probar en un teléfono. Aquí va con un disco de mentira lo que decide
 * si se guarda y cómo: que se escribe a trozos y nunca de una vez, que lo
 * escrito es exactamente lo descifrado, que un archivo que no cuadra o una
 * descarga cortada no dejan nada en la caché, que la revisión lee del disco y
 * su «no» borra el archivo, que lo viejo se limpia y lo reciente no, y que un
 * disco lleno no se confunde con un fallo de red.
 */
import { webcrypto, createHash } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
globalThis.localStorage = {
  _d: new Map(),
  getItem(k) { return this._d.has(k) ? this._d.get(k) : null; },
  setItem(k, v) { this._d.set(k, String(v)); },
  removeItem(k) { this._d.delete(k); },
};
// `aBase64` usa FileReader, que Node no tiene: uno que hace lo mismo.
globalThis.FileReader = class {
  readAsDataURL(blob) {
    blob.arrayBuffer().then(
      (b) => {
        this.result = `data:application/octet-stream;base64,${Buffer.from(b).toString('base64')}`;
        this.onload?.();
      },
      (e) => {
        this.error = e;
        this.onerror?.();
      },
    );
  }
};

const { privateKeyToAccount } = await import('viem/accounts');
const sdk = await import('@panal/sdk');
const g = await import('../src/lib/guardarGrande.ts');
const { bajadorDeGrande, ErrorDeArchivoGrande } = await import('../../src/lib/archivosGrandes.ts');
const rev = await import('../../src/lib/revisionDeArchivos.ts');
// Sin preguntar al buzón de verdad por el malware conocido: eso se prueba en
// scripts/test-malware-conocido.ts con un buzón local.
rev.configurarMalwareConocido({ base: null });

let bien = 0;
let mal = 0;
const dice = (que, cond, detalle = '') => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que, detalle); }
};
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** Un disco en memoria que apunta lo que se le pide. */
function discoDeMentira({ fallarAlEscribir = false, carpetas = [] } = {}) {
  const archivos = new Map();
  const espia = { escrituras: [], lecturas: [], borradas: [], compartido: null, carpetas: [...carpetas] };
  const disco = {
    async escribir(ruta, base64, primero) {
      if (fallarAlEscribir) throw new Error('ENOSPC: no space left on device');
      const b = Buffer.from(base64, 'base64');
      espia.escrituras.push({ ruta, bytes: b.length, primero });
      archivos.set(ruta, primero ? b : Buffer.concat([archivos.get(ruta) ?? Buffer.alloc(0), b]));
    },
    async leer(ruta, desde, largo) {
      espia.lecturas.push(largo);
      return new Uint8Array(archivos.get(ruta).subarray(desde, desde + largo));
    },
    async borrar(carpeta) {
      espia.borradas.push(carpeta);
      for (const k of [...archivos.keys()]) if (k.startsWith(`${carpeta}/`)) archivos.delete(k);
    },
    async listar() { return espia.carpetas; },
    async uri(ruta) { return `file:///cache/${ruta}`; },
    async compartir(nombre, uri) { espia.compartido = { nombre, uri }; },
  };
  return { disco, archivos, espia };
}

/** Un Bajador que da `total` bytes en trozos de 1 MiB, sobre UN buffer que se reutiliza. */
function bajadorFalso(contenido, { cortarEn = null } = {}) {
  return async (guardar) => {
    const buf = new Uint8Array(1024 * 1024);
    for (let i = 0; i < contenido.length; i += buf.length) {
      if (cortarEn !== null && i >= cortarEn) throw new ErrorDeArchivoGrande('red', 'se cortó');
      const n = Math.min(buf.length, contenido.length - i);
      buf.set(contenido.subarray(i, i + n));
      await guardar(buf.subarray(0, n));
    }
  };
}

function relleno(n, semilla = 7) {
  const b = new Uint8Array(n);
  let x = semilla;
  for (let i = 0; i < n; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; b[i] = x >>> 24; }
  return b;
}

const AHORA = 1_900_000_000_000;

console.log('\nse escribe a trozos, y lo escrito es lo bajado');
{
  const contenido = relleno(13 * 1024 * 1024 + 321);
  const { disco, archivos, espia } = discoDeMentira({ carpetas: ['1000', 'basura', String(AHORA - 5 * 60_000)] });
  const r = await g.guardarArchivoGrande(
    { nombre: 'video/../final.mp4', mime: 'video/mp4', bajar: bajadorFalso(contenido) },
    { nativo: true, disco, ahora: AHORA },
  );
  dice('sale bien', r.ok, JSON.stringify(r));
  const ruta = [...archivos.keys()][0];
  dice('en su carpeta de la caché, con el nombre limpio', ruta === `grandes/${AHORA}/final.mp4` || ruta?.startsWith(`grandes/${AHORA}/`) && !ruta.includes('..'), ruta);
  dice('lo escrito es exactamente lo bajado', sha(archivos.get(ruta)) === sha(contenido));
  dice('en varias escrituras, ninguna de más de 4 MB + un trozo', espia.escrituras.length >= 3 && espia.escrituras.every((e) => e.bytes <= g.AL_DISCO + 1024 * 1024), espia.escrituras.map((e) => e.bytes).join(','));
  dice('la primera crea el archivo y las demás añaden', espia.escrituras[0].primero && espia.escrituras.slice(1).every((e) => !e.primero));
  dice('la revisión lee del disco a pedazos de 8 MB como mucho', espia.lecturas.length > 0 && espia.lecturas.every((n) => n <= g.DEL_DISCO));
  dice('se ofrece al menú de compartir con su nombre', espia.compartido?.nombre === ruta.split('/').pop() && espia.compartido.uri.endsWith(ruta));
  dice('lo de hace más de una hora se borra; lo reciente, no', espia.borradas.includes('grandes/1000') && espia.borradas.includes('grandes/basura') && !espia.borradas.includes(`grandes/${AHORA - 5 * 60_000}`));
}

console.log('\nun corte o un archivo cambiado no dejan nada');
{
  const { disco, archivos, espia } = discoDeMentira();
  let error = null;
  try {
    await g.guardarArchivoGrande({ nombre: 'a.bin', bajar: bajadorFalso(relleno(10 * 1024 * 1024), { cortarEn: 6 * 1024 * 1024 }) }, { nativo: true, disco, ahora: AHORA });
  } catch (e) { error = e; }
  dice('el fallo de la descarga sube tal cual', error instanceof ErrorDeArchivoGrande && error.codigo === 'red');
  dice('y lo ya escrito se borra', archivos.size === 0 && espia.borradas.includes(`grandes/${AHORA}`));
  dice('sin ofrecer nada', espia.compartido === null);
}

console.log('\nde punta a punta: cifrado de verdad, abierto a trozos y comprobado');
{
  const cuenta = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
  const clave = sdk.claveDesdeFirma(cuenta.address, await cuenta.signMessage({ message: sdk.mensajeParaDerivarClave(cuenta.address) }));
  const plano = relleno(9 * 1024 * 1024 + 77, 3);
  const { bytes: cifrado, hash } = await sdk.cifrarArchivoPorTrozos(plano, [{ cuenta: cuenta.address, clave: clave.publica }]);
  const servir = (b) => async () => new Response(new Blob([b]).stream(), { status: 200 });
  const archivo = { name: 'informe.pdf', size: cifrado.length, hash };

  globalThis.fetch = servir(cifrado);
  const partes = [];
  const { disco, archivos } = discoDeMentira();
  const r = await g.guardarArchivoGrande(
    { nombre: archivo.name, bajar: bajadorDeGrande({ url: 'https://r2/x', archivo, yo: cuenta.address, secreta: clave.secreta, alProgresar: (p) => partes.push(p) }) },
    { nativo: true, disco, ahora: AHORA },
  );
  const escrito = [...archivos.values()][0];
  dice('se guarda descifrado y entero', r.ok && escrito && sha(escrito) === sha(plano), JSON.stringify(r));
  dice('con el progreso contado hasta el final', partes.length > 0 && partes.at(-1) === 1, partes.join(','));

  // El mismo archivo con un byte cambiado en el último trozo.
  const tocado = cifrado.slice();
  tocado[tocado.length - 5] ^= 1;
  globalThis.fetch = servir(tocado);
  const otro = discoDeMentira();
  let error = null;
  try {
    await g.guardarArchivoGrande(
      { nombre: archivo.name, bajar: bajadorDeGrande({ url: 'https://r2/x', archivo, yo: cuenta.address, secreta: clave.secreta }) },
      { nativo: true, disco: otro.disco, ahora: AHORA },
    );
  } catch (e) { error = e; }
  dice('uno tocado no se guarda: «cambiado» o roto, nunca ok', error instanceof Error);
  dice('y no deja nada en la caché', otro.archivos.size === 0 && otro.espia.compartido === null);
}

console.log('\nla revisión pregunta, y su «no» borra el archivo');
{
  // Un programa de Linux (ELF) con nombre de vídeo, de 26 MB.
  const exe = relleno(26 * 1024 * 1024);
  exe.set([0x7f, 0x45, 0x4c, 0x46]);
  const { disco, archivos, espia } = discoDeMentira();
  let preguntado = null;
  const quitar = rev.suscribirseARevision(() => {
    const a = rev.archivoEnRevision();
    if (a) {
      preguntado = a;
      rev.responderRevision(false);
    }
  });
  const r = await g.guardarArchivoGrande({ nombre: 'vacaciones.mp4', mime: 'video/mp4', bajar: bajadorFalso(exe) }, { nativo: true, disco, ahora: AHORA });
  quitar();
  dice('se pregunta antes de guardarlo', preguntado?.nombre === 'vacaciones.mp4' && preguntado.revision.veredicto !== 'limpio', JSON.stringify(preguntado?.revision?.veredicto));
  dice('decir que no es «cancelado», no un fallo', !r.ok && r.cancelado === true);
  dice('y el archivo se borra sin ofrecerlo', archivos.size === 0 && espia.compartido === null);
}

console.log('\nun disco lleno no es un fallo de red');
{
  const { disco } = discoDeMentira({ fallarAlEscribir: true });
  let error = null;
  try {
    await g.guardarArchivoGrande({ nombre: 'a.bin', bajar: bajadorFalso(relleno(6 * 1024 * 1024)) }, { nativo: true, disco, ahora: AHORA });
  } catch (e) { error = e; }
  dice('lanza NoSeEscribe', error instanceof g.NoSeEscribe, String(error));
}

console.log('\nleer del disco por rangos');
{
  const contenido = relleno(20 * 1024 * 1024);
  const { disco, archivos } = discoDeMentira();
  archivos.set('x', Buffer.from(contenido));
  const lector = g.lectorDelDisco(disco, 'x', contenido.length);
  const D = g.DEL_DISCO;
  let todo = true;
  for (const [a, b] of [[0, 10], [D - 5, D + 5], [3, 2 * D + 9], [contenido.length - 100, contenido.length + 50]]) {
    const leido = await lector.leer(a, b);
    const esperado = contenido.subarray(a, Math.min(b, contenido.length));
    if (sha(leido) !== sha(esperado)) todo = false;
  }
  dice('cruzando los bordes de 8 MB y pasándose del final', todo);
  dice('un rango vacío da cero bytes', (await lector.leer(50, 50)).length === 0);
}

console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal === 0 ? 0 : 1);
