/**
 * El vigilante de la web se tiene que enterar de cada forma de cambiarla, y
 * callarse cuando no ha cambiado nada.
 *
 *     node scripts/test-vigila-la-web.mjs
 *
 * Contra un servidor de aquí que hace como Cloudflare: lo que no existe sale con
 * la página y un 200.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NOMBRES, cabecerasDe, huellasDe, mirarApp, mirarDominio, mirarWeb } from './vigila-la-web.mjs';

let fallos = 0;
function check(que, bien, detalle = '') {
  if (!bien) fallos++;
  console.log(`  ${bien ? '✅' : '❌'} ${que}${bien || !detalle ? '' : ` — ${detalle}`}`);
}

const CSP = "default-src 'self'; script-src 'self'";
const dist = mkdtempSync(join(tmpdir(), 'vigila-'));
const poner = (ruta, texto) => {
  mkdirSync(join(dist, ruta, '..'), { recursive: true });
  writeFileSync(join(dist, ruta), texto);
};
const web = {
  '/index.html': '<!doctype html><script src="/assets/a.js"></script>',
  '/vista-previa/trato.html': '<!doctype html><title>Un trato</title><script src="/assets/a.js"></script>',
  '/assets/a.js': 'console.log("panal")',
  '/anuncios.json': '[]',
  '/piezas/abeja.webp': 'una abeja',
  '/sitemap.xml': '<lastmod>2026-12-25</lastmod>',
  '/.well-known/security.txt': 'Contact: mailto:support@panal.lat\nExpires: 2027-12-20T00:00:00Z\n',
};
for (const [ruta, texto] of Object.entries(web)) poner(ruta, texto);
poner('/_headers', `# una nota: con dos puntos\n/*\n  Content-Security-Policy: ${CSP}\n  X-Frame-Options: DENY\n\n/assets/*\n  Cache-Control: immutable\n`);

let cambia = {};
let cabeceras = { 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY' };
const servidor = createServer((q, r) => {
  for (const [k, v] of Object.entries(cabeceras)) r.setHeader(k, v);
  const c = cambia[q.url];
  if (c === null) return q.socket.destroy();
  if (typeof c === 'number') return r.writeHead(c, { location: 'https://otra.example/' }).end();
  r.end(c ?? web[q.url] ?? web[q.url.startsWith('/trato/') ? '/vista-previa/trato.html' : '/index.html']);
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${servidor.address().port}`;
const lista = huellasDe(dist);
const mira = async (cambios = {}, otras = cabeceras) => {
  const antes = cabeceras;
  cambia = cambios;
  cabeceras = otras;
  const males = await mirarWeb(lista, base);
  cambia = {};
  cabeceras = antes;
  return males;
};
const uno = (males, busca) => males.length === 1 && males[0].includes(busca);

console.log('\n── La lista ──');
check('entra lo que se ejecuta o se lee', '/assets/a.js' in lista.archivos && '/anuncios.json' in lista.archivos && '/.well-known/security.txt' in lista.archivos);
check('y las pantallas, que son la misma página', lista.archivos['/'] === lista.archivos['/dashboard']);
check('las fotos, el mapa con fecha y `_headers`, no', !['/piezas/abeja.webp', '/sitemap.xml', '/_headers', '/index.html'].some((x) => x in lista.archivos), Object.keys(lista.archivos).join());
check('las cabeceras son las de todas las páginas, no las de una carpeta', JSON.stringify(cabecerasDe('/*\n  A: b: c\n/x/*\n  D: e')) === '{"a":"b: c"}');

check('y la de los tratos, que es otra', lista.archivos[`/trato/${'0'.repeat(32)}`] !== undefined && lista.archivos[`/trato/${'0'.repeat(32)}`] !== lista.archivos['/']);
rmSync(join(dist, 'vista-previa'), { recursive: true });
check('una versión de antes, sin esa página, se mira igual', !Object.keys(huellasDe(dist).archivos).some((x) => x.startsWith('/trato/')) && Object.keys(huellasDe(dist).archivos).length === Object.keys(lista.archivos).length - 1);

console.log('\n── La web ──');
check('igual, no dice nada', (await mira()).length === 0, (await mira()).join());
check('un archivo cambiado', uno(await mira({ '/assets/a.js': 'console.log("otra cosa")' }), '/assets/a.js: no es'));
check('un archivo que falta (sale la página, con un 200)', uno(await mira({ '/assets/a.js': web['/index.html'] }), '/assets/a.js: no es'));
check('una sola pantalla cambiada', uno(await mira({ '/dashboard': '<!doctype html>conecta tu wallet' }), '/dashboard: no es'));
check('la página de los tratos cambiada', uno(await mira({ [`/trato/${'0'.repeat(32)}`]: '<!doctype html>escribe tus 12 palabras' }), '/trato/'));
check('sin la política de seguridad', uno(await mira({}, { 'X-Frame-Options': 'DENY' }), 'content-security-policy'));
check('con la política aflojada', uno(await mira({}, { 'Content-Security-Policy': `${CSP} https:`, 'X-Frame-Options': 'DENY' }), 'content-security-policy'));
check('una redirección a otra web', uno(await mira({ '/tratos': 302 }), '/tratos: contesta 302'));
check('una conexión que se corta', uno(await mira({ '/app': null }), '/app: no contesta'));
check('`security.txt` de otro día vale', (await mira({ '/.well-known/security.txt': web['/.well-known/security.txt'].replace('2027-12-20', '2028-01-02') })).length === 0);
check('con otro correo, no', uno(await mira({ '/.well-known/security.txt': web['/.well-known/security.txt'].replace('support@', 'soporte@') }), 'security.txt: no es'));

console.log('\n── El dominio ──');
check('los de siempre, en cualquier orden', (await mirarDominio(async () => [...NOMBRES].reverse().map((n) => n.toUpperCase()))).length === 0);
check('otros servidores', uno(await mirarDominio(async () => ['ns1.otro.example', 'ns2.otro.example']), 'ns1.otro.example'));
check('uno de más', (await mirarDominio(async () => [...NOMBRES, 'ns3.otro.example'])).length === 1);
check('sin respuesta', (await mirarDominio(async () => Promise.reject(Object.assign(new Error('x'), { code: 'ESERVFAIL' })))).length === 1);

console.log('\n── La app que se descarga ──');
{
  const sha = (x) => createHash('sha256').update(x).digest('hex');
  const release = (digest) => JSON.stringify({ assets: [{ name: 'panal-apk-v2.71.0.apk', digest }] });
  const bien = { '/panal.apk': 'la app', '/ultima.json': JSON.stringify({ sha256: sha('la app') }), '/ultima': release(`sha256:${sha('la app')}`) };
  const app = async (cambios) => {
    cambia = { ...bien, ...cambios };
    const males = await mirarApp(base, `${base}/ultima`);
    cambia = {};
    return males;
  };
  check('la misma en los tres sitios', (await app({})).length === 0);
  check('otra en la descarga', (await app({ '/panal.apk': 'otra app' })).length === 2);
  check('otra, y su ficha cambiada a juego', uno(await app({ '/panal.apk': 'otra app', '/ultima.json': JSON.stringify({ sha256: sha('otra app') }) }), 'última de GitHub'));
  check('GitHub sin contestar no se da por bueno', (await app({ '/ultima': 'nada' })).length === 1);
}

servidor.close();
rmSync(dist, { recursive: true, force: true });
if (fallos) {
  console.error(`\n${fallos} prueba(s) del vigilante fallaron`);
  process.exit(1);
}
console.log('\nEl vigilante, bien.');
