/**
 * Panal — el aviso de un archivo sospechoso, antes de guardarlo.
 *
 * Se monta una vez, en el Layout, y lo abre `revisarAntesDeGuardar` (ver
 * `lib/revisionDeArchivos.ts`) cuando un archivo recibido no sale limpio. No
 * dice «seguro»: dice qué se vio dentro y pide confirmar a propósito. Cerrarlo, o
 * pulsar fuera, es no guardarlo. Antes de decidir se puede ver sin abrirlo.
 *
 * Tres caras: una duda, en cobre; lo que un trabajo honrado casi nunca lleva
 * (`grave`), en rojo; y lo que el antivirus reconoce por su nombre
 * (`malwareConocido`), que no se guarda y por eso no lleva más botón que cerrar.
 */

import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { RevisionDeArchivo } from '@panal/sdk';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { archivoEnRevision, esMalwareConocido, responderRevision, suscribirseARevision } from '@/lib/revisionDeArchivos';
import { cerrarVisor, verArchivo, visor } from '@/lib/visor';
import BotonDenunciar from '@/components/BotonDenunciar';
import Pieza from '@/components/piezas/Pieza';

/** Lo que se vio dentro. También encima del archivo, en «Ver sin abrir». */
export function MotivosDeRevision({ revision }: { revision: RevisionDeArchivo }) {
  const { t } = useTranslation();
  return (
    <ul
      className={`flex flex-col gap-1.5 rounded-2xl border-2 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink ${
        revision.grave ? 'border-[#FF8F7A] bg-[#3B1D17]' : 'border-terra bg-terra-soft'
      }`}
    >
      {revision.motivos.map((m) => (
        <li key={`${m.codigo}|${m.detalle ?? ''}`} className={`break-words ${m.codigo === 'malwareConocido' ? 'font-semibold text-[#FF8F7A]' : ''}`}>
          · {t(`revision.motivos.${m.codigo}`, { detalle: m.detalle ?? '' })}
        </li>
      ))}
    </ul>
  );
}

export default function DialogoRevision() {
  const { t } = useTranslation();
  const pendiente = useSyncExternalStore(suscribirseARevision, archivoEnRevision, archivoEnRevision);
  const malware = pendiente !== null && esMalwareConocido(pendiente.revision);
  const cara = malware ? 'Malware' : pendiente?.revision.grave ? 'Grave' : '';
  // Si llega desde el visor, ya lo está viendo.
  const verlo = pendiente?.archivo && !malware && !visor.actual() ? { nombre: pendiente.nombre, archivo: pendiente.archivo, mime: pendiente.mime, origen: pendiente.origen } : null;

  return (
    <AlertDialog open={pendiente !== null} onOpenChange={(abierto) => !abierto && responderRevision(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex min-h-14 items-center gap-3.5">
            <Pieza nombre={malware ? 'cancelado' : 'revision'} ancho={64} className="w-14 shrink-0" />
            <span className="titulo-ficha min-w-0 text-[1.1875rem]">{t(`revision.titulo${cara}`)}</span>
          </AlertDialogTitle>
          <AlertDialogDescription className="text-start text-ink-2">
            {t('revision.intro', { nombre: pendiente?.nombre ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {pendiente && <MotivosDeRevision revision={pendiente.revision} />}
        <p className="text-[0.8125rem] leading-relaxed text-ink-2">{t(`revision.consejo${cara}`)}</p>
        {pendiente?.origen && (
          <BotonDenunciar
            que={{ ...pendiente.origen, nombre: pendiente.nombre }}
            antes={() => {
              responderRevision(false);
              cerrarVisor();
            }}
          />
        )}
        {/* Lo que destaca es lo seguro. Va el último en el DOM para que en el
            móvil, donde el pie se apila al revés, quede arriba. */}
        <AlertDialogFooter className="flex-wrap">
          {malware ? (
            <AlertDialogCancel onClick={() => responderRevision(false)} className="btn-miel">
              {t('revision.entendido')}
            </AlertDialogCancel>
          ) : (
            <>
              <AlertDialogAction onClick={() => responderRevision(true)} className="btn-peligro-linea sm:grow">
                {t('revision.guardar')}
              </AlertDialogAction>
              <AlertDialogCancel onClick={() => responderRevision(false)} className={verlo ? 'btn-linea sm:grow' : 'btn-miel sm:grow'}>
                {t('revision.noGuardar')}
              </AlertDialogCancel>
              {verlo && (
                <AlertDialogAction
                  onClick={() => {
                    responderRevision(false);
                    verArchivo(verlo);
                  }}
                  className="btn-miel sm:order-first sm:basis-full"
                >
                  {t('visor.verSinAbrir')}
                </AlertDialogAction>
              )}
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
