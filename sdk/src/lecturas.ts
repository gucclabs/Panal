/**
 * Leer la cadena por encargo de un desconocido, sin que le salga gratis gastarla.
 *
 * Casi todas las rutas llevan el número de una tarea, y para saber de quién es
 * hay que mirarlo en la cadena ANTES de poder comprobar ninguna firma. Cada
 * petición inventada costaba así de una a cuatro lecturas de tu nodo, que suele
 * ser de pago y con un tope al mes. El límite por IP no lo arregla: quien ataca
 * reparte las peticiones entre miles de conexiones.
 *
 * Tres cosas lo dejan en casi nada:
 *
 *   - UN NÚMERO QUE NO EXISTE no se busca. Las tareas van seguidas, así que basta
 *     con saber cuántas hay: una lectura para todos los que pregunten a la vez, y
 *     cada vez más espaciada mientras no aparezca ninguna nueva.
 *   - DE QUIÉN ES una tarea no cambia nunca. Se lee una vez y se recuerda: lo que
 *     puede gastar un desconocido queda en una lectura por tarea que exista.
 *   - LO QUE SÍ CAMBIA —su estado— se lee cada vez, con un tope por tarea y otro
 *     en total. Pasado el tope se contesta con lo último leído, y a un cliente de
 *     verdad le da igual: nadie mira su encargo seis veces por segundo.
 *
 * Este archivo está dos veces, igual: en el SDK, de donde lo cogen los agentes y
 * el MCP, y en `bot/src/lecturas.ts` (el buzón de Panal, que no usa el SDK).
 * `bot/scripts/test-lecturas.ts` comprueba que lo sigan siendo.
 */

/** Las tareas de un contrato: van seguidas desde `primero`. */
export interface Familia {
  nombre: string;
  primero: bigint;
}

interface DepsLecturas<T> {
  leer: (id: bigint) => Promise<T>;
  /** Cuántas tareas tiene ya ese contrato. */
  cuantas: (familia: Familia) => Promise<bigint>;
  /** De qué contrato es un número, o null si de ninguno. */
  familiaDe: (id: bigint) => Familia | null;
  /**
   * Si un número que aún no existe espera a la siguiente lectura del contador
   * (por defecto, sí: a un agente le llega el encargo recién minado). `false` donde
   * solo se consulta: se contesta ya, con lo que se sabe desde hace un momento.
   */
  esperar?: boolean;
  ahora?: () => number;
  dormir?: (ms: number) => Promise<void>;
}

/** Hay demasiadas lecturas pendientes y de esa tarea no se sabe nada todavía. */
export class DemasiadasLecturas extends Error {
  constructor() {
    super('demasiadas lecturas de la cadena a la vez');
    this.name = 'DemasiadasLecturas';
  }
}

const CERO = /^0x0{40}$/;
/** Entre dos lecturas del contador: al principio seguidas; si no aparece nada nuevo, cada vez menos. */
const ENTRE_CUENTAS_MIN = 400;
const ENTRE_CUENTAS_MAX = 5_000;
/** Con el contador más viejo que esto se vuelve a leer también para un número muy lejano. */
const CUENTA_VIEJA = 60_000;
/** Un número tan por encima del contador no puede ser de una tarea recién creada. */
const LEJOS = 1_000n;
/** Cuántos pueden estar esperando al contador. Los demás no esperan: es que no existe. */
const ESPERANDO_MAX = 500;
const RECORDADAS_MAX = 20_000;

/**
 * Un cubo que se llena solo: `deGolpe` de una vez y `porSegundo` después. Para lo
 * que no es una tarea y tampoco puede no tener fin: el permiso de una wallet que
 * solo dice cuál es, si le toca regalo…
 */
export class Cubo {
  private quedan: number;
  private visto: number;
  constructor(
    private readonly deGolpe: number,
    private readonly porSegundo: number,
    private readonly ahora: () => number = Date.now,
  ) {
    this.quedan = deGolpe;
    this.visto = ahora();
  }
  tomar(): boolean {
    const t = this.ahora();
    this.quedan = Math.min(this.deGolpe, this.quedan + ((t - this.visto) / 1000) * this.porSegundo);
    this.visto = t;
    if (this.quedan < 1) return false;
    this.quedan -= 1;
    return true;
  }
  /** Lleno otra vez: se puede olvidar. */
  get lleno(): boolean {
    return this.quedan + ((this.ahora() - this.visto) / 1000) * this.porSegundo >= this.deGolpe;
  }
}

/**
 * Leer algo que cambia por encargo de cualquiera: cada vez, hasta un tope por
 * cosa y otro en total. Pasado el tope, lo último que se leyó.
 */
export class ConTope<T> {
  private readonly ultimas = new Map<string, T>();
  private readonly enVuelo = new Map<string, Promise<T>>();
  private readonly porCosa = new Map<string, Cubo>();

  constructor(
    private readonly total: Cubo,
    private readonly ahora: () => number = Date.now,
    private readonly cada: { deGolpe: number; porSegundo: number } = { deGolpe: 12, porSegundo: 2 },
  ) {}

