/**
 * El cifrado poscuántico (X-Wing): que lo abre quien debe y solo con su clave
 * poscuántica, que no deja copia en X25519 de quien la tiene, que la clave
 * publicada no se puede cambiar por otra, que solo se llama «poscuántico» a lo
 * que lo es entero, y que lo de antes se sigue abriendo igual.
 *
 * Hermético: firma con claves de prueba; el buzón y el RPC son un servidor local.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { getAddress, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  AbrirArchivoGrande,
  PanalClient,
  XWING,
  MAX_PARTES_POSCUANTICAS,
  aBase64,
  abrirLlavesSelladas,
  abrirPartePoscuantica,
  esPartePoscuantica,
  nuevaClaveDeUnUso,
  sellarLlaves,
  partePoscuanticaDe,
  cifrarArchivo,
  cifrarArchivoPorTrozos,
  cifrarTexto,
  clavePoscuanticaDeSemilla,
  claveDesdeFirma,
  concederAcceso,
  concederAccesoAArchivo,
  deBase64,
  descifrarArchivo,
  descifrarTexto,
  destinatarioDe,
  esClavePoscuanticaValida,
  esPoscuantico,
  esPoscuanticoArchivo,
  huellaPoscuantica,
  largoDeCabecera,
  mensajeParaDerivarClave,
  mensajeParaPublicarClave,
  mensajeParaPublicarClaves,
  nuevaSemillaPoscuantica,
  type Acceso,
  type ClaveDeCifrado,
  type Destinatario,
} from '../src/index.js';

const cliente = privateKeyToAccount('0x0123456789012345678901234567890123456789012345678901234567890123');
const trabajador = privateKeyToAccount('0x2223456789012345678901234567890123456789012345678901234567890123');
const juez = privateKeyToAccount('0x3323456789012345678901234567890123456789012345678901234567890123');
const otraCuenta = privateKeyToAccount('0x4423456789012345678901234567890123456789012345678901234567890123');
type Cuenta = typeof cliente;

/** Semillas fijas, como si salieran de las 12 palabras de cada uno. */
const semilla = (n: number): Uint8Array => new Uint8Array(64).fill(n);

async function claveDe(c: Cuenta, s?: Uint8Array): Promise<ClaveDeCifrado> {
  return claveDesdeFirma(c.address, await c.signMessage({ message: mensajeParaDerivarClave(c.address) }), s);
}
const destino = (c: Cuenta, k: ClaveDeCifrado): Destinatario => ({
  cuenta: c.address,
  clave: k.publica,
  ...(k.poscuantica ? { poscuantica: k.poscuantica.publica } : {}),
});
/** Una fecha de publicación cualquiera (segundos Unix). */
const F = 1_796_000_000;
const sobre = (t: string) => JSON.parse(t) as { e: string; para: { a: string; x?: string; n: string; k: string }[] };

/* ── las claves ───────────────────────────────────────────────────────── */

test('la clave poscuántica sale de la semilla, no de la firma: misma semilla, misma clave; otra cuenta, otra clave', async () => {
  const a = await claveDe(cliente, semilla(1));
  const b = await claveDe(cliente, semilla(1));
  assert.ok(a.poscuantica && b.poscuantica);
  assert.equal(a.poscuantica.publica, b.poscuantica.publica);
  assert.equal(deBase64(a.poscuantica.publica).length, XWING.publica);
  assert.equal(a.poscuantica.secreta.length, XWING.secreta);
  // La de siempre no cambia por tener semilla: lo cifrado antes se sigue abriendo.
  const sin = await claveDe(cliente);
  assert.equal(sin.poscuantica, undefined);
  assert.equal(sin.publica, a.publica);
  // Otra semilla u otra cuenta, otra clave.
  assert.notEqual((await claveDe(cliente, semilla(2))).poscuantica!.publica, a.poscuantica.publica);
  assert.notEqual(clavePoscuanticaDeSemilla(trabajador.address, semilla(1)).publica, a.poscuantica.publica);
  assert.throws(() => clavePoscuanticaDeSemilla(cliente.address, new Uint8Array(31)), /32 bytes/);
  assert.equal(nuevaSemillaPoscuantica().length, 32);
  assert.notDeepEqual(nuevaSemillaPoscuantica(), nuevaSemillaPoscuantica());
});

