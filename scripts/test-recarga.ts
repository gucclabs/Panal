/**
 * Un archivo de la web que no llega bien: se pide otra vez y se recarga, una vez.
 *
 *     pnpm exec tsx scripts/test-recarga.ts
 *
 * Ejecuta el script de arranque de `index.html` —el mismo texto que corre en el
 * navegador— con un navegador de mentira, y mira qué pide y cuándo recarga. Lo
 * que se rompió de verdad: quien tenía Panal abierto mientras se publicaba otra
 * versión recibía la página en vez del archivo, se le guardaba un año, y esa
 * página no volvía a abrirse.
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const guion = /<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))?.[1] ?? '';
const O = 'https://panal.lat';
const TROZO = `${O}/assets/Tablon-abc.js`;
const PRINCIPAL = `${O}/assets/index-abc.js`;

type Oyente = (e: unknown) => void;
interface Opciones {
  /** Lo que contesta cada URL: lo guardado primero y lo del servidor después. */
  guardado?: Record<string, string>;
  servidor?: Record<string, string>;
  memoria?: Map<string, string> | null;
  conexion?: boolean;
  ahora?: number;
  vacia?: boolean;
}

function navegador(o: Opciones = {}) {
  const oyentes: Record<string, Oyente[]> = {};
  const pedidos: string[] = [];
  let recargas = 0;
  const memoria = o.memoria === undefined ? new Map<string, string>() : o.memoria;
  const raiz = { childNodes: { length: o.vacia ? 0 : 3 }, innerHTML: '' };
  const guardado = { [TROZO]: 'text/javascript', [PRINCIPAL]: 'text/javascript', ...o.guardado };
  const servidor = { [TROZO]: 'text/javascript', [PRINCIPAL]: 'text/javascript', ...o.servidor };
  const ventana: Record<string, unknown> = {
    location: { origin: O, reload: () => void recargas++ },
    navigator: { language: 'es-ES', onLine: o.conexion ?? true, userAgent: 'prueba' },
    performance: { getEntriesByType: () => [{ name: TROZO }, { name: 'https://otra.web/assets/x.js' }] },
    document: {
      getElementById: () => raiz,
      querySelectorAll: () => [{ src: PRINCIPAL }, { href: 'https://fonts.googleapis.com/css2' }],
    },
    addEventListener: (que: string, f: Oyente) => void (oyentes[que] ??= []).push(f),
    // Los plazos largos (el aviso de lento) no hacen falta aquí.
    setTimeout: () => 0,
    fetch: async (url: string, init: { cache: string }) => {
      pedidos.push(`${init.cache} ${url.replace(O, '')}`);
      const tipo = init.cache === 'reload' ? servidor[url] : guardado[url];
      return { ok: true, headers: { get: () => tipo ?? null } };
    },
    Promise,
    Number,
    Math,
    String,
    Date: { now: () => o.ahora ?? 1_000_000 },
  };
  Object.defineProperty(ventana, 'sessionStorage', {
    get() {
      if (!memoria) throw new Error('bloqueado');
      return { getItem: (k: string) => memoria.get(k) ?? null, setItem: (k: string, v: string) => void memoria.set(k, v) };
    },
  });
  ventana.window = ventana;
  runInNewContext(guion, ventana);
  const emite = (que: string, e: unknown): void => oyentes[que]?.forEach((f) => f(e));
  const asienta = (): Promise<void> => new Promise((r) => setTimeout(r, 5));
  return {
    ventana,
    pedidos,
    memoria,
    raiz,
    recargas: () => recargas,
    pagina: () => (ventana.__panalRecuperar as (r: boolean, p?: boolean) => boolean)(true),
    boton: () => (ventana.__panalRecuperar as (r: boolean, p?: boolean) => boolean)(true, true),
    fallaTrozo: () => emite('vite:preloadError', {}),
    fallaEtiqueta: (tagName: string, url: string, rel?: string) =>
      emite('error', { target: tagName === 'SCRIPT' ? { tagName, src: url } : { tagName, href: url, rel } }),
    asienta,
  };
}

check('index.html trae su script de arranque', guion.length > 1000);

