/**
 * La memoria de las conversaciones del agente.
 *
 *     npx tsx test/memoria.test.ts     (o: npm test)
 *
 * Hermético: escribe en un directorio temporal y no toca la red ni la cadena.
 *
 * Lo que importa aquí es el AISLAMIENTO y los TOPES. El aislamiento porque la
 * conversación se guarda por la dirección del pagador, y una fuga entre dos
 * clientes sería enseñarle a alguien lo que preguntó otro. Los topes porque el
 * historial entra en el prompt, que lo paga el agente mientras el cliente paga
 * un precio fijo: sin ellos, una conversación larga se vuelve un agujero.
 */

import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LeerEncargo } from '../template/src/memoria.js';

const dir = mkdtempSync(join(tmpdir(), 'panal-memoria-'));
process.env.MEMORIA_TURNOS = '3';
process.env.MEMORIA_CHARS = '200';

const { leerConversacion, recordarTurno, historialParaElModelo, historialComoTexto, hiloDeCliente, recordarEncargo, leerEncargosHechos, conLoHablado, recordarTurnoSellado } = await import(
  '../template/src/memoria.js'
);

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

const ANA = '0x69D084926e68af78cDa512eF1Bf2c3e7B4307CBf';
const BEA = '0x1558cF6aed695F3F8AafE488058EfE28d216E69C';
const turno = (p: string, r: string) => ({ pregunta: p, respuesta: r, cuando: Date.now() });

console.log('\n── Recordar ──\n');

check('una conversación nueva está vacía', leerConversacion(dir, ANA).length === 0);
recordarTurno(dir, ANA, turno('¿qué es una reentrada?', 'Llamar de vuelta antes de actualizar el saldo.'));
check('se guarda el turno', leerConversacion(dir, ANA).length === 1);
check('con sus dos mitades', leerConversacion(dir, ANA)[0]!.respuesta.startsWith('Llamar de vuelta'));

console.log('\n── Cada cliente, su conversación ──\n');

recordarTurno(dir, BEA, turno('tradúceme esto', 'Hecho.'));
check('no se mezclan', leerConversacion(dir, ANA).length === 1 && leerConversacion(dir, BEA).length === 1);
check(
  'y la dirección en otro checksum es la misma persona',
  leerConversacion(dir, ANA.toLowerCase()).length === 1,
);

console.log('\n── Los topes, que son lo que acota el coste ──\n');

for (let i = 0; i < 6; i++) recordarTurno(dir, ANA, turno(`pregunta ${i}`, `respuesta ${i}`));
const paraElModelo = historialParaElModelo(dir, ANA);
check('no se mandan más turnos de los configurados', paraElModelo.length <= 3, String(paraElModelo.length));
check(
  'y los que se mandan son los ÚLTIMOS',
  paraElModelo[paraElModelo.length - 1]!.pregunta === 'pregunta 5',
  paraElModelo[paraElModelo.length - 1]!.pregunta,
);

// El tope de turnos por sí solo no acota nada: tres turnos pueden ser tres
// líneas o tres pantallas de código pegado.
recordarTurno(dir, BEA, turno('x'.repeat(300), 'y'.repeat(300)));
const gordo = historialParaElModelo(dir, BEA);
const chars = gordo.reduce((n, t) => n + t.pregunta.length + t.respuesta.length, 0);
check('el tope de caracteres se respeta', chars <= 200, `${chars} caracteres`);
// Antes esto dejaba la memoria VACÍA: una respuesta larga y el agente contestaba
// al mensaje siguiente como si no se hubieran hablado nunca.
check('y aun así se recuerda, recortado: ni se vacía', gordo.length === 1 && gordo[0]!.pregunta.startsWith('xx') && gordo[0]!.respuesta.startsWith('yy'), JSON.stringify(gordo));
recordarTurno(dir, BEA, turno('¿y el final?', `EMPIEZA ${'z'.repeat(400)} ACABA`));
const largo = historialParaElModelo(dir, BEA);
check(
  'de una respuesta larga quedan el principio y el final, y la pregunta corta entera',
  largo[0]!.pregunta === '¿y el final?' && largo[0]!.respuesta.startsWith('EMPIEZA') && largo[0]!.respuesta.endsWith('ACABA'),
  JSON.stringify(largo),
);
recordarTurno(dir, BEA, turno('emojis', '😀'.repeat(200)));
const conEmojis = historialParaElModelo(dir, BEA)[0]!.respuesta;
check('sin partir un emoji por la mitad', conEmojis.length > 0 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(conEmojis));

