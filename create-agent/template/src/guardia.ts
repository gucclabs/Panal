/**
 * La guardia: cuándo este agente deja de aceptar trabajo, y el cebo.
 *
 * EL CEBO. Con el firmante aparte, la `AGENT_PRIVATE_KEY` que se ve en el `.env`
 * no es la de la wallet del agente: es la de otra que no usa nadie. Quien robe
 * el `.env` se la lleva, y lo primero que hace un ladrón con una clave es usarla.
 * Aquí se mira cuántas transacciones ha firmado esa wallet. Si firma una, alguien
 * tiene el `.env`, y no hay otra explicación: sin la clave, ese número no sube.
 * Funciona mejor con algo de dinero dentro (1 MON basta): de una wallet vacía
 * pocos se molestan en sacar nada.
 *
 * LA PAUSA. Entra en pausa si se mueve el cebo, si la clave de la wallet
 * intenta salir en una entrega (`secretos.ts`) o si el propio firmante se para
 * porque le pidieron algo que ningún agente pide. En pausa no acepta encargos ni
 * preguntas nuevas; lo ya entregado se puede bajar y lo cobrado sigue yendo a su
 * dueño. No se levanta sola ni al reiniciar: la quita el dueño, después de mirar
 * qué pasó (`npm run firmante -- seguir`; sin firmante, borrando `data/pausa.json`).
 *
 * El firmante lleva su propia cuenta de la pausa, donde este proceso no puede
 * tocarla: quien controle el agente no puede quitarla.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Address } from 'viem';
import type { Firmante } from './cuenta.js';

export interface DepsGuardia {
  firmante: Pick<Firmante, 'estado' | 'pausar'> | null;
  /** La wallet cebo, si la hay. */
  cebo: Address | null;
  /** Dónde se mira si ha firmado algo: su número de transacciones en cada cadena. */
  cadenas: { nombre: string; firmadas: (de: Address) => Promise<number> }[];
  dataDir: string;
  avisar: (texto: string) => Promise<void>;
}

const mensajeDe = (err: unknown): string => (err instanceof Error ? err.message.split('\n')[0]! : String(err));

/** Vueltas seguidas sin que conteste el firmante antes de dejar de aceptar trabajo. */
const VUELTAS_SIN_FIRMANTE = 3;
const CADA_MS = 30_000;

export class Guardia {
  /** Por qué no se acepta trabajo nuevo, o `null`. */
  enPausa: string | null = null;
  private readonly deps: DepsGuardia;
  private sinFirmante = 0;
  private vuelta = 0;
  /** Una pausa que el firmante todavía no tiene apuntada, porque no contestaba. */
  private porApuntar: string | null = null;

  constructor(deps: DepsGuardia) {
    this.deps = deps;
    // Lo que se sabe ya al arrancar, sin esperar a la primera vuelta.
    if (!deps.firmante) this.enPausa = this.guardada();
  }

  private get archivo(): string {
    return join(this.deps.dataDir, 'pausa.json');
  }

  /** La pausa de un agente sin firmante: en su disco, para que un reinicio no la quite. */
  private guardada(): string | null {
    if (!existsSync(this.archivo)) return null;
    try {
      const { por } = JSON.parse(readFileSync(this.archivo, 'utf8')) as { por?: unknown };
      return typeof por === 'string' && por ? por : 'sin motivo apuntado';
    } catch {
      return `${this.archivo} no se puede leer`;
    }
  }

  private get comoSeguir(): string {
    return this.deps.firmante ? '«npm run firmante -- seguir»' : `borrar ${this.archivo}`;
  }

  /** Lo para hasta que lo diga su dueño, y se lo dice. Nunca lanza. */
  async pausar(por: string): Promise<void> {
    const yaEstaba = this.enPausa !== null;
    this.enPausa ??= por;
    this.porApuntar = por;
    await this.apuntar();
    if (yaEstaba) return;
    await this.deps.avisar(
      `EN PAUSA: ${por}. No acepta trabajo nuevo. Cambia todas las claves del .env (la del modelo, la del nodo) y mira qué hay en el servidor antes de reanudarlo con ${this.comoSeguir}.`,
    );
  }

