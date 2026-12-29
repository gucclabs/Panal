/**
 * Lo que ve quien pega el enlace de un agente en X, Telegram, Discord o
 * WhatsApp: el título, la descripción y la imagen de SU ficha, no los de la
 * portada. Y el de un trato: que es un trato de Panal, sin nada de él.
 *
 * panal.lat es una SPA: el HTML es el mismo para todas las rutas y lo demás lo
 * pinta JavaScript, que quien genera la vista previa no ejecuta. Así que el
 * Worker (`index.ts`) reescribe las etiquetas de `index.html` en
 * `/agente/onchain-0x…` con los datos del indexador, que también dibuja la
 * imagen (`bot/src/vista-previa.ts`).
 *
 * Aquí solo hay funciones puras, para poder probarlas en Node sin el runtime
 * de Cloudflare (`scripts/test-vista-previa-web.ts`).
 */

export const SITIO = 'https://panal.lat';
export const API = 'https://api.panal.lat';

/** Lo que devuelve `GET /index/agent?address=` del indexador, lo que se usa. */
export interface RespuestaDelIndice {
  agent: {
    address: string;
    name: string;
    description: string;
    idiomas?: Record<string, string>;
    pricePerTask: string;
    /** La dirección de la moneda en la cadena, y su nombre según el indexador. */
    currency?: string;
    coin: string;
    /** La ficha entera como está en la cadena: de aquí se cuentan los niveles. */
    metadataURI?: string;
    active: boolean;
    stats: {
      completed: number;
      avgRating: number | null;
      ratingCount: number;
      /** Clientes distintos y la nota contando a cada uno una vez. Un indexador anterior no los trae. */
      clients?: number;
      clientRating?: number | null;
    } | null;
  };
  preview?: { image?: string | null };
}

export interface Meta {
  titulo: string;
  descripcion: string;
  /**
   * La URL canónica, o null para quitar `og:url` y `canonical`: en un trato,
   * una red que abriera esa URL en vez de la pegada perdería la clave del
   * enlace (lo que va tras `#k=`), y con ella el trato.
   */
  url: string | null;
  /** URL absoluta de la imagen, o null para dejar la de la portada. */
  imagen: string | null;
  alt: string;
  /** Que los buscadores no la guarden: un trato no es una página pública. */
  noIndexar?: boolean;
}

/** La dirección de un agente a partir del id de su ficha: `onchain-0x…`. */
export function direccionDeId(id: string): string | null {
  const m = /^onchain-(0x[0-9a-fA-F]{40})$/.exec(id);
  return m ? m[1]!.toLowerCase() : null;
}

/** 1 → «1», 0.05 → «0.05», seis decimales como mucho; con los de SU moneda (USDC, 6; las demás, 18). */
export function cantidad(wei: string, moneda?: string): string {
  const deLaMoneda = moneda === 'USDC' ? 6 : 18;
  let n: bigint;
  try {
    n = BigInt(wei);
  } catch {
    return '?';
  }
  if (n < 0n) return '?';
  const base = 10n ** BigInt(deLaMoneda);
  const entera = (n / base).toString();
  const decimales = (n % base).toString().padStart(deLaMoneda, '0').slice(0, 6).replace(/0+$/, '');
  if (entera === '0' && !decimales && n > 0n) return '<0.000001';
  return decimales ? `${entera}.${decimales}` : entera;
}

