/**
 * Las direcciones que son páginas de la web: las mismas que los `<Route>` de
 * `src/App.tsx`. Lo demás sale con un 404 de verdad, que si no los buscadores
 * tomarían cualquier dirección inventada por una página más.
 *
 * Tres sitios tienen que ir a la par, y `scripts/test-404.ts` lo comprueba:
 *   - los `<Route>` de `src/App.tsx`;
 *   - esta lista;
 *   - `public/_redirects`, que es con lo que Cloudflare sirve cada una.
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

const PATRONES = RUTAS.map((r) => new RegExp(`^${r.replace(/:[^/]+/g, '[^/]+')}$`));

/** Si esa dirección es una página. Lo usan las pruebas, con las direcciones que escribimos nosotros. */
export function esRutaDeLaWeb(ruta: string): boolean {
  return PATRONES.some((p) => p.test(ruta));
}
