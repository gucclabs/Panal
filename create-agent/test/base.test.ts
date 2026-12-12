/**
 * `npm run base`: dar de alta el agente también en Base, la segunda cadena.
 *
 *     npx tsx test/base.test.ts
 *
 * Hermético: solo lo que se decide antes de firmar. Lo que protege es que a
 * Base no llegue un precio en otra moneda leído como USDC (5 MON no son 5
 * USDC), ni niveles cuyos importes van en la moneda de Monad.
 */

import { BASE_MAINNET, NATIVE_CURRENCY, V2_5_MAINNET } from '@panal/sdk';
import type { Address } from 'viem';
import { fichaParaBase, leerPedido, nivelesEnUsdc, sinNiveles } from '../template/src/base.js';
import { leerNivelesDeMetadata } from '@panal/sdk';
import { leerCadena, leerSimbolo, leerPrecios, monedasDe } from '../template/src/precios.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const json = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? v.toString() : v));

console.log('\nlo que se pide');
check('sin nada, copiar la ficha', leerPedido([]).tipo === 'copiar');
check('off, darse de baja', leerPedido(['off']).tipo === 'baja');
check('USDC 0.05 → 50000 unidades', json(leerPedido(['USDC', '0.05'])) === '{"tipo":"precio","moneda":"USDC","importe":"50000"}', json(leerPedido(['USDC', '0.05'])));
check('eth 0,00002 (minúsculas y coma)', json(leerPedido(['eth', '0,00002'])) === '{"tipo":"precio","moneda":"ETH","importe":"20000000000000"}');
check('MON no existe en Base', leerPedido(['MON', '1']).tipo === 'error');
check('$PANAL tampoco', leerPedido(['PANAL', '10']).tipo === 'error');
check('sin precio, error', leerPedido(['USDC']).tipo === 'error');
check('por debajo del mínimo de Base (0,01 USDC), error', leerPedido(['USDC', '0.001']).tipo === 'error');
check('por debajo del mínimo de Base (0,00001 ETH), error', leerPedido(['ETH', '0.000001']).tipo === 'error');
check('más decimales que el USDC, error', leerPedido(['USDC', '0.0000001']).tipo === 'error');

console.log('\nla ficha que va a Base');
const ficha = 'Lint · Revisa código · solidity · bot:https://lint.example/x · nivel:0.03|Un archivo|Hasta 200 líneas · nivel:0.1|Proyecto|Todo';
check('sin niveles quita solo los niveles', sinNiveles(ficha) === 'Lint · Revisa código · solidity · bot:https://lint.example/x', sinNiveles(ficha));
check('una descripción con «nivel:» suelto no se toca', sinNiveles('A · nivel: depende · x') === 'A · nivel: depende · x');

const enMON = { metadataURI: ficha, pricePerTask: 10n ** 16n, currency: NATIVE_CURRENCY as Address };
const enUSDC = { metadataURI: ficha, pricePerTask: 50_000n, currency: V2_5_MAINNET.usdc as Address };
const copiaMON = fichaParaBase(enMON, { tipo: 'copiar' });
check('cobrando en MON, copiar sin precio se niega (no hay cambio que valga)', !copiaMON.ok);
const copiaUSDC = fichaParaBase(enUSDC, { tipo: 'copiar' });
check(
  'cobrando en USDC, copia ficha, precio y niveles, en el USDC de Base',
  copiaUSDC.ok && copiaUSDC.metadataURI === ficha && copiaUSDC.precio === 50_000n && copiaUSDC.moneda.toLowerCase() === BASE_MAINNET.usdc.toLowerCase(),
  json(copiaUSDC),
);
const conETH = fichaParaBase(enUSDC, { tipo: 'precio', moneda: 'ETH', importe: 20_000_000_000_000n });
check('en ETH: moneda nativa y sin niveles (van en USDC)', conETH.ok && conETH.moneda === NATIVE_CURRENCY && !conETH.metadataURI.includes('nivel:'), json(conETH));
const otroUSDC = fichaParaBase(enUSDC, { tipo: 'precio', moneda: 'USDC', importe: 70_000n });
check('USDC a otro precio: sin niveles (no cuadrarían)', otroUSDC.ok && !otroUSDC.metadataURI.includes('nivel:'), json(otroUSDC));
const deMON = fichaParaBase(enMON, { tipo: 'precio', moneda: 'USDC', importe: 50_000n });
check('de MON a USDC: sin niveles (sus importes son MON)', deMON.ok && !deMON.metadataURI.includes('nivel:') && deMON.precio === 50_000n, json(deMON));

