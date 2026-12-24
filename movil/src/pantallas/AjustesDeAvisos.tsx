import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePreferenciasDeAvisos } from '@/hooks/useCampana';
import { CLASES_DE_AVISO, type ClaseDeAviso } from '@/lib/campana';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Frase from '~/componentes/Frase';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Interruptor } from '~/componentes/PiezasDeHoja';
import { useTextos } from '~/i18n/idiomas';
import { pedirPermiso, permisoDeAvisos } from '~/lib/avisos';
import { SIN_PAGOS } from '~/lib/canal';
import { abrirAjustesDeAndroid, alCambiarCerrada, conLaAppCerrada, hayVigia, ponerConLaAppCerrada } from '~/lib/vigia';
import { useVolver } from '~/lib/volver';

const PIEZA: Record<ClaseDeAviso, NombrePieza> = {
  dinero: 'pago',
  mensajes: 'chat',
  eventos: 'regalo',
  recompensas: 'reputacion',
  panal: 'telefono',
};

/**
 * Qué avisos suenan. A la campana llega todo; esto decide el teléfono.
 *
 * El permiso se pide al encender algo, no al entrar: quien viene a apagar no
 * tiene por qué contestar a Android. Y si Android dice que no, el interruptor no
 * se queda encendido mintiendo: se dice dónde se cambia.
 */
export default function AjustesDeAvisos(): React.ReactElement {
  const T = useTextos();
  const A = T.campana.app;
  const [preferencias, poner] = usePreferenciasDeAvisos();
  const cerrada = useSyncExternalStore(alCambiarCerrada, conLaAppCerrada);
  const [permiso, setPermiso] = useState<'si' | 'no' | 'sin'>('si');

  useEffect(() => {
    const mirar = (): void => void permisoDeAvisos().then(setPermiso);
    mirar();
    // Al volver de los ajustes de Android.
    document.addEventListener('visibilitychange', mirar);
    return () => document.removeEventListener('visibilitychange', mirar);
  }, []);

  const conPermiso = async (encender: () => void): Promise<void> => {
    if (permiso === 'no') setPermiso((await pedirPermiso()) ? 'si' : 'no');
    encender();
  };
  const clases = CLASES_DE_AVISO.filter((c) => !SIN_PAGOS || (c !== 'eventos' && c !== 'recompensas'));

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.campana.clases.titulo} />} onVolver={useVolver()} />
      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-7">
        <p className="shrink-0 text-pretty px-1 pb-1 text-[13.5px] leading-[1.5] text-ink-2">{A.ajustesTexto}</p>

        {permiso === 'no' && (
          <div className="tarjeta-terra flex shrink-0 items-center gap-3 p-3.5">
            <Pieza nombre="campana" tamano={56} className="-my-1" />
            <div className="min-w-0 grow">
              <p className="nombre !text-[15.5px] leading-tight">{A.permisoTitulo}</p>
              <p className="mt-1 text-pretty text-[12.5px] leading-[1.45] text-ink-2">{A.permisoNegado}</p>
              <button
                type="button"
                onClick={() => void pedirPermiso().then((si) => (si ? setPermiso('si') : abrirAjustesDeAndroid()))}
                className="pulsable boton boton-miel boton-chico mt-2.5"
              >
                {A.permisoBoton}
              </button>
            </div>
          </div>
        )}

        <ul className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)]">
          {clases.map((c) => (
            <li key={c}>
              <Fila
                pieza={PIEZA[c]}
                titulo={T.campana.clases[c].n}
                texto={T.campana.clases[c].x}
                encendida={preferencias[c]}
                onCambiar={(si) => (si ? void conPermiso(() => poner(c, true)) : poner(c, false))}
              />
            </li>
          ))}
        </ul>

        {hayVigia() && (
          <div className="tarjeta shrink-0">
            <Fila
              pieza="campana"
              titulo={A.cerradaTitulo}
              texto={A.cerradaTexto}
              encendida={cerrada}
              onCambiar={(si) => (si ? void conPermiso(() => ponerConLaAppCerrada(true)) : ponerConLaAppCerrada(false))}
            />
          </div>
        )}

        <section className="cuadro shrink-0">
          <div className="flex items-center gap-3">
            <Pieza nombre="escudo" tamano={72} className="-my-1 -ml-1" />
            <p className="min-w-0 grow text-pretty text-[13px] leading-[1.5]">
              <strong className="font-semibold text-ink">{A.sinCuentas}</strong> {A.privacidad} {A.nuncaElTexto}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function Fila({
  pieza,
  titulo,
  texto,
  encendida,
  onCambiar,
}: {
  pieza: NombrePieza;
  titulo: string;
  texto: string;
  encendida: boolean;
  onCambiar: (si: boolean) => void;
}): React.ReactElement {
  return (
    <button type="button" role="switch" aria-checked={encendida} onClick={() => onCambiar(!encendida)} className="pulsable flex min-h-[74px] w-full items-center gap-3 px-3.5 py-3 text-left">
      <Pieza nombre={pieza} tamano={50} />
      <span className="min-w-0 grow">
        <span className="nombre block !text-[16px] leading-tight">{titulo}</span>
        <span className="mt-1 block text-pretty text-[13px] leading-[1.42] text-ink-2">{texto}</span>
      </span>
      <Interruptor encendido={encendida} />
    </button>
  );
}
