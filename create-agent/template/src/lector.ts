/**
 * El proceso que abre los archivos de los clientes. No lo arranques a mano: lo
 * lanza `adjuntos.ts`, uno por archivo, y lo mata al acabar.
 *
 * Corre con el modelo de permisos de Node (`--permission`) y solo puede LEER
 * este código y `node_modules`. Ni el `.env` con la clave de la wallet, ni
 * `data/` con los encargos de otros clientes, ni escribir, ni lanzar procesos
 * ni hilos, y arranca con el entorno vacío. Si un PDF encontrara un fallo en
 * pdf.js que le dejara ejecutar código —pasó en 2024, CVE-2024-4367—, las
 * claves no estarían al alcance de ese código.
 *
 * Sin prometer de más: Node llama a sus permisos un cinturón de seguridad, no
 * una barrera contra código hecho para saltárselos, y todavía no cortan la red.
 * Lo que falta —un usuario propio, un contenedor— está en «Hardening your
 * agent», en el README de create-panal-agent.
 *
 * Aquí no puede venir tsx: sus ganchos corren en un hilo, y un hilo nuevo no
 * hereda los permisos (por eso no se le deja crear ninguno). Node carga el
 * TypeScript por sí mismo desde 22.18; lo único que falta es lo que tsx hace
 * con `./zip.js`, que en disco es `./zip.ts`, y eso es el gancho de abajo, que
 * corre en este mismo hilo.
 */

import * as modulo from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Resolver = (especificador: string, contexto?: unknown) => unknown;
type Ganchos = { resolve: (especificador: string, contexto: unknown, siguiente: Resolver) => unknown };
const registrar = (modulo as unknown as { registerHooks?: (g: Ganchos) => void }).registerHooks;

registrar?.({
  resolve(especificador, contexto, siguiente) {
    if (/^\.\.?\//.test(especificador) && especificador.endsWith('.js')) {
      try {
        return siguiente(`${especificador.slice(0, -3)}.ts`, contexto);
      } catch {
        // Era un .js de verdad.
      }
    }
    return siguiente(especificador, contexto);
  },
});

const { leerAqui } = await import('./adjuntos.js');

/**
 * Lo que de verdad puede hacer este proceso, para que `npm run doctor` y las
 * pruebas lo comprueben en vez de creérselo. Pregunta a los permisos de Node
 * por cada ruta (exista o no el archivo) y además intenta leer el `.env` de
 * verdad. Solo dice sí o no: nunca devuelve el contenido de nada.
 */
function sondear(): { aislado: boolean; leeEnv: boolean; leeDatos: boolean; escribe: boolean; lanza: boolean; entorno: number } {
  const permiso = (process as unknown as { permission?: { has(ambito: string, ruta?: string): boolean } }).permission;
  const raiz = fileURLToPath(new URL('../', import.meta.url));
  const env = join(raiz, '.env');
  let leido = false;
  try {
    readFileSync(env);
    leido = true;
  } catch {
    // Denegado, o no hay `.env`: lo de los permisos lo distingue.
  }
  return {
    aislado: !!permiso,
    leeEnv: leido || !permiso || permiso.has('fs.read', env),
    leeDatos: !permiso || permiso.has('fs.read', join(raiz, 'data')),
    escribe: !permiso || permiso.has('fs.write'),
    lanza: !permiso || permiso.has('child') || permiso.has('worker'),
    entorno: Object.keys(process.env).length,
  };
}

process.once('message', (trabajo: unknown) => {
  if ((trabajo as { sonda?: boolean }).sonda) {
    process.send?.(sondear());
    return;
  }
  leerAqui(trabajo as Parameters<typeof leerAqui>[0]).then(
    (r) => process.send?.(r),
    () => process.send?.({ clase: 'fallo', por: 'error' }),
  );
});

process.send?.({ listo: true });
