import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, Gift, Loader2, MessageCircle, ShoppingBag } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { usePanalAgents, isOnchainAgent, marcaDe, type OnchainAgent } from '@/hooks/usePanalAgents';
import { fechaCorta } from '@/lib/chat';
import { EVENTOS, estadoDe, participantesDe, type Evento } from '@/lib/eventos';
import imagenNavidad from '@/assets/eventos/navidad.webp';
import Celda, { Numero } from '@/components/piezas/Celda';
import Sello from '@/components/piezas/Sello';
import type { EstadoVisual } from '@/lib/estados';

/**
 * La imagen de cada evento, arriba de su tarjeta. Va aquí y no en
 * `lib/eventos.ts` porque esa lista la comparte la app, que no la enseña: allí
 * solo engordaría el APK. Sin texto dentro, para no tener que traducirla; es
 * decorativa (`alt=""`), lo que dice el evento está en la tarjeta.
 */
const IMAGENES: Partial<Record<Evento['id'], string>> = { 'navidad-2026': imagenNavidad };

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
    <section className="relative overflow-hidden pb-20 pt-12 md:pb-24 md:pt-16">
      <div className="ambiente" aria-hidden />
      <div className="container-hive relative">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('eventos.eyebrow')}</p>
          <h1 className="display-xl mt-4 text-ink">
            {t('eventos.title')} <em className="serif-accent text-monad-mist">{t('eventos.titleEm')}</em>
          </h1>
          <p className="mt-5 max-w-2xl text-[1.0625rem] leading-relaxed text-ink-2">{t('eventos.lead')}</p>
        </motion.div>

        <div className="mt-10 flex flex-col gap-8">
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
    { icono: ShoppingBag, texto: t(`eventos.${evento.id}.paso1`) },
    { icono: Gift, texto: t(`eventos.${evento.id}.paso2`, { days: evento.dias }) },
    { icono: MessageCircle, texto: t(`eventos.${evento.id}.paso3`, { perDay: evento.porDia }) },
  ];

  return (
    <motion.article
      id={evento.id}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.1, ease: 'easeOut' }}
      className="tarjeta scroll-mt-28 p-5 md:p-8"
    >
      {IMAGENES[evento.id] && (
        <img
          src={IMAGENES[evento.id]}
          alt=""
          width={2400}
          height={800}
          decoding="async"
          className="mb-7 aspect-[3/1] w-full rounded-2xl border border-line object-cover"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <Celda Icono={Gift} tamano={52} className="shrink-0" />
          <div>
            <h2 className="font-display text-2xl font-bold tracking-[-0.01em] text-ink">{t(`eventos.${evento.id}.title`)}</h2>
            <p className="con-icono mt-1 gap-1.5 text-[0.9375rem] text-ink-2">
              <CalendarDays size={16} aria-hidden />
              {t('eventos.fechas', { desde, hasta })}
            </p>
          </div>
        </div>
        <Sello estado={VISTO[estado]} grande>
          {estado === 'abierto'
            ? t('eventos.estado.abierto', { hasta })
            : estado === 'pronto'
              ? t('eventos.estado.pronto', { desde })
              : estado === 'en-curso'
                ? t('eventos.estado.enCurso')
                : t('eventos.estado.terminado')}
        </Sello>
      </div>

      <p className="mt-6 max-w-3xl text-[1rem] leading-relaxed text-ink-2">
        {t(`eventos.${evento.id}.text`, { days: evento.dias, perDay: evento.porDia, hasta })}
      </p>

      <ol className="mt-8 grid gap-4 md:grid-cols-3">
        {pasos.map((p, i) => (
          <li key={i} className="pozo flex gap-3.5 p-4">
            <Numero n={i + 1} tamano={32} />
            <span className="flex flex-col gap-1.5 text-[0.875rem] leading-relaxed text-ink-2">
              <p.icono className="size-[18px] text-monad-mist" aria-hidden />
              {p.texto}
            </span>
          </li>
        ))}
      </ol>

      {estado !== 'terminado' && (
        <div className="mt-8">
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
                    className="tarjeta tarjeta-viva group flex items-center gap-3 p-3"
                  >
                    <HexAvatar seed={agente.wallet} size={40} logo={marcaDe(agente).logo} alt={agente.name} />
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
    </motion.article>
  );
}
