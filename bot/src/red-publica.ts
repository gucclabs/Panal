/**
 * Panal — pedir a direcciones que escribió otro, sin salir de internet.
 *
 * ESTE ARCHIVO ESTÁ DOS VECES, igual byte a byte: en `sdk/src/` y en
 * `bot/src/`, que no depende del SDK. Una prueba del bot compara las dos
 * copias: si cambias una, copia la otra.
 *
 * La dirección de un agente la escribe él en su ficha. Mirar el nombre antes de
 * pedir no basta: entre esa mirada y la conexión, su DNS puede contestar otra
 * cosa —la primera vez una IP pública; la segunda 169.254.169.254, donde los
 * proveedores dejan las credenciales de la máquina—. Por eso `fetchPublic`
 * mira la IP a la que se va a conectar, en el momento de conectar.
 *
 * En el navegador no se puede elegir la IP, ni hace falta: ahí no hay red
 * interna de un servidor que proteger. Se usa `fetch` tal cual.
 */

/* ── Qué IP es de internet ──────────────────────────────────────────────── */

/** Los cuatro números de una IPv4, o null. Con un cero delante no vale: hay quien lee «012» en octal. */
function octetos(ip: string): number[] | null {
  const partes = ip.split('.');
  if (partes.length !== 4 || !partes.every((n) => /^(?:0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255)) return null;
  return partes.map(Number);
}

/** Los ocho grupos de una IPv6, o null. Entiende la zona («%eth0») y la cola en IPv4 («::ffff:1.2.3.4»). */
function grupos(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]!;
  if (s.includes('.')) {
    const corte = s.lastIndexOf(':') + 1;
    const v4 = octetos(s.slice(corte));
    if (!v4) return null;
    s = `${s.slice(0, corte)}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`;
  }
  const mitades = s.split('::');
  if (mitades.length > 2) return null;
  const [antes, despues] = [mitades[0], mitades[1]].map((m) => (m ? m.split(':') : []));
  const ceros = 8 - antes!.length - despues!.length;
  if (mitades.length === 2 ? ceros < 1 : ceros !== 0) return null;
  const todos = [...antes!, ...Array<string>(ceros).fill('0'), ...despues!];
  return todos.every((g) => /^[0-9a-f]{1,4}$/.test(g)) ? todos.map((g) => parseInt(g, 16)) : null;
}

/**
 * ¿Esta IP NO es de internet? La propia máquina, una red privada, los metadatos
 * de la nube o un rango reservado. Lo que no se entiende cuenta como privado.
 *
 * En IPv6 va al revés que una lista de prohibidas: solo vale lo que hoy se
 * reparte como internet (2000::/3). Las que llevan una IPv4 dentro —mapeadas,
 * NAT64 y 6to4— se juzgan por ella.
 */
export function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const g = grupos(ip);
    if (!g) return true;
    const v4 = (i: number) => isPrivateIp(`${g[i]! >> 8}.${g[i]! & 255}.${g[i + 1]! >> 8}.${g[i + 1]! & 255}`);
    const ceros = (desde: number, hasta: number) => g.slice(desde, hasta).every((n) => n === 0);
    if (ceros(0, 5) && g[5] === 0xffff) return v4(6);
    if (g[0] === 0x64 && g[1] === 0xff9b && ceros(2, 6)) return v4(6);
    if (g[0] === 0x2002) return v4(1);
    if (g[0]! >> 13 !== 1) return true;
    return (
      (g[0] === 0x2001 && (g[1]! < 0x200 || g[1] === 0xdb8)) || // Teredo y demás túneles; y la de ejemplo
      (g[0] === 0x3fff && g[1]! < 0x1000) // también de ejemplo
    );
  }

  const o = octetos(ip);
  if (!o) return true;
  const [a, b, c] = o as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 || // multicast y reservadas
    (a === 100 && b >= 64 && b <= 127) || // CGNAT; ahí están los metadatos de Alibaba
    (a === 169 && b === 254) || // los metadatos de casi todas las nubes
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // los metadatos de Oracle; y la de ejemplo
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    ip === '168.63.129.16' // la puerta interna de Azure, que lleva una IP de internet
  );
}

/** Nombres que llevan a la propia máquina o a su red sin pasar por el DNS público. */
export function isLocalHostname(host: string): boolean {
  return /(?:^|\.)(?:localhost|local|internal)\.?$/i.test(host);
}

/**
 * Con qué se cuentan las peticiones de una IP: ella misma, o su red /64 si es
 * IPv6. A un solo cliente le dan una /64 entera, así que ahí el cliente es la
 * red y no la dirección.
 */
export function rateLimitKey(ip: string): string {
  const g = ip.includes(':') ? grupos(ip) : null;
  if (!g) return ip;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  return `${g.slice(0, 4).map((n) => n.toString(16)).join(':')}::/64`;
}

/* ── Pedir ──────────────────────────────────────────────────────────────── */

type Direccion = { address: string; family: number };
type Resolver = (host: string, opciones: object, listo: (err: Error | null, dirs?: Direccion[]) => void) => void;

export interface FetchPublicInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  signal?: AbortSignal;
  /** Deja pedir a la red interna. SOLO para desarrollo y pruebas. */
  allowPrivate?: boolean;
  /** Quién traduce los nombres a IP. Solo para las pruebas. */
  lookup?: Resolver;
}

