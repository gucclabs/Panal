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
 *   - quien entra por primera vez trae la prueba de que tiene el enlace entero
 *     (`accesoDeTrato`), no solo el número, que acaba en los registros;
 *   - el encargo que «paga» el trato tiene que serlo de verdad: de quien paga a
 *     quien cobra, por lo acordado, en la moneda acordada, del escrow V3, con
 *     el plazo acordado, creado después de aceptar, abierto y sin pagar ya
 *     otro trato;
 *   - un trato dirigido a una cuenta solo va a quien tiene clave y puede abrir
 *     la invitación, deja fuera a cualquier otro aunque tenga el enlace, tiene
 *     sus límites y se puede bloquear; y la bandeja solo la lee su dueña.
 *
 * Uso:  npx tsx scripts/test-tratos.ts   (exit 0 si todo pasa)
 */

import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAddress, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import { createBuzonServer } from '../src/buzon.js';
import { BuzonStore } from '../src/buzon-store.js';
import { TratosStore, crearTratos, type EncargoLeido } from '../src/tratos.js';
import { NATIVE_CURRENCY } from '../src/chain.js';
import { hayHistorial, historialDelIndice } from '../src/historial.js';
import { esCuentaNueva } from '../../src/lib/ficha-historial.js';
import {
  accesoDeTrato,
  pruebaDeParte,
  hashDeOferta,
  mensajeDeAceptar,
  mensajeDeBandeja,
  DIRIGIDOS_RECIBIDOS_POR_DIA,
  DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL,
  mensajeDeBloqueo,
  mensajeDeCancelar,
  mensajeDeOferta,
  type RolDeTrato,
  type TerminosDeTrato,
  type Trato,
  verificadorDeAcceso,
} from '../src/tratos-formato.js';

// Cuentas bien conocidas (Anvil/Hardhat), solo para este test.
const ana = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const beto = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const intruso = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

/** El contrato del tablón: en sus encargos, el cliente de la cadena es él. */
const V3_TABLON = '0xeb26000000000000000000000000000000000001';
const USDC = getAddress('0x754704Bc059F8C67012fEd69BC8A327a5aafb603');
const PANAL = getAddress('0x2e2e44e7fa6178822d4397299f719e89d1a67777');
const V3 = 1_000_000_000n;
/** Los números de Base, desde dos mil millones (ver el SDK, `base.ts`). */
const BASE = 2_000_000_000n;
const USDC_BASE = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');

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
const TAREAS = new Map<string, EncargoLeido>();
/** Y el de Base, aparte: cada cadena lee solo los suyos. */
const TAREAS_BASE = new Map<string, EncargoLeido>();
/** Las cuentas que han publicado su clave de cifrado (en el buzón de verdad, `leerClave`). */
const CON_CLAVE = new Set<string>();

/** Cuentas que ya terminaron algún encargo, y lo que se ha preguntado. */
const CON_HISTORIAL = new Set<string>();
let preguntas = 0;
let indiceCaido = false;

/**
 * Una invitación con la forma de un texto cifrado de Panal para estas cuentas.
 * El buzón no la abre: solo mira para quién va.
 */
function invitacionPara(...cuentas: Address[]): string {
  const b = () => randomBytes(32).toString('base64url');
  return JSON.stringify({
    v: 'panal-cifrado-1',
    e: b(),
    n: b(),
    para: cuentas.map((a) => ({ a: a.toLowerCase(), n: b(), k: b() })),
    c: randomBytes(120).toString('base64url'),
  });
}
/**
 * Un encargo como lo crea quien paga bien: ahora, con el plazo acordado
 * (`dias`), un cuarto de hora menos para aceptar y 72 h de revisión. `cambio`
 * es lo que haría quien quiere hacer trampa.
 */
