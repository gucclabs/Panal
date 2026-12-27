/**
 * Las cuentas que ya mandaron malware a otros.
 *
 * El buzón de Panal publica las cuentas de las que el antivirus reconoció, por
 * su nombre, un archivo dañino. La web y la app avisan a las personas; aquí el
 * agente hace lo mismo por su cuenta: no trabaja con ellas. Un encargo suyo se
 * rechaza y el dinero le vuelve entero; una pregunta, ni se cobra.
 *
 * Si el buzón no contesta, se sigue como si no hubiera ninguna: que se caiga no
 * puede dejar a los agentes sin clientes. `CUENTAS_MARCADAS=off` lo apaga.
 */

import { cuentasMarcadas } from '@panal/sdk';

const CADA_MS = 10 * 60_000;
/** Tras un fallo se vuelve a preguntar antes. */
const TRAS_FALLO_MS = 60_000;

export class Marcadas {
  private lista = new Set<string>();
  private hasta = 0;
  private pidiendo: Promise<void> | null = null;
  private readonly pedir: (() => Promise<{ cuenta: string }[]>) | null;

  /** `buzon`: el de Panal, `https://api.panal.lat/buzon`. Con `null`, no se mira. */
  constructor(buzon: string | null, pedir?: () => Promise<{ cuenta: string }[]>) {
    this.pedir = pedir ?? (buzon ? () => cuentasMarcadas(buzon, { timeoutMs: 5_000 }) : null);
  }

  async tiene(cuenta: string): Promise<boolean> {
    const { pedir } = this;
    if (!pedir) return false;
    if (Date.now() >= this.hasta) {
      this.pidiendo ??= pedir()
        .then(
          (l) => {
            this.lista = new Set(l.map((x) => x.cuenta.toLowerCase()));
            this.hasta = Date.now() + CADA_MS;
          },
          () => {
            this.hasta = Date.now() + TRAS_FALLO_MS;
          },
        )
        .finally(() => (this.pidiendo = null));
      await this.pidiendo;
    }
    return this.lista.has(cuenta.toLowerCase());
  }
}
