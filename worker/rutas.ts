/**
 * Las direcciones que son páginas de la web: las mismas que los `<Route>` de
 * `src/App.tsx`. Con ellas el Worker sabe cuándo una dirección no es de
 * ninguna página y la sirve con un 404 de verdad. La página es la misma de
 * siempre —la SPA pinta «404 — Página no encontrada»—, pero antes salía con un
 * 200 y los buscadores la tomaban por una página más.
 *
 * Tres sitios tienen que ir a la par, y `scripts/test-404.ts` lo comprueba:
 *   - los `<Route>` de `src/App.tsx`;
 *   - esta lista;
 *   - las reglas `!/…` de `assets.run_worker_first` en `wrangler.jsonc`, que
 *     sirven estas páginas sin pasar por el Worker.
 */
export const RUTAS = [
  '/',
  '/mercado',
  // En inglés: la web la lleva a /mercado (ver `AlMercado` en src/App.tsx).
  '/market',
  '/tablon',
  '/agente/:id',
  '/contratar/:id',
  '/tratos',
  '/trato/nuevo',
  '/trato/:id',
  '/chats',
  '/chat/:id',
  '/eventos',
  '/novedades',
  '/ayuda',
  '/archivo',
  '/dashboard',
  '/en-vivo',
  '/crear-agente',
  '/protocolo',
  '/hoja-de-ruta',
  '/token',
  '/cik',
  '/app',
  '/nosotros',
  '/privacy',
  '/privacidad',
  '/terms',
  '/terminos',
] as const;

// Un `:id` es un tramo cualquiera que no esté vacío, como en react-router.
const PATRONES = RUTAS.map((r) => new RegExp(`^${r.replace(/:[^/]+/g, '[^/]+')}$`, 'i'));

/**
 * Si react-router pinta una página para esta dirección. Como él: sin mirar
 * mayúsculas y con la barra final o sin ella. Por eso el Worker no puede
 * fiarse solo de `run_worker_first`, que distingue las dos cosas: `/mercado/`
 * o `/Mercado` le llegan, y son el mercado.
 */
export function esRutaDeLaWeb(ruta: string): boolean {
  // Las barras finales se quitan con un bucle y no con `/\/+$/`: la ruta la
  // escribe cualquiera, y esa expresión tarda un tiempo cuadrático con miles
  // de barras seguidas de una letra (16.000 → 343 ms, y el Worker tiene 10 ms
  // de CPU). Tampoco se mira una ruta más larga que cualquier página.
  if (ruta.length > 512) return false;
  let fin = ruta.length;
  while (fin > 1 && ruta.charCodeAt(fin - 1) === 47 /* / */) fin--;
  const sinBarra = ruta.slice(0, fin);
  return PATRONES.some((p) => p.test(sinBarra));
}
