/**
 * Comprueba el bucket de R2 de producción con las credenciales de `bot/.env`,
 * sin tocar la cadena: que el token puede empezar, terminar, leer y borrar una
 * subida, y que el CORS del bucket deja a panal.lat subir (leyendo la ETag) y
 * bajar con Range. Sube una prueba de 64 KB bajo `prueba/` y la borra al final.
 *
 * Uso, en la máquina del buzón: cd bot && pnpm exec tsx scripts/probar-r2.ts
 * No enseña ninguna clave. Sale con 0 si todo está bien.
 */
import 'dotenv/config';
import { almacenR2, configR2DelEntorno } from '../src/r2';

const ORIGEN = 'https://panal.lat';
let fallos = 0;
const dice = (que: string, ok: boolean, detalle = '') => {
  console.log(`${ok ? '✅' : '❌'} ${que}${!ok && detalle ? ` — ${detalle}` : ''}`);
  if (!ok) fallos++;
};
const deja = (h: string | null) => h === ORIGEN || h === '*';

async function main(): Promise<number> {
  const cfg = configR2DelEntorno();
  if (!cfg) {
    console.log('❌ Faltan R2_ACCOUNT_ID, R2_ACCESS_KEY_ID o R2_SECRET_ACCESS_KEY en bot/.env');
    return 1;
  }
  console.log(`Bucket: ${cfg.bucket}\n`);
  const r2 = almacenR2(cfg);
  const clave = `prueba/${Date.now()}.bin`;
  const bytes = crypto.getRandomValues(new Uint8Array(64 * 1024));
  let subida = '';
  let completada = false;
  try {
    subida = await r2.crearSubida(clave);
    dice('el token puede empezar una subida', Boolean(subida));
    const url = r2.urlDeParte(clave, subida, 1, bytes.length, 600);
    const pre = await fetch(url, {
      method: 'OPTIONS',
      headers: { Origin: ORIGEN, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' },
    });
    dice('CORS: panal.lat puede subir', pre.ok && deja(pre.headers.get('access-control-allow-origin')), `${pre.status} ${pre.headers.get('access-control-allow-origin') ?? 'sin cabecera'}`);
    const put = await fetch(url, { method: 'PUT', body: bytes, headers: { Origin: ORIGEN } });
    const etag = put.headers.get('etag');
    dice('sube una parte con la URL firmada', put.ok && Boolean(etag), `${put.status} ${await put.text().catch(() => '')}`.slice(0, 200));
    dice('CORS: el navegador puede leer la ETag', /etag/i.test(put.headers.get('access-control-expose-headers') ?? ''), put.headers.get('access-control-expose-headers') ?? 'sin Access-Control-Expose-Headers');
    await r2.completar(clave, subida, [{ n: 1, etag: etag ?? '' }]);
    completada = true;
    dice('termina la subida y el objeto mide lo que tiene que medir', (await r2.tamano(clave)) === bytes.length);
    const principio = await r2.leerPrincipio(clave, 16);
    dice('el buzón puede leerlo de vuelta', principio.length === 16 && principio.every((b, i) => b === bytes[i]));
    const descarga = r2.urlDeDescarga(clave, 600);
    const pre2 = await fetch(descarga, {
      method: 'OPTIONS',
      headers: { Origin: ORIGEN, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range' },
    });
    dice('CORS: panal.lat puede bajar con Range', pre2.ok && deja(pre2.headers.get('access-control-allow-origin')), `${pre2.status} ${pre2.headers.get('access-control-allow-origin') ?? 'sin cabecera'}`);
    const get = await fetch(descarga, { headers: { Origin: ORIGEN, Range: 'bytes=0-99' } });
    const trozo = new Uint8Array(await get.arrayBuffer());
    dice('baja un trozo con la URL firmada', get.status === 206 && trozo.length === 100 && trozo.every((b, i) => b === bytes[i]), `${get.status}`);
  } catch (err) {
    dice('sin errores', false, err instanceof Error ? err.message : String(err));
  } finally {
    if (subida && !completada) await r2.abortar(clave, subida).catch(() => undefined);
    await r2.borrar(clave).catch(() => undefined);
    dice('borra lo de la prueba', (await r2.tamano(clave).catch(() => -1)) === null);
  }
  console.log(fallos === 0 ? '\nR2 está listo.' : `\n${fallos} fallo(s).`);
  return fallos === 0 ? 0 : 1;
}

main().then((c) => process.exit(c), (err) => {
  console.error(err);
  process.exit(1);
});
