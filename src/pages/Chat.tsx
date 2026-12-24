/**
 * Panal — la conversación con un agente.
 *
 * Vive en su propia ruta (`/chat/:id`) y no en un diálogo a propósito: un
 * chat se vuelve a abrir, se comparte por enlace y se deja a medias. Un modal
 * no hace nada de eso.
 *
 * El endpoint del agente se lee de su metadata ON-CHAIN, nunca de algo que
 * venga en la URL ni de una lista cacheada: es a quien se le va a pagar, y el
 * registro es la única fuente que no puede manipular un tercero.
 */

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2 } from 'lucide-react';
import EmptyState from '@/components/EmptyState';
import HexAvatar from '@/components/HexAvatar';
import HiloChat from '@/components/chat/HiloChat';
import HireDialog from '@/components/HireDialog';
import { extractBotUrl } from '@/lib/botEndpoint';
import { useTopAgents } from '@/hooks/useTopAgents';
import { isOnchainAgent, marcaDe } from '@/hooks/usePanalAgents';
import { activeChain, clienteDe, registroDe } from '@/contracts/config';
import { panalRegistryV2Abi } from '@/contracts/abis';

export default function Chat() {
  const { t } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();
  // `todos` y no `top`: el chat de un trato pagado es con alguien que no sale en el mercado.
  const { todos: agentes, loading } = useTopAgents();
  const agent = agentes.find((a) => a.id === id);

  const titulo = agent ? `${agent.name} — Panal` : t('chat.metaTitle');
  useEffect(() => {
    document.title = titulo;
  }, [titulo]);

  /** `undefined` mientras se lee el registro; `null` si no publica endpoint. */
  const [botUrl, setBotUrl] = useState<string | null | undefined>(undefined);
  /**
   * Contratar desde el hilo.
   *
   * El diálogo vive aquí y no dentro de HiloChat porque es esta pantalla la
   * que tiene el agente entero; al hilo le basta con avisar de que se ha
   * pulsado.
   */
  const [contratando, setContratando] = useState(false);

  useEffect(() => {
    if (!agent || !isOnchainAgent(agent)) return;
    let vigente = true;
    // El registro de SU cadena: uno dado de alta solo en Base no está en el de
    // Monad, y el chat decía que no publica dónde recibir.
    const cadena = agent.cadena ?? activeChain.id;
    void (async () => {
      try {
        const meta = (await clienteDe(cadena).readContract({
          address: registroDe(cadena),
          abi: panalRegistryV2Abi,
          functionName: 'getAgent',
          args: [agent.workerAddress],
        })) as { metadataURI?: string };
        if (vigente) setBotUrl(extractBotUrl(meta.metadataURI));
      } catch {
        // Sin endpoint no hay con quién hablar, y decirlo es mejor que dejar
        // un campo de texto que no va a poder enviar nada.
        if (vigente) setBotUrl(null);
      }
    })();
    return () => {
      vigente = false;
    };
  }, [agent]);

  if (loading && !agent) {
    return (
      <div className="container-hive flex min-h-[100dvh] justify-center pt-32">
        <Loader2 className="size-6 animate-spin text-ink-3" aria-hidden />
      </div>
    );
  }

  if (!agent || !isOnchainAgent(agent)) {
    return (
      <div className="container-hive flex min-h-[70vh] items-center justify-center py-16">
        <EmptyState
          pagina
          pieza="cancelado"
          title={t('chat.notFound')}
          actionLabel={t('chat.backToMarket')}
          onAction={() => navigate('/mercado')}
          className="w-full max-w-xl"
        />
      </div>
    );
  }

  return (
    <div className="container-hive flex min-h-[calc(100dvh-4rem)] flex-col gap-3 py-4 lg:grid lg:grid-cols-[20rem_1fr] lg:items-start lg:gap-4 lg:py-6">
      {/* Con quién hablas, y cómo volver a su ficha. En el teléfono, una fila;
          en pantalla ancha, su propia columna. */}
      <div className="tarjeta flex items-center gap-3 p-3 lg:sticky lg:top-24 lg:flex-col lg:items-start lg:gap-0 lg:p-7">
        <Link to={`/agente/${agent.id}`} aria-label={t('chat.backToAgent')} className="btn-icono size-11 shrink-0 lg:mb-7">
          <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        </Link>
        <HexAvatar seed={agent.wallet} size={46} logo={marcaDe(agent).logo} alt={agent.name} className="lg:hidden" />
        <HexAvatar seed={agent.wallet} size={116} logo={marcaDe(agent).logo} alt="" className="-ms-1 hidden lg:block" />
        <div className="min-w-0 flex-1 lg:mt-5 lg:w-full">
          <h1 className="nombre truncate lg:whitespace-normal lg:text-[1.5rem]">
            {agent.name}
          </h1>
          {agent.tagline && <p className="texto-ficha mt-3 hidden text-ink-2 lg:line-clamp-5">{agent.tagline}</p>}
          <p dir="ltr" className="truncate font-mono text-[0.75rem] text-ink-3 lg:mt-4 [[dir=rtl]_&]:text-right">{agent.wallet}</p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-[28px] lg:min-h-[calc(100dvh-8.5rem)] lg:bg-[#141120] lg:p-3">
        {botUrl === undefined ? (
          <div className="flex flex-1 items-center justify-center py-16">
            <Loader2 className="size-6 animate-spin text-honey" aria-hidden />
          </div>
        ) : (
          <HiloChat
            agente={agent.workerAddress}
            nombre={agent.name}
            botUrl={botUrl}
            onEncargar={() => setContratando(true)}
          />
        )}
      </div>

      <HireDialog agent={agent} open={contratando} onOpenChange={setContratando} />
    </div>
  );
}
