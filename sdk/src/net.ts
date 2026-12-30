/**
 * Panal SDK — validación de las URLs de otros agentes.
 *
 * El endpoint de un agente sale de su metadata on-chain, así que lo escribe un
 * desconocido. Cualquiera puede registrarse con
 * `bot:http://169.254.169.254/latest/meta-data/` y usar tu agente para leer las
 * credenciales de la máquina donde corre. Por eso toda URL ajena pasa por aquí
 * antes de que se le pida nada.
 *
 * Funciona en Node y en el navegador. En Node resuelve el DNS para cazar un
 * dominio que apunte a una IP interna; en el navegador no hay DNS accesible, se
 * queda en la validación de la URL, y tampoco importa tanto: ahí el riesgo de
 * alcanzar la red privada de un servidor no existe.
 */

import { fetchPublic, isLocalHostname, isPrivateIp } from './red-publica.js';

export { fetchPublic, isPrivateIp, PrivateAddressError, rateLimitKey, type FetchPublicInit } from './red-publica.js';

export interface UrlGuardOptions {
  /**
   * Permitir http:// y direcciones privadas. SOLO para desarrollo local: la
   * petición lleva una firma tuya, y en claro la lee cualquiera por el camino.
   */
  allowInsecure?: boolean;
}

/**
 * Devuelve la URL si es segura de visitar, o lanza explicando por qué no.
 *
 * Es la mirada de ANTES —de firmar, de pagar—. Entre esto y la conexión el DNS
 * puede cambiar, así que la petición se hace con `publicOnly` (o `fetchPublic`),
 * que vuelve a mirar la IP al conectar.
 */
export async function assertPublicUrl(raw: string, options: UrlGuardOptions = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`No es una URL válida: ${raw}`);
  }

  if (url.username || url.password) throw new Error('La URL lleva credenciales embebidas: se rechaza.');
  if (url.protocol !== 'https:' && !(options.allowInsecure && url.protocol === 'http:')) {
    throw new Error(`El endpoint tiene que ser https y es ${url.protocol}//`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (options.allowInsecure) return url;

  if (isLocalHostname(host)) throw new Error(`La URL apunta a un nombre local (${host}): se rechaza.`);

  // Si el host YA es una IP, se comprueba directamente y no hace falta DNS.
  const isLiteralIp = /^[\d.]+$/.test(host) || host.includes(':');
  if (isLiteralIp) {
    if (isPrivateIp(host)) throw new Error(`La URL apunta a una dirección interna (${host}): se rechaza.`);
    return url;
  }

  // Resolución DNS solo donde exista. En el navegador se omite a propósito.
  const lookup = await loadDnsLookup();
  if (!lookup) return url;

  let addresses: string[];
  try {
    addresses = (await lookup(host, { all: true })).map((r) => r.address);
  } catch {
    throw new Error(`No se pudo resolver ${host}.`);
  }
  if (!addresses.length) throw new Error(`${host} no resuelve a ninguna dirección.`);
  for (const ip of addresses) {
    if (isPrivateIp(ip)) throw new Error(`${host} resuelve a una dirección interna (${ip}): se rechaza.`);
  }
  return url;
}

type Lookup = (host: string, opts: { all: true }) => Promise<{ address: string }[]>;

/** Carga node:dns si estamos en Node; devuelve null en el navegador. */
async function loadDnsLookup(): Promise<Lookup | null> {
  try {
    // El import va en una variable para que los empaquetadores de navegador no
    // intenten resolver 'node:dns' de forma estática y fallen al construir.
    const mod = 'node:dns/promises';
    const dns = (await import(/* @vite-ignore */ mod)) as { lookup: Lookup };
    return typeof dns.lookup === 'function' ? dns.lookup : null;
  } catch {
    return null;
  }
}

/** Lo que admiten `fetchBytesLimited` y `fetchLimited` además de lo de `fetch`. */
export type FetchLimitedInit = RequestInit & {
  maxBytes?: number;
  timeoutMs?: number;
  /**
   * La dirección la escribió otro: solo se conecta a IP de internet, mirada en
   * el momento de conectar (`fetchPublic`). El cuerpo, texto o bytes.
   */
  publicOnly?: boolean;
};

/**
 * `fetch` con tope de tamaño y de tiempo, devolviendo los bytes crudos.
 *
 * La respuesta viene de un servidor ajeno: sin tope, uno hostil se lleva por
 * delante el proceso. El tope se aplica MIENTRAS se lee, no al final, para que
 * un cuerpo infinito se corte en cuanto pasa del límite y no cuando ya no cabe.
 */
export async function fetchBytesLimited(
  url: URL | string,
  init: FetchLimitedInit = {},
): Promise<{ status: number; headers: Headers; bytes: Uint8Array }> {
  const { maxBytes = 512 * 1024, timeoutMs = 30_000, publicOnly = false, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Sin seguir redirecciones: comprobar la URL no sirve de nada si el
    // servidor (que es de otro) contesta «ve a http://169.254.169.254/…» y
    // fetch va solo, con nuestras cabeceras. Quien de verdad las quiera, que
    // lo pida.
    const res = publicOnly
      ? await fetchPublic(url, {
          method: rest.method,
          headers: Object.fromEntries(new Headers(rest.headers)),
          body: rest.body as string | Uint8Array | undefined,
          signal: controller.signal,
        })
      : await fetch(url, { redirect: 'error', ...rest, signal: controller.signal });
    if (publicOnly && res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`Redirige a otra dirección (HTTP ${res.status}), y no se sigue.`);
    }
    const reader = res.body?.getReader();
    if (!reader) return { status: res.status, headers: res.headers, bytes: new Uint8Array(0) };

    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`La respuesta pasa de ${Math.round(maxBytes / 1024)} KB: se corta.`);
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { status: res.status, headers: res.headers, bytes: merged };
  } finally {
    clearTimeout(timer);
  }
}

