/**
 * Los encargos cifrados a un AGENTE desde la web: cuándo se cifra, cuándo no, y
 * qué pasa si alguien en medio esconde que se podía.
 *
 *   pnpm exec tsx scripts/test-cifrado-agentes-web.ts
 *
 * La clave se publica en un buzón de verdad (`bot/src/buzon.ts`), en el mismo
 * proceso; la ficha del agente la sirve la prueba. Lo que se vigila:
 *
 *   - se cifra solo si la ficha lo dice Y la clave vale;
 *   - quitar el aviso de la ficha, callar la clave, cambiarla por otra o tirar
 *     el buzón NUNCA acaba en «no cifra»: acaba en «no se pudo comprobar», que
 *     la página no paga sin preguntar;
 *   - un agente de antes del cifrado se contrata como siempre, sin avisos;
 *   - una wallet que firma distinto cada vez se descubre antes de pagar;
 *   - los archivos de una entrega cifrada se piden por su nombre opaco, y los de
 *     una disputa se abren aunque lleven dos capas.
 */
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { getAddress, keccak256, toBytes, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { appendAttachmentsManifest, attachmentFrom, cifrarArchivo, cifrarTexto, nombreEnBuzon, type Destinatario } from '@panal/sdk';
import { createBuzonServer } from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { BUZON_BASE, leerCapacidades } from '../src/lib/botEndpoint';
import { abrirBytes, claveYaVista, clavePublicaDe, firmaSiempreIgual, publicarMiClave, tengoMiClave } from '../src/lib/cifrado';
import { cifradoDeQuienTrabaja, decidirCifrado, yaAceptabaCifrado, type LoQueSeSabe } from '../src/lib/cifradoDeQuienTrabaja';
import { enLaCopiaDelBuzon } from '../src/lib/deliveredFiles';
import { bajarArchivoDePruebas, marcarAnclados, type PiezaLegible } from '../src/lib/pruebas';
import { firmaFijaConocida } from '../src/lib/wallets';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${String(detalle).slice(0, 300)}`}`);
  if (!ok) fallos++;
};
const cuentaNueva = () => privateKeyToAccount(generatePrivateKey());
const firmarCon = (c: ReturnType<typeof cuentaNueva>) => (m: string) => c.signMessage({ message: m });
const enc = (s: string) => new TextEncoder().encode(s);

/* ── el buzón de verdad, la ficha del agente y un localStorage ────────── */
const buzon = createBuzonServer({
  store: new BuzonStore(mkdtempSync(join(tmpdir(), 'panal-cifrado-agentes-'))),
  fetchTask: async () => {
    throw new Error('no hace falta');
  },
  fetchAgent: async () => {
    throw new Error('no hace falta');
  },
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
const raiz = `http://127.0.0.1:${(buzon.address() as AddressInfo).port}/buzon`;

let ficha: Record<string, unknown> | null = null;
const agenteHttp = createServer((_req, res) => {
  res.writeHead(ficha ? 200 : 502, { 'content-type': 'application/json' });
  res.end(JSON.stringify(ficha ?? {}));
});
await new Promise<void>((r) => agenteHttp.listen(0, '127.0.0.1', r));
const U = `http://127.0.0.1:${(agenteHttp.address() as AddressInfo).port}`;

const guardado = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => void guardado.set(k, v),
  removeItem: (k: string) => void guardado.delete(k),
  clear: () => guardado.clear(),
};

/** Quien está en medio, con las claves que sirve el buzón. */
let enMedio: 'nadie' | 'la calla' | 'pone otra' | 'lo tumba' = 'nadie';
const laOtra = cuentaNueva();
let suplente: Record<string, unknown> = {};
const archivos = new Map<string, Uint8Array>();
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  const deArchivo = /\/pruebas-archivo\/.*\/(0x[0-9a-f]{64})/.exec(u);
  if (deArchivo) return new Response(archivos.get(deArchivo[1]!) as BodyInit, { status: 200 });
  if (!u.startsWith(BUZON_BASE)) return fetchDeVerdad(url, init);
  if (u.endsWith('/clave') && (init?.method ?? 'GET') === 'GET') {
    if (enMedio === 'lo tumba') throw new TypeError('fetch failed');
    if (enMedio === 'la calla') return new Response('{}', { status: 404 });
    if (enMedio === 'pone otra') return new Response(JSON.stringify(suplente), { status: 200 });
  }
  return fetchDeVerdad(raiz + u.slice(BUZON_BASE.length), init);
}) as typeof fetch;

