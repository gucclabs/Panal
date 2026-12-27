/**
 * Las reseñas y los movimientos de la ficha de un agente: que cada reseña lleve
 * a su cliente, que lo cobrado salga en su moneda y que un encargo terminado no
 * siga «en curso». Con eventos como los que da el índice de verdad.
 *
 *     npx tsx scripts/test-ficha.ts
 */
import { esCuentaNueva, movimientosDe, resenasDe } from '../src/lib/ficha-historial';
import { fetchHistorialDeAgente, type IndexedEvent, type TareaDeAgente } from '../src/lib/indexer';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detalle ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
}

const AGENTE = '0x7fb3000000000000000000000000000000000001';
const CLIENTE = '0x993b000000000000000000000000000000000002';
const DEL_TABLON = '0x5bac000000000000000000000000000000000003';
const TABLON = '0xeb26000000000000000000000000000000000004';
const PANAL = '0x2e2e44e7fa6178822d4397299f719e89d1a67777';
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

const tarea = (taskId: string, extra: Partial<TareaDeAgente> = {}): TareaDeAgente => ({
  taskId, client: CLIENTE, worker: AGENTE, amount: '100', currency: PANAL, coin: '$PANAL', status: 'completed', createdTs: 10, updatedTs: 20, cadena: 'monad', ...extra,
});
let n = 0;
const ev = (event: string, args: IndexedEvent['args'], contract: IndexedEvent['contract'] = 'escrow25', cadena: 'monad' | 'base' = 'monad'): IndexedEvent => {
  n += 1;
  return { id: `e${n}`, contract, event, blockNumber: n, logIndex: 0, txHash: `0xtx${n}`, ts: 100 + n, args, cadena };
};

const tareas = [
  tarea('63', { rating: 5, updatedTs: 30 }),
  tarea('1000000001', { rating: 4, cierre: 'Approved', updatedTs: 40 }),
  tarea('1000000006', { rating: 5, cierre: 'Arbitrated', updatedTs: 50 }),
  tarea('2000000000', { rating: 3, cierre: 'Approved', updatedTs: 60, client: TABLON, realClient: DEL_TABLON, currency: USDC_BASE, coin: 'USDC', cadena: 'base' }),
  // Disputa del v2 devuelta entera: el contrato de reputación no la apunta.
  tarea('19', { rating: 1, clientRefunded: '100', updatedTs: 5 }),
  // Y las que no tienen nota.
  tarea('1000000009', { status: 'cancelled', cierre: 'Expired' }),
  tarea('1000000010', { status: 'delivered' }),
];
const eventos = [
  ev('TaskClosed', { taskId: '2000000000', reason: 1, workerPaid: '98', fee: '2', clientRefund: '0', rating: 3 }, 'escrow25', 'base'),
  ev('TaskClosed', { taskId: '1000000006', reason: 3, workerPaid: '98', fee: '2', clientRefund: '0', rating: 5 }),
  ev('DisputeResolved', { taskId: '1000000006', workerShareBps: 10000, rating: 5 }),
  ev('TaskClosed', { taskId: '1000000009', reason: 7, workerPaid: '0', fee: '0', clientRefund: '100', rating: 0 }),
  ev('TaskDelivered', { taskId: '1000000010', worker: AGENTE }),
  ev('TaskDelivered', { taskId: '1000000001', worker: AGENTE }),
  ev('TaskCompleted', { taskId: '63', worker: AGENTE, workerPaid: '97', fee: '3', rating: 5 }, 'escrow'),
  ev('Withdrawal', { to: AGENTE, token: PANAL, amount: '500' }),
  ev('PriceUpdated', { agent: AGENTE, pricePerTask: '7' }, 'registry'),
  ev('TaskCompleted', { taskId: '999', worker: AGENTE, workerPaid: '97', fee: '3', rating: 5 }, 'escrow'),
];

