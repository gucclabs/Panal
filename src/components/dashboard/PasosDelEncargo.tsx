/**
 * Los pasos de un encargo con la transacción de cada uno: arriba por dónde va
 * (pagado → aceptado → entregado → cobrado) y debajo cada paso con su hash,
 * para copiarlo o abrirlo en el explorador cuando se quiera. Antes el hash
 * solo salía en el aviso que aparece al firmar, y luego no había dónde verlo.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { activeChain, cadenaDeTarea, explorerTxEn, nombreDeCadena } from '@/contracts/config';
import { etiquetaTarea } from '@/lib/escrow';
import { fetchPasosDelEncargo, type ClaveDePaso } from '@/lib/indexer';
import { progresoDelEncargo } from '@/lib/pasosDelEncargo';
import { cn } from '@/lib/utils';

const DESVIO: Partial<Record<ClaveDePaso, string>> = {
  disputa: 'bg-terra',
  resuelto: 'bg-olive',
  cancelado: 'bg-ink-3',
  cerrado: 'bg-ink-3',
  devolucion: 'bg-honey',
};

export default function PasosDelEncargo({
  taskId,
  open,
  onOpenChange,
}: {
  taskId: bigint | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [copiado, setCopiado] = useState<string | null>(null);
  const consulta = useQuery({
    queryKey: ['pasos-del-encargo', taskId?.toString()],
    queryFn: () => fetchPasosDelEncargo(taskId!),
    enabled: open && taskId !== null,
    staleTime: 15_000,
    // Mientras está abierta: un paso nuevo (aceptado, entregado…) aparece solo.
    refetchInterval: 15_000,
  });
  const pasos = consulta.data ?? [];
  const progreso = taskId !== null ? progresoDelEncargo(taskId, pasos) : null;
  const fecha = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  const copiar = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiado(hash);
      toast.success(t('pasos.copiado'));
      setTimeout(() => setCopiado((c) => (c === hash ? null : c)), 2000);
    } catch {
      toast.error(t('pasos.noCopia'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `minmax(0,1fr)`: sin esto el hash, que no se parte, ensancha la columna y la ventana se sale de la pantalla del móvil. */}
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto border-line bg-paper sm:max-w-lg">
        <DialogHeader className="px-0 pr-7 text-left">
          <DialogTitle className="font-display text-ink">
            {taskId !== null && t('pasos.titulo', { n: etiquetaTarea(taskId) })}
          </DialogTitle>
          <DialogDescription className="text-ink-2">{t('pasos.nota')}</DialogDescription>
        </DialogHeader>

        {/* Por dónde va, en el camino normal. */}
        {progreso && (
          <ol className="mt-2 flex items-start">
            {progreso.camino.map((c, i) => {
              const hecho = i < progreso.hechos;
              return (
                <li key={c} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                  <span className="flex w-full items-center">
                    <span className={cn('h-0.5 flex-1', i === 0 ? 'bg-transparent' : i <= progreso.hechos - 1 ? 'bg-honey' : 'bg-line')} />
                    <span
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold',
                        hecho ? 'border-honey bg-honey text-[#1B1814]' : 'border-line text-ink-3',
                      )}
                    >
                      {hecho ? <Check size={13} aria-hidden /> : i + 1}
                    </span>
                    <span
                      className={cn(
                        'h-0.5 flex-1',
                        i === progreso.camino.length - 1 ? 'bg-transparent' : i < progreso.hechos - 1 ? 'bg-honey' : 'bg-line',
                      )}
                    />
                  </span>
                  <span className={cn('px-1 text-[0.6875rem] leading-tight', hecho ? 'text-ink' : 'text-ink-3')}>
                    {t(`pasos.clave.${c}`)}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {progreso?.desvio && (
          <p className="mt-1 flex items-center gap-2 text-[0.8125rem] text-ink-2">
            <span className={cn('size-2 rounded-full', DESVIO[progreso.desvio] ?? 'bg-ink-3')} />
            {t(`pasos.clave.${progreso.desvio}`)}
          </p>
        )}

        {/* Cada paso con su transacción. */}
        <div className="mt-3">
          {consulta.isPending ? (
            <p className="flex items-center gap-2 text-[0.8125rem] text-ink-3">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              {t('pasos.cargando')}
            </p>
          ) : consulta.data === null || pasos.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2">
              {t('pasos.sinDatos')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {pasos.map((p) => (
                <li key={`${p.txHash}-${p.clave}`} className="rounded-xl border border-line px-3.5 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[0.875rem] font-medium text-ink">{t(`pasos.clave.${p.clave}`)}</span>
                    <span className="shrink-0 text-[0.75rem] text-ink-3">{fecha.format(p.ts * 1000)}</span>
                  </div>
                  <div className="mt-2 flex items-start gap-2">
                    <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-cream px-2.5 py-1.5 font-mono text-[0.75rem] leading-relaxed text-ink-2">
                      {p.txHash}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copiar(p.txHash)}
                      aria-label={t('pasos.copiar')}
                      title={t('pasos.copiar')}
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:border-honey hover:text-honey-deep"
                    >
                      {copiado === p.txHash ? <Check size={14} className="text-olive" aria-hidden /> : <Copy size={14} aria-hidden />}
                    </button>
                    <a
                      href={explorerTxEn(taskId !== null ? cadenaDeTarea(taskId) : activeChain.id, p.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t('pasos.exploradorDe', { red: taskId !== null ? nombreDeCadena(cadenaDeTarea(taskId)) : 'Monad' })}
                      title={t('pasos.exploradorDe', { red: taskId !== null ? nombreDeCadena(cadenaDeTarea(taskId)) : 'Monad' })}
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:border-honey hover:text-honey-deep"
                    >
                      <ExternalLink size={14} aria-hidden />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
