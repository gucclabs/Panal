import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, Loader2 } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { usePanalAgents, isOnchainAgent, marcaDe, simboloDe, type OnchainAgent } from '@/hooks/usePanalAgents';
import { useAnuncios } from '@/hooks/useAnuncios';
import { enElMercado, formatMon } from '@/data/agents';
import { finDeAnuncio, textoDeAnuncio } from '@/lib/anuncios';
import { descuentosAbiertos, type DescuentoAbierto } from '@/lib/rebajas';
import RebajaDePrecio from '@/components/market/Rebaja';
import { Dinero } from '@/components/piezas/Pinta';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento } from '@/lib/eventos';
import type { EstadoVisual } from '@/lib/estados';
import Ambiente from '@/components/piezas/Ambiente';
import { Numero } from '@/components/piezas/Celda';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';
import Sello from '@/components/piezas/Sello';

/**
 * La imagen de cada evento, arriba de su tarjeta: la ancha y, para el teléfono,
 * la misma escena más de cerca. Va aquí y no en
 * `lib/eventos.ts` porque esa lista la comparte la app, que no la enseña: allí
 * solo engordaría el APK. Sin texto dentro, para no tener que traducirla; es
 * decorativa (`alt=""`), lo que dice el evento está en la tarjeta.
 */
const IMAGENES: Partial<Record<Evento['id'], { ancha: string; movil: string }>> = {
  'navidad-2026': { ancha: '/anuncios/navidad.webp', movil: '/anuncios/navidad-movil.webp' },
};

/**
 * Los eventos de Panal (`/eventos`): qué hay, hasta cuándo y con qué agentes.
 *
 * El de Navidad: comprar cualquier paquete de un agente que participa da 30
 * días de chat gratis con él. Quién participa no se escribe aquí: se le
 * pregunta a la ficha de cada agente (`participantesDe`, lib/eventos.ts),
 * porque lo decide su dueño y puede apagarlo cuando quiera.
 */
/** Cómo se ve cada momento de un evento. */
const VISTO: Record<ReturnType<typeof estadoDe>, EstadoVisual> = {
  abierto: 'aprobado',
  pronto: 'pendiente',
  'en-curso': 'enCurso',
  terminado: 'cancelado',
};

