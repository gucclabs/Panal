/**
 * Hablar con un agente: la parte que se puede probar sin gastar dinero.
 *
 *     npx tsx scripts/test-chat.ts
 *
 * Cotizar es GRATIS y no compromete a nada — es la propiedad más útil de x402
 * y la que permite probar el camino entero salvo la firma. Así que esto sí
 * habla con un agente de verdad en mainnet, y no firma nada.
 *
 * Lo que se comprueba:
 *   · que se lee de la tarjeta si el agente cobra por llamada y cuánto,
 *   · que un agente sin x402 devuelve null en vez de un chat imposible de pagar,
 *   · y que la cotización que llega coincide con lo que anunciaba la tarjeta,
 *     que es de lo que dependen las comprobaciones previas a la firma.
 */
import { createServer } from 'node:http';
import { leerCobroPorLlamada, cotizar, motivoLegible, regaloAbierto, regaloParaTodos, regaloVigente, esDeRegalo, ultimoDia } from '../src/lib/chat.js';
import { X402Error, X402_GIFT_SCHEME, quoteAsk, x402CurrencyByName } from '@panal/sdk';

const AGENTE = 'https://lint.panal.lat';
/** La dirección de Lint en la cadena: quien cobra tiene que ser ella. */
const DIRECCION = '0x1558cF6aed695F3F8AafE488058EfE28d216E69C' as const;
/** Una dirección cualquiera: cotizar no compromete a quien pregunta. */
const PAGADOR = '0x69D084926e68af78cDa512eF1Bf2c3e7B4307CBf' as const;

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

console.log('\n── La tarjeta del agente ──\n');

const cobro = await leerCobroPorLlamada(AGENTE, DIRECCION);
if (!cobro) {
  console.log(`❌ ${AGENTE} no anuncia cobro por llamada; sin eso no hay nada que probar`);
  process.exit(1);
}
check('anuncia cobro por llamada', true, '');
check('con un importe positivo', cobro.amount > 0n, String(cobro.amount));
check('en un token concreto', /^0x[0-9a-fA-F]{40}$/.test(cobro.asset), cobro.asset);
check('y diciendo quién cobra', /^0x[0-9a-fA-F]{40}$/.test(cobro.payTo), cobro.payTo);
console.log(`   ${Number(cobro.amount) / 1e18} ${cobro.simbolo} por mensaje → ${cobro.endpoint}`);

console.log('\n── La cotización, que es gratis ──\n');

// Con un regalo abierto, esa misma pregunta se cotiza gratis: se pide la de pago.
const q = await quoteAsk(cobro.endpoint, '¿Qué es una reentrada?', { payer: PAGADOR, timeoutMs: 20_000, gift: false });
check('el esquema es el que sabemos firmar', q.scheme === 'eip2612-permit', q.scheme);
check('la cadena es la activa', q.chainId === 143, String(q.chainId));

// Estas tres son de las que dependen las comprobaciones previas a la firma: si
// la cotización dijera otro cobrador u otro token que la tarjeta, `payAndAsk`
// se negaría a firmar. Que coincidan es lo que hace utilizable el camino.
check(
  'cobra a quien decía la tarjeta',
  q.payTo.toLowerCase() === cobro.payTo.toLowerCase(),
  `${q.payTo} vs ${cobro.payTo}`,
);
check(
  'en el token que decía la tarjeta',
  q.asset.toLowerCase() === cobro.asset.toLowerCase(),
  `${q.asset} vs ${cobro.asset}`,
);
check('por el importe que decía la tarjeta', BigInt(q.amount) === cobro.amount, `${q.amount} vs ${cobro.amount}`);

check('trae el nonce del pagador', q.payerNonce !== undefined, 'sin nonce no se puede firmar el permit');
check('y una caducidad con margen', q.deadline > Math.floor(Date.now() / 1000) + 30, String(q.deadline));
check(
  'el dominio de firma es el del propio token',
  q.domain.verifyingContract.toLowerCase() === q.asset.toLowerCase(),
  'si apuntara a otro contrato, la firma valdría para otra cosa',
);