test('publicar: la firma de las dos claves ata la poscuántica a la cuenta y a su clave de siempre', async () => {
  const k = await claveDe(trabajador, semilla(3));
  const pq = k.poscuantica!.publica;
  const firma = await trabajador.signMessage({ message: mensajeParaPublicarClave(trabajador.address, k.publica) });
  const firma2 = await trabajador.signMessage({ message: mensajeParaPublicarClaves(trabajador.address, k.publica, pq, F) });
  // El texto EXACTO: el buzón tiene su copia (bot/src/buzon.ts) y su prueba fija el mismo.
  assert.equal(
    mensajeParaPublicarClaves(trabajador.address, k.publica, pq, F),
    `Panal · mis claves públicas de cifrado · v2\n\nCuenta: ${trabajador.address}\nClave: ${k.publica}\nPoscuántica: ${huellaPoscuantica(pq)}\nFecha: ${F}`,
  );
  assert.match(huellaPoscuantica(pq), /^0x[0-9a-f]{64}$/);

  const base = { cuenta: trabajador.address, clave: k.publica, firma };
  assert.deepEqual(await destinatarioDe(base), { cuenta: trabajador.address, clave: k.publica }, 'sin la poscuántica, la de siempre');
  assert.deepEqual(await destinatarioDe({ ...base, poscuantica: pq, firma2, fecha: F }), { cuenta: trabajador.address, clave: k.publica, poscuantica: pq });

  // El buzón cambia la poscuántica por otra (la suya): la firma no cuadra, se cifra como siempre.
  const otra = clavePoscuanticaDeSemilla(trabajador.address, semilla(99)).publica;
  assert.equal((await destinatarioDe({ ...base, poscuantica: otra, firma2, fecha: F }))!.poscuantica, undefined);
  // La firma de las dos, de otra cuenta.
  const ajena = await juez.signMessage({ message: mensajeParaPublicarClaves(trabajador.address, k.publica, pq, F) });
  assert.equal((await destinatarioDe({ ...base, poscuantica: pq, firma2: ajena, fecha: F }))!.poscuantica, undefined);
  // La firma de las dos, hecha con OTRA clave de siempre (una vieja): no vale con esta.
  const vieja = await claveDe(juez);
  const conVieja = await trabajador.signMessage({ message: mensajeParaPublicarClaves(trabajador.address, vieja.publica, pq, F) });
  assert.equal((await destinatarioDe({ ...base, poscuantica: pq, firma2: conVieja, fecha: F }))!.poscuantica, undefined);
  // La firma es de otra fecha que la que sirve el buzón, o no sirve fecha: sin la poscuántica.
  assert.equal((await destinatarioDe({ ...base, poscuantica: pq, firma2, fecha: F + 1 }))!.poscuantica, undefined);
  assert.equal((await destinatarioDe({ ...base, poscuantica: pq, firma2 }))!.poscuantica, undefined);
  // La de siempre no es suya: nada.
  assert.equal(await destinatarioDe({ ...base, firma: ajena, poscuantica: pq, firma2, fecha: F }), null);
});

test('una clave poscuántica trucada no se acepta aunque venga firmada', async () => {
  const k = await claveDe(trabajador, semilla(3));
  const trucada = deBase64(k.poscuantica!.publica);
  trucada[0] = 0xff;
  trucada[1]! |= 0x0f; // un coeficiente de ML-KEM ≥ q
  const pq = aBase64(trucada);
  assert.equal(esClavePoscuanticaValida(pq), false);
  assert.equal(esClavePoscuanticaValida(k.poscuantica!.publica), true);
  assert.equal(esClavePoscuanticaValida(aBase64(new Uint8Array(XWING.publica - 1))), false);
  const firma = await trabajador.signMessage({ message: mensajeParaPublicarClave(trabajador.address, k.publica) });
  const firma2 = await trabajador.signMessage({ message: mensajeParaPublicarClaves(trabajador.address, k.publica, pq, F) });
  assert.equal((await destinatarioDe({ cuenta: trabajador.address, clave: k.publica, firma, poscuantica: pq, firma2, fecha: F }))!.poscuantica, undefined);
  assert.throws(() => cifrarTexto('x', [{ cuenta: trabajador.address, clave: k.publica, poscuantica: pq }]));
});

/* ── los sobres ───────────────────────────────────────────────────────── */

