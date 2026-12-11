import { useEffect } from 'react';
import { activeChain, explorerTxEn } from '@/contracts/config';
import { quitarTostada, useTostada } from '~/lib/tostada';
import Icono from '~/componentes/Icono';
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
        conPestanas ? 'bottom-[84px]' : 'bottom-6'
      }`}
    >
      <div
        key={t.id}
        onClick={() => quitarTostada(t.id)}
        className="aparecer pointer-events-auto flex max-w-[420px] grow items-center gap-2.5 rounded-2xl border border-line bg-sand px-3.5 py-3 shadow-[0_12px_32px_-12px_rgba(0,0,0,.7)]"
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
            bien ? 'bg-olive/20' : 'bg-terra/20'
          }`}
        >
          <Icono nombre={bien ? 'check' : 'info'} tamano={15} color={bien ? '#92A268' : '#C9653B'} grosor={2.4} />
        </span>
        <p className="min-w-0 grow text-[13px] font-medium leading-snug">{t.texto}</p>
        {t.hash && (
          <a
            href={explorerTxEn(t.cadena ?? activeChain.id, t.hash)}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="tocable shrink-0 text-[12.5px] font-semibold text-honey"
          >
            {T.comun.verTx}
          </a>
        )}
      </div>
    </div>
  );
}
