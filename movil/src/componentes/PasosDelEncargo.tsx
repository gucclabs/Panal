/**
 * Las transacciones de un encargo, en la pantalla del expediente: cada paso con
 * su hash entero, para copiarlo o abrirlo en el explorador cuando se quiera.
 * Antes el hash solo salía en la tostada que aparece al firmar, y luego no
 * había dónde volver a verlo.
 *
 * Salen del indexador (`fetchPasosDelEncargo`). Por dónde va el encargo no se
 * dibuja aquí sino arriba del todo, con el estado que da la cadena
 * (`CaminoDelEncargo`).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cadenaDeTarea, explorerTxEn } from '@/contracts/config';
import { fetchPasosDelEncargo, type ClaveDePaso } from '@/lib/indexer';
import { progresoDelEncargo } from '@/lib/pasosDelEncargo';
import { copiar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import Icono from '~/componentes/Icono';
import Sello from '~/componentes/Sello';
import type { EstadoVisual } from '~/lib/estados';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';

/** El sello de lo que se salió del camino normal. */
const DESVIO: Partial<Record<ClaveDePaso, EstadoVisual>> = {
  disputa: 'disputa',
  resuelto: 'aprobado',
  cancelado: 'cancelado',
  cerrado: 'cancelado',
  devolucion: 'entregado',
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
  const { desvio } = progresoDelEncargo(BigInt(id), pasos);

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
    <div className="shrink-0 p-4">
      {desvio && (
        <div className="mb-3 flex">
          <Sello estado={DESVIO[desvio] ?? 'cancelado'}>{T.pasos.clave[desvio]}</Sello>
        </div>
      )}

      <p className="text-[12px] leading-[1.5] text-ink-3">{T.pasos.nota}</p>

      {/* Cada paso con su transacción. */}
      <div className="mt-2.5">
        {consulta.isPending ? (
          <p className="text-[12.5px] text-ink-3">{T.pasos.cargando}</p>
        ) : consulta.data === null || pasos.length === 0 ? (
          <p className="tarjeta-hueco px-3 py-2.5 text-[12.5px] leading-[1.5] text-ink-2">
            {T.pasos.sinDatos}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pasos.map((p) => (
              <li key={`${p.txHash}-${p.clave}`} className="pozo px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[14px] font-semibold text-ink">{T.pasos.clave[p.clave]}</span>
                  <span className="shrink-0 text-[12px] text-ink-3">{hora(p.ts)}</span>
                </div>
                <div className="mt-1.5 flex items-start gap-2">
                  <code className="min-w-0 grow select-all break-all font-mono text-[12px] leading-[1.55] text-ink-2">{p.txHash}</code>
                  <button
                    type="button"
                    onClick={() => void alCopiar(p.txHash)}
                    aria-label={T.pasos.copiar}
                    className="pulsable redondo !h-10 !w-10"
                  >
                    <Icono
                      nombre={copiado === p.txHash ? 'check' : 'copiar'}
                      tamano={15}
                      color={copiado === p.txHash ? COLOR.oliva : COLOR.mielClara}
                      grosor={2.1}
                    />
                  </button>
                  <a
                    // En el explorador de SU cadena: un encargo de Base no está en MonadVision.
                    href={explorerTxEn(cadenaDeTarea(BigInt(id)), p.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={T.pasos.explorador}
                    className="pulsable redondo !h-10 !w-10"
                  >
                    <Icono nombre="fuera" tamano={15} color={COLOR.mielClara} grosor={2.1} />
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
