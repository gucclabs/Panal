/**
 * Los pactos: el agente contesta solo a los repartos que propone el cliente.
 *
 *   npx tsx test/pactos.test.ts
 *
 * HERMÉTICO: la cadena y la wallet son dobles.
 *
 * Lo que se protege:
 *   1. Antes de entregar acepta cualquier reparto (es devolver el dinero).
 *   2. Ya entregado —en la cadena o en disco— o en disputa, nunca por debajo
 *      del mínimo ni de lo que decidieron los jueces: el cliente no puede
 *      quedarse la entrega gratis proponiendo el 0 %.
 *   3. Por debajo contrapropone UNA vez, y avisa una vez por propuesta.
 *   4. No decide mientras se trabaja, no firma con la wallet ocupada, solo
 *      atiende propuestas del cliente y nada lanza.
 */

import type { Address, Hex } from 'viem';
import { EstadoV2_5, idDelV2_5, idEnLaCadena } from '@panal/sdk';
import { decidirPacto, opcionesDePactos, pct, repasarPactos, type PactosDeps } from '../template/src/pactos.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const YO = '0x1558cF6aed695F3F8AafE488058EfE28d216E69C' as Address;
const CLIENTE = '0x00000000000000000000000000000000000000c1' as Address;
const OTRO = '0x00000000000000000000000000000000000000d2' as Address;
const CERO = `0x${'0'.repeat(64)}` as Hex;
const HUELLA = `0x${'ab'.repeat(32)}` as Hex;

// ── Las opciones ──────────────────────────────────────────────────────────
{
  const avisos: string[] = [];
  const antes = console.warn;
  console.warn = (m: string) => void avisos.push(m);
  try {
    check('por defecto: 50 % y cada 5 min', JSON.stringify(opcionesDePactos({})) === JSON.stringify({ minimoBps: 5000, cadaMin: 5 }));
    check('PACTOS=off lo apaga', opcionesDePactos({ PACTOS: 'off' }) === null);
    check('PACTOS=OFF también', opcionesDePactos({ PACTOS: ' OFF ' }) === null);
    check('PACTOS_MINIMO=70', opcionesDePactos({ PACTOS_MINIMO: '70' })?.minimoBps === 7000);
    check('PACTOS_MINIMO=«70 %»', opcionesDePactos({ PACTOS_MINIMO: '70 %' })?.minimoBps === 7000);
    check('PACTOS_MINIMO=«33,5»', opcionesDePactos({ PACTOS_MINIMO: '33,5' })?.minimoBps === 3350);
    check('PACTOS_MINIMO=0 acepta todo tras entregar', opcionesDePactos({ PACTOS_MINIMO: '0' })?.minimoBps === 0);
    check('PACTOS_MINIMO=100', opcionesDePactos({ PACTOS_MINIMO: '100' })?.minimoBps === 10_000);
    check('PACTOS_MINIMO=150 → 50 y avisa', opcionesDePactos({ PACTOS_MINIMO: '150' })?.minimoBps === 5000 && avisos.length === 1);
    check('PACTOS_MINIMO=abc → 50 y avisa', opcionesDePactos({ PACTOS_MINIMO: 'abc' })?.minimoBps === 5000 && avisos.length === 2);
    check('PACTOS_MINUTOS=0 → 5', opcionesDePactos({ PACTOS_MINUTOS: '0' })?.cadaMin === 5);
    check('PACTOS_MINUTOS=2', opcionesDePactos({ PACTOS_MINUTOS: '2' })?.cadaMin === 2);
  } finally {
    console.warn = antes;
  }
  check('pct(5000) = 50 %', pct(5000) === '50 %');
  check('pct(3333) = 33.33 %', pct(3333) === '33.33 %');
}

// ── La decisión ───────────────────────────────────────────────────────────
type Entrada = Parameters<typeof decidirPacto>[0];
const base = (o: Partial<Entrada> & { estado?: EstadoV2_5; resultHash?: Hex; bps?: number; by?: Address }): Entrada => ({
  propuesta: o.propuesta === null ? null : { by: o.by ?? CLIENTE, workerShareBps: o.bps ?? 0 },
  yo: YO,
  tarea: {
    client: CLIENTE,
    worker: o.tarea?.worker ?? YO,
    estado: o.estado ?? EstadoV2_5.Aceptada,
    resultHash: o.resultHash ?? CERO,
  },
  resultadoEnDisco: o.resultadoEnDisco ?? false,
  trabajando: o.trabajando ?? false,
  minimoBps: o.minimoBps ?? 5000,
  falloBps: o.falloBps ?? null,
  yaContrapropuesto: o.yaContrapropuesto ?? false,
  rehusada: o.rehusada ?? false,
});
const d = (o: Parameters<typeof base>[0]) => decidirPacto(base(o));

