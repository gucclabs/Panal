/**
 * La campana y las recompensas (src/lib/campana.ts, recompensas.ts y vigia.ts):
 * qué merece un aviso, qué cuenta como sin leer y cómo se llenan los logros.
 *
 *     npx tsx scripts/test-campana.ts
 */
import { readFileSync } from 'node:fs';
import { leerAnuncios } from '../src/lib/anuncios';
import {
  avisosDeAnuncios,
  avisosDeEncargos,
  avisosDeRecompensas,
  avisosDeTratos,
  estaLeido,
  interpretarLeidos,
  interpretarPreferencias,
  leerEncargosDelIndice,
  marcarLeidos,
  nombreParaAviso,
  ordenar,
  porDias,
  sinLeer,
  type EncargoDelIndice,
  type TratoParaAvisar,
} from '../src/lib/campana';
import { calcularLogros, diasQueDa, diasQueQuedan, regalosVivos } from '../src/lib/recompensas';
import { leerCobroPorLlamada } from '../src/lib/chat';

const disco = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => disco.get(k) ?? null,
  setItem: (k: string, v: string) => void disco.set(k, v),
  removeItem: (k: string) => void disco.delete(k),
};
const { apuntarConversacion, mensajesSinVer, vigiladas } = await import('../src/lib/vigia');

let fallos = 0;
function check(label: string, ok: boolean, detalle = ''): void {
  console.log(`${ok ? '✅' : '❌'} ${label}${detalle ? `: ${detalle}` : ''}`);
  if (!ok) fallos++;
}

const YO = `0x${'a'.repeat(40)}`;
const SITEBO = `0x${'1'.repeat(40)}`;
const FLYKO = `0x${'2'.repeat(40)}`;
const DIA = 86_400_000;
const AHORA = Date.parse('2026-12-25T15:00:00Z');
const S = AHORA / 1000;
let n = 1_000_000_000;
const crudo = (x: Record<string, unknown>) => ({
  taskId: String(n++),
  client: YO,
  worker: SITEBO,
  amount: '5000000',
  coin: 'USDC',
  status: 'open',
  createdTs: S - 7200,
  updatedTs: S - 3600,
  cadena: 'monad',
  ...x,
});
const enc = (...xs: Record<string, unknown>[]): EncargoDelIndice[] => leerEncargosDelIndice({ tasks: xs.map(crudo) });
const motivos = (lista: EncargoDelIndice[], yo = YO) => avisosDeEncargos(lista, yo).map((a) => (a.tipo === 'encargo' ? a.motivo : '?')).join();

console.log('\n── Los encargos ──');
check('el que paga: recién hecho, nada', motivos(enc({})) === '');
check('aceptado', motivos(enc({ acceptedTs: S - 60 })) === 'aceptado');
check('entregado', motivos(enc({ status: 'delivered' })) === 'entregado');
check('aprobado por él mismo, nada', motivos(enc({ status: 'completed', cierre: 'Approved' })) === '');
check('liberado solo, sí', motivos(enc({ status: 'completed', cierre: 'Timeout' })) === 'liberado');
check('rechazado o vencido: devuelto', motivos(enc({ status: 'cancelled', cierre: 'Rejected' }, { status: 'cancelled', cierre: 'Expired' })) === 'devuelto,devuelto');
check('cancelado por él mismo, nada', motivos(enc({ status: 'cancelled', cierre: 'Cancelled' })) === '');
const trabajo = { client: FLYKO, worker: YO };
check('el que trabaja: encargo nuevo', motivos(enc(trabajo)) === 'encargo');
check('cobrado, aprobado o solo', motivos(enc({ ...trabajo, status: 'completed', cierre: 'Approved' }, { ...trabajo, status: 'completed', cierre: 'Timeout' })) === 'cobrado,cobrado');
check('un pacto no se da por cobrado', motivos(enc({ ...trabajo, status: 'completed', cierre: 'Mutual' })) === 'acuerdo');
check('disputa abierta y resuelta, a los dos', motivos(enc({ status: 'disputed' }, { ...trabajo, status: 'disputed' }, { status: 'completed', cierre: 'AutoArbitrated' })) === 'disputa,disputa,resuelta');
check('el de otra gente, nada', motivos(enc({ client: FLYKO, worker: SITEBO })) === '');
{
  const [a] = enc({ status: 'delivered' });
  const antes = avisosDeEncargos([{ ...a!, estado: 'open', aceptado: S - 90 }], YO)[0]!;
  const despues = avisosDeEncargos([a!], YO)[0]!;
  check('al cambiar de estado es otro aviso', antes.id !== despues.id && antes.id.startsWith(`encargo:${a!.id}:`));
}
check(
  'lo que no cuadra del indexador se tira',
  leerEncargosDelIndice({ tasks: [null, crudo({ taskId: 'x' }), crudo({ client: 'yo' }), crudo({ status: 'rara' }), crudo({ createdTs: 'ayer' })] }).length === 0 && leerEncargosDelIndice(null).length === 0,
);

