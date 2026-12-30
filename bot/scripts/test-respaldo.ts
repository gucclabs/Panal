/**
 * La copia de seguridad: que entre todo, que no se pueda leer sin la contraseña y
 * que se recupere igual.
 *
 *     npx tsx scripts/test-respaldo.ts
 *
 * Con carpetas y un R2 de mentira; el gpg y el tar son los de verdad.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { almacenR2 } from '../src/r2.js';
import { hacer, leerEnv, loQueEntra, nombresDe, recuperar, type Sitios } from '../src/respaldo.js';
import { arrancarS3DePrueba } from './s3-de-prueba.js';

let fallos = 0;
const check = (que: string, bien: boolean, detalle = ''): void => {
  if (!bien) fallos++;
  console.log(`${bien ? '✅' : '❌'} ${que}${bien ? '' : ` — ${detalle}`}`);
};
const raiz = mkdtempSync(join(tmpdir(), 'respaldo-prueba-'));
const pon = (f: string, t: string | Buffer): string => {
  mkdirSync(dirname(join(raiz, f)), { recursive: true });
  writeFileSync(join(raiz, f), t);
  return join(raiz, f);
};
const falla = (p: Promise<unknown>): Promise<string> => p.then(() => 'no falló', (e: Error) => e.message);

const s3 = await arrancarS3DePrueba();
const almacen = almacenR2(s3.cfg);
try {
  // Como en la máquina: cada servicio con su carpeta y su .env.
  pon('buzon/.env', 'BUZON_DIR=./datos\nR2_ACCESS_KEY_ID="abc"\n# nota\nAGENT_PRIVATE_KEY=secreto-del-buzon\n');
  pon('buzon/datos/0xaa/12.json', '{"encargo":"hola"}');
  pon('buzon/datos/claves/0xbb.json', '{"clave":"publica"}');
  pon('buzon/datos/0xaa/foto.bin', randomBytes(20 * 1024 * 1024));
  pon('bot/.env', 'AGENT_PRIVATE_KEY=secreto-de-lex\n');
  pon('bot/data/tareas.json', '[1,2]');
  pon('bot/data/index/events.jsonl', '{"a":1}\n');
  const s: Sitios = { bot: join(raiz, 'bot'), porMaquina: pon('pm2.json', JSON.stringify({ 'panal-buzon': { cwd: join(raiz, 'buzon'), env: { DOTENV_CONFIG_PATH: join(raiz, 'buzon/.env') } } })), contrasena: pon('pass', 'una contraseña larga\n'), hecha: join(raiz, 'estado/respaldo.ok') };

  console.log('\n── Qué entra ──');
  const { rutas, faltan, env } = loQueEntra(s);
  check('el buzón, lo del bot, los dos .env y cómo corre cada uno', JSON.stringify(rutas) === JSON.stringify([join(raiz, 'bot/.env'), join(raiz, 'bot/data'), join(raiz, 'buzon/.env'), join(raiz, 'buzon/datos'), join(raiz, 'pm2.json')]), rutas.join(' '));
  check('el índice, que está dentro de lo del bot, una vez', !rutas.some((r) => r.endsWith('/index')) && faltan.length === 0);
  check('las claves de R2 salen del .env del buzón', env.R2_ACCESS_KEY_ID === 'abc' && leerEnv(join(raiz, 'no-existe')).A === undefined);
  check('los nombres rotan: por día y el 1 también por mes', nombresDe(new Date('2026-12-30T04:17:00Z')).join() === 'respaldo/miercoles.tar.gz.gpg' && nombresDe(new Date('2027-01-01T04:17:00Z')).join() === 'respaldo/viernes.tar.gz.gpg,respaldo/mes-01.tar.gz.gpg');

  console.log('\n── La copia ──');
  const r = await hacer({ sitios: s, almacen, ahora: new Date('2027-01-01T04:17:00Z') });
  check('sube las dos, en partes', r.nombres.length === 2 && s3.objetos.size === 2 && r.bytes > 16 * 1024 * 1024, `${s3.objetos.size} objetos, ${r.bytes} bytes`);
  const subida = [...s3.objetos.values()][0]!;
  check('en R2 no hay nada legible', !['secreto-de-lex', 'secreto-del-buzon', 'encargo', 'BUZON_DIR', 'contraseña'].some((x) => subida.includes(x)));
  check('deja dicho cuándo fue la última', readFileSync(s.hecha, 'utf8').includes(`${r.archivos} archivos`));

  console.log('\n── Recuperarla ──');
  const alli = join(raiz, 'recuperada');
  const n = await recuperar('viernes', alli, 'una contraseña larga', almacen);
  const igual = ['buzon/.env', 'buzon/datos/0xaa/12.json', 'buzon/datos/0xaa/foto.bin', 'bot/.env', 'bot/data/index/events.jsonl', 'pm2.json'].filter((f) => !existsSync(join(alli, raiz, f)) || !readFileSync(join(alli, raiz, f)).equals(readFileSync(join(raiz, f))));
  check(`salen los ${n} archivos, iguales`, n === r.archivos && igual.length === 0, `${n} de ${r.archivos}, distintos: ${igual.join(' ')}`);
  check('la carpeta solo la ve quien la recupera', (statSync(alli).mode & 0o077) === 0);
  check('no pisa una carpeta con cosas', (await falla(recuperar('viernes', alli, 'una contraseña larga', almacen))).includes('no está vacía'));
  check('con otra contraseña no se abre', (await falla(recuperar('viernes', join(raiz, 'mal'), 'otra contraseña más', almacen))).includes('gpg salió con'));
  check('una copia que no hay, lo dice', (await falla(recuperar('martes', join(raiz, 'mal2'), 'x', almacen))).includes('no hay ninguna copia'));

  console.log('\n── Cuando algo va mal ──');
  rmSync(s.hecha);
  const roto = { ...almacen, tamano: async () => 5 };
  check('si a R2 no llega entera, falla y no se da por hecha', (await falla(hacer({ sitios: s, almacen: roto }))).includes('en R2 hay 5 bytes') && !existsSync(s.hecha));
  check('sin contraseña no hace nada', (await falla(hacer({ sitios: { ...s, contrasena: join(raiz, 'nada') }, almacen }))).includes('falta la contraseña'));
  check('sin las claves de R2, lo dice', (await falla(hacer({ sitios: s }))).includes('no tiene las claves de R2'));
} finally {
  await s3.cerrar();
  rmSync(raiz, { recursive: true, force: true });
}
console.log(fallos ? `\n❌ ${fallos} comprobación(es) fallaron\n` : '\n✅ La copia se hace, no se lee y se recupera\n');
process.exit(fallos ? 1 : 0);
