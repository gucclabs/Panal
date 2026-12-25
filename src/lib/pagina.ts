/**
 * `lazy` para las páginas que llegan en su propio trozo.
 *
 * Si el trozo no llega —casi siempre porque se publicó una versión nueva con la
 * pestaña abierta, y ese archivo ya no está—, se pide de nuevo y la página se
 * recarga una vez (lo hace el script de arranque de `index.html`, que es quien
 * sabe si ya lo intentó). Mientras tanto la promesa se queda sin responder a
 * propósito: así se sigue viendo «cargando» y no un error que dura un segundo.
 *
 * Si no se va a recargar —sin conexión, o ya se intentó hace nada—, el error
 * sigue su camino y lo enseña `LimiteDePagina`.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

declare global {
  interface Window {
    /**
     * De `index.html`: renueva los archivos que llegaron mal. Con `recargar`,
     * además recarga la página si no lo acaba de hacer, y dice si va a hacerlo;
     * con `loPide` —un botón— lo hace siempre.
     */
    __panalRecuperar?: (recargar: boolean, loPide?: boolean) => boolean;
  }
}

export function pagina(importar: () => Promise<{ default: ComponentType }>): LazyExoticComponent<ComponentType> {
  return lazy(() =>
    importar().catch((err: unknown) => {
      if (window.__panalRecuperar?.(true)) return new Promise<never>(() => {});
      throw err;
    }),
  );
}
