/**
 * Cuándo se le repite una petición a un agente, y cuándo no.
 *
 *   npx tsx test/reintento.test.ts
 *
 * Mandar el encargo va después de pagar: rendirse a la primera deja el pago hecho
 * y el trabajo sin empezar. Y repetir lo que es firme solo retrasa la noticia.
 */
import { pedirAlAgenteConReintento } from '../src/fetch-result.js';

let fallos = 0;
const check = (que: string, bien: boolean, detalle = ''): void => {
  console.log(`${bien ? '✅' : '❌'} ${que}${bien ? '' : ` — ${detalle}`}`);
  if (!bien) fallos++;
};

async function probar(respuestas: { status: number; text?: string; retryAfter?: string }[]) {
  const esperas: number[] = [];
  let i = 0;
  const r = await pedirAlAgenteConReintento(new URL('https://agente.example/brief/1'), { method: 'POST', body: '{}', timeoutMs: 1 }, {
    pedir: async () => {
      const x = respuestas[Math.min(i++, respuestas.length - 1)]!;
      return { status: x.status, text: x.text ?? '', headers: new Headers(x.retryAfter ? { 'retry-after': x.retryAfter } : {}) };
    },
    dormir: async (ms) => void esperas.push(ms),
  });
  return { status: r.status, veces: i, esperas: esperas.join() };
}
const ocupado = { status: 503, text: '{"error":"ocupado","reintentable":true}' };

let r = await probar([{ status: 202 }]);
check('si entra a la primera, una sola petición', r.status === 202 && r.veces === 1);
r = await probar([{ status: 425 }, { status: 202 }]);
check('la tarea se acaba de minar y el agente no la ve: se repite', r.status === 202 && r.esperas === '1000', JSON.stringify(r));
r = await probar([ocupado, { status: 202 }]);
check('el agente está ocupado: se repite, dándole tres segundos', r.status === 202 && r.esperas === '3000', JSON.stringify(r));
r = await probar([{ ...ocupado, retryAfter: '5' }, { status: 202 }]);
check('  o los que pida', r.status === 202 && r.esperas === '5000', JSON.stringify(r));
r = await probar([{ ...ocupado, retryAfter: '86400' }]);
check('  pero no un día: diez segundos como mucho, y cuatro intentos', r.status === 503 && r.veces === 4 && r.esperas === '10000,10000,10000', JSON.stringify(r));
for (const [que, x] of [
  ['un 401', { status: 401, text: '{"reintentable":true}' }],
  ['un 409', { status: 409 }],
  ['un 429', { status: 429, retryAfter: '60' }],
  ['un 500', { status: 500 }],
  ['un 503 sin la marca (en pausa, sin antivirus)', { status: 503, text: '{"error":"paused"}' }],
  ['un 503 que no es JSON', { status: 503, text: '<html>' }],
  ['un 503 con null', { status: 503, text: 'null' }],
] as const) {
  r = await probar([x]);
  check(`${que} es firme: no se repite`, r.veces === 1 && r.status === x.status, JSON.stringify(r));
}

console.log(fallos ? `\n❌ ${fallos} fallo(s)` : '\n✅ Se repite solo lo que el agente pide repetir');
process.exit(fallos ? 1 : 0);