test('un sobre mixto: cada uno abre lo suyo; quien tiene poscuántica, SOLO con ella', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kc = await claveDe(cliente); // sin semilla: la web con MetaMask
  const t = cifrarTexto('confidencial ñ 🐝', [destino(trabajador, kt), destino(cliente, kc)]);
  const s = sobre(t);
  const delTrabajador = s.para.find((p) => p.a === trabajador.address.toLowerCase())!;
  const delCliente = s.para.find((p) => p.a === cliente.address.toLowerCase())!;
  assert.equal(deBase64(delTrabajador.x!).length, XWING.cifrado);
  assert.equal(delCliente.x, undefined);

  assert.equal(descifrarTexto(t, trabajador.address, kt), 'confidencial ñ 🐝');
  assert.equal(descifrarTexto(t, cliente.address, kc), 'confidencial ñ 🐝');
  assert.equal(descifrarTexto(t, cliente.address, kc.secreta), 'confidencial ñ 🐝', 'solo la secreta, como antes');
  // Sin su semilla no lo abre: la clave de siempre no sirve para su parte.
  assert.throws(() => descifrarTexto(t, trabajador.address, kt.secreta), /poscuántica/);
  assert.throws(() => descifrarTexto(t, trabajador.address, { secreta: kt.secreta, publica: kt.publica }), /poscuántica/);
  // Con otra semilla, tampoco.
  assert.throws(() => descifrarTexto(t, trabajador.address, { ...kt, poscuantica: clavePoscuanticaDeSemilla(trabajador.address, semilla(4)) }));
  // Y no es poscuántico entero: el cliente lo tiene en X25519.
  assert.equal(esPoscuantico(t), false);
});

test('no queda copia en X25519 para quien tiene poscuántica: quitarle `x` no lo abre con la de siempre', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const t = cifrarTexto('secreto', [destino(trabajador, kt)]);
  const s = JSON.parse(t) as { para: { x?: string }[] };
  delete s.para[0]!.x;
  assert.throws(() => descifrarTexto(JSON.stringify(s), trabajador.address, kt), /no es la que se usó/);
});

test('poscuántico entero solo si todos lo son, también los accesos', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kc = await claveDe(cliente, semilla(5));
  const kj = await claveDe(juez); // un juez sin semilla
  const kjpq = await claveDe(juez, semilla(6));
  const t = cifrarTexto('todo poscuántico', [destino(trabajador, kt), destino(cliente, kc)]);
  assert.equal(esPoscuantico(t), true);

  const accesoPq = concederAcceso(t, cliente.address, kc, destino(juez, kjpq));
  assert.equal(accesoPq.e, undefined);
  assert.equal(deBase64(accesoPq.x!).length, XWING.cifrado);
  assert.equal(esPoscuantico(t, [accesoPq]), true);
  assert.equal(descifrarTexto(t, juez.address, kjpq, [accesoPq]), 'todo poscuántico');
  assert.throws(() => descifrarTexto(t, juez.address, kjpq.secreta, [accesoPq]), /poscuántica/);

  const accesoClasico = concederAcceso(t, trabajador.address, kt, destino(juez, kj));
  assert.equal(accesoClasico.x, undefined);
  assert.equal(typeof accesoClasico.e, 'string');
  assert.equal(descifrarTexto(t, juez.address, kj, [accesoClasico]), 'todo poscuántico');
  assert.equal(esPoscuantico(t, [accesoPq, accesoClasico]), false, 'un acceso en X25519 lo deja abierto por ahí');
  // Un acceso clásico de OTRO objeto no cuenta.
  const otro = cifrarTexto('otro', [destino(cliente, kc)]);
  const deOtro = concederAcceso(otro, cliente.address, kc, destino(juez, kj));
  assert.equal(esPoscuantico(t, [deOtro]), true);
});

test('un acceso se puede dar desde una parte clásica a una poscuántica, y al revés', async () => {
  const kc = await claveDe(cliente); // clásico
  const kt = await claveDe(trabajador, semilla(3));
  const kj = await claveDe(juez, semilla(6));
  const t = cifrarTexto('mixto', [destino(trabajador, kt), destino(cliente, kc)]);
  const a1: Acceso = concederAcceso(t, cliente.address, kc.secreta, destino(juez, kj));
  assert.equal(descifrarTexto(t, juez.address, kj, [a1]), 'mixto');
  const kj2 = await claveDe(juez);
  const a2 = concederAcceso(t, trabajador.address, kt, destino(juez, kj2));
  assert.equal(descifrarTexto(t, juez.address, kj2.secreta, [a2]), 'mixto');
  // Quien tiene poscuántica y no trae su semilla no puede dar acceso.
  assert.throws(() => concederAcceso(t, trabajador.address, kt.secreta, destino(juez, kj2)), /poscuántica/);
});

