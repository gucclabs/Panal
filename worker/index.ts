/**
 * El Worker de panal.lat. La web sigue siendo estática: Cloudflare sirve
 * `dist/` sin pasar por aquí, salvo las rutas de `assets.run_worker_first` en
 * `wrangler.jsonc`, que hoy son las fichas de los agentes (`/agente/*`) y los
 * tratos (`/trato/*`).
 *
 * En esas, el HTML de la SPA sale con el título, la descripción y la imagen de
 * ESE agente (ver `vista-previa.ts`), que es lo que leen X, Telegram, Discord o
 * WhatsApp al pegar el enlace. A la persona que abre la ficha le llega la misma
 * página de siempre con otro título.
 *
 * Si algo falla —el indexador no contesta, tarda, o el agente no existe— se
 * sirve la página tal cual: la vista previa genérica es mejor que una ficha que
 * no carga.
 *
 * Un trato no pregunta a nadie: su vista previa es fija (`metaDeTrato`), sin
 * `og:url` ni `canonical` —para que ninguna red rehaga el enlace sin la clave
 * de detrás de `#k=`— y fuera de los buscadores.
 */

import { CABECERAS } from './cabeceras';
import {
  API,
  direccionDeId,
  esIdDeTrato,
  idiomaDe,
  metaDeAgente,
  metaDeTrato,
  reescribirHtml,
  type Meta,
  type RespuestaDelIndice,
} from './vista-previa';

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Lo que se espera al indexador antes de servir la página sin más. */
const ESPERA_MS = 1_500;
/** Lo que Cloudflare guarda la respuesta del indexador en cada centro de datos. */
const CACHE_S = 60;

/**
 * Las de un trato, además de las de siempre: que no se guarde en buscadores y
 * que la ruta (con el número del trato) no salga como Referer a ninguna parte.
 */
const CABECERAS_DE_TRATO: Readonly<Record<string, string>> = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

function conCabeceras(respuesta: Response, extra: Readonly<Record<string, string>> = {}): Response {
  const r = new Response(respuesta.body, respuesta);
  for (const [k, v] of Object.entries({ ...CABECERAS, ...extra })) r.headers.set(k, v);
  return r;
}

/** La página con otra meta. El cuerpo ya no es el del archivo: ni su tamaño ni su ETag valen. */
async function conMeta(
  request: Request,
  pagina: Response,
  meta: Meta,
  extra: Readonly<Record<string, string>> = {},
): Promise<Response> {
  const { html } = reescribirHtml(await pagina.clone().text(), meta);
  const cabeceras = new Headers(pagina.headers);
  cabeceras.delete('content-length');
  cabeceras.delete('etag');
  for (const [k, v] of Object.entries({ ...CABECERAS, ...extra })) cabeceras.set(k, v);
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers: cabeceras });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const pagina = await env.ASSETS.fetch(request);
    const ruta = new URL(request.url).pathname;
    const esHtml = (pagina.headers.get('content-type') ?? '').includes('text/html');
    const esGet = request.method === 'GET' || request.method === 'HEAD';

    const trato = /^\/trato\/([^/]+)\/?$/.exec(ruta);
    if (trato) {
      // `/trato/nuevo` es la página de crear uno: esa no lleva la vista previa de un trato.
      if (!esIdDeTrato(trato[1]!) || pagina.status !== 200 || !esHtml || !esGet) {
        return conCabeceras(pagina, CABECERAS_DE_TRATO);
      }
      try {
        return await conMeta(request, pagina, metaDeTrato(idiomaDe(request.headers.get('accept-language'))), CABECERAS_DE_TRATO);
      } catch {
        return conCabeceras(pagina, CABECERAS_DE_TRATO);
      }
    }

    const m = /^\/agente\/([^/]+)\/?$/.exec(ruta);
    let id = '';
    try {
      id = m ? decodeURIComponent(m[1]!) : '';
    } catch {
      // Un %xx roto: no es la ficha de nadie.
    }
    const direccion = direccionDeId(id);
    if (!direccion || pagina.status !== 200 || !esHtml || !esGet) {
      return conCabeceras(pagina);
    }

    try {
      const init: RequestInit & { cf?: Record<string, unknown> } = {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(ESPERA_MS),
        cf: { cacheTtl: CACHE_S, cacheEverything: true },
      };
      const r = await fetch(`${API}/index/agent?address=${direccion}`, init);
      if (!r.ok) return conCabeceras(pagina);
      const datos = (await r.json()) as RespuestaDelIndice;
      if (!datos?.agent?.address) return conCabeceras(pagina);

      return await conMeta(request, pagina, metaDeAgente(datos, id));
    } catch {
      return conCabeceras(pagina);
    }
  },
};
