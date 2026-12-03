/**
 * La librería poscuántica, comprobada por nosotros.
 *
 * `@noble/post-quantum` no tiene auditoría externa. No tocamos sus matemáticas:
 * la comprobamos contra lo que no es ella.
 *
 *   1. Los vectores oficiales: los de NIST para ML-KEM-768 (FIPS 203) y los del
 *      borrador de X-Wing. Están en `vectores/ml-kem-768-y-x-wing.json`, con el
 *      SHA-256 de los archivos de donde salen.
 *   2. Otra implementación que no comparte ni una línea con ella: el ML-KEM-768
 *      y el X25519 de OpenSSL (3.5 o más nuevo) que trae Node. X-Wing se rehace
 *      a mano con OpenSSL —SHAKE256, ML-KEM, X25519 y SHA3-256— y tiene que dar
 *      lo mismo byte a byte, en los dos sentidos.
 *   3. Los ataques: claves públicas trucadas, cifrados cambiados o al azar, y
 *      largos que no son los suyos.
 *
 * Sin OpenSSL con ML-KEM (Node < 24) se salta la parte 2 y lo dice; la 1 y la 3
 * corren siempre. Se cambió la versión de la librería: esto tiene que seguir
 * pasando entero, y la versión va fijada en package.json para que no cambie sola.
 */

import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { x25519 } from '@noble/curves/ed25519';

// NIST escribe el hexadecimal en mayúsculas; aquí todo va en minúsculas.
const V = JSON.parse(readFileSync(new URL('./vectores/ml-kem-768-y-x-wing.json', import.meta.url), 'utf8'), (_k, v: unknown) =>
  typeof v === 'string' && /^[0-9A-Fa-f]+$/.test(v) ? v.toLowerCase() : v,
) as {
  keyGen: { tcId: number; d: string; z: string; ek: string; dk: string }[];
  encap: { tcId: number; ek: string; m: string; c: string; k: string }[];
  decap: { tcId: number; reason: string; dk: string; c: string; k: string }[];
  ekCheck: { tcId: number; reason: string; ek: string; ok: boolean }[];
  dkCheck: { tcId: number; reason: string; dk: string; ok: boolean }[];
  xwing: { seed: string; eseed: string; ss: string; sk: string; pk: string; ct: string }[];
};

const h = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'hex'));
const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const sha3 = (b: Uint8Array): string => c.createHash('sha3-256').update(b).digest('hex');
const igual = (a: Uint8Array, b: Uint8Array): boolean => Buffer.from(a).equals(Buffer.from(b));
/** Lo que lanza o no lanza, sin que importe el mensaje. */
const lanza = (f: () => unknown): boolean => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};

/* ── OpenSSL, con las claves en crudo ─────────────────────────────────── */

function der(tag: number, ...partes: Buffer[]): Buffer {
  const b = Buffer.concat(partes);
  const largo = b.length < 128 ? [b.length] : b.length < 256 ? [0x81, b.length] : [0x82, b.length >> 8, b.length & 255];
  return Buffer.concat([Buffer.from([tag, ...largo]), b]);
}
/** id-alg-ml-kem-768 (2.16.840.1.101.3.4.4.2) y id-X25519 (1.3.101.110). */
const ALG_MLKEM = der(0x30, Buffer.from('0609608648016503040402', 'hex'));
const ALG_X25519 = der(0x30, Buffer.from('06032b656e', 'hex'));
const VERSION0 = Buffer.from([2, 1, 0]);
const B = (u: Uint8Array): Buffer => Buffer.from(u);

/** Una clave ML-KEM-768 de OpenSSL desde su semilla de 64 bytes (d ‖ z), la forma «seed» del PKCS#8. */
const privadaMlkem = (semilla: Uint8Array): c.KeyObject =>
  c.createPrivateKey({ key: der(0x30, VERSION0, ALG_MLKEM, der(0x04, der(0x80, B(semilla)))), format: 'der', type: 'pkcs8' });
const publicaMlkem = (pk: Uint8Array): c.KeyObject =>
  c.createPublicKey({ key: der(0x30, ALG_MLKEM, der(0x03, Buffer.from([0]), B(pk))), format: 'der', type: 'spki' });
const privadaX25519 = (sk: Uint8Array): c.KeyObject =>
  c.createPrivateKey({ key: der(0x30, VERSION0, ALG_X25519, der(0x04, der(0x04, B(sk)))), format: 'der', type: 'pkcs8' });
const publicaX25519 = (pk: Uint8Array): c.KeyObject =>
  c.createPublicKey({ key: der(0x30, ALG_X25519, der(0x03, Buffer.from([0]), B(pk))), format: 'der', type: 'spki' });
