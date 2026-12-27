/**
 * El aviso de un archivo sospechoso, antes de guardarlo en el teléfono.
 *
 * Es el mismo que el de la web (`src/components/DialogoRevision.tsx`), con la
 * hoja de la app. Se monta una vez, en `App.tsx`, y lo abre
 * `revisarAntesDeGuardar` (ver `src/lib/revisionDeArchivos.ts`) desde
 * `guardarArchivo`. Cerrar la hoja es no guardarlo, y antes de decidir se puede
 * ver sin abrirlo. Lo que el antivirus reconoce por su nombre no se guarda.
 */

import { useSyncExternalStore } from 'react';
import type { RevisionDeArchivo } from '@panal/sdk';
import { archivoEnRevision, esMalwareConocido, responderRevision, suscribirseARevision } from '@/lib/revisionDeArchivos';
import { cerrarVisor, verArchivo, visor } from '@/lib/visor';
import { useTextos } from '~/i18n/idiomas';
import BotonDenunciar from './BotonDenunciar';
import Hoja, { Boton } from './Hoja';
import Icono from './Icono';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import { Escena } from '~/componentes/Vacio';

/**
 * Lo que se vio dentro. Lo grave, en rojo y no en el cobre de los avisos: es lo
 * único de la app que lleva ese color.
 */
export function MotivosDeRevision({ revision, className = '' }: { revision: RevisionDeArchivo; className?: string }): React.ReactElement {
  const T = useTextos();
  return (
    <ul
      className={`flex flex-col gap-2.5 p-4 text-[13.5px] leading-[1.5] ${className} ${
        revision.grave ? 'tarjeta !shadow-[inset_0_0_0_1.5px_#FF6B6B]' : 'tarjeta-terra'
      }`}
    >
      {revision.motivos.map((m) => (
        <li
          key={`${m.codigo}|${m.detalle ?? ''}`}
          className={`flex items-start gap-2.5 ${m.codigo === 'malwareConocido' ? 'font-semibold text-[#FF9C9C]' : ''}`}
        >
          <Icono nombre="info" tamano={15} color={revision.grave ? '#FF8A8A' : COLOR.terra} grosor={2.2} className="mt-[3px] shrink-0" />
          <span className="min-w-0 break-words">{T.revision.motivos[m.codigo].replace('{detalle}', m.detalle ?? '')}</span>
        </li>
      ))}
    </ul>
  );
}

export default function HojaRevision(): React.ReactElement | null {
  const T = useTextos();
  const pendiente = useSyncExternalStore(suscribirseARevision, archivoEnRevision, archivoEnRevision);
  if (!pendiente) return null;
  const R = T.revision;
  const malware = esMalwareConocido(pendiente.revision);
  const [titulo, consejo] = malware
    ? [R.tituloMalware, R.consejoMalware]
    : pendiente.revision.grave
      ? [R.tituloGrave, R.consejoGrave]
      : [R.titulo, R.consejo];
  const { nombre, mime, origen } = pendiente;
  // Si llega desde el visor, ya lo está viendo.
  const archivo = visor.actual() ? undefined : pendiente.archivo;

  return (
    <Hoja abierta titulo={<Frase texto={titulo} />} onCerrar={() => responderRevision(false)}>
      <div className="flex flex-col items-center gap-2 text-center">
        <Escena pieza={malware ? 'cancelado' : 'aviso'} tamano={128} />
        <p className="max-w-[330px] text-pretty break-words text-[13.5px] leading-[1.55] text-ink-2">{R.intro(nombre)}</p>
      </div>
      <MotivosDeRevision revision={pendiente.revision} className="mt-4" />
      <p className="mt-3.5 text-[12.5px] leading-[1.55] text-ink-3">{consejo}</p>
      {origen && (
        <BotonDenunciar
          que={{ ...origen, nombre }}
          antes={() => {
            responderRevision(false);
            cerrarVisor();
          }}
          className="mt-1.5"
        />
      )}
      <div className={`flex flex-col gap-2.5 pb-2 ${origen ? 'mt-2.5' : 'mt-5'}`}>
        {malware ? (
          <Boton onClick={() => responderRevision(false)}>{R.entendido}</Boton>
        ) : (
          <>
            {archivo && (
              <Boton
                onClick={() => {
                  responderRevision(false);
                  verArchivo({ nombre, archivo, mime, origen });
                }}
              >
                {T.visor.verSinAbrir}
              </Boton>
            )}
            <Boton variante={archivo ? 'secundario' : 'principal'} onClick={() => responderRevision(false)}>
              {R.noGuardar}
            </Boton>
            <button type="button" onClick={() => responderRevision(true)} className="pulsable boton boton-peligro-linea boton-grande">
              {R.guardar}
            </button>
          </>
        )}
      </div>
    </Hoja>
  );
}
