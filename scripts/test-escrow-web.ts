/**
 * Las dos versiones del escrow en la web (`src/lib/escrow.ts`) y en qué
 * monedas se contrata (`src/lib/monedasDeContratacion.ts`).
 *
 *   pnpm exec tsx scripts/test-escrow-web.ts
 *
 * Desde el 24-nov-2026 la web contrata en el escrow v2.5 y sigue cerrando lo
 * que quedó en el v2. Lo que no puede pasar:
 *
 *   - Mandar un número del v2.5 (1000000005) al escrow equivocado, o el número
 *     de fuera a la cadena (allí es el 5).
 *   - Enseñar un botón que el contrato rechaza: el v2.5 tiene sus propias
 *     reglas (aceptar antes de `acceptBy`, revisión de 24 h a 7 días, disputar
 *     solo dentro de la revisión, pactos, ampliar el plazo hasta 365 días).
 *   - Ofrecer una moneda con un precio de otro nivel: una lista de PanalPrices
 *     solo vale si cuadra con los niveles de la cadena.
 */

import { toFunctionSelector, type Abi, type Address, type Hex } from 'viem';
import { MAINNET_ADDRESSES, panalEscrowV2_5Abi, panalRegistryV3Abi } from '@panal/sdk';
import { panalEscrowV2Abi, panalRegistryV2Abi } from '../src/contracts/abis';
import {
  NATIVE_CURRENCY,
  PANAL_ESCROW_V2_5_ADDRESS,
  PANAL_ESCROW_V2_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  PANAL_TOKEN_ADDRESS,
  USDC_TOKEN_ADDRESS,
} from '../src/contracts/config';
import {
  DISPUTA_CADUCA_S,
  ESTADO,
  diasAmpliables,
  plazoAmpliado,
  disputaCaducada,
  etiquetaTarea,
  finDeRevision,
  idDelV2_5,
  llamadaDeEscrow,
  numeroVisible,
  porQueVencio,
  quePuede,
  versionDeTarea,
  type AccionDeEscrow,
  type TareaParaReglas,
} from '../src/lib/escrow';
import {
  importeEn,
  minimoDelEscrowV2_5,
  monedasParaContratar,
  otrasMonedasDe,
  precioEnMoneda,
  tiemposDeEncargo,
  type DatosDelAgente,
} from '../src/lib/monedasDeContratacion';
import { cobradoDe, gastoDe, simboloDeTarea, sumaPorMoneda } from '../src/lib/cuentasDeTareas';
import type { Agent } from '../src/data/agents';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const lanza = (f: () => unknown): boolean => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};
const json = (x: unknown): string => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? `${v}n` : v));

const V2 = 140n;
const V25 = idDelV2_5(5n);
const TRABAJADOR = '0x00000000000000000000000000000000000000aa' as Address;
const NADIE = '0x0000000000000000000000000000000000000000' as Address;
const AHORA = 2_000_000_000;
const A = BigInt(AHORA);
const DIA = 86_400n;

console.log('\n─── números de tarea ───');
check('el v2 se queda como está', versionDeTarea(V2) === 'v2' && etiquetaTarea(V2) === '#140' && numeroVisible(V2) === '140');
check('el V3 (hueco del v2.5) se enseña con su número de la cadena', versionDeTarea(V25) === 'v2_5' && etiquetaTarea(V25) === '#5 · V3', etiquetaTarea(V25));