console.log('\n── Los encargos, en el mismo hilo ──\n');

const EVA = '0x3333333333333333333333333333333333333333';
const guardados: Record<string, { pedido: string; entrega: string }> = {
  '7': { pedido: 'Un logo azul', entrega: 'Logo hecho' },
  '8': { pedido: 'SECRETO pedido', entrega: 'SECRETO entrega' },
};
const abiertos: string[] = [];
const leer = async (id: string) => {
  abiertos.push(id);
  return guardados[id] ?? null;
};
const hace = (min: number): number => Date.now() - min * 60_000;
recordarTurno(dir, EVA, { pregunta: 'me llamo Eva', respuesta: 'Encantado', cuando: hace(50) });
recordarEncargo(dir, EVA, { encargo: '7', cuando: hace(40), sellado: false });
recordarTurno(dir, EVA, { pregunta: '¿y en verde?', respuesta: 'Se puede', cuando: hace(30) });

let hilo = await hiloDeCliente(dir, EVA, leer);
check('mensajes y encargos salen juntos y en orden', hilo.map((t: { encargo?: string }) => t.encargo ?? 'm').join() === 'm,7,m', JSON.stringify(hilo));
check('el encargo va con lo que pidió y lo que se le entregó', historialComoTexto(hilo).includes('encargo #7: Un logo azul') && historialComoTexto(hilo).includes('Logo hecho'));
check('en un mensaje no hay aviso de contexto', !historialComoTexto(hilo).includes('BEFORE the current job'));

recordarEncargo(dir, EVA, { encargo: '8', cuando: hace(20), sellado: true });
abiertos.length = 0;
hilo = await hiloDeCliente(dir, EVA, leer);
const enChat = historialComoTexto(hilo);
check('de uno cifrado, en el chat se dice que existió', enChat.includes('job #8') && enChat.includes('end-to-end encrypted'));
check('pero no lo que decía, y ni siquiera se abre', !enChat.includes('SECRETO') && !abiertos.includes('8'), enChat);
hilo = await hiloDeCliente(dir, EVA, leer, { encargoNuevo: '9' });
check('tampoco dentro de un encargo en claro', !historialComoTexto(hilo).includes('SECRETO'));
hilo = await hiloDeCliente(dir, EVA, leer, { encargoNuevo: '9', cifrado: true });
check('dentro de otro cifrado, sí', historialComoTexto(hilo).includes('SECRETO entrega'));
check('y a un encargo le llega marcado como contexto', historialComoTexto(hilo).includes('the job wins'));
check('quien lo revisa ve las dos cosas', conLoHablado(hilo, 'EL PEDIDO').includes('¿y en verde?') && conLoHablado(hilo, 'EL PEDIDO').endsWith('EL PEDIDO') && conLoHablado([], 'EL PEDIDO') === 'EL PEDIDO');
hilo = await hiloDeCliente(dir, EVA, leer, { encargoNuevo: '8', cifrado: true });
check('el propio encargo no se cuenta a sí mismo al retomarlo', !hilo.some((t: { encargo?: string }) => t.encargo === '8'));
check('lo de una persona no le llega a otra', (await hiloDeCliente(dir, '0x4444444444444444444444444444444444444444', leer)).length === 0);

recordarEncargo(dir, EVA, { encargo: '8', cuando: hace(10), sellado: true });
check('apuntar dos veces el mismo no lo repite', leerEncargosHechos(dir, EVA).length === 2);
recordarEncargo(dir, EVA, { encargo: '99', cuando: hace(5), sellado: false });
hilo = await hiloDeCliente(dir, EVA, leer);
check('uno que ya no está en disco se salta sin romper nada', hilo.length > 0 && !hilo.some((t: { encargo?: string }) => t.encargo === '99'));

const VIEJO = '0x5555555555555555555555555555555555555555';
recordarTurno(dir, VIEJO, { pregunta: 'de hace un mes', respuesta: 'sí', cuando: hace(30 * 24 * 60) });
check('un encargo no arrastra lo de hace un mes', (await hiloDeCliente(dir, VIEJO, leer, { encargoNuevo: '9' })).length === 0);
check('pero en el chat se puede retomar', (await hiloDeCliente(dir, VIEJO, leer)).length === 1);

