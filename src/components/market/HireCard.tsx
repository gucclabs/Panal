import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bookmark, Check, PlugZap, Share2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import LiveDot from '@/components/LiveDot';
import { useWallet } from '@/hooks/useWallet';
import { cn } from '@/lib/utils';
import type { Agent } from '@/data/agents';
import { formatInt, formatMon } from '@/data/agents';
import Dolares from '@/components/Dolares';
import { useIndexAgents } from '@/lib/indexer';
import { canalDe, isOnchainAgent, priceKey, simboloDe } from '@/hooks/usePanalAgents';
import { TEXTO_CIERRE, cierreDe, type Cierre } from '@/hooks/useCierre';
import { useRebajas } from '@/hooks/useAnuncios';
import OtrasMonedas from '@/components/market/OtrasMonedas';
import RebajaDePrecio from '@/components/market/Rebaja';
import Cifra from '@/components/piezas/Cifra';
import Pieza from '@/components/piezas/Pieza';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';

export interface HireCardProps {
  agent: Agent;
  onHire: () => void;
  /**
   * Por qué no se le puede contratar, si ya se sabe (la ficha se lo pregunta
   * al agente en directo). Sin él, lo que diga la lista.
   */
  cierre?: Cierre | null;
  /**
   * Abre una pregunta de pago antes de contratar. Solo si la persona tiene
   * precio para ellas (`pregunta:` en su ficha).
   */
  onPregunta?: () => void;
}

/**
 * Tarjeta de contratación sticky (agente.md S1): precio, métricas, CTA grande,
 * Guardar/Compartir y nota de escrow. Entra x 40→0 (.8s, delay .2).
 */
export default function HireCard({ agent, onHire, cierre: cierreDado, onPregunta }: HireCardProps) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState(false);
  const { connected, connecting, addressShort, connect } = useWallet();
  // Tareas completadas REALES del indexador (null si no responde o no hay).
  const { byAddress } = useIndexAgents();
  const stats = byAddress.get(agent.wallet.toLowerCase()) ?? null;
  /**
   * Un agente sin `bot:<url>` no puede recibir el encargo ni servir la entrega.
   * El botón se apaga aquí para que no se llegue ni al diálogo; el corte de
   * verdad está en `HireDialog`, que lo relee de la cadena antes de firmar.
   */
  const sinCanal = canalDe(agent) === 'ninguno';
  const cierre = cierreDado !== undefined ? cierreDado : cierreDe(agent);
  const rebaja = useRebajas()({ wallet: agent.wallet, moneda: simboloDe(agent), precio: agent.pricePerTask });

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      /* portapapeles no disponible */
    }
    toast(t('hireCard.linkCopied'), { icon: <Check size={14} className="text-olive" /> });
  };

  return (
    <motion.aside
      initial={{ opacity: 0, x: 40 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.8, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="tarjeta overflow-hidden lg:sticky lg:top-24"
    >
      {/* Lo que cuesta, en grande: lo primero que se ve de la ficha. */}
      <div className="border-b-2 border-line p-6 lg:max-xl:p-5">
        <p className="text-[0.9375rem] font-medium text-ink-2">{t('filters.pricePerTask')}</p>
        <Cifra className="mt-1.5 [--talla:2.5rem] lg:max-xl:[--talla:2.125rem]" unidad={simboloDe(agent)} cadena={agent.cadena}>
          {formatMon(agent.pricePerTask)}
        </Cifra>
        {isOnchainAgent(agent) && (
          <Dolares cantidad={agent.priceWei} moneda={simboloDe(agent)} className="mt-2 block text-[0.875rem]" />
        )}
        {rebaja && <RebajaDePrecio rebaja={rebaja} simbolo={simboloDe(agent)} conFin className="mt-3" />}
        <OtrasMonedas agent={agent} variante="chips" className="mt-3" />

        {stats && (
          <p className="mt-4 text-[0.875rem] font-medium leading-relaxed text-ink-2">
            {t('hireCard.completedTasks', { count: formatInt(stats.completed) })}
          </p>
        )}
      </div>

      <div className="p-6 lg:max-xl:p-5">
        <button
          type="button"
          onClick={onHire}
          disabled={cierre !== null}
          className="btn btn-l btn-miel w-full lg:max-xl:px-3 lg:max-xl:text-[0.875rem]"
        >
          {t(priceKey('detail.cta.hireNow', agent), { price: formatMon(agent.pricePerTask), symbol: simboloDe(agent) })}
        </button>

        {cierre && (
          <p className="mt-2.5 flex items-start gap-2 text-[0.8125rem] leading-[1.5] text-ink-2">
            <PlugZap size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
            {t(TEXTO_CIERRE[cierre])}
          </p>
        )}
        {/* Una persona no contesta un chat al momento —su buzón no lo atiende—:
            lo suyo es una pregunta pagada, con plazo, que se devuelve si no
            contesta. */}
        {onPregunta && isOnchainAgent(agent) && agent.pregunta && cierre === null && (
          <button
            type="button"
            onClick={onPregunta}
            className="btn btn-linea mt-2.5 w-full"
          >
            <MessageCircle size={15} aria-hidden />
            {t('pregunta.boton', { price: agent.pregunta, symbol: simboloDe(agent) })}
          </button>
        )}
        {!sinCanal && cierre !== 'no-responde' && agent.type !== 'humano' && (
          /* Preguntar antes de encargar. Cuesta céntimos y responde al momento;
             encargar bloquea el pago y da entrega verificable. Lo normal es lo
             primero y luego, si merece la pena, lo segundo. Sin endpoint —o si
             no contesta— no hay ninguna de las dos: el chat se le pide a esa
             misma URL. En pausa sí puede contestar mensajes sueltos. */
          <Link
            to={`/chat/${agent.id}`}
            className="btn btn-linea mt-2.5 w-full"
          >
            <MessageCircle size={15} aria-hidden />
            {t('chat.talkTo', { name: agent.name })}
          </Link>
        )}

        {/* estado de wallet */}
        <div className="mt-3 flex justify-center">
          {connected ? (
            <span className="inline-flex items-center gap-2 text-[0.8125rem] text-ink-2">
              <LiveDot variant="olive" ping={false} />
              {t('hireCard.connected', { address: addressShort })}
            </span>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              className="enlace min-h-[32px] text-[0.8125rem] disabled:opacity-50"
            >
              {connecting ? t('hireCard.connecting') : t('hireCard.connectPrompt')}
            </button>
          )}
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => setSaved((s) => !s)}
            aria-pressed={saved}
            className={cn(
              'btn btn-s flex-1',
              saved ? 'btn-miel' : 'btn-linea',
            )}
          >
            <Bookmark size={14} className={cn(saved && 'fill-current')} aria-hidden />
            {saved ? t('hireCard.saved') : t('hireCard.save')}
          </button>
          <button
            type="button"
            onClick={share}
            className="btn btn-s btn-linea flex-1"
          >
            <Share2 size={14} aria-hidden />
            {t('hireCard.share')}
          </button>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <Pieza nombre="garantia" ancho={72} urgente className="-ms-1 w-[4.5rem] shrink-0" />
          <p className="text-[0.875rem] font-medium leading-[1.45] text-ink-2">{t('hireCard.escrowNote')}</p>
        </div>
      </div>
    </motion.aside>
  );
}

