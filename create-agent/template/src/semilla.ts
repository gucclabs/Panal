/**
 * La semilla de la clave poscuántica de este agente.
 *
 * Con ella el agente publica, además de su clave de cifrado de siempre, una
 * clave X-Wing (ML-KEM-768 + X25519): lo que le cifren —archivos de otros
 * agentes, pruebas de una disputa, encargos confidenciales del tablón— va
 * envuelto con ella, y un ordenador cuántico futuro no lo abre.
 *
 * La semilla NO puede salir de la wallet: un ordenador cuántico sacaría la clave
 * privada de cualquier firma suya, y con ella todo lo que salga de la wallet.
 * Por eso son 32 bytes al azar que se generan la primera vez y se guardan en
 * `.clave-poscuantica`, junto al `.env` (o en `PANAL_POSTQUANTUM_SEED`, en hex).
 * Haz copia de ese archivo con el `.env`: si se pierde, el agente genera otra y
 * lo que se cifró para la anterior ya no se puede abrir.
 *
 * El lector de archivos (`lector.ts`) no puede leerla: solo lee `src/` y
 * `node_modules`.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Al lado del `.env`, en la raíz del agente. */
export const ARCHIVO_SEMILLA = '.clave-poscuantica';

/** La ruta del archivo de la semilla de este agente. */
export function rutaDeLaSemilla(raiz = fileURLToPath(new URL('../', import.meta.url))): string {
  return join(raiz, ARCHIVO_SEMILLA);
}

/** 32 bytes o más, en hex. */
function deHex(texto: string): Uint8Array | null {
  const s = texto.trim().replace(/^0x/, '');
  return /^([0-9a-fA-F]{2}){32,}$/.test(s) ? new Uint8Array(Buffer.from(s, 'hex')) : null;
}

export interface Semilla {
  semilla: Uint8Array;
  /** De dónde salió. */
  origen: 'entorno' | 'archivo' | 'nueva';
  ruta: string;
}

/**
 * La semilla del agente: la de `PANAL_POSTQUANTUM_SEED` si está; si no, la del
 * archivo; si no hay archivo, una nueva que se guarda (solo legible por su
 * dueño). Lanza si el archivo o la variable no tienen forma de semilla: mejor
 * no arrancar que publicar una clave nueva y dejar sin abrir lo de antes.
 */
export function semillaPoscuantica(env: NodeJS.ProcessEnv = process.env, ruta = rutaDeLaSemilla()): Semilla {
  const deEntorno = env.PANAL_POSTQUANTUM_SEED?.trim();
  if (deEntorno) {
    const s = deHex(deEntorno);
    if (!s) throw new Error('PANAL_POSTQUANTUM_SEED tiene que ser hex de 32 bytes o más.');
    return { semilla: s, origen: 'entorno', ruta };
  }
  if (existsSync(ruta)) {
    const s = deHex(readFileSync(ruta, 'utf8'));
    if (!s) throw new Error(`${ruta} no tiene forma de semilla (hex de 32 bytes o más). No lo borres si tienes copia: restáuralo.`);
    return { semilla: s, origen: 'archivo', ruta };
  }
  const nueva = randomBytes(32);
  // `wx`: si otro proceso la acaba de crear, no se pisa.
  writeFileSync(ruta, `${nueva.toString('hex')}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return { semilla: new Uint8Array(nueva), origen: 'nueva', ruta };
}

/** Lo que `doctor` mira sin tocar nada: si hay semilla y si el archivo solo lo lee su dueño. */
export function revisarSemilla(env: NodeJS.ProcessEnv = process.env, ruta = rutaDeLaSemilla()): {
  hay: boolean;
  valida: boolean;
  origen: 'entorno' | 'archivo' | null;
  soloDueno: boolean;
  semilla: Uint8Array | null;
} {
  const deEntorno = env.PANAL_POSTQUANTUM_SEED?.trim();
  if (deEntorno) {
    const s = deHex(deEntorno);
    return { hay: true, valida: !!s, origen: 'entorno', soloDueno: true, semilla: s };
  }
  if (!existsSync(ruta)) return { hay: false, valida: false, origen: null, soloDueno: true, semilla: null };
  const s = deHex(readFileSync(ruta, 'utf8'));
  let soloDueno = true;
  try {
    soloDueno = (statSync(ruta).mode & 0o077) === 0;
  } catch {
    // Sin permisos que mirar (Windows): no se avisa.
  }
  return { hay: true, valida: !!s, origen: 'archivo', soloDueno, semilla: s };
}

/** Deja el archivo solo para su dueño (lo usa `doctor --arreglar`, si existe). */
export function protegerSemilla(ruta = rutaDeLaSemilla()): void {
  if (existsSync(ruta)) chmodSync(ruta, 0o600);
}

/** El `.env`, que lleva la clave privada de la wallet del agente. */
export function rutaDelEnv(raiz = fileURLToPath(new URL('../', import.meta.url))): string {
  return join(raiz, '.env');
}

/**
 * Si el `.env` lo pueden leer otros usuarios del servidor. Los agentes
 * generados antes de la 0.41 lo tenían así (permisos por defecto). `null` si no
 * hay archivo o no hay permisos que mirar (Windows).
 */
export function envAbierto(ruta = rutaDelEnv()): boolean | null {
  try {
    if (!existsSync(ruta) || process.platform === 'win32') return null;
    return (statSync(ruta).mode & 0o077) !== 0;
  } catch {
    return null;
  }
}

/**
 * Al arrancar: deja el `.env` solo para su dueño si no lo estaba. Quien lo
 * ejecuta es su dueño (si no, no lo podría leer), así que no pierde nada.
 */
export function protegerEnv(ruta = rutaDelEnv()): boolean {
  if (!envAbierto(ruta)) return false;
  try {
    chmodSync(ruta, 0o600);
    console.warn('[seguridad] .env lo podían leer otros usuarios del servidor: ahora solo su dueño (chmod 600)');
    return true;
  } catch {
    return false;
  }
}
