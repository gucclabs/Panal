/**
 * Los avisos del teléfono. LOCALES, no push.
 *
 * La decisión, y por qué: un push de verdad obligaría al indexador a guardar
 * dirección ↔ teléfono, o sea a inventarle cuentas a un protocolo que no las
 * tiene. Aquí el teléfono mira sus propias tareas y levanta él mismo el aviso;
 * nadie fuera del aparato sabe qué dirección eres.
 *
 * El precio, dicho: la entrega puede tardar en avisar lo que tarde el próximo
 * repaso. La cuenta atrás no —esa se programa como alarma exacta en cuanto se
 * conoce la entrega, porque el plazo de 3 días ya está decidido.
 *
 * NINGÚN aviso mueve dinero: cada movimiento necesita una firma y desde una
 * notificación no se puede firmar. Por eso las acciones son «ver» y «revisar».
 *
 * QUÉ PUEDE DECIR UN AVISO. El número del encargo, el importe y el plazo: lo
 * que hace falta para saber que hay que abrir la app. El TEXTO DEL ENCARGO,
 * nunca. Una notificación sale de la app: se ve en la pantalla de bloqueo, se
 * queda en el historial de notificaciones de Android, llega al reloj y la lee
 * cualquier app con acceso a las notificaciones. Y ese texto puede ir cifrado
 * en la cadena precisamente para que no lo lea nadie más que el agente.
 *
 * El plugin ya marca cada aviso como privado (`VISIBILITY_PRIVATE`, y el canal
 * no lo pisa): si el teléfono tiene puesto «ocultar contenido sensible», en la
 * pantalla de bloqueo sale solo «Panal». Eso depende de un ajuste que decide
 * cada persona; lo de arriba no.
 *
 * Sin el plugin nativo (en el navegador, o si no está instalado) esto no falla:
 * no hace nada. La app tiene que funcionar igual.
 */
import { Capacitor } from '@capacitor/core';
import { ponerPreferenciaDeAviso, preferenciasDeAvisos } from '@/lib/campanaGuardada';
import { CLASES_DE_AVISO } from '@/lib/campana';

export interface Aviso {
  id: number;
  titulo: string;
  cuerpo: string;
  /** A dónde lleva al tocarlo. */
  ruta: string;
  /** Epoch ms; si va, se programa para entonces en vez de ahora. */
  cuando?: number;
}

interface Oyente {
  remove: () => Promise<void>;
}

interface PluginAvisos {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  schedule(opciones: { notifications: unknown[] }): Promise<unknown>;
  getPending(): Promise<{ notifications: { id: number }[] }>;
  cancel(opciones: { notifications: { id: number }[] }): Promise<void>;
  /** Pedido al puente a pelo devuelve el oyente YA, no una promesa: ver `dejarDeOir`. */
  addListener(evento: string, f: (e: unknown) => void): Oyente | Promise<Oyente>;
}

/**
 * El plugin, si existe.
 *
 * Se busca en el puente en vez de importarse para que `movil/` no dependa de
 * `@capacitor/local-notifications` en el navegador ni en el build de la web.
 */
