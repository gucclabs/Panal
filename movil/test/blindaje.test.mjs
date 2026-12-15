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
 *   - sin foto en «Recientes» desde Android 13, y el plugin del reloj
 *     registrado (las esperas del PIN, en `llavero.test.mjs`);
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
