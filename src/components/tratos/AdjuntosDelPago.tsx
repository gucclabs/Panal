/**
 * Los archivos que quien paga un trato adjunta a su encargo: hasta cinco, y
 * cada uno de hasta 300 MB. Se anuncian dentro del encargo que se paga —por
 * eso se eligen antes de pagar— y suben cifrados para las dos partes
 * después. Si hay disputa, los jueces los ven: la conversación, no.
 *
 * Solo la lista y el botón; qué se puede añadir lo decide
 * `useAdjuntosDelEncargo`, el mismo que al contratar.
 */

import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Lock, Paperclip, X } from 'lucide-react';
import { tamanoLegible } from '@/lib/adjuntos';
import type { AdjuntosDelEncargo } from '@/hooks/useAdjuntosDelEncargo';

export default function AdjuntosDelPago({ a, bloqueado }: { a: AdjuntosDelEncargo; bloqueado: boolean }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const filas = [
    ...a.adjuntos.map((x) => ({ hash: x.hash, name: x.name, size: x.size, grande: false })),
    ...a.grandes.map((x) => ({ hash: x.hash, name: x.name, size: x.original, grande: true })),
  ];
  return (
    <div className="mt-4 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[0.8125rem] font-medium text-ink-2">{t('trato.adjuntos.titulo')}</span>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={bloqueado || a.lleno || a.preparando !== null}
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 text-[0.8125rem] text-ink-2 transition-colors hover:bg-honey-soft hover:text-honey-deep disabled:opacity-40"
        >
          <Paperclip size={13} aria-hidden />
          {t('hire.attach.add')}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void a.anadir(e.target.files ? Array.from(e.target.files) : null);
          // Se vacía para que volver a elegir el MISMO archivo dispare el change otra vez.
          e.target.value = '';
        }}
      />
      {filas.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {filas.map((f) => (
            <li key={f.hash} className="flex items-center gap-2 rounded-lg border border-line bg-cream px-3 py-2">
              {f.grande ? (
                <Lock size={13} className="shrink-0 text-olive" aria-label={t('grandes.etiqueta')} />
              ) : (
                <Paperclip size={13} className="shrink-0 text-ink-3" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-ink">{f.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(f.size)}</span>
              <button
                type="button"
                onClick={() => a.quitar(f.hash)}
                disabled={bloqueado}
                aria-label={t('hire.attach.remove', { name: f.name })}
                className="shrink-0 rounded-md p-1 text-ink-3 transition-colors hover:bg-sand hover:text-ink disabled:opacity-40"
              >
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {a.preparando && (
        <p className="flex items-center gap-2 text-[0.75rem] text-ink-2">
          <Loader2 size={12} className="animate-spin" aria-hidden />
          {t('hire.attach.preparando', { name: a.preparando.nombre, pct: Math.floor(a.preparando.parte * 100) })}
        </p>
      )}
      <span className="text-[0.6875rem] leading-relaxed text-ink-3">{t('trato.adjuntos.nota')}</span>
    </div>
  );
}
