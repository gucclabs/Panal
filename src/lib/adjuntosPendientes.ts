/**
 * Panal — la copia de los adjuntos de un encargo, hasta que el agente los tiene.
 *
 * Compartido por la web y la app (el WebView de la app también tiene
 * IndexedDB, y guarda en el almacenamiento de la app, no en una caché que
 * Android vacía cuando quiere).
 *
 * ───────────────────────────────────────────────────────────────────────────
 * POR QUÉ. Los archivos se suben DESPUÉS de pagar, y hasta ahora solo vivían
 * en la memoria de la pantalla de contratar. Si esa pantalla se cerraba, se
 * recargaba o el teléfono la mataba a mitad de subir —con internet lento, lo
 * normal—, el archivo se perdía. «Reenviar el encargo» solo podía mandar el
 * texto, que es lo que guarda `taskBriefs`, y el texto anuncia un archivo que
 * ya nadie podía subir: el agente lo esperaba hasta la hora límite y el pago
 * se quedaba bloqueado. Pasó con el encargo #1000000010 a Vocly.
 *
 * Aquí se guardan, al pagar, los bytes EXACTOS que se van a subir —en un
 * encargo cifrado, los ya cifrados: cifrar otra vez daría otros bytes y otro
 * hash, y el agente los rechazaría—. Cuando el agente confirma que los tiene
 * todos, los bytes se sueltan y queda solo la lista de lo subido: así el
 * expediente distingue «ya llegaron» de «en este teléfono no hay copia», que
 * piden cosas distintas. Lo que queda se borra cuando la tarea deja de esperar
 * archivos, o a los diez días.
 * ───────────────────────────────────────────────────────────────────────────
 *
 * Va por `taskHash`, como el texto: al guardarlo todavía no hay número de
 * tarea, que lo da la cadena al minarse.
 *
 * No guarda los GRANDES (de 25 a 300 MB): se suben a trozos desde el archivo
 * elegido y se cifran igual cada vez, así que basta con volver a elegirlo.
 *
 * Guardar es «lo mejor que se pueda»: sin IndexedDB (un navegador en modo
 * privado que lo bloquea) se queda en la memoria de la página, y el encargo
 * sale igual. Lo que se pierde es poder continuar tras cerrarla.
 */

import type { ArchivoASubir } from './subidaDeAdjuntos';

/** Lo guardado de un encargo. */
interface Registro {
  /** El `taskHash` en minúsculas: la clave. */
  taskHash: string;
  /** Cuándo se guardó (ms), para limpiar lo que ya no sirve. */
  guardado: number;
  archivos: { name: string; visible: string; bytes: Uint8Array<ArrayBuffer> }[];
  /** Los `name` que el agente ya confirmó. */
  subidos: string[];
}

/** Lo que hace falta de un almacén. En la app y la web, IndexedDB. */
export interface Almacen {
  leer(clave: string): Promise<Registro | undefined>;
  escribir(r: Registro): Promise<void>;
  borrar(clave: string): Promise<void>;
  /** Las claves de lo guardado antes de `limite` (ms). Sin leer los bytes. */
  viejos(limite: number): Promise<string[]>;
}

/**
 * Lo que dura una copia que nadie terminó de subir. El plazo más largo de un
 * encargo es una semana: pasado eso, la tarea ya no espera nada.
 */
const VIDA_MS = 10 * 24 * 3_600_000;

const BASE = 'panal-adjuntos';
const TABLA = 'pendientes';

function enMemoria(): Almacen {
  const m = new Map<string, Registro>();
  return {
    leer: async (k) => m.get(k),
    escribir: async (r) => void m.set(r.taskHash, r),
    borrar: async (k) => void m.delete(k),
    viejos: async (limite) => [...m.values()].filter((r) => r.guardado < limite).map((r) => r.taskHash),
  };
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const pet = indexedDB.open(BASE, 1);
    pet.onupgradeneeded = () => {
      if (!pet.result.objectStoreNames.contains(TABLA)) {
        // Con un índice por fecha: limpiar lo viejo lee solo las claves. Leer
        // los registros enteros serían todos sus megas en memoria a la vez.
        pet.result.createObjectStore(TABLA, { keyPath: 'taskHash' }).createIndex('guardado', 'guardado');
      }
    };
    pet.onsuccess = () => resolve(pet.result);
    pet.onerror = () => reject(pet.error ?? new Error('IndexedDB no abre'));
    pet.onblocked = () => reject(new Error('IndexedDB bloqueada'));
  });
}

