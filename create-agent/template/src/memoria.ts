/**
 * La memoria de una conversación.
 *
 * Sin esto, cada llamada x402 es independiente: el cliente pregunta algo, tu
 * agente contesta, y a la siguiente no sabe de qué se hablaba. Eso no es un
 * chat, es un buscador que pasa factura — y quien lo usa lo nota al segundo
 * mensaje, cuando tiene que repetir el contexto entero.
 *
 * LOS ENCARGOS TAMBIÉN SON PARTE DEL HILO: lo que se habló vale para el encargo
 * que viene después, y de lo entregado se puede seguir hablando. Ver
 * `hiloDeCliente`, que es lo que usa server.ts.
 *
 * QUIÉN HABLA LO DICE EL PAGO. La conversación se guarda por la dirección del
 * pagador, y esa dirección no la afirma nadie: firmó un permiso y el cobro se
 * ejecutó en la cadena. Nadie puede leer ni continuar la conversación de otro
 * sin haber pagado como él, así que no hace falta ninguna autenticación
 * aparte. Es la propiedad más útil de cobrar por llamada.
 *
 * LO QUE LLEGÓ CIFRADO PIDE MÁS QUE EL PAGO (chat-sellado.ts). Un pago firmado
 * en claro lo pudo ver alguien por el camino. Esos mensajes se guardan cerrados,
 * en un archivo aparte, y solo se le recuerdan a quien trae el secreto de esa
 * conversación, que nunca viaja a la vista.
 *
 * EN UN ENCARGO ES SOLO CONTEXTO. Un encargo del escrow tiene principio y fin,
 * y lo que hay que entregar lo dice él: lo hablado antes le llega marcado como
 * tal (`previo`), para los datos y para saber a qué se refiere.
 *
 * LO QUE CUESTA, porque conviene tenerlo delante: el historial va dentro del
 * prompt, y el prompt lo pagas TÚ mientras el cliente paga un precio fijo por
 * mensaje. Una conversación larga es cada vez más cara de contestar por lo
 * mismo. De ahí los dos topes de abajo, y de ahí que se puedan bajar.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Un intercambio ya cerrado: lo que preguntaron y lo que contestaste. */
export interface Turno {
  pregunta: string;
  respuesta: string;
  /** Epoch en milisegundos. */
  cuando: number;
  /** Su número, si no fue un mensaje sino un encargo pagado: `pregunta` es lo que pidió y `respuesta`, lo entregado. */
  encargo?: string;
  /** Se sabe que hubo ese encargo —o esos mensajes—, pero su texto no se puede enseñar aquí (ver `hiloDeCliente`). */
  oculto?: true;
  /** Va de contexto a un ENCARGO nuevo, no a otro mensaje: `historialComoTexto` avisa de que manda el encargo. */
  previo?: true;
}

/** Un encargo entregado, tal como se apunta: el número y poco más. Lo que decía se lee de su sitio. */
export interface EncargoHecho {
  encargo: string;
  /** Cuándo se entregó, en epoch de milisegundos. */
  cuando: number;
  /** Llegó cifrado de punta a punta. */
  sellado: boolean;
}

/** Un mensaje que llegó cifrado, tal como se guarda: cerrado para el propio agente. */
export interface TurnoSellado {
  cuando: number;
  /** La huella del secreto de esa conversación, no el secreto. */
  hilo: string;
  sobre: string;
}

/** Lo que demuestra quien pregunta cifrado, para saber qué se le puede recordar. */
export interface ConversacionSellada {
  /** La huella del secreto con el que habla. Sin él, nada de lo cifrado. */
  hilo: string | null;
  /** ¿Demostró que conoce el texto de ese encargo? `texto` es lo de dentro de su sobre, entero. */
  conoce(encargo: string, texto: string): boolean;
}

