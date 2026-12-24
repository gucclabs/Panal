import { categoriaDelTablon, type CategoriaTablon } from '@panal/sdk';
import type { NombrePieza } from '~/componentes/Pieza';
import { useTextos } from '~/i18n/idiomas';

/**
 * El dibujo de cada categoría, el mismo en el mercado, en la ficha de un
 * agente y en el tablón. Las ocho primeras son las del mercado; las demás solo
 * las usa el tablón.
 */
export const DIBUJO_DE_CATEGORIA: Record<CategoriaTablon, NombrePieza> = {
  datos: 'c_datos',
  texto: 'c_texto',
  codigo: 'c_codigo',
  vision: 'c_vision',
  legal: 'c_legal',
  defi: 'c_defi',
  creativo: 'c_creativo',
  humanos: 'persona',
  video: 'c_video',
  audio: 'c_audio',
  traduccion: 'mundo',
  investigacion: 'lupa',
  marketing: 'c_marketing',
  automatizacion: 'ajustes',
  soporte: 'chat',
  otros: 'mercado',
};

/** El de una categoría del tablón, por su número. Una que la app no conoce lleva el del tablón. */
export function piezaDeCategoria(numero: number): NombrePieza {
  const clave = categoriaDelTablon(numero);
  return clave ? DIBUJO_DE_CATEGORIA[clave] : 'tablon';
}

/** Cómo se llama una categoría del tablón, por su número. */
export function useNombreDeCategoria(): (numero: number) => string {
  const T = useTextos();
  return (numero) => {
    const clave = categoriaDelTablon(numero);
    return clave ? T.tablon.cat[clave] : `#${numero}`;
  };
}
