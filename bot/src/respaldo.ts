/**
 * Panal — la copia de seguridad de esta máquina.
 *
 *     npx tsx src/respaldo.ts configurar              pide la contraseña, hace la primera y la deja cada noche
 *     npx tsx src/respaldo.ts hacer                   una copia ahora
 *     npx tsx src/respaldo.ts ver                     qué entra y qué copias hay
 *     npx tsx src/respaldo.ts recuperar <copia> <carpeta>   la baja y la abre en una carpeta vacía
 *
 * QUÉ ENTRA. Lo que no se puede rehacer si se pierde el disco: el buzón
 * (encargos, entregas, conversaciones, tratos y claves de cifrado publicadas), lo
 * que guarda el bot y los `.env` de cada servicio, que llevan la clave de su
 * wallet. También el índice, que se podría rehacer, pero en horas.
 *
 * CÓMO SALE. Se cifra AQUÍ con gpg (AES-256) antes de ir a R2: ni Cloudflare ni
 * quien entre en su cuenta pueden abrirla. Se descifra y se cuenta antes de
 * subirla; una copia que nadie ha abierto nunca no es una copia. LA CONTRASEÑA
 * hay que apuntarla fuera de esta máquina: si se pierde el disco, la de aquí se
 * va con él.
 *
 * CUÁNTAS. Una por día de la semana y otra por mes, siempre con el mismo nombre:
 * la nueva pisa a la de hace una semana o un año, y no hay nada que borrar.
 */

