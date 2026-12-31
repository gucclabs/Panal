/**
 * Los ids de los avisos, que es lo único suyo que se puede romper en silencio.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * POR QUÉ IMPORTA UN NÚMERO
 *
 * Android identifica cada notificación por un entero. Programar dos veces el
 * mismo id no deja dos avisos: el segundo REEMPLAZA al primero en la persiana.
 * Eso es justo lo que se quiere cuando se reprograma el mismo aviso —si no,
 * cada repaso dejaría otra copia—, y es un fallo grave cuando dos avisos
 * distintos caen en el mismo número: uno de los dos deja de existir y nadie
 * ve un error en ninguna parte.
 *
 * El caso que esto vigila es concreto. `idDe` mezcla el número del encargo con
 * el hueco del motivo (`base * 10 + hueco`), así que hay exactamente diez
 * huecos y los motivos ya van por siete. Añadir el octavo sin pensarlo, o
 * reordenar los que ya se emitieron, hace que el aviso de «te entregaron el
 * #54» y el de «tu agente no ha entregado el #54» compartan número — y el
 * dueño se queda sin enterarse de lo suyo.
 * ───────────────────────────────────────────────────────────────────────────
 */
globalThis.__VITE_ENV__ = { VITE_CHAIN: 'mainnet' };

const { alarmasDeMas, idDe, quitarAlarmas } = await import('../src/lib/avisos.ts');

