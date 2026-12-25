/**
 * ¿Está bien montado tu agente?
 *
 *   npm run doctor
 *
 * Solo mira, no firma ni gasta nada. Repásalo al desplegar y cuando algo no vaya:
 * cada fallo dice qué falta, en vez de tener que adivinarlo cuando un cliente ya
 * ha pagado. Sale con 1 si algo está mal, así que también sirve en un script.
 */

import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ESFUERZOS_DE_RAZONAMIENTO,
  NATIVE_CURRENCY,
  clavePoscuanticaDeSemilla,
  createPanalClient,
  esfuerzoDeRazonamiento,
  leerNivelesDeMetadata,
  type PanalClient,
} from '@panal/sdk';
import { formatEther } from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { probarLector, sondearLector } from './adjuntos.js';
import { plazoX402Ms, proxiesDelante } from './operacion.js';
import { ARCHIVO_SEMILLA, envAbierto, revisarSemilla } from './semilla.js';
import { configRegalo } from './regalo.js';
import { configAdjuntosGrandes } from './adjuntos-grandes.js';
import { antivirusDeClamd, comprobarClamd, problemaConClamd } from './antivirus.js';

export type Estado = 'ok' | 'aviso' | 'fallo';
export interface Fila {
  estado: Estado;
  que: string;
  detalle?: string;
}

/** Por debajo de esto una entrega puede no poder pagar su gas: Monad reserva el límite entero. */
const MON_MINIMO = 0.1;
const ORIGEN_DEL_PANEL = 'https://panal.lat';

/** Un valor del `.env` para pintarlo: sin caracteres de control ni de dirección, y corto. */
function visible(valor: string): string {
  // eslint-disable-next-line no-control-regex
  const limpio = valor.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '?');
  return limpio.length > 40 ? `${limpio.slice(0, 40)}…` : limpio;
}

/**
 * Si las conexiones de este Node van con intercambio de claves poscuántico.
 *
 * El cifrado de los encargos (X-Wing) es poscuántico con cualquier Node; el TLS
 * de las conexiones (a la cadena, al buzón, al modelo) depende del OpenSSL que
 * trae Node: desde el 3.5 (Node 24) negocia X25519MLKEM768 sin configurar
 * nada. Node 20 ya no recibe parches de seguridad (abril de 2026).
 */
export function revisarTls(versiones: { node: string; openssl?: string } = { node: process.versions.node, openssl: process.versions.openssl }): Fila {
  const que = 'TLS poscuántico';
  const [ma = 0, mi = 0] = (versiones.openssl ?? '0.0').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const mayorNode = Number.parseInt(versiones.node, 10) || 0;
  if (ma > 3 || (ma === 3 && mi >= 5)) return { estado: 'ok', que, detalle: `Node ${versiones.node} negocia X25519MLKEM768` };
  return {
    estado: 'aviso',
    que,
    detalle:
      mayorNode < 22
        ? `Node ${versiones.node} ya no recibe parches de seguridad y su TLS no es poscuántico: pasa a Node 24`
        : `con Node ${versiones.node} el TLS no es poscuántico (los encargos sí van cifrados con X-Wing): Node 24 lo trae solo`,
  };
}

/**
 * Con qué usuario corre el agente. Como root, quien lograra ejecutar código en
 * él —un archivo hecho para saltarse el lector, una dependencia comprometida—
 * leería la máquina entera: tus otras claves y las de otros agentes. Lo dice el
 * dueño de `data/`, donde escribe el agente (doctor puede correr con otro
 * usuario); si aún no existe, quien ejecuta esto. Es un aviso: no impide trabajar.
 */
export function revisarUsuario(dataDir: string, uidPropio: number | null = process.getuid?.() ?? null): Fila | null {
  if (uidPropio === null) return null; // Windows: no hay root que mirar
  let uid = uidPropio;
  try {
    uid = statSync(dataDir).uid;
  } catch {
    // Aún no hay data/: el agente no ha arrancado nunca.
  }
  const que = 'Usuario';
  return uid === 0
    ? { estado: 'aviso', que, detalle: 'el agente corre como root: si alguien lograra ejecutar código en él, leería toda la máquina. Dale un usuario propio (README, «Ni como root»)' }
    : { estado: 'ok', que, detalle: 'el agente no corre como root' };
}

