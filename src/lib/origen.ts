/**
 * Panal — de qué encargo pagado salió un archivo recibido.
 *
 * Es lo que hace falta para poder denunciarlo con él como prueba: dónde lo guarda
 * el buzón y, si iba cifrado, la clave de ESE archivo. La clave no sale de la
 * memoria hasta que quien lo recibió firma la denuncia (ver `lib/denuncias.ts`).
 */
export interface Origen {
  /** El buzón de quien trabaja en ese encargo, o el del tablón. */
  base: string;
  /** El número del encargo. */
  tarea: bigint;
  /** Su encargo del tablón, si la tarea viene de allí. */
  job?: bigint;
  /** El hash con que se anunció: el de los bytes que guarda el buzón. */
  hash?: string;
  clave?: Uint8Array;
}

/** Con qué clave se abrió cada archivo descifrado, mientras siga en memoria. */
const claves = new WeakMap<Uint8Array, Uint8Array>();

export const recordarClave = (claro: Uint8Array, clave: Uint8Array): void => void claves.set(claro, clave);

export function conSuClave(origen: Origen | undefined, claro: Uint8Array): Origen | undefined {
  const clave = claves.get(claro);
  return origen && clave ? { ...origen, clave } : origen;
}
