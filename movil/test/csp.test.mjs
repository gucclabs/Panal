// Que la CSP de la app siga diciendo lo que dice index.html: solo código del paquete,
// sin plugins, sin <base>, sin formularios que salgan y sin páginas de otros dentro.
// Mira el HTML fuente y, si existe, el construido. Y que al arrancar se añada la que
// deja sin ejecutar lo que se escriba en la página, menos el arranque del cuarto
// aislado donde se ven los archivos (`src/visor/`), por su huella.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

let bien = 0, mal = 0;
const dice = (q, c) => { if (c) { bien++; console.log('  ✅', q); } else { mal++; console.log('  ❌', q); } };

function politica(ruta) {
  const html = readFileSync(ruta, 'utf8');
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  return m ? Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((p) => p[0]).map(([k, ...v]) => [k, v])) : null;
}

for (const ruta of ['index.html', 'dist/index.html']) {
  if (!existsSync(new URL(`../${ruta}`, import.meta.url))) continue;
  console.log(`\n${ruta}`);
  const p = politica(new URL(`../${ruta}`, import.meta.url));
  dice('lleva una CSP', p !== null);
  if (!p) continue;
  const scripts = p['script-src'] ?? [];
  dice('los scripts solo del propio paquete', scripts.includes("'self'"));
  dice('ningún dominio de fuera puede servir scripts', !scripts.some((s) => /^(https?:|\*|data:|blob:)/.test(s) || /\./.test(s)));
  dice('nada de eval', !scripts.includes("'unsafe-eval'"));
  // Una huella haría que el navegador ignore 'unsafe-inline', y Capacitor lo necesita.
  dice('sin huellas que anulen el inline del puente de Capacitor', !scripts.some((s) => s.startsWith("'sha")));
  dice('sin plugins', (p['object-src'] ?? []).join(' ') === "'none'");
  dice('y sin <base> de fuera', (p['base-uri'] ?? []).join(' ') === "'self'");
  dice('un obrero solo de los que crea la propia app', (p['worker-src'] ?? []).join(' ') === 'blob:');
  dice('ningún formulario sale de la app', (p['form-action'] ?? []).join(' ') === "'none'");
  dice(
    'dentro solo se abre la comprobación de WalletConnect',
    (p['frame-src'] ?? []).join(' ') === 'https://verify.walletconnect.com https://verify.walletconnect.org',
  );
}

console.log('\nal arrancar');
{
  const leer = (r) => readFileSync(new URL(r, import.meta.url), 'utf8');
  const puestas = [];
  globalThis.document = { createElement: () => ({}), head: { appendChild: (m) => puestas.push(m) } };
  globalThis.__VITE_ENV__ = { PROD: true };
  const { cerrarScripts } = await import('../src/lib/politica.ts');
  const { ARRANQUE, HUELLA } = await import('@/visor/arranque');
  dice('el cuarto aislado lleva la huella de su arranque', HUELLA === `sha256-${createHash('sha256').update(ARRANQUE, 'utf8').digest('base64')}`);
  cerrarScripts();
  dice(
    "se añade una política sin 'unsafe-inline'",
    puestas.length === 1 && puestas[0].httpEquiv === 'Content-Security-Policy' && puestas[0].content === `script-src 'self' '${HUELLA}'; worker-src blob:`,
  );
  globalThis.__VITE_ENV__ = { PROD: false };
  cerrarScripts();
  dice('en desarrollo no, que Vite mete los suyos', puestas.length === 1);
  const main = leer('../src/main.tsx');
  const donde = main.indexOf('cerrarScripts();');
  dice('y es antes de pintar nada', donde > 0 && donde < main.indexOf('createRoot('));
}

console.log(`\n${bien} bien, ${mal} mal`);
if (mal) process.exit(1);