/** Lo que se puede decir solo con el `.env`, sin red. */
export function revisarEntorno(env: NodeJS.ProcessEnv): Fila[] {
  const filas: Fila[] = [revisarTls()];
  const usuario = revisarUsuario(resolve(env.DATA_DIR?.trim() || './data'));
  if (usuario) filas.push(usuario);
  const clave = env.AGENT_PRIVATE_KEY?.trim();
  filas.push(
    clave && /^0x[0-9a-fA-F]{64}$/.test(clave)
      ? { estado: 'ok', que: 'Clave de la wallet' }
      : { estado: 'fallo', que: 'Clave de la wallet', detalle: 'AGENT_PRIVATE_KEY falta o no es 0x + 64 hex' },
  );
  if (!env.LLM_API_KEY?.trim() && env.LLM_PROVIDER?.trim() !== 'ollama') {
    filas.push({
      estado: 'aviso',
      que: 'Clave del modelo',
      detalle: 'LLM_API_KEY está vacía: si tu agente usa un modelo, fallará al trabajar',
    });
  }
  // El SDK ignora un valor que no conoce, en vez de mandarlo y hacer que el
  // proveedor rechace cada llamada: aquí se dice, para que no pase en silencio.
  const esfuerzo = env.LLM_REASONING_EFFORT?.trim();
  if (esfuerzo && !esfuerzoDeRazonamiento(esfuerzo)) {
    filas.push({
      estado: 'aviso',
      que: 'Razonamiento del modelo',
      // Sin caracteres de control ni de dirección: es texto del .env que se
      // pinta en la terminal de quien lo revisa.
      detalle: `LLM_REASONING_EFFORT="${visible(esfuerzo)}" no existe (${ESFUERZOS_DE_RAZONAMIENTO.join(', ')}): se ignora`,
    });
  }
  const local = env.HOST?.trim() === '127.0.0.1' || env.HOST?.trim() === 'localhost';
  if (local && proxiesDelante(env.TRAS_PROXY) === 0) {
    filas.push({
      estado: 'aviso',
      que: 'Proxy',
      detalle: 'HOST es local pero falta TRAS_PROXY=1 (o el número de proxies que tengas delante): el límite por IP contaría a todos tus clientes como uno',
    });
  }
  if (env.X402_PRICE?.trim()) {
    filas.push({ estado: 'ok', que: 'Plazo de las preguntas de pago', detalle: `${plazoX402Ms(env) / 1000} s (detrás de Cloudflare, 85)` });
  }
  filas.push(...revisarRegalo(env));
  try {
    const grandes = configAdjuntosGrandes(env);
    if (grandes) filas.push({ estado: 'ok', que: 'Adjuntos grandes', detalle: `hasta ${grandes / 1024 / 1024} MB por encargo, directos a este servidor y cifrados solo para ti` });
  } catch (err) {
    // El agente no arranca con esto mal: mejor saberlo aquí.
    filas.push({ estado: 'fallo', que: 'Adjuntos grandes', detalle: visible(err instanceof Error ? err.message : String(err)) });
  }
  return filas;
}

/**
 * La firma de prueba EICAR, la que todos los antivirus reconocen sin ser
 * malware. En dos trozos: entera en este archivo, algún antivirus marcaría el
 * propio paquete.
 */
const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR', '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('');

/**
 * El antivirus (antivirus.ts), si hay `CLAMD`: que conteste, y que de verdad
 * reconozca algo. Se le manda la firma de prueba EICAR, que no es malware:
 * un ClamAV sin firmas cargadas contesta «OK» a todo, y eso no protege.
 */
export async function revisarAntivirus(env: NodeJS.ProcessEnv, plazoMs = 10_000): Promise<Fila | null> {
  const destino = (env.CLAMD ?? '').trim();
  const que = 'Antivirus (ClamAV)';
  if (!destino || destino === 'off') return null;
  const problema = problemaConClamd(destino);
  // El agente no arranca con esto mal: mejor saberlo aquí.
  if (problema) return { estado: 'fallo', que, detalle: visible(problema) };
  if (!(await comprobarClamd(destino, plazoMs))) {
    return {
      estado: 'fallo',
      que,
      detalle: `no contesta en ${visible(destino)}: los encargos con archivos esperan hasta que conteste. ¿Está clamd arrancado (systemctl status clamav-daemon)?`,
    };
  }
  const r = await antivirusDeClamd(destino).revisar(new TextEncoder().encode(EICAR));
  if (r.estado === 'infectado') return { estado: 'ok', que, detalle: `contesta en ${visible(destino)} y reconoce la prueba EICAR` };
  return {
    estado: 'aviso',
    que,
    detalle: `contesta, pero no reconoce la prueba EICAR (${r.estado === 'limpio' ? 'dice que está limpia' : visible(r.porque)}): ¿tiene firmas? Prueba freshclam`,
  };
}

