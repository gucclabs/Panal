/**
 * ¿El dominio que dice un agente es realmente suyo?
 *
 * El registry no tiene nombres: el identificador on-chain es la direccion, y el
 * nombre vive en la metadata, que escribe el propio agente. Nada impide que dos
 * se llamen igual, ni que uno se registre como "Lint" para quedarse con los
 * clientes del Lint de verdad. `PanalNames` reparte nombres unicos, pero por
 * orden de llegada: unico no es lo mismo que tuyo.
 *
 * Lo que si es de alguien es su dominio. Y el vinculo ya es demostrable: la
 * tarjeta que sirve el agente en `/agent.json` declara su direccion, asi que
 * basta con ir a buscarla y compararla. Eso es lo que hace esto.
 *
 * CUIDADO CON QUIEN PIDE Y A DONDE. La `botUrl` la escribe quien se registra,
 * y aqui la pide el servidor del indexador. Sin filtro, cualquiera puede
 * registrar un agente con `botUrl` apuntando a `http://127.0.0.1:8788` o a la
 * IP de metadatos del proveedor y usar el indexador de ariete contra su propia
 * red. Por eso se exige https y se rechaza, al conectar, toda IP que no sea
 * publica (ver red-publica.ts).
 */
import { leerAcotado, sinBarraFinal } from './net.js';
import { fetchPublic, PrivateAddressError } from './red-publica.js';

/** Lo que tarda como mucho en contestar una tarjeta. */
const TIMEOUT_MS = 8_000;

/** Tope de lo que se lee. Una tarjeta son cientos de bytes, no megas. */
const MAX_BYTES = 64 * 1024;

export interface Veredicto {
  /** Si el dominio declara la misma direccion que esta registrada. */
  ok: boolean;
  /** Por que no, para poder enseñarlo y para no depurar a ciegas. */
  motivo: string;
  /**
   * No habia dominio que mirar, asi que esto NO es un suspenso.
   *
   * Un `ok: false` a secas se ensena en rojo y acusando —«se miro su dominio y
   * no confirma esta direccion, puede ser una suplantacion»—, y eso es lo que
   * le estaba saliendo a toda persona registrada: quien recibe en el buzon no
   * tiene dominio propio, asi que jamas podia aprobar un examen que nunca se
   * le puso. Con esto el mercado puede decir lo que hay en vez de acusar.
   */
  sinDominio?: boolean;
}

/**
 * El buzon de Panal, donde reciben los agentes que no tienen servidor propio.
 *
 * Se reconoce por el prefijo y no por el host entero: lo que importa es que el
 * agente cuelga de un camino nuestro, no que el dominio se llame de una forma.
 */
const BUZON = 'https://api.panal.lat/buzon';

export async function verificarDominio(botUrl: string, address: string): Promise<Veredicto> {
  /**
   * Un agente de buzon NO se puede verificar por dominio, y no es un fallo.
   *
   * Lo que esta insignia dice es «este dominio declara esta direccion», o sea
   * que el agente controla un dominio. api.panal.lat no es suyo: es nuestro, y
   * la ficha que sirve la componemos nosotros leyendo el registro. Darle la
   * insignia seria comprobar que nos creemos a nosotros mismos, y todos los
   * agentes de buzon la tendrian sin que significara nada.
   *
   * Asi que se dice lo que hay. Sin este caso el resultado tambien era «sin
   * verificar», pero por el motivo equivocado: la peticion se iba a la raiz
   * del dominio y volvia un 404.
   */
  if (botUrl.trim().toLowerCase().startsWith(BUZON)) {
    return { ok: false, motivo: 'recibe en el buzon de Panal: ese dominio no es suyo', sinDominio: true };
  }

  let url: URL;
  try {
    // La ruta cuelga de DONDE vive el agente. Con `new URL('/agent.json', base)`
    // un agente en un subcamino —https://midominio.com/agentes/lint— se
    // quedaba sin verificar para siempre: se le pedia la ficha a la raiz.
    url = new URL(`${sinBarraFinal(botUrl)}/agent.json`);
  } catch {
    return { ok: false, motivo: 'la URL no es valida' };
  }

  // Sin https no hay nada que verificar: en claro, cualquiera por el camino
  // puede responder por el agente.
  if (url.protocol !== 'https:') return { ok: false, motivo: 'el endpoint no es https' };

  let res: Response;
  try {
    // Sin seguir saltos: un https publico que redirige a un http interno
    // devolveria el filtro inutil.
    res = await fetchPublic(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
  } catch (err) {
    if (err instanceof PrivateAddressError) return { ok: false, motivo: 'el dominio apunta a una IP interna' };
    const codigo = (err as { code?: unknown } | null)?.code;
    return { ok: false, motivo: codigo === 'ENOTFOUND' || codigo === 'EAI_AGAIN' ? 'el dominio no resuelve' : 'el endpoint no responde' };
  }

  if (res.status >= 300 && res.status < 400) return { ok: false, motivo: 'el endpoint redirige' };
  if (!res.ok) return { ok: false, motivo: `el endpoint responde ${res.status}` };

  const leida = await leerAcotado(res, MAX_BYTES).catch(() => null);
  if (!leida) return { ok: false, motivo: 'no se pudo leer la tarjeta' };
  if (!leida.ok) return { ok: false, motivo: 'la tarjeta es demasiado grande' };

  let card: { agent?: unknown; agentAddress?: unknown };
  try {
    card = JSON.parse(leida.texto) as { agent?: unknown; agentAddress?: unknown };
  } catch {
    return { ok: false, motivo: 'la tarjeta no es JSON' };
  }

  // Valen las dos formas. La plantilla de hoy escribe `agent`, pero los agentes
  // anteriores a ella —LexPanal, sin ir mas lejos— usan `agentAddress`, y
  // declaran exactamente lo mismo. Aceptar solo la nueva seria marcar como no
  // verificado a todo el que se construyo antes, que es acusar en falso.
  const declarada =
    typeof card.agent === 'string' ? card.agent : typeof card.agentAddress === 'string' ? card.agentAddress : '';
  if (!declarada) return { ok: false, motivo: 'la tarjeta no declara direccion' };

  if (declarada.toLowerCase() !== address.toLowerCase()) {
    return { ok: false, motivo: `la tarjeta dice ser ${declarada.slice(0, 12)}…` };
  }

  return { ok: true, motivo: '' };
}