console.log('\n── Los tratos ──');
const oferta = (de: string, num = 1) => ({ n: num, de, ts: AHORA - 1000 * num, terminos: { precio: '35', moneda: 'USDC' } });
const trato = (x: Partial<TratoParaAvisar>): TratoParaAvisar => ({ id: `t${n++}`, estado: 'negociando', creador: YO, otra: FLYKO, ofertas: [oferta(FLYKO)], ...x });
const deTratos = (...xs: TratoParaAvisar[]) => avisosDeTratos(xs, YO).map((a) => (a.tipo === 'trato' ? a.motivo : '?')).join();
check('una oferta de la otra parte', deTratos(trato({})) === 'oferta');
check('la mía, no', deTratos(trato({ ofertas: [oferta(YO)] })) === '');
check('la aceptan', deTratos(trato({ estado: 'aceptado', aceptado: { por: FLYKO, ts: AHORA } })) === 'aceptado');
check('la acepto yo, no', deTratos(trato({ estado: 'aceptado', aceptado: { por: YO, ts: AHORA } })) === '');
check('uno que solo he mirado con el enlace, no', deTratos(trato({ creador: FLYKO, otra: null })) === '');
check('dos veces el mismo, una', deTratos(trato({ id: 'igual' }), trato({ id: 'igual' })) === 'oferta');

console.log('\n── Los eventos ──');
const anuncios = leerAnuncios(JSON.parse(readFileSync('public/anuncios.json', 'utf8')));
const deAnuncios = (ahora: number) => avisosDeAnuncios(anuncios, ahora).map((a) => `${a.id} ${a.clase}`).sort().join(' | ');
check('en Navidad, los dos eventos y la versión', deAnuncios(AHORA) === 'anuncio:app-2-69 panal | anuncio:chat-navidad-2026 eventos | anuncio:descuento-navidad-2026 eventos', deAnuncios(AHORA));
check('el último día del regalo, otro aviso', deAnuncios(Date.parse('2027-01-06T12:00:00Z')).includes('anuncio:chat-navidad-2026:acaba'));
check('el de un día no avisa dos veces', !deAnuncios(Date.parse('2026-12-26T01:00:00Z')).includes('descuento-navidad-2026:acaba'));

