import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, Loader2 } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { usePanalAgents, isOnchainAgent, marcaDe, type OnchainAgent } from '@/hooks/usePanalAgents';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento } from '@/lib/eventos';
import imagenNavidad from '@/assets/eventos/navidad.webp';
import imagenNavidadMovil from '@/assets/eventos/navidad-movil.webp';
import { cn } from '@/lib/utils';
import type { EstadoVisual } from '@/lib/estados';
import Ambiente from '@/components/piezas/Ambiente';
import Losa from '@/components/piezas/Losa';
import Sello from '@/components/piezas/Sello';

/**
 * La imagen de cada evento, arriba de su tarjeta: la ancha y, para el teléfono,
 * la misma escena más de cerca. Va aquí y no en
 * `lib/eventos.ts` porque esa lista la comparte la app, que no la enseña: allí
 * solo engordaría el APK. Sin texto dentro, para no tener que traducirla; es
 * decorativa (`alt=""`), lo que dice el evento está en la tarjeta.
 */
const IMAGENES: Partial<Record<Evento['id'], { ancha: string; movil: string }>> = {
  'navidad-2026': { ancha: imagenNavidad, movil: imagenNavidadMovil },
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

  useEffect(() => {
    const previo = document.title;
    document.title = t('eventos.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  return (
    <section className="con-ambiente relative overflow-hidden pb-20 md:pb-28">
      <Ambiente />
      <div className="container-hive relative pt-8 md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('eventos.eyebrow')}</p>
          <h1 className="display-l mt-5 max-w-[14ch] text-ink md:text-[5rem]">
            {t('eventos.title')} <em className="acento text-honey">{t('eventos.titleEm')}</em>
          </h1>
          <p className="mt-6 max-w-xl text-[1.125rem] leading-[1.6] text-ink-2">{t('eventos.lead')}</p>
        </motion.div>

        <div className="mt-12 flex flex-col gap-10 md:mt-16">
          {EVENTOS.map((e) => (
            <TarjetaDeEvento key={e.id} evento={e} />
          ))}
        </div>
      </div>
    </section>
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
    { pieza: 'pago', fondo: 'miel', texto: t(`eventos.${evento.id}.paso1`) },
    { pieza: 'regalo', fondo: 'negro', texto: t(`eventos.${evento.id}.paso2`, { days: evento.dias }) },
    { pieza: 'chat', fondo: 'carbon', texto: t(`eventos.${evento.id}.paso3`, { perDay: evento.porDia }) },
  ] as const;

  return (
    <motion.article
      id={evento.id}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.1, ease: 'easeOut' }}
      className="scroll-mt-28 overflow-hidden rounded-[28px] bg-cream"
    >
      {IMAGENES[evento.id] && (
        <picture>
          <source media="(max-width: 640px)" srcSet={IMAGENES[evento.id]?.movil} width={1200} height={600} />
          <img
            src={IMAGENES[evento.id]?.ancha}
            alt=""
            width={2400}
            height={800}
            decoding="async"
            className="aspect-[2/1] w-full object-cover sm:aspect-[3/1]"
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
        <h2 className="display-l mt-5 text-ink">{t(`eventos.${evento.id}.title`)}</h2>
        <p className="mt-5 max-w-3xl text-[1.0625rem] leading-[1.65] text-ink-2">
          {t(`eventos.${evento.id}.text`, { days: evento.dias, perDay: evento.porDia, hasta })}
        </p>

        <ol className="mt-9 grid gap-3 md:grid-cols-3">
          {pasos.map((p, i) => (
            <li key={i}>
              <Losa
                fondo={p.fondo}
                pieza={p.pieza}
                anchoPieza={170}
                clasePieza="w-32 md:w-40 [--fuera:1.25rem]"
                className={cn('h-full min-h-[16rem] md:min-h-[18rem] md:[--p:1.5rem]', p.fondo === 'carbon' && 'bg-paper')}
              >
                <span className="font-display text-[2.5rem] font-bold leading-none tracking-[-0.04em]">{i + 1}</span>
                <p className="mt-4 text-[1.0625rem] font-medium leading-[1.45] text-ink">{p.texto}</p>
              </Losa>
            </li>
          ))}
        </ol>

        {estado !== 'terminado' && (
          <div className="mt-10">
            <h3 className="titulo-seccion">{t('eventos.participantes')}</h3>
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
                      className="tarjeta tarjeta-viva group flex items-center gap-3.5 bg-paper p-3.5"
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
