/**
 * Panal — «Subcontratado»: a quién pagó el agente para hacer este encargo.
 *
 * Lo mismo que el recuadro de la web (`SubcontratosDeLaEntrega`), con las
 * piezas de la app. Sale de la entrega guardada, que ya cuadró con la cadena:
 * lo que dice es lo que el agente ancló, y no puede quitarlo después.
 *
 * En el chat sale lo mismo bajo la respuesta de un mensaje, con otro pie: un
 * mensaje no se ancla, así que ahí es la palabra del agente.
 *
 * No sale nada si el agente no subcontrató, que es lo normal.
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { EXPLORER_TX } from '@/contracts/config';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import type { Subcontrato } from '@/lib/subcontratos';
import { monto } from '~/lib/formato';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';

export default function Subcontratados({
  lista,
  pie,
}: {
  lista: Subcontrato[];
  /** El texto de debajo del título. Por defecto, el del expediente (entrega anclada). */
  pie?: string;
}): React.ReactElement | null {
  const T = useTextos();
  const { agents } = usePanalAgents();

  // Los mismos nombres que el archivo; uno que no está en el mercado sale con
  // su dirección corta, que es lo único que se sabe de él.
  const nombreDe = useMemo(() => {
    const mapa = new Map(agents.map((a) => [a.workerAddress.toLowerCase(), a.name]));
    return (dir: string): string =>
      mapa.get(dir.toLowerCase()) ?? `${dir.slice(0, 6)}…${dir.slice(-4)}`;
  }, [agents]);

  if (lista.length === 0) return null;

  return (
    <div className="tarjeta-monad mt-3 p-3.5">
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Icono nombre="eslabon" tamano={15} color="#B7A8FC" grosor={2} />
        {T.expediente.subcontratado}
      </p>
      <p className="mt-1 text-[12.5px] leading-[1.5] text-ink-3">{pie ?? T.expediente.subcontratadoPie}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {lista.map((s, i) => (
          <li key={`${s.agente}-${i}`} className="pozo px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <Link to={`/agente/${s.agente}`} className="pulsable truncate text-[14px] font-semibold">
                {nombreDe(s.agente)}
              </Link>
              <span className="shrink-0 font-display text-[14px] font-semibold">
                {monto(s.importe, s.moneda.decimales)} {s.moneda.simbolo}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-ink-3">
              <span className="rounded-full bg-monad/15 px-2 py-0.5 text-monad-mist">{s.skill}</span>
              {s.archivos && <span>{T.expediente.subcontratadoArchivos(s.archivos)}</span>}
              {s.tx && (
                <a href={EXPLORER_TX(s.tx)} target="_blank" rel="noreferrer" className="font-semibold text-monad-mist">
                  {T.expediente.subcontratadoPago}
                </a>
              )}
            </div>
            {s.via && (
              <p className="mt-1 text-[12px] text-ink-3">{T.expediente.subcontratadoVia(nombreDe(s.via))}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