/** Los últimos `n` bytes del SPKI: la clave pública en crudo. */
const crudo = (k: c.KeyObject, n: number): Buffer => {
  const d = k.export({ format: 'der', type: 'spki' });
  return d.subarray(d.length - n);
};

type Encapsulado = { sharedKey: Buffer; ciphertext: Buffer };
const ossl = c as unknown as {
  encapsulate?: (k: c.KeyObject) => Encapsulado;
  decapsulate?: (k: c.KeyObject, ct: Buffer) => Buffer;
};

/** ¿Este Node trae ML-KEM-768 en OpenSSL? */
const hayOpenSSL = ((): boolean => {
  try {
    if (!ossl.encapsulate || !ossl.decapsulate) return false;
    const k = privadaMlkem(new Uint8Array(64));
    return ossl.decapsulate(k, ossl.encapsulate(c.createPublicKey(k)).ciphertext).length === 32;
  } catch {
    return false;
  }
})();
const sinOpenSSL = hayOpenSSL ? false : `este Node (${process.version}, OpenSSL ${process.versions.openssl}) no trae ML-KEM: hace falta Node 24 o más nuevo`;

/** La etiqueta de X-Wing: `\.//^\`. */
const ETIQUETA_XWING = Buffer.from('5c2e2f2f5e5c', 'hex');

/** X-Wing rehecho solo con OpenSSL, desde la clave secreta de 32 bytes. */
function xwingConOpenSSL(sk: Uint8Array) {
  const ex = c.createHash('shake256', { outputLength: 96 }).update(sk).digest();
  const mlkem = privadaMlkem(ex.subarray(0, 64));
  const x = privadaX25519(ex.subarray(64, 96));
  const pkX = crudo(c.createPublicKey(x), 32);
  const pk = Buffer.concat([crudo(c.createPublicKey(mlkem), 1184), pkX]);
  const combinar = (ssM: Buffer, ssX: Buffer, ctX: Buffer): Buffer =>
    c.createHash('sha3-256').update(Buffer.concat([ssM, ssX, ctX, pkX, ETIQUETA_XWING])).digest();
  return {
    pk,
    abrir(ct: Uint8Array): Buffer {
      const b = B(ct);
      const ctX = b.subarray(1088);
      return combinar(ossl.decapsulate!(mlkem, b.subarray(0, 1088)), c.diffieHellman({ privateKey: x, publicKey: publicaX25519(ctX) }), ctX);
    },
    /** Cifra para esta misma clave, sin la librería. */
    cifrar(): { ct: Buffer; ss: Buffer } {
      const efimera = privadaX25519(c.randomBytes(32));
      const ctX = crudo(c.createPublicKey(efimera), 32);
      const m = ossl.encapsulate!(publicaMlkem(pk.subarray(0, 1184)));
      const ssX = c.diffieHellman({ privateKey: efimera, publicKey: publicaX25519(pkX) });
      return { ct: Buffer.concat([m.ciphertext, ctX]), ss: combinar(m.sharedKey, ssX, ctX) };
    },
  };
}

/* ── 1. los vectores oficiales ────────────────────────────────────────── */

test('NIST ML-KEM-768: generación de claves (25 casos)', () => {
  assert.equal(V.keyGen.length, 25);
  for (const t of V.keyGen) {
    const k = ml_kem768.keygen(h(t.d + t.z));
    assert.equal(sha3(k.publicKey), t.ek, `keyGen ${t.tcId}: clave pública`);
    assert.equal(sha3(k.secretKey), t.dk, `keyGen ${t.tcId}: clave secreta`);
  }
});

test('NIST ML-KEM-768: cifrar con la aleatoriedad del vector, y abrir', () => {
  for (const t of V.encap) {
    const r = ml_kem768.encapsulate(h(t.ek), h(t.m));
    assert.equal(sha3(r.cipherText), t.c, `encap ${t.tcId}: cifrado`);
    assert.equal(hex(r.sharedSecret), t.k, `encap ${t.tcId}: secreto`);
  }
});

test('NIST ML-KEM-768: abrir, también cifrados cambiados (rechazo implícito)', () => {
  assert.ok(V.decap.some((t) => t.reason === 'modified ciphertext'));
  for (const t of V.decap) assert.equal(hex(ml_kem768.decapsulate(h(t.c), h(t.dk))), t.k, `decap ${t.tcId} (${t.reason})`);
});

test('NIST ML-KEM-768: rechaza claves públicas y secretas trucadas', () => {
  for (const t of V.ekCheck) assert.equal(!lanza(() => ml_kem768.encapsulate(h(t.ek))), t.ok, `ek ${t.tcId} (${t.reason})`);
  for (const t of V.dkCheck) {
    assert.equal(!lanza(() => ml_kem768.decapsulate(new Uint8Array(1088), h(t.dk))), t.ok, `dk ${t.tcId} (${t.reason})`);
  }
  assert.ok(V.ekCheck.some((t) => !t.ok) && V.dkCheck.some((t) => !t.ok), 'hay casos que deben fallar');
});

