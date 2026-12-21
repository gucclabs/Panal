/**
 * El aviso de un archivo sospechoso, antes de guardarlo en el teléfono.
 *
 * Es el mismo que el de la web (`src/components/DialogoRevision.tsx`), con la
 * hoja de la app. Se monta una vez, en `App.tsx`, y lo abre
 * `revisarAntesDeGuardar` (ver `src/lib/revisionDeArchivos.ts`) desde
 * `guardarArchivo`. Cerrar la hoja es no guardarlo. Si el antivirus del buzón
 * ya lo rechazó, el aviso va en rojo; se puede guardar igual.
 */

import { useSyncExternalStore } from 'react';
import { archivoEnRevision, esMalwareConocido, responderRevision, suscribirseARevision } from '@/lib/revisionDeArchivos';
import { useTextos } from '~/i18n/idiomas';
import Celda from './Celda';
import Hoja, { Boton } from './Hoja';
import Icono from './Icono';

export default function HojaRevision(): React.ReactElement | null {
  const T = useTextos();
  const pendiente = useSyncExternalStore(suscribirseARevision, archivoEnRevision, archivoEnRevision);
  if (!pendiente) return null;
  const malware = esMalwareConocido(pendiente.revision);

  return (
    <Hoja abierta titulo={malware ? T.revision.tituloMalware : T.revision.titulo} onCerrar={() => responderRevision(false)}>
      <div className="flex flex-col items-center gap-3 pt-3 text-center">
        <Celda icono="escudo" color={malware ? '#FF6B6B' : '#E0805A'} tamano={72} llena={malware} />
        <p className="max-w-[330px] text-pretty break-words text-[13.5px] leading-[1.55] text-ink-2">{T.revision.intro(pendiente.nombre)}</p>
      </div>
      <ul className={`mt-4 flex flex-col gap-2 p-4 text-[13.5px] leading-[1.5] ${malware ? 'rounded-[18px] border border-red-500/60 bg-red-500/15' : 'tarjeta-terra'}`}>
        {pendiente.revision.motivos.map((m) => (
          <li
            key={`${m.codigo}|${m.detalle ?? ''}`}
            className={`flex items-start gap-2.5 ${m.codigo === 'malwareConocido' ? 'font-semibold text-red-300' : ''}`}
          >
            <Icono nombre="info" tamano={15} color={malware ? '#FF8A8A' : '#E0805A'} grosor={2.2} className="mt-[3px] shrink-0" />
            <span className="min-w-0 break-words">{T.revision.motivos[m.codigo].replace('{detalle}', m.detalle ?? '')}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3.5 text-[12.5px] leading-[1.55] text-ink-3">{malware ? T.revision.consejoMalware : T.revision.consejo}</p>
      <div className="mt-5 flex flex-col gap-2.5 pb-2">
        <Boton onClick={() => responderRevision(false)}>{T.revision.noGuardar}</Boton>
        <button type="button" onClick={() => responderRevision(true)} className="pulsable boton boton-peligro-linea boton-grande">
          {T.revision.guardar}
        </button>
      </div>
    </Hoja>
  );
}
