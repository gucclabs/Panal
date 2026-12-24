/**
 * El pago que quizá salió: se cuenta como gastado, no se ofrece repetirlo, y
 * lo cifrado se puede mandar después porque se guardó ANTES de pagar.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TransaccionSinConfirmar, attachmentFrom, type PanalClient } from '@panal/sdk';
import { keccak256, toBytes, type Address, type Hex } from 'viem';
import { Sellados } from '../src/sellados.js';
import { avisoSinConfirmar, motivoDe, pudoPagar } from '../src/sin-confirmar.js';
import { herramientasDelTablon } from '../src/tablon.js';

const TX = `0x${'ab'.repeat(32)}` as Hex;
const EXPLORADOR = 'https://monadscan.com';
const YO = '0x1111111111111111111111111111111111111111' as Address;

const conCarpeta = async (fn: (s: Sellados, dir: string) => Promise<void> | void) => {
  const dir = mkdtempSync(join(tmpdir(), 'panal-sellados-'));
  try {
    await fn(new Sellados(join(dir, 'spend.json')), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('lo que se le dice al modelo: que no lo repita, con la transacción', () => {
  const pago = new TransaccionSinConfirmar(TX, 'El encargo');
  assert.match(avisoSinConfirmar(pago, EXPLORADOR)!, /MAY HAVE GONE THROUGH.*Do NOT repeat/s);
  assert.ok(avisoSinConfirmar(pago, EXPLORADOR)!.includes(`${EXPLORADOR}/tx/${TX}`));
  assert.equal(pudoPagar(pago), true);
  const permiso = new TransaccionSinConfirmar(TX, 'El approve');
  assert.match(avisoSinConfirmar(permiso, EXPLORADOR)!, /NOTHING WAS PAID/);
  assert.equal(pudoPagar(permiso), false);
  assert.equal(avisoSinConfirmar(new Error('revirtió'), EXPLORADOR), null);
  assert.equal(motivoDe(new Error('revirtió'), EXPLORADOR), 'revirtió');
});

test('la copia cifrada se guarda con su hash y luego toma el número', () =>
  conCarpeta((s) => {
    const brief = '{"v":"panal-cifrado/1"}';
    const hash = keccak256(toBytes(brief));
    const bytes = new Uint8Array([1, 2, 3]);
    s.guardar(hash, { brief, archivos: [{ file: attachmentFrom('a.bin', bytes), bytes }] });
    assert.equal(s.leer(7n), null, 'sin número todavía');
    assert.equal(s.leer(7n, hash)?.brief, brief, 'por el hash de la cadena, sí');
    s.ponerNumero(hash, 7n);
    assert.deepEqual(s.leer(7n)?.archivos[0]!.bytes, bytes);
    assert.equal(s.leerAnclado(hash), null);
  }));

test('tablón: publicación confidencial sin confirmar → gastada, guardada y reenviable', () =>
  conCarpeta(async (sellados, dir) => {
    const cifrado = '{"cifrado":"el encargo"}';
    const taskHash = keccak256(toBytes(cifrado));
    const gastos: bigint[] = [];
    const subidos: unknown[] = [];
    let conTodo = true;
    const panal = {
      buzonUrl: 'https://buzon.prueba/buzon',
      addresses: { tablon: YO },
      v2_5: { tablon: YO },
      boardJobsAvailable: true,
      postBoardJob: async (p: { antesDePagar?: (a: object) => void }) => {
        p.antesDePagar?.({ encargo: cifrado, archivos: [{ name: 'x.bin', bytes: new Uint8Array([9]) }], taskHash, advertHash: TX });
        if (conTodo) throw new TransaccionSinConfirmar(TX, 'La publicación');
        throw new Error('insufficient funds');
      },
      getBoardJob: async () => ({ taskHash }),
      publishBoardJobTexts: async (id: bigint, t: unknown) => void subidos.push([id, t]),
      publishBoardJobFiles: async (_: bigint, a: { name: string; bytes: Uint8Array }[]) => void subidos.push(a.map((x) => [x.name, [...x.bytes]])),
    } as unknown as PanalClient;
    const { escritura } = herramientasDelTablon({
      panal,
      cuenta: YO,
      escrituraCerrada: () => null,
      revisarPresupuesto: () => null,
      registrarGasto: (_: Address, n: bigint) => void gastos.push(n),
      sellados,
      simbolo: () => 'MON',
      usd: () => '',
      refrescarPrecios: async () => undefined,
      log: () => undefined,
      explorer: EXPLORADOR,
      leerArchivoLocal: () => ({ error: 'no' }),
      guardarDescarga: () => '',
    });
    const publicar = escritura.find((h) => h.name === 'panal_post_board_job')!;
    const antes = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ anuncios: [] }))) as typeof fetch;
    try {
      const args = { advert: 'Traducir', brief: 'Texto secreto', category: 'traduccion', amount: '1', confidential: true, confirmed_by_user: true };
      const r = await publicar.handler(args);
      assert.match(r, /MAY HAVE GONE THROUGH/, r);
      assert.match(r, /panal_board_mine/);
      assert.deepEqual(gastos, [10n ** 18n], 'cuenta para el presupuesto de hoy');
      assert.equal(readdirSync(join(dir, 'sellados')).length, 1);
      // Apareció después con el número 5: se le mandan los textos exactos que se anclaron.
      const otra = await publicar.handler({ ...args, retry_job_id: '5' });
      assert.match(otra, /in the mailbox now/, otra);
      const [id, textos] = subidos[0] as [bigint, { encargo: string; anuncio: string }];
      assert.equal(id, 5n);
      assert.equal(textos.encargo, cifrado);
      assert.ok(textos.anuncio.includes('Traducir'));
      assert.deepEqual(subidos[1], [['x.bin', [9]]]);
      // Un fallo de verdad no gasta ni asusta.
      conTodo = false;
      const mal = await publicar.handler(args);
      assert.match(mal, /Could not post/);
      assert.doesNotMatch(mal, /MAY HAVE/);
      assert.equal(gastos.length, 1);
    } finally {
      globalThis.fetch = antes;
    }
  }));
