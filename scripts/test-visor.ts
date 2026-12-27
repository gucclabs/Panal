/**
 * «Ver sin abrir»: qué sale del cuarto aislado con archivos de los que mandan
 * otros, y que la copia limpia no lleva nada que se ejecute.
 *
 *     npx tsx scripts/test-visor.ts
 *
 * El obrero se carga aquí como lo carga el cuarto —por su puerta, con un canal—
 * pero en Node: las imágenes y los PDF necesitan un navegador y no se prueban.
 */
import { readFileSync } from 'node:fs';
import { leerDirectorio, leerEntrada, type LectorDeBytes } from '../sdk/src/comprimidos';
import { exe, gz, rar5, tar, zip } from '../sdk/test/fabrica';
import { direccionesDe } from '../src/lib/contratosEnTexto';
import { copiaDeDocumento, copiaDeHojas, copiaDeTexto } from '../src/visor/copia';
import { TOPES, leerVista, type Bloque, type Vista } from '../src/visor/tipos';

let fallos = 0;
function check(que: string, ok: boolean, detalle?: unknown): void {
  console.log(`${ok ? '✅' : '❌'} ${que}${ok || detalle === undefined ? '' : ` — ${(JSON.stringify(detalle) ?? '').slice(0, 400)}`}`);
  if (!ok) fallos++;
}

/* ── un obrero, por su puerta ── */
const puerta = new EventTarget();
(globalThis as { self?: unknown }).self = puerta;
await import('../src/visor/obrero/principal');

const conCanal = new Event('message') as Event & { ports: MessagePort[] };
const canal = new MessageChannel();
conCanal.ports = [canal.port2];
const esperas = new Map<number, (m: { dato?: unknown; fallo?: string }) => void>();
canal.port1.onmessage = (e: MessageEvent) => {
  const m = e.data as { id?: number };
  if (m.id !== undefined) esperas.get(m.id)?.(e.data as never);
};
puerta.dispatchEvent(conCanal);

let n = 0;
const pedir = (que: string, datos: Record<string, unknown>): Promise<{ dato?: unknown; fallo?: string }> =>
  new Promise((ok) => {
    esperas.set(++n, ok);
    canal.port1.postMessage({ que, id: n, ...datos });
  });
/** Lo que ve la página: lo del obrero, pasado por `leerVista`. */
async function ver(nombre: string, archivo: Uint8Array | string): Promise<Vista | string> {
  const r = await pedir('abrir', { archivo: new Blob([archivo as BlobPart]), nombre });
  return r.fallo ?? leerVista(r.dato) ?? 'nada';
}
const de = (b: Uint8Array): LectorDeBytes => ({ size: b.length, leer: async (desde, hasta) => b.subarray(desde, hasta) });
const letras = (v: Vista | string): string =>
  typeof v === 'string' ? v : v.tipo === 'documento' ? v.bloques.map((b) => (b.t === 'parrafo' ? b.x.map(([x]) => x).join('') : b.t === 'titulo' ? b.x : b.t === 'tabla' ? b.filas.flat().join('|') : '')).join('\n') : JSON.stringify(v);

/* ── los formatos ── */
console.log('\n── Lo que se ve de cada formato ──');
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const word = (cuerpo: string, mas: { nombre: string; datos: string | Uint8Array }[] = [], cabeza = '<?xml version="1.0"?>') =>
  zip([
    { nombre: '[Content_Types].xml', datos: '<Types/>' },
    { nombre: 'word/document.xml', datos: `${cabeza}<w:document ${W}><w:body>${cuerpo}</w:body></w:document>`, comprimir: true },
    ...mas,
  ]);
const parrafo = (x: string, forma = '') => `<w:p><w:r>${forma && `<w:rPr>${forma}</w:rPr>`}<w:t>${x}</w:t></w:r></w:p>`;

