import type { StopSignal } from './notifier.js';

/**
 * Corre una tarea que no debería acabar nunca y, si se cae, la vuelve a
 * intentar: al minuto, y cada vez más espaciado hasta los diez. Para lo que no
 * puede tumbar al resto del proceso ni quedarse parado (el índice de Base).
 */
export async function insistir(
  nombre: string,
  stop: StopSignal,
  tarea: () => Promise<void>,
  pausas: { primera: number; maxima: number } = { primera: 60_000, maxima: 600_000 },
): Promise<void> {
  let pausa = pausas.primera;
  while (!stop.stopped) {
    const empezo = Date.now();
    try {
      await tarea();
      return; // Se apagó limpio.
    } catch (err) {
      // Si había aguantado un buen rato, esto es otro fallo: se empieza de nuevo.
      if (Date.now() - empezo > pausas.maxima) pausa = pausas.primera;
      const motivo = err instanceof Error ? err.message.split('\n')[0] : String(err);
      console.error(`[${nombre}] parado: ${motivo}. Lo reintento en ${Math.round(pausa / 1000)} s`);
    }
    const hasta = Date.now() + pausa;
    while (!stop.stopped && Date.now() < hasta) await new Promise((r) => setTimeout(r, Math.min(250, pausa)));
    pausa = Math.min(pausa * 2, pausas.maxima);
  }
}
