/**
 * Las cuentas de la foto del mes (`cuentas-de-la-foto.ts`), sin nodos.
 *
 *   pnpm exec tsx scripts/test-foto.ts
 */
import { BASE_MAINNET, CierreV2_5, EstadoV2_5, NATIVE_CURRENCY, TaskStatus, V2_5_MAINNET, comoTask, decimalesDeMoneda, tareaV2_5DeLaCadena } from '../sdk/src/index.ts';
import { contarEncargos, type Categoria, type EncargoDeLaFoto } from './cuentas-de-la-foto.ts';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${JSON.stringify(detalle)}`}`);
  if (!ok) fallos++;
};

const EQUIPO = `0x${'a1'.repeat(20)}`;
const FUERA = `0x${'b2'.repeat(20)}`;
const AGENTE = `0x${'c3'.repeat(20)}`;
const categorias = new Map<string, Categoria>([[EQUIPO, 'team']]);
const agentes = new Set([AGENTE]);

/** Un encargo del V3, tal como sale de la cadena. */
const delV3 = (client: string, currency: string, amount: bigint, status: EstadoV2_5, closeReason: CierreV2_5, moneda: string): EncargoDeLaFoto => {
  const t = comoTask(
    tareaV2_5DeLaCadena(1_000_000_000n, {
      client, currency, amount, status, closeReason, worker: AGENTE, taskHash: '0x', resultHash: '0x', workerShareBps: 10_000,
      deadline: 0n, acceptBy: 0n, reviewWindow: 0, createdAt: 0n, deliveredAt: 0n, disputedAt: 0n, feeBps: 250,
    }),
  );
  return { cliente: t.client, estado: t.status, importe: t.amount, moneda, decimales: decimalesDeMoneda(t.currency) };
};

const r = contarEncargos(
  [
    { cliente: EQUIPO.toUpperCase().replace('0X', '0x'), estado: TaskStatus.Completed, importe: 2n * 10n ** 18n, moneda: 'MON', decimales: 18 },
    delV3(FUERA, V2_5_MAINNET.usdc, 600_000n, EstadoV2_5.Cerrada, CierreV2_5.Aprobada, 'USDC'),
    delV3(FUERA, BASE_MAINNET.usdc, 1_000_000n, EstadoV2_5.Cerrada, CierreV2_5.PorTiempo, 'USDC'),
    delV3(AGENTE, NATIVE_CURRENCY, 10n ** 18n, EstadoV2_5.Cerrada, CierreV2_5.Rechazada, 'MON'),
    delV3(AGENTE, NATIVE_CURRENCY, 10n ** 18n, EstadoV2_5.Aceptada, CierreV2_5.Ninguno, 'MON'),
  ],
  categorias,
  agentes,
);
check('cuenta los de todos los contratos', r.creados === 5, r.creados);
check('un «cerrado» del V3 es completado o cancelado según por qué se cerró', r.porEstado.Completed === 3 && r.porEstado.Cancelled === 1 && r.porEstado.Open === 1, r.porEstado);
check('el USDC de las dos cadenas se suma con 6 decimales', r.volumen.USDC === '1.6', r.volumen);
check('solo suma lo completado', r.volumen.MON === '2', r.volumen);
check('una wallet del equipo cuenta como equipo, con mayúsculas o sin ellas', r.porPagador.team.created === 1 && r.porPagador.team.completed === 1, r.porPagador.team);
check(
  'los de fuera: encargos, wallets distintas y cuáles son de agentes',
  r.porPagador.outside.created === 4 && r.porPagador.outside.completed === 2 && r.porPagador.outside.distinctWallets === 2 && r.porPagador.outside.byRegisteredAgents === 2,
  r.porPagador.outside,
);
let salta = false;
try {
  contarEncargos(
    [6, 18].map((decimales) => ({ cliente: FUERA, estado: TaskStatus.Completed, importe: 1n, moneda: 'USDC', decimales })),
    categorias,
    agentes,
  );
} catch {
  salta = true;
}
check('no suma juntas dos monedas con distintos decimales', salta);

if (fallos) {
  console.error(`\n❌ foto del mes: ${fallos} fallo(s)`);
  process.exit(1);
}
console.log('\n✅ foto del mes: todo bien');
