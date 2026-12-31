/**
 * Los anuncios (src/lib/anuncios.ts): que el archivo publicado está bien, en los
 * diez idiomas, y que uno manipulado no puede sacar a nadie de Panal.
 *
 *     npx tsx scripts/test-anuncios.ts
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  MAX_BYTES_DE_ANUNCIOS,
  anunciosALaVista,
  destinoValido,
  estadoDeAnuncio,
  finDeAnuncio,
  leerAnuncio,
  leerAnuncios,
  textoDeAnuncio,
  tituloLiso,
} from '../src/lib/anuncios';
import { esRutaDeLaWeb } from '../worker/rutas';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos++;
}
const IDIOMAS = ['es', 'en', 'fr', 'pt', 'ru', 'zh', 'hi', 'bn', 'ar', 'ur'];
const t = (iso: string) => Date.parse(iso);

console.log('\n── El archivo publicado ──');
const ruta = 'public/anuncios.json';
const crudo = JSON.parse(readFileSync(ruta, 'utf8')) as { anuncios: { id: string }[] };
const todos = leerAnuncios(crudo);
check('todos sus anuncios valen', todos.length === crudo.anuncios.length && todos.length > 0, `${todos.length} de ${crudo.anuncios.length}`);
check('pesa menos que el tope', statSync(ruta).size < MAX_BYTES_DE_ANUNCIOS, `${statSync(ruta).size} bytes`);
for (const a of todos) {
  const faltan = IDIOMAS.filter((l) => !a.textos[l]);
  check(`«${a.id}», en los diez idiomas`, faltan.length === 0, faltan.join(', '));
  const partes = IDIOMAS.filter((l) => a.textos[l] && a.textos[l]!.titulo.split('*').length !== 3);
  check(`«${a.id}», con una parte en miel en cada título`, partes.length === 0, partes.join(', '));
  check(`«${a.id}» lleva a una página que existe`, esRutaDeLaWeb(a.enlace.split('#')[0]!), a.enlace);
  if (a.imagen) check(`«${a.id}» tiene sus dos imágenes`, existsSync(`public/anuncios/${a.imagen}.webp`) && existsSync(`public/anuncios/${a.imagen}-movil.webp`));
}

console.log('\n── Uno manipulado no sale ──');
const bueno = (crudo.anuncios as unknown[])[0] as Record<string, unknown>;
const con = (x: Record<string, unknown>) => leerAnuncio({ ...bueno, ...x });
check('el original, sí', con({}) !== null);
for (const enlace of ['https://malo.example', '//malo.example', 'javascript:alert(1)', '/\\malo.example', '/mercado?x=1', '/contratar/0x1', '/mercado/../x', '/dashboard', '', null]) {
  check(`con el destino ${JSON.stringify(enlace)}, no`, con({ enlace }) === null && !destinoValido(enlace));
}
check('un destino a un agente o a un ancla, sí', destinoValido(`/agente/0x${'a'.repeat(40)}`) && destinoValido('/eventos#navidad-2026'));
check('sin inglés, no', con({ textos: { es: (bueno.textos as Record<string, unknown>).es } }) === null);
check('con un texto larguísimo, no', con({ textos: { en: { titulo: 'x'.repeat(91), texto: 'a', aviso: 'a', boton: 'a' } } }) === null);
check('con el final mal escrito, no (duraría siempre)', con({ hasta: 'mañana' }) === null);
check('acabando antes de empezar, no', con({ desde: '2026-12-26T00:00:00Z', hasta: '2026-12-25T00:00:00Z' }) === null);
check('con un dibujo que no es de la casa, no', con({ pieza: '../secreto' }) === null);
check('una imagen de fuera se queda sin imagen', con({ imagen: 'https://malo.example/x' })?.imagen === null);
check('y los agentes que no son wallets, fuera', con({ agentes: ['0x1', 7, `0x${'b'.repeat(40)}`] })?.agentes.length === 1);
const raro = con({ textos: { en: { titulo: 'a\u202eb', texto: 'uno\ndos', aviso: 'a', boton: 'a' } } });
check('los caracteres que le dan la vuelta al texto se quitan', raro?.textos.en.titulo === 'a b' && raro.textos.en.texto === 'uno dos');
check('lo que no es una lista no rompe nada', leerAnuncios(null).length === 0 && leerAnuncios({ anuncios: 'x' }).length === 0 && leerAnuncios([]).length === 0);
check('uno repetido sale una vez', leerAnuncios({ anuncios: [bueno, bueno] }).length === 1);

check('con el último día mal escrito, no', con({ ultimoDia: '25-12-2026' }) === null);

console.log('\n── Cuándo se enseñan ──');
const desc = todos.find((a) => a.id === 'descuento-navidad-2026')!;
const enNochebuena = t('2026-12-24T23:30:00Z');
check('antes de las 23:00 UTC del 24, no se ve', !anunciosALaVista(todos, t('2026-12-24T22:59:00Z')).includes(desc));
check('a las 23:00, abierto y el primero', anunciosALaVista(todos, enNochebuena)[0] === desc && estadoDeAnuncio(desc, enNochebuena) === 'abierto');
check('a las 08:00 del 26, terminado y el último', estadoDeAnuncio(desc, t('2026-12-26T08:00:00Z')) === 'terminado' && anunciosALaVista(todos, t('2026-12-26T08:00:00Z')).at(-1) === desc);
check('una semana después, fuera', !anunciosALaVista(todos, t('2027-01-03T00:00:00Z')).includes(desc));
check('una versión nueva se queda tres meses', anunciosALaVista(todos, t('2027-03-20T00:00:00Z')).some((a) => a.id === 'app-2-69') && anunciosALaVista(todos, t('2027-03-30T00:00:00Z')).length === 0);
const nuevo = todos.find((a) => a.id === 'anio-nuevo-2027')!;
check('el regalo de Año Nuevo no se ve antes de empezar', !anunciosALaVista(todos, t('2026-12-31T23:59:00Z')).includes(nuevo));
check('el 1 de enero sale, abierto y con los trece agentes', anunciosALaVista(todos, t('2027-01-01T00:01:00Z')).includes(nuevo) && estadoDeAnuncio(nuevo, t('2027-01-01T00:01:00Z')) === 'abierto' && new Set(nuevo.agentes).size === 13);
check('y dice que acaba el 3', finDeAnuncio(nuevo, 'es', t('2027-01-02T12:00:00Z'))?.dia === '3 de enero', finDeAnuncio(nuevo, 'es', t('2027-01-02T12:00:00Z'))?.dia);
check('en cada idioma dice las mismas cantidades', IDIOMAS.every((l) => { const cifras = nuevo.textos[l]!.texto.replace(/[\u09e6-\u09ef]/g, (c) => String(c.charCodeAt(0) - 0x9e6)).replace('خمسون', '50'); return ['13', '50', '5', '100', '20', '25', '31'].every((n) => new RegExp(`(^|[^0-9])${n}([^0-9]|$)`).test(cifras)); }));
const chat = todos.find((a) => a.id === 'chat-navidad-2026')!;
check('el último día que vale es el 6 de enero', finDeAnuncio(chat, 'es', enNochebuena)?.dia === '6 de enero' && finDeAnuncio(chat, 'es', enNochebuena)?.hoy === false, finDeAnuncio(chat, 'es', enNochebuena)?.dia);
const finDesc = finDeAnuncio(desc, 'es', enNochebuena - 5 * 3_600_000);
check('el descuento del 25 dice «25», aunque acabe el 26 de madrugada', finDesc?.dia === '25 de diciembre' && !finDesc.hoy && finDeAnuncio(desc, 'es', t('2026-12-25T15:00:00Z'))?.hoy === true);
check('en su idioma, y si no está, en inglés', textoDeAnuncio(desc, 'pt-BR').boton === 'Ver os preços' && textoDeAnuncio(desc, 'de').boton === 'See the prices');
check('el título liso no lleva asteriscos', tituloLiso(textoDeAnuncio(desc, 'es')) === '80 % menos en cinco agentes');

if (fallos) {
  console.error(`\n${fallos} prueba(s) de los anuncios fallaron`);
  process.exit(1);
}
console.log('\nLos anuncios, bien.');