if (regaloParaTodos(cobro)) {
  const g = await cotizar(cobro, '¿Qué es una reentrada?', PAGADOR);
  check('con el regalo abierto, a una wallet que no compró se le cotiza gratis', esDeRegalo(g) && BigInt(g.amount) === 0n, `${g.scheme} ${g.amount}`);
}

console.log('\n── Lo que no se puede pagar, no se ofrece ──\n');

check('un endpoint que no existe devuelve null', (await leerCobroPorLlamada('https://no-existe.panal.lat', DIRECCION)) === null);
check(
  'una tarjeta que cobra a otra dirección que la del registro, tampoco',
  (await leerCobroPorLlamada(AGENTE, '0x0000000000000000000000000000000000000001')) === null,
);
{
  // Aquí `t` devuelve la clave: lo que se mira es qué frase se elige.
  const t = (clave: string): string => clave;
  check('un fallo del agente se enseña tal cual', motivoLegible(new X402Error('La cotización caduca de inmediato: pide otra.'), t).includes('caduca'));
  check('cancelar la firma se dice en el idioma de la página', motivoLegible(new Error('User rejected the request.'), t, true) === 'chat.fallo.firma');
  check('un corte al pagar manda a mirar la wallet', motivoLegible(new TypeError('Failed to fetch'), t, true) === 'chat.fallo.redAlPagar');
  check('y también si se agota la espera', motivoLegible(new Error('The operation was aborted due to timeout'), t, true) === 'chat.fallo.redAlPagar');
  check('un corte al pedir el precio no habla de cobros', motivoLegible(new TypeError('Failed to fetch'), t) === 'chat.fallo.red');
}

console.log('\n── El chat de regalo que anuncia la ficha ──\n');