test('archivos de una pieza y por trozos, con su acceso', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kc = await claveDe(cliente, semilla(5));
  const kj = await claveDe(juez, semilla(6));
  const para = [destino(trabajador, kt), destino(cliente, kc)];
  const plano = new TextEncoder().encode('un PDF cualquiera'.repeat(100));

  const uno = cifrarArchivo(plano, para);
  assert.deepEqual(descifrarArchivo(uno, cliente.address, kc), plano);
  assert.equal(esPoscuantico(uno), true);
  const a = concederAcceso(uno, trabajador.address, kt, destino(juez, kj));
  assert.deepEqual(descifrarArchivo(uno, juez.address, kj, [a]), plano);

  const grande = new Uint8Array(1024 * 1024 * 2 + 77).map((_, i) => i % 251);
  const g = await cifrarArchivoPorTrozos(grande, para);
  const primeros = g.bytes.subarray(0, largoDeCabecera(g.bytes)!);
  assert.equal(esPoscuanticoArchivo(g.hash, primeros), true);
  const ag = concederAccesoAArchivo(g.hash, primeros, cliente.address, kc, destino(juez, kj));
  assert.equal(esPoscuanticoArchivo(g.hash, primeros, [ag]), true);
  for (const [yo, k, accesos] of [
    [trabajador.address, kt, []],
    [juez.address, kj, [ag]],
  ] as const) {
    const abrir = new AbrirArchivoGrande({ yo, secreta: k, accesos: [...accesos], hash: g.hash, size: g.bytes.length });
    const partes: Uint8Array[] = [];
    for (let i = 0; i < g.bytes.length; i += 300_000) partes.push(...(await abrir.empujar(g.bytes.subarray(i, i + 300_000))));
    partes.push(...(await abrir.terminar()));
    assert.deepEqual(Buffer.concat(partes), Buffer.from(grande));
  }
});

test('un acceso falso delante no tapa el bueno: texto, archivo y archivo por trozos', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kc = await claveDe(cliente, semilla(5));
  const kj = await claveDe(juez, semilla(6));
  const para = [destino(trabajador, kt), destino(cliente, kc)];
  // Los dos falsos posibles: basura con buena forma, y un sobre que SÍ se abre
  // pero trae la clave de otra cosa (el de otro texto, con el objeto cambiado).
  const otro = cifrarTexto('otra cosa', [destino(cliente, kc)]);
  const deOtro = concederAcceso(otro, cliente.address, kc, destino(juez, kj));
  const falsos = (bueno: Acceso): Acceso[] => {
    const x = deBase64(bueno.x!);
    x[40]! ^= 1;
    return [{ ...bueno, x: aBase64(x) }, { ...deOtro, o: bueno.o }];
  };

  const t = cifrarTexto('la prueba buena', para);
  const at = concederAcceso(t, cliente.address, kc, destino(juez, kj));
  assert.equal(descifrarTexto(t, juez.address, kj, [...falsos(at), at]), 'la prueba buena');
  assert.throws(() => descifrarTexto(t, juez.address, kj, falsos(at)), 'solo con falsos no se abre');

  // Y quien lo da a otro con falsos delante, da el que abre.
  const segundo = await claveDe(otraCuenta, semilla(9));
  const pasado = concederAcceso(t, juez.address, kj, destino(otraCuenta, segundo), [...falsos(at), at]);
  assert.equal(descifrarTexto(t, otraCuenta.address, segundo, [pasado]), 'la prueba buena');

  const plano = new TextEncoder().encode('un PDF cualquiera'.repeat(100));
  const uno = cifrarArchivo(plano, para);
  const au = concederAcceso(uno, trabajador.address, kt, destino(juez, kj));
  assert.deepEqual(descifrarArchivo(uno, juez.address, kj, [...falsos(au), au]), plano);

  const grande = new Uint8Array(1024 * 1024 * 2 + 77).map((_, i) => i % 251);
  const g = await cifrarArchivoPorTrozos(grande, para);
  const cab = g.bytes.subarray(0, largoDeCabecera(g.bytes)!);
  const ag = concederAccesoAArchivo(g.hash, cab, cliente.address, kc, destino(juez, kj));
  const abrir = new AbrirArchivoGrande({ yo: juez.address, secreta: kj, accesos: [...falsos(ag), ag], hash: g.hash, size: g.bytes.length });
  const partes: Uint8Array[] = [];
  for (let i = 0; i < g.bytes.length; i += 300_000) partes.push(...(await abrir.empujar(g.bytes.subarray(i, i + 300_000))));
  partes.push(...(await abrir.terminar()));
  assert.deepEqual(Buffer.concat(partes), Buffer.from(grande));
});

