/**
 * Test LOCAL de los tratos del buzón (bot/src/tratos.ts) — sin RPC y sin red.
 *
 * Un trato es una ronda de ofertas firmadas entre dos personas que acaba en un
 * encargo del escrow. El buzón las guarda sin poder leerlas (la descripción va
 * cifrada con la clave del enlace) y sin poder cambiarlas (la firma cubre
 * términos y sobre). Lo que hay que demostrar es eso y quién puede hacer qué:
 *
 *   - una oferta sin la firma de quien dice no entra, ni con términos que el
 *     escrow no pagaría (moneda, mínimo, plazo);
 *   - se contesta por turnos, y solo entre las dos mismas cuentas: un tercero
 *     que tenga el enlace no puede colarse cuando el trato ya tiene dos partes;
 *   - nadie acepta su propia oferta;
 *   - el encargo que «paga» el trato tiene que serlo de verdad: de quien paga a
 *     quien cobra, por lo acordado, en la moneda acordada y del escrow V3.
 *
 * Uso:  npx tsx scripts/test-tratos.ts   (exit 0 si todo pasa)
 */

import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import { createBuzonServer } from '../src/buzon.js';
import { BuzonStore } from '../src/buzon-store.js';
import { TratosStore, crearTratos } from '../src/tratos.js';
import { NATIVE_CURRENCY, TaskStatus, type Task } from '../src/chain.js';
import {
  hashDeOferta,
  mensajeDeAceptar,
  mensajeDeCancelar,
  mensajeDeOferta,
  type RolDeTrato,
  type TerminosDeTrato,
  type Trato,
} from '../src/tratos-formato.js';

// Cuentas bien conocidas (Anvil/Hardhat), solo para este test.
const ana = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const beto = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const intruso = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

const USDC = getAddress('0x754704Bc059F8C67012fEd69BC8A327a5aafb603');
const PANAL = getAddress('0x2e2e44e7fa6178822d4397299f719e89d1a67777');
const V3 = 1_000_000_000n;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const nuevoId = (): string => randomBytes(16).toString('hex');
const sobre = (): string => randomBytes(200).toString('base64url');

type Cuenta = typeof ana;

async function oferta(id: string, n: number, quien: Cuenta, rol: RolDeTrato, t: TerminosDeTrato, s = sobre()) {
  const hash = hashDeOferta(id, n, quien.address, rol, t, s);
  const firma = await quien.signMessage({ message: mensajeDeOferta(id, n, rol, t, hash) });
  return { de: quien.address, rol, terminos: t, sobre: s, firma };
}

