/**
 * Test LOCAL de los archivos grandes del buzón (más de 25 MB, en R2) — sin RPC
 * ni R2 de verdad: con un S3 de mentira que comprueba las firmas
 * (`s3-de-prueba.ts`).
 *
 * Lo que tiene que quedar demostrado:
 *   - las firmas S3 son las de AWS (sus ejemplos publicados);
 *   - sube solo quien puede (quien trabaja para la entrega), con su firma, en
 *     un encargo vivo, y dentro de los cupos; en la conversación ya no se
 *     sube ninguno, pero los que mandó el APK 2.45.0 se siguen bajando;
 *   - cada parte mide lo autorizado, o R2 la rechaza;
 *   - el buzón solo apunta lo que llegó entero, cifrado por trozos y con el
 *     hash anunciado; lo demás lo borra;
 *   - bajan las partes (y los jueces en disputa), nadie más;
 *   - lo caducado se borra también en R2.
 *
 * Uso:  npx tsx scripts/test-grandes.ts   (exit 0 si todo pasa)
 */

import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, keccak256, toBytes, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  conversacionSignMessage,
  createBuzonServer,
  disputaSignMessage,
  encargoSignMessage,
  entregaSignMessage,
  resultSignMessageConCaducidad,
} from '../src/buzon.js';
import { BuzonStore } from '../src/buzon-store.js';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../src/chain.js';
import { MAX_GRANDE_CIFRADO, PARTE, TROZO, hashPorTrozosDe, pareceCifradoPorTrozos, partesDe } from '../src/grandes.js';
import { almacenR2, cabecerasFirmadas, urlFirmada } from '../src/r2.js';
import { arrancarS3DePrueba } from './s3-de-prueba.js';

const cliente = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const persona = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const intruso = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const juez = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
const AGENTE = persona.address;

function tarea(status: TaskStatus): Task {
  return {
    client: cliente.address,
    worker: AGENTE,
    amount: 10n ** 18n,
    taskHash: keccak256(toBytes('el encargo')),
    resultHash: ('0x' + '00'.repeat(32)) as Hex,
    deadline: 1_900_000_000n,
    createdAt: 1_899_000_000n,
    status,
    currency: NATIVE_CURRENCY,
  };
}
/** #1 abierta, #2 en disputa, #3 cancelada; las demás abiertas, para los cupos. */
const TAREAS: Record<string, Task> = {
  '1': tarea(TaskStatus.Open),
  '2': tarea(TaskStatus.Disputed),
  '3': tarea(TaskStatus.Cancelled),
  '4': tarea(TaskStatus.Open),
  '5': tarea(TaskStatus.Open),
  '6': tarea(TaskStatus.Open),
  '7': tarea(TaskStatus.Open),
  '8': tarea(TaskStatus.Open),
  '9': tarea(TaskStatus.Open),
};

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = '') => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

/**
 * Algo con la FORMA de un archivo cifrado por trozos (marca, cabecera, trozos
 * con su etiqueta) y bytes al azar dentro. El buzón no puede abrirlo, así que
 * para él es igual que uno de verdad; el de verdad lo prueba el SDK.
 */
function cifradoFalso(plano: number): Buffer {
  const cab = Buffer.from(
    JSON.stringify({ v: 'panal-cifrado-2', e: 'AAAA', n: 'AAAA', para: [{ a: persona.address.toLowerCase(), n: 'AA', k: 'AA' }], t: TROZO }),
  );
  const trozos = Math.max(1, Math.ceil(plano / TROZO));
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(cab.length);
  return Buffer.concat([Buffer.from('panal-cifrado-2\n'), largo, cab, randomBytes(plano + trozos * 16)]);
}

async function* pedazos(b: Buffer, paso = 65_536): AsyncIterable<Uint8Array> {
  for (let i = 0; i < b.length; i += paso) yield b.subarray(i, i + paso);
}