  async pedir(k: string, leer: () => Promise<T>): Promise<T> {
    // Dos a la vez son la misma lectura.
    const enVuelo = this.enVuelo.get(k);
    if (enVuelo) return enVuelo;
    let suyo = this.porCosa.get(k);
    if (!suyo) {
      if (this.porCosa.size > 2_000) for (const [kk, c] of this.porCosa) if (c.lleno) this.porCosa.delete(kk);
      suyo = new Cubo(this.cada.deGolpe, this.cada.porSegundo, this.ahora);
      this.porCosa.set(k, suyo);
    }
    if (!suyo.tomar() || !this.total.tomar()) {
      const antes = this.ultimas.get(k);
      if (antes !== undefined) return antes;
      throw new DemasiadasLecturas();
    }
    const p = leer()
      .then((t) => {
        // Los más viejos, fuera: un Map recuerda el orden en que entraron.
        this.ultimas.delete(k);
        if (this.ultimas.size >= RECORDADAS_MAX) this.ultimas.delete(this.ultimas.keys().next().value!);
        this.ultimas.set(k, t);
        return t;
      })
      .finally(() => this.enVuelo.delete(k));
    this.enVuelo.set(k, p);
    return p;
  }
}

export class Lecturas<T extends { client: string; worker: string }> {
  private readonly cuentas = new Map<string, { n: bigint; leida: number; espera: number; enVuelo: Promise<void> | null }>();
  private readonly duenos = new Map<string, { client: T['client']; worker: T['worker'] }>();
  private readonly tareas: ConTope<T>;
  private readonly ahora: () => number;
  private readonly dormir: (ms: number) => Promise<void>;
  private esperando = 0;

  constructor(
    private readonly d: DepsLecturas<T>,
    /** El tope en total, para todas las tareas. */
    tope: { deGolpe: number; porSegundo: number } = { deGolpe: 120, porSegundo: 10 },
  ) {
    this.ahora = d.ahora ?? Date.now;
    this.dormir = d.dormir ?? ((ms) => new Promise((ok) => setTimeout(ok, ms)));
    this.tareas = new ConTope(new Cubo(tope.deGolpe, tope.porSegundo, this.ahora), this.ahora);
  }

  /** De quién es la tarea y quién la hace, o null si no existe. No dice cómo está. */
  async duenosDe(id: bigint): Promise<{ client: T['client']; worker: T['worker'] } | null> {
    const k = id.toString();
    const ya = this.duenos.get(k);
    if (ya) return ya;
    if (!(await this.existe(id))) return null;
    const t = await this.fresca(id);
    return CERO.test(t.client) ? null : { client: t.client, worker: t.worker };
  }

  /** La tarea como está ahora. Si se pide demasiado, como estaba la última vez que se leyó. */
  fresca(id: bigint): Promise<T> {
    const k = id.toString();
    return this.tareas.pedir(k, async () => {
      const t = await this.d.leer(id);
      // Sin nadie que la haga todavía —un encargo del tablón antiguo—, puede cambiar.
      if (!CERO.test(t.client) && !CERO.test(t.worker)) {
        if (this.duenos.size >= RECORDADAS_MAX) this.duenos.delete(this.duenos.keys().next().value!);
        this.duenos.set(k, { client: t.client, worker: t.worker });
      }
      return t;
    });
  }

  /**
   * Si hay una tarea con ese número. Una recién creada puede no verse todavía en
   * este nodo, que va un bloque por detrás del que la minó: se mira dos veces.
   */
  async existe(id: bigint): Promise<boolean> {
    const f = this.d.familiaDe(id);
    if (!f || id < f.primero) return false;
    const i = id - f.primero;
    for (let vuelta = 0; ; vuelta++) {
      const c = this.cuentas.get(f.nombre);
      if (c && c.leida > 0) {
        if (i < c.n) return true;
        if (vuelta === 2) return false;
        if (i > c.n + LEJOS && this.ahora() - c.leida < CUENTA_VIEJA) return false;
      } else if (vuelta === 2) return false;
      if (this.esperando >= ESPERANDO_MAX) return false;
      this.esperando++;
      try {
        await this.contar(f);
      } finally {
        this.esperando--;
      }
    }
  }

  /** Cuántas había la última vez que se miró, o null si no se ha mirado todavía. */
  ultimaCuenta(nombre: string): bigint | null {
    const c = this.cuentas.get(nombre);
    return c && c.leida > 0 ? c.n : null;
  }

  /** Vuelve a leer cuántas hay. Todos los que lo piden a la vez esperan a la misma lectura. */
  private contar(f: Familia): Promise<void> {
    let c = this.cuentas.get(f.nombre);
    if (!c) {
      c = { n: 0n, leida: 0, espera: ENTRE_CUENTAS_MIN, enVuelo: null };
      this.cuentas.set(f.nombre, c);
    }
    const cuenta = c;
    // Fuera de lo de abajo a propósito: ahí dentro, salir sin esperar a nada
    // dejaría apuntada para siempre una lectura que ya acabó.
    if (this.d.esperar === false && !cuenta.enVuelo && cuenta.leida > 0 && this.ahora() - cuenta.leida < cuenta.espera) {
      return Promise.resolve();
    }
    cuenta.enVuelo ??= (async () => {
      try {
        const pasado = this.ahora() - cuenta.leida;
        // Un rato tranquilo, y se vuelve a empezar deprisa.
        if (pasado > ENTRE_CUENTAS_MAX * 2) cuenta.espera = ENTRE_CUENTAS_MIN;
        if (pasado < cuenta.espera) await this.dormir(cuenta.espera - pasado);
        const n = await this.d.cuantas(f);
        cuenta.espera = n > cuenta.n ? ENTRE_CUENTAS_MIN : Math.min(cuenta.espera * 2, ENTRE_CUENTAS_MAX);
        cuenta.n = n;
        cuenta.leida = this.ahora();
      } finally {
        cuenta.enVuelo = null;
      }
    })();
    return cuenta.enVuelo;
  }
}