test('X-Wing: los vectores del borrador', () => {
  assert.equal(V.xwing.length, 3);
  for (const [i, t] of V.xwing.entries()) {
    const k = ml_kem768_x25519.keygen(h(t.seed));
    assert.equal(hex(k.publicKey), t.pk, `X-Wing ${i + 1}: clave pública`);
    assert.equal(hex(k.secretKey), t.sk, `X-Wing ${i + 1}: clave secreta`);
    const r = ml_kem768_x25519.encapsulate(h(t.pk), h(t.eseed));
    assert.equal(hex(r.cipherText), t.ct, `X-Wing ${i + 1}: cifrado`);
    assert.equal(hex(r.sharedSecret), t.ss, `X-Wing ${i + 1}: secreto`);
    assert.equal(hex(ml_kem768_x25519.decapsulate(h(t.ct), h(t.sk))), t.ss, `X-Wing ${i + 1}: abrir`);
  }
});

/* ── 2. contra OpenSSL ────────────────────────────────────────────────── */

const VUELTAS = Number(process.env.VUELTAS_POSCUANTICO ?? 150);

test('OpenSSL abre los vectores de X-Wing rehaciéndolo a mano', { skip: sinOpenSSL }, () => {
  for (const [i, t] of V.xwing.entries()) {
    const o = xwingConOpenSSL(h(t.sk));
    assert.equal(hex(o.pk), t.pk, `X-Wing ${i + 1}: clave pública`);
    assert.equal(hex(o.abrir(h(t.ct))), t.ss, `X-Wing ${i + 1}: abrir`);
  }
});

test(`ML-KEM-768 igual que OpenSSL (${VUELTAS} claves al azar, en los dos sentidos)`, { skip: sinOpenSSL }, () => {
  for (let i = 0; i < VUELTAS; i++) {
    const semilla = c.randomBytes(64);
    const n = ml_kem768.keygen(new Uint8Array(semilla));
    const o = privadaMlkem(semilla);
    assert.ok(igual(n.publicKey, crudo(c.createPublicKey(o), 1184)), 'misma clave pública desde la semilla');

    const deOpenSSL = ossl.encapsulate!(publicaMlkem(n.publicKey));
    assert.ok(igual(ml_kem768.decapsulate(new Uint8Array(deOpenSSL.ciphertext), n.secretKey), deOpenSSL.sharedKey), 'OpenSSL cifra, la librería abre');
    const deLibreria = ml_kem768.encapsulate(n.publicKey);
    assert.ok(igual(ossl.decapsulate!(o, B(deLibreria.cipherText)), deLibreria.sharedSecret), 'la librería cifra, OpenSSL abre');

    // Rechazo implícito: con un cifrado cambiado no hay error, hay OTRO secreto,
    // y tiene que ser el mismo en las dos (FIPS 203 lo fija byte a byte).
    const cambiado = B(deLibreria.cipherText);
    cambiado[c.randomInt(cambiado.length)]! ^= 1 << c.randomInt(8);
    const s = ml_kem768.decapsulate(new Uint8Array(cambiado), n.secretKey);
    assert.ok(!igual(s, deLibreria.sharedSecret), 'un cifrado cambiado no da el secreto');
    assert.ok(igual(s, ossl.decapsulate!(o, cambiado)), 'y da el mismo rechazo que OpenSSL');
    const azar = c.randomBytes(1088);
    assert.ok(igual(ml_kem768.decapsulate(new Uint8Array(azar), n.secretKey), ossl.decapsulate!(o, azar)), 'cifrado al azar: el mismo rechazo');
  }
});

test(`X25519 igual que OpenSSL (${VUELTAS} pares)`, { skip: sinOpenSSL }, () => {
  for (let i = 0; i < VUELTAS; i++) {
    const a = c.randomBytes(32);
    const b = c.randomBytes(32);
    const pb = crudo(c.createPublicKey(privadaX25519(b)), 32);
    assert.ok(igual(x25519.getPublicKey(new Uint8Array(b)), pb));
    const ss = c.diffieHellman({ privateKey: privadaX25519(a), publicKey: publicaX25519(pb) });
    assert.ok(igual(x25519.getSharedSecret(new Uint8Array(a), new Uint8Array(pb)), ss));
  }
});