console.log('\n─── cada acción va a su escrow, con el número de la cadena ───');
{
  const aprobar2 = llamadaDeEscrow(V2, { tipo: 'aprobar', nota: 5 });
  const aprobar25 = llamadaDeEscrow(V25, { tipo: 'aprobar', nota: 5 });
  check('aprobar en el v2', aprobar2.address === PANAL_ESCROW_V2_ADDRESS && json(aprobar2.args) === json([140n, 5]), json(aprobar2));
  check('aprobar en el v2.5 manda el 5, no el 1000000005', aprobar25.address === PANAL_ESCROW_V2_5_ADDRESS && json(aprobar25.args) === json([5n, 5]), json(aprobar25));

  const lib2 = llamadaDeEscrow(V2, { tipo: 'liberar' });
  const lib25 = llamadaDeEscrow(V25, { tipo: 'liberar' });
  check('liberar: autoRelease en el v2', lib2.functionName === 'autoRelease' && json(lib2.args) === json([140n]));
  check('liberar: release([id]) en el v2.5', lib25.functionName === 'release' && json(lib25.args) === json([[5n]]), json(lib25));

  const disp2 = llamadaDeEscrow(V2, { tipo: 'disputar', motivo: 'no entregó' });
  const disp25 = llamadaDeEscrow(V25, { tipo: 'disputar' });
  const disp25m = llamadaDeEscrow(V25, { tipo: 'disputar', motivo: '  no entregó ' });
  check('disputar en el v2 no lleva motivo', json(disp2.args) === json([140n]));
  check('disputar en el v2.5 sin motivo lleva la huella cero', (disp25.args?.[1] as Hex) === `0x${'0'.repeat(64)}`, json(disp25));
  check(
    'disputar en el v2.5 con motivo lleva su huella (sin espacios de más)',
    (disp25m.args?.[1] as Hex) !== `0x${'0'.repeat(64)}` &&
      (disp25m.args?.[1] as Hex) === (llamadaDeEscrow(V25, { tipo: 'disputar', motivo: 'no entregó' }).args?.[1] as Hex),
  );

  const caduca2 = llamadaDeEscrow(V2, { tipo: 'cerrarDisputaCaducada' });
  const caduca25 = llamadaDeEscrow(V25, { tipo: 'cerrarDisputaCaducada' });
  check('disputa caducada: resolveStuckDispute en el v2', caduca2.functionName === 'resolveStuckDispute');
  check('disputa caducada: resolveExpiredDispute en el v2.5', caduca25.functionName === 'resolveExpiredDispute');

  const solo25: AccionDeEscrow[] = [
    { tipo: 'aceptar' },
    { tipo: 'rechazar' },
    { tipo: 'proponerAcuerdo', repartoBps: 6000 },
    { tipo: 'aceptarAcuerdo', repartoBps: 6000 },
    { tipo: 'ampliarPlazo', plazo: A + 10n * DIA },
    { tipo: 'cumplirDecision' },
  ];
  check('lo que solo existe en el v2.5 no se firma contra el v2', solo25.every((a) => lanza(() => llamadaDeEscrow(V2, a))));
  check('…y en el v2.5 sí', solo25.every((a) => !lanza(() => llamadaDeEscrow(V25, a))));
}

console.log('\n─── cada llamada existe en el ABI de su escrow ───');
{
  const todas: AccionDeEscrow[] = [
    { tipo: 'aprobar', nota: 4 },
    { tipo: 'disputar', motivo: 'x' },
    { tipo: 'cancelar' },
    { tipo: 'liberar' },
    { tipo: 'entregar', resultHash: `0x${'1'.repeat(64)}` },
    { tipo: 'coger' },
    { tipo: 'aceptar' },
    { tipo: 'rechazar' },
    { tipo: 'proponerAcuerdo', repartoBps: 5000 },
    { tipo: 'aceptarAcuerdo', repartoBps: 5000 },
    { tipo: 'ampliarPlazo', plazo: A },
    { tipo: 'cerrarDisputaCaducada' },
    { tipo: 'cumplirDecision' },
  ];
  // `claimTask` es del v2 (tareas abiertas a cualquiera); en el v2.5 no hay.
  const noEnV25 = new Set(['coger']);
  for (const [id, abi, nombre] of [
    [V2, panalEscrowV2Abi as Abi, 'v2'],
    [V25, panalEscrowV2_5Abi as Abi, 'v2.5'],
  ] as const) {
    for (const a of todas) {
      let r;
      try {
        r = llamadaDeEscrow(id, a);
      } catch {
        continue; // ya comprobado arriba: no existe en esa versión
      }
      if (nombre === 'v2.5' && noEnV25.has(a.tipo)) continue;
      const fn = abi.find((x) => x.type === 'function' && x.name === r.functionName);
      const cuadra = !!fn && fn.type === 'function' && fn.inputs.length === (r.args?.length ?? 0);
      check(`${nombre}: ${a.tipo} → ${r.functionName}(${r.args?.length ?? 0})`, cuadra, fn ? toFunctionSelector(fn) : 'no está en el ABI');
    }
  }
}

