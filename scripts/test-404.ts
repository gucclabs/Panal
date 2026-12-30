/**
 * Una dirección que no es de ninguna página sale con un 404, y las páginas de
 * verdad siguen con su 200.
 *
 *   pnpm exec vite build && pnpm exec tsx scripts/test-404.ts
 *
 * Comprueba que van a la par los tres sitios que lo deciden —los `<Route>` de
 * `src/App.tsx`, `worker/rutas.ts` y `assets.run_worker_first` en
 * `wrangler.jsonc`—, que esa lista cubre cada archivo de `dist/` y cada
 * dirección del sitemap, y lo que responde el Worker. Las reglas se casan con
 * el mismo algoritmo que usa Cloudflare (el de `workers-shared`), y se validan
 * como lo hace wrangler antes de desplegar.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import worker from '../worker/index';
import { CABECERAS } from '../worker/cabeceras';
import { RUTAS, esRutaDeLaWeb } from '../worker/rutas';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const iguales = (a: Iterable<string>, b: Iterable<string>): string => {
  const A = new Set(a);
  const B = new Set(b);
  const sobran = [...A].filter((x) => !B.has(x));
  const faltan = [...B].filter((x) => !A.has(x));
  return sobran.length || faltan.length ? `sobran: ${sobran.join(' ') || '—'} · faltan: ${faltan.join(' ') || '—'}` : '';
};

console.log('\n─── las páginas de App.tsx son las de worker/rutas.ts ───');
const app = readFileSync('src/App.tsx', 'utf8');
const deApp = [...app.matchAll(/<Route\s+(index|path="([^"]+)")/g)]
  .map((m) => (m[1] === 'index' ? '/' : `/${m[2]}`))
  .filter((r) => r !== '/*');
{
  const d = iguales(RUTAS, deApp);
  check(`las ${RUTAS.length} páginas coinciden`, d === '', d);
}

console.log('\n─── wrangler.jsonc ───');
const jsonc = readFileSync('wrangler.jsonc', 'utf8');
const bloque = /"run_worker_first":\s*\[([\s\S]*?)\]/.exec(jsonc)?.[1] ?? '';
const reglas = [...bloque.replace(/^\s*\/\/.*$/gm, '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
const positivas = reglas.filter((r) => !r.startsWith('!'));
const negativas = reglas.filter((r) => r.startsWith('!')).map((r) => r.slice(1));

// Lo mismo que hace wrangler (`parseStaticRouting`) antes de desplegar.
{
  const problemas: string[] = [];
  if (reglas.length > 100) problemas.push(`${reglas.length} reglas, el máximo es 100`);
  for (const grupo of [positivas, negativas.map((r) => `!${r}`)]) {
    const vistas = new Set<string>();
    for (const r of grupo) {
      if (vistas.has(r)) problemas.push(`${r} repetida`);
      vistas.add(r);
      if (r.endsWith('*')) for (const otra of grupo) if (otra !== r && otra.startsWith(r.slice(0, -1))) problemas.push(`${r} deja de sobra ${otra}`);
    }
  }
  for (const r of reglas) if (!r.startsWith('/') && !r.startsWith('!/')) problemas.push(`${r} no empieza por / ni por !/`);
  check('wrangler aceptaría las reglas', problemas.length === 0, problemas.join('; '));
}
check('pasa todo por el Worker salvo lo que va con !', positivas.length === 1 && positivas[0] === '/*', positivas.join(' '));

// Las páginas que se sirven sin el Worker: todas menos las fichas.
const paginas = new Set(RUTAS.filter((r) => !r.startsWith('/agente/')).map((r) => (r.startsWith('/trato/') ? '/trato/*' : r.replace(/\/:[^/]+$/, '/*'))));
// Los archivos: lo de primer nivel de dist/ (o de public/ más lo que añade el build).
const raiz = existsSync('dist') ? 'dist' : 'public';
if (raiz === 'public') console.log('(sin dist/: se miran public/ y lo que añade el build; en el CI va después del build)');
const archivos = [
  ...new Set([...readdirSync(raiz), 'index.html', 'robots.txt', 'sitemap.xml']),
]
  .filter((f) => f !== '_headers' && f !== '_redirects') // son configuración: Cloudflare no los sirve
  .map((f) => (existsSync(`${raiz}/${f}`) && statSync(`${raiz}/${f}`).isDirectory() ? `/${f}/*` : `/${f}`));
{
  const d = iguales(negativas, [...paginas, ...archivos]);
  check('las reglas con ! son las páginas y los archivos, ni más ni menos', d === '', d);
}

// El algoritmo de Cloudflare: `*` es `.*`, y la regla casa la ruta entera.
const casa = (regla: string, ruta: string): boolean =>
  new RegExp(`^${regla.split('*').map((t) => t.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('.*')}$`).test(ruta);
const alWorker = (ruta: string): boolean => !negativas.some((r) => casa(r, ruta)) && positivas.some((r) => casa(r, ruta));
for (const [ruta, esperado] of [
  ['/', false],
  ['/mercado', false],
  ['/chat/abc', false],
  ['/assets/index-abc.js', false],
  ['/vista-previa/panal.png', false],
  ['/sitemap.xml', false],
  ['/agente/onchain-0xabc', true],
  ['/trato/nuevo', false],
  [`/trato/${'a'.repeat(32)}`, false],
  ['/trato/a/b', false],
  ['/vista-previa/trato', false],
  ['/no-existe', true],
  ['/mercado/', true],
  ['/wp-login.php', true],
] as const) {
  check(`${ruta} ${esperado ? 'pasa' : 'no pasa'} por el Worker`, alWorker(ruta) === esperado);
}

console.log('\n─── un trato sale de un archivo, sin el Worker ───');
{
  const lineas = readFileSync('public/_redirects', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/));
  // Cloudflare usa la primera que casa: la de crear uno va delante.
  check('las dos reglas, en su orden', JSON.stringify(lineas) === JSON.stringify([['/trato/nuevo', '/', '200'], ['/trato/*', '/vista-previa/trato', '200']]), JSON.stringify(lineas));
  check('ninguna reescribe todas las direcciones: Cloudflare tumbaría el despliegue', !lineas.some(([de]) => de === '/*'));
  const bloque = /^\/trato\/\*\n((?: {2}.*\n?)+)/m.exec(readFileSync('public/_headers', 'utf8'))?.[1] ?? '';
  check('fuera de los buscadores', bloque.includes('  X-Robots-Tag: noindex, nofollow'));
  check('sin Referer, y quitando antes la cabecera de todas', bloque.indexOf('  ! Referrer-Policy') >= 0 && bloque.indexOf('  ! Referrer-Policy') < bloque.indexOf('  Referrer-Policy: no-referrer'));
}

console.log('\n─── el sitemap solo lleva páginas que existen ───');
{
  const vite = readFileSync('vite.config.ts', 'utf8');
  const lista = /const ROUTES = \[([\s\S]*?)\];/.exec(vite)?.[1] ?? '';
  const delMapa = [...lista.replace(/^\s*\/\/.*$/gm, '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  const malas = delMapa.filter((r) => !esRutaDeLaWeb(r));
  check(`las ${delMapa.length} direcciones del sitemap son páginas`, delMapa.length > 5 && malas.length === 0, malas.join(' '));
}

console.log('\n─── lo que responde el Worker ───');
{
  const html = existsSync('dist/index.html') ? readFileSync('dist/index.html', 'utf8') : '<!doctype html><title>Panal</title>';
  // Como Cloudflare con `not_found_handling: single-page-application`: lo que no
  // es un archivo devuelve index.html con un 200.
  const env = {
    ASSETS: {
      fetch: async (req: Request): Promise<Response> => {
        if (new URL(req.url).pathname === '/nuevo-archivo.png') {
          return new Response('png', { status: 200, headers: { 'content-type': 'image/png' } });
        }
        return new Response(req.method === 'HEAD' ? null : html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8', etag: '"abc"', 'cache-control': 'public, max-age=0, must-revalidate' },
        });
      },
    },
  };
  const pedir = (ruta: string, method = 'GET'): Promise<Response> => worker.fetch(new Request(`https://panal.lat${ruta}`, { method }), env);

  const r1 = await pedir('/no-existe-esta-pagina');
  const t1 = await r1.text();
  check('una dirección inventada: 404', r1.status === 404, String(r1.status));
  check('  con la página de siempre, que pinta la 404', t1 === html);
  check('  con las cabeceras de seguridad', r1.headers.get('content-security-policy') === CABECERAS['Content-Security-Policy'] && r1.headers.get('x-frame-options') === 'DENY');
  check('  como HTML y sin la ETag', (r1.headers.get('content-type') ?? '').startsWith('text/html') && r1.headers.get('etag') === null);
  const r2 = await pedir('/no-existe-esta-pagina', 'HEAD');
  check('  HEAD: 404 sin cuerpo', r2.status === 404 && (await r2.text()) === '');

  for (const ruta of ['/mercado/', '/Mercado', '/HOJA-DE-RUTA', '/chat/abc/']) {
    const r = await pedir(ruta);
    await r.text();
    check(`${ruta}: 200, es una página`, r.status === 200, String(r.status));
  }
  for (const ruta of ['/agente', '/agente/', '/agente/a/b', '/trato', '/agentes/lex', '/wp-login.php', '/favicon.ico']) {
    const r = await pedir(ruta);
    await r.text();
    check(`${ruta}: 404`, r.status === 404, String(r.status));
  }
  // La ruta la escribe cualquiera: miles de barras no pueden comerse los 10 ms
  // de CPU del Worker (con `/\/+$/` eran 343 ms).
  const t0 = performance.now();
  for (const ruta of ['/' + '/'.repeat(16_000) + 'x', '/chat/' + 'a'.repeat(16_000), '/' + 'a/'.repeat(8_000)]) esRutaDeLaWeb(ruta);
  const ms = performance.now() - t0;
  check('una ruta de 16.000 caracteres se resuelve al momento', ms < 5, `${ms.toFixed(1)} ms`);

  const r3 = await pedir('/nuevo-archivo.png');
  check('un archivo que no está en la lista pasa tal cual', r3.status === 200 && (await r3.text()) === 'png');
}

console.log(fallos === 0 ? '\n✅ Lo que no es una página sale con un 404\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