const sello = () => Math.floor(Date.now() / 1000) + 600;
const cabeceras = (address: string, signature: string, expira: number) => ({
  'x-panal-address': address,
  'x-panal-signature': signature,
  'x-panal-expira': String(expira),
});
type Cuenta = typeof cliente;
const credDeEntrega = async (q: Cuenta, id: bigint) => {
  const e = sello();
  return cabeceras(q.address, await q.signMessage({ message: entregaSignMessage(id, e) }), e);
};
const credDeConversacion = async (q: Cuenta, id: bigint) => {
  const e = sello();
  return cabeceras(q.address, await q.signMessage({ message: conversacionSignMessage(id, e) }), e);
};
const credDeResultado = async (q: Cuenta, id: bigint) => {
  const e = sello();
  return cabeceras(q.address, await q.signMessage({ message: resultSignMessageConCaducidad(id, e) }), e);
};
const credDeEncargo = async (q: Cuenta, id: bigint) => {
  const e = sello();
  return cabeceras(q.address, await q.signMessage({ message: encargoSignMessage(id, e) }), e);
};

async function main() {
  console.log('\nlas firmas S3 son las de AWS');
  {
    const cfg = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' };
    const cuando = new Date('2013-05-24T00:00:00Z');
    const u = urlFirmada(cfg, { method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt' }, 86400, cuando);
    check('URL firmada: el ejemplo de la documentación de AWS', u.endsWith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'));
    const h = cabecerasFirmadas(cfg, { method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { range: 'bytes=0-9' } }, null, cuando);
    check('cabecera Authorization: el ejemplo de AWS', h.authorization.endsWith('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'));
  }

  console.log('\nel hash por trozos y la forma');
  {
    const b = randomBytes(2 * TROZO + 5);
    const lista = [Buffer.from('panal-trozos-1')];
    for (let i = 0; i < 3; i++) lista.push(createHash('sha256').update(b.subarray(i * TROZO, (i + 1) * TROZO)).digest());
    const r = await hashPorTrozosDe(pedazos(b, 77_777));
    check('keccak256 de la marca y el sha256 de cada MiB', r.hash === keccak256(Buffer.concat(lista)) && r.size === b.length);
    check('un archivo vacío es un pedazo vacío', (await hashPorTrozosDe(pedazos(Buffer.alloc(0)))).hash === keccak256(Buffer.concat([Buffer.from('panal-trozos-1'), createHash('sha256').digest()])));
    for (const n of [0, 1, TROZO, TROZO + 1, 3 * TROZO - 1]) {
      const f = cifradoFalso(n);
      check(`la forma de uno cifrado por trozos de ${n} B se reconoce`, pareceCifradoPorTrozos(f.subarray(0, 300_000), f.length));
    }
    const f = cifradoFalso(TROZO);
    check('uno cortado a media etiqueta no', !pareceCifradoPorTrozos(f.subarray(0, 300_000), f.length - TROZO - 10));
    check('uno en claro no', !pareceCifradoPorTrozos(Buffer.from('%PDF-1.7 hola'), 5_000_000));
    check('uno de la v1 no', !pareceCifradoPorTrozos(Buffer.concat([Buffer.from('panal-cifrado-1\n'), f.subarray(16, 300_000)]), f.length));
    check('las partes: 16 MiB y el resto', JSON.stringify(partesDe(PARTE * 2 + 5)) === JSON.stringify([PARTE, PARTE, 5]) && partesDe(10).length === 1);
  }

  const s3 = await arrancarS3DePrueba();
  const dirStore = mkdtempSync(join(tmpdir(), 'panal-grandes-test-'));
  const store = new BuzonStore(dirStore);
  const almacen = almacenR2(s3.cfg);
  const crear = (topeTotalBytes: number, conR2 = true) =>
    createBuzonServer({
      store,
      ...(conR2 ? { grandes: { almacen, topeTotalBytes } } : {}),
      fetchTask: async (taskId) => {
        const t = TAREAS[taskId.toString()];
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
  const servidores = [crear(10 * 1024 ** 3), crear(10 * 1024 ** 3, false)];
  const bases: string[] = [];
  for (const s of servidores) {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const d = s.address();
    if (!d || typeof d === 'string') throw new Error('sin puerto');
    bases.push(`http://127.0.0.1:${d.port}/buzon/${AGENTE}`);
  }
  const [base, sinR2] = bases as [string, string];

  // El buzón limita peticiones por IP: cada una lleva la suya.
  let ip = 0;
  const pedir = (url: string, init: RequestInit = {}) =>
    fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), 'x-forwarded-for': `198.51.100.${++ip % 250}` } });

  const empezar = async (id: bigint, cred: Record<string, string>, cuerpo: unknown) =>
    pedir(`${base}/grande/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...cred }, body: JSON.stringify(cuerpo) });

  /** Sube un archivo entero como lo haría la web: empezar, partes, terminar, esperar. */
  const subirEntero = async (id: bigint, para: 'entrega' | 'conversacion', bytes: Buffer, cred: () => Promise<Record<string, string>>, hashAnunciado?: string) => {
    const r = await empezar(id, await cred(), { para, size: bytes.length });
    if (r.status !== 200) return { status: r.status, cuerpo: await r.json() };
    const { subida, partes } = (await r.json()) as { subida: string; partes: { n: number; largo: number; url: string }[] };
    const etags: { n: number; etag: string }[] = [];
    let desde = 0;
    for (const p of partes) {
      const put = await fetch(p.url, { method: 'PUT', body: bytes.subarray(desde, desde + p.largo) });
      desde += p.largo;
      etags.push({ n: p.n, etag: put.headers.get('etag') ?? '' });
    }
    const hash = hashAnunciado ?? (await hashPorTrozosDe(pedazos(bytes))).hash;
    const fin = await pedir(`${base}/grande/${id}/${subida}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await cred()) },
      body: JSON.stringify({ partes: etags, hash }),
    });
    let estado = (await fin.json()) as { estado: string; hash?: string; error?: string };
    for (let i = 0; i < 100 && estado.estado === 'comprobando'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      estado = (await (await pedir(`${base}/grande/${id}/${subida}`, { headers: await cred() })).json()) as typeof estado;
    }
    return { status: fin.status, cuerpo: estado, subida, hash };
  };

  console.log('\nsubir una entrega grande');
  const archivo = cifradoFalso(PARTE + 3 * TROZO + 123); // dos partes
  const credPersonaEntrega = () => credDeEntrega(persona, 1n);
  {
    const r = await empezar(1n, await credDeEntrega(cliente, 1n), { para: 'entrega', size: archivo.length });
    check('el cliente no sube a la entrega (403)', r.status === 403);
    const r2 = await empezar(1n, await credDeEntrega(intruso, 1n), { para: 'entrega', size: archivo.length });
    check('un tercero tampoco', r2.status === 403);
    const r3 = await empezar(1n, await credDeConversacion(persona, 1n), { para: 'entrega', size: archivo.length });
    check('ni quien trabaja con la firma de la conversación', r3.status === 403);
    const r4 = await empezar(1n, await credPersonaEntrega(), { para: 'entrega', size: MAX_GRANDE_CIFRADO + 1 });
    check('más de 300 MB no (413)', r4.status === 413);
    const r5 = await empezar(1n, await credPersonaEntrega(), { para: 'otra', size: 10 });
    check('un `para` desconocido no (400)', r5.status === 400);
    const r6 = await empezar(3n, await credDeEntrega(persona, 3n), { para: 'entrega', size: 10 });
    check('en un encargo cancelado no (409)', r6.status === 409);
    const r7 = await pedir(`${sinR2}/grande/1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await credPersonaEntrega()) },
      body: JSON.stringify({ para: 'entrega', size: 10 }),
    });
    check('sin R2 configurado, 503 y nada más cambia', r7.status === 503);

    // Una parte de otro tamaño que el autorizado: R2 la rechaza.
    const e = await empezar(1n, await credPersonaEntrega(), { para: 'entrega', size: archivo.length });
    const { partes } = (await e.json()) as { partes: { n: number; largo: number; url: string }[] };
    check('da una URL por parte, de 16 MiB y el resto', partes.length === 2 && partes[0]!.largo === PARTE && partes[1]!.largo === archivo.length - PARTE);
    const corta = await fetch(partes[0]!.url, { method: 'PUT', body: archivo.subarray(0, PARTE - 1) });
    check('una parte más corta que la firmada no entra en R2', corta.status === 403);
    const otraUrl = partes[0]!.url.replace('partNumber=1', 'partNumber=2');
    check('ni una URL cambiada', (await fetch(otraUrl, { method: 'PUT', body: archivo.subarray(0, PARTE) })).status === 403);

    const ok = await subirEntero(1n, 'entrega', archivo, credPersonaEntrega);
    check('subida entera: 202 y luego «lista»', ok.status === 202 && ok.cuerpo.estado === 'lista' && ok.cuerpo.hash === ok.hash, JSON.stringify(ok));
    check('en R2 está el archivo entero', [...s3.objetos.values()].some((o) => o.equals(archivo)));
    const enStore = store.leerGrande(AGENTE, 1n, ok.hash!, 'entrega');
    check('y apuntado en el encargo, con su clave de R2 elegida por el buzón', !!enStore && enStore.clave.startsWith(`g/${AGENTE.toLowerCase()}/1/`) && enStore.size === archivo.length);

    const otro = await pedir(`${base}/grande/1/${ok.subida}`, { headers: await credDeEntrega(cliente, 1n) });
    check('otra cuenta no ve cómo va una subida ajena', otro.status === 403);
    const repetir = await pedir(`${base}/grande/1/${ok.subida}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await credPersonaEntrega()) },
      body: JSON.stringify({ partes: [], hash: ok.hash }),
    });
    check('terminarla otra vez solo dice cómo quedó', repetir.status === 200 && ((await repetir.json()) as { estado: string }).estado === 'lista');

    console.log('\nbajarla');
    const pideUrl = async (cred: Record<string, string>, id = 1n, hash = ok.hash!) =>
      pedir(`${base}/grande/${id}/${hash}?para=entrega`, { headers: cred });
    const rc = await pideUrl(await credDeResultado(cliente, 1n));
    const { url, size } = (await rc.json()) as { url: string; size: number };
    check('el cliente pide la URL con su firma de leer la entrega', rc.status === 200 && size === archivo.length);
    const bajada = await fetch(url);
    const bytes = Buffer.from(await bajada.arrayBuffer());
    check('y baja de R2 lo mismo que se subió', bajada.status === 200 && bytes.equals(archivo));
    check('como archivo, no para abrirlo en el navegador', /attachment/.test(bajada.headers.get('content-disposition') ?? ''));
    check('quien trabaja también, con su firma de leer el encargo', (await pideUrl(await credDeEncargo(persona, 1n))).status === 200);
    check('un tercero no', (await pideUrl(await credDeResultado(intruso, 1n))).status === 403);
    check('ni el cliente con la firma de otro encargo', (await pideUrl(await credDeResultado(cliente, 4n))).status === 403);
    check('un hash que no está: 404', (await pideUrl(await credDeResultado(cliente, 1n), 1n, `0x${'ab'.repeat(32)}`)).status === 404);
    check('ni como archivo de la conversación', (await pedir(`${base}/grande/1/${ok.hash}?para=conversacion`, { headers: await credDeConversacion(cliente, 1n) })).status === 404);
  }

  console.log('\nlo que no es lo anunciado se borra');
  {
    const antes = s3.objetos.size;
    const mal = await subirEntero(4n, 'entrega', cifradoFalso(TROZO), () => credDeEntrega(persona, 4n), `0x${'cd'.repeat(32)}`);
    check('con otro hash: «mal» y fuera de R2', mal.cuerpo.estado === 'mal' && mal.cuerpo.error === 'hash' && s3.objetos.size === antes, JSON.stringify(mal.cuerpo));
    const claro = await subirEntero(4n, 'entrega', randomBytes(3 * TROZO), () => credDeEntrega(persona, 4n));
    check('en claro: «mal» (solo se guarda lo cifrado)', claro.cuerpo.estado === 'mal' && claro.cuerpo.error === 'not encrypted' && s3.objetos.size === antes);
    check('y ninguno queda apuntado', (store.leer(AGENTE, 4n)?.grandes ?? []).length === 0);
    const sinPartes = await empezar(4n, await credDeEntrega(persona, 4n), { para: 'entrega', size: 100 });
    const { subida } = (await sinPartes.json()) as { subida: string };
    const malas = await pedir(`${base}/grande/4/${subida}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await credDeEntrega(persona, 4n)) },
      body: JSON.stringify({ partes: [{ n: 2, etag: 'x' }], hash: `0x${'11'.repeat(32)}` }),
    });
    check('terminar con las partes mal contadas: 400', malas.status === 400);
  }

  console.log('\nla conversación');
  {
    // La conversación no se ancla ni la ven los jueces: lo que cuenta como
    // prueba va en el encargo o en la entrega, que admiten hasta 300 MB.
    const doc = cifradoFalso(2 * TROZO + 9);
    const nuevo = await empezar(1n, await credDeConversacion(cliente, 1n), { para: 'conversacion', size: doc.length });
    check('un grande nuevo en la conversación: 403', nuevo.status === 403);
    // Uno que mandó el APK 2.45.0, cuando se admitían: se sigue pudiendo bajar.
    const r = { hash: `0x${createHash('sha256').update(doc).digest('hex')}` };
    store.guardarGrande(AGENTE, 1n, { hash: r.hash, size: doc.length, para: 'conversacion', de: 'cliente', clave: `grandes/viejo/${r.hash.slice(2)}`, ts: Date.now() });
    const msg = await pedir(`${base}/conversacion/1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'el vídeo en bruto', archivos: [{ hash: r.hash }], ...(await (async () => {
        const e = sello();
        return { address: cliente.address, signature: await cliente.signMessage({ message: conversacionSignMessage(1n, e) }), expira: e };
      })()) }),
    });
    check('y un mensaje lo nombra', msg.status === 200);
    const leidos = (await (await pedir(`${base}/conversacion/1`, { headers: await credDeConversacion(persona, 1n) })).json()) as {
      mensajes: { archivos?: { hash: string; grande?: boolean; size: number }[] }[];
    };
    const a = leidos.mensajes.at(-1)?.archivos?.[0];
    check('quien trabaja lo ve marcado como grande', a?.hash === r.hash && a?.grande === true && a.size === doc.length);
    const u = await pedir(`${base}/grande/1/${r.hash}?para=conversacion`, { headers: await credDeConversacion(persona, 1n) });
    check('y pide su URL con la firma de la conversación', u.status === 200);
    check('un tercero no', (await pedir(`${base}/grande/1/${r.hash}?para=conversacion`, { headers: await credDeConversacion(intruso, 1n) })).status === 403);
    const ajeno = await pedir(`${base}/conversacion/1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'mira', archivos: [{ hash: `0x${'ef'.repeat(32)}` }], ...(await (async () => {
        const e = sello();
        return { address: cliente.address, signature: await cliente.signMessage({ message: conversacionSignMessage(1n, e) }), expira: e };
      })()) }),
    });
    check('un mensaje no puede nombrar uno que no se subió', ajeno.status === 409);
  }

  console.log('\nlos jueces, en disputa');
  {
    const disputado = cifradoFalso(TROZO + 1);
    // Se sube mientras el encargo estaba abierto y luego se disputa.
    TAREAS['2'] = tarea(TaskStatus.Open);
    const r = await subirEntero(2n, 'entrega', disputado, () => credDeEntrega(persona, 2n));
    TAREAS['2'] = tarea(TaskStatus.Disputed);
    const e = sello();
    const credJuez = cabeceras(juez.address, await juez.signMessage({ message: disputaSignMessage(2n, e) }), e);
    const exp = (await (await pedir(`${base}/dispute/2`, { headers: credJuez })).json()) as { grandes?: { hash: string; size: number }[] };
    check('el expediente de la disputa lista los grandes de la entrega', exp.grandes?.[0]?.hash === r.hash && exp.grandes[0].size === disputado.length);
    const u = await pedir(`${base}/dispute/2/grande/${r.hash}`, { headers: credJuez });
    const { url } = (await u.json()) as { url: string };
    check('y un juez lo baja', u.status === 200 && Buffer.from(await (await fetch(url)).arrayBuffer()).equals(disputado));
    const e2 = sello();
    const credIntruso = cabeceras(intruso.address, await intruso.signMessage({ message: disputaSignMessage(2n, e2) }), e2);
    check('quien no es juez, no', (await pedir(`${base}/dispute/2/grande/${r.hash}`, { headers: credIntruso })).status === 403);
    const e3 = sello();
    const credJuez1 = cabeceras(juez.address, await juez.signMessage({ message: disputaSignMessage(1n, e3) }), e3);
    check('y en un encargo sin disputa tampoco', (await pedir(`${base}/dispute/1/grande/${r.hash}`, { headers: credJuez1 })).status === 409);
  }

  console.log('\nlos cupos');
  {
    const cred5 = () => credDeEntrega(persona, 5n);
    const grande = 300 * 1024 * 1024;
    const r1 = await empezar(5n, await cred5(), { para: 'entrega', size: grande });
    const r2 = await empezar(5n, await cred5(), { para: 'entrega', size: grande });
    const r3 = await empezar(5n, await cred5(), { para: 'entrega', size: grande });
    const r4 = await empezar(5n, await cred5(), { para: 'entrega', size: grande });
    check('tres de 300 MB caben en un encargo; la cuarta pasa de 1 GB (409)', r1.status === 200 && r2.status === 200 && r3.status === 200 && r4.status === 409);
    // La misma cuenta, en otros encargos, hasta que el cupo del día dice basta.
    let pedidos = 0;
    let primero429 = 0;
    for (const id of [6n, 7n, 8n, 9n]) {
      for (let i = 0; i < 3 && !primero429; i++) {
        const r = await empezar(id, await credDeEntrega(persona, id), { para: 'entrega', size: grande });
        if (r.status === 200) pedidos++;
        else if (r.status === 429) primero429 = pedidos + 1;
      }
    }
    // Ya llevaba ~30 MB y 900 MB: el tope de 3 GB deja siete de 300 MB más.
    check('y la misma cuenta no pasa de 3 GB al día (429)', primero429 > 0 && (pedidos + 3) * grande <= 3 * 1024 ** 3 && (pedidos + 4) * grande > 3 * 1024 ** 3, `${pedidos} antes del 429`);
    // Cancelar una devuelve su sitio del día: antes se quedaba gastado hasta medianoche.
    const abierta = store.subidas().find((x) => x.estado === 'subiendo' && x.size === grande && x.taskId === '6')!;
    const cancelar = async () =>
      pedir(`${base}/grande/6/${abierta.id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(await credDeEntrega(persona, 6n)) },
        body: JSON.stringify({ cancelar: true }),
      });
    const dos = await Promise.all([cancelar(), cancelar()]);
    check('cancelar una subida a medias', dos.every((r) => r.status === 200));
    const otraVez = await empezar(9n, await credDeEntrega(persona, 9n), { para: 'entrega', size: grande });
    const yOtra = await empezar(9n, await credDeEntrega(persona, 9n), { para: 'entrega', size: grande });
    check('devuelve su sitio del cupo del día, y una sola vez', otraVez.status === 200 && yOtra.status === 429, `${otraVez.status} ${yOtra.status}`);
    const ab = s3.subidas.size;
    check('las subidas sin terminar siguen abiertas en R2', ab >= 4);
    // Pasadas sus horas, la limpieza las aborta en R2.
    for (const s of store.subidas()) store.guardarSubida({ ...s, ts: s.ts - 7 * 3_600_000 });
    store.limpiar();
    const porBorrar = store.sacarPorBorrarEnR2();
    for (const x of porBorrar) await (x.subida ? almacen.abortar(x.clave, x.subida) : almacen.borrar(x.clave));
    check('pasadas seis horas, las sin terminar se abortan en R2', porBorrar.length >= 4 && s3.subidas.size === ab - porBorrar.filter((x) => x.subida).length);
  }

  console.log('\nel tope total');
  {
    const lleno = crear(1);
    await new Promise<void>((r) => lleno.listen(0, '127.0.0.1', r));
    const d = lleno.address();
    if (!d || typeof d === 'string') throw new Error('sin puerto');
    const r = await pedir(`http://127.0.0.1:${d.port}/buzon/${AGENTE}/grande/4`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await credDeEntrega(persona, 4n)) },
      body: JSON.stringify({ para: 'entrega', size: 10 }),
    });
    check('con el bucket en su tope, 507', r.status === 507);
    lleno.close();
  }

  console.log('\nla retención');
  {
    const enR2 = store.leerGrande(AGENTE, 1n, (store.leer(AGENTE, 1n)?.grandes ?? [])[0]!.hash)!;
    check('antes de caducar, el archivo está en R2', s3.objetos.has(enR2.clave));
    // El encargo #1, como si llevara 31 días sin tocarse.
    const viejo = (Date.now() - 31 * 86_400_000) / 1000;
    utimesSync(join(dirStore, AGENTE.toLowerCase(), '1.json'), viejo, viejo);
    store.limpiar();
    const lista = store.sacarPorBorrarEnR2();
    for (const x of lista) await almacen.borrar(x.clave);
    check('al caducar el encargo, sus grandes se borran en R2', lista.some((x) => x.clave === enR2.clave) && !s3.objetos.has(enR2.clave));
  }

  check('ninguna petición del buzón a R2 tuvo la firma mal', !s3.rechazos.some((r) => !r.startsWith('PUT')), s3.rechazos.join(', '));
  for (const s of servidores) s.close();
  await s3.cerrar();
  console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