function plugin(): PluginAvisos | null {
  const cap = (globalThis as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
  const p = cap?.Plugins?.LocalNotifications;
  return (p as PluginAvisos | undefined) ?? null;
}

export function hayAvisos(): boolean {
  return plugin() !== null;
}

const APAGADOS = 'panal:avisos-apagados:v1';

/**
 * Si la persona quiere que suenen los de su dinero.
 *
 * Encendidos por defecto: los motivos por los que salta un aviso son todos
 * dinero que se pierde si nadie mira —un plazo que vence, un pago que se
 * aprueba solo, una disputa—, así que apagarlos tiene que ser una decisión,
 * no un descuido. Se decide en «Qué avisos quieres», con las demás clases.
 */
export function avisosEncendidos(): boolean {
  return preferenciasDeAvisos().dinero;
}

/**
 * Hasta la 2.69 había un solo interruptor, en el menú. A quien lo tenía apagado
 * no le puede empezar a sonar nada al actualizar: se le apagan todas las clases.
 */
export function heredarElInterruptor(): void {
  try {
    if (localStorage.getItem(APAGADOS) !== 'si') return;
    for (const c of CLASES_DE_AVISO) ponerPreferenciaDeAviso(c, false);
    localStorage.removeItem(APAGADOS);
  } catch {
    /* sin disco no había nada guardado */
  }
}

/** Si Android deja sonar a Panal. `sin` es que no hay quien avise: un navegador. */
export async function permisoDeAvisos(): Promise<'si' | 'no' | 'sin'> {
  const p = plugin();
  if (!p) return 'sin';
  try {
    return (await p.checkPermissions()).display === 'granted' ? 'si' : 'no';
  } catch {
    return 'no';
  }
}

export async function pedirPermiso(): Promise<boolean> {
  const p = plugin();
  if (!p) return false;
  try {
    const actual = await p.checkPermissions();
    if (actual.display === 'granted') return true;
    const pedido = await p.requestPermissions();
    return pedido.display === 'granted';
  } catch {
    return false;
  }
}

/**
 * Suelta un oyente, venga como venga.
 *
 * El puente de Android devuelve `{ remove }` tal cual; el mismo plugin pedido con
 * `registerPlugin` devuelve una promesa. Esto corre al cambiar de pantalla, dentro
 * de React: si aquí salta un error, React quita la app entera y queda el fondo
 * vacío. Por eso todo va dentro de la promesa, también leer `remove`.
 */
export function dejarDeOir(oyente: Oyente | Promise<Oyente>): void {
  void Promise.resolve(oyente)
    .then((o) => o.remove())
    .catch(() => {});
}

/**
 * Lo que se toca en la persiana. El plugin guarda el toque hasta que alguien
 * escuche, así que sirve también si el aviso abrió la app desde cero.
 */
export function alTocarUnAviso(f: (ruta: unknown) => void): () => void {
  const p = plugin();
  if (!p) return () => {};
  const oyente = p.addListener('localNotificationActionPerformed', (e) => {
    f((e as { notification?: { extra?: { ruta?: unknown } } } | null)?.notification?.extra?.ruta);
  });
  return () => dejarDeOir(oyente);
}

/** El canal de Android de cada clase. Los crea `Vigia.java`, con su nombre en el idioma puesto. */
export const CANAL_DEL_DINERO = 'panal-dinero';

export async function programar(avisos: Aviso[]): Promise<void> {
  const p = plugin();
  if (!p || avisos.length === 0) return;
  // Sin el vigía no hay canal, y Android descarta lo que va a uno que no existe.
  const canal = Capacitor.isPluginAvailable('Vigia') ? { channelId: CANAL_DEL_DINERO } : {};
  try {
    await p.schedule({
      notifications: avisos.map((a) => ({
        id: a.id,
        title: a.titulo,
        body: a.cuerpo,
        extra: { ruta: a.ruta },
        ...canal,
        ...(a.cuando && a.cuando > Date.now() ? { schedule: { at: new Date(a.cuando) } } : {}),
      })),
    });
  } catch {
    // Un aviso que no se puede programar no puede romper la pantalla.
  }
}

/**
 * Las cuentas atrás puestas en el teléfono que ya no esperan a nadie.
 *
 * La alarma de «quedan 6 h para que se apruebe solo» se deja puesta al entregarse
 * el encargo, y suena horas o días después pase lo que pase entre medias. Si se
 * aprueba, se disputa o se libera antes, hay que quitarla: si no, avisa de que
 * se va a liberar un pago que ya se liberó.
 *
 * Solo mira los encargos que están en la lista. Uno que no está puede ser de
 * otra wallet del llavero, o que la lista haya llegado a medias.
 */
export function alarmasDeMas(pendientes: readonly number[], tareas: readonly { id: string; esperaRevision: boolean }[]): number[] {
  const puestas = new Set(pendientes);
  return tareas.filter((t) => !t.esperaRevision).map((t) => idDe(t.id, 'cuenta-atras')).filter((id) => puestas.has(id));
}

export async function quitarAlarmas(tareas: readonly { id: string; esperaRevision: boolean }[]): Promise<void> {
  const p = plugin();
  if (!p) return;
  try {
    const { notifications } = await p.getPending();
    const sobran = alarmasDeMas(notifications.map((n) => n.id), tareas);
    if (sobran.length) await p.cancel({ notifications: sobran.map((id) => ({ id })) });
  } catch {
    // Como al programarlas: esto no puede romper la pantalla.
  }
}

/**
 * Un id estable por tarea y motivo: reprogramar el mismo aviso lo REEMPLAZA
 * en vez de duplicarlo. Sin esto, cada repaso deja otra copia en la persiana.
 */
export function idDe(taskId: string, motivo: Motivo): number {
  const base = Number(taskId) || 0;
  return (base * 10 + MOTIVOS[motivo]) % 2_147_483_647;
}

/**
 * Los motivos, y su hueco en el id.
 *
 * Los tres primeros son del CLIENTE —le entregaron, se le acaba el plazo para
 * revisar, venció sin entrega—; los demás son del DUEÑO de un agente: le ha
 * entrado un encargo, su agente no ha entregado, le han disputado, tiene dinero
 * sin cobrar.
 *
 * Van en la misma tabla y no en dos porque el hueco tiene que ser único: si el
 * aviso de «te entregaron el #54» y el de «tu agente no ha entregado el #54»
 * compartieran número, uno reemplazaría al otro en la persiana y el dueño se
 * quedaría sin enterarse. Esa es exactamente la clase de fallo que estas
 * pantallas existen para evitar.
 */
export type Motivo =
  | 'entrega'
  | 'cuenta-atras'
  | 'plazo'
  | 'encargo-nuevo'
  | 'sin-entregar'
  | 'disputa'
  | 'sin-cobrar';

const MOTIVOS: Record<Motivo, number> = {
  entrega: 0,
  'cuenta-atras': 1,
  plazo: 2,
  'sin-entregar': 3,
  disputa: 4,
  'sin-cobrar': 5,
  // El hueco 6 y no el 3: los números ya emitidos no se pueden reordenar sin
  // que un aviso viejo de la persiana pase a llamarse como otro.
  'encargo-nuevo': 6,
};
