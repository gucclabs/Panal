/**
 * Lo que se acepta al empezar: una línea con los términos de uso y la
 * privacidad, y los dos enlaces. Va donde se crea, se trae o se conecta una
 * wallet (la bienvenida y la hoja de conectar), que es cuando se empieza a
 * usar Panal; los términos dicen que conectar es aceptarlos.
 *
 * Con www delante a propósito, como en el menú: el WebView ya se llama
 * panal.lat, y una dirección de ese dominio se abriría dentro de la app como
 * una ruta suya.
 */
import { abrirFuera } from '~/lib/wallets';
import type { Textos } from '~/i18n/idiomas';

export default function AvisoTerminos({ texto, T, className = '' }: { texto: string; T: Textos; className?: string }): React.ReactElement {
  return (
    <p className={`text-pretty text-center text-[12px] leading-[1.6] text-ink-3 ${className}`}>
      {texto}{' '}
      <button type="button" onClick={() => abrirFuera('https://www.panal.lat/terms')} className="pulsable font-medium text-honey-clara underline underline-offset-2">
        {T.menu.terminos}
      </button>
      {' · '}
      <button type="button" onClick={() => abrirFuera('https://www.panal.lat/privacy')} className="pulsable font-medium text-honey-clara underline underline-offset-2">
        {T.menu.privacidad}
      </button>
    </p>
  );
}
