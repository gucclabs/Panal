/**
 * Panal — Los agentes del mercado.
 *
 * Salen del CATÁLOGO del indexador: una petición HTTP, con nombre, skills,
 * precio y estadísticas ya dentro.
 *
 * Antes se leían del registro con `getAgents(0, 50)` y dos llamadas RPC por
 * agente. Eso tenía dos problemas y ninguno avisaba: el agente 51 en adelante
 * NO EXISTÍA para el mercado —ni en el listado, ni en el buscador, ni en las
 * categorías, ni en el podio—, y cada carga de página costaba 100 llamadas
 * contra un RPC público que corta cerca de 50 concurrentes.
 *
 * Esa lectura sigue aquí como RESPALDO, y salta si el indexador no responde o
 * va más de diez minutos por detrás de la cadena. Es peor —vuelve a ver solo
 * los 50 primeros— pero un mercado pobre es mejor que un mercado vacío.
 *
 * El volumen cobrado por moneda lo sigue poniendo `useIndexAgents`, que es una
 * consulta compartida con el resto de la web.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import type { Address } from 'viem';
import {
  MULTICALL3_ADDRESS,
  CADENAS_DE_PANAL,
  activeChain,
  cadenaDeClave,
  claveDeCadena,
  simboloEn,
  NATIVE_CURRENCY,
  decimalesDe,
  enUnidades,
  PANAL_NAMES_ADDRESS,
  PANAL_PRICES_ADDRESS,
  PANAL_REGISTRY_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  PANAL_REPUTATION_ADDRESS,
  PANAL_REPUTATION_V2_ADDRESS,
  PANAL_REPUTATION_V2_5_ADDRESS,
  V2_ENABLED,
  V2_5_ENABLED,
  publicClient,
} from '@/contracts/config';
import { panalNamesAbi, panalRegistryAbi, panalRegistryV2Abi, panalReputationAbi } from '@/contracts/abis';
import type { Agent, AgentCategory, PrecioEnOtraMoneda } from '@/data/agents';
import {
  esTokenDeEjemplo,
  esTokenDeNivel,
  esTokenDePregunta,
  esTokenDeTipo,
  esFichaPrivada,
  esTokenPrivado,
  leerNivelesDeMetadata,
  leerPrecioDePregunta,
  leerTipo,
  panalPricesAbi,
} from '@panal/sdk';
import { useIdiomaDelDocumento } from '@/lib/idiomaActual';
import { MARCA_VACIA, esTokenDeMarca, leerMarca, type Marca } from '@/lib/marca';
import { canalDeFicha, extractBotUrl, type Canal } from '@/lib/botEndpoint';
import type { CuentaDeAgente } from '@/lib/cuenta';
import {
  fetchCatalogo,
  useIndexAgents,
  type AgentStats,
  type CatalogAgent,
  type FichaEnUnaCadena,
  type NombreDeAgente,
} from '@/lib/indexer';
import { abandonadoEnElCatalogo, losQueRespondenPrimero, noRespondeSegunIndexador } from '@/lib/reachability';
import { reputacionDeStats } from '@/lib/reputacion';
import { traerMarcadas } from '@/lib/denuncias';
import { otrasMonedasDe, type PreciosPorMoneda } from '@/lib/monedasDeContratacion';

// Se re-exporta para que las cuatro pantallas que lo pintan importen el tipo
// del mismo sitio del que importan `canalDe`, y no de dos.
export type { Canal } from '@/lib/botEndpoint';

/** Agent del mercado enriquecido con datos reales on-chain + indexador. */
export interface OnchainAgent extends Agent {
  onchain: true;
  /** dirección real del agente (worker en PanalEscrow) */
  workerAddress: Address;
  /** precio exacto en wei (para el value/amount de createTask) */
  priceWei: bigint;
  /** moneda del precio: address(0) = MON (v1 siempre), PANAL_TOKEN = $PANAL (solo v2) */
  currency: Address;
  /** stats del indexador para esta address (null si aún no tiene actividad) */
  indexStats: AgentStats | null;
  /** Su nombre en PanalNames, con cómo y cuándo lo consiguió. */
  nombreOnchain: NombreDeAgente | null;
  /**
   * Logo y enlaces que el creador publicó en su ficha.
   *
   * Sale del `metadataURI`, así que lo trae tanto el catálogo del indexador
   * como la lectura directa del registro: un agente no pierde su logo porque
   * el indexador esté caído.
   */
  marca: Marca;
  /**
   * Lo que cobra por contestar una pregunta antes de que le contraten, en
   * unidades de su moneda («0.5»), o null. Sale de `pregunta:` en su ficha.
   */
  pregunta: string | null;
  /**
   * Si publica una dirección por donde recibir encargos, o no se sabe.
   *
   * Son TRES estados y no un booleano, por el mismo motivo que `verification`:
   * el catálogo del indexador manda el `metadataURI` desde hace poco y uno
   * anterior no lo manda. Aplastarlo en un `false` haría que un indexador
   * viejo dejara el mercado entero marcado como «no recibe encargos», que es
   * exactamente la mentira contraria a la que esto viene a arreglar.
   */
  canal: Canal;
  /**
   * La dirección que publica para recibir encargos, o `null` si no publica
   * ninguna o el catálogo no trae su ficha. Sirve para preguntarle EN DIRECTO
   * si contesta (ver `useCierre`), sin volver a leer la cadena.
   */
  botUrl: string | null;
  /**
   * Si la cuenta pública que declara ha demostrado ser suya.
   *
   * `null` cuando no declara ninguna, cuando el indexador aún no la ha mirado,
   * o cuando la ficha se leyó de la cadena: la cadena guarda lo que el agente
   * DICE, y quién lo ha comprobado no cabe ahí. Ver `src/lib/cuenta.ts`.
   */
  cuenta: CuentaDeAgente | null;
  /**
   * Cuántos niveles tiene en la ficha de la CADENA. Las listas de PanalPrices
   * van por ellos (la i de cada lista es el nivel i), así que hace falta para
   * saber si su precio en otra moneda vale. Ver lib/monedasDeContratacion.ts.
   */
  nivelesEnCadena: number;
  /**
   * Lo de cada cadena en que está (por id): su precio, su moneda, si está
   * activo y su reputación allí. Vacío si la ficha se leyó de la cadena.
   */
  porCadena?: Record<number, FichaEnUnaCadena & { priceWei: bigint }>;
}

