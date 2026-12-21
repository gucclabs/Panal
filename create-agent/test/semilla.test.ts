/**
 * La semilla de la clave poscuántica del agente (template/src/semilla.ts): se
 * crea una vez, solo la lee su dueño, se reutiliza, la variable de entorno
 * manda, y algo que no es una semilla no arranca (una clave nueva dejaría sin
 * abrir lo cifrado para la de antes).
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ARCHIVO_SEMILLA, cerradoParaOtros, envAbierto, esGrupoPropio, protegerEnv, revisarSemilla, semillaPoscuantica } from '../template/src/semilla.js';

const carpeta = () => mkdtempSync(join(tmpdir(), 'semilla-'));

test('la primera vez la crea (32 bytes al azar, solo para su dueño) y después la reutiliza', () => {
  const ruta = join(carpeta(), ARCHIVO_SEMILLA);
  const a = semillaPoscuantica({}, ruta);
  assert.equal(a.origen, 'nueva');
  assert.equal(a.semilla.length, 32);
  assert.match(readFileSync(ruta, 'utf8'), /^[0-9a-f]{64}\n$/);
  if (process.platform !== 'win32') assert.equal(statSync(ruta).mode & 0o777, 0o600);
  const b = semillaPoscuantica({}, ruta);
  assert.equal(b.origen, 'archivo');
  assert.deepEqual(b.semilla, a.semilla);
  assert.notDeepEqual(semillaPoscuantica({}, join(carpeta(), ARCHIVO_SEMILLA)).semilla, a.semilla, 'otro agente, otra semilla');
});

test('PANAL_POSTQUANTUM_SEED manda sobre el archivo, y no crea ninguno', () => {
  const ruta = join(carpeta(), ARCHIVO_SEMILLA);
  const hex = 'ab'.repeat(32);
  const s = semillaPoscuantica({ PANAL_POSTQUANTUM_SEED: `0x${hex}` }, ruta);
  assert.equal(s.origen, 'entorno');
  assert.equal(Buffer.from(s.semilla).toString('hex'), hex);
  assert.equal(revisarSemilla({}, ruta).hay, false);
});

test('lo que no es una semilla no arranca, ni se sustituye en silencio', () => {
  assert.throws(() => semillaPoscuantica({ PANAL_POSTQUANTUM_SEED: 'corta' }, join(carpeta(), ARCHIVO_SEMILLA)), /32 bytes/);
  const ruta = join(carpeta(), ARCHIVO_SEMILLA);
  writeFileSync(ruta, 'esto no es hex\n');
  assert.throws(() => semillaPoscuantica({}, ruta), /forma de semilla/);
  assert.equal(readFileSync(ruta, 'utf8'), 'esto no es hex\n', 'el archivo roto no se pisa');
});

test('doctor la mira sin tocarla: si falta, si está rota y si la pueden leer otros', () => {
  const ruta = join(carpeta(), ARCHIVO_SEMILLA);
  assert.deepEqual(revisarSemilla({}, ruta).hay, false);
  semillaPoscuantica({}, ruta);
  const r = revisarSemilla({}, ruta);
  assert.ok(r.hay && r.valida && r.soloDueno && r.semilla?.length === 32);
  if (process.platform !== 'win32') {
    chmodSync(ruta, 0o644);
    assert.equal(revisarSemilla({}, ruta).soloDueno, false);
  }
  writeFileSync(ruta, 'roto');
  assert.equal(revisarSemilla({}, ruta).valida, false);
});

test('un .env que leen otros usuarios se cierra al arrancar (agentes de antes de la 0.41)', { skip: process.platform === 'win32' }, () => {
  const ruta = join(mkdtempSync(join(tmpdir(), 'env-')), '.env');
  writeFileSync(ruta, 'AGENT_PRIVATE_KEY=0x' + '1'.repeat(64));
  chmodSync(ruta, 0o644);
  assert.equal(envAbierto(ruta), true);
  assert.equal(protegerEnv(ruta), true);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.equal(envAbierto(ruta), false);
  // Ya cerrado no hace nada, y sin archivo tampoco.
  assert.equal(protegerEnv(ruta), false);
  assert.equal(envAbierto(join(tmpdir(), 'no-existe-' + Date.now(), '.env')), null);
});

test('640 de root con el grupo propio del agente cuenta como cerrado; con otro grupo, no', () => {
  const grupos = ['root:x:0:', 'adm:x:4:syslog,ana', 'mi-agente:x:990:', 'compartido:x:991:', 'equipo:x:992:'].join('\n');
  const usuarios = [
    'root:x:0:0:root:/root:/bin/bash',
    'mi-agente:x:990:990::/nonexistent:/usr/sbin/nologin',
    'uno:x:1001:991::/home/uno:/bin/bash',
    'dos:x:1002:991::/home/dos:/bin/bash',
  ].join('\n');
  assert.equal(esGrupoPropio(990, grupos, usuarios), true);
  assert.equal(esGrupoPropio(4, grupos, usuarios), false, 'con miembros añadidos');
  assert.equal(esGrupoPropio(991, grupos, usuarios), false, 'principal de dos usuarios');
  assert.equal(esGrupoPropio(992, grupos, usuarios), false, 'de nadie');
  assert.equal(esGrupoPropio(993, grupos, usuarios), false, 'no está en /etc/group (LDAP)');
  assert.equal(esGrupoPropio(990, null, usuarios), false, 'sin /etc/group');
  assert.equal(esGrupoPropio(0, grupos, usuarios), false);

  const propio = (gid: number) => esGrupoPropio(gid, grupos, usuarios);
  const archivo = (mode: number, uid: number, gid: number) => cerradoParaOtros({ mode: 0o100000 | mode, uid, gid }, propio);
  assert.equal(archivo(0o600, 990, 990), true, '600 de su dueño');
  assert.equal(archivo(0o640, 0, 990), true, 'root:mi-agente 640');
  assert.equal(archivo(0o640, 0, 991), false, 'root:compartido 640');
  assert.equal(archivo(0o640, 0, 4), false, 'root:adm 640');
  assert.equal(archivo(0o660, 0, 990), false, 'el grupo puede escribir');
  assert.equal(archivo(0o644, 0, 990), false, 'lo leen todos');
  assert.equal(archivo(0o640, 990, 990), false, 'del agente con su grupo: mejor 600, y el agente lo cierra solo');
  assert.equal(archivo(0o640, 0, 0), false, 'root:root 640');
});