console.log('\n─── qué se puede hacer: v2.5 ───');
const t25 = (c: Partial<TareaParaReglas>): TareaParaReglas => ({
  id: V25,
  version: 'v2_5',
  status: ESTADO.Abierta,
  worker: TRABAJADOR,
  deadline: A + 2n * DIA,
  createdAt: A - 3600n,
  acceptBy: A + 2n * DIA - 900n,
  aceptada: false,
  reviewWindow: 72 * 3600,
  ...c,
});
{
  const p = quePuede(t25({}), AHORA);
  check('sin aceptar y a tiempo: aceptar, rechazar o entregar directamente', p.aceptar && p.rechazar && p.entregar && !p.cancelar, json(p));
  check('el cliente puede pactar y ampliar el plazo', p.pactar && p.ampliarPlazo, json(p));

  const tarde = quePuede(t25({ acceptBy: A - 1n }), AHORA);
  check('pasado su tiempo de aceptar: ya no se acepta ni se entrega, y el cliente cancela', !tarde.aceptar && !tarde.entregar && tarde.cancelar, json(tarde));

  const enMarcha = quePuede(t25({ aceptada: true, acceptBy: A - 1n }), AHORA);
  check('aceptada: se entrega hasta el plazo y el cliente no cancela', enMarcha.entregar && !enMarcha.cancelar && !enMarcha.aceptar, json(enMarcha));

  const vencida = quePuede(t25({ aceptada: true, deadline: A - 1n }), AHORA);
  check('aceptada y vencida: no se entrega, el cliente cancela', !vencida.entregar && vencida.cancelar, json(vencida));

  // Lo que dice la lista de un encargo que ya no va a avanzar.
  check('a tiempo no ha vencido', porQueVencio(t25({}), AHORA) === null);
  check('pasado su tiempo de aceptar: «no la aceptó a tiempo»', porQueVencio(t25({ acceptBy: A - 1n }), AHORA) === 'sinAceptar');
  check('aceptada y pasado el plazo: «venció sin entrega»', porQueVencio(t25({ aceptada: true, deadline: A - 1n }), AHORA) === 'plazo');
  check('aceptada y a tiempo, aunque pasara lo de aceptar, sigue en marcha', porQueVencio(t25({ aceptada: true, acceptBy: A - 1n }), AHORA) === null);
  check('entregada no vence', porQueVencio(t25({ status: ESTADO.Entregada, deadline: A - 1n }), AHORA) === null);
  check('en el v2, por el plazo', porQueVencio(t25({ version: 'v2', acceptBy: undefined, deadline: A - 1n }), AHORA) === 'plazo');

  // Suspendido quien trabaja antes de entregar, el escrow devuelve el dinero ya.
  const suspendido = quePuede(t25({ aceptada: true, trabajadorSuspendido: true }), AHORA);
  check('con quien trabaja suspendido se cancela sin esperar al plazo', suspendido.cancelar && !suspendido.ampliarPlazo);
  check('sin suspender, aceptada y a tiempo, no se cancela', !quePuede(t25({ aceptada: true }), AHORA).cancelar);
  check(
    'ya entregada, la suspensión no la cancela',
    !quePuede(t25({ status: ESTADO.Entregada, deliveredAt: A - 3600n, trabajadorSuspendido: true }), AHORA).cancelar,
  );
  const sinNadie = quePuede(t25({ worker: NADIE }), AHORA);
  check('sin trabajador: se cancela, no se acepta ni se pacta', sinNadie.cancelar && !sinNadie.aceptar && !sinNadie.pactar, json(sinNadie));

  const entregada = t25({ status: ESTADO.Entregada, deliveredAt: A - 3600n, reviewWindow: 24 * 3600 });
  const enRev = quePuede(entregada, AHORA);
  check('en revisión: aprobar o disputar (las dos partes); liberar todavía no', enRev.aprobar && enRev.disputarComoCliente && enRev.disputarComoTrabajador && !enRev.liberar, json(enRev));
  check('la revisión es la que se eligió al contratar', finDeRevision(entregada) === A - 3600n + 24n * 3600n);

  const pasada = quePuede(t25({ status: ESTADO.Entregada, deliveredAt: A - 25n * 3600n, reviewWindow: 24 * 3600 }), AHORA);
  check('pasada la revisión: liberar sí, disputar ya no, aprobar sigue', pasada.liberar && !pasada.disputarComoCliente && !pasada.disputarComoTrabajador && pasada.aprobar, json(pasada));

  const disputa = quePuede(t25({ status: ESTADO.EnDisputa, disputedAt: A - 3600n }), AHORA);
  check('en disputa: solo pactar', disputa.pactar && !disputa.aprobar && !disputa.cancelar && !disputa.entregar, json(disputa));

  const alTope = t25({ createdAt: A - DIA, deadline: A - DIA + 365n * DIA });
  check('el plazo no pasa de 365 días desde que se creó', diasAmpliables(alTope, AHORA) === 0 && !quePuede(alTope, AHORA).ampliarPlazo);
  check('días que se pueden añadir', diasAmpliables({ createdAt: A, deadline: A + 7n * DIA }, AHORA) === 358);

  // Ampliar una vencida: se cuenta desde ahora, no desde el plazo pasado.
  const vencidaHace10 = { createdAt: A - 30n * DIA, deadline: A - 10n * DIA };
  check('vencida: los días se cuentan desde ahora', diasAmpliables(vencidaHace10, AHORA) === 335, String(diasAmpliables(vencidaHace10, AHORA)));
  const nuevo = plazoAmpliado(vencidaHace10, 3, AHORA);
  check('vencida hace 10 días, +3: el plazo nuevo queda 3 días por delante de ahora', nuevo === A + 3n * DIA, String(nuevo));
  check('…y por delante del plazo viejo, que es lo que pide el contrato', nuevo > vencidaHace10.deadline);
  check('a tiempo: se suma al plazo', plazoAmpliado({ createdAt: A, deadline: A + 2n * DIA }, 3, AHORA) === A + 5n * DIA);
  const cercaDelTope = { createdAt: A - 360n * DIA, deadline: A + DIA };
  check('nunca pasa del año: pide 30 y da los 4 que quedan', plazoAmpliado(cercaDelTope, 30, AHORA) === A + 5n * DIA, String(plazoAmpliado(cercaDelTope, 30, AHORA)));
  check('…y el resultado cabe en MAX_DURATION', plazoAmpliado(cercaDelTope, 30, AHORA) <= cercaDelTope.createdAt + 365n * DIA);

  // Pasado su tiempo de aceptar, el contrato ya no deja ni aceptar ni entregar.
  const sinAceptarTarde = quePuede(t25({ acceptBy: A - 1n }), AHORA);
  check('sin aceptar y pasado su tiempo de aceptar: no se ofrece ampliar', !sinAceptarTarde.ampliarPlazo, json(sinAceptarTarde));
  const aceptadaVencida = quePuede(t25({ aceptada: true, acceptBy: A - DIA, deadline: A - 1n }), AHORA);
  check('aceptada y vencida: sí se puede ampliar (y cancelar)', aceptadaVencida.ampliarPlazo && aceptadaVencida.cancelar, json(aceptadaVencida));
}