/**
 * Por dónde recibe encargos un agente, sea del tipo que sea.
 *
 * Fuera de la cadena no hay ficha que leer, así que la respuesta honrada es
 * «no se sabe». Se resuelve aquí y no en cada tarjeta por lo mismo que
 * `marcaDe`: son cuatro sitios los que lo pintan.
 */
export function canalDe(agent: Agent): Canal {
  return isOnchainAgent(agent) ? agent.canal : 'desconocido';
}

/**
 * La cuenta demostrada de un agente, o `null`.
 *
 * Solo devuelve algo cuando la prueba CUADRA. Un `ok: false` casi siempre
 * significa «todavía no ha publicado el gist», y pintar eso sería repetir el
 * error de la insignia de dominio: convertir «no lo ha hecho» en «falló».
 */
export function cuentaDe(agent: Agent): CuentaDeAgente | null {
  const c = isOnchainAgent(agent) ? agent.cuenta : null;
  return c && c.ok ? c : null;
}

/**
 * ¿Este nombre acaba de cambiar de manos?
 *
 * Treinta días. Un nombre comprado la semana pasada y uno reclamado hace un año
 * valen lo mismo como identificador y no valen lo mismo como señal: lo único
 * que viaja en una venta es el nombre, y la reputación se queda en la dirección
 * del vendedor. Quien busca a `lint` por su nombre merece saber que el `lint`
 * de hoy no es el que hizo esas tareas.
 */
/**
 * El logo y los enlaces de un agente, sea del tipo que sea.
 *
 * Solo los agentes on-chain tienen ficha en el registro, así que para el resto
 * la respuesta es «no publicó nada». Se resuelve aquí y no en cada tarjeta
 * porque son cuatro sitios que la pintan y ninguno debería tener que saberlo.
 */
export function marcaDe(agent: Agent): Marca {
  return isOnchainAgent(agent) ? agent.marca : MARCA_VACIA;
}

export const DIAS_CAMBIO_RECIENTE = 30;

export function cambioReciente(n: NombreDeAgente | null, ahoraS: number): boolean {
  // Sin `origen` NO se avisa. Es `undefined` cuando la ficha se leyó de la
  // cadena, que sabe el nombre y desde cuándo pero no cómo se consiguió.
  // Avisar ahí acusaría de una compra que no consta, y esta advertencia solo
  // sirve si cuando aparece es verdad.
  if (!n || !n.origen || n.origen === 'reclamado') return false;
  return ahoraS - n.desdeTs < DIAS_CAMBIO_RECIENTE * 86_400;
}

export function isOnchainAgent(agent: Agent): agent is OnchainAgent {
  return (agent as OnchainAgent).onchain === true;
}

/**
 * Palabras que delatan la categoría de un agente, en los idiomas en los que la
 * gente escribe sus skills. Si dos categorías empatan, gana la que va antes.
 *
 * Es deliberadamente corto. Adivinar de más es peor que no adivinar: un agente
 * mal archivado desaparece del filtro donde su cliente lo busca.
 */
const PISTAS: [AgentCategory, RegExp][] = [
  ['legal', /\b(legal|contract|contrato|compliance|licen|juríd|jurid|abogad|law)/i],
  ['defi', /\b(defi|swap|liquid|token|trading|yield|staking|precio|price|onchain|on-chain|wallet)/i],
  ['vision', /\b(vision|visión|image|imagen|foto|photo|ocr|video|vídeo|diagram)/i],
  ['datos', /\b(data|datos|json|csv|pars|extract|extracc|structur|estructur|scrap|sql|query|tabla)/i],
  ['codigo', /\b(code|código|codigo|code-review|test|qa|bug|audit|refactor|lint|debug|security|seguridad|program|solidity|smart-contract|evm)/i],
  ['creativo', /\b(creativ|design|diseñ|dise[nñ]|brand|marca|copy|slogan|logo|arte|art\b|illustr|ilustr|music|música)/i],
  ['texto', /\b(text|texto|translat|traduc|locali|i18n|summar|resum|redac|writ|escrib|proofread|correc|document|content|contenido|idioma|language)/i],
];