export default function Eventos() {
  const { t } = useTranslation();
  const { anuncios, ahora } = useAnuncios();
  const { agents } = usePanalAgents();
  const descuentos = useMemo(
    () => descuentosAbiertos(anuncios, agents.filter(isOnchainAgent).filter(enElMercado), simboloDe, ahora),
    [anuncios, agents, ahora],
  );

  useEffect(() => {
    const previo = document.title;
    document.title = t('eventos.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  return (
    <section className="con-ambiente relative overflow-x-clip pb-20 md:pb-28">
      <Ambiente />
      <div className="container-hive relative pt-8 md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('eventos.eyebrow')}</p>
          <h1 className="display-xl mt-5 max-w-[16ch]">
            <Frase partes={[t('eventos.title'), t('eventos.titleEm')]} />
          </h1>
          <p className="bajada mt-5 max-w-xl">{t('eventos.lead')}</p>
        </motion.div>

        <div className="mt-12 flex flex-col gap-10 md:mt-16">
          {descuentos.map((d) => (
            <TarjetaDeDescuento key={d.anuncio.id} descuento={d} ahora={ahora} />
          ))}
          {EVENTOS.map((e) => (
            <TarjetaDeEvento key={e.id} evento={e} />
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Un descuento abierto: el mismo anuncio de la campana, y debajo cada agente con
 * lo que cuesta ahora y lo que costaba.
 */
function TarjetaDeDescuento({ descuento, ahora }: { descuento: DescuentoAbierto<OnchainAgent>; ahora: number }) {
  const { t, i18n } = useTranslation();
  const { anuncio: a, agentes } = descuento;
  const x = textoDeAnuncio(a, i18n.language);
  const fin = finDeAnuncio(a, i18n.language, ahora);
  return (
    <motion.article
      id={a.id}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.1, ease: 'easeOut' }}
      className="scroll-mt-28 overflow-hidden rounded-[28px] bg-carta"
    >
      <div className="p-5 md:p-9">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            {fin && (
              <Sello estado="aprobado" grande>
                {fin.hoy ? t('campana.anuncio.hoy') : t('campana.anuncio.hasta', { dia: fin.dia })}
              </Sello>
            )}
            <h2 className="display-l mt-5">
              <Frase texto={x.titulo} />
            </h2>
            <p className="bajada mt-4 max-w-3xl">{x.texto}</p>
          </div>
          <Pieza nombre={a.pieza} ancho={160} anchoMovil={104} className="hidden w-40 shrink-0 sm:block" />
        </div>
        <h3 className="titulo-seccion mt-8">
          <Frase texto={t('eventos.conDescuento')} />
        </h3>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agentes.map(({ agente, rebaja }) => (
            <li key={agente.workerAddress}>
              <Link to={`/agente/${agente.id}`} className="tarjeta tarjeta-viva group flex h-full items-center gap-3.5 p-3.5">
                <HexAvatar seed={agente.wallet} size={56} logo={marcaDe(agente).logo} alt="" />
                <span className="min-w-0 flex-1">
                  <span className="nombre block truncate">{agente.name}</span>
                  <span className="mt-1 block text-[1.0625rem] font-bold tabular-nums">
                    <Dinero cantidad={formatMon(agente.pricePerTask)} simbolo={simboloDe(agente)} cadena={agente.cadena} />
                  </span>
                  <RebajaDePrecio rebaja={rebaja} simbolo={simboloDe(agente)} className="mt-1.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </motion.article>
  );
}

function TarjetaDeEvento({ evento }: { evento: Evento }) {
  const { t, i18n } = useTranslation();
  const estado = estadoDe(evento);
  const { agents, loading } = usePanalAgents();
  // Solo los que pueden tener chat: con ficha pública y dirección donde recibir.
  const candidatos = useMemo(
    () => agents.filter((a): a is OnchainAgent => isOnchainAgent(a) && !a.privado && !!a.botUrl),
    [agents],
  );
  const participantes = useQuery({
    queryKey: ['eventos', evento.id, candidatos.map((a) => a.workerAddress.toLowerCase()).sort().join(',')],
    queryFn: () => participantesDe(evento, candidatos),
    enabled: !loading && candidatos.length > 0 && estado !== 'terminado',
    staleTime: 5 * 60_000,
  });

  const desde = fechaCorta(evento.desde, i18n.language);
  const hasta = fechaCorta(evento.hasta, i18n.language);
  const pasos = [
    { pieza: 'pago', texto: t(`eventos.${evento.id}.paso1`) },
    { pieza: 'regalo', texto: t(`eventos.${evento.id}.paso2`, { days: evento.dias }) },
    { pieza: 'chat', texto: t(`eventos.${evento.id}.paso3`, { perDay: evento.porDia }) },
  ] as const;

  return (
    <motion.article
      id={evento.id}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.1, ease: 'easeOut' }}
      className="scroll-mt-28 overflow-hidden rounded-[28px] bg-carta"
    >
      {IMAGENES[evento.id] && (
        <picture>
          <source media="(max-width: 640px)" srcSet={IMAGENES[evento.id]?.movil} width={1260} height={560} />
          <img
            src={IMAGENES[evento.id]?.ancha}
            alt=""
            width={2400}
            height={800}
            decoding="async"
            className="aspect-[9/4] w-full object-cover min-[641px]:aspect-[3/1]"
          />
        </picture>
      )}
      <div className="p-5 md:p-9">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Sello estado={VISTO[estado]} grande>
            {estado === 'abierto'
              ? t('eventos.estado.abierto', { hasta })
              : estado === 'pronto'
                ? t('eventos.estado.pronto', { desde })
                : estado === 'en-curso'
                  ? t('eventos.estado.enCurso')
                  : t('eventos.estado.terminado')}
          </Sello>
          <p className="con-icono gap-2 text-[0.9375rem] font-medium text-ink-2">
            <CalendarDays size={17} aria-hidden />
            {t('eventos.fechas', { desde, hasta })}
          </p>
        </div>
        <h2 className="display-l mt-5 text-honey">{t(`eventos.${evento.id}.title`)}</h2>
        <p className="bajada mt-4 max-w-3xl">
          {t(`eventos.${evento.id}.text`, { days: evento.dias, perDay: evento.porDia, hasta })}
        </p>

        <ol className="mt-9 grid gap-3 md:grid-cols-3">
          {pasos.map((p, i) => (
            <li key={i} className="tarjeta flex items-center gap-4 p-5 md:flex-col md:items-stretch md:justify-between md:gap-6 md:p-6">
              <div className="min-w-0 flex-1 md:flex-none">
                <Numero n={i + 1} tamano={44} />
                <p className="texto-ficha mt-3.5 font-medium text-ink-2">{p.texto}</p>
              </div>
              <Pieza nombre={p.pieza} ancho={160} anchoMovil={104} className="w-[6.5rem] shrink-0 md:w-40 md:self-end" />
            </li>
          ))}
        </ol>

        {estado !== 'terminado' && (
          <div className="mt-10">
            <h3 className="titulo-seccion"><Frase texto={t('eventos.participantes')} /></h3>
            {loading || participantes.isLoading ? (
              <p className="mt-4 flex items-center gap-2 text-[0.875rem] text-ink-3">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {t('eventos.buscando')}
              </p>
            ) : (participantes.data ?? []).length === 0 ? (
              <p className="mt-4 text-[0.875rem] text-ink-3">{t('eventos.ninguno')}</p>
            ) : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(participantes.data ?? []).map(({ agente }) => (
                  <li key={agente.workerAddress}>
                    <Link
                      to={`/agente/${agente.id}`}
                      className="tarjeta tarjeta-viva group flex items-center gap-3.5 p-3.5"
                    >
                      <HexAvatar seed={agente.wallet} size={48} logo={marcaDe(agente).logo} alt={agente.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{agente.name}</span>
                        <span className="block truncate text-[0.8125rem] text-ink-3">{t('eventos.verPaquetes')}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-6 text-[0.8125rem] leading-relaxed text-ink-3">{t(`eventos.${evento.id}.nota`)}</p>
          </div>
        )}
      </div>
    </motion.article>
  );
}