/** Lo que hace la página al abrir: lee la ficha y decide. */
const mirar = async (cuenta: Address) => {
  const caps = await leerCapacidades(U, 3_000, 'es');
  return cifradoDeQuienTrabaja({ cuenta, enBuzon: false, ...(caps.cifra === undefined ? {} : { anuncia: caps.cifra }) });
};
const FICHA = { name: 'Prueba', endpoints: { postAttachment: { path: '/upload/:taskId' } } };

try {
  console.log('\n─── la decisión, caso a caso ───');
  const clave = { cuenta: laOtra.address, clave: 'x' } as Destinatario;
  const base: LoQueSeSabe = { enBuzon: false, clave: null, publicada: false, yaLoVi: false };
  const casos: [string, Partial<LoQueSeSabe>, string][] = [
    ['agente que lo anuncia, con clave', { anuncia: true, clave, publicada: true }, 'si'],
    ['agente que lo anuncia, sin clave', { anuncia: true }, 'sinComprobar'],
    ['agente de antes, sin clave', { anuncia: false }, 'no'],
    ['agente de antes, con clave (para sus disputas)', { anuncia: false, clave, publicada: true }, 'no'],
    ['agente que lo anunciaba y ya no', { anuncia: false, clave, publicada: true, yaLoVi: true }, 'sinComprobar'],
    ['ficha sin leer, y tiene clave', { clave, publicada: true }, 'sinComprobar'],
    ['ficha sin leer, y el buzón no contesta', { publicada: null }, 'sinComprobar'],
    ['ficha sin leer, y el buzón dice que no tiene clave', {}, 'no'],
    ['persona con clave', { enBuzon: true, clave, publicada: true }, 'si'],
    ['persona sin clave', { enBuzon: true }, 'no'],
    ['persona, y el buzón no contesta', { enBuzon: true, publicada: null }, 'sinComprobar'],
    ['persona con una clave que no vale', { enBuzon: true, publicada: true }, 'sinComprobar'],
    ['persona que la tenía y ya no', { enBuzon: true, yaLoVi: true }, 'sinComprobar'],
  ];
  for (const [que, s, espera] of casos) {
    const sale = decidirCifrado({ ...base, ...s });
    check(`${que}: ${espera}`, sale === espera, sale);
  }

  console.log('\n─── un agente de verdad: su ficha y su clave ───');
  const agente = cuentaNueva();
  await publicarMiClave(agente.address, firmarCon(agente));
  ficha = { ...FICHA, encryptedJobs: true };
  // Lo que hace falta para el que pone otra: una clave firmada por SU wallet.
  await publicarMiClave(laOtra.address, firmarCon(laOtra));
  suplente = (await (await fetch(`${BUZON_BASE}/${laOtra.address}/clave`)).json()) as Record<string, unknown>;

  enMedio = 'la calla';
  check('la primera vez, sin clave a la vista: no se pudo comprobar', (await mirar(agente.address)).estado === 'sinComprobar');
  enMedio = 'nadie';
  check('mirar sin poder comprobar no deja nada recordado', !yaAceptabaCifrado(agente.address));
  const bien = await mirar(agente.address);
  check('con su ficha y su clave, se cifra para él', bien.estado === 'si' && bien.clave?.clave === (await clavePublicaDe(agente.address))?.clave, JSON.stringify(bien));
  check('y queda recordado que lo aceptaba', yaAceptabaCifrado(agente.address));

  enMedio = 'pone otra';
  const cambiada = await mirar(agente.address);
  check('si alguien pone la clave de otro, no se cifra para el otro ni se manda en claro', cambiada.estado === 'sinComprobar' && cambiada.clave === null, JSON.stringify(cambiada));
  enMedio = 'lo tumba';
  check('con el buzón caído, no se pudo comprobar', (await mirar(agente.address)).estado === 'sinComprobar');
  enMedio = 'nadie';
  ficha = { ...FICHA };
  const callado = await mirar(agente.address);
  check('si le quitan el aviso de la ficha, se nota', callado.estado === 'sinComprobar' && callado.clave === null, JSON.stringify(callado));
  ficha = { ...FICHA, encryptedJobs: 'true' };
  check('un aviso que no es `true` no cuenta como aviso', (await mirar(agente.address)).estado === 'sinComprobar');
  ficha = null;
  check('si no dejan leer la ficha, también', (await mirar(agente.address)).estado === 'sinComprobar');
  ficha = { ...FICHA, encryptedJobs: true };
  check('en cuanto vuelve a verse, se cifra otra vez', (await mirar(agente.address)).estado === 'si');

  const deAntes = cuentaNueva();
  ficha = { ...FICHA };
  check('un agente de antes del cifrado se contrata como siempre', (await mirar(deAntes.address)).estado === 'no');
  check('sin nada guardado, no hay clave que recordar', (await claveYaVista(deAntes.address)) === null);

  console.log('\n─── la clave que ya se vio, si el buzón la calla ───');
  {
    // Un agente con la poscuántica: la suya se guarda entera, con sus firmas.
    const { fijarFuenteDeSemillaPoscuantica } = await import('../src/lib/cifrado');
    const { nuevaSemillaPoscuantica } = await import('@panal/sdk');
    const pq = cuentaNueva();
    const semilla = nuevaSemillaPoscuantica();
    fijarFuenteDeSemillaPoscuantica(() => semilla);
    await publicarMiClave(pq.address, firmarCon(pq));
    fijarFuenteDeSemillaPoscuantica(null);
    ficha = { ...FICHA, encryptedJobs: true };
    const vista = await mirar(pq.address);
    enMedio = 'la calla';
    const luego = await mirar(pq.address);
    check('se cifra con la que ya se vio, también con la poscuántica', luego.estado === 'si' && !!luego.clave?.poscuantica && luego.clave.poscuantica === vista.clave?.poscuantica, JSON.stringify(luego).slice(0, 200));
    enMedio = 'nadie';
  }

  console.log('\n─── la wallet de quien paga ───');
  const normal = cuentaNueva();
  check('una wallet normal firma siempre igual', await firmaSiempreIgual(normal.address, firmarCon(normal)));
  const rara = cuentaNueva();
  let n = 0;
  const distinta = async (m: string) => `${await rara.signMessage({ message: `${m} ${n++}` })}` as Hex;
  check('una que firma distinto cada vez se descubre', !(await firmaSiempreIgual(rara.address, distinta)));
  check('y no deja una clave que mañana no se tendría', !tengoMiClave(rara.address));
  const wc = (name: unknown) => ({ id: 'walletConnect', name: 'WalletConnect', getProvider: async () => ({ session: { peer: { metadata: { name } } } }) });
  check('MetaMask, por su identificador, no se comprueba', await firmaFijaConocida({ id: 'io.metamask', name: 'MetaMask' }));
  check('ni Trust Wallet por WalletConnect', await firmaFijaConocida(wc('Trust Wallet')));
  check(
    'las demás, sí: una que no se conoce, una sin nombre, la genérica y ninguna',
    !(await firmaFijaConocida(wc('Binance Web3 Wallet'))) &&
      !(await firmaFijaConocida(wc(undefined))) &&
      !(await firmaFijaConocida({ id: 'injected', name: 'Injected' })) &&
      !(await firmaFijaConocida(null)),
  );

  console.log('\n─── los archivos de una entrega cifrada ───');
  const hash = keccak256(enc('un pdf'));
  const cerrado = { name: 'informe secreto.pdf', size: 6, hash, path: `/files/1000000025/${nombreEnBuzon(hash)}` };
  check('la copia del buzón se pide por su nombre opaco', enLaCopiaDelBuzon(cerrado, 1000000025n).path === `archivo/1000000025/${nombreEnBuzon(hash)}`, enLaCopiaDelBuzon(cerrado, 1000000025n).path);
  check(
    'y la de una entrega en claro, por el suyo',
    enLaCopiaDelBuzon({ ...cerrado, path: '/files/7/informe%20secreto.pdf' }, 7n).path === 'archivo/7/informe%20secreto.pdf',
  );
  check('un nombre opaco que no es el de ese archivo no cuela', enLaCopiaDelBuzon({ ...cerrado, path: '/files/7/cifrado-0000000000000000.bin' }, 7n).path === 'archivo/7/informe%20secreto.pdf');

  console.log('\n─── la disputa de un encargo cifrado ───');
  const juez = cuentaNueva();
  const paraJuez = (await publicarMiClave(juez.address, firmarCon(juez))).yo;
  // El archivo del encargo: cifrado al contratar (esos bytes son los anclados) y otra vez para el expediente.
  const anclado = new Uint8Array(cifrarArchivo(enc('cláusula primera'), [paraJuez]));
  const deFuera = new Uint8Array(cifrarArchivo(anclado, [paraJuez]));
  archivos.set(keccak256(deFuera), deFuera);
  const abrir = (b: Uint8Array) => abrirBytes(b, juez.address, firmarCon(juez));
  const cred = { expira: Math.floor(Date.now() / 1000) + 600, firma: '0x', address: juez.address } as never;
  const leido = await bajarArchivoDePruebas({ base: `${BUZON_BASE}/${agente.address}`, taskId: 1n, archivo: { hash: keccak256(deFuera) }, cred, accesos: [], abrir });
  check('el archivo con dos capas se abre entero', new TextDecoder().decode(leido) === 'cláusula primera');
  const unaCapa = new Uint8Array(cifrarArchivo(enc('una foto'), [paraJuez]));
  archivos.set(keccak256(unaCapa), unaCapa);
  const foto = await bajarArchivoDePruebas({ base: `${BUZON_BASE}/${agente.address}`, taskId: 1n, archivo: { hash: keccak256(unaCapa) }, cred, accesos: [], abrir });
  check('y el de una sola, como siempre', new TextDecoder().decode(foto) === 'una foto');

  const claro = appendAttachmentsManifest('traduce el contrato', [attachmentFrom('contrato.pdf', anclado)]);
  const sobre = cifrarTexto(claro, [paraJuez]);
  const pieza = (o: Partial<PiezaLegible>): PiezaLegible =>
    ({ tipo: 'mensaje', ancla: null, firmaOk: true, texto: '', archivos: [], ...o }) as PiezaLegible;
  const piezas = [
    pieza({ texto: 'hola' }),
    pieza({ tipo: 'encargo', ancla: 'coincide', texto: sobre, archivos: [{ hash: '0x1', name: 'contrato.pdf', size: 1, h: keccak256(anclado) }] }),
    pieza({ archivos: [{ hash: '0x2', name: 'otro.pdf', size: 1, h: keccak256(toBytes('otro')) }] }),
  ];
  const marcadas = marcarAnclados(piezas, { 1: claro });
  check('el archivo del encargo cifrado sale como anclado', marcadas[1]!.archivos[0]!.anclado === true);
  check('uno que el encargo no nombra, no', marcadas[2]!.archivos[0]!.anclado === false);
  check('sin haberlo podido abrir, no se da por anclado', marcarAnclados(piezas)[1]!.archivos[0]!.anclado === false);
  const falso = [pieza({ tipo: 'encargo', ancla: 'no-coincide', texto: sobre, archivos: piezas[1]!.archivos })];
  check('ni si el sobre no es el de la cadena', marcarAnclados(falso, { 0: claro })[0]!.archivos[0]!.anclado === false);
} catch (err) {
  check('la prueba llega al final', false, err instanceof Error ? err.stack : err);
}
buzon.close();
agenteHttp.close();
console.log(fallos === 0 ? '\n✅ Todo en orden' : `\n❌ ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
