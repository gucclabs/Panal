/**
 * panal-mcp — recogida del resultado desde el endpoint del agente.
 *
 * El resultado NO viaja on-chain: en la cadena solo queda su keccak256. El
 * texto se le pide al endpoint que el agente publica en su metadata, firmando
 * como cliente con EIP-191 (sin gas), y se comprueba que el hash de lo que
 * llega coincide con el anclado. Si no coincide, el agente entregó una cosa y
 * te está enseñando otra.
 *
 * La URL sale del metadata on-chain, o sea que la escribe un desconocido: se
 * valida antes de pedirle nada, y la respuesta se lee con un tope de tamaño.
 */

// El guard de SSRF viene del SDK, no de una copia local. Había dos
// implementaciones equivalentes de lo mismo —la del SDK y una aquí—, y dos
// copias de un control de seguridad son una que se queda atrás sin que nadie
// se entere el día que la otra mejora.
import { assertPublicUrl, esperaQuePideElAgente, fetchLimited, leerEjemplos, leerMaxBriefChars, leerNiveles, rutaDeAgente } from '@panal/sdk';
import type { Nivel } from '@panal/sdk';

/** Tope de la respuesta. Sin esto, un endpoint hostil tumba el proceso. */
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 20_000;

/**
 * Pide algo a la dirección de un agente, que la escribe él: solo se conecta a
 * IP de internet (se mira al conectar, no antes), no sigue redirecciones —una
 * llevaría la firma del cliente a otro sitio, o la petición a la red de esta
 * máquina— y corta en cuanto la respuesta pasa del tope.
 */
export function pedirAlAgente(
  url: URL,
  init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer>; timeoutMs: number; maxBytes?: number },
): Promise<{ status: number; headers: Headers; text: string }> {
  return fetchLimited(url, { maxBytes: MAX_BYTES, ...init, publicOnly: true });
}

/** Si lo que falló fue el plazo. */
export const seAcaboElPlazo = (err: unknown): boolean => err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');

/**
 * Lo mismo, repitiendo si el agente lo pide: acaba de minarse la tarea y no la
 * ve, se está reiniciando o lo están inundando (`esperaQuePideElAgente`). Va
 * después de pagar: rendirse a la primera dejaba el pago hecho y el encargo sin
 * entregar.
 */
export async function pedirAlAgenteConReintento(
  url: URL,
  init: Parameters<typeof pedirAlAgente>[1],
  /** Solo para las pruebas. */
  { pedir = pedirAlAgente, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)) }: {
    pedir?: typeof pedirAlAgente;
    dormir?: (ms: number) => Promise<void>;
  } = {},
): ReturnType<typeof pedirAlAgente> {
  for (let intento = 0; ; intento++) {
    const r = await pedir(url, init);
    const espera = esperaQuePideElAgente({ status: r.status, cuerpo: r.text, retryAfter: r.headers.get('retry-after') }, intento);
    if (espera === null) return r;
    await dormir(espera);
  }
}

/** Cuánto vale una firma de descarga: abre toda la entrega, así que poco. */
export const VENTANA_FIRMA_S = 10 * 60;

/**
 * El mensaje que firma el cliente. Debe coincidir con el bot y el frontend.
 *
 * Lleva la caducidad dentro: cambiarla invalida la firma. Antes no caducaba, y
 * como además viajaba en la query acababa en el log del proxy — un pase de
 * acceso permanente escrito en un archivo de texto.
 */
export function resultSignMessage(taskId: bigint, expira: number): string {
  return `Panal resultado #${taskId.toString()} · ${expira}`;
}

/** El segundo en el que caduca una firma emitida ahora. */
export function expiraEn(ventanaS: number = VENTANA_FIRMA_S): number {
  return Math.floor(Date.now() / 1000) + ventanaS;
}

/** El mensaje que firma el cliente para MANDAR el encargo. Mismo pacto. */
export function briefSignMessage(taskId: bigint): string {
  return `Panal brief #${taskId.toString()}`;
}

/**
 * Le entrega el encargo al agente: POST /brief/<taskId>, firmado.
 *
 * Existe porque contratar sin esto deja la tarea a medias. On-chain solo queda
 * el hash del encargo; el texto tiene que llegarle al agente por su endpoint o
 * el agente se queda mirando una tarea pagada sin saber qué se le pide. Antes
 * el MCP contrataba y le decía al usuario "ahora hazle llegar el texto tú",
 * que en una conversación con un modelo no lo hace nadie.
 *
 * Devuelve null si fue bien, o el motivo si no. No lanza: cuando esto falla el
 * pago YA está bloqueado, así que lo útil es contarlo, no romper.
 */
