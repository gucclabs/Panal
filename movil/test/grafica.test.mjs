/**
 * La gráfica de «Cobrado» del panel, sin dibujar nada.
 *
 * Lo que se comprueba: que los periodos se cuentan desde HOY (un agente parado
 * dos semanas tiene «7 días» vacío), que un cobro cae en su día aunque haya
 * cambio de hora, que la barra bajo el dedo es la correcta en los bordes, que
 * la nota cuenta a cada cliente una vez y que los encargos se reparten por
 * estado con las reglas del contrato.
 */
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const { tramosDe, enTramos, techoDe, totalDe, barraEn, resumenDeCuentas, porEstado, estadoDe, casaConBusqueda, ESTADOS_ESCROW, periodoInicial, ultimoCobro } =
  await import('../src/lib/grafica.ts');

let bien = 0, mal = 0;
const dice = (q, c) => { if (c) { bien++; console.log('  ✅', q); } else { mal++; console.log('  ❌', q); } };

const UNO = 10n ** 6n;
const seg = (d) => Math.floor(d.getTime() / 1000);
const linea = (fecha, pagado, extra = {}) => ({
  id: String(Math.random()),
  ts: seg(fecha),
  cliente: '0xaa', moneda: 'USDC',
  bruto: pagado, pagado, comision: 0n, devuelto: 0n,
  rating: null, txHash: null, resultHash: null, disputada: false,
  ...extra,
});
const cuentas = (lineas) => ({ moneda: 'USDC', bruto: 0n, comision: 0n, devuelto: 0n, neto: 0n, lineas });

const AHORA = new Date(2026, 11, 19, 15, 30).getTime(); // 19-dic-2026, 15:30

console.log('\nlos tramos');
let t = tramosDe('7d', AHORA);
dice('7 días, siete tramos', t.length === 7);
dice('el último es hoy', t[6].clave === '2026-12-19');
dice('el primero, hace seis días', t[0].clave === '2026-12-13');
dice('seguidos, sin huecos entre uno y otro', t.every((x, i) => i === 0 || x.desde === t[i - 1].hasta));
t = tramosDe('30d', AHORA);
dice('30 días, treinta tramos', t.length === 30);
dice('cruzando el mes', t[0].clave === '2026-11-20' && t[29].clave === '2026-12-19');
t = tramosDe('6m', AHORA);
dice('6 meses, seis tramos', t.length === 6);
dice('de julio a diciembre', t[0].clave === '2026-07' && t[5].clave === '2026-12');
dice('marcados como meses', t.every((x) => x.mes));
t = tramosDe('6m', new Date(2026, 1, 10).getTime());
dice('cruzando el año: de septiembre a febrero', t[0].clave === '2025-09' && t[5].clave === '2026-02');

console.log('\nlo cobrado, en su tramo');
const c = cuentas([
  linea(new Date(2026, 11, 19, 9), 3n * UNO),
  linea(new Date(2026, 11, 19, 10), 1n * UNO),
  linea(new Date(2026, 11, 17, 23, 59), 2n * UNO),
  linea(new Date(2026, 11, 1), 10n * UNO),
  linea(new Date(2026, 5, 1), 99n * UNO),
]);
let b = enTramos(c, tramosDe('7d', AHORA));
dice('hoy suma los dos de hoy', b[6].neto === 4n * UNO && b[6].cuantos === 2);
dice('el de las 23:59 cae en su día', b[4].clave === '2026-12-17' && b[4].neto === 2n * UNO);
dice('un día sin cobros sale vacío, no se salta', b[5].neto === 0n && b[5].alto === 0);
dice('lo de hace tres semanas no entra en 7 días', totalDe(b).neto === 6n * UNO);
dice('el más alto llena la barra', b[6].alto === 1 && b[4].alto === 0.5);
dice('el techo es el más alto', techoDe(b) === 4n * UNO);
b = enTramos(c, tramosDe('30d', AHORA));
dice('30 días cuenta lo del día 1', totalDe(b).neto === 16n * UNO && totalDe(b).cuantos === 4);
b = enTramos(c, tramosDe('6m', AHORA));
dice('6 meses: lo de junio queda fuera (julio a diciembre)', totalDe(b).neto === 16n * UNO);
dice('diciembre lo suma todo', b[5].neto === 16n * UNO);

console.log('\nUN AGENTE PARADO');
const parado = cuentas([linea(new Date(2026, 10, 1), 5n * UNO)]);
b = enTramos(parado, tramosDe('7d', AHORA));
dice('7 días sale vacío, no corre hasta su último cobro', totalDe(b).neto === 0n && b.length === 7);
dice('sin nada, ninguna barra levanta', b.every((x) => x.alto === 0));
dice('sin cuentas, tramos vacíos', enTramos(undefined, tramosDe('7d', AHORA)).every((x) => x.neto === 0n));

