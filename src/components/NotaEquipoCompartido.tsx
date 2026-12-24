/**
 * Lo que se abre y se escribe se queda en este navegador, sin cifrar, también al
 * desconectar la wallet: quien use después el mismo ordenador lo puede leer. Se
 * dice donde se guarda (el archivo y las conversaciones).
 */
import { useTranslation } from 'react-i18next';

export default function NotaEquipoCompartido({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  return <p className={`max-w-xl text-[0.8125rem] leading-relaxed text-ink-3 ${className}`}>{t('common.equipoCompartido')}</p>;
}
