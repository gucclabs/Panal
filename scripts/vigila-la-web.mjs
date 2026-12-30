/**
 * ¿Lo que sirve panal.lat es lo que hay en el repositorio?
 *
 *     node scripts/vigila-la-web.mjs huellas <dist> > huellas.json
 *     node scripts/vigila-la-web.mjs mirar huellas.json [https://panal.lat]
 *
 * A varias webs de criptomonedas les han cambiado la página sin tocar su código:
 * entran en la cuenta del dominio o en la del alojamiento y sirven otra, igual
 * por fuera, que pide firmar un pago. En el repositorio no se nota nada.
 *
 * La compilación de Panal sale igual byte a byte en cualquier máquina, así que
 * basta con repetirla y comparar. Se miran cuatro cosas: los archivos que el
 * navegador ejecuta o lee, las cabeceras que lo protegen, quién lleva el dominio
 * y que la app que se descarga sea la última que hay en GitHub.
 *
 * Lo corre `.github/workflows/vigilante.yml`. Sin dependencias, para que no haga
 * falta instalar nada cuando no hay nada nuevo que compilar.
 */

import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Lo que se ejecuta o decide algo. Las fotos y los dibujos, no. */
const SE_MIRA = /\.(js|css|json|svg|txt)$|^\/\.well-known\//;
/** Pantallas de la app de una sola página: todas son el mismo `index.html`. */
const PANTALLAS = ['/', '/mercado', '/tratos', '/dashboard', '/app'];
/** Un trato cualquiera: todos son el mismo archivo. Este no existe. */
const UN_TRATO = `/trato/${'0'.repeat(32)}`;
const SEGURIDAD = '/.well-known/security.txt';

/** Quién lleva el dominio. Cambiarlos es lo primero que hace quien se lo queda. */
export const NOMBRES = ['aaden.ns.cloudflare.com', 'nia.ns.cloudflare.com'];
const DOMINIO = 'panal.lat';
const DESCARGA = 'https://panalandroid.panal.lat';
const ULTIMA = 'https://api.github.com/repos/gucclabs/Panal/releases/latest';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** `security.txt` lleva la fecha del día en que se compiló: esa línea no cuenta. */
const huella = (ruta, bytes) => sha256(ruta === SEGURIDAD ? bytes.toString('utf8').replace(/^Expires:.*$/m, '') : bytes);

/** Las cabeceras que `_headers` pone en todas las páginas. */
export function cabecerasDe(texto) {
  const salida = {};
  let dentro = false;
  for (const linea of texto.split('\n')) {
    if (!linea.trim() || linea.startsWith('#')) continue;
    if (/^\S/.test(linea)) dentro = linea.trim() === '/*';
    else if (dentro) {
      const i = linea.indexOf(':');
      salida[linea.slice(0, i).trim().toLowerCase()] = linea.slice(i + 1).trim();
    }
  }
  return salida;
}

/** Lo que tiene que servir la web, sacado de una compilación. */
export function huellasDe(dist) {
  const archivos = {};
  for (const e of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const ruta = '/' + join(e.parentPath, e.name).slice(join(dist).length).split('\\').join('/').replace(/^\/+/, '');
    if (SE_MIRA.test(ruta)) archivos[ruta] = huella(ruta, readFileSync(join(e.parentPath, e.name)));
  }
  const pagina = sha256(readFileSync(join(dist, 'index.html')));
  for (const p of PANTALLAS) archivos[p] = pagina;
  // La de los tratos es otra (vite.config.ts), y en ella se firma y se paga. Una
  // versión de antes no la trae: en un PR esto mira `main`, que puede ir por detrás.
  const trato = join(dist, 'vista-previa', 'trato.html');
  if (existsSync(trato)) archivos[UN_TRATO] = sha256(readFileSync(trato));
  return { archivos, cabeceras: cabecerasDe(readFileSync(join(dist, '_headers'), 'utf8')) };
}

async function trae(url, cabeceras = {}) {
  const r = await fetch(url, { redirect: 'manual', cache: 'no-store', headers: cabeceras, signal: AbortSignal.timeout(30_000) });
  return { estado: r.status, cabeceras: r.headers, cuerpo: Buffer.from(await r.arrayBuffer()) };
}