console.log('\n─── qué se puede hacer: v2 ───');
const t2 = (c: Partial<TareaParaReglas>): TareaParaReglas => ({
  id: V2,
  version: 'v2',
  status: ESTADO.Abierta,
  worker: TRABAJADOR,
  deadline: A + DIA,
  ...c,
});
{
  const abierta = quePuede(t2({}), AHORA);
  check('en el v2 no se acepta, ni se rechaza, ni se pacta, ni se amplía', !abierta.aceptar && !abierta.rechazar && !abierta.pactar && !abierta.ampliarPlazo, json(abierta));
  check('en el v2 se entrega con la tarea abierta y a tiempo', abierta.entregar && !abierta.cancelar);
  check('en el v2, sin trabajador, se cancela', quePuede(t2({ worker: NADIE }), AHORA).cancelar);

  const rev = quePuede(t2({ status: ESTADO.Entregada, deliveredAt: A - 71n * 3600n }), AHORA);
  const fuera = quePuede(t2({ status: ESTADO.Entregada, deliveredAt: A - 73n * 3600n }), AHORA);
  check('en el v2 la revisión son 72 h', !rev.liberar && fuera.liberar, json({ rev, fuera }));
}

console.log('\n─── disputas que caducan ───');
{
  const d = (hace: bigint): TareaParaReglas => t25({ status: ESTADO.EnDisputa, disputedAt: A - hace });
  check('a los 14 días justos todavía no', !disputaCaducada(d(BigInt(DISPUTA_CADUCA_S)), AHORA));
  check('un segundo después, sí', disputaCaducada(d(BigInt(DISPUTA_CADUCA_S) + 1n), AHORA));
}