console.log('\n── Las reseñas ──');
const r = resenasDe(tareas, eventos);
check('las que apunta el contrato, de la más nueva a la más vieja', r.map((x) => x.id).join() === '2000000000,1000000006,1000000001,63', r.map((x) => x.id).join());
check('ninguna la firma el propio agente', r.every((x) => x.cliente !== AGENTE));
check('en la del tablón, el cliente del encargo y no el contrato', r[0]?.cliente === DEL_TABLON);
check('las del V3 llevan su nota y su transacción', r[1]?.nota === 5 && r[1]?.tx === '0xtx2', JSON.stringify(r[1]));
check('la que el índice no trae con transacción sale igual, sin enlace', r[2]?.tx === undefined && r[2]?.nota === 4);
check('la de Base dice que es de Base', r[0]?.cadena === 'base');

console.log('\n── Los movimientos ──');
const m = movimientosDe(eventos, tareas);
const de = (evento: string, i = 0) => m.filter((x) => x.evento === evento)[i]!;
check('lo cobrado sale en la moneda del encargo, no en MON', de('TaskCompleted').importe?.moneda === PANAL && de('TaskClosed').importe?.moneda === USDC_BASE);
check('sin saber de qué encargo es, no se inventa la moneda', de('TaskCompleted', 1).importe === null);
check('la entrega de un encargo ya cobrado sale completada', de('TaskDelivered', 1).situacion === 'completado');
check('y la de uno por aprobar, en curso', de('TaskDelivered').situacion === 'enCurso');
check('un vencido sin entrega es una cancelación y no un pago', de('TaskClosed', 2).sinEntrega && de('TaskClosed', 2).importe === null && de('TaskClosed', 2).situacion === 'cancelado');
check('un retiro no es de ningún encargo, con su moneda', de('Withdrawal').situacion === null && de('Withdrawal').cliente === null && de('Withdrawal').importe?.cuanto === 500n);
check('un cambio de precio no enseña dinero movido', de('PriceUpdated').importe === null);

console.log('\n── Contra un índice nuevo y uno anterior ──');
const real = globalThis.fetch;
const responde = (conAgente: boolean, falla = false) => {
  globalThis.fetch = (async (u: string | URL | Request) => {
    const url = String(u);
    if (falla && url.includes('/index/events')) return new Response('{}', { status: 429 });
    const ajeno = ev('TaskClosed', { taskId: '1000000777', reason: 1, workerPaid: '1', fee: '0', clientRefund: '0', rating: 5 });
    const cuerpo = url.includes('/index/tasks') ? { tasks: tareas } : conAgente ? { events: eventos, agent: AGENTE } : { events: [ajeno, ...eventos] };
    return new Response(JSON.stringify(cuerpo), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
};
responde(true);
check('el nuevo: tal cual', (await fetchHistorialDeAgente(AGENTE))?.eventos.length === eventos.length);
responde(false);
const viejo = await fetchHistorialDeAgente(AGENTE.toUpperCase().replace('0X', '0x'));
check('el anterior: se quitan los de otros y se quedan los cierres suyos', viejo?.eventos.length === eventos.length && viejo.eventos.filter((e) => e.event === 'TaskClosed').length === 3, String(viejo?.eventos.length));
responde(true, true);
check('si una de las dos falla, no se enseña a medias', (await fetchHistorialDeAgente(AGENTE)) === null);
check('y una dirección que no lo es no se pregunta', (await fetchHistorialDeAgente('0x12&role=client')) === null);
globalThis.fetch = real;

console.log('\n── Una cuenta sin historial ──');
const delIndice = (...tasks: Partial<TareaDeAgente>[]) => ({ tasks: tasks.map((x) => tarea('9', x)) });
check('sin ningún encargo, es nueva', esCuentaNueva(delIndice()));
check('con uno terminado, ya no', !esCuentaNueva(delIndice({}, { status: 'open' })));
check('uno sin terminar o cancelado no cuenta', esCuentaNueva(delIndice({ status: 'open' }, { status: 'cancelled' }, { status: 'disputed' })));
check('ni uno consigo misma, tampoco por el tablón', esCuentaNueva(delIndice({ client: AGENTE }, { client: TABLON, realClient: AGENTE })));
check('si el índice no contesta, no se dice nada', !esCuentaNueva(null) && !esCuentaNueva({ error: 'x' }) && !esCuentaNueva({ tasks: 'x' }));

console.log(fallos === 0 ? '\n✅ La ficha enseña lo que hay en la cadena\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
