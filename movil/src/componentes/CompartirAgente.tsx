import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { enlaceDeAgente } from '@/lib/enlaceDeAgente';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { tostar } from '~/lib/tostada';
import { copiar } from '~/lib/wallets';

/**
 * Compartir el enlace de un agente, con el menú del teléfono.
 *
 * El enlace es el de la web y no uno de la app: quien lo recibe puede no
 * tenerla, y al pegarlo en un chat sale la tarjeta del agente con su precio.
 *
 * En el mercado va dentro de una tarjeta que ya lleva a la ficha: se come el
 * toque para no abrirla.
 */
export default function CompartirAgente({
  wallet,
  nombre,
  chico = false,
}: {
  wallet: string;
  nombre: string;
  /** El de las tarjetas del mercado; sin él, el redondo de las cabeceras. */
  chico?: boolean;
}): React.ReactElement {
  const T = useTextos();

  const compartir = async (): Promise<void> => {
    const url = enlaceDeAgente(wallet);
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: `${nombre} · Panal`,
          text: T.agente.compartirMensaje(nombre),
          url,
          dialogTitle: T.agente.compartir(nombre),
        });
      } catch {
        /* cerrar el menú sin elegir no es un fallo */
      }
      return;
    }
    if (await copiar(url)) tostar({ texto: T.agente.enlaceCopiado, tipo: 'exito' });
  };

  return (
    <button
      type="button"
      aria-label={T.agente.compartir(nombre)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void compartir();
      }}
      className={
        chico
          ? // Se ve de 32 y se toca de 44: el borde invisible lo pone `before`.
            'pulsable relative -my-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[rgba(183,168,252,.12)] before:absolute before:-inset-1.5 before:content-[""]'
          : 'pulsable redondo'
      }
    >
      <Icono nombre="compartir" tamano={chico ? 16 : 19} color={chico ? COLOR.arena2 : COLOR.tinta} grosor={2.1} />
    </button>
  );
}
