/**
 * El correo a soporte (src/lib/soporte.ts): que el enlace diga lo que tiene que
 * decir en cualquier idioma, y que de la dirección de la página solo salga un
 * número de encargo.
 *
 *     npx tsx scripts/test-soporte.ts
 */
import { readFileSync } from 'node:fs';
import { etiquetaTarea } from '../src/lib/escrow';
import { CORREO_SOPORTE, ayudaPara, correoASoporte, encargoPedido } from '../src/lib/soporte';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos++;
}
/** Lo que lee un programa de correo. */
function leer(enlace: string): { para: string; asunto: string; texto: string; campos: string[] } {
  const u = new URL(enlace);
  const q = new URLSearchParams(u.search.replace(/\+/g, '%2B'));
  return { para: u.pathname, asunto: q.get('subject') ?? '', texto: q.get('body') ?? '', campos: [...q.keys()] };
}

console.log('\n── El enlace ──');
const v3 = leer(correoASoporte({ asunto: `Ayuda con el encargo ${etiquetaTarea(1_000_000_005n)}`, pie: 'Panal · Android · Versión 2.70.0' }));
check('va a soporte', v3.para === CORREO_SOPORTE, v3.para);
check('la almohadilla del número no corta el asunto', v3.asunto === 'Ayuda con el encargo #5 · V3', v3.asunto);
check('la versión va al final, en su línea', v3.texto === '\r\n\r\n—\r\nPanal · Android · Versión 2.70.0');
check('sin versión no hay texto', leer(correoASoporte({ asunto: 'x' })).campos.join() === 'subject');
const raro = leer(correoASoporte({ asunto: 'a&bcc=otro@x.com?cc=b+c' }));
check('un asunto raro no añade destinatarios', raro.campos.join() === 'subject' && raro.asunto === 'a&bcc=otro@x.com?cc=b+c', raro.campos.join());
for (const l of ['ar', 'bn', 'en', 'es', 'fr', 'hi', 'pt', 'ru', 'ur', 'zh']) {
  const T = JSON.parse(readFileSync(new URL(`../src/i18n/locales/${l}.json`, import.meta.url), 'utf8')) as { ayuda: { asuntoEncargo: string } };
  const asunto = T.ayuda.asuntoEncargo.replace('{{n}}', etiquetaTarea(12n));
  check(`${l}: el asunto llega entero y con el número`, leer(correoASoporte({ asunto })).asunto === asunto && asunto.includes('#12'), asunto);
}

console.log('\n── El encargo de la dirección ──');
const ida = (id: bigint) => encargoPedido(new URL(`https://panal.lat${ayudaPara(id)}`).hash) === id;
check('el enlace de un encargo se lee igual', ida(12n) && ida(1_000_000_005n) && ida(2_000_000_001n));
check('el número va detrás de la #: no llega al servidor', new URL(`https://panal.lat${ayudaPara(12n)}`).pathname === '/ayuda' && !new URL(`https://panal.lat${ayudaPara(12n)}`).search);
for (const malo of ['', '#', '#encargo=', '#encargo=-1', '#encargo=1e9', '#encargo=12%20llama%20al%20555', '#encargo=12&x=1', '#encargo=12\n', `#encargo=${'9'.repeat(16)}`, '#encargo=١٢', '#otra=12']) {
  check(`se descarta ${JSON.stringify(malo)}`, encargoPedido(malo) === null);
}

console.log(fallos ? `\n❌ ${fallos} fallos` : '\n✅ Todo bien');
process.exit(fallos ? 1 : 0);
