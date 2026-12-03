/**
 * Los archivos que quien paga un trato adjunta a su encargo: hasta cinco, de
 * hasta 300 MB cada uno. Se anuncian dentro del encargo que se paga —por eso
 * se eligen antes de pagar— y suben cifrados para los dos después. Si hay
 * disputa, los jueces los ven; la conversación, no.
 *
 * Solo la lista y el botón: qué cabe lo decide `useAdjuntosDelEncargo`, el
 * mismo que en la web y al contratar.
 */

import { useRef } from 'react';
import { tamanoLegible } from '@/lib/adjuntos';
import type { AdjuntosDelEncargo } from '@/hooks/useAdjuntosDelEncargo';
import type { Textos } from '~/i18n/idiomas';
import Icono from './Icono';

export default function AdjuntosDelTrato({
  a,
  bloqueado,
  aviso,
  T,
}: {
  a: AdjuntosDelEncargo;
  bloqueado: boolean;
  aviso: string | null;
  T: Textos;
}): React.ReactElement {
  const entrada = useRef<HTMLInputElement>(null);
  const filas = [
    ...a.adjuntos.map((x) => ({ hash: x.hash, name: x.name, size: x.size, grande: false })),
    ...a.grandes.map((x) => ({ hash: x.hash, name: x.name, size: x.original, grande: true })),
  ];
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.trato.adjuntos.titulo}</p>
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={bloqueado || a.lleno || a.preparando !== null}
          className="pulsable flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] text-ink-2 disabled:opacity-40"
        >
          <Icono nombre="eslabon" tamano={14} color="#C8C3DC" grosor={2} />
          {T.encargar.anadirArchivo}
        </button>
      </div>
      <input
        ref={entrada}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void a.anadir(e.target.files ? Array.from(e.target.files) : null);
          // Se limpia para que elegir el MISMO archivo otra vez vuelva a disparar el evento.
          e.target.value = '';
        }}
      />
      {filas.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {filas.map((f) => (
            <li key={f.hash} className="flex items-center gap-2 rounded-[11px] border border-line bg-sand px-3 py-2">
              <Icono nombre={f.grande ? 'candado' : 'hoja'} tamano={15} color={f.grande ? '#92A268' : '#948DAE'} grosor={1.8} />
              <span className="min-w-0 grow truncate text-[12.5px] text-ink">{f.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(f.size)}</span>
              <button
                type="button"
                onClick={() => a.quitar(f.hash)}
                disabled={bloqueado}
                aria-label={T.encargar.quitarArchivo(f.name)}
                className="pulsable -mr-1 shrink-0 p-1"
              >
                <Icono nombre="cerrar" tamano={14} color="#948DAE" grosor={2} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {a.preparando && (
        <p className="mt-1.5 text-[11.5px] text-ink-2" aria-live="polite">
          {T.encargar.preparando(a.preparando.nombre, Math.floor(a.preparando.parte * 100))}
        </p>
      )}
      <p className="mt-1.5 text-[11.5px] leading-[1.45] text-ink-3">{T.trato.adjuntos.nota}</p>
      {aviso && <p className="mt-1 text-[11.5px] text-terra">{aviso}</p>}
    </div>
  );
}
