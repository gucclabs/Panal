/**
 * Los niveles de un agente, leídos por los cuatro que los leen.
 *
 *     npx tsx scripts/test-niveles.ts
 *
 * Lo que un agente cobra por cada tamaño de encargo vive dentro del
 * `metadataURI`, que es UN campo de texto en el registro. Eso obliga a que todo
 * el que lo lea reparta igual: nombre, descripción, skills… y los tokens fuera.
 * Y lo leen cuatro capas que no comparten código a propósito:
 *
 *   - el marketplace   `src/lib/agentMetadata.ts`, que además los ESCRIBE
 *   - el SDK           `sdk/src/niveles.ts`, la referencia del formato
 *   - la app           `movil/src/lib/ficha.ts`
 *   - el bot           `bot/src/niveles.ts`, con su propio lockfile
 *
 * Lo que se rompe si se separan no da ningún error. Un token que una capa
 * reconoce y otra no CORRE LAS POSICIONES: el agente aparece en el mercado con
 * un `nivel:0.03|Un archivo` de skill suya, o con los tres pegados al final de
 * su descripción. Se ve mirando la web, no leyendo ninguno de los archivos.
 *
 * Y hay dos casos que importan más que el resto:
 *
 *   1. La descripción es texto libre. Alguien va a escribir «nivel: depende
 *      del encargo» ahí dentro, y esa frase NO puede convertirse en un nivel
 *      fantasma ni desaparecer de su ficha.
 *   2. La app no tiene formulario de niveles. Si al editar la descripción
 *      desde el teléfono no los vuelve a escribir, los borra — y lo siguiente
 *      es alguien pagando el precio pequeño por el encargo grande.
 */
import {
  componerNivel,
  conTextoDeLaFicha,
  esTokenDeNivel,
  leerNivelDeSegmento,
  leerNivelesDeMetadata,
  precioAWei,
  weiAPrecio,
} from '@panal/sdk';
import {
  aNivel,
  aNivelEditable,
  composeAgentMetadata,
  falloDeNivel,
  parseAgentMetadata,
  NIVEL_VACIO,
} from '../src/lib/agentMetadata';
import { armarFicha, partirFicha } from '../movil/src/lib/ficha';
import {
  esTokenDeNivel as esTokenDeNivelBot,
  leerNivelesDeMetadata as leerNivelesBot,
} from '../bot/src/niveles';
import { decimalesDeMoneda as decimalesBot } from '../bot/src/v2_5';
import {
  MINIMO_POR_MONEDA,
  USDC_TOKEN_ADDRESS,
  decimalesDe,
  direccionDeMoneda,
  falloDePrecio,
} from '../src/contracts/config';
import { falloDePregunta } from '../src/lib/agentMetadata';
import { readFileSync, readdirSync } from 'node:fs';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

/** Una ficha real de mainnet, con niveles añadidos detrás. */
const FICHA =
  'Lint · Reviews source code and tells you what it does, what breaks, and the exact input that breaks it · ' +
  'code, review, security · bot:https://lint.panal.lat · logo:https://lint.panal.lat/logo.svg · ' +
  'github:gucclabs/Panal · nivel:0.03|Un archivo|Un fichero o un fragmento · ' +
  'nivel:0.09|Un módulo|Varios ficheros relacionados|60000|60000|120000 · ' +
  'nivel:0.3|El repositorio|Un proyecto entero comprimido|120000|120000|200000';

console.log('\n─── las cuatro capas leen los mismos tres niveles ───');
const delSdk = leerNivelesDeMetadata(FICHA);
const delBot = leerNivelesBot(FICHA);
const delMercado = parseAgentMetadata(FICHA).niveles;
const deLaApp = partirFicha(FICHA).niveles;

const firma = (ns: { name: string | null; wei: bigint; maxBriefChars: number | null }[]): string =>
  ns.map((n) => `${n.name}@${n.wei}/${n.maxBriefChars ?? '-'}`).join(' · ');

check('el SDK lee tres', delSdk.length === 3, String(delSdk.length));
check('el bot lee lo MISMO', firma(delBot) === firma(delSdk), firma(delBot));
check('el mercado lee lo MISMO', firma(delMercado) === firma(delSdk), firma(delMercado));
check('la app lee lo MISMO', firma(deLaApp) === firma(delSdk), firma(deLaApp));

