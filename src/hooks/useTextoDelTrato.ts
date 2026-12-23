import { useTranslation } from 'react-i18next';
import { PASOS_DEL_TRATO, type CaminoDelTrato } from '@/lib/caminoDelTrato';

/** El estado de un trato en una palabra: «Propuesta», «Pagado», «En disputa». */
export function useTextoDelTrato(camino: CaminoDelTrato): string {
  const { t } = useTranslation();
  return camino.desvio
    ? t(`trato.camino.corto.${camino.desvio}`)
    : t(`trato.camino.pasos.${PASOS_DEL_TRATO[Math.max(0, camino.hechos - 1)]}`);
}
