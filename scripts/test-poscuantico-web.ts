/**
 * El cifrado poscuántico de la web y la app, de punta a punta: la librería
 * compartida (`src/lib/cifrado.ts`) y la semilla de las 12 palabras de la app
 * (`movil/src/lib/semillaDePalabras.ts`) contra el buzón de verdad
 * (`bot/src/buzon.ts`), en el mismo proceso y sin red.
 *
 *   npx tsx scripts/test-poscuantico-web.ts
 *
 * La librería es la misma en la web y en la app; lo que cambia es si hay de
 * dónde sacar la semilla (`fijarFuenteDeSemillaPoscuantica`): en la app, de las
 * 12 palabras de la wallet abierta; en la web, de ningún sitio. Aquí se cambia
 * de una a otra según quién «está» usando cada una.
 *
 * Lo que tiene que pasar:
 *   - la app publica las dos claves y la web las lee comprobadas;
 *   - la web cifra con la poscuántica de quien la tiene, pero su propia parte
 *     va en X25519 y el sobre NO se presenta como poscuántico;
 *   - de app a app, poscuántico entero;
 *   - la web con una cuenta que activó la poscuántica en la app no cifra su
 *     propia parte con una clave que aquí no puede abrir, y si le llega algo
 *     cifrado con ella dice «ábrelo en la app» (`faltaLaSemilla`);
 *   - quien ya tenía la clave de siempre publicada recibe la poscuántica sin
 *     volver a firmar la de siempre;
 *   - la web volviendo a publicar no le quita la poscuántica a nadie.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { getAddress, type Address, type Hex } from 'viem';
import { english, generateMnemonic, mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { cifrarTexto, esPoscuantico, type Destinatario } from '@panal/sdk';
import { createBuzonServer } from '../bot/src/buzon';
import { BuzonStore } from '../bot/src/buzon-store';
import { BUZON_BASE } from '../src/lib/botEndpoint';
import {
  abrirTexto,
  clavePublicaDe,
  destinatarioParaCifrar,
  faltaLaSemilla,
  fijarFuenteDeSemillaPoscuantica,
  miDestinatario,
  publicarMiClave,
  tengoSemilla,
} from '../src/lib/cifrado';
import { semillaDePalabras } from '../movil/src/lib/semillaDePalabras';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
type Cuenta = { address: Address; signMessage: (a: { message: string }) => Promise<Hex> };
const firmarCon = (c: Cuenta) => {
  const firmar = (m: string) => {
    firmas.push(m.split('\n')[0]!);
    return c.signMessage({ message: m });
  };
  return firmar;
};
const firmas: string[] = [];

// Cuentas: dos con 12 palabras (en la app) y una que paga desde la web.
const fraseMarta = generateMnemonic(english);
const fraseLuis = generateMnemonic(english);
const marta = mnemonicToAccount(fraseMarta); // persona que cobra, con la app
const luis = mnemonicToAccount(fraseLuis); // cliente con la app
const web = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6'); // cliente con MetaMask
const semillas = new Map<string, Uint8Array>([
  [marta.address.toLowerCase(), await semillaDePalabras(fraseMarta)],
  [luis.address.toLowerCase(), await semillaDePalabras(fraseLuis)],
]);
/** Cómo se ve la librería desde la app (con semillas) o desde la web (sin ninguna). */
const enLaApp = () => fijarFuenteDeSemillaPoscuantica((c) => semillas.get(c.toLowerCase()) ?? null);
const enLaWeb = () => fijarFuenteDeSemillaPoscuantica(null);

const store = new BuzonStore(mkdtempSync(join(tmpdir(), 'panal-pq-web-')));
const server = createBuzonServer({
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
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const raiz = `http://127.0.0.1:${(server.address() as AddressInfo).port}/buzon`;
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) =>
  fetchDeVerdad(typeof url === 'string' && url.startsWith(BUZON_BASE) ? raiz + url.slice(BUZON_BASE.length) : url, init)) as typeof fetch;

