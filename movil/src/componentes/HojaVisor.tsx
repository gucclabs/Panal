/**
 * «Ver sin abrir» en la app: la hoja, sus textos y cómo se guarda. Lo de dentro es
 * el mismo visor que en la web (`src/visor/Visor.tsx`), que lee el archivo en un
 * cuarto aislado. Se monta una vez, en `App.tsx`, y la abre `verArchivo`.
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { cerrarVisor, visor } from '@/lib/visor';
import AvisoDeTexto from '~/componentes/AvisoDeTexto';
import BotonDenunciar from '~/componentes/BotonDenunciar';
import Frase from '~/componentes/Frase';
import Hoja from '~/componentes/Hoja';
import { MotivosDeRevision } from '~/componentes/HojaRevision';
import { useTextos } from '~/i18n/idiomas';
import { guardarArchivo } from '~/lib/copia';

const Visor = lazy(() => import('@/visor/Visor'));

export default function HojaVisor(): React.ReactElement | null {
  const T = useTextos();
  const que = useSyncExternalStore(visor.suscribir, visor.actual, visor.actual);
  if (!que) return null;
  return (
    <Hoja abierta titulo={<Frase texto={T.visor.verSinAbrir} />} pieza="lupa" onCerrar={cerrarVisor}>
      <p className="-mt-1 mb-3 break-words text-[13.5px] leading-[1.5] text-ink-2">{que.nombre}</p>
      <div className="flex h-[70vh] flex-col pb-2">
        <Suspense fallback={null}>
          <Visor
            key={que.vez}
            que={que}
            T={T.visor}
            motivos={(r) => <MotivosDeRevision revision={r} />}
            avisoDeTexto={(texto) => <AvisoDeTexto texto={texto} T={T} />}
            guardar={(nombre, archivo, mime) => guardarArchivo(nombre, mime ? archivo.slice(0, archivo.size, mime) : archivo, que.origen)}
            cerrar={cerrarVisor}
            denunciar={que.origen && <BotonDenunciar que={{ ...que.origen, nombre: que.nombre }} antes={cerrarVisor} />}
            clases={{ miel: 'pulsable boton boton-miel', linea: 'pulsable boton boton-linea' }}
          />
        </Suspense>
      </div>
    </Hoja>
  );
}
