/**
 * Panal — ¿esta app la firmamos nosotros?
 *
 * Lo mira la parte nativa (`android/.../Original.java`), que explica hasta dónde
 * llega. `false` si es la nuestra, si no se puede saber, en el navegador y en la
 * app de Google Play, que la firma Google: solo se dice algo con la firma de otro
 * delante.
 */
import { useEffect, useState } from 'react';
import { registerPlugin } from '@capacitor/core';

const Original = registerPlugin<{ mirar(): Promise<{ ajena?: boolean }> }>('Original');

let sabido: Promise<boolean> | null = null;

/** ¿Es una copia firmada por otro? Se mira una vez: la firma no cambia con la app abierta. */
export function esCopiaAjena(): Promise<boolean> {
  sabido ??= Original.mirar().then(
    (r) => r.ajena === true,
    () => false,
  );
  return sabido;
}

export function useCopiaAjena(): boolean {
  const [ajena, setAjena] = useState(false);
  useEffect(() => {
    let viva = true;
    void esCopiaAjena().then((a) => viva && setAjena(a));
    return () => {
      viva = false;
    };
  }, []);
  return ajena;
}