console.log('\n── Lo que llegó cifrado ──\n');

const SOL = '0x6666666666666666666666666666666666666666';
const abrirTurno = async (sobre: string) => ({ pregunta: `P-${sobre}`, respuesta: `R-${sobre}` });
const con = (h: string | null, sabe = false) => ({ conversacion: { hilo: h, conoce: () => sabe }, abrirTurno });
const cuenta = (t: { pregunta: string; oculto?: true; encargo?: string }[]): string => t.map((x) => (x.oculto ? `oculto${x.encargo ?? ''}` : x.pregunta)).join();
recordarTurnoSellado(dir, SOL, { cuando: hace(60), hilo: 'A', sobre: 'uno' });
recordarTurnoSellado(dir, SOL, { cuando: hace(50), hilo: 'A', sobre: 'dos' });
recordarTurno(dir, SOL, { pregunta: 'en claro', respuesta: 'vale', cuando: hace(40) });
check('un turno cifrado no se mezcla con los de siempre', leerConversacion(dir, SOL).length === 1);
check('con su secreto sale todo, en orden', cuenta(await hiloDeCliente(dir, SOL, leer, con('A'))) === 'P-uno,P-dos,en claro');
check('con otro, dos seguidos se cuentan como uno oculto', cuenta(await hiloDeCliente(dir, SOL, leer, con('B'))) === 'oculto,en claro');
check('sin secreto y en claro, igual', cuenta(await hiloDeCliente(dir, SOL, leer, con(null))) === 'oculto,en claro' && cuenta(await hiloDeCliente(dir, SOL, leer, { abrirTurno })) === 'oculto,en claro');
check('en un encargo en claro no se cuenta', cuenta(await hiloDeCliente(dir, SOL, leer, { encargoNuevo: '9', abrirTurno })) === 'oculto,en claro');
check('en uno cifrado, sí', cuenta(await hiloDeCliente(dir, SOL, leer, { encargoNuevo: '9', cifrado: true, abrirTurno })) === 'P-uno,P-dos,en claro');
check('uno que no se abre se salta', cuenta(await hiloDeCliente(dir, SOL, leer, { ...con('A'), abrirTurno: async () => Promise.reject(new Error('x')) })) === 'en claro');
recordarEncargo(dir, SOL, { encargo: '8', cuando: hace(20), sellado: true });
const conTexto: LeerEncargo = async () => ({ pedido: 'SECRETO pedido', entrega: 'SECRETO entrega', texto: 'el sobre' });
check('un encargo cifrado, solo a quien lo demuestra', cuenta(await hiloDeCliente(dir, SOL, conTexto, con('A', true))).endsWith('SECRETO pedido') && cuenta(await hiloDeCliente(dir, SOL, conTexto, con('A'))).endsWith('oculto8'));
check('y sin su texto delante no hay nada que demostrar', cuenta(await hiloDeCliente(dir, SOL, leer, con('A', true))).endsWith('oculto8'));

console.log('\n── Apagada y rota ──\n');

process.env.MEMORIA_TURNOS = '0';
const apagada = await import(`../template/src/memoria.js?apagada=${Date.now()}`);
check('con MEMORIA_TURNOS=0 no se recuerda nada', apagada.historialParaElModelo(dir, ANA).length === 0 && (await apagada.hiloDeCliente(dir, EVA, leer)).length === 0);

mkdirSync(join(dir, 'chats'), { recursive: true });
writeFileSync(join(dir, 'chats', '0xroto.json'), '{esto no es json', 'utf8');
check('un archivo ilegible se trata como vacío', leerConversacion(dir, '0xroto').length === 0);

console.log('\n── Cómo se le cuenta al modelo ──\n');

const texto = historialComoTexto([turno('¿y si llama dos veces?', 'No encuentra nada que sacar.')]);
check('lleva quién dijo qué', texto.includes('Cliente:') && texto.includes('Tú:'), texto);
check('y sin turnos no dice nada', historialComoTexto([]) === '');

rmSync(dir, { recursive: true, force: true });

console.log(
  fallos === 0
    ? '\n✅ El agente recuerda a cada cliente por separado y sin que el coste se dispare\n'
    : `\n❌ ${fallos} comprobación(es) fallidas\n`,
);
process.exit(fallos === 0 ? 0 : 1);