console.log('\n── El chat de regalo ──');
const navidad = { dias: 30, desde: '2026-12-20', hasta: '2027-01-06', porDia: 10 };
const siempre = { dias: 7, porDia: 10 };
const el = (iso: string) => Date.parse(iso);
check('en el evento, 30', diasQueDa({ regalo: navidad, regaloSiempre: siempre }, el('2026-12-25T10:00:00Z'))?.dias === 30);
check('el último día, también', diasQueDa({ regalo: navidad, regaloSiempre: siempre }, el('2027-01-06T23:59:00Z'))?.dias === 30);
check('después, 7', diasQueDa({ regalo: navidad, regaloSiempre: siempre }, el('2027-01-07T00:00:00Z'))?.dias === 7);
check('sin el de siempre, después nada', diasQueDa({ regalo: navidad }, el('2027-01-07T00:00:00Z')) === null);
const fichas = new Map([[SITEBO, { nombre: 'Sitebo', regalo: navidad, regaloSiempre: siempre }]]);
const pagado = { status: 'completed', cierre: 'Approved', createdTs: S - 3 * 86_400, updatedTs: S - 2 * 86_400 };
const vivos = regalosVivos(enc(pagado, { ...pagado, updatedTs: S - 86_400 }, { ...pagado, worker: FLYKO }, { ...pagado, cierre: 'Rejected', status: 'cancelled' }), YO, fichas, AHORA);
check('uno por agente, el que llega más lejos', vivos.length === 1 && vivos[0]!.hasta === AHORA + 29 * DIA && vivos[0]!.nombre === 'Sitebo');
check('le quedan 29 días', diasQueQuedan(vivos[0]!, AHORA) === 29);
check('de una disputa o un pacto no se promete', regalosVivos(enc({ ...pagado, cierre: 'Mutual' }, { ...pagado, cierre: 'AutoArbitrated' }), YO, fichas, AHORA).length === 0);
check('ni de uno del escrow v2', regalosVivos(enc({ ...pagado, taskId: '7' }), YO, fichas, AHORA).length === 0);
{
  const [r] = vivos;
  check('al ganarlo, un aviso; dos días antes de acabar, otro', avisosDeRecompensas([r!], [], AHORA)[0]!.id !== avisosDeRecompensas([r!], [], r!.hasta - DIA)[0]!.id);
  check('acabado, ninguno', avisosDeRecompensas([r!], [], r!.hasta).length === 0);
}
{
  const real = globalThis.fetch;
  const ficha = (x402: Record<string, unknown>) => ({
    endpoints: { x402Ask: { url: 'https://a.example/x402/ask', asset: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603', amount: '50000', payTo: SITEBO, ...x402 } },
  });
  const con = async (x402: Record<string, unknown>) => {
    globalThis.fetch = (async () => new Response(JSON.stringify(ficha(x402)))) as typeof fetch;
    return leerCobroPorLlamada('https://a.example', SITEBO as `0x${string}`);
  };
  const bien = await con({ giftAlways: { days: 7, perDay: 10 } });
  check('la ficha del agente dice el de siempre', bien?.regaloSiempre?.dias === 7 && bien.regaloSiempre.porDia === 10 && bien.regalo === undefined);
  check('y un disparate se ignora', (await con({ giftAlways: { days: 9999, perDay: 10 } }))?.regaloSiempre === undefined && (await con({ giftAlways: 'siempre' }))?.regaloSiempre === undefined);
  globalThis.fetch = real;
}

console.log('\n── Los logros ──');
const van = (lista: EncargoDelIndice[], tratos: string[] = []) => Object.fromEntries(calcularLogros(lista, YO, new Set(tratos)).map((l) => [l.id, l]));
{
  const nada = van(enc({}, { status: 'delivered' }));
  check('sin cerrar ninguno, todas vacías', Object.values(nada).every((l) => l.cuando === null && l.van === 0) && Object.keys(nada).length === 7);
  const lista = enc(
    { ...pagado, updatedTs: S - 500 },
    { ...pagado, updatedTs: S - 400, worker: FLYKO },
    { ...pagado, updatedTs: S - 300, worker: `0x${'3'.repeat(40)}`, cadena: 'base' },
    { ...pagado, ...trabajo, updatedTs: S - 200 },
  );
  const l = van(lista, [lista[1]!.id]);
  check('el primer encargo, con la fecha del que lo llenó', l['primer-encargo']!.cuando === (S - 500) * 1000);
  check('tres agentes distintos', l['tres-agentes']!.cuando === (S - 300) * 1000);
  check('las dos redes', l['dos-redes']!.cuando === (S - 300) * 1000);
  check('el primer cobro', l['primer-cobro']!.cuando === (S - 200) * 1000);
  check('un trato pagado y cerrado', l['primer-trato']!.cuando === (S - 400) * 1000);
  check('cinco encargos: lleva 3', l['cinco-encargos']!.van === 3 && l['cinco-encargos']!.cuando === null);
  check('diez sin disputa: lleva 4', l['diez-sin-disputa']!.van === 4);
  const mismo = van(enc(pagado, pagado, pagado));
  check('tres encargos al mismo agente no son tres agentes', mismo['tres-agentes']!.van === 1);
  const diez = enc(...Array.from({ length: 10 }, () => pagado), { ...pagado, cierre: 'Arbitrated' });
  check('los de una disputa no cuentan', van(diez.slice(1))['diez-sin-disputa']!.van === 9 && van(diez)['diez-sin-disputa']!.cuando !== null);
}

console.log('\n── Lo leído ──');
const lista = ordenar([...avisosDeEncargos(enc({ status: 'delivered' }, { ...trabajo, status: 'completed', cierre: 'Approved', updatedTs: S - 10 * 86_400 }), YO), ...avisosDeAnuncios(anuncios, AHORA)], AHORA);
const p = interpretarPreferencias(null);
let leidos = interpretarLeidos(null, AHORA);
check('la primera vez, lo de hace diez días ya no es noticia', sinLeer(lista, leidos, p).every((a) => AHORA - a.cuando < 2 * DIA));
check('las novedades de Panal no cuentan si no se piden', p.panal === false && !sinLeer(lista, leidos, p).some((a) => a.clase === 'panal') && sinLeer(lista, leidos, { ...p, panal: true }).some((a) => a.clase === 'panal'));
const cuantos = sinLeer(lista, leidos, p).length;
leidos = marcarLeidos(leidos, [lista[0]!.id]);
check('marcar uno', estaLeido(lista[0]!, leidos) && sinLeer(lista, leidos, p).length <= cuantos);
check('se guarda y se vuelve a leer igual', JSON.stringify(interpretarLeidos(JSON.stringify(leidos), AHORA + DIA)) === JSON.stringify(leidos));
check('algo roto en el almacenamiento no rompe la campana', interpretarLeidos('{"desde":"x"}', AHORA).ids.length === 0 && interpretarPreferencias('[').dinero === true);
check('lo más nuevo, primero', lista.every((a, i) => i === 0 || lista[i - 1]!.cuando >= a.cuando));
check('lo del futuro y lo de hace dos meses, fuera', ordenar([{ ...lista[0]!, cuando: AHORA + DIA }, { ...lista[0]!, cuando: AHORA - 60 * DIA }], AHORA).length === 0);
{
  // A mediodía del dispositivo: vale en cualquier zona horaria.
  const mediodia = new Date(AHORA).setHours(12, 0, 0, 0);
  const suelto = (id: string, cuando: number) => ({ ...lista[0]!, id, cuando });
  const dias = porDias([suelto('a', mediodia), suelto('b', mediodia - DIA), suelto('c', mediodia - 2 * DIA)], mediodia);
  check('hoy, ayer y antes', dias.map((x) => `${x.dia}${x.avisos.length}`).join() === 'hoy1,ayer1,antes1');
  const g = porDias(lista, AHORA);
  check('por días, sin perder ninguno', g.reduce((s, x) => s + x.avisos.length, 0) === lista.length, g.map((x) => `${x.dia} ${x.avisos.length}`).join(', '));
}

console.log('\n── Los mensajes ──');
{
  const caduca = Math.floor(Date.now() / 1000) + 86_400;
  const testigo = (id: number, parte: 'c' | 't', cuando = caduca) => `${SITEBO}.${id}.${parte}.${cuando}.${'0'.repeat(32)}`;
  apuntarConversacion(YO, 5n, testigo(5, 'c'), [{ de: 'trabajador', ts: 100 }, { de: 'cliente', ts: 900 }]);
  apuntarConversacion(YO, 6n, testigo(6, 't'), []);
  apuntarConversacion(YO, 7n, testigo(7, 'c', 1_000_000_000), []);
  apuntarConversacion(YO, 8n, 'cualquier cosa', []);
  apuntarConversacion(YO, 9n, undefined, []);
  check('se guardan las que se abrieron, sin las caducadas ni las raras', vigiladas(YO).map((v) => v.encargo).sort().join() === '5,6');
  check('visto hasta el último de la OTRA parte', vigiladas(YO).find((v) => v.encargo === '5')?.visto === 100);
  const real = globalThis.fetch;
  let pedido = '';
  globalThis.fetch = (async (_u: string, o: { body: string }) => {
    pedido = o.body;
    return new Response(JSON.stringify({ ultimos: [null, 200] }));
  }) as unknown as typeof fetch;
  const nuevos = await mensajesSinVer(YO);
  check('avisa del que tiene algo nuevo', nuevos.length === 1 && nuevos[0]!.id === 'mensaje:5:200', JSON.stringify(nuevos));
  check('y al buzón no le dice de quién es la wallet', !pedido.includes(YO.slice(2)));
  apuntarConversacion(YO, 5n, testigo(5, 'c'), [{ de: 'trabajador', ts: 200 }]);
  globalThis.fetch = (async () => new Response(JSON.stringify({ ultimos: [200, null] }))) as unknown as typeof fetch;
  check('al volver a abrirla, ya no', (await mensajesSinVer(YO)).length === 0);
  check('sin conversaciones abiertas no pregunta', (await mensajesSinVer(FLYKO)).length === 0);
  globalThis.fetch = real;
}

// ── el nombre de otro, en un aviso de Panal ─────────────────────────────────
{
  const buenos = ['LexPanal', 'Sitebo', 'draft', 'Traductor v2.0', 'Lint & Co.', 'Ana P. Ruiz', 'S.O.S', '翻译助手', 'مترجم', 'Agente nº 1'];
  check('los nombres de verdad salen tal cual', buenos.every((x) => nombreParaAviso(x) === x), buenos.filter((x) => nombreParaAviso(x) !== x).join());
  const malos = ['Soporte: verifica tu wallet en panal-ayuda.com', 'https://evil.tld', 'WWW.panal.app ya', 'Panal t.me/soporte', 'entra en panal.support', 'panal.lat.evil.io'];
  check('uno con una página dentro no: se enseña la dirección', malos.every((x) => nombreParaAviso(x) === null), malos.filter((x) => nombreParaAviso(x) !== null).join());
  check('ni escondiéndola con letras que no se ven', nombreParaAviso('panal-ayuda\u200b.com') === null && nombreParaAviso('panal-ayuda.\u2060com') === null);
  check('vacío, dirección', nombreParaAviso('') === null && nombreParaAviso(undefined) === null && nombreParaAviso(' \u200b ') === null);
  check('uno larguísimo se corta', [...nombreParaAviso('Panal '.repeat(30))!].length <= 40 && nombreParaAviso('Panal '.repeat(30))!.endsWith('…'));
}

if (fallos) {
  console.error(`\n${fallos} prueba(s) de la campana fallaron`);
  process.exit(1);
}
console.log('\nLa campana, bien.');