test('un sobre cambiado en la parte poscuántica no se abre', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const t = cifrarTexto('intacto', [destino(trabajador, kt)]);
  const s = JSON.parse(t) as { para: { x: string }[] };
  const x = deBase64(s.para[0]!.x);
  for (const j of [0, 700, 1087, 1088, 1119]) {
    const y = new Uint8Array(x);
    y[j]! ^= 1;
    s.para[0]!.x = aBase64(y);
    assert.throws(() => descifrarTexto(JSON.stringify(s), trabajador.address, kt), `byte ${j}`);
  }
  s.para[0]!.x = aBase64(x.subarray(0, 1119));
  assert.throws(() => descifrarTexto(JSON.stringify(s), trabajador.address, kt), /dañado/);
});

/* ── abrir con la app (la web sin semilla) ─────────────────────────────── */

test('la web saca la parte que necesita; la app la abre con su semilla y la web abre el sobre con esa llave', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kc = await claveDe(cliente); // la web: sin semilla
  const t = cifrarTexto('para abrir con la app', [destino(trabajador, kt), destino(cliente, kc)]);
  const parte = partePoscuanticaDe(t, trabajador.address)!;
  assert.ok(esPartePoscuantica(parte));
  assert.equal(partePoscuanticaDe(t, cliente.address), null, 'la del cliente va en X25519: no hay nada que pedir');
  assert.equal(partePoscuanticaDe(t, juez.address), null, 'quien no está no tiene parte');
  const llave = abrirPartePoscuantica(parte, trabajador.address, kt.poscuantica!)!;
  assert.equal(llave.length, 32);
  // La web, sin semilla, con la llave que le dio la app.
  const enLaWeb: ClaveDeCifrado = { secreta: kt.secreta, publica: kt.publica, abiertas: new Map([[parte.x, llave]]) };
  assert.equal(descifrarTexto(t, trabajador.address, enLaWeb), 'para abrir con la app');
  assert.throws(() => descifrarTexto(t, trabajador.address, { secreta: kt.secreta, publica: kt.publica }), /poscuántica/);
  // Una llave equivocada no abre: la etiqueta del contenido lo nota.
  assert.throws(() => descifrarTexto(t, trabajador.address, { ...enLaWeb, abiertas: new Map([[parte.x, new Uint8Array(32)]]) }), /dañado/);
});

test('abrir una parte con la semilla: solo la de esta cuenta y esta semilla, intacta', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const t = cifrarTexto('x', [destino(trabajador, kt)]);
  const parte = partePoscuanticaDe(t, trabajador.address)!;
  assert.ok(abrirPartePoscuantica(parte, trabajador.address, kt.poscuantica!));
  assert.equal(abrirPartePoscuantica(parte, juez.address, kt.poscuantica!), null, 'con otra cuenta (la sal es la cuenta)');
  assert.equal(abrirPartePoscuantica(parte, trabajador.address, clavePoscuanticaDeSemilla(trabajador.address, semilla(4))), null, 'con otra semilla');
  const k = deBase64(parte.k);
  k[5]! ^= 1;
  assert.equal(abrirPartePoscuantica({ ...parte, k: aBase64(k) }, trabajador.address, kt.poscuantica!), null, 'envoltura cambiada');
  const x = deBase64(parte.x);
  x[100]! ^= 1;
  assert.equal(abrirPartePoscuantica({ ...parte, x: aBase64(x) }, trabajador.address, kt.poscuantica!), null, 'cifrado X-Wing cambiado');
  for (const mala of [{ ...parte, x: parte.x.slice(1) }, { ...parte, n: '' }, { ...parte, k: parte.k + 'A' }, { x: 1, n: 2, k: 3 }, null, 'parte']) {
    assert.equal(esPartePoscuantica(mala), false);
    assert.equal(abrirPartePoscuantica(mala as never, trabajador.address, kt.poscuantica!), null);
  }
  assert.equal(MAX_PARTES_POSCUANTICAS, 40);
});

