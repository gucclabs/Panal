/**
 * Panal — qué archivo se está mirando en «Ver sin abrir».
 *
 * Lo pide cualquier sitio que enseña un archivo y lo pinta una sola ventana, en la
 * raíz (`DialogoVisor` en la web, `HojaVisor` en la app). El archivo llega ya
 * comprobado contra su hash y, si iba cifrado, abierto; mirarlo de verdad se hace
 * en `src/visor/`.
 */
import type { Origen } from '@/lib/origen';
import { ventana } from '@/lib/ventana';

export interface ArchivoParaVer {
  nombre: string;
  archivo: Blob;
  mime?: string;
  /** De qué encargo salió, para poder denunciarlo. */
  origen?: Origen;
}

/** `vez` distingue dos archivos seguidos que se llaman y pesan igual. */
export const visor = ventana<ArchivoParaVer & { vez: number }>();
let veces = 0;

export const verArchivo = (que: ArchivoParaVer): void => visor.poner({ ...que, vez: ++veces });
export const cerrarVisor = (): void => visor.poner(null);