{
  const n = navegador({ guardado: { [TROZO]: 'text/html; charset=utf-8' } });
  check('una página que no llega: se va a recargar', n.pagina());
  await n.asienta();
  check('…pidiendo de nuevo, saltándose lo guardado, el archivo que llegó mal', n.pedidos.includes('reload /assets/Tablon-abc.js'), n.pedidos.join(' · '));
  check('…y solo ese', n.pedidos.filter((p) => p.startsWith('reload')).length === 1, n.pedidos.join(' · '));
  check('…sin tocar lo de otras webs', n.pedidos.every((p) => p.includes(' /assets/')), n.pedidos.join(' · '));
  check('…y se recarga una vez', n.recargas() === 1, String(n.recargas()));

  const m = navegador({ memoria: n.memoria, ahora: 1_005_000 });
  check('si al recargar falla otra vez, no entra en un bucle', !m.pagina());
  await m.asienta();
  check('…ni recarga', m.recargas() === 0);
  check('el botón «Volver a cargar» sí recarga, lo pide la persona', m.boton());
  await m.asienta();
  check('…una vez', m.recargas() === 1, String(m.recargas()));

  const l = navegador({ memoria: n.memoria, ahora: 1_000_000 + 61_000 });
  check('pasado un minuto, lo vuelve a intentar', l.pagina());
}
{
  const n = navegador({ conexion: false });
  check('sin conexión no recarga: se perdería lo que hay', !n.pagina() && n.recargas() === 0);
}
{
  const n = navegador({ memoria: null });
  check('si el navegador no deja apuntar que ya se hizo, no recarga', !n.pagina());
}
{
  const n = navegador({ guardado: { [TROZO]: 'text/html' } });
  n.fallaTrozo();
  await n.asienta();
  check('un trozo suelto (un idioma, una gráfica) se renueva sin recargar encima', n.pedidos.includes('reload /assets/Tablon-abc.js') && n.recargas() === 0, `${n.pedidos.join(' · ')} · ${n.recargas()}`);
}
{
  const n = navegador({ guardado: { [PRINCIPAL]: 'text/html' }, vacia: true });
  n.fallaEtiqueta('SCRIPT', PRINCIPAL);
  await n.asienta();
  check('si lo que llega mal es el paquete principal, se renueva y se recarga', n.recargas() === 1 && n.pedidos.includes('reload /assets/index-abc.js'), n.pedidos.join(' · '));
  const m = navegador({ memoria: n.memoria, vacia: true, ahora: 1_002_000 });
  m.fallaEtiqueta('SCRIPT', PRINCIPAL);
  await m.asienta();
  check('…y si sigue sin llegar, se dice al momento', m.recargas() === 0 && m.raiz.innerHTML.includes('Sin conexión'), m.raiz.innerHTML.slice(0, 80));
}
{
  const n = navegador();
  n.fallaEtiqueta('SCRIPT', 'chrome-extension://abc/assets/inpage.js');
  n.fallaEtiqueta('SCRIPT', 'https://otra.web/assets/x.js');
  n.fallaEtiqueta('LINK', 'https://fonts.googleapis.com/css2?x', 'stylesheet');
  n.fallaEtiqueta('LINK', TROZO, 'modulepreload');
  n.fallaEtiqueta('IMG', `${O}/assets/x.png`);
  await n.asienta();
  check('lo que falla de una extensión, de otra web o de una imagen no recarga', n.recargas() === 0 && n.pedidos.length === 0, n.pedidos.join(' · '));
}
{
  const app = readFileSync('src/App.tsx', 'utf8');
  check('todas las páginas llegan con `pagina`, no con `lazy` a secas', !/\blazy\(/.test(app) && (app.match(/= pagina\(\(\) => import\(/g) ?? []).length > 20);
  check('y un fallo dentro de una página no se lleva la web', /<LimiteDePagina>\s*<Suspense/.test(readFileSync('src/components/Layout.tsx', 'utf8')));
}

console.log(fallos ? `\n❌ ${fallos} comprobación(es) fallidas\n` : '\n✅ Una página que no llega se arregla sola, y no entra en un bucle\n');
process.exit(fallos ? 1 : 0);
