/**
 * Lo que evita que alguien pague y se quede sin respuesta, y `npm run doctor`.
 *
 *   npx tsx test/operacion.test.ts
 *
 * HERMÉTICO: los servidores que hacen falta se levantan aquí, en 127.0.0.1.
 */

import { createServer, type RequestListener, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apagarEnOrden, atenderSenales, conPlazo, ipDelCliente, PlazoAgotado, plazoApagadoMs, plazoX402Ms, proxiesDelante } from '../template/src/operacion.js';
import { informe, revisarEndpoint, revisarEntorno, revisarLocal, revisarTls, revisarUsuario } from '../template/src/doctor.js';

let failures = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`✅ ${label}${detail ? `: ${detail}` : ''}`);
  else {
    failures += 1;
    console.error(`❌ ${label}${detail ? `: ${detail}` : ''}`);
    // En GitHub, además como anotación: se lee sin abrir el registro del trabajo.
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${label.replace(/[\r\n:,]/g, ' ')}::${detail.replace(/\r?\n/g, ' ').slice(0, 600) || 'falló'}`);
  }
}
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function servidor(h: RequestListener): Promise<{ server: Server; base: string }> {
  const server = createServer(h);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const dir = server.address();
  return { server, base: `http://127.0.0.1:${typeof dir === 'object' ? dir?.port : 0}` };
}

