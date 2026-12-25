import { Component, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RotateCw } from 'lucide-react';
import Cartel from '@/components/piezas/Cartel';
import Frase from '@/components/piezas/Frase';

/**
 * Lo que se ve si una página se rompe: su cartel, con el menú y el pie en su sitio.
 *
 * Sin este límite, un fallo en CUALQUIER página se llevaba la web entera y
 * quedaba la pantalla vacía. Va dentro de `Layout` y con la ruta como `key`, así
 * que al ir a otra página se empieza de cero.
 */
function PaginaRota() {
  const { t } = useTranslation();
  return (
    <div className="container-hive py-8 md:py-14" role="alert">
      <Cartel portada pieza="vacio" titulo={<Frase texto={t('common.pageBroken')} />} texto={t('common.pageBrokenText')}>
        <button
          type="button"
          className="btn btn-l btn-miel"
          onClick={() => {
            // Sin conexión no hay nada que renovar: se recarga sin más.
            if (!window.__panalRecuperar?.(true, true)) window.location.reload();
          }}
        >
          <RotateCw size={18} aria-hidden />
          {t('common.reload')}
        </button>
        <Link to="/ayuda" className="btn btn-l btn-linea">
          {t('footer.ayuda')}
        </Link>
      </Cartel>
    </div>
  );
}

export default class LimiteDePagina extends Component<{ children: ReactNode }, { rota: boolean }> {
  state = { rota: false };

  static getDerivedStateFromError(): { rota: boolean } {
    return { rota: true };
  }

  render(): ReactNode {
    return this.state.rota ? <PaginaRota /> : this.props.children;
  }
}
