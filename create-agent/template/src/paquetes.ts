/**
 * De dónde vienen los paquetes de npm de este agente.
 *
 *   node src/paquetes.ts [carpeta]     (lo usan deploy/instalar.sh y npm run doctor)
 *
 * `npm ci` baja lo que diga package-lock.json, venga de donde venga, y
 * `npm audit signatures` no lo nota: comprueba la firma del paquete con ese
 * nombre en el registro, no que sea el que se bajó. Una línea cambiada ahí (en
 * un PR, en un ordenador tomado) cuela otro programa con el nombre de un
 * paquete conocido, y en una revisión de mil líneas no la ve nadie.
 *
 * Solo usa Node: corre antes de que haya ningún paquete instalado.
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGISTRO = 'https://registry.npmjs.org/';

interface Paquete {
  name?: string;
  version?: string;
  resolved?: string;
  integrity?: string;
  link?: boolean;
  hasInstallScript?: boolean;
}

export interface Paquetes {
  cuantos: number;
  /** Los que no vienen de su sitio en el registro, y por qué. */
  deFuera: string[];
  /** Los que traen un programa que corre al instalarse. */
  conPrograma: string[];
}

/** Los registros que el propio proyecto configura (`registry=` y `@ambito:registry=`). */
function registrosDe(npmrc: string): string[] {
  return [...npmrc.matchAll(/^\s*(?:@[\w.-]+:)?registry\s*=\s*(\S+)/gm)].flatMap((m) => {
    try {
      return [new URL(m[1]!).host];
    } catch {
      return [];
    }
  });
}

export function leerPaquetes(lock: string, npmrc = ''): Paquetes {
  const { packages } = JSON.parse(lock) as { packages?: Record<string, Paquete> };
  if (!packages) throw new Error('package-lock.json es de un npm muy viejo: vuelve a hacerlo con npm install');
  const suyos = new Set(registrosDe(npmrc));
  const r: Paquetes = { cuantos: 0, deFuera: [], conPrograma: [] };
  for (const [ruta, p] of Object.entries(packages)) {
    const corte = ruta.lastIndexOf('node_modules/');
    if (corte < 0 || p.link) continue;
    const nombre = p.name ?? ruta.slice(corte + 'node_modules/'.length);
    r.cuantos += 1;
    if (p.hasInstallScript) r.conPrograma.push(nombre);
    // Sin `resolved` se pide al registro por su nombre, que es lo que se quiere.
    if (!p.resolved) continue;
    const esperado = `${REGISTRO}${nombre}/-/${nombre.slice(nombre.indexOf('/') + 1)}-${p.version}.tgz`;
    let host = '';
    try {
      host = new URL(p.resolved).host;
    } catch {
      // Una ruta de este disco: tampoco es del registro.
    }
    if (p.resolved !== esperado && !suyos.has(host)) r.deFuera.push(`${nombre} viene de ${p.resolved.slice(0, 200)}`);
    else if (!p.integrity) r.deFuera.push(`${nombre} no lleva su huella (integrity)`);
  }
  return r;
}

/** Si el `.npmrc` del proyecto impide que un paquete ejecute algo al instalarse. */
export function sinProgramas(npmrc: string): boolean {
  return /^\s*ignore-scripts\s*=\s*true\s*$/m.test(npmrc);
}

const leer = (ruta: string): string | null => (existsSync(ruta) ? readFileSync(ruta, 'utf8') : null);

/** Lo mismo, de una carpeta. `null` si no tiene package-lock.json. */
export function paquetesDe(carpeta: string): (Paquetes & { sinProgramas: boolean }) | null {
  const lock = leer(join(carpeta, 'package-lock.json'));
  if (lock === null) return null;
  const npmrc = leer(join(carpeta, '.npmrc')) ?? '';
  return { ...leerPaquetes(lock, npmrc), sinProgramas: sinProgramas(npmrc) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const r = paquetesDe(resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url))));
  if (r?.deFuera.length) {
    console.error(r.deFuera.map((x) => `  ${x}`).join('\n'));
    process.exitCode = 1;
  }
}
