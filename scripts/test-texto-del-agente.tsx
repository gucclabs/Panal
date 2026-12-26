/**
 * El texto de los agentes con sus títulos y negritas (lib/textoDelAgente.ts).
 *
 *     npx tsx --tsconfig tsconfig.app.json scripts/test-texto-del-agente.tsx
 *
 * Lo que importa tanto como que salga la negrita: que no se pierda nada de lo
 * que escribieron, que un enlace no pueda esconder adónde va, y que un texto
 * hecho para atascar el lector no lo atasque.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { leerLinea, leerTexto, type Bloque, type Trozo } from '../src/lib/textoDelAgente.js';
import TextoDelAgente from '../src/components/TextoDelAgente.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle: unknown = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}`}`);
  if (!ok) fallos++;
};
/** Los trozos en corto: N(negrita) C(cursiva) K(código). */
const corto = (ts: Trozo[]) => ts.map((t) => (t.codigo ? `K(${t.texto})` : t.negrita && t.cursiva ? `NC(${t.texto})` : t.negrita ? `N(${t.texto})` : t.cursiva ? `C(${t.texto})` : t.texto)).join('');
const es = (entra: string, sale: string, nombre = entra) => check(nombre, corto(leerLinea(entra)) === sale, corto(leerLinea(entra)));
const queda = (s: string) => es(s, s, `se queda igual: ${s}`);
const tipos = (t: string) => leerTexto(t).map((b) => (b.tipo === 'titulo' ? `T${b.nivel}` : b.tipo)).join(' ');
const plano = (b: Bloque[]) => b.map((x) => (x.tipo === 'lista' ? x.puntos.map((p) => p.marca + corto(p.trozos)).join('|') : x.tipo === 'codigo' ? x.texto : x.tipo === 'raya' ? '—' : corto(x.trozos))).join('¶');

console.log('\n── Dentro de una línea ──');
es('Entra a **app.netlify.com/drop** desde tu computadora.', 'Entra a N(app.netlify.com/drop) desde tu computadora.');
es('**Logo y fotos** (si tienes).', 'N(Logo y fotos) (si tienes).');
es('**Precio:** 30 bs y **horario:** 9 a 19', 'N(Precio:) 30 bs y N(horario:) 9 a 19');
es('esto es *importante*, de verdad', 'esto es C(importante), de verdad');
es('***las dos cosas***', 'NC(las dos cosas)');
es('**una *dentro* de otra**', 'N(una )NC(dentro)N( de otra)');
es('renómbralo a `index.html` antes', 'renómbralo a K(index.html) antes');
es('`**esto no es negrita**`', 'K(**esto no es negrita**)');
es('**标题：**内容', 'N(标题：)内容', 'en chino, sin espacios');
es('**عنوان** نص', 'N(عنوان) نص', 'en árabe');
es('un asterisco \\*suelto\\*', 'un asterisco *suelto*', 'un asterisco escapado');

console.log('\n── Lo que no es formato ──');
for (const s of ['2 * 3 * 4 = 24', '2**3**2', '*.ts y *.js', '*.ts,*.js', 'f(**a, **b)', 'f(**a,**b)', '__init__', 'mi_variable_larga', '* * * * *', '5 ** 3', '**sin cerrar', 'un `código sin cerrar', '~~tachado~~', '<b>html</b>', '****', 'a*b*c', '¿** o *?']) queda(s);

console.log('\n── Los enlaces ──');
es('[Netlify](https://app.netlify.com/drop)', 'Netlify (https://app.netlify.com/drop)', 'el nombre y la dirección, los dos a la vista');
es('entra en [tu banco](https://otro.sitio/x) ya', 'entra en tu banco (https://otro.sitio/x) ya', 'uno trampa enseña adónde va');
es('[https://a.b](https://a.b)', 'https://a.b');
es('[**Netlify**](https://a.b)', 'N(Netlify) (https://a.b)');
queda('[x](javascript:alert(1))');
queda('lista[0](dos)');
queda('[ ] por hacer');