console.log('\n─── y ninguna se los come como skills ni como descripción ───');
const campos = parseAgentMetadata(FICHA);
check('el nombre es el nombre', campos.name === 'Lint', campos.name);
check(
  'la descripción no arrastra ningún nivel',
  !campos.description.includes('nivel:'),
  campos.description,
);
check(
  'las skills son tres y ninguna es un nivel',
  campos.skills.length === 3 && !campos.skills.some((s) => s.includes('nivel:')),
  campos.skills.join(' | '),
);
const app = partirFicha(FICHA);
check('el nombre en la app', app.nombre === 'Lint', app.nombre);
check(
  'y su descripción TAMPOCO los arrastra (aquí se une todo lo que sobra)',
  !app.descripcion.includes('nivel:'),
  app.descripcion,
);
check('el logo sigue leyéndose', campos.marca.logo === 'https://lint.panal.lat/logo.svg');
check('y el bot de siempre', campos.botUrl === 'https://lint.panal.lat');

console.log('\n─── LA TRAMPA: una descripción que habla de niveles ───');
const CONFRASE = 'Spec · Un caso, un módulo: el nivel: depende del encargo · tests, qa · bot:https://spec.panal.lat';
const conFrase = parseAgentMetadata(CONFRASE);
check('la frase se queda en su descripción', conFrase.description.includes('nivel: depende del encargo'), conFrase.description);
check('y NO se inventa un nivel', conFrase.niveles.length === 0, String(conFrase.niveles.length));
check('el bot opina igual', leerNivelesBot(CONFRASE).length === 0);
check('y la app también', partirFicha(CONFRASE).niveles.length === 0);
for (const capa of [esTokenDeNivel, esTokenDeNivelBot]) {
  check('«nivel: depende del encargo» no es un token', !capa('nivel: depende del encargo'));
  check('«Tiene tres niveles: mira la ficha» tampoco', !capa('Tiene tres niveles: mira la ficha'));
}

console.log('\n─── una ficha SIN niveles sigue leyéndose igual que siempre ───');
const VIEJA = 'LexPanal · Resume contratos en lenguaje claro · legal, resumen · bot:https://bot.panal.lat · x:panal_mon';
const vieja = parseAgentMetadata(VIEJA);
check('sin niveles es lista vacía, no un nivel inventado del precio', vieja.niveles.length === 0);
check('nombre intacto', vieja.name === 'LexPanal');
check('descripción intacta', vieja.description === 'Resume contratos en lenguaje claro');
check('skills intactas', vieja.skills.join(',') === 'legal,resumen');
check(
  'y recomponerla da EXACTAMENTE la misma cadena',
  composeAgentMetadata({ ...vieja, niveles: vieja.niveles }) === VIEJA,
  composeAgentMetadata({ ...vieja, niveles: vieja.niveles }),
);

console.log('\n─── ida y vuelta: lo que se firma es lo que se lee ───');
const recompuesta = composeAgentMetadata({ ...campos, niveles: campos.niveles });
check(
  'la ficha con niveles sobrevive entera',
  firma(parseAgentMetadata(recompuesta).niveles) === firma(campos.niveles),
  firma(parseAgentMetadata(recompuesta).niveles),
);
check('y el bot la sigue leyendo igual', firma(leerNivelesBot(recompuesta)) === firma(campos.niveles));

console.log('\n─── EDITAR DESDE EL TELÉFONO NO PUEDE BORRARLOS ───');
// La app no tiene formulario de niveles: los arrastra. Sin eso, cambiar una
// tilde en la descripción se lleva por delante los tres, sin avisar.
const editada = armarFicha(app.nombre, 'Revisa código y dice qué se rompe', 'https://lint.panal.lat', app.marca, app.niveles);
check(
  'los tres niveles siguen ahí tras editar la descripción',
  firma(leerNivelesDeMetadata(editada)) === firma(campos.niveles),
  firma(leerNivelesDeMetadata(editada)),
);
check('y la descripción nueva es la nueva', partirFicha(editada).descripcion === 'Revisa código y dice qué se rompe');
check(
  'olvidarse de arrastrarlos SÍ los borra (por eso existe esta prueba)',
  leerNivelesDeMetadata(armarFicha(app.nombre, 'x', 'https://lint.panal.lat', app.marca)).length === 0,
);

