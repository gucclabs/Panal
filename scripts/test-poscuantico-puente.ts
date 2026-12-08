/**
 * La web conectada a la app de Panal abre lo poscuántico, de punta a punta y
 * con ataques.
 *
 *   npx tsx --tsconfig movil/tsconfig.json scripts/test-poscuantico-puente.ts
 *
 * La web (`src/lib/cifrado.ts`, sin semilla) habla con la app por un proveedor
 * de WalletConnect de mentira que hace lo mismo que el de verdad del lado de la
 * app: lee el pedido con `describir` (movil/src/lib/puente.ts, el código de
 * verdad), y si quien usa la app acepta, lo abre con la semilla de sus 12
 * palabras (`abrirPartesConSemilla`). El buzón es el de verdad, en el mismo
 * proceso, y los archivos grandes salen de un servidor local con rangos.
 *
 * Lo que tiene que pasar:
 *   - la web abre un encargo, un archivo, un archivo grande y da acceso a un
 *     juez, todo cifrado con la poscuántica de la cuenta, pidiéndoselo a la app;
 *   - una sola petición (una confirmación) por lo que se abre junto, y lo ya
 *     abierto no se vuelve a pedir;
 *   - a la app solo le llegan partes (ni el texto ni nada que lo abra sin la
 *     semilla), y a la web solo vuelve la llave de cada sobre (ni la semilla
 *     ni la secreta poscuántica); nada de eso se escribe en el almacenamiento;
 *   - ataques: si se rechaza en la app, no se abre nada; una app vieja (sin el
 *     pedido) deja «ábrelo en la app»; una app que devuelve llaves falsas no
 *     consigue que la web enseñe nada; el puente bloquea pedidos para otra
 *     cuenta, demasiado grandes o con partes mal formadas, y una parte ajena o
 *     fabricada no saca nada que no se supiera.
 */
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { getAddress, type Address } from 'viem';
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts';
import {
  aBase64,
  cifrarArchivo,
  cifrarArchivoPorTrozos,
  cifrarTexto,
  abrirLlavesSelladas,
  abrirPartePoscuantica,
  clavePoscuanticaDeSemilla,
  descifrarTexto,
  nuevaClaveDeUnUso,
  sellarLlaves,
  esPoscuantico,
  partePoscuanticaDe,
  type Acceso,
  type PartePoscuantica,
} from '@panal/sdk';
import { createBuzonServer } from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { BUZON_BASE } from '../src/lib/botEndpoint';
import {
  abrirBytes,
  abrirTexto,
  clavePublicaDe,
  darAccesoA,
  faltaLaSemilla,
  comoDestinatarioAqui,
  destinatarioParaCifrar,
  fijarAbridorPoscuantico,
  fijarFuenteDeSemillaPoscuantica,
  miClave,
  miDestinatario,
  publicarMiClave,
} from '../src/lib/cifrado';
import { bajarGrande } from '../src/lib/archivosGrandes';
import { abridorDeLaApp, sabeAbrirPoscuantico, METODO_ABRIR_POSCUANTICO, type ProveedorQueAbre } from '../src/lib/abrirConLaApp';
import { describir, METODO_ABRIR_POSCUANTICO as METODO_DE_LA_APP } from '../movil/src/lib/puente';
import { abrirPartesConSemilla } from '../movil/src/lib/abrirParaLaWeb';
import { semillaDePalabras } from '../movil/src/lib/semillaDePalabras';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const motivo = async (f: () => Promise<unknown>): Promise<unknown> => {
  try {
    await f();
    return null;
  } catch (e) {
    return e;
  }
};

// Nada de lo que se abre puede acabar en el almacenamiento de la web.
const escrito: string[] = [];
const almacen = () => ({
  getItem: () => null,
  setItem: (k: string, v: string) => void escrito.push(`${k}=${v}`),
  removeItem: () => undefined,
});
(globalThis as Record<string, unknown>).localStorage = almacen();
(globalThis as Record<string, unknown>).sessionStorage = almacen();

const fraseMarta = generateMnemonic(english);
const marta = mnemonicToAccount(fraseMarta); // la que usa la app y la web con la misma wallet
const luis = mnemonicToAccount(generateMnemonic(english)); // otra persona con la app
const juez = mnemonicToAccount(generateMnemonic(english)); // un juez con la app
const semillaMarta = await semillaDePalabras(fraseMarta);
const semillas = new Map<string, Uint8Array>([
  [luis.address.toLowerCase(), new Uint8Array(64).fill(7)],
  [juez.address.toLowerCase(), new Uint8Array(64).fill(8)],
]);
const firmarCon = (c: typeof marta) => (m: string) => c.signMessage({ message: m });

