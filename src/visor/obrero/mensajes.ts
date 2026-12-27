/**
 * La puerta del obrero: un solo canal con la página, y por él solo salen datos.
 *
 * El cuarto (`arranque.ts`) le pasa el canal al nacer. No tiene otro: sin red
 * (`connect-src 'none'`), sin `importScripts` y en un origen propio, no puede
 * hablar con nadie más.
 */
import { FalloAlVer } from '../tipos';

export type Peticion = Record<string, unknown> & { que: string };
export type Respuesta = { dato: unknown; pasar?: Transferable[] };

export function atender(manejar: (p: Peticion) => Promise<Respuesta>): void {
  self.addEventListener('message', (e: MessageEvent) => {
    const puerto = e.ports[0];
    if (!puerto) return;
    puerto.onmessage = (m: MessageEvent) => {
      const { id, ...p } = m.data as Peticion & { id: number };
      manejar(p as Peticion).then(
        (r) => puerto.postMessage({ id, dato: r.dato }, r.pasar ?? []),
        (err: unknown) => puerto.postMessage({ id, fallo: err instanceof FalloAlVer ? err.motivo : 'roto' }),
      );
    };
    puerto.postMessage({ listo: true });
  });
}
