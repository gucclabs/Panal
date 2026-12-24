/**
 * La campana en la app: sus palabras y sus pantallas.
 *
 * Qué merece un aviso lo decide `src/lib/campana.ts`, y cómo se cuenta,
 * `describir`: los mismos de la web. Aquí está lo que cambia en el teléfono, que
 * es de dónde salen las palabras y a qué pantalla lleva cada aviso.
 */
import type { Traducir } from '@/components/campana/describir';
import { textoDeAnuncio, tituloLiso, type Anuncio } from '@/lib/anuncios';
import type { AvisoDeCampana } from '@/lib/campana';
import type { Textos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';
import { abrirFuera } from '~/lib/wallets';

/** La `t` de la web, sobre los textos de la app: `campana.aviso.entregado.t` y sus huecos. */
export function traductor(T: Textos): Traducir {
  return (clave, datos) => {
    const camino = clave.replace(/^campana\./, '').replace(/^chat\.inbox\./, 'hace.').split('.');
    let v: unknown = T.campana;
    for (const paso of camino) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[paso] : undefined;
    return typeof v === 'string' ? rellenar(v, datos) : clave;
  };
}

export function rellenar(plantilla: string, datos?: Record<string, unknown>): string {
  return plantilla.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(datos?.[k] ?? ''));
}

/** A dónde lleva un aviso dentro de la app. */
export function rutaDe(a: AvisoDeCampana): string {
  switch (a.tipo) {
    case 'encargo': {
      if (a.rol === 'cliente') return `/expediente/${a.encargo.id}`;
      const yo = a.encargo.trabajador ?? '';
      // Aceptar, entregar y retirar se hacen en su panel; lo demás se mira en la guardia.
      return a.motivo === 'encargo' || a.motivo === 'cobrado' ? `/panel/${yo}` : `/guardia/${yo}`;
    }
    case 'trato':
      return `/trato/${a.trato}`;
    case 'mensaje':
      return a.rol === 'cliente' ? `/expediente/${a.encargo}` : '/mi-panel';
    case 'anuncio':
      return a.anuncio.enlace;
    case 'regalo':
      return `/chat/${a.regalo.agente}`;
    case 'logro':
      return '/novedades#recompensas';
  }
}

/** Las páginas de la web que también son una pantalla de la app. */
const AQUI = /^\/(?:mercado|tablon|tratos|chats|eventos|novedades|agente\/0x[0-9a-fA-F]{40})(?=#|$)/;

/** Abre a donde manda un anuncio: una pantalla o, si aquí no existe, la web. */
export function abrirEnlace(enlace: string, navegar: (ruta: string) => void): void {
  // Con www: el WebView ya se llama panal.lat y abriría la dirección dentro.
  if (AQUI.test(enlace)) navegar(enlace);
  else abrirFuera(`https://www.panal.lat${enlace}`);
}

/**
 * Las pantallas a las que puede llevar una notificación al tocarla. Una lista
 * cerrada: el dato llega con la orden de abrir la app, y esa la puede mandar
 * cualquier otra app del teléfono.
 */
const DESTINO_DE_AVISO =
  /^\/(?:expediente\/\d{1,20}|(?:panel|guardia|chat|agente)\/0x[0-9a-fA-F]{40}|trato\/[0-9a-f]{32}|mercado|eventos|mi-panel|novedades(?:#(?:avisos|anuncios|recompensas))?)$/;

export function rutaDeAviso(v: unknown): string | null {
  return typeof v === 'string' && DESTINO_DE_AVISO.test(v) ? v : null;
}

/** En la versión de Play no se compra: ni los eventos ni el chat de regalo salen. */
export function seEnsena(a: AvisoDeCampana): boolean {
  return !SIN_PAGOS || (a.clase !== 'eventos' && a.tipo !== 'regalo' && a.tipo !== 'trato');
}

export function anunciosDeAqui(anuncios: readonly Anuncio[]): Anuncio[] {
  return anuncios.filter((a) => !SIN_PAGOS || a.clase !== 'evento');
}

export { textoDeAnuncio, tituloLiso };