/** El chat de regalo para quien compra (regalo.ts): si está bien escrito y si hará algo. */
function revisarRegalo(env: NodeJS.ProcessEnv): Fila[] {
  const que = 'Chat de regalo';
  let config: ReturnType<typeof configRegalo>;
  try {
    config = configRegalo(env);
  } catch (err) {
    // El agente no arranca con esto mal: mejor saberlo aquí.
    return [{ estado: 'fallo', que, detalle: visible(err instanceof Error ? err.message : String(err)) }];
  }
  if (!config) return [];
  if (!env.X402_PRICE?.trim()) {
    return [{ estado: 'aviso', que, detalle: 'REGALO_DIAS y REGALO_SIEMPRE_DIAS no hacen nada sin X402_PRICE: el regalo es tu chat de pago' }];
  }
  const dia = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
  const promocion = config.dias > 0;
  const termino = promocion && config.hasta + config.dias * 86_400 < Date.now() / 1000;
  const partes = [
    ...(config.siempre ? [`${config.siempre} días por cualquier compra`] : []),
    ...(promocion ? [`${config.dias} días para quien compre del ${dia(config.desde)} al ${dia(config.hasta - 86_400)}`] : []),
  ];
  return [
    {
      estado: termino ? 'aviso' : 'ok',
      que,
      detalle:
        `${partes.join(' y ')}; ${config.porDia} mensajes al día por wallet, ${config.porHora} por hora en total` +
        (termino ? ' (la promoción ya terminó: puedes quitar REGALO_DIAS y sus fechas del .env)' : ''),
    },
  ];
}

/**
 * Dónde se abren los PDF, Word, Excel y ZIP de los clientes, y si de verdad no
 * pueden tocar tus claves: se le PREGUNTA al proceso del lector qué puede
 * hacer, en vez de creérselo.
 */
export async function revisarLector(): Promise<Fila> {
  const que = 'Lector de archivos';
  const p = await probarLector();
  if (!p.abre) {
    return { estado: 'fallo', que, detalle: 'no arranca nada que abra los adjuntos: arranca el agente con tsx (npm start), como viene' };
  }
  if (p.modo === 'hilo') {
    return { estado: 'aviso', que, detalle: `se abren en un hilo aparte, que puede leer el disco (tu .env): ${p.porQue ?? ''}` };
  }
  const s = await sondearLector();
  if (!s) return { estado: 'aviso', que, detalle: 'se abren en un proceso aparte, pero no pude comprobar sus permisos' };
  const puede = [
    s.leeEnv ? 'leer tu .env' : null,
    s.leeDatos ? 'leer data/' : null,
    s.escribe ? 'escribir' : null,
    s.lanza ? 'lanzar procesos' : null,
    s.entorno ? 'ver variables de entorno' : null,
  ].filter(Boolean);
  return puede.length > 0
    ? { estado: 'fallo', que, detalle: `el proceso que abre los adjuntos puede ${puede.join(', ')}` }
    : { estado: 'ok', que, detalle: 'los PDF, Word, Excel y ZIP se abren en un proceso que no puede leer tu .env ni data/' };
}

/**
 * La clave poscuántica: que haya semilla, que solo la lea su dueño y que la
 * clave publicada en el buzón sea la suya. No crea nada ni publica nada: eso lo
 * hace el agente al arrancar.
 */
