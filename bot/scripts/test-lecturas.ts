/**
 * Lo que un desconocido puede gastar del nodo: casi nada. Y que a un cliente de
 * verdad no se le note.
 *
 *     npx tsx scripts/test-lecturas.ts
 *
 * Con un reloj de mentira, para probar minutos en un momento.
 */

import { readFileSync } from 'node:fs';
import { Cubo, DemasiadasLecturas, Lecturas, type Familia } from '../src/lecturas.js';

let fallos = 0;
const check = (que: string, bien: boolean, detalle = ''): void => {
  if (!bien) fallos++;
  console.log(`${bien ? '✅' : '❌'} ${que}${bien ? '' : ` — ${detalle}`}`);
};
const CERO = `0x${'0'.repeat(40)}`;
const dir = (n: number | bigint): string => `0x${(BigInt(n) + 1n).toString(16).padStart(40, '0')}`;
const V3 = 1_000_000_000n;

function mundo(cuantas = 25n) {
  let t = 1_000_000;
  const w = {
    hay: cuantas,
    leidas: 0,
    contadas: 0,
    estado: 0,
    sinWorker: false,
    /** Lo que tarda el nodo en ver una tarea nueva: cuántas lecturas del contador la esconden. */
    retraso: 0,
    pasa: (ms: number) => void (t += ms),
    ahora: () => t,
  };
  const l = new Lecturas<{ client: string; worker: string; status: number }>({
    ahora: () => t,
    dormir: async (ms) => void (t += ms),
    familiaDe: (id) => (id < V3 ? { nombre: 'v2', primero: 0n } : id < 2n * V3 ? { nombre: 'v3', primero: V3 } : null),
    cuantas: async (f: Familia) => {
      w.contadas++;
      await Promise.resolve();
      return f.nombre === 'v2' ? 10n : w.retraso-- > 0 ? w.hay - 1n : w.hay;
    },
    leer: async (id) => {
      w.leidas++;
      await Promise.resolve();
      return { client: dir(id), worker: w.sinWorker ? CERO : dir(7n), status: w.estado };
    },
  });
  return { w, l };
}

console.log('\n── Lo inventado ──');
{
  const { w, l } = mundo();
  const r = await Promise.all(Array.from({ length: 1000 }, (_, i) => l.duenosDe(V3 + 900_000_000n + BigInt(i))));
  check('1.000 números inventados a la vez: ninguno existe', r.every((x) => x === null));
  check('  con dos lecturas en total, y ninguna tarea', w.contadas <= 2 && w.leidas === 0, `${w.contadas} y ${w.leidas}`);
  const antes = w.contadas;
  // Diez minutos seguidos, con los números que más cuesta descartar: los siguientes.
  const hasta = w.ahora() + 600_000;
  let pedidas = 0;
  while (w.ahora() < hasta) {
    await Promise.all(Array.from({ length: 50 }, (_, i) => l.duenosDe(V3 + w.hay + BigInt(i % 40))));
    pedidas += 50;
    w.pasa(20);
  }
  check(`diez minutos probando los siguientes: unas pocas lecturas por minuto (${pedidas} peticiones, ${w.contadas - antes} lecturas)`, w.contadas - antes < 150 && w.leidas === 0, String(w.contadas - antes));
  check('un número de ningún contrato, ni se mira', (await l.duenosDe(5n * V3)) === null && (await l.existe(-1n)) === false);
}
{
  const { w, l } = mundo(200n);
  for (let k = 0; k < 20; k++) {
    await Promise.all(Array.from({ length: 200 }, (_, i) => l.duenosDe(V3 + BigInt(i)).catch(() => null)));
    w.pasa(1000);
  }
  check('4.000 peticiones por las 200 tareas que hay: una lectura de cada una', w.leidas === 200, String(w.leidas));
}