check('sin propuesta: nada', d({ propuesta: null }).accion === 'nada');
check('la propuesta es mía: nada', d({ by: YO, bps: 0 }).accion === 'nada');
check('la propone un tercero: nada', d({ by: OTRO, bps: 0 }).accion === 'nada');
check('la dirección del cliente en minúsculas también vale', d({ by: CLIENTE.toLowerCase() as Address, bps: 0 }).accion === 'aceptar');
check('tarea de otro: nada', d({ tarea: { worker: OTRO } as never, bps: 0 }).accion === 'nada');
check('cerrada: nada', d({ estado: EstadoV2_5.Cerrada, bps: 0 }).accion === 'nada');
check('reparto imposible: nada', d({ bps: 10_001 }).accion === 'nada');

{
  const r = d({ estado: EstadoV2_5.Aceptada, bps: 0 });
  check('antes de entregar, 0 %: acepta', r.accion === 'aceptar' && r.bps === 0, JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.Abierta, bps: 0 });
  check('sin aceptar todavía, 0 %: acepta', r.accion === 'aceptar' && r.bps === 0, JSON.stringify(r));
}
check('trabajándola: espera', d({ bps: 0, trabajando: true }).accion === 'esperar');
check('trabajándola, aunque llegue al mínimo: espera', d({ bps: 9000, trabajando: true, estado: EstadoV2_5.Entregada }).accion === 'esperar');
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 3000 });
  check('entregada, 30 %: contrapropone el 50 %', r.accion === 'contraproponer' && r.bps === 5000, JSON.stringify(r));
}
check('entregada, 30 %, ya contrapropuesto: nada', d({ estado: EstadoV2_5.Entregada, bps: 3000, yaContrapropuesto: true }).accion === 'nada');
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 5000 });
  check('entregada, 50 %: acepta', r.accion === 'aceptar' && r.bps === 5000, JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 8000, yaContrapropuesto: true });
  check('entregada, 80 % tras contraproponer: acepta', r.accion === 'aceptar' && r.bps === 8000, JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.Aceptada, resultadoEnDisco: true, bps: 0 });
  check('resultado en disco sin anclar cuenta como entregado', r.accion === 'contraproponer' && r.bps === 5000, JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.Aceptada, resultHash: HUELLA, bps: 0 });
  check('resultHash en la cadena cuenta como entregado', r.accion === 'contraproponer', JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.EnDisputa, bps: 6000, falloBps: 8000 });
  check('en disputa con fallo del 80 %, 60 %: contrapropone el 80 %', r.accion === 'contraproponer' && r.bps === 8000, JSON.stringify(r));
}
check('en disputa con fallo del 80 %, 80 %: acepta', d({ estado: EstadoV2_5.EnDisputa, bps: 8000, falloBps: 8000 }).accion === 'aceptar');
{
  const r = d({ estado: EstadoV2_5.EnDisputa, bps: 4000, falloBps: 2000 });
  check('en disputa con fallo del 20 %: manda el mínimo (50 %)', r.accion === 'contraproponer' && r.bps === 5000, JSON.stringify(r));
}
check('en disputa sin fallo, 50 %: acepta', d({ estado: EstadoV2_5.EnDisputa, bps: 5000 }).accion === 'aceptar');
check('mínimo 0: entregada, 0 % se acepta', d({ estado: EstadoV2_5.Entregada, bps: 0, minimoBps: 0 }).accion === 'aceptar');
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 9999, minimoBps: 10_000 });
  check('mínimo 100: 99,99 % contrapropone el 100 %', r.accion === 'contraproponer' && r.bps === 10_000, JSON.stringify(r));
}

// Rehusada por el filtro (pide dañar a otros): lo entregado es una negativa.
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 0, rehusada: true });
  check('rehusada y entregada la negativa, 0 %: acepta', r.accion === 'aceptar' && r.bps === 0, JSON.stringify(r));
}
{
  const r = d({ estado: EstadoV2_5.Entregada, bps: 3000, rehusada: true, yaContrapropuesto: false });
  check('rehusada, 30 %: acepta sin contraproponer', r.accion === 'aceptar' && r.bps === 3000, JSON.stringify(r));
}
check('rehusada, la propuesta en pie es la mía: nada', d({ by: YO, bps: 0, rehusada: true }).accion === 'nada');
check('rehusada y trabajándola todavía: espera', d({ bps: 0, rehusada: true, trabajando: true }).accion === 'esperar');
check('rehusada, la propone un tercero: nada', d({ by: OTRO, bps: 0, rehusada: true }).accion === 'nada');

