/**
 * Panal — vibrar al tocar y al confirmar.
 *
 * Con el plugin oficial de Capacitor (`@capacitor/haptics`, en el
 * package.json de la RAÍZ: en el de movil duplicaría viem y engordaría el APK)
 * leído por el puente, sin importarlo. En el navegador, `navigator.vibrate`
 * donde exista; y si no, nada: vibrar es un extra, nunca la única señal.
 */

type Estilo = 'ligero' | 'exito' | 'error';

interface PluginVibrar {
  impact(o: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }): Promise<void>;
  notification(o: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }): Promise<void>;
}

export function vibrar(estilo: Estilo = 'ligero'): void {
  try {
    const cap = (globalThis as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
    const nativo = cap?.Plugins?.Haptics as PluginVibrar | undefined;
    if (nativo) {
      const p =
        estilo === 'ligero'
          ? nativo.impact({ style: 'LIGHT' })
          : nativo.notification({ type: estilo === 'exito' ? 'SUCCESS' : 'ERROR' });
      void p.catch(() => undefined);
      return;
    }
    navigator.vibrate?.(estilo === 'ligero' ? 8 : estilo === 'exito' ? [12, 60, 20] : [30, 50, 30]);
  } catch {
    // Sin vibración no se rompe nada.
  }
}
