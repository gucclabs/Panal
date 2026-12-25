/**
 * El descuento de un agente (src/lib/rebajas.ts): que la etiqueta sale cuando el
 * precio de la cadena está bajado de verdad, y que no sale en ningún otro caso.
 *
 *     npx tsx scripts/test-rebajas.ts
 */
import { readFileSync } from 'node:fs';
import { leerAnuncio, leerAnuncios, type Anuncio } from '../src/lib/anuncios';
import { descuentosAbiertos, porcentajeDeRebaja, rebajaDe, type PrecioDeAhora } from '../src/lib/rebajas';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos++;
}
const t = (iso: string) => Date.parse(iso);
const el25 = t('2026-12-25T15:00:00Z');
const SITEBO = '0x125E837B58A57550770b69C07e3d06F717A4bd0F';
const FLYKO = '0x3567994BB6940033ccB6Bf5C51335Ed57305f9bc';

// Uno fijo, para que la prueba no dependa de lo que haya publicado ese día.
const textos = { en: { titulo: '80% off *five*', texto: 'a', aviso: 'a', boton: 'a' } };
const crudo = {
  id: 'prueba',
  clase: 'evento',
  publicado: '2026-12-24T23:00:00Z',
  desde: '2026-12-24T23:00:00Z',
  hasta: '2026-12-26T08:00:00Z',
  enlace: '/mercado',
  pieza: 'regalo',
  agentes: [SITEBO, FLYKO],
  rebajas: { moneda: 'USDC', antes: { [SITEBO]: ['5', '8'], [FLYKO]: ['3', '6', '10'] } },
  textos,
};
const con = (x: Record<string, unknown>) => leerAnuncio({ ...crudo, ...x });
const anuncio = con({}) as Anuncio;
const uno = (p: Partial<PrecioDeAhora>, ahora = el25, a: Anuncio | null = anuncio) =>
  rebajaDe(a ? [a] : [], { wallet: SITEBO, moneda: 'USDC', precio: 1, ...p }, ahora);

console.log('\n── Con el precio bajado, sale ──');
check('Sitebo a 1 en vez de 5: 80 % y «antes 5»', uno({})?.porcentaje === 80 && uno({})?.antes === 5);
check('da igual cómo venga escrita la wallet', uno({ wallet: SITEBO.toLowerCase() })?.porcentaje === 80 && uno({ wallet: SITEBO.toUpperCase().replace('0X', '0x') })?.porcentaje === 80);
for (const [w, i, n, precio, antes] of [
  [SITEBO, 0, 2, 1, 5], [SITEBO, 1, 2, 1.6, 8], [FLYKO, 0, 3, 0.6, 3], [FLYKO, 1, 3, 1.2, 6], [FLYKO, 2, 3, 2, 10],
] as const) {
  const r = uno({ wallet: w, nivel: i, niveles: n, precio });
  check(`el tamaño ${i + 1} de ${n}, ${antes} → ${precio}`, r?.porcentaje === 80 && r.antes === antes, `${r?.porcentaje} %`);
}
check('hacia abajo: de 3 a 1,01 es un 66 %, no un 67', uno({ wallet: FLYKO, precio: 1.01 })?.porcentaje === 66);

console.log('\n── Y en estos casos, no ──');
check('si el agente ya ha vuelto a su precio', uno({ precio: 5 }) === null);
check('si lo ha subido', uno({ precio: 6 }) === null);
check('antes de empezar', uno({}, t('2026-12-24T22:59:59Z')) === null);
check('justo al acabar', uno({}, t('2026-12-26T07:59:59Z')) !== null && uno({}, t('2026-12-26T08:00:00Z')) === null);
check('en otra moneda: 1 MON no es 1 USDC', uno({ moneda: 'MON' }) === null);
check('un agente que no participa', uno({ wallet: `0x${'a'.repeat(40)}` }) === null);
check('si ahora vende otros tamaños, no se adivina cuál es cuál', uno({ nivel: 0, niveles: 3 }) === null);
check('un tamaño que no existe', uno({ nivel: 7 }) === null);
check('un precio de 0, o que no es un número', uno({ precio: 0 }) === null && uno({ precio: NaN }) === null);
check('menos de un 1 %', uno({ precio: 4.99 }) === null);
check('sin anuncios', uno({}, el25, null) === null);

