/**
 * Un pago firmado no se repite, falle lo que falle después.
 *
 *     pnpm exec tsx scripts/test-pagos-en-curso.ts
 *
 * Con las funciones de verdad (`pagarTrato`, `retomarPago`, `terminarPublicacion`)
 * y un RPC y un buzón de mentira que se portan mal: contestan «limit exceeded»,
 * no contestan, tardan, revierten. Lo que no puede pasar es que la espera acabe
 * en «no se pudo pagar» con el pago hecho, porque el segundo clic era otro
 * encargo pagado.
 */
import { privateKeyToAccount } from 'viem/accounts';
import { encodeAbiParameters, encodeEventTopics, keccak256, toBytes, type Address, type Hex } from 'viem';
import * as sdk from '@panal/sdk';

const memoria = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => memoria.get(k) ?? null,
  setItem: (k: string, v: string) => void memoria.set(k, String(v)),
  removeItem: (k: string) => void memoria.delete(k),
};
// Las pausas, cien veces más cortas: lo que se prueba es qué pasa después.
const dormir = globalThis.setTimeout;
(globalThis as { setTimeout: unknown }).setTimeout = ((f: () => void, ms = 0, ...a: unknown[]) => dormir(f, ms / 100, ...a)) as never;

/* ── el RPC y el buzón ─────────────────────────────────────────────────── */

type Modo = 'normal' | 'limite' | 'muerto' | 'desconocida' | 'revierte' | 'cambiada';
let modo: Modo = 'normal';
let bloque = 1_000;
let siguienteTarea = 41n;
/** Qué número de tarea dio cada transacción. */
const tareas = new Map<string, bigint>();
const buzon = { claves: new Map<string, unknown>(), briefs: [] as { id: string; brief: string }[], apuntados: [] as string[], textos: [] as string[] };

const { escrowV3De, PANAL_TABLON_V2_5_ADDRESS } = await import('../src/contracts/config');
const TABLON = PANAL_TABLON_V2_5_ADDRESS as Address;

function recibo(hash: string): unknown {
  const n = tareas.get(hash);
  const log = (address: Address, topics: unknown, data: Hex) => ({
    address, topics, data, blockNumber: '0x3e8', transactionHash: hash, transactionIndex: '0x0', blockHash: `0x${'1'.repeat(64)}`, logIndex: '0x0', removed: false,
  });
  const evento = (abi: unknown, nombre: string, address: Address, indexados: Record<string, unknown>) => {
    const ev = (abi as { type: string; name?: string; inputs: { name: string; type: string; indexed?: boolean; components?: unknown }[] }[]).find((x) => x.type === 'event' && x.name === nombre)!;
    const valor = (t: string): unknown => (t === 'address' ? `0x${'2'.repeat(40)}` : t === 'bytes32' ? `0x${'3'.repeat(64)}` : t === 'bool' ? false : t.startsWith('uint') && Number(t.slice(4)) <= 48 ? 1 : 1n);
    const args = Object.fromEntries(ev.inputs.filter((i) => i.indexed).map((i) => [i.name, indexados[i.name] ?? valor(i.type)]));
    const resto = ev.inputs.filter((i) => !i.indexed);
    return log(address, encodeEventTopics({ abi: [ev] as never, eventName: nombre as never, args: args as never }), encodeAbiParameters(resto as never, resto.map((i) => indexados[i.name] ?? valor(i.type)) as never));
  };
  const logs =
    n === undefined || modo === 'revierte' || modo === 'cambiada'
      ? []
      : [evento(sdk.panalEscrowV2_5Abi, 'TaskCreated', escrowV3De(143), { taskId: n }), evento(sdk.panalTablonV2_5Abi, 'JobPosted', TABLON, { jobId: n })];
  return {
    transactionHash: hash, transactionIndex: '0x0', blockHash: `0x${'1'.repeat(64)}`, blockNumber: '0x3e8', from: `0x${'4'.repeat(40)}`, to: escrowV3De(143),
    cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', contractAddress: null, logsBloom: `0x${'0'.repeat(512)}`, type: '0x2',
    status: modo === 'revierte' ? '0x0' : '0x1', logs,
  };
}

