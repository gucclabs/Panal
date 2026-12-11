/**
 * Los pasos de un encargo con la transacción de cada uno, en la pantalla del
 * expediente: arriba por dónde va (pagado → aceptado → entregado → cobrado) y
 * debajo cada paso con su hash entero, para copiarlo o abrirlo en el
 * explorador cuando se quiera. Antes el hash solo salía en la tostada que
 * aparece al firmar, y luego no había dónde volver a verlo.
 *
 * Los pasos salen del indexador (`fetchPasosDelEncargo`) y lo que se pinta
 * como hecho, de `progresoDelEncargo`: lo mismo que enseña la web.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cadenaDeTarea, explorerTxEn } from '@/contracts/config';
import { fetchPasosDelEncargo, type ClaveDePaso } from '@/lib/indexer';
import { progresoDelEncargo } from '@/lib/pasosDelEncargo';
import { copiar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import Icono from '~/componentes/Icono';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';

const DESVIO: Partial<Record<ClaveDePaso, string>> = {
  disputa: '#C9653B',
  resuelto: '#92A268',
  cancelado: '#948DAE',
  cerrado: '#948DAE',
  devolucion: '#E29A2E',
};

export default function PasosDelEncargo({ id }: { id: string }): React.ReactElement {
  const T = useTextos();
  const [copiado, setCopiado] = useState<string | null>(null);
  const consulta = useQuery({
    queryKey: ['pasos-del-encargo', id],
    queryFn: () => fetchPasosDelEncargo(id),
    staleTime: 15_000,
    // Un paso nuevo (aceptado, entregado…) aparece solo mientras se mira.
    refetchInterval: 15_000,
  });
  const pasos = consulta.data ?? [];
  const { camino, hechos, desvio } = progresoDelEncargo(BigInt(id), pasos);

  const alCopiar = async (hash: string): Promise<void> => {
    if (await copiar(hash)) {
      setCopiado(hash);
      tostar({ texto: T.pasos.copiado, tipo: 'exito' });
      setTimeout(() => setCopiado((c) => (c === hash ? null : c)), 2000);
    } else {
      tostar({ texto: T.pasos.noCopia, tipo: 'error' });
    }
  };

  return (
    <div className="shrink-0 rounded-[14px] border border-line p-3.5">
      {/* Por dónde va, en el camino normal. */}
      <ol className="flex items-start">
        {camino.map((c, i) => {
          const hecho = i < hechos;
          return (
            <li key={c} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
              <span className="flex w-full items-center">
                <span className={`h-0.5 flex-1 ${i === 0 ? 'bg-transparent' : i <= hechos - 1 ? 'bg-honey' : 'bg-line'}`} />
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                    hecho ? 'border-honey bg-honey text-[#1B1814]' : 'border-line text-ink-3'
                  }`}
                >
                  {hecho ? <Icono nombre="check" tamano={12} color="#1B1814" grosor={2.4} /> : i + 1}
                </span>
                <span
                  className={`h-0.5 flex-1 ${i === camino.length - 1 ? 'bg-transparent' : i < hechos - 1 ? 'bg-honey' : 'bg-line'}`}
                />
              </span>
              <span className={`px-0.5 text-[11px] leading-tight ${hecho ? 'text-ink' : 'text-ink-3'}`}>{T.pasos.clave[c]}</span>
            </li>
          );
        })}
      </ol>
      {desvio && (
        <p className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-2">
          <span className="h-2 w-2 rounded-full" style={{ background: DESVIO[desvio] ?? '#948DAE' }} />
          {T.pasos.clave[desvio]}
        </p>
      )}

      <p className="mt-3 text-[11.5px] leading-[1.5] text-ink-3">{T.pasos.nota}</p>

      {/* Cada paso con su transacción. */}
      <div className="mt-2.5">
        {consulta.isPending ? (
          <p className="text-[12.5px] text-ink-3">{T.pasos.cargando}</p>
        ) : consulta.data === null || pasos.length === 0 ? (
          <p className="rounded-[10px] border border-dashed border-line px-3 py-2.5 text-[12.5px] leading-[1.5] text-ink-2">
            {T.pasos.sinDatos}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pasos.map((p) => (
              <li key={`${p.txHash}-${p.clave}`} className="rounded-[10px] bg-cream px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-ink">{T.pasos.clave[p.clave]}</span>
                  <span className="shrink-0 text-[11px] text-ink-3">{hora(p.ts)}</span>
                </div>
                <div className="mt-1.5 flex items-start gap-2">
                  <code className="min-w-0 grow select-all break-all font-mono text-[11.5px] leading-[1.55] text-ink-2">{p.txHash}</code>
                  <button
                    type="button"
                    onClick={() => void alCopiar(p.txHash)}
                    aria-label={T.pasos.copiar}
                    className="pulsable tocable flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line"
                  >
                    <Icono
                      nombre={copiado === p.txHash ? 'check' : 'copiar'}
                      tamano={15}
                      color={copiado === p.txHash ? '#92A268' : '#C8C3DC'}
                      grosor={1.9}
                    />
                  </button>
                  <a
                    // En el explorador de SU cadena: un encargo de Base no está en MonadVision.
                    href={explorerTxEn(cadenaDeTarea(BigInt(id)), p.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={T.pasos.explorador}
                    className="pulsable tocable flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line"
                  >
                    <Icono nombre="fuera" tamano={15} color="#C8C3DC" grosor={1.9} />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Fecha y hora del paso, en el idioma de la app. */
function hora(ts: number): string {
  return new Date(ts * 1000).toLocaleString(etiquetaIdioma(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