/* ── la app de Marta, al otro lado de WalletConnect ─────────────────────── */

type Respuesta = 'acepta' | 'rechaza';
interface AppDeMentira extends ProveedorQueAbre {
  pedidos: { method: string; params: unknown }[];
  respuesta: Respuesta;
  /** Lo que contestó, tal como viajaría por WalletConnect. */
  respuestas: unknown[];
  /** Una app maliciosa o rota: en vez de abrir, devuelve esto. */
  trampa?: (partes: PartePoscuantica[], para: string) => unknown;
}
function appDe(cuenta: Address, semilla: Uint8Array, metodos: string[] = [METODO_ABRIR_POSCUANTICO]): AppDeMentira {
  const app: AppDeMentira = {
    pedidos: [],
    respuestas: [],
    respuesta: 'acepta',
    session: { namespaces: { eip155: { methods: ['personal_sign', ...metodos] } } },
    async request({ method, params }) {
      app.pedidos.push({ method, params });
      if (!app.session?.namespaces?.eip155?.methods?.includes(method)) throw Object.assign(new Error('Method not supported'), { code: 4200 });
      // Lo mismo que hace la app: leerlo con su política y, si pasa, enseñarlo en la hoja.
      const d = describir(method, params, cuenta);
      if (d.tipo === 'bloqueada') throw Object.assign(new Error(`La app de Panal no firma esto: ${d.motivo}`), { code: 4001 });
      if (d.tipo !== 'abrirPoscuantico') throw new Error('no es un pedido de abrir');
      if (app.respuesta === 'rechaza') throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
      if (app.trampa) return app.trampa(d.partes, d.para);
      const sellado = abrirPartesConSemilla(cuenta, d.partes, semilla, d.para);
      app.respuestas.push(sellado);
      return sellado;
    },
  };
  return app;
}

/* ── el buzón y un R2 de mentira con rangos ─────────────────────────────── */

const store = new BuzonStore(mkdtempSync(join(tmpdir(), 'panal-pq-puente-')));
const buzon = createBuzonServer({
  store,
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

let grande = new Uint8Array();
const r2 = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d+)?/.exec(req.headers.range ?? '');
  const desde = m ? Number(m[1]) : 0;
  const hasta = m && m[2] ? Math.min(Number(m[2]), grande.length - 1) : grande.length - 1;
  res.writeHead(m ? 206 : 200, { 'content-length': String(hasta - desde + 1), 'content-type': 'application/octet-stream' });
  res.end(Buffer.from(grande.subarray(desde, hasta + 1)));
});
await new Promise<void>((r) => r2.listen(0, '127.0.0.1', r));
const urlGrande = `http://127.0.0.1:${(r2.address() as AddressInfo).port}/grande.bin`;

const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) =>
  fetchDeVerdad(typeof url === 'string' && url.startsWith(BUZON_BASE) ? raiz + url.slice(BUZON_BASE.length) : url, init)) as typeof fetch;

