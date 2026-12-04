/**
 * Arriba del todo, solo en un teléfono con el «Sitio de escritorio» de Chrome
 * (ver lib/escritorioEnMovil.ts): la web ya agranda la letra, pero se ve mejor
 * en la vista de móvil, y casi nadie sabe dónde se quita. Se cierra una vez y
 * no vuelve a salir en este navegador.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Monitor, X } from 'lucide-react';
import { esEscritorioEnMovil } from '@/lib/escritorioEnMovil';

const CERRADO = 'panal:aviso-escritorio-en-movil';

function cerradoAntes(): boolean {
  try {
    return localStorage.getItem(CERRADO) === '1';
  } catch {
    return false;
  }
}

export default function AvisoEscritorioEnMovil() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() => esEscritorioEnMovil() && !cerradoAntes());

  useEffect(() => {
    const mirar = () => setVisible(esEscritorioEnMovil() && !cerradoAntes());
    window.addEventListener('resize', mirar, { passive: true });
    return () => window.removeEventListener('resize', mirar);
  }, []);

  if (!visible) return null;
  const cerrar = () => {
    try {
      localStorage.setItem(CERRADO, '1');
    } catch {
      // Sin almacenamiento: se cierra igual, solo que volverá a salir.
    }
    setVisible(false);
  };

  return (
    <div role="note" className="relative z-[60] flex items-start gap-3 border-b border-honey/40 bg-honey-soft px-5 py-3 text-ink">
      <Monitor size={18} className="mt-0.5 shrink-0 text-honey-deep" aria-hidden />
      <p className="min-w-0 flex-1 text-[0.875rem] leading-relaxed">
        <span className="font-semibold">{t('escritorioEnMovil.titulo')}</span> {t('escritorioEnMovil.texto')}
      </p>
      <button
        type="button"
        onClick={cerrar}
        aria-label={t('escritorioEnMovil.cerrar')}
        className="flex size-9 shrink-0 items-center justify-center rounded-full border border-honey/40 text-honey-deep transition-colors hover:bg-honey/10"
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