const json = (o: unknown, status = 200): Response => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (u: unknown, i?: RequestInit) => {
  const url = String((u as { url?: string })?.url ?? u);
  if (url.includes('/buzon/')) {
    const cuerpo = i?.body ? (JSON.parse(String(i.body)) as Record<string, unknown>) : {};
    const cuenta = /buzon\/(0x[0-9a-fA-F]{40})/.exec(url)?.[1]?.toLowerCase() ?? '';
    if (/\/clave/.test(url)) {
      if (i?.method === 'POST') {
        buzon.claves.set(cuenta, { ...cuerpo, cuenta });
        return json({ ok: true, poscuantica: true });
      }
      const c = buzon.claves.get(cuenta);
      return c ? json(c) : json({ error: 'no' }, 404);
    }
    if (/\/brief/.test(url)) {
      buzon.briefs.push({ id: url, brief: String(cuerpo['brief']) });
      return json({ ok: true });
    }
    if (/\/(anuncio)\//.test(url)) {
      buzon.textos.push(String(cuerpo['anuncio']));
      return json({ ok: true });
    }
    return json({ ok: true });
  }
  if (/trato/.test(url)) {
    buzon.apuntados.push(String(JSON.parse(String(i?.body ?? '{}'))['taskId']));
    return json({ error: 'aquí basta con que llegue' }, 500);
  }
  const peticion = JSON.parse(String(i?.body)) as { id: number; method: string; params: unknown[] } | { id: number; method: string; params: unknown[] }[];
  const uno = (q: { id: number; method: string; params: unknown[] }): unknown => {
    const r = (result: unknown) => ({ jsonrpc: '2.0', id: q.id, result });
    if (q.method === 'eth_blockNumber') return r(`0x${(bloque++).toString(16)}`);
    if (q.method === 'eth_chainId') return r('0x8f');
    if (modo === 'muerto') throw new TypeError('fetch failed');
    if (q.method === 'eth_getTransactionReceipt') {
      if (modo === 'limite') return { jsonrpc: '2.0', id: q.id, error: { code: -32005, message: 'limit exceeded' } };
      return r(modo === 'desconocida' ? null : recibo(String(q.params[0])));
    }
    if (q.method === 'eth_getTransactionByHash') return modo === 'limite' ? { jsonrpc: '2.0', id: q.id, error: { code: -32005, message: 'limit exceeded' } } : r(null);
    return r(null);
  };
  return json(Array.isArray(peticion) ? peticion.map(uno) : uno(peticion));
}) as typeof fetch;

/* ── lo que se prueba ──────────────────────────────────────────────────── */

const { pagarTrato, retomarPago, PagoEnMarcha, PagoNoHecho } = await import('../src/lib/pagarTrato');
const { esperarRecibo, hashQuizaEnviado, TxNoAparece } = await import('../src/lib/esperarRecibo');
const { apuntarEnCurso, claveDePagoDeTrato, claveDePublicacion, leerEnCurso, olvidarEnCurso } = await import('../src/lib/pagosEnCurso');
const { apuntarPublicacion, terminarPublicacion } = await import('../src/lib/publicarEnTablon');
const { TxRevertida } = await import('../src/lib/tablonReglas');

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const paga = privateKeyToAccount(keccak256(toBytes('paga')));
const cobra = privateKeyToAccount(keccak256(toBytes('cobra')));

/** Un trato aceptado, con todas sus firmas de verdad. */
async function tratoAceptado() {
  const id = sdk.nuevoIdDeTrato();
  const clave = sdk.nuevaClaveDeTrato();
  const terminos: sdk.TerminosDeTrato = { precio: '1', moneda: 'MON', plazoDias: 3 };
  const contenido = { descripcion: 'una web', nombre: 'Ana' };
  const sobre = sdk.cifrarOferta(contenido, clave, id);
  const hash = sdk.hashDeOferta(id, 1, paga.address, 'paga', terminos, sobre);
  const oferta: sdk.OfertaDeTrato = {
    n: 1, de: paga.address, rol: 'paga', terminos, sobre, ts: Date.now(),
    firma: await paga.signMessage({ message: sdk.mensajeDeOferta(id, 1, 'paga', terminos, hash) }),
  };
  const trato: sdk.Trato = {
    v: 1, id, rolDelCreador: 'paga', creador: paga.address, otra: cobra.address, ofertas: [oferta], creado: Date.now(), actualizado: Date.now(),
    aceptado: { por: cobra.address, n: 1, ts: Date.now(), firma: await cobra.signMessage({ message: sdk.mensajeDeAceptar(id, 1, terminos, hash) }), prueba: sdk.pruebaDeParte(clave, id, cobra.address) },
  };
  return { id, clave, oferta, contenido, trato };
}