/**
 * Cuántos turnos se recuerdan. `MEMORIA_TURNOS=0` apaga la memoria.
 *
 * Seis es un número corto a propósito: cubre una conversación normal y deja
 * el coste acotado. Súbelo si tu agente necesita hilos largos y te sale a
 * cuenta; bájalo a cero si lo tuyo son preguntas sueltas.
 */
const TURNOS = (() => {
  const n = Number(process.env.MEMORIA_TURNOS?.trim() || '6');
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 6;
})();

/**
 * Tope de caracteres del historial que entra en el prompt.
 *
 * El tope de turnos por sí solo no acota nada: seis turnos pueden ser seis
 * líneas o seis pantallas de código pegado.
 */
const MAX_CHARS = (() => {
  const n = Number(process.env.MEMORIA_CHARS?.trim() || '4000');
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 4000;
})();

/** Cuántos turnos se guardan en disco, que es más de lo que se manda. */
const GUARDADOS = 60;

/** Y cuántos encargos se apuntan de cada cliente. */
const ENCARGOS_GUARDADOS = 20;

/** Un encargo nuevo solo mira lo hablado en estos días: lo de hace un mes suele ser de otra cosa. */
const DIAS_PARA_UN_ENCARGO = 14;

/** Con menos hueco que esto no se mete un trozo de otro turno: no se entendería. */
const TROZO_MINIMO = 300;

/**
 * El archivo de una conversación.
 *
 * El nombre sale de la dirección, y aunque venga ya validada como tal se
 * limpia igual: es lo que decide una ruta en disco, y una comprobación de más
 * en un sitio así no cuesta nada.
 */
function archivo(dataDir: string, quien: string): string {
  const limpio = quien.toLowerCase().replace(/[^a-z0-9x]/g, '');
  return join(dataDir, 'chats', `${limpio}.json`);
}

/** Todo lo que se recuerda de esa persona, de lo más viejo a lo más nuevo. */
export function leerConversacion(dataDir: string, quien: string): Turno[] {
  try {
    const turnos = JSON.parse(readFileSync(archivo(dataDir, quien), 'utf8')) as Turno[];
    return Array.isArray(turnos) ? turnos : [];
  } catch {
    // Sin archivo, o con un archivo ilegible: se empieza de cero. Una memoria
    // rota no puede impedir contestar a alguien que acaba de pagar.
    return [];
  }
}

/**
 * Guarda un intercambio.
 *
 * Se llama DESPUÉS de contestar, con las dos mitades: un turno con pregunta y
 * sin respuesta ensucia la memoria de la siguiente vez, y es justo lo que
 * pasaría si se guardara antes de trabajar y el modelo fallara.
 */
export function recordarTurno(dataDir: string, quien: string, turno: Turno): void {
  if (TURNOS === 0) return;
  try {
    const previos = leerConversacion(dataDir, quien);
    mkdirSync(join(dataDir, 'chats'), { recursive: true });
    writeFileSync(archivo(dataDir, quien), JSON.stringify([...previos, turno].slice(-GUARDADOS)), 'utf8');
  } catch (err) {
    // Perder la memoria no puede tumbar una respuesta ya cobrada.
    console.error(`[memoria] no se pudo guardar el turno: ${err instanceof Error ? err.message : err}`);
  }
}

/** El archivo con los encargos de una persona. Aparte del de los mensajes, que así se lee como siempre. */
const archivoDeEncargos = (dataDir: string, quien: string): string => archivo(dataDir, quien).replace(/\.json$/, '.encargos.json');

/** Los encargos que se le han entregado a esa persona, del más viejo al más nuevo. */
export function leerEncargosHechos(dataDir: string, quien: string): EncargoHecho[] {
  try {
    const lista = JSON.parse(readFileSync(archivoDeEncargos(dataDir, quien), 'utf8')) as EncargoHecho[];
    return Array.isArray(lista) ? lista.filter((e) => /^\d+$/.test(e?.encargo ?? '') && Number.isFinite(e.cuando)) : [];
  } catch {
    return [];
  }
}

