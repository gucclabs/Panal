/**
 * Los avisos de que algo se ha caído: que salgan cuando toca, una sola vez, y
 * que no salgan cuando no.
 *
 *     node bot/scripts/test-avisos.mjs
 *
 * Todo contra un servidor de aquí que hace de web, API, agentes, nodo y Telegram.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'avisos-'));
const TOKEN = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
writeFileSync(join(dir, 'avisos.env'), `# notas\nTELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=42\nOTRA=no\n`);
process.env.AVISOS_ENV = join(dir, 'avisos.env');
process.env.AVISOS_ESTADO = join(dir, 'estado', 'estado.json');

let fallos = 0;
const check = (que, bien, detalle = '') => {
  if (!bien) fallos++;
  console.log(`${bien ? '✅' : '❌'} ${que}${bien ? '' : ` — ${detalle}`}`);
};

const telegram = [];
let mal = {};
let cabeza = 1_000;
const cuentas = {};
const servidor = createServer((q, r) => {
  let cuerpo = '';
  q.on('data', (x) => (cuerpo += x));
  q.on('end', () => {
    const u = q.url.split('?')[0];
    cuentas[u] = (cuentas[u] ?? 0) + 1;
    if (u.startsWith('/bot')) {
      telegram.push({ ruta: u, ...JSON.parse(cuerpo) });
      return r.end('{"ok":true}');
    }
    const m = mal[u];
    if (m === 'corta') return q.socket.destroy();
    if (typeof m === 'number') return r.writeHead(m).end('no');
    if (typeof m === 'string') return r.end(m);
    if (u === '/web/mercado') return r.end('<div id="root"></div>');
    if (u === '/api/index/agents')
      return r.end(JSON.stringify({ total: 3, lastBlock: 1_000, agents: [{ name: 'Uno', botUrl: `${B.replace('127.0.0.1', 'uno.localhost')}` }, { name: 'De otro', botUrl: 'https://agente.example' }, { name: 'Sin servidor', botUrl: null }] }));
    if (u === '/api/buzon/health') return r.end('{"ok":true,"antivirus":"activo"}');
    if (u === '/health') return r.end('{"ok":true}');
    if (u === '/rpc') return r.end(JSON.stringify({ result: `0x${cabeza.toString(16)}` }));
    r.end('{}');
  });
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const B = `http://127.0.0.1:${servidor.address().port}`;
process.env.AVISOS_TELEGRAM = B;
const { avisar, deEstaMaquina, escucharAgentes, vuelta } = await import('../deploy/avisos.mjs');
const sitios = { web: `${B}/web`, api: `${B}/api`, mcp: `${B}/mcp`, bot: `${B}/lex`, rpc: `${B}/rpc`, dominio: '.localhost' };
let disco = null;
const mira = (ahora, cambios = {}) => ((mal = cambios), vuelta({ sitios, ahora, espera: 1, maquina: () => disco }));
const T = 1_800_000_000_000;
const MIN = 60_000;

console.log('\n── Cuándo avisa ──');
let v = await mira(T);
check('todo bien: calla', v.partes.length === 0 && telegram.length === 0, JSON.stringify(v));
check('mira la web, el índice, el buzón, el MCP, LexPanal, nuestro agente y esta máquina', Object.keys(v.resultado).length === 7 && 'El agente Uno' in v.resultado, Object.keys(v.resultado).join());
check('los agentes de otros no se miran', !Object.keys(v.resultado).some((n) => n.includes('De otro')));
cuentas['/health'] = 0;
v = await mira(T + 5 * MIN, { '/health': 502 });
check('un agente caído: avisa', telegram.length === 1 && telegram[0].text.includes('El agente Uno: contesta 502') && telegram[0].chat_id === '42', JSON.stringify(telegram));
check('  después de tres intentos', cuentas['/health'] === 3, String(cuentas['/health']));
await mira(T + 10 * MIN, { '/health': 502 });
check('sigue caído: no repite', telegram.length === 1);
await mira(T + 6 * 60 * MIN + 6 * MIN, { '/health': 502 });
check('a las seis horas lo recuerda', telegram.length === 2 && telegram[1].text.includes('sigue sin funcionar') && telegram[1].text.includes('6 h'), telegram[1]?.text);
await mira(T + 7 * 60 * MIN);
check('vuelve: lo dice', telegram.length === 3 && telegram[2].text.includes('ya funciona') && telegram[2].text.includes('El agente Uno'), telegram[2]?.text);
await mira(T + 8 * 60 * MIN);
check('y calla', telegram.length === 3);

console.log('\n── Qué ve ──');
const uno = async (cambios, busca) => {
  const antes = telegram.length;
  await mira(T + 9 * 60 * MIN, cambios);
  const t = telegram.slice(antes).map((x) => x.text).join('\n');
  await mira(T + 9 * 60 * MIN + MIN);
  return t.includes(busca) ? '' : t || 'nada';
};
for (const [que, cambios, busca] of [
  ['la web contesta otra cosa', { '/web/mercado': 'mantenimiento' }, 'La web: contesta 200'],
  ['el buzón sin antivirus', { '/api/buzon/health': '{"ok":true,"antivirus":"caído"}' }, 'el antivirus está caído'],
  ['el conector', { '/mcp/health': 500 }, 'El conector MCP'],
  ['una conexión que se corta', { '/lex/agent.json': 'corta' }, 'LexPanal: no se puede conectar'],
  ['un agente en pausa', { '/health': 503 }, 'está en pausa'],
]) check(que, (await uno(cambios, busca)) === '', await uno(cambios, busca));
cabeza = 9_000;
check('el índice, atrasado', (await uno({}, 'x')) !== '' && telegram.at(-1).text.includes('8000 bloques por detrás'), telegram.at(-1).text);
cabeza = 1_000;
await mira(T + 10 * 60 * MIN);
check('  si el que falla es el nodo, no se le echa la culpa', (await uno({ '/rpc': 500 }, 'nada-de-esto')) === 'nada');
disco = 'el disco está al 95 %';
await mira(T + 11 * 60 * MIN);
check('el disco de esta máquina', telegram.at(-1).text.includes('al 95 %'));
disco = null;
await mira(T + 12 * 60 * MIN);
const n = telegram.length;
v = await mira(T + 13 * 60 * MIN, { '/api/index/agents': 502, '/health': 502 });
check('con la API caída sigue mirando a los agentes', telegram.length === n + 1 && telegram.at(-1).text.includes('El índice') && telegram.at(-1).text.includes('El agente Uno'), telegram.at(-1).text);

{
  const copia = join(dir, 'respaldo.ok');
  check('  donde no se hacen copias, no se queja', deEstaMaquina({ raiz: dir, copia })?.includes('copia') !== true);
  writeFileSync(copia, 'x');
  check('  una copia de anoche vale', deEstaMaquina({ raiz: dir, copia, ahora: Date.now() + 20 * 60 * MIN })?.includes('copia') !== true);
  check('  si lleva dos días sin hacerse, avisa', /copia de seguridad lleva 48 h|disco/.test(deEstaMaquina({ raiz: dir, copia, ahora: Date.now() + 48 * 60 * MIN }) ?? ''));
}

console.log('\n── Los avisos de los agentes ──');
const dichos = [];
const s = escucharAgentes({ puerto: 0, manda: async (t) => void dichos.push(t), porHora: 5 });
await new Promise((ok) => s.on('listening', ok));
const A = `http://127.0.0.1:${s.address().port}`;
const manda = (cuerpo, ruta = '/aviso', method = 'POST') => fetch(A + ruta, { method, ...(method === 'POST' ? { body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) } : {}) }).then((r) => r.status, () => 0);
check('solo escucha en esta máquina', s.address().address === '127.0.0.1');
await manda({ text: '#12: rechazado, pide programas dañinos', content: 'x' });
await manda({ text: '#12: rechazado, pide programas dañinos' });
check('lo repetido se dice una vez', dichos.length === 1 && dichos[0].includes('#12: rechazado'), JSON.stringify(dichos));
check('otra ruta o un GET, no', (await manda({ text: 'a' }, '/otra')) === 404 && (await manda(null, '/aviso', 'GET')) === 404);
await manda('esto no es json');
await manda({ text: '' });
await manda('x'.repeat(50_000));
check('lo que no se entiende no molesta', dichos.length === 1);
for (let i = 0; i < 30; i++) await manda({ text: `aviso ${i}` });
check('con un tope por hora, y diciéndolo', dichos.length === 6 && dichos.at(-1).includes('avisando mucho'), String(dichos.length));
s.close();

console.log('\n── El token ──');
const salida = [];
const original = console.log;
console.log = (...x) => salida.push(x.join(' '));
process.env.NADA = '1';
await avisar('prueba', { token: TOKEN, chat: '1' });
servidor.closeAllConnections();
await new Promise((ok) => servidor.close(ok));
await avisar('sin red', { token: TOKEN, chat: '1' });
console.log = original;
check('no sale en lo que se escribe, ni cuando falla', salida.length >= 3 && !salida.join('\n').includes(TOKEN.slice(0, 12)), salida.join(' | '));

rmSync(dir, { recursive: true, force: true });
console.log(fallos ? `\n❌ ${fallos} comprobación(es) fallaron` : '\n✅ Los avisos salen cuando toca');
process.exit(fallos ? 1 : 0);