test('partes de accesos, de archivos y de archivos grandes', async () => {
  const kt = await claveDe(trabajador, semilla(3));
  const kj = await claveDe(juez, semilla(6));
  const para = [destino(trabajador, kt)];
  const t = cifrarTexto('con acceso', para);
  const a = concederAcceso(t, trabajador.address, kt, destino(juez, kj));
  const pa = partePoscuanticaDe(t, juez.address, [a])!;
  assert.equal(pa.x, a.x, 'la del juez sale de su acceso');
  const juezEnLaWeb: ClaveDeCifrado = { secreta: kj.secreta, publica: kj.publica, abiertas: new Map([[pa.x, abrirPartePoscuantica(pa, juez.address, kj.poscuantica!)!]]) };
  assert.equal(descifrarTexto(t, juez.address, juezEnLaWeb, [a]), 'con acceso');
  // Desde la web, con la llave que dio la app, también se puede dar acceso a otro.
  const kc = await claveDe(cliente);
  const a2 = concederAcceso(t, juez.address, juezEnLaWeb, destino(cliente, kc), [a]);
  assert.equal(descifrarTexto(t, cliente.address, kc, [a, a2]), 'con acceso');

  const uno = cifrarArchivo(new TextEncoder().encode('pdf'), para);
  const pu = partePoscuanticaDe(uno, trabajador.address)!;
  const enLaWeb: ClaveDeCifrado = { secreta: kt.secreta, publica: kt.publica, abiertas: new Map([[pu.x, abrirPartePoscuantica(pu, trabajador.address, kt.poscuantica!)!]]) };
  assert.equal(new TextDecoder().decode(descifrarArchivo(uno, trabajador.address, enLaWeb)), 'pdf');

  const g = await cifrarArchivoPorTrozos(new Uint8Array(1024 * 1024 + 5).fill(1), para);
  const primeros = g.bytes.subarray(0, largoDeCabecera(g.bytes)!);
  const pg = partePoscuanticaDe({ hash: g.hash, primeros }, trabajador.address)!;
  const llaves = new Map([[pg.x, abrirPartePoscuantica(pg, trabajador.address, kt.poscuantica!)!]]);
  const abrir = new AbrirArchivoGrande({ yo: trabajador.address, secreta: { secreta: kt.secreta, publica: kt.publica, abiertas: llaves }, hash: g.hash, size: g.bytes.length });
  const partes = [...(await abrir.empujar(g.bytes)), ...(await abrir.terminar())];
  assert.equal(Buffer.concat(partes).length, 1024 * 1024 + 5);
});

test('el puente: las llaves vuelven selladas para la clave de un solo uso de la web, y solo ella las abre', () => {
  const web = nuevaClaveDeUnUso();
  const llaves = [new Uint8Array(32).fill(1), null, new Uint8Array(32).fill(3)];
  const sellado = sellarLlaves(llaves, trabajador.address, web.publica);
  assert.ok(!JSON.stringify(sellado).includes(aBase64(llaves[0]!)), 'no viajan en claro');
  assert.deepEqual(abrirLlavesSelladas(sellado, trabajador.address, web, 3), llaves);
  const nada = [null, null, null];
  assert.deepEqual(abrirLlavesSelladas(sellado, trabajador.address, nuevaClaveDeUnUso(), 3), nada, 'otra clave de un solo uso');
  assert.deepEqual(abrirLlavesSelladas(sellado, juez.address, web, 3), nada, 'otra cuenta');
  const c = deBase64(sellado.c);
  c[0]! ^= 1;
  assert.deepEqual(abrirLlavesSelladas({ ...sellado, c: aBase64(c) }, trabajador.address, web, 3), nada, 'cambiado por el camino');
  assert.deepEqual(abrirLlavesSelladas({ abiertas: [aBase64(llaves[0]!)] }, trabajador.address, web, 1), [null], 'sin sellar');
  assert.throws(() => sellarLlaves(llaves, trabajador.address, web.publica.slice(1)), /no es válida/);
  assert.notEqual(nuevaClaveDeUnUso().publica, web.publica);
});

/* ── lo de antes ──────────────────────────────────────────────────────── */

test('lo cifrado con el SDK de antes (0.38.1) se abre igual, con o sin semilla', async () => {
  const f = JSON.parse(readFileSync(new URL('./vectores/sobres-de-antes.json', import.meta.url), 'utf8')) as {
    texto: string;
    archivo: string;
    acceso: Acceso;
    grande: { hash: Hex; bytes: string };
    accesoGrande: Acceso;
  };
  for (const s of [undefined, semilla(3)]) {
    const kc = await claveDe(cliente, s);
    const kt = await claveDe(trabajador, s);
    const kj = await claveDe(juez, s);
    assert.equal(descifrarTexto(f.texto, cliente.address, kc), 'Encargo de antes de la poscuántica: ñandú 🐝');
    assert.equal(descifrarTexto(f.texto, juez.address, kj, [f.acceso]), 'Encargo de antes de la poscuántica: ñandú 🐝');
    assert.equal(new TextDecoder().decode(descifrarArchivo(new Uint8Array(Buffer.from(f.archivo, 'base64')), trabajador.address, kt)), 'archivo viejo');
    const bytes = new Uint8Array(Buffer.from(f.grande.bytes, 'base64'));
    const abrir = new AbrirArchivoGrande({ yo: juez.address, secreta: kj, accesos: [f.accesoGrande], hash: f.grande.hash, size: bytes.length });
    const partes = [...(await abrir.empujar(bytes)), ...(await abrir.terminar())];
    assert.deepEqual(Buffer.concat(partes), Buffer.alloc(1500, 7));
    assert.equal(esPoscuantico(f.texto), false);
  }
});