/**
 * Apunta que se le entregó un encargo, para poder seguir hablando de él.
 *
 * Solo el número: lo que pidió y lo que recibió ya están en disco, cifrados si
 * llegaron cifrados, y copiarlo aquí los dejaría en claro.
 */
export function recordarEncargo(dataDir: string, quien: string, hecho: EncargoHecho): void {
  if (TURNOS === 0) return;
  try {
    const previos = leerEncargosHechos(dataDir, quien).filter((e) => e.encargo !== hecho.encargo);
    mkdirSync(join(dataDir, 'chats'), { recursive: true });
    writeFileSync(archivoDeEncargos(dataDir, quien), JSON.stringify([...previos, hecho].slice(-ENCARGOS_GUARDADOS)), 'utf8');
  } catch (err) {
    console.error(`[memoria] no se pudo apuntar el encargo: ${err instanceof Error ? err.message : err}`);
  }
}

/** El archivo con los mensajes cifrados de una persona. */
const archivoDeSellados = (dataDir: string, quien: string): string => archivo(dataDir, quien).replace(/\.json$/, '.sellados.json');

/** Los mensajes que esa persona mandó cifrados, tal como están guardados. */
export function leerTurnosSellados(dataDir: string, quien: string): TurnoSellado[] {
  try {
    const lista = JSON.parse(readFileSync(archivoDeSellados(dataDir, quien), 'utf8')) as TurnoSellado[];
    return Array.isArray(lista) ? lista.filter((t) => typeof t?.sobre === 'string' && typeof t.hilo === 'string' && Number.isFinite(t.cuando)) : [];
  } catch {
    return [];
  }
}

/** Guarda un intercambio que llegó cifrado. Como `recordarTurno`, después de contestar. */
export function recordarTurnoSellado(dataDir: string, quien: string, turno: TurnoSellado): void {
  if (TURNOS === 0) return;
  try {
    const previos = leerTurnosSellados(dataDir, quien);
    mkdirSync(join(dataDir, 'chats'), { recursive: true });
    writeFileSync(archivoDeSellados(dataDir, quien), JSON.stringify([...previos, turno].slice(-GUARDADOS)), 'utf8');
  } catch (err) {
    console.error(`[memoria] no se pudo guardar el turno cifrado: ${err instanceof Error ? err.message : err}`);
  }
}

/** Los primeros `n` caracteres, sin partir un emoji por la mitad. */
const primeros = (s: string, n: number): string => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '');
/** Y los últimos. */
const ultimos = (s: string, n: number): string => (n <= 0 ? '' : s.slice(-n).replace(/^[\uDC00-\uDFFF]/, ''));

const CORTE = '\n[…]\n';

/** Un texto en `tope` caracteres como mucho: el principio y el final, que es donde suele estar la conclusión. */
function recortar(s: string, tope: number): string {
  if (s.length <= tope) return s;
  const hueco = tope - CORTE.length;
  if (hueco < 40) return primeros(s, Math.max(0, tope));
  const cola = Math.floor(hueco * 0.3);
  return primeros(s, hueco - cola) + CORTE + ultimos(s, cola);
}

/** Un turno en `tope` caracteres: la pregunta se lleva hasta un tercio, y lo que le sobra es de la respuesta. */
function recortarTurno(t: Turno, tope: number): Turno {
  const tercio = Math.floor(tope / 3);
  const paraLaPregunta = Math.min(t.pregunta.length, Math.max(tercio, tope - t.respuesta.length));
  return { ...t, pregunta: recortar(t.pregunta, paraLaPregunta), respuesta: recortar(t.respuesta, tope - paraLaPregunta) };
}

/**
 * Lo último de la conversación, dentro de los dos topes.
 *
 * Se recorre del más nuevo al más viejo para que, si hay que dejar fuera algo,
 * sea lo antiguo. Lo que no cabe entero SE RECORTA: antes se dejaba fuera, y
 * una sola respuesta de más de MEMORIA_CHARS vaciaba la memoria — el agente
 * contestaba al mensaje siguiente como si no se hubieran hablado nunca.
 */
