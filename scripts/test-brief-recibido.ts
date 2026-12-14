/**
 * Prueba hermética: qué encargos constan como recibidos por el agente
 * (src/lib/briefRecibido.ts) y qué reenvía la tarjeta del chat.
 *
 *   pnpm exec tsx scripts/test-brief-recibido.ts
 *
 * Lo que se lee del almacén decide si la tarjeta del chat ofrece reenviar el
 * encargo. El almacén lo puede tocar cualquiera con el navegador abierto, así
 * que aquí se le mete de todo: JSON roto, entradas con otra forma, claves
 * trucadas, `__proto__`, un almacén lleno o bloqueado. Nada de eso puede
 * romper la tarjeta ni hacer pasar por recibido lo que no se marcó.
 */
import { keccak256, toBytes } from 'viem';
import { briefRecibido, marcarBriefRecibido, type Almacen } from '../src/lib/briefRecibido';
import { siCuadra } from '../src/lib/ancladoParaPruebas';

let fallos = 0;
function comprobar(nombre: string, ok: boolean): void {
  if (ok) console.log(`  ✓ ${nombre}`);
  else {
    fallos += 1;
    console.error(`  ✗ ${nombre}`);
  }
}

const CLAVE = 'panal:briefRecibido:v1';

function almacenEnMemoria(inicial?: string): Almacen & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  if (inicial !== undefined) datos.set(CLAVE, inicial);
  return {
    datos,
    getItem: (c) => datos.get(c) ?? null,
    setItem: (c, v) => void datos.set(c, v),
  };
}

const H1 = keccak256(toBytes('Resume este audio en español'));
const H2 = keccak256(toBytes('Otro encargo distinto'));

console.log('Marcar y leer');
{
  const a = almacenEnMemoria();
  comprobar('sin marcar no consta', !briefRecibido(1000000009n, H1, a));
  marcarBriefRecibido(1000000009n, H1, 1_000, a);
  comprobar('marcado, consta', briefRecibido(1000000009n, H1, a));
  comprobar('el número como texto también', briefRecibido('1000000009', H1, a));
  comprobar('la huella en mayúsculas también', briefRecibido('1000000009', H1.toUpperCase().replace('0X', '0x'), a));
  comprobar('otro número con la misma huella no consta', !briefRecibido(1000000010n, H1, a));
  comprobar('el mismo número con otra huella no consta', !briefRecibido(1000000009n, H2, a));
  comprobar('sin huella no consta', !briefRecibido(1000000009n, null, a) && !briefRecibido(1000000009n, undefined, a));
  comprobar('lo guardado no lleva texto ni firma', !(a.datos.get(CLAVE) ?? '').includes('Resume'));
}

console.log('Entradas que no se aceptan');
{
  const a = almacenEnMemoria();
  marcarBriefRecibido(-1n, H1, 1, a);
  marcarBriefRecibido('12a', H1, 1, a);
  marcarBriefRecibido('', H1, 1, a);
  marcarBriefRecibido('5', '0x1234', 1, a);
  marcarBriefRecibido('5', 'no es una huella', 1, a);
  marcarBriefRecibido('5', `${H1}:extra`, 1, a);
  comprobar('nada inválido llega a escribirse', !a.datos.has(CLAVE));
}