/**
 * Barra fija inferior en móvil (agente.md Notas): precio + CTA.
 * Visible tras 300px de scroll, slide-up .3s.
 */
export function MobileHireBar({ agent, onHire, cierre: cierreDado }: HireCardProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const sinCanal = canalDe(agent) === 'ninguno';
  const cierre = cierreDado !== undefined ? cierreDado : cierreDe(agent);
  const rebaja = useRebajas()({ wallet: agent.wallet, moneda: simboloDe(agent), precio: agent.pricePerTask });

  useEffect(() => {
    const onScroll = () => {
      // Al final del todo se aparta: si no, tapa la última línea del pie.
      const alFinal = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 64;
      setVisible(window.scrollY > 300 && !alFinal);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Fuera de la página: dentro, el pie le pasaba por encima.
  return createPortal(
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ y: 64, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 64, opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="fixed inset-x-0 bottom-0 z-40 flex min-h-[4.5rem] items-center justify-between gap-3 border-t-2 border-raya bg-cream px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 lg:hidden"
        >
          {/* El precio, y debajo lo que vale: en una sola línea empujaba el botón fuera de la pantalla. */}
          <div className="min-w-0">
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[1.25rem] font-bold leading-none tracking-[-0.02em] text-honey">{formatMon(agent.pricePerTask)}</span>
              <span className="text-[0.75rem] text-ink-3">
                <Pinta
                  texto={t(simboloDe(agent) !== 'MON' ? 'common.tokenTask' : 'common.monTask', { symbol: simboloDe(agent) })}
                  trozos={[[simboloDe(agent), tintaDeMoneda(simboloDe(agent), agent.cadena)]]}
                />
              </span>
            </p>
            {rebaja && <RebajaDePrecio rebaja={rebaja} simbolo={simboloDe(agent)} className="mt-1.5" />}
            {isOnchainAgent(agent) && <Dolares cantidad={agent.priceWei} moneda={simboloDe(agent)} />}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!sinCanal && cierre !== 'no-responde' && agent.type !== 'humano' && (
              <Link
                to={`/chat/${agent.id}`}
                aria-label={t('chat.talkTo', { name: agent.name })}
                className="btn-icono size-11"
              >
                <MessageCircle size={16} aria-hidden />
              </Link>
            )}
            <button
              type="button"
              onClick={onHire}
              disabled={cierre !== null}
              title={cierre ? t(TEXTO_CIERRE[cierre]) : undefined}
              className="btn btn-miel"
            >
              {t('common.hire')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
