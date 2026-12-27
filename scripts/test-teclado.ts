/**
 * El teclado del teléfono (src/lib/tecladoDelMovil.ts): cuándo se da por fuera y
 * qué hueco queda a la vista, con lo que mide cada navegador.
 *
 *     npx tsx scripts/test-teclado.ts
 */
import { readFileSync } from 'node:fs';
import { sitioConTeclado, tapaPorAbajo, type Medidas } from '../src/lib/tecladoDelMovil';

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detalle ? '' : `: ${detalle}`}`);
  if (!ok) fallos++;
}
const base: Medidas = { libre: 800, visible: 800, arriba: 0, zoom: 1, escribiendo: true };
const con = (m: Partial<Medidas>) => sitioConTeclado({ ...base, ...m });
const es = (m: Partial<Medidas>, alto: number, arriba: number) => {
  const s = con(m);
  return s?.alto === alto && s.arriba === arriba;
};

console.log('\n── Cuándo está fuera ──');
check('sin teclado, no se toca nada', con({}) === null);
check('Chrome en Android: se ve menos página', es({ visible: 480 }, 480, 0));
check('Safari: además corre lo que se ve', es({ visible: 412.4, arriba: 210.6 }, 412, 211));
check('la barra de direcciones que va y viene no es un teclado', con({ visible: 744 }) === null);
check('con el campo sin foco, tampoco (un teclado que se está yendo)', con({ visible: 480, escribiendo: false }) === null);
check('la página ampliada con los dedos, tampoco', con({ visible: 400, zoom: 2 }) === null);
check('girado, con el teclado, se ve muy poco pero se ve', es({ libre: 360, visible: 150 }, 150, 0));
check('un corrimiento negativo (el rebote de Safari) cuenta como cero', es({ visible: 480, arriba: -12 }, 480, 0));

console.log('\n── La barra de escribir del chat, justo encima del teclado ──');
check('leyendo arriba, sube lo que tapa', tapaPorAbajo(800, { alto: 480, arriba: 0 }) === 320);
check('a medias, lo que falta', tapaPorAbajo(800, { alto: 480, arriba: 160 }) === 160);
check('bajado del todo, nada', tapaPorAbajo(800, { alto: 480, arriba: 320 }) === 0);
check('si el navegador ya encoge la página, nada', tapaPorAbajo(480, { alto: 480, arriba: 0 }) === 0);
check('y nunca baja de su sitio', tapaPorAbajo(470, { alto: 480, arriba: 0 }) === 0);

console.log('\n── Los estilos usan lo que se mide ──');
const usa = (ruta: string, trozos: string[]) => {
  const css = readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
  return trozos.filter((t) => !css.includes(t));
};
const web = usa('src/index.css', ["html[data-teclado] [data-slot='dialog-content']", 'var(--alto-visible, 100dvh)', 'var(--arriba-visible, 0px)', 'html[data-teclado] .sobre-el-teclado', 'var(--bajo-teclado, 0px)']);
check('las ventanas de la web', web.length === 0, web.join(' · '));
const app = usa('movil/src/estilos.css', ['html[data-teclado] #root', 'var(--alto-visible', 'var(--arriba-visible']);
check('las hojas de la app', app.length === 0, app.join(' · '));

console.log(fallos ? `\n${fallos} fallos` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
