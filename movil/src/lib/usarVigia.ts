import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePreferenciasDeAvisos, useCampana } from '@/hooks/useCampana';
import { useWallet } from '@/hooks/useWallet';
import { vigiladas } from '@/lib/vigia';
import { etiquetaIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import { traductor } from '~/lib/campana';
import { SIN_PAGOS } from '~/lib/canal';
import { configDelVigia } from '~/lib/configDelVigia';
import { useDependeDeMi } from '~/lib/usarAvisos';
import { alCambiarCerrada, conLaAppCerrada, configurarVigia, hayVigia, vistoPorLaCampana } from '~/lib/vigia';

/**
 * Tiene al vigía al día mientras la app está abierta: qué wallet mirar, qué
 * quiere la persona y qué ha visto ya. No pinta nada.
 */
export function useVigia(): void {
  const c = useCampana();
  const T = useTextos();
  const idioma = useIdioma();
  const { address, connected } = useWallet();
  const [preferencias] = usePreferenciasDeAvisos();
  const cerrada = useSyncExternalStore(alCambiarCerrada, conLaAppCerrada);
  const { depende } = useDependeDeMi();
  const yo = connected && address ? address.toLowerCase() : null;
  const escrita = useRef('');

  const { encargos, regalos, regaloDe, nombreDe, ahora } = c;
  useEffect(() => {
    if (!hayVigia()) return;
    const config = configDelVigia(
      {
        yo,
        dependeDeMi: depende,
        cerrada,
        preferencias,
        sinPagos: SIN_PAGOS,
        idioma,
        etiqueta: etiquetaIdioma(),
        encargos: encargos ?? [],
        conversaciones: yo ? vigiladas(yo) : [],
        regalos,
        regaloDe,
        nombreDe,
      },
      T,
      traductor(T),
    );
    if (config === escrita.current) return;
    escrita.current = config;
    void configurarVigia(config);
    // `ahora` cambia cada minuto: es cuando se recogen las conversaciones recién abiertas.
  }, [yo, depende, cerrada, preferencias, idioma, T, encargos, regalos, regaloDe, nombreDe, ahora]);

  // Lo que ya está en la campana no se repite en la persiana. `completo` dice que
  // la lista de encargos llegó de verdad: sin ella, el vigía toma nota sin avisar.
  const { avisos, cargando } = c;
  const completo = yo === null || encargos !== null;
  useEffect(() => {
    if (!hayVigia() || cargando || document.visibilityState !== 'visible') return;
    void vistoPorLaCampana(avisos.map((a) => a.id), yo ?? '', completo);
  }, [avisos, cargando, yo, completo]);
}
