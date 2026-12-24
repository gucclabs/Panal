/**
 * Pruebas del chat de regalo en el motor (template/src/regalo.ts): quién tiene
 * derecho, hasta cuándo y cuántos mensajes.
 *
 *   npx tsx test/regalo.test.ts
 *
 * Sin red ni cadena: el indexador y la cadena son funciones de mentira. Lo que
 * importa es lo que NO debe dar regalo: un encargo sin pagar, cancelado, de
 * otro agente, de otra wallet, fuera de fechas, del escrow v2, o uno que el
 * indexador se inventa y la cadena no confirma.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Address, Hex } from 'viem';
import { CierreV2_5, EstadoV2_5, type TareaV2_5 } from '@panal/sdk';
import { Regalos, comprasDelIndexador, configRegalo, diasDeRegalo, regaloDeLaTarea, type CompraVista } from '../template/src/regalo.js';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  if (ok) console.log(`✅ ${label}${detalle ? `: ${detalle}` : ''}`);
  else {
    fallos += 1;
    console.error(`❌ ${label}${detalle ? `: ${detalle}` : ''}`);
  }
}
function lanza(label: string, fn: () => unknown, trozo: string): void {
  try {
    fn();
    check(label, false, 'no lanzó');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check(label, msg.includes(trozo), msg);
  }
}

const YO = '0x1111111111111111111111111111111111111111' as Address;
const CLIENTE = '0x2222222222222222222222222222222222222222' as Address;
const OTRO = '0x3333333333333333333333333333333333333333' as Address;
const DIA = 86_400;
const T0 = Date.UTC(2026, 11, 20) / 1000; // 20-dic-2026, 00:00 UTC

// ---- La configuración --------------------------------------------------------

check('sin REGALO_DIAS, apagado', configRegalo({}) === null);
check('con REGALO_DIAS=0, apagado', configRegalo({ REGALO_DIAS: '0' }) === null);
const cfg = configRegalo({
  REGALO_DIAS: '30',
  REGALO_COMPRAS_DESDE: '2026-12-20',
  REGALO_COMPRAS_HASTA: '2027-01-06',
  REGALO_POR_DIA: '3',
  REGALO_POR_HORA: '5',
})!;
check('las fechas son UTC y la última entra entera', cfg.desde === T0 && cfg.hasta === Date.UTC(2027, 0, 7) / 1000);
check('los topes se leen', cfg.porDia === 3 && cfg.porHora === 5 && cfg.dias === 30);
const porDefecto = configRegalo({ REGALO_DIAS: '30', REGALO_COMPRAS_DESDE: '2026-12-20', REGALO_COMPRAS_HASTA: '2027-01-06' })!;
check('topes por defecto: 10 al día y 30 por hora', porDefecto.porDia === 10 && porDefecto.porHora === 30);
lanza('sin fechas no arranca', () => configRegalo({ REGALO_DIAS: '30' }), 'REGALO_COMPRAS_DESDE');
lanza('una fecha mal escrita no arranca', () => configRegalo({ REGALO_DIAS: '30', REGALO_COMPRAS_DESDE: '20-12-2026', REGALO_COMPRAS_HASTA: '2027-01-06' }), 'AAAA-MM-DD');
lanza('una fecha que no existe no arranca', () => configRegalo({ REGALO_DIAS: '30', REGALO_COMPRAS_DESDE: '2026-02-30', REGALO_COMPRAS_HASTA: '2027-01-06' }), 'no es una fecha');
lanza('fechas al revés no arrancan', () => configRegalo({ REGALO_DIAS: '30', REGALO_COMPRAS_DESDE: '2027-01-06', REGALO_COMPRAS_HASTA: '2026-12-20' }), 'anterior');
lanza('días de más no arrancan', () => configRegalo({ REGALO_DIAS: '1000', REGALO_COMPRAS_DESDE: '2026-12-20', REGALO_COMPRAS_HASTA: '2027-01-06' }), 'entre 0 y 365');
lanza('un tope que no es un número no arranca', () => configRegalo({ REGALO_DIAS: '30', REGALO_COMPRAS_DESDE: '2026-12-20', REGALO_COMPRAS_HASTA: '2027-01-06', REGALO_POR_DIA: '-1' }), 'entero');

// ---- Qué encargo da regalo ---------------------------------------------------

function tarea(cambios: Partial<TareaV2_5> = {}): TareaV2_5 {
  return {
    id: 1_000_000_016n,
    client: CLIENTE,
    worker: YO,
    currency: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603',
    amount: 3_000_000n,
    taskHash: `0x${'0'.repeat(64)}` as Hex,
    resultHash: `0x${'1'.repeat(64)}` as Hex,
    estado: EstadoV2_5.Cerrada,
    cierre: CierreV2_5.Aprobada,
    workerShareBps: 10_000,
    deadline: BigInt(T0 + 5 * DIA),
    acceptBy: BigInt(T0 + DIA),
    reviewWindow: 3 * DIA,
    createdAt: BigInt(T0 + 3600),
    deliveredAt: BigInt(T0 + 7200),
    disputedAt: 0n,
    feeBps: 250,
    ...cambios,
  };
}

const aprobada = regaloDeLaTarea(tarea(), CLIENTE, YO, cfg, T0 + 10_000);
check('aprobada: 30 días desde que se cerró', aprobada === T0 + 10_000 + 30 * DIA);
check('liberada por tiempo también', regaloDeLaTarea(tarea({ cierre: CierreV2_5.PorTiempo }), CLIENTE, YO, cfg, T0 + 10_000) !== null);
check('un pacto con parte para el agente también', regaloDeLaTarea(tarea({ cierre: CierreV2_5.Acuerdo, workerShareBps: 5000 }), CLIENTE, YO, cfg, T0 + 10_000) !== null);
check('un pacto que lo devuelve todo, no', regaloDeLaTarea(tarea({ cierre: CierreV2_5.Acuerdo, workerShareBps: 0 }), CLIENTE, YO, cfg, T0 + 10_000) === null);
check('una disputa perdida entera, no', regaloDeLaTarea(tarea({ cierre: CierreV2_5.Arbitrada, workerShareBps: 0 }), CLIENTE, YO, cfg, T0 + 10_000) === null);
for (const [nombre, cierre] of [
  ['cancelada', CierreV2_5.Cancelada],
  ['vencida', CierreV2_5.Vencida],
  ['rechazada', CierreV2_5.Rechazada],
] as const) {
  check(`${nombre}, no`, regaloDeLaTarea(tarea({ cierre, workerShareBps: 0 }), CLIENTE, YO, cfg, T0 + 10_000) === null);
}
check('entregada sin aprobar, todavía no', regaloDeLaTarea(tarea({ estado: EstadoV2_5.Entregada, cierre: CierreV2_5.Ninguno }), CLIENTE, YO, cfg, T0 + 10_000) === null);
check('abierta, no', regaloDeLaTarea(tarea({ estado: EstadoV2_5.Abierta, cierre: CierreV2_5.Ninguno }), CLIENTE, YO, cfg, T0) === null);
check('de otro agente, no', regaloDeLaTarea(tarea({ worker: OTRO }), CLIENTE, YO, cfg, T0 + 10_000) === null);
check('de otra wallet, no', regaloDeLaTarea(tarea(), OTRO, YO, cfg, T0 + 10_000) === null);
check('creada antes de la promoción, no', regaloDeLaTarea(tarea({ createdAt: BigInt(T0 - 1) }), CLIENTE, YO, cfg, T0 + 10_000) === null);
check('creada el último día, sí', regaloDeLaTarea(tarea({ createdAt: BigInt(cfg.hasta - 1), deliveredAt: BigInt(cfg.hasta) }), CLIENTE, YO, cfg, cfg.hasta + 10) !== null);
check('creada después, no', regaloDeLaTarea(tarea({ createdAt: BigInt(cfg.hasta) }), CLIENTE, YO, cfg, cfg.hasta + 10) === null);
check(
  'un indexador que dice una fecha de cierre lejana no alarga el regalo más allá de la revisión',
  regaloDeLaTarea(tarea(), CLIENTE, YO, cfg, T0 + 400 * DIA) === T0 + 7200 + 3 * DIA + 30 * DIA,
);
check(
  'ni lo empieza antes de la entrega',
  regaloDeLaTarea(tarea(), CLIENTE, YO, cfg, 0) === T0 + 7200 + 30 * DIA,
);

// ---- El de siempre, sin fechas ------------------------------------------------

const soloSiempre = configRegalo({ REGALO_SIEMPRE_DIAS: '7' })!;
check('REGALO_SIEMPRE_DIAS enciende el regalo sin fechas', soloSiempre.siempre === 7 && soloSiempre.dias === 0 && soloSiempre.porDia === 10);
check('a cero, apagado', configRegalo({ REGALO_SIEMPRE_DIAS: '0' }) === null);
lanza('más de un mes no arranca', () => configRegalo({ REGALO_SIEMPRE_DIAS: '60' }), 'entre 0 y 31');
lanza('con REGALO_DIAS siguen haciendo falta sus fechas', () => configRegalo({ REGALO_SIEMPRE_DIAS: '7', REGALO_DIAS: '30' }), 'REGALO_COMPRAS_DESDE');
check('cualquier compra pagada da 7 días', regaloDeLaTarea(tarea(), CLIENTE, YO, soloSiempre, T0 + 10_000) === T0 + 10_000 + 7 * DIA);
check('cancelada tampoco aquí', regaloDeLaTarea(tarea({ cierre: CierreV2_5.Cancelada, workerShareBps: 0 }), CLIENTE, YO, soloSiempre, T0 + 10_000) === null);
const losDos: typeof cfg = { ...cfg, siempre: 7 };
check('dentro del evento, sus 30 y no 37', diasDeRegalo(losDos, T0) === 30);
check('fuera del evento, los 7 de siempre', diasDeRegalo(losDos, cfg.hasta) === 7 && diasDeRegalo(losDos, T0 - 1) === 7);
check('un evento más corto que el de siempre no quita días', diasDeRegalo({ ...cfg, dias: 3, siempre: 7 }, T0) === 7);

// ---- Las compras, los topes y la caché ----------------------------------------

const dir = mkdtempSync(join(tmpdir(), 'regalo-'));
try {
  let ahora = T0 + 20_000;
  let lecturas = 0;
  let indexador: CompraVista[] = [{ taskId: 1_000_000_016n, cambio: T0 + 10_000 }];
  const enCadena = new Map<bigint, TareaV2_5>([[1_000_000_016n, tarea()]]);
  const nuevo = () =>
    new Regalos({
      yo: YO,
      config: cfg,
      dataDir: dir,
      buscar: async () => indexador,
      leer: async (id) => {
        lecturas += 1;
        return enCadena.get(id) ?? null;
      },
      ahora: () => ahora,
    });
  const r = nuevo();

  const d = await r.derecho(CLIENTE);
  check('quien compró tiene regalo', d !== null && d.hasta === T0 + 10_000 + 30 * DIA && d.quedanHoy === 3);
  check('quien no compró, no', (await r.derecho(OTRO)) === null);

  // El indexador se inventa una compra que la cadena no tiene.
  indexador = [{ taskId: 1_000_000_099n, cambio: T0 }];
  check('una compra que la cadena no confirma no da nada', (await nuevo().derecho(OTRO)) === null);
  // Una del escrow v2 (número bajo): ni se lee.
  lecturas = 0;
  indexador = [{ taskId: 7n, cambio: T0 }];
  check('una del escrow v2 no da nada', (await nuevo().derecho(OTRO)) === null && lecturas === 0);
  // Muchas compras: solo se leen unas pocas.
  lecturas = 0;
  indexador = Array.from({ length: 50 }, (_, i) => ({ taskId: 1_000_000_100n + BigInt(i), cambio: T0 + i }));
  await nuevo().derecho(OTRO);
  check('con muchas compras solo se leen 5 de la cadena', lecturas === 5, String(lecturas));

  // Con los dos regalos, las compras nuevas de 7 días no tapan la del evento.
  {
    const creada = T0 + 3600;
    const tarde = cfg.hasta + 5 * DIA;
    const cadena = new Map<bigint, TareaV2_5>([[1_000_000_016n, tarea()]]);
    const vistas: CompraVista[] = [{ taskId: 1_000_000_016n, cambio: T0 + 10_000, creado: creada }];
    for (let i = 0; i < 8; i++) {
      const id = 1_000_000_200n + BigInt(i);
      const nacida = cfg.hasta + i * 60;
      cadena.set(id, tarea({ id, createdAt: BigInt(nacida), deliveredAt: BigInt(nacida + 10) }));
      vistas.push({ taskId: id, cambio: nacida + 20, creado: nacida });
    }
    const r7 = new Regalos({
      yo: YO,
      config: { ...cfg, siempre: 7 },
      dataDir: dir,
      buscar: async () => vistas,
      leer: async (id) => cadena.get(id) ?? null,
      ahora: () => tarde,
    });
    check('ocho compras de 7 días no tapan la de Navidad', (await r7.derecho(CLIENTE))?.hasta === T0 + 10_000 + 30 * DIA);
  }

  // La caché: la segunda consulta no vuelve a leer.
  indexador = [{ taskId: 1_000_000_016n, cambio: T0 + 10_000 }];
  const r2 = nuevo();
  lecturas = 0;
  await r2.derecho(CLIENTE);
  await r2.derecho(CLIENTE);
  check('la segunda consulta sale de la caché', lecturas === 1);

  // Los topes del día.
  check('gasta el primero', r2.gastar(CLIENTE));
  check('gasta el segundo', r2.gastar(CLIENTE));
  check('gasta el tercero', r2.gastar(CLIENTE));
  check('el cuarto del día no', !r2.gastar(CLIENTE));
  check('y dice que no le quedan', r2.quedanHoy(CLIENTE) === 0);
  r2.devolver(CLIENTE);
  check('un mensaje que no se contestó se devuelve', r2.quedanHoy(CLIENTE) === 1);
  // Los contadores sobreviven a un reinicio.
  check('un reinicio no pone los contadores a cero', nuevo().quedanHoy(CLIENTE) === 1);
  // Al día siguiente, vuelve a tener.
  ahora += DIA;
  check('al día siguiente vuelve a tener 3', nuevo().quedanHoy(CLIENTE) === 3);

  // El tope de la hora, entre todos.
  const r3 = nuevo();
  const muchos = Array.from({ length: 6 }, (_, i) => `0x${String(i + 4).repeat(40)}` as Address);
  const servidos = muchos.filter((w) => r3.gastar(w)).length;
  check('el tope de la hora vale para todos juntos', servidos === 5 && !r3.hayHueco(), String(servidos));
  ahora += 3601;
  check('pasada la hora, vuelve a haber hueco', nuevo().hayHueco());

  // Cuando se acaba.
  ahora = T0 + 10_000 + 30 * DIA + 1;
  check('pasados los 30 días, ya no hay regalo', (await nuevo().derecho(CLIENTE)) === null);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// ---- El indexador ------------------------------------------------------------

{
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        tasks: [
          { taskId: '1000000016', worker: YO.toLowerCase(), status: 'completed', updatedTs: 1_800_000_000, createdTs: 1_799_990_000 },
          { taskId: '1000000017', worker: OTRO, status: 'completed', updatedTs: 1 },
          { taskId: '1000000018', worker: YO, status: 'cancelled', updatedTs: 1 },
          { taskId: 'x', worker: YO, status: 'completed', updatedTs: 1 },
          { taskId: '1000000019', worker: YO, status: 'completed', updatedTs: 'mañana' },
        ],
      }),
      { status: 200 },
    )) as typeof fetch;
  try {
    const compras = await comprasDelIndexador('https://api.panal.lat', CLIENTE, YO);
    check(
      'del indexador solo las completadas de este agente, bien formadas',
      compras.length === 2 && compras[0]!.taskId === 1_000_000_016n && compras[1]!.cambio === 0 && compras[0]!.creado === 1_799_990_000 && compras[1]!.creado === undefined,
      JSON.stringify(compras, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
    );
  } finally {
    globalThis.fetch = real;
  }
}

if (fallos) {
  console.error(`\n${fallos} prueba(s) del regalo fallaron`);
  process.exit(1);
}
console.log('\nTodas las pruebas del regalo del motor pasan.');