function tarea(
  id: bigint,
  client: Address,
  worker: Address,
  amount: bigint,
  currency: Address,
  dias = 5,
  cambio: Partial<EncargoLeido> = {},
): void {
  const creado = BigInt(Math.floor(Date.now() / 1000));
  const plazo = BigInt(dias * 86_400);
  // Un número de Base vive en el escrow de Base; el lector de Monad no lo ve.
  (id >= BASE ? TAREAS_BASE : TAREAS).set(id.toString(), {
    client,
    worker,
    amount,
    currency,
    createdAt: creado,
    deadline: creado + plazo,
    acceptBy: creado + plazo - 900n,
    reviewWindow: 72 * 3_600,
    abierto: true,
    ...cambio,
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
      cadenas: {
        143: {
          leerEncargo: async (taskId) => {
            const t = TAREAS.get(taskId.toString());
            if (!t) throw new Error('no existe');
            return t;
          },
          monedas: { MON: NATIVE_CURRENCY, $PANAL: PANAL, USDC },
          esSuyo: (id) => id >= V3 && id < BASE,
        },
        8453: {
          leerEncargo: async (taskId) => {
            const t = TAREAS_BASE.get(taskId.toString());
            if (!t) throw new Error('no existe');
            return t;
          },
          monedas: { ETH: NATIVE_CURRENCY, USDC: USDC_BASE },
          esSuyo: (id) => id >= BASE && id < 3_000_000_000n,
        },
      },
      tieneClave: (c) => CON_CLAVE.has(c.toLowerCase()),
      tieneHistorial: async (c) => {
        preguntas++;
        if (indiceCaido) throw new Error('no contesta');
        return CON_HISTORIAL.has(c.toLowerCase());
      },
    }),
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const puerto = (server.address() as { port: number }).port;
  const url = (id: string, accion = '') => `http://127.0.0.1:${puerto}/buzon/trato/${id}${accion ? `/${accion}` : ''}`;
  // Cada petición desde otra IP de documentación: el límite general del buzón
  // (60 por minuto y por IP) no es lo que se prueba aquí, y esta prueba pasa de 60.
  let n = 0;
  const desde = (): Record<string, string> => ({ 'x-forwarded-for': `198.51.100.${(n++ % 200) + 1}` });
  const post = (u: string, body: unknown) =>
    fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...desde() }, body: JSON.stringify(body) });
  const leer = async (id: string) => (await (await fetch(url(id), { headers: desde() })).json()) as Trato & { estado: string };

  try {
    const T5: TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 7 };
    const T7: TerminosDeTrato = { precio: '7.5', moneda: 'USDC', plazoDias: 5 };

    /* ── crear ──────────────────────────────────────────────────────────── */
    console.log('\n── Crear un trato ──\n');

    const id = nuevoId();
    check('un trato que no existe da 404', (await fetch(url(id), { headers: desde() })).status === 404);
    check('un id con otra forma, también', (await fetch(url('../../etc/passwd'), { headers: desde() })).status === 404);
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

    const clave = randomBytes(32).toString('base64url');
    const acceso = accesoDeTrato(clave, id);
    const verificador = verificadorDeAcceso(acceso);
    check(
      'un verificador con otra forma, no',
      (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5), verificador: 'hola' })).status === 400,
    );
    const r1 = await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5), verificador });
    check('Ana crea el trato: paga 5 USDC en 7 días', r1.status === 201, String(r1.status));
    check('  y la respuesta no trae el verificador', !('verificador' in ((await r1.clone().json()) as object)));
    check('  y no se puede crear dos veces', (await post(url(id), { rolDelCreador: 'paga', oferta: await oferta(id, 1, ana, 'paga', T5) })).status === 409);
    let t = await leer(id);
    check('  queda negociando, sin la otra parte', t.estado === 'negociando' && t.otra === null && t.creador === ana.address);
    check('  y el GET tampoco lo trae', !('verificador' in t));

    /* ── entrar: con el enlace entero ───────────────────────────────────── */
    console.log('\n── Para entrar hace falta el enlace entero ──\n');

    check(
      'con solo el número, un intruso no contraoferta',
      (await post(url(id, 'oferta'), await oferta(id, 2, intruso, 'cobra', T7))).status === 403,
    );
    check(
      '  ni con un acceso de otro trato',
      (await post(url(id, 'oferta'), { ...(await oferta(id, 2, intruso, 'cobra', T7)), acceso: accesoDeTrato(clave, nuevoId()) })).status === 403,
    );
    check(
      '  ni con el verificador en vez del acceso',
      (await post(url(id, 'oferta'), { ...(await oferta(id, 2, intruso, 'cobra', T7)), acceso: verificador })).status === 403,
    );
    const hash1 = hashDeOferta(id, 1, ana.address, 'paga', T5, (await leer(id)).ofertas[0]!.sobre);
    check(
      '  ni acepta la oferta de Ana para quedarse el trato',
      (await post(url(id, 'acepto'), { por: intruso.address, n: 1, firma: await intruso.signMessage({ message: mensajeDeAceptar(id, 1, T5, hash1) }) })).status === 403,
    );
    check('  y el trato sigue sin otra parte', (await leer(id)).otra === null);

    /* ── contraofertas ──────────────────────────────────────────────────── */
    console.log('\n── Contraofertas por turnos ──\n');

    check('Ana no puede contestarse a sí misma', (await post(url(id, 'oferta'), await oferta(id, 2, ana, 'paga', T7))).status === 409);
    check('Beto no puede decir que él también paga', (await post(url(id, 'oferta'), { ...(await oferta(id, 2, beto, 'paga', T7)), acceso })).status === 400);
    const rContra = await post(url(id, 'oferta'), { ...(await oferta(id, 2, beto, 'cobra', T7)), acceso });
    check('Beto, con el enlace entero, contraoferta: 7,5 USDC en 5 días', rContra.status === 200);
    check('  y la respuesta trae el estado, como el GET', ((await rContra.json()) as { estado?: string }).estado === 'negociando');
    t = await leer(id);
    check('  y queda como la otra parte', t.otra === beto.address && t.ofertas.length === 2);
    check(
      'con dos partes, un tercero con el enlace entero tampoco entra',
      (await post(url(id, 'oferta'), { ...(await oferta(id, 3, intruso, 'paga', T5)), acceso })).status === 403,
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
    tarea(V3 + 5n, ana.address, beto.address, importe, USDC, 5, { abierto: false }); // ya cerrado
    tarea(V3 + 6n, ana.address, beto.address, importe, USDC); // el bueno
    tarea(7n, ana.address, beto.address, importe, USDC); // bueno, pero de un escrow viejo
    // Lo que haría quien paga para quedarse el trabajo sin pagarlo:
    const ahoraS = BigInt(Math.floor(Date.now() / 1000));
    tarea(V3 + 11n, ana.address, beto.address, importe, USDC, 5, { deadline: ahoraS + 3_600n }); // una hora, no cinco días
    tarea(V3 + 12n, ana.address, beto.address, importe, USDC, 5, { acceptBy: ahoraS + 300n }); // cinco minutos para aceptar
    tarea(V3 + 13n, ana.address, beto.address, importe, USDC, 5, { reviewWindow: 7 * 86_400 }); // una semana de revisión
    tarea(V3 + 14n, ana.address, beto.address, importe, USDC, 5, { createdAt: ahoraS - 86_400n }); // uno de ayer
    tarea(V3 + 15n, ana.address, beto.address, importe, USDC, 5, { abierto: false }); // ya entregado

    const apuntar = (n: bigint) => post(url(id, 'tarea'), { taskId: n.toString() });
    check('uno de quien cobra a quien paga, no', (await apuntar(V3 + 1n)).status === 409);
    check('uno por el precio de otra oferta, no', (await apuntar(V3 + 2n)).status === 409);
    check('uno en otra moneda, no', (await apuntar(V3 + 3n)).status === 409);
    check('uno a un tercero, no', (await apuntar(V3 + 4n)).status === 409);
    check('uno ya cerrado, no', (await apuntar(V3 + 5n)).status === 409);
    const fallo = async (n: bigint) => ((await (await apuntar(n)).json()) as { fallo?: string }).fallo;
    check('uno con una hora de plazo en vez de cinco días, no', (await fallo(V3 + 11n)) === 'plazo');
    check('uno con cinco minutos para aceptar, no', (await fallo(V3 + 12n)) === 'aceptar');
    check('uno con una semana de revisión, no', (await fallo(V3 + 13n)) === 'revision');
    check('uno creado antes de aceptar el trato, no', (await fallo(V3 + 14n)) === 'antes');
    check('uno ya entregado, no', (await apuntar(V3 + 15n)).status === 409);
    check('uno que no existe da error de cadena', (await apuntar(V3 + 99n)).status === 502);
    check('uno del escrow viejo, no', (await apuntar(7n)).status === 400);
    check('un número que no es número, no', (await post(url(id, 'tarea'), { taskId: '1e9' })).status === 400);
    check('el acordado, sí', (await apuntar(V3 + 6n)).status === 200);
    t = await leer(id);
    check('  y el trato queda pagado con ese encargo', t.estado === 'pagado' && t.tarea?.taskId === (V3 + 6n).toString());
    check('  ya no se cancela', (await post(url(id, 'cancelo'), { por: ana.address, firma: await ana.signMessage({ message: mensajeDeCancelar(id) }) })).status === 409);
    check('  ni se apunta otro', (await apuntar(V3 + 6n)).status === 409);

    // Dos tratos iguales con un solo pago: dos trabajos por el precio de uno.
    const idGemelo = nuevoId();
    await post(url(idGemelo), { rolDelCreador: 'paga', oferta: await oferta(idGemelo, 1, ana, 'paga', T7) });
    const sGemelo = (await leer(idGemelo)).ofertas[0]!.sobre;
    const hGemelo = hashDeOferta(idGemelo, 1, ana.address, 'paga', T7, sGemelo);
    // Beto acepta sin haber hecho ninguna oferta: tiene que traer la prueba de
    // que tiene la clave del trato. Sin ella, un buzón comprometido podría
    // aceptar con una wallet suya y cobrar en lugar de Beto.
    const firmaGemelo = await beto.signMessage({ message: mensajeDeAceptar(idGemelo, 1, T7, hGemelo) });
    const rSinPrueba = await post(url(idGemelo, 'acepto'), { por: beto.address, n: 1, firma: firmaGemelo });
    check(
      'aceptar sin oferta propia y sin la prueba de la clave, no',
      rSinPrueba.status === 400 && ((await rSinPrueba.json()) as { error?: string }).error === 'proof required',
    );
    check(
      '  ni con una prueba que no tiene forma de hash',
      (await post(url(idGemelo, 'acepto'), { por: beto.address, n: 1, firma: firmaGemelo, prueba: 'hola' })).status === 400,
    );
    const claveGemelo = randomBytes(32).toString('base64url');
    const pruebaGemelo = pruebaDeParte(claveGemelo, idGemelo, beto.address);
    check(
      '  con ella, sí',
      (await post(url(idGemelo, 'acepto'), { por: beto.address, n: 1, firma: firmaGemelo, prueba: pruebaGemelo })).status === 200,
    );
    check('  y el buzón la guarda tal cual, para quien paga', (await leer(idGemelo)).aceptado?.prueba === pruebaGemelo);
    const rGemelo = await post(url(idGemelo, 'tarea'), { taskId: (V3 + 6n).toString() });
    check(
      'el mismo encargo no paga un segundo trato igual',
      rGemelo.status === 409 && ((await rGemelo.json()) as { error?: string }).error === 'task already pays another deal',
    );
    tarea(V3 + 20n, ana.address, beto.address, importe, USDC);
    check('  con su propio encargo, sí', (await post(url(idGemelo, 'tarea'), { taskId: (V3 + 20n).toString() })).status === 200);
    check(
      'un trato sin verificador (de antes de diciembre) deja entrar como siempre',
      (await leer(idGemelo)).otra === beto.address,
    );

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
    const tCancelado = await leer(id2);
    check('  y queda cancelado', tCancelado.estado === 'cancelado', JSON.stringify(tCancelado).slice(0, 300));
    check('  ya no se acepta', (await post(url(id2, 'acepto'), { por: ana.address, n: 1, firma: '0x00' })).status === 409);

    /* ── el formato 2: con la cadena ──────────────────────────────────────── */
    console.log('\n── El formato 2: la cadena firmada no se cambia ──\n');
    {
      const C5: TerminosDeTrato = { ...T5, cadena: 143 };
      const C7: TerminosDeTrato = { ...T7, cadena: 143 };
      const idC = nuevoId();
      const claveC = randomBytes(32).toString('base64url');
      const accesoC = accesoDeTrato(claveC, idC);
      check(
        'uno en una cadena que no se admite no se crea',
        (await post(url(idC), { rolDelCreador: 'paga', oferta: await oferta(idC, 1, ana, 'paga', { ...T5, cadena: 1 }), verificador: verificadorDeAcceso(accesoC) })).status === 400,
      );
      check(
        '  ni con la cadena escrita como texto',
        (await post(url(idC), { rolDelCreador: 'paga', oferta: await oferta(idC, 1, ana, 'paga', { ...T5, cadena: '143' as unknown as number }), verificador: verificadorDeAcceso(accesoC) })).status === 400,
      );
      const rC = await post(url(idC), { rolDelCreador: 'paga', oferta: await oferta(idC, 1, ana, 'paga', C5), verificador: verificadorDeAcceso(accesoC) });
      check('Ana crea uno con la cadena: es del formato 2', rC.status === 201 && (await leer(idC)).v === 2, String(rC.status));
      check('  y la cadena se guarda tal cual', (await leer(idC)).ofertas[0]!.terminos.cadena === 143);
      const sinCadena = await post(url(idC, 'oferta'), { ...(await oferta(idC, 2, beto, 'cobra', T7)), acceso: accesoC });
      check(
        'Beto contesta sin la cadena: no entra',
        sinCadena.status === 400 && ((await sinCadena.json()) as { error?: string }).error === 'bad format',
      );
      check(
        '  ni en otra cadena',
        (await post(url(idC, 'oferta'), { ...(await oferta(idC, 2, beto, 'cobra', { ...T7, cadena: 8453 })), acceso: accesoC })).status === 400,
      );
      check('  con la misma, sí', (await post(url(idC, 'oferta'), { ...(await oferta(idC, 2, beto, 'cobra', C7)), acceso: accesoC })).status === 200);
      const idU = nuevoId();
      const claveU = randomBytes(32).toString('base64url');
      const accesoU = accesoDeTrato(claveU, idU);
      await post(url(idU), { rolDelCreador: 'paga', oferta: await oferta(idU, 1, ana, 'paga', T5), verificador: verificadorDeAcceso(accesoU) });
      check('uno sin la cadena sigue siendo del formato 1', (await leer(idU)).v === 1);
      const conCadena = await post(url(idU, 'oferta'), { ...(await oferta(idU, 2, beto, 'cobra', C7)), acceso: accesoU });
      check(
        '  y no se le contesta con cadena',
        conCadena.status === 400 && ((await conCadena.json()) as { error?: string }).error === 'bad format',
      );
      check('  sin ella, sí', (await post(url(idU, 'oferta'), { ...(await oferta(idU, 2, beto, 'cobra', T7)), acceso: accesoU })).status === 200);

      // Ataques: lo que mande quien quiera romper el buzón tiene que dar 4xx, nunca
      // un 500 ni dejarlo sin contestar.
      const crudo = (u: string, cuerpo: string) =>
        fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...desde() }, body: cuerpo });
      const idA = nuevoId();
      const verA = verificadorDeAcceso(accesoDeTrato(randomBytes(32).toString('base64url'), idA));
      const firmadaA = await oferta(idA, 1, ana, 'paga', C5);
      const estados: number[] = [];
      for (const c of ['"143"', 'null', 'true', '[143]', '{"id":143}', '-143', '143.5', '1e400', '9007199254740993', '0', '10143']) {
        const cuerpo = JSON.stringify({ rolDelCreador: 'paga', oferta: firmadaA, verificador: verA }).replace('"cadena":143', `"cadena":${c}`);
        estados.push((await crudo(url(idA), cuerpo)).status);
      }
      check('una cadena de cualquier tipo raro (texto, null, lista, 1e400…) da 400', estados.every((s) => s === 400), estados.join(','));
      check('  y el trato no se crea', (await fetch(url(idA), { headers: desde() })).status === 404);

      const idP = nuevoId();
      const firmadaP = await oferta(idP, 1, ana, 'paga', T5);
      const conProto = JSON.stringify({
        rolDelCreador: 'paga',
        oferta: firmadaP,
        verificador: verificadorDeAcceso(accesoDeTrato(randomBytes(32).toString('base64url'), idP)),
      }).replace('"terminos":{', '"terminos":{"__proto__":{"cadena":8453},');
      const rP = await crudo(url(idP), conProto);
      const guardadoP = tratosStore.leer(idP);
      check(
        'un «__proto__» colado en los términos: se guarda del formato 1, sin cadena',
        rP.status === 201 && guardadoP?.v === 1 && guardadoP.ofertas[0]!.terminos.cadena === undefined,
        String(rP.status),
      );
      check('  y no contamina los objetos del buzón', ({} as { cadena?: unknown }).cadena === undefined);

      // Fuerza bruta: un intruso prueba 200 accesos inventados para entrar en un
      // trato del formato 2 que aún espera a la otra parte, cada uno desde otra IP
      // (para que no lo pare el límite por IP, sino la clave). Ninguno entra.
      const idB = nuevoId();
      const claveB = randomBytes(32).toString('base64url');
      await post(url(idB), {
        rolDelCreador: 'paga',
        oferta: await oferta(idB, 1, ana, 'paga', C5),
        verificador: verificadorDeAcceso(accesoDeTrato(claveB, idB)),
      });
      const bruto = await oferta(idB, 2, intruso, 'cobra', C7);
      const vistos = new Set<number>();
      for (let i = 0; i < 200; i++) {
        const r = await post(url(idB, 'oferta'), { ...bruto, acceso: accesoDeTrato(randomBytes(32).toString('base64url'), idB) });
        vistos.add(r.status);
      }
      check('200 accesos inventados por fuerza bruta: ninguno entra (403)', vistos.size === 1 && vistos.has(403), [...vistos].join(','));
      check('  y el trato sigue sin otra parte', (await leer(idB)).otra === null);
      check(
        '  con el enlace de verdad, sí (la prueba no se pasaba por otro motivo)',
        (await post(url(idB, 'oferta'), { ...bruto, acceso: accesoDeTrato(claveB, idB) })).status === 200,
      );

      // Volumen: 60 ofertas basura a la vez, y después el buzón sigue contestando.
      const basura = await Promise.all(
        Array.from({ length: 60 }, (_, i) =>
          crudo(url(idB, 'oferta'), i % 2 ? '{"de":' : JSON.stringify({ ...bruto, terminos: { ...C5, cadena: i } })).then((r) => r.status),
        ),
      );
      check('60 ofertas basura a la vez: ningún 500', basura.every((s) => s >= 400 && s < 500), [...new Set(basura)].join(','));
      check('  y el buzón sigue contestando', (await leer(idB)).ofertas.length === 2);
      for (const x of [idP, idB]) rmSync(join(dir, '_tratos', `${x}.json`), { force: true });
      // Fuera, para que la limpieza de abajo cuente lo de siempre (sin invitación no están en el índice).
      for (const x of [idC, idU]) rmSync(join(dir, '_tratos', `${x}.json`));
    }

    /* ── en Base ────────────────────────────────────────────────────────── */
    console.log('\n── En Base: se paga en Base y en nada más ──\n');
    {
      const B5: TerminosDeTrato = { precio: '5', moneda: 'USDC', plazoDias: 5, cadena: 8453 };
      const crear = async (terminos: TerminosDeTrato) => {
        const idX = nuevoId();
        const r = await post(url(idX), { rolDelCreador: 'paga', oferta: await oferta(idX, 1, ana, 'paga', terminos) });
        return { idX, status: r.status };
      };
      check('uno en Base con MON no se crea', (await crear({ ...B5, moneda: 'MON', precio: '1' })).status === 400);
      check('  ni con $PANAL', (await crear({ ...B5, moneda: '$PANAL' })).status === 400);
      check('uno sin cadena (de Monad) con ETH, tampoco', (await crear({ precio: '0.01', moneda: 'ETH', plazoDias: 5 })).status === 400);
      check('  ni uno en Monad con ETH', (await crear({ precio: '0.01', moneda: 'ETH', plazoDias: 5, cadena: 143 })).status === 400);
      check('  ni uno en Base con menos ETH del mínimo', (await crear({ precio: '0.000001', moneda: 'ETH', plazoDias: 5, cadena: 8453 })).status === 400);
      const conEth = await crear({ precio: '0.01', moneda: 'ETH', plazoDias: 5, cadena: 8453 });
      check('uno en Base con ETH, sí', conEth.status === 201, String(conEth.status));
      const conUsdc = await crear(B5);
      check('uno en Base con USDC, sí, y es del formato 2', conUsdc.status === 201 && (await leer(conUsdc.idX)).v === 2);

      // Beto lo acepta, con la prueba de la clave (no hizo ninguna oferta).
      const idB = conUsdc.idX;
      const hB = hashDeOferta(idB, 1, ana.address, 'paga', B5, (await leer(idB)).ofertas[0]!.sobre);
      const aceptoB = await post(url(idB, 'acepto'), {
        por: beto.address,
        n: 1,
        firma: await beto.signMessage({ message: mensajeDeAceptar(idB, 1, B5, hB) }),
        prueba: pruebaDeParte(randomBytes(32).toString('base64url'), idB, beto.address),
      });
      check('Beto acepta el de Base', aceptoB.status === 200, String(aceptoB.status));

      const importeB = 5_000_000n;
      tarea(V3 + 30n, ana.address, beto.address, importeB, USDC); // en Monad, igual en todo lo demás
      tarea(BASE + 30n, ana.address, beto.address, importeB, USDC); // en Base, con la dirección del USDC de Monad
      tarea(BASE + 31n, ana.address, beto.address, importeB, NATIVE_CURRENCY); // en Base, en ETH
      tarea(BASE + 32n, ana.address, beto.address, importeB, USDC_BASE, 5, { abierto: false }); // en Base, ya cerrado
      tarea(BASE + 33n, ana.address, beto.address, importeB, USDC_BASE); // el bueno
      const apuntarB = (n: bigint) => post(url(idB, 'tarea'), { taskId: n.toString() });
      const falloB = async (n: bigint) => ((await (await apuntarB(n)).json()) as { fallo?: string }).fallo;
      check('un encargo de Monad no paga un trato de Base', (await apuntarB(V3 + 30n)).status === 400);
      check('  ni uno del escrow viejo', (await apuntarB(30n)).status === 400);
      check('  ni uno de más allá de Base', (await apuntarB(3_000_000_033n)).status === 400);
      check('uno de Base con el USDC de Monad, no', (await falloB(BASE + 30n)) === 'moneda');
      check('uno de Base en ETH en vez de USDC, no', (await falloB(BASE + 31n)) === 'moneda');
      check('uno de Base ya cerrado, no', (await apuntarB(BASE + 32n)).status === 409);
      check('uno de Base que no existe da error de cadena', (await apuntarB(BASE + 99n)).status === 502);
      check('el de Base, sí', (await apuntarB(BASE + 33n)).status === 200);
      const pagadoB = await leer(idB);
      check('  y queda pagado con ese número', pagadoB.estado === 'pagado' && pagadoB.tarea?.taskId === (BASE + 33n).toString());

      // Y al revés: un trato de Monad no se paga con un encargo de Base.
      const idM = nuevoId();
      await post(url(idM), { rolDelCreador: 'paga', oferta: await oferta(idM, 1, ana, 'paga', T5) });
      const hM = hashDeOferta(idM, 1, ana.address, 'paga', T5, (await leer(idM)).ofertas[0]!.sobre);
      await post(url(idM, 'acepto'), {
        por: beto.address,
        n: 1,
        firma: await beto.signMessage({ message: mensajeDeAceptar(idM, 1, T5, hM) }),
        prueba: pruebaDeParte(randomBytes(32).toString('base64url'), idM, beto.address),
      });
      tarea(BASE + 34n, ana.address, beto.address, 5_000_000n, USDC); // todo cuadra, salvo la cadena
      check('un encargo de Base no paga un trato de Monad', (await post(url(idM, 'tarea'), { taskId: (BASE + 34n).toString() })).status === 400);
      check('  y el trato sigue sin pagar', (await leer(idM)).estado === 'aceptado');
      for (const x of [conEth.idX, idB, idM]) rmSync(join(dir, '_tratos', `${x}.json`));
    }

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
    check('  y después se va (con el otro pagado)', tratosStore.limpiar(Date.now() + 40 * 86_400_000) === 2 && !tratosStore.leer(id));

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

    /* ── tratos por dirección ───────────────────────────────────────────── */
    console.log('\n── Un trato dirigido a una dirección ──\n');

    CON_CLAVE.add(beto.address.toLowerCase());
    CON_CLAVE.add(ana.address.toLowerCase());
    const dirigir = async (de: Cuenta, para: Address, extra: Record<string, unknown> = {}, rol: RolDeTrato = 'paga') => {
      const idD = nuevoId();
      const r = await post(url(idD), {
        rolDelCreador: rol,
        oferta: await oferta(idD, 1, de, rol, T5),
        para,
        invitacion: invitacionPara(para, de.address),
        ...extra,
      });
      return { idD, r };
    };

    check('sin invitación, no', (await dirigir(ana, beto.address, { invitacion: undefined })).r.status === 400);
    check(
      'con una invitación que la otra cuenta no puede abrir, no',
      (await dirigir(ana, beto.address, { invitacion: invitacionPara(ana.address, intruso.address) })).r.status === 400,
    );
    check('con algo que no es un texto cifrado, no', (await dirigir(ana, beto.address, { invitacion: '{"hola":1}' })).r.status === 400);
    check('una invitación enorme, no', (await dirigir(ana, beto.address, { invitacion: 'x'.repeat(9_000) })).r.status === 400);
    check('a una dirección que no es dirección, no', (await dirigir(ana, '0x1234' as Address)).r.status === 400);
    check('a sí misma, no', (await dirigir(ana, ana.address)).r.status === 400);
    const sinClave = await dirigir(ana, intruso.address);
    check(
      'a una cuenta sin clave de cifrado, no: se le manda el enlace',
      sinClave.r.status === 409 && ((await sinClave.r.json()) as { error?: string }).error === 'recipient has no key',
    );

    const { idD, r: rD } = await dirigir(ana, beto.address);
    check('Ana le dirige un trato a Beto', rD.status === 201, String(rD.status));
    let tD = await leer(idD);
    check('  Beto queda como la otra parte desde ya', tD.otra === beto.address && tD.creador === ana.address);
    check('  y el trato lleva su invitación', typeof tD.invitacion === 'string' && tD.invitacion.includes(beto.address.toLowerCase()));

    const claveD = randomBytes(32).toString('base64url');
    check(
      'un intruso con el enlace entero no contraoferta: no es la otra parte',
      (await post(url(idD, 'oferta'), { ...(await oferta(idD, 2, intruso, 'cobra', T7)), acceso: accesoDeTrato(claveD, idD) })).status === 403,
    );
    const sD = tD.ofertas[0]!.sobre;
    const hD = hashDeOferta(idD, 1, ana.address, 'paga', T5, sD);
    check(
      '  ni acepta en su lugar',
      (await post(url(idD, 'acepto'), { por: intruso.address, n: 1, firma: await intruso.signMessage({ message: mensajeDeAceptar(idD, 1, T5, hD) }) })).status === 403,
    );
    check('Beto contraoferta sin traer el acceso del enlace', (await post(url(idD, 'oferta'), await oferta(idD, 2, beto, 'cobra', T7))).status === 200);
    tD = await leer(idD);
    check('  y el trato sigue igual que uno con enlace', tD.ofertas.length === 2 && tD.estado === 'negociando');

    /* ── la bandeja ─────────────────────────────────────────────────────── */
    console.log('\n── La bandeja solo la lee su dueña ──\n');

    const urlCuenta = (accion: string) => `http://127.0.0.1:${puerto}/buzon/tratos/${accion}`;
    const segundos = () => Math.floor(Date.now() / 1000);
    const pedirBandeja = async (quien: Cuenta, cuentaDe: Address = quien.address, hasta = segundos() + 3_600) =>
      post(urlCuenta('bandeja'), { cuenta: cuentaDe, hasta, firma: await quien.signMessage({ message: mensajeDeBandeja(cuentaDe, hasta) }) });
    type Bandeja = { tratos: (Trato & { estado: string })[]; bloqueados: Address[] };

    const rB = await pedirBandeja(beto);
    const bB = (await rB.json()) as Bandeja;
    check('Beto ve en su bandeja el trato de Ana', rB.status === 200 && bB.tratos.some((x) => x.id === idD), String(rB.status));
    check('  solo los dirigidos: no los de enlace', !bB.tratos.some((x) => x.id === idGemelo || x.id === id2));
    check('  con su estado y sin el verificador', bB.tratos.every((x) => typeof x.estado === 'string' && !('verificador' in x)));
    check('Ana también lo ve en la suya, desde cualquier dispositivo', ((await (await pedirBandeja(ana)).json()) as Bandeja).tratos.some((x) => x.id === idD));
    check('la de alguien sin tratos dirigidos está vacía', ((await (await pedirBandeja(intruso)).json()) as Bandeja).tratos.length === 0);
    check('un intruso no lee la de Beto firmando él', (await pedirBandeja(intruso, beto.address)).status === 403);
    check('  ni con una firma caducada', (await pedirBandeja(beto, beto.address, segundos() - 10)).status === 403);
    check('  ni con una que vale para un mes', (await pedirBandeja(beto, beto.address, segundos() + 30 * 86_400)).status === 403);
    check(
      '  ni cambiando la caducidad de una firma buena',
      (await post(urlCuenta('bandeja'), {
        cuenta: beto.address,
        hasta: segundos() + 7_000,
        firma: await beto.signMessage({ message: mensajeDeBandeja(beto.address, segundos() + 3_600) }),
      })).status === 403,
    );
    check('por GET no hay bandeja', (await fetch(urlCuenta('bandeja'), { headers: desde() })).status === 405);
    check('otra ruta de cuenta no existe', (await post(urlCuenta('todo'), {})).status === 404);

    /* ── límites ────────────────────────────────────────────────────────── */
    console.log('\n── Límites para que no sea un canal de estafas ──\n');

    const marta = privateKeyToAccount(generatePrivateKey());
    CON_CLAVE.add(marta.address.toLowerCase());
    for (let i = 0; i < 3; i++) await dirigir(beto, marta.address);
    const cuarto = await dirigir(beto, marta.address);
    check(
      'una cuenta no tiene más de tres abiertos con la misma',
      cuarto.r.status === 429 && ((await cuarto.r.json()) as { error?: string }).error === 'too many open deals with this account',
    );
    const otras = Array.from({ length: 7 }, () => privateKeyToAccount(generatePrivateKey()));
    for (const o of otras) CON_CLAVE.add(o.address.toLowerCase());
    let creados = 3;
    for (const o of otras) if ((await dirigir(beto, o.address)).r.status === 201) creados++;
    check('  y hasta diez dirigidos al día', creados === 10, String(creados));
    const once = await dirigir(beto, ana.address);
    check(
      '  el undécimo, no',
      once.r.status === 429 && ((await once.r.json()) as { error?: string }).error === 'too many direct deals today',
    );
    const conEnlace = nuevoId();
    check(
      '  pero con enlace se sigue pudiendo',
      (await post(url(conEnlace), { rolDelCreador: 'paga', oferta: await oferta(conEnlace, 1, beto, 'paga', T5) })).status === 201,
    );

    /* ── bloquear ───────────────────────────────────────────────────────── */
    console.log('\n── Quien recibe puede bloquear ──\n');

    const bloquear = async (quien: Cuenta, otra: Address, si: boolean, hasta = segundos() + 300, cuentaDe: Address = quien.address) =>
      post(urlCuenta('bloqueo'), {
        cuenta: cuentaDe,
        otra,
        bloquear: si,
        hasta,
        firma: await quien.signMessage({ message: mensajeDeBloqueo(cuentaDe, otra, si, hasta) }),
      });
    check('nadie bloquea en nombre de otra cuenta', (await bloquear(intruso, ana.address, true, segundos() + 300, marta.address)).status === 403);
    check('  ni con una firma de bloqueo que vale un día', (await bloquear(marta, beto.address, true, segundos() + 86_400)).status === 403);
    check(
      '  ni con la firma de desbloquear para bloquear',
      (await post(urlCuenta('bloqueo'), {
        cuenta: marta.address,
        otra: beto.address,
        bloquear: true,
        hasta: segundos() + 300,
        firma: await marta.signMessage({ message: mensajeDeBloqueo(marta.address, beto.address, false, segundos() + 300) }),
      })).status === 403,
    );
    check('nadie se bloquea a sí mismo', (await bloquear(marta, marta.address, true)).status === 400);
    const rBl = await bloquear(marta, beto.address, true);
    check('Marta bloquea a Beto', rBl.status === 200 && ((await rBl.json()) as { bloqueados: string[] }).bloqueados.includes(beto.address));
    const bM = (await (await pedirBandeja(marta)).json()) as Bandeja;
    check('  sus tratos desaparecen de la bandeja de Marta', !bM.tratos.some((x) => x.creador === beto.address));
    check('  y la bandeja dice a quién tiene bloqueado', bM.bloqueados.includes(beto.address));
    const tras = await dirigir(beto, marta.address);
    check(
      '  y Beto ya no le puede dirigir ninguno',
      tras.r.status === 403 && ((await tras.r.json()) as { error?: string }).error === 'recipient blocked you',
    );
    check('Marta lo desbloquea', (await bloquear(marta, beto.address, false)).status === 200);
    check('  y vuelven a su bandeja', ((await (await pedirBandeja(marta)).json()) as Bandeja).tratos.some((x) => x.creador === beto.address));

    /* ── muchas cuentas contra una ──────────────────────────────────────── */
    console.log('\n── Muchas cuentas de usar y tirar no llenan una bandeja ──\n');

    const lola = privateKeyToAccount(generatePrivateKey());
    CON_CLAVE.add(lola.address.toLowerCase());
    /** Una cuenta que ya ha terminado algún encargo con otra. */
    const conocida = () => {
      const c = privateKeyToAccount(generatePrivateKey());
      CON_HISTORIAL.add(c.address.toLowerCase());
      return c;
    };
    let llegan = 0;
    preguntas = 0;
    for (let i = 0; i < DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL; i++) {
      if ((await dirigir(privateKeyToAccount(generatePrivateKey()), lola.address)).r.status === 201) llegan++;
    }
    check(`a Lola le llegan ${DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL} en un día de cuentas nuevas`, llegan === DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL, String(llegan));
    check('  sin preguntar por el historial de nadie mientras hay sitio', preguntas === 0, String(preguntas));
    const nueva = await dirigir(privateKeyToAccount(generatePrivateKey()), lola.address);
    check(
      '  la siguiente cuenta nueva ya no entra',
      nueva.r.status === 429 && ((await nueva.r.json()) as { error?: string }).error === 'recipient gets too many deals today',
    );
    const honesta = conocida();
    indiceCaido = true;
    check('  si el índice no contesta, tampoco se abre la reserva', (await dirigir(honesta, lola.address)).r.status === 429);
    indiceCaido = false;
    check('  pero quien ya terminó algún encargo sí entra', (await dirigir(honesta, lola.address)).r.status === 201);
    // Varias a la vez: ninguna se cuela en lo que se pregunta al índice.
    const juntas = await Promise.all(
      Array.from({ length: DIRIGIDOS_RECIBIDOS_POR_DIA - DIRIGIDOS_RECIBIDOS_SIN_HISTORIAL + 4 }, () => dirigir(conocida(), lola.address)),
    );
    llegan += 1 + juntas.filter((x) => x.r.status === 201).length;
    check(`  y entre todas, ${DIRIGIDOS_RECIBIDOS_POR_DIA}, aunque lleguen a la vez`, llegan === DIRIGIDOS_RECIBIDOS_POR_DIA, String(llegan));
    const sobra = await dirigir(conocida(), lola.address);
    check(
      '  el siguiente, aunque tenga historial, no',
      sobra.r.status === 429 && ((await sobra.r.json()) as { error?: string }).error === 'recipient gets too many deals today',
    );
    const conEnlaceALola = nuevoId();
    check(
      '  con enlace sí se le puede proponer',
      (await post(url(conEnlaceALola), { rolDelCreador: 'paga', oferta: await oferta(conEnlaceALola, 1, ana, 'paga', T5) })).status === 201,
    );
    const viejosDeLola = tratosStore.dirigidosDe(lola.address);
    for (const t of viejosDeLola.slice(0, 5)) {
      t.creado -= 2 * 86_400_000;
      tratosStore.guardar(t);
    }
    check('  al día siguiente vuelve a haber sitio', (await dirigir(conocida(), lola.address)).r.status === 201);
    const pesados: Address[] = [];
    for (;;) {
      const quien = conocida();
      if ((await dirigir(quien, lola.address)).r.status !== 201) break;
      pesados.push(quien.address);
    }
    check('  se vuelve a llenar', pesados.length > 0);
    tratosStore.guardarBloqueados(lola.address, pesados.slice(0, 2));
    check(
      '  y si Lola bloquea a dos de los que la llenan, hay sitio para otros dos',
      (await dirigir(conocida(), lola.address)).r.status === 201 &&
        (await dirigir(conocida(), lola.address)).r.status === 201 &&
        (await dirigir(conocida(), lola.address)).r.status === 429,
    );
    tratosStore.guardarBloqueados(lola.address, []);

    /* ── quién tiene historial ──────────────────────────────────────────── */
    console.log('\n── Quién tiene historial lo dice el índice ──\n');

    const yo = ana.address.toLowerCase();
    const casos: [string, unknown, boolean][] = [
      ['terminó un encargo con otra', { tasks: [{ status: 'completed', worker: yo, client: beto.address }] }, true],
      ['solo lo tiene a medias', { tasks: [{ status: 'open', worker: yo, client: beto.address }] }, false],
      ['solo cancelados', { tasks: [{ status: 'cancelled', worker: yo, client: beto.address }] }, false],
      ['se encargó algo a sí misma', { tasks: [{ status: 'completed', worker: yo, client: ana.address }] }, false],
      ['a sí misma, por el tablón', { tasks: [{ status: 'completed', worker: yo, client: V3_TABLON, realClient: ana.address }] }, false],
      ['a otra, por el tablón', { tasks: [{ status: 'completed', worker: yo, client: V3_TABLON, realClient: beto.address }] }, true],
      ['no tiene ninguno', { tasks: [] }, false],
    ];
    for (const [que, datos, hay] of casos) {
      check(`${que}: ${hay ? 'sí' : 'no'}, igual que en la web`, hayHistorial(datos) === hay && esCuentaNueva(datos) === !hay);
    }
    check('una respuesta que no se entiende es «no»', !hayHistorial(null) && !hayHistorial({}) && !hayHistorial({ tasks: [null, 7] }));

    let pedidas: string[] = [];
    let contesta: () => Promise<Response> = async () => Response.json(casos[0]![1]);
    const mirar = historialDelIndice('http://indice/', (async (u: unknown) => {
      pedidas.push(String(u));
      return contesta();
    }) as typeof fetch);
    contesta = async () => Response.json({ error: 'rate limited' }, { status: 429 });
    check('si el índice no da abasto, «no»', !(await mirar(ana.address)));
    contesta = async () => { throw new Error('caído'); };
    check('  ni si está caído', !(await mirar(ana.address)));
    contesta = async () => Response.json(casos[0]![1]);
    check('  y cuando vuelve, «sí»: lo de antes no se recuerda', await mirar(ana.address));
    check('  se le pregunta por las dos cadenas', pedidas.at(-1) === `http://indice/index/tasks?address=${yo}&limit=300&v=all&cadena=todas`, pedidas.at(-1));
    pedidas = [];
    check('  y ya no se le vuelve a preguntar', (await mirar(ana.address)) && pedidas.length === 0);

    /* ── el índice de dirigidos ─────────────────────────────────────────── */
    console.log('\n── La bandeja no recorre la carpeta entera ──\n');

    const deNuevo = new TratosStore(join(dir, '_tratos'));
    const antes = tratosStore.dirigidosDe(lola.address).map((t) => t.id).sort().join();
    check(
      'un buzón recién arrancado ve los mismos dirigidos (el índice se rehace de la carpeta)',
      deNuevo.dirigidosDe(lola.address).map((t) => t.id).sort().join() === antes && antes.length > 0,
    );
    check('  y los de quien no tiene ninguno, vacíos', deNuevo.dirigidosDe(getAddress(`0x${'ab'.repeat(20)}`)).length === 0);
    const unoDeLola = tratosStore.dirigidosDe(lola.address)[0]!;
    unoDeLola.actualizado -= 20 * 86_400_000;
    tratosStore.guardar(unoDeLola);
    tratosStore.limpiar();
    check('al borrar uno caducado, sale del índice', !tratosStore.dirigidosDe(lola.address).some((t) => t.id === unoDeLola.id));
    check(
      '  y la bandeja de Lola tampoco lo trae',
      !((await (await pedirBandeja(lola)).json()) as Bandeja).tratos.some((x) => x.id === unoDeLola.id),
    );
    check(
      'un trato con enlace no entra en el índice',
      !tratosStore.dirigidosDe(ana.address).some((t) => t.id === conEnlaceALola),
    );

    /* ── el mismo id dos veces a la vez ─────────────────────────────────── */
    const gemelo = nuevoId();
    const [g1, g2] = await Promise.all([
      post(url(gemelo), { rolDelCreador: 'paga', oferta: await oferta(gemelo, 1, ana, 'paga', T5) }),
      post(url(gemelo), { rolDelCreador: 'cobra', oferta: await oferta(gemelo, 1, beto, 'cobra', T7) }),
    ]);
    const quedo = await leer(gemelo);
    check(
      'dos creaciones del mismo trato a la vez: una entra y la otra no pisa',
      [g1.status, g2.status].sort().join() === '201,409' && quedo.creador === (g1.status === 201 ? ana.address : beto.address),
      `${g1.status} ${g2.status}`,
    );
  } finally {
    server.close();
  }

  console.log(fallos === 0 ? '\nTodo bien.\n' : `\n${fallos} fallo(s).\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

void main();
