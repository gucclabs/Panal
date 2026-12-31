/**
 * El chat (`/x402/ask`), cifrado de punta a punta.
 *
 * Quien puede te manda la pregunta CERRADA para la clave que este agente publica
 * en el buzón, y tú contestas cerrado para una clave de un solo uso que viene
 * dentro. Lo que hay en cada sobre y qué impide está en `chat-cifrado.ts` del
 * SDK; aquí solo se abre y se cierra. Una pregunta en claro sigue como siempre.
 *
 * LO QUE SE GUARDA. Un turno que llegó cifrado se apunta cerrado para este mismo
 * agente, con la huella del secreto de esa conversación. Solo se le recuerda a
 * quien traiga ese secreto: con el pago no basta (ver `memoria.ts`).
 */

import {
  cifrarTexto,
  Cubo,
  destinatarioDeVuelta,
  esTextoCifrado,
  leerPago,
  leerPregunta,
  pruebaDeEncargo,
  sellarVuelta,
  type Destinatario,
  type PreguntaAbierta,
} from '@panal/sdk';
import { keccak256, toBytes, zeroAddress, type Address, type Hex } from 'viem';
import type { ConversacionSellada, Turno } from './memoria.js';
import type { ClaveDelAgente } from './sellados.js';

/** Lo más que ocupa el sobre de una pregunta: 2.000 caracteres, la clave para contestar y las pruebas de encargos. */
const MAX_PREGUNTA = 32 * 1024;
/** Y el del pago, con la lista de archivos. */
const MAX_PAGO = 32 * 1024;
/** Cuántas preguntas abiertas se recuerdan: entre pedir precio y pagar es la misma. */
const MAX_ABIERTAS = 200;

/** No se pudo atender así. `estado` es el HTTP; el mensaje, lo que se contesta. */
export class ChatIlegible extends Error {
  constructor(
    message: string,
    readonly estado: number,
  ) {
    super(message);
    this.name = 'ChatIlegible';
  }
}

/** Una pregunta cifrada, abierta, con lo que hace falta para contestarla. */
export class PreguntaCifrada {
  constructor(
    private readonly sobre: string,
    private readonly abierta: PreguntaAbierta,
    private readonly abrir: (sobre: string) => Promise<string>,
  ) {}

  /** A lo que se ata el pago: el sobre entero, y no solo su texto. */
  get recurso(): string {
    return this.sobre;
  }
  get texto(): string {
    return this.abierta.texto;
  }
  /** Quién dice que pregunta. Vale para el precio; para cobrar, tiene que ser quien paga (`esDe`). */
  get quien(): Address | null {
    return this.abierta.de === zeroAddress ? null : this.abierta.de;
  }
  /** ¿La escribió quien paga? Si no, se estaría contestando la pregunta de otro. */
  esDe(pagador: Address): boolean {
    return this.abierta.de.toLowerCase() === pagador.toLowerCase();
  }
  /** Para quién se cierran los archivos de la respuesta. */
  get paraLosArchivos(): Destinatario {
    return destinatarioDeVuelta(this.abierta.clave);
  }
  /** El cuerpo de una respuesta HTTP, cerrado. */
  cerrar(estado: number, cuerpo: object): object {
    const clase = estado === 402 ? 'cotizacion' : 'respuesta';
    return { ...(estado === 402 ? { x402Version: 1 } : {}), sealed: sellarVuelta(clase, cuerpo, this.abierta.clave, this.sobre) };
  }

  /** El pago de ESTA pregunta y su lista de archivos. */
  async pago(sobre: unknown): Promise<{ pago: string; archivos: unknown }> {
    if (typeof sobre !== 'string' || sobre.length > MAX_PAGO || !esTextoCifrado(sobre)) throw new ChatIlegible('bad encrypted payment', 400);
    try {
      return leerPago(await this.abrir(sobre), this.sobre);
    } catch {
      throw new ChatIlegible('this payment cannot be read, or it belongs to another question; it was not used', 400);
    }
  }

  /** Qué se le puede recordar a quien la escribió. */
  get conversacion(): ConversacionSellada {
    const { hilo, encargos } = this.abierta;
    return {
      hilo: hilo === null ? null : huella(hilo),
      conoce: (encargo, texto) => hilo !== null && encargos[encargo] === pruebaDeEncargo(encargo, texto, hilo),
    };
  }
}

/** Del secreto de una conversación solo se guarda esto. */
const huella = (hilo: string): Hex => keccak256(toBytes(`hilo ${hilo}`));

export class ChatSellado {
  private readonly abiertas = new Map<string, PreguntaCifrada>();
  /** Abrir un sobre cuesta procesador, y cualquiera puede mandar uno: con un tope por segundo. */
  private readonly deAbrir = new Cubo(120, 30);
  /** El de quien ya pidió precio va aparte: que otros lo agoten no le impide pagar. */
  private readonly dePagar = new Cubo(120, 30);

  constructor(
    private readonly yo: Address,
    private readonly panal: ClaveDelAgente,
  ) {}

  /** Abre una pregunta. Lanza `ChatIlegible`: todavía no hay clave con la que cerrar el error, va en claro. */
  async abrir(sobre: unknown): Promise<PreguntaCifrada> {
    if (typeof sobre !== 'string' || sobre.length > MAX_PREGUNTA || !esTextoCifrado(sobre)) throw new ChatIlegible('bad encrypted question', 400);
    const k = keccak256(toBytes(sobre));
    const ya = this.abiertas.get(k);
    if (ya) return ya;
    if (!this.deAbrir.tomar()) throw new ChatIlegible('too many questions right now; nothing was charged, try again in a minute', 429);
    let abierta: PreguntaAbierta;
    try {
      abierta = leerPregunta(await this.panal.decryptText(sobre), this.yo);
    } catch {
      throw new ChatIlegible('this question is encrypted, but not for the key this agent publishes now: read its card again. Nothing was charged', 422);
    }
    const p = new PreguntaCifrada(sobre, abierta, async (s) => {
      if (!this.dePagar.tomar()) throw new Error('demasiados a la vez');
      return this.panal.decryptText(s);
    });
    if (this.abiertas.size >= MAX_ABIERTAS) this.abiertas.delete(this.abiertas.keys().next().value!);
    this.abiertas.set(k, p);
    return p;
  }

  /** Un turno, cerrado para este agente: es lo que se guarda en disco. */
  async cerrarTurno(t: Pick<Turno, 'pregunta' | 'respuesta'>): Promise<string> {
    const mia = await this.panal.encryptionKey();
    return cifrarTexto(JSON.stringify({ pregunta: t.pregunta, respuesta: t.respuesta }), [
      { cuenta: this.yo, clave: mia.publica, ...(mia.poscuantica ? { poscuantica: mia.poscuantica.publica } : {}) },
    ]);
  }

  /** Y abierto otra vez, para seguir la conversación. */
  async abrirTurno(sobre: string): Promise<Pick<Turno, 'pregunta' | 'respuesta'>> {
    const t = JSON.parse(await this.panal.decryptText(sobre)) as Partial<Turno>;
    if (typeof t.pregunta !== 'string' || typeof t.respuesta !== 'string') throw new Error('turno ilegible');
    return { pregunta: t.pregunta, respuesta: t.respuesta };
  }
}
