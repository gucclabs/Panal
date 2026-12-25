/**
 * Lo que la app no deja ver ni sacar desde fuera, comprobado sin teléfono.
 *
 * Parte se prueba de verdad (la limpieza de la caché, con una de mentira) y
 * parte leyendo los archivos de Android, que aquí no se pueden ejecutar: que
 * nadie quite sin querer una línea de las que cierran algo.
 *
 *   - lo compartido no se queda en la caché (`cacheTemporal.ts`, `copia.ts`);
 *   - el FileProvider solo sirve la caché, no el almacenamiento compartido;
 *   - solo HTTPS y solo certificados del sistema (`network_security_config`);
 *   - sin foto en «Recientes», y el plugin del reloj registrado (las esperas
 *     del PIN, en `llavero.test.mjs`);
 *   - lo que Android les cuenta de la app a las demás (`PaginaWebView.java`), y
 *     que ninguna le ponga una ventana encima. Que el sistema lo acepte se mira
 *     en `ProteccionEnElTelefonoTest`;
 *   - la app que se publica sale reducida, y reconoce una copia firmada por otro;
 *   - el permiso para pagar un trato sale de los términos firmados.
 */
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

let bien = 0;
let mal = 0;
const dice = (que, cond) => {
  if (cond) { bien++; console.log('  ✅', que); }
  else { mal++; console.log('  ❌', que); }
};

