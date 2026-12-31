/**
 * El vigía: los avisos con la app cerrada (`Vigia*.java`).
 *
 * Con la app abierta decide `src/lib/campana.ts`; cerrada no hay JavaScript, y
 * las mismas reglas están escritas otra vez en Java. Dos copias se separan sin
 * que nadie lo note: un encargo que la campana cuenta y el teléfono no. Aquí se
 * compila `VigiaLogica.java` —que no usa nada de Android a propósito— y se
 * comparan las dos con todas las combinaciones de estado, cierre y parte.
 *
 * Hace falta un JDK. En el CI está siempre, y sin él la prueba falla; en una
 * máquina que no lo tenga se dice y se sigue con lo demás.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.__VITE_ENV__ = { VITE_CHAIN: 'mainnet' };
globalThis.localStorage = {
  _d: new Map(),
  getItem(k) { return this._d.has(k) ? this._d.get(k) : null; },
  setItem(k, v) { this._d.set(k, String(v)); },
  removeItem(k) { this._d.delete(k); },
};

const { avisosDeAnuncios, avisosDeEncargos, leerEncargosDelIndice } = await import('@/lib/campana.ts');
const { leerAnuncios } = await import('@/lib/anuncios.ts');
const { etiquetaTarea } = await import('@/lib/escrow.ts');
const { idDe } = await import('../src/lib/avisos.ts');
const { rellenar, rutaDe, rutaDeAviso, traductor } = await import('../src/lib/campana.ts');
const { configDelVigia } = await import('../src/lib/configDelVigia.ts');

let bien = 0;
let mal = 0;
const dice = (que, ok, detalle = '') => {
  console.log(`  ${ok ? '✅' : '❌'} ${que}${ok || !detalle ? '' : `: ${detalle}`}`);
  ok ? bien++ : mal++;
};

const aqui = path.dirname(fileURLToPath(import.meta.url));
const JAVA = path.resolve(aqui, '../../android/app/src/main/java/lat/panal/app');
const DIA = 86_400_000;
const AHORA = Date.parse('2026-12-25T15:00:00Z');
const S = AHORA / 1000;
const YO = `0x${'a'.repeat(40)}`;
const OTRA = `0x${'1'.repeat(40)}`;

/* ── las mismas reglas ──────────────────────────────────────────────────── */

const ESTADOS = ['open', 'delivered', 'disputed', 'completed', 'cancelled'];
const CIERRES = [null, 'Approved', 'Timeout', 'Mutual', 'Arbitrated', 'AutoArbitrated', 'DisputeExpired', 'Rejected', 'Expired', 'Cancelled', 'OtraCosa'];
const casos = [];
let n = 1_000_000_000;
for (const estado of ESTADOS)
  for (const cierre of CIERRES)
    for (const paga of [true, false])
      for (const aceptado of [null, S - 1800])
        casos.push({
          paga,
          crudo: { taskId: String(n++), client: paga ? YO : OTRA, worker: paga ? OTRA : YO, amount: '35000000', coin: 'USDC', status: estado, cierre, createdTs: S - 7200, updatedTs: S - 3600, acceptedTs: aceptado, cadena: 'monad' },
        });

const horas = [null, AHORA - 9 * DIA, AHORA - 2 * DIA, AHORA - DIA, AHORA - DIA / 2, AHORA - 1000, AHORA, AHORA + 1000, AHORA + DIA / 2, AHORA + DIA, AHORA + 9 * DIA];
const anuncios = [];
for (const publicado of horas.filter((x) => x !== null))
  for (const desde of horas)
    for (const hasta of horas) if (desde === null || hasta === null || desde < hasta) anuncios.push({ id: `a${anuncios.length}`, clase: 'evento', publicado, desde, hasta });

