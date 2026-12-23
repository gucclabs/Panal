import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import Cartel from '@/components/piezas/Cartel';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { useWallet } from '@/hooks/useWallet';

/**
 * Una página que necesita la wallet, antes de conectarla: qué se va a encontrar
 * dentro, su dibujo y un solo botón.
 */
export default function Conecta({ pieza, titulo, texto }: { pieza: NombreDePieza; titulo: ReactNode; texto: ReactNode }) {
  const { t } = useTranslation();
  const { connect } = useWallet();
  return (
    <div className="container-hive flex min-h-[calc(100dvh-4rem)] flex-col justify-center py-8 md:min-h-[calc(100dvh-4.5rem)] md:py-14">
      <Cartel portada pieza={pieza} titulo={titulo} texto={texto}>
        <button type="button" onClick={connect} className="btn btn-l btn-linea">
          {t('nav.connect')}
        </button>
      </Cartel>
    </div>
  );
}
