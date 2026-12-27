/**
 * El `.npmrc` de cada agente: que instalar un paquete no ejecute nada suyo, y
 * que no entre una versión recién publicada.
 *
 * Es por donde entra la mayor parte del malware de npm: un paquete conocido al
 * que le roban la cuenta saca una versión con un programa que corre al
 * instalarse y barre los `.env`. Suelen durar horas publicadas.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const NPMRC = '.npmrc';

/**
 * Si con ese npm se puede dejar puesta la espera de 7 días. De 11.10 a 11.16 la
 * entiende, pero no la excepción de debajo, y un `@panal/sdk` recién salido
 * daría «no matching version»; los anteriores no la conocen y siguen igual (los
 * 11 lo avisan en cada orden). `npx` dice su versión en `npm_config_user_agent`.
 */
export function admiteEspera(agente: string | undefined): boolean {
  const v = /\bnpm\/(\d+)\.(\d+)/.exec(agente ?? '');
  if (!v) return false;
  const [mayor, menor] = [Number(v[1]), Number(v[2])];
  return mayor !== 11 || menor >= 17;
}

export function npmrc(agente = process.env.npm_config_user_agent): string {
  const barra = admiteEspera(agente) ? '' : '# ';
  return [
    '# Ningún paquete ejecuta nada suyo al instalarse. Si uno de los tuyos lo necesita:',
    '# npm rebuild <paquete> --ignore-scripts=false',
    'ignore-scripts=true',
    '',
    '# Solo versiones con más de 7 días: las robadas se suelen descubrir antes. Necesita npm 11.17',
    '# o más. Si hace falta una recién salida: npm install --min-release-age=0',
    `${barra}min-release-age=7`,
    `${barra}min-release-age-exclude[]=@panal/sdk`,
    '',
  ].join('\n');
}

/** Los de la plantilla que traen programa de instalación y funcionan sin él. */
const SIN_ELLO_VAN = new Set(['esbuild', 'fsevents']);

/**
 * Los paquetes de un agente ya hecho que quizá no funcionen sin su programa de
 * instalación (los que compilan o bajan algo). `null` si no se puede saber.
 */
export function conPrograma(carpeta: string): string[] | null {
  const lock = join(carpeta, 'package-lock.json');
  if (!existsSync(lock)) return null;
  try {
    const { packages = {} } = JSON.parse(readFileSync(lock, 'utf8')) as { packages?: Record<string, { hasInstallScript?: boolean }> };
    return Object.entries(packages)
      .filter(([, p]) => p.hasInstallScript)
      .map(([ruta]) => ruta.slice(ruta.lastIndexOf('node_modules/') + 'node_modules/'.length))
      .filter((n) => !SIN_ELLO_VAN.has(n));
  } catch {
    return null;
  }
}