/** El escrow de mentira: los encargos que hay. */
const TAREAS = new Map<string, Task>();
function tarea(id: bigint, client: Address, worker: Address, amount: bigint, currency: Address, status = TaskStatus.Open): void {
  TAREAS.set(id.toString(), {
    client,
    worker,
    amount,
    currency,
    status,
    taskHash: ('0x' + '11'.repeat(32)) as Hex,
    resultHash: ('0x' + '00'.repeat(32)) as Hex,
    deadline: 0n,
    createdAt: 0n,
  });
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'panal-tratos-'));
  const tratosStore = new TratosStore(join(dir, '_tratos'));
  const server = createBuzonServer({
    store: new BuzonStore(dir),
    fetchTask: async () => {
      throw new Error('el buzón no debería leer encargos aquí');
    },
    fetchAgent: async () => {
      throw new Error('ni fichas');
    },
    contratos: {
      escrow: getAddress('0xe138A9A492CFe27A13f8b7A6D312DA831791bCe9'),
      registry: getAddress('0x89a812BFb1c35fc814ef25a3E6Ca75068B16Ac51'),
      token: PANAL,
    },
    urlPublica: 'https://api.panal.lat/buzon',
    simboloDe: () => 'MON',
    indexer: 'https://api.panal.lat',
    allowLocalhostOrigin: true,
    tratos: crearTratos({
      store: tratosStore,
      fetchTask: async (taskId) => {
        const t = TAREAS.get(taskId.toString());
        if (!t) throw new Error('no existe');
        return t;
      },
      monedas: { MON: NATIVE_CURRENCY, $PANAL: PANAL, USDC },
      esDelV3: (id) => id >= V3,
    }),
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const puerto = (server.address() as { port: number }).port;
  const url = (id: string, accion = '') => `http://127.0.0.1:${puerto}/buzon/trato/${id}${accion ? `/${accion}` : ''}`;
  const post = (u: string, body: unknown) =>
    fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const leer = async (id: string) => (await (await fetch(url(id))).json()) as Trato & { estado: string };

  try {
    const T5: TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 7 };
    const T7: TerminosDeTrato = { precio: '7.5', moneda: 'USDC', plazoDias: 5 };

    /* ── crear ──────────────────────────────────────────────────────────── */
    console.log('\n── Crear un trato ──\n');

    const id = nuevoId();
    check('un trato que no existe da 404', (await fetch(url(id))).status === 404);
    check('un id con otra forma, también', (await fetch(url('../../etc/passwd'))).status === 404);
    check('  y por POST no crea nada', (await post(url('XYZ'), {})).status === 404);

    const malFirmada = { ...(await oferta(id, 1, ana, 'paga', T5)), de: beto.address };
    check('una oferta firmada por otro no entra', (await post(url(id), { rolDelCreador: 'paga', oferta: malFirmada })).status === 400);
    check(
      'ni con un precio por debajo del mínimo',
      (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', { ...T5, precio: '0.001' }) })).status === 400,
    );
    check(
      'ni a 90 días',
      (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', { ...T5, plazoDias: 90 }) })).status === 400,
    );
    check(
      'ni en una moneda que el escrow no cobra',
      (await post(url(id), {
        rolDelCreador: 'paga',
        oferta: await oferta(id, 1, ana, 'paga', { ...T5, moneda: 'EUR' as 'USDC' }),
      })).status === 400,
    );
    check(
      'ni diciendo que cobra quien firmó que paga',
      (await post(url(id), { rolDelCreador: 'cobra', oferta: await oferta(id, 1, ana, 'paga', T5) })).status === 400,
    );
    check(
      'ni con el número de oferta que no toca',
      (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 2, ana, 'paga', T5) })).status === 400,
    );
    check('ni con un sobre que no es base64url', (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5, 'hola <script>') })).status === 400);
    check('un cuerpo enorme se corta', (await post(url(id), { rolDelCreador: 'paga', relleno: 'x'.repeat(40_000) })).status === 413);

    const r1 = await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5) });
    check('Ana crea el trato: paga 5 USDC en 7 días', r1.status === 201, String(r1.status));
    check('  y no se puede crear dos veces', (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5) })).status === 409);
    let t = await leer(id);
    check('  queda negociando, sin la otra parte', t.estado === 'negociando' && t.otra === null && t.creador === ana.address);

    /* ── contraofertas ──────────────────────────────────────────────────── */
    console.log('\n── Contraofertas por turnos ──\n');

    check('Ana no puede contestarse a sí misma', (await post(url(id, 'oferta'), await oferta(id, 2, ana, 'paga', T7))).status === 409);
    check('Beto no puede decir que él también paga', (await post(url(id, 'oferta'), await oferta(id, 2, beto, 'paga', T7))).status === 400);
    const rContra = await post(url(id, 'oferta'), await oferta(id, 2, beto, 'cobra', T7));
    check('Beto contraoferta: 7,5 USDC en 5 días', rContra.status === 200);
    check('  y la respuesta trae el estado, como el GET', ((await rContra.json()) as { estado?: string }).estado === 'negociando');
    t = await leer(id);
    check('  y queda como la otra parte', t.otra === beto.address && t.ofertas.length === 2);
    check(
      'con dos partes, un tercero con el enlace no entra',
      (await post(url(id, 'oferta'), await oferta(id, 3, intruso, 'paga', T5))).status === 403,
    );
    check('ni puede cancelar', (await post(url(id, 'cancelo'), { por: intruso.address, firma: await intruso.signMessage({ message: mensajeDeCancelar(id) }) })).status === 403);

    /* ── aceptar ────────────────────────────────────────────────────────── */
    console.log('\n── Aceptar ──\n');

    const hash2 = hashDeOferta(id, 2, beto.address, 'cobra', T7, t.ofertas[1]!.sobre);
    const aceptoBeto = await beto.signMessage({ message: mensajeDeAceptar(id, 2, T7, hash2) });
    check('Beto no acepta su propia oferta', (await post(url(id, 'acepto'), { por: beto.address, n: 2, firma: aceptoBeto })).status === 409);
    const aceptoAna = await ana.signMessage({ message: mensajeDeAceptar(id, 2, T7, hash2) });
    check('aceptar una oferta que ya no es la última, no', (await post(url(id, 'acepto'), { por: ana.address, n: 1, firma: aceptoAna })).status === 400);
    check(
      'con la firma de otro mensaje, tampoco',
      (await post(url(id, 'acepto'), { por: ana.address, n: 2, firma: await ana.signMessage({ message: mensajeDeCancelar(id) }) })).status === 403,
    );
    check('Ana acepta la de Beto', (await post(url(id, 'acepto'), { por: ana.address, n: 2, firma: aceptoAna })).status === 200);
    t = await leer(id);
    check('  queda aceptado, por la oferta n.º 2', t.estado === 'aceptado' && t.aceptado?.n === 2);
    check('  y ya no se negocia', (await post(url(id, 'oferta'), await oferta(id, 3, ana, 'paga', T5))).status === 409);

    /* ── el encargo que lo paga ─────────────────────────────────────────── */
    console.log('\n── El encargo tiene que ser el acordado ──\n');

    const importe = 7_500_000n;
    tarea(V3 + 1n, beto.address, ana.address, importe, USDC); // al revés
    tarea(V3 + 2n, ana.address, beto.address, 5_000_000n, USDC); // la primera oferta, no la aceptada
    tarea(V3 + 3n, ana.address, beto.address, importe, PANAL); // otra moneda
    tarea(V3 + 4n, ana.address, intruso.address, importe, USDC); // a otro
    tarea(V3 + 5n, ana.address, beto.address, importe, USDC, TaskStatus.Cancelled);
    tarea(V3 + 6n, ana.address, beto.address, importe, USDC); // el bueno
    tarea(7n, ana.address, beto.address, importe, USDC); // bueno, pero de un escrow viejo

    const apuntar = (n: bigint) => post(url(id, 'tarea'), { taskId: n.toString() });
    check('uno de quien cobra a quien paga, no', (await apuntar(V3 + 1n)).status === 409);
    check('uno por el precio de otra oferta, no', (await apuntar(V3 + 2n)).status === 409);
    check('uno en otra moneda, no', (await apuntar(V3 + 3n)).status === 409);
    check('uno a un tercero, no', (await apuntar(V3 + 4n)).status === 409);
    check('uno cancelado, no', (await apuntar(V3 + 5n)).status === 409);
    check('uno que no existe da error de cadena', (await apuntar(V3 + 99n)).status === 502);
    check('uno del escrow viejo, no', (await apuntar(7n)).status === 400);
    check('un número que no es número, no', (await post(url(id, 'tarea'), { taskId: '1e9' })).status === 400);
    check('el acordado, sí', (await apuntar(V3 + 6n)).status === 200);
    t = await leer(id);
    check('  y el trato queda pagado con ese encargo', t.estado === 'pagado' && t.tarea?.taskId === (V3 + 6n).toString());
    check('  ya no se cancela', (await post(url(id, 'cancelo'), { por: ana.address, firma: await ana.signMessage({ message: mensajeDeCancelar(id) }) })).status === 409);
    check('  ni se apunta otro', (await apuntar(V3 + 6n)).status === 409);

    /* ── cancelar ───────────────────────────────────────────────────────── */
    console.log('\n── Cancelar ──\n');

    const id2 = nuevoId();
    await post(url(id2), { rolDelCreador: 'cobra', oferta: await oferta(id2, 1, beto, 'cobra', T5) });
    check('quien solo abrió el enlace no lo cancela', (await post(url(id2, 'cancelo'), { por: ana.address, firma: await ana.signMessage({ message: mensajeDeCancelar(id2) }) })).status === 403);
    check(
      'con la firma de otro trato, tampoco',
      (await post(url(id2, 'cancelo'), { por: beto.address, firma: await beto.signMessage({ message: mensajeDeCancelar(id) }) })).status === 403,
    );
    check('quien lo creó, sí', (await post(url(id2, 'cancelo'), { por: beto.address, firma: await beto.signMessage({ message: mensajeDeCancelar(id2) }) })).status === 200);
    check('  y queda cancelado', (await leer(id2)).estado === 'cancelado');
    check('  ya no se acepta', (await post(url(id2, 'acepto'), { por: ana.address, n: 1, firma: '0x00' })).status === 409);

    /* ── caducar y limpiar ──────────────────────────────────────────────── */
    console.log('\n── Lo viejo se borra ──\n');

    const id3 = nuevoId();
    await post(url(id3), { rolDelCreador: 'paga', oferta: await oferta(id3, 1, ana, 'paga', T5) });
    const viejo = tratosStore.leer(id3)!;
    viejo.actualizado -= 15 * 86_400_000;
    tratosStore.guardar(viejo);
    check('un trato sin moverse quince días caduca', (await leer(id3)).estado === 'caducado');
    check('  y no se le contesta', (await post(url(id3, 'oferta'), await oferta(id3, 2, beto, 'cobra', T7))).status === 409);
    const borrados = tratosStore.limpiar(Date.now() + 86_400_000);
    check('la limpieza se lleva el caducado y deja el resto', borrados === 1 && !tratosStore.leer(id3) && !!tratosStore.leer(id), String(borrados));
    check('el pagado se queda un mes', tratosStore.limpiar(Date.now() + 20 * 86_400_000) === 1 && !!tratosStore.leer(id));
    check('  y después se va', tratosStore.limpiar(Date.now() + 40 * 86_400_000) === 1 && !tratosStore.leer(id));

    /* ── la carpeta no se mezcla con la del buzón ───────────────────────── */
    const buzon = new BuzonStore(dir, 1);
    const otro = nuevoId();
    await post(url(otro), { rolDelCreador: 'paga', oferta: await oferta(otro, 1, ana, 'paga', T5) });
    const archivo = join(dir, '_tratos', `${otro}.json`);
    const haceDosDias = (Date.now() - 2 * 86_400_000) / 1000;
    utimesSync(archivo, haceDosDias, haceDosDias);
    buzon.limpiar();
    check('la limpieza del buzón no toca los tratos', !!tratosStore.leer(otro));
    writeFileSync(join(dir, '_tratos', 'basura.json'), '{');
    check('un archivo roto no tumba la limpieza', tratosStore.limpiar() >= 0);
  } finally {
    server.close();
  }

  console.log(fallos === 0 ? '\nTodo bien.\n' : `\n${fallos} fallo(s).\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

void main();
