/**
 * El cifrado poscuántico de punta a punta, con el SDK, contra una copia de
 * mainnet y el BUZÓN de verdad (bot/src/buzon.ts, arrancado aquí mismo).
 *
 *   cd sdk && npx tsx test/poscuantico-fork.ts
 *
 * NECESITA ANVIL (Foundry), y por eso no va en `npm test`. Usa el tablón y el
 * escrow V3 desplegados de verdad (en la copia) y hace el circuito de un
 * encargo CONFIDENCIAL solo con los métodos del cliente:
 *
 *   1. Cliente y agente, cada uno con su semilla, publican sus dos claves en el
 *      buzón; cada uno lee la del otro comprobada.
 *   2. El cliente publica un encargo confidencial con un adjunto: cifrado solo
 *      para él, con su clave poscuántica.
 *   3. El agente oferta, el cliente lo elige y le da acceso (poscuántico); el
 *      agente lee el encargo y baja el adjunto.
 *   4. El agente entrega con un archivo, cifrado para los dos; el cliente lo
 *      lee y aprueba.
 *   5. Mira lo que guardó el buzón en disco: cada sobre y cada acceso de esta
 *      cuenta con su parte poscuántica y sin copia en X25519.
 *   6. Lo que NO tiene que poder: la misma wallet sin su semilla no lo abre, el
 *      SDK 0.38.1 de npm tampoco (y lo dice), y una publicación vieja vuelta a
 *      mandar al buzón no entra.
 *   7. Un cliente sin semilla (la web con MetaMask): cifra con la poscuántica
 *      del agente, pero su encargo NO es poscuántico entero.
 *
 * El SDK 0.38.1 se busca en `SDK_VIEJO` (una carpeta con `npm i @panal/sdk@0.38.1`
 * FUERA del workspace); sin ella, ese paso se salta y lo dice.
 *
 * Las claves son las de prueba de anvil: no tienen nada fuera de la copia.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPublicClient, http, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { monad } from 'viem/chains';
import { createPanalClient } from '../src/client.js';
import { MAINNET_ADDRESSES } from '../src/chains.js';
import { V2_5_MAINNET } from '../src/v2_5.js';
import { EstadoTablon, ModoTablon } from '../src/tablon-reglas.js';
import { parseAttachmentsManifest, parseFilesManifest } from '../src/files.js';
import { esPoscuantico, esTextoCifrado, mensajeParaPublicarClaves, type Acceso } from '../src/cifrado.js';
import { createBuzonServer } from '../../bot/src/buzon.js';
import { BuzonStore } from '../../bot/src/buzon-store.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const motivo = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return '(no falló)';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

const PUERTO = 8557;
const RPC = `http://127.0.0.1:${PUERTO}`;
const CLAVE_CLIENTE = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex;
const CLAVE_AGENTE = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as Hex;
const CLAVE_WEB = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a' as Hex;
const SEMILLA_CLIENTE = new Uint8Array(64).fill(0x11);
const SEMILLA_AGENTE = new Uint8Array(32).fill(0x22);

const anvil = spawn('anvil', ['--fork-url', 'https://rpc.monad.xyz', '--port', String(PUERTO), '--silent'], { stdio: 'ignore' });
const acabar = (codigo: number): never => {
  anvil.kill();
  process.exit(codigo);
};

/** Todos los JSON que el buzón dejó en disco, leídos. */
function loGuardado(dir: string): unknown[] {
  const out: unknown[] = [];
  const andar = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) andar(p);
      else if (n.endsWith('.json')) out.push(JSON.parse(readFileSync(p, 'utf8')));
    }
  };
  andar(dir);
  return out;
}
/** Cada texto cifrado y cada acceso dentro de lo guardado. */
function sobresYAccesos(dir: string): { sobres: string[]; accesos: Acceso[] } {
  const sobres: string[] = [];
  const accesos: Acceso[] = [];
  const mirar = (x: unknown) => {
    if (typeof x === 'string' && esTextoCifrado(x)) sobres.push(x);
    else if (Array.isArray(x)) x.forEach(mirar);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      if (typeof o.o === 'string' && typeof o.a === 'string' && typeof o.k === 'string') accesos.push(o as unknown as Acceso);
      else Object.values(o).forEach(mirar);
    }
  };
  loGuardado(dir).forEach(mirar);
  return { sobres, accesos };
}