  /** Deja la pausa donde un reinicio no la quite. Si no se puede, se vuelve a intentar en la próxima vuelta. */
  private async apuntar(): Promise<void> {
    if (!this.porApuntar) return;
    try {
      if (this.deps.firmante) await this.deps.firmante.pausar(this.porApuntar);
      else if (!existsSync(this.archivo)) writeFileSync(this.archivo, JSON.stringify({ desde: Date.now(), por: this.porApuntar }), { encoding: 'utf8', mode: 0o600 });
      this.porApuntar = null;
    } catch (err) {
      console.error(`[guardia] no se pudo dejar apuntada la pausa: ${mensajeDe(err)}`);
    }
  }

  private async mirarFirmante(firmante: Pick<Firmante, 'estado'>): Promise<void> {
    let por: string | null;
    try {
      por = (await firmante.estado()).pausa?.por ?? null;
      this.sinFirmante = 0;
    } catch (err) {
      // Un reinicio del firmante son unos segundos: se espera antes de parar.
      if (++this.sinFirmante < VUELTAS_SIN_FIRMANTE) return;
      por = `no se puede firmar nada: ${mensajeDe(err)}`;
    }
    const antes = this.enPausa;
    this.enPausa = por;
    if (por && !antes) await this.deps.avisar(`EN PAUSA: ${por}. No acepta trabajo nuevo hasta que lo reanudes con ${this.comoSeguir}.`);
    if (!por && antes) console.log('[guardia] en marcha otra vez.');
  }

  private async mirarCebo(cebo: Address): Promise<void> {
    const ruta = join(this.deps.dataDir, 'cebo.json');
    let visto: { cebo: string; firmadas: Record<string, number> } = { cebo, firmadas: {} };
    try {
      const leido = JSON.parse(readFileSync(ruta, 'utf8')) as typeof visto;
      if (leido.cebo === cebo && typeof leido.firmadas === 'object') visto = leido;
    } catch {
      // La primera vez no hay nada apuntado.
    }
    for (const { nombre, firmadas } of this.deps.cadenas) {
      let ahora: number;
      try {
        ahora = await firmadas(cebo);
      } catch {
        continue; // El nodo no contesta: a la próxima vuelta.
      }
      const antes = visto.firmadas[nombre];
      if (antes !== undefined) {
        if (ahora <= antes) continue;
        // Parar un agente es serio: que no sea por un nodo que contestó una vez cualquier cosa.
        const otraVez = await firmadas(cebo).catch(() => 0);
        if (otraVez <= antes) continue;
      }
      visto.firmadas[nombre] = ahora;
      writeFileSync(ruta, JSON.stringify(visto), { encoding: 'utf8', mode: 0o600 });
      if (antes === undefined && ahora > 0) console.warn(`[guardia] la wallet cebo ya había firmado ${ahora} vez/veces en ${nombre}: se vigila desde ahí. Mejor una nueva.`);
      if (antes !== undefined) {
        await this.pausar(`se ha movido la wallet cebo (${cebo}) en ${nombre}: alguien tiene el .env de este agente`);
        return;
      }
    }
  }

  /** Una vuelta. Nunca lanza. */
  async repasar(): Promise<void> {
    const { firmante, cebo } = this.deps;
    try {
      await this.apuntar();
      if (this.porApuntar) return;
      if (firmante) await this.mirarFirmante(firmante);
      else this.enPausa = this.guardada();
      // La cadena, una de cada dos: con un minuto basta, y son peticiones al nodo.
      if (cebo && this.vuelta++ % 2 === 0) await this.mirarCebo(cebo);
    } catch (err) {
      console.error(`[guardia] ${mensajeDe(err)}`);
    }
  }

  arrancar(cadaMs = CADA_MS): () => void {
    let enMarcha = false;
    const ronda = async (): Promise<void> => {
      if (enMarcha) return;
      enMarcha = true;
      await this.repasar();
      enMarcha = false;
    };
    void ronda();
    const reloj = setInterval(() => void ronda(), cadaMs);
    reloj.unref();
    return () => clearInterval(reloj);
  }
}
