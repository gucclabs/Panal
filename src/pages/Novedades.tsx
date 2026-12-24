import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import ListaDeAnuncios from '@/components/campana/ListaDeAnuncios';
import ListaDeAvisos from '@/components/campana/ListaDeAvisos';
import BarraDePestanas from '@/components/campana/BarraDePestanas';
import { PESTANAS, type Pestana } from '@/components/campana/pestanas';
import Recompensas from '@/components/campana/Recompensas';
import { useNuevosMientrasMira } from '@/components/campana/usarNuevos';
import Ambiente from '@/components/piezas/Ambiente';
import Frase from '@/components/piezas/Frase';
import { useCampana } from '@/hooks/useCampana';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';

/**
 * Lo que hay de nuevo (`/novedades`): los avisos, los anuncios y las
 * recompensas, cada cosa en su pestaña. La pestaña va en la dirección
 * (`#anuncios`), para poder mandarla y para que «atrás» vuelva a la de antes.
 */
export default function Novedades() {
  const { t } = useTranslation();
  useTituloDePagina('campana.metaTitle');
  const { hash } = useLocation();
  const navegar = useNavigate();
  const pedida = hash.slice(1);
  const c = useCampana();
  // Sin wallet no hay más avisos que los propios anuncios: se empieza por ellos.
  const pestana: Pestana = pedida === 'ajustes' ? 'avisos' : ((PESTANAS as readonly string[]).includes(pedida) ? (pedida as Pestana) : c.conectada ? 'avisos' : 'anuncios');
  const vistos = useNuevosMientrasMira(c, pestana === 'avisos');

  useEffect(() => {
    if (pedida === 'ajustes') document.getElementById('ajustes')?.scrollIntoView({ block: 'start' });
  }, [pedida, c.cargando]);

  return (
    <section className="con-ambiente con-campana relative overflow-x-clip pb-20 md:pb-28">
      <Ambiente pieza="campana" corazon={false} />
      <div className="container-hive relative pt-8 md:pt-14">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }} className="alto-de-la-pieza">
          <h1 className="display-xl max-w-[14ch]">
            <Frase texto={t('campana.titulo')} />
          </h1>
          <p className="bajada mt-5 max-w-xl">{t('campana.bajada')}</p>
          <BarraDePestanas
            puesta={pestana}
            poner={(p) => navegar({ hash: p }, { replace: true, preventScrollReset: true })}
            nuevos={vistos.size || c.nuevos.size}
            idDeCuerpo="cuerpo-de-novedades"
            className="mt-7 w-full max-w-[33rem] md:mt-9"
          />
        </motion.div>
        <div id="cuerpo-de-novedades" role="tabpanel" className="relative mt-7 md:mt-9">
          {pestana === 'avisos' && <ListaDeAvisos campana={c} vistos={vistos} />}
          {pestana === 'anuncios' && <ListaDeAnuncios campana={c} />}
          {pestana === 'recompensas' && <Recompensas campana={c} />}
        </div>
      </div>
    </section>
  );
}