function enIndexedDB(): Almacen {
  let db: Promise<IDBDatabase> | null = null;
  const conTabla = async <T>(modo: IDBTransactionMode, hacer: (t: IDBObjectStore) => IDBRequest): Promise<T> => {
    db ??= abrir();
    const base = await db;
    return new Promise<T>((resolve, reject) => {
      const tx = base.transaction(TABLA, modo);
      const pet = hacer(tx.objectStore(TABLA));
      tx.oncomplete = () => resolve(pet.result as T);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB falló'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB abortó'));
    });
  };
  return {
    leer: (k) => conTabla<Registro | undefined>('readonly', (t) => t.get(k)),
    escribir: (r) => conTabla<void>('readwrite', (t) => t.put(r)),
    borrar: (k) => conTabla<void>('readwrite', (t) => t.delete(k)),
    viejos: (limite) =>
      conTabla<string[]>('readonly', (t) => t.index('guardado').getAllKeys(IDBKeyRange.upperBound(limite, true))),
  };
}

let almacen: Almacen | null = null;
let respaldo: Almacen | null = null;

function elAlmacen(): Almacen {
  almacen ??= typeof indexedDB === 'undefined' ? enMemoria() : enIndexedDB();
  return almacen;
}

/** Si IndexedDB falla, lo de esta sesión sigue en memoria. */
async function conRespaldo<T>(hacer: (a: Almacen) => Promise<T>): Promise<T> {
  try {
    return await hacer(elAlmacen());
  } catch (err) {
    console.warn(`[panal] no se pudo guardar la copia de los adjuntos: ${err instanceof Error ? err.message : err}`);
    respaldo ??= enMemoria();
    almacen = respaldo;
    return hacer(respaldo);
  }
}

/** Para las pruebas: otro almacén. */
export function usarAlmacen(a: Almacen | null): void {
  almacen = a;
  respaldo = null;
}

const clave = (taskHash: string): string => taskHash.toLowerCase();

/**
 * Guarda la copia de lo que se va a subir. Se llama al pagar, junto a
 * `saveTaskBrief`, y limpia de paso lo que ya caducó.
 */
export async function guardarPendientes(taskHash: string, archivos: readonly ArchivoASubir[]): Promise<void> {
  if (!taskHash || archivos.length === 0) return;
  await conRespaldo(async (a) => {
    const ahora = Date.now();
    for (const k of await a.viejos(ahora - VIDA_MS)) await a.borrar(k);
    await a.escribir({
      taskHash: clave(taskHash),
      guardado: ahora,
      archivos: archivos.map((x) => ({ name: x.name, visible: x.visible ?? x.name, bytes: x.bytes })),
      subidos: [],
    });
  });
}

/** Lo que falta por subir de un encargo, si hay copia. */
export interface Pendientes {
  /** Los que faltan, con sus bytes. Vacío si ya llegaron todos. */
  archivos: ArchivoASubir[];
  /** Los `name` que el agente ya confirmó. */
  subidos: Set<string>;
  /** Cuántos faltan. */
  faltan: number;
}

export async function leerPendientes(taskHash: string | null | undefined): Promise<Pendientes | null> {
  if (!taskHash) return null;
  return conRespaldo(async (a) => {
    const r = await a.leer(clave(taskHash));
    if (!r) return null;
    const subidos = new Set(r.subidos);
    const archivos = r.archivos.filter((x) => !subidos.has(x.name)).map((x) => ({ name: x.name, visible: x.visible, bytes: x.bytes }));
    return { archivos, subidos, faltan: archivos.length };
  });
}

/**
 * Apunta uno que el agente confirmó. Cuando están todos, los bytes se sueltan
 * —son megas en el teléfono y ya no hacen falta— y queda la lista de nombres.
 */
export async function marcarSubido(taskHash: string, name: string): Promise<void> {
  await conRespaldo(async (a) => {
    const r = await a.leer(clave(taskHash));
    if (!r) return;
    const subidos = new Set(r.subidos).add(name);
    const completo = r.archivos.every((x) => subidos.has(x.name));
    await a.escribir({
      ...r,
      archivos: completo ? r.archivos.map((x) => ({ ...x, bytes: new Uint8Array(0) })) : r.archivos,
      subidos: [...subidos],
    });
  });
}

/** Borra la copia: la tarea ya no espera los archivos (aceptada, entregada, cerrada). */
export async function olvidarPendientes(taskHash: string | null | undefined): Promise<void> {
  if (!taskHash) return;
  await conRespaldo((a) => a.borrar(clave(taskHash)));
}