console.log('\n── Un cliente de verdad ──');
{
  const { w, l } = mundo();
  check('su tarea sale con su dueño', (await l.duenosDe(V3 + 24n))?.client === dir(V3 + 24n));
  w.hay = 26n;
  w.pasa(30_000);
  const t0 = w.ahora();
  check('una recién creada se encuentra a la primera', (await l.duenosDe(V3 + 25n))?.client === dir(V3 + 25n));
  w.hay = 27n;
  w.retraso = 1;
  w.pasa(30_000);
  const t1 = w.ahora();
  check('  y si el nodo va un bloque por detrás, a la segunda, en menos de un segundo', (await l.duenosDe(V3 + 26n)) !== null && w.ahora() - t1 < 1_000 && t1 > t0, `${w.ahora() - t1} ms`);
  w.estado = 1;
  check('su estado se lee cada vez', (await l.fresca(V3 + 26n)).status === 1);
  w.estado = 2;
  check('  y ve el cambio en el acto', (await l.fresca(V3 + 26n)).status === 2);
  const antes = w.leidas;
  await Promise.all(Array.from({ length: 30 }, () => l.fresca(V3 + 26n)));
  check('treinta a la vez son una lectura', w.leidas === antes + 1, String(w.leidas - antes));
}
{
  const { w, l } = mundo();
  w.sinWorker = true;
  check('un encargo sin nadie todavía se vuelve a mirar', (await l.duenosDe(V3))?.worker === CERO);
  w.sinWorker = false;
  check('  hasta que alguien lo coge', (await l.duenosDe(V3))?.worker === dir(7n));
}

console.log('\n── El tope ──');
{
  const { w, l } = mundo();
  await l.fresca(V3);
  w.estado = 9;
  for (let i = 0; i < 500; i++) await l.fresca(V3);
  check('500 seguidas a una tarea: una docena de lecturas y lo último que se supo', w.leidas <= 13 && (await l.fresca(V3)).status === 9, String(w.leidas));
  w.pasa(5_000);
  w.estado = 10;
  check('  y en unos segundos vuelve a leerse', (await l.fresca(V3)).status === 10);
}
{
  const { w, l } = mundo(5_000n);
  const r = await Promise.allSettled(Array.from({ length: 3_000 }, (_, i) => l.fresca(V3 + BigInt(i))));
  const malas = r.filter((x) => x.status === 'rejected' && x.reason instanceof DemasiadasLecturas).length;
  check('3.000 tareas distintas de golpe: 120 lecturas, y las demás que vuelvan luego', w.leidas === 120 && malas === 2_880, `${w.leidas} y ${malas}`);
  w.pasa(10_000);
  check('  y al rato ya caben otras', (await Promise.allSettled(Array.from({ length: 50 }, (_, i) => l.fresca(V3 + 4_000n + BigInt(i))))).every((x) => x.status === 'fulfilled'));
}
{
  const { l } = mundo();
  const roto = new Lecturas({ leer: async () => Promise.reject(new Error('nodo caído')), cuantas: async () => 5n, familiaDe: () => ({ nombre: 'a', primero: 0n }) });
  check('si el nodo falla, se dice y no se recuerda', (await roto.duenosDe(1n).catch((e: Error) => e.message)) === 'nodo caído' && (await roto.duenosDe(1n).catch((e: Error) => e.message)) === 'nodo caído' && !!l);
}

{
  let t = 0;
  const c = new Cubo(3, 1, () => t);
  const tres = [c.tomar(), c.tomar(), c.tomar(), c.tomar()].join();
  t = 1_000;
  check('el cubo suelto: tres de golpe y luego una por segundo', tres === 'true,true,true,false' && c.tomar() && !c.tomar());
}

{
  // El MCP consulta y no espera: con lo que se sabe desde hace un momento.
  let t = 1_000_000;
  let contadas = 0;
  let hay = 5n;
  const l = new Lecturas({ esperar: false, ahora: () => t, dormir: async () => check('no duerme nunca', false), familiaDe: () => ({ nombre: 'a', primero: 0n }), cuantas: async () => (contadas++, hay), leer: async (id) => ({ client: dir(id), worker: dir(1) }) });
  const r = await Promise.all(Array.from({ length: 50 }, (_, i) => l.existe(5n + BigInt(i))));
  check('sin esperar: 50 inventadas a la vez, una lectura', r.every((x) => !x) && contadas === 1 && l.ultimaCuenta('a') === 5n, `${contadas}`);
  hay = 6n;
  t += 900;
  check('  y una nueva se ve en cuanto pasa un momento', (await l.existe(5n)) && contadas === 2, `${contadas}`);
}

console.log('\n── Las dos copias ──');
check('la del buzón y la del SDK son la misma', readFileSync('src/lecturas.ts', 'utf8') === readFileSync('../sdk/src/lecturas.ts', 'utf8'));

console.log(fallos ? `\n❌ ${fallos} comprobación(es) fallaron\n` : '\n✅ Lo inventado casi no cuesta, y a un cliente no se le nota\n');
process.exit(fallos ? 1 : 0);
