import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/**
 * Los encargos no se pudieron leer de la cadena. Se dice así, y no «no tienes
 * ninguno»: en el archivo y en los chats, un fallo de la red parecía una cuenta
 * vacía justo a quien viene a buscar lo que pagó.
 */
export default function SinLeerEncargos({ onReintentar, className }: { onReintentar: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex flex-col items-center gap-3 tarjeta-terra px-6 py-14 text-center', className)}>
      <AlertTriangle size={28} className="text-terra" />
      <p className="text-[0.875rem] text-ink-2">{t('tasks.loadError')}</p>
      <button type="button" onClick={onReintentar} className="btn btn-s btn-linea">
        <RefreshCw size={13} /> {t('tasks.retry')}
      </button>
    </div>
  );
}
