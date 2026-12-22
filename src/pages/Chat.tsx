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
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2, TriangleAlert } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import HiloChat from '@/components/chat/HiloChat';
import HireDialog from '@/components/HireDialog';
import { extractBotUrl } from '@/lib/botEndpoint';
import { useTopAgents } from '@/hooks/useTopAgents';
import { isOnchainAgent, marcaDe } from '@/hooks/usePanalAgents';
import { PANAL_REGISTRY_V3_ADDRESS, publicClient } from '@/contracts/config';
import { panalRegistryV2Abi } from '@/contracts/abis';

export default function Chat() {
  const { t } = useTranslation();
  const { id } = useParams();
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
    void (async () => {
      try {
        const meta = (await publicClient.readContract({
          address: PANAL_REGISTRY_V3_ADDRESS,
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
      <div className="container-hive flex min-h-[60vh] flex-col items-center justify-center gap-4 py-24 text-center">
        <TriangleAlert className="size-7 text-monad-mist" aria-hidden />
        <p className="text-ink-2">{t('chat.notFound')}</p>
        <Link to="/mercado" className="btn btn-linea">
          {t('chat.backToMarket')}
        </Link>
      </div>
    );
  }

  return (
    <div className="container-hive flex min-h-[calc(100dvh-4rem)] max-w-2xl flex-col py-4">
      {/* Cabecera del hilo: quién es, y cómo volver a su ficha. */}
      <div className="tarjeta flex items-center gap-3 p-3">
        <Link
          to={`/agente/${agent.id}`}
          aria-label={t('chat.backToAgent')}
          className="btn-icono size-11 shrink-0"
        >
          <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        </Link>
        <HexAvatar seed={agent.wallet} size={42} logo={marcaDe(agent).logo} alt={agent.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[0.9375rem] font-semibold text-ink">{agent.name}</h1>
          <p dir="ltr" className="truncate font-mono text-[0.75rem] text-ink-3 [[dir=rtl]_&]:text-right">{agent.wallet}</p>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {botUrl === undefined ? (
          <div className="flex h-full items-center justify-center py-16">
            <Loader2 className="size-5 animate-spin text-ink-3" aria-hidden />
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
