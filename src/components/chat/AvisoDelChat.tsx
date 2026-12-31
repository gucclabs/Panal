/**
 * Quién va a poder leer los mensajes, dicho junto a donde se escribe.
 *
 * Lo mismo que `AvisoDeCifrado` con los encargos, en una línea: aquí se manda un
 * mensaje detrás de otro. Solo se hace notar si no se pudo comprobar, que es
 * cuando la persona tiene algo que decidir.
 */
import { useTranslation } from 'react-i18next';
import { Lock, LockOpen, RefreshCw, TriangleAlert } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { CifradoDelChat } from '@/hooks/useCifradoDelChat';

export default function AvisoDelChat({ cifrado, nombre }: { cifrado: CifradoDelChat; nombre: string }) {
  const { t } = useTranslation();
  if (cifrado.estado === null) return null;

  if (cifrado.estado === 'sinComprobar') {
    return (
      <div role="alert" className="tarjeta-terra mb-3 flex flex-col gap-3 px-4 py-3">
        <p className="flex items-start gap-2.5 text-[0.8125rem] leading-relaxed text-ink-2">
          <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
          <span>{t('chat.cifrado.sinComprobar', { name: nombre })}</span>
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <button type="button" onClick={cifrado.mirarOtraVez} className="btn btn-s btn-linea">
            <RefreshCw size={13} aria-hidden />
            {t('hire.cifrado.otraVez')}
          </button>
          <label className="flex cursor-pointer items-center gap-2.5 text-[0.8125rem] text-ink-2">
            <Checkbox checked={cifrado.enClaro} onCheckedChange={(v) => cifrado.mandarEnClaro(v === true)} />
            {t('hire.cifrado.enClaro')}
          </label>
        </div>
      </div>
    );
  }

  const si = cifrado.estado === 'si';
  const Candado = si ? Lock : LockOpen;
  return (
    <p className={`mt-1 flex items-start gap-1.5 px-1 text-[0.75rem] leading-snug ${si ? 'text-olive' : 'text-ink-3'}`}>
      <Candado className="mt-px size-3.5 shrink-0" aria-hidden />
      {t(si ? (cifrado.poscuantico ? 'chat.cifrado.siPq' : 'chat.cifrado.si') : 'chat.cifrado.no', { name: nombre })}
    </p>
  );
}
