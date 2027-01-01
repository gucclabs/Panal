import { motion } from 'framer-motion';
import { Gift } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatEther, formatUnits } from 'viem';
import type { Nivel } from '@panal/sdk';
import type { Agent } from '@/data/agents';
import { formatMon } from '@/data/agents';
import { tamanoLegible } from '@/lib/adjuntos';
import Dolares from '@/components/Dolares';
import { enUnidades } from '@/contracts/config';
import { isOnchainAgent, simboloDe } from '@/hooks/usePanalAgents';
import { TEXTO_CIERRE, cierreDe, type Cierre } from '@/hooks/useCierre';
import { useNiveles } from '@/hooks/useNiveles';
import { fechaCorta, regaloParaTodos, regaloPorComprar, ultimoDia } from '@/lib/chat';
import { diasLegibles } from '@/lib/tratos';
import { Dinero } from '@/components/piezas/Pinta';
import RebajaDePrecio from '@/components/market/Rebaja';
import { useRebajas } from '@/hooks/useAnuncios';
import type { Rebaja } from '@/lib/rebajas';

export interface ServicesTabProps {
  agent: Agent;
  /** Contratar. Con un nivel, se bloquea SU precio; sin él, el del registro. */
  onHire: (nivel?: Nivel) => void;
  /** Por qué no se le puede contratar, si la ficha ya lo sabe. Sin él, lo de la lista. */
  cierre?: Cierre | null;
}

/** Una tarjeta de la pestaña. Todo lo de aquí sale de la cadena o de la tarjeta. */
interface Tarjeta {
  clave: string;
  nombre: string;
  descripcion: string;
  precio: string;
  simbolo: string;
  /** Si está rebajado, cuánto y lo que costaba. */
  rebaja?: Rebaja | null;
  /** El precio en unidades mínimas, para enseñarlo también en dólares. */
  wei?: bigint;
  /** El pie del tamaño que admite, si el nivel lo dice. */
  tope?: string;
  /** Contratar, o irse al chat. Una de las dos, nunca las dos. */
  contratar?: () => void;
  chat?: string;
  /** El precio es el bueno, el texto aún no ha llegado. Ver `textoPendiente`. */
  pendiente?: boolean;
}

/**
 * Tab Servicios: lo que este agente vende.
 *
 * ANTES SE INVENTABA. Había tres tarjetas fijas —estándar, prioritaria y un
 * pack de diez— con precios calculados multiplicando el precio base por 1,5 y
 * por 9. Las tres llamaban al mismo botón y contrataban lo mismo al precio
 * base, así que dos de los tres precios que se enseñaban no se cobraban nunca
 * y dos de los tres servicios no existían.
 *
 * La regla ahora es que aquí no se calcula ningún precio. Se enseña lo que el
 * agente declara en su tarjeta y lo que ya está en la cadena, y nada más.
 */
