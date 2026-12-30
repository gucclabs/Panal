#!/usr/bin/env node
/**
 * ¿Sigue Panal en pie? Mira la web, la API, el buzón, el MCP y los agentes, y
 * avisa por Telegram cuando algo deja de contestar y cuando vuelve.
 *
 *     node bot/deploy/avisos.mjs configurar   pide el bot de Telegram y manda una prueba
 *     node bot/deploy/avisos.mjs mirar        una vuelta: para cron, cada 5 minutos
 *     node bot/deploy/avisos.mjs servicio     mira solo y recoge los avisos de los agentes
 *
 * Una máquina no puede avisar de que se ha caído ella: esto va en dos, y cada una
 * mira a las demás. El horario de GitHub Actions no vale para enterarse pronto:
 * un flujo «cada hora» llegó a correr tres veces en un día.
 *
 * Solo avisa si falla tres veces seguidas, y una vez por caída (repite a las seis
 * horas si sigue). Sin dependencias: corre con el Node que haya.
 *
 *   AVISOS_ENV      dónde están TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID
 *                   (por defecto /root/.config/panal/avisos.env; si no, bot/.env)
 *   AVISOS_ESTADO   dónde apunta qué está caído (/var/lib/panal-avisos/estado.json)
 *   AVISOS_PUERTO   en `servicio`, dónde escucha a los agentes (127.0.0.1:8899):
 *                   en el .env de cada uno, AVISOS_URL=http://127.0.0.1:8899/aviso
 *
 * El token no sale nunca en un aviso, en un registro ni en la línea de comandos.
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const ENV = process.env.AVISOS_ENV ?? '/root/.config/panal/avisos.env';
const ESTADO = process.env.AVISOS_ESTADO ?? '/var/lib/panal-avisos/estado.json';
const PUERTO = Number(process.env.AVISOS_PUERTO ?? 8899);
const TELEGRAM = process.env.AVISOS_TELEGRAM ?? 'https://api.telegram.org';
const CADA_MS = 3 * 60_000;
const REPETIR_MS = 6 * 3_600_000;

// ---------------------------------------------------------------------------
// Telegram
// ---------------------------------------------------------------------------

/** Solo las dos variables, de un archivo `.env`. */
function credenciales() {
  for (const archivo of [ENV, join(AQUI, '..', '.env')]) {
    if (!existsSync(archivo)) continue;
    const texto = readFileSync(archivo, 'utf8');
    const de = (n) => new RegExp(`^${n}=["']?([^"'\\s#]+)`, 'm').exec(texto)?.[1];
    const [token, chat] = [de('TELEGRAM_BOT_TOKEN'), de('TELEGRAM_CHAT_ID')];
    if (token && chat) return { token, chat };
  }
  return null;
}