// Quien cobra tiene su clave publicada, como al activar su cuenta.
{
  const { publicarMiClave } = await import('../src/lib/cifrado');
  await publicarMiClave(cobra.address, (message) => cobra.signMessage({ message }));
  await publicarMiClave(paga.address, (message) => paga.signMessage({ message }));
}

let firmados = 0;
const escribir = async (ll: { functionName: string }): Promise<Hex> => {
  if (ll.functionName !== 'createTask') throw new Error(`no toca: ${ll.functionName}`);
  firmados++;
  const tx = keccak256(toBytes(`pago ${firmados}`));
  tareas.set(tx, siguienteTarea++);
  return tx;
};
const comun = { yo: paga.address, cobra: cobra.address, firmar: (m: string) => paga.signMessage({ message: m }), alAvanzar: () => undefined };
const pagar = async (t: Awaited<ReturnType<typeof tratoAceptado>>, mas: object = {}) => pagarTrato({ ...comun, ...t, escribir: escribir as never, ...mas });
const fallo = (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e);

console.log('\n── El RPC contesta «limit exceeded» después de firmar ──\n');
{
  const t = await tratoAceptado();
  modo = 'limite';
  firmados = 0;
  let mandado = false;
  let acabado = false;
  const primero = pagar(t, { alEnviar: () => (mandado = true) }).finally(() => (acabado = true));
  // Bastante más de lo que aguantaba antes (21 s; aquí, 0,21).
  await new Promise((r) => dormir(r, 1_500));
  check('se firmó y se apuntó', mandado && leerEnCurso(claveDePagoDeTrato(t.id, paga.address)) !== null);
  check('la espera sigue viva', !acabado);
  const segundo = await fallo(pagar(t));
  check('un segundo intento no firma nada', segundo instanceof PagoEnMarcha && firmados === 1, `${firmados} firmas, ${String(segundo)}`);
  modo = 'normal';
  const r = await primero;
  check('cuando el RPC vuelve, el pago termina', r.taskId === 1_000_000_041n, String(r.taskId));
  check('el encargo llega al buzón, con el hash anclado', r.enviado && buzon.briefs.length === 1);
  check('un solo encargo pagado', firmados === 1);
}

console.log('\n── Se cierra la página a mitad ──\n');
{
  const t = await tratoAceptado();
  modo = 'muerto';
  firmados = 0;
  buzon.briefs = [];
  void pagar(t).catch(() => undefined);
  await new Promise((r) => dormir(r, 600));
  const e = leerEnCurso(claveDePagoDeTrato(t.id, paga.address));
  check('queda apuntado con su encargo', e !== null && e.taskHash !== undefined && firmados === 1);
  modo = 'normal';
  const r = await retomarPago({ ...comun, id: t.id });
  check('al volver se termina sin firmar otro pago', r !== null && firmados === 1, `${firmados}`);
  check('y manda el mismo encargo que se ancló', buzon.briefs.some((b) => keccak256(toBytes(b.brief)) === e!.taskHash));
  olvidarEnCurso(claveDePagoDeTrato(t.id, paga.address));
  check('sin nada apuntado no hay nada que retomar', (await retomarPago({ ...comun, id: t.id })) === null);
}

console.log('\n── La cadena dice que no se pagó ──\n');
for (const [caso, motivo] of [['revierte', 'revertido'], ['cambiada', 'cancelado']] as const) {
  const t = await tratoAceptado();
  modo = caso;
  firmados = 0;
  const e = await fallo(pagar(t));
  check(`${motivo}: se dice, y se puede pagar otra vez`, e instanceof PagoNoHecho && e.motivo === motivo && leerEnCurso(claveDePagoDeTrato(t.id, paga.address)) === null, String(e));
  modo = 'normal';
  const r = await pagar(t);
  check('  y el segundo sí paga', r.taskId > 0n && firmados === 2);
}

