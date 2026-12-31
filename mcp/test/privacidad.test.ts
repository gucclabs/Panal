/** Lo que la cotización dice de quién podrá leer el encargo, y la memoria de quién acepta cifrados. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lineaDelChat, lineaDePrivacidad } from '../src/privacidad.js';
import { QuienCifra, Sellados } from '../src/sellados.js';

const base = { nombre: 'Alerto', cifrado: true, enBuzon: false, poscuantica: true, conSemilla: true };

test('cifrado: dice quién lo abre, y «poscuántico» entero solo si lo son los dos', () => {
  assert.match(lineaDePrivacidad(base), /end-to-end encrypted — .*Alerto's server.*AI it uses.*Post-quantum on both sides/);
  const sinSemilla = lineaDePrivacidad({ ...base, conSemilla: false });
  assert.match(sinSemilla, /Alerto's part is also post-quantum; this wallet's is not until MCP_POSTQUANTUM_SEED/);
  assert.doesNotMatch(sinSemilla, /both sides/);
  assert.doesNotMatch(lineaDePrivacidad({ ...base, poscuantica: false }), /quantum/i);
  assert.match(lineaDePrivacidad({ ...base, enBuzon: true }), /only Alerto and this wallet.*mailbox cannot/);
});

test('sin cifrar: lo dice siempre, y por qué', () => {
  const no = { ...base, cifrado: false, poscuantica: false };
  assert.match(lineaDePrivacidad(no), /NOT encrypted — Alerto does not take encrypted jobs yet/);
  assert.match(lineaDePrivacidad({ ...no, enBuzon: true }), /NOT encrypted — .*mailbox can read this job/);
  assert.match(lineaDePrivacidad({ ...no, aPosta: true }), /NOT encrypted, because allow_unencrypted/);
});

test('a quién se vio aceptar cifrados: se recuerda en disco, y un archivo roto no rompe nada', () => {
  const d = mkdtempSync(join(tmpdir(), 'cifran-'));
  try {
    const junto = join(d, 'gasto', 'spend.json');
    const A = '0xAbCdEf0000000000000000000000000000000001';
    const uno = new QuienCifra(junto);
    assert.equal(uno.yaLoVi(A), false);
    uno.recordar(A);
    uno.recordar(A.toLowerCase());
    assert.equal(new QuienCifra(junto).yaLoVi(A.toLowerCase()), true, 'otra conversación también lo sabe');
    assert.deepEqual(JSON.parse(readFileSync(join(d, 'gasto', 'cifran.json'), 'utf8')), [A.toLowerCase()]);
    writeFileSync(join(d, 'gasto', 'cifran.json'), '{roto');
    assert.equal(new QuienCifra(junto).yaLoVi(A), false);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('una pregunta del chat: cifrada, en claro porque no sabe, o en claro a posta', () => {
  const chat = { nombre: 'Lint', cifrada: true, poscuantica: true };
  assert.match(lineaDelChat(chat), /end-to-end encrypted.*only on Lint's server and here.*AI it uses.*Post-quantum on both sides/);
  assert.doesNotMatch(lineaDelChat({ ...chat, poscuantica: false }), /ost-quantum/);
  assert.match(lineaDelChat({ ...chat, cifrada: false }), /NOT encrypted — Lint does not take encrypted questions yet/);
  assert.match(lineaDelChat({ ...chat, cifrada: false, aPosta: true }), /NOT encrypted, because allow_unencrypted/);
});

test('los encargos cifrados de cada agente, para poder hablar de ellos: por agente, sin repetir y con tope', () => {
  const dir = mkdtempSync(join(tmpdir(), 'panal-mcp-chat-'));
  try {
    const s = new Sellados(join(dir, 'gasto.json'));
    const [A, B] = ['0xAAaa000000000000000000000000000000000001', '0xbbbb000000000000000000000000000000000002'];
    assert.deepEqual(s.encargosDe(A), []);
    for (let i = 1; i <= 25; i++) s.apuntarParaElChat(A, BigInt(i), `sobre ${i}`);
    s.apuntarParaElChat(A, 25n, 'otra vez');
    s.apuntarParaElChat(B, 7n, 'de B');
    const suyos = s.encargosDe(A.toLowerCase());
    assert.equal(suyos.length, 20);
    assert.deepEqual([suyos[0]!.id, suyos.at(-1)], ['6', { id: '25', brief: 'otra vez' }]);
    assert.deepEqual(s.encargosDe(B), [{ id: '7', brief: 'de B' }]);
    writeFileSync(join(dir, 'sellados', `chat-${A.toLowerCase()}.json`), '{roto');
    assert.deepEqual(s.encargosDe(A), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
