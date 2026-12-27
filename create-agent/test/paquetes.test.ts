/**
 * De dónde vienen los paquetes de npm de un agente, y el `.npmrc` que lleva.
 *
 *   npx tsx test/paquetes.test.ts
 *
 * HERMÉTICO: ni red ni npm. Solo carpetas de mentira en un temporal.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { admiteEspera, conPrograma, npmrc } from '../src/npmrc.js';
import { revisarCodigo, revisarPaquetes } from '../template/src/doctor.js';
import { leerPaquetes, sinProgramas } from '../template/src/paquetes.js';

let failures = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`✅ ${label}${detail ? `: ${detail}` : ''}`);
  else {
    failures += 1;
    console.error(`❌ ${label}${detail ? `: ${detail}` : ''}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${label.replace(/[\r\n:,]/g, ' ')}::${detail.replace(/\r?\n/g, ' ').slice(0, 600) || 'falló'}`);
  }
}

const npm = 'https://registry.npmjs.org';
const HUELLA = 'sha512-AAAA';
const lock = (packages: Record<string, unknown>): string => JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'mi-agente' }, ...packages } });
const bueno = {
  'node_modules/viem': { version: '2.58.14', resolved: `${npm}/viem/-/viem-2.58.14.tgz`, integrity: HUELLA },
  'node_modules/@panal/sdk': { version: '0.48.0', resolved: `${npm}/@panal/sdk/-/sdk-0.48.0.tgz`, integrity: HUELLA },
  // Dentro de otro, y con ámbito.
  'node_modules/viem/node_modules/@noble/curves': { version: '1.9.1', resolved: `${npm}/@noble/curves/-/curves-1.9.1.tgz`, integrity: HUELLA },
  // Un alias: se instala con un nombre y es otro.
  'node_modules/esbuild': { version: '0.28.2', resolved: `${npm}/esbuild/-/esbuild-0.28.2.tgz`, integrity: HUELLA, hasInstallScript: true },
  'node_modules/mio': { name: 'el-de-verdad', version: '1.0.0', resolved: `${npm}/el-de-verdad/-/el-de-verdad-1.0.0.tgz`, integrity: HUELLA },
};
const con = (extra: Record<string, unknown>, npmrc = ''): string[] => leerPaquetes(lock({ ...bueno, ...extra }), npmrc).deFuera;

const raiz = mkdtempSync(join(tmpdir(), 'panal-paquetes-'));
try {
  console.log('── de dónde viene cada uno ──');
  const r = leerPaquetes(lock(bueno));
  check('los de siempre pasan', r.deFuera.length === 0 && r.cuantos === 5, r.deFuera.join('; '));
  check('dice cuáles traen programa', r.conPrograma.join() === 'esbuild');
  const malos: [string, Record<string, unknown>][] = [
    ['otro servidor', { version: '1.0.0', resolved: 'https://registry.npmjs.org.malo.example/x/-/x-1.0.0.tgz', integrity: HUELLA }],
    ['otro paquete del mismo registro', { version: '1.0.0', resolved: `${npm}/x-pro/-/x-pro-1.0.0.tgz`, integrity: HUELLA }],
    ['otra versión', { version: '1.0.0', resolved: `${npm}/x/-/x-0.9.9.tgz`, integrity: HUELLA }],
    ['sin cifrar', { version: '1.0.0', resolved: 'http://registry.npmjs.org/x/-/x-1.0.0.tgz', integrity: HUELLA }],
    ['un repositorio de git', { version: '1.0.0', resolved: 'git+ssh://git@github.com/uno/x.git#0123456789abcdef' }],
    ['un archivo de este disco', { version: '1.0.0', resolved: 'file:../x.tgz', integrity: HUELLA }],
    ['con usuario en la dirección', { version: '1.0.0', resolved: 'https://registry.npmjs.org@malo.example/x/-/x-1.0.0.tgz', integrity: HUELLA }],
    ['sin huella', { version: '1.0.0', resolved: `${npm}/x/-/x-1.0.0.tgz` }],
  ];
  for (const [que, p] of malos) check(`se ve: ${que}`, con({ 'node_modules/x': p }).length === 1, con({ 'node_modules/x': p }).join());
  check('sin «resolved» se pide al registro: pasa', con({ 'node_modules/x': { version: '1.0.0' } }).length === 0);
  check('una carpeta enlazada del propio proyecto pasa', con({ 'node_modules/x': { resolved: 'packages/x', link: true }, 'packages/x': { version: '1.0.0' } }).length === 0);
  const deEmpresa = { 'node_modules/@mia/x': { version: '1.0.0', resolved: 'https://npm.miempresa.com/@mia/x/-/x-1.0.0.tgz', integrity: HUELLA } };
  check('uno de tu empresa, si lo dice tu .npmrc', con(deEmpresa).length === 1 && con(deEmpresa, '@mia:registry=https://npm.miempresa.com/\n').length === 0);
  check('un comentario del .npmrc no cuenta', con(deEmpresa, '# @mia:registry=https://npm.miempresa.com/\n').length === 1);
  let viejo = '';
  try {
    leerPaquetes('{"lockfileVersion":1,"dependencies":{}}');
  } catch (err) {
    viejo = (err as Error).message;
  }
  check('uno de un npm muy viejo se dice', viejo.includes('npm install'), viejo);

  console.log('\n── el .npmrc ──');
  const espera = (agente: string) => /^min-release-age=7$/m.test(npmrc(agente)) && /^min-release-age-exclude\[\]=@panal\/sdk$/m.test(npmrc(agente));
  check('no ejecuta nada al instalar', ['npm/10.9.9', 'npm/11.4.0', 'npm/12.2.3', ''].every((a) => sinProgramas(npmrc(a))));
  check('la espera de 7 días, donde npm la entiende entera', espera('npm/11.17.0 node/v24') && espera('npm/12.2.3 node/v26') && espera('npm/10.9.9 node/v22'));
  check('y comentada donde rompería o avisaría sin parar', !espera('npm/11.12.1 node/v24') && !espera('npm/11.4.0 node/v24') && !espera(''));
  check('admiteEspera no se lía con otros programas', !admiteEspera('pnpm/11.20.0 npm/? node/v24') && !admiteEspera(undefined));
  check('uno comentado no vale', !sinProgramas('# ignore-scripts=true\n') && !sinProgramas('ignore-scripts=false\n'));

  console.log('\n── doctor ──');
  const proyecto = (nombre: string, archivos: Record<string, string>): string => {
    const dir = join(raiz, nombre);
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const [ruta, texto] of Object.entries(archivos)) writeFileSync(join(dir, ruta), texto);
    return dir;
  };
  const alDia = proyecto('al-dia', { 'package-lock.json': lock(bueno), '.npmrc': npmrc('npm/11.17.0') });
  check('todo en su sitio', revisarPaquetes(alDia)?.estado === 'ok', revisarPaquetes(alDia)?.detalle);
  check('sin package-lock.json', revisarPaquetes(proyecto('sin-lock', {}))?.detalle?.includes('package-lock.json') === true);
  const sinRc = revisarPaquetes(proyecto('sin-npmrc', { 'package-lock.json': lock(bueno) }));
  check('sin .npmrc dice quién ejecuta algo', sinRc?.estado === 'aviso' && sinRc.detalle?.includes('esbuild') === true, sinRc?.detalle);
  const cambiado = revisarPaquetes(proyecto('cambiado', { 'package-lock.json': lock({ ...bueno, 'node_modules/x': malos[0]![1] }), '.npmrc': 'ignore-scripts=true\n' }));
  check('un paquete cambiado', cambiado?.estado === 'aviso' && cambiado.detalle?.includes('malo.example') === true, cambiado?.detalle);
  check('un package-lock.json roto no tumba al doctor', revisarPaquetes(proyecto('roto', { 'package-lock.json': '{' }))?.estado === 'aviso');

  const mio = process.getuid?.();
  if (mio !== undefined) {
    const codigo = proyecto('codigo', { 'src/firmante.ts': '' });
    check('el agente es dueño del código: se avisa', mio === 0 || revisarCodigo(mio, codigo)?.estado === 'aviso');
    check('el código es de otro: bien', revisarCodigo(mio + 4321, codigo)?.estado === 'ok');
    check('sin saber quién es, no se dice nada', revisarCodigo(null, codigo) === null);
  }

  console.log('\n── en un agente ya hecho ──');
  check('los que quizá no vayan sin su programa', conPrograma(proyecto('con-sharp', { 'package-lock.json': lock({ ...bueno, 'node_modules/canvas': { hasInstallScript: true } }) }))?.join() === 'canvas');
  check('sin package-lock.json no se sabe', conPrograma(proyecto('nada', {})) === null);

  console.log('\n── como lo usa deploy/instalar.sh ──');
  const PAQUETES = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'template', 'src', 'paquetes.ts');
  const corre = (carpeta: string): { codigo: number; error: string } => {
    try {
      execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', PAQUETES, carpeta], { stdio: 'pipe' });
      return { codigo: 0, error: '' };
    } catch (err) {
      const e = err as { status: number; stderr: Buffer };
      return { codigo: e.status, error: e.stderr.toString() };
    }
  };
  check('sale con 0 si está bien', corre(alDia).codigo === 0);
  const mal = corre(join(raiz, 'cambiado'));
  check('y con 1, diciendo cuál, si no', mal.codigo === 1 && mal.error.includes('malo.example'), mal.error.trim());
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log('');
if (failures === 0) console.log('✅ Cada paquete, de su sitio y sin ejecutar nada al instalarse');
else {
  console.error(`❌ ${failures} comprobación(es) fallaron`);
  process.exitCode = 1;
}
