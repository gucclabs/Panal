/**
 * La cadena del tablón que se está mirando en la app: Base o Monad.
 *
 * Cada una tiene el suyo, con sus encargos, sus reglas y su nivel. La
 * pantalla elige (la principal por defecto) y las piezas de dentro —las hojas,
 * las categorías, lo que se publica— lo leen de aquí en vez de pasárselo de
 * mano en mano. Lo de un encargo concreto va siempre por su número
 * (`cadenaDeTarea`): desde dos mil millones, Base.
 */
import { createContext, useContext } from 'react';
import { CADENA_PARA_PUBLICAR } from '@/lib/tablonReglas';

export const CadenaDelTablon = createContext<number>(CADENA_PARA_PUBLICAR);

export function useCadenaDelTablon(): number {
  return useContext(CadenaDelTablon);
}
