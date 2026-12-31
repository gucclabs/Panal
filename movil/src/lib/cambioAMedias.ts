/**
 * Panal — un cambio de dos pasos al que le falta el segundo.
 *
 * USDC y $PANAL se cambian pasando por MON. Si el primer paso entra y el
 * segundo no sale —se movió el precio, se cerró la app—, en la wallet hay MON.
 * Se apunta para decirlo al volver y ofrecer terminarlo, en vez de que alguien
 * se encuentre con unos MON que no recuerda haber comprado.
 *
 * Solo en este teléfono: la moneda que se quería y cuántos MON hay. Nada secreto.
 */
import type { MonedaDeCambio } from '@/lib/intercambio';

export interface CambioAMedias {
  /** La moneda a la que se quería llegar. */
  a: MonedaDeCambio;
  /** Lo que llegó del primer paso, en unidades mínimas de la nativa. */
  llego: bigint;
  ts: number;
}

const clave = (yo: string): string => `panal:cambio-a-medias:${yo.toLowerCase()}`;
/** Al día siguiente ya no es «a medias»: es el saldo de esa persona. */
const VIDA_MS = 24 * 3_600_000;

export function apuntarAMedias(yo: string, c: Omit<CambioAMedias, 'ts'>): void {
  try {
    localStorage.setItem(clave(yo), JSON.stringify({ a: c.a, llego: c.llego.toString(), ts: Date.now() }));
  } catch {
    /* solo se pierde el recordatorio */
  }
}

export function leerAMedias(yo: string, ahora = Date.now()): CambioAMedias | null {
  try {
    const c = JSON.parse(localStorage.getItem(clave(yo)) ?? 'null') as { a?: unknown; llego?: unknown; ts?: unknown } | null;
    if (!c || (c.a !== '$PANAL' && c.a !== 'USDC') || typeof c.llego !== 'string' || !/^\d{1,40}$/.test(c.llego)) return null;
    if (typeof c.ts !== 'number' || ahora - c.ts > VIDA_MS) return null;
    return { a: c.a, llego: BigInt(c.llego), ts: c.ts };
  } catch {
    return null;
  }
}

export function olvidarAMedias(yo: string): void {
  try {
    localStorage.removeItem(clave(yo));
  } catch {
    /* no estaba */
  }
}