try {
  const lector = createPublicClient({ chain: monad, transport: http(RPC) });
  for (let i = 0; ; i++) {
    try {
      await lector.getBlockNumber();
      break;
    } catch {
      if (i > 60) throw new Error('anvil no arranca');
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  // ── El tablón V3 de verdad, y el buzón de verdad leyendo de la copia ────
  const tablon = V2_5_MAINNET.tablon;
  for (const k of [CLAVE_CLIENTE, CLAVE_AGENTE, CLAVE_WEB]) {
    await lector.request({ method: 'anvil_setBalance' as never, params: [privateKeyToAccount(k).address, '0x56BC75E2D63100000'] as never });
  }
  const dirBuzon = mkdtempSync(join(tmpdir(), 'panal-pq-fork-'));
  const lectorSdk = createPanalClient({ rpcUrl: RPC, indexerUrl: null });
  const buzon = createBuzonServer({
    store: new BuzonStore(dirBuzon),
    fetchTask: async (id) => {
      const t = await lectorSdk.getTask(id);
      return { ...t, status: t.status } as never;
    },
    fetchAgent: async () => {
      throw new Error('no hace falta');
    },
    contratos: { escrow: MAINNET_ADDRESSES.escrow, registry: MAINNET_ADDRESSES.registry, token: MAINNET_ADDRESSES.panalToken },
    simboloDe: () => 'MON',
    indexer: '',
    allowLocalhostOrigin: true,
    // Los dos, como en .207: `buzonAceptaArchivos` del SDK mira el del v2.
    tablon: MAINNET_ADDRESSES.tablon,
    tablonV2_5: tablon,
    fetchJob: async (id) => {
      const j = await lectorSdk.getBoardJob(id);
      return { client: j.cliente, state: j.estado, agent: j.agente, taskHash: j.taskHash, advertHash: j.advertHash, escrowTaskId: j.escrowTaskId };
    },
  });
  await new Promise<void>((r) => buzon.listen(PUERTO + 1, '127.0.0.1', r));
  const buzonUrl = `http://127.0.0.1:${PUERTO + 1}/buzon`;
  process.on('exit', () => buzon.close());

  const nuevo = (clave: Hex, postQuantumSeed?: Uint8Array) =>
    createPanalClient({
      rpcUrl: RPC,
      indexerUrl: null,
      buzonUrl,
      account: privateKeyToAccount(clave),
      ...(postQuantumSeed ? { postQuantumSeed } : {}),
    });
  const cliente = nuevo(CLAVE_CLIENTE, SEMILLA_CLIENTE);
  const agente = nuevo(CLAVE_AGENTE, SEMILLA_AGENTE);
  const yoAgente = agente.account!.address;
  const yoCliente = cliente.account!.address;

  // ── 1. Las dos claves, publicadas y leídas comprobadas ──────────────────
  console.log('\nlas claves');
  const pc = await cliente.publishEncryptionKey();
  const pa = await agente.publishEncryptionKey();
  check('los dos publican su clave poscuántica y el buzón dice que la guardó', pc.poscuantica && pa.poscuantica, JSON.stringify({ pc, pa }));
  const delAgente = await cliente.getRecipient(yoAgente);
  check(
    'el cliente lee la del agente, comprobada, y es la de su semilla',
    delAgente?.poscuantica === (await agente.encryptionKey()).poscuantica?.publica,
  );
  check('y al revés', (await agente.getRecipient(yoCliente))?.poscuantica === (await cliente.encryptionKey()).poscuantica?.publica);

  // ── 2. Un encargo confidencial con un adjunto ───────────────────────────
  console.log('\nel encargo confidencial');
  await agente.registerAgent({
    metadata: { name: 'Prueba PQ', description: 'Agente de prueba en una copia', skills: ['traduccion'], botUrl: null, links: {} },
    pricePerTask: parseEther('0.5'),
  });
  await agente.setBoardCategories([2], 'v2_5');
  const textoEncargo = 'Traduce el contrato adjunto. Datos confidenciales: cliente 4471, importe 9.300 €.';
  const adjunto = new TextEncoder().encode('CONTRATO\nCláusula 1: lo que no se puede leer en el buzón.');
  const pub = await cliente.postBoardJob({
    encargo: textoEncargo,
    anuncio: 'Traducción de un contrato (confidencial)',
    categoria: 2,
    importe: parseEther('2'),
    plazoEntregaS: 3600,
    caducaEnS: 2 * 24 * 3600,
    modo: ModoTablon.Seleccion,
    ventanaOfertasS: 2 * 3600,
    ventanaEleccionS: 24 * 3600,
    confidencial: true,
    adjuntos: [{ name: 'contrato.txt', bytes: adjunto }],
    version: 'v2_5',
  });
  check('publicado, con sus textos y su adjunto en el buzón', pub.textosGuardados && pub.archivosGuardados, pub.error ?? '');
  check('el encargo va cifrado y es poscuántico entero (solo lo abre el cliente, con su semilla)', esTextoCifrado(pub.encargo) && esPoscuantico(pub.encargo));
  check('el buzón no tiene el texto en claro', !JSON.stringify(loGuardado(dirBuzon)).includes('cliente 4471'));

  // ── 3. Oferta, elección con acceso, y el agente lo lee ──────────────────
  console.log('\nel acceso del agente');
  const antes = await motivo(() => agente.readBoardJobBrief(pub.jobId));
  check('antes de elegirlo, el agente no lo puede leer', antes !== '(no falló)', antes);
  await agente.offerOnBoardJob(pub.jobId, parseEther('1.5'), 0);
  // En el V3 se elige cuando cierra la ventana de ofertas: el reloj de la copia, dos horas adelante.
  await lector.request({ method: 'evm_increaseTime' as never, params: [2 * 3600 + 60] as never });
  await lector.request({ method: 'evm_mine' as never, params: [] as never });
  const elegido = await cliente.chooseBoardOffer(pub.jobId, yoAgente);
  check('el cliente lo elige y le da acceso', elegido.acceso?.ok === true, JSON.stringify(elegido.acceso));
  const leido = await agente.readBoardJobBrief(pub.jobId);
  check('el agente lee el encargo con su clave poscuántica', leido.startsWith(textoEncargo), leido.slice(0, 80));
  const adjuntos = parseAttachmentsManifest(leido);
  const bajados = await agente.downloadBoardJobFiles(pub.jobId, adjuntos as never, 'adjunto');
  check('y baja el adjunto, abierto', bajados.length === 1 && new TextDecoder().decode(bajados[0]!) === new TextDecoder().decode(adjunto));

  // ── 4. La entrega, cifrada para los dos ─────────────────────────────────
  console.log('\nla entrega');
  const traduccion = 'CONTRACT. Clause 1: what cannot be read in the mailbox.';
  const entregado = await agente.deliverBoardJob(pub.jobId, 'Hecho, va el archivo.', [{ name: 'contract.txt', bytes: new TextEncoder().encode(traduccion) }]);
  check('la entrega va cifrada y es poscuántica entera', esTextoCifrado(entregado.texto) && esPoscuantico(entregado.texto));
  const resultado = await cliente.readBoardJobResult(pub.jobId);
  check('el cliente la lee', resultado.startsWith('Hecho, va el archivo.'), resultado.slice(0, 60));
  const deEntrega = await cliente.downloadBoardJobFiles(pub.jobId, parseFilesManifest(resultado) as never, 'entrega');
  check('y baja su archivo, abierto', deEntrega.length === 1 && new TextDecoder().decode(deEntrega[0]!) === traduccion);
  await cliente.approveBoardJob(pub.jobId, 5);
  check('aprobado y cerrado', (await cliente.getBoardJob(pub.jobId)).estado === EstadoTablon.Cerrado);

  // ── 5. Lo que guardó el buzón ───────────────────────────────────────────
  console.log('\nlo que guardó el buzón');
  const { sobres, accesos } = sobresYAccesos(dirBuzon);
  check('hay sobres guardados (encargo y entrega)', sobres.length >= 2, String(sobres.length));
  const deEstos = [yoCliente.toLowerCase(), yoAgente.toLowerCase()];
  const entradas = sobres.flatMap((s) => (JSON.parse(s) as { para: { a: string; x?: string; e?: string }[] }).para);
  check(
    'cada parte de cada sobre, con su cifrado poscuántico y sin copia en X25519',
    entradas.length > 0 && entradas.every((p) => deEstos.includes(p.a) && typeof p.x === 'string' && p.e === undefined),
    JSON.stringify(entradas.map((p) => ({ a: p.a, x: typeof p.x }))),
  );
  check(
    'cada acceso guardado, poscuántico y sin clave efímera X25519',
    accesos.length > 0 && accesos.every((a) => typeof a.x === 'string' && a.e === undefined),
    JSON.stringify(accesos.map((a) => ({ a: a.a, x: typeof a.x, e: typeof a.e }))),
  );
  check('y el buzón tiene las claves publicadas con su fecha', JSON.stringify(loGuardado(dirBuzon)).includes('"fecha":'));
  check('en todo el disco del buzón no hay ni una palabra del encargo ni de la entrega', !/4471|Clause 1|Cláusula 1/.test(JSON.stringify(loGuardado(dirBuzon))));

  // ── 6. Lo que no tiene que poder ────────────────────────────────────────
  console.log('\nlo que no tiene que poder');
  const sinSemilla = nuevo(CLAVE_AGENTE);
  const sinSemillaMotivo = await motivo(() => sinSemilla.decryptText(entregado.texto));
  check('la misma wallet SIN su semilla no abre la entrega, y dice por qué', sinSemillaMotivo.includes('poscuántica'), sinSemillaMotivo);

  const viejo = process.env.SDK_VIEJO;
  if (viejo) {
    const sdkViejo = (await import(pathToFileURL(join(viejo, 'node_modules/@panal/sdk/dist/index.js')).href)) as typeof import('../src/index.js');
    const v = sdkViejo.createPanalClient({ rpcUrl: RPC, indexerUrl: null, buzonUrl, account: privateKeyToAccount(CLAVE_AGENTE) });
    check('el SDK 0.38.1 sigue leyendo la clave de siempre de una cuenta con poscuántica', (await v.getPublicKey(yoCliente)) === pc.publica);
    const m = await motivo(() => v.decryptText(entregado.texto));
    check('pero no abre un sobre poscuántico: falla, no da nada', m !== '(no falló)', m);
    const vc = sdkViejo.createPanalClient({ rpcUrl: RPC, indexerUrl: null, buzonUrl, account: privateKeyToAccount(CLAVE_AGENTE) });
    const re = await vc.publishEncryptionKey();
    check('y volver a publicar desde el SDK viejo (la misma clave de siempre) no le quita la poscuántica', re.cambio === false && (await cliente.getRecipient(yoAgente))?.poscuantica !== undefined);
  } else {
    console.log('⏭️  sin SDK_VIEJO: se salta la prueba con el SDK 0.38.1');
  }

  // Volver a mandar una publicación vieja tras cambiar de semilla.
  const viejaPub = loGuardado(dirBuzon).find((x) => (x as { poscuantica?: string }).poscuantica === delAgente?.poscuantica) as Record<string, unknown>;
  const rotada = nuevo(CLAVE_AGENTE, new Uint8Array(32).fill(0x33));
  check('el agente cambia de semilla y la publica', (await rotada.publishEncryptionKey()).poscuantica);
  const repetida = await fetch(`${buzonUrl}/${yoAgente}/clave`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clave: viejaPub.clave, firma: viejaPub.firma, poscuantica: viejaPub.poscuantica, firma2: viejaPub.firma2, fecha: viejaPub.fecha }),
  });
  check('volver a mandar la publicación de la semilla vieja no entra', repetida.status === 409, String(repetida.status));
  check('y se sigue cifrando para la nueva', (await cliente.getRecipient(yoAgente))?.poscuantica === (await rotada.encryptionKey()).poscuantica?.publica);
  check(
    'la firma vieja tampoco vale con otra fecha',
    !(await lector.verifyMessage({
      address: yoAgente,
      message: mensajeParaPublicarClaves(yoAgente, viejaPub.clave as string, viejaPub.poscuantica as string, (viejaPub.fecha as number) + 1000),
      signature: viejaPub.firma2 as Hex,
    }).catch(() => false)),
  );

  // ── 7. Un cliente sin semilla (la web con MetaMask) ─────────────────────
  console.log('\nun cliente sin semilla');
  const web = nuevo(CLAVE_WEB);
  const pw = await web.publishEncryptionKey();
  check('publica solo la de siempre', pw.poscuantica === false);
  const cerrado = await web.encryptBriefFor(yoAgente, 'Encargo desde la web');
  const entradasWeb = (JSON.parse(cerrado!.brief) as { para: { a: string; x?: string }[] }).para;
  check(
    'cifra con la poscuántica del agente, y su propia parte en X25519',
    entradasWeb.find((p) => p.a === yoAgente.toLowerCase())?.x !== undefined && entradasWeb.find((p) => p.a !== yoAgente.toLowerCase())?.x === undefined,
  );
  check('así que NO es poscuántico entero, y no se dice que lo sea', !esPoscuantico(cerrado!.brief));
  check('el agente (con la semilla nueva) lo abre', (await rotada.decryptText(cerrado!.brief)) === 'Encargo desde la web');
} catch (e) {
  console.error(e);
  fallos++;
}

console.log(fallos === 0 ? '\n✅ El cifrado poscuántico funciona de punta a punta' : `\n❌ ${fallos} fallo(s)`);
acabar(fallos === 0 ? 0 : 1);
