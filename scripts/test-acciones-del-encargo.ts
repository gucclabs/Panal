/**
 * Panal — el botón de dinero que ofrece la app en un encargo (`queToca`).
 *
 *     npx tsx --tsconfig movil/tsconfig.json scripts/test-acciones-del-encargo.ts
 *
 * La app prometía «puedes recuperar tu depósito» y «puedes cobrar sin él» y no
 * tenía botón para ninguna de las dos: había que ir a panal.lat. Se comprueba,
 * con las reglas del contrato V3 (Monad y Base), qué ofrece a cada parte:
 * recuperar el depósito pasado el plazo, cobrar acabada la revisión, cumplir
 * una decisión firme y cerrar una disputa caducada; y nada antes de tiempo ni
 * a quien no le toca.
 */
import { ESTADO } from '../src/lib/escrow.js';
import { queToca } from '../movil/src/lib/accionesDelEncargo.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};

const DIA = 86_400;
const ahora = 1_800_000_000;
const OBRERO = '0x00000000000000000000000000000000000000b0' as const;
type T = Parameters<typeof queToca>[0];
const base = (o: Partial<T>): T => ({
  id: 1_000_000_007n,
  version: 'v2_5',
  status: ESTADO.Abierta,
  worker: OBRERO,
  deadline: BigInt(ahora + 3 * DIA),
  createdAt: BigInt(ahora - DIA),
  aceptada: true,
  acceptBy: BigInt(ahora + DIA),
  reviewWindow: 3 * DIA,
  role: 'client',
  ...o,
});
const sinDecision = { cumplible: false, enPie: false };
const BASE_ID = 2_000_000_007n;

for (const [cadena, id] of [['Monad', 1_000_000_007n], ['Base', BASE_ID]] as const) {
  console.log(`\n── ${cadena} ──`);
  check('  quien paga, dentro del plazo: nada', queToca(base({ id }), ahora, sinDecision) === null);
  check(
    '  quien paga, plazo pasado y sin entregar: recuperar',
    queToca(base({ id, deadline: BigInt(ahora - 60) }), ahora, sinDecision) === 'recuperar',
  );
  check(
    '  quien trabaja, el mismo encargo: nada (no es su dinero)',
    queToca(base({ id, deadline: BigInt(ahora - 60), role: 'worker' }), ahora, sinDecision) === null,
  );
  const entregada = { id, status: ESTADO.Entregada, deliveredAt: BigInt(ahora - DIA) };
  check('  entregada, en revisión: nada para ninguno', queToca(base({ ...entregada, role: 'worker' }), ahora, sinDecision) === null && queToca(base(entregada), ahora, sinDecision) === null);
  const revisada = { ...entregada, deliveredAt: BigInt(ahora - 3 * DIA - 60) };
  check('  revisión acabada: quien trabaja cobra', queToca(base({ ...revisada, role: 'worker' }), ahora, sinDecision) === 'cobrar');
  check('  y a quien paga no le ofrece recuperar lo entregado', queToca(base(revisada), ahora, sinDecision) === null);
  const disputa = { id, status: ESTADO.EnDisputa, disputedAt: BigInt(ahora - DIA) };
  check('  disputa reciente: nada', queToca(base(disputa), ahora, sinDecision) === null);
  check('  decisión firme: cumplir (las dos partes)', queToca(base(disputa), ahora, { cumplible: true, enPie: true }) === 'cumplir' && queToca(base({ ...disputa, role: 'worker' }), ahora, { cumplible: true, enPie: true }) === 'cumplir');
  const caducada = { ...disputa, disputedAt: BigInt(ahora - 15 * DIA) };
  check('  disputa de más de 14 días sin decisión: cerrar', queToca(base(caducada), ahora, sinDecision) === 'cerrar');
  check('  con una decisión en pie no se cierra por caducidad', queToca(base(caducada), ahora, { cumplible: false, enPie: true }) === null);
}

console.log('\n── El escrow v2 ──');
check('  sus disputas no se tocan desde aquí', queToca(base({ id: 12n, version: 'v2', status: ESTADO.EnDisputa, disputedAt: BigInt(ahora - 30 * DIA) }), ahora, sinDecision) === null);

console.log(fallos === 0 ? '\n✅ Cada parte ve el botón que le toca, y solo cuando le toca\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