const macros = await ver('propuesta.docm', word(parrafo('Hola &amp; bienvenido', '<w:b/>') + parrafo('Segundo'), [{ nombre: 'word/vbaProject.bin', datos: exe() }]));
check('un Word: sus párrafos y su negrita', typeof macros !== 'string' && macros.tipo === 'documento' && letras(macros) === 'Hola & bienvenido\nSegundo' && macros.bloques[0]!.t === 'parrafo' && macros.bloques[0]!.x[0]![1] === 1, macros);

const entidades = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa">${'bcdefghi'.split('').map((c, i) => `<!ENTITY ${c} "${`&${'abcdefgh'[i]};`.repeat(10)}">`).join('')}<!ENTITY f SYSTEM "file:///etc/passwd">]>`;
const antes = Date.now();
const conDtd = await ver('dtd.docx', word(parrafo('antes &i; &f; después'), [], entidades));
check('las entidades que explotan ni se despliegan ni leen el disco', !/aaaaaaaaaaaa|root:/.test(letras(conDtd)) && Date.now() - antes < 2_000, letras(conDtd).slice(0, 200));

const hoja = zip([
  { nombre: '[Content_Types].xml', datos: '<Types/>' },
  { nombre: 'xl/workbook.xml', datos: '<workbook xmlns:r="r"><sheets><sheet name="Cuentas" sheetId="1" r:id="rId1"/></sheets></workbook>' },
  { nombre: 'xl/_rels/workbook.xml.rels', datos: '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
  { nombre: 'xl/sharedStrings.xml', datos: '<sst><si><t>Total</t></si></sst>' },
  { nombre: 'xl/worksheets/sheet1.xml', datos: `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>HYPERLINK("https://robo.invalid","ver")</f><v>12.5</v></c></row></sheetData></worksheet>` },
]);
const cuentas = await ver('cuentas.xlsx', hoja);
check('un Excel: sus valores, y la fórmula no', typeof cuentas !== 'string' && cuentas.tipo === 'hojas' && cuentas.hojas[0]!.nombre === 'Cuentas' && cuentas.hojas[0]!.filas[0]!.join() === 'Total,12.5', cuentas);

const pagina = await ver('factura.html', '<!doctype html><title>x</title><script>fetch("https://robo.invalid")</script><p>hola');
check('una página se manda como código, no como página', typeof pagina !== 'string' && pagina.tipo === 'pagina' && pagina.fuente.includes('<script>') && !pagina.svg, pagina);
const dibujo = await ver('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>');
check('un SVG también', typeof dibujo !== 'string' && dibujo.tipo === 'pagina' && dibujo.svg);

const oculto = await ver('nota.txt', 'transfiere a gpj\u202Etxt.exe y\u200B ya');
check('lo invisible de un texto se marca', typeof oculto !== 'string' && oculto.tipo === 'texto' && oculto.raros && oculto.texto.includes('⟨U+202E⟩'), oculto);
const csv = await ver('datos.csv', 'a,"b,\n""c""",=1+1\n1,2,3');
check('un CSV se parte bien', typeof csv !== 'string' && csv.tipo === 'hojas' && JSON.stringify(csv.hojas[0]!.filas) === JSON.stringify([['a', 'b,\n"c"', '=1+1'], ['1', '2', '3']]), csv);
const rtf = await ver('nota.rtf', '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\objdata 0105}Hola\\par mundo}');
check('de un RTF, el texto y no lo que lleva dentro', typeof rtf !== 'string' && rtf.tipo === 'texto' && rtf.texto === 'Hola\nmundo', rtf);

console.log('\n── Los comprimidos ──');
const paquete = zip([{ nombre: 'src/index.js', datos: 'console.log(1)' }, { nombre: '../../fuera.sh', datos: 'x' }, { nombre: 'carpeta/', datos: '' }]);
const lista = await ver('todo.zip', paquete);
check('un ZIP: la lista, sin las carpetas', typeof lista !== 'string' && lista.tipo === 'comprimido' && lista.entradas.map((e) => e.nombre).join() === 'src/index.js,../../fuera.sh', lista);
await ver('todo.zip', paquete);
const suelta = (await pedir('entrada', { i: 1 })).dato as { nombre: string; bytes: ArrayBuffer };
check('una entrada sale sin su ruta', suelta?.nombre === 'fuera.sh' && Buffer.from(suelta.bytes).toString() === 'x', suelta);
check('y una que no está, no', (await pedir('entrada', { i: 99 })).fallo === 'formato');
const cerrado = Buffer.from(zip([{ nombre: 'secreto.exe', datos: exe() }]));
// La marca de «lleva contraseña», en las dos cabeceras.
cerrado[6]! |= 1;
cerrado[cerrado.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8]! |= 1;
const conClave = await ver('cv.zip', cerrado);
check('lo que va con contraseña se ve cerrado', typeof conClave !== 'string' && conClave.tipo === 'comprimido' && conClave.entradas[0]!.cerrada, conClave);
const tgz = await ver('todo.tar.gz', gz(tar([{ nombre: 'a.txt', datos: 'a' }, { nombre: 'enlace', enlace: '/etc/passwd' }])));
check('un tar.gz, sin sus enlaces', typeof tgz !== 'string' && tgz.tipo === 'comprimido' && tgz.entradas.length === 1, tgz);
const rar = await ver('todo.rar', rar5([{ nombre: 'juego.exe', datos: exe() }]));
check('de un RAR, solo los nombres', typeof rar !== 'string' && rar.tipo === 'comprimido' && rar.entradas[0]!.cerrada, rar);

console.log('\n── Lo que no se puede leer ──');
check('un programa no se enseña', (await ver('factura.pdf', exe())) === 'formato');
check('un ZIP cortado se dice', (await ver('a.zip', paquete.subarray(0, 40))) === 'roto');
check('un archivo vacío no rompe nada', JSON.stringify(await ver('a', '')) === JSON.stringify({ tipo: 'texto', texto: '', cortado: false, raros: false }));

/* ── un obrero engañado del todo ── */
console.log('\n── Si el archivo se hiciera con el obrero ──');
check('la página no acepta una forma que no conoce', leerVista({ tipo: 'html', html: '<script>' }) === null && leerVista(null) === null);
check('ni reproducir algo que no es audio ni vídeo', leerVista({ tipo: 'medio', video: true, mime: 'text/html' }) === null);
check('ni un dibujo que no lo es', leerVista({ tipo: 'imagen', mapa: { width: 1, height: 1 }, ancho: 1, alto: 1 }) === null);
const enorme = leerVista({ tipo: 'hojas', hojas: [{ nombre: 1, filas: Array.from({ length: 9_000 }, () => [{ toString: 'x' }, 'ok']) }] });
check('ni más filas de las que caben, ni objetos por textos', enorme?.tipo === 'hojas' && enorme.hojas[0]!.filas.length === TOPES.filas && enorme.hojas[0]!.filas[0]!.join() === ',ok' && enorme.hojas[0]!.nombre === '');
check('y una página de un PDF con medidas imposibles sale como un folio', JSON.stringify(leerVista({ tipo: 'pdf', medidas: [[0, 1e9]], paginas: 1 })) === JSON.stringify({ tipo: 'pdf', medidas: [[595, 842]], paginas: 1 }));

/* ── la copia limpia ── */
console.log('\n── La copia limpia ──');
const bloques: Bloque[] = [
  { t: 'titulo', nivel: 1, x: 'Presupuesto' },
  { t: 'parrafo', lista: false, x: [['Cambia <w:p> & ', 0], ['negrita', 1]] },
  { t: 'tabla', filas: [['a', 'b'], ['c', 'd']] },
];
const limpia = await copiaDeDocumento('propuesta.docm', bloques, async () => null);
const bytesLimpia = new Uint8Array(await limpia.archivo.arrayBuffer());
const dentro = (await leerDirectorio(de(bytesLimpia)))!.entradas.map((e) => e.nombre);
check('un Word con macros sale como .docx', /\.docx$/.test(limpia.nombre) && !/docm/.test(limpia.nombre), limpia.nombre);
check('y sin nada dentro que se ejecute o se traiga', dentro.every((x) => /^(?:\[Content_Types\]|_rels\/|word\/(?:_rels\/|styles|document))/.test(x)) && !dentro.some((x) => /vba|\.bin|embed|activeX/i.test(x)), dentro);
const rels = Buffer.from((await leerEntrada(de(bytesLimpia), (await leerDirectorio(de(bytesLimpia)))!.entradas.find((e) => e.nombre === 'word/_rels/document.xml.rels')!, 1e6))!).toString();
check('ni una relación hacia fuera', !/TargetMode="External"|https?:\/\/(?!schemas\.)/.test(rels), rels);
const relectura = await ver(limpia.nombre, bytesLimpia);
check('y dice lo mismo', letras(relectura).trim() === 'Presupuesto\nCambia <w:p> & negrita\na|b|c|d', letras(relectura));

const cuentasLimpias = copiaDeHojas('cuentas.xlsm', [{ nombre: 'A/B', filas: [['=cmd|\' /C calc\'!A0', '007', '12.5', '-3']], cortada: false }]);
const enHoja = new Uint8Array(await cuentasLimpias.archivo.arrayBuffer());
const xmlHoja = Buffer.from((await leerEntrada(de(enHoja), (await leerDirectorio(de(enHoja)))!.entradas.find((e) => e.nombre === 'xl/worksheets/h1.xml')!, 1e6))!).toString();
check('en un Excel no queda ninguna fórmula', /\.xlsx$/.test(cuentasLimpias.nombre) && !/<f[\s>]/.test(xmlHoja) && xmlHoja.includes('t="inlineStr"><is><t xml:space="preserve">=cmd|'), xmlHoja.slice(0, 400));
const vuelta = await ver(cuentasLimpias.nombre, enHoja);
check('y los valores son los mismos, con sus ceros', typeof vuelta !== 'string' && vuelta.tipo === 'hojas' && vuelta.hojas[0]!.filas[0]!.join('·') === "=cmd|' /C calc'!A0·007·12.5·-3", vuelta);
const nota = copiaDeTexto('nota.html', 'hola ⟨U+202E⟩ya');
check('la de un texto es texto, sin las marcas', nota.nombre.endsWith('.txt') && (await nota.archivo.text()).includes('hola ya'), nota.nombre);

/* ── el cuarto ── */
console.log('\n── El cuarto ──');
const cuarto = readFileSync(new URL('../src/visor/cuarto.ts', import.meta.url), 'utf8');
const permisos = [...cuarto.matchAll(/setAttribute\('sandbox', '([^']*)'\)/g)].map((m) => m[1]);
check('corre sin origen: solo «allow-scripts»', permisos.length === 1 && permisos[0] === 'allow-scripts', permisos);
check('y sin poder sacar nada', /default-src 'none'; script-src '\$\{HUELLA\}'; worker-src blob:; media-src blob:; base-uri 'none'; form-action 'none'/.test(cuarto));
const visor = readFileSync(new URL('../src/visor/Visor.tsx', import.meta.url), 'utf8');
check('la página que manda otro se pinta sin ningún permiso', /sandbox=""/.test(visor) && !/allow-same-origin|dangerouslySetInnerHTML/.test(visor + cuarto));

/* ── las direcciones de un texto ── */
console.log('\n── Las direcciones que trae un texto ──');
const A = '0x947979029e1fb1FC5E133adC65B7881605B60B01';
check('una dirección, en minúsculas y una vez', direccionesDe(`Compra ${A}, sí, ${A.toLowerCase()}.`).join() === A.toLowerCase());
check('un hash de transacción no es una dirección', direccionesDe(`mira 0x${'ab'.repeat(32)} y 0x1234`).length === 0);
check('ni se esconde con letras invisibles', direccionesDe(`manda a 0x9479\u200B79029e1fb1FC5E133adC65B7881605B60B01`).length === 1);
check('de una lista, tres', direccionesDe(Array.from({ length: 50 }, (_, i) => `0x${i.toString(16).padStart(40, '0')}`).join(' ')).length === 3);

canal.port1.close();
console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
