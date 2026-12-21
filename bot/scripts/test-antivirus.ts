/**
 * Test LOCAL del antivirus del buzón (bot/src/antivirus.ts) — sin ClamAV de
 * verdad y sin red.
 *
 * Un clamd de mentira habla el mismo protocolo (INSTREAM y PING) por un socket
 * Unix, y «encuentra» malware cuando los bytes llevan la marca del archivo de
 * prueba EICAR. Solo la marca, no el archivo entero: con el de verdad en el
 * repo, el antivirus de quien lo clone saltaría con el código.
 *
 * Lo que tiene que quedar demostrado:
 *   - el cliente habla INSTREAM bien (también por trozos) y entiende OK, FOUND
 *     y lo demás;
 *   - el buzón NO GUARDA lo que el antivirus encuentra, y contesta 422 con la
 *     firma;
 *   - lo limpio se guarda, y lo cifrado ni se le pregunta (no lo puede ver);
 *   - si ClamAV no contesta, se le vuelve a preguntar un rato (lo que tarda en
 *     levantarse o recargar firmas) y, si sigue sin contestar, el archivo se
 *     RECHAZA con un 503 y Retry-After: nada en claro se guarda sin revisar;
 *   - con ClamAV caído, lo cifrado sigue pasando (no se le pregunta), y las
 *     subidas siguientes se rechazan enseguida, sin volver a esperar.
 *
 * Uso:  npx tsx scripts/test-antivirus.ts   (exit 0 si todo pasa)
 */

import { createHash } from 'node:crypto';
import { createServer as crearServidorRed, type Server as ServidorRed } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, keccak256, toBytes, type Hex } from 'viem';
import { MalwareConocido, hashDeMalware } from '../src/malware-conocido.js';
import { privateKeyToAccount } from 'viem/accounts';
import { antivirusDeClamd, comprobarClamd, interpretar, type Antivirus } from '../src/antivirus.js';
import { briefSignMessage, createBuzonServer } from '../src/buzon.js';
import { BuzonStore } from '../src/buzon-store.js';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../src/chain.js';

const MARCA = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';
const cliente = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const persona = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const AGENTE = persona.address;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = '') => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

