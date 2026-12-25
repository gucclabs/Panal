/**
 * A quién va un trato nuevo: con un ENLACE, para mandarlo por donde sea, o a la
 * DIRECCIÓN de alguien que ya usa Panal, y le aparece en su bandeja.
 *
 * Solo se puede dirigir a una cuenta que publicó su clave de cifrado: la clave
 * del trato viaja cifrada para ella. Si no la tiene, todavía no usa Panal, y lo
 * que sirve es el enlace: aquí se dice y se ofrece cambiar a él.
 */

import { useTranslation } from 'react-i18next';
import { AtSign, Check, ClipboardPaste, Link2, Loader2, ShieldCheck } from 'lucide-react';
import AvisosDeDireccion from '@/components/AvisosDeDireccion';
import { CADENA_PRINCIPAL } from '@/contracts/config';
import type { EstadoDelDestino, ModoDeTrato } from '@/hooks/useDestinoDeTrato';
import { cn } from '@/lib/utils';

export default function ElegirDestino({
  modo,
  alCambiarModo,
  direccion,
  alCambiarDireccion,
  estado,
}: {
  modo: ModoDeTrato;
  alCambiarModo: (m: ModoDeTrato) => void;
  direccion: string;
  alCambiarDireccion: (d: string) => void;
  estado: EstadoDelDestino;
}) {
  const { t } = useTranslation();
  const puedePegar = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

  const pegar = async () => {
    try {
      const texto = (await navigator.clipboard.readText()).trim();
      if (texto) alCambiarDireccion(texto);
    } catch {
      document.getElementById('direccion-de-trato')?.focus();
    }
  };

  return (
    <div className="mb-6 border-b border-line pb-6">
      <p className="mb-2 text-[0.875rem] font-semibold text-ink">{t('trato.destino.titulo')}</p>
      <div role="radiogroup" aria-label={t('trato.destino.titulo')} className="grid gap-2 sm:grid-cols-2">
        {(['enlace', 'direccion'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={modo === m}
            onClick={() => alCambiarModo(m)}
            className={cn(
              'rounded-xl px-3.5 py-3 text-start transition-colors',
              modo === m ? 'ficha-elegida' : 'opcion',
            )}
          >
            <span className={cn('flex items-center gap-1.5 text-[0.875rem] font-semibold', modo === m ? 'text-honey' : 'text-ink')}>
              {m === 'enlace' ? <Link2 size={15} aria-hidden /> : <AtSign size={15} aria-hidden />}
              {t(`trato.destino.${m}`)}
              {modo === m && <Check size={16} strokeWidth={2.6} className="ms-auto shrink-0" aria-hidden />}
            </span>
            <span className={cn('mt-0.5 block text-[0.75rem] leading-relaxed', modo === m ? 'text-ink' : 'text-ink-3')}>{t(`trato.destino.${m}Nota`)}</span>
          </button>
        ))}
      </div>

      {modo === 'direccion' && (
        <div className="mt-4">
          <label htmlFor="direccion-de-trato" className="mb-1.5 block text-[0.875rem] font-semibold text-ink">
            {t('trato.destino.campo')}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="direccion-de-trato"
              value={direccion}
              onChange={(e) => alCambiarDireccion(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              className="min-w-0 grow campo px-3 py-2.5 font-mono text-[0.8125rem] text-ink"
            />
            {puedePegar && (
              <button
                type="button"
                onClick={() => void pegar()}
                className="btn btn-linea"
              >
                <ClipboardPaste size={15} aria-hidden />
                {t('trato.abrirEnlace.pegar')}
              </button>
            )}
          </div>
          <LineaDeEstado estado={estado} usarEnlace={() => alCambiarModo('enlace')} />
          {estado.tipo !== 'propia' && <AvisosDeDireccion direccion={direccion} cadena={CADENA_PRINCIPAL} />}
        </div>
      )}
    </div>
  );
}

function LineaDeEstado({ estado, usarEnlace }: { estado: EstadoDelDestino; usarEnlace: () => void }) {
  const { t } = useTranslation();
  const linea = 'mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed';
  switch (estado.tipo) {
    case 'vacio':
      return <p className={cn(linea, 'text-ink-3')}>{t('trato.destino.ayuda')}</p>;
    case 'invalida':
      return <p className={cn(linea, 'text-terra')}>{t('trato.destino.invalida')}</p>;
    case 'propia':
      return <p className={cn(linea, 'text-terra')}>{t('trato.destino.propia')}</p>;
    case 'comprobando':
      return (
        <p className={cn(linea, 'text-ink-3')}>
          <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" aria-hidden />
          {t('trato.destino.comprobando')}
        </p>
      );
    case 'sinPanal':
      return (
        <div className={cn(linea, 'flex-col items-start tarjeta-terra px-3.5 py-3 text-ink-2')}>
          <span>{t('trato.destino.sinPanal')}</span>
          <button type="button" onClick={usarEnlace} className="enlace">
            {t('trato.destino.usarEnlace')}
          </button>
        </div>
      );
    case 'lista':
      return (
        <p className={cn(linea, 'text-olive')}>
          {estado.destino.poscuantica ? (
            <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
          ) : (
            <Check size={15} className="mt-0.5 shrink-0" aria-hidden />
          )}
          {t(estado.destino.poscuantica ? 'trato.destino.listaPoscuantica' : 'trato.destino.lista')}
        </p>
      );
  }
}
