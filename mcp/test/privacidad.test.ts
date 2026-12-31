/** Lo que la cotización dice de quién podrá leer el encargo, y la memoria de quién acepta cifrados. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lineaDePrivacidad } from '../src/privacidad.js';
import { QuienCifra } from '../src/sellados.js';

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
