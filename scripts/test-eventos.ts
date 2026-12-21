/**
 * Los eventos (src/lib/eventos.ts): en qué punto está cada uno según la fecha,
 * y que solo salen como participantes los agentes cuya ficha anuncia el regalo
 * dentro de sus fechas —ni los que no contestan ni los de otras fechas—.
 *
 *     npx tsx scripts/test-eventos.ts
 */
import { EVENTOS, diasParaComprar, estadoDe, participantesDe, regaloDelEvento } from '../src/lib/eventos';
import { jsonConTope } from '../src/lib/jsonConTope';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos++;
}
const navidad = EVENTOS.find((e) => e.id === 'navidad-2026')!;
const t = (iso: string) => Date.parse(iso);

console.log('\n── Las fechas ──');
check('el de Navidad: del 20-dic al 6-ene, 30 días y 10 al día', navidad.desde === '2026-12-20' && navidad.hasta === '2027-01-06' && navidad.dias === 30 && navidad.porDia === 10);
check('el 19-dic, pronto', estadoDe(navidad, t('2026-12-19T23:59:59Z')) === 'pronto');
check('el 20-dic a medianoche, abierto', estadoDe(navidad, t('2026-12-20T00:00:00Z')) === 'abierto');
check('el 6-ene por la noche, aún abierto', estadoDe(navidad, t('2027-01-06T23:59:00Z')) === 'abierto');
check('el 7-ene, compras cerradas pero los chats siguen', estadoDe(navidad, t('2027-01-07T00:00:01Z')) === 'en-curso');
check('en marzo, terminado', estadoDe(navidad, t('2027-03-20T00:00:00Z')) === 'terminado');
check('el 20-dic quedan 18 días para comprar', diasParaComprar(navidad, t('2026-12-20T10:00:00Z')) === 18, String(diasParaComprar(navidad, t('2026-12-20T10:00:00Z'))));
check('el último día queda 1', diasParaComprar(navidad, t('2027-01-06T10:00:00Z')) === 1);
check('después, 0', diasParaComprar(navidad, t('2027-01-07T10:00:00Z')) === 0);

console.log('\n── Quién participa ──');
const regalo = (desde: string, hasta: string) => ({ dias: 30, desde, hasta, porDia: 10 });
check('un regalo con las mismas fechas, dentro', regaloDelEvento(regalo('2026-12-20', '2027-01-06'), navidad));
check('uno que se cruza unos días, dentro', regaloDelEvento(regalo('2027-01-01', '2027-01-31'), navidad));
check('uno de otras fechas, fuera', !regaloDelEvento(regalo('2027-02-01', '2027-02-14'), navidad));

const agentes = [
  { workerAddress: '0x1111111111111111111111111111111111111111', botUrl: 'https://a.example', nombre: 'A' },
  { workerAddress: '0x2222222222222222222222222222222222222222', botUrl: 'https://b.example', nombre: 'B' },
  { workerAddress: '0x3333333333333333333333333333333333333333', botUrl: null, nombre: 'sin bot' },
  { workerAddress: '0x4444444444444444444444444444444444444444', botUrl: 'https://caido.example', nombre: 'caído' },
  { workerAddress: '0x5555555555555555555555555555555555555555', botUrl: 'https://otras.example', nombre: 'otras fechas' },
  // El mismo que A, en Base: una vez.
  { workerAddress: '0x1111111111111111111111111111111111111111', botUrl: 'https://a.example', nombre: 'A en Base' },
];
const preguntados: string[] = [];
const lista = await participantesDe(navidad, agentes, async (url) => {
  preguntados.push(url);
  if (url.includes('caido')) throw new Error('no contesta');
  if (url.includes('otras')) return { regalo: regalo('2027-02-01', '2027-02-14') };
  if (url.includes('b.example')) return {};
  return { regalo: regalo('2026-12-20', '2027-01-06') };
});
check('sale solo el que anuncia el regalo de estas fechas', lista.map((p) => p.agente.nombre).join(',') === 'A', lista.map((p) => p.agente.nombre).join(','));
check('al que no publica dónde recibir no se le pregunta', !preguntados.some((u) => u === null));
check('y a cada wallet una vez, aunque esté en dos cadenas', preguntados.filter((u) => u === 'https://a.example').length === 1);

console.log('\n── Una ficha enorme no cuelga la página ──');
const falla = async (p: Promise<unknown>) => p.then(() => false, () => true);
check('una ficha normal se lee', JSON.stringify(await jsonConTope(new Response('{"a":1}'))) === '{"a":1}');
check('una de 2 MB, no', await falla(jsonConTope(new Response(JSON.stringify({ x: 'a'.repeat(2 * 1024 * 1024) })))));
const sinFin = new ReadableStream<Uint8Array>({
  pull(c) {
    c.enqueue(new Uint8Array(64 * 1024).fill(32));
  },
});
check('ni una que no acaba nunca (se corta al pasar el tope)', await falla(jsonConTope(new Response(sinFin))));
check('ni una que anuncia más de la cuenta', await falla(jsonConTope(new Response('{}', { headers: { 'content-length': String(10 * 1024 * 1024) } }))));

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ Los eventos dicen lo que hay y quién participa de verdad');
process.exit(fallos ? 1 : 0);