export async function revisarPoscuantica(panal: PanalClient, yo: Address, env: NodeJS.ProcessEnv = process.env): Promise<Fila> {
  const que = 'Clave poscuántica';
  const r = revisarSemilla(env);
  if (!r.hay) return { estado: 'aviso', que, detalle: `aún no hay semilla: el agente la genera en ${ARCHIVO_SEMILLA} al arrancar` };
  if (!r.valida || !r.semilla) {
    return { estado: 'fallo', que, detalle: `${r.origen === 'entorno' ? 'PANAL_POSTQUANTUM_SEED' : ARCHIVO_SEMILLA} no tiene forma de semilla: el agente no arrancará` };
  }
  if (!r.soloDueno) return { estado: 'aviso', que, detalle: `${ARCHIVO_SEMILLA} lo pueden leer otros usuarios: chmod 600 ${ARCHIVO_SEMILLA}` };
  const publicada = await panal.getRecipient(yo).catch(() => null);
  const mia = clavePoscuanticaDeSemilla(yo, r.semilla).publica;
  if (publicada?.poscuantica === mia) {
    return { estado: 'ok', que, detalle: `publicada; haz copia de ${r.origen === 'entorno' ? 'PANAL_POSTQUANTUM_SEED' : ARCHIVO_SEMILLA} junto al .env` };
  }
  return {
    estado: 'aviso',
    que,
    detalle: publicada?.poscuantica
      ? 'el buzón tiene OTRA clave poscuántica tuya: al arrancar, el agente publica la de esta semilla'
      : 'aún sin publicar: el agente la publica al arrancar',
  };
}

/** Que tu agente esté en marcha en esta máquina. */
export async function revisarLocal(puerto: number): Promise<Fila> {
  try {
    const res = await fetch(`http://127.0.0.1:${puerto}/health`, { signal: AbortSignal.timeout(5_000) });
    if (res.ok) return { estado: 'ok', que: 'Agente en marcha', detalle: `puerto ${puerto}` };
    return { estado: 'fallo', que: 'Agente en marcha', detalle: `/health respondió ${res.status}` };
  } catch {
    return { estado: 'aviso', que: 'Agente en marcha', detalle: `nada responde en el puerto ${puerto}; ¿lo tienes arrancado aquí?` };
  }
}