const DE_MENSAJES = ['cliente', 'trabajador'].map((rol) => ({ tipo: 'mensaje', rol, encargo: '1000000027', otra: OTRA }));
const NUMEROS = ['7', '999999999', '1000000000', '1000000027', '1999999999', '2000000000', '2000000004', '2999999999'];
const DE_AVISO = [['entregado', 'entrega'], ['disputa', 'disputa'], ['cobrado', 'sin-cobrar'], ['encargo', 'encargo-nuevo']];
// La alarma de «quedan 6 h» sobra en cuanto el encargo deja de esperar revisión; con un estado que no se conoce, se queda.
const ESTADOS_DE_LA_ALARMA = [['open', false], ['delivered', false], ['completed', true], ['cancelled', true], ['disputed', true], ['', false], ['otro', false]];
const PLANTILLAS = ['Te encargaron un trabajo de {{importe}}', '{{quien}} · {{n}}{{n}}', 'sin huecos', 'uno {{que}} falta', 'roto {{n', '{{n}}'];
const DATOS = { importe: '35 $PANAL', quien: 'A\\b$1', n: '#1 · V3' };

const lineas = [
  ...casos.map((c) => ['motivo', c.paga, c.crudo.status, c.crudo.cierre ?? '', c.crudo.acceptedTs !== null]),
  ...casos.map((c) => ['ruta', c.paga, c.crudo.status, c.crudo.cierre ?? '', c.crudo.acceptedTs !== null, c.crudo.taskId]),
  ['mensaje', true, '1000000027'],
  ['mensaje', false, '1000000027'],
  ...anuncios.map((a) => ['anuncio', a.id, a.publicado, a.desde ?? '', a.hasta ?? '', AHORA]),
  ...NUMEROS.map((x) => ['numero', x]),
  ...NUMEROS.flatMap((x) => [...DE_AVISO.map(([m]) => m), 'aceptado', 'resuelta', 'liberado'].map((m) => ['aviso', x, m])),
  ...PLANTILLAS.map((p) => ['rellenar', p, DATOS.importe, DATOS.quien, DATOS.n]),
  ['importe', '35000000', 6, 'USDC', 'es-ES'],
  ['importe', '400000', 6, 'USDC', 'es-ES'],
  ['importe', '1234567800000000000000', 18, 'MON', 'en-US'],
  ['importe', '1', 18, 'ETH', 'en-US'],
  // De noche solo suena lo que no puede esperar, y lo de hace una semana no suena.
  ...NUMEROS.map((x) => ['cuenta-atras', x]),
  ...ESTADOS_DE_LA_ALARMA.map(([estado]) => ['sobra', estado]),
  ...[['dinero', 0, 3], ['mensajes', 0, 3], ['eventos', 0, 3], ['eventos', 0, 8], ['panal', 0, 22], ['recompensas', 0, 21], ['dinero', 6, 12], ['dinero', -1, 12]].map(([c, dias, h]) => ['toca', c, AHORA - dias * DIA, AHORA, h]),
];
const PROGRAMA = `package lat.panal.app;
import java.io.*; import java.nio.charset.StandardCharsets; import java.util.*;
public class Prueba {
  static Long h(String s) { return s.isEmpty() ? null : Long.valueOf(s); }
  public static void main(String[] a) throws Exception {
    BufferedReader r = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    PrintStream o = new PrintStream(System.out, true, "UTF-8");
    for (String l; (l = r.readLine()) != null;) {
      String[] p = l.split("\\t", -1);
      switch (p[0]) {
        case "motivo": o.println(VigiaLogica.motivo(p[1].equals("true"), p[2], p[3], p[4].equals("true"))); break;
        case "ruta": { String m = VigiaLogica.motivo(p[1].equals("true"), p[2], p[3], p[4].equals("true")); o.println(m == null ? "null" : VigiaLogica.ruta(p[1].equals("true"), m, p[5], "${YO}")); break; }
        case "mensaje": o.println(VigiaLogica.rutaDeMensaje(p[1].equals("true"), p[2], "${YO}")); break;
        case "anuncio": { VigiaLogica.DeAnuncio x = VigiaLogica.anuncio(p[1], Long.parseLong(p[2]), h(p[3]), h(p[4]), Long.parseLong(p[5])); o.println(x == null ? "null" : x.id + " " + x.cuando + " " + x.ultimoDia); break; }
        case "numero": o.println(VigiaLogica.numero(Long.parseLong(p[1]))); break;
        case "aviso": o.println(VigiaLogica.numeroDeAviso(Long.parseLong(p[1]), p[2])); break;
        case "rellenar": { Map<String, String> d = new HashMap<>(); d.put("importe", p[2]); d.put("quien", p[3]); d.put("n", p[4]); o.println(VigiaLogica.rellenar(p[1], d)); break; }
        case "importe": o.println(VigiaLogica.importe(p[1], Integer.parseInt(p[2]), p[3], Locale.forLanguageTag(p[4]))); break;
        case "cuenta-atras": o.println(VigiaLogica.numeroDeCuentaAtras(Long.parseLong(p[1]))); break;
        case "sobra": o.println(VigiaLogica.sobraLaCuentaAtras(p[1])); break;
        case "toca": o.println(VigiaLogica.toca(p[1], Long.parseLong(p[2]), Long.parseLong(p[3]), Integer.parseInt(p[4]))); break;
      }
    }
  }
}
`;