console.log('\n── Un archivo manipulado o mal escrito ──');
const rebajasDe = (rebajas: unknown, x = {}) => con({ rebajas, ...x })?.rebajas;
check('sin precios normales, el anuncio sale igual y sin etiquetas', con({ rebajas: undefined }) !== null && rebajasDe(undefined) === null);
for (const mal of [null, 7, 'x', [], {}, { moneda: 'USDC' }, { moneda: '<b>', antes: { [SITEBO]: ['5'] } }, { moneda: 'USDC', antes: { [SITEBO]: ['1e9'] } }, { moneda: 'USDC', antes: { [SITEBO]: ['-5'] } }, { moneda: 'USDC', antes: { [SITEBO]: [5] } }, { moneda: 'USDC', antes: { [SITEBO]: ['5', '0'] } }, { moneda: 'USDC', antes: { [SITEBO]: [] } }]) {
  check(`con ${JSON.stringify(mal)?.slice(0, 60)}, sin etiquetas y sin romperse`, con({ rebajas: mal }) !== null && rebajasDe(mal) === null);
}
check('quien no está en el anuncio no se cuela por los precios', rebajasDe({ moneda: 'USDC', antes: { [`0x${'c'.repeat(40)}`]: ['5'] } }) === null);
check('un agente mal escrito no quita la etiqueta a los demás', Object.keys(rebajasDe({ moneda: 'USDC', antes: { [SITEBO]: ['nada'], [FLYKO]: ['3'] } })?.antes ?? {}).join() === FLYKO.toLowerCase());
check('sin fecha de final no hay descuento: duraría siempre', rebajasDe(crudo.rebajas, { hasta: undefined }) === null);
check('una novedad no rebaja a nadie', rebajasDe(crudo.rebajas, { clase: 'novedad' }) === null);
check('«constructor» o «__proto__» no son agentes', uno({ wallet: 'constructor' }) === null && uno({ wallet: '__proto__' }) === null);

console.log('\n── La página de eventos ──');
const agentes = [
  { wallet: FLYKO.toLowerCase(), pricePerTask: 0.6, moneda: 'USDC' },
  { wallet: SITEBO.toLowerCase(), pricePerTask: 1, moneda: 'USDC' },
  { wallet: `0x${'d'.repeat(40)}`, pricePerTask: 0.01, moneda: 'USDC' },
];
const eventos = (x = agentes, ahora = el25) => descuentosAbiertos([anuncio], x, (a) => a.moneda, ahora);
check('salen los que participan, en el orden del anuncio', eventos()[0]?.agentes.map((a) => a.agente.pricePerTask).join() === '1,0.6');
check('si uno ya ha vuelto a su precio, sale el otro solo', eventos([agentes[0], { ...agentes[1], pricePerTask: 5 }])[0]?.agentes.length === 1);
check('si no ha bajado ninguno, el descuento no sale', eventos(agentes.map((a) => ({ ...a, pricePerTask: 50 }))).length === 0);
check('sin agentes todavía, tampoco', eventos([]).length === 0);
check('y al acabar, fuera', eventos(agentes, t('2026-12-26T08:00:00Z')).length === 0);

console.log('\n── Cómo se escribe ──');
const llano = (s: string) => s.replace(/[\u200e\u200f\u061c]/g, '').replace(/[\u00a0\u202f]/g, ' ');
check('en español, con su espacio', llano(porcentajeDeRebaja(80, 'es-ES')) === '\u221280 %', porcentajeDeRebaja(80, 'es-ES'));
check('en inglés, sin él', llano(porcentajeDeRebaja(80, 'en')) === '\u221280%');
for (const l of ['fr', 'pt', 'ru', 'zh', 'hi', 'bn', 'ar', 'ur']) check(`en ${l}, con las cifras de los precios`, /^\u221280 ?%$/.test(llano(porcentajeDeRebaja(80, l))), porcentajeDeRebaja(80, l));
check('con un idioma que no existe no se rompe', porcentajeDeRebaja(80, '??').includes('80'));

console.log('\n── El archivo publicado ──');
const publicados = leerAnuncios(JSON.parse(readFileSync('public/anuncios.json', 'utf8')));
const enElArchivo = (JSON.parse(readFileSync('public/anuncios.json', 'utf8')) as { anuncios: { id: string; agentes?: string[]; rebajas?: { antes: object } }[] }).anuncios;
for (const c of enElArchivo.filter((a) => a.rebajas)) {
  const leido = publicados.find((a) => a.id === c.id);
  const n = Object.keys(leido?.rebajas?.antes ?? {}).length;
  check(`«${c.id}»: valen los precios normales de todos`, n === Object.keys(c.rebajas!.antes).length && n === c.agentes?.length, `${n} de ${c.agentes?.length}`);
}

if (fallos) {
  console.error(`\n${fallos} prueba(s) de los descuentos fallaron`);
  process.exit(1);
}
console.log('\nLos descuentos, bien.');
