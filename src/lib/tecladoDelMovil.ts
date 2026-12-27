/**
 * El teclado del teléfono, para que no tape lo que se está escribiendo.
 *
 * Cada navegador hace una cosa al sacarlo. Chrome y Safari dejan la página como
 * estaba y solo encogen lo que se VE (`visualViewport`): una ventana centrada
 * en la página se queda con media ventana detrás del teclado. Firefox y el
 * WebView de la app encogen la página entera. Aquí se mide lo que queda a la
 * vista, y los estilos se colocan con eso:
 *
 *   html[data-teclado]    el teclado está fuera
 *   --alto-visible        lo que se ve, en px
 *   --arriba-visible      cuánto se ha corrido lo que se ve dentro de la página
 *   --bajo-teclado        cuánto tapa por abajo: lo que sube una barra pegada al final
 *
 * Sin teclado no se pone nada: todo lo de siempre se queda como estaba.
 */

import { ponerALaVista } from './deslizar';

/** Menos que esto no es un teclado: es la barra de direcciones, que va y viene. */
const MINIMO_PX = 130;

/** Campos en los que no sale el teclado. */
const SIN_TECLADO = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

export interface Medidas {
  /** El alto sin teclado, el último que se vio con este ancho. */
  libre: number;
  /** Lo que se ve ahora (`visualViewport.height`). */
  visible: number;
  /** Cuánto se ha corrido (`visualViewport.offsetTop`). */
  arriba: number;
  /** El zoom con los dedos: ampliada, se ve menos y no es por el teclado. */
  zoom: number;
  /** Si se está escribiendo en algún sitio. */
  escribiendo: boolean;
}

/** Lo que queda a la vista con el teclado fuera, o `null` si no lo está. */
export function sitioConTeclado(m: Medidas): { alto: number; arriba: number } | null {
  if (!m.escribiendo || m.zoom > 1.05) return null;
  if (m.libre - m.visible < MINIMO_PX) return null;
  return { alto: Math.round(m.visible), arriba: Math.max(0, Math.round(m.arriba)) };
}

export function sacaTeclado(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !SIN_TECLADO.has((el as HTMLInputElement).type);
}

/** Lo que tapa el teclado por abajo, con el final de la página en `fondo`. */
export function tapaPorAbajo(fondo: number, sitio: { alto: number; arriba: number }): number {
  return Math.max(0, Math.round(fondo - sitio.arriba - sitio.alto));
}

/**
 * Dónde acaba lo que el navegador tiene por pantalla, que es donde se quedan
 * las barras pegadas abajo. Se mide con una puesta ahí: `innerHeight` cuenta la
 * barra de direcciones en unos navegadores y en otros no.
 */
function fondoDeLaPagina(): number {
  let marca = document.getElementById('fondo-de-la-pagina');
  if (!marca) {
    marca = document.createElement('div');
    marca.id = 'fondo-de-la-pagina';
    marca.setAttribute('aria-hidden', 'true');
    marca.style.cssText = 'position:fixed;bottom:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none';
    document.body.append(marca);
  }
  return marca.getBoundingClientRect().bottom;
}

/**
 * Mide mientras la página esté abierta. `alMedir` corre en cada cambio: la app
 * lo usa para dejar en su sitio lo que el sistema haya corrido.
 */
export function vigilarTeclado(alMedir?: () => void): void {
  const raiz = document.documentElement;
  const vista = window.visualViewport ?? null;
  const libres = new Map<number, number>();
  let abierto = false;
  let alto: number | null = null;

  const medir = (soloFoco = false): void => {
    const escribiendo = sacaTeclado(document.activeElement);
    const ancho = window.innerWidth;
    const pagina = Math.max(window.innerHeight, raiz.clientHeight);
    // Escribiendo, o recién salido de un campo, la página puede medir todavía lo
    // que deja el teclado: vale lo de antes.
    const libre = escribiendo || soloFoco ? Math.max(libres.get(ancho) ?? 0, pagina) : pagina;
    libres.set(ancho, libre);

    const sitio = sitioConTeclado({
      libre,
      visible: vista?.height ?? window.innerHeight,
      arriba: vista?.offsetTop ?? 0,
      zoom: vista?.scale ?? 1,
      escribiendo,
    });
    if (sitio) {
      raiz.style.setProperty('--alto-visible', `${sitio.alto}px`);
      raiz.style.setProperty('--arriba-visible', `${sitio.arriba}px`);
      raiz.style.setProperty('--bajo-teclado', `${tapaPorAbajo(fondoDeLaPagina(), sitio)}px`);
      raiz.setAttribute('data-teclado', '');
    } else if (abierto) {
      raiz.removeAttribute('data-teclado');
      raiz.style.removeProperty('--alto-visible');
      raiz.style.removeProperty('--arriba-visible');
      raiz.style.removeProperty('--bajo-teclado');
    }
    // El teclado sale a pasos en algunos teléfonos: cada vez que queda otro alto.
    const cambia = sitio !== null && sitio.alto !== alto;
    alto = sitio?.alto ?? null;
    abierto = sitio !== null;
    alMedir?.();
    if (cambia) requestAnimationFrame(aLaVista);
  };
  const aLaVista = (): void => {
    if (abierto && sacaTeclado(document.activeElement)) ponerALaVista(document.activeElement);
  };

  medir();
  const alCambiar = (): void => medir();
  window.addEventListener('resize', alCambiar);
  vista?.addEventListener('resize', alCambiar);
  vista?.addEventListener('scroll', alCambiar);
  document.addEventListener('focusin', () => {
    medir(true);
    // Pasar de un campo a otro con el teclado ya fuera no cambia ningún alto.
    requestAnimationFrame(aLaVista);
  });
  // Al salir de un campo el teclado tarda en irse, y el que entra detrás aún no
  // tiene el foco: se mira cuando ya se sabe.
  document.addEventListener('focusout', () => window.setTimeout(() => medir(true), 60));
}