test('sin nadie con poscuántica, el sobre es igual que antes: sin `x` en ningún sitio', async () => {
  const kc = await claveDe(cliente);
  const kt = await claveDe(trabajador);
  const t = cifrarTexto('igual que antes', [destino(trabajador, kt), destino(cliente, kc)]);
  for (const p of sobre(t).para) assert.deepEqual(Object.keys(p), ['a', 'n', 'k']);
  const a = concederAcceso(t, cliente.address, kc, destino(juez, await claveDe(juez)));
  assert.deepEqual(Object.keys(a), ['o', 'a', 'e', 'n', 'k']);
});

/* ── el cliente, contra un buzón local ────────────────────────────────── */

/**
 * Un buzón que guarda lo que le publican (sin comprobar: eso lo hace quien lee)
 * y un RPC que no sabe nada. `deAntes`: como el de antes de la poscuántica,
 * con un cuerpo de 2 KB como mucho y guardando solo la clave de siempre.
 */
async function buzonFalso(o: { deAntes?: boolean } = {}) {
  const claves = new Map<string, Record<string, unknown>>();
  const cuerpos: Record<string, unknown>[] = [];
  const leer = (req: IncomingMessage) =>
    new Promise<string>((ok) => {
      let b = '';
      req.on('data', (d) => (b += d));
      req.on('end', () => ok(b));
    });
  const json = (res: ServerResponse, status: number, cuerpo: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(cuerpo));
  };
  const server = createServer(async (req, res) => {
    const m = /^\/buzon\/(0x[0-9a-fA-F]{40})\/clave$/.exec(req.url ?? '');
    const raw = await leer(req);
    if (!m) {
      // El RPC: viem prueba ERC-6492 y, al fallar, recupera la firma en local.
      const r = JSON.parse(raw || '{}') as { id?: number };
      return json(res, 200, { jsonrpc: '2.0', id: r.id ?? 1, error: { code: -32601, message: 'no' } });
    }
    const cuenta = getAddress(m[1]!);
    if (req.method === 'GET') return claves.has(cuenta) ? json(res, 200, { cuenta, ...claves.get(cuenta) }) : json(res, 404, { error: 'no key' });
    if (o.deAntes && raw.length > 2_048) return json(res, 413, { error: 'body too large' });
    const b = JSON.parse(raw) as Record<string, unknown>;
    cuerpos.push(b);
    if (o.deAntes) {
      claves.set(cuenta, { clave: b.clave, firma: b.firma });
      return json(res, 200, { ok: true });
    }
    // Como el de verdad: una publicación con poscuántica más vieja que la guardada no entra.
    const antes = claves.get(cuenta);
    if (typeof b.poscuantica === 'string' && typeof antes?.fecha === 'number' && (b.fecha as number) <= antes.fecha) {
      return json(res, 409, { error: 'older than the published keys' });
    }
    claves.set(cuenta, b);
    return json(res, 200, { ok: true, poscuantica: typeof b.poscuantica === 'string' });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, claves, cuerpos, cerrar: () => new Promise<void>((ok) => server.close(() => ok())) };
}

const clienteDe = (cuenta: Cuenta, url: string, postQuantumSeed?: Uint8Array) =>
  new PanalClient({ account: cuenta, rpcUrl: url, buzonUrl: `${url}/buzon`, indexerUrl: null, ...(postQuantumSeed ? { postQuantumSeed } : {}) });

test('cliente: publica las dos claves una vez, las lee comprobadas y cifra el encargo con la poscuántica', async () => {
  const b = await buzonFalso();
  try {
    const persona = clienteDe(trabajador, b.url, semilla(3));
    const r = await persona.publishEncryptionKey();
    assert.equal(r.poscuantica, true);
    assert.equal(r.cambio, false);
    assert.equal(b.cuerpos.length, 1);
    assert.equal(typeof b.cuerpos[0]!.firma2, 'string');
    // Otra vez: nada que firmar ni que mandar.
    assert.deepEqual(await persona.publishEncryptionKey(), { publica: r.publica, cambio: false, poscuantica: true });
    assert.equal(b.cuerpos.length, 1);

    const quienContrata = clienteDe(cliente, b.url, semilla(5));
    const d = await quienContrata.getRecipient(trabajador.address);
    assert.equal(d!.poscuantica, (await persona.encryptionKey()).poscuantica!.publica);
    assert.equal(await quienContrata.getPublicKey(trabajador.address), r.publica);

    const cifrado = await quienContrata.encryptBriefFor(trabajador.address, 'hazme esto', [{ name: 'a.txt', bytes: new TextEncoder().encode('adjunto') }]);
    assert.ok(cifrado);
    assert.equal(esPoscuantico(cifrado.brief), true, 'los dos tienen poscuántica');
    assert.match(await persona.decryptText(cifrado.brief), /^hazme esto/);
    assert.match(await quienContrata.decryptText(cifrado.brief), /^hazme esto/);
    assert.equal(new TextDecoder().decode(await persona.decryptFile(cifrado.archivos[0]!.bytes)), 'adjunto');

    // Sin su semilla (otro programa con la misma wallet), no lo abre, y lo dice.
    await assert.rejects(clienteDe(trabajador, b.url).decryptText(cifrado.brief), /poscuántica/);
  } finally {
    await b.cerrar();
  }
});