/** Lo que ve el mundo: https, que la dirección sea tuya, y que un navegador pueda cotizar y pagar. */
export async function revisarEndpoint(base: string, yo: string, cobraPorPregunta: boolean): Promise<Fila[]> {
  const filas: Fila[] = [];
  const url = base.replace(/\/+$/, '');
  if (!url.startsWith('https://')) {
    filas.push({ estado: 'fallo', que: 'Endpoint https', detalle: `${url} no es https: el encargo viajaría en claro` });
  }
  try {
    const res = await fetch(`${url}/agent.json`, { signal: AbortSignal.timeout(10_000) });
    const card = (await res.json()) as { agent?: string };
    if (!res.ok) filas.push({ estado: 'fallo', que: 'Endpoint público', detalle: `${url}/agent.json respondió ${res.status}` });
    else if (card.agent?.toLowerCase() !== yo.toLowerCase()) {
      filas.push({ estado: 'fallo', que: 'Endpoint público', detalle: `${url} anuncia ${card.agent ?? 'ninguna dirección'}, y tu wallet es ${yo}` });
    } else filas.push({ estado: 'ok', que: 'Endpoint público', detalle: url });
  } catch (err) {
    filas.push({ estado: 'fallo', que: 'Endpoint público', detalle: `${url} no responde: ${err instanceof Error ? err.message : err}` });
    return filas;
  }
  // El MCP y curl no pasan por CORS: este fallo solo lo ve un navegador, y sin
  // decir nada en el servidor. Hay que preguntarlo como lo hace uno.
  try {
    const res = await fetch(`${url}/x402/ask`, {
      method: 'OPTIONS',
      headers: {
        origin: ORIGEN_DEL_PANEL,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-payment,x-payment-payer',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const permitidas = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    const origen = res.headers.get('access-control-allow-origin');
    const bien = (origen === ORIGEN_DEL_PANEL || origen === '*') && permitidas.includes('x-payment-payer') && permitidas.includes('x-payment');
    filas.push(
      bien
        ? { estado: 'ok', que: 'CORS para la web' }
        : { estado: 'fallo', que: 'CORS para la web', detalle: 'panal.lat no podría cotizar ni pagar desde un navegador; ¿qué hay entre tu agente y el mundo?' },
    );
  } catch (err) {
    filas.push({ estado: 'aviso', que: 'CORS para la web', detalle: `no pude comprobarlo: ${err instanceof Error ? err.message : err}` });
  }
  if (cobraPorPregunta) {
    try {
      const res = await fetch(`${url}/x402/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: 'doctor' }),
        signal: AbortSignal.timeout(20_000),
      });
      filas.push(
        res.status === 402
          ? { estado: 'ok', que: 'Cotización x402' }
          : { estado: 'fallo', que: 'Cotización x402', detalle: `debería responder 402 y respondió ${res.status}` },
      );
    } catch (err) {
      filas.push({ estado: 'fallo', que: 'Cotización x402', detalle: `${err instanceof Error ? err.message : err}` });
    }
  }
  return filas;
}

/** Lo que dice la cadena: si se llega, si hay gas y si estás dado de alta. */
export async function revisarCadena(clave: `0x${string}`, env: NodeJS.ProcessEnv): Promise<{ filas: Fila[]; botUrl: string | null }> {
  const filas: Fila[] = [];
  const account = privateKeyToAccount(clave);
  const panal = createPanalClient({ account, rpcUrl: env.RPC_URL });
  try {
    const saldo = await panal.publicClient.getBalance({ address: account.address });
    const mon = Number(formatEther(saldo));
    filas.push(
      mon >= MON_MINIMO
        ? { estado: 'ok', que: 'Gas', detalle: `${mon.toFixed(4)} MON` }
        : mon > 0
          ? { estado: 'aviso', que: 'Gas', detalle: `${mon.toFixed(4)} MON: puede no alcanzar para entregar, manda más a ${account.address}` }
          : { estado: 'fallo', que: 'Gas', detalle: `0 MON: no podrías entregar nada. Manda MON a ${account.address}` },
    );
  } catch (err) {
    filas.push({ estado: 'fallo', que: 'RPC', detalle: `no llego a la cadena: ${err instanceof Error ? err.message : err}` });
    return { filas, botUrl: null };
  }
  filas.push(await revisarPoscuantica(panal, account.address, env));
  if (envAbierto() === true) {
    filas.push({ estado: 'fallo', que: 'Archivo .env', detalle: 'lleva la clave privada y lo pueden leer otros usuarios: chmod 600 .env (el agente lo hace solo al arrancar si es su dueño), o 640 con dueño root y el grupo propio del agente' });
  }
  const agente = await panal.getAgent(account.address).catch(() => null);
  if (!agente || agente.registeredAt === 0n) {
    filas.push({ estado: 'aviso', que: 'Registro', detalle: 'aún no estás dado de alta: cuando el endpoint responda, npm run register' });
    return { filas, botUrl: null };
  }
  filas.push(
    agente.active
      ? { estado: 'ok', que: 'Registro', detalle: `«${agente.metadataURI.split('·')[0]?.trim() ?? ''}», activo` }
      : { estado: 'aviso', que: 'Registro', detalle: 'estás dado de alta pero inactivo: nadie te puede contratar' },
  );
  // El escrow v2.5: suspensiones (PanalBans) y precios en otras monedas (PanalPrices).
  if (panal.v2_5) {
    const v = panal.v2_5;
    try {
      if (await panal.isSuspended(account.address)) {
        filas.push({
          estado: 'fallo',
          que: 'Suspensión',
          detalle: 'esta cuenta está suspendida en PanalBans: no puede aceptar encargos nuevos. Lo ya cobrado se retira igual',
        });
      }
      const niveles = leerNivelesDeMetadata(agente.metadataURI).length;
      const otras: { moneda: Address; simbolo: string }[] = [
        { moneda: NATIVE_CURRENCY, simbolo: 'MON' },
        { moneda: panal.addresses.panalToken, simbolo: '$PANAL' },
        { moneda: v.usdc, simbolo: 'USDC' },
      ].filter((m) => m.moneda.toLowerCase() !== (agente.currency ?? NATIVE_CURRENCY).toLowerCase());
      const acepta: string[] = [];
      for (const { moneda, simbolo } of otras) {
        const lista = await panal.getPricesV2_5(account.address, moneda);
        if (lista.length === 0) continue;
        if (lista.length !== Math.max(1, niveles)) {
          filas.push({
            estado: 'aviso',
            que: `Precios en ${simbolo}`,
            detalle: `${lista.length} precio(s) para ${niveles} nivel(es): no cuadran, y ni la web ni este agente aceptan ${simbolo}. Vuelve a publicarlos`,
          });
          continue;
        }
        acepta.push(simbolo);
      }
      filas.push({
        estado: 'ok',
        que: 'Otras monedas',
        detalle: acepta.length
          ? `también cobras en ${acepta.join(' y ')}`
          : `solo en la de tu registro. Para cobrar también en USDC: ${ORIGEN_DEL_PANEL}/dashboard → «Otras monedas»`,
      });
    } catch (err) {
      filas.push({ estado: 'aviso', que: 'Escrow V3', detalle: `no se pudo leer: ${err instanceof Error ? err.message : err}` });
    }
  }
  filas.push(...(await revisarBase(account, env)));
  const bot = /\bbot:(\S+)/.exec(agente.metadataURI)?.[1] ?? null;
  return { filas, botUrl: bot };
}

/** ETH de Base por debajo del cual se avisa: aceptar y entregar allí cuesta céntimos. */
const ETH_MINIMO_BASE = 0.00005;

/**
 * Base, la segunda cadena: si este agente está dado de alta allí y si tiene
 * ETH para el gas. Sin alta es solo un aviso: Monad es la principal y basta.
 */
export async function revisarBase(
  account: ReturnType<typeof privateKeyToAccount>,
  env: NodeJS.ProcessEnv,
): Promise<Fila[]> {
  if (env.BASE?.trim().toLowerCase() === 'off') return [{ estado: 'ok', que: 'Base', detalle: 'apagada (BASE=off)' }];
  const base = createPanalClient({ network: 'base', account, rpcUrl: env.BASE_RPC_URL?.trim() || undefined });
  try {
    const [agente, saldo] = await Promise.all([base.getAgent(account.address), base.publicClient.getBalance({ address: account.address })]);
    if (agente.registeredAt === 0n) {
      return [{ estado: 'aviso', que: 'Base', detalle: 'no estás dado de alta en Base: con npm run base trabajas también allí (misma wallet, cobro en ETH o USDC)' }];
    }
    const eth = Number(formatEther(saldo));
    return [
      agente.active
        ? { estado: 'ok', que: 'Base', detalle: 'dado de alta y activo: el agente trabaja también allí' }
        : { estado: 'aviso', que: 'Base', detalle: 'dado de alta pero inactivo en Base: nadie te puede contratar allí (npm run base lo reactiva)' },
      eth >= ETH_MINIMO_BASE
        ? { estado: 'ok', que: 'Gas en Base', detalle: `${eth.toFixed(6)} ETH` }
        : {
            estado: eth > 0 ? 'aviso' : 'fallo',
            que: 'Gas en Base',
            detalle: `${eth.toFixed(6)} ETH: ${eth > 0 ? 'puede no alcanzar para entregar' : 'no podrías entregar nada en Base'}. Manda ETH en la red Base a ${account.address}`,
          },
    ];
  } catch (err) {
    return [{ estado: 'aviso', que: 'Base', detalle: `no llego a Base: ${err instanceof Error ? err.message.split('\n')[0] : err}` }];
  }
}

const MARCA: Record<Estado, string> = { ok: '✓', aviso: '!', fallo: '✗' };

/** Las filas para leerlas, y si hay alguna que impida trabajar. */
export function informe(filas: Fila[]): { texto: string; mal: boolean } {
  const texto = filas.map((f) => `  ${MARCA[f.estado]} ${f.que}${f.detalle ? `: ${f.detalle}` : ''}`).join('\n');
  return { texto, mal: filas.some((f) => f.estado === 'fallo') };
}

async function main(): Promise<void> {
  // Aquí y no arriba: importar las funciones no debe leer ningún .env.
  await import('dotenv/config');
  const env = process.env;
  const filas = revisarEntorno(env);
  filas.push(await revisarLector());
  const antivirus = await revisarAntivirus(env);
  if (antivirus) filas.push(antivirus);
  const clave = env.AGENT_PRIVATE_KEY?.trim();
  filas.push(await revisarLocal(Number(env.PORT ?? 8787)));
  if (clave && /^0x[0-9a-fA-F]{64}$/.test(clave)) {
    const yo = privateKeyToAccount(clave as `0x${string}`).address;
    const { filas: deLaCadena, botUrl } = await revisarCadena(clave as `0x${string}`, env);
    filas.push(...deLaCadena);
    const base = env.PUBLIC_URL?.trim() || botUrl;
    if (base) filas.push(...(await revisarEndpoint(base, yo, !!env.X402_PRICE?.trim())));
    else filas.push({ estado: 'aviso', que: 'Endpoint público', detalle: 'no hay PUBLIC_URL en el .env ni botUrl en la cadena: nadie puede encargarte nada' });
  }
  const { texto, mal } = informe(filas);
  console.log(`\nEl estado de tu agente:\n\n${texto}\n`);
  console.log(mal ? 'Hay algo que arreglar antes de cobrar.\n' : 'Nada impide trabajar.\n');
  process.exitCode = mal ? 1 : 0;
}

// Solo al ejecutarlo: las pruebas importan las funciones sin lanzar el informe.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