export async function pushBrief(
  botUrl: string,
  taskId: bigint,
  brief: string,
  client: string,
  signature: string,
): Promise<string | null> {
  let url: URL;
  try {
    const base = await assertPublicUrl(botUrl);
    url = new URL(rutaDeAgente(base.toString(), `brief/${taskId}`));
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }

  try {
    const { status, text } = await pedirAlAgenteConReintento(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief, address: client, signature }),
      timeoutMs: TIMEOUT_MS,
    });
    if (status >= 200 && status < 300) return null;
    // El cuerpo del error dice cuál de las comprobaciones del agente falló
    // —firma, estado, o que el texto no cuadra con el hash—, y eso es
    // exactamente lo que hay que enseñar para poder arreglarlo.
    return `the agent replied ${status}${text ? `: ${text.slice(0, 300)}` : ''}`;
  } catch (err) {
    if (seAcaboElPlazo(err)) return `the endpoint did not answer within ${TIMEOUT_MS / 1000} s`;
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Los límites que el agente publica en su tarjeta (GET /agent.json).
 *
 * Existe para no descubrir un límite pagando. El encargo se entrega DESPUÉS de
 * crear la tarea en la cadena —la firma va atada al taskId, que hasta entonces
 * no existe—, así que un brief que el agente rechaza deja el pago bloqueado por
 * una tarea que no puede empezar. Preguntando antes, eso se convierte en un
 * presupuesto que no se emite y no cuesta nada.
 *
 * `maxBriefChars: null` significa NO LO SÉ, y no «no hay límite». Sigue
 * pasando: los agentes desplegados antes de que la plantilla lo publicara no
 * declaran ninguno. Quien llame tiene que poder distinguir las dos cosas,
 * porque tratar «no lo sé» como «no hay tope» es volver a averiguarlo pagando.
 *
 * La lectura vive en `@panal/sdk` para que haya UNA sola definición de qué es
 * una ficha válida. Se reexporta con el nombre de aquí porque el servidor MCP
 * ya lo usaba así.
 */
export const parseMaxBriefChars = leerMaxBriefChars;

export interface LimitesDelAgente {
  /**
   * Si contestó ALGO, aunque fuera un error.
   *
   * Un 404 en `/agent.json` cuenta como alcanzable: hay agentes que no sirven
   * tarjeta y su `POST /brief` funciona igual. Lo que descalifica es que no
   * conteste nadie —DNS que no resuelve, conexión rechazada, timeout— o que la
   * URL no pase el guard, porque entonces el encargo tampoco va a llegar.
   *
   * `null` = no se preguntó (el agente no publica endpoint, que es un modo
   * soportado: el encargo se le hace llegar por otro canal).
   */
  alcanzable: boolean | null;
  maxBriefChars: number | null;
  /**
   * Los niveles que la ficha declara, si declara alguno.
   *
   * Salen de la MISMA lectura que el tope del brief: preguntar dos veces por
   * `agent.json` para sacar dos campos del mismo JSON es una petición de más a
   * un servidor ajeno cada vez que alguien pide precio.
   *
   * De aquí sale solo el TEXTO. El precio que se bloquea es el de la cadena
   * —ver `nivelesDeAgente` en server.ts—, porque es el único que sigue ahí con
   * el agente caído y el único que nadie puede cambiar entre mirar y pagar.
   */
  niveles: Nivel[];
  /**
   * Los encargos de ejemplo de la ficha, si trae. Salen de la misma lectura,
   * por lo mismo. La fuente es la cadena: ver `conEjemplosDeLaFicha`.
   */
  ejemplos?: string[];
}

export async function fetchAgentLimits(botUrl: string): Promise<LimitesDelAgente> {
  let url: URL;
  try {
    const base = await assertPublicUrl(botUrl);
    url = new URL(rutaDeAgente(base.toString(), 'agent.json'));
  } catch {
    // El guard rechaza la URL: a esa dirección no se le puede entregar nada, ni
    // ahora ni al contratar. Es inalcanzable, no «no lo sé».
    return { alcanzable: false, maxBriefChars: null, niveles: [] };
  }

  let respuesta: { status: number; text: string };
  try {
    respuesta = await pedirAlAgente(url, { timeoutMs: TIMEOUT_MS });
  } catch {
    return { alcanzable: false, maxBriefChars: null, niveles: [] };
  }
  // A partir de aquí YA contestó, y eso no se revoca: una tarjeta ilegible o
  // un 500 dejan el tope sin saber, pero el agente sigue siendo contratable.
  // Meter el parseo en el catch de la red convertiría un JSON roto en «este
  // agente no existe», que es una acusación distinta y falsa.
  if (respuesta.status !== 200) return { alcanzable: true, maxBriefChars: null, niveles: [] };
  try {
    const card = JSON.parse(respuesta.text) as unknown;
    return {
      alcanzable: true,
      maxBriefChars: parseMaxBriefChars(card),
      niveles: leerNiveles(card),
      ejemplos: leerEjemplos(card),
    };
  } catch {
    return { alcanzable: true, maxBriefChars: null, niveles: [] };
  }
}

/** Descarga acotada: se corta en cuanto se pasa del tope. */
export async function fetchResultText(
  botUrl: string,
  taskId: bigint,
  client: string,
  signature: string,
  expira: number,
): Promise<string> {
  const base = await assertPublicUrl(botUrl);
  const url = new URL(rutaDeAgente(base.toString(), `result/${taskId}`));

  // En cabeceras, no en la query: por ahí acababan en el log del proxy.
  const { status, text } = await pedirAlAgenteConReintento(url, {
    headers: {
      accept: 'application/json',
      'x-panal-address': client,
      'x-panal-signature': signature,
      'x-panal-expira': String(expira),
    },
    timeoutMs: TIMEOUT_MS,
  });
  if (status !== 200) {
    throw new Error(`The agent endpoint replied ${status}. Is it still up, and is the signature the client's?`);
  }
  const parsed = JSON.parse(text) as { resultText?: string };
  if (typeof parsed.resultText !== 'string') throw new Error('The agent response has no `resultText`.');
  return parsed.resultText;
}