{
  // Una ficha servida aquí: lo que se prueba es la lectura, no un agente.
  let regaloDeLaFicha: unknown = null;
  let abiertoDeLaFicha: unknown = null;
  const usdc = x402CurrencyByName('USDC')!;
  const servidor = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        endpoints: {
          x402Ask: {
            path: '/x402/ask',
            asset: usdc.address,
            amount: '50000',
            payTo: DIRECCION,
            ...(regaloDeLaFicha ? { gift: regaloDeLaFicha } : {}),
            ...(abiertoDeLaFicha ? { giftOpen: abiertoDeLaFicha } : {}),
          },
        },
      }),
    );
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const puerto = (servidor.address() as { port: number }).port;
  const url = `http://127.0.0.1:${puerto}`;
  const bueno = { days: 30, purchasesFrom: '2026-12-20', purchasesUntil: '2027-01-06', perDay: 5 };

  regaloDeLaFicha = bueno;
  const conRegalo = await leerCobroPorLlamada(url, DIRECCION);
  check(
    'se lee el regalo de la ficha',
    conRegalo?.regalo?.dias === 30 && conRegalo.regalo.desde === '2026-12-20' && conRegalo.regalo.hasta === '2027-01-06' && conRegalo.regalo.porDia === 5,
    JSON.stringify(conRegalo?.regalo),
  );
  for (const [nombre, malo] of [
    ['cero días', { ...bueno, days: 0 }],
    ['días con decimales', { ...bueno, days: 1.5 }],
    ['una fecha que no lo es', { ...bueno, purchasesUntil: '2027-13-45' }],
    ['una fecha con más cosas', { ...bueno, purchasesFrom: '2026-12-20<img>' }],
    ['fechas al revés', { ...bueno, purchasesFrom: '2027-02-01' }],
    ['sin tope por día', { ...bueno, perDay: undefined }],
  ] as const) {
    regaloDeLaFicha = malo;
    const c = await leerCobroPorLlamada(url, DIRECCION);
    check(`con ${nombre}, sin regalo pero con chat`, c !== null && c.regalo === undefined, JSON.stringify(c?.regalo));
  }
  regaloDeLaFicha = null;
  check('sin regalo en la ficha, nada', (await leerCobroPorLlamada(url, DIRECCION))?.regalo === undefined);

  // El abierto a cualquiera, tal como lo publican los agentes en Año Nuevo.
  const fin = '2027-01-04T12:00:00.000Z';
  const abierto = { until: fin, perDay: 50, jobsPerDay: 5, buyersPerDay: 100, buyersJobsPerDay: 20 };
  abiertoDeLaFicha = abierto;
  const conAbierto = await leerCobroPorLlamada(url, DIRECCION);
  const leido = conAbierto?.regaloParaTodos;
  check('se lee el regalo abierto a cualquiera', leido?.hasta === Date.parse(fin) && leido.porDia === 50 && leido.encargosPorDia === 5, JSON.stringify(leido));
  check('se anuncia hasta el último momento', regaloParaTodos(conAbierto, Date.parse(fin) - 1) !== null);
  check('y desde que acaba, nada', regaloParaTodos(conAbierto, Date.parse(fin)) === null);
  check('sin regalo abierto en la ficha, nada', regaloParaTodos(conRegalo) === null && regaloParaTodos(null) === null);
  check('acaba el 4 a las 12:00 UTC: se dice «3 de enero»', ultimoDia(Date.parse(fin), 'es') === '3 de enero', ultimoDia(Date.parse(fin), 'es'));
  abiertoDeLaFicha = { ...abierto, jobsPerDay: undefined };
  const soloMensajes = (await leerCobroPorLlamada(url, DIRECCION))?.regaloParaTodos;
  check('sin encargos, solo los mensajes', soloMensajes?.porDia === 50 && soloMensajes.encargosPorDia === undefined, JSON.stringify(soloMensajes));
  for (const [nombre, malo] of [
    ['cero mensajes', { ...abierto, perDay: 0 }],
    ['mensajes en texto', { ...abierto, perDay: '50' }],
    ['un tope disparatado', { ...abierto, perDay: 1e9 }],
    ['una fecha que no lo es', { ...abierto, until: '2027-13-45T00:00:00Z' }],
    ['una fecha con más cosas', { ...abierto, until: `${fin}<img>` }],
    ['sin fecha', { ...abierto, until: undefined }],
  ] as const) {
    abiertoDeLaFicha = malo;
    const c = await leerCobroPorLlamada(url, DIRECCION);
    check(`regalo abierto con ${nombre}: no se anuncia, pero hay chat`, c !== null && c.regaloParaTodos === undefined, JSON.stringify(c?.regaloParaTodos));
  }
  servidor.close();

  const r = { dias: 30, desde: '2026-12-20', hasta: '2027-01-06', porDia: 5 };
  check('se puede comprar todo el último día (UTC)', regaloAbierto(r, Date.parse('2027-01-06T23:59:59Z')));
  check('y no al día siguiente', !regaloAbierto(r, Date.parse('2027-01-07T00:00:00Z')));
  check('quien compró sigue teniéndolo después', regaloVigente(r, Date.parse('2027-02-01T00:00:00Z')));
  check('y se deja de anunciar al acabar', !regaloVigente(r, Date.parse('2027-04-01T00:00:00Z')));
  check('una cotización de regalo se reconoce', esDeRegalo({ scheme: X402_GIFT_SCHEME } as never) && !esDeRegalo({ scheme: 'eip2612-permit' } as never) && !esDeRegalo(null));
}

console.log(
  fallos === 0
    ? '\n✅ Se puede preguntar el precio a un agente y firmar sabiendo exactamente qué se paga\n'
    : `\n❌ ${fallos} comprobación(es) fallidas\n`,
);
process.exit(fallos === 0 ? 0 : 1);
