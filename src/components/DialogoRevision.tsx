/**
 * Panal — el aviso de un archivo sospechoso, antes de guardarlo.
 *
 * Se monta una vez, en el Layout, y lo abre `revisarAntesDeGuardar` (ver
 * `lib/revisionDeArchivos.ts`) cuando un archivo recibido no sale limpio. No
 * dice «peligroso» ni «seguro»: dice qué se vio dentro y pide confirmar a
 * propósito. Cerrarlo, o pulsar fuera, es no guardarlo.
 *
 * Si el antivirus del buzón ya lo rechazó (`malwareConocido`), el aviso va en
 * rojo y lo dice sin rodeos. Sigue siendo un aviso: se puede guardar igual.
 */

import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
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
import Pieza from '@/components/piezas/Pieza';

export default function DialogoRevision() {
  const { t } = useTranslation();
  const pendiente = useSyncExternalStore(suscribirseARevision, archivoEnRevision, archivoEnRevision);
  const malware = pendiente !== null && esMalwareConocido(pendiente.revision);

  return (
    <AlertDialog open={pendiente !== null} onOpenChange={(abierto) => !abierto && responderRevision(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex min-h-14 items-center gap-3.5 font-display text-[1.375rem] font-bold leading-[1.15] tracking-[-0.03em] text-ink">
            <Pieza nombre={malware ? 'cancelado' : 'revision'} ancho={64} className="w-14 shrink-0" />
            <span className="min-w-0">{t(malware ? 'revision.tituloMalware' : 'revision.titulo')}</span>
          </AlertDialogTitle>
          <AlertDialogDescription className="text-start text-ink-2">
            {t('revision.intro', { nombre: pendiente?.nombre ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul
          className={`flex flex-col gap-1.5 rounded-2xl border-2 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink ${
            malware ? 'border-[#FF8F7A] bg-[#3B1D17]' : 'border-terra bg-terra-soft'
          }`}
        >
          {pendiente?.revision.motivos.map((m) => (
            <li
              key={`${m.codigo}|${m.detalle ?? ''}`}
              className={`break-words ${m.codigo === 'malwareConocido' ? 'font-semibold text-[#FF8F7A]' : ''}`}
            >
              · {t(`revision.motivos.${m.codigo}`, { detalle: m.detalle ?? '' })}
            </li>
          ))}
        </ul>
        <p className="text-[0.8125rem] leading-relaxed text-ink-2">{t(malware ? 'revision.consejoMalware' : 'revision.consejo')}</p>
        {/* Lo que destaca es lo seguro: no guardarlo. Va el último en el DOM
            para que en el móvil, donde el pie se apila al revés, quede arriba. */}
        <AlertDialogFooter>
          <AlertDialogAction
            onClick={() => responderRevision(true)}
            className="btn-peligro-linea"
          >
            {t('revision.guardar')}
          </AlertDialogAction>
          <AlertDialogCancel
            onClick={() => responderRevision(false)}
            className="btn-miel"
          >
            {t('revision.noGuardar')}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
