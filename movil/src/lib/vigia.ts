/**
 * El vigía: los avisos con la app cerrada.
 *
 * Con la app abierta, la campana lo sabe todo. Cerrada, Android despierta a
 * `Vigia.java` cada cuarto de hora más o menos: pregunta por los encargos de la
 * wallet conectada, por las conversaciones que ya se abrieron aquí y por los
 * anuncios, y si hay algo nuevo lo pone en la persiana. Lo pregunta el teléfono;
 * ningún servidor guarda qué wallet mira ni a quién avisar.
 *
 * Aquí solo se le deja preparado lo que necesita: qué mirar, qué quiere la
 * persona y las palabras en su idioma. Y se le dice qué ha visto ya en la
 * campana, para que no lo repita.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { dejarDeOir } from '~/lib/avisos';

interface PluginVigia {
  configurar(o: { config: string }): Promise<void>;
  visto(o: { ids: string[]; de: string; completo: boolean }): Promise<void>;
  /** El archivo de los anuncios: recién traído, o el último que se trajo. */
  anuncios(): Promise<{ texto: string }>;
  /** Los números de aviso que ya puso él. */
  avisados(): Promise<{ ids: number[] }>;
  /** A dónde llevaba el aviso que abrió la app, una sola vez. */
  ruta(): Promise<{ ruta?: string }>;
  ajustes(): Promise<void>;
  addListener(evento: 'ruta', f: (e: { ruta?: string }) => void): Promise<PluginListenerHandle>;
}

const nativo = registerPlugin<PluginVigia>('Vigia');

export const hayVigia = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Vigia');

/** Nada de esto puede romper una pantalla: si el vigía falla, la app sigue igual. */
async function sinRomper<T>(que: () => Promise<T>, siNo: T): Promise<T> {
  if (!hayVigia()) return siNo;
  try {
    return await que();
  } catch {
    return siNo;
  }
}

export const configurarVigia = (config: string): Promise<void> => sinRomper(() => nativo.configurar({ config }), undefined);

export const vistoPorLaCampana = (ids: string[], de: string, completo: boolean): Promise<void> =>
  sinRomper(() => nativo.visto({ ids, de, completo }), undefined);

export const avisadosPorElVigia = (): Promise<number[]> =>
  sinRomper(async () => {
    const { ids } = await nativo.avisados();
    return Array.isArray(ids) ? ids.filter((x) => Number.isInteger(x)) : [];
  }, []);

/** Los ajustes de Android de las notificaciones de Panal. */
export const abrirAjustesDeAndroid = (): Promise<void> => sinRomper(() => nativo.ajustes(), undefined);

/** El aviso que abrió la app, y los que se toquen con ella abierta. */
export function alLlegarDeUnAviso(f: (ruta: unknown) => void): () => void {
  if (!hayVigia()) return () => {};
  const recoger = (): void => void sinRomper(async () => f((await nativo.ruta()).ruta), undefined);
  const oyente = nativo.addListener('ruta', recoger);
  recoger();
  return () => dejarDeOir(oyente);
}

/**
 * Los anuncios, por la parte nativa: `panal.lat` es también el nombre de la
 * propia app, y pedirlo desde la página daría el archivo que venía dentro del
 * APK. Ese se usa solo si no hay otro.
 */
export async function anunciosDeLaRed(): Promise<unknown> {
  if (hayVigia()) {
    try {
      return JSON.parse((await nativo.anuncios()).texto) as unknown;
    } catch {
      /* sin red y sin copia: el que venía dentro */
    }
  }
  const res = await fetch('/anuncios.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ── ¿con la app cerrada también? ───────────────────────────────────────── */

const CERRADA = 'panal:avisos-cerrada:v1';

/** Encendido de fábrica: quien quiere avisos los quiere cuando no está mirando. */
export function conLaAppCerrada(): boolean {
  try {
    return localStorage.getItem(CERRADA) !== 'no';
  } catch {
    return true;
  }
}

export function ponerConLaAppCerrada(si: boolean): void {
  try {
    if (si) localStorage.removeItem(CERRADA);
    else localStorage.setItem(CERRADA, 'no');
  } catch {
    /* sin disco: vale hasta que se cierre */
  }
  oyentes.forEach((f) => f());
}

const oyentes = new Set<() => void>();
export function alCambiarCerrada(f: () => void): () => void {
  oyentes.add(f);
  return () => oyentes.delete(f);
}