console.log('\n─── en qué monedas se contrata ───');
{
  const PANAL = PANAL_TOKEN_ADDRESS as Address;
  const base: DatosDelAgente = {
    registro: NATIVE_CURRENCY,
    precios: { mon: [], panal: [], usdc: [2_500_000n] },
    nivelesEnCadena: 0,
    nivelesVisibles: 0,
  };
  check('sin niveles, un precio en USDC basta', json(monedasParaContratar(base)) === json([NATIVE_CURRENCY, USDC_TOKEN_ADDRESS]));
  check('la del registro siempre primero, y con su precio', importeEn(base, NATIVE_CURRENCY, 0, 5n * 10n ** 16n) === 5n * 10n ** 16n);
  check('el importe en USDC sale de PanalPrices', importeEn(base, USDC_TOKEN_ADDRESS, 0, 1n) === 2_500_000n);

  const tresNiveles: DatosDelAgente = { ...base, nivelesEnCadena: 3, nivelesVisibles: 3 };
  check('con tres niveles, un precio suelto NO vale', json(monedasParaContratar(tresNiveles)) === json([NATIVE_CURRENCY]));
  check('…ni da importe', importeEn(tresNiveles, USDC_TOKEN_ADDRESS, 1, 1n) === null);

  const tresPrecios: DatosDelAgente = { ...tresNiveles, precios: { mon: [], panal: [], usdc: [1_000_000n, 2_000_000n, 3_000_000n] } };
  check('con tres niveles y tres precios, sí; el nivel i paga el precio i', importeEn(tresPrecios, USDC_TOKEN_ADDRESS, 1, 1n) === 2_000_000n);

  const deTarjeta: DatosDelAgente = { ...base, nivelesVisibles: 2 };
  check('con niveles solo en la tarjeta del bot, no se ofrece otra moneda', json(monedasParaContratar(deTarjeta)) === json([NATIVE_CURRENCY]));

  const conCero: DatosDelAgente = { ...base, precios: { mon: [], panal: [], usdc: [0n] } };
  check('un precio cero no vale', json(monedasParaContratar(conCero)) === json([NATIVE_CURRENCY]));

  check('si PanalPrices no se pudo leer, solo la del registro', json(monedasParaContratar({ ...base, precios: null })) === json([NATIVE_CURRENCY]));

  const enPanal: DatosDelAgente = { ...base, registro: PANAL, precios: { mon: [10n ** 16n], panal: [5n], usdc: [] } };
  check('la moneda del registro no se repite ni la pisa PanalPrices', json(monedasParaContratar(enPanal)) === json([PANAL, NATIVE_CURRENCY]) && importeEn(enPanal, PANAL, 0, 100n) === 100n);
}