test('cliente: quien no tiene semilla cifra con la poscuántica del otro, pero el sobre no es poscuántico entero', async () => {
  const b = await buzonFalso();
  try {
    await clienteDe(trabajador, b.url, semilla(3)).publishEncryptionKey();
    const web = clienteDe(cliente, b.url);
    assert.equal((await web.publishEncryptionKey()).poscuantica, false);
    const cifrado = (await web.encryptBriefFor(trabajador.address, 'desde la web'))!;
    const s = sobre(cifrado.brief);
    assert.equal(typeof s.para.find((p) => p.a === trabajador.address.toLowerCase())!.x, 'string');
    assert.equal(s.para.find((p) => p.a === cliente.address.toLowerCase())!.x, undefined);
    assert.equal(esPoscuantico(cifrado.brief), false);
  } finally {
    await b.cerrar();
  }
});

test('cliente: con un buzón de antes publica al menos la de siempre, y no dice que publicó la poscuántica', async () => {
  const b = await buzonFalso({ deAntes: true });
  try {
    const r = await clienteDe(trabajador, b.url, semilla(3)).publishEncryptionKey();
    assert.equal(r.poscuantica, false);
    assert.equal(b.claves.get(trabajador.address)!.poscuantica, undefined);
    assert.equal((await clienteDe(cliente, b.url).getRecipient(trabajador.address))!.poscuantica, undefined);
  } finally {
    await b.cerrar();
  }
});

test('cliente: una semilla nueva sustituye a la vieja con una fecha más nueva, aunque el reloj vaya atrasado', async () => {
  const b = await buzonFalso();
  try {
    await clienteDe(trabajador, b.url, semilla(3)).publishEncryptionKey();
    const vieja = { ...b.cuerpos[0]! };
    // Lo publicado lleva una fecha del futuro (otro reloj): la nueva tiene que ser aún más nueva.
    b.claves.set(trabajador.address, { ...vieja, fecha: (vieja.fecha as number) + 86_400 });
    // La fecha publicada ya no cuadra con su firma: quien lee no ve la poscuántica, y se vuelve a publicar.
    assert.equal((await clienteDe(cliente, b.url).getRecipient(trabajador.address))!.poscuantica, undefined);
    const r = await clienteDe(trabajador, b.url, semilla(7)).publishEncryptionKey();
    assert.equal(r.poscuantica, true);
    const nueva = b.claves.get(trabajador.address)!;
    assert.equal(nueva.fecha, (vieja.fecha as number) + 86_401);
    assert.equal(
      (await clienteDe(cliente, b.url).getRecipient(trabajador.address))!.poscuantica,
      clavePoscuanticaDeSemilla(trabajador.address, semilla(7)).publica,
    );
    // Volver a mandar la publicación vieja (sus firmas son públicas) no entra.
    const otra = await fetch(`${b.url}/buzon/${trabajador.address}/clave`, { method: 'POST', body: JSON.stringify(vieja) });
    assert.equal(otra.status, 409);
  } finally {
    await b.cerrar();
  }
});

test('cliente: añadir la poscuántica a una clave ya publicada no pide otra firma de la de siempre', async () => {
  const b = await buzonFalso();
  try {
    await clienteDe(trabajador, b.url).publishEncryptionKey();
    const firmaDeAntes = b.claves.get(trabajador.address)!.firma;
    const r = await clienteDe(trabajador, b.url, semilla(3)).publishEncryptionKey();
    assert.equal(r.poscuantica, true);
    assert.equal(r.cambio, false, 'la de siempre es la misma');
    assert.equal(b.cuerpos.length, 2);
    assert.equal(b.cuerpos[1]!.firma, firmaDeAntes);
  } finally {
    await b.cerrar();
  }
});