let bien = 0;
let mal = 0;
const dice = (nombre, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${nombre}`);
  ok ? bien++ : mal++;
};

/** Los siete motivos que hoy se programan. */
const MOTIVOS = [
  'entrega',
  'cuenta-atras',
  'plazo',
  'sin-entregar',
  'disputa',
  'sin-cobrar',
  'encargo-nuevo',
];

console.log('\ndos avisos distintos del mismo encargo no se pisan');
{
  const ids = MOTIVOS.map((m) => idDe('54', m));
  dice('los siete motivos dan siete ids', new Set(ids).size === MOTIVOS.length);
  dice(
    'y ninguno cabe fuera del entero de Android',
    ids.every((n) => Number.isInteger(n) && n >= 0 && n < 2_147_483_647),
  );
}

console.log('\nel mismo aviso, dos veces, es el mismo aviso');
{
  dice('reprogramarlo reemplaza', idDe('54', 'entrega') === idDe('54', 'entrega'));
  dice('y no depende de cuándo se pregunte', idDe('7', 'disputa') === idDe('7', 'disputa'));
}

console.log('\ny dos encargos distintos tampoco se pisan');
{
  dice('#54 y #55, mismo motivo', idDe('54', 'entrega') !== idDe('55', 'entrega'));
  dice(
    'ni cruzados: #5 con un motivo y #54 con otro',
    new Set(['5', '54', '540'].flatMap((id) => MOTIVOS.map((m) => idDe(id, m)))).size ===
      3 * MOTIVOS.length,
  );
}

console.log('\ny lo que no es un número no rompe nada');
{
  dice('un id vacío da un aviso válido', Number.isInteger(idDe('', 'entrega')));
  dice('y uno con letras también', Number.isInteger(idDe('no-es-un-id', 'plazo')));
}

/*
 * Y lo que dicen. El texto del encargo no sale en un aviso: se vería en la
 * pantalla de bloqueo, en el historial de Android y en el reloj, y puede ir
 * cifrado para que no lo lea nadie más (ver «QUÉ PUEDE DECIR UN AVISO» en
 * src/lib/avisos.ts). Los avisos se arman en usarAvisos.ts; el texto guardado
 * se lee con `getTaskBrief`. Si vuelve a aparecer allí, es para ponerlo en uno.
 */
console.log('\nel texto del encargo no sale en un aviso');
{
  const { readFileSync } = await import('node:fs');
  const fuente = readFileSync(new URL('../src/lib/usarAvisos.ts', import.meta.url), 'utf8');
  dice('usarAvisos.ts no lee el texto guardado del encargo', !/getTaskBrief|taskBriefs/.test(fuente));
  dice('y el aviso de entrega lleva el texto fijo', /cuerpo: T\.avisos\.entregaCuerpo,/.test(fuente));
}

/*
 * Soltar el oyente de los toques, contra el puente DE VERDAD: el archivo que
 * Capacitor mete en la página. Devuelve `{ remove }` y no una promesa, y corre al
 * cambiar de pantalla: con un `.then` ahí, el primer cambio (el de «/» a los chats)
 * dejaba la app vacía. Un puente inventado para la prueba no lo habría visto.
 */
console.log('\nsoltar el oyente de los avisos no rompe la pantalla');
{
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const { alTocarUnAviso, dejarDeOir } = await import('../src/lib/avisos.ts');
  const pedidos = [];
  const pagina = vm.createContext({
    androidBridge: { postMessage: (s) => pedidos.push(JSON.parse(s)) },
    console: { debug() {}, log() {}, warn() {}, error() {} },
    // Lo justo de un navegador para que el puente arranque.
    document: {},
    Document: class { get cookie() { return ''; } set cookie(_) {} },
    XMLHttpRequest: class { open() {} send() {} setRequestHeader() {} getAllResponseHeaders() {} getResponseHeader() {} abort() {} },
    fetch() {},
    addEventListener() {},
    setTimeout,
    URL,
  });
  vm.runInContext('window = globalThis', pagina);
  vm.runInContext(
    readFileSync(new URL('../../node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js', import.meta.url), 'utf8'),
    pagina,
  );
  const antes = globalThis.Capacitor;
  globalThis.Capacitor = {
    // Como lo escribe `JSExport.getPluginJS` en la página.
    Plugins: { LocalNotifications: { addListener: (evento, f) => pagina.Capacitor.addListener('LocalNotifications', evento, f) } },
  };
  const hechos = () => pedidos.map((x) => x.methodName);
  let lanzo = false;
  try {
    const dejar = alTocarUnAviso(() => {});
    dice('se apunta en el puente de Android', hechos().includes('addListener'));
    dejar();
  } catch {
    lanzo = true;
  }
  dice('soltarlo no lanza nada', !lanzo);
  await new Promise((r) => setTimeout(r, 10));
  dice('y el puente recibe que se ha soltado', hechos().includes('removeListener'));

  let raros = 0;
  for (const o of [undefined, null, {}, Promise.reject(new Error('sin plugin')), Promise.resolve({ remove: async () => { throw new Error('no estaba'); } })]) {
    try {
      dejarDeOir(o);
    } catch {
      raros++;
    }
  }
  dice('ni aunque el puente devuelva otra cosa', raros === 0);
  await new Promise((r) => setTimeout(r, 10));
  globalThis.Capacitor = antes;
}

console.log('\nla cuenta atrás de un encargo que ya se cerró se quita');
{
  // Con números de los tres sitios: el escrow de antes, el de Monad y el de Base.
  const [viejo, monad, base] = ['54', '1000000021', '2000000003'];
  const cuenta = (id) => idDe(id, 'cuenta-atras');
  const puestas = [cuenta(viejo), cuenta(monad), cuenta(base), idDe(monad, 'entrega'), 77];
  const t = (id, esperaRevision) => ({ id, esperaRevision });
  dice('la del ya cerrado, y solo esa', alarmasDeMas(puestas, [t(monad, false), t(viejo, true)]).join() === String(cuenta(monad)));
  dice('la del que sigue esperando revisión se queda', alarmasDeMas(puestas, [t(viejo, true), t(monad, true), t(base, true)]).length === 0);
  dice('un encargo que no está en la lista no se toca', alarmasDeMas(puestas, []).length === 0);
  dice('y no se pide quitar una que no está puesta', alarmasDeMas([], [t(monad, false)]).length === 0);

  const antes = globalThis.Capacitor;
  const pedido = [];
  const con = (extra) => {
    globalThis.Capacitor = { Plugins: { LocalNotifications: { getPending: async () => ({ notifications: puestas.map((id) => ({ id })) }), cancel: async (o) => void pedido.push(o), ...extra } } };
  };
  con({});
  await quitarAlarmas([t(monad, false), t(viejo, true), t(base, false)]);
  dice('al plugin se le pide con su forma', JSON.stringify(pedido) === JSON.stringify([{ notifications: [{ id: cuenta(monad) }, { id: cuenta(base) }] }]));
  pedido.length = 0;
  await quitarAlarmas([t(viejo, true)]);
  dice('sin nada que quitar no se le pide nada', pedido.length === 0);
  let lanzo = false;
  con({ getPending: async () => { throw new Error('no'); } });
  await quitarAlarmas([t(monad, false)]).catch(() => (lanzo = true));
  globalThis.Capacitor = { Plugins: {} };
  await quitarAlarmas([t(monad, false)]).catch(() => (lanzo = true));
  dice('y si el teléfono falla, la app sigue', !lanzo);
  globalThis.Capacitor = antes;
}

console.log(`\n${bien} bien · ${mal} mal\n`);
process.exit(mal === 0 ? 0 : 1);