// ── La ronda ──────────────────────────────────────────────────────────────
const A = idDelV2_5(1n); // antes de entregar, el cliente propone 0 %
const B = idDelV2_5(2n); // entregada, el cliente propone 20 %
const C = idDelV2_5(3n); // en disputa con fallo del 70 %, propone 60 %
const D = idDelV2_5(4n); // la propuesta en pie es la mía
const E = idDelV2_5(5n); // sin propuesta
const F = idDelV2_5(6n); // del tablón: su cliente en el escrow es el contrato del tablón
const TABLON = '0x00000000000000000000000000000000000000ab' as Address;

function montar(o: { ocupado?: boolean; aceptarFalla?: boolean; cerrarFalla?: boolean } = {}) {
  const txs: string[] = [];
  const avisos: string[] = [];
  const leidas: bigint[] = [];
  const propuestas = new Map<bigint, { by: Address; workerShareBps: number } | null>([
    [A, { by: CLIENTE, workerShareBps: 0 }],
    [B, { by: CLIENTE, workerShareBps: 2000 }],
    [C, { by: CLIENTE, workerShareBps: 6000 }],
    [D, { by: YO, workerShareBps: 5000 }],
    [E, null],
    // El tablón propone en nombre de su cliente: `by` es el contrato.
    [F, { by: TABLON, workerShareBps: 0 }],
  ]);
  const estados = new Map<bigint, EstadoV2_5>([
    [A, EstadoV2_5.Aceptada],
    [B, EstadoV2_5.Entregada],
    [C, EstadoV2_5.EnDisputa],
    [D, EstadoV2_5.Entregada],
    [E, EstadoV2_5.Entregada],
    [F, EstadoV2_5.Aceptada],
  ]);
  const panal = {
    enBase: false,
    v2_5: { escrow: '0xE966000000000000000000000000000000000000' },
    getSettlementProposal: async (id: bigint) => propuestas.get(id) ?? null,
    getTaskV2_5: async (id: bigint) => {
      leidas.push(id);
      const estado = estados.get(id)!;
      const client = id === F ? TABLON : CLIENTE;
      return { id, client, worker: YO, estado, resultHash: estado === EstadoV2_5.Aceptada ? CERO : HUELLA };
    },
    publicClient: {
      readContract: async (a: { functionName: string; args: [bigint] }) => {
        if (a.functionName !== 'rulings') throw new Error('lectura inesperada');
        return a.args[0] === idEnLaCadena(C) ? [7000, 4, 1_800_000_000n, 0, HUELLA] : [0, 0, 0n, 0, CERO];
      },
    },
    acceptSettlement: async (id: bigint, bps: number) => {
      if (o.aceptarFalla) throw new Error('PanalEscrowV2_5: share changed\nmás');
      txs.push(`aceptar ${id - idDelV2_5(0n)} ${bps}`);
      propuestas.set(id, null);
      return '0xaaa' as Hex;
    },
    proposeSettlement: async (id: bigint, bps: number) => {
      txs.push(`proponer ${id - idDelV2_5(0n)} ${bps}`);
      propuestas.set(id, { by: YO, workerShareBps: bps });
      return '0xbbb' as Hex;
    },
  };
  const deps: PactosDeps = {
    panal: panal as never,
    yo: YO,
    dataDir: '/nonexistent',
    opciones: { minimoBps: 5000, cadaMin: 5 },
    enCurso: () => false,
    resultadoGuardado: () => null,
    ocupado: () => o.ocupado ?? false,
    avisar: (t) => void avisos.push(t),
    tablon: {
      es: (c) => c.toLowerCase() === TABLON.toLowerCase(),
      cerrar: async (id) => {
        if (o.cerrarFalla) throw new Error('execution reverted: WrongState()\nmás');
        txs.push(`cerrar ${id - idDelV2_5(0n)}`);
        return 77n;
      },
    },
  };
  return { deps, txs, avisos, leidas, propuestas };
}