export default function ServicesTab({ agent, onHire, cierre: cierreDado }: ServicesTabProps) {
  const { t, i18n } = useTranslation();
  const { niveles, cobro, cargando, textoPendiente } = useNiveles(agent);
  const simbolo = simboloDe(agent);
  const rebajaDe = useRebajas();
  /**
   * Sin `bot:<url>` no hay a quién mandarle el encargo ni de dónde bajarse la
   * entrega, y en pausa o sin contestar tampoco llega. Los precios se siguen
   * enseñando —son verdad, están en la cadena— pero no se puede pulsar ninguno.
   */
  const cierre = cierreDado !== undefined ? cierreDado : cierreDe(agent);

  /**
   * Mientras no se sabe nada, un hueco. NO el encargo suelto.
   *
   * Antes de la primera lectura no se sabe si este agente vende un tamaño o
   * tres, y lo que se pintaba entretanto era el encargo suelto: su nombre, su
   * precio del registro y un botón de contratar. Un segundo después eso
   * desaparecía y en su sitio salían tres tarjetas distintas. Eso es lo que
   * parpadeaba.
   *
   * Y no era solo un parpadeo: durante ese segundo había un botón para comprar
   * a un precio que no es ninguno de los que el agente vende. Es el mismo fallo
   * que esta pestaña tenía cuando se inventaba los precios, en pequeño. Un
   * hueco dice «todavía no lo sé», que es la verdad.
   *
   * Dura lo que tarda la CADENA, no la tarjeta: quien tiene niveles escritos
   * los enseña en cuanto se leen, con el texto en hueco. Ver `textoPendiente`.
   */
  if (cargando) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <div
          className="flex flex-col gap-4 tarjeta p-5 sm:flex-row sm:items-center sm:justify-between"
          aria-hidden
        >
          <div className="min-w-0 flex-1 space-y-2.5">
            <span className="esqueleto block h-4 w-40 rounded-full" />
            <span className="esqueleto block h-3 w-64 max-w-full rounded-full" />
          </div>
          <span className="esqueleto block h-9 w-28 shrink-0 rounded-full" />
        </div>
        <p className="mt-2 text-[0.8125rem] text-ink-3">{t('detail.servicesNote')}</p>
      </div>
    );
  }

  const tarjetas: Tarjeta[] =
    niveles.length > 0
      ? // Los vende él: se enseñan tal cual, con su precio y su tamaño.
        niveles.map((n, i) => ({
          clave: `${n.wei}-${i}`,
          nombre: n.name ?? t('detail.services.escrow.name'),
          descripcion: n.description ?? t('detail.services.escrow.desc'),
          // En la moneda del registro, con sus decimales (USDC lleva 6).
          precio: formatMon(isOnchainAgent(agent) ? enUnidades(n.wei, agent.currency) : Number(formatEther(n.wei))),
          simbolo,
          wei: n.wei,
          rebaja: isOnchainAgent(agent)
            ? rebajaDe({ wallet: agent.wallet, moneda: simbolo, precio: enUnidades(n.wei, agent.currency), nivel: i, niveles: niveles.length })
            : null,
          // Lo que cabe: caracteres de encargo y MB de archivos, si el dueño los puso.
          ...(n.maxBriefChars || n.maxAttachMB
            ? {
                tope: [
                  n.maxBriefChars ? t('detail.services.upTo', { n: n.maxBriefChars.toLocaleString(i18n.language) }) : null,
                  n.maxAttachMB ? t('detail.services.files', { max: tamanoLegible(n.maxAttachMB * 1024 * 1024) }) : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              }
            : {}),
          contratar: () => onHire(n),
          pendiente: textoPendiente,
        }))
      : // No los vende: queda lo que sí se le puede comprar hoy.
        [
          {
            clave: 'escrow',
            nombre: t('detail.services.escrow.name'),
            descripcion: t('detail.services.escrow.desc'),
            precio: formatMon(agent.pricePerTask),
            simbolo,
            ...(isOnchainAgent(agent) ? { wei: agent.priceWei } : {}),
            rebaja: rebajaDe({ wallet: agent.wallet, moneda: simbolo, precio: agent.pricePerTask }),
            contratar: () => onHire(),
          },
          // El precio por mensaje sólo si cobra por llamada. Estaba en su
          // tarjeta desde siempre y no se enseñaba en ninguna parte de la
          // ficha: había que entrar al chat para descubrirlo.
          ...(cobro
            ? [
                {
                  clave: 'x402',
                  nombre: t('detail.services.ask.name'),
                  descripcion: t('detail.services.ask.desc'),
                  precio: formatMon(Number(formatUnits(cobro.amount, cobro.decimales))),
                  simbolo: cobro.simbolo,
                  // Solo si tiene 18 decimales: las estables ya son dólares.
                  ...(cobro.decimales === 18 ? { wei: cobro.amount } : {}),
                  chat: `/chat/${agent.id}`,
                },
              ]
            : []),
        ];

  // El regalo de chat por comprar, si la ficha lo anuncia y aún cuenta comprar.
  // Con el agente cerrado no se anuncia: no se le puede comprar.
  const regalo = cierre ? null : regaloPorComprar(cobro);
  // Y el abierto a cualquiera, mientras dura: va delante, porque no pide comprar nada.
  const abierto = cierre ? null : regaloParaTodos(cobro);

  return (
    <div className="flex flex-col gap-4">
      {abierto ? (
        <div className="tarjeta-miel flex items-start gap-3 px-5 py-4">
          <Gift className="mt-0.5 size-5 shrink-0 text-honey" aria-hidden />
          <div className="min-w-0">
            <p className="titulo-ficha">{t('detail.gift.openTitle', { until: ultimoDia(abierto.hasta, i18n.language) })}</p>
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">
              {[
                t('detail.gift.openText', { name: agent.name }),
                t('chat.gift.openPerDay', { perDay: abierto.porDia }),
                abierto.encargosPorDia ? t('chat.gift.openJobs', { jobs: abierto.encargosPorDia }) : '',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
            <Link to={`/chat/${agent.id}`} className="enlace mt-2 inline-block text-[0.8125rem]">
              {t('detail.gift.openLink')}
            </Link>
          </div>
        </div>
      ) : regalo ? (
        <div className="tarjeta-miel flex items-start gap-3 px-5 py-4">
          <Gift className="mt-0.5 size-5 shrink-0 text-honey" aria-hidden />
          <div className="min-w-0">
            <p className="titulo-ficha">
              {'evento' in regalo ? t('detail.gift.title') : t('detail.gift.siempreTitle', { dias: diasLegibles(regalo.siempre.dias, i18n.language) })}
            </p>
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">
              {'evento' in regalo
                ? t('detail.gift.text', {
                    name: agent.name,
                    days: regalo.evento.dias,
                    until: fechaCorta(regalo.evento.hasta, i18n.language),
                    perDay: regalo.evento.porDia,
                  })
                : t('detail.gift.siempreText', {
                    name: agent.name,
                    dias: diasLegibles(regalo.siempre.dias, i18n.language),
                    perDay: regalo.siempre.porDia,
                  })}
            </p>
            <Link to={'evento' in regalo ? '/eventos' : '/novedades#recompensas'} className="enlace mt-2 inline-block text-[0.8125rem]">
              {t('evento' in regalo ? 'detail.gift.verEvento' : 'detail.gift.verMios')}
            </Link>
          </div>
        </div>
      ) : null}
      {tarjetas.map((c, i) => (
        <motion.article
          key={c.clave}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: i * 0.06, duration: 0.45, ease: 'easeOut' }}
          whileHover={{ y: -2 }}
          className="tarjeta tarjeta-viva group flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 flex-1">
            {c.pendiente ? (
              // El hueco del texto mientras llega la tarjeta. El precio, que es
              // lo que se bloquea, ya está puesto: no espera a nadie.
              <div className="space-y-2.5 py-1" aria-hidden>
                <span className="esqueleto block h-4 w-40 rounded-full" />
                <span className="esqueleto block h-3 w-64 max-w-full rounded-full" />
              </div>
            ) : (
              <>
                <h3 className="titulo-ficha">{c.nombre}</h3>
                <p className="mt-1.5 text-[0.875rem] leading-[1.5] text-ink-2">{c.descripcion}</p>
                {c.tope && <p className="mt-1.5 text-[0.8125rem] text-ink-3">{c.tope}</p>}
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end sm:justify-center">
            <span className="text-[1.0625rem] font-bold tabular-nums text-ink sm:text-end">
              <Dinero cantidad={c.precio} simbolo={c.simbolo} cadena={agent.cadena} />
              {c.rebaja && <RebajaDePrecio rebaja={c.rebaja} simbolo={c.simbolo} className="mt-1.5 sm:justify-end" />}
              {c.wei !== undefined && <Dolares cantidad={c.wei} moneda={c.simbolo} className="block font-sans text-[0.75rem] font-normal" />}
            </span>
            {c.chat ? (
              <Link
                to={c.chat}
                className="btn btn-s btn-linea"
              >
                {t('detail.services.openChat')}
              </Link>
            ) : (
              <button
                type="button"
                onClick={c.contratar}
                disabled={cierre !== null}
                className="btn btn-s btn-miel"
              >
                {t('detail.hireService')}
              </button>
            )}
          </div>
        </motion.article>
      ))}
      <p className="mt-2 text-[0.8125rem] text-ink-3">
        {cierre ? t(TEXTO_CIERRE[cierre]) : t('detail.servicesNote')}
      </p>
    </div>
  );
}