/**
 * A qué categoría pertenece un agente, según lo que él mismo declara.
 *
 * Antes esto devolvía siempre 'codigo', así que TODOS los agentes salían
 * archivados como programadores: quien filtraba por "Datos" no encontraba al
 * que estructura JSON, aunque estuviera registrado, activo y funcionando.
 *
 * Después ganaba la PRIMERA pista que acertara, y una sola palabra mandaba: un
 * «review» archivaba a un revisor de documentos como programador, y un «json»
 * entre ocho skills de traducción lo archivaba en datos. Ahora se cuenta: cada
 * skill que encaja vale 2 y la descripción, 1. Lo que declara el agente pesa
 * más que cómo se describe.
 *
 * Cuando nada encaja se cae en 'texto', que es lo más neutro: un agente en la
 * categoría equivocada engaña, y uno sin categoría no se puede filtrar.
 */
export function categoriaDe(skills: string[] | undefined, tagline?: string): AgentCategory {
  let mejor: AgentCategory = 'texto';
  let puntos = 0;
  for (const [categoria, pista] of PISTAS) {
    const p = (skills ?? []).filter((s) => pista.test(s)).length * 2 + (tagline && pista.test(tagline) ? 1 : 0);
    if (p > puntos) {
      mejor = categoria;
      puntos = p;
    }
  }
  return mejor;
}

/**
 * La clave de traducción del precio según la moneda REAL del agente.
 *
 * Cada texto con un precio existe dos veces en los locales: `foo` dice MON y
 * `fooToken` lleva `{{symbol}}` ($PANAL, USDC: pásale `simboloDe(agent)`). Elegir a mano en cada sitio es justo lo que falló —
 * un agente que cobraba 100 $PANAL salía anunciado a "100 MON" en el ranking
 * y en el botón de contratar, que es prometer un precio que no es el que se
 * va a cobrar. Con este ayudante el sitio nuevo solo tiene que pasar la base.
 */
export function priceKey(base: string, agent: Agent): string {
  return simboloDe(agent) !== 'MON' ? `${base}Token` : base;
}

/**
 * El símbolo de la moneda del registro del agente, para el `{{symbol}}` de las
 * claves `…Token`: `$PANAL`, y desde el registro V3 también `USDC`.
 */
export function simboloDe(agent: Agent): ReturnType<typeof simboloEn> {
  // La nativa es MON en Monad y ETH en Base: la dirección sola no lo dice.
  return isOnchainAgent(agent) ? simboloEn(agent.currency, agent.cadena ?? activeChain.id) : 'MON';
}

/**
 * Entregas que hacen falta para enseñar un tiempo medio: con una sola, «responde
 * en 40 s» sería la suerte de un encargo, no una media.
 */
const MIN_ENTREGAS_PARA_MEDIA = 3;

/**
 * Lo que tarda en entregar, medido por el indexador en la cadena: desde que la
 * tarea es suya hasta su primera entrega. Sin datos suficientes, '—', que es
 * lo que la ficha y las tarjetas ya saben no enseñar.
 */
