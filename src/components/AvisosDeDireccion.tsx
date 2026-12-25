/**
 * Bajo la casilla de una dirección: si imita a una conocida o si lleva dentro un
 * programa que se lleva lo que recibe. Casi siempre, nada. Ver `useAvisosDeDireccion`.
 */
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAvisosDeDireccion } from '@/hooks/useAvisosDeDireccion';

export default function AvisosDeDireccion({ direccion, cadena, mias }: { direccion: string; cadena: number; mias?: readonly string[] }) {
  const { t } = useTranslation();
  const { parecida, barredor } = useAvisosDeDireccion(direccion, cadena, mias);
  if (!parecida && !barredor) return null;
  return (
    <div role="alert" className="tarjeta-terra mt-2 flex items-start gap-2 px-4 py-3 text-start text-[0.8125rem] leading-relaxed text-ink-2">
      <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
      <span className="min-w-0">
        {barredor && <span className="block">{t('wallet.sweeper')}</span>}
        {parecida && (
          <span className="block">
            {t('wallet.lookalike')}
            <bdi dir="ltr" className="mt-1 block break-all font-mono text-ink rtl:text-end">
              {parecida}
            </bdi>
          </span>
        )}
      </span>
    </div>
  );
}