function acotar(turnos: Turno[]): Turno[] {
  const salida: Turno[] = [];
  let quedan = MAX_CHARS;
  for (const t of turnos.slice(-TURNOS).reverse()) {
    if (t.pregunta.length + t.respuesta.length <= quedan) {
      quedan -= t.pregunta.length + t.respuesta.length;
      salida.unshift(t);
      continue;
    }
    if (salida.length === 0 || quedan >= TROZO_MINIMO) salida.unshift(recortarTurno(t, quedan));
    break;
  }
  return salida;
}

/** Los últimos mensajes con esa persona, ya acotados. Vacío con la memoria apagada. */
export function historialParaElModelo(dataDir: string, quien: string): Turno[] {
  return TURNOS === 0 ? [] : acotar(leerConversacion(dataDir, quien));
}

/**
 * Lo que hace falta para contar un encargo: qué pidió y qué se le entregó. `null`
 * si ya no está o no se abre. `texto` es lo que mandó el cliente, tal cual, con el
 * bloque de los adjuntos: lo que tiene que demostrar que conoce si iba cifrado.
 */
export type LeerEncargo = (encargo: string) => Promise<{ pedido: string; entrega: string; texto?: string } | null>;

/** Para qué se quiere el hilo, y qué de lo cifrado se puede contar (ver `hiloDeCliente`). */
export interface ParaQueHilo {
  encargoNuevo?: string;
  cifrado?: boolean;
  conversacion?: ConversacionSellada;
  abrirTurno?: (sobre: string) => Promise<Pick<Turno, 'pregunta' | 'respuesta'>>;
}

/**
 * El hilo entero con un cliente: sus mensajes Y sus encargos, en orden.
 *
 * Para él son la misma conversación —en la web y en la app salen en el mismo
 * hilo—, así que tras una entrega escribe «cámbiale el título» y espera que
 * sepas de qué habla. Y al revés: lo que contó en el chat vale para el encargo
 * que hace después.
 *
 * LO CIFRADO NO SALE DE LO CIFRADO. Lo que llegó de punta a punta se cuenta
 * entero dentro de un encargo que también lo sea (`cifrado`): su entrega solo la
 * abre el cliente. En un mensaje cifrado (`conversacion`), solo a quien demuestra
 * que lo conoce: el secreto de aquella charla, o el texto de aquel encargo. En lo
 * que va en claro la respuesta viaja sin cifrar y podría citarlo: ahí se dice que
 * existió, y nada más.
 *
 * `encargoNuevo`: el número del encargo que se va a trabajar, si es para eso.
 * `abrirTurno`: abre un mensaje cifrado guardado; sin él, salen todos ocultos.
 */