try {
  console.log('\n─── en la app: Marta, Luis y el juez publican sus dos claves ───');
  fijarFuenteDeSemillaPoscuantica((c) => (c.toLowerCase() === marta.address.toLowerCase() ? semillaMarta : semillas.get(c.toLowerCase()) ?? null));
  for (const c of [marta, luis, juez]) await publicarMiClave(c.address, firmarCon(c));
  const deMarta = (await clavePublicaDe(marta.address))!;
  check('Marta tiene su poscuántica publicada', !!deMarta.poscuantica);

  // Luis le manda a Marta, desde la app, un encargo con un archivo y uno grande.
  const yoLuis = (await publicarMiClave(luis.address, firmarCon(luis))).yo;
  const para = [{ ...deMarta, cuenta: marta.address }, yoLuis];
  const encargo = cifrarTexto('Encargo secreto: auditoría del contrato 77', para);
  const archivo = cifrarArchivo(new TextEncoder().encode('contrato-77.pdf (bytes)'), para);
  const plano = new Uint8Array(1024 * 1024 * 2 + 333).map((_, i) => (i * 31) % 251);
  const g = await cifrarArchivoPorTrozos(plano, para);
  grande = g.bytes;
  check('todo va poscuántico entero (Luis y Marta lo tienen)', esPoscuantico(encargo) && esPoscuantico(archivo));

  console.log('\n─── en la web, Marta con la app conectada ───');
  fijarFuenteDeSemillaPoscuantica(null);
  const app = appDe(marta.address, semillaMarta);
  check('la web reconoce que la app sabe abrir lo poscuántico', sabeAbrirPoscuantico(app));
  check('y el nombre del pedido es el mismo en la web y en la app', METODO_ABRIR_POSCUANTICO === METODO_DE_LA_APP);
  fijarAbridorPoscuantico(abridorDeLaApp(app));

  const leido = await abrirTexto(encargo, marta.address, firmarCon(marta));
  check('la web abre el encargo pidiéndoselo a la app', leido.legible === 'Encargo secreto: auditoría del contrato 77');
  check('con una sola petición', app.pedidos.length === 1);
  const pedido = JSON.stringify(app.pedidos[0]);
  check('a la app solo le llega la parte: ni el texto ni nada que lo abra sin la semilla', !pedido.includes('auditoría') && !pedido.includes('"c":'));
  await abrirTexto(encargo, marta.address, firmarCon(marta));
  check('lo ya abierto no se vuelve a pedir', app.pedidos.length === 1);

  const bytes = await abrirBytes(archivo, marta.address, firmarCon(marta));
  check('abre el archivo', new TextDecoder().decode(bytes) === 'contrato-77.pdf (bytes)' && app.pedidos.length === 2);

  const clave = await miClave(marta.address, firmarCon(marta));
  const blob = await bajarGrande({ url: urlGrande, archivo: { name: 'g.bin', size: g.bytes.length, hash: g.hash }, yo: marta.address, secreta: clave });
  const bajado = new Uint8Array(await blob.arrayBuffer());
  check('abre el archivo grande, a trozos, pidiendo solo su cabecera', Buffer.compare(Buffer.from(bajado), Buffer.from(plano)) === 0 && app.pedidos.length === 3);

  // Marta da acceso al juez desde la web: hay que re-envolver la llave del encargo.
  const accesos: Acceso[] = [];
  const destJuez = (await clavePublicaDe(juez.address))!;
  const origDarAccesos = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (typeof url === 'string' && url.includes('/access/')) {
      accesos.push(...(JSON.parse(String(init?.body)) as { accesos: Acceso[] }).accesos);
      return new Response('{"ok":true}', { status: 200 });
    }
    return origDarAccesos(url, init);
  }) as typeof fetch;
  const nuevoEncargo = cifrarTexto('Otro encargo, para el juez', para);
  const dados = await darAccesoA({ base: `${BUZON_BASE}/${luis.address}`, id: 1n, objetos: [nuevoEncargo], accesos: [], para: [destJuez], cuenta: marta.address, firmar: firmarCon(marta) });
  globalThis.fetch = origDarAccesos;
  check('da acceso al juez desde la web (la app abre la llave, la web la envuelve para él)', dados === 1 && typeof accesos[0]?.x === 'string');
  fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
  check('y el juez lo abre en su app', (await abrirTexto(nuevoEncargo, juez.address, firmarCon(juez), accesos)).legible === 'Otro encargo, para el juez');
  fijarFuenteDeSemillaPoscuantica(null);

  // Varias cosas a la vez: una sola confirmación.
  const tres = [0, 1, 2].map((i) => cifrarTexto(`lote ${i}`, para));
  const antes = app.pedidos.length;
  const { pedirPartesALaApp } = await import('../src/lib/cifrado');
  await pedirPartesALaApp(marta.address, tres);
  check('tres sobres de una vez: una sola petición con las tres partes', app.pedidos.length === antes + 1 && ((app.pedidos.at(-1)!.params as [{ partes: unknown[] }])[0].partes.length === 3));
  const abiertos = await Promise.all(tres.map((t) => abrirTexto(t, marta.address, firmarCon(marta))));
  check('y después se abren sin pedir más', abiertos.every((r, i) => r.legible === `lote ${i}`) && app.pedidos.length === antes + 1);

  // Lo que la web cifra PARA MARTA también es poscuántico (decidido el 4-dic):
  // la web no tiene la semilla, pero la app conectada lo abre.
  const yoWeb = await miDestinatario(marta.address, firmarCon(marta), deMarta);
  check('con la app conectada, la parte de Marta lleva su poscuántica publicada', yoWeb.poscuantica === deMarta.poscuantica);
  check('también al publicar su clave desde la web', (await publicarMiClave(marta.address, firmarCon(marta))).yo.poscuantica === deMarta.poscuantica);
  check('y al cifrarse a sí misma una conversación', (await destinatarioParaCifrar(marta.address, marta.address))?.poscuantica === deMarta.poscuantica);
  check('y al entregar', (await comoDestinatarioAqui(marta.address, clave)).poscuantica === deMarta.poscuantica);
  const desdeLaWeb = cifrarTexto('Lo escribo en la web y es poscuántico entero', [yoLuis, yoWeb]);
  check('lo que la web cifra para Luis y para Marta va poscuántico entero', esPoscuantico(desdeLaWeb));
  const pedidosAntes = app.pedidos.length;
  check(
    'y Marta lo vuelve a abrir en la web, pidiéndoselo a la app',
    (await abrirTexto(desdeLaWeb, marta.address, firmarCon(marta))).legible === 'Lo escribo en la web y es poscuántico entero' && app.pedidos.length === pedidosAntes + 1,
  );
  fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
  check('y Luis en su app', (await abrirTexto(desdeLaWeb, luis.address, firmarCon(luis))).legible === 'Lo escribo en la web y es poscuántico entero');
  fijarFuenteDeSemillaPoscuantica(null);

  // Sin la app conectada, la web no la pone: no podría volver a abrirlo.
  fijarAbridorPoscuantico(null);
  check('sin app conectada, la parte de Marta va sin poscuántica', (await miDestinatario(marta.address, firmarCon(marta), deMarta)).poscuantica === undefined);
  check('tampoco al cifrarse a sí misma', (await destinatarioParaCifrar(marta.address, marta.address))?.poscuantica === undefined);
  check('ni al entregar', (await comoDestinatarioAqui(marta.address, clave)).poscuantica === undefined);
  check('pero para otra cuenta sí se usa su poscuántica', (await destinatarioParaCifrar(luis.address, marta.address))?.poscuantica !== undefined);
  fijarAbridorPoscuantico(abridorDeLaApp(app));

  const crudo = JSON.stringify(app.pedidos) + JSON.stringify(app.respuestas) + escrito.join('|');
  const pqMarta = clavePoscuanticaDeSemilla(marta.address, semillaMarta);
  const llaveDelEncargo = abrirPartePoscuantica(partePoscuanticaDe(encargo, marta.address)!, marta.address, pqMarta)!;
  check(
    'las llaves vuelven selladas para la clave de un solo uso de la web: por WalletConnect no viajan en claro',
    !crudo.includes(aBase64(llaveDelEncargo)) && app.respuestas.every((r) => typeof (r as { c?: unknown }).c === 'string'),
  );
  const pedidoConClave = (app.pedidos[0]!.params as [{ para?: string }])[0];
  check('cada pedido lleva su propia clave de un solo uso', typeof pedidoConClave.para === 'string' && pedidoConClave.para !== (app.pedidos[1]!.params as [{ para?: string }])[0].para);
  check('ni la semilla ni la secreta poscuántica salen nunca por el puente', !crudo.includes(Buffer.from(semillaMarta).toString('hex')) && !crudo.includes(aBase64(pqMarta.secreta)));
  // Lo único que la web puede guardar es la poscuántica PÚBLICA que vio de cada
  // cuenta, con sus firmas (para que el buzón no la quite: `conLaPoscuanticaVista`).
  const VISTA = 'panal:poscuantica-vista:';
  const vistas = escrito.filter((e) => e.startsWith(VISTA));
  check('la web no escribe nada de lo abierto en su almacenamiento', escrito.length === vistas.length, escrito.join(' · ').slice(0, 200));
  check(
    '  solo la poscuántica pública vista, con sus firmas y nada más',
    vistas.every((e) => {
      const v = JSON.parse(e.slice(e.indexOf('=') + 1)) as Record<string, unknown>;
      return Object.keys(v).sort().join() === 'clave,fecha,firma,firma2,poscuantica';
    }),
  );

  console.log('\n─── ataques ───');
  // Rechazar en la app.
  app.respuesta = 'rechaza';
  const rechazado = cifrarTexto('si rechazas, nada', para);
  const e1 = await motivo(() => abrirTexto(rechazado, marta.address, firmarCon(marta)));
  check('si se rechaza en la app, la web no abre nada y dice que se rechazó', e1 instanceof Error && /rejected/i.test(e1.message));
  app.respuesta = 'acepta';

  // Una app vieja, que no conoce el pedido.
  const vieja = appDe(marta.address, semillaMarta, []);
  check('una app vieja no aprobó el pedido', !sabeAbrirPoscuantico(vieja));
  fijarAbridorPoscuantico(null);
  const e2 = await motivo(() => abrirTexto(cifrarTexto('sin app nueva', para), marta.address, firmarCon(marta)));
  check('sin app que lo abra, la web dice «ábrelo en la app»', faltaLaSemilla(e2), String(e2));

  // Una app maliciosa o rota que devuelve llaves falsas.
  const tramposa = appDe(marta.address, semillaMarta);
  // Las sella bien (sabe la clave de un solo uso), pero son llaves falsas.
  tramposa.trampa = (partes, para) => sellarLlaves(partes.map(() => new Uint8Array(32).fill(9)), marta.address, para);
  fijarAbridorPoscuantico(abridorDeLaApp(tramposa));
  const engano = cifrarTexto('no me engañas', para);
  const e3 = await motivo(() => abrirTexto(engano, marta.address, firmarCon(marta)));
  check('llaves falsas: el sobre no se abre (lo nota su etiqueta) y no se enseña nada', e3 instanceof Error && /dañado/.test(e3.message));
  fijarAbridorPoscuantico(abridorDeLaApp(app));
  check(
    'y la llave mala se olvida: con la app de verdad, el mismo sobre se abre',
    (await abrirTexto(engano, marta.address, firmarCon(marta))).legible === 'no me engañas',
  );
  fijarAbridorPoscuantico(abridorDeLaApp(tramposa));
  // Llaves en claro (sin sellar), o un sello para otra clave: no cuentan.
  tramposa.trampa = (partes) => ({ abiertas: partes.map(() => aBase64(new Uint8Array(32).fill(9))) });
  const e4 = await motivo(() => abrirTexto(cifrarTexto('sin sello no', para), marta.address, firmarCon(marta)));
  check('llaves sin sellar no se aceptan: la web dice «ábrelo en la app»', faltaLaSemilla(e4), String(e4));
  tramposa.trampa = (partes) => sellarLlaves(partes.map(() => new Uint8Array(32).fill(9)), marta.address, nuevaClaveDeUnUso().publica);
  const e5 = await motivo(() => abrirTexto(cifrarTexto('sello ajeno', para), marta.address, firmarCon(marta)));
  check('un sello para otra clave de un solo uso tampoco', faltaLaSemilla(e5), String(e5));
  fijarAbridorPoscuantico(abridorDeLaApp(app));

  // El puente de la app, ante pedidos que no debería atender.
  const parte = partePoscuanticaDe(cifrarTexto('x', para), marta.address)!;
  const pide = (params: unknown) => app.request({ method: METODO_ABRIR_POSCUANTICO, params });
  check('para otra cuenta: bloqueado', (await motivo(() => pide([{ cuenta: luis.address, partes: [parte], para: para1.publica }]))) instanceof Error);
  check('más de 40 partes: bloqueado', (await motivo(() => pide([{ cuenta: marta.address, partes: Array(41).fill(parte), para: para1.publica }]))) instanceof Error);
  const para1 = nuevaClaveDeUnUso();
  check('una parte mal formada: bloqueado', (await motivo(() => pide([{ cuenta: marta.address, partes: [{ ...parte, k: 'x' }], para: para1.publica }]))) instanceof Error);
  check('sin clave de un solo uso: bloqueado (no devuelve llaves en claro)', (await motivo(() => pide([{ cuenta: marta.address, partes: [parte] }]))) instanceof Error);
  const deLuis = partePoscuanticaDe(encargo, luis.address)!;
  const r = await pide([{ cuenta: marta.address, partes: [deLuis], para: para1.publica }]);
  check('la parte de otra persona no se abre: null', abrirLlavesSelladas(r, marta.address, para1, 1)[0] === null);
  // Y lo que sí abre es exactamente la llave de ese sobre, que no abre otro.
  const para2 = nuevaClaveDeUnUso();
  const [llave2] = abrirLlavesSelladas(await pide([{ cuenta: marta.address, partes: [parte], para: para2.publica }]), marta.address, para2, 1);
  const otro = cifrarTexto('otro sobre', para);
  const pOtro = partePoscuanticaDe(otro, marta.address)!;
  check(
    'la llave de un sobre no abre otro',
    (await motivo(async () => descifrarTexto(otro, marta.address, { secreta: new Uint8Array(32), publica: 'x', abiertas: new Map([[pOtro.x, llave2!]]) }))) instanceof Error,
  );
} catch (e) {
  console.error(e);
  fallos++;
} finally {
  globalThis.fetch = fetchDeVerdad;
  buzon.close();
  r2.close();
}

console.log(fallos === 0 ? '\n✅ La web conectada a la app abre lo poscuántico, sin que la semilla salga del teléfono' : `\n❌ ${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
