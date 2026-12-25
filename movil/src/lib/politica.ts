/**
 * Panal — con la app en marcha, ningún script escrito en la página se ejecuta.
 *
 * `index.html` los tiene que admitir (`'unsafe-inline'`): en los WebView viejos,
 * Capacitor mete ahí su puente. Pero eso pasa al cargar la página, y cuando esto
 * corre ya está hecho. Dos políticas se suman y manda la más estricta, así que
 * basta con añadir la que falta. Lo que la parte nativa le manda a la página no
 * pasa por aquí: Android lo ejecuta desde fuera.
 *
 * Es la segunda puerta. La primera es que la app no pinta HTML de nadie.
 */
export function cerrarScripts(): void {
  // Con `pnpm dev`, Vite sí mete los suyos sobre la marcha.
  if (!import.meta.env.PROD) return;
  const m = document.createElement('meta');
  m.httpEquiv = 'Content-Security-Policy';
  m.content = "script-src 'self'";
  document.head.appendChild(m);
}
