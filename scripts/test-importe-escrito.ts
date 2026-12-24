/**
 * Lo que se escribe en una casilla de dinero y lo que se le pone escrito.
 *
 *   npx tsx scripts/test-importe-escrito.ts
 *
 * El caso que lo empezó: en español, el precio de un agente (1,234 MON) salía
 * escrito como «1234» en la app, y «1.000» se firmaba como 1 en la web.
 */
import { importeCanonico, importeParaEscribir, lecturaDelImporte, sinMiles, unidadesParaEscribir } from '../src/lib/importeEscrito';
import { aNivel, aNivelEditable } from '../src/lib/agentMetadata';

let mal = 0;
const es = (q: string, v: unknown, esperado: unknown) => {
  const ok = v === esperado;
  if (!ok) mal++;
  console.log(`  ${ok ? '✅' : '❌'} ${q}${ok ? '' : ` → ${JSON.stringify(v)} (esperaba ${JSON.stringify(esperado)})`}`);
};

console.log('\nleer en español');
es('«1.000» son mil', importeCanonico('1.000', 'es'), '1000');
es('«1.000,5» son mil con cinco', importeCanonico('1.000,5', 'es'), '1000.5');
es('«1,5» es uno y medio', importeCanonico('1,5', 'es'), '1.5');
es('«5.50» son cinco con cincuenta', importeCanonico('5.50', 'es'), '5.50');
es('«0.005» son cinco milésimas, no cinco', importeCanonico('0.005', 'es'), '0.005');
es('«0,005» también', importeCanonico('0,005', 'es'), '0.005');
es('«1.234.567» son un millón y pico', importeCanonico('1.234.567', 'es'), '1234567');
es('«1,000.5» no se adivina', /^\d+(\.\d+)?$/.test(importeCanonico('1,000.5', 'es')), false);

console.log('\nleer en inglés');
es('«1,000» son mil', importeCanonico('1,000', 'en'), '1000');
es('«1,000.5»', importeCanonico('1,000.5', 'en'), '1000.5');
es('«1.5»', importeCanonico('1.5', 'en'), '1.5');
es('«1,5» de un teclado europeo es uno y medio', importeCanonico('1,5', 'en'), '1.5');
es('«0,005» no son cinco', importeCanonico('0,005', 'en'), '0.005');

console.log('\nlo que sale escrito se vuelve a leer igual, en los diez idiomas');
for (const idioma of ['es', 'en', 'fr', 'pt', 'ru', 'zh', 'ar', 'bn', 'hi', 'ur']) {
  let malas = 0;
  for (const [u, d] of [
    [1n, 18], [1_234n * 10n ** 15n, 18], [5n * 10n ** 15n, 18], [1_000n * 10n ** 18n, 18], [1_234_567_891_234_567_891n, 18],
    [1_000_000n, 6], [1_234_000n, 6], [10_000n, 6], [1_234_567_891n, 6],
  ] as [bigint, number][]) {
    const escrito = unidadesParaEscribir(u, d, idioma);
    const canon = importeCanonico(escrito, idioma);
    const [e, f = ''] = canon.split('.');
    if (BigInt(e + f.padEnd(d, '0')) !== u) malas++;
  }
  es(idioma, malas, 0);
}

console.log('\nla lectura que se enseña debajo');
es('«1.000» en español → 1000', lecturaDelImporte('1.000', 'es')?.replace(/\D/g, ''), '1000');
es('«1.000» en inglés → 1', lecturaDelImporte('1.000', 'en'), '1');
es('sin punto ni coma, nada', lecturaDelImporte('1000', 'es'), null);
es('lo que no es un número, nada', lecturaDelImporte('1.2.3x', 'es'), null);
es('no pierde decimales', lecturaDelImporte('0,000000000000000001', 'es'), '0,000000000000000001');

console.log('\nniveles');
es('un nivel de 1,234 vuelve igual', aNivel(aNivelEditable({ name: 'a', description: null, wei: 1_234n * 10n ** 15n } as never)!)?.wei, 1_234n * 10n ** 15n);
es('sinMiles no toca lo que no son miles', sinMiles('12.34', 'es'), '12.34');
es('importeParaEscribir', importeParaEscribir('0.5', 'pt'), '0,5');

if (mal) {
  console.error(`\n${mal} mal`);
  process.exit(1);
}
console.log('\nTodo bien\n');