/** Lo que no cuadra entre lo compilado y lo que llega. Vacío es que todo está bien. */
export async function mirarWeb({ archivos, cabeceras }, base) {
  const males = [];
  const cola = Object.entries(archivos);
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let x = cola.pop(); x; x = cola.pop()) {
        const [ruta, esperada] = x;
        try {
          const r = await trae(base + ruta);
          if (r.estado !== 200) males.push(`${ruta}: contesta ${r.estado}`);
          else if (huella(ruta, r.cuerpo) !== esperada) males.push(`${ruta}: no es el archivo del repositorio`);
          if (ruta === '/')
            for (const [nombre, valor] of Object.entries(cabeceras))
              if (r.cabeceras.get(nombre) !== valor) males.push(`la cabecera ${nombre} no es la del repositorio`);
        } catch (e) {
          males.push(`${ruta}: no contesta (${e.name})`);
        }
      }
    }),
  );
  return males.sort();
}

export async function mirarDominio(resolver = (d) => dns.resolveNs(d)) {
  try {
    const nombres = (await resolver(DOMINIO)).map((n) => n.toLowerCase()).sort();
    return nombres.join() === NOMBRES.join() ? [] : [`el dominio lo llevan otros servidores: ${nombres.join(', ')}`];
  } catch (e) {
    return [`no se sabe quién lleva el dominio (${e.code ?? e.name})`];
  }
}

/** La app que se descarga, la que dice su ficha y la última de GitHub: la misma. */
export async function mirarApp(descarga = DESCARGA, ultima = ULTIMA) {
  try {
    const llave = process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {};
    const [apk, ficha, release] = await Promise.all([trae(`${descarga}/panal.apk`), trae(`${descarga}/ultima.json`), trae(ultima, { 'user-agent': 'panal-vigilante', ...llave })]);
    const enGitHub = JSON.parse(release.cuerpo).assets.filter((a) => a.name.endsWith('.apk')).map((a) => a.digest);
    const esta = `sha256:${sha256(apk.cuerpo)}`;
    const males = [];
    if (enGitHub.length !== 1 || enGitHub[0] !== esta) males.push('la app que se descarga no es la última de GitHub');
    if (`sha256:${JSON.parse(ficha.cuerpo).sha256}` !== esta) males.push('la app que se descarga no es la que dice su ficha');
    return males;
  } catch (e) {
    return [`no se ha podido mirar la app que se descarga (${e.name})`];
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , orden, donde, base = `https://${DOMINIO}`] = process.argv;
  if (orden === 'huellas') {
    process.stdout.write(JSON.stringify(huellasDe(donde)));
  } else if (orden === 'mirar') {
    const lista = JSON.parse(readFileSync(donde, 'utf8'));
    // Al fusionar, Cloudflare tarda unos minutos en servir lo nuevo; y al publicar
    // la app, la release sale un momento antes que la descarga.
    const intentos = Number(process.env.INTENTOS ?? 6);
    const espera = Number(process.env.ESPERA ?? 240) * 1000;
    let males = [];
    for (let i = 1; i <= intentos; i++) {
      males = (await Promise.all([mirarWeb(lista, base), mirarDominio(), mirarApp()])).flat();
      if (males.length === 0) {
        console.log(`Bien: ${Object.keys(lista.archivos).length} archivos, las cabeceras, el dominio y la app son los del repositorio.`);
        process.exit(0);
      }
      console.log(`Intento ${i} de ${intentos}: ${males.length} cosas no cuadran.\n${males.slice(0, 20).join('\n')}`);
      if (i < intentos) await new Promise((ok) => setTimeout(ok, espera));
    }
    console.log(
      `::error title=panal.lat no sirve lo que hay en GitHub::${males.slice(0, 8).join('%0A')}%0A` +
        'Si acaba de fallar un despliegue de Cloudflare, es la versión de antes: arréglalo y ya. Si no hay explicación, cuenta con que alguien ha entrado: no firmes nada en la web, y desde otro equipo cambia la contraseña y cierra las sesiones de Cloudflare y del registrador del dominio.',
    );
    process.exit(1);
  } else {
    console.error('uso: vigila-la-web.mjs huellas <dist> | mirar <huellas.json> [web]');
    process.exit(2);
  }
}