async function main(): Promise<void> {
  console.log('── plazos ──');
  check('por defecto, 100 s', plazoX402Ms({}) === 100_000);
  check('se puede bajar para Cloudflare', plazoX402Ms({ X402_PLAZO_SEGUNDOS: '85' }) === 85_000);
  check('no pasa de lo que promete la cotización', plazoX402Ms({ X402_PLAZO_SEGUNDOS: '900' }) === 110_000);
  check('ni baja de lo razonable', plazoX402Ms({ X402_PLAZO_SEGUNDOS: '1' }) === 5_000);
  check('un valor raro es el de por defecto', plazoX402Ms({ X402_PLAZO_SEGUNDOS: 'mucho' }) === 100_000);
  check('el apagado espera 110 s', plazoApagadoMs({}) === 110_000);

  console.log('\n── conPlazo ──');
  check('devuelve lo que llega a tiempo', (await conPlazo(Promise.resolve('hola'), 100)) === 'hola');
  const lento = await conPlazo(new Promise((r) => setTimeout(() => r('tarde'), 500)), 30).catch((e: unknown) => e);
  check('corta lo que no llega', lento instanceof PlazoAgotado, String(lento));
  const propio = await conPlazo(Promise.reject(new Error('el modelo reventó')), 100).catch((e: Error) => e.message);
  check('un fallo del trabajo sigue siendo ese fallo', propio === 'el modelo reventó');
  const sueltos: unknown[] = [];
  const oyente = (e: unknown): void => void sueltos.push(e);
  process.on('unhandledRejection', oyente);
  await conPlazo(
    new Promise((_, no) => setTimeout(() => no(new Error('falla después del plazo')), 40)),
    10,
  ).catch(() => undefined);
  await espera(80);
  process.off('unhandledRejection', oyente);
  check('si falla después del plazo, no tumba el proceso', sueltos.length === 0, `${sueltos.length} sin atender`);

  console.log('\n── apagarEnOrden ──');
  {
    let ocupado = true;
    let codigo: number | null = null;
    let idles = 0;
    let cerrar: () => void = () => undefined;
    const server = {
      close: (cb?: () => void) => {
        cerrar = cb ?? (() => undefined);
        return server;
      },
      closeIdleConnections: () => void (idles += 1),
    };
    apagarEnOrden({ server: server as never, ocupado: () => ocupado, plazoMs: 5_000, salir: (c) => (codigo = c), log: () => undefined, intervaloMs: 10 });
    await espera(60);
    check('no sale mientras haya algo en curso', codigo === null);
    check('y va soltando las conexiones que no hacen nada', idles > 1, `${idles}`);
    ocupado = false;
    cerrar();
    await espera(60);
    check('al acabar y cerrar, sale limpio', codigo === 0, String(codigo));
  }
  {
    let codigo: number | null = null;
    const server = { close: () => server, closeIdleConnections: () => undefined };
    apagarEnOrden({ server: server as never, ocupado: () => true, plazoMs: 40, salir: (c) => (codigo = c), log: () => undefined, intervaloMs: 10 });
    await espera(120);
    check('con trabajo atascado, sale al agotar el plazo', codigo === 0, String(codigo));
  }

  console.log('\n── las señales ──');
  {
    let t = 0;
    const veces: string[] = [];
    let ya = 0;
    const senal = atenderSenales({ apagar: (s) => veces.push(s), salirYa: () => (ya += 1), ahora: () => t });
    senal('SIGINT');
    t = 20;
    senal('SIGINT'); // Ctrl+C: llega a tsx y al proceso, y tsx la reenvía
    check('la señal repetida enseguida no corta nada', veces.length === 1 && ya === 0, `${veces.length} apagados, ${ya} salidas`);
    t = 3_000;
    senal('SIGINT');
    check('un rato después es alguien con prisa', ya === 1);
  }

  console.log('\n── de quién es la petición ──');
  check('TRAS_PROXY: cuántos hay delante', [undefined, '', '0', '1', ' 2 ', '-1', '1.5', 'sí'].map(proxiesDelante).join() === '0,0,0,1,2,0,0,0');
  // Quien llama escribe la cabecera; el proxy apunta DETRÁS de quién le llegó.
  check('una IP inventada no cambia nada: vale la que apuntó tu proxy', ipDelCliente('1.2.3.4, 9.9.9.9', 1) === '9.9.9.9');
  check('con Cloudflare delante de tu proxy, la penúltima', ipDelCliente('1.2.3.4, 9.9.9.9, 172.64.0.1', 2) === '9.9.9.9');
  check('con menos direcciones que proxies, la primera', ipDelCliente('9.9.9.9', 2) === '9.9.9.9');
  check('sin proxy no se mira la cabecera', ipDelCliente('9.9.9.9', 0) === null);
  check('lo que no es una IP no vale', ipDelCliente('9.9.9.9, <script>', 1) === null && ipDelCliente(undefined, 1) === null && ipDelCliente(' , ', 1) === null);

  console.log('\n── doctor: el .env ──');
  const buena = `0x${'a'.repeat(64)}`;
  const entorno = revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x' });
  check('con clave, nada en contra', !informe(entorno).mal, informe(entorno).texto.trim());
  check('una clave mal formada es un fallo', informe(revisarEntorno({ AGENT_PRIVATE_KEY: '0x12' })).mal);
  check('Node 24 (OpenSSL 3.5): TLS poscuántico', revisarTls({ node: '24.19.0', openssl: '3.5.7' }).estado === 'ok');
  check('Node 22 (OpenSSL 3.0): aviso, sin fallo', revisarTls({ node: '22.12.0', openssl: '3.0.15+quic' }).estado === 'aviso');
  check('Node 20: aviso de que ya no tiene parches', /parches/.test(revisarTls({ node: '20.19.0', openssl: '3.0.15' }).detalle ?? ''));
  check('sin clave del modelo, solo un aviso', revisarEntorno({ AGENT_PRIVATE_KEY: buena }).some((f) => f.estado === 'aviso' && f.que === 'Clave del modelo'));
  check('ollama no pide clave', !revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_PROVIDER: 'ollama' }).some((f) => f.que === 'Clave del modelo'));
  check('un LLM_REASONING_EFFORT que no existe es un aviso', revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x', LLM_REASONING_EFFORT: 'rapido' }).some((f) => f.estado === 'aviso' && f.que === 'Razonamiento del modelo'));
  {
    const fila = revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x', LLM_REASONING_EFFORT: '\u001b[2J\u202enone' + 'x'.repeat(500) }).find((f) => f.que === 'Razonamiento del modelo');
    // eslint-disable-next-line no-control-regex
    check('el aviso no pinta caracteres de control ni bidi, y es corto', !!fila && !/[\u0000-\u001f\u202a-\u202e]/.test(fila.detalle ?? '') && (fila.detalle ?? '').length < 200);
  }
  check('LLM_REASONING_EFFORT=none no avisa', !revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x', LLM_REASONING_EFFORT: 'none' }).some((f) => f.que === 'Razonamiento del modelo'));
  check('HOST local sin TRAS_PROXY avisa', revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x', HOST: '127.0.0.1' }).some((f) => f.que === 'Proxy'));
  for (const n of ['1', '2']) {
    check(`con TRAS_PROXY=${n}, no`, !revisarEntorno({ AGENT_PRIVATE_KEY: buena, LLM_API_KEY: 'x', HOST: '127.0.0.1', TRAS_PROXY: n }).some((f) => f.que === 'Proxy'));
  }
  {
    // El dueño de data/ dice con qué usuario corre el agente; sin data/, quien ejecuta doctor.
    const sinData = join(tmpdir(), `sin-data-${process.pid}-${Date.now()}`);
    check('como root: aviso, no fallo', revisarUsuario(sinData, 0)?.estado === 'aviso' && !informe([revisarUsuario(sinData, 0)!]).mal);
    check('con otro usuario: bien', revisarUsuario(sinData, 1000)?.estado === 'ok');
    check('en Windows no hay root que mirar', revisarUsuario(sinData, null) === null);
    const data = mkdtempSync(join(tmpdir(), 'data-'));
    const mio = process.getuid?.();
    if (mio !== undefined) check('manda el dueño de data/, no quien ejecuta doctor', revisarUsuario(data, mio === 0 ? 1000 : 0)?.estado === (mio === 0 ? 'aviso' : 'ok'));
  }

  console.log('\n── doctor: lo que ve el mundo ──');
  const yo = '0x1111111111111111111111111111111111111111';
  const permitidas = 'content-type, x-payment, x-payment-payer';
  const agente = (o: { agent?: string; cors?: string | null; cotiza?: number } = {}): RequestListener => (req, res) => {
    if (req.method === 'OPTIONS') {
      if (o.cors !== null) {
        res.setHeader('access-control-allow-origin', 'https://panal.lat');
        res.setHeader('access-control-allow-headers', o.cors ?? permitidas);
      }
      res.writeHead(204).end();
    } else if (req.url === '/agent.json') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ agent: o.agent ?? yo }));
    } else if (req.url === '/health') {
      res.end('{"ok":true}');
    } else res.writeHead(o.cotiza ?? 402).end('{}');
  };
  const estadoDe = (f: { estado: string; que: string }[], que: string) => f.find((x) => x.que === que)?.estado;

  const sano = await servidor(agente());
  const a = await revisarEndpoint(sano.base, yo, true);
  check('sin https es un fallo', estadoDe(a, 'Endpoint https') === 'fallo');
  check('la dirección coincide', estadoDe(a, 'Endpoint público') === 'ok');
  check('CORS bien', estadoDe(a, 'CORS para la web') === 'ok');
  check('cotiza', estadoDe(a, 'Cotización x402') === 'ok');
  check('el agente local responde', (await revisarLocal(Number(new URL(sano.base).port))).estado === 'ok');
  sano.server.close();

  const ajeno = await servidor(agente({ agent: '0x2222222222222222222222222222222222222222' }));
  check('otra dirección es un fallo', estadoDe(await revisarEndpoint(ajeno.base, yo, false), 'Endpoint público') === 'fallo');
  ajeno.server.close();

  // El fallo de LexPanal: el servidor responde, el MCP funciona y un navegador no puede pagar.
  const sinCabeceras = await servidor(agente({ cors: 'content-type, x-panal-address' }));
  check('sin las cabeceras de pago, CORS falla', estadoDe(await revisarEndpoint(sinCabeceras.base, yo, false), 'CORS para la web') === 'fallo');
  sinCabeceras.server.close();

  const noCotiza = await servidor(agente({ cotiza: 500 }));
  check('si no cotiza, se dice', estadoDe(await revisarEndpoint(noCotiza.base, yo, true), 'Cotización x402') === 'fallo');
  noCotiza.server.close();

  const caido = await revisarEndpoint('https://127.0.0.1:1', yo, true);
  check('un endpoint caído es un fallo, sin reventar', estadoDe(caido, 'Endpoint público') === 'fallo');
  check('el agente sin arrancar es un aviso, no un fallo: se puede pasar desde otra máquina', (await revisarLocal(1)).estado === 'aviso');

  console.log('');
  if (failures === 0) console.log('✅ Operación: plazos, apagado y doctor');
  else {
    console.error(`❌ ${failures} comprobación(es) fallaron`);
    process.exitCode = 1;
  }
}

void main();