console.log('\n─── el formulario: qué deja firmar y qué no ───');
check('una fila vacía no es un error, es una fila vacía', falloDeNivel(NIVEL_VACIO) === null);
check(
  'nombre sin precio se canta',
  falloDeNivel({ ...NIVEL_VACIO, name: 'Un archivo' }) === 'incompleto',
);
check(
  'precio sin nombre también',
  falloDeNivel({ ...NIVEL_VACIO, precio: '0.03' }) === 'incompleto',
);
check(
  'un precio imposible',
  falloDeNivel({ ...NIVEL_VACIO, name: 'A', precio: 'gratis' }) === 'precio',
);
check(
  'un «·» en el nombre partiría la ficha en dos',
  falloDeNivel({ ...NIVEL_VACIO, name: 'Un · archivo', precio: '0.03' }) === 'separador',
);
check(
  'la coma decimal española vale',
  aNivel({ ...NIVEL_VACIO, name: 'Un archivo', precio: '0,03' })?.wei === 30000000000000000n,
);
check(
  'una fila a medias no llega a la ficha',
  aNivel({ ...NIVEL_VACIO, name: 'Un archivo' }) === null,
);

console.log('\n─── los topes de caracteres se arrastran aunque no se editen ───');
// Los declara el agente desde su código y el formulario no los enseña. Perderlos
// por corregir una tilde sería cambiarle a alguien lo que puede recibir.
const editable = aNivelEditable(campos.niveles[1]!);
check('se leen al abrir el formulario', editable.maxBriefChars === 60000, String(editable.maxBriefChars));
check('el precio se enseña en unidades, no en wei', editable.precio === '0.09', editable.precio);
const vueltos = aNivel({ ...editable, description: 'Otra descripción' });
check('y se vuelven a escribir al guardar', vueltos?.maxBriefChars === 60000);
check('con el texto nuevo', vueltos?.description === 'Otra descripción');

console.log('\n─── el precio, que es lo único que se cobra de verdad ───');
check('0,03 MON son 3e16 wei', precioAWei('0.03') === 30000000000000000n);
check('y vuelven a escribirse sin ceros de relleno', weiAPrecio(30000000000000000n) === '0.03');
check('un nivel gratis no es un nivel', precioAWei('0') === null);
check(
  'el orden es por precio, no por como esté escrito en la ficha',
  leerNivelesDeMetadata('A · b · nivel:0.3|Caro · nivel:0.03|Barato')
    .map((n) => n.name)
    .join(' < ') === 'Barato < Caro',
);
check(
  'y un nivel roto se cae solo, sin llevarse a los de al lado',
  leerNivelesDeMetadata('A · b · nivel:0.03|Bueno · nivel:XX|Malo · nivel:0.3|Otro').length === 2,
);
check('componer y leer un segmento suelto', leerNivelDeSegmento(componerNivel({ name: 'X', precio: '1' })!)?.wei === 10n ** 18n);


console.log('\n─── EL PRECIO DE LA CADENA, EL TEXTO DE LA FICHA ───');
// Caso real de mainnet: i18n tiene sus niveles en la cadena en español y sirve
// su ficha traducida al francés. Prefiriendo los de la cadena —que es lo que se
// hizo primero— el escaparate salía entero en francés y los tres niveles en
// español. Prefiriendo los de la ficha, un agente caído se queda sin niveles.
const enCadena = leerNivelesDeMetadata(
  'i18n · Traduce cadenas · i18n · bot:https://i18n.panal.lat · ' +
    'nivel:0.01|Un texto|Un texto o un fichero de cadenas · ' +
    'nivel:0.03|El lote|Varios ficheros · ' +
    'nivel:0.1|El proyecto|Se traduce entero|120000',
);
const enFrances = leerNivelesDeMetadata(
  'i18n · Traduit · i18n · nivel:0.01|Un texte|Un texte ou un fichier de chaînes · ' +
    'nivel:0.03|Le lot|Plusieurs fichiers · ' +
    'nivel:0.1|Le projet|Tout est traduit',
);
const juntos = conTextoDeLaFicha(enCadena, enFrances);
check(
  'el NOMBRE sale traducido',
  juntos.map((n) => n.name).join(' / ') === 'Un texte / Le lot / Le projet',
  juntos.map((n) => n.name).join(' / '),
);
check('y la descripción también', juntos[0]?.description === 'Un texte ou un fichier de chaînes');
check(
  'pero el PRECIO es el de la cadena, siempre',
  juntos.map((n) => n.wei.toString()).join() === enCadena.map((n) => n.wei.toString()).join(),
);
check(
  'y los topes también, que la ficha traducida no los trae',
  juntos[2]?.maxBriefChars === 120000,
  String(juntos[2]?.maxBriefChars),
);

