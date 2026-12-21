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
import { FilaDeArchivo, HuecoDeArchivos, Problema } from '~/componentes/PiezasDeHoja';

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
    <div className="mt-4">
      <p className="etiqueta mb-2">{T.trato.adjuntos.titulo}</p>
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
      <div className="flex flex-col gap-2">
        {filas.map((f) => (
          <FilaDeArchivo
            key={f.hash}
            grande={f.grande}
            nombre={f.name}
            tamano={tamanoLegible(f.size)}
            onQuitar={() => a.quitar(f.hash)}
            quitar={T.encargar.quitarArchivo(f.name)}
            disabled={bloqueado}
          />
        ))}
        {!a.lleno && (
          <HuecoDeArchivos
            texto={T.encargar.anadirArchivo}
            onPulsar={() => entrada.current?.click()}
            disabled={bloqueado || a.preparando !== null}
            cargando={a.preparando !== null}
          />
        )}
      </div>
      {a.preparando && (
        <p className="mt-2 text-[12.5px] text-ink-2" aria-live="polite">
          {T.encargar.preparando(a.preparando.nombre, Math.floor(a.preparando.parte * 100))}
        </p>
      )}
      <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">{T.trato.adjuntos.nota}</p>
      {aviso && <Problema className="mt-2">{aviso}</Problema>}
    </div>
  );
}