console.log('\n── No se firmó ──\n');
{
  const t = await tratoAceptado();
  const e = await fallo(pagar(t, { escribir: async () => Promise.reject(new Error('User rejected the request.')) }));
  check('una firma rechazada no apunta nada', /rejected/.test(String(e)) && leerEnCurso(claveDePagoDeTrato(t.id, paga.address)) === null);
}

console.log('\n── La red se corta justo al mandar (la wallet del teléfono) ──\n');
{
  const t = await tratoAceptado();
  const tx = await escribir({ functionName: 'createTask' });
  const envuelto = new Error('TransactionExecutionError', { cause: new Error('RpcRequestError', { cause: Object.assign(new Error('corte'), { hashQuizaEnviado: tx }) }) });
  check('el hash se encuentra aunque viem envuelva el error', hashQuizaEnviado(envuelto) === tx);
  check('y un error cualquiera no lo tiene', hashQuizaEnviado(new Error('otra cosa')) === null && hashQuizaEnviado({ hashQuizaEnviado: '0x12' }) === null);
  const r = await pagar(t, { escribir: async () => Promise.reject(envuelto) });
  check('se espera como las demás, y sale', r.tx === tx);
}

console.log('\n── La red contesta que no la conoce ──\n');
{
  modo = 'limite';
  const perdida = keccak256(toBytes('perdida'));
  const espera = esperarRecibo(143, perdida, { plazoMs: 50, pausaMs: 50 });
  const primero = await Promise.race([fallo(espera), new Promise((r) => dormir(() => r('sigue'), 800))]);
  check('con un RPC que falla no se concluye nada', primero === 'sigue', String(primero));
  modo = 'desconocida';
  check('cuando contesta que no la conoce, se dice', (await fallo(espera)) instanceof TxNoAparece);
  modo = 'normal';
}

console.log('\n── Publicar en el tablón ──\n');
{
  const datos = { yo: paga.address, tx: keccak256(toBytes('post')), cadena: 143, taskHash: keccak256(toBytes('e')), anuncio: 'Busco quien traduzca', encargo: 'Traduce esto', version: 'v2_5', archivos: [] };
  tareas.set(datos.tx, 7n);
  apuntarPublicacion(datos);
  modo = 'limite';
  const p = terminarPublicacion(comun);
  await new Promise((r) => dormir(r, 600));
  check('los textos están guardados antes de que la red conteste', leerEnCurso(claveDePublicacion(paga.address))?.publicacion?.anuncio === datos.anuncio);
  modo = 'normal';
  const r = await p;
  check('al confirmarse, los textos van al buzón', r?.jobId === 1_000_000_007n && r.textos && buzon.textos.includes(datos.anuncio), JSON.stringify(r, (_, v) => (typeof v === 'bigint' ? String(v) : v)));
  check('y no queda nada apuntado', leerEnCurso(claveDePublicacion(paga.address)) === null);
  apuntarPublicacion({ ...datos, tx: keccak256(toBytes('otro')) });
  modo = 'revierte';
  check('revertida: se dice y se puede publicar otra vez', (await fallo(terminarPublicacion(comun))) instanceof TxRevertida && leerEnCurso(claveDePublicacion(paga.address)) === null);
}

console.log('\n── Lo apuntado ──\n');
{
  apuntarEnCurso('x', { tx: `0x${'a'.repeat(64)}`, cadena: 143, ts: Date.now() - 8 * 86_400_000 });
  check('lo de hace más de una semana se olvida', leerEnCurso('x') === null);
  memoria.set('panal:en-curso:y', '{roto');
  check('algo roto en el almacén no rompe nada', leerEnCurso('y') === null);
  const ls = globalThis.localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); }, removeItem: () => { throw new Error('bloqueado'); } };
  apuntarEnCurso('z', { tx: `0x${'b'.repeat(64)}`, cadena: 143, ts: Date.now() });
  check('sin localStorage vale mientras dure la página', leerEnCurso('z')?.cadena === 143);
  (globalThis as { localStorage?: unknown }).localStorage = ls;
}

console.log(fallos === 0 ? '\n✅ un pago firmado no se repite\n' : `\n❌ ${fallos} fallos\n`);
process.exit(fallos === 0 ? 0 : 1);
