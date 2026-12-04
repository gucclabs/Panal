/**
 * Los pasos de un encargo con su transacción, sin red: lo que enseñan la web
 * (ventana del panel) y la app (pantalla del expediente).
 *
 * Fija dos cosas: que solo salen transacciones de ESE encargo aunque el
 * indexador sea anterior a `?task=` y devuelva los últimos de todos, y que el
 * progreso se pinta igual en el escrow v2 (sin «aceptado») y en el del V3.
 */
import { pasosDeEventos } from '../../src/lib/indexer.ts';
import { progresoDelEncargo } from '../../src/lib/pasosDelEncargo.ts';
import { idDelV2_5 } from '../../src/lib/escrow.ts';

let bien = 0, mal = 0;
const dice = (q, c) => { if (c) { bien++; console.log('  ✅', q); } else { mal++; console.log('  ❌', q); } };

let n = 0;
const ev = (event, taskId, extra = {}) => {
  n += 1;
  const tx = `0x${n.toString(16).padStart(64, '0')}`;
  return { id: `${tx}-0`, contract: 'escrow', event, blockNumber: 100 + n, logIndex: 0, txHash: tx, ts: 1_796_300_000 + n, args: { taskId }, ...extra };
};

console.log('Solo los de ese encargo, en orden');
{
  const creado = ev('TaskCreated', '7');
  const otro = ev('TaskCreated', '8');
  const entregado = ev('TaskDelivered', '7');
  const registro = ev('AgentRegistered', '7', { contract: 'registry' });
  const raro = ev('TaskDelivered', '7', { txHash: 'nada' });
  const completado = ev('TaskCompleted', '7');
  // Desordenados y del más nuevo al más viejo, como los da `/index/events` sin filtro.
  const pasos = pasosDeEventos('7', [completado, raro, registro, entregado, otro, creado]);
  dice('tres pasos', pasos.length === 3);
  dice('creado, entregado, completado', pasos.map((p) => p.clave).join(',') === 'creado,entregado,completado');
  dice('ninguno del encargo 8', !pasos.some((p) => p.txHash === otro.txHash));
  dice('ni del registro ni con un hash que no es hash', !pasos.some((p) => p.txHash === registro.txHash || p.txHash === 'nada'));
  dice('cada uno con su fecha', pasos[0].ts === creado.ts);
}

console.log('El progreso en el escrow v2');
{
  const pasos = pasosDeEventos('7', [ev('TaskCreated', '7'), ev('TaskDelivered', '7')]);
  const p = progresoDelEncargo(7n, pasos);
  dice('camino sin «aceptado»', p.camino.join(',') === 'creado,entregado,completado');
  dice('dos de tres hechos', p.hechos === 2);
  dice('sin desvío', p.desvio === null);
}

console.log('El progreso en el escrow del V3');
{
  const id = idDelV2_5(5n);
  const s = id.toString();
  const pasos = pasosDeEventos(s, [ev('TaskCreated', s, { contract: 'escrow25' }), ev('TaskAccepted', s, { contract: 'escrow25' })]);
  const p = progresoDelEncargo(id, pasos);
  dice('camino con «aceptado»', p.camino.join(',') === 'creado,aceptado,entregado,completado');
  dice('dos de cuatro hechos', p.hechos === 2);
}

console.log('Un encargo que se salió del camino');
{
  const pasos = pasosDeEventos('9', [ev('TaskCreated', '9'), ev('TaskDelivered', '9'), ev('TaskDisputed', '9')]);
  const p = progresoDelEncargo(9n, pasos);
  dice('la disputa es el desvío', p.desvio === 'disputa');
  dice('y lo hecho antes sigue hecho', p.hechos === 2);
}

console.log(`\n${bien} bien, ${mal} mal\n`);
process.exit(mal ? 1 : 0);
