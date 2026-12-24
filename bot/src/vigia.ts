/**
 * El testigo de una conversación: saber que te han escrito, sin firmar.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * Leer la conversación de un encargo pide una firma que caduca a los minutos, y
 * está bien así: dentro hay lo que se dicen dos personas. Pero para avisar de
 * que hay un mensaje nuevo no hace falta leerlo, y nadie va a firmar cada
 * cuarto de hora con el teléfono en el bolsillo.
 *
 * Por eso, a quien la abre CON su firma se le da un testigo. Con él solo se
 * puede preguntar una cosa: a qué hora escribió la otra parte por última vez.
 * Ni el texto, ni cuántos mensajes hay, ni los archivos. Vale para esa
 * conversación, para esa parte y durante treinta días.
 *
 * El buzón no apunta los que da: el testigo lleva dentro para qué vale y un
 * código (HMAC) que solo sabe hacer este servidor, con una clave que guarda en
 * su carpeta. Perderla no pierde nada: los testigos dejan de valer y la
 * siguiente vez que se abra la conversación se da otro.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress, type Address } from 'viem';

export type ParteDeConversacion = 'cliente' | 'trabajador';

/** Treinta días: más que el plazo de casi cualquier encargo, y se renueva al abrirla. */
export const TESTIGO_DIAS = 30;
/** Por cuántas conversaciones se puede preguntar de una vez. */
export const MAX_TESTIGOS = 20;

const ARCHIVO = 'vigia.key';
/** `agente.tarea.parte.caduca.código`: 32 cifras de código son 128 bits. */
const TESTIGO = /^(0x[0-9a-f]{40})\.(\d{1,20})\.([ct])\.(\d{10})\.([0-9a-f]{32})$/;

/** La clave de la carpeta, creada la primera vez. Sin disco, una de memoria. */
export function claveDeVigia(dir: string): Buffer {
  const ruta = join(dir, ARCHIVO);
  const leida = (): Buffer | null => {
    try {
      const k = readFileSync(ruta);
      return k.length === 32 ? k : null;
    } catch {
      return null;
    }
  };
  const ya = leida();
  if (ya) return ya;
  const nueva = randomBytes(32);
  try {
    writeFileSync(ruta, nueva, { mode: 0o600 });
  } catch {
    /* sin disco: los testigos valen hasta el próximo reinicio */
  }
  return nueva;
}

export interface Testigo {
  agente: Address;
  taskId: bigint;
  de: ParteDeConversacion;
}

export class Vigia {
  constructor(private readonly clave: Buffer) {}

  private codigo(datos: string): Buffer {
    return createHmac('sha256', this.clave).update(`panal-vigia:${datos}`).digest().subarray(0, 16);
  }

  /** El testigo de `t.de` en esa conversación. */
  dar(t: Testigo, ahoraS = Math.floor(Date.now() / 1000)): string {
    const datos = `${t.agente.toLowerCase()}.${t.taskId}.${t.de === 'cliente' ? 'c' : 't'}.${ahoraS + TESTIGO_DIAS * 86_400}`;
    return `${datos}.${this.codigo(datos).toString('hex')}`;
  }

  /** Para qué vale, o `null` si no es de aquí o ya caducó. */
  leer(testigo: unknown, ahoraS = Math.floor(Date.now() / 1000)): Testigo | null {
    if (typeof testigo !== 'string' || testigo.length > 120) return null;
    const m = TESTIGO.exec(testigo);
    if (!m) return null;
    const datos = testigo.slice(0, testigo.lastIndexOf('.'));
    if (!timingSafeEqual(this.codigo(datos), Buffer.from(m[5]!, 'hex'))) return null;
    if (Number(m[4]) <= ahoraS) return null;
    return { agente: getAddress(m[1]!), taskId: BigInt(m[2]!), de: m[3] === 'c' ? 'cliente' : 'trabajador' };
  }
}

/** La hora del último mensaje de la OTRA parte, o `null` si no ha escrito. */
export function ultimoDeLaOtra(mensajes: readonly { de: ParteDeConversacion; ts: number }[], yo: ParteDeConversacion): number | null {
  for (let i = mensajes.length - 1; i >= 0; i--) if (mensajes[i]!.de !== yo) return mensajes[i]!.ts;
  return null;
}
