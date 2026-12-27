/**
 * Los avisos y los botones que llevan a un encargo (src/lib/rutasDelPanel.ts y
 * components/campana/describir.ts): que lleven a ese encargo y a lo que dicen, y
 * que de la dirección no entre nada más.
 *
 *     npx tsx scripts/test-rutas-del-panel.ts
 */
import { readFileSync } from 'node:fs';
import { describir } from '../src/components/campana/describir';
import type { AvisoDeCampana, EncargoDeIndice } from '../src/lib/campana';
import { encargoDelPanel, rutaDelEncargo, type QueVer } from '../src/lib/rutasDelPanel';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detalle ? '' : `: ${detalle}`}`);
  if (!ok) fallos++;
}
const leer = (ruta: string) => encargoDelPanel(new URL(`https://panal.lat${ruta}`).searchParams);

console.log('\n── De ida y vuelta ──');
for (const ver of [undefined, 'entrega', 'conversacion', 'aceptar', 'entregar'] as (QueVer | undefined)[]) {
  const p = leer(rutaDelEncargo(1_000_000_021n, ver));
  check(ver ?? 'el encargo solo', p?.id === 1_000_000_021n && p.ver === (ver ?? null));
}
check('nada más: ni letras, ni un número imposible, ni algo que firme', [
  '/dashboard', '/dashboard?encargo=', '/dashboard?encargo=1x', '/dashboard?encargo=-1', `/dashboard?encargo=${'9'.repeat(21)}`,
].every((r) => leer(r) === null) && leer('/dashboard?encargo=7&ver=aprobar')?.ver === null);

console.log('\n── Los avisos de la web ──');
const YO = `0x${'a'.repeat(40)}`;
const OTRA = `0x${'1'.repeat(40)}`;
const encargo = { id: '1000000021', cliente: YO, trabajador: OTRA, importe: 35_000_000n, moneda: 'USDC' } as unknown as EncargoDeIndice;
const c = { nombreDe: () => 'Beto', revisarHasta: () => null };
const t = (k: string) => k;
const de = (a: object) => describir({ id: 'x', clase: 'dinero', cuando: 0, otra: OTRA, ...a } as unknown as AvisoDeCampana, t, 'es', c);
const entregado = de({ tipo: 'encargo', rol: 'cliente', motivo: 'entregado', encargo });
check('«Ver la entrega» abre la entrega', entregado.boton === 'campana.boton.entrega' && leer(entregado.ruta)?.ver === 'entrega', entregado.ruta);
const mensaje = de({ tipo: 'mensaje', rol: 'cliente', encargo: '1000000021' });
check('«Leer el mensaje» abre la conversación', mensaje.boton === 'campana.boton.mensaje' && leer(mensaje.ruta)?.ver === 'conversacion', mensaje.ruta);
const nuevo = de({ tipo: 'encargo', rol: 'trabajador', motivo: 'encargo', encargo });
check('«Ver el encargo» lleva a ese encargo', nuevo.boton === 'campana.boton.encargo' && leer(nuevo.ruta)?.id === 1_000_000_021n, nuevo.ruta);
check('lo cobrado, a donde se retira', de({ tipo: 'encargo', rol: 'trabajador', motivo: 'cobrado', encargo }).ruta === '/dashboard#pagos');

console.log('\n── Los textos ──');
for (const l of ['ar', 'bn', 'en', 'es', 'fr', 'hi', 'pt', 'ru', 'ur', 'zh']) {
  const T = JSON.parse(readFileSync(new URL(`../src/i18n/locales/${l}.json`, import.meta.url), 'utf8')) as { campana: { boton: Record<string, string> }; common: { back: string } };
  const b = T.campana.boton;
  check(`${l}: cada botón con su palabra`, new Set(Object.values(b)).size === 5 && !!T.common.back, JSON.stringify(b));
}

console.log(fallos ? `\n${fallos} fallos` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