try {
  console.log('\n─── la app publica las dos claves ───');
  enLaApp();
  check('en la app, una wallet de 12 palabras tiene semilla', await tengoSemilla(marta.address));
  const pm = await publicarMiClave(marta.address, firmarCon(marta));
  check('Marta publica la de siempre y la poscuántica, y el buzón dice que la guardó', pm.poscuantica && !!pm.yo.poscuantica);
  enLaWeb();
  check('en la web no hay semilla de nadie', !(await tengoSemilla(marta.address)));
  const deMarta = await clavePublicaDe(marta.address);
  check('la web lee las dos claves de Marta, comprobadas', deMarta?.poscuantica === pm.yo.poscuantica && deMarta?.clave === pm.yo.clave);

  console.log('\n─── la web contrata a Marta ───');
  const yoWeb = await miDestinatario(web.address, firmarCon(web), await clavePublicaDe(web.address));
  check('la web publica la suya, solo la de siempre', yoWeb.poscuantica === undefined && (await clavePublicaDe(web.address))?.poscuantica === undefined);
  const paraWeb: Destinatario[] = [{ ...deMarta!, cuenta: marta.address }, yoWeb];
  const sobreWeb = cifrarTexto('Traduce esto, es confidencial', paraWeb);
  const partes = (JSON.parse(sobreWeb) as { para: { a: string; x?: string }[] }).para;
  check(
    'la parte de Marta va con su poscuántica y la de la web en X25519',
    typeof partes.find((p) => p.a === marta.address.toLowerCase())?.x === 'string' && partes.find((p) => p.a === web.address.toLowerCase())?.x === undefined,
  );
  check('así que NO es poscuántico entero', !esPoscuantico(sobreWeb));
  check('la web relee su encargo', (await abrirTexto(sobreWeb, web.address, firmarCon(web))).legible === 'Traduce esto, es confidencial');
  enLaApp();
  check('Marta lo abre en la app, con la semilla de sus 12 palabras', (await abrirTexto(sobreWeb, marta.address, firmarCon(marta))).legible === 'Traduce esto, es confidencial');

  console.log('\n─── de app a app ───');
  const yoLuis = await miDestinatario(luis.address, firmarCon(luis), await clavePublicaDe(luis.address));
  check('Luis, en la app, se pone con su poscuántica', typeof yoLuis.poscuantica === 'string');
  const sobreApp = cifrarTexto('De app a app', [{ ...(await clavePublicaDe(marta.address))!, cuenta: marta.address }, yoLuis]);
  check('poscuántico entero', esPoscuantico(sobreApp));
  check('Luis lo relee y Marta lo abre', (await abrirTexto(sobreApp, luis.address, firmarCon(luis))).legible === 'De app a app' && (await abrirTexto(sobreApp, marta.address, firmarCon(marta))).legible === 'De app a app');

  console.log('\n─── Marta abre la web con la misma wallet ───');
  enLaWeb();
  const paraMiMismaEnLaWeb = await destinatarioParaCifrar(marta.address, marta.address);
  check('su propia parte, sin la poscuántica que este navegador no puede abrir', paraMiMismaEnLaWeb?.poscuantica === undefined && paraMiMismaEnLaWeb?.clave === pm.yo.clave);
  check('la de los demás, con la suya', (await destinatarioParaCifrar(marta.address, web.address))?.poscuantica === pm.yo.poscuantica);
  let error: unknown = null;
  try {
    await abrirTexto(sobreApp, marta.address, firmarCon(marta));
  } catch (e) {
    error = e;
  }
  check('lo cifrado con su poscuántica no se abre aquí, y se sabe por qué («ábrelo en la app»)', faltaLaSemilla(error), String(error));
  const repub = await publicarMiClave(marta.address, firmarCon(marta));
  check('volver a publicar desde la web no le quita la poscuántica', !repub.cambio && (await clavePublicaDe(marta.address))?.poscuantica === pm.yo.poscuantica);

  console.log('\n─── quien ya tenía la clave de siempre ───');
  const ana = mnemonicToAccount(generateMnemonic(english));
  enLaWeb();
  await publicarMiClave(ana.address, firmarCon(ana));
  check('Ana tenía solo la de siempre (la activó en la web)', (await clavePublicaDe(ana.address))?.poscuantica === undefined);
  semillas.set(ana.address.toLowerCase(), new Uint8Array(64).fill(9));
  enLaApp();
  firmas.length = 0;
  const pa = await publicarMiClave(ana.address, firmarCon(ana));
  check('al abrir la app publica la poscuántica', pa.poscuantica && (await clavePublicaDe(ana.address))?.poscuantica === pa.yo.poscuantica);
  check(
    'sin volver a firmar la de siempre: solo la de las dos claves (y la de calcularla)',
    !firmas.includes('Panal · mi clave pública de cifrado · v1') && firmas.includes('Panal · mis claves públicas de cifrado · v2'),
    JSON.stringify(firmas),
  );
} finally {
  globalThis.fetch = fetchDeVerdad;
  server.close();
}

console.log(fallos === 0 ? '\n✅ La web y la app cifran con la poscuántica de quien la tiene, y no prometen de más' : `\n❌ ${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
