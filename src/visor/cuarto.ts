/**
 * Panal — el cuarto aislado donde se mira un archivo sin abrirlo.
 *
 * Un archivo que manda un desconocido no se lee en la página: un fallo del
 * programa que lo interpreta sería código corriendo en panal.lat, con la wallet
 * conectada al lado. Se lee aquí:
 *
 *   · Un marco `sandbox` sin origen (`null`): para el navegador es otra web. No
 *     ve la página, ni lo que guarda, ni la wallet.
 *   · Una política que no deja salir nada: ni red, ni imágenes, ni scripts de
 *     fuera. Lo único que corre es `ARRANQUE` (`arranque.ts`), por su huella.
 *   · Dentro, un obrero que hace la lectura entera. Si el archivo está hecho
 *     para no acabar nunca, se le quita el suelo: se borra el marco y muere.
 *
 * De ahí solo salen datos por un canal (`tipos.ts` los comprueba uno a uno).
 *
 * El marco es `srcdoc` y no una página nuestra a propósito: en la app, Capacitor
 * mete su puente en cada HTML que sirve, y en los WebView viejos ese puente lo
 * ven todos los marcos. Un obrero no lo ve en ninguno.
 */
import { ARRANQUE, HUELLA } from './arranque';
import { FalloAlVer, type MotivoDeNo } from './tipos';
import urlPdf from './obrero/pdf?worker&url';
import urlPrincipal from './obrero/principal?worker&url';

const PLANO =
  '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
  `default-src 'none'; script-src '${HUELLA}'; worker-src blob:; media-src blob:; base-uri 'none'; form-action 'none'` +
  `"><meta name="referrer" content="no-referrer"></head><body><script>${ARRANQUE}</script></body></html>`;

/** Un marco nuevo, ya arrancado cuando llama a `listo`. */
export function crearMarco(listo: (ventana: Window) => void): HTMLIFrameElement {
  const marco = document.createElement('iframe');
  marco.setAttribute('sandbox', 'allow-scripts');
  marco.setAttribute('referrerpolicy', 'no-referrer');
  marco.addEventListener('load', () => marco.contentWindow && listo(marco.contentWindow), { once: true });
  marco.srcdoc = PLANO;
  return marco;
}

const URLS = { principal: urlPrincipal, pdf: urlPdf };
export type ClaseDeObrero = keyof typeof URLS;

const codigos: Partial<Record<ClaseDeObrero, Promise<string>>> = {};

/** El programa del obrero, como texto: el cuarto no tiene red para ir a buscarlo. */
function codigoDe(clase: ClaseDeObrero): Promise<string> {
  const pedido = (codigos[clase] ??= fetch(URLS[clase]).then(async (r) => {
    // Durante un despliegue, un archivo que ya no está responde 200 con la portada.
    if (!r.ok || !/javascript/i.test(r.headers.get('content-type') ?? '')) throw new FalloAlVer('tiempo');
    return r.text();
  }));
  pedido.catch(() => delete codigos[clase]);
  return pedido;
}

/** Si este navegador puede hacer el cuarto. Los PDF piden algo más: pintar sin página. */
export function hayCuarto(clase: ClaseDeObrero): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof MessageChannel !== 'undefined' &&
    typeof createImageBitmap !== 'undefined' &&
    typeof Blob.prototype.arrayBuffer === 'function' &&
    (clase !== 'pdf' || typeof OffscreenCanvas !== 'undefined')
  );
}

const MOTIVOS: readonly MotivoDeNo[] = ['formato', 'cerrado', 'roto', 'grande', 'tiempo', 'navegador'];

export class Cuarto {
  readonly #marco: HTMLIFrameElement;
  readonly #puerto: MessagePort;
  readonly #esperas = new Map<number, { bien: (dato: unknown) => void; mal: (e: FalloAlVer) => void; reloj: number }>();
  #n = 0;
  #cerrado = false;

  private constructor(marco: HTMLIFrameElement, puerto: MessagePort) {
    this.#marco = marco;
    this.#puerto = puerto;
    puerto.onmessage = (e: MessageEvent) => {
      const m = e.data as { id?: unknown; dato?: unknown; fallo?: unknown } | null;
      const espera = typeof m?.id === 'number' ? this.#esperas.get(m.id) : undefined;
      if (!m || !espera) return;
      this.#esperas.delete(m.id as number);
      clearTimeout(espera.reloj);
      if (m.fallo === undefined) espera.bien(m.dato);
      else espera.mal(new FalloAlVer(MOTIVOS.find((x) => x === m.fallo) ?? 'roto'));
    };
  }

  static async abrir(clase: ClaseDeObrero): Promise<Cuarto> {
    if (!hayCuarto(clase)) throw new FalloAlVer('navegador');
    const codigo = await codigoDe(clase);
    return new Promise((bien, mal) => {
      const canal = new MessageChannel();
      const marco = crearMarco((ventana) => ventana.postMessage({ obrero: codigo }, '*', [canal.port2]));
      marco.setAttribute('aria-hidden', 'true');
      marco.tabIndex = -1;
      marco.style.cssText = 'position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none;inset-inline-start:-9px;top:0';
      const reloj = window.setTimeout(() => {
        marco.remove();
        canal.port1.close();
        mal(new FalloAlVer('navegador'));
      }, 12_000);
      canal.port1.onmessage = () => {
        clearTimeout(reloj);
        bien(new Cuarto(marco, canal.port1));
      };
      document.body.appendChild(marco);
    });
  }

  /** Le pide algo al obrero. Si no contesta a tiempo, se cierra el cuarto entero. */
  pedir(que: string, datos: Record<string, unknown> = {}, plazoMs = 25_000): Promise<unknown> {
    if (this.#cerrado) return Promise.reject(new FalloAlVer('tiempo'));
    const id = ++this.#n;
    return new Promise((bien, mal) => {
      const reloj = window.setTimeout(() => this.cerrar(), plazoMs);
      this.#esperas.set(id, { bien, mal, reloj });
      this.#puerto.postMessage({ ...datos, que, id });
    });
  }

  cerrar(): void {
    if (this.#cerrado) return;
    this.#cerrado = true;
    this.#marco.remove();
    this.#puerto.close();
    for (const { mal, reloj } of this.#esperas.values()) {
      clearTimeout(reloj);
      mal(new FalloAlVer('tiempo'));
    }
    this.#esperas.clear();
  }
}
