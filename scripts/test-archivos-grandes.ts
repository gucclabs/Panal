/**
 * Los archivos grandes de punta a punta, con el SDK de verdad (el de la web y
 * la app) contra el buzón de verdad y un S3 de mentira que comprueba firmas
 * como R2 (`bot/scripts/s3-de-prueba.ts`). Sin red ni cadena.
 *
 *   - El SDK y el bot calculan el mismo hash por trozos, y el buzón reconoce
 *     como cifrado por trozos lo que cifra el SDK (y nada más).
 *   - Un archivo de 40 MB sube cifrado por partes, el buzón lo comprueba, y
 *     las dos partes lo bajan y lo abren igual que era.
 *   - Un juez en disputa recibe acceso sin que nadie baje el archivo entero:
 *     basta su cabecera, que se lee de R2 con `Range`.
 *   - `[panal-files/2]` y `[panal-attach/2]` van aparte: quien solo entiende
 *     `/1` no los ve.
 *   - Un adjunto grande del encargo se prepara (se cifra una vez para saber su
 *     hash), se anuncia, y después de pagar se sube cifrado igual; si el
 *     archivo cambió entre medias, no se acepta. Lo bajan las dos partes y,
 *     en una disputa, el juez.
 *   - La conversación ya no acepta grandes: no es prueba en una disputa.
 *
 * Uso:  pnpm exec tsx scripts/test-archivos-grandes.ts   (exit 0 si todo pasa)
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, keccak256, toBytes, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import * as sdk from '@panal/sdk';
import {
  briefSignMessage,
  conversacionSignMessage,
  createBuzonServer,
  disputaSignMessage,
  encargoSignMessage,
  entregaSignMessage,
  resultSignMessageConCaducidad,
} from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../bot/src/chain';
import { MAX_GRANDE_CIFRADO, hashPorTrozosDe, pareceCifradoPorTrozos } from '../bot/src/grandes';
import { almacenR2 } from '../bot/src/r2';
import { arrancarS3DePrueba } from '../bot/scripts/s3-de-prueba';
import * as web from '../src/lib/deliveredFiles';
import * as webAdjuntos from '../src/lib/adjuntos';

const cliente = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const persona = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const juez = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
const intruso = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const AGENTE = persona.address;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = '') => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

function relleno(n: number, semilla = 7): Uint8Array {
  const b = new Uint8Array(n);
  let x = semilla;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    b[i] = x >>> 24;
  }
  return b;
}

async function* pedazos(b: Uint8Array, paso = 65_536): AsyncIterable<Uint8Array> {
  for (let i = 0; i < b.length; i += paso) yield b.subarray(i, i + paso);
}

const claveDe = async (c: typeof cliente) =>
  sdk.claveDesdeFirma(c.address, await c.signMessage({ message: sdk.mensajeParaDerivarClave(c.address) }));

const tarea = (status: TaskStatus): Task => ({
  client: cliente.address,
  worker: AGENTE,
  amount: 10n ** 18n,
  taskHash: keccak256(toBytes('el encargo')),
  resultHash: ('0x' + '00'.repeat(32)) as Hex,
  deadline: 1_900_000_000n,
  createdAt: 1_899_000_000n,
  status,
  currency: NATIVE_CURRENCY,
});

async function main() {
  const kc = await claveDe(cliente);
  const kp = await claveDe(persona);
  const kj = await claveDe(juez);
  const para = [
    { cuenta: cliente.address, clave: kc.publica },
    { cuenta: persona.address, clave: kp.publica },
  ];

  console.log('\nel SDK y el bot hablan igual');
  {
    for (const n of [0, 3, sdk.TROZO_CIFRADO, 2 * sdk.TROZO_CIFRADO + 1]) {
      const b = relleno(n);
      const bot = await hashPorTrozosDe(pedazos(b, 50_000));
      check(`el mismo hash por trozos de ${n} B`, bot.hash === (await sdk.hashPorTrozos(b)));
    }
    const v2 = await sdk.cifrarArchivoPorTrozos(relleno(3 * sdk.TROZO_CIFRADO + 9), para);
    check('lo que cifra el SDK, el buzón lo reconoce como cifrado por trozos', pareceCifradoPorTrozos(v2.bytes.subarray(0, 300_000), v2.bytes.length));
    check('y su hash es el que da el bot', (await hashPorTrozosDe(pedazos(v2.bytes))).hash === v2.hash);
    const vacio = await sdk.cifrarArchivoPorTrozos(new Uint8Array(0), para);
    check('también uno vacío', pareceCifradoPorTrozos(vacio.bytes, vacio.bytes.length));
    check('uno de la v1 no', !pareceCifradoPorTrozos(sdk.cifrarArchivo(relleno(1000), para), 1100));
    // El más grande que deja subir el SDK, con muchos destinatarios, cabe en el tope del buzón.
    const cabeceraLarga = 2_000;
    check(
      '300 MB cifrados caben en el tope del buzón',
      sdk.tamanoCifradoPorTrozos(sdk.MAX_LARGE_FILE_BYTES, cabeceraLarga) <= MAX_GRANDE_CIFRADO,
    );
    check('el umbral queda por debajo de los 25 MB del camino de siempre', sdk.LARGE_FILE_THRESHOLD < sdk.MAX_FILE_BYTES && sdk.esArchivoGrande(sdk.MAX_FILE_BYTES) && !sdk.esArchivoGrande(1024));
  }

  console.log('\nel manifiesto de los grandes va aparte');
  {
    const texto = sdk.appendFilesManifest('Aquí está el vídeo.', [
      { name: 'informe.pdf', size: 10, hash: `0x${'aa'.repeat(32)}`, path: '/files/1/informe.pdf' },
      { name: 'vídeo final.mp4', size: 200_000_000, hash: `0x${'bb'.repeat(32)}`, mime: 'video/mp4', porTrozos: true },
    ]);
    check('lleva un [panal-files/2]', texto.includes('[panal-files/2]') && texto.includes('[panal-files/1]'));
    const v1 = sdk.parseFilesManifest(texto);
    const v2 = sdk.parseLargeFilesManifest(texto);
    check('quien solo lee /1 ve solo el pequeño', v1.length === 1 && v1[0]!.name === 'informe.pdf');
    check('y /2 da el grande, marcado y sin necesitar ruta', v2.length === 1 && v2[0]!.porTrozos === true && v2[0]!.size === 200_000_000 && v2[0]!.mime === 'video/mp4');
    check('el texto para leer no enseña ninguno de los dos bloques', sdk.stripFilesManifest(texto) === 'Aquí está el vídeo.');
    // La web tiene su propia copia del formato (src/lib/deliveredFiles.ts): lo
    // que escribe una lo tiene que leer la otra, byte a byte, porque se ancla.
    const archivos = [
      { name: 'informe.pdf', size: 10, hash: `0x${'aa'.repeat(32)}`, path: '/files/1/informe.pdf' },
      { name: 'vídeo final.mp4', size: 200_000_000, hash: `0x${'bb'.repeat(32)}`, mime: 'video/mp4', porTrozos: true as const },
    ];
    check('la web escribe el mismo manifiesto que el SDK', web.appendFilesManifest('Hola', archivos) === sdk.appendFilesManifest('Hola', archivos));
    check(
      'y lee igual los dos bloques',
      JSON.stringify(web.parseLargeFilesManifest(texto)) === JSON.stringify(v2) &&
        JSON.stringify(web.parseFilesManifest(texto)) === JSON.stringify(v1),
    );

    // Los adjuntos del encargo: lo mismo, en `[panal-attach/1]` y `/2`.
    const adjuntos = [
      { name: 'foto.png', size: 10, hash: `0x${'cc'.repeat(32)}`, mime: 'image/png' },
      { name: 'grabación.mov', size: 150_000_000, hash: `0x${'dd'.repeat(32)}`, mime: 'video/quicktime', porTrozos: true as const },
    ];
    const brief = sdk.appendAttachmentsManifest('Edita esto.', adjuntos);
    check('el encargo lleva un [panal-attach/2]', brief.includes('[panal-attach/2]') && brief.includes('[panal-attach/1]'));
    check('la web anuncia los adjuntos igual que el SDK, byte a byte', webAdjuntos.appendAttachmentsManifest('Edita esto.', adjuntos) === brief);
    const a1 = sdk.parseAttachmentsManifest(brief);
    const a2 = sdk.parseLargeAttachmentsManifest(brief);
    check('quien solo lee /1 ve solo el pequeño', a1.length === 1 && a1[0]!.name === 'foto.png');
    check('y /2 da el grande, marcado', a2.length === 1 && a2[0]!.porTrozos === true && a2[0]!.size === 150_000_000);
    check('el texto para leer no enseña ningún bloque', sdk.stripFilesManifest(brief) === 'Edita esto.');
  }

  const s3 = await arrancarS3DePrueba();
  const store = new BuzonStore(mkdtempSync(join(tmpdir(), 'panal-grandes-sdk-')));
  const TAREAS: Record<string, Task> = { '7': tarea(TaskStatus.Open) };
  const server = createBuzonServer({
    store,
    grandes: { almacen: almacenR2(s3.cfg), topeTotalBytes: 10 * 1024 ** 3 },
    fetchTask: async (id) => {
      const t = TAREAS[id.toString()];
      if (!t) throw new Error('no existe');
      return t;
    },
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
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const d = server.address();
  if (!d || typeof d === 'string') throw new Error('sin puerto');
  const base = `http://127.0.0.1:${d.port}/buzon/${AGENTE}`;
  const firma = async (q: typeof cliente, mensaje: (e: number) => string) => {
    const e = Math.floor(Date.now() / 1000) + 600;
    return { 'x-panal-address': q.address, 'x-panal-signature': await q.signMessage({ message: mensaje(e) }), 'x-panal-expira': String(e) };
  };

  console.log('\nuna entrega de 40 MB, de punta a punta');
  const plano = relleno(40 * 1024 * 1024 + 4321, 11);
  let subida: { hash: Hex; size: number } | null = null;
  {
    const progreso: string[] = [];
    const t0 = Date.now();
    subida = await sdk.subirArchivoGrande({
      base,
      taskId: 7n,
      para: 'entrega',
      archivo: sdk.fuenteDeBlob(new Blob([plano as BlobPart])),
      destinatarios: para,
      cabeceras: () => firma(persona, (e) => entregaSignMessage(7n, e)),
      alProgresar: (p) => progreso.push(`${p.fase}:${p.hechos}`),
    });
    check(`quien trabaja la sube (${((Date.now() - t0) / 1000).toFixed(1)} s, ${progreso.filter((x) => x.startsWith('subiendo')).length} partes)`, subida.size > plano.length && /^0x[0-9a-f]{64}$/.test(subida.hash));
    check('en R2 solo hay lo cifrado', [...s3.objetos.values()].every((o) => !Buffer.from(o).includes(Buffer.from(plano.subarray(1000, 1064)))));
    check('el progreso llega al final y pasa por «comprobando»', progreso.includes(`comprobando:${subida.size}`));

    // El cliente lo baja y lo abre.
    const { url, size } = await sdk.urlDeArchivoGrande({
      base,
      taskId: 7n,
      hash: subida.hash,
      para: 'entrega',
      cabeceras: () => firma(cliente, (e) => resultSignMessageConCaducidad(7n, e)),
    });
    const piezas: Uint8Array[] = [];
    await sdk.bajarArchivoGrande({ url, hash: subida.hash, size, yo: cliente.address, secreta: kc.secreta, guardar: (p) => void piezas.push(p) });
    const junto = Buffer.concat(piezas);
    check('el cliente lo baja y lo abre igual que era', junto.equals(Buffer.from(plano)));
    const otra: Uint8Array[] = [];
    const u2 = await sdk.urlDeArchivoGrande({ base, taskId: 7n, hash: subida.hash, para: 'entrega', cabeceras: () => firma(persona, (e) => encargoSignMessage(7n, e)) });
    await sdk.bajarArchivoGrande({ url: u2.url, hash: subida.hash, size: u2.size, yo: persona.address, secreta: kp.secreta, guardar: (p) => void otra.push(p) });
    check('quien lo entregó también', Buffer.concat(otra).equals(Buffer.from(plano)));
    await sdk
      .urlDeArchivoGrande({ base, taskId: 7n, hash: subida.hash, para: 'entrega', cabeceras: () => firma(intruso, (e) => resultSignMessageConCaducidad(7n, e)) })
      .then(() => check('un tercero no consigue la URL', false))
      .catch((e: unknown) => check('un tercero no consigue la URL', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'permiso'));
    // Un archivo cambiado en R2 (quien lo guarda no es de fiar): se nota al final.
    const clave = [...s3.objetos.keys()][0]!;
    const original = s3.objetos.get(clave)!;
    const tocado = Buffer.from(original);
    tocado[tocado.length - 5]! ^= 1;
    s3.objetos.set(clave, tocado);
    await sdk
      .bajarArchivoGrande({ url, hash: subida.hash, size, yo: cliente.address, secreta: kc.secreta, guardar: () => undefined })
      .then(() => check('si R2 sirve otra cosa, la bajada falla', false))
      .catch((e: unknown) => check('si R2 sirve otra cosa, la bajada falla', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'cambiado'));
    s3.objetos.set(clave, original);
  }

  console.log('\nla conversación ya no acepta grandes');
  {
    await sdk
      .subirArchivoGrande({
        base,
        taskId: 7n,
        para: 'conversacion',
        archivo: sdk.fuenteDeBytes(relleno(30 * 1024 * 1024, 3)),
        destinatarios: para,
        cabeceras: () => firma(cliente, (e) => conversacionSignMessage(7n, e)),
      })
      .then(() => check('el buzón rechaza un grande en la conversación', false))
      .catch((e: unknown) => check('el buzón rechaza un grande en la conversación', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'permiso', String(e)));
  }

  console.log('\nun adjunto grande del encargo');
  const grabacion = relleno(33 * 1024 * 1024 + 77, 5);
  let adjunto: sdk.GrandePreparado | null = null;
  {
    // Antes de pagar: se cifra una vez para saber el hash, sin subir nada.
    const fases: string[] = [];
    const antes = s3.objetos.size;
    adjunto = await sdk.prepararArchivoGrande(sdk.fuenteDeBlob(new Blob([grabacion as BlobPart])), para, (p) => fases.push(`${p.fase}:${p.hechos}`));
    check('prepararlo da su hash y su tamaño cifrado sin subir nada', /^0x[0-9a-f]{64}$/.test(adjunto.hash) && adjunto.size > grabacion.length && s3.objetos.size === antes);
    check('con el progreso hasta el final', fases.at(-1) === `preparando:${adjunto.size}`);

    // Después de pagar: lo sube quien paga, con la firma con que dejó el encargo.
    const delEncargo = { 'x-panal-address': cliente.address, 'x-panal-signature': await cliente.signMessage({ message: briefSignMessage(7n) }) };
    const r = await sdk.subirArchivoGrande({ base, taskId: 7n, para: 'adjunto', preparado: adjunto, cabeceras: () => delEncargo });
    check('al subirlo da el mismo hash que se anunció', r.hash === adjunto.hash && r.size === adjunto.size);
    check(
      'prepararlo otra vez da otro hash (claves nuevas): se sube el mismo preparado que se anunció',
      (await sdk.prepararArchivoGrande(sdk.fuenteDeBytes(grabacion), para)).hash !== adjunto.hash,
    );

    await sdk
      .subirArchivoGrande({ base: base.replace(AGENTE, '0x0000000000000000000000000000000000000000'), taskId: 7n, para: 'adjunto', preparado: adjunto, cabeceras: () => delEncargo })
      .then(() => check('en el tablón no se dejan adjuntos grandes', false))
      .catch((e: unknown) => check('en el tablón no se dejan adjuntos grandes', e instanceof sdk.ErrorDeArchivoGrande, String(e)));

    const ajena = { 'x-panal-address': persona.address, 'x-panal-signature': await persona.signMessage({ message: briefSignMessage(7n) }) };
    const otro = await sdk.prepararArchivoGrande(sdk.fuenteDeBytes(relleno(26 * 1024 * 1024, 9)), para);
    await sdk
      .subirArchivoGrande({ base, taskId: 7n, para: 'adjunto', preparado: otro, cabeceras: () => ajena })
      .then(() => check('quien trabaja no puede subir adjuntos del encargo', false))
      .catch((e: unknown) => check('quien trabaja no puede subir adjuntos del encargo', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'permiso'));

    // El archivo cambia entre prepararlo y subirlo: no se cierra la subida. Y
    // el trozo cambiado no llega a salir: se cifraría con el mismo nonce que el
    // de antes, y dos cifrados distintos con el mismo nonce dejan ver la mezcla
    // de los dos contenidos. Ni en el primer intento ni al reintentar.
    const cambiante = relleno(26 * 1024 * 1024, 13);
    const preparado = await sdk.prepararArchivoGrande(sdk.fuenteDeBytes(cambiante), para);
    cambiante[20 * 1024 * 1024]! ^= 1;
    const partesQueSalen: Buffer[] = [];
    const espia: typeof fetch = async (url, init) => {
      if (init?.method === 'PUT') partesQueSalen.push(Buffer.from(init.body as Uint8Array));
      return fetch(url, init);
    };
    for (const vuelta of ['', ' (y al reintentar)']) {
      await sdk
        .subirArchivoGrande({ base, taskId: 7n, para: 'adjunto', preparado, cabeceras: () => delEncargo, fetchImpl: espia })
        .then(() => check(`si el archivo cambió desde que se eligió, no se sube${vuelta}`, false))
        .catch((e: unknown) => check(`si el archivo cambió desde que se eligió, no se sube${vuelta}`, e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'cambiado', String(e)));
    }
    check(
      'el trozo cambiado nunca sale: solo la parte de antes, idéntica las dos veces',
      partesQueSalen.length === 2 && partesQueSalen[0]!.length === 16 * 1024 * 1024 && partesQueSalen[0]!.equals(partesQueSalen[1]!),
      `${partesQueSalen.length} partes`,
    );
    {
      // Lo mismo en el cifrado, sin red: el trozo cambiado no se da.
      const plano = relleno(3 * 1024 * 1024, 17);
      const c = new sdk.CifradoPorTrozos(sdk.fuenteDeBytes(plano), para);
      const primera = await c.leer(c.size);
      c.reiniciar();
      const igual = await c.leer(c.size);
      c.reiniciar();
      plano[2 * 1024 * 1024 + 5]! ^= 1;
      const dados: number[] = [];
      let error: unknown = null;
      try {
        for (;;) {
          const b = await c.leer(64 * 1024);
          if (b.length === 0) break;
          dados.push(b.length);
        }
      } catch (e) {
        error = e;
      }
      const salieron = dados.reduce((x, y) => x + y, 0);
      check('reiniciar con el mismo archivo da exactamente los mismos bytes', Buffer.from(primera).equals(Buffer.from(igual)));
      check(
        'con un trozo cambiado, ArchivoCambiado antes de dar uno solo de sus bytes',
        error instanceof sdk.ArchivoCambiado && salieron <= sdk.largoDeCabecera(primera)! + 2 * (sdk.TROZO_CIFRADO + 16),
        `${salieron} bytes, ${String(error)}`,
      );
    }
    check('y no queda apuntado en el encargo', (store.leer(AGENTE, 7n)?.grandes ?? []).filter((g) => g.para === 'adjunto').length === 1);
    check('la subida a medias se cancela y deja de ocupar sitio', store.subidas().some((x) => x.estado === 'mal' && x.error === 'cancelada'));

    // Lo bajan las dos partes, con sus firmas de siempre.
    const u = await sdk.urlDeArchivoGrande({ base, taskId: 7n, hash: adjunto.hash, para: 'adjunto', cabeceras: () => firma(persona, (e) => encargoSignMessage(7n, e)) });
    const piezas: Uint8Array[] = [];
    await sdk.bajarArchivoGrande({ url: u.url, hash: adjunto.hash, size: u.size, yo: persona.address, secreta: kp.secreta, guardar: (p) => void piezas.push(p) });
    check('quien trabaja lo baja con la firma de leer el encargo y lo abre', Buffer.concat(piezas).equals(Buffer.from(grabacion)));
    const u2 = await sdk.urlDeArchivoGrande({ base, taskId: 7n, hash: adjunto.hash, para: 'adjunto', cabeceras: () => firma(cliente, (e) => resultSignMessageConCaducidad(7n, e)) });
    check('quien pagó también puede pedirlo', u2.size === adjunto.size);
    await sdk
      .urlDeArchivoGrande({ base, taskId: 7n, hash: adjunto.hash, para: 'adjunto', cabeceras: () => firma(intruso, (e) => encargoSignMessage(7n, e)) })
      .then(() => check('un tercero no', false))
      .catch((e: unknown) => check('un tercero no', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'permiso'));
    await sdk
      .urlDeArchivoGrande({ base, taskId: 7n, hash: adjunto.hash, para: 'entrega', cabeceras: () => firma(persona, (e) => encargoSignMessage(7n, e)) })
      .then(() => check('un adjunto no sale pidiéndolo como entrega', false))
      .catch((e: unknown) => check('un adjunto no sale pidiéndolo como entrega', e instanceof sdk.ErrorDeArchivoGrande));

    // Cada lado con su cupo: cuatro adjuntos más llenan el encargo, no la entrega.
    for (let i = 0; i < 4; i++) {
      const p = await sdk.prepararArchivoGrande(sdk.fuenteDeBytes(relleno(25 * 1024 * 1024, 20 + i)), para);
      await sdk.subirArchivoGrande({ base, taskId: 7n, para: 'adjunto', preparado: p, cabeceras: () => delEncargo });
    }
    const sexto = await sdk.prepararArchivoGrande(sdk.fuenteDeBytes(relleno(25 * 1024 * 1024, 30)), para);
    await sdk
      .subirArchivoGrande({ base, taskId: 7n, para: 'adjunto', preparado: sexto, cabeceras: () => delEncargo })
      .then(() => check('el sexto adjunto grande no cabe', false))
      .catch((e: unknown) => check('el sexto adjunto grande no cabe', e instanceof sdk.ErrorDeArchivoGrande && e.codigo === 'demasiados'));
    const entregaMas = await sdk.subirArchivoGrande({
      base,
      taskId: 7n,
      para: 'entrega',
      archivo: sdk.fuenteDeBytes(relleno(25 * 1024 * 1024, 40)),
      destinatarios: para,
      cabeceras: () => firma(persona, (e) => entregaSignMessage(7n, e)),
    });
    check('pero la entrega sigue teniendo sitio', /^0x[0-9a-f]{64}$/.test(entregaMas.hash));
  }

  console.log('\nun juez en disputa');
  {
    TAREAS['7'] = tarea(TaskStatus.Disputed);
    const credJuez = await firma(juez, (e) => disputaSignMessage(7n, e));
    const exp = (await (await fetch(`${base}/dispute/7`, { headers: credJuez })).json()) as { grandes: { hash: string; size: number; para: string }[] };
    check('el expediente lista el grande de la entrega', exp.grandes.some((g) => g.hash === subida!.hash && g.para === 'entrega'));
    check('y los adjuntos grandes del encargo', exp.grandes.filter((g) => g.para === 'adjunto').length === 5 && exp.grandes.some((g) => g.hash === adjunto!.hash));
    const delAdjunto = (await (await fetch(`${base}/dispute/7/grande/${adjunto!.hash}`, { headers: credJuez })).json()) as { url?: string };
    check('el juez puede pedir también un adjunto grande', typeof delAdjunto.url === 'string');
    const { url } = (await (await fetch(`${base}/dispute/7/grande/${subida!.hash}`, { headers: credJuez })).json()) as { url: string };
    // El cliente le da acceso leyendo solo la cabecera.
    const antes = s3.objetos.size;
    const cabecera = await sdk.cabeceraDeArchivoGrande(url);
    check('la cabecera se lee con Range, sin bajar el archivo', cabecera.length < 4096 && s3.objetos.size === antes);
    const acceso = sdk.concederAccesoAArchivo(subida!.hash, cabecera, cliente.address, kc.secreta, { cuenta: juez.address, clave: kj.publica });
    check('con ella el cliente da acceso al juez', sdk.puedeAbrirArchivo(subida!.hash, cabecera, juez.address, [acceso]));
    const piezas: Uint8Array[] = [];
    await sdk.bajarArchivoGrande({ url, hash: subida!.hash, size: subida!.size, yo: juez.address, secreta: kj.secreta, accesos: [acceso], guardar: (p) => void piezas.push(p) });
    check('y el juez lo abre', Buffer.concat(piezas).equals(Buffer.from(plano)));
  }

  server.close();
  await s3.cerrar();
  console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
