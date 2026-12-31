/**
 * Los encargos cifrados de punta a punta (template/src/sellados.ts).
 *
 *     npx tsx test/sellados.test.ts     (o: npm test)
 *
 * Sin red ni cadena: dos cuentas con sus claves de verdad. Lo que tiene que
 * quedar demostrado: que el agente abre lo que le cifran y nadie más, que la
 * entrega la abre su cliente, que por fuera no se ve ni el texto ni un nombre,
 * y que un encargo en claro sigue saliendo como siempre.
 */

import {
  appendAttachmentsManifest,
  attachmentFrom,
  cifrarArchivo,
  cifrarTexto,
  claveDesdeFirma,
  descifrarArchivo,
  descifrarTexto,
  esArchivoCifrado,
  esPoscuantico,
  esTextoCifrado,
  mensajeParaDerivarClave,
  nuevaSemillaPoscuantica,
  parseAttachmentsManifest,
  parseFilesManifest,
  type ClaveDeCifrado,
  type Destinatario,
} from '@panal/sdk';
import { keccak256, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { Sellados, SinClaveDelCliente, ocultarNombres, sellarEntrega, sinNombre, topeSellado, vaSellado, type ClaveDelAgente } from '../template/src/sellados.js';

let fallos = 0;
function check(nombre: string, ok: boolean, detalle: unknown = ''): void {
  if (!ok) fallos += 1;
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? `: ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}` : ''}`);
}
const falla = async (p: () => unknown): Promise<Error | null> => {
  try {
    await p();
    return null;
  } catch (err) {
    return err as Error;
  }
};

interface Cuenta {
  address: Address;
  clave: ClaveDeCifrado;
  como: Destinatario;
}
async function cuenta(poscuantica = true): Promise<Cuenta> {
  const a = privateKeyToAccount(generatePrivateKey());
  const firma = await a.signMessage({ message: mensajeParaDerivarClave(a.address) });
  const clave = claveDesdeFirma(a.address, firma, poscuantica ? nuevaSemillaPoscuantica() : undefined);
  return {
    address: a.address,
    clave,
    como: { cuenta: a.address, clave: clave.publica, ...(clave.poscuantica ? { poscuantica: clave.poscuantica.publica } : {}) },
  };
}

const agente = await cuenta();
const cliente = await cuenta();
const otro = await cuenta();

let aperturas = 0;
const panal: ClaveDelAgente = {
  decryptText: async (t) => (aperturas++, descifrarTexto(t, agente.address, agente.clave)),
  decryptFile: async (b) => (esArchivoCifrado(b) ? descifrarArchivo(b, agente.address, agente.clave) : b),
  encryptionKey: async () => agente.clave,
};
const sellados = new Sellados(agente.address, panal);

// ── Lo que llega ─────────────────────────────────────────────────────────────
const SECRETO = 'Traduce mi contrato con la señora Quispe — añadido: 北京';
const foto = new TextEncoder().encode('los bytes del contrato');
const para = [agente.como, cliente.como];
const fotoCifrada = cifrarArchivo(foto, para);
const enClaro = appendAttachmentsManifest(SECRETO, [attachmentFrom('contrato-quispe.pdf', fotoCifrada, 'application/pdf')]);
const sobre = cifrarTexto(enClaro, para);

check('un encargo en claro se queda igual, sin abrir nada', (await sellados.abrir(enClaro)) === enClaro && aperturas === 0);
check('un sobre se reconoce, y un texto normal no', vaSellado(sobre) && !vaSellado(enClaro) && !vaSellado('{"v":"otra-cosa"}'));
check('por fuera no se ve ni el texto ni el nombre del archivo', !/Quispe|contrato|quispe/i.test(sobre));
check('el agente lo abre entero', (await sellados.abrir(sobre)) === enClaro);
await sellados.abrir(sobre);
check('y no lo vuelve a descifrar cada vez que se pregunta', aperturas === 1, aperturas);
const [adjunto] = parseAttachmentsManifest(await sellados.abrir(sobre));
check('dentro están sus adjuntos, con el hash de los bytes cifrados', adjunto?.name === 'contrato-quispe.pdf' && adjunto.hash === keccak256(fotoCifrada));
check('un adjunto se abre', Buffer.from(await sellados.abrirArchivo(fotoCifrada)).equals(Buffer.from(foto)));
check('el que no va cifrado pasa tal cual', Buffer.from(await sellados.abrirArchivo(foto)).equals(Buffer.from(foto)));
check('lo que se contesta de él no lleva su nombre', !/quispe/i.test(JSON.stringify(sinNombre(adjunto!))) && sinNombre(adjunto!).hash === adjunto!.hash);

check('ni un aviso para el cliente', ocultarNombres('hay dos adjuntos que se llaman "contrato-quispe.pdf"', [adjunto!]) === `hay dos adjuntos que se llaman "${sinNombre(adjunto!).name}"`);

// ── Lo que no es para él ─────────────────────────────────────────────────────
const ajeno = cifrarTexto('para otro', [otro.como, cliente.como]);
check('un sobre que no es para este agente no se abre', (await falla(() => sellados.abrir(ajeno))) !== null);
check('un sobre cambiado, tampoco', (await falla(() => sellados.abrir(sobre.replace(/"c":"(.)/, (_, c: string) => `"c":"${c === 'A' ? 'B' : 'A'}`)))) !== null);
check('un archivo cifrado para otro se nota sin abrirlo', sellados.esDeOtro(cifrarArchivo(foto, [otro.como])) && !sellados.esDeOtro(fotoCifrada) && !sellados.esDeOtro(foto));

// ── Lo que sale ──────────────────────────────────────────────────────────────
const claveDe = async (c: Address): Promise<Destinatario | null> => (c === cliente.address ? cliente.como : null);
const paraEntregar = await sellados.paraLaEntrega(cliente.address, claveDe);
check('la entrega va para el cliente y para el agente, y para nadie más', paraEntregar.length === 2 && paraEntregar[0]!.cuenta === cliente.address && paraEntregar[1]!.cuenta === agente.address);
const sinClave = await falla(() => sellados.paraLaEntrega(otro.address, claveDe));
check('sin la clave del cliente no hay entrega, y se dice', sinClave instanceof SinClaveDelCliente && /en claro no se entrega/.test(sinClave.message));

const RESPUESTA = 'Aquí tienes la traducción de la señora Quispe.';
const entrega = sellarEntrega(7n, RESPUESTA, [
  { name: 'traducción quispe.txt', data: 'hola', mime: 'text/plain' },
  { name: '../../.env', data: new Uint8Array([1, 2, 3]) },
], paraEntregar);
check('lo que se ancla es un sobre, sin nada a la vista', esTextoCifrado(entrega.texto) && !/quispe|traducci/i.test(entrega.texto));
check('los archivos van a disco con un nombre opaco', entrega.archivos.length === 2 && entrega.archivos.every((a) => /^cifrado-[0-9a-f]{16}\.bin$/.test(a.nombre)), entrega.archivos.map((a) => a.nombre));
const leida = descifrarTexto(entrega.texto, cliente.address, cliente.clave);
const manifiesto = parseFilesManifest(leida);
check('el cliente la abre y ve los nombres de verdad', leida.startsWith(RESPUESTA) && manifiesto.map((f) => f.name).join() === 'traducción quispe.txt,env', manifiesto);
check('cada archivo se pide por su nombre opaco', manifiesto.every((f, i) => f.path === `/files/7/${entrega.archivos[i]!.nombre}`), manifiesto);
check('sus bytes dan el hash de la entrega', manifiesto.every((f, i) => f.hash === keccak256(entrega.archivos[i]!.bytes) && f.size === entrega.archivos[i]!.bytes.byteLength));
check('y dentro está lo que hizo el agente', new TextDecoder().decode(descifrarArchivo(entrega.archivos[0]!.bytes, cliente.address, cliente.clave)) === 'hola');
check('el agente también la puede releer', (await sellados.abrir(entrega.texto)) === leida);
check('otra cuenta no', (await falla(() => descifrarTexto(entrega.texto, otro.address, otro.clave))) !== null && (await falla(() => descifrarArchivo(entrega.archivos[0]!.bytes, otro.address, otro.clave))) !== null);
check('con las dos claves poscuánticas, la entrega lo es', esPoscuantico(entrega.texto));

const deSiempre = await cuenta(false);
const aDeSiempre = sellarEntrega(8n, 'hola', [], [deSiempre.como, agente.como]);
check('a un cliente sin clave poscuántica también se le entrega cifrado', descifrarTexto(aDeSiempre.texto, deSiempre.address, deSiempre.clave) === 'hola' && !esPoscuantico(aDeSiempre.texto));
check('sin archivos, no hay manifiesto', aDeSiempre.archivos.length === 0);

// ── El tamaño ────────────────────────────────────────────────────────────────
for (const [nombre, letra] of [['latino', 'a'], ['con tildes', 'ñ'], ['chino', '北'], ['emoji', '😀'], ['árabe', 'ع']] as const) {
  const t = letra.repeat(Math.floor(32_000 / letra.length));
  const s = cifrarTexto(t, para);
  check(`un encargo ${nombre} del tamaño máximo cabe cifrado`, s.length <= topeSellado(t.length), `${s.length} > ${topeSellado(t.length)}`);
}

// ── La memoria ───────────────────────────────────────────────────────────────
for (let i = 0; i < 40; i++) await sellados.abrir(cifrarTexto(`encargo ${i}`, para));
const antes = aperturas;
await sellados.abrir(sobre);
check('solo recuerda los últimos: el más viejo se vuelve a abrir, y bien', aperturas === antes + 1 && (await sellados.abrir(sobre)) === enClaro);

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ Lo que llega cifrado sale cifrado');
process.exit(fallos ? 1 : 0);
