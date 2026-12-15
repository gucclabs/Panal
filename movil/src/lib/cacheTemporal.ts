/**
 * Panal — lo que la app deja un rato en la caché para pasarlo a otra app.
 *
 * Compartir un expediente o un archivo (`copia.ts`) y bajar uno grande
 * (`guardarGrande.ts`) escriben en la caché y le dan la URI al menú de
 * compartir. La app de destino lo copia en segundos, pero no avisa de cuándo
 * ha terminado: por eso no se borra al momento, sino pasada una hora. Cada
 * vez va en su carpeta, con la hora como nombre, y aquí se borra lo viejo.
 *
 * Esto es lo único que se carga al arrancar (`main.tsx`): sin React ni nada
 * de lo que hace falta para escribir una copia.
 */

import { Filesystem, Directory } from '@capacitor/filesystem';
import { Capacitor } from '@capacitor/core';

/** La carpeta de la caché para lo que se comparte; cada vez, en una con su hora. */
export const COMPARTIR = 'compartir';
/** Lo compartido o bajado antes que esto se borra: una hora le sobra a la app de destino para copiarlo. */
export const VIDA_EN_CACHE_MS = 60 * 60 * 1000;

/** Las carpetas de la caché, lo justo para limpiarlas. Va por parámetro para probarlo en Node. */
export interface CarpetasDeLaCache {
  /** Los nombres de lo que hay en una carpeta; vacío si no existe. */
  listar(carpeta: string): Promise<string[]>;
  /** Borra una carpeta con lo que tenga. No falla si no existe. */
  borrar(ruta: string): Promise<void>;
}

export function cacheDeCapacitor(): CarpetasDeLaCache {
  return {
    async listar(carpeta) {
      try {
        return (await Filesystem.readdir({ path: carpeta, directory: Directory.Cache })).files.map((f) => f.name);
      } catch {
        return [];
      }
    },
    async borrar(ruta) {
      await Filesystem.rmdir({ path: ruta, directory: Directory.Cache, recursive: true }).catch(() =>
        Filesystem.deleteFile({ path: ruta, directory: Directory.Cache }).catch(() => undefined),
      );
    },
  };
}

/**
 * Borra de `carpeta` lo de hace más de `VIDA_EN_CACHE_MS`. Cada subcarpeta se
 * llama con la hora en que se escribió; lo que no se llame así no es nuestro
 * de este formato, y también se va.
 */
export async function borrarViejos(cache: CarpetasDeLaCache, carpeta: string, ahora = Date.now()): Promise<void> {
  for (const c of await cache.listar(carpeta)) {
    const cuando = Number(c);
    if (!/^\d+$/.test(c) || !Number.isFinite(cuando) || ahora - cuando > VIDA_EN_CACHE_MS) await cache.borrar(`${carpeta}/${c}`);
  }
}

/**
 * Al abrir la app: lo compartido (`compartir/`) y los archivos grandes bajados
 * (`grandes/`, de `guardarGrande.ts`) de hace más de una hora, fuera. Sin
 * esto, lo último que se compartió se quedaba en el teléfono hasta compartir
 * otra cosa. Nunca lanza.
 */
export async function limpiarLaCache(
  entorno: { nativo: boolean; cache: CarpetasDeLaCache; ahora?: number } = {
    nativo: Capacitor.isNativePlatform(),
    cache: cacheDeCapacitor(),
  },
): Promise<void> {
  if (!entorno.nativo) return;
  try {
    await borrarViejos(entorno.cache, COMPARTIR, entorno.ahora);
    await borrarViejos(entorno.cache, 'grandes', entorno.ahora);
  } catch {
    /* una caché que no se deja limpiar no impide abrir la app */
  }
}