console.log('\nla caché se limpia');
{
  const ct = await import('../src/lib/cacheTemporal.ts');
  const H = ct.VIDA_EN_CACHE_MS;
  const ahora = 100 * H;
  const deMentira = (carpetas) => {
    const borrados = [];
    return { borrados, listar: async (c) => carpetas[c] ?? [], borrar: async (r) => void borrados.push(r) };
  };
  const cache = deMentira({
    compartir: [String(ahora - 2 * H), String(ahora - 1_000), 'expediente.html', '12abc'],
    grandes: [String(ahora - H - 1), String(ahora)],
  });
  await ct.limpiarLaCache({ nativo: true, cache, ahora });
  dice(
    'se va lo de hace más de una hora y lo que no tiene hora; se queda lo reciente',
    JSON.stringify(cache.borrados) ===
      JSON.stringify([`compartir/${ahora - 2 * H}`, 'compartir/expediente.html', 'compartir/12abc', `grandes/${ahora - H - 1}`]),
  );
  const fuera = deMentira({ compartir: ['1'] });
  await ct.limpiarLaCache({ nativo: false, cache: fuera, ahora });
  dice('fuera de Android no toca nada', fuera.borrados.length === 0);
  let lanzo = false;
  try {
    await ct.limpiarLaCache({ nativo: true, ahora, cache: { listar: async () => ['1'], borrar: async () => { throw new Error('disco'); } } });
  } catch {
    lanzo = true;
  }
  dice('una caché que no se deja limpiar no impide abrir la app', !lanzo);

  const copia = leer('../src/lib/copia.ts');
  dice('lo compartido se escribe en su carpeta de compartir/', (copia.match(/escribirParaCompartir\(/g) ?? []).length === 3);
  dice('ya no se escribe nada suelto en la raíz de la caché', !/path:\s*nombre\s*,/.test(copia));
  dice('la limpieza va al arrancar', /void limpiarLaCache\(\);/.test(leer('../src/main.tsx')));
}

console.log('\nAndroid');
{
  const rutas = leer('../../android/app/src/main/res/xml/file_paths.xml');
  dice('el FileProvider no sirve el almacenamiento compartido', !/<external-path/.test(rutas));
  dice('solo la caché', (rutas.match(/<[a-z-]+-path /g) ?? []).join() === '<cache-path ');

  const manifiesto = leer('../../android/app/src/main/AndroidManifest.xml');
  dice('el manifiesto usa la configuración de red', manifiesto.includes('android:networkSecurityConfig="@xml/network_security_config"'));
  dice('y no pide tráfico en claro', !/usesCleartextTraffic="true"/.test(manifiesto));
  const red = leer('../../android/app/src/main/res/xml/network_security_config.xml');
  dice('sin HTTP', /<base-config cleartextTrafficPermitted="false">/.test(red) && !/cleartextTrafficPermitted="true"/.test(red));
  dice('solo los certificados del sistema, no los que instale el usuario', /<certificates src="system" \/>/.test(red) && !/src="user"/.test(red));

  const actividad = leer('../../android/app/src/main/java/lat/panal/app/MainActivity.java');
  const antesDeArrancar = actividad.slice(0, actividad.indexOf('super.onCreate(savedInstanceState)'));
  dice('el plugin del reloj se registra antes de montar el puente', antesDeArrancar.includes('registerPlugin(Reloj.class);'));
  dice(
    'sin foto en «Recientes» desde Android 13',
    /if \(Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.TIRAMISU\) \{\s*setRecentsScreenshotEnabled\(false\);/.test(actividad),
  );
  dice('la depuración del WebView sigue solo en las de depuración', actividad.includes('WebView.setWebContentsDebuggingEnabled(depurable);'));
  dice(
    'ni en los anteriores: tapada mientras no es la de delante',
    /detras = !conFoco;\s*tapar\(\);/.test(actividad) && /if \(secreto \|\| detras\) \{\s*getWindow\(\)\.addFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\);/.test(actividad),
  );
  dice(
    'sin ventanas de otras apps encima desde Android 12',
    /VERSION_CODES\.S\) \{\s*getWindow\(\)\.setHideOverlayWindows\(true\);/.test(actividad) &&
      manifiesto.includes('android:name="android.permission.HIDE_OVERLAY_WINDOWS"'),
  );
  dice('sus tareas no se mezclan con las de otra app', manifiesto.includes('android:taskAffinity=""'));
  dice('el navegador de dentro no abre archivos del teléfono', actividad.includes('ajustes.setAllowFileAccess(false);'));

  const datos = leer('../../android/app/src/main/res/xml/data_extraction_rules.xml');
  const raices = ['root', 'file', 'database', 'sharedpref', 'external'];
  const fuera = (parte) => {
    const m = datos.match(new RegExp(`<${parte}>([\\s\\S]*?)</${parte}>`));
    return m !== null && !m[1].includes('<include') && raices.every((r) => m[1].includes(`<exclude domain="${r}" path="." />`));
  };
  dice('nada de la app va a la copia de Google', manifiesto.includes('android:allowBackup="false"') && fuera('cloud-backup'));
  dice('ni pasa a otro teléfono al estrenarlo', manifiesto.includes('android:dataExtractionRules="@xml/data_extraction_rules"') && fuera('device-transfer'));

  const pagina = leer('../../android/app/src/main/java/lat/panal/app/PaginaWebView.java');
  dice('la página es la nuestra', leer('../../android/app/src/main/res/layout/capacitor_bridge_layout_main.xml').includes('<lat.panal.app.PaginaWebView'));
  dice('sin autorrelleno', pagina.includes('setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS)'));
  dice('sin captura de contenido', pagina.includes('setImportantForContentCapture(IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS)'));
  dice('solo la leen los lectores de pantalla de verdad', pagina.includes('setAccessibilityDataSensitive(ACCESSIBILITY_DATA_SENSITIVE_YES)'));
  dice('con un secreto, el teclado no aprende', /if \(secreto\) casilla\.imeOptions \|= EditorInfo\.IME_FLAG_NO_PERSONALIZED_LEARNING;/.test(pagina));
  dice('ni el asistente recibe la pantalla', /if \(!secreto\) super\.onProvideVirtualStructure\(estructura\);/.test(pagina));
  for (const [donde, que] of [['../src/componentes/Teclado.tsx', 'el PIN'], ['../src/componentes/HojaImportar.tsx', 'importar'], ['../src/pantallas/Llavero.tsx', 'las doce palabras']]) {
    dice(`${que}: se tapa`, /^ {2}useSinCapturas\(\);/m.test(leer(donde)));
  }

  const gradle = leer('../../android/app/build.gradle');
  const publicada = gradle.slice(gradle.indexOf('        release {\n            minifyEnabled'), gradle.indexOf('        prueba {'));
  dice('la que se publica sale reducida', publicada.includes('minifyEnabled true') && !publicada.includes('debuggable'));
  dice('y se prueba reducida igual', /prueba \{\s*initWith release/.test(gradle) && gradle.includes("testBuildType = 'prueba'"));

  const huella = leer('../../android/app/src/directa/java/lat/panal/app/Original.java').match(/HUELLA = "([0-9A-F]{64})"/)?.[1];
  const publica = leer('../../src/data/descarga.ts').match(/APK_FIRMA_SHA256\s*=\s*['"]([^'"]+)['"]/)?.[1];
  dice('la firma que reconoce como suya es la que publica la web', !!huella && huella === publica?.replace(/:/g, '').toUpperCase());
  const plugins = leer('../../android/app/src/directa/java/lat/panal/app/PluginsDelCanal.java');
  dice('y la mira', plugins.includes('registerPlugin(Original.class)'));
  for (const p of ['../src/pantallas/Bienvenida.tsx', '../src/componentes/HojaImportar.tsx']) dice(`el aviso de copia está en ${p.split('/').pop()}`, leer(p).includes('<AvisoCopia'));

  const reloj = leer('../../android/app/src/main/java/lat/panal/app/Reloj.java');
  dice('el reloj es el del arranque, no la hora del teléfono', reloj.includes('SystemClock.elapsedRealtime()') && !reloj.includes('currentTimeMillis'));
}

console.log('\nel permiso para pagar un trato');
{
  const trato = leer('../src/pantallas/Trato.tsx');
  const i = trato.indexOf("if (ll.functionName === 'createTask')");
  const bloque = trato.slice(i, trato.indexOf('return writeContractAsync', i));
  dice('sale de los términos firmados', bloque.includes('importeDeTrato(acordada.terminos)') && bloque.includes('monedaEn(cadena, acordada.terminos.moneda)'));
  dice('a quien cobra según el trato', bloque.includes('worker: cobra,'));
  dice('y no de lo que se va a mandar', !bloque.includes('ll.args'));
}

console.log(`\n${bien} bien, ${mal} mal\n`);
process.exit(mal ? 1 : 0);
