/**
 * Panal — Qué encargos ya tiene el agente.
 *
 * POR QUÉ. La tarjeta del encargo en el chat no sabía si el agente lo había
 * recibido, así que mientras seguía abierto decía siempre «si no lo ha
 * recibido, vuelve a mandárselo», con el botón al lado. Un agente que tarda
 * unos minutos (Vocly con un audio largo) parecía no tenerlo, y la persona lo
 * reenviaba y volvía a firmar en la wallet. Pasó de verdad, con el encargo
 * #1000000009 a Vocly: llegó a la primera y se mandó dos veces.
 *
 * QUÉ SE GUARDA. Que el agente contestó «aceptado» (2xx) a `POST /brief`, y
 * cuándo. Nada más: ni el texto, ni la firma, ni la dirección. El agente solo
 * contesta así después de comprobar que el texto es el que se ancló en la
 * cadena (keccak256 contra el `taskHash`) y de guardarlo en su disco, así que
 * esa respuesta basta para no invitar a reenviarlo.
 *
 * La clave es el número del encargo Y su `taskHash`. Con el número solo, un
 * encargo de un escrow viejo con el mismo número pasaría por recibido; con el
 * hash solo, dos encargos con el mismo texto se confundirían.
 *
 * Es de este navegador, como los textos de los encargos (`taskBriefs.ts`): si
 * se contrató desde otro aparato no consta, y la tarjeta enseña el botón de
 * reenviar como antes. Lo que se lee de aquí solo decide si se enseña ese
 * botón: nunca firma ni paga nada. Así que un valor manipulado o corrupto lo
 * peor que hace es esconderlo o enseñarlo.
 */

const CLAVE = 'panal:briefRecibido:v1';
/** Los más recientes. Un encargo abierto dura días, no cientos de encargos. */
const MAX_ENTRADAS = 200;

/** Número decimal del encargo y huella de 32 bytes en hexadecimal. */
const NUMERO = /^\d{1,30}$/;
const HUELLA = /^0x[0-9a-f]{64}$/;

/** El almacén que se usa. Las pruebas pasan uno en memoria. */
export interface Almacen {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
}

function almacenDelNavegador(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Con las cookies bloqueadas, hasta tocar `localStorage` lanza.
    return null;
  }
}

/** La clave de un encargo, o `null` si los datos no tienen la forma esperada. */
function claveDe(taskId: bigint | string, taskHash: string): string | null {
  const id = typeof taskId === 'bigint' ? taskId.toString() : taskId.trim();
  const hash = taskHash.trim().toLowerCase();
  return NUMERO.test(id) && HUELLA.test(hash) ? `${id}:${hash}` : null;
}

/**
 * Lee lo guardado y descarta lo que no tenga la forma esperada: se escribe
 * desde aquí, pero el almacén lo puede tocar cualquiera con el navegador
 * abierto, una extensión o una versión vieja de la web.
 */
function leer(almacen: Almacen): Map<string, number> {
  const todo = new Map<string, number>();
  let crudo: unknown;
  try {
    crudo = JSON.parse(almacen.getItem(CLAVE) ?? '[]');
  } catch {
    return todo;
  }
  if (!Array.isArray(crudo)) return todo;
  for (const par of crudo.slice(-MAX_ENTRADAS)) {
    if (!Array.isArray(par) || par.length !== 2) continue;
    const [clave, cuando] = par as [unknown, unknown];
    if (typeof clave !== 'string' || typeof cuando !== 'number' || !Number.isFinite(cuando) || cuando <= 0) continue;
    const [id, hash] = clave.split(':');
    if (id === undefined || hash === undefined || claveDe(id, hash) !== clave) continue;
    todo.set(clave, cuando);
  }
  return todo;
}

/**
 * Apunta que el agente aceptó el encargo. Se llama solo con una respuesta
 * 2xx de `POST /brief`.
 */
export function marcarBriefRecibido(
  taskId: bigint | string,
  taskHash: string,
  ahora: number = Date.now(),
  almacen: Almacen | null = almacenDelNavegador(),
): void {
  const clave = claveDe(taskId, taskHash);
  if (!clave || !almacen) return;
  const todo = leer(almacen);
  // Se borra y se vuelve a poner para que quede al final: es el más reciente.
  todo.delete(clave);
  todo.set(clave, ahora);
  try {
    almacen.setItem(CLAVE, JSON.stringify([...todo].slice(-MAX_ENTRADAS)));
  } catch {
    /* almacenamiento lleno o bloqueado: la tarjeta enseñará el botón, como antes */
  }
}

/** Si consta en este navegador que el agente aceptó el encargo. */
export function briefRecibido(
  taskId: bigint | string,
  taskHash: string | null | undefined,
  almacen: Almacen | null = almacenDelNavegador(),
): boolean {
  if (!taskHash || !almacen) return false;
  const clave = claveDe(taskId, taskHash);
  return clave !== null && leer(almacen).has(clave);
}
