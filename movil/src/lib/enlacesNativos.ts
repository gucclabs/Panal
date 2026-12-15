/**
 * Panal — los `panal://trato/…` que le llegan a la app desde fuera.
 *
 * Android se los da al plugin nativo (`Enlaces.java`, solo en el APK directo),
 * que deja pasar únicamente los de un trato. Aquí se reciben y se dejan
 * apuntados para la pantalla (`abrirEnlaceDeTrato`, en `enlaceDeTrato.ts`).
 *
 * Aparte de `enlaceDeTrato.ts` porque esto sí es nativo, y aquel lo cargan
 * también las pruebas de la web, en Node.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { EN_PLAY } from '~/lib/canal';
import { abrirEnlaceDeTrato } from '~/lib/enlaceDeTrato';

/** El plugin nativo (`Enlaces.java`, solo en el APK directo). */
interface PluginEnlaces {
  inicial(): Promise<{ url?: string }>;
  addListener(evento: 'enlace', oyente: (e: { url: string }) => void): Promise<unknown>;
}

let escuchando = false;

/**
 * Una vez, al montar la app: el enlace con el que se abrió y los que lleguen
 * con ella abierta. En la de Google Play no hay plugin (ni pagos): nada.
 */
export function arrancarEnlaces(): void {
  if (escuchando) return;
  escuchando = true;
  if (EN_PLAY || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Enlaces')) return;
  const plugin = registerPlugin<PluginEnlaces>('Enlaces');
  void plugin.addListener('enlace', ({ url }) => void abrirEnlaceDeTrato(url));
  void plugin.inicial().then(({ url }) => {
    if (url) abrirEnlaceDeTrato(url);
  });
}