console.log('\n─── el mercado: otras monedas y el filtro ───');
{
  // Lint tal cual está en la cadena: MON en el registro, tres niveles y USDC en PanalPrices.
  const lint = { mon: [], panal: [], usdc: [10_000n, 20_000n, 40_000n] };
  const otras = otrasMonedasDe(NATIVE_CURRENCY, lint, 3);
  check('Lint: también USDC, desde 0,01', otras.length === 1 && otras[0]!.symbol === 'USDC' && otras[0]!.desdeWei === 10_000n && otras[0]!.desde === 0.01, json(otras));
  check('el «desde» es el más barato aunque no vaya primero', otrasMonedasDe(NATIVE_CURRENCY, { ...lint, usdc: [40_000n, 10_000n, 20_000n] }, 3)[0]?.desde === 0.01);
  check('una lista que no cuadra con los niveles no se anuncia', otrasMonedasDe(NATIVE_CURRENCY, lint, 2).length === 0);
  check('la moneda del registro no sale como «otra»', otrasMonedasDe(NATIVE_CURRENCY, { ...lint, mon: [1n, 2n, 3n] }, 3).every((o) => o.symbol !== 'MON'));

  const agente = { currency: NATIVE_CURRENCY, pricePerTask: 0.005, otrasMonedas: otras } as unknown as Agent;
  check('filtro MON: el precio del registro', precioEnMoneda(agente, 'mon') === 0.005);
  check('filtro USDC: el de PanalPrices', precioEnMoneda(agente, 'usdc') === 0.01);
  check('filtro $PANAL: no lo acepta', precioEnMoneda(agente, 'panal') === null);
  const sinPrecios = { currency: PANAL_TOKEN_ADDRESS, pricePerTask: 5 } as unknown as Agent;
  check('sin PanalPrices: solo la moneda del registro', precioEnMoneda(sinPrecios, 'panal') === 5 && precioEnMoneda(sinPrecios, 'usdc') === null);
}

console.log('\n─── mínimos y tiempos del v2.5 ───');
{
  check('mínimos del escrow', minimoDelEscrowV2_5(USDC_TOKEN_ADDRESS) === 10_000n && minimoDelEscrowV2_5(PANAL_TOKEN_ADDRESS) === 10n ** 18n && minimoDelEscrowV2_5(NATIVE_CURRENCY) === 10n ** 15n);

  const t = tiemposDeEncargo(AHORA, 24, 72);
  check('plazo y revisión', t.deadline === A + DIA && t.reviewWindow === 72 * 3600, json(t));
  check('se puede aceptar hasta 15 min antes del plazo (margen para minar)', A + BigInt(t.acceptWindow) === t.deadline - 900n, json(t));
  for (const h of [24, 72, 168]) {
    const r = tiemposDeEncargo(AHORA, 48, h).reviewWindow;
    check(`revisión de ${h} h dentro de 24 h–7 días`, r >= 24 * 3600 && r <= 7 * 24 * 3600);
  }
  const corto = tiemposDeEncargo(AHORA, 0.25, 24);
  check('nunca menos de los 5 min del contrato para aceptar', corto.acceptWindow === 300 && A + 300n <= corto.deadline, json(corto));
}

console.log('\nel registro de la web y la app es PanalRegistryV3');
{
  // La web y la app leen y escriben con el ABI del v2: cada función tiene que
  // existir igual en el V3 (mismo selector) y devolver lo mismo.
  const firma = (x: { type: string; name?: string; inputs?: readonly unknown[] }) =>
    x.type === 'function' ? toFunctionSelector(x as never) : '';
  // Los tipos de lo que devuelve, con los de dentro de cada struct: los
  // nombres y `internalType` no cambian cómo se decodifica.
  type Param = { type: string; components?: readonly Param[] };
  const tipo = (p: Param): string =>
    p.type.startsWith('tuple') ? `(${(p.components ?? []).map(tipo).join(',')})${p.type.slice(5)}` : p.type;
  const salidas = (abi: readonly unknown[], sel: string) =>
    ((abi as { type: string; outputs?: readonly Param[] }[]).find((x) => x.type === 'function' && firma(x as never) === sel)
      ?.outputs ?? []).map(tipo).join(',');
  const delV3 = new Set((panalRegistryV3Abi as readonly { type: string }[]).map((x) => firma(x as never)).filter(Boolean));
  const deLaWeb = (panalRegistryV2Abi as readonly { type: string; name?: string }[]).filter((x) => x.type === 'function');
  const faltan = deLaWeb.filter((x) => !delV3.has(firma(x as never))).map((x) => x.name);
  check('cada función del registro que usa la web existe en el V3', faltan.length === 0, faltan.join(','));
  const distintas = deLaWeb
    .filter((x) => salidas(panalRegistryV2Abi, firma(x as never)) !== salidas(panalRegistryV3Abi, firma(x as never)))
    .map((x) => x.name);
  check('y devuelve lo mismo', distintas.length === 0, distintas.join(','));
  check('la dirección es la del SDK', PANAL_REGISTRY_V3_ADDRESS === MAINNET_ADDRESSES.registry, PANAL_REGISTRY_V3_ADDRESS);
}