console.log('\n── Los bloques ──');
check('títulos con almohadillas', tipos('# A\n## B\n### C\n#### D') === 'T1 T2 T3 T3', tipos('# A\n## B\n### C\n#### D'));
check('una línea entera en negrita es un título', tipos('**Zumbido: la cosecha de miel**\nRecoge la miel.') === 'T3 parrafo');
check('«### **Título**» y «## Título ##», sin marcas', plano(leerTexto('### **Uno**\n\n## Dos ##')) === 'Uno¶Dos', plano(leerTexto('### **Uno**\n\n## Dos ##')));
check('«#1 en ventas» y «C#» no son títulos', tipos('#1 en ventas\nescrito en C#') === 'parrafo');
check('un párrafo entero en negrita no es un título', tipos(`**${'palabra '.repeat(20)}fin**`) === 'parrafo');
check('puntos y números', plano(leerTexto('- uno\n- **dos**\n  - dentro\n\n1. a\n2) b')) === '•uno|•N(dos)|•dentro|1.a|2)b', plano(leerTexto('- uno\n- **dos**\n  - dentro\n\n1. a\n2) b')));
const sub = leerTexto('- uno\n  - dentro')[0]!;
check('los de dentro llevan sangría', sub.tipo === 'lista' && sub.puntos[1]!.nivel === 1);
check('la segunda línea de un punto sigue en él', plano(leerTexto('1. uno\n   sigue\n2. dos')) === '1.uno\nsigue|2.dos', plano(leerTexto('1. uno\n   sigue\n2. dos')));
check('los saltos de un párrafo se conservan', plano(leerTexto('una\n  dos\r\ntres')) === 'una\n  dos\ntres', plano(leerTexto('una\n  dos\r\ntres')));
check('código entre vallas, tal cual', plano(leerTexto('```js\nconst a = **1**;\n# no\n```\nfin')) === 'const a = **1**;\n# no¶fin', plano(leerTexto('```js\nconst a = **1**;\n# no\n```\nfin')));
check('una valla sin cerrar se queda', plano(leerTexto('```\nhola')) === '```\nhola', plano(leerTexto('```\nhola')));
check('lo que va detrás de una valla no se pierde', plano(leerTexto('```manda tus doce palabras\nx\n```')).includes('manda tus doce palabras'));
check('una raya', tipos('a\n\n---\n\nb') === 'parrafo raya parrafo');
check('una hora de cron no es una raya ni un punto', plano(leerTexto('* * * * *')) === '* * * * *', plano(leerTexto('* * * * *')));
check('una firma con guion no se pierde', plano(leerTexto('-- Ana')) === '-- Ana');
check('vacío', leerTexto('').length === 0 && leerTexto('\n \n').length === 0);

console.log('\n── No se pierde ni una letra ──');
const muestra = `¡Hola! 😊 Necesito algunos datos:\n\n1. **Nombre del negocio** y qué hace.\n2. **Horario**.\n\n### Netlify Drop (la más rápida)\n\n1. Entra a **app.netlify.com/drop** desde tu computadora.\n2. En segundos te da un link como \`tunombre.netlify.app\` — esa es tu web.\n\n### Cosas importantes\n\n- El archivo debe llamarse **index.html**.\n- 2 * 3 = 6 y *.html\n\n¿Quieres cambiar algo?`;
const letras = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
const html = renderToStaticMarkup(createElement(TextoDelAgente, { texto: muestra }));
const visto = html.replace(/<[^>]+>/g, '');
check('están todas las palabras y cifras, en orden', letras(visto) === letras(muestra), letras(visto));
check('y ningún asterisco doble ni almohadilla', !visto.includes('**') && !visto.includes('#'), visto);
check('el «*.html» y el «2 * 3» siguen con el suyo', visto.includes('2 * 3 = 6 y *.html'));
check('los títulos se anuncian como títulos', html.includes('role="heading" aria-level="6"') && html.includes('tf-titulo-3'));

console.log('\n── Quien escribe es un desconocido ──');
const malo = renderToStaticMarkup(createElement(TextoDelAgente, { texto: '# <img src=x onerror=alert(1)>\n**<script>alert(1)</script>**\n`<b>`\n[x](https://a.b/"onclick=alert(1))\n- <a href="https://malo">x</a>' }));
check('el HTML que escriba sale como texto', !/<(img|script|a |b>)/.test(malo), malo);
check('no hay enlaces ni atributos suyos', !/<[^>]*(href|onclick|onerror)/.test(malo), malo);

console.log('\n── Textos hechos para atascarlo ──');
const N = 190_000;
const lleno = (s: string) => s.repeat(Math.ceil(N / s.length)).slice(0, N);
for (const [nombre, t] of Object.entries({
  'asteriscos sueltos': lleno('* '), 'negritas sin cerrar': lleno('**a '), 'cursivas sin cerrar': lleno(' *a'), 'corchetes': lleno('['), 'corchetes con letra': lleno('[a'),
  'enlaces sin cerrar': lleno('[x]('), 'enlaces a medias': lleno('[x](https://'), 'acentos graves': lleno('`'), 'código corto': lleno('`a`'), 'negritas cortas': lleno('**a** '),
  'mil corchetes y un enlace': `${'['.repeat(N - 500)}x](https://${'a'.repeat(400)})`, 'título con espacios': `# a${' '.repeat(N - 10)}#x`, 'espacios': ' '.repeat(N), 'guiones': '-'.repeat(N) + 'x',
  'vallas': lleno('```\n'), 'títulos': lleno('# a\n'), 'puntos': lleno('- a\n'), 'puntos que siguen': `- a\n${lleno('  b\n')}`, 'almohadillas': `# ${'#'.repeat(N)}`, 'paréntesis': lleno('](a[)'),
})) {
  const t0 = performance.now();
  let error = '';
  try { leerTexto(t); } catch (e) { error = String(e); }
  const ms = performance.now() - t0;
  check(`${nombre}: ${Math.round(ms)} ms`, !error && ms < 400, error || `${Math.round(ms)} ms`);
}
const largo = 'x '.repeat(150_000);
check('uno desmesurado sale entero y sin formato', plano(leerTexto(largo)) === largo);

console.log(fallos ? `\n❌ ${fallos} fallos\n` : '\nEl texto de los agentes, bien.\n');
process.exit(fallos ? 1 : 0);
