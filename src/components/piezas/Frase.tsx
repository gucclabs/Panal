import { Fragment } from 'react';
import { separacion } from '@/i18n/renglones';

/**
 * Un título de la casa: en blanco, y en miel y cursiva la parte que importa.
 *
 * Las partes van alternas —blanco, miel, blanco— y se escriben así en los diez
 * idiomas: cada uno decide en su archivo qué palabra cae en cada una.
 */
export default function Frase({ partes }: { partes: string[] }) {
  return partes.map((texto, i) => (
    <Fragment key={i}>
      {i > 0 && separacion(partes[i - 1], texto)}
      {i % 2 === 1 ? <em className="acento">{texto}</em> : texto}
    </Fragment>
  ));
}
