/** Por qué una wallet que es un contrato no puede contratar aquí. Ver `useWalletDeContrato`. */
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export default function AvisoWalletDeContrato({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p role="alert" className={cn('tarjeta-terra flex items-start gap-2 px-4 py-3 text-left text-[0.8125rem] leading-relaxed text-ink-2', className)}>
      <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
      <span>{t('wallet.deContrato')}</span>
    </p>
  );
}
