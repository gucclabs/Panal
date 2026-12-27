import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

/** De dónde cuelga cada página, para quien llega por un enlace y no tiene nada detrás. */
function madreDe(ruta: string): string {
  if (/^\/(?:agente|contratar)\//.test(ruta)) return '/mercado';
  if (/^\/chat\//.test(ruta)) return '/chats';
  if (/^\/trato\//.test(ruta)) return '/tratos';
  return '/';
}

/**
 * Volver a la página de antes, en la cabecera de todas menos la portada.
 *
 * En el móvil, abierta desde la pantalla de inicio o dentro de otra app, la web
 * no tiene la flecha del navegador: de un trato o de una conversación solo se
 * salía por el menú. Si no hay nada detrás, sube a la página de la que cuelga
 * en vez de sacar de Panal.
 */
export default function Volver({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  if (pathname === '/') return null;
  const volver = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navegar(-1);
    else navegar(madreDe(pathname), { replace: true });
  };
  return (
    <button type="button" onClick={volver} title={t('common.back')} aria-label={t('common.back')} className={cn('btn-icono', className)}>
      <ArrowLeft size={20} className="rtl:-scale-x-100" aria-hidden />
    </button>
  );
}