import { spawn } from 'node:child_process';
import { chmodSync, closeSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { almacenR2, configR2DelEntorno, type AlmacenGrande } from './r2.js';

const BOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PARTE = 16 * 1024 * 1024;
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

export interface Sitios {
  bot: string;
  porMaquina: string;
  contrasena: string;
  hecha: string;
}
export const SITIOS: Sitios = {
  bot: BOT,
  porMaquina: '/etc/panal/pm2.json',
  contrasena: '/root/.config/panal/respaldo.pass',
  /** Su fecha es la de la última copia buena: `avisos.mjs` la mira. */
  hecha: '/var/lib/panal-avisos/respaldo.ok',
};

/** Las variables de un `.env`, sin ejecutar nada. */
export function leerEnv(archivo: string): Record<string, string> {
  if (!existsSync(archivo)) return {};
  const out: Record<string, string> = {};
  for (const l of readFileSync(archivo, 'utf8').split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(l.trim());
    if (m) out[m[1]!] = m[2]!.trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

/** Qué entra en la copia y con qué se sube, según cómo corre cada servicio en esta máquina. */
export function loQueEntra(s: Sitios = SITIOS): { rutas: string[]; faltan: string[]; env: Record<string, string> } {
  let maquina: Record<string, { cwd?: string; env?: Record<string, string> }> = {};
  if (existsSync(s.porMaquina)) maquina = JSON.parse(readFileSync(s.porMaquina, 'utf8')) as typeof maquina;
  const rutas = new Set<string>();
  const faltan: string[] = [];
  let env: Record<string, string> = {};
  for (const [proceso, dir, porDefecto] of [
    ['panal-buzon', 'BUZON_DIR', './data/buzon'],
    ['panal-worker', 'STORE_DIR', './data'],
    ['panal-indexer', 'INDEX_DIR', './data/index'],
  ] as const) {
    const m = maquina[proceso] ?? {};
    const cwd = m.cwd ?? s.bot;
    const dotenv = resolve(cwd, m.env?.DOTENV_CONFIG_PATH ?? '.env');
    const suyo = { ...leerEnv(dotenv), ...m.env };
    if (existsSync(dotenv)) rutas.add(dotenv);
    const carpeta = resolve(cwd, suyo[dir] ?? porDefecto);
    if (existsSync(carpeta)) rutas.add(carpeta);
    else faltan.push(`${proceso}: ${carpeta}`);
    // Las de R2 son del buzón: es quien sube los archivos grandes.
    if (proceso === 'panal-buzon') env = suyo;
  }
  if (existsSync(s.porMaquina)) rutas.add(s.porMaquina);
  // Una carpeta dentro de otra que ya entra iría dos veces.
  const todas = [...rutas].sort();
  return { rutas: todas.filter((r) => !todas.some((o) => o !== r && r.startsWith(o + sep))), faltan, env };
}

export const nombresDe = (d: Date): string[] => [`respaldo/${DIAS[d.getUTCDay()]}.tar.gz.gpg`, ...(d.getUTCDate() === 1 ? [`respaldo/mes-${String(d.getUTCMonth() + 1).padStart(2, '0')}.tar.gz.gpg`] : [])];

/** Corre `a | b` y espera a las dos. La contraseña va por un descriptor: ni en `ps` ni en el disco. */
async function tuberia(a: [string, string[]], b: [string, string[]], contrasena: string, deCual: 0 | 1): Promise<void> {
  const conClave = (i: number): ['pipe' | 'ignore' | 'inherit', 'pipe' | 'ignore', 'pipe', 'pipe'] => [i ? 'pipe' : 'ignore', i ? 'ignore' : 'pipe', 'pipe', 'pipe'];
  const p = [a, b].map(([orden, args], i) => spawn(orden, args, { stdio: conClave(i) }));
  const errores = ['', ''];
  p.forEach((x, i) => x.stderr!.on('data', (t: Buffer) => (errores[i] = (errores[i]! + t.toString()).slice(-600))));
  const fin = p.map((x) => new Promise<number>((ok, mal) => x.on('error', mal).on('close', (c) => ok(c ?? 1))));
  const clave = p[deCual]!.stdio[3] as NodeJS.WritableStream;
  clave.on('error', () => {});
  clave.end(contrasena);
  (p[1 - deCual]!.stdio[3] as NodeJS.WritableStream).end();
  await pipeline(p[0]!.stdout!, p[1]!.stdin!).catch(() => {});
  const codigos = await Promise.all(fin);
  // tar sale con 1 si un archivo cambió mientras lo leía: es normal con el buzón en marcha.
  const orden = [a[0], b[0]];
  codigos.forEach((c, i) => {
    if (c !== 0 && !(orden[i] === 'tar' && c === 1)) throw new Error(`${orden[i]} salió con ${c}: ${errores[i]!.trim().split('\n').at(-1) ?? ''}`);
  });
}

const MB = (n: number): string => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const GPG = ['--batch', '--quiet', '--no-symkey-cache', '--pinentry-mode', 'loopback', '--passphrase-fd', '3'];

/** Cifra las rutas en `destino`. Dentro van desde la raíz, sin la barra: se recuperan en cualquier carpeta. */
export const cifrar = (rutas: string[], destino: string, contrasena: string): Promise<void> =>
  tuberia(
    ['tar', ['-czf', '-', '--warning=no-file-changed', '--warning=no-file-removed', '--ignore-failed-read', '-C', '/', ...rutas.map((r) => relative('/', r))]],
    ['gpg', [...GPG, '--yes', '--symmetric', '--cipher-algo', 'AES256', '--s2k-mode', '3', '--s2k-digest-algo', 'SHA512', '--s2k-count', '65011712', '-o', destino]],
    contrasena,
    1,
  );

export const descifrar = (archivo: string, carpeta: string, contrasena: string): Promise<void> =>
  tuberia(['gpg', [...GPG, '-d', archivo]], ['tar', ['-xzf', '-', '-C', carpeta]], contrasena, 0);

const archivosDe = (d: string): string[] => (statSync(d).isDirectory() ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : [d]);

async function subir(almacen: AlmacenGrande, archivo: string, clave: string): Promise<void> {
  const largo = statSync(archivo).size;
  const subida = await almacen.crearSubida(clave);
  const fd = openSync(archivo, 'r');
  try {
    const partes: { n: number; etag: string }[] = [];
    for (let desde = 0, n = 1; desde < largo; desde += PARTE, n++) {
      const trozo = Buffer.alloc(Math.min(PARTE, largo - desde));
      readSync(fd, trozo, 0, trozo.length, desde);
      const r = await fetch(almacen.urlDeParte(clave, subida, n, trozo.length, 900), { method: 'PUT', body: trozo, signal: AbortSignal.timeout(600_000) });
      const etag = r.headers.get('etag');
      if (!r.ok || !etag) throw new Error(`R2 no aceptó la parte ${n}: ${r.status}`);
      partes.push({ n, etag });
    }
    await almacen.completar(clave, subida, partes);
  } catch (e) {
    await almacen.abortar(clave, subida).catch(() => {});
    throw e;
  } finally {
    closeSync(fd);
  }
  const arriba = await almacen.tamano(clave);
  if (arriba !== largo) throw new Error(`en R2 hay ${arriba ?? 0} bytes y tendría que haber ${largo}`);
}

/** Hace la copia, la abre para comprobarla y la sube. Devuelve lo que se puede contar de ella. */
export async function hacer(o: { sitios?: Sitios; almacen?: AlmacenGrande; ahora?: Date } = {}): Promise<{ archivos: number; bytes: number; nombres: string[]; faltan: string[] }> {
  const s = o.sitios ?? SITIOS;
  if (!existsSync(s.contrasena)) throw new Error('falta la contraseña: npx tsx src/respaldo.ts configurar');
  const contrasena = readFileSync(s.contrasena, 'utf8').trim();
  const { rutas, faltan, env } = loQueEntra(s);
  const cfg = o.almacen ? null : configR2DelEntorno(env);
  if (!o.almacen && !cfg) throw new Error('el .env del buzón no tiene las claves de R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY)');
  const almacen = o.almacen ?? almacenR2(cfg!);
  // La copia y lo que sale al abrirla están un momento en el disco. Mejor no
  // hacerla que llenarlo: el buzón dejaría de guardar.
  const pesan = rutas.flatMap(archivosDe).reduce((n, f) => n + statSync(f).size, 0);
  const d = statfsSync(tmpdir());
  if (d.bavail * d.bsize < pesan * 2.2) throw new Error(`no hay sitio en el disco para hacerla (hacen falta ${MB(pesan * 2.2)})`);
  const tmp = mkdtempSync(join(tmpdir(), 'panal-respaldo-'));
  chmodSync(tmp, 0o700);
  try {
    const copia = join(tmp, 'copia.gpg');
    await cifrar(rutas, copia, contrasena);
    const abierta = join(tmp, 'abierta');
    mkdirSync(abierta, { mode: 0o700 });
    await descifrar(copia, abierta, contrasena);
    // Lo que entra, y lo que sale al abrirla. El buzón sigue en marcha, así que
    // puede haber alguno de diferencia; que falte de verdad, no.
    const antes = rutas.flatMap(archivosDe).length;
    const dentro = archivosDe(abierta).length;
    if (dentro === 0 || dentro < antes * 0.98 - 5) throw new Error(`al abrirla hay ${dentro} archivos y tendría que haber ${antes}`);
    const env0 = rutas.filter((r) => statSync(r).isFile());
    for (const r of env0) if (!readFileSync(r).equals(readFileSync(join(abierta, relative('/', r))))) throw new Error(`${r} no salió igual`);
    const nombres = nombresDe(o.ahora ?? new Date());
    for (const n of nombres) await subir(almacen, copia, n);
    mkdirSync(dirname(s.hecha), { recursive: true });
    writeFileSync(s.hecha, `${new Date().toISOString()} ${dentro} archivos\n`);
    return { archivos: dentro, bytes: statSync(copia).size, nombres, faltan };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export async function recuperar(nombre: string, carpeta: string, contrasena: string, almacen: AlmacenGrande): Promise<number> {
  if (!isAbsolute(carpeta)) throw new Error('la carpeta, con la ruta entera');
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  if (readdirSync(carpeta).length) throw new Error(`${carpeta} no está vacía: no se pisa nada`);
  const clave = `respaldo/${nombre.replace(/^respaldo\//, '').replace(/\.tar\.gz\.gpg$/, '')}.tar.gz.gpg`;
  if ((await almacen.tamano(clave)) === null) throw new Error(`no hay ninguna copia «${nombre}»`);
  const tmp = mkdtempSync(join(tmpdir(), 'panal-respaldo-'));
  try {
    const f = join(tmp, 'copia.gpg');
    await pipeline(await almacen.leer(clave), createWriteStream(f, { mode: 0o600 }));
    await descifrar(f, carpeta, contrasena);
    return archivosDe(carpeta).length;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------

function oculto(texto: string): Promise<string> {
  return new Promise((ok) => {
    process.stdout.write(texto);
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    (rl as unknown as { _writeToOutput: () => void })._writeToOutput = () => {};
    rl.question('', (x) => {
      rl.close();
      process.stdout.write('\n');
      ok(x.trim());
    });
  });
}

async function configurar(): Promise<void> {
  const { rutas, faltan, env } = loQueEntra();
  console.log(`Entrará en la copia:\n${rutas.map((r) => `  ${r}`).join('\n')}`);
  if (faltan.length) console.log(`No está (no entra):\n${faltan.map((r) => `  ${r}`).join('\n')}`);
  if (!configR2DelEntorno(env)) return void console.log('El .env del buzón no tiene las claves de R2: sin ellas no hay dónde subirla.');
  console.log('\nLa copia se cifra con una contraseña. APÚNTALA FUERA DE ESTA MÁQUINA: sin ella no se abre.');
  const a = await oculto('Contraseña (12 o más; no se ve al escribir): ');
  if (a.length < 12) return void console.log('Tiene que tener 12 caracteres o más. No se ha cambiado nada.');
  if (a !== (await oculto('Repítela: '))) return void console.log('No coinciden. No se ha cambiado nada.');
  mkdirSync(dirname(SITIOS.contrasena), { recursive: true });
  writeFileSync(SITIOS.contrasena, `${a}\n`, { mode: 0o600 });
  chmodSync(SITIOS.contrasena, 0o600);
  await contar();
  writeFileSync('/etc/cron.d/panal-respaldo', `# La copia de seguridad de Panal (bot/src/respaldo.ts). Si falla, avisa bot/deploy/avisos.mjs.\nPATH=${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin\n17 4 * * * root cd ${BOT} && node_modules/.bin/tsx src/respaldo.ts hacer >> /var/log/panal-respaldo.log 2>&1\n`);
  console.log(`Y cada noche, sola, a las 4:17 (hora de ${hostname()}).`);
}

async function contar(): Promise<void> {
  const r = await hacer();
  console.log(`${new Date().toISOString()} Copia hecha, abierta y subida: ${r.archivos} archivos, ${MB(r.bytes)}, en ${r.nombres.map((n) => n.slice(9, -11)).join(' y ')}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [orden, a, b] = process.argv.slice(2);
  try {
    if (orden === 'configurar') await configurar();
    else if (orden === 'hacer') await contar();
    else if (orden === 'ver' || (orden === 'recuperar' && a && b)) {
      const { rutas, env } = loQueEntra();
      const cfg = configR2DelEntorno(env);
      if (!cfg) throw new Error('el .env del buzón no tiene las claves de R2');
      if (orden === 'recuperar') {
        const pass = existsSync(SITIOS.contrasena) ? readFileSync(SITIOS.contrasena, 'utf8').trim() : await oculto('Contraseña de la copia: ');
        console.log(`${await recuperar(a!, b!, pass, almacenR2(cfg))} archivos en ${b}. Cada uno está con su ruta entera dentro de esa carpeta.`);
      } else {
        console.log(`Entra:\n${rutas.map((r) => `  ${r}`).join('\n')}\nCopias:`);
        for (const n of [...DIAS, ...Array.from({ length: 12 }, (_, i) => `mes-${String(i + 1).padStart(2, '0')}`)]) {
          const t = await almacenR2(cfg).tamano(`respaldo/${n}.tar.gz.gpg`);
          if (t !== null) console.log(`  ${n}: ${MB(t)}`);
        }
        console.log(`La última: ${existsSync(SITIOS.hecha) ? readFileSync(SITIOS.hecha, 'utf8').trim() : 'ninguna todavía'}`);
      }
    } else {
      console.log('uso: respaldo.ts configurar | hacer | ver | recuperar <copia> <carpeta>');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(`${new Date().toISOString()} La copia no se hizo: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  }
}
