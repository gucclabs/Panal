import { Fragment } from 'react';
import { separacion } from '@/i18n/renglones';

/**
 * Un título de la casa: en blanco, y en miel y cursiva la parte que importa.
 *
 * Viene de una de estas dos formas, y en las dos cada idioma decide en su
 * archivo qué palabra va en miel:
 *  - `texto`: el título entero, con esa parte entre asteriscos («Tu *archivo*»).
 *  - `partes`: ya partido en varias claves, alternas —blanco, miel, blanco—.
 */
export default function Frase(props: { texto: string } | { partes: string[] }) {
  if ('texto' in props) {
    return props.texto.split('*').map((trozo, i) => (i % 2 === 1 ? <em key={i} className="acento">{trozo}</em> : trozo));
  }
  const { partes } = props;
  return partes.map((texto, i) => (
    <Fragment key={i}>
      {i > 0 && separacion(partes[i - 1], texto)}
      {i % 2 === 1 ? <em className="acento">{texto}</em> : texto}
    </Fragment>
  ));
}