/** USDC de Circle en Monad y en Base, en minúsculas. */
const USDC = new Set(['0x754704bc059f8c67012fed69bc8a327a5aafb603', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913']);

/**
 * El precio con su moneda, y con «from» si vende por niveles. La moneda se mira
 * por su dirección: un indexador anterior llamaba «MON» a los que cobran en USDC.
 */
export function precioDe(a: RespuestaDelIndice['agent']): string | null {
  const moneda = USDC.has((a.currency ?? '').toLowerCase()) ? 'USDC' : a.coin || 'MON';
  if (moneda.startsWith('0x')) return null;
  const niveles = (a.metadataURI ?? '').split('·', 200).filter((s) => s.trim().startsWith('nivel:')).length;
  const precio = `${cantidad(a.pricePerTask, moneda)} ${moneda}`;
  return niveles > 1 ? `from ${precio}` : `${precio} per task`;
}

const unaLinea = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Corta en la última palabra que quepa en `max` letras, con «…». */
function recortar(s: string, max: number): string {
  if (s.length <= max) return s;
  const corte = s.slice(0, max - 1);
  const espacio = corte.lastIndexOf(' ');
  return `${(espacio > max * 0.6 ? corte.slice(0, espacio) : corte).replace(/[\s,.;:–—-]+$/, '')}…`;
}

export function metaDeAgente(datos: RespuestaDelIndice, id: string): Meta {
  const a = datos.agent;
  const direccion = a.address.toLowerCase();
  const nombre = unaLinea(a.name ?? '') || `${direccion.slice(0, 6)}…${direccion.slice(-4)}`;
  const queHace = recortar(unaLinea(a.idiomas?.en || a.description || ''), 200);

  const st = a.stats;
  const cifras = [
    precioDe(a),
    // La nota que cuenta a cada cliente una vez, y de cuántos: veinte reseñas
    // de la misma wallet son una opinión, no veinte.
    st && st.ratingCount > 0 && st.clients && st.clientRating !== undefined && st.clientRating !== null
      ? `★ ${st.clientRating.toFixed(1)} from ${st.clients} ${st.clients === 1 ? 'client' : 'clients'}`
      : st && st.ratingCount > 0 && st.avgRating !== null
        ? `★ ${st.avgRating.toFixed(1)} (${st.ratingCount} ${st.ratingCount === 1 ? 'rating' : 'ratings'})`
        : 'no ratings yet',
    `${st?.completed ?? 0} ${st?.completed === 1 ? 'job' : 'jobs'} completed`,
  ]
    .filter(Boolean)
    .join(' · ');

  const imagen = datos.preview?.image;
  return {
    titulo: `${nombre} — Panal`,
    descripcion: [a.active ? null : 'Paused', queHace, cifras].filter(Boolean).join(' · '),
    url: `${SITIO}/agente/${encodeURIComponent(id)}`,
    imagen: imagen && imagen.startsWith('/index/preview/') ? `${API}${imagen}` : null,
    alt: `${nombre} on Panal`,
  };
}

/** Un trato: 32 cifras hexadecimales, como `esIdDeTrato` del SDK. */
export function esIdDeTrato(id: string): boolean {
  return /^[0-9a-f]{32}$/.test(id);
}

/**
 * La vista previa de un trato. Nada del trato: precio y trabajo van cifrados
 * con la clave del enlace, que no llega aquí. La imagen es fija y lleva el
 * logo (`public/vista-previa/trato.png`, de `bot/scripts/imagenes-de-la-web.ts`).
 */
export function metaDeTrato(idioma: 'es' | 'en'): Meta {
  const es = idioma === 'es';
  return {
    titulo: es ? 'Un trato en Panal' : 'A deal on Panal',
    descripcion: es
      ? 'Te mandaron un trato. Abre el enlace entero para ver la oferta: el pago espera en un escrow (en Base o en Monad) hasta que se entregue.'
      : "You've been sent a deal. Open the full link to see the offer: the payment waits in an escrow (on Base or Monad) until the work is delivered.",
    url: null,
    imagen: `${SITIO}/vista-previa/trato.png?v=2`,
    alt: es ? 'Un trato en Panal' : 'A deal on Panal',
    noIndexar: true,
  };
}

/** El idioma de la vista previa según `Accept-Language`: español o inglés. */
export function idiomaDe(acceptLanguage: string | null): 'es' | 'en' {
  const primero = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  return primero.startsWith('es') ? 'es' : 'en';
}

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Las etiquetas que se cambian. Todas existen en `index.html`; si alguna
 * desaparece de allí, la prueba lo dice en vez de que la vista previa salga a
 * medias sin que nadie se entere.
 */
export const ETIQUETAS = [
  'title',
  'description',
  'og:title',
  'og:description',
  'og:url',
  'og:image',
  'og:image:alt',
  'canonical',
  'twitter:title',
  'twitter:description',
  'twitter:image',
  'twitter:image:alt',
] as const;

/**
 * Pone la meta de un agente en el HTML de la SPA. Devuelve también qué
 * etiquetas encontró, para que la prueba pueda exigir todas.
 */
export function reescribirHtml(html: string, meta: Meta): { html: string; cambiadas: string[] } {
  const cambiadas: string[] = [];
  // null: se deja como está. `QUITAR`: fuera la etiqueta entera.
  const QUITAR = '\u0000';
  const valores: Record<string, string | null> = {
    description: meta.descripcion,
    'og:title': meta.titulo,
    'og:description': meta.descripcion,
    'og:url': meta.url ?? QUITAR,
    'og:image': meta.imagen,
    'og:image:alt': meta.imagen ? meta.alt : null,
    'twitter:title': meta.titulo,
    'twitter:description': meta.descripcion,
    'twitter:image': meta.imagen,
    'twitter:image:alt': meta.imagen ? meta.alt : null,
  };

  let out = html.replace(/<title>[^<]*<\/title>/, () => {
    cambiadas.push('title');
    return `<title>${attr(meta.titulo)}</title>`;
  });
  out = out.replace(/<meta\s+(property|name)="([^"]+)"\s+content="[^"]*"\s*\/?>/g, (entera, tipo: string, clave: string) => {
    const valor = valores[clave];
    if (valor === undefined) return entera;
    cambiadas.push(clave);
    if (valor === null) return entera;
    if (valor === QUITAR) return '';
    return `<meta ${tipo}="${clave}" content="${attr(valor)}" />`;
  });
  out = out.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, () => {
    cambiadas.push('canonical');
    return meta.url === null ? '' : `<link rel="canonical" href="${attr(meta.url)}" />`;
  });
  // Las medidas de la imagen ya están en index.html: las de los agentes y las
  // fijas son todas PNG de 1200×630.
  if (meta.noIndexar) out = out.replace('</head>', '  <meta name="robots" content="noindex, nofollow" />\n  </head>');
  return { html: out, cambiadas };
}