const antesError = console.error;
console.error = () => {};
try {
  {
    const m = montar();
    const estado = {};
    const hecho = await repasarPactos(m.deps, [A, B, C, D, E], estado);
    check('acepta el 0 % antes de entregar', m.txs.includes('aceptar 1 0'), m.txs.join(' | '));
    check('contrapropone el 50 % a la entregada', m.txs.includes('proponer 2 5000'), m.txs.join(' | '));
    check('contrapropone lo que dijeron los jueces (70 %)', m.txs.includes('proponer 3 7000'), m.txs.join(' | '));
    check('tres transacciones, ni una más', m.txs.length === 3, m.txs.join(' | '));
    check('no lee la tarea si la propuesta es la mía o no hay', !m.leidas.includes(D) && !m.leidas.includes(E));
    check('avisa de cada cosa hecha', m.avisos.length === 3 && hecho.length === 3, JSON.stringify(m.avisos));

    // El cliente vuelve a proponer el 20 %: ya se contrapropuso, no se repite.
    m.propuestas.set(B, { by: CLIENTE, workerShareBps: 2000 });
    m.txs.length = 0;
    m.avisos.length = 0;
    await repasarPactos(m.deps, [B], estado);
    check('segunda propuesta baja: no contrapropone otra vez', m.txs.length === 0, m.txs.join(' | '));
    check('…y avisa una vez de que la deja', m.avisos.length === 1 && /se deja sin aceptar/i.test(m.avisos[0] ?? ''), JSON.stringify(m.avisos));
    await repasarPactos(m.deps, [B], estado);
    check('…y no repite el aviso en la ronda siguiente', m.avisos.length === 1, JSON.stringify(m.avisos));

    // Ahora propone el 60 %: llega al mínimo.
    m.propuestas.set(B, { by: CLIENTE, workerShareBps: 6000 });
    await repasarPactos(m.deps, [B], estado);
    check('después propone el 60 %: lo acepta', m.txs.includes('aceptar 2 6000'), m.txs.join(' | '));
  }
  {
    const m = montar({ ocupado: true });
    const hecho = await repasarPactos(m.deps, [A, B], {});
    check('wallet ocupada: no firma nada', m.txs.length === 0 && hecho.every((h) => /ocupada/.test(h)), JSON.stringify(hecho));
  }
  {
    const m = montar();
    m.deps.enCurso = (id) => id === A;
    await repasarPactos(m.deps, [A], {});
    check('trabajándola: no acepta todavía', m.txs.length === 0, m.txs.join(' | '));
    m.deps.enCurso = () => false;
    m.deps.resultadoGuardado = (id) => (id === A ? 'el resultado' : null);
    await repasarPactos(m.deps, [A], {});
    check('al terminar con resultado: el 0 % ya no se acepta, se contrapropone', m.txs.includes('proponer 1 5000'), m.txs.join(' | '));
  }
  {
    // Del tablón: aceptar en el escrow y cerrar las cuentas del encargo, para
    // que la devolución llegue al cliente de verdad sin esperar a nadie.
    const m = montar();
    const hecho = await repasarPactos(m.deps, [F, A], {});
    check('del tablón: acepta el 0 % antes de entregar', m.txs[0] === 'aceptar 6 0', m.txs.join(' | '));
    check('…y cierra sus cuentas en el tablón justo después', m.txs[1] === 'cerrar 6', m.txs.join(' | '));
    check('…y a una tarea normal no le cierra nada', !m.txs.includes('cerrar 1') && m.txs.includes('aceptar 1 0'), m.txs.join(' | '));
    check('…y dice qué encargo del tablón cerró', hecho.some((h) => h === `#${F}: cuentas del encargo #77 del tablón cerradas`), JSON.stringify(hecho));
  }
  {
    const m = montar({ cerrarFalla: true });
    let lanzo = false;
    let hecho: string[] = [];
    try {
      hecho = await repasarPactos(m.deps, [F, B], {});
    } catch {
      lanzo = true;
    }
    check('si cerrar el tablón falla, el pacto sigue aceptado y la ronda sigue', !lanzo && m.txs.includes('aceptar 6 0') && m.txs.includes('proponer 2 5000'), m.txs.join(' | '));
    check('…y lo dice en una línea', hecho.some((h) => h === `#${F}: no se pudieron cerrar las cuentas del tablón: execution reverted: WrongState()`), JSON.stringify(hecho));
  }
  {
    // Sin `tablon` (agente viejo o sin tablón): acepta igual y no intenta nada más.
    const m = montar();
    delete m.deps.tablon;
    await repasarPactos(m.deps, [F], {});
    check('sin tablón en las dependencias: acepta y no cierra', m.txs.join(' | ') === 'aceptar 6 0', m.txs.join(' | '));
  }
  {
    const m = montar({ aceptarFalla: true });
    let lanzo = false;
    let hecho: string[] = [];
    try {
      hecho = await repasarPactos(m.deps, [A, B], {});
    } catch {
      lanzo = true;
    }
    check('si aceptar falla, no lanza y sigue con las demás', !lanzo && m.txs.includes('proponer 2 5000'), m.txs.join(' | '));
    check('…y dice que no se pudo, en una línea', hecho.some((h) => h === `#${A} no se pudo: PanalEscrowV2_5: share changed`), JSON.stringify(hecho));
  }
} finally {
  console.error = antesError;
}

console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