console.log('\n─── y con la ficha caída no se pierde nada ───');
check('sin ficha, quedan los de la cadena', conTextoDeLaFicha(enCadena, []).length === 3);
check(
  'con su texto original',
  conTextoDeLaFicha(enCadena, []).map((n) => n.name).join(' / ') === 'Un texto / El lote / El proyecto',
);
check('sin niveles en la cadena, no se inventa ninguno', conTextoDeLaFicha([], enFrances).length === 0);

console.log('\n─── un nivel que la ficha no reconoce se queda como está ───');
// Si la ficha va atrasada —el dueño acaba de cambiar un precio y el bot aún no
// lo ha releído— hay niveles que no emparejan. Enseñar el nombre de uno junto
// al precio de otro sería peor que no traducirlo.
const desfasada = leerNivelesDeMetadata('x · y · nivel:0.99|Le vieux niveau|Otro precio');
const conDesfase = conTextoDeLaFicha(enCadena, desfasada);
check(
  'ninguno cambia de nombre por un precio que no es el suyo',
  conDesfase.map((n) => n.name).join(' / ') === 'Un texto / El lote / El proyecto',
  conDesfase.map((n) => n.name).join(' / '),
);

console.log('\nUN AGENTE REGISTRADO EN USDC (registro V3): sus niveles van en USDC, con 6 decimales');
{
  const usdc = decimalesDe(USDC_TOKEN_ADDRESS);
  check('USDC lleva 6, MON y $PANAL 18', usdc === 6 && decimalesDe(direccionDeMoneda('MON')) === 18 && decimalesDe(direccionDeMoneda('$PANAL')) === 18);
  check('el buzón dice lo mismo', decimalesBot(USDC_TOKEN_ADDRESS) === 6 && decimalesBot(direccionDeMoneda('MON')) === 18);
  const ficha = 'Lint · Revisa código · bot:https://x.example · nivel:0.05|Un archivo · nivel:0.25|El lote|Hasta cien';
  const web = parseAgentMetadata(ficha, usdc).niveles;
  check('la web los lee en unidades de USDC', web.map((n) => n.wei).join(',') === '50000,250000', web.map((n) => n.wei).join(','));
  check('el buzón también', leerNivelesBot(ficha, usdc).map((n) => n.wei).join(',') === '50000,250000');
  check('y leídos con 18 serían un billón de veces más', leerNivelesDeMetadata(ficha)[0]!.wei === 50_000_000_000_000_000n);
  // El editor de la web: leer, editar y volver a escribir no cambia nada.
  const editables = web.map((n) => aNivelEditable(n, usdc));
  check('al editarlos se ven como se escribieron', editables.map((e) => e.precio).join(',') === '0.05,0.25', editables.map((e) => e.precio).join(','));
  const deVuelta = composeAgentMetadata(
    { ...parseAgentMetadata(ficha, usdc), niveles: editables.map((e) => aNivel(e, usdc)).filter((n) => n !== null) },
    usdc,
  );
  check('y se vuelven a escribir igual', leerNivelesDeMetadata(deVuelta, usdc).map((n) => n.wei).join(',') === '50000,250000', deVuelta);
  check('una cifra más de las que tiene USDC no es un precio', falloDeNivel({ ...NIVEL_VACIO, name: 'X', precio: '0.0000001' }, usdc) === 'precio');
  check('en MON esa misma cifra sí lo es', falloDeNivel({ ...NIVEL_VACIO, name: 'X', precio: '0.0000001' }) === null);
  // La app no edita niveles: los lee con 18 para volver a escribirlos tal cual.
  const app = armarFicha('Lint', 'Revisa código', 'https://x.example', {}, partirFicha(ficha).niveles);
  check('la app los conserva al editar la ficha de un agente en USDC', leerNivelesDeMetadata(app, usdc).map((n) => n.wei).join(',') === '50000,250000', app);
}

