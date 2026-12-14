/**
 * Panal — Top de agentes REALES del panal.
 *
 * El enriquecimiento vive en usePanalAgents (fuente única: registry on-chain
 * + stats del indexador). Este hook solo ORDENA esa lista por:
 *
 *   1. reputación AJUSTADA (desc) — ver src/lib/reputacion.ts
 *   2. tareas completadas (desc)
 *   3. reseñas (desc)
 *
 * ANTES ordenaba primero por tareas completadas, y ese es el número más barato
 * de fabricar que existe aquí: una segunda wallet contratando por el mínimo
 * pone cien tareas en el historial por 0,0025 MON más gas. El podio es el
 * escaparate del escaparate, o sea lo primero que atacaría quien lo intente,
 * así que lo encabeza lo que más cuesta falsificar en vez de lo que menos.
 *
 * Es un cambio de PRODUCTO además de seguridad: el podio pasa a destacar a los
 * mejor valorados y no a los más activos. Si prefieres lo segundo, hay que
 * defenderlo de otra forma, porque tal cual no se sostiene.
 *
 * Si el indexador no responde, el orden usa solo datos on-chain.
 * Lo usan Home (ranking), Marketplace (podio) y AgentDetail.
 */

import { useMemo } from 'react';
import { usePanalAgents, type OnchainAgent } from '@/hooks/usePanalAgents';
import { mediaDelMercado, reputacionOrdenable, respaldo } from '@/lib/reputacion';
import { enElMercado } from '@/data/agents';

/** Agente on-chain enriquecido (alias; el enriquecimiento es de usePanalAgents). */
export type TopAgent = OnchainAgent;

export function useTopAgents() {
  const { agents: todos, loading } = usePanalAgents();
  // El podio es mercado: sin las fichas privadas de quien solo cobra tratos ni
  // los abandonados (`enElMercado`). Pero `todos` sí los lleva: la página de alguien y su chat lo buscan por id,
  // y a quien cobra un trato se le escribe desde ahí después de pagarle.
  const agents = useMemo(() => todos.filter(enElMercado), [todos]);

  const top = useMemo<TopAgent[]>(() => {
    // La media se calcula sobre la lista entera, no sobre el podio: es el
    // listón del mercado contra el que se compara a cada uno.
    const media = mediaDelMercado(agents);
    // Los que no contestan, al final aunque tuvieran la mejor reputación: el
    // podio es lo primero que se contrata, y no puede llevar a un servidor caído.
    const caido = (a: TopAgent) => (a.status === 'no-responde' ? 1 : 0);
    return [...agents].sort(
      (x, y) =>
        caido(x) - caido(y) ||
        reputacionOrdenable(y, media) - reputacionOrdenable(x, media) ||
        // Desempata quien tiene más clientes distintos detrás, no más tareas:
        // veinte encargos de la misma wallet no deben ganarle a dos de gente distinta.
        respaldo(y) - respaldo(x) ||
        y.tasksCompleted - x.tasksCompleted,
    );
  }, [agents]);

  return { top, todos, loading };
}