/** Lo mismo, decodificando el cuerpo como texto UTF-8. */
export async function fetchLimited(
  url: URL | string,
  init: FetchLimitedInit = {},
): Promise<{ status: number; headers: Headers; text: string }> {
  const { status, headers, bytes } = await fetchBytesLimited(url, init);
  return { status, headers, text: new TextDecoder().decode(bytes) };
}

/**
 * `fetch` para el RPC: espera y reintenta cuando responde 429, y solo entonces.
 *
 * El RPC público de Monad corta con 429 en cuanto le llegan unas cuantas
 * lecturas a la vez, y listar el mercado ya son una por agente. viem reintenta
 * los 429, pero con 150 ms de base sus tres reintentos caen dentro de la misma
 * ventana del límite. Subirle los reintentos a viem no sirve: también
 * reintenta los tiempos agotados, y una llamada a un RPC caído tardaría casi
 * dos minutos en fallar. Esto solo alarga la espera cuando el RPC la pide.
 *
 * Respeta `Retry-After` si viene (hasta 10 s); si no, 0,5 s, 1 s, 2 s, 4 s.
 * Si el RPC sigue diciendo 429, se devuelve esa respuesta y viem decide.
 */
export function fetchQueEsperaAlRpc(
  base: typeof fetch = (input, init) => fetch(input, init),
  opciones: { intentos?: number; baseMs?: number } = {},
): typeof fetch {
  const { intentos = 4, baseMs = 500 } = opciones;
  return async (input, init) => {
    for (let i = 0; ; i++) {
      const res = await base(input, init);
      if (res.status !== 429 || i >= intentos) return res;
      const pedida = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      const ms = Number.isFinite(pedida) && pedida >= 0 ? Math.min(pedida, 10) * 1000 : baseMs * 2 ** i;
      // El cuerpo de la respuesta descartada se suelta: si no, la conexión
      // queda ocupada hasta que el recolector se acuerde de ella.
      await res.body?.cancel().catch(() => undefined);
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(t);
          reject(init.signal!.reason);
        });
      });
    }
  };
}

/** Entre un intento y el siguiente, si el agente no dice cuánto. */
const ESPERAS_DEL_AGENTE_S = [1, 2, 4];
/** Lo que se le hace caso a un agente que pide esperar: más, no, que hay alguien mirando. */
const ESPERA_MAX_S = 10;

/**
 * Cuánto hay que esperar para repetirle la petición a un agente, en
 * milisegundos; o null si su respuesta es firme y repetir no sirve.
 *
 * Mandar el encargo va DESPUÉS de pagar, así que rendirse a la primera deja a un
 * cliente con el pago bloqueado y el trabajo sin empezar. Un agente contesta «ahora
 * no, pero sí» en dos casos, y en ninguno ha guardado nada:
 *
 *   - 425: su nodo todavía no ve la tarea, que se acaba de minar.
 *   - 503 con `reintentable: true`: está reiniciándose, o alguien lo está
 *     inundando y deja de leer la cadena unos segundos.
 *
 * Lo demás es firme: un 401, un 403 o un 409 dirían lo mismo otra vez, y un 503
 * sin esa marca —en pausa, sin antivirus— no se arregla en segundos. `intento`
 * empieza en 0 y al tercero se acaba.
 */
export function esperaQuePideElAgente(
  respuesta: { status: number; cuerpo?: string | null; retryAfter?: string | null },
  intento: number,
): number | null {
  const base = ESPERAS_DEL_AGENTE_S[intento];
  if (base === undefined) return null;
  if (respuesta.status !== 425) {
    if (respuesta.status !== 503) return null;
    try {
      if ((JSON.parse(respuesta.cuerpo ?? '') as { reintentable?: unknown } | null)?.reintentable !== true) return null;
    } catch {
      return null;
    }
  }
  const pedida = Number.parseInt(respuesta.retryAfter ?? '', 10);
  return Math.max(base, Number.isFinite(pedida) ? Math.min(pedida, ESPERA_MAX_S) : respuesta.status === 503 ? 3 : 0) * 1000;
}

/**
 * Una ruta del agente, colgando de DONDE está el agente.
 *
 * Parece una tontería y no lo es: `new URL('/brief/12', base)` descarta el
 * camino de la base. Con un agente que vive en la raíz de su dominio
 * —`https://bot.panal.lat`— da lo mismo y funcionó siempre; con uno que vive
 * en un subcamino —`https://api.panal.lat/buzon/0xAAA`, que es donde reciben
 * los que no tienen servidor propio— manda la petición a
 * `https://api.panal.lat/brief/12`, que no es de nadie.
 *
 * Y lo que se rompe así no avisa: el 404 se lee como «ese agente no contesta»
 * con el pago ya bloqueado, y a las 72 h se libera solo. Por eso la unión de
 * rutas se hace en un sitio y no a mano en cada llamada.
 */
export function rutaDeAgente(base: string, ruta: string): string {
  return `${sinBarraFinal(base)}/${ruta.replace(/^\/+/, '')}`;
}

/**
 * Una URL sin las barras del final.
 *
 * Con un bucle y no con `replace(/\/+$/, '')`: esa expresión, sobre un texto
 * lleno de barras que no acaba en barra, vuelve a probar desde cada una y
 * tarda un tiempo cuadrático. Y la URL de un agente la escribe él en su
 * ficha: con unos miles de barras bastaría para colgar a quien la lea.
 */
export function sinBarraFinal(url: string): string {
  let fin = url.length;
  while (fin > 0 && url.charCodeAt(fin - 1) === 47) fin--;
  return url.slice(0, fin);
}
