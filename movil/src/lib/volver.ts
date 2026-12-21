import { useNavigate } from 'react-router-dom';
import { INICIO } from '~/lib/canal';

/**
 * Volver, desde una pantalla que se abre por el menú.
 *
 * Si se llegó sin nada detrás —un enlace, un aviso— no hay a dónde volver, y
 * el botón lleva al inicio en vez de a ninguna parte.
 */
export function useVolver(): () => void {
  const navegar = useNavigate();
  return () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navegar(-1);
    else navegar(INICIO, { replace: true });
  };
}
