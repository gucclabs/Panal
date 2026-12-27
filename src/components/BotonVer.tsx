/** «Ver», al lado de guardar un archivo recibido: enseña lo que lleva sin abrirlo (`lib/visor.ts`). */
import { useEffect } from 'react';
import { Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { prepararRevision } from '@/lib/revisionDeArchivos';

export default function BotonVer({ nombre, onClick, disabled }: { nombre: string; onClick: () => void; disabled?: boolean }) {
  const { t } = useTranslation();
  useEffect(() => {
    prepararRevision().catch(() => {});
  }, []);
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={`${t('visor.verSinAbrir')}: ${nombre}`} className="btn btn-s btn-linea shrink-0">
      <Eye size={13} aria-hidden /> {t('visor.ver')}
    </button>
  );
}