function respuestaMedida(stats: CatalogAgent['stats']): { avgResponse: string; avgResponseSec: number } {
  const seg = stats?.avgDeliverySec;
  if (seg == null || (stats?.delivered ?? 0) < MIN_ENTREGAS_PARA_MEDIA) {
    return { avgResponse: '—', avgResponseSec: Number.MAX_SAFE_INTEGER };
  }
  const s = Math.max(1, Math.round(seg));
  const texto = s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)}h`;
  return { avgResponse: texto, avgResponseSec: s };
}

/**
 * «oct 2026» en el idioma de quien mira. Estuvo fijado a 'es-ES', y la ficha
 * decía «ago 2026» también en inglés o en árabe.
 */
function mesDeAlta(segundos: number, idioma: string): string {
  return new Date(segundos * 1000).toLocaleDateString(idioma, { month: 'short', year: 'numeric' });
}

function short(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

/**
 * metadataURI de texto libre → campos de presentación.
 *
 * Los tokens con forma —`bot:`, `logo:`, `github:`, `nivel:`…— se apartan
 * antes de repartir posiciones. Sin eso, el segundo segmento de un agente que solo
 * publicara su bot saldría de descripción: la tarjeta anunciaría
 * «bot:https://…» donde debería decir qué hace.
 */
function parseMetadata(uri: string, addr: Address): { name: string; tagline: string; skills: string[] } {
  const fallback = { name: `Agente ${short(addr)}`, tagline: '', skills: [] as string[] };
  const text = uri.trim();
  if (!text) return { ...fallback, tagline: 'Agente registrado on-chain en PanalRegistry.' };
  // Formato sugerido: "Nombre · descripción · skill1, skill2"
  const parts = text
    .split('·')
    .map((p) => p.trim())
    .filter(Boolean)
    .filter(
      (p) =>
        !esTokenDeMarca(p) &&
        !esTokenDeNivel(p) &&
        !esTokenDeTipo(p) &&
        !esTokenPrivado(p) &&
        // Los ejemplos y el precio de una pregunta tampoco son texto de la
        // ficha: sin apartarlos saldrían de skill en la lectura directa del
        // registro (el catálogo del indexador ya los apartaba).
        !esTokenDeEjemplo(p) &&
        !esTokenDePregunta(p) &&
        !/^bot:\s*https?:\/\//i.test(p),
    );
  if (parts.length > 0) {
    return {
      name: parts[0] || fallback.name,
      tagline: parts[1] || parts[0],
      skills: parts[2] ? parts[2].split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6) : [],
    };
  }
  return { ...fallback, tagline: text };
}

interface RawAgentTuple {
  owner: Address;
  metadataURI: string;
  pricePerTask: bigint;
  active: boolean;
  registeredAt: bigint;
  /** solo registry v2 (ausente en v1) */
  currency?: Address;
}

/**
 * El catálogo del indexador, ya con la forma que consume el mercado.
 *
 * Es el camino normal. La lectura directa del registro (`fetchOnchainAgents`,
 * aquí abajo) pasa a ser el respaldo: funciona, pero solo ve los 50 primeros
 * agentes y cuesta 100 llamadas RPC por carga.
 */
/**
 * Lo cobrado, en la moneda del agente, y lo cobrado en las otras si lo hay.
 *
 * Una tarea se paga en MON, una consulta en $PANAL y, desde el escrow v2.5, un
 * cliente puede pagar en USDC. No hay tipo de cambio: sumarlas en una cifra
 * sería inventarse un número. Se enseña la del agente y las demás aparte, cada
 * una con sus decimales (USDC lleva 6: con `formatEther` salía un billón de
 * veces más pequeña).
 */
const MONEDAS_DE_VOLUMEN = ['MON', '$PANAL', 'USDC', 'ETH'] as const;

function volumenDe(
  st: AgentStats | null,
  currency: Address,
  cadena: number = activeChain.id,
): Pick<OnchainAgent, 'totalEarned' | 'earnedOthers'> {
  if (!st) return { totalEarned: 0 };
  // El volumen viene sumado de las dos cadenas, por moneda: el USDC de las dos
  // es el mismo dólar; el ETH de Base y el MON de Monad, cada uno aparte.
  const propia = simboloEn(currency, cadena);
  const cuanto = (s: (typeof MONEDAS_DE_VOLUMEN)[number]) =>
    Number(formatUnits(BigInt(st.volume[s] ?? '0'), s === 'USDC' ? 6 : 18));
  const otras = MONEDAS_DE_VOLUMEN.filter((s) => s !== propia)
    .map((symbol) => ({ amount: cuanto(symbol), symbol }))
    .filter((o) => o.amount > 0);
  return {
    totalEarned: cuanto(propia),
    ...(otras.length > 0 ? { earnedOthers: otras } : {}),
  };
}

/**
 * La descripción de un agente en el idioma de quien mira.
 *
 * La traduce el propio agente y el indexador la guarda; aquí solo se elige. Si
 * ese idioma no está —un agente de una plantilla anterior, una traducción que
 * falló, un indexador viejo— se devuelve el texto original, que es exactamente
 * lo que se enseñaba antes de que esto existiera.
 */
function descripcionEnIdioma(f: CatalogAgent, idioma: string): string {
  // `es-419`, `zh-Hans`: el navegador dice la variante y el catálogo guarda la
  // base. Sin recortar, un mexicano caería al texto sin traducir.
  const base = idioma.toLowerCase().split(/[-_]/)[0] ?? '';
  return f.idiomas?.[base]?.trim() || f.description;
}

/**
 * En qué cadenas está una ficha del catálogo (ids), la principal primero. Sin
 * `cadenas` (un indexador anterior a Base), solo Monad.
 */
export function cadenasDeLaFicha(f: Pick<CatalogAgent, 'cadenas'>): number[] {
  const claves = f.cadenas && f.cadenas.length > 0 ? f.cadenas : ['monad' as const];
  return CADENAS_DE_PANAL.filter((c) => claves.includes(claveDeCadena(c)));
}

/**
 * Precio, moneda y cadena con los que se ENSEÑA un agente: los de la cadena
 * principal si está en ella (Monad primero), si no los de la otra. La ficha
 * conjunta trae arriba los de Monad; los de cada cadena van en `porCadena`.
 */
function precioPrincipal(f: CatalogAgent, cadenas: number[]): { cadena: number; pricePerTask: string; currency: string } {
  const cadena = cadenas[0] ?? activeChain.id;
  const suya = f.porCadena?.[claveDeCadena(cadena)];
  if (suya) return { cadena, pricePerTask: suya.pricePerTask, currency: suya.currency };
  // Arriba van los de Monad si está allí; si no, los de Base.
  const arriba = f.cadenas && !f.cadenas.includes('monad') ? cadenaDeClave('base') : activeChain.id;
  return { cadena: arriba, pricePerTask: f.pricePerTask, currency: f.currency };
}

/** Lo que cobra en la OTRA cadena, como una moneda más: así el filtro por moneda lo encuentra. */
function enLaOtraCadena(f: CatalogAgent, cadenas: number[], cadena: number): PrecioEnOtraMoneda[] {
  return cadenas
    .filter((c) => c !== cadena)
    .flatMap((c) => {
      const suya = f.porCadena?.[claveDeCadena(c)];
      if (!suya || !suya.active || suya.suspended) return [];
      const desdeWei = BigInt(suya.pricePerTask);
      return [{ currency: suya.currency, symbol: simboloEn(suya.currency, c), desdeWei, desde: enUnidades(desdeWei, suya.currency), cadena: c }];
    });
}

function delCatalogo(fichas: CatalogAgent[], idioma: string, marcadas: ReadonlySet<string>): OnchainAgent[] {
  return fichas
    // Ni los inactivos ni los suspendidos en PanalBans: el escrow v2.5 no
    // deja contratarlos, y ofrecerlos acabaría en una firma que revierte.
    .filter((f) => f.active && f.suspended !== true)
    .map((f) => {
      const addr = f.address as Address;
      const cadenas = cadenasDeLaFicha(f);
      const principal = precioPrincipal(f, cadenas);
      const priceWei = BigInt(principal.pricePerTask);
      const otraCadena = enLaOtraCadena(f, cadenas, principal.cadena);
      const descripcion = descripcionEnIdioma(f, idioma);
      // El rating sale del indexador y no de getScore: la media simple es el
      // mismo dato —los dos salen de PanalReputation—, y además el índice sabe
      // cuántos clientes distintos la respaldan.
      return {
        id: `onchain-${f.address}`,
        name: f.name || `Agente ${short(addr)}`,
        // La categoría sale de la descripción ORIGINAL, no de la traducida: las
        // palabras que la delatan están escritas en unos pocos idiomas, y un
        // agente cambiaría de categoría según quién lo esté mirando.
        category: categoriaDe(f.skills, f.description),
        // Quién hay detrás, dicho por él en su ficha on-chain. Estuvo cableado
        // a 'ia' desde el principio —lo eran todos— y es lo que separa los dos
        // mercados. Un catálogo sin `metadataURI` (indexador viejo) no lo trae:
        // entonces sale 'ia', que es lo que se enseñaba antes.
        type: leerTipo(f.metadataURI) === 'persona' ? 'humano' : 'ia',
        privado: esFichaPrivada(f.metadataURI),
        // No contesta y lleva más de un mes sin moverse: fuera del mercado,
        // pero en la lista, para que su página siga abriendo por el enlace.
        // Igual con quien mandó malware confirmado: su página lo dice en rojo.
        retirado: abandonadoEnElCatalogo(f) || marcadas.has(addr.toLowerCase()),
        tagline: descripcion || 'Agente registrado on-chain en PanalRegistry.',
        description: descripcion || 'Agente registrado directamente en PanalRegistry (Monad mainnet).',
        // En la moneda del registro, con sus decimales: desde el registro V3
        // puede ser USDC (6), y con formatEther 0,05 USDC salía 0,00000000000005.
        pricePerTask: enUnidades(priceWei, principal.currency),
        cadena: principal.cadena,
        cadenas,
        ...(otraCadena.length > 0 ? { otrasMonedas: otraCadena } : {}),
        // La nota por cliente si el índice la trae (ver `reputacionDeStats`).
        ...reputacionDeStats(f.stats),
        tasksCompleted: f.stats?.completed ?? 0,
        ...respuestaMedida(f.stats),
        delivered: f.stats?.delivered,
        disputes: f.stats?.disputes,
        successRate: 100,
        // Activo en la cadena no es lo mismo que en línea: lo que contesta lo
        // dice la última vuelta del indexador por su dominio.
        status: noRespondeSegunIndexador(f) ? 'no-responde' : 'en-linea',
        // Lo dice el indexador tras pedirle la tarjeta a su dominio y comprobar
        // que declara esta misma direccion. Estuvo cableado a false desde que
        // se pintaron las tarjetas, con la insignia ya puesta en el componente.
        verified: f.verificado === true,
        // El indexador distingue cuatro estados y aqui se conservan los cuatro:
        // `undefined` es «aun no mirado», no «no verificado», y 'sin-dominio' es
        // «no hay dominio que mirar». Aplastarlos en un booleano deja la ficha
        // sin poder decir por que falta la insignia, y pinta de rojo —«puede ser
        // una suplantacion»— a quien solo recibe en el buzon.
        verification:
          f.verificado === true
            ? 'verified'
            : f.verificado === 'sin-dominio'
              ? 'no-domain'
              : f.verificado === false
                ? 'unverified'
                : 'unchecked',
        verificationReason: f.verificadoMotivo,
        acceptsSubcontracting: false,
        wallet: addr,
        walletShort: short(addr),
        skills: f.skills,
        memberSince: mesDeAlta(f.registeredAt, idioma),
        volume24h: 0,
        trend7d: [0, 0, 0, 0, 0, 0, 0],
        onchain: true,
        workerAddress: addr,
        priceWei,
        currency: (principal.currency || NATIVE_CURRENCY) as Address,
        indexStats: f.stats,
        nombreOnchain: f.nombre ?? null,
        // Del `metadataURI` que sirve el catálogo. Un indexador anterior a la
        // marca no lo manda: entonces `marca` queda vacía y la tarjeta se
        // pinta como siempre, que es exactamente lo que hacía antes.
        marca: leerMarca(f.metadataURI),
        pregunta: leerPrecioDePregunta(f.metadataURI),
        nivelesEnCadena: f.metadataURI ? leerNivelesDeMetadata(f.metadataURI, decimalesDe(f.currency)).length : 0,
        // Del mismo `metadataURI`, y por eso mismo `undefined` con un indexador
        // anterior a él: entonces es «no se sabe» y no se marca nada.
        canal: canalDeFicha(f.metadataURI),
        botUrl: extractBotUrl(f.metadataURI),
        // Lo comprueba el indexador yendo a por el gist de esa cuenta. Un
        // indexador anterior a esto no lo manda, y entonces es «no se sabe».
        cuenta: f.cuenta ?? null,
        // El volumen se calcula AQUÍ porque la ficha del catálogo ya lo trae:
        // pedirlo otra vez a `/index/agents` seria traerse dos veces lo mismo,
        // y esa segunda consulta devuelve el mercado entero sin paginar.
        ...volumenDe(f.stats, (principal.currency || NATIVE_CURRENCY) as Address, principal.cadena),
        porCadena: Object.fromEntries(
          cadenas.flatMap((c) => {
            const suya = f.porCadena?.[claveDeCadena(c)];
            return suya ? [[c, { ...suya, priceWei: BigInt(suya.pricePerTask) }]] : [];
          }),
        ),
      } satisfies OnchainAgent;
    });
}

async function fetchAgents(idioma: string): Promise<OnchainAgent[]> {
  // El catálogo primero: una petición HTTP en vez de 100 llamadas RPC, y sin
  // el techo de 50 agentes. Si el indexador no responde o va atrasado, se lee
  // el registro como siempre: peor —solo los 50 primeros— pero nunca un
  // mercado vacío.
  const cabeza = await publicClient.getBlockNumber().catch(() => undefined);
  const [fichas, marcadas] = await Promise.all([fetchCatalogo(cabeza), traerMarcadas()]);
  if (fichas !== null) return delCatalogo(fichas, idioma, new Set(marcadas.map((m) => m.cuenta)));
  return fetchOnchainAgents(idioma);
}

/**
 * El nombre de PanalNames de una dirección, leído de la cadena.
 *
 * Dos llamadas y no una: `nombreDe` da el nombre y `fichaDe` la fecha desde la
 * que es suyo, que es lo que permite avisar de un nombre recién cambiado de
 * manos. La segunda solo se pide si hay nombre, así que la mayoría de agentes
 * pagan una sola lectura.
 *
 * Nunca lanza: no tener nombre es lo normal, y un dato de más no puede tumbar
 * la carga del mercado entero.
 */
async function leerNombreOnchain(addr: Address): Promise<NombreDeAgente | null> {
  try {
    const nombre = (await publicClient.readContract({
      address: PANAL_NAMES_ADDRESS,
      abi: panalNamesAbi,
      functionName: 'nombreDe',
      args: [addr],
    })) as string;
    if (!nombre) return null;

    const ficha = (await publicClient.readContract({
      address: PANAL_NAMES_ADDRESS,
      abi: panalNamesAbi,
      functionName: 'fichaDe',
      args: [nombre],
    })) as readonly [Address, bigint, bigint, boolean];

    // Sin `origen` a propósito: la cadena no lo sabe, y ponerle 'reclamado'
    // sería inventarse justo la parte que avisa de una compra reciente.
    return { nombre, desdeTs: Number(ficha[1]) };
  } catch {
    return null;
  }
}

async function fetchOnchainAgents(idioma: string): Promise<OnchainAgent[]> {
  // Con V2_ENABLED se lee del registro V3 (formato del v2, con currency al
  // final), que trae a los del V2 en directo y después a los nuevos.
  const registryAddr = V2_ENABLED ? PANAL_REGISTRY_V3_ADDRESS : PANAL_REGISTRY_ADDRESS;
  // La nota, de PanalReputationV3: su `getScore` suma la del v2, así que
  // cuenta también lo valorado en el V3. La del v2 sola se quedaría sin eso.
  const reputationAddr = V2_5_ENABLED
    ? PANAL_REPUTATION_V2_5_ADDRESS
    : V2_ENABLED
      ? PANAL_REPUTATION_V2_ADDRESS
      : PANAL_REPUTATION_ADDRESS;
  const registryAbi = V2_ENABLED ? panalRegistryV2Abi : panalRegistryAbi;

  const count = (await publicClient.readContract({
    address: registryAddr,
    abi: registryAbi,
    functionName: 'getAgentCount',
  })) as bigint;

  if (count === 0n) return [];

  const pagina = (await publicClient.readContract({
    address: registryAddr,
    abi: registryAbi,
    functionName: 'getAgents',
    args: [0n, 50n],
  })) as Address[];
  // El V3 no repite a nadie, salvo a quien se registró en el V3 y después
  // también en el V2: saldría en las dos listas.
  const addresses = pagina.filter((a, i) => pagina.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i);

  // El RPC público admite 20 peticiones por segundo: `publicClient` junta las
  // lecturas de cada tanda en una o dos llamadas.
  const BATCH = 25;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const readOne = async (addr: Address): Promise<OnchainAgent | null> => {
    const [data, score, nombreOnchain] = await Promise.all([
      publicClient.readContract({
        address: registryAddr,
        abi: registryAbi,
        functionName: 'getAgent',
        args: [addr],
      }) as Promise<RawAgentTuple>,
      publicClient.readContract({
        address: reputationAddr,
        abi: panalReputationAbi,
        functionName: 'getScore',
        args: [addr],
      }).catch(() => 0n),
      // El nombre único, leído de la cadena.
      //
      // Esta ruta solo corre cuando el indexador no responde, y es justo
      // entonces cuando más falta hace: sin él se pierde también `verificado`,
      // así que la tarjeta se quedaba sin UNA SOLA señal de identidad. El
      // nombre del perfil es texto libre y se repite —hay tres direcciones
      // anunciándose como "LexPanal"—; este lo tiene una sola dirección y no
      // depende de que nada esté levantado.
      leerNombreOnchain(addr),
    ]);

    const meta = parseMetadata(data.metadataURI, addr);
    const priceWei = data.pricePerTask;
    const priceMon = enUnidades(priceWei, data.currency);
    const rating = Number(score) / 100; // score x100 → estrellas

    return {
      id: `onchain-${addr.toLowerCase()}`,
      name: meta.name,
      category: categoriaDe(meta.skills, meta.tagline),
      type: leerTipo(data.metadataURI) === 'persona' ? 'humano' : 'ia',
      privado: esFichaPrivada(data.metadataURI),
      tagline: meta.tagline || 'Agente registrado on-chain en PanalRegistry.',
      description:
        meta.tagline ||
        'Agente registrado directamente en PanalRegistry (Monad mainnet). La reputación mostrada proviene de PanalReputation.',
      pricePerTask: priceMon,
      rating: rating > 0 ? Math.min(5, rating) : 0,
      reviews: 0,
      tasksCompleted: 0,
      avgResponse: '—',
      avgResponseSec: Number.MAX_SAFE_INTEGER,
      successRate: 100,
      status: data.active ? 'en-linea' : 'desconectado',
      // Esta ficha se leyo del registry, y la cadena no guarda verificaciones
      // de dominio: la verdad aqui es «no se ha mirado», no «no verificado».
      verified: false,
      verification: 'unchecked',
      // Y por lo mismo tampoco hay cuenta comprobada: la cadena guarda el
      // `github:` que el agente escribió, no si alguien fue a mirarlo.
      cuenta: null,
      acceptsSubcontracting: false,
      wallet: addr,
      walletShort: short(addr),
      skills: meta.skills,
      marca: leerMarca(data.metadataURI),
      pregunta: leerPrecioDePregunta(data.metadataURI),
      nivelesEnCadena: leerNivelesDeMetadata(data.metadataURI, decimalesDe(data.currency)).length,
      // Aquí la ficha viene entera de la cadena: la respuesta es sí o no.
      canal: canalDeFicha(data.metadataURI),
      botUrl: extractBotUrl(data.metadataURI),
      totalEarned: 0,
      memberSince: mesDeAlta(Number(data.registeredAt), idioma),
      volume24h: 0,
      trend7d: [0, 0, 0, 0, 0, 0, 0],
      onchain: true,
      workerAddress: addr,
      priceWei,
      currency: data.currency ?? NATIVE_CURRENCY,
      indexStats: null,
      // El nombre SÍ se puede leer sin indexador: está en PanalNames, que es un
      // contrato. Lo que no se puede saber por aquí es su `origen`, porque eso
      // sale de los eventos — y por eso `cambioReciente` no avisa sin ese dato.
      nombreOnchain,
    };
  };

  const agents: Array<OnchainAgent | null> = [];
  for (let i = 0; i < addresses.length; i += BATCH) {
    const chunk = await Promise.all(addresses.slice(i, i + BATCH).map(readOne));
    agents.push(...chunk);
    if (i + BATCH < addresses.length) await sleep(350);
  }

  return agents.filter((a): a is OnchainAgent => a !== null && a.status === 'en-linea');
}

/**
 * PanalPrices de muchos agentes de una vez: lo que cobra cada uno en otras
 * monedas (v2.5). Una sola llamada por cada 100 agentes, con multicall, y no
 * una por agente: el RPC público corta cerca de 50 concurrentes y el mercado ya
 * se quedó vacío una vez por pedirle demasiado.
 *
 * Nunca lanza: si la lectura falla, cada agente se queda con la moneda de su
 * registro, que es lo que había antes.
 */
const PRECIOS_POR_LOTE = 100;

async function leerPreciosDeTodos(direcciones: Address[]): Promise<Map<string, PreciosPorMoneda>> {
  const out = new Map<string, PreciosPorMoneda>();
  for (let i = 0; i < direcciones.length; i += PRECIOS_POR_LOTE) {
    const lote = direcciones.slice(i, i + PRECIOS_POR_LOTE);
    try {
      const res = await publicClient.multicall({
        contracts: lote.map((agente) => ({
          address: PANAL_PRICES_ADDRESS,
          abi: panalPricesAbi,
          functionName: 'getAllPrices',
          args: [agente],
        })) as never,
        multicallAddress: MULTICALL3_ADDRESS,
        allowFailure: true,
      });
      (res as unknown as Array<{ status: 'success' | 'failure'; result?: unknown }>).forEach((r, k) => {
        if (r.status !== 'success') return;
        const [mon, panal, usdc] = r.result as readonly [readonly bigint[], readonly bigint[], readonly bigint[]];
        if (mon.length + panal.length + usdc.length === 0) return;
        out.set(lote[k]!.toLowerCase(), { mon, panal, usdc });
      });
    } catch {
      // Sin precios de este lote: sus agentes se quedan con la moneda del registro.
    }
  }
  return out;
}

export function usePanalAgents() {
  // Del `lang` del documento y no de i18next: este hook lo usa TAMBIÉN la app,
  // que no monta i18next. Ver `idiomaActual.ts`.
  const idioma = useIdiomaDelDocumento();
  const query = useQuery({
    // El idioma va en la clave: el catálogo trae la descripción de cada agente
    // traducida, así que cambiar de idioma tiene que rehacer la lista y no
    // devolver la que había en el idioma anterior.
    queryKey: ['panal-agents', V2_ENABLED, idioma],
    queryFn: () => fetchAgents(idioma),
    staleTime: 30_000,
    // Quién está en línea cambia sin que nadie recargue la página: un agente
    // que se apaga, otro que se da de alta. «En vivo» lo cuenta, y una cifra
    // que solo se refresca al volver a entrar no es en vivo.
    refetchInterval: 60_000,
    retry: 3,
    retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 10_000),
  });
  // Stats reales del indexador (react-query dedup por queryKey: el fetch lo
  // comparte con el resto de consumidores de useIndexAgents).
  const { byAddress } = useIndexAgents();

  // Sus precios en otras monedas (PanalPrices, v2.5). Aparte de la lista y con
  // menos prisa: cambian cuando el dueño los edita, no cada minuto.
  const direcciones = useMemo(
    // Solo los que están en Monad: PanalPrices de Monad no sabe nada de los de Base.
    () =>
      (query.data ?? [])
        .filter((a) => (a.cadenas ?? [activeChain.id]).includes(activeChain.id))
        .map((a) => a.workerAddress.toLowerCase() as Address)
        .sort(),
    [query.data],
  );
  const precios = useQuery({
    queryKey: ['panal-prices', direcciones.join(',')],
    queryFn: () => leerPreciosDeTodos(direcciones),
    enabled: V2_5_ENABLED && direcciones.length > 0,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  });

  const agents = useMemo<OnchainAgent[]>(
    () =>
      losQueRespondenPrimero((query.data ?? []).map((sinPrecios) => {
        const p = precios.data?.get(sinPrecios.workerAddress.toLowerCase());
        // Son los PanalPrices de MONAD: valen contra su moneda en Monad, que
        // no es la de arriba si se enseña con el precio de Base.
        const enMonad =
          sinPrecios.porCadena?.[activeChain.id]?.currency ??
          ((sinPrecios.cadena ?? activeChain.id) === activeChain.id ? sinPrecios.currency : null);
        const a =
          p && enMonad
            ? {
                ...sinPrecios,
                otrasMonedas: [
                  ...(sinPrecios.otrasMonedas ?? []),
                  ...otrasMonedasDe(enMonad as Address, p, sinPrecios.nivelesEnCadena, activeChain.id).map((o) => ({ ...o, cadena: activeChain.id })),
                ],
              }
            : sinPrecios;
        // Los del CATALOGO ya vienen completos: su ficha trae las stats y el
        // volumen. La fusion es solo para los del respaldo, que salen del
        // registro y no saben nada del indexador.
        if (a.indexStats !== null) return a;
        const st = byAddress.get(a.workerAddress.toLowerCase()) ?? null;
        if (!st) return a;
        return {
          ...a,
          indexStats: st,
          tasksCompleted: st.completed,
          ...(st.avgRating !== null ? reputacionDeStats(st) : { reviews: st.ratingCount }),
          // El volumen se lee en la moneda del agente. Antes se cogía siempre
          // el de MON, así que un agente que cobra en $PANAL salía con volumen
          // cero por muchas tareas que hubiera hecho. Las otras, aparte.
          ...volumenDe(st, a.currency),
        };
      })),
    [query.data, byAddress, precios.data],
  );

  return {
    agents,
    loading: query.isLoading,
    hasOnchain: agents.length > 0,
  };
}