console.log('Almacén manipulado o roto');
{
  const roto = almacenEnMemoria('{esto no es json');
  comprobar('JSON roto: no consta y no lanza', !briefRecibido(7n, H1, roto));
  marcarBriefRecibido(7n, H1, 5, roto);
  comprobar('y al marcar se repara', briefRecibido(7n, H1, roto));

  const objeto = almacenEnMemoria(JSON.stringify({ [`7:${H1}`]: 5 }));
  comprobar('un objeto en vez de lista no cuenta', !briefRecibido(7n, H1, objeto));

  const trucado = almacenEnMemoria(
    JSON.stringify([
      [`7:${H1}`, 'ayer'], // fecha que no es número
      [`8:${H1}`, Number.NaN], // se guarda como null
      [`9:${H1}`, -3], // negativa
      [`10:${H1}`, 0],
      [`11:${H1.toUpperCase()}`, 5], // clave sin normalizar
      [`12:${H1}:13`, 5], // dos puntos de más
      ['__proto__', 5],
      [`constructor:${H1}`, 5],
      [`14:${H1}`], // falta la fecha
      `15:${H1}`, // no es un par
      null,
      [`16:${H1}`, 5, 'de más'],
    ]),
  );
  for (const id of ['7', '8', '9', '10', '11', '12', '14', '15', '16']) {
    comprobar(`entrada trucada ${id}: no consta`, !briefRecibido(id, H1, trucado));
  }
  comprobar('__proto__ no contamina los objetos', ({} as Record<string, unknown>)['5'] === undefined);
  comprobar('nada se coló en Object.prototype', Object.keys(Object.prototype).length === 0);

  const enorme = almacenEnMemoria(JSON.stringify(Array.from({ length: 5000 }, (_, i) => [`${i}:${H1}`, 1])));
  comprobar('de una lista enorme solo cuentan las últimas 200', briefRecibido(4999n, H1, enorme) && !briefRecibido(4799n, H1, enorme));
}

console.log('Almacén lleno, bloqueado o ausente');
{
  const lleno: Almacen = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  let lanzo = false;
  try {
    marcarBriefRecibido(1n, H1, 1, lleno);
  } catch {
    lanzo = true;
  }
  comprobar('lleno: marcar no lanza', !lanzo);

  const bloqueado: Almacen = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
  };
  lanzo = false;
  let consta = true;
  try {
    consta = briefRecibido(1n, H1, bloqueado);
  } catch {
    lanzo = true;
  }
  comprobar('bloqueado: leer no lanza y no consta', !lanzo && !consta);
  comprobar('sin almacén: no consta', !briefRecibido(1n, H1, null));
  // Node no tiene localStorage: con el almacén por defecto tampoco lanza.
  comprobar('sin localStorage: no consta', !briefRecibido(1n, H1));
  marcarBriefRecibido(1n, H1);
}

console.log('Tope de entradas');
{
  const a = almacenEnMemoria();
  for (let i = 0; i < 250; i++) marcarBriefRecibido(BigInt(i), H1, i + 1, a);
  comprobar('quedan las 200 últimas', briefRecibido(249n, H1, a) && briefRecibido(50n, H1, a) && !briefRecibido(49n, H1, a));
  marcarBriefRecibido(50n, H1, 999, a);
  marcarBriefRecibido(250n, H1, 1000, a);
  comprobar('volver a marcar una la pasa al final', briefRecibido(50n, H1, a) && !briefRecibido(51n, H1, a));
  comprobar('el almacén nunca pasa de 200', (JSON.parse(a.datos.get(CLAVE) ?? '[]') as unknown[]).length === 200);
}

console.log('Qué reenvía la tarjeta del chat');
{
  // Lo mismo que hace la tarjeta: siCuadra(sobre ?? texto, taskHash).
  const aReenviar = (sobreGuardado: string | null, textoGuardado: string, huella: string) =>
    siCuadra(sobreGuardado ?? textoGuardado, huella);
  const texto = 'Traduce esto al aymara';
  const sobre = 'panal-sobre:v1:...cifrado...';
  const huellaDelTexto = keccak256(toBytes(texto));
  const huellaDelSobre = keccak256(toBytes(sobre));
  comprobar('en claro: reenvía el texto', aReenviar(null, texto, huellaDelTexto) === texto);
  comprobar('cifrado con su sobre: reenvía el sobre', aReenviar(sobre, texto, huellaDelSobre) === sobre);
  comprobar('cifrado sin sobre: no ofrece firmar nada', aReenviar(null, texto, huellaDelSobre) === null);
  comprobar('un texto cambiado: no ofrece firmar nada', siCuadra(`${texto} `, huellaDelTexto) === null);
  comprobar('sin huella anclada: no ofrece firmar nada', siCuadra(texto, `0x${'0'.repeat(64)}`) === null);
}

if (fallos > 0) {
  console.error(`\n❌ ${fallos} comprobación(es) fallaron`);
  process.exit(1);
}
console.log('\n✅ Todas las comprobaciones de «recibido» pasaron');