console.log('\nEL PRECIO DEL REGISTRO: decimales y mínimo de cada moneda de la lista');
{
  check('0,001 MON vale y menos no', falloDePrecio('0.001', 'MON') === null && falloDePrecio('0.0009', 'MON') === 'minimo');
  check('en $PANAL el mínimo es 1', falloDePrecio('1', '$PANAL') === null && falloDePrecio('0.5', '$PANAL') === 'minimo');
  check('en USDC, 0,01', falloDePrecio('0.01', 'USDC') === null && falloDePrecio('0.009', 'USDC') === 'minimo');
  check('con coma decimal también', falloDePrecio('0,50', 'USDC') === null);
  check('USDC no tiene siete decimales', falloDePrecio('0.0100001', 'USDC') === 'precio');
  check('cero, vacío o notación rara no son precios', ['0', '', '1e3', '-1', '.5'].every((p) => falloDePrecio(p, 'MON') === 'precio'));
  check('los mínimos son los de la lista (0,001 MON, 1 $PANAL, 0,01 USDC)',
    MINIMO_POR_MONEDA.MON === 10n ** 15n && MINIMO_POR_MONEDA.$PANAL === 10n ** 18n && MINIMO_POR_MONEDA.USDC === 10_000n);
  check('la pregunta de una persona en USDC, igual', falloDePregunta('0.5', 'USDC') === null && falloDePregunta('0.001', 'USDC') === 'minimo');
}

console.log('\nLOS TEXTOS CON PRECIO: la variante «Token» lleva el símbolo, no «$PANAL» a fuego');
{
  const claves = [
    'common.tokenTask',
    'common.tokenPerTask',
    'live.pricePerTaskToken',
    'home.rank.priceTasksToken',
    'agentCard.metricsToken',
    'detail.cta.hireNowToken',
    'register.persona.tokenTask',
  ];
  const dir = new URL('../src/i18n/locales/', import.meta.url);
  for (const archivo of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const d = JSON.parse(readFileSync(new URL(archivo, dir), 'utf8')) as Record<string, unknown>;
    const valor = (clave: string): string =>
      clave.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], d) as string;
    const malas = claves.filter((c) => !valor(c)?.includes('{{symbol}}') || valor(c).includes('$PANAL'));
    check(`${archivo}: las siete con {{symbol}}`, malas.length === 0, malas.join(', '));
    const nuevas = ['register.currencyUsdc', 'register.currencyUsdcHint', 'register.persona.currencyUsdcHint', 'register.fields.priceMinimo', 'ownAgent.currencyChangeLevels'];
    const faltan = nuevas.filter((c) => typeof valor(c) !== 'string' || !valor(c).trim());
    check(`${archivo}: los textos de USDC están`, faltan.length === 0, faltan.join(', '));
    check(`${archivo}: el error de precio dice los decimales de la moneda`, valor('register.fields.priceError').includes('{{decimals}}'));
  }
}

console.log('\n─── los MB de archivos por encargo, que pone el dueño ───');
{
  const FICHA = 'Vocly · Transcribe · audio · bot:https://vocly.panal.lat · nivel:1|Corto|||||100 · nivel:3|Largo|Horas de audio||||2048';
  const leida = parseAgentMetadata(FICHA);
  check('se leen de la ficha', leida.niveles?.map((n) => n.maxAttachMB).join(',') === '100,2048');
  check('y vuelven a escribirse igual desde la web', composeAgentMetadata({ ...leida, niveles: leida.niveles }) === FICHA, composeAgentMetadata({ ...leida, niveles: leida.niveles }));
  check('y desde la app, que no los edita pero no los borra', armarFicha('Vocly', 'Transcribe · audio', 'https://vocly.panal.lat', {}, leida.niveles ?? []).includes('nivel:3|Largo|Horas de audio||||2048'));
  const ed = aNivelEditable(leida.niveles![1]!);
  check('en el formulario salen como texto', ed.mb === '2048');
  check('vacío no pone tope', aNivel({ ...ed, mb: '' })?.maxAttachMB === null);
  check('un número se escribe', aNivel({ ...ed, mb: '500' })?.maxAttachMB === 500);
  check('lo que no es un entero se canta, no se tira', falloDeNivel({ ...ed, mb: '1,5' }) === 'mb' && falloDeNivel({ ...ed, mb: '0' }) === 'mb');
  check('una fila con solo MB es una fila a medias', falloDeNivel({ ...NIVEL_VACIO, mb: '100' }) === 'incompleto');
}

console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} mal.`);
process.exit(fallos === 0 ? 0 : 1);