function enJava() {
  const bin = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin/') : '';
  if (spawnSync(`${bin}javac`, ['-version']).status !== 0) return null;
  const dir = mkdtempSync(path.join(tmpdir(), 'panal-vigia-'));
  try {
    writeFileSync(path.join(dir, 'Prueba.java'), PROGRAMA);
    const c = spawnSync(`${bin}javac`, ['-encoding', 'UTF-8', '-d', dir, path.join(JAVA, 'VigiaLogica.java'), path.join(dir, 'Prueba.java')], { encoding: 'utf8' });
    if (c.status !== 0) throw new Error(c.stderr);
    const r = spawnSync(`${bin}java`, ['-cp', dir, 'lat.panal.app.Prueba'], { input: lineas.map((l) => l.join('\t')).join('\n'), encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trimEnd().split('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log('\nel teléfono y la campana cuentan lo mismo');
const java = enJava();
if (!java) {
  if (process.env.CI) dice('hay un JDK para comprobarlo', false);
  else console.log('  ⏭️  sin JDK en esta máquina: esta parte la comprueba el CI');
} else {
  let i = 0;
  const toma = (cuantos) => java.slice(i, (i += cuantos));
  dice('contesta a todo', java.length === lineas.length, `${java.length} de ${lineas.length}`);

  const motivos = casos.map((c) => avisosDeEncargos(leerEncargosDelIndice({ tasks: [c.crudo] }), YO)[0]?.motivo ?? 'null');
  const deJava = toma(casos.length);
  const malos = casos.filter((_, k) => motivos[k] !== deJava[k]);
  dice(`los ${casos.length} encargos, con el mismo motivo`, malos.length === 0, JSON.stringify(malos[0]));
  dice('y salen los diez motivos', new Set(motivos).size === 11, [...new Set(motivos)].join());

  const rutas = casos.map((c) => {
    const a = avisosDeEncargos(leerEncargosDelIndice({ tasks: [c.crudo] }), YO)[0];
    return a ? rutaDe(a, YO) : 'null';
  });
  const rutasDeJava = toma(casos.length);
  const otra = casos.findIndex((_, k) => rutas[k] !== rutasDeJava[k]);
  dice('y tocarlos lleva al mismo sitio', otra < 0, `${rutas[otra]} / ${rutasDeJava[otra]}`);
  dice('un mensaje abre su conversación, igual en los dos', toma(2).join() === DE_MENSAJES.map((a) => rutaDe(a, YO)).join());

  const enTs = anuncios.map((a) => {
    const x = avisosDeAnuncios([a], AHORA)[0];
    return x ? `${x.id} ${x.cuando} ${x.motivo === 'acaba'}` : 'null';
  });
  const enJ = toma(anuncios.length);
  const otro = anuncios.findIndex((_, k) => enTs[k] !== enJ[k]);
  dice(`los ${anuncios.length} anuncios, el mismo aviso a la misma hora`, otro < 0, `${JSON.stringify(anuncios[otro])} ${enTs[otro]} / ${enJ[otro]}`);
  dice('con alguno del último día', enTs.some((x) => x.endsWith('true')));

  dice('el número del encargo se escribe igual', toma(NUMEROS.length).join() === NUMEROS.map((x) => etiquetaTarea(BigInt(x))).join());

  const ids = NUMEROS.map(() => toma(DE_AVISO.length + 3).map(Number));
  dice('el aviso lleva el mismo número que con la app abierta', NUMEROS.every((x, k) => DE_AVISO.every(([, m], j) => ids[k][j] === idDe(x, m))));
  dice('y ninguno pisa los recordatorios de plazo', NUMEROS.every((x, k) => ['cuenta-atras', 'plazo', 'sin-entregar'].every((m) => !ids[k].includes(idDe(x, m)))));

  dice('las frases se rellenan igual', toma(PLANTILLAS.length).join('|') === PLANTILLAS.map((p) => rellenar(p, DATOS)).join('|'));
  dice('los importes, en el idioma de la persona', toma(4).join('|').replaceAll('\u00a0', ' ') === '35 USDC|0,4 USDC|1,234.5678 MON|0 ETH');
  dice('la alarma que quita es la que puso la app', toma(NUMEROS.length).join() === NUMEROS.map((x) => idDe(x, 'cuenta-atras')).join());
  dice('y solo la de lo que ya no espera revisión', toma(ESTADOS_DE_LA_ALARMA.length).join() === ESTADOS_DE_LA_ALARMA.map(([, si]) => si).join());
  dice('de noche solo suena el dinero y los mensajes; lo viejo y lo futuro, nunca', toma(8).join() === 'true,true,false,true,false,true,false,false');
}

/* ── lo que se le deja escrito ──────────────────────────────────────────── */

console.log('\nlo que se le deja preparado');
const { es } = await import('../src/i18n/es.ts');
const { en } = await import('../src/i18n/en.ts');
const { pt } = await import('../src/i18n/pt.ts');
const { zh } = await import('../src/i18n/zh.ts');
const encargos = leerEncargosDelIndice({ tasks: casos.filter((c) => c.paga).slice(0, 8).map((c) => c.crudo) });
const config = (T, etiqueta, mas = {}) =>
  JSON.parse(
    configDelVigia(
      {
        yo: YO, dependeDeMi: false, cerrada: true, sinPagos: false, idioma: 'es', etiqueta, encargos,
        preferencias: { dinero: true, mensajes: true, eventos: true, recompensas: true, panal: false },
        conversaciones: [{ encargo: '1000000001', testigo: 'x.c.123', visto: 5, otra: OTRA }],
        regalos: [{ agente: OTRA, nombre: 'Sitebo', encargo: '1000000002', desde: AHORA, hasta: AHORA + 7 * DIA, dias: 7, porDia: 10 }],
        regaloDe: () => null, nombreDe: () => 'Sitebo', ...mas,
      },
      T,
      traductor(T),
    ),
  );
const c = config(es, 'es-ES');
const LOS_QUE_RELLENA = new Set(['n', 'quien', 'importe', 'dias', 'porDia', 'dia']);
for (const [nombre, T, etiqueta] of [['es', es, 'es-ES'], ['en', en, 'en-US'], ['pt', pt, 'pt-BR'], ['zh', zh, 'zh-CN']]) {
  const x = config(T, etiqueta);
  const frases = Object.values(x.textos).flatMap((v) => (typeof v === 'string' ? [v] : [v.t, v.x]));
  const huecos = frases.flatMap((f) => [...f.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]));
  dice(`${nombre}: ninguna frase falta ni pide un dato que el teléfono no tiene`, frases.every((f) => typeof f === 'string' && f) && huecos.every((h) => LOS_QUE_RELLENA.has(h)), huecos.join());
  dice(`${nombre}: cada clase tiene su nombre en los ajustes de Android`, Object.keys(x.canales).length === 5 && Object.values(x.canales).every(Boolean));
}
dice('el final del chat de regalo va ya escrito, dos días antes', c.pendientes.length === 1 && c.pendientes[0].cuando === AHORA + 5 * DIA && c.pendientes[0].t.includes('Sitebo'));
dice('en la app de Play, ni eventos ni regalos', (() => { const p = config(es, 'es-ES', { sinPagos: true }).clases; return !p.eventos && !p.recompensas && p.dinero; })());

/* ── a dónde llevan ─────────────────────────────────────────────────────── */

console.log('\nun aviso solo lleva a una pantalla de la app');
const pase = readFileSync(path.join(JAVA, 'VigiaPase.java'), 'utf8');
dice('las que usa el teléfono valen todas', [`/expediente/1000000027`, `/panel/${YO}`, `/guardia/${YO}`, `/chat/${OTRA}`, '/mi-panel', '/novedades#anuncios'].every((r) => rutaDeAviso(r) === r));
const deCampana = casos.flatMap((x) => avisosDeEncargos(leerEncargosDelIndice({ tasks: [x.crudo] }), YO)).concat(DE_MENSAJES).map((a) => rutaDe(a, YO));
dice('y las de la campana', deCampana.length > 2 && deCampana.every((r) => rutaDeAviso(r) === r));
// «Ver la entrega» y «Leer el mensaje» acababan en la web: `abrirEnlace` saca
// fuera lo que no reconoce, y a un aviso le toca siempre `navegar`.
const novedades = readFileSync(path.resolve(aqui, '../src/pantallas/Novedades.tsx'), 'utf8');
dice('y en la app solo un anuncio puede abrir la web', /tipo === 'anuncio' \? abrirEnlace\(a\.anuncio\.enlace, navegar\) : navegar\(rutaDe\(a, address\)\)/.test(novedades));
dice(
  'lo que se viene a ver va en la ruta',
  rutaDeAviso('/expediente/7?ver=entrega') !== null && rutaDeAviso(`/panel/${YO}?encargo=7&ver=conversacion`) !== null,
);
dice('un trato, por su número', rutaDeAviso(`/trato/${'0f'.repeat(16)}`) !== null);
dice(
  'nada más: ni otra web, ni una pantalla que firme, ni un trozo de más',
  ['https://malo.example', '//malo.example', 'javascript:alert(1)', '/contratar/1', '/enviar', `/chat/${OTRA}/../x`, '/expediente/1?x=1', '/expediente/1?ver=pagar', `/panel/${YO}?encargo=x`, `/panel/${YO}?encargo=1&ver=entrega`, `/guardia/${YO}?encargo=1`, '/novedades#x', '', null, 7, {}].every((x) => rutaDeAviso(x) === null),
);
const direcciones = [...pase.matchAll(/"(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
dice('y solo pregunta a Panal, por https', direcciones.length === 2 && direcciones.every((u) => /^https:\/\/(api\.)?panal\.lat(\/|$)/.test(u)), direcciones.join());

/* ── que nunca cierre la app ────────────────────────────────────────────── */

console.log('\nsi el vigía falla, la app sigue abierta');
const manifiesto = readFileSync(path.resolve(JAVA, '../../../../AndroidManifest.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const permiso = (p) => manifiesto.includes(`<uses-permission android:name="android.permission.${p}" />`);
const trabajo = readFileSync(path.join(JAVA, 'VigiaTrabajo.java'), 'utf8');
// Sin el permiso, Android lanza al programar el trabajo: desde la 14, también el de la red.
for (const [pide, hace] of [['setRequiredNetworkType', 'ACCESS_NETWORK_STATE'], ['setPersisted(true)', 'RECEIVE_BOOT_COMPLETED']])
  dice(`${pide} lleva su permiso, ${hace}`, !trabajo.includes(pide) || permiso(hace));
// Capacitor cierra la app con cualquier excepción que salga de un plugin.
const plugin = readFileSync(path.join(JAVA, 'Vigia.java'), 'utf8');
const metodos = [...plugin.matchAll(/@PluginMethod\s+public void (\w+)\(PluginCall call\) \{([\s\S]*?)\n {4}\}/g)];
const sueltos = metodos.filter(([, , cuerpo]) => !/^\s*(Context c = getContext\(\);\s*)?(\/\/[^\n]*\s*)*sinCerrar\(call,/.test(cuerpo)).map(([, m]) => m);
dice('todo lo que llama la página va protegido', metodos.length === plugin.split('@PluginMethod').length - 1 && metodos.length > 0 && !sueltos.length, sueltos.join());

/* ── el archivo que va dentro ───────────────────────────────────────────── */

const dentro = leerAnuncios(JSON.parse(readFileSync(path.resolve(aqui, '../../public/anuncios.json'), 'utf8')));
dice('los anuncios de dentro se leen', dentro.length > 0);

console.log(`\n${bien} bien, ${mal} mal\n`);
process.exit(mal ? 1 : 0);