console.log('\nel periodo con que se abre');
dice('con cobros hoy, 7 días', periodoInicial(c, AHORA) === '7d');
dice('con el último hace tres semanas, 30 días', periodoInicial(cuentas([linea(new Date(2026, 11, 1), UNO)]), AHORA) === '30d');
dice('parado desde noviembre, 6 meses y no una gráfica vacía', periodoInicial(parado, AHORA) === '6m');
dice('sin cuentas todavía, 30 días', periodoInicial(undefined, AHORA) === '30d');
dice('el último cobro es el más reciente', ultimoCobro(c) === seg(new Date(2026, 11, 19, 10)));
dice('sin cobros, ninguno', ultimoCobro(cuentas([])) === null && ultimoCobro(undefined) === null);

console.log('\ncambio de hora (Europa, 29-mar-2026)');
const dst = tramosDe('7d', new Date(2026, 2, 31, 12).getTime());
const domingo = dst.find((x) => x.clave === '2026-03-29');
dice('el domingo del cambio existe', !!domingo);
dice('y un cobro a las 23:30 de ese día cae en él', (() => {
  const r = enTramos(cuentas([linea(new Date(2026, 2, 29, 23, 30), UNO)]), dst);
  return r.find((x) => x.clave === '2026-03-29').neto === UNO;
})());

console.log('\nla barra bajo el dedo');
dice('a la izquierda del todo, la primera', barraEn(0, 300, 30) === 0);
dice('a la derecha del todo, la última', barraEn(300, 300, 30) === 29);
dice('fuera por la derecha, la última', barraEn(500, 300, 30) === 29);
dice('fuera por la izquierda, la primera', barraEn(-20, 300, 30) === 0);
dice('en medio de la cuarta de siete', barraEn(150, 350, 7) === 3);
dice('sin ancho, ninguna', barraEn(10, 0, 7) === null);
dice('sin barras, ninguna', barraEn(10, 300, 0) === null);
dice('con NaN, ninguna', barraEn(NaN, 300, 7) === null);

console.log('\nlas cifras: cada cliente cuenta una vez');
const r = resumenDeCuentas([
  cuentas([
    linea(new Date(2026, 11, 1), UNO, { cliente: '0xAA', rating: 5 }),
    linea(new Date(2026, 11, 2), UNO, { cliente: '0xaa', rating: 5 }),
    linea(new Date(2026, 11, 3), UNO, { cliente: '0xaa', rating: 5 }),
    linea(new Date(2026, 11, 4), UNO, { cliente: '0xbb', rating: 3 }),
    linea(new Date(2026, 11, 5), UNO, { cliente: '0xcc', disputada: true, rating: 0 }),
  ]),
]);
dice('cinco encargos', r.encargos === 5);
dice('tres clientes distintos (sin distinguir mayúsculas)', r.clientes === 3);
dice('nota 4: tres cincos del mismo cliente pesan como uno', r.nota === 4);
dice('dos clientes con nota (un 0 no es nota)', r.conNota === 2);
dice('80 % sin disputa', r.sinDisputa === 0.8);
const vacio = resumenDeCuentas([]);
dice('sin encargos, sin nota ni porcentaje inventados', vacio.nota === null && vacio.sinDisputa === null && vacio.clientes === 0);

console.log('\nlos encargos por estado');
const E = ESTADOS_ESCROW;
const tareas = [
  { status: E.abierta, version: 'v2_5', aceptada: false, puede: true },
  { status: E.abierta, version: 'v2_5', aceptada: false, puede: false },
  { status: E.abierta, version: 'v2_5', aceptada: true },
  { status: E.abierta, version: 'v2' },
  { status: E.entregada },
  { status: E.completada },
  { status: E.completada },
  { status: E.disputada },
  { status: E.cancelada },
];
const p = porEstado(tareas, (x) => x.puede === true);
dice('uno por aceptar', p.porAceptar === 1);
dice('sin aceptar y fuera de tiempo: no está por aceptar', p.canceladas === 2);
dice('aceptada y la del v2: por entregar', p.porEntregar === 2);
dice('una en revisión', p.enRevision === 1);
dice('dos cerradas', p.cerradas === 2);
dice('una en disputa', p.enDisputa === 1);
dice('el total es la suma', p.total === tareas.length && p.porAceptar + p.porEntregar + p.enRevision + p.cerradas + p.enDisputa + p.canceladas === p.total);

dice('estadoDe dice lo mismo que porEstado, uno a uno', (() => {
  const a = {};
  for (const t of tareas) { const k = estadoDe(t, (x) => x.puede === true); a[k] = (a[k] ?? 0) + 1; }
  return Object.entries(a).every(([k, n]) => p[k] === n);
})());

console.log('\nel buscador');
dice('vacío casa con todo', casaConBusqueda('  ', '154', null));
dice('por número', casaConBusqueda('154', '1000000154', null));
dice('con almohadilla', casaConBusqueda('#154', '1000000154', null));
dice('por el brief, sin mayúsculas', casaConBusqueda('LOGO', '9', 'Diseña un logo para mi cafetería'));
dice('sin brief y sin número, no casa', !casaConBusqueda('logo', '9', null));
dice('lo que parece una expresión regular se busca tal cual', !casaConBusqueda('(a+)+$', '9', 'aaaaaaaaaaaaaaaaaaaaaaaa!'));

console.log(`\n${bien} bien, ${mal} mal`);
if (mal > 0) process.exit(1);