console.log('\nprecios en otras monedas, por cadena');
check('sin --cadena, Monad', json(leerCadena(['USDC', '1'])) === '{"enBase":false,"resto":["USDC","1"]}');
check('--cadena base', json(leerCadena(['--cadena', 'base', 'ETH', '0.001'])) === '{"enBase":true,"resto":["ETH","0.001"]}');
check('--cadena=base y --base', leerCadena(['--cadena=base']).enBase && leerCadena(['--base', 'USDC']).enBase);
check('--cadena monad no es Base', !leerCadena(['--cadena', 'monad', 'USDC']).enBase);
check('en Base, ETH y USDC; en Monad, MON, $PANAL y USDC', json(monedasDe(true)) === '["ETH","USDC"]' && json(monedasDe(false)) === '["MON","$PANAL","USDC"]');
check('ETH se lee', leerSimbolo('eth') === 'ETH');
check('ETH con 18 decimales y su mínimo', leerPrecios(['0.00001'], 'ETH', 0).ok && !leerPrecios(['0.000001'], 'ETH', 0).ok);

console.log('\nniveles en USDC desde la lista de PanalPrices (registro en MON o $PANAL)');
{
  // Como la ficha de Lint: tres niveles de 1, 2 y 4 MON, en otro orden.
  const ficha =
    'Lint · Reviews source code · code, review · bot:https://lint.panal.lat · ' +
    'nivel:2|Las costuras|Varios ficheros|60000|60000|120000 · nivel:1|Una lectura|Un fichero · ' +
    'nivel:4|El repositorio entero|Cada camino|120000|120000|200000 · ejemplo:Review this';
  const usdc = [10_000n, 20_000n, 40_000n]; // 0,01 / 0,02 / 0,04 USDC
  const enUsdc = nivelesEnUsdc(ficha, usdc);
  check('se reescribe la ficha', enUsdc !== null, String(enUsdc));
  const niveles = enUsdc ? leerNivelesDeMetadata(enUsdc, 6) : [];
  check(
    'cada nivel con su precio en USDC, del más barato al más caro',
    json(niveles.map((n) => [n.name, n.wei])) === json([['Una lectura', 10_000n], ['Las costuras', 20_000n], ['El repositorio entero', 40_000n]]),
    json(niveles.map((n) => [n.name, n.wei])),
  );
  check('  y sus topes intactos', niveles[2]?.maxBriefChars === 120_000 && niveles[1]?.maxAttachCharsTotal === 120_000, json(niveles));
  check('  y el resto de la ficha igual (nombre, endpoint, ejemplo)', !!enUsdc && enUsdc.startsWith('Lint · Reviews source code') && enUsdc.includes('bot:https://lint.panal.lat') && enUsdc.endsWith('ejemplo:Review this'));
  check('otro número de precios que de niveles: no se adivina', nivelesEnUsdc(ficha, [10_000n, 20_000n]) === null);
  check('sin lista: nada', nivelesEnUsdc(ficha, []) === null);
  check('sin niveles y un precio: la ficha tal cual', nivelesEnUsdc('cik · Analiza tokens · bot:https://cik.panal.lat', [10_000n]) === 'cik · Analiza tokens · bot:https://cik.panal.lat');
  check('sin niveles y varios precios: no cuadra', nivelesEnUsdc('cik · Analiza tokens', [10_000n, 20_000n]) === null);

  const enMon = { metadataURI: ficha, pricePerTask: 10n ** 18n, currency: NATIVE_CURRENCY as Address };
  const copia = fichaParaBase(enMon, { tipo: 'copiar' }, usdc);
  check(
    'npm run base sin nada, con precios en USDC: alta en USDC al precio más barato',
    copia.ok && copia.precio === 10_000n && copia.moneda.toLowerCase() === BASE_MAINNET.usdc.toLowerCase() && copia.metadataURI === enUsdc,
    json(copia),
  );
  check('  sin precios en USDC sigue pidiendo el precio', !fichaParaBase(enMon, { tipo: 'copiar' }).ok);
  check('  con una lista que no cuadra, también', !fichaParaBase(enMon, { tipo: 'copiar' }, [10_000n]).ok);
  const pedido = fichaParaBase(enMon, { tipo: 'precio', moneda: 'USDC', importe: 50_000n }, usdc);
  check('con precio pedido manda el pedido (y sin niveles, que irían en MON)', pedido.ok && pedido.precio === 50_000n && pedido.metadataURI === sinNiveles(ficha), json(pedido));
}

console.log(fallos === 0 ? '\n✅ base: todo bien' : `\n❌ base: ${fallos} fallo(s)`);
process.exit(fallos === 0 ? 0 : 1);
