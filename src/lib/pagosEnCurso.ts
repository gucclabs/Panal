/**
 * Panal — lo que ya se firmó y todavía no se ha visto en la cadena.
 *
 * Se apunta en cuanto la wallet devuelve el hash y se borra cuando la cadena
 * contesta. Mientras está apuntado no se ofrece volver a pagar: se enseña
 * «comprobando tu pago» y se sigue esperando, también si la página se cerró o
 * se recargó entre medias.
 *
 * Es de este dispositivo: un hash, su cadena y la hora. Nada secreto.
 */
import type { Hex } from 'viem';

export interface PagoEnCurso {
  tx: Hex;
  cadena: number;
  /** Cuándo se firmó (ms). */
  ts: number;
  /** El `taskHash` del encargo, para encontrar su texto y sus archivos guardados. */
  taskHash?: Hex;
  /** Si llevaba archivos grandes, que no se guardan: habrá que volver a elegirlos. */
  grandes?: number;
  /** Qué es, para reconocer el mismo si se intenta repetir (un envío de la app). */
  que?: string;
  /** Una publicación en el tablón: los textos que hay que dejar en el buzón al confirmarse. */
  publicacion?: { anuncio: string; encargo: string; version: string; mimes?: Record<string, string>; archivos?: number };
}

const PREFIJO = 'panal:en-curso:';
/** Pasado esto ya no dice nada: la red la minó o la olvidó hace mucho. */
const VIDA_MS = 7 * 24 * 3_600_000;

/** Sin localStorage (modo privado que lo bloquea), vale mientras dure la página. */
const enMemoria = new Map<string, string>();

const limpia = (clave: string): string => PREFIJO + clave.toLowerCase();

/** Apunta una transacción recién firmada. */
export function apuntarEnCurso(clave: string, p: PagoEnCurso): void {
  const texto = JSON.stringify(p);
  enMemoria.set(limpia(clave), texto);
  try {
    localStorage.setItem(limpia(clave), texto);
  } catch {
    /* queda en memoria */
  }
}

/** Lo que hay en curso, o null. */
export function leerEnCurso(clave: string, ahora = Date.now()): PagoEnCurso | null {
  let texto: string | null = null;
  try {
    texto = localStorage.getItem(limpia(clave));
  } catch {
    /* solo memoria */
  }
  texto ??= enMemoria.get(limpia(clave)) ?? null;
  if (!texto) return null;
  try {
    const p = JSON.parse(texto) as PagoEnCurso;
    if (!/^0x[0-9a-fA-F]{64}$/.test(p.tx) || !Number.isInteger(p.cadena) || !Number.isFinite(p.ts) || ahora - p.ts > VIDA_MS) {
      olvidarEnCurso(clave);
      return null;
    }
    return p;
  } catch {
    olvidarEnCurso(clave);
    return null;
  }
}

/** La cadena ya contestó, o quien firma miró su wallet y no salió. */
export function olvidarEnCurso(clave: string): void {
  enMemoria.delete(limpia(clave));
  try {
    localStorage.removeItem(limpia(clave));
  } catch {
    /* no estaba */
  }
}

/** Las claves de lo que se apunta. */
export const claveDePagoDeTrato = (id: string, yo: string): string => `trato:${id}:${yo}`;
export const claveDeRegaloDeGas = (cadena: number, para: string, yo: string): string => `gas:${cadena}:${para}:${yo}`;
export const claveDePublicacion = (yo: string): string => `tablon:${yo}`;
export const claveDeEnvio = (cadena: number, yo: string): string => `envio:${cadena}:${yo}`;
export const claveDeCambio = (cadena: number, yo: string): string => `cambio:${cadena}:${yo}`;
