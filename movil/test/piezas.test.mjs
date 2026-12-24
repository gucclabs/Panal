// Que cada dibujo que la app nombra esté en el APK, en sus dos medidas, y que no
// viaje ninguno que ya nadie use. Un `<img>` roto no lo ve ni el tipo ni la
// compilación: se ve en el teléfono de alguien.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { COLOR } from '../src/lib/colores.ts';

let bien = 0, mal = 0;
const dice = (q, c, pista = '') => { if (c) { bien++; console.log('  ✅', q); } else { mal++; console.log('  ❌', q, pista); } };
const aqui = (r) => new URL(`../${r}`, import.meta.url);

const codigo = readFileSync(aqui('src/componentes/Pieza.tsx'), 'utf8');
const tipo = codigo.slice(codigo.indexOf('export type NombrePieza'), codigo.indexOf('/** Hasta esta medida'));
const nombres = [...tipo.replace(/\/\/.*$/gm, '').matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
const archivos = readdirSync(aqui('public/piezas')).filter((f) => f.endsWith('.webp'));

/** Lo que se carga con su nombre escrito, sin pasar por `Pieza`. */
const SUELTOS = ['abeja.webp', 'abeja-quieta.webp', 'bienvenida.webp'];
/** Las que solo se ven en pequeño: su grande no viaja. */
const SOLO_PEQUENA = ['medalla1', 'medalla2', 'medalla3', 'ficha_eth'];

console.log('\nLos dibujos');
dice('hay nombres que comprobar', nombres.length > 40, String(nombres.length));
dice('ninguno repetido', new Set(nombres).size === nombres.length);
const faltan = nombres.flatMap((n) => [`${n}-s.webp`, ...(SOLO_PEQUENA.includes(n) ? [] : [`${n}.webp`])]).filter((f) => !archivos.includes(f));
dice('están todos, grandes y pequeños', faltan.length === 0, faltan.join(', '));
dice('y los tres sueltos', SUELTOS.every((f) => archivos.includes(f)));
const sobran = archivos.filter((f) => !SUELTOS.includes(f) && !nombres.includes(f.replace(/(-s)?\.webp$/, '')));
dice('ninguno de más dentro del APK', sobran.length === 0, sobran.join(', '));

const peso = (f) => statSync(aqui(`public/piezas/${f}`)).size;
const total = archivos.reduce((s, f) => s + peso(f), 0);
dice(`entre todos pesan menos de 1,5 MB (${(total / 1e6).toFixed(2)})`, total < 1_500_000);
const gordas = archivos.filter((f) => f.endsWith('-s.webp') && peso(f) > 12_000);
dice('las pequeñas, menos de 12 kB cada una', gordas.length === 0, gordas.join(', '));

console.log('\nEl color del suelo, igual en los dos lados');
const nativo = readFileSync(aqui('../android/app/src/main/res/values/colors.xml'), 'utf8').match(/name="panal_paper">(#[0-9A-Fa-f]{6})</)?.[1];
dice(`el de Android es el de la app (${COLOR.suelo})`, nativo?.toUpperCase() === COLOR.suelo.toUpperCase(), String(nativo));
// El del documento manda cuando la app no llega a arrancar: ahí no hay hoja de estilos.
const html = readFileSync(aqui('index.html'), 'utf8').match(/<html[^>]*style="background:(#[0-9A-Fa-f]{6})"/)?.[1];
dice('y el del documento, el que se ve si la app no arranca', html?.toUpperCase() === COLOR.suelo.toUpperCase(), String(html));

console.log(`\n${bien} bien, ${mal} mal`);
if (mal) process.exit(1);