/** La dirección lleva a la red interna: no se ha pedido nada. */
export class PrivateAddressError extends Error {
  override name = 'PrivateAddressError';
}

/**
 * Los módulos de Node, o null en el navegador. El nombre va en una variable
 * para que los empaquetadores de navegador no intenten resolver `node:…`.
 */
async function modulosDeNode() {
  if (!(globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node) return null;
  const traer = (modulo: string) => import(/* @vite-ignore */ modulo);
  const [dns, http, https, stream, zlib] = await Promise.all(['node:dns', 'node:http', 'node:https', 'node:stream', 'node:zlib'].map(traer));
  return {
    lookup: dns.lookup as Resolver,
    http: http as typeof import('node:http'),
    https: https as typeof import('node:https'),
    stream: stream as typeof import('node:stream'),
    zlib: zlib as typeof import('node:zlib'),
  };
}
type Node = NonNullable<Awaited<ReturnType<typeof modulosDeNode>>>;

/** La respuesta de Node como una `Response` de las de siempre, ya descomprimida. */
function comoResponse(res: import('node:http').IncomingMessage, node: Node): Response {
  const headers = new Headers();
  for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
  const status = res.statusCode ?? 0;
  if (status === 204 || status === 205 || status === 304) {
    res.resume();
    return new Response(null, { status, headers });
  }
  let cuerpo: import('node:stream').Readable = res;
  // Se pide sin comprimir, pero un servidor puede no hacer caso.
  const como = (headers.get('content-encoding') ?? '').trim().toLowerCase();
  if (como && como !== 'identity') {
    const abrir =
      como === 'gzip' || como === 'x-gzip'
        ? node.zlib.createGunzip()
        : como === 'deflate'
          ? node.zlib.createInflate()
          : como === 'br'
            ? node.zlib.createBrotliDecompress()
            : null;
    if (!abrir) throw new Error(`La respuesta viene comprimida con «${como.slice(0, 40)}», que no se pidió.`);
    cuerpo = node.stream.pipeline(res, abrir, () => undefined);
  }
  return new Response(node.stream.Readable.toWeb(cuerpo) as ReadableStream, { status, headers });
}

/**
 * `fetch` para una dirección que escribió otro: solo se conecta a IP de
 * internet y no sigue redirecciones (devuelve la 3xx tal cual; en el navegador
 * lanza). Quien la use tiene que leer la respuesta con tope de bytes.
 *
 * Lanza `PrivateAddressError` si la dirección lleva a la red interna.
 */
export async function fetchPublic(url: string | URL, init: FetchPublicInit = {}): Promise<Response> {
  const { method = 'GET', headers = {}, body, signal, allowPrivate = false } = init;
  const node = await modulosDeNode();
  if (!node) return fetch(url, { method, headers, body: body as RequestInit['body'], signal, redirect: 'error' });

  const destino = new URL(url);
  if (destino.protocol !== 'https:' && destino.protocol !== 'http:') throw new Error(`Protocolo no permitido: ${destino.protocol}`);
  const host = destino.hostname.replace(/^\[|\]$/g, '');
  // Una IP escrita tal cual no pasa por el DNS: se mira aquí.
  const esIp = host.includes(':') || octetos(host) !== null;
  if (!allowPrivate && (isLocalHostname(host) || (esIp && isPrivateIp(host)))) {
    throw new PrivateAddressError(`La URL apunta a una dirección interna (${host}): se rechaza.`);
  }

  const resolver = init.lookup ?? node.lookup;
  const lookup = (nombre: string, opciones: { all?: boolean }, listo: (err: Error | null, dir?: string | Direccion[], familia?: number) => void) => {
    resolver(nombre, { ...opciones, all: true }, (err, dirs = []) => {
      if (err) return listo(err);
      // Con que UNA sea interna no se pide: quien controla el DNS puede mandar
      // varias y dejar que la conexión acabe en la que le conviene.
      const mala = allowPrivate ? undefined : dirs.find((d) => isPrivateIp(d.address));
      if (mala) return listo(new PrivateAddressError(`${nombre} resuelve a una dirección interna (${mala.address}): se rechaza.`));
      if (!dirs[0]) return listo(new Error(`${nombre} no resuelve a ninguna dirección.`));
      if (opciones.all) listo(null, dirs);
      else listo(null, dirs[0].address, dirs[0].family);
    });
  };

  return new Promise<Response>((resolve, reject) => {
    const falla = (err: unknown) => reject(signal?.aborted ? signal.reason : err);
    const peticion = node[destino.protocol === 'https:' ? 'https' : 'http'].request(destino, {
      method,
      headers: { accept: '*/*', 'user-agent': 'node', ...headers, 'accept-encoding': 'identity' },
      lookup: lookup as never,
      // Una conexión por petición: así ninguna aprovecha la que abrió otra.
      agent: false,
      signal,
    });
    peticion.on('error', falla);
    // Un 101 cierra la conexión sin error ni respuesta.
    peticion.on('close', () => falla(new Error('El servidor cerró la conexión sin contestar.')));
    peticion.on('response', (res) => {
      try {
        resolve(comoResponse(res, node));
      } catch (err) {
        res.destroy();
        falla(err);
      }
    });
    peticion.end(body);
  });
}
