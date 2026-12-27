/**
 * Panal — la ventana de «Ver sin abrir» en la web.
 *
 * Se monta una vez, en el Layout, y la abre `verArchivo` (ver `lib/visor.ts`). Lo
 * de dentro es de `src/visor/Visor.tsx`, el mismo que en la app, y se carga cuando
 * hace falta. Guardar pasa por el aviso de siempre: el visor enseña, no da el
 * visto bueno.
 */
import { lazy, Suspense, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import BotonDenunciar from '@/components/BotonDenunciar';
import { MotivosDeRevision } from '@/components/DialogoRevision';
import { cerrarVisor, visor } from '@/lib/visor';
import { guardarGrandeComoArchivo } from '@/lib/archivosTablon';
import type { TextosDelVisor } from '@/visor/Visor';

const Visor = lazy(() => import('@/visor/Visor'));
const AvisoDeTexto = lazy(() => import('@/components/AvisoDeTexto'));

export default function DialogoVisor() {
  const { t } = useTranslation();
  const que = useSyncExternalStore(visor.suscribir, visor.actual, visor.actual);
  const T = useMemo<TextosDelVisor>(() => {
    const suelto = (k: string) => t(`visor.${k}`);
    return {
      cuarto: suelto('cuarto'),
      abriendo: suelto('abriendo'),
      volver: suelto('volver'),
      ver: suelto('ver'),
      nadaRaro: suelto('nadaRaro'),
      pagina: (n, total) => t('visor.pagina', { n, total }),
      cortado: suelto('cortado'),
      raros: suelto('raros'),
      primerCuadro: suelto('primerCuadro'),
      imagenesSinLeer: suelto('imagenesSinLeer'),
      distinto: suelto('distinto'),
      dentro: (n) => t('visor.dentro', { n }),
      vista: suelto('vista'),
      codigo: suelto('codigo'),
      copiaLimpia: suelto('copiaLimpia'),
      copiaLimpiaNota: suelto('copiaLimpiaNota'),
      haciendoCopia: (n, total) => t('visor.haciendoCopia', { n, total }),
      copiaHasta: (n) => t('visor.copiaHasta', { n }),
      original: suelto('original'),
      no: {
        formato: suelto('no.formato'),
        cerrado: suelto('no.cerrado'),
        roto: suelto('no.roto'),
        grande: suelto('no.grande'),
        tiempo: suelto('no.tiempo'),
        navegador: suelto('no.navegador'),
      },
    };
  }, [t]);

  return (
    <Dialog open={que !== null} onOpenChange={(abierto) => !abierto && cerrarVisor()}>
      {/* `data-lenis-prevent`: la rueda del ratón mueve el archivo, no la página de detrás. */}
      <DialogContent data-lenis-prevent className="flex h-[92dvh] max-h-[92dvh] flex-col p-4 sm:max-w-4xl sm:p-6">
        <DialogTitle pieza="escudo" className="pe-10">
          {t('visor.verSinAbrir')}
        </DialogTitle>
        <DialogDescription className="-mt-1 break-words text-start text-[0.875rem] text-ink-2">{que?.nombre}</DialogDescription>
        {que && (
          <Suspense fallback={null}>
            <Visor
              key={que.vez}
              que={que}
              T={T}
              motivos={(r) => <MotivosDeRevision revision={r} />}
              avisoDeTexto={(texto) => (
                <Suspense fallback={null}>
                  <AvisoDeTexto texto={texto} className="mt-0" />
                </Suspense>
              )}
              guardar={(nombre, archivo, mime) => guardarGrandeComoArchivo(nombre, archivo, mime, { origen: que.origen })}
              cerrar={cerrarVisor}
              denunciar={que.origen && <BotonDenunciar que={{ ...que.origen, nombre: que.nombre }} antes={cerrarVisor} />}
              clases={{ miel: 'btn btn-miel', linea: 'btn btn-linea' }}
            />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  );
}