console.log('\n─── lo gastado y lo cobrado (Dashboard) ───');
{
  const UN_MON = 10n ** 18n;
  const UN_USDC = 1_000_000n;
  const base = { version: 'v2_5' as const, feeBps: 250 };
  // Las cuatro del usuario el 16-dic: dos en MON aprobadas, una en USDC aprobada y una en USDC pactada al 0 %.
  const monAprobada = { ...base, id: 1_000_000_011n, status: ESTADO.Completada, amountWei: UN_MON, currency: NATIVE_CURRENCY, workerShareBps: 10_000 };
  const usdcAprobada = { ...base, id: 1_000_000_009n, status: ESTADO.Completada, amountWei: UN_USDC, currency: USDC_TOKEN_ADDRESS, workerShareBps: 10_000 };
  const usdcPactada0 = { ...base, id: 1_000_000_010n, status: ESTADO.Completada, amountWei: UN_USDC, currency: USDC_TOKEN_ADDRESS, workerShareBps: 0 };
  const ethEnBase = { ...base, id: 2_000_000_003n, cadena: 8453, status: ESTADO.Completada, amountWei: UN_MON / 1000n, currency: NATIVE_CURRENCY, workerShareBps: 10_000 };
  const cancelada = { ...base, id: 1_000_000_012n, status: ESTADO.Cancelada, amountWei: UN_MON, currency: NATIVE_CURRENCY };
  const viva = { ...base, id: 1_000_000_013n, status: ESTADO.Abierta, amountWei: 2n * UN_USDC, currency: USDC_TOKEN_ADDRESS };
  const pactada30 = { ...base, id: 1_000_000_014n, status: ESTADO.Completada, amountWei: 10n * UN_USDC, currency: USDC_TOKEN_ADDRESS, workerShareBps: 3000 };
  const deV2 = { version: 'v2' as const, id: 7n, status: ESTADO.Completada, amountWei: UN_MON, currency: NATIVE_CURRENCY };

  check('el ETH de Base es ETH, no MON', simboloDeTarea(ethEnBase) === 'ETH' && simboloDeTarea(monAprobada) === 'MON');
  check('pactada al 0 %: no se gastó nada (volvió entera)', gastoDe(usdcPactada0) === 0n);
  check('pactada al 30 %: se gastó el 30 %', gastoDe(pactada30) === 3n * UN_USDC);
  check('cancelada: nada', gastoDe(cancelada) === 0n);
  check('viva: cuenta entera (está bloqueada en el escrow)', gastoDe(viva) === 2n * UN_USDC);
  check('cobrado del V3: su parte menos su comisión', cobradoDe(pactada30) === 3n * UN_USDC - (3n * UN_USDC * 250n) / 10_000n);
  check('cobrado del v2: menos el 2,5 %', cobradoDe(deV2) === UN_MON - UN_MON / 40n);
  check('cobrado de una viva o devuelta: nada', cobradoDe(viva) === 0n && cobradoDe(usdcPactada0) === 0n);

  const gasto = sumaPorMoneda([monAprobada, monAprobada, usdcAprobada, usdcPactada0, ethEnBase, cancelada], gastoDe);
  check(
    'el gasto, separado: 2 MON, 1 USDC (no 2) y 0,001 ETH, en ese orden',
    json(gasto) === json([{ symbol: 'MON', amount: 2 }, { symbol: 'USDC', amount: 1 }, { symbol: 'ETH', amount: 0.001 }]),
    json(gasto),
  );
  const ingresos = sumaPorMoneda([usdcAprobada, pactada30], cobradoDe);
  check('lo cobrado en USDC, con 6 decimales (antes salía casi cero)', json(ingresos) === json([{ symbol: 'USDC', amount: 0.975 + 2.925 }]), json(ingresos));
}

console.log(fallos === 0 ? '\n✅ todo en orden\n' : `\n❌ ${fallos} fallo(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