export async function avisar(texto, cred = credenciales()) {
  console.log(`${new Date().toISOString()} ${texto.replace(/\n/g, ' · ')}`);
  if (!cred) {
    console.log('  (sin Telegram: node bot/deploy/avisos.mjs configurar)');
    return false;
  }
  try {
    const r = await fetch(`${TELEGRAM}/bot${cred.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: cred.chat, text: texto.slice(0, 3500), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) console.log(`  Telegram contestó ${r.status}`);
    return r.ok;
  } catch (e) {
    // Sin el mensaje del error: puede llevar la dirección, y en ella va el token.
    console.log(`  no se pudo avisar por Telegram (${e?.name ?? 'error'})`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Qué se mira. Cada una devuelve null si está bien, o qué le pasa.
// ---------------------------------------------------------------------------

const pide = async (url) => {
  const r = await fetch(url, { cache: 'no-store', headers: { 'user-agent': 'panal-avisos' }, signal: AbortSignal.timeout(15_000) });
  return { estado: r.status, texto: await r.text() };
};
const json = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

/** Bloques de Monad que puede ir por detrás el índice: unos 15 minutos. */
const ATRASO = 2_400;

export function comprobaciones({ web = 'https://panal.lat', api = 'https://api.panal.lat', mcp = 'https://mcp.panal.lat', bot = 'https://bot.panal.lat', rpc = 'https://rpc.monad.xyz' } = {}) {
  return {
    'La web': async () => {
      const r = await pide(`${web}/mercado`);
      return r.estado === 200 && r.texto.includes('id="root"') ? null : `contesta ${r.estado}`;
    },
    'El índice (la lista de agentes)': async () => {
      const r = await pide(`${api}/index/agents?page=0&limit=1`);
      const d = json(r.texto);
      if (r.estado !== 200 || !(d?.total > 0)) return `contesta ${r.estado}`;
      // Si el nodo no contesta no se puede saber: no es culpa del índice.
      const n = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}', signal: AbortSignal.timeout(10_000) }).then((x) => x.json()).catch(() => null);
      const atraso = n?.result ? Number(BigInt(n.result)) - d.lastBlock : 0;
      return atraso > ATRASO ? `va ${atraso} bloques por detrás` : null;
    },
    'El buzón': async () => {
      const r = await pide(`${api}/buzon/health`);
      const d = json(r.texto);
      if (r.estado !== 200 || d?.ok !== true) return `contesta ${r.estado}`;
      return d.antivirus === 'activo' ? null : `el antivirus está ${d.antivirus ?? 'sin decir'}: rechaza archivos`;
    },
    'El conector MCP': async () => {
      const r = await pide(`${mcp}/health`);
      return r.estado === 200 ? null : `contesta ${r.estado}`;
    },
    LexPanal: async () => {
      const r = await pide(`${bot}/agent.json`);
      return r.estado === 200 ? null : `contesta ${r.estado}`;
    },
  };
}

/** Los agentes que opera Panal: los del catálogo cuyo servidor cuelga de nuestro dominio. */
export async function agentesNuestros(api = 'https://api.panal.lat', dominio = '.panal.lat') {
  const d = json((await pide(`${api}/index/agents?page=0&limit=500&cadena=todas`)).texto);
  const casa = (u) => {
    try {
      const { hostname: h, origin } = new URL(u);
      return h.endsWith(dominio) && !h.startsWith('api.') && !h.startsWith('bot.') ? origin : null;
    } catch {
      return null;
    }
  };
  return (d?.agents ?? []).map((a) => ({ nombre: a.name, url: casa(a.botUrl ?? '') })).filter((a) => a.url);
}
const deAgente = (url) => async () => {
  const r = await pide(`${url}/health`);
  if (r.estado === 200 && json(r.texto)?.ok === true) return null;
  return r.estado === 503 ? 'está en pausa o apagándose' : `contesta ${r.estado}`;
};

/** El disco, y si la copia de seguridad (`src/respaldo.ts`) dejó de hacerse. Donde no se hace, no se mira. */
export function deEstaMaquina({ raiz = '/', copia = join(dirname(ESTADO), 'respaldo.ok'), ahora = Date.now() } = {}) {
  const d = statfsSync(raiz);
  const usado = Math.round((1 - d.bavail / d.blocks) * 100);
  if (usado >= 92) return `el disco está al ${usado} %`;
  const horas = existsSync(copia) ? Math.round((ahora - statSync(copia).mtimeMs) / 3_600_000) : 0;
  return horas > 30 ? `la copia de seguridad lleva ${horas} h sin hacerse` : null;
}

// ---------------------------------------------------------------------------
// Una vuelta
// ---------------------------------------------------------------------------

function leerEstado() {
  try {
    return JSON.parse(readFileSync(ESTADO, 'utf8'));
  } catch {
    return { caidos: {}, agentes: [] };
  }
}
function guardarEstado(e) {
  mkdirSync(dirname(ESTADO), { recursive: true });
  writeFileSync(`${ESTADO}.tmp`, JSON.stringify(e));
  renameSync(`${ESTADO}.tmp`, ESTADO);
}

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function probar(f, espera) {
  let mal = '';
  for (let i = 0; i < 3; i++) {
    if (i) await dormir(espera);
    try {
      const r = await f();
      if (r === null) return null;
      mal = r;
    } catch (e) {
      mal = e?.name === 'TimeoutError' ? 'no contesta' : 'no se puede conectar';
    }
  }
  return mal;
}

/** Mira todo y dice qué ha cambiado. `ahora` y `espera` son para las pruebas. */
export async function vuelta({ sitios, ahora = Date.now(), espera = 20_000, manda = avisar, maquina = deEstaMaquina } = {}) {
  const estado = leerEstado();
  const lista = { ...comprobaciones(sitios) };
  // Si el índice no contesta, los agentes se miran con la lista de la última vez:
  // que se caiga la API no puede dejar de vigilar lo demás.
  const nuestros = await agentesNuestros(sitios?.api, sitios?.dominio).catch(() => []);
  if (nuestros.length) estado.agentes = nuestros;
  for (const a of estado.agentes) lista[`El agente ${a.nombre}`] = deAgente(a.url);
  lista[`El servidor ${hostname()}`] = async () => maquina();

  const resultado = Object.fromEntries(await Promise.all(Object.entries(lista).map(async ([n, f]) => [n, await probar(f, espera)])));
  const [nuevos, vueltos, siguen] = [[], [], []];
  for (const [n, mal] of Object.entries(resultado)) {
    const antes = estado.caidos[n];
    if (mal && !antes) {
      estado.caidos[n] = { desde: ahora, dicho: ahora };
      nuevos.push(`${n}: ${mal}`);
    } else if (mal && ahora - antes.dicho >= REPETIR_MS) {
      antes.dicho = ahora;
      siguen.push(`${n}: ${mal} (desde hace ${Math.round((ahora - antes.desde) / 3_600_000)} h)`);
    } else if (!mal && antes) {
      delete estado.caidos[n];
      vueltos.push(`${n} (estuvo mal ${Math.max(1, Math.round((ahora - antes.desde) / 60_000))} min)`);
    }
  }
  // Un agente que ya no está en el catálogo no puede quedarse caído para siempre.
  for (const n of Object.keys(estado.caidos)) if (!(n in resultado)) delete estado.caidos[n];
  guardarEstado(estado);

  const partes = [];
  if (nuevos.length) partes.push(`🔴 Panal: algo no funciona\n${nuevos.join('\n')}`);
  if (siguen.length) partes.push(`🔴 Panal: sigue sin funcionar\n${siguen.join('\n')}`);
  if (vueltos.length) partes.push(`🟢 Panal: ya funciona\n${vueltos.join('\n')}`);
  for (const p of partes) await manda(p);
  return { resultado, partes };
}

// ---------------------------------------------------------------------------
// Los avisos de los agentes (AVISOS_URL)
// ---------------------------------------------------------------------------

/** Escucha solo en esta máquina. Lo repetido se dice una vez, y con un tope por hora. */
export function escucharAgentes({ puerto = PUERTO, manda = avisar, porHora = 20 } = {}) {
  const dichos = new Map();
  let deEstaHora = [];
  const s = createServer((q, r) => {
    if (q.method !== 'POST' || q.url !== '/aviso') return void r.writeHead(404).end();
    let cuerpo = '';
    q.on('data', (x) => {
      cuerpo += x;
      if (cuerpo.length > 20_000) q.destroy();
    });
    q.on('end', () => {
      r.writeHead(202).end();
      const texto = String(json(cuerpo)?.text ?? '').trim().slice(0, 1_500);
      if (!texto) return;
      const t = Date.now();
      for (const [k, v] of dichos) if (t - v > 3_600_000) dichos.delete(k);
      deEstaHora = deEstaHora.filter((x) => t - x < 3_600_000);
      if (dichos.has(texto)) return;
      dichos.set(texto, t);
      deEstaHora.push(t);
      if (deEstaHora.length > porHora + 1) return;
      void manda(deEstaHora.length > porHora ? '🟡 Los agentes están avisando mucho: el resto de esta hora, en sus registros.' : `🟡 Aviso de un agente\n${texto}`);
    });
  });
  s.listen(puerto, '127.0.0.1');
  return s;
}

// ---------------------------------------------------------------------------

/** Pregunta sin que se vea lo que se escribe. */
function preguntarOculto(texto) {
  return new Promise((ok) => {
    process.stdout.write(texto);
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {};
    rl.question('', (x) => {
      rl.close();
      process.stdout.write('\n');
      ok(x.trim());
    });
  });
}

async function configurar() {
  console.log('1. En Telegram, habla con @BotFather, escribe /newbot y sigue los pasos. Te da un token.');
  console.log('2. Abre el chat de tu bot nuevo y escríbele «hola».');
  const token = await preguntarOculto('3. Pega aquí el token (no se ve al escribir) y pulsa Enter: ');
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) return void console.log('Eso no parece un token de @BotFather. No se ha guardado nada.');
  const r = await fetch(`${TELEGRAM}/bot${token}/getUpdates`, { signal: AbortSignal.timeout(15_000) }).then((x) => x.json()).catch(() => null);
  const chat = r?.result?.map((u) => u.message?.chat).filter((c) => c?.type === 'private').at(-1);
  if (!chat) return void console.log('El bot no ha recibido tu «hola». Escríbeselo y vuelve a empezar.');
  mkdirSync(dirname(ENV), { recursive: true });
  writeFileSync(ENV, `TELEGRAM_BOT_TOKEN=${token}\nTELEGRAM_CHAT_ID=${chat.id}\n`, { mode: 0o600 });
  chmodSync(ENV, 0o600);
  const bien = await avisar(`🟢 Panal: los avisos de ${hostname()} ya llegan aquí.`, { token, chat: chat.id });
  console.log(bien ? 'Listo: te acaba de llegar un mensaje de prueba.' : 'Guardado, pero el mensaje de prueba no salió.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const orden = process.argv[2];
  if (orden === 'configurar') await configurar();
  else if (orden === 'mirar') {
    const { resultado } = await vuelta();
    const mal = Object.entries(resultado).filter(([, m]) => m);
    console.log(mal.length ? mal.map(([n, m]) => `${n}: ${m}`).join('\n') : `Todo bien: ${Object.keys(resultado).length} cosas miradas.`);
  } else if (orden === 'servicio') {
    escucharAgentes();
    console.log(`Avisos: miro cada ${CADA_MS / 60_000} min y escucho a los agentes en 127.0.0.1:${PUERTO}.`);
    for (;;) {
      await vuelta().catch((e) => console.log(`la vuelta falló: ${e?.message ?? e}`));
      await dormir(CADA_MS);
    }
  } else {
    console.log('uso: avisos.mjs configurar | mirar | servicio');
    process.exitCode = 1;
  }
}
