/**
 * Una dirección que no es de ninguna página sale con un 404, las páginas de
 * verdad con su 200, y el Worker solo ve las fichas de los agentes.
 *
 *   pnpm exec vite build && pnpm exec tsx scripts/test-404.ts
 *
 * Comprueba que van a la par los tres sitios que lo deciden —los `<Route>` de
 * `src/App.tsx`, `worker/rutas.ts` y `public/_redirects`—, que ningún archivo de
 * `dist/` tapa una página, las dos páginas que escribe el build y lo que responde
 * el Worker. Las reglas se casan como lo hace Cloudflare: la primera que vale.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
{
  const jsonc = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as {
    assets: { run_worker_first: string[]; not_found_handling: string };
  };
  // Cada ruta que se añada aquí invoca al Worker en cada visita: que sea a propósito.
  check('al Worker solo le llegan las fichas de los agentes', JSON.stringify(jsonc.assets.run_worker_first) === '["/agente/*"]', JSON.stringify(jsonc.assets.run_worker_first));
  check('lo que no existe, con 404.html', jsonc.assets.not_found_handling === '404-page', jsonc.assets.not_found_handling);
}

console.log('\n─── public/_redirects ───');
interface Regla { de: string; a: string; codigo: number }
const reglas: Regla[] = readFileSync('public/_redirects', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => {
  const [de, a, codigo] = l.trim().split(/\s+/) as [string, string, string];
  return { de, a, codigo: Number(codigo) };
});
const casa = (regla: string, ruta: string): boolean => new RegExp(`^${regla.split('*').map((t) => t.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('.*')}$`).test(ruta);
const sirve = (ruta: string): Regla | undefined => reglas.find((r) => casa(r.de, ruta));
{
  const paginas = RUTAS.filter((r) => r !== '/' && !r.startsWith('/agente/')).map((r) => r.replace(/\/:[^/]+$/, '/*'));
  const d = iguales(reglas.filter((r) => r.codigo === 200).map((r) => r.de), paginas);
  check(`las ${paginas.length} páginas están, y ninguna de más`, d === '', d);
  check('todas son la página de la web, menos los tratos', reglas.every((r) => r.codigo !== 200 || r.a === (r.de === '/trato/*' ? '/vista-previa/trato' : '/')));
  check('ninguna vale para todas las direcciones: Cloudflare tumbaría el despliegue', !reglas.some((r) => r.de === '/*' || r.a === '/index.html'));
  check('ninguna repetida', new Set(reglas.map((r) => r.de)).size === reglas.length);
  const conBarra = reglas.filter((r) => r.codigo !== 200);
  check('con una barra de más, a la de sin barra', conBarra.length > 0 && conBarra.every((r) => r.codigo === 301 && r.de === `${r.a}/` && sirve(r.a)?.codigo === 200) && RUTAS.every((r) => r === '/' || r.includes(':') || r === '/trato/nuevo' || sirve(`${r}/`)?.codigo === 301));
  for (const [ruta, a] of [['/mercado', '/'], ['/chat/abc', '/'], ['/contratar/x', '/'], ['/trato/nuevo', '/'], [`/trato/${'a'.repeat(32)}`, '/vista-previa/trato'], ['/no-existe', undefined], ['/cameras-1.mjs', undefined], ['/assets/no.js', undefined], ['/chat', undefined], ['/mercado/x', undefined]] as const) {
    check(`${ruta.slice(0, 24)} → ${a ?? '404'}`, sirve(ruta)?.a === a, sirve(ruta)?.a);
  }
  // Una regla gana al archivo: una página que se llamara como uno lo taparía.
  const raiz = existsSync('dist') ? 'dist' : 'public';
  const tapados = readdirSync(raiz, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `/${`${e.parentPath}/${e.name}`.slice(raiz.length + 1)}`).filter((f) => !/^\/_(headers|redirects)$/.test(f) && sirve(f));
  check('ningún archivo queda tapado por una página', tapados.length === 0, tapados.join(' '));
}

console.log('\n─── un trato ───');
{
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
  if (existsSync('dist/index.html')) {
    const no = existsSync('dist/404.html') ? readFileSync('dist/404.html', 'utf8') : '';
    check('el build escribe 404.html: la misma página, fuera de los buscadores', no.replace('  <meta name="robots" content="noindex, nofollow" />\n  </head>', '</head>') === html && no !== html);
  }
  // Como Cloudflare con `404-page`: lo que no es un archivo devuelve 404.html con un 404.
  const env = {
    ASSETS: {
      fetch: async (req: Request): Promise<Response> => {
        const { pathname } = new URL(req.url);
        return new Response(req.method === 'HEAD' ? null : html, {
          status: pathname === '/' || pathname === '/404' ? 200 : 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      },
    },
  };
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
  try {
    for (const [ruta, codigo] of [[`/agente/onchain-0x${'a'.repeat(40)}`, 200], ['/agente/lo-que-sea', 200], ['/agente/', 404], ['/agente/a/b', 404], [`/agente/${'a/'.repeat(8_000)}`, 404]] as const) {
      const t0 = performance.now();
      const r = await worker.fetch(new Request(`https://panal.lat${ruta}`), env);
      const t = await r.text();
      check(`${ruta.slice(0, 26)}: ${codigo}, con sus cabeceras`, r.status === codigo && t === html && r.headers.get('content-security-policy') === CABECERAS['Content-Security-Policy'] && r.headers.get('x-frame-options') === 'DENY' && performance.now() - t0 < 200, String(r.status));
    }
  } finally {
    globalThis.fetch = original;
  }
}

console.log(fallos === 0 ? '\n✅ Lo que no es una página sale con un 404\n' : `\n❌ ${fallos} comprobación(es) fallidas\n`);
process.exit(fallos === 0 ? 0 : 1);
