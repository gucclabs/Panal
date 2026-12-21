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
import { cn } from '@/lib/utils';
import imagenNavidad from '@/assets/eventos/navidad.webp';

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
    <section className="bg-cream pt-32 pb-24 md:pt-40 md:pb-32">
      <div className="container-hive">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="eyebrow text-honey-deep">{t('eventos.eyebrow')}</p>
          <h1 className="display-xl mt-4 text-ink">
            {t('eventos.title')} <em className="serif-accent text-honey-deep">{t('eventos.titleEm')}</em>
          </h1>
          <p className="mt-5 max-w-2xl text-[1.0625rem] leading-relaxed text-ink-2">{t('eventos.lead')}</p>
        </motion.div>

        <div className="mt-14 flex flex-col gap-10">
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
      className="scroll-mt-28 rounded-2xl border border-line bg-paper p-6 shadow-card md:p-10"
    >
      {IMAGENES[evento.id] && (
        <img
          src={IMAGENES[evento.id]}
          alt=""
          width={2400}
          height={800}
          decoding="async"
          className="mb-8 aspect-[3/1] w-full rounded-xl border border-line object-cover"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-honey-soft text-honey-deep">
            <Gift className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-[-0.01em] text-ink">{t(`eventos.${evento.id}.title`)}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-[0.9375rem] text-ink-2">
              <CalendarDays className="size-4" aria-hidden />
              {t('eventos.fechas', { desde, hasta })}
            </p>
          </div>
        </div>
        <span
          className={cn(
            'rounded-full px-3 py-1 text-[0.8125rem] font-semibold',
            estado === 'abierto' ? 'bg-honey text-ink' : 'border border-line text-ink-2',
          )}
        >
          {estado === 'abierto'
            ? t('eventos.estado.abierto', { hasta })
            : estado === 'pronto'
              ? t('eventos.estado.pronto', { desde })
              : estado === 'en-curso'
                ? t('eventos.estado.enCurso')
                : t('eventos.estado.terminado')}
        </span>
      </div>

      <p className="mt-6 max-w-3xl text-[1rem] leading-relaxed text-ink-2">
        {t(`eventos.${evento.id}.text`, { days: evento.dias, perDay: evento.porDia, hasta })}
      </p>

      <ol className="mt-8 grid gap-4 md:grid-cols-3">
        {pasos.map((p, i) => (
          <li key={i} className="flex gap-3 rounded-xl border border-line bg-cream p-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-paper font-mono text-[0.8125rem] font-semibold text-honey-deep">
              {i + 1}
            </span>
            <span className="flex flex-col gap-1.5 text-[0.875rem] leading-relaxed text-ink-2">
              <p.icono className="size-4 text-ink-3" aria-hidden />
              {p.texto}
            </span>
          </li>
        ))}
      </ol>

      {estado !== 'terminado' && (
        <div className="mt-10">
          <h3 className="font-display text-lg font-semibold text-ink">{t('eventos.participantes')}</h3>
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
                    className="flex items-center gap-3 rounded-xl border border-line bg-paper p-3 transition-colors hover:border-honey"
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