/** Un clamd de mentira. `mudo` no contesta nunca, para probar el plazo. */
function clamdDeMentira(ruta: string, mudo = false): { servidor: ServidorRed; preguntas: () => number } {
  let preguntas = 0;
  const servidor = crearServidorRed((s) => {
    let datos = Buffer.alloc(0);
    s.on('data', (d: Buffer) => {
      datos = Buffer.concat([datos, d]);
      if (mudo) return;
      if (datos.toString('latin1').startsWith('zPING\0')) {
        s.end('PONG\0');
        return;
      }
      if (!datos.toString('latin1').startsWith('zINSTREAM\0')) return;
      // Trozos con su longitud delante, hasta uno de longitud cero.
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
      preguntas++;
      s.end(Buffer.concat(cuerpo).toString('latin1').includes(MARCA) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
    });
  });
  servidor.listen(ruta);
  return { servidor, preguntas: () => preguntas };
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'panal-antivirus-test-'));
  const sock = join(dir, 'clamd.sock');
  const clamd = clamdDeMentira(sock);
  const sockMudo = join(dir, 'mudo.sock');
  const mudo = clamdDeMentira(sockMudo, true);
  await new Promise((r) => setTimeout(r, 100));

  console.log('\nlo que contesta clamd');
  check('«stream: OK» es limpio', interpretar('stream: OK\0').estado === 'limpio');
  const f = interpretar('stream: Win.Trojan.Agent-123 FOUND\0');
  check('«… FOUND» es infectado, con su firma', f.estado === 'infectado' && f.firma === 'Win.Trojan.Agent-123');
  check('un error no es limpio', interpretar('INSTREAM size limit exceeded. ERROR\0').estado === 'sin-revisar');
  check('nada, tampoco', interpretar('').estado === 'sin-revisar');

  console.log('\nel cliente de clamd');
  const av = antivirusDeClamd(`unix:${sock}`);
  check('lo limpio sale limpio', (await av.revisar(new TextEncoder().encode('un informe cualquiera'))).estado === 'limpio');
  const r = await av.revisar(new TextEncoder().encode(`algo ${MARCA} algo`));
  check('lo que lleva la marca, infectado', r.estado === 'infectado' && r.firma === 'Eicar-Test-Signature');
  const grande = new Uint8Array(300 * 1024).fill(65);
  grande.set(new TextEncoder().encode(MARCA), 250 * 1024);
  check('por trozos también: la marca en el quinto trozo se encuentra', (await av.revisar(grande)).estado === 'infectado');
  const caido = await antivirusDeClamd(`unix:${join(dir, 'no-existe.sock')}`).revisar(new Uint8Array([1]));
  check('sin clamd, «sin revisar»', caido.estado === 'sin-revisar');
  const t0 = Date.now();
  const callado = await antivirusDeClamd(`unix:${sockMudo}`, 300).revisar(new Uint8Array([1]));
  check('si no contesta, se rinde en su plazo', callado.estado === 'sin-revisar' && Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
  check('PING cuando está', await comprobarClamd(`unix:${sock}`));
  check('y cuando no', !(await comprobarClamd(`unix:${join(dir, 'no-existe.sock')}`)));

  console.log('\nel buzón con el antivirus delante');
  const tarea: Task = {
    client: cliente.address,
    worker: AGENTE,
    amount: 10n ** 18n,
    taskHash: keccak256(toBytes('el encargo')),
    resultHash: ('0x' + '00'.repeat(32)) as Hex,
    deadline: 1_900_000_000n,
    createdAt: 1_899_000_000n,
    status: TaskStatus.Open,
    currency: NATIVE_CURRENCY,
  };
  const listaDeMalware = new MalwareConocido(join(dir, 'malware-conocido.json'));
  const montar = (antivirus: Antivirus | undefined, antivirusVivo?: () => Promise<boolean>, esperaAntivirusMs?: number) =>
    createBuzonServer({
      malware: listaDeMalware,
      store: new BuzonStore(mkdtempSync(join(dir, 'store-'))),
      fetchTask: async () => tarea,
      fetchAgent: async () => ({ owner: persona.address, metadataURI: 'Marta', pricePerTask: 1n, active: true }) as never,
      contratos: {
        escrow: getAddress('0xe138A9A492CFe27A13f8b7A6D312DA831791bCe9'),
        registry: getAddress('0x89a812BFb1c35fc814ef25a3E6Ca75068B16Ac51'),
        token: getAddress('0x2e2e44e7fa6178822d4397299f719e89d1a67777'),
      },
      simboloDe: () => 'MON',
      indexer: 'https://api.panal.lat',
      allowLocalhostOrigin: true,
      antivirus,
      antivirusVivo,
      esperaAntivirusMs,
    });
  const arrancar = async (antivirus: Antivirus | undefined, antivirusVivo?: () => Promise<boolean>, esperaAntivirusMs?: number) => {
    const s = montar(antivirus, antivirusVivo, esperaAntivirusMs);
    await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
    const a = s.address();
    if (!a || typeof a === 'string') throw new Error('sin puerto');
    return { s, base: `http://127.0.0.1:${a.port}/buzon/${AGENTE}` };
  };
  const subir = async (base: string, nombre: string, bytes: Uint8Array) =>
    fetch(`${base}/upload/1`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-panal-address': cliente.address,
        'x-panal-filename': encodeURIComponent(nombre),
        'x-panal-signature': await cliente.signMessage({ message: briefSignMessage(1n) }),
      },
      body: bytes as unknown as BodyInit,
    });

  const { s, base } = await arrancar(av, () => comprobarClamd(`unix:${sock}`));
  const antes = clamd.preguntas();
  const malo = await subir(base, 'factura.pdf', new TextEncoder().encode(`%PDF-1.4 ${MARCA}`));
  const cuerpo = (await malo.json()) as { error?: string; firma?: string };
  check('el malware no se guarda: 422 con la firma', malo.status === 422 && cuerpo.firma === 'Eicar-Test-Signature', `${malo.status} ${JSON.stringify(cuerpo)}`);
  const bueno = await subir(base, 'notas.txt', new TextEncoder().encode('notas de la reunión'));
  check('lo limpio se guarda', bueno.status === 200, String(bueno.status));
  const cifrado = new TextEncoder().encode(`panal-cifrado-1\n{"v":1}${MARCA}`);
  const preguntasAntes = clamd.preguntas();
  const sobre = await subir(base, 'secreto.bin', cifrado);
  check('lo cifrado ni se le pregunta: no lo puede ver', sobre.status === 200 && clamd.preguntas() === preguntasAntes, String(sobre.status));
  check('se le preguntó por los otros dos', clamd.preguntas() - antes === 2, String(clamd.preguntas() - antes));

  console.log('\nel malware rechazado, apuntado por su hash');
  const hashMalo = hashDeMalware(new TextEncoder().encode(`%PDF-1.4 ${MARCA}`));
  const raiz = base.replace(/\/buzon\/0x[0-9a-fA-F]{40}$/, '');
  const pedirLista = async (ruta: string) => {
    const r = await fetch(`${raiz}${ruta}`);
    return { status: r.status, cache: r.headers.get('cache-control'), cuerpo: (await r.json()) as { prefijo?: string; malware?: { hash: string; firma: string }[] } };
  };
  const conSuPrefijo = await pedirLista(`/buzon/malware/${hashMalo.slice(2, 6)}`);
  check(
    'se pregunta por las cuatro primeras cifras y sale, con su firma',
    conSuPrefijo.status === 200 && conSuPrefijo.cuerpo.malware?.length === 1 && conSuPrefijo.cuerpo.malware[0]!.hash === hashMalo && conSuPrefijo.cuerpo.malware[0]!.firma === 'Eicar-Test-Signature',
    JSON.stringify(conSuPrefijo),
  );
  check('en mayúsculas también, y sin /buzon', (await pedirLista(`/malware/${hashMalo.slice(2, 6).toUpperCase()}`)).cuerpo.malware?.length === 1);
  const otroPrefijo = hashMalo.slice(2, 6) === '0000' ? '0001' : '0000';
  check('con otro prefijo, nada', (await pedirLista(`/buzon/malware/${otroPrefijo}`)).cuerpo.malware?.length === 0);
  check('ni lo limpio ni lo cifrado se apuntan', listaDeMalware.cuantos === 1, String(listaDeMalware.cuantos));
  check('con cinco cifras no es esta ruta', (await fetch(`${raiz}/buzon/malware/${hashMalo.slice(2, 7)}`)).status === 404);
  check('se puede guardar en caché un rato, en el navegador y no en Cloudflare', conSuPrefijo.cache === 'private, max-age=300', String(conSuPrefijo.cache));
  check('es el SHA-256 de lo que se subió', hashMalo === `0x${createHash('sha256').update(`%PDF-1.4 ${MARCA}`).digest('hex')}`);
  check('sobrevive a un reinicio', new MalwareConocido(join(dir, 'malware-conocido.json')).conPrefijo(hashMalo.slice(2, 6)).length === 1);
  const conTope = new MalwareConocido(null, 3);
  for (let i = 0; i < 5; i++) conTope.anotar(hashDeMalware(new TextEncoder().encode(`malo ${i}`)), `Firma.${i}`);
  check('con tope: se van los más antiguos', conTope.cuantos === 3 && conTope.conPrefijo(hashDeMalware(new TextEncoder().encode('malo 0')).slice(2, 6)).length === 0);
  conTope.anotar('0xnoesunhash', 'x');
  check('lo que no es un hash no se apunta', conTope.cuantos === 3);

  console.log('\nel estado, desde fuera');
  const salud = async (b: string, ruta = '/buzon/health') => {
    const r = await fetch(b.replace(/\/buzon\/0x[0-9a-fA-F]{40}$/, ruta));
    return { status: r.status, cuerpo: (await r.json()) as { ok?: boolean; antivirus?: string } };
  };
  const vivo = await salud(base);
  check('/buzon/health dice que el antivirus está activo', vivo.status === 200 && vivo.cuerpo.ok === true && vivo.cuerpo.antivirus === 'activo', JSON.stringify(vivo.cuerpo));
  check('también sin el prefijo /buzon', (await salud(base, '/health')).cuerpo.antivirus === 'activo');
  check('y no cuenta nada más', Object.keys(vivo.cuerpo).sort().join(',') === 'antivirus,ok', Object.keys(vivo.cuerpo).join(','));
  s.close();

  console.log('\nsi ClamAV no contesta');
  // Un antivirus que cuenta las preguntas y que se puede «levantar» a mano.
  let levantado = false;
  let intentos = 0;
  const noExiste = antivirusDeClamd(`unix:${join(dir, 'no-existe.sock')}`);
  const caidoOVivo: Antivirus = {
    revisar: (bytes, plazo) => {
      intentos++;
      return levantado ? av.revisar(bytes, plazo) : noExiste.revisar(bytes, plazo);
    },
  };
  const ESPERA = 800;
  const sinClamd = await arrancar(caidoOVivo, async () => levantado && comprobarClamd(`unix:${sock}`), ESPERA);
  let t1 = Date.now();
  const limpioSinRevisar = await subir(sinClamd.base, 'informe.pdf', new TextEncoder().encode('%PDF-1.4 un informe limpio'));
  const tardo = Date.now() - t1;
  const rechazo = (await limpioSinRevisar.json()) as { error?: string; reintentarEnS?: number };
  check(
    'un archivo en claro, con ClamAV caído: 503, no se guarda sin revisar',
    limpioSinRevisar.status === 503 && /antivirus unavailable/.test(rechazo.error ?? ''),
    `${limpioSinRevisar.status} ${JSON.stringify(rechazo)}`,
  );
  check('  con Retry-After, para volver a mandarlo más tarde', limpioSinRevisar.headers.get('retry-after') === '120' && rechazo.reintentarEnS === 120, String(limpioSinRevisar.headers.get('retry-after')));
  check(`  antes de rendirse insiste (${intentos} intentos en ${tardo} ms)`, intentos >= 3 && tardo >= ESPERA * 0.7 && tardo < ESPERA + 3_000);
  const callando = await salud(sinClamd.base);
  check('  y /buzon/health lo dice al momento: sin-respuesta', callando.cuerpo.antivirus === 'sin-respuesta', JSON.stringify(callando.cuerpo));
  intentos = 0;
  t1 = Date.now();
  const otro = await subir(sinClamd.base, 'otro.txt', new TextEncoder().encode('otro'));
  check(`la siguiente se rechaza enseguida, sin volver a esperar (${Date.now() - t1} ms, ${intentos} intento)`, otro.status === 503 && intentos === 1 && Date.now() - t1 < ESPERA);
  const cifradoCaido = await subir(sinClamd.base, 'secreto.bin', new TextEncoder().encode(`panal-cifrado-1\n{"v":1}xxxx`));
  check('lo cifrado sigue pasando: a ClamAV no se le pregunta', cifradoCaido.status === 200, String(cifradoCaido.status));
  levantado = true;
  const vuelve = await subir(sinClamd.base, 'informe.pdf', new TextEncoder().encode('%PDF-1.4 un informe limpio'));
  check('en cuanto ClamAV vuelve, lo limpio se guarda', vuelve.status === 200, String(vuelve.status));
  const maloVuelve = await subir(sinClamd.base, 'factura.pdf', new TextEncoder().encode(`%PDF-1.4 ${MARCA}`));
  check('  y el malware se vuelve a rechazar con su firma', maloVuelve.status === 422, String(maloVuelve.status));
  sinClamd.s.close();

  // Se levanta mientras el buzón insiste (un reinicio, una recarga de firmas):
  // la subida espera y pasa, sin que quien sube note nada.
  let fallarPrimeros = 2;
  const reiniciando: Antivirus = {
    revisar: (bytes, plazo) => (fallarPrimeros-- > 0 ? Promise.resolve({ estado: 'sin-revisar', porque: 'ECONNREFUSED' }) : av.revisar(bytes, plazo)),
  };
  const durante = await arrancar(reiniciando, undefined, 2_000);
  const pasa = await subir(durante.base, 'notas.txt', new TextEncoder().encode('notas'));
  check('si ClamAV vuelve mientras el buzón insiste, la subida pasa', pasa.status === 200, String(pasa.status));
  durante.s.close();

  // Vivo, pero no puede con este archivo: no se reintenta ni se da por caído.
  let preguntas = 0;
  const noPuede: Antivirus = {
    revisar: async () => {
      preguntas++;
      return interpretar('INSTREAM size limit exceeded. ERROR\0');
    },
  };
  const limite = await arrancar(noPuede, async () => true, 2_000);
  t1 = Date.now();
  const sinRevisar = await subir(limite.base, 'enorme.bin', new TextEncoder().encode('bytes'));
  check(
    `si ClamAV contesta que no pudo revisarlo, se rechaza enseguida (422, ${preguntas} pregunta, ${Date.now() - t1} ms)`,
    sinRevisar.status === 422 && preguntas === 1 && Date.now() - t1 < 1_000,
    String(sinRevisar.status),
  );
  check('  y no se da por caído', (await salud(limite.base)).cuerpo.antivirus === 'activo');
  limite.s.close();

  // Uno que acepta la conexión y no contesta nunca: tampoco cuelga la subida.
  const colgado = await arrancar(antivirusDeClamd(`unix:${sockMudo}`), undefined, 800);
  t1 = Date.now();
  const tarde = await subir(colgado.base, 'notas.txt', new TextEncoder().encode('notas'));
  check(`uno colgado acaba igual en 503, en su plazo (${Date.now() - t1} ms)`, tarde.status === 503 && Date.now() - t1 < 5_000, String(tarde.status));
  colgado.s.close();

  const apagado = await arrancar(undefined);
  const sinNada = await salud(apagado.base);
  check('sin CLAMD, /buzon/health dice apagado', sinNada.status === 200 && sinNada.cuerpo.antivirus === 'apagado', JSON.stringify(sinNada.cuerpo));
  apagado.s.close();

  clamd.servidor.close();
  mudo.servidor.close();
  console.log(fallos === 0 ? '\n✅ El antivirus del buzón rechaza lo conocido, y lo que no puede revisar\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('❌ Error en el test:', err);
  process.exit(1);
});