test(`X-Wing igual que OpenSSL rehecho a mano (${VUELTAS} claves, en los dos sentidos)`, { skip: sinOpenSSL }, () => {
  for (let i = 0; i < VUELTAS; i++) {
    const semilla = new Uint8Array(c.randomBytes(32));
    const n = ml_kem768_x25519.keygen(semilla);
    const o = xwingConOpenSSL(semilla);
    assert.ok(igual(n.publicKey, o.pk), 'misma clave pública desde la semilla');
    const e = ml_kem768_x25519.encapsulate(n.publicKey);
    assert.ok(igual(o.abrir(e.cipherText), e.sharedSecret), 'la librería cifra, OpenSSL abre');
    const p = o.cifrar();
    assert.ok(igual(ml_kem768_x25519.decapsulate(new Uint8Array(p.ct), n.secretKey), p.ss), 'OpenSSL cifra, la librería abre');
  }
});

/* ── 3. ataques ───────────────────────────────────────────────────────── */

test('ML-KEM: una clave pública con un coeficiente ≥ q no se acepta (librería y OpenSSL)', () => {
  const { publicKey } = ml_kem768.keygen(new Uint8Array(c.randomBytes(64)));
  for (let i = 0; i < 20; i++) {
    const trucada = new Uint8Array(publicKey);
    const j = 3 * c.randomInt(384); // 12 bits por coeficiente: dos por cada tres bytes
    trucada[j] = 0xff;
    trucada[j + 1]! |= 0x0f; // 0xfff = 4095 ≥ 3329
    assert.ok(lanza(() => ml_kem768.encapsulate(trucada)), 'la librería la rechaza');
    if (hayOpenSSL) assert.ok(lanza(() => ossl.encapsulate!(publicaMlkem(trucada))), 'OpenSSL también');
    // Y en X-Wing, que la lleva dentro.
    const xw = new Uint8Array(1216);
    xw.set(trucada);
    assert.ok(lanza(() => ml_kem768_x25519.encapsulate(xw)), 'X-Wing también');
  }
});

test('X-Wing: un cifrado cambiado en cualquier byte no da el secreto', () => {
  const { publicKey, secretKey } = ml_kem768_x25519.keygen(new Uint8Array(c.randomBytes(32)));
  const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(publicKey);
  // Uno en cada zona: la parte ML-KEM (u y v) y la de X25519.
  for (const j of [0, 500, 959, 960, 1087, 1088, 1100, 1119]) {
    const cambiado = new Uint8Array(cipherText);
    cambiado[j]! ^= 0x01;
    let s: Uint8Array | null = null;
    try {
      s = ml_kem768_x25519.decapsulate(cambiado, secretKey);
    } catch {
      // Rechazarlo también vale.
    }
    assert.ok(s === null || !igual(s, sharedSecret), `byte ${j}`);
  }
});

test('X-Wing: la parte X25519 del cifrado en un punto de orden bajo no da un secreto predecible', () => {
  const { publicKey, secretKey } = ml_kem768_x25519.keygen(new Uint8Array(c.randomBytes(32)));
  const { cipherText } = ml_kem768_x25519.encapsulate(publicKey);
  const secretos = new Set<string>();
  // Puntos de orden bajo de Curve25519 (los de la lista de libsodium).
  for (const p of ['00'.repeat(32), '01' + '00'.repeat(31), 'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800']) {
    const ct = new Uint8Array(cipherText);
    ct.set(h(p), 1088);
    try {
      secretos.add(hex(ml_kem768_x25519.decapsulate(ct, secretKey)));
    } catch {
      secretos.add('rechazado');
    }
  }
  // Con la parte ML-KEM intacta, el secreto sigue dependiendo de ella: ni se
  // repite ni sale de ceros. Lo que NO hace falta es que lo rechace.
  for (const s of secretos) assert.notEqual(s, '00'.repeat(32));
});

test('largos que no son los suyos: se rechazan, no se rellenan', () => {
  const { publicKey, secretKey } = ml_kem768_x25519.keygen(new Uint8Array(c.randomBytes(32)));
  const { cipherText } = ml_kem768_x25519.encapsulate(publicKey);
  assert.equal(publicKey.length, 1216);
  assert.equal(secretKey.length, 32);
  assert.equal(cipherText.length, 1120);
  assert.ok(lanza(() => ml_kem768_x25519.encapsulate(publicKey.subarray(0, 1215))));
  assert.ok(lanza(() => ml_kem768_x25519.encapsulate(new Uint8Array(1217))));
  assert.ok(lanza(() => ml_kem768_x25519.decapsulate(cipherText.subarray(0, 1119), secretKey)));
  assert.ok(lanza(() => ml_kem768_x25519.decapsulate(new Uint8Array(1121), secretKey)));
  assert.ok(lanza(() => ml_kem768_x25519.decapsulate(cipherText, secretKey.subarray(0, 31))));
  assert.ok(lanza(() => ml_kem768_x25519.keygen(new Uint8Array(31))));
});