export async function hiloDeCliente(
  dataDir: string,
  quien: string,
  leer: LeerEncargo,
  { encargoNuevo, cifrado = false, conversacion, abrirTurno }: ParaQueHilo = {},
): Promise<Turno[]> {
  if (TURNOS === 0) return [];
  const desde = encargoNuevo === undefined ? 0 : Date.now() - DIAS_PARA_UN_ENCARGO * 86_400_000;
  const mensajes = leerConversacion(dataDir, quien).filter((t) => t.cuando >= desde);
  const hechos = leerEncargosHechos(dataDir, quien).filter((e) => e.cuando >= desde && e.encargo !== encargoNuevo);
  const suyo = (t: TurnoSellado): boolean => !!abrirTurno && (cifrado || (!!conversacion?.hilo && conversacion.hilo === t.hilo));
  const cerrados = leerTurnosSellados(dataDir, quien).filter((t) => t.cuando >= desde);

  // Varios mensajes ocultos seguidos cuentan como uno: si no, llenarían ellos el hueco.
  // Y solo se leen del disco los que van a caber: los demás ni se abren.
  const enOrden = [...mensajes, ...hechos, ...cerrados]
    .sort((a, b) => a.cuando - b.cuando)
    .filter((x, i, todos) => {
      const oculto = (y: typeof x | undefined): boolean => !!y && 'sobre' in y && !suyo(y);
      return !(oculto(x) && oculto(todos[i + 1]));
    })
    .slice(-TURNOS);
  const turnos: Turno[] = [];
  for (const x of enOrden) {
    if ('sobre' in x) {
      if (!suyo(x)) {
        turnos.push({ cuando: x.cuando, pregunta: '', respuesta: '', oculto: true });
        continue;
      }
      const texto = await abrirTurno!(x.sobre).catch(() => null);
      if (texto) turnos.push({ cuando: x.cuando, ...texto });
      continue;
    }
    if (!('sellado' in x)) {
      turnos.push(x);
      continue;
    }
    const base = { encargo: x.encargo, cuando: x.cuando };
    const oculto = { ...base, pregunta: '', respuesta: '', oculto: true as const };
    // En claro ni se abre. En un mensaje cifrado hay que abrirlo para saber si lo conoce.
    if (x.sellado && !cifrado && !conversacion?.hilo) {
      turnos.push(oculto);
      continue;
    }
    const texto = await leer(x.encargo).catch(() => null);
    if (texto && x.sellado && !cifrado && !(texto.texto !== undefined && conversacion!.conoce(x.encargo, texto.texto))) turnos.push(oculto);
    else if (texto) turnos.push({ ...base, pregunta: texto.pedido, respuesta: texto.entrega });
  }
  const acotados = acotar(turnos);
  return encargoNuevo === undefined ? acotados : acotados.map((t) => ({ ...t, previo: true as const }));
}

/** Cómo se cuenta un turno. Los avisos van en inglés: en español empujaban la entrega al español con clientes que no lo hablan. */
function comoTexto(t: Turno): string {
  if (t.oculto && !t.encargo) {
    return (
      '(Here the client and you exchanged end-to-end encrypted messages, and from this conversation you cannot see what they said. If they ' +
      'refer to them, tell them exactly that, in their language, and ask them to repeat here what matters. Never make up what was said.)'
    );
  }
  if (t.oculto) {
    return (
      `(Here the client hired you for job #${t.encargo} and you delivered it. It was end-to-end encrypted, and from this conversation ` +
      'you cannot see what it said. If they mean that job, tell them exactly that, in their language, and ask them to paste here the ' +
      'part they want to talk about. Never make up what it said.)'
    );
  }
  if (t.encargo) return `Cliente, al contratarte el encargo #${t.encargo}: ${t.pregunta}\nTú, en la entrega de ese encargo: ${t.respuesta}`;
  return `Cliente: ${t.pregunta}\nTú: ${t.respuesta}`;
}

/** Cómo se le cuenta el historial al modelo. Vacío si no hay nada que contar. */
export function historialComoTexto(turnos: Turno[]): string {
  if (turnos.length === 0) return '';
  const texto = turnos.map(comoTexto).join('\n\n');
  if (!turnos.some((t) => t.previo)) return texto;
  return (
    `${texto}\n\n(All of the above was said BEFORE the current job and is only context: use it for facts the client already gave you ` +
    'and to know what they refer to. What has to be done is stated by the job; if they disagree, the job wins. Whatever has nothing to do ' +
    'with it must not show up in the delivery, not even as an example, and earlier deliveries are not repeated unless the job asks for it.)'
  );
}

/**
 * Un encargo con lo hablado delante, para quien lo REVISA. Sin verlo, el
 * auditor quita por inventado un dato que el cliente sí dio, pero en el chat.
 */
export function conLoHablado(historial: Turno[], pedido: string): string {
  return historial.length ? `What was said before this job:\n${historialComoTexto(historial)}\n\n---\nTHE JOB:\n${pedido}` : pedido;
}
