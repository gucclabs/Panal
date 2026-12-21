import { useEffect } from 'react';
import { activeChain, explorerTxEn } from '@/contracts/config';
import { quitarTostada, useTostada } from '~/lib/tostada';
import Celda from '~/componentes/Celda';
import { useTextos } from '~/i18n/idiomas';

/** Cuánto se queda a la vista. Lo bastante para leerla y tocar «Ver». */
const MS_A_LA_VISTA = 5000;

/**
 * La tostada, encima de las pestañas. Se va sola; tocarla la quita antes.
 */
export default function Tostadas({ conPestanas }: { conPestanas: boolean }): React.ReactElement | null {
  const t = useTostada();
  const T = useTextos();

  useEffect(() => {
    if (!t) return;
    const id = t.id;
    const temporizador = setTimeout(() => quitarTostada(id), MS_A_LA_VISTA);
    return () => clearTimeout(temporizador);
  }, [t]);

  if (!t) return null;
  const bien = t.tipo === 'exito';
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4 ${
        conPestanas ? 'bottom-[92px]' : 'bottom-6'
      }`}
    >
      <div
        key={t.id}
        onClick={() => quitarTostada(t.id)}
        className="aparecer pointer-events-auto relative flex max-w-[420px] grow items-center gap-3 overflow-hidden rounded-[18px] border bg-[#262138] py-3 pl-3 pr-4 shadow-[0_16px_40px_-12px_rgba(0,0,0,.85)]"
        style={{ borderColor: bien ? 'rgba(162,185,114,.45)' : 'rgba(224,128,90,.5)' }}
      >
        <span className="brotar">
          <Celda icono={bien ? 'check' : 'info'} color={bien ? '#A2B972' : '#E0805A'} tamano={32} llena />
        </span>
        <p className="min-w-0 grow text-[13px] font-medium leading-snug">{t.texto}</p>
        {t.hash && (
          <a
            href={explorerTxEn(t.cadena ?? activeChain.id, t.hash)}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="tocable flex shrink-0 items-center text-[13px] font-semibold text-monad-mist"
          >
            {T.comun.verTx}
          </a>
        )}
      </div>
    </div>
  );
}
