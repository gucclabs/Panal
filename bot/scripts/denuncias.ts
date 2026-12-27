/**
 * Panal — mirar las denuncias que el antivirus no pudo confirmar.
 *
 *   npx tsx scripts/denuncias.ts                         las pendientes y las cuentas marcadas
 *   npx tsx scripts/denuncias.ts cerrar <id>             ya está mirada, y no era nada
 *   npx tsx scripts/denuncias.ts marcar <cuenta> <por qué>   se esconde del mercado y se avisa
 *   npx tsx scripts/denuncias.ts desmarcar <cuenta>      fue un error: vuelve a salir
 *
 * Con el usuario del buzón y con el buzón en marcha: lee los cambios solo. Marcar
 * no suspende a nadie ni toca su dinero; suspender lo firma la multisig.
 */
import { loadConfig } from '../src/config.js';
import { Denuncias, resumen } from '../src/denuncias.js';

const [que = 'ver', cual = '', ...resto] = process.argv.slice(2);
const dir = process.env.BUZON_DIR_DENUNCIAS ?? loadConfig().buzonDir;
const d = new Denuncias(dir);
const fecha = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

if (que === 'ver') {
  const pendientes = d.pendientes();
  console.log(`${pendientes.length} pendiente(s)\n`);
  for (const x of pendientes) console.log(`${fecha(x.ts)}  ${resumen(x)}\n`);
  const marcadas = d.cuentasMarcadas();
  console.log(`${marcadas.length} cuenta(s) marcada(s)`);
  for (const c of marcadas) console.log(`${fecha(c.desde)}  ${c.cuenta}  ${c.firma}`);
} else if (que === 'cerrar') {
  console.log(d.cerrar(cual) ? `Cerrada ${cual}.` : `No hay ninguna denuncia «${cual}».`);
} else if (que === 'marcar') {
  if (resto.length === 0) console.log('Falta el por qué: es lo que se enseña a quien trate con esa cuenta.');
  else console.log(d.marcar(cual, resto.join(' ')) ? `Marcada ${cual}.` : 'Esa cuenta no vale o ya estaba marcada.');
} else if (que === 'desmarcar') {
  console.log(d.desmarcar(cual) ? `Quitada la marca de ${cual}.` : 'Esa cuenta no estaba marcada.');
} else {
  console.log('No conozco esa orden. Mira el principio de scripts/denuncias.ts.');
  process.exitCode = 1;
}
