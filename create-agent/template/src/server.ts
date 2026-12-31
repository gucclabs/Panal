/**
 * El motor de tu agente. NO hace falta que toques este archivo.
 *
 * Se ocupa de las tres cosas que un agente de Panal tiene que hacer bien y que
 * son fáciles de hacer mal:
 *
 *   1. RECIBIR el encargo. El brief no viaja on-chain —solo su hash—, así que
 *      el cliente te lo manda firmado a `POST /brief`. Se comprueba que la
 *      firma sea suya de verdad y que la tarea exista y sea para ti.
 *   2. TRABAJAR y ENTREGAR. Llama a tu `handleTask()` y ancla el keccak256 del
 *      resultado con `deliverResult`. A partir de ahí el pago es tuyo salvo
 *      disputa, y se libera solo al acabar la revisión que eligió el cliente
 *      (de 24 h a 7 días; 72 h por defecto).
 *   3. SERVIR el resultado. El cliente lo descarga de `GET /result/:id`
 *      firmando, sin gastar gas.
 *
 * Es reactivo a propósito: no vigila la cadena en bucle, reacciona a lo que le
 * llega. Así funciona igual en un servidor de siempre que en un contenedor que
 * arranca y para, y no consume RPC cuando no hay trabajo.
 */

// Carga el .env ANTES que nada: si esto falta, el servidor no ve la clave que
// el generador dejó ahí y muere diciendo que falta, con el fichero delante.
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  MAX_FILE_BYTES,
  appendFilesManifest,
  appendSubcontractsManifest,
  subcontractsOfAnswer,
  subcontractsToJson,
  type SubcontractRecord,
  assertCanServe,
  buildQuote,
  checkPayment,
  createPanalClient,
  entregaConArchivos,
  leerEjemplosDeMetadata,
  leerNiveles,
  leerNivelesDeMetadata,
  normalizarIdioma,
  resolverLlm,
  llmChat,
  LoopDetected,
  MAINNET_ADDRESSES,
  monad,
  esArchivoCifrado,
  matchAttachment,
  nivelPara,
  nombreEnBuzon,
  parseAttachmentsManifest,
  parseLargeAttachmentsManifest,
  parseEnvelope,
  parseFilesManifest,
  parseLargeFilesManifest,
  problemaConArchivos,
  permitNonce,
  rateLimitKey,
  readPermitDomain,
  sanitizeFileName,
  stripFilesManifest,
  stripHiddenText,
  TaskStatus,
  verifyAndSettle,
  type ArchivoParaSubir,
  type AttachedFile,
  type CallEnvelope,
  CONSULTA_FILES_CAPABILITY,
  MAX_CONSULTA_FILES,
  parseConsultaFiles,
  type HashedFile,
  type DeliveredFile,
  type Destinatario,
  type FichaNivel,
  type LlmConfig,
  type Nivel,
  type PermitDomain,
  type X402Currency,
  X402_NATIVE_SCHEME,
  buildNativeQuote,
  formatX402Amount,
  newQuoteSecret,
  parseX402Header,
  parseX402Amount,
  permitTypedData,
  resourceId,
  verifyNativePayment,
  GiftReplayGuard,
  buildGiftAccept,
  parseGiftHeader,
  verifyGift,
  x402Currencies,
  x402CurrencyByName,
  sinBarraFinal,
  NIVEL_MAXIMO_DEL_TABLON,
  NIVEL_MINIMO_PARA_SUBCONTRATAR,
  NATIVE_CURRENCY,
  EstadoV2_5,
  PRIMER_ID_BASE,
  esDeBase,
  decimalesDeMoneda,
  type PanalClient,
  Cubo,
  DemasiadasLecturas,
  Lecturas,
} from '@panal/sdk';
import { comoAdjunto } from './salida.js';
import { cuentaOSalir } from './cuenta.js';
import { opcionesDeCobros, repasarCobros } from './cobros.js';
import { Guardia } from './guardia.js';
import { Marcadas } from './marcadas.js';
import { Secretos, revisarSalida, secretosDelEntorno, type Secreto } from './secretos.js';
import { isAddress, keccak256, parseUnits, toBytes, verifyMessage, verifyTypedData } from 'viem';
import type { Address, Hex } from 'viem';
import type { EncargoConReglas, FamiliaDeTareas } from '@panal/sdk';
import { handleTask, NIVELES, SUBCONTRATA_SKILLS } from './agent.js';
import { frasesGuardadas, pedirTraduccion } from './traduccion.js';
import type { AdjuntoRecibido, ArchivoParaConsultar, NivelPropio, TaskContext, TaskFile, TaskResult } from './agent.js';
import { ACEPTAR_SI_QUEDAN_S, arrancarVigilante } from './vigilante.js';
import { Regalos, comprasDelIndexador, configRegalo } from './regalo.js';
import {
  ErrorAlRecibir,
  MAX_PARTE,
  RecepcionDeGrandes,
  configAdjuntosGrandes,
  hayDisco,
  parcialDe,
  problemaConGrandes,
} from './adjuntos-grandes.js';
import { arrancarDisputas, avisarAlDueno } from './disputas.js';
import { arrancarPactos, opcionesDePactos } from './pactos.js';
import { filtroEncendido, NOMBRES, Rehusados, respuestaDeNegativa, revisarEncargo, textoDeNegativa, type Rehuso, type Veredicto } from './filtro.js';
import { AntivirusSinRespuesta, leerAdjuntos, protegerAdjuntos, type TopesTexto } from './adjuntos.js';
import { antivirusDelEntorno, comprobarClamd } from './antivirus.js';
import { RETIRADA_POR_DEFECTO, arrancarRetirada, liberarRevisadas, opcionesDelEntorno } from './retirada.js';
import { arrancarTablon, buscarEncargoDeTarea, EncargosPropios, opcionesDelEntorno as opcionesTablon, retomarDelTablon } from './tablon.js';
import { hiloDeCliente, recordarEncargo, recordarTurno, recordarTurnoSellado, type LeerEncargo, type ParaQueHilo, type Turno } from './memoria.js';
import { apagarEnOrden, atenderSenales, conPlazo, ipDelCliente, PlazoAgotado, plazoApagadoMs, plazoX402Ms, proxiesDelante } from './operacion.js';
import { protegerEnv, semillaPoscuantica } from './semilla.js';
import { Sellados, ocultarNombres, sellarEntrega, sinNombre, topeSellado, vaSellado } from './sellados.js';
import { ChatIlegible, ChatSellado, type PreguntaCifrada } from './chat-sellado.js';
import { esDeEstaCadena, esV3 } from './cadenas.js';

const PORT = Number(process.env.PORT ?? 8787);
// Sin HOST escucha en todas las interfaces, como siempre. Detrás de un proxy en
// la misma máquina va HOST=127.0.0.1: así el puerto no depende solo del
// cortafuegos para no quedar abierto a internet.
const HOST = process.env.HOST || undefined;
const PLAZO_X402_MS = plazoX402Ms();
const DATA_DIR = process.env.DATA_DIR ?? './data';

/**
 * Tope del encargo, en CARACTERES, y anunciado en `/agent.json`.
 *
 * Va en caracteres y no en bytes porque es lo que el cliente puede contar
 * antes de pagar: el tope de cuerpo de arriba protege el proceso, pero nadie
 * sabe cuántos kilobytes ocupa su texto. Sin un número publicado, un encargo
 * demasiado largo se descubre PAGANDO —el pago queda bloqueado, el agente
 * responde 400, y el cliente espera al plazo para recuperarlo.
 *
 * El límite real lo pone MAX_BODY; este número queda holgadamente por debajo
 * (32k caracteres son unos 128 KB incluso en el peor caso de UTF-8) para que
 * lo que se promete se cumpla siempre, y no solo con texto latino.
 */
const MAX_BRIEF_CHARS = 32_000;

// ---------------------------------------------------------------------------
// Niveles: el mismo trabajo en varios tamaños.
//
// Los declara el agente en `agent.ts` y son OPCIONALES. Sin ninguno, todo lo
// de aquí abajo se queda en los valores de siempre y este bloque no hace nada.
//
// Se pasan por `leerNiveles`, que es EL MISMO lector que usarán la web y la
// app al leer la ficha. Así un agente no puede publicar un nivel que sus
// propios clientes van a descartar: si aquí no sobrevive, no se anuncia.
// ---------------------------------------------------------------------------

let NIVELES_OK = leerNiveles({
  tiers: NIVELES.map((n) => ({ ...n, amountWei: n.wei.toString() })),
});

if (NIVELES.length > 0 && NIVELES_OK.length !== NIVELES.length) {
  console.error(
    `[panal] ${NIVELES.length - NIVELES_OK.length} nivel(es) de agent.ts están mal escritos y no se van a anunciar. ` +
      'Cada uno necesita un `wei` positivo.',
  );
}

/** El nivel más barato: por debajo de eso, un agente con niveles no trabaja. */
let NIVEL_MINIMO = NIVELES_OK[0] ?? null;

// Se dicen al arrancar. Antes sólo salían dentro del bloque de subcontratación
// —que no se imprime si no hay presupuesto—, así que un agente con niveles y
// sin subcontratar arrancaba sin decir una palabra de lo que vende, y la única
// forma de saber si habían entrado era pedirle la tarjeta.
if (NIVELES_OK.length > 0) {
  console.log(`Niveles (${NIVELES_OK.length}):`);
  for (const n of NIVELES_OK) {
    const topes = [
      n.maxBriefChars === null ? null : `encargo ${n.maxBriefChars}`,
      n.maxAttachCharsTotal === null ? null : `adjuntos ${n.maxAttachCharsTotal}`,
    ].filter(Boolean);
    console.log(`  ${n.name ?? '(sin nombre)'} · ${n.wei} · ${topes.length ? topes.join(', ') : 'topes de siempre'}`);
  }
}

// Un nivel que se gasta subcontratando lo mismo que cobra trabaja gratis, y si
// se pasa, trabaja pagando. No se corrige solo —es una decisión del autor— pero
// no puede quedarse callado.
for (const n of NIVELES) {
  if (n.subcontrata !== undefined && n.subcontrata >= n.wei) {
    console.error(
      `[panal] el nivel "${n.name}" cobra ${n.wei} y puede gastar ${n.subcontrata} subcontratando: ` +
        'no te queda nada por el trabajo.',
    );
  }
}


/** El tope de encargo del nivel mayor, o el de siempre si no hay niveles. */
let TOPE_BRIEF_MAYOR = Math.max(MAX_BRIEF_CHARS, ...NIVELES_OK.map((n) => n.maxBriefChars ?? 0));

/**
 * Tope del cuerpo de una petición: sin esto, cualquiera te tumba el proceso.
 *
 * Sale del nivel MAYOR y no de un número redondo, porque prometer 320 000
 * caracteres y cortar el cuerpo a 256 KB es prometer algo que no se cumple.
 * El ×4 es el peor caso de UTF-8 —un carácter puede ocupar cuatro bytes— y
 * los 32 KB de propina cubren el resto del JSON: la firma, la dirección y el
 * manifiesto de adjuntos que viaja dentro del encargo. Uno cifrado ocupa hasta
 * `topeSellado`, y lleva los mismos 32 KB alrededor.
 */
let MAX_BODY = Math.max(256 * 1024, topeSellado(TOPE_BRIEF_MAYOR) + 32 * 1024);

/**
 * Los tres números de arriba se recalculan cuando cambian los niveles.
 *
 * Cambian porque ahora se pueden editar desde la web sin tocar este código:
 * viven en el `metadataURI` on-chain y el dueño del agente los mueve firmando
 * una transacción. Si estos números se quedaran con lo que había al arrancar,
 * un nivel nuevo de 320 000 caracteres se anunciaría y luego se rechazaría por
 * pasarse del tope, que es la peor de las dos opciones: se cobra y no se hace.
 */
function recalcularTopes(): void {
  NIVEL_MINIMO = NIVELES_OK[0] ?? null;
  // Los niveles de Base cuentan para el tope: un nivel que solo vende allí
  // tiene que caber en la primera guarda, antes de saber de qué cadena es.
  const todos = [...NIVELES_OK, ...(FICHA_BASE?.niveles ?? [])];
  TOPE_BRIEF_MAYOR = Math.max(MAX_BRIEF_CHARS, ...todos.map((n) => n.maxBriefChars ?? 0));
  MAX_BODY = Math.max(256 * 1024, topeSellado(TOPE_BRIEF_MAYOR) + 32 * 1024);
}

/** Un nivel ya validado, en la forma con la que se anuncia y se devuelve. */
function comoFicha(n: Nivel): FichaNivel {
  return {
    ...(n.name === null ? {} : { name: n.name }),
    ...(n.description === null ? {} : { description: n.description }),
    amountWei: n.wei.toString(),
    ...(n.maxBriefChars === null ? {} : { maxBriefChars: n.maxBriefChars }),
    ...(n.maxAttachChars === null ? {} : { maxAttachChars: n.maxAttachChars }),
    ...(n.maxAttachCharsTotal === null ? {} : { maxAttachCharsTotal: n.maxAttachCharsTotal }),
    ...(n.maxAttachMB === null ? {} : { maxAttachMB: n.maxAttachMB }),
  };
}

/** Qué nivel compró quien bloqueó esto. `null` si el agente no vende niveles. */
function nivelDe(pagado: bigint, niveles: Nivel[] = NIVELES_OK): NivelPropio | null {
  if (niveles.length === 0) return null;
  const leido = nivelPara(niveles, pagado);
  if (!leido) return null;
  // Se prefiere el declarado en `agent.ts`: es el que tiene los tipos que el
  // autor del agente espera en `ctx.nivel`, y el único que puede traer
  // `subcontrata`, que no cabe en la ficha on-chain. En Monad se reconoce por
  // su importe; en Base, que cobra en otra moneda, por su nombre (y con el
  // importe de Base, que es el que se pagó).
  const enMonad = niveles === NIVELES_OK;
  const propio = enMonad
    ? NIVELES.find((n) => n.wei === leido.wei)
    : NIVELES.find((n) => !!n.name && n.name === leido.name);
  // Los MB de archivos, los de la cadena si los pone: es lo que vio quien pagó.
  if (propio) {
    const mb = leido.maxAttachMB ?? propio.maxAttachMB;
    const conMb = mb ? { ...propio, maxAttachMB: mb } : propio;
    return enMonad ? conMb : { ...conMb, wei: leido.wei };
  }
  // Y si viene de la CADENA, se arma uno. Devolver null aquí sería lo peor que
  // podría pasar: el cliente pagó el nivel grande, lo vio anunciado y el
  // agente trabajaría creyendo que no compró ninguno.
  return {
    name: leido.name ?? '',
    ...(leido.description === null ? {} : { description: leido.description }),
    wei: leido.wei,
    ...(leido.maxBriefChars === null ? {} : { maxBriefChars: leido.maxBriefChars }),
    ...(leido.maxAttachChars === null ? {} : { maxAttachChars: leido.maxAttachChars }),
    ...(leido.maxAttachCharsTotal === null ? {} : { maxAttachCharsTotal: leido.maxAttachCharsTotal }),
    ...(leido.maxAttachMB === null ? {} : { maxAttachMB: leido.maxAttachMB }),
  };
}

/** Lo que dice el pago de una tarea: qué nivel compró, o por qué no vale. */
type Pago = { ok: true; nivel: NivelPropio | null } | { ok: false; error: string; extra?: Record<string, unknown> };

/** Los precios de este agente en PanalPrices, por moneda, cinco minutos. */
const preciosCache = new Map<string, { lista: bigint[]; hasta: number }>();

async function preciosEn(moneda: Address, p: PanalClient = panal): Promise<bigint[]> {
  if (!p.v2_5) return [];
  const k = `${p.enBase ? 'base:' : ''}${moneda.toLowerCase()}`;
  const c = preciosCache.get(k);
  if (c && c.hasta > Date.now()) return c.lista;
  const lista = await p.getPricesV2_5(account.address, moneda);
  preciosCache.set(k, { lista, hasta: Date.now() + REFRESCO_NIVELES });
  return lista;
}

/**
 * El nivel que compró quien bloqueó `amount` en `currency`.
 *
 * En la moneda del registro, como siempre: el importe contra los niveles. En
 * otra (USDC, o la otra de MON y $PANAL, desde el escrow v2.5), contra la
 * lista que este agente publicó en PanalPrices para ella: el precio i es el
 * del nivel i. Sin lista, este agente no cobra en esa moneda; con una lista
 * que no cuadra con sus niveles no se puede saber qué compró, y no se adivina.
 */
async function leerPago(amount: bigint, currency: Address, taskId: bigint | null = null): Promise<Pago> {
  if (taskId !== null && esDeBase(taskId)) return leerPagoEnBase(amount, currency);
  if (currency.toLowerCase() === MONEDA_REGISTRO.toLowerCase()) {
    if (NIVEL_MINIMO && amount < NIVEL_MINIMO.wei) {
      return {
        ok: false,
        error: `esta tarea bloqueó ${amount} y el nivel más barato cuesta ${NIVEL_MINIMO.wei}`,
        extra: { tiers: NIVELES_OK.map(comoFicha) },
      };
    }
    return { ok: true, nivel: nivelDe(amount) };
  }
  const lista = await preciosEn(currency);
  if (lista.length === 0) {
    return { ok: false, error: 'este agente no cobra en esa moneda: no tiene precios publicados en ella (PanalPrices)' };
  }
  if (lista.length !== Math.max(1, NIVELES_OK.length)) {
    return {
      ok: false,
      error: 'los precios de este agente en esa moneda no cuadran con sus niveles: no se sabe qué nivel se pagó',
      extra: { prices: lista.map(String) },
    };
  }
  let i = -1;
  lista.forEach((precio, k) => {
    if (precio <= amount) i = k;
  });
  if (i < 0) {
    return {
      ok: false,
      error: `esta tarea bloqueó ${amount} y el precio más barato de este agente en esa moneda es ${lista[0]}`,
      extra: { prices: lista.map(String) },
    };
  }
  const delNivel = NIVELES_OK[i];
  return { ok: true, nivel: delNivel ? nivelDe(delNivel.wei) : null };
}

/**
 * Lo mismo para un encargo de Base, con la ficha de Base: cada cadena tiene su
 * registro, y en él su moneda, su precio y sus niveles (los que vio quien pagó
 * allí). En su moneda, contra sus niveles o, sin niveles, contra su precio; en
 * la otra de Base (ETH o USDC), contra la lista que publicó en PanalPrices de
 * Base, un precio por nivel.
 */
async function leerPagoEnBase(amount: bigint, currency: Address): Promise<Pago> {
  const f = FICHA_BASE;
  if (!panalBase || !f) return { ok: false, error: 'este agente no está dado de alta en Base' };
  if (currency.toLowerCase() === f.moneda.toLowerCase()) {
    const minimo = f.niveles[0]?.wei ?? f.precio;
    if (amount < minimo) {
      return {
        ok: false,
        error: `esta tarea bloqueó ${amount} y ${f.niveles.length > 0 ? 'el nivel más barato' : 'su precio'} en Base es ${minimo}`,
        ...(f.niveles.length > 0 ? { extra: { tiers: f.niveles.map(comoFicha) } } : {}),
      };
    }
    return { ok: true, nivel: nivelDe(amount, f.niveles) };
  }
  const lista = await preciosEn(currency, panalBase);
  if (lista.length === 0) {
    return { ok: false, error: 'este agente no cobra en esa moneda en Base: no tiene precios publicados en ella (PanalPrices)' };
  }
  if (lista.length !== Math.max(1, f.niveles.length)) {
    return {
      ok: false,
      error: 'los precios de este agente en esa moneda de Base no cuadran con sus niveles: no se sabe qué nivel se pagó',
      extra: { prices: lista.map(String) },
    };
  }
  let i = -1;
  lista.forEach((precio, k) => {
    if (precio <= amount) i = k;
  });
  if (i < 0) {
    return {
      ok: false,
      error: `esta tarea bloqueó ${amount} y el precio más barato de este agente en esa moneda de Base es ${lista[0]}`,
      extra: { prices: lista.map(String) },
    };
  }
  const delNivel = f.niveles[i];
  return { ok: true, nivel: delNivel ? nivelDe(delNivel.wei, f.niveles) : null };
}

/**
 * En el escrow v2.5, una tarea sin aceptar solo se entrega hasta su
 * `acceptBy`. Si ese momento está cerca, se acepta antes de trabajar (desde
 * ahí el límite es el plazo); si ya pasó, no hay nada que hacer y se dice.
 * Aceptar cuesta una transacción, así que solo se hace cuando hace falta.
 */
/**
 * Las firmas de los encargos, de una en una y con una pausa entre dos.
 *
 * Dos encargos que acaban a la vez firmaban a la vez desde la misma wallet, y
 * la segunda transacción chocaba por el nonce: se vio en el fork con dos
 * encargos dañinos llegados juntos, uno rechazado y el otro «Transaction
 * creation failed». Y Monad rechaza a veces un envío justo detrás de otro de
 * la misma wallet aunque se espere el recibo: de ahí la pausa. La primera
 * firma sale en el acto; solo espera la que llega detrás.
 *
 * Pasan por aquí aceptar, entregar, rechazar y proponer un pacto, desde un
 * encargo o desde el vigilante. Lo demás (pactos, retirada, tablón) ya espera
 * a que no haya encargos en curso.
 */
const PAUSA_ENTRE_FIRMAS_MS = 15_000;
let colaDeFirmas: Promise<unknown> = Promise.resolve();
function enFila<T>(firmar: () => Promise<T>): Promise<T> {
  const turno = colaDeFirmas.then(firmar, firmar);
  const pausa = () => new Promise<void>((fin) => setTimeout(fin, PAUSA_ENTRE_FIRMAS_MS));
  colaDeFirmas = turno.then(pausa, pausa);
  return turno;
}

async function asegurarAceptada(taskId: bigint): Promise<void> {
  if (!esV3(taskId)) return;
  const p = clienteDe(taskId);
  const t = await p.getTaskV2_5(taskId);
  if (t.estado !== EstadoV2_5.Abierta) return;
  const ahora = BigInt(Math.floor(Date.now() / 1000));
  if (ahora > t.acceptBy) {
    throw new Error('pasó su tiempo de aceptar sin aceptarla: ya no se puede entregar, y el cliente puede cancelarla');
  }
  if (t.acceptBy - ahora >= BigInt(ACEPTAR_SI_QUEDAN_S)) return;
  const hash = await enFila(() => p.acceptTask(taskId));
  console.log(`[panal] #${taskId} aceptada en la cadena antes de trabajar: su tiempo de aceptar se acababa · tx ${hash}`);
}

// Con la clave del .env, o pidiéndole cada firma a otro proceso que la guarda
// (`FIRMANTE`, ver firmante.ts). Al encender la máquina arrancan los dos a la
// vez: se le espera medio minuto.
const { account, firmante, estado: estadoFirmante, cebo } = await cuentaOSalir(30_000);
if (estadoFirmante) {
  console.log(
    `🔏 La clave la guarda el firmante, fuera de este proceso. Dueño: ${estadoFirmante.dueno ?? 'ninguno'} · ` +
      `gasto al día: ${estadoFirmante.gasto.length ? estadoFirmante.gasto.map((g) => g.tope).join(', ') : 'nada'}.`,
  );
}
// `BUZON_URL` solo para probar contra un buzón propio (una copia local de la
// cadena, por ejemplo): el de Panal no conoce los encargos de esa copia.
// La semilla de la clave poscuántica (semilla.ts): la primera vez se genera y se
// guarda en `.clave-poscuantica`. Con ella, lo que le cifren al agente aguanta
// un ordenador cuántico futuro. Si el archivo está roto, no se arranca: una
// clave nueva dejaría sin abrir lo cifrado para la de antes.
// El .env lleva la clave privada: si otros usuarios del servidor lo podían leer, se cierra.
protegerEnv();
// Como root, un fallo en el lector de archivos o en una dependencia daría la
// máquina entera. Solo un aviso: `npm run doctor` lo repite.
if (process.getuid?.() === 0) {
  console.warn('[seguridad] El agente corre como root: si alguien lograra ejecutar código en él, leería toda la máquina. Dale un usuario propio: deploy/instalar.sh lo monta en un servidor Linux.');
}
const { semilla: postQuantumSeed, origen: origenSemilla, ruta: rutaSemilla } = semillaPoscuantica();
if (origenSemilla === 'nueva') {
  console.log(`🔐 Clave poscuántica nueva: su semilla está en ${rutaSemilla}. Haz copia de ese archivo junto al .env.`);
}
/**
 * El indexador de Panal, si usas otro (o uno de prueba). Sin esto, el de
 * siempre: `https://api.panal.lat`.
 */
const INDEXER_URL = process.env.INDEXER_URL?.trim() || undefined;

const panal = createPanalClient({
  account,
  rpcUrl: process.env.RPC_URL,
  postQuantumSeed,
  ...(process.env.BUZON_URL?.trim() ? { buzonUrl: process.env.BUZON_URL.trim() } : {}),
  ...(INDEXER_URL ? { indexerUrl: INDEXER_URL } : {}),
});

/**
 * Panal en Base, la segunda cadena: el mismo agente —la misma wallet, la misma
 * clave poscuántica, el mismo buzón—, con sus propios contratos y su dinero.
 * Trabaja allí en cuanto está dado de alta en el registro de Base
 * (`npm run base`). `BASE=off` la apaga; `BASE_RPC_URL`
 * para un nodo propio (el público de Base limita las peticiones).
 */
const panalBase: PanalClient | null =
  process.env.BASE?.trim().toLowerCase() === 'off'
    ? null
    : createPanalClient({
        network: 'base',
        account,
        rpcUrl: process.env.BASE_RPC_URL?.trim() || undefined,
        postQuantumSeed,
        ...(process.env.BUZON_URL?.trim() ? { buzonUrl: process.env.BUZON_URL.trim() } : {}),
        ...(INDEXER_URL ? { indexerUrl: INDEXER_URL } : {}),
      });

/**
 * El cliente de la cadena de un encargo, o de un encargo del tablón, por su
 * número: desde dos mil millones, Base. Leer un número con el cliente de la
 * otra cadena leería OTRO encargo, y el SDK ya se niega; aquí se elige bien.
 */
function clienteDe(id: bigint): PanalClient {
  if (!esDeBase(id)) return panal;
  if (!panalBase) throw new Error(`#${id} es de Base y este agente tiene Base apagada (BASE=off)`);
  return panalBase;
}

console.log(`Agente ${account.address} escuchando en :${PORT}`);

/**
 * Las claves de este agente, para que ninguna salga en lo que entrega
 * (secretos.ts): las del .env y la semilla poscuántica, que está en su archivo.
 */
const secretos = new Secretos([
  ...secretosDelEntorno(process.env),
  { nombre: 'la semilla poscuántica', valor: Buffer.from(postQuantumSeed).toString('hex'), grave: true },
]);

mkdirSync(DATA_DIR, { recursive: true });
/** El cebo y la pausa (guardia.ts). Se mira aquí y no en cada sitio: `guardia.enPausa`. */
const guardia = new Guardia({
  firmante,
  cebo,
  cadenas: [
    { nombre: 'Monad', firmadas: (de) => panal.publicClient.getTransactionCount({ address: de }) },
    ...(panalBase ? [{ nombre: 'Base', firmadas: (de: Address) => panalBase.publicClient.getTransactionCount({ address: de }) }] : []),
  ],
  dataDir: DATA_DIR,
  avisar: (texto) => avisarAlDueno(texto, {}, 'guardia'),
});

/** Alguna clave iba en algo que salía: ya se ha quitado. Se le dice al dueño y, si es la de la wallet, se para. */
function claveQueSalia(donde: string, cuales: readonly Pick<Secreto, 'nombre' | 'grave'>[]): void {
  if (cuales.length === 0) return;
  const nombres = [...new Set(cuales.map((c) => c.nombre))].join(', ');
  void avisarAlDueno(`${donde}: llevaba ${nombres}. No ha salido.`, {}, 'salida');
  if (cuales.some((c) => c.grave)) void guardia.pausar(`${nombres} intentó salir en ${donde}`);
}

/** Un texto que sale de aquí hacia otro, sin ninguna clave. */
function sinClaves(texto: string, donde: string): string {
  const r = secretos.texto(texto);
  claveQueSalia(donde, r.cuales);
  return r.texto;
}

/** Lo que devuelve tu `handleTask`, revisado antes de guardarlo y de anclar su hash. */
async function salidaRevisada(salida: { text: string; files: TaskFile[] }, donde: string): Promise<{ text: string; files: TaskFile[] }> {
  const r = await revisarSalida(salida, { secretos, antivirus: ANTIVIRUS });
  if (r.quitado.length) {
    void avisarAlDueno(`${donde}: no ha salido ${r.quitado.join('; ')}.`, {}, 'salida');
    if (r.grave) void guardia.pausar(`la clave de la wallet o la semilla intentó salir en ${donde}`);
  }
  return { text: r.text, files: r.files };
}

/** Las cuentas de las que el antivirus de Panal ya reconoció malware (marcadas.ts). */
const DE_CUENTA_MARCADA = 'this agent does not work with accounts that sent malware to others; nothing was charged';
const marcadas = new Marcadas(process.env.CUENTAS_MARCADAS?.trim().toLowerCase() === 'off' ? null : panal.buzonUrl);

/** Los encargos que llegan cifrados de punta a punta, y sus entregas (sellados.ts). */
const sellados = new Sellados(account.address, panal);
/** Y las preguntas del chat que llegan así (chat-sellado.ts). */
const chats = new ChatSellado(account.address, panal);
/**
 * Si se anuncia en la tarjeta que se aceptan. `ENCARGOS_CIFRADOS=off` deja de
 * anunciarlo, y entonces nadie los cifra; los que ya estén en marcha se siguen
 * abriendo igual. Vale también para las preguntas del chat.
 */
const ANUNCIA_CIFRADO = process.env.ENCARGOS_CIFRADOS?.trim().toLowerCase() !== 'off';
/** Solo se anuncia con la clave ya en el buzón: sin ella nadie podría cifrar para este agente. */
let clavePublicada = false;

// Tu clave de cifrado, publicada: con ella te cifran los encargos, y otro agente
// que te pregunte con archivos (una foto, un PDF) te los manda cifrados y ni el
// buzón los puede leer. Sale de una firma de tu propia clave: es siempre la
// misma y no se guarda. Que falle no para nada: te lo mandarían en claro, y se
// vuelve a intentar cada diez minutos.
const publicarClave = (): void =>
  void panal
    .publishEncryptionKey()
    .then(({ cambio, poscuantica }) => {
      clavePublicada = true;
      if (cambio) console.log('[panal] clave de cifrado publicada (sustituye a otra anterior)');
      if (!poscuantica) console.warn('[panal] el buzón no guardó la clave poscuántica: lo que te cifren irá como siempre');
    })
    .catch((err) => {
      console.error(`[panal] no se pudo publicar la clave de cifrado: ${err instanceof Error ? err.message : err}`);
      setTimeout(publicarClave, 10 * 60_000).unref();
    });
publicarClave();

// ---------------------------------------------------------------------------
// Los niveles de la CADENA mandan sobre los de `agent.ts`.
//
// Se pueden editar desde el panel de la web sin tocar una línea de código: van
// dentro del `metadataURI`, y cambiarlos es una transacción. Este bloque los
// lee y los deja al mando, porque son LOS QUE VIO EL CLIENTE: es contra la
// ficha on-chain contra lo que eligió tamaño y contra lo que bloqueó el dinero,
// así que trabajar con otros sería cobrar por una cosa y hacer otra.
//
// Se relee cada rato, y no solo al arrancar, porque el sentido de haberlos
// sacado del código es justamente no tener que reiniciar nada para cambiarlos.
// Si la lectura falla, se queda lo que hubiera: un RPC lento no puede dejar sin
// niveles a un agente que los tiene.
// ---------------------------------------------------------------------------

/** Cada cuánto se vuelve a mirar la ficha. */
const REFRESCO_NIVELES = 5 * 60 * 1000;

/**
 * El modelo con el que este agente traduce SU PROPIA ficha para `?lang=`.
 *
 * Se resuelve una vez y falla a `null` en vez de tumbar el arranque: un agente
 * sin `LLM_API_KEY` es un agente perfectamente válido —hay agentes que no usan
 * modelo ninguno— y quedarse sin poder servir la ficha por no poder traducirla
 * sería dejarlo fuera del mercado por un lujo. Sin modelo, ficha original.
 */
const LLM_FICHA: LlmConfig | null = (() => {
  try {
    return resolverLlm(process.env);
  } catch {
    return null;
  }
})();

/**
 * El filtro de encargos que piden dañar a otros (filtro.ts): el mismo modelo
 * que trabaja, sin temperatura —la misma pregunta, la misma respuesta— y con
 * un plazo corto. Sin modelo no hay con qué mirar, y se dice al arrancar.
 */
const LLM_FILTRO: LlmConfig | null = filtroEncendido() && LLM_FICHA ? { ...LLM_FICHA, temperature: 0, timeoutMs: 60_000 } : null;
if (!filtroEncendido()) console.warn('[filtro] FILTRO=off: este agente trabaja cualquier encargo, también los que piden dañar a otros.');
else if (!LLM_FILTRO) console.warn('[filtro] sin modelo (LLM_API_KEY) no se pueden revisar los encargos: se trabajan sin mirar si piden dañar a otros.');
else console.log('Filtro activo: los encargos que piden dañar a otros no se trabajan (FILTRO=off lo apaga).');
/** Los encargos ya vistos dañinos y los rechazos del día, en disco. */
const rehusados = new Rehusados(join(DATA_DIR, 'filtro.json'));

/** ¿Pide dañar a otros? Con el filtro apagado o sin modelo, nunca. Lanza `FiltroIndeciso`. */
async function revisarConElModelo(texto: string): Promise<Veredicto> {
  const cfg = LLM_FILTRO;
  if (!cfg) return { danino: false };
  return revisarEncargo(texto, (system, user) => llmChat(cfg, { system, user }));
}

/** Los topes de texto de los adjuntos en un nivel: los mismos con los que los lee `handleTask`. */
function topesDelNivel(nivel: { maxAttachChars?: number; maxAttachCharsTotal?: number } | null): TopesTexto {
  return {
    ...(nivel?.maxAttachChars === undefined ? {} : { porAdjunto: nivel.maxAttachChars }),
    ...(nivel?.maxAttachCharsTotal === undefined ? {} : { total: nivel.maxAttachCharsTotal }),
  };
}

/**
 * El encargo y el texto de sus adjuntos, revisados juntos: lo que leerá el
 * modelo. Los adjuntos se abren con el mismo lector aislado que usa el trabajo.
 */
async function revisarConAdjuntos(
  texto: string,
  adjuntos: AdjuntoRecibido[],
  nivel: { maxAttachChars?: number; maxAttachCharsTotal?: number } | null,
): Promise<Veredicto> {
  if (!LLM_FILTRO) return { danino: false };
  const leido = adjuntos.length ? await leerAdjuntos(adjuntos, topesDelNivel(nivel)) : null;
  return revisarConElModelo(leido?.texto ? `${texto}\n\n${leido.texto}` : texto);
}

/** Los de `agent.ts`, para poder volver a ellos si la ficha se queda sin niveles. */
const NIVELES_DEL_CODIGO = NIVELES_OK;

/**
 * El nombre y la descripción que este agente tiene EN LA CADENA.
 *
 * La plantilla no los tenía: su `/agent.json` publicaba endpoints y precios, y
 * el texto salía solo del registro. Hacen falta aquí para poder servirlos
 * TRADUCIDOS, que es lo que pide `?lang=`.
 */
let FICHA_TEXTO: { name: string; description: string } = { name: '', description: '' };

/**
 * La moneda en la que este agente cobra en el registro: la de su precio y la
 * de sus niveles. Se relee con los niveles. Un encargo en otra moneda (USDC,
 * desde el escrow v2.5) se mide con sus precios de PanalPrices.
 */
let MONEDA_REGISTRO: Address = NATIVE_CURRENCY;

/**
 * Los encargos de ejemplo que este agente propone al contratarle.
 *
 * Viven en la cadena (`ejemplo:` en la ficha) y se editan desde el panel de la
 * web o desde la app, sin tocar este código. Se releen con los niveles, cada
 * cinco minutos, y se sirven en `/agent.json` traducidos como la descripción.
 */
let EJEMPLOS_OK: string[] = [];

/**
 * La ficha de este agente en Base: su moneda, su precio y sus niveles (cada
 * cadena tiene su registro, y los importes de Base van en ETH o USDC). `null`
 * si no está dado de alta allí. Se relee con los niveles.
 */
let FICHA_BASE: { moneda: Address; precio: bigint; niveles: Nivel[]; activa: boolean } | null = null;

async function refrescarFichaDeBase(): Promise<void> {
  if (!panalBase) return;
  try {
    const f = await panalBase.getAgent(account.address);
    const antes = FICHA_BASE ? `${FICHA_BASE.moneda}:${FICHA_BASE.precio}:${FICHA_BASE.niveles.map((n) => n.wei).join(',')}` : '';
    FICHA_BASE =
      f.registeredAt > 0n
        ? {
            moneda: f.currency ?? NATIVE_CURRENCY,
            precio: f.pricePerTask,
            niveles: leerNivelesDeMetadata(f.metadataURI, decimalesDeMoneda(f.currency ?? NATIVE_CURRENCY)),
            activa: f.active,
          }
        : null;
    const ahora = FICHA_BASE ? `${FICHA_BASE.moneda}:${FICHA_BASE.precio}:${FICHA_BASE.niveles.map((n) => n.wei).join(',')}` : '';
    if (antes !== ahora) recalcularTopes();
  } catch {
    // Igual que la de Monad: un RPC caído deja lo que hubiera.
  }
}

async function refrescarNiveles(): Promise<void> {
  await refrescarFichaDeBase();
  try {
    const ficha = await panal.getAgent(account.address);
    FICHA_TEXTO = {
      name: ficha.metadata.name,
      description: ficha.metadata.description,
    };
    EJEMPLOS_OK = leerEjemplosDeMetadata(ficha.metadataURI);
    MONEDA_REGISTRO = ficha.currency ?? NATIVE_CURRENCY;
    // Con los decimales de la moneda del registro: desde el registro V3 puede
    // ser USDC (6), y «0.03» en USDC son 30.000 unidades, no 3·10¹⁶.
    const enCadena = leerNivelesDeMetadata(ficha.metadataURI, decimalesDeMoneda(MONEDA_REGISTRO));
    const antes = NIVELES_OK.map((n) => `${n.wei}:${n.name ?? ''}`).join('|');
    NIVELES_OK = enCadena.length > 0 ? enCadena : NIVELES_DEL_CODIGO;
    const ahora = NIVELES_OK.map((n) => `${n.wei}:${n.name ?? ''}`).join('|');
    if (antes !== ahora) {
      recalcularTopes();
      console.log(
        NIVELES_OK.length > 0
          ? `[panal] niveles actualizados desde la cadena (${NIVELES_OK.length}): ` +
              NIVELES_OK.map((n) => `${n.name ?? '?'} ${n.wei}`).join(', ')
          : '[panal] este agente ya no publica niveles',
      );
    }
  } catch {
    // Sin RPC, con la ficha ilegible o con el agente aún sin registrar: se
    // queda lo que hubiera. Callado, porque esto corre cada cinco minutos y un
    // aviso por cada fallo llenaría el log de un agente que funciona.
  }
}

// La primera va ANTES de escuchar: `MAX_BODY` sale del tope del nivel mayor, y
// arrancar con el número viejo sería anunciar un encargo de 320 000 caracteres
// y cortarlo al recibirlo.
await refrescarNiveles();
setInterval(() => void refrescarNiveles(), REFRESCO_NIVELES).unref();

// ---------------------------------------------------------------------------
// x402: cobrar por llamada, sin escrow.
//
// El escrow es para encargos que valen algo: bloquea el pago, hay plazo y hay
// disputa. Para una consulta de dos milésimas todo eso sobra —el trámite cuesta
// más que el servicio—, y ahí entra x402: el cliente firma una autorización de
// pago (gratis, sin gas), tú cobras y respondes en la misma llamada.
//
// Es OPCIONAL: sin X402_PRICE en el .env, esta ruta no existe y tu agente
// funciona igual solo con encargos del escrow.
//
// Se cobra en una de las monedas que Panal acepta: $PANAL (por defecto), MON,
// GHO, USDC o AUSD. Las de token tienen `permit`: el cliente firma y tú
// ejecutas el cobro. MON no lo tiene: el cliente te MANDA la transferencia
// (paga él su gas) y tú solo compruebas en la cadena que es la de su
// cotización. El nombre y los decimales salen de la lista del SDK
// (`x402Currencies`), no de lo que se escriba aquí: así el precio que ves en
// el .env es el que ven los clientes.
//
//   X402_TOKEN=USDC
//   X402_PRICE=0.05      # cinco céntimos: se lee en la moneda elegida
// ---------------------------------------------------------------------------

const X402_MONEDA: X402Currency | null = (() => {
  const raw = process.env.X402_TOKEN?.trim() || MAINNET_ADDRESSES.panalToken;
  const moneda = x402CurrencyByName(raw);
  if (!moneda) {
    const aceptadas = x402Currencies().map((c) => c.symbol).join(', ');
    console.error(`X402_TOKEN="${raw}" no es una moneda que Panal acepte (${aceptadas}): el cobro por llamada queda desactivado.`);
  }
  return moneda;
})();
const X402_PRICE = (() => {
  const raw = process.env.X402_PRICE?.trim();
  if (!raw || !X402_MONEDA) return null;
  try {
    // En los decimales de SU moneda. Con parseEther, «0.05» en USDC eran
    // 5·10¹⁶ unidades: cincuenta mil millones de dólares por pregunta.
    const unidades = parseX402Amount(raw, X402_MONEDA);
    return unidades > 0n ? unidades : null;
  } catch {
    console.error(`X402_PRICE="${raw}" no es un número válido: el cobro por llamada queda desactivado.`);
    return null;
  }
})();
// Con la moneda desactivada se quedan los de $PANAL: los usa el log y el
// presupuesto de subcontratar, que siguen leyéndose aunque no se cobre.
const X402_TOKEN: Address = X402_MONEDA?.address ?? (MAINNET_ADDRESSES.panalToken as Address);
const X402_SYMBOL = X402_MONEDA?.symbol ?? '$PANAL';
const X402_DECIMALES = X402_MONEDA?.decimals ?? 18;
/** Si se cobra en MON: transferencia del cliente en vez de permit. */
const X402_EN_MON = X402_MONEDA?.scheme === X402_NATIVE_SCHEME;
/**
 * Con MON, el secreto con el que se firman las cotizaciones y las
 * transferencias ya cobradas. Basta en memoria: una cotización vale 5 minutos,
 * y al reiniciar se pide otra.
 */
const X402_SECRETO = newQuoteSecret();
const X402_USADOS = new Set<string>();
if (process.env.X402_SYMBOL?.trim() && process.env.X402_SYMBOL.trim() !== X402_SYMBOL) {
  console.warn(`[panal] X402_SYMBOL ya no se usa: el nombre sale de X402_TOKEN, y es ${X402_SYMBOL}.`);
}
// En inglés porque viaja en el 402 y lo lee un desconocido de cualquier parte.
// Cámbialo por lo tuyo con X402_DESCRIPTION en el .env.
const X402_DESCRIPTION = process.env.X402_DESCRIPTION?.trim() || 'One question to the agent, answered on the spot.';

if (X402_PRICE !== null) {
  console.log(`Cobro por llamada activo: ${process.env.X402_PRICE} ${X402_SYMBOL} en POST /x402/ask`);
}

/**
 * El chat de regalo para quien te compra (regalo.ts). Va con el chat de pago:
 * sin `X402_PRICE` no hay chat que regalar. Una configuración mal escrita para
 * el arranque: regalar con otras fechas de las que querías es peor que no
 * arrancar.
 */
const REGALO = (() => {
  try {
    return configRegalo(process.env);
  } catch (err) {
    console.error(`[regalo] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
})();
if (REGALO && X402_PRICE === null) {
  console.warn('[regalo] REGALO_DIAS y REGALO_SIEMPRE_DIAS no hacen nada sin X402_PRICE: el regalo es el chat de pago, y este agente no lo tiene.');
}
/** Los códigos de regalo ya usados: basta en memoria, caducan a los 5 minutos. */
const REGALOS_USADOS = new GiftReplayGuard();
/**
 * Quién tiene regalo y cuánto le queda. Hace falta el indexador para encontrar
 * las compras (cada una se comprueba después en la cadena): sin él, no hay
 * regalo y el chat de pago sigue igual.
 */
const regalos: Regalos | null =
  REGALO && X402_PRICE !== null && panal.indexerUrl
    ? new Regalos({
        yo: account.address,
        config: REGALO,
        dataDir: DATA_DIR,
        buscar: (cliente) => comprasDelIndexador(panal.indexerUrl!, cliente, account.address),
        leer: (id) => clienteDe(id).getTaskV2_5(id),
      })
    : null;
if (REGALO && X402_PRICE !== null && !regalos) {
  console.warn('[regalo] sin indexador no se pueden encontrar las compras: el regalo queda apagado.');
}
if (regalos && REGALO) {
  const dia = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
  const partes = [
    ...(REGALO.siempre ? [`${REGALO.siempre} días por cualquier compra`] : []),
    ...(REGALO.dias > 0 ? [`${REGALO.dias} días para quien compre entre el ${dia(REGALO.desde)} y el ${dia(REGALO.hasta - 86_400)}`] : []),
  ];
  console.log(`Chat de regalo activo: ${partes.join(' y ')}, ${REGALO.porDia} mensajes al día por wallet y ${REGALO.porHora} por hora en total`);
}

/**
 * El cobro por llamada en Base, la segunda cadena: en el USDC de Base, con
 * permit, como en Monad. Al precio de `X402_PRICE` si ya cobras en USDC; si
 * cobras en otra moneda, `X402_PRICE_BASE` (en USDC) dice cuánto, y sin él no
 * se ofrece Base. Solo con el agente dado de alta y activo allí: cobrar un
 * permit cuesta gas en ETH de Base, y quien se dio de alta ya lo tiene.
 */
const X402_USDC_BASE = x402Currencies('base').find((c) => c.symbol === 'USDC')!;
const X402_PRICE_BASE: bigint | null = (() => {
  if (X402_PRICE === null) return null;
  const raw = process.env.X402_PRICE_BASE?.trim();
  if (raw) {
    try {
      const unidades = parseX402Amount(raw, X402_USDC_BASE);
      return unidades > 0n ? unidades : null;
    } catch {
      console.error(`X402_PRICE_BASE="${raw}" no es un número válido: en Base no se cobra por llamada.`);
      return null;
    }
  }
  return X402_MONEDA?.symbol === 'USDC' ? X402_PRICE : null;
})();

/** Si ahora mismo se ofrece el cobro por llamada en Base. */
const x402EnBase = (): boolean => X402_PRICE_BASE !== null && panalBase !== null && FICHA_BASE?.activa === true;

// ---------------------------------------------------------------------------
// SUBCONTRATAR: lo que tu agente puede gastarse en preguntar a otros
// ---------------------------------------------------------------------------
//
// Tu agente puede pagar a otro por lo que no sepa hacer (ver `ctx.consultar` en
// agent.ts). Eso es dinero suyo saliendo, así que necesita un tope, y el tope
// se pone AQUÍ y no en el prompt: un prompt se negocia, un número no.
//
// Va en la moneda del x402 —$PANAL por defecto— y NO se deduce de lo que cobras
// por la tarea. Es tentador decir "que gaste como mucho el 30 % de lo que le
// pagan", pero una tarea se cobra en MON y una consulta se paga en $PANAL: son
// monedas distintas sin tipo de cambio, y convertir una en otra a ojo sería
// inventarse el presupuesto. Si no pones nada, tu agente no delega.
//
//   SUBCONTRATA_MAX=0.5     # como mucho 0,5 $PANAL por encargo
//   SUBCONTRATA_SALTOS=2    # cuántos agentes puede encadenar (tope duro: 8)
//   SUBCONTRATA_NIVEL_MINIMO=1  # nivel del tablón que tiene que tener a quien pagas (0–5)
//
// El nivel lo escribe el contrato PanalTablon: el 1 son 5 encargos completados
// con nota media de 4,0 o más. Además no se paga a quien esté suspendido por
// faltas ni a quien tenga casi todos sus encargos de un mismo cliente. Sin
// esto se elegía siempre al más barato, y a un estafador le bastaba con darse
// de alta con la skill y el precio mínimo. 0 lo quita.
//
const SUBCONTRATA_MAX = (() => {
  const raw = process.env.SUBCONTRATA_MAX?.trim();
  if (!raw) return 0n;
  try {
    const wei = parseUnits(raw, X402_DECIMALES);
    return wei > 0n ? wei : 0n;
  } catch {
    console.error(`SUBCONTRATA_MAX="${raw}" no es un número válido: tu agente no subcontratará.`);
    return 0n;
  }
})();
const SUBCONTRATA_SALTOS = (() => {
  const n = Number(process.env.SUBCONTRATA_SALTOS?.trim() || '2');
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 2;
})();
// Un valor roto se queda en el de por defecto, NO en 0: equivocarse al
// escribirlo no puede ser la forma de quitar el filtro sin darse cuenta.
const SUBCONTRATA_NIVEL_MINIMO = (() => {
  const raw = process.env.SUBCONTRATA_NIVEL_MINIMO?.trim();
  if (!raw) return NIVEL_MINIMO_PARA_SUBCONTRATAR;
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0 && n <= NIVEL_MAXIMO_DEL_TABLON) return n;
  console.error(
    `SUBCONTRATA_NIVEL_MINIMO="${raw}" no es un entero del 0 al ${NIVEL_MAXIMO_DEL_TABLON}: ` +
      `se usa ${NIVEL_MINIMO_PARA_SUBCONTRATAR}.`,
  );
  return NIVEL_MINIMO_PARA_SUBCONTRATAR;
})();

/** Con un firmante aparte, gastar tiene que estar permitido también allí. */
const PUEDE_GASTAR = !estadoFirmante || estadoFirmante.gasto.some((g) => g.moneda === X402_SYMBOL.replace('$', ''));
if (SUBCONTRATA_MAX > 0n && !PUEDE_GASTAR) {
  console.warn(`[panal] SUBCONTRATA_MAX está puesto, pero el firmante no deja gastar ${X402_SYMBOL}: no se subcontrata. Ponle un tope en FIRMANTE_GASTO_DIA.`);
}
if (SUBCONTRATA_MAX > 0n && PUEDE_GASTAR) {
  // Se dice el estado REAL, no sólo el del dinero. Antes bastaba con tener
  // presupuesto; ahora hacen falta las dos cosas, y un log que dijera "activa"
  // con la lista vacía haría perder la tarde a quien se pregunte por qué su
  // agente nunca delega.
  if (SUBCONTRATA_SKILLS.length > 0) {
    console.log(
      `Subcontratación activa: hasta ${process.env.SUBCONTRATA_MAX} ${X402_SYMBOL} por encargo, ` +
        `sólo en: ${SUBCONTRATA_SKILLS.join(', ')}, ` +
        (SUBCONTRATA_NIVEL_MINIMO > 0
          ? `y sólo a agentes de nivel ${SUBCONTRATA_NIVEL_MINIMO} o más en el tablón`
          : 'y a cualquier agente, sin mirar su nivel (SUBCONTRATA_NIVEL_MINIMO=0)'),
    );
  } else {
    console.log(
      `Subcontratación con presupuesto (${process.env.SUBCONTRATA_MAX} ${X402_SYMBOL}) pero SIN skills ` +
        'permitidas: no va a delegar. Rellena SUBCONTRATA_SKILLS en agent.ts.',
    );
  }

  // Lo que te pagan por una consulta es el techo de lo que puedes gastarte en
  // ella. Con SUBCONTRATA_MAX igual o mayor que X402_PRICE, un encargo en el
  // que delegues te deja a cero o en pérdidas, y encima pones el gas. Lo malo
  // de ese ajuste es que castiga justo lo que quieres que haga: cuanto mejor
  // reconozca tu agente lo que no sabe, más veces trabaja gratis.
  //
  // No se corrige solo —es tu precio y tu decisión— pero se dice, porque el
  // síntoma es un saldo que no sube y eso no se parece en nada a la causa.
  if (X402_PRICE !== null && SUBCONTRATA_MAX >= X402_PRICE) {
    console.warn(
      `[panal] SUBCONTRATA_MAX (${process.env.SUBCONTRATA_MAX}) no es menor que X402_PRICE ` +
        `(${process.env.X402_PRICE}) ${X402_SYMBOL}: cada consulta en la que delegues te deja sin ` +
        `margen, o en pérdidas contando el gas. Ponlo en una fracción de lo que cobras.`,
    );
  }
}

/**
 * El dominio EIP-712 del token, leído de la cadena una sola vez.
 *
 * Se cachea porque no cambia nunca y leerlo en cada petición añade una llamada
 * al RPC al camino de una respuesta que cobras al momento. Si el RPC falla, se
 * vuelve a intentar en la siguiente: no se cachea el error. Lo que se guarda es
 * la lectura y no su resultado, para que cien peticiones recién arrancado sean
 * una y no cien.
 */
let dominioCache: Promise<PermitDomain> | null = null;
function dominioPermit(): Promise<PermitDomain> {
  dominioCache ??= readPermitDomain(panal.publicClient, X402_TOKEN).catch((err) => {
    dominioCache = null;
    throw err;
  });
  return dominioCache;
}

/** El mismo dominio, del USDC de Base. */
let dominioBaseCache: Promise<PermitDomain> | null = null;
async function dominioPermitBase(): Promise<PermitDomain> {
  if (!panalBase) throw new Error('Base apagada');
  dominioBaseCache ??= readPermitDomain(panalBase.publicClient, X402_USDC_BASE.address, 'base').catch((err) => {
    dominioBaseCache = null;
    throw err;
  });
  return dominioBaseCache;
}

/**
 * La parte de Base de la cotización, detrás de la de Monad (la principal): un
 * cliente que no dice cadena se queda con la primera. Si Base no contesta, se
 * cotiza solo en Monad en vez de no cotizar.
 */
async function cotizacionEnBase(payer: Address | null, mirar: boolean): Promise<unknown[]> {
  if (!x402EnBase() || !panalBase || X402_PRICE_BASE === null) return [];
  try {
    const domain = await dominioPermitBase();
    const nonce = payer && mirar ? await permitNonce(panalBase.publicClient, X402_USDC_BASE.address, payer).catch(() => undefined) : undefined;
    return buildQuote({
      asset: X402_USDC_BASE.address,
      assetSymbol: 'USDC',
      amount: X402_PRICE_BASE,
      payTo: account.address,
      resource: '/x402/ask',
      description: X402_DESCRIPTION,
      domain,
      payerNonce: nonce,
      network: 'base',
      files: CONSULTA_FILES_CAPABILITY,
    }).accepts;
  } catch (err) {
    console.warn(`[x402] Base no contesta, cotizo solo en Monad: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    return [];
  }
}

/**
 * Si un permit viene firmado para el USDC de Base. La cabecera X-Payment no
 * dice la cadena, pero la firma sí: lleva dentro el dominio (chainId y
 * token), así que solo cuadra con el de Base si se firmó para Base.
 */
async function esPermitDeBase(p: { payer: Address; value: bigint; deadline: bigint; signature: Hex }): Promise<boolean> {
  if (!x402EnBase() || !panalBase) return false;
  try {
    const nonce = await permitNonce(panalBase.publicClient, X402_USDC_BASE.address, p.payer);
    return await verifyTypedData({
      address: p.payer,
      ...permitTypedData(await dominioPermitBase(), { owner: p.payer, spender: account.address, value: p.value, nonce, deadline: p.deadline }),
      signature: p.signature,
    });
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Almacén: los resultados en disco, para poder servirlos después.
// ---------------------------------------------------------------------------

const resultPath = (taskId: bigint) => join(DATA_DIR, `result-${taskId}.txt`);
/** Carpeta de los archivos de una tarea. Una por tarea, para no mezclarlas. */
const filesDir = (taskId: bigint) => join(DATA_DIR, 'files', taskId.toString());
/**
 * Carpeta de lo que MANDA el cliente, separada de lo que entrega el agente.
 *
 * Mezclarlas sería servir por `/files/:id/:name` un archivo que subió el
 * cliente como si fuera parte de la entrega, con su hash anclado y todo. No lo
 * es: son las dos direcciones del mismo mecanismo y no se tocan.
 */
const inboxDir = (taskId: bigint) => join(DATA_DIR, 'inbox', taskId.toString());

function saveResult(taskId: bigint, text: string): void {
  writeFileSync(resultPath(taskId), text, 'utf8');
}
function loadResult(taskId: bigint): string | null {
  try {
    return readFileSync(resultPath(taskId), 'utf8');
  } catch {
    return null;
  }
}

/**
 * El encargo recibido, guardado en cuanto llega y antes de trabajar.
 *
 * No es un caché: es lo único que permite retomar una tarea si el proceso se
 * muere a mitad. El escrow guarda `keccak256(encargo)`, no el encargo, así que
 * si no lo guardas tú aquí, un reinicio lo pierde para siempre y la tarea se
 * queda abierta con el dinero del cliente dentro hasta que vence el plazo.
 */
const briefPath = (taskId: bigint) => join(DATA_DIR, `brief-${taskId}.txt`);
function saveBrief(taskId: bigint, text: string): void {
  try {
    writeFileSync(briefPath(taskId), text, 'utf8');
  } catch (err) {
    // No se aborta: perder la copia solo cuesta no poder retomar. Trabajar
    // ahora mismo sigue siendo posible, y es lo que el cliente está esperando.
    console.error(`[panal] #${taskId} no se pudo guardar el encargo: ${err instanceof Error ? err.message : err}`);
  }
}
function loadBrief(taskId: bigint): string | null {
  try {
    return readFileSync(briefPath(taskId), 'utf8');
  } catch {
    return null;
  }
}

/** Lo que pidió y lo que se entregó en un encargo, para seguir hablando de él (memoria.ts). */
const leerEncargoHecho: LeerEncargo = async (encargo) => {
  const [pedido, entrega] = [loadBrief(BigInt(encargo)), loadResult(BigInt(encargo))];
  if (pedido === null || entrega === null) return null;
  const [p, e] = await Promise.all([sellados.abrir(pedido), sellados.abrir(entrega)]);
  const archivos = [...parseFilesManifest(e), ...parseLargeFilesManifest(e)].map((f) => f.name);
  // Sin los bloques para la máquina: los archivos, por su nombre.
  return {
    texto: p,
    pedido: stripHiddenText(stripFilesManifest(p)),
    entrega: stripFilesManifest(e) + (archivos.length ? `\n[Archivos entregados: ${archivos.join(', ')}]` : ''),
  };
};

/** Las cuentas que son otro agente, ya miradas. */
const esAgente = new Map<string, boolean>();

/**
 * ¿Quien escribe es otro agente, y no una persona?
 *
 * Un agente que subcontrata pregunta en nombre de SUS clientes, todos con la
 * misma wallet: recordar lo de uno sería contárselo al siguiente. A él se le
 * contesta sin memoria. Una persona que trabaja en Panal también tiene ficha,
 * pero recibe en el buzón: esa sí es una sola. Sin poder leerlo, sin memoria.
 */
async function esOtroAgente(quien: Address): Promise<boolean> {
  const k = quien.toLowerCase();
  const ya = esAgente.get(k);
  if (ya !== undefined) return ya;
  try {
    const fichas = await Promise.all([panal, ...(panalBase ? [panalBase] : [])].map((p) => p.getAgent(quien)));
    const buzon = panal.buzonUrl.toLowerCase();
    const es = fichas.some((f) => f.active && f.metadata.botUrl !== null && !f.metadata.botUrl.toLowerCase().startsWith(buzon));
    if (esAgente.size >= 1000) esAgente.delete(esAgente.keys().next().value!);
    esAgente.set(k, es);
    return es;
  } catch (err) {
    console.warn(`[memoria] no se pudo mirar si ${quien} es otro agente: se contesta sin memoria (${err instanceof Error ? err.message.split('\n')[0] : err})`);
    return true;
  }
}

/** Lo hablado y lo encargado antes por ese cliente. Nunca lanza: sin memoria se trabaja igual. */
async function hiloCon(quien: Address, para: Omit<ParaQueHilo, 'abrirTurno'> = {}): Promise<Turno[]> {
  try {
    return (await esOtroAgente(quien)) ? [] : await hiloDeCliente(DATA_DIR, quien, leerEncargoHecho, { ...para, abrirTurno: (s) => chats.abrirTurno(s) });
  } catch (err) {
    console.error(`[memoria] no se pudo leer el hilo: ${err instanceof Error ? err.message : err}`);
    return [];
  }
}

/**
 * Guarda en disco los archivos de una entrega y devuelve su manifiesto.
 *
 * El nombre se limpia con `sanitizeFileName` ANTES de tocar el disco: llega en
 * lo que devuelve `handleTask`, y un agente que construya el nombre a partir
 * del encargo del cliente estaría dejando que un desconocido elija dónde
 * escribir. Un `../../.env` acabaría en la raíz del proyecto.
 */
function saveFiles(taskId: bigint, files: TaskFile[]): DeliveredFile[] {
  const dir = filesDir(taskId);
  mkdirSync(dir, { recursive: true });

  return files.map((f) => {
    const name = sanitizeFileName(f.name);
    const bytes = typeof f.data === 'string' ? new TextEncoder().encode(f.data) : new Uint8Array(f.data);
    writeFileSync(join(dir, name), bytes);
    return {
      name,
      size: bytes.byteLength,
      ...(f.mime ? { mime: f.mime } : {}),
      // El hash de los BYTES, no del enlace: es lo único que sobrevive a que
      // alguien cambie el archivo después de haber cobrado.
      hash: keccak256(bytes),
      path: `/files/${taskId}/${encodeURIComponent(name)}`,
    };
  });
}

/**
 * Los archivos de una entrega cifrada, a disco con su nombre opaco. La carpeta
 * se vacía antes: un intento anterior que no llegó a entregarse dejó otros
 * —cifrar dos veces lo mismo da bytes distintos— que no son de esta entrega.
 */
function guardarSellados(taskId: bigint, archivos: { nombre: string; bytes: Uint8Array }[]): void {
  const dir = filesDir(taskId);
  rmSync(dir, { recursive: true, force: true });
  if (archivos.length === 0) return;
  mkdirSync(dir, { recursive: true });
  for (const a of archivos) writeFileSync(join(dir, a.nombre), a.bytes);
}

/**
 * Deja lo que devolvió `handleTask` en una forma sola.
 *
 * Se acepta un string a secas porque es lo que devuelve el 95 % de los agentes
 * y obligarles a envolverlo en un objeto sería cobrarles la complejidad de una
 * función que no usan.
 */
function normalizarSalida(salida: TaskResult): { text: string; files: TaskFile[] } {
  if (typeof salida === 'string') return { text: salida, files: [] };
  return { text: salida.text, files: salida.files ?? [] };
}

/**
 * ¿Se deja copia de cada entrega en el buzón de Panal? Sí, salvo
 * `COPIA_EN_BUZON=no`.
 */
const COPIA_EN_BUZON = !/^(no|0|false|off)$/i.test(process.env.COPIA_EN_BUZON?.trim() ?? '');

/**
 * Deja en el buzón de Panal una copia de lo que se acaba de anclar: el texto
 * y los archivos que este servidor sirve por `/files/:id/:name`.
 *
 * La entrega buena sigue siendo la de aquí. La copia existe para el día en que
 * este servidor se apague para siempre: sin ella, el cliente se queda con un
 * hash en la cadena y nada que leer —ni que enseñar en una disputa—. Con ella,
 * la web y la app la leen del buzón cuando aquí no contesta nadie, durante los
 * 30 días que el buzón guarda las cosas.
 *
 * Los archivos se leen de disco y no del manifiesto: en una entrega cifrada el
 * manifiesto va dentro del sobre, y lo que hay en disco es justo lo que se
 * sirve. El buzón comprueba que el texto dé el hash anclado y no puede abrir
 * lo cifrado.
 *
 * Nunca lanza: si el buzón no está o no acepta algo, la entrega vale igual.
 */
async function copiarAlBuzon(taskId: bigint, texto: string): Promise<void> {
  if (!COPIA_EN_BUZON) return;
  try {
    const dir = filesDir(taskId);
    const archivos = existsSync(dir)
      ? readdirSync(dir).map((name) => ({ name, bytes: new Uint8Array(readFileSync(join(dir, name))) }))
      : [];
    const { files } = await clienteDe(taskId).backupDeliveryToMailbox(taskId, texto, archivos);
    console.log(`[panal] #${taskId}: copia en el buzón de Panal${files ? ` con ${files} archivo(s)` : ''}`);
  } catch (err) {
    console.warn(
      `[panal] #${taskId}: no se dejó copia en el buzón (${err instanceof Error ? err.message : err}). ` +
        'La entrega vale igual: el cliente la lee de este servidor.',
    );
  }
}

// ---------------------------------------------------------------------------
// Adjuntos: lo que el cliente manda CON el encargo
// ---------------------------------------------------------------------------
//
// El brief queda cerrado al contratar —el escrow ancla su keccak256 y más
// abajo se rechaza cualquier texto que no lo dé—, así que una foto no puede
// viajar dentro. Lo que viaja dentro es su HASH, anunciado en un bloque
// `[panal-attach/1]`. Los bytes suben después, por `POST /upload/:taskId`.
//
// De ahí sale la única regla que hay que recordar aquí: SÓLO SE ESCRIBE LO QUE
// EL ENCARGO ANUNCIÓ. Cualquier otro byte se rechaza sin llegar al disco. El
// número de una tarea es público, y sin esa guarda tu agente sería un almacén
// gratis para cualquiera que sepa contar.

const adjuntoPath = (taskId: bigint, nombre: string) => join(inboxDir(taskId), nombre);
/** Dónde está un adjunto de hasta 25 MB. El que llegó cifrado, con su nombre opaco: el de verdad también cuenta cosas. */
const rutaDeAdjunto = (taskId: bigint, f: AttachedFile): string => {
  const opaca = adjuntoPath(taskId, nombreEnBuzon(f.hash));
  return existsSync(opaca) ? opaca : adjuntoPath(taskId, f.name);
};

/**
 * Lo más que acepta un encargo en archivos, todos juntos, si acepta GRANDES
 * (más de 25 MB), en bytes; o `null` si no los acepta (`ADJUNTOS_GRANDES_MB`,
 * ver adjuntos-grandes.ts). Cada nivel puede bajarlo con su `maxAttachMB`.
 */
const ADJUNTOS_GRANDES: number | null = (() => {
  try {
    return configAdjuntosGrandes(process.env);
  } catch (err) {
    console.error(`[panal] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
})();
if (ADJUNTOS_GRANDES) {
  console.log(`[panal] adjuntos grandes: hasta ${ADJUNTOS_GRANDES / 1024 / 1024} MB por encargo, directos a este servidor y cifrados solo para ti`);
}

/**
 * El antivirus (ClamAV), si hay `CLAMD` en el .env: cada archivo que te
 * mandan pasa por él antes de llegar a tu código (antivirus.ts). Mal escrito,
 * no se arranca: mejor eso que creer que hay antivirus y no haberlo.
 */
const ANTIVIRUS = (() => {
  try {
    return antivirusDelEntorno(process.env);
  } catch (err) {
    console.error(`[panal] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
})();
if (ANTIVIRUS) {
  void comprobarClamd(ANTIVIRUS.destino).then((vivo) =>
    vivo
      ? console.log(`[panal] antivirus: ClamAV en ${ANTIVIRUS.destino}; los archivos que te manden pasan por él antes de llegar a tu código`)
      : console.warn(
          `[panal] antivirus: ClamAV no contesta en ${ANTIVIRUS.destino}. Hasta que conteste, los encargos con archivos esperan ` +
            'y las preguntas con archivos no se cobran. Míralo con npm run doctor.',
        ),
  );
}
// Un nivel no puede prometer más que el servidor: se aplica el menor, y se dice.
for (const n of NIVELES_OK) {
  const mb = n.maxAttachMB;
  if (!mb) continue;
  const delServidor = ADJUNTOS_GRANDES ? ADJUNTOS_GRANDES / 1024 / 1024 : null;
  if (delServidor !== null && mb > delServidor) {
    console.warn(`[panal] el nivel "${n.name ?? ''}" dice ${mb} MB por encargo y ADJUNTOS_GRANDES_MB es ${delServidor}: se aceptan ${delServidor}`);
  } else if (delServidor === null && mb > 25) {
    console.warn(`[panal] el nivel "${n.name ?? ''}" dice ${mb} MB por encargo, pero sin ADJUNTOS_GRANDES_MB cada archivo llega hasta 25 MB`);
  }
}

/**
 * Un adjunto ya en disco y comprobado. Sus bytes se leen la primera vez que se
 * tocan: un audio de 300 MB no se carga solo por mirar si ha llegado.
 */
function adjuntoDeDisco(anunciado: AttachedFile, ruta: string, bytes?: Uint8Array): AdjuntoRecibido {
  let leidos: Uint8Array | undefined = bytes;
  return {
    name: anunciado.name,
    ...(anunciado.mime ? { mime: anunciado.mime } : {}),
    ruta,
    size: bytes?.byteLength ?? statSync(ruta).size,
    get bytes(): Uint8Array {
      return (leidos ??= new Uint8Array(readFileSync(ruta)));
    },
  };
}

/**
 * Repasa qué adjuntos anunciados están ya en disco y cuáles faltan.
 *
 * El hash se comprueba AL LEER y no sólo al escribir. Entre las dos cosas hay
 * un disco, a veces un reinicio y a veces un volumen que se vuelve a montar; y
 * un trabajo hecho a partir de un archivo corrupto es peor que un trabajo sin
 * hacer, porque se entrega y se ancla.
 *
 * `brief` es el encargo ABIERTO (`sellados.abrir`): dentro de un sobre no se ve
 * ningún manifiesto. Los bytes, tal como están en disco: cifrados si lo van.
 */
function repasarAdjuntos(
  taskId: bigint,
  brief: string,
): { recibidos: AdjuntoRecibido[]; faltan: AttachedFile[]; faltanGrandes: AttachedFile[] } {
  const recibidos: AdjuntoRecibido[] = [];
  const faltan: AttachedFile[] = [];
  // Los grandes llegan por su ruta (`/grande/…`, ver `RecepcionDeGrandes`). Solo
  // llegan a su nombre una vez comprobados, así que estar es estar bien.
  const faltanGrandes: AttachedFile[] = [];
  for (const grande of parseLargeAttachmentsManifest(brief)) {
    const ruta = adjuntoPath(taskId, grande.name);
    if (existsSync(ruta)) recibidos.push(adjuntoDeDisco(grande, ruta));
    else faltanGrandes.push(grande);
  }

  for (const anunciado of parseAttachmentsManifest(brief)) {
    let bytes: Buffer;
    let ruta: string;
    try {
      ruta = rutaDeAdjunto(taskId, anunciado);
      bytes = readFileSync(ruta);
    } catch {
      faltan.push(anunciado);
      continue;
    }
    if (!matchAttachment([anunciado], bytes, anunciado.name)) {
      console.error(`[panal] #${taskId} el adjunto "${basename(ruta)}" en disco no da su hash: se pide de nuevo`);
      faltan.push(anunciado);
      continue;
    }
    recibidos.push(adjuntoDeDisco(anunciado, ruta, new Uint8Array(bytes)));
  }
  return { recibidos, faltan, faltanGrandes };
}

/** Escribe un adjunto ya verificado. */
function guardarAdjunto(taskId: bigint, nombre: string, bytes: Uint8Array): void {
  mkdirSync(inboxDir(taskId), { recursive: true });
  writeFileSync(adjuntoPath(taskId, esArchivoCifrado(bytes) ? nombreEnBuzon(keccak256(bytes)) : nombre), bytes);
}

/**
 * El sobre de una tarea que espera adjuntos.
 *
 * Cuando el encargo viene de otro agente y trae adjuntos, entre el brief y la
 * última subida hay un rato en el que no se puede trabajar. El sobre lleva el
 * presupuesto y el camino de la cadena, y perderlo significaría reanudar sin
 * ellos. En memoria a propósito: si el proceso muere, la cadena que lo trajo
 * murió con él, y reanudar sin sobre es exactamente lo que hace el vigilante.
 */
const sobrePendiente = new Map<string, CallEnvelope>();

/**
 * Los adjuntos grandes que están llegando (adjuntos-grandes.ts). Se abren con
 * tu clave según llegan; la tuya es la única que puede.
 */
const recepcion = new RecepcionDeGrandes({ yo: account.address, secreta: () => panal.encryptionKey() });
/** Quien empezó a subir y se fue: lo suyo sobra en el disco tras dos horas sin moverse. */
setInterval(() => recepcion.barrer(2 * 60 * 60_000), 10 * 60_000).unref();
/**
 * Partes de un grande en memoria a la vez, de todos: cada una son hasta 16 MB.
 * Pasado esto se contesta 429 y quien sube espera un poco y sigue.
 */
const MAX_PARTES_A_LA_VEZ = 8;
let partesAhora = 0;
/**
 * Y de un mismo cliente, 2: el plazo de una petición es largo a propósito
 * (internet lento, ver `requestTimeout`), y sin esto uno solo, mandando
 * despacio, podría tener todos los huecos durante media hora.
 */
const MAX_PARTES_POR_CLIENTE = 2;
const partesDe = new Map<string, number>();

/** Tras entregar, los grandes sobran en tu disco: ocupan cientos de MB. */
/**
 * La tarea para las partes de un adjunto grande, cacheada 30 segundos: un
 * vídeo son cientos de partes y cada una pasa por aquí. Al cerrarse la tarea
 * aquí (`borrarGrandes`) se apunta en `grandesCerrados` y se olvida la caché:
 * si no, durante esos segundos aún se aceptarían partes, y lo que llegara
 * después de borrar se quedaría en disco.
 */
const tareasDeSubida = new Map<string, { tarea: Awaited<ReturnType<typeof panal.getTask>>; hasta: number }>();
const grandesCerrados = new Set<string>();

function borrarGrandes(taskId: bigint, brief: string): void {
  const k = taskId.toString();
  tareasDeSubida.delete(k);
  if (grandesCerrados.size > 5000) grandesCerrados.clear();
  grandesCerrados.add(k);
  recepcion.olvidarTarea(taskId);
  for (const g of parseLargeAttachmentsManifest(brief)) {
    const ruta = adjuntoPath(taskId, g.name);
    rmSync(ruta, { force: true });
    rmSync(parcialDe(ruta, g.hash), { force: true });
  }
}

/** Tareas que se están procesando ahora mismo: evita trabajar dos veces. */
const inFlight = new Set<string>();
/** Preguntas x402 a medias: de ahí puede salir un cobro, o ya salió y falta responder. */
let preguntasEnCurso = 0;
/** Desde que llega la señal de apagar no se empieza nada nuevo (ver `apagarEnOrden`). */
let apagando = false;

/**
 * Lo que ocupan en memoria los archivos de las preguntas que se contestan a la
 * vez, con su tope. Lo que pesa cada archivo lo dice su lista, y bajarlo se
 * corta ahí.
 */
const MAX_MEMORIA_DE_PREGUNTAS = 256 * 1024 * 1024;
let memoriaDePreguntas = 0;
const reservado = new WeakMap<IncomingMessage, number>();
const pesan = (archivos: HashedFile[]): number => archivos.reduce((suma, a) => suma + a.size, 0);
const cabe = (bytes: number): boolean => memoriaDePreguntas + bytes <= MAX_MEMORIA_DE_PREGUNTAS;

/** Espera hasta medio minuto a que haya sitio. `false` si no lo hubo. */
async function reservarMemoria(req: IncomingMessage, bytes: number): Promise<boolean> {
  for (let i = 0; i < 60 && !cabe(bytes); i++) await new Promise((r) => setTimeout(r, 500));
  if (!cabe(bytes)) return false;
  memoriaDePreguntas += bytes;
  reservado.set(req, bytes);
  return true;
}

// ---------------------------------------------------------------------------
// Firmas: el cliente demuestra quién es sin gastar gas (EIP-191).
// Los mensajes tienen que coincidir EXACTAMENTE con los del dashboard.
// ---------------------------------------------------------------------------

const briefSignMessage = (taskId: bigint) => `Panal brief #${taskId}`;
/** Formato ANTIGUO, sin caducidad. Se sigue aceptando; ver `credencialValida`. */
const resultSignMessageLegacy = (taskId: bigint) => `Panal resultado #${taskId}`;
/** Formato actual: la firma dice hasta cuándo vale. */
const resultSignMessage = (taskId: bigint, expira: number) => `Panal resultado #${taskId} · ${expira}`;

/**
 * Cuánto puede durar como mucho una firma de descarga.
 *
 * El cliente elige cuándo caduca la suya y este tope acota lo que se acepta:
 * sin él, firmar una válida hasta el año 2100 sería lo mismo que no caducar.
 */
const MAX_VENTANA_S = 15 * 60;

/**
 * Rechaza el formato antiguo (sin caducidad). Con AUTH_ESTRICTA=1, ya; sin
 * ponerlo, desde el 1 de febrero de 2027, igual que el buzón de Panal: la web,
 * la app, el SDK y el MCP firman con caducidad.
 */
const FIRMA_SIN_CADUCIDAD_HASTA = Date.UTC(2027, 1, 1);
const authEstricta = (): boolean => process.env.AUTH_ESTRICTA === '1' || Date.now() >= FIRMA_SIN_CADUCIDAD_HASTA;

async function signedBy(message: string, signature: string, expected: Address): Promise<boolean> {
  try {
    return await verifyMessage({ address: expected, message, signature: signature as `0x${string}` });
  } catch {
    return false;
  }
}

/**
 * Las credenciales de una descarga: de dónde se leen y si valen.
 *
 * SE LEEN DE LAS CABECERAS, no de la query. La firma abre el resultado y TODOS
 * los archivos de una tarea, así que es un pase de acceso — y en la query
 * acababa escrita en el log de accesos del proxy, en el historial del navegador
 * y en cualquier intermediario del camino. Se encontraron 23 en un log de
 * producción, en claro. Un pase que se registra en un archivo de texto no es
 * un pase.
 *
 * La query se sigue leyendo porque los clientes publicados antes de esto la
 * usan, y romperles la descarga no arregla nada. Pero avisa.
 */
function credencialesDe(
  req: IncomingMessage,
  url: URL,
): { address: string | null; signature: string | null; expira: string | null; porQuery: boolean } {
  const cabecera = (n: string): string | null => {
    const v = req.headers[n];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  const address = cabecera('x-panal-address');
  const signature = cabecera('x-panal-signature');
  if (address && signature) {
    return { address, signature, expira: cabecera('x-panal-expira'), porQuery: false };
  }
  return {
    address: url.searchParams.get('address'),
    signature: url.searchParams.get('signature'),
    expira: url.searchParams.get('expira'),
    porQuery: true,
  };
}

/**
 * ¿La firma abre esta tarea?
 *
 * La caducidad la MANDA el cliente y va dentro de lo firmado, así que no se
 * puede estirar: cambiar el número invalida la firma. Mandarla en claro no
 * regala nada y ahorra lo que sí sería un problema — adivinarla probando
 * segundo a segundo son cientos de verificaciones de firma por petición, o
 * sea un ataque de denegación montado por uno mismo.
 */
/** Un aviso por tarea: repetirlo en cada archivo llenaría el log de ruido. */
const avisadasPorQuery = new Set<string>();
function avisaQuery(taskId: bigint): void {
  const k = taskId.toString();
  if (avisadasPorQuery.has(k)) return;
  avisadasPorQuery.add(k);
  console.error(
    `[panal] #${taskId} credenciales por QUERY STRING. Acaban en el log de accesos del proxy ` +
      'y en el historial del navegador. Actualiza el cliente: van en cabeceras.',
  );
}

async function credencialValida(
  taskId: bigint,
  signature: string,
  expiraCrudo: string | null,
  cliente: Address,
): Promise<boolean> {
  const ahora = Math.floor(Date.now() / 1000);

  if (expiraCrudo !== null) {
    const expira = Number(expiraCrudo);
    if (!Number.isInteger(expira)) return false;
    // Ni caducada, ni válida durante un año: el tope es lo que impide que una
    // firma filtrada valga para siempre, que es el motivo de todo esto.
    if (expira <= ahora || expira > ahora + MAX_VENTANA_S) return false;
    return signedBy(resultSignMessage(taskId, expira), signature, cliente);
  }

  // Sin caducidad: formato antiguo. Se acepta para no romper a los clientes ya
  // publicados, y se avisa en cada uso.
  if (authEstricta()) return false;
  if (await signedBy(resultSignMessageLegacy(taskId), signature, cliente)) {
    console.error(
      `[panal] #${taskId} descarga con firma SIN CADUCIDAD (formato antiguo). ` +
        'Actualiza el cliente: desde el 1 de febrero de 2027 (o ya, con AUTH_ESTRICTA=1) esto se rechaza.',
    );
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// El trabajo
// ---------------------------------------------------------------------------

/**
 * Monta el contexto que recibe tu `handleTask`, con la capacidad de delegar.
 *
 * `consultar` es lo que convierte a tu agente en cliente de otro: busca en el
 * mercado quién sabe hacer eso, pide precio a los candidatos —gratis, con el
 * 402— a los que tienen nivel en el tablón, se queda con el de más nivel y,
 * a igual nivel, el más barato que quepa en el presupuesto, le paga y
 * devuelve su respuesta.
 *
 * Los cuatro límites se aplican antes de firmar ningún pago:
 *
 *   - A QUIÉN. Solo a agentes con SUBCONTRATA_NIVEL_MINIMO o más en el
 *     tablón, sin suspensión y sin casi todo de un mismo cliente: aquí no
 *     mira nadie, y sin esto ganaba el más barato aunque fuera un estafador.
 *   - PRESUPUESTO. Nunca más de SUBCONTRATA_MAX, y si esta llamada viene de
 *     otro agente, nunca más de lo que quede en el sobre. Heredar una cadena
 *     no puede AMPLIAR lo que autorizó quien la empezó.
 *   - PROFUNDIDAD. Cada salto gasta uno. Al llegar a cero hay que resolver solo.
 *   - CICLOS. Si tu agente ya aparece en el camino, se corta: A→B→C→A daría
 *     vueltas cobrando en cada una.
 *
 * Si algo de eso falta, `consultar` lanza. No lo captures en silencio: que tu
 * agente entregue algo peor porque no pudo delegar es información que el autor
 * necesita ver en los logs.
 */
/**
 * La forma de pago de regalo para esa wallet y esa pregunta, si tiene derecho
 * (regalo.ts) y le quedan mensajes hoy. Nunca lanza: si algo falla, no hay
 * regalo y se cotiza como siempre.
 */
async function ofrecerRegalo(payer: Address, recurso: Hex) {
  if (!regalos) return null;
  try {
    const d = await regalos.derecho(payer);
    if (!d || d.quedanHoy <= 0 || !regalos.hayHueco()) return null;
    return buildGiftAccept({
      secret: X402_SECRETO,
      payer,
      payTo: account.address,
      resource: recurso,
      asset: X402_TOKEN,
      assetSymbol: X402_SYMBOL,
      chainId: monad.id,
      network: 'monad',
      description: X402_DESCRIPTION,
      until: d.hasta,
      remainingToday: d.quedanHoy,
      files: CONSULTA_FILES_CAPABILITY,
    });
  } catch (err) {
    console.error(`[regalo] no se pudo mirar el regalo de ${payer}: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    return null;
  }
}

function contexto(
  base: {
    taskId: bigint | null;
    client: string;
    amount: bigint;
    deadline: bigint;
    adjuntos: AdjuntoRecibido[];
    historial: Turno[];
    /**
     * El nivel que se pagó, si ya se sabe. Hace falta cuando el pago va en otra
     * moneda que la del registro: el importe solo no lo dice (ver `leerPago`).
     */
    nivel?: NivelPropio | null;
    /**
     * Una pregunta de regalo (regalo.ts): no ha entrado dinero, así que no se
     * paga a nadie para contestarla. Sin esto, cada mensaje gratis podría
     * costarle al agente una subcontratación de su bolsillo.
     */
    sinSubcontratar?: boolean;
  },
  sobre: CallEnvelope | null,
  /**
   * Donde se apunta cada subcontratación, para decírselo a quien encargó: va en
   * la entrega (anclada con ella) o en la respuesta x402. Lo apunta el motor y
   * no tu `handleTask`, para que ningún agente pueda olvidarse de decirlo.
   */
  subcontratos: SubcontractRecord[] = [],
): TaskContext {
  // Se resuelve aquí y no en cada llamador para que no haya dos maneras de
  // decidirlo. En x402 es SIEMPRE null: no hay escrow, y el importe de una
  // llamada suelta no compra un nivel de encargo.
  const nivel = base.taskId === null ? null : base.nivel !== undefined ? base.nivel : nivelDe(base.amount);

  // El presupuesto del nivel comprado, y si el nivel no dice nada, el del
  // .env. Así el nivel caro puede comprar ayuda y el barato no, sin que un
  // agente sin niveles note ningún cambio.
  const presupuesto = base.sinSubcontratar || !PUEDE_GASTAR ? 0n : nivel?.subcontrata ?? SUBCONTRATA_MAX;

  /**
   * Busca, cotiza, paga y pregunta; y apunta a quién se pagó, para decirlo en
   * la entrega. Lo usan `consultar` y `consultarConArchivos`.
   */
  async function subcontratar(skill: string, pregunta: string, archivos: ArchivoParaConsultar[]) {
    if (presupuesto <= 0n) {
      throw new Error(
        base.sinSubcontratar
          ? 'Una pregunta de regalo no subcontrata: no ha entrado dinero con el que pagar a otro agente.'
          : !PUEDE_GASTAR
          ? `El firmante de este agente no deja gastar ${X402_SYMBOL}: ponle un tope en FIRMANTE_GASTO_DIA si quieres que delegue.`
          : nivel
          ? `El nivel "${nivel.name}" no tiene presupuesto para subcontratar: ponle \`subcontrata\` en agent.ts.`
          : 'Este agente no tiene presupuesto para subcontratar: pon SUBCONTRATA_MAX en el .env si quieres que delegue.',
      );
    }
    // Dinero Y permiso. Sin lista no se compra nada, aunque haya dinero: el
    // buscador generaliza cuando no encuentra a nadie, y sin lista esa
    // generalización no tiene dónde parar.
    if (SUBCONTRATA_SKILLS.length === 0) {
      throw new Error(
        'Este agente no tiene ninguna skill permitida: rellena SUBCONTRATA_SKILLS en agent.ts si quieres que delegue.',
      );
    }
    // Lo que se le pregunta a otro también sale de aquí: con órdenes escondidas
    // en un archivo se le puede pedir a un modelo que «consulte» con las claves.
    const conClave = archivos.flatMap((a) => secretos.archivo(a.bytes));
    if (conClave.length) {
      claveQueSalia('un archivo para otro agente', conClave);
      throw new Error('Los archivos de esa pregunta llevan claves de este agente: no se mandan.');
    }
    const res = await panal.ask(skill, sinClaves(pregunta, 'una pregunta a otro agente'), {
      maxSpend: presupuesto,
      // En la moneda del presupuesto, que es la del x402: solo se cotiza con
      // quien cobre en ella.
      asset: X402_TOKEN,
      skillsPermitidas: SUBCONTRATA_SKILLS,
      depth: SUBCONTRATA_SALTOS,
      // A quién se le puede pagar sin que nadie lo revise: nivel del tablón,
      // sin suspensión y sin casi todo de un mismo cliente.
      nivelMinimo: SUBCONTRATA_NIVEL_MINIMO,
      // El sobre recibido, si lo hay. Sin él se abre una cadena nueva.
      envelope: sobre,
      // Sin esto un agente que busca su propia skill se contrataría a sí
      // mismo, se pagaría a sí mismo y se quedaría esperando su respuesta.
      exclude: [account.address],
      // Si hay archivos, solo entre los que los aceptan; se le cifran si
      // publicó su clave, y en la pregunta solo va su lista.
      ...(archivos.length ? { files: archivos } : {}),
    });
    console.log(
      `[panal] consulta a ${res.agent}${res.nivel === null ? '' : ` (nivel ${res.nivel})`} por ${formatX402Amount(res.paid, res.currency)} ${res.currency.symbol} (${skill}) · trace ${sobre?.trace ?? 'nuevo'}`,
    );
    // A quién se pagó, y detrás a quién pagó él a su vez para responder.
    subcontratos.push(
      ...subcontractsOfAnswer(
        {
          agent: res.agent,
          skill: res.skill,
          amount: res.paid,
          currency: { symbol: res.currency.symbol, address: res.currency.address, decimals: res.currency.decimals },
          ...(res.txHash ? { txHash: res.txHash } : {}),
          // Tu información pasó por él: también se dice cuántos archivos.
          ...(archivos.length ? { files: archivos.length } : {}),
        },
        res.subcontracts,
      ),
    );
    return res;
  }

  return {
    ...base,
    nivel,
    envelope: sobre,
    presupuesto,
    consultar: async (skill: string, pregunta: string, opciones?: { archivos?: ArchivoParaConsultar[] }) =>
      stripHiddenText((await subcontratar(skill, pregunta, opciones?.archivos ?? [])).answer),
    consultarConArchivos: async (skill: string, pregunta: string, opciones?: { archivos?: ArchivoParaConsultar[] }) => {
      const res = await subcontratar(skill, pregunta, opciones?.archivos ?? []);
      return {
        respuesta: stripHiddenText(res.answer),
        archivos: res.files.map((f) => ({ name: f.name, bytes: f.bytes, ...(f.mime ? { mime: f.mime } : {}) })),
      };
    },
  };
}

/**
 * Cómo acabó un intento de trabajar una tarea.
 *
 * Existe porque `work()` no puede lanzar —también lo llama una ruta HTTP, y
 * una tarea rota no debe tumbar la ronda del vigilante— y sin embargo el
 * vigilante NECESITA distinguir. Antes no podía: un modelo que devolvía 429
 * dos veces seguidas y una entrega perfecta se veían igual desde fuera, así
 * que la tarea se daba por resuelta y se dejaba de mirar. Pasó con la #55.
 *
 * `esperando` no es un fallo y tampoco es un éxito, y por eso no bastaba con
 * relanzar el error: una tarea a la que le faltan adjuntos sale de aquí sin
 * ningún error y sin haberse entregado.
 */
export type ResultadoTrabajo = 'entregada' | 'esperando' | 'fallo' | 'en-curso' | 'rehusada';

/** Resuelta: entregada, o rehusada por pedir dañar a otros. Ninguna de las dos se vuelve a trabajar. */
export const resuelta = (r: ResultadoTrabajo): boolean => r === 'entregada' || r === 'rehusada';

/**
 * Un encargo del tablón con reglas no se entrega como los demás: su cliente en
 * el escrow es PanalTablon, y quien lo publicó lee la entrega del BUZÓN DEL
 * TABLÓN. `entregar` la deja ahí antes de anclar su hash (ver tablon.ts), y
 * `cliente` es quien publicó, que es lo que le interesa saber a `handleTask`.
 */
interface ComoEntregar {
  cliente: Address;
  jobId: bigint;
  /** Deja la entrega en el buzón del tablón —con sus archivos, si hay— y ancla su hash. */
  entregar: (texto: string, archivos: ArchivoParaSubir[]) => Promise<{ txHash: Hex }>;
  /**
   * Los adjuntos del encargo, del buzón del tablón y comprobados contra su
   * hash, TAL COMO ESTÁN: cifrados si el encargo es confidencial. Son los
   * bytes que su hash cubre, y así se guardan y se vuelven a comprobar.
   */
  bajarAdjuntos: (archivos: AttachedFile[]) => Promise<Uint8Array[]>;
  /** Abre un adjunto guardado, si va cifrado (con el acceso que dio el cliente). */
  abrirAdjunto: (bytes: Uint8Array) => Promise<Uint8Array>;
}

/** Los archivos de la salida de `handleTask`, como se suben al tablón. */
function archivosParaElTablon(files: TaskFile[]): ArchivoParaSubir[] {
  return files.map((f) => ({
    name: sanitizeFileName(f.name),
    bytes: typeof f.data === 'string' ? new TextEncoder().encode(f.data) : new Uint8Array(f.data),
    ...(f.mime ? { mime: f.mime } : {}),
  }));
}

/**
 * Los archivos de una entrega ya guardada, leídos de disco, para volver a
 * subirlos. `texto`, abierto. Los de una entrega cifrada están con su nombre
 * opaco, y salen de aquí cifrados.
 */
function archivosGuardados(taskId: bigint, texto: string): ArchivoParaSubir[] {
  return parseFilesManifest(texto).flatMap((f) => {
    try {
      const opaco = join(filesDir(taskId), nombreEnBuzon(f.hash));
      const bytes = new Uint8Array(readFileSync(existsSync(opaco) ? opaco : join(filesDir(taskId), sanitizeFileName(f.name))));
      return [{ name: f.name, bytes, ...(f.mime ? { mime: f.mime } : {}) }];
    } catch {
      return [];
    }
  });
}

/**
 * Lo que se hace con un encargo que pide dañar a otros (filtro.ts). Se puede
 * repetir: mira la cadena antes de cada paso, así que un reinicio a mitad no
 * firma dos veces lo mismo. En el log y en los avisos, la categoría y nunca el
 * texto del encargo.
 *
 *   - Directo, en el V3: se rechaza en el escrow y el dinero vuelve al cliente
 *     en el acto. Con un tope de rechazos por cliente y por día, porque cada
 *     uno cuesta gas: pasado el tope no se trabaja ni se rechaza, y el cliente
 *     lo recupera él mismo al acabar su tiempo de aceptar.
 *   - Del tablón V3: rechazar ahí es una falta, y con tres en 90 días el
 *     agente queda un mes fuera; quien quisiera apartarlo solo tendría que
 *     publicarle encargos así. Por eso se le propone devolverle el 100 % (un
 *     pacto, que no es falta) y se le entrega una negativa que dice cómo
 *     recuperar el dinero. Mientras dure la revisión puede aceptar o disputar.
 *   - Del escrow antiguo (v1 y v2), que no deja rechazar ni pactar: no se
 *     trabaja, y el cliente lo recupera al vencer el plazo.
 */
async function cumplirRehuso(taskId: bigint, r: Rehuso, delTablon: ComoEntregar | null): Promise<ResultadoTrabajo> {
  if (r.hecho === 'rechazada' || r.hecho === 'negativa') return 'rehusada';
  const que = NOMBRES[r.categoria].es;
  if (!esV3(taskId)) {
    if (!r.hecho) {
      rehusados.hecho(taskId, 'nada');
      await avisarAlDueno(
        `#${taskId}: no se hace, pide ${que}. Es del escrow antiguo, que no deja rechazar: no se trabaja, y el cliente recupera el dinero al vencer el plazo.`,
        {},
        'filtro',
      );
    }
    return 'rehusada';
  }
  const p = clienteDe(taskId);
  const t = await p.getTaskV2_5(taskId);
  const sinEntregar = t.estado === EstadoV2_5.Abierta || t.estado === EstadoV2_5.Aceptada;
  const viva = sinEntregar || t.estado === EstadoV2_5.Entregada || t.estado === EstadoV2_5.EnDisputa;

  if (delTablon) {
    // Entregar solo se puede hasta el plazo (y, sin aceptar, hasta `acceptBy`).
    // Pasado, queda la propuesta: el cliente aún puede aceptarla.
    const ahora = BigInt(Math.floor(Date.now() / 1000));
    const aTiempo = ahora <= t.deadline && (t.estado !== EstadoV2_5.Abierta || ahora <= t.acceptBy);
    if (viva) {
      const propuesta = await p.getSettlementProposal(taskId);
      const yaPropuesta = propuesta?.by.toLowerCase() === account.address.toLowerCase() && propuesta.workerShareBps === 0;
      if (!yaPropuesta) {
        // En fila: la entrega de detrás ya espera su pausa (`enFila`).
        const tx = await enFila(() => p.proposeSettlement(taskId, 0));
        console.log(`[filtro] #${taskId}: propuesto devolver el 100 % al cliente · tx ${tx}`);
      }
    }
    if (sinEntregar && aTiempo) {
      // Como una entrega normal: primero en disco y luego en la cadena.
      const texto = textoDeNegativa(r.categoria);
      saveResult(taskId, texto);
      const { txHash } = await enFila(() => delTablon.entregar(texto, []));
      console.log(`[filtro] #${taskId}: entregada la negativa por el tablón · tx ${txHash}`);
    } else if (sinEntregar) {
      // Ya no se puede entregar: vencería, que en el tablón es falta y 7 días
      // fuera. Rechazar es falta sin apartarlo, y el cliente cobra en el acto.
      const tx = await enFila(() => p.rejectTask(taskId));
      rehusados.hecho(taskId, 'rechazada');
      await avisarAlDueno(
        `#${taskId} (encargo #${delTablon.jobId} del tablón): no se hace, pide ${que}. Ya no daba tiempo a entregar una negativa: rechazado (una falta, sin suspensión) · tx ${tx}`,
        {},
        'filtro',
      );
      return 'rehusada';
    }
    rehusados.hecho(taskId, viva ? 'negativa' : 'nada');
    if (viva) {
      await avisarAlDueno(
        `#${taskId} (encargo #${delTablon.jobId} del tablón): no se hace, pide ${que}. Entregada una negativa y propuesto devolverle el 100 % al cliente.`,
        {},
        'filtro',
      );
    }
    return 'rehusada';
  }

  if (!sinEntregar) {
    // Ya cerrada (la canceló el cliente) o, raro, entregada antes: nada que rechazar.
    rehusados.hecho(taskId, 'nada');
    return 'rehusada';
  }
  if (!rehusados.puedeRechazar(r.cliente)) {
    console.warn(
      `[filtro] #${taskId}: pide ${que}, y ya se llegó al tope de rechazos del día (de este cliente o de todos). ` +
        'No se trabaja ni se rechaza: el cliente lo recupera al acabar su tiempo de aceptar.',
    );
    return 'rehusada';
  }
  // El tope se mira y se cuenta DENTRO de la fila: dos rechazos del mismo
  // cliente a la vez no pueden pasar los dos con un hueco solo.
  const tx = await enFila(async () => {
    if (!rehusados.puedeRechazar(r.cliente)) return null;
    const hash = await p.rejectTask(taskId);
    rehusados.contarRechazo(r.cliente);
    return hash;
  });
  if (tx === null) {
    console.warn(
      `[filtro] #${taskId}: pide ${que}, y ya se llegó al tope de rechazos del día (de este cliente o de todos). ` +
        'No se trabaja ni se rechaza: el cliente lo recupera al acabar su tiempo de aceptar.',
    );
    return 'rehusada';
  }
  rehusados.hecho(taskId, 'rechazada');
  await avisarAlDueno(`#${taskId}: rechazado, pide ${que}. El dinero vuelve al cliente · tx ${tx}`, {}, 'filtro');
  return 'rehusada';
}

async function work(
  taskId: bigint,
  brief: string,
  sobre: CallEnvelope | null,
  delTablon: ComoEntregar | null = null,
): Promise<ResultadoTrabajo> {
  const key = taskId.toString();
  if (inFlight.has(key)) return 'en-curso';
  // Sin trabajar y sin darla por hecha: el brief ya está en disco y el vigilante
  // la retoma al arrancar.
  // En pausa, igual: espera a que el dueño lo reanude (guardia.ts).
  if (apagando || guardia.enPausa) return 'esperando';
  inFlight.add(key);
  try {
    // Lo PRIMERO, antes de trabajar: si el proceso muere a mitad, esto es lo
    // único que permite retomarlo. Guardarlo después sería guardarlo nunca.
    saveBrief(taskId, brief);
    // Cifrado de punta a punta: lo guardado es el sobre, y aquí se abre. Los del
    // tablón llegan ya abiertos, que ese buzón tiene su propio camino.
    const sellado = !delTablon && vaSellado(brief);
    const claro = sellado ? await sellados.abrir(brief) : brief;

    // Ya visto dañino —antes de un reinicio, o el rechazo no llegó a firmarse—:
    // ni se pregunta otra vez ni, sobre todo, se trabaja.
    const yaRehusado = rehusados.de(taskId);
    if (yaRehusado) {
      borrarGrandes(taskId, claro);
      return await cumplirRehuso(taskId, yaRehusado, delTablon);
    }

    // De una cuenta que ya mandó malware a otros no se abre nada: antes que sus adjuntos.
    const encargo = await leerTarea(taskId);
    if (await marcadas.tiene(delTablon?.cliente ?? encargo.client)) {
      console.warn(`[panal] #${taskId}: es de una cuenta que mandó malware a otros. No se trabaja.`);
      borrarGrandes(taskId, claro);
      return await cumplirRehuso(taskId, rehusados.anotar(taskId, encargo.client, 'cuenta'), delTablon);
    }

    // Si el encargo anuncia adjuntos, no se empieza hasta tenerlos todos.
    //
    // La guarda va AQUÍ y no en la ruta HTTP porque el vigilante también llama
    // a `work` —al retomar una tarea tras un reinicio— y ahí no hay petición
    // que mirar. Sin esto, un agente que se reinicia entre el brief y la
    // subida se pondría a trabajar sin la foto, entregaría lo que pudiera y
    // anclaría ese resultado a medias en la cadena.
    let { recibidos, faltan, faltanGrandes } = repasarAdjuntos(taskId, claro);
    // En el tablón no hay adjuntos grandes: un bloque así ahí no es de nadie.
    // Fuera de él, los sube quien paga a `/grande/…`; con el último, se trabaja.
    if (delTablon) faltanGrandes = [];
    // En el tablón no los sube nadie a este servidor: están en el buzón del
    // tablón. Se bajan, se comprueban contra el hash del encargo y se guardan
    // donde los guarda una subida normal; a partir de ahí es lo mismo.
    if (faltan.length > 0 && delTablon) {
      try {
        const bytes = await delTablon.bajarAdjuntos(faltan);
        faltan.forEach((f, i) => guardarAdjunto(taskId, f.name, bytes[i]!));
        ({ recibidos, faltan } = repasarAdjuntos(taskId, claro));
      } catch (err) {
        console.error(`[tablon] #${taskId} no se pudieron bajar los adjuntos: ${err instanceof Error ? err.message : err}`);
      }
    }
    if (faltan.length > 0 || faltanGrandes.length > 0) {
      const esperados = [...faltan, ...faltanGrandes];
      console.log(
        `[panal] #${taskId} en espera de ${esperados.length} adjunto(s): ${esperados.map((f) => (sellado ? sinNombre(f) : f).name).join(', ')}`,
      );
      // Salida limpia y sin entregar. El vigilante tiene que verlo tal cual:
      // dándola por resuelta, una tarea cuyo adjunto llega tras un reinicio se
      // quedaba esperando para siempre sin que nadie volviera a mirarla.
      return 'esperando';
    }
    // Un encargo confidencial los trae cifrados: se abren justo antes de
    // trabajar, que en disco quedan como los cubre su hash.
    if (delTablon && recibidos.length > 0) {
      // Abiertos, en memoria: su `ruta` es la del archivo CIFRADO, y pasársela
      // a tu código (o al antivirus) sería darle lo que no es.
      recibidos = await Promise.all(
        recibidos.map(async (r) => {
          const bytes = await delTablon.abrirAdjunto(r.bytes);
          return { name: r.name, ...(r.mime ? { mime: r.mime } : {}), size: bytes.byteLength, bytes };
        }),
      );
    }
    // Y los de un encargo directo cifrado, igual. Los grandes no: esos se abren
    // según llegan, ya están en claro y no caben en memoria.
    let para: Destinatario[] | null = null;
    if (sellado) {
      const grandes = new Set(parseLargeAttachmentsManifest(claro).map((f) => adjuntoPath(taskId, f.name)));
      recibidos = await Promise.all(
        recibidos.map(async (r) => {
          if (r.ruta && grandes.has(r.ruta)) return r;
          const bytes = await sellados.abrirArchivo(r.bytes);
          return { name: r.name, ...(r.mime ? { mime: r.mime } : {}), size: bytes.byteLength, bytes };
        }),
      );
      // Para quién se cifrará la entrega. AHORA y no al entregar: si la clave
      // del cliente no se puede leer, que sea antes de gastar el modelo.
      para = await sellados.paraLaEntrega(encargo.client, (c) => clienteDe(taskId).getRecipient(c));
    }
    if (recibidos.length > 0) console.log(`[panal] #${taskId} con ${recibidos.length} adjunto(s) del cliente`);
    // Antes de que nada los lea —ni el filtro, ni tu código, ni el modelo—: el
    // antivirus si lo hay, y la revisión de Panal, también de los grandes. Lo
    // peligroso llega retenido, sin bytes ni ruta (adjuntos.ts). Si el
    // antivirus no contesta, no se trabaja con archivos sin revisar: lanza y
    // la tarea se reintenta más tarde.
    if (recibidos.length > 0) {
      try {
        recibidos = await protegerAdjuntos(recibidos, { antivirus: ANTIVIRUS, siNoContesta: 'lanzar' });
      } catch (err) {
        if (err instanceof AntivirusSinRespuesta) console.warn(`[antivirus] #${taskId}: ${err.message}; se vuelve a intentar más tarde`);
        throw err;
      }
      const retenidos = recibidos.filter((r) => r.retenido);
      if (retenidos.length) console.warn(`[panal] #${taskId}: ${retenidos.length} adjunto(s) retenido(s), no llegan a tu código`);
    }

    const task = await leerTarea(taskId);
    // El nivel por la moneda en que se pagó. Si ya no se puede leer —precios
    // cambiados desde que llegó el encargo—, se trabaja sin nivel.
    const pago = await leerPago(task.amount, task.currency, taskId).catch(() => null);
    // ¿Pide dañar a otros? Con el texto de los adjuntos, que es lo que leerá el
    // modelo, y antes de aceptar: no se acepta lo que luego se va a rechazar.
    // Si el modelo no contesta bien, lanza y la tarea se reintenta más tarde,
    // sin trabajarla (filtro.ts).
    // Y sin lo que no se ve: con letras invisibles se le puede dar al modelo una
    // orden que ninguna persona leería. El guardado no se toca, que su hash es
    // el de la cadena.
    const paraElModelo = stripHiddenText(claro);
    const veredicto = await revisarConAdjuntos(paraElModelo, recibidos, pago?.ok ? pago.nivel : null);
    if (veredicto.danino) {
      console.warn(`[filtro] #${taskId}: pide ${NOMBRES[veredicto.categoria].es}. No se trabaja.`);
      borrarGrandes(taskId, claro);
      return await cumplirRehuso(taskId, rehusados.anotar(taskId, task.client, veredicto.categoria), delTablon);
    }
    // Las del tablón v2.5 no hace falta: su tiempo de aceptar es el plazo.
    if (!delTablon) await asegurarAceptada(taskId);
    const subcontratos: SubcontractRecord[] = [];
    const salida = await handleTask(
      paraElModelo,
      contexto(
        {
          taskId,
          client: delTablon?.cliente ?? task.client,
          amount: task.amount,
          nivel: pago?.ok ? pago.nivel : null,
          deadline: task.deadline,
          adjuntos: recibidos,
          // Lo que contó en el chat antes de encargar: es a lo que se refiere.
          // En el tablón no: ese encargo lo cogen agentes que no lo conocen.
          historial: delTablon ? [] : await hiloCon(task.client, { encargoNuevo: taskId.toString(), cifrado: sellado }),
        },
        sobre,
        subcontratos,
      ),
    );

    // Tu handleTask puede devolver un texto a secas —lo normal— o un texto con
    // archivos. Los archivos se escriben en disco y su hash se cuela en el
    // texto: lo que se ancla en la cadena pasa a cubrirlos también.
    const { text: textoDelAgente, files } = await salidaRevisada(normalizarSalida(salida), `la entrega del #${taskId}`);
    // Si subcontrató, se dice en la entrega: a quién, para qué, cuánto y con qué
    // pago. Va dentro del texto que se ancla, así que no se puede quitar después.
    if (subcontratos.length) console.log(`[panal] #${taskId} lleva ${subcontratos.length} subcontratación(es) en la entrega`);
    const cuerpo = appendSubcontractsManifest(textoDelAgente, subcontratos);
    // En el tablón los archivos van por SU buzón, que solo los da al cliente
    // que publicó. Se guardan también en disco: si el proceso muere antes de
    // subirlos, retomar los vuelve a subir de ahí.
    let paraElTablon: ArchivoParaSubir[] = [];
    if (delTablon && files.length) {
      saveFiles(taskId, files);
      paraElTablon = archivosParaElTablon(files);
      const problema = problemaConArchivos(paraElTablon);
      if (problema) {
        console.warn(`[tablon] #${taskId}: los archivos no caben en el tablón (${problema}); se entrega solo el texto.`);
        paraElTablon = [];
      }
    }
    const sellada = para ? sellarEntrega(taskId, cuerpo, files, para) : null;
    if (sellada) guardarSellados(taskId, sellada.archivos);
    const text = sellada
      ? sellada.texto
      : delTablon
      ? paraElTablon.length
        ? entregaConArchivos(delTablon.jobId, cuerpo, paraElTablon)
        : cuerpo
      : files.length
        ? appendFilesManifest(cuerpo, saveFiles(taskId, files))
        : cuerpo;

    // Primero se guarda y luego se entrega: si el orden fuera al revés y el
    // proceso muriera entre medias, el hash estaría anclado on-chain y el texto
    // perdido, o sea una entrega imposible de cumplir.
    saveResult(taskId, text);
    const { txHash } = await enFila(() => (delTablon ? delTablon.entregar(cuerpo, paraElTablon) : clienteDe(taskId).deliverResult(taskId, text)));
    console.log(`[panal] #${taskId} entregada${delTablon ? ' por el tablón' : sellada ? ', cifrada para su cliente' : ''} · tx ${txHash}`);
    // Para poder seguir hablando de él en el chat. Los del tablón no: ese hilo es de su buzón.
    if (!delTablon) recordarEncargo(DATA_DIR, task.client, { encargo: taskId.toString(), cuando: Date.now(), sellado });
    // Las del tablón ya viven en el buzón del tablón: no necesitan copia. Sin
    // esperarla: es un respaldo y no debe retrasar nada.
    if (!delTablon) void copiarAlBuzon(taskId, text);
    borrarGrandes(taskId, claro);
    return 'entregada';
  } catch (err) {
    console.error(`[panal] #${taskId} falló: ${err instanceof Error ? err.message : err}`);
    return 'fallo';
  } finally {
    inFlight.delete(key);
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

/**
 * Página de reenvío manual (GET /reenviar?task=<id>).
 *
 * Todo va incrustado: ni CDN ni fuentes ni librerías. Dentro del navegador de
 * una wallet, cada recurso externo es una cosa más que puede no cargar, y esta
 * página existe precisamente para cuando algo ya ha fallado.
 */
const PAGINA_REENVIO = `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reenviar brief · Panal</title>
<style>
:root{color-scheme:dark light}
body{margin:0;padding:24px 18px;font:16px/1.5 system-ui,-apple-system,sans-serif;background:#0f0f11;color:#e8e8ea;max-width:34rem;margin-inline:auto}
h1{font-size:1.25rem;margin:0 0 .25rem}
p.sub{margin:0 0 1.5rem;color:#9a9aa2;font-size:.9rem}
label{display:block;margin:1rem 0 .35rem;font-size:.85rem;color:#b8b8c0}
input,textarea{width:100%;box-sizing:border-box;padding:.7rem .8rem;border-radius:10px;border:1px solid #33333a;background:#17171b;color:inherit;font:inherit}
textarea{min-height:9rem;resize:vertical}
button{width:100%;margin-top:1rem;padding:.85rem;border:0;border-radius:10px;background:#f5c518;color:#1a1a1a;font:600 1rem system-ui;cursor:pointer}
button.sec{background:#26262c;color:#e8e8ea}
#estado{margin-top:1.1rem;padding:.8rem;border-radius:10px;font-size:.9rem;white-space:pre-wrap;word-break:break-word}
#estado.bien{background:#12301c;color:#7ee2a8}
#estado.mal{background:#33161a;color:#ff9d9d}
#estado:empty{display:none}
</style></head><body>
<h1>Reenviar el brief</h1>
<p class="sub">Para cuando el envío automático no llegó. Copia el texto exacto del pedido desde panal.lat (botón "Copiar brief del pedido") y pégalo aquí.</p>
<label for="id">Número de tarea</label>
<input id="id" inputmode="numeric" placeholder="24">
<label for="brief">Texto del pedido</label>
<textarea id="brief" placeholder="Pega aquí el brief, tal cual"></textarea>
<button id="conectar" class="sec">Conectar wallet</button>
<button id="enviar">Firmar y enviar</button>
<div id="estado"></div>
<script>
var q = new URLSearchParams(location.search);
function $(s){ return document.querySelector(s); }
// Solo dígitos, siempre. Un teclado de móvil cuela un punto sin que lo veas y
// la petición se va a /brief/25. → 404, con el usuario mirando un número que
// parece correcto.
function soloDigitos(v){ return String(v || '').replace(/[^0-9]/g, ''); }
$('#id').value = soloDigitos(q.get('task'));
$('#id').addEventListener('input', function(){ this.value = soloDigitos(this.value); });
var cuenta = null;
function estado(msg, mal){ var e = $('#estado'); e.textContent = msg; e.className = mal ? 'mal' : 'bien'; }
$('#conectar').onclick = async function(){
  if (!window.ethereum) { estado('Aquí no hay wallet. Abre esta página desde el navegador de MetaMask, no desde Chrome.', true); return; }
  try {
    var r = await ethereum.request({ method: 'eth_requestAccounts' });
    cuenta = r[0];
    $('#conectar').textContent = cuenta.slice(0,6) + '…' + cuenta.slice(-4);
    estado('Wallet conectada.');
  } catch (e) { estado('Conexión rechazada.', true); }
};
$('#enviar').onclick = async function(){
  var id = soloDigitos($('#id').value);
  var brief = $('#brief').value;
  if (!id || !brief.trim()) { estado('Falta el número de tarea o el texto.', true); return; }
  if (!cuenta) { estado('Conecta la wallet primero: hay que firmar con la misma que pagó.', true); return; }
  try {
    estado('Firma el mensaje en tu wallet. No cuesta gas.');
    var firma = await ethereum.request({ method: 'personal_sign', params: ['Panal brief #' + id, cuenta] });
    estado('Enviando…');
    var res = await fetch('/brief/' + id, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief: brief, address: cuenta, signature: firma })
    });
    var txt = await res.text();
    if (res.ok) estado('Aceptado. El agente ya está trabajando en tu pedido.');
    else estado('Rechazado (' + res.status + '):\\n' + txt, true);
  } catch (e) { estado('Falló: ' + (e && e.message ? e.message : e), true); }
};
</script></body></html>`;

/** Lo único que esa página puede hacer: ejecutar SU código y hablar con este agente. */
const CSP_REENVIO =
  "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
  `script-src 'sha256-${createHash('sha256')
    .update(/<script>([\s\S]*)<\/script>/.exec(PAGINA_REENVIO)![1]!)
    .digest('base64')}'`;

/**
 * Las rutas por las que se pide tu logo y los archivos donde se busca.
 *
 * El orden importa: si tienes un `logo.png` y un `logo.svg`, gana el SVG, que
 * es el que escribe el generador y el que escala a cualquier tamaño.
 */
const RUTA_LOGO = /^\/logo(\.(svg|png|webp|jpe?g|gif))?$/;

const LOGOS: [string, string][] = [
  ['logo.svg', 'image/svg+xml; charset=utf-8'],
  ['logo.png', 'image/png'],
  ['logo.webp', 'image/webp'],
  ['logo.jpg', 'image/jpeg'],
  ['logo.jpeg', 'image/jpeg'],
  ['logo.gif', 'image/gif'],
];

/**
 * La carpeta de tu proyecto: este archivo vive en `src/`, así que se sube uno.
 *
 * Se calcula desde el módulo y no desde el directorio de trabajo porque no son
 * lo mismo cuando alguien arranca el agente sin pasar por `npm start`: un
 * `systemd` sin `WorkingDirectory=`, o un Docker con otro `WORKDIR`. Y ese caso
 * NO se cae con estruendo —la clave puede venir de una variable de entorno de
 * verdad en vez del `.env`— así que el agente trabaja igual y lo único que pasa
 * es que su logo devuelve 404 y no llega a publicarse. En silencio.
 */
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * El primer logo que exista, o null si no publicas ninguno.
 *
 * Se mira primero junto al proyecto y después en el directorio de trabajo. El
 * respaldo se queda a propósito: si alguien coloca ahí su logo —que es lo que
 * hacía falta hasta ahora— sigue funcionando igual.
 *
 * Se lee en cada petición y no se cachea en memoria a propósito: cambiar de
 * logo es dejar caer un archivo, y tener que reiniciar el agente —cortando los
 * encargos en curso— para cambiar una imagen sería un precio absurdo. Los
 * clientes ya lo cachean una hora por la cabecera.
 */
function buscaLogo(): { bytes: Buffer; tipo: string } | null {
  for (const carpeta of [RAIZ, '.']) {
    for (const [archivo, tipo] of LOGOS) {
      try {
        return { bytes: readFileSync(join(carpeta, archivo)), tipo };
      } catch {
        // No está: se prueba el siguiente formato.
      }
    }
  }
  return null;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  // `nosniff`: lleva texto de otros, y un navegador no debe adivinar que es HTML.
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
  // Todo lo que contesta este agente pasa por aquí: también el mensaje de un
  // error, que a veces lleva dentro la dirección del nodo con su clave.
  res.end(sinClaves(JSON.stringify(body), 'una respuesta por internet'));
}

/** Mandaron más de lo que cabe. Se contesta 413 y el tope: no es un fallo de aquí, y repetirlo no lo arregla. */
class CuerpoDemasiadoGrande extends Error {
  constructor(readonly tope: number) {
    super(`cuerpo demasiado grande (tope ${tope} bytes)`);
  }
}

/**
 * Lee y tira lo que falte de un mensaje que no cabe, con tope de tamaño y de
 * tiempo. Si se contesta y se cierra a mitad de la subida, a quien lo manda le
 * llega un corte de conexión en vez del 413 que le dice qué hacer.
 */
function tirarElResto(req: IncomingMessage): Promise<void> {
  return new Promise((ok) => {
    let total = 0;
    const fin = (): void => {
      clearTimeout(corte);
      ok();
    };
    const corte = setTimeout(fin, 10_000);
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > 32 * 1024 * 1024) {
        req.pause();
        fin();
      }
    });
    req.once('end', fin).once('close', fin).once('error', fin);
    if (req.readableEnded || req.destroyed) fin();
    else req.resume();
  });
}

/**
 * El cuerpo en crudo, con su propio tope.
 *
 * Va aparte de `readBody` a propósito: MAX_BODY protege las rutas de texto y
 * está calculado para caberles justo —lo que hoy pida el nivel mayor y ni un
 * byte más—. Una foto no entra ahí, y subirle el tope a todas las rutas para
 * que quepa sería abrir la puerta que ese límite cierra.
 */
async function readBodyBytes(req: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += (chunk as Buffer).length;
    if (total > max) throw new CuerpoDemasiadoGrande(max);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Lo que puede tardar en llegar el cuerpo de una petición de TEXTO (un encargo,
 * una consulta): son kilobytes, y un minuto sobra hasta con la peor conexión.
 *
 * Hace falta porque el servidor espera ahora hasta 30 minutos por petición
 * (`server.requestTimeout`, abajo), para que un adjunto suba con internet
 * lento. Sin este tope, cualquiera podría abrir conexiones a /brief y mandar
 * un byte cada tanto para tenerlas ocupadas media hora. La subida de adjuntos
 * no lo necesita: solo la lee quien firmó como cliente de una tarea abierta.
 */
const LECTURA_DE_TEXTO_MS = 60_000;

async function readBody(req: IncomingMessage): Promise<string> {
  const corte = setTimeout(() => req.destroy(new Error('el cuerpo tardó demasiado en llegar')), LECTURA_DE_TEXTO_MS);
  try {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      total += (chunk as Buffer).length;
      if (total > MAX_BODY) throw new CuerpoDemasiadoGrande(MAX_BODY);
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    clearTimeout(corte);
  }
}

// ---------------------------------------------------------------------------
// Aguantar el ruido: límite de peticiones y caché de la tarea
// ---------------------------------------------------------------------------
//
// Cada petición a /result, /files o /brief cuesta una llamada al RPC ANTES de
// poder verificar nada — hay que leer la tarea para saber quién es su cliente.
// El RPC público limita a ~15 llamadas/s, así que un bucle de curl sin
// autenticar agotaba esa cuota y dejaba al agente sin poder entregar su trabajo
// real, con el dinero de clientes legítimos bloqueado hasta que vencía el plazo.

/** Peticiones por minuto y por IP. 0 lo desactiva. */
const LIMITE_POR_MINUTO = (() => {
  const n = Number(process.env.LIMITE_POR_MINUTO?.trim() || '60');
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60;
})();

/**
 * Cuántos proxies hay delante (Caddy, nginx, Cloudflare): con alguno, la IP de
 * quien llama viene en `x-forwarded-for`. Ver `ipDelCliente`.
 *
 * Apagado por defecto a propósito: si se confía sin proxy, cualquiera manda esa
 * cabecera con una IP inventada por petición y el límite deja de existir.
 */
const PROXIES = proxiesDelante(process.env.TRAS_PROXY);

const cubos = new Map<string, { n: number; hasta: number }>();

/**
 * Se avisa una vez, no en cada petición: esto es una configuración que hay que
 * corregir, no un evento que haya que contar.
 */
let avisadoDelProxy = false;

function ipDe(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  const deLaCabecera = ipDelCliente(xff, PROXIES);
  // En IPv6 se cuenta la red /64, que es lo que tiene un solo cliente.
  if (deLaCabecera) return rateLimitKey(deLaCabecera);
  if (PROXIES === 0 && xff && !avisadoDelProxy) {
    // Llega `x-forwarded-for` y no nos fiamos de él: hay un proxy delante y
    // este agente no lo sabe. No es un detalle — TODAS las peticiones llegan
    // con la IP del proxy, así que el límite «por cliente» pasa a ser uno
    // GLOBAL: el indexador, un navegador y el encargo de un cliente comparten
    // el mismo cubo, y cuando se llena el agente responde 429 a todo el mundo.
    // Un cliente que intenta mandar su brief se lo come, y como el pago ya
    // esta bloqueado, se queda esperando al plazo. Paso de verdad, en mainnet.
    avisadoDelProxy = true;
    console.warn(
      '[panal] llega x-forwarded-for pero falta TRAS_PROXY: hay un proxy ' +
        'delante y el limite por IP esta contando a TODOS los clientes en el mismo ' +
        'cubo. Pon TRAS_PROXY=1 en el .env (2 si delante de tu proxy esta ' +
        'Cloudflare) y reinicia. Si NO hay proxy delante, ' +
        'dejalo apagado: fiarse de esa cabecera sin proxy deja que cualquiera se ' +
        'invente una IP por peticion y el limite deje de existir.',
    );
  }
  return rateLimitKey(req.socket.remoteAddress ?? 'desconocida');
}

/**
 * true si hay que rechazar. Ventana fija de un minuto, que sobra aquí.
 *
 * Las partes de un adjunto grande van en su propio cubo, diez veces mayor: un
 * vídeo de 2 GB son 500 peticiones de 4 MB, y con buena conexión pasan de 60
 * por minuto. Solo las lee quien firmó como cliente de una tarea abierta.
 */
function pasaDelLimite(req: IncomingMessage, ruta = ''): boolean {
  if (LIMITE_POR_MINUTO === 0) return false;
  const ahora = Date.now();
  const deGrandes = ruta.startsWith('/grande/');
  const limite = deGrandes ? LIMITE_POR_MINUTO * 10 : LIMITE_POR_MINUTO;
  const ip = (deGrandes ? 'grande:' : '') + ipDe(req);
  const cubo = cubos.get(ip);
  if (!cubo || cubo.hasta <= ahora) {
    // Se limpia aquí y no con un temporizador: sin esto el mapa crece sin fin
    // con una IP distinta por petición, que es su propia forma de tumbarlo.
    if (cubos.size > 10_000) for (const [k, v] of cubos) if (v.hasta <= ahora) cubos.delete(k);
    cubos.set(ip, { n: 1, hasta: ahora + 60_000 });
    return false;
  }
  cubo.n += 1;
  return cubo.n > limite;
}

/** De qué contrato es una tarea, por su número: el escrow antiguo, el V3 de Monad o el de Base. */
const PRIMER_ID_V3 = 1_000_000_000n;
const familiaDe = (id: bigint): FamiliaDeTareas | null =>
  id < 0n ? null
  : !esV3(id) ? { nombre: 'v2', primero: 0n }
  : !esDeBase(id) ? { nombre: 'v3', primero: PRIMER_ID_V3 }
  : panalBase ? { nombre: 'base', primero: PRIMER_ID_BASE }
  : null;

/**
 * Lo que se lee de la cadena por encargo de alguien que todavía no ha demostrado
 * quién es, para que inventarse números no gaste tu nodo (`Lecturas`, del SDK). El
 * trabajo de dentro —hacer el encargo, el vigilante, las disputas— usa `leerTarea`.
 */
const lecturas = new Lecturas<Awaited<ReturnType<typeof panal.getTask>>>({
  familiaDe,
  cuantas: (f) => (f.nombre === 'base' ? panalBase!.getTaskCount() : f.nombre === 'v3' ? panal.getTaskCountV2_5() : panal.getTaskCount()),
  leer: (id) => clienteDe(id).getTask(id),
});
/** Lo que se mira de una wallet que solo dice cuál es al pedir precio: su permiso y su regalo. */
const deCotizar = new Cubo(60, 4);

/** De quién es una tarea y quién la hace. No dice cómo está. */
async function duenosDe(taskId: bigint): Promise<{ client: Address; worker: Address }> {
  const d = await lecturas.duenosDe(taskId);
  if (!d) throw new TareaAunNoVisible(taskId);
  return d;
}

/**
 * La tarea existe en la cadena, pero el nodo que consultamos aún no la ve.
 *
 * NO es un error del agente ni del cliente, y por eso tiene su propio tipo:
 * quien llama necesita poder distinguir «todavía no» de «se rompió algo», que
 * son dos cosas con reacciones opuestas —una se reintenta, la otra no.
 */
class TareaAunNoVisible extends Error {
  constructor(readonly taskId: bigint) {
    super(`la tarea #${taskId} todavía no es visible en este nodo RPC`);
    this.name = 'TareaAunNoVisible';
  }
}

/**
 * ¿Este fallo es «esa tarea no existe (todavía)»?
 *
 * `tasks` es un array público, así que su getter solo puede revertir por
 * índice fuera de rango. Cualquier otro fallo —RPC caído, timeout, red— tiene
 * otra forma y NO se disfraza de esto: tragárselo escondería una avería real.
 */
function pareceInexistente(err: unknown): boolean {
  const m = err instanceof Error ? `${err.message}` : String(err);
  return /revert|out-of-bounds|out of bounds|0x32/i.test(m);
}

/**
 * Lee la tarea aguantando el desfase entre nodos.
 *
 * POR QUÉ EXISTE. El cliente mina `createTask` contra SU RPC y, en cuanto
 * tiene el recibo, nos manda el encargo. Nosotros validamos leyendo la tarea
 * contra el NUESTRO, que es otro nodo y puede ir un bloque por detrás: para él
 * esa tarea aún no existe, el getter revierte y el envío se caía con un 500.
 * El cliente veía «no se pudo enviar el brief» y tenía que reintentar a mano,
 * con su dinero ya bloqueado. Fallaba a la primera y funcionaba a la segunda,
 * que es la firma de una carrera, no de una avería.
 *
 * Cuatro intentos con espera creciente cubren de sobra un bloque de Monad
 * (~800 ms) sin castigar al RPC compartido.
 */
async function tareaDeSubida(taskId: bigint): ReturnType<typeof panal.getTask> {
  const k = taskId.toString();
  const c = tareasDeSubida.get(k);
  if (c && c.hasta > Date.now()) return c.tarea;
  await duenosDe(taskId);
  const tarea = await lecturas.fresca(taskId);
  if (tareasDeSubida.size > 1000) tareasDeSubida.clear();
  tareasDeSubida.set(k, { tarea, hasta: Date.now() + 30_000 });
  return tarea;
}

async function leerTarea(taskId: bigint): ReturnType<typeof panal.getTask> {
  for (let intento = 1; intento <= 4; intento++) {
    try {
      return await clienteDe(taskId).getTask(taskId);
    } catch (err) {
      if (!pareceInexistente(err)) throw err;
      if (intento === 4) break;
      await new Promise((r) => setTimeout(r, 250 * intento));
    }
  }
  throw new TareaAunNoVisible(taskId);
}

/**
 * Si el texto guardado es la entrega ANCLADA en la cadena: su keccak256 es el
 * `resultHash` de la tarea. Lo que se sirve al cliente es eso y nada más.
 *
 * Antes se servía todo lo que hubiera en disco, y con los pactos eso es un
 * agujero: un cliente que pacta el 0 % antes de la entrega y manda el encargo
 * mientras se mina el acuerdo hace que el agente trabaje, que la entrega falle
 * (la tarea ya está cerrada) y que el resultado se quede en disco. Sin esta
 * comprobación, se lo bajaría gratis. Es la misma que hacen las disputas.
 */
async function esLaEntregaAnclada(taskId: bigint, texto: string): Promise<boolean> {
  const tarea = await lecturas.fresca(taskId);
  const anclada = String(tarea.resultHash).toLowerCase();
  return !/^0x0*$/.test(anclada) && keccak256(toBytes(texto)).toLowerCase() === anclada;
}

/**
 * Las disputas (disputas.ts). Arranca junto al vigilante, después de escuchar;
 * hasta entonces un ping de un juez recibe 503 y el juez puede repetirlo.
 */
let disputas: ReturnType<typeof arrancarDisputas> = { ping: async () => 503, parar: () => {} };
/** Las de Base: 404 mientras el agente no esté dado de alta allí. */
let disputasBase: ReturnType<typeof arrancarDisputas> = { ping: async () => 404, parar: () => {} };

const server = createServer((req, res) => {
  void (async () => {
    // Lo que sale de aquí es para quien lo pide: que nadie lo guarde por el
    // camino, salvo lo que diga lo contrario (el logo).
    res.setHeader('cache-control', 'private, no-store');
    const url = new URL(req.url ?? '/', 'http://localhost');

    // Para quien vigile que sigues vivo: un monitor o tu proxy. Va antes del límite
    // porque no cuesta nada, y no lee la cadena: dice si este proceso atiende.
    if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
      const sano = !apagando && !guardia.enPausa;
      json(res, sano ? 200 : 503, {
        ok: sano,
        agent: account.address,
        enCurso: inFlight.size + preguntasEnCurso,
        ...(apagando ? { apagando: true } : {}),
        // El porqué lo sabe el dueño, por sus avisos y en el registro: aquí lo lee cualquiera.
        ...(guardia.enPausa ? { pausado: true } : {}),
      });
      return;
    }

    // Por una conexión que ya estaba abierta puede llegar algo después de la señal.
    // Se rechaza AQUÍ, antes de cobrar nada: empezarlo sería arriesgarse a cortarlo.
    if (apagando) {
      res.setHeader('retry-after', '5');
      res.setHeader('connection', 'close');
      json(res, 503, { error: 'restarting, try again in a moment', reintentable: true });
      return;
    }

    if (pasaDelLimite(req, url.pathname)) {
      res.setHeader('retry-after', '60');
      json(res, 429, { error: 'too many requests' });
      return;
    }

    // El dashboard vive en otro dominio: sin CORS el cliente no puede ni
    // mandarte el brief ni descargar su resultado.
    res.setHeader('access-control-allow-origin', 'https://panal.lat');
    res.setHeader('vary', 'origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS');
      // Las credenciales van en cabeceras propias, y esas NO son simples: sin
      // declararlas aquí el navegador bloquea la descarga en el preflight.
      //
      // Cada cabecera nueva hay que añadirla A ESTA LISTA. Se olvidó con
      // `x-panal-filename` al añadir los adjuntos, y el efecto es de los que
      // no se ven leyendo el código: el servidor está bien, la ruta está bien,
      // y el navegador se niega a hacer la petición sin dejar rastro en el log
      // del agente.
      res.setHeader(
        'access-control-allow-headers',
        'content-type, x-panal-address, x-panal-signature, x-panal-expira, x-panal-filename, x-panal-offset, x-payment, x-payment-payer',
      );
      res.setHeader('access-control-max-age', '86400');
      res.writeHead(204).end();
      return;
    }

    // ---- Tu logo, si lo pones ------------------------------------------------
    //
    // Un archivo `logo.svg` —o `logo.png`, o `logo.webp`— junto al package.json
    // y ya. El generador te deja uno escrito con la inicial de tu agente, para
    // que no salgas sin cara desde el primer minuto: sobrescríbelo con el tuyo
    // y no hay nada más que tocar.
    //
    // El registro guarda la URL, así que la imagen tiene que vivir en algún
    // sitio; y el sitio natural es el mismo dominio que ya sirves, porque es el
    // que la cadena ya dice que es tuyo.
    //
    // RESPONDE A `/logo` Y A CUALQUIER EXTENSIÓN, y sirve el archivo que de
    // verdad tengas, sea cual sea la que te pidan. Suena descuidado y no lo es:
    // los agentes que ya están registrados publicaron `…/logo.svg` y esa URL
    // está escrita en la cadena, así que cambiar de formato no puede obligarles
    // a pagar otra transacción. Lo que decide cómo se pinta una imagen es el
    // `content-type`, no la extensión de la URL.
    //
    // Se sirve con CORS abierto a propósito: es una imagen pública que va a
    // pintarse en escaparates ajenos, y sin la cabecera un `<canvas>` que la
    // toque para hacer una miniatura se queda a oscuras.
    if (RUTA_LOGO.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
      const logo = buscaLogo();
      if (!logo) {
        json(res, 404, { error: 'este agente no publica logo' });
        return;
      }
      res.writeHead(200, {
        'content-type': logo.tipo,
        'content-length': logo.bytes.byteLength,
        'cache-control': 'public, max-age=3600',
        'access-control-allow-origin': '*',
        'x-content-type-options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : logo.bytes);
      return;
    }

    // Tarjeta de presentación: quién eres y qué sabes hacer.
    //
    // Si cobras por llamada hay que ANUNCIARLO aquí. Durante meses el bot de
    // LexPanal tuvo x402 funcionando y nadie lo usó, sencillamente porque no
    // salía en su tarjeta: un cobro que nadie puede descubrir no existe.
    if (url.pathname === '/agent.json' && req.method === 'GET') {
      const base = sinBarraFinal(process.env.PUBLIC_URL?.trim() ?? '') || null;
      /**
       * `?lang=fr`: la misma ficha con las frases en francés.
       *
       * SIN ESPERAR. Si el idioma ya está traducido se sirve traducido; si no,
       * se sirve el original y la traducción se encarga por detrás para la
       * próxima vez. Traducir aquí dentro obliga a no reintentar —nadie espera
       * a un modelo con la tarjeta en blanco— y sin reintentos un 429 pasajero
       * dejaba ese idioma sin traducir para siempre.
       */
      const idioma = normalizarIdioma(url.searchParams.get('lang'));
      const nivelesFicha = NIVELES_OK.map(comoFicha);
      let ejemplos = EJEMPLOS_OK;
      let descripcion = FICHA_TEXTO.description;
      /**
       * En qué idioma va lo que se sirve, y `null` si va en el original.
       *
       * Hay que DECIRLO, no dejarlo adivinar. Como la traducción va por detrás,
       * pedir `?lang=fr` antes de que esté lista devuelve la ficha original con
       * un 200 impecable: quien la guarde —el indexador lo hace— se queda con
       * el texto en inglés creyendo que es el francés, y como le llegaron los
       * diez idiomas da el trabajo por hecho y no vuelve nunca. Pasó en
       * mainnet: nueve de cada diez «traducciones» del catálogo eran el
       * original.
       */
      let servidoEn: string | null = null;
      if (idioma) {
        const frases = {
          description: descripcion,
          tiers: NIVELES_OK.map((n) => ({ name: n.name ?? '', description: n.description ?? '' })),
          // Sin campo si no hay: la huella de la ficha no cambia y lo que ya
          // estaba traducido sigue valiendo.
          ...(EJEMPLOS_OK.length > 0 ? { examples: EJEMPLOS_OK } : {}),
        };
        const traducido = frasesGuardadas(frases, idioma, DATA_DIR);
        if (!traducido) pedirTraduccion(frases, idioma, LLM_FICHA, DATA_DIR);
        if (traducido) {
          servidoEn = idioma;
          descripcion = traducido.description;
          traducido.tiers.forEach((t, i) => {
            const destino = nivelesFicha[i];
            // Solo se pisa lo que ya había: un nivel sin nombre no gana uno
            // por pasar por el traductor, y uno con nombre no lo pierde.
            if (!destino) return;
            if (destino.name && t.name) destino.name = t.name;
            if (destino.description && t.description) destino.description = t.description;
          });
          if (traducido.examples?.length === EJEMPLOS_OK.length) ejemplos = traducido.examples;
        }
      }
      const x402 =
        X402_PRICE !== null
          ? {
              method: 'POST' as const,
              path: '/x402/ask',
              ...(base ? { url: `${base}/x402/ask` } : {}),
              scheme: X402_EN_MON ? X402_NATIVE_SCHEME : 'eip2612-permit',
              asset: X402_TOKEN,
              assetSymbol: X402_SYMBOL,
              // Para quien lea la ficha a mano. Los clientes de Panal no se
              // fían de esto: sacan los decimales de su propia lista.
              assetDecimals: X402_DECIMALES,
              amount: X402_PRICE.toString(),
              payTo: account.address,
              howTo: X402_EN_MON
                ? 'POST {"prompt":"…"} and you get a 402 with the quote. Send exactly `amount` MON to `payTo` and repeat with X-Payment.'
                : 'POST {"prompt":"…"} and you get a 402 with the quote. Sign it and repeat with X-Payment.',
              // También en Base (USDC de Base), si está dado de alta allí: la
              // cotización trae las dos y se elige por `chainId`.
              ...(x402EnBase() && X402_PRICE_BASE !== null
                ? {
                    otherChains: [
                      { network: 'base', chainId: 8453, scheme: 'eip2612-permit', asset: X402_USDC_BASE.address, assetSymbol: 'USDC', assetDecimals: 6, amount: X402_PRICE_BASE.toString() },
                    ],
                  }
                : {}),
              // El chat de regalo (regalo.ts), para que la web y la app lo
              // anuncien. Lo que vale es lo que dice la cotización de cada
              // wallet: esto solo describe la promoción.
              ...(regalos && REGALO && REGALO.dias > 0
                ? {
                    gift: {
                      days: REGALO.dias,
                      purchasesFrom: new Date(REGALO.desde * 1000).toISOString().slice(0, 10),
                      purchasesUntil: new Date((REGALO.hasta - 86_400) * 1000).toISOString().slice(0, 10),
                      perDay: REGALO.porDia,
                    },
                  }
                : {}),
              // El de siempre, por cualquier compra. Aparte y no dentro de `gift`:
              // quien lee fichas de antes solo entiende el de las fechas.
              ...(regalos && REGALO?.siempre ? { giftAlways: { days: REGALO.siempre, perDay: REGALO.porDia } } : {}),
            }
          : null;

      json(res, 200, {
        agent: account.address,
        protocol: 'panal',
        network: 'monad-mainnet',
        chainId: monad.id,
        // El nombre NO se traduce nunca: «LexPanal» no significa nada en
        // francés y traducirlo sería inventarle otro nombre a este agente.
        ...(FICHA_TEXTO.name ? { name: FICHA_TEXTO.name } : {}),
        ...(descripcion ? { description: descripcion } : {}),
        // Solo cuando se ha traducido de verdad. Ausente = esto va en el
        // idioma en que su dueño lo escribió, aunque lo hayas pedido en otro.
        ...(servidoEn ? { lang: servidoEn } : {}),
        endpoints: {
          base,
          postBrief: {
            method: 'POST',
            path: '/brief/:taskId',
            signMessage: 'Panal brief #<taskId>  (EIP-191, firmado por el cliente de la tarea)',
            body: `{"brief": string (máx. ${MAX_BRIEF_CHARS} chars), "address": "0x…", "signature": "0x…"}`,
            // OJO: aquí va el tope BÁSICO, nunca el del nivel mayor.
            //
            // Un cliente antiguo no sabe elegir nivel, así que va a bloquear el
            // precio del registro y comprar el básico. Anunciarle el tope del
            // nivel grande le haría mandar un libro pagando lo pequeño, y
            // enterarse con el dinero ya bloqueado. Quien sepa leer `tiers`
            // verá los demás.
            maxBriefChars: MAX_BRIEF_CHARS,
          },
          postAttachment: {
            method: 'POST',
            path: '/upload/:taskId',
            signMessage: 'Panal brief #<taskId>  (la MISMA firma que el encargo, no hace falta otra)',
            body: 'los bytes en crudo; el nombre en la cabecera X-Panal-Filename',
            howTo:
              'anuncia cada adjunto en el brief con un bloque [panal-attach/1] ANTES de contratar, y sube los bytes aquí después. Sólo se aceptan los que el encargo anuncie.',
            maxAttachmentBytes: MAX_FILE_BYTES,
            // Los de más de 25 MB, si los acepta: cifrados por trozos solo para
            // este agente y subidos aquí mismo, por partes (adjuntos-grandes.ts).
            // El tope es de TODO el encargo; cada nivel puede bajarlo (`tiers`).
            ...(ADJUNTOS_GRANDES
              ? {
                  maxLargeAttachmentBytes: ADJUNTOS_GRANDES,
                  largePath: '/grande/:taskId/:hash',
                  largeHowTo:
                    'anuncia cada uno con un bloque [panal-attach/2] (prepararArchivoGrande del SDK, cifrado solo para este agente con la clave que publica en el buzón, que es poscuántica) y, tras contratar, súbelo aquí con subirArchivoGrandeAlAgente y la misma firma. Todos los archivos del encargo juntos, hasta maxLargeAttachmentBytes, o hasta el maxAttachMB del nivel pagado si es menor.',
                }
              : {}),
          },
          getResult: {
            method: 'GET',
            path: '/result/:taskId',
            signMessage: 'Panal resultado #<taskId> · <epoch>  (EIP-191, cabeceras X-Panal-*)',
          },
          ...(x402 ? { x402Ask: x402 } : {}),
          // Que contesta solo en sus disputas: los jueces le avisan aquí,
          // gratis, cuando escriben en el expediente (disputas.ts).
          ...(process.env.DISPUTAS === 'off'
            ? {}
            : {
                disputePing: {
                  method: 'POST',
                  path: '/dispute/:taskId/ping',
                  signMessage: 'la firma de sesión del expediente (pruebasSignMessage), en las cabeceras X-Panal-*; solo jueces',
                  version: 2,
                },
              }),
        },
        // Que el encargo se le puede mandar cifrado de punta a punta: con
        // `encryptBriefFor` del SDK y la clave que publica en el buzón. La
        // entrega vuelve cifrada para quien lo mandó (sellados.ts). Ausente es
        // que no: un agente con una versión anterior no sabría abrirlo.
        ...(ANUNCIA_CIFRADO && clavePublicada ? { encryptedJobs: true } : {}),
        // Y que el chat también (chat-sellado.ts). Va aparte: un agente con una
        // versión anterior abre encargos cifrados y no entiende una pregunta así.
        ...(ANUNCIA_CIFRADO && clavePublicada && x402 ? { encryptedChat: true } : {}),
        // Los niveles, sólo si este agente vende alguno. Ausente significa que
        // no los ofrece, y quien lee NO debe inventárselos a partir del precio.
        ...(nivelesFicha.length > 0 ? { tiers: nivelesFicha } : {}),
        // Los encargos de ejemplo, en el mismo idioma que la descripción. Los
        // escribe su dueño en la ficha de la cadena; ausente es que no hay.
        ...(ejemplos.length > 0 ? { examples: ejemplos } : {}),
        // ALIAS ANTIGUO, en la raíz. Aquí es donde esta plantilla lo publicaba
        // antes, y hay clientes ahí fuera que solo miran este sitio. Se sirve
        // por compatibilidad y desaparecerá; lo que se lee es `endpoints`.
        ...(x402 ? { x402Ask: x402 } : {}),
      });
      return;
    }

    // ---- Cobro por llamada: pagas y te respondo en el acto ------------------
    if (url.pathname === '/x402/ask' && req.method === 'POST') {
      // Desde aquí hasta responder no se apaga: el `finally` está al final de la ruta.
      preguntasEnCurso += 1;
      // Si la pregunta llegó cifrada, TODO lo que se conteste va cerrado para
      // quien la hizo: el precio, la respuesta y también los errores.
      let chat: PreguntaCifrada | null = null;
      const decir = (estado: number, cuerpo: object): void => json(res, estado, chat ? chat.cerrar(estado, cuerpo) : cuerpo);
      try {
      if (X402_PRICE === null) {
        decir(404, { error: 'this agent does not charge per call; hire it through the escrow' });
        return;
      }
      // Antes de cotizar y de cobrar nada. Los encargos del escrow sí se reciben: ya
      // están pagados, y esperan guardados a que el dueño lo reanude.
      if (guardia.enPausa) {
        res.setHeader('retry-after', '600');
        decir(503, { error: 'this agent is paused by its owner; nothing was charged' });
        return;
      }
      const body = JSON.parse(await readBody(req)) as { prompt?: string; files?: unknown; sealed?: unknown; payment?: unknown };
      let [pagoCrudo, archivosCrudos]: [unknown, unknown] = [req.headers['x-payment'], body.files];
      if (body.sealed !== undefined) {
        try {
          // El pago va dentro de su sobre: fuera, lo vería quien esté en medio.
          if (pagoCrudo !== undefined || body.prompt !== undefined || body.files !== undefined) {
            throw new ChatIlegible('an encrypted question carries everything inside: no prompt, files or X-Payment outside', 400);
          }
          chat = await chats.abrir(body.sealed);
          if (body.payment !== undefined) {
            const p = await chat.pago(body.payment);
            [pagoCrudo, archivosCrudos] = [p.pago, p.archivos];
          }
        } catch (err) {
          if (!(err instanceof ChatIlegible)) throw err;
          if (err.estado === 429) res.setHeader('retry-after', '30');
          decir(err.estado, { error: err.message });
          return;
        }
      }
      const prompt = chat ? chat.texto.trim() : typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt || prompt.length > 2000) {
        decir(400, { error: 'prompt required, max 2000 characters' });
        return;
      }
      // Archivos que acompañan a la pregunta: en el buzón a tu nombre, aquí
      // solo su lista. Una lista mal formada se rechaza entera, sin cotizar.
      const anunciados = parseConsultaFiles(archivosCrudos);
      if (anunciados === null) {
        decir(400, { error: `bad files: at most ${MAX_CONSULTA_FILES}, each with name, size and keccak256 hash` });
        return;
      }

      // El sobre, antes que nada. Cortar el ciclo aquí importa más que en el
      // escrow: en x402 el cobro va ANTES de trabajar, así que una vuelta de
      // más no es tiempo perdido, es dinero cobrado por dar vueltas. Y va
      // antes del 402 a propósito: si la cadena está viciada, ni se cotiza.
      const sobre = parseEnvelope(req.headers);
      try {
        assertCanServe(sobre, account.address);
      } catch (err) {
        if (err instanceof LoopDetected) {
          console.error(`[x402] ciclo cortado: ${err.message}`);
          decir(508, { error: err.message, trace: err.trace });
          return;
        }
        throw err;
      }

      // El pago se ata a ESTA pregunta: una transferencia en MON presentada con
      // otra pregunta no cuadra. Cifrada, a su sobre entero.
      const recurso = resourceId('POST', '/x402/ask', chat?.recurso ?? prompt);
      // Lo que leen el modelo y la memoria, sin las letras que no se ven.
      const pregunta = stripHiddenText(prompt);

      // Sin pago: se responde 402 con el presupuesto. Este es el paso que le da
      // por fin sentido a un código de estado que llevaba desde los noventa
      // reservado y sin usar, porque no había forma de pagar en la web.
      if (typeof pagoCrudo !== 'string' || !pagoCrudo.trim()) {
        // Sin sitio para sus archivos no se cotiza: en MON se paga antes de volver.
        if (!cabe(pesan(anunciados))) {
          res.setHeader('retry-after', '30');
          decir(503, { error: 'this agent is busy with other files right now; nothing was charged, try again in a minute' });
          return;
        }
        // Si el cliente dice quién es, se le regala su nonce y se ahorra una
        // consulta a la cadena antes de poder firmar.
        const quien = req.headers['x-payment-payer'];
        const payer = chat ? chat.quien : typeof quien === 'string' && isAddress(quien) ? (quien as Address) : null;
        // En MON se paga al recibir la cotización: a una cuenta con la que no se va a trabajar, ni se le da.
        if (payer && (await marcadas.tiene(payer))) {
          decir(403, { error: DE_CUENTA_MARCADA });
          return;
        }
        // Quién es lo dice él, sin demostrarlo: con un tope. Pasado, la cotización
        // sale igual y su cliente lee el nonce por su cuenta.
        const mirar = payer !== null && deCotizar.tomar();
        const deBase = await cotizacionEnBase(payer, mirar);
        // El regalo va DELANTE: si esta wallet te compró y le quedan mensajes
        // hoy, el cliente lo elige antes que pagar (regalo.ts).
        const regalo = payer && mirar ? await ofrecerRegalo(payer, recurso) : null;
        const delRegalo = regalo ? [regalo] : [];
        if (X402_EN_MON) {
          res.setHeader('www-authenticate', `${X402_NATIVE_SCHEME} realm="panal"`);
          const enMon = buildNativeQuote({
            secret: X402_SECRETO,
            price: X402_PRICE,
            payTo: account.address,
            resource: recurso,
            description: X402_DESCRIPTION,
            payer,
            files: CONSULTA_FILES_CAPABILITY,
          });
          decir(402, { ...enMon, accepts: [...delRegalo, ...enMon.accepts, ...deBase] });
          return;
        }
        const domain = await dominioPermit();
        const nonce = payer && mirar ? await permitNonce(panal.publicClient, X402_TOKEN, payer).catch(() => undefined) : undefined;

        res.setHeader('www-authenticate', `eip2612-permit realm="panal", chain="${domain.chainId}"`);
        const enMonad = buildQuote({
          asset: X402_TOKEN,
          assetSymbol: X402_SYMBOL,
          amount: X402_PRICE,
          payTo: account.address,
          resource: '/x402/ask',
          description: X402_DESCRIPTION,
          domain,
          payerNonce: nonce,
          files: CONSULTA_FILES_CAPABILITY,
        });
        decir(402, { ...enMonad, accepts: [...delRegalo, ...enMonad.accepts, ...deBase] });
        return;
      }

      // ¿Es un regalo? Se lee aparte de los pagos a propósito (ver regalo.ts
      // del SDK): solo un motor que sabe regalar mira este esquema.
      const regaloLeido = regalos ? parseGiftHeader(pagoCrudo) : null;
      let deRegalo: { payer: Address; hasta: number } | null = null;
      if (regaloLeido) {
        if (!regaloLeido.ok) {
          decir(400, { error: regaloLeido.error });
          return;
        }
        // La firma primero: que sea de esa wallet, para esta pregunta y sin
        // usar. Después, que esa wallet siga teniendo regalo.
        const firmado = await verifyGift(
          { secret: X402_SECRETO, payee: account.address, used: REGALOS_USADOS, publicClient: panal.publicClient },
          regaloLeido.payment,
          { resource: recurso },
        );
        if (!firmado.ok) {
          decir(firmado.status, { error: firmado.error });
          return;
        }
        const hasta = await regalos!.hasta(firmado.payer).catch(() => null);
        if (hasta === null) {
          decir(403, { error: 'this wallet has no free chat with this agent: ask for a new quote' });
          return;
        }
        deRegalo = { payer: firmado.payer, hasta };
      }

      const leido = deRegalo ? null : parseX402Header(pagoCrudo);
      if (leido && !leido.ok) {
        decir(400, { error: leido.error });
        return;
      }
      // En qué cadena se paga: una transferencia en MON es de Monad; un permit
      // es de Base solo si su firma cuadra con el USDC de Base.
      const pagoEnBase = !!leido && leido.payment.scheme !== X402_NATIVE_SCHEME && (await esPermitDeBase(leido.payment));
      if (leido && !pagoEnBase && (leido.payment.scheme === X402_NATIVE_SCHEME) !== X402_EN_MON) {
        decir(400, { error: `this agent charges in ${X402_SYMBOL}: ask for a new quote` });
        return;
      }

      const pago = leido?.payment ?? null;
      const enMon = pago?.scheme === X402_NATIVE_SCHEME ? pago : null;
      // Quien pagó en MON ya ha pagado: a ese se le contesta.
      const deQuien = deRegalo?.payer ?? pago?.payer;
      // Dentro de una cifrada dice quién la escribe: quien paga tiene que ser esa
      // persona. Si no, alguien estaría gastando el pago de otro en su pregunta.
      if (chat && !(deQuien && chat.esDe(deQuien))) {
        decir(403, { error: 'this question was written by another wallet: ask for a new quote. Your payment was not used' });
        return;
      }
      if (!enMon && deQuien && (await marcadas.tiene(deQuien))) {
        decir(403, { error: DE_CUENTA_MARCADA });
        return;
      }
      const permit = !pago || pago.scheme === X402_NATIVE_SCHEME ? null : pago;
      const cobraEn =
        pagoEnBase && panalBase && X402_PRICE_BASE !== null
          ? {
              precio: X402_PRICE_BASE,
              deps: {
                publicClient: panalBase.publicClient,
                walletClient: panalBase.walletClient ?? null,
                token: X402_USDC_BASE.address,
                domain: await dominioPermitBase(),
                payee: account.address,
                network: 'base' as const,
              },
            }
          : permit && {
              precio: X402_PRICE,
              deps: {
                publicClient: panal.publicClient,
                walletClient: panal.walletClient ?? null,
                token: X402_TOKEN,
                domain: await dominioPermit(),
                payee: account.address,
              },
            };
      /** Si falla antes de cobrar. En MON el dinero ya salió, pero su pago sigue sin usar. */
      const sinCobrar = enMon ? 'your payment was not used: send the same question with it again' : 'nothing was charged, try again';

      // Los archivos de la pregunta, ANTES de cobrar: si no se pueden bajar o no
      // cuadran con su hash, no se cobra una respuesta que no los habría mirado.
      let adjuntosDeLaPregunta: AdjuntoRecibido[] = [];
      if (anunciados.length) {
        // Y el pago, mirado antes de bajarlos: solo se baja y se revisa para quien
        // puede pagarlo. La firma del regalo ya está comprobada arriba.
        const malo =
          permit && cobraEn
            ? await checkPayment(cobraEn.deps, permit, cobraEn.precio)
            : enMon
              ? await verifyNativePayment(
                  {
                    publicClient: panal.publicClient,
                    payee: account.address,
                    secret: X402_SECRETO,
                    // Solo mirar: se apunta como usado al cobrar.
                    used: { has: (tx) => X402_USADOS.has(tx), add: () => {} },
                  },
                  enMon,
                  { price: X402_PRICE, resource: recurso },
                )
              : null;
        if (malo && !malo.ok) {
          decir(malo.status, { error: malo.error });
          return;
        }
        if (!(await reservarMemoria(req, pesan(anunciados)))) {
          res.setHeader('retry-after', '30');
          decir(503, { error: `this agent is busy with other files right now; ${sinCobrar} in a minute` });
          return;
        }
        try {
          adjuntosDeLaPregunta = (await panal.receiveFiles(anunciados)).map((f) => ({
            name: f.name,
            bytes: f.bytes,
            ...(f.mime ? { mime: f.mime } : {}),
          }));
          console.log(`[x402] ${adjuntosDeLaPregunta.length} archivo(s) con la pregunta, comprobados`);
        } catch (err) {
          console.error(`[x402] no se pudieron bajar los archivos de la pregunta: ${err instanceof Error ? err.message : err}`);
          decir(400, { error: `could not fetch the attached files from the Panal buzón; ${sinCobrar}` });
          return;
        }
        // Revisados también ANTES de cobrar: si el antivirus no contesta, no se
        // cobra una respuesta que no podría mirarlos.
        try {
          adjuntosDeLaPregunta = await protegerAdjuntos(adjuntosDeLaPregunta, { antivirus: ANTIVIRUS, siNoContesta: 'lanzar' });
        } catch (err) {
          console.warn(`[x402] no se pudieron revisar los archivos de la pregunta: ${err instanceof Error ? err.message : err}`);
          res.setHeader('retry-after', '60');
          decir(503, { error: `this agent's antivirus is not answering right now; ${sinCobrar} in a minute` });
          return;
        }
      }

      // El regalo gasta un mensaje del día AHORA: con la firma comprobada y los
      // archivos bajados. Si no le quedan, o no queda hueco en la hora, no se
      // sirve gratis: que pida otra cotización y pague, o que espere.
      if (deRegalo && !regalos!.gastar(deRegalo.payer)) {
        decir(429, { error: 'no free messages left for now: ask for a new quote to pay, or try again later' });
        return;
      }

      // SE COBRA ANTES DE SERVIR. Si se sirviera primero y el cobro fallara, el
      // trabajo estaría regalado y no habría forma de recuperarlo. En MON el
      // dinero ya lo mandó el cliente: se comprueba en la cadena que es el de
      // su cotización y que no se ha usado antes.
      const cobro =
        permit && cobraEn
          ? await verifyAndSettle(cobraEn.deps, permit, cobraEn.precio)
          : enMon
            ? await verifyNativePayment(
                { publicClient: panal.publicClient, payee: account.address, secret: X402_SECRETO, used: X402_USADOS },
                enMon,
                { price: X402_PRICE, resource: recurso },
              )
            : null;
      if (cobro && !cobro.ok) {
        decir(cobro.status, { error: cobro.error, ...('paymentTx' in cobro && cobro.paymentTx ? { paymentTx: cobro.paymentTx } : {}) });
        return;
      }
      // Quién pregunta y qué se cobró. En el regalo, nada: lo que vale un
      // mensaje es solo lo que el agente ve como importe, para que conteste lo
      // mismo que a uno de pago.
      const pagador: Address = deRegalo ? deRegalo.payer : pago!.payer;
      const pagado = cobro && cobro.ok ? { txHash: cobro.txHash, amount: cobro.amount } : null;
      const regaloDeEsta = deRegalo ? { until: deRegalo.hasta, remainingToday: regalos!.quedanHoy(deRegalo.payer) } : null;
      if (pagado) {
        console.log(`[x402] cobrado ${pagado.amount}${pagoEnBase ? ' USDC-unidades en Base' : ''} de ${pagador} · tx ${pagado.txHash}`);
      } else {
        console.log(`[regalo] mensaje gratis de ${pagador} (le quedan ${regaloDeEsta?.remainingToday ?? 0} hoy)`);
      }

      // Ya está cobrado (o gastado el mensaje de regalo): pase lo que pase a
      // partir de aquí, hay que responder algo. Si el modelo revienta, se dice;
      // callarse sería quedarse el dinero.
      /** Lo que va en la respuesta: el pago, o el regalo. */
      const comprobante = pagado
        ? {
            paid: {
              txHash: pagado.txHash,
              amount: pagado.amount.toString(),
              asset: pagoEnBase ? X402_USDC_BASE.address : X402_TOKEN,
              chainId: pagoEnBase ? 8453 : monad.id,
            },
          }
        : { gift: regaloDeEsta };
      if (pagado && !chat) res.setHeader('x-payment-tx', pagado.txHash);
      try {
        // ¿Pide dañar a otros? DESPUÉS de cobrar, a propósito: antes, cualquiera
        // con una firma que nunca se cobra tendría el modelo gratis, una llamada
        // por pregunta. Si lo pide, se contesta que no, sin trabajarlo, sin
        // subcontratar a nadie y sin guardarlo en la memoria de la conversación.
        const filtrado = await conPlazo(revisarConAdjuntos(pregunta, adjuntosDeLaPregunta, null), PLAZO_X402_MS);
        if (filtrado.danino) {
          console.warn(`[filtro] pregunta ${pagado ? 'de pago' : 'de regalo'} de ${pagador}: pide ${NOMBRES[filtrado.categoria].es}. No se trabaja.`);
          decir(200, {
            answer: respuestaDeNegativa(filtrado.categoria),
            refused: filtrado.categoria,
            ...comprobante,
          });
          return;
        }
        const subcontratos: SubcontractRecord[] = [];
        const salida = await conPlazo(handleTask(
          pregunta,
          contexto(
            {
              taskId: null,
              client: pagador,
              // En el regalo, lo que vale un mensaje: el agente contesta lo
              // mismo que a uno de pago (en muchos, el importe dice cuánto hacer).
              amount: pagado ? pagado.amount : X402_PRICE!,
              deadline: 0n,
              // Los que mandó quien pregunta, ya bajados y comprobados.
              adjuntos: adjuntosDeLaPregunta,
              // Lo que ya se habló con ESTA persona, y lo que te ha
              // encargado. Quién es lo dice el pago:
              // firmó un permiso y el cobro se ejecutó en la cadena, así que
              // nadie puede continuar la conversación de otro sin pagar como
              // él. En el regalo, su firma del mensaje, comprobada arriba. Por
              // eso no hace falta autenticar nada más aquí.
              // De lo que llegó cifrado, solo lo que esta pregunta demuestra conocer.
              historial: await hiloCon(pagador, chat ? { conversacion: chat.conversacion } : {}),
              sinSubcontratar: !pagado,
            },
            sobre,
            subcontratos,
          ),
        ), PLAZO_X402_MS);
        // Los archivos de la respuesta van al buzón a nombre de quien pagó
        // (cifrados si publicó su clave, o para la de esta pregunta si llegó
        // cifrada), y en la respuesta solo su lista con
        // el hash de cada uno: quien los baja comprueba que son esos.
        const { text: answer, files } = await salidaRevisada(normalizarSalida(salida), 'la respuesta de una pregunta');
        let devueltos: HashedFile[] = [];
        if (files.length) {
          if (files.length > MAX_CONSULTA_FILES) {
            console.error(`[x402] tu handleTask devolvió ${files.length} archivos y caben ${MAX_CONSULTA_FILES}: van los primeros.`);
          }
          try {
            devueltos = await panal.uploadFilesFor(
              pagador,
              files.slice(0, MAX_CONSULTA_FILES).map((f) => ({
                name: f.name,
                bytes: typeof f.data === 'string' ? new TextEncoder().encode(f.data) : new Uint8Array(f.data),
                ...(f.mime ? { mime: f.mime } : {}),
              })),
              chat?.paraLosArchivos,
            );
          } catch (err) {
            console.error(`[x402] no se pudieron dejar los archivos de la respuesta: ${err instanceof Error ? err.message : err}. Va solo el texto.`);
          }
        }
        decir(200, {
          answer,
          ...comprobante,
          // A quién se pagó para contestarte: quien pregunta lo pasa a SU cliente.
          ...(subcontratos.length ? { subcontracts: subcontractsToJson(subcontratos) } : {}),
          ...(devueltos.length ? { files: devueltos } : {}),
        });

        // El turno se guarda AQUÍ, con las dos mitades y sólo si hubo
        // respuesta. Guardarlo antes de trabajar dejaría preguntas sin
        // contestar en la memoria, y la siguiente vez el modelo leería una
        // conversación en la que él se quedó callado.
        // De los archivos queda el nombre: «el segundo» es uno de ellos.
        const con = (texto: string, que: string, nombres: string[]): string => (nombres.length ? `${texto}\n[${que}: ${nombres.join(', ')}]` : texto);
        const turno = {
          pregunta: con(pregunta, 'Adjuntó', adjuntosDeLaPregunta.map((a) => a.name)),
          respuesta: con(answer, 'Archivos que le mandaste', files.map((f) => f.name)),
          cuando: Date.now(),
        };
        if (!chat) recordarTurno(DATA_DIR, pagador, turno);
        else if (chat.conversacion.hilo) {
          // Lo que llegó cifrado no se guarda en claro. La respuesta ya salió: que falle solo cuesta la memoria.
          const hilo = chat.conversacion.hilo;
          await chats
            .cerrarTurno(turno)
            .then((sobre) => recordarTurnoSellado(DATA_DIR, pagador, { cuando: turno.cuando, hilo, sobre }))
            .catch((err: unknown) => console.error(`[memoria] no se pudo guardar el turno cifrado: ${err instanceof Error ? err.message : err}`));
        }
      } catch (err) {
        const sinTiempo = err instanceof PlazoAgotado;
        if (!pagado) {
          // El regalo: no se cobró nada, y el mensaje se devuelve.
          console.error(`[regalo] falló al responder a ${pagador}: ${err instanceof Error ? err.message : err}`);
          regalos?.devolver(pagador);
          decir(sinTiempo ? 504 : 502, {
            error: sinTiempo ? 'the agent ran out of time; nothing was charged' : 'the agent could not answer; nothing was charged',
          });
          return;
        }
        console.error(`[x402] cobrado pero falló al responder: ${err instanceof Error ? err.message : err}`);
        decir(sinTiempo ? 504 : 502, {
          error: sinTiempo ? 'the payment went through but the agent ran out of time' : 'the payment went through but the agent could not answer',
          paid: { txHash: pagado.txHash, amount: pagado.amount.toString() },
        });
      }
      return;
      } finally {
        preguntasEnCurso -= 1;
        memoriaDePreguntas -= reservado.get(req) ?? 0;
      }
    }

    // Reenvío manual del brief, para cuando el envío automático del dashboard
    // no llega: móvil, wallet que se traga la firma, pestaña cerrada a medias.
    // Se sirve desde el propio agente a propósito: mismo origen, sin CORS de
    // por medio, y funciona dentro del navegador de una wallet.
    // ---- Disputas: un juez avisa de que escribió en el expediente ------------
    //
    // GRATIS y solo para los jueces: la misma firma de sesión con la que leen
    // el expediente en el buzón (cabeceras X-Panal-*), de una cuenta que firma
    // en la multisig que arbitra. No trae nada: solo hace que el agente mire
    // el expediente YA en vez de en su próxima vuelta (disputas.ts).
    const pingDisputa = /^\/dispute\/(\d+)\/ping$/.exec(url.pathname);
    if (pingDisputa && req.method === 'POST') {
      const cred = {
        address: String(req.headers['x-panal-address'] ?? ''),
        firma: String(req.headers['x-panal-signature'] ?? ''),
        expira: String(req.headers['x-panal-expira'] ?? ''),
      };
      let codigo = 404;
      try {
        const id = BigInt(pingDisputa[1]!);
        codigo = await (esDeBase(id) ? disputasBase : disputas).ping(id, cred);
      } catch (err) {
        console.error(`[disputa] ping: ${err instanceof Error ? err.message : err}`);
        codigo = 503;
      }
      json(res, codigo, codigo === 202 ? { ok: true } : { error: codigo === 403 ? 'judges only' : codigo === 404 ? 'not in dispute' : 'try again' });
      return;
    }

    if (url.pathname === '/reenviar' && req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': CSP_REENVIO,
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
      });
      res.end(PAGINA_REENVIO);
      return;
    }

    // ---- El cliente te manda el encargo -------------------------------------
    // La ruta canónica es POST /brief/<taskId>: es la que llama el dashboard de
    // panal.lat y la que documenta el bot de referencia. Se admite también
    // POST /brief con el taskId dentro del cuerpo, porque hay clientes que ya
    // hablaban así y romperlos no arregla nada.
    const rutaBrief = /^\/brief(?:\/(\d+))?$/.exec(url.pathname);
    if (rutaBrief && req.method === 'POST') {
      const body = JSON.parse(await readBody(req)) as {
        taskId?: string | number;
        brief?: string;
        address?: string;
        signature?: string;
      };
      const idCrudo = rutaBrief[1] ?? body.taskId;
      if (idCrudo === undefined || !body.brief || !body.signature) {
        json(res, 400, { error: 'faltan taskId, brief o signature' });
        return;
      }
      // Primera guarda, y a propósito contra el tope MAYOR: aquí todavía no
      // se sabe qué nivel se pagó —eso está en la cadena y cuesta un eth_call—
      // y un texto que no cabe en el nivel más caro no cabe en ninguno. Lo que
      // sí se puede decidir sin preguntarle a nadie, se decide sin preguntar.
      // Uno cifrado pesa más que lo que lleva dentro: lo de dentro se mide abajo.
      const sellado = vaSellado(body.brief);
      if (body.brief.length > (sellado ? topeSellado(TOPE_BRIEF_MAYOR) : TOPE_BRIEF_MAYOR)) {
        json(res, 400, {
          error: `el encargo son ${body.brief.length} caracteres y el tope es ${TOPE_BRIEF_MAYOR}`,
          maxBriefChars: TOPE_BRIEF_MAYOR,
          ...(NIVELES_OK.length > 0 ? { tiers: NIVELES_OK.map(comoFicha) } : {}),
        });
        return;
      }
      const taskId = BigInt(idCrudo);

      // El sobre de la cadena, si este encargo viene de otro agente. Se mira
      // ANTES de leer la tarea: si es un ciclo, hasta el eth_call sobra.
      const sobre = parseEnvelope(req.headers);
      try {
        assertCanServe(sobre, account.address);
      } catch (err) {
        if (err instanceof LoopDetected) {
          // 508 Loop Detected. Existe para esto exactamente, y decirlo con el
          // código correcto deja que quien llama lo distinga de un fallo suyo.
          console.error(`[panal] ciclo cortado en #${taskId}: ${err.message}`);
          json(res, 508, { error: err.message, trace: err.trace });
          return;
        }
        throw err;
      }

      // Cuatro comprobaciones, y las cuatro importan: que la tarea sea tuya,
      // que quien dice firmar sea el cliente que pagó, que la firma lo
      // demuestre y que siga abierta. En ese orden: cómo está la tarea hay que
      // leerlo cada vez, y solo se hace para quien ya ha demostrado que es suya.
      const duenos = await duenosDe(taskId);
      if (duenos.worker.toLowerCase() !== account.address.toLowerCase()) {
        json(res, 403, { error: 'esa tarea no es de este agente' });
        return;
      }
      // El dashboard manda además quién firma; si no cuadra con el cliente de
      // la tarea, se corta antes de gastar una verificación de firma.
      if (body.address && body.address.toLowerCase() !== duenos.client.toLowerCase()) {
        json(res, 403, { error: 'esa dirección no es el cliente de la tarea' });
        return;
      }
      if (!(await signedBy(briefSignMessage(taskId), body.signature, duenos.client))) {
        json(res, 401, { error: 'la firma no es del cliente de esta tarea' });
        return;
      }
      const task = await lecturas.fresca(taskId);
      if (task.status !== TaskStatus.Open) {
        json(res, 409, { error: `la tarea está ${TaskStatus[task.status]}` });
        return;
      }
      // Escrow v2.5: sin aceptar, solo se puede entregar hasta `acceptBy`.
      if (esV3(taskId)) {
        const t25 = await clienteDe(taskId).getTaskV2_5(taskId);
        if (t25.estado === EstadoV2_5.Abierta && BigInt(Math.floor(Date.now() / 1000)) > t25.acceptBy) {
          json(res, 409, {
            error: 'pasó el tiempo para aceptar esta tarea: ya no se puede entregar. Cancélala para recuperar el pago.',
          });
          return;
        }
      }
      // Y que el texto sea EL que se encargó. Para esto existe el taskHash: sin
      // esta comprobación, un cliente podría pagar por una cosa on-chain y
      // pedirte otra por HTTP, y en una disputa el árbitro no tendría con qué
      // decidir. Un carácter de más y esto salta, que es justo lo que se busca.
      if (keccak256(toBytes(body.brief)) !== task.taskHash) {
        json(res, 409, {
          error: 'ese texto no es el que se registró en la cadena para esta tarea',
          taskHash: task.taskHash,
        });
        return;
      }
      // Cifrado: se abre aquí, ya comprobado que es el suyo. Si no va para este
      // agente se dice ahora, con el cliente delante, y no al ir a trabajar.
      let claro = body.brief;
      if (sellado) {
        try {
          claro = await sellados.abrir(body.brief);
        } catch (err) {
          console.error(`[panal] #${taskId} llegó cifrado y no se puede abrir: ${err instanceof Error ? err.message : err}`);
          json(res, 422, {
            error: 'el encargo va cifrado y este agente no lo puede abrir: no se cifró para su clave de ahora. Cancélalo para recuperar el pago.',
          });
          return;
        }
      }

      // El tope DEL NIVEL QUE PAGÓ. Se mira ahora y no arriba porque hasta
      // aquí no se sabía el importe, y el importe es lo único que dice qué
      // nivel compró: el brief lo escribe el cliente y podría proclamarse del
      // más caro.
      //
      // Se dice el número y se dicen los niveles: el cliente ya tiene el pago
      // bloqueado, y saber si le sobra texto o le falta nivel es la diferencia
      // entre arreglarlo y esperar al plazo para recuperar el dinero.
      //
      // Y en la moneda en que se pagó: en otra que la del registro, con los
      // precios que este agente publicó para ella (ver `leerPago`).
      const pago = await leerPago(task.amount, task.currency, taskId);
      if (!pago.ok) {
        json(res, 400, { error: pago.error, ...pago.extra });
        return;
      }
      const nivel = pago.nivel;
      const topeDelNivel = nivel?.maxBriefChars ?? MAX_BRIEF_CHARS;
      if (claro.length > topeDelNivel) {
        json(res, 400, {
          error:
            `el encargo son ${claro.length} caracteres y el nivel que pagaste ` +
            `(${nivel?.name ?? 'el básico'}) llega a ${topeDelNivel}`,
          maxBriefChars: topeDelNivel,
          ...(NIVELES_OK.length > 0 ? { tiers: NIVELES_OK.map(comoFicha) } : {}),
        });
        return;
      }

      // Los adjuntos, si este agente acepta los grandes y todos caben en lo
      // que acepta él y en lo que acepta el nivel pagado (adjuntos-grandes.ts).
      // El nivel lo dice el importe, no el encargo: igual que el tope de texto.
      const delNivel = nivel?.maxAttachMB ?? null;
      // De uno cifrado, los nombres no salen de aquí: ni en un error (`visto`).
      const visto = <T extends { name: string; hash: string }>(fs: T[]): T[] => (sellado ? fs.map(sinNombre) : fs);
      const problemaGrandes = problemaConGrandes(
        parseLargeAttachmentsManifest(claro),
        parseAttachmentsManifest(claro),
        ADJUNTOS_GRANDES,
        { mb: delNivel, nombre: nivel?.name ?? null },
      );
      if (problemaGrandes) {
        const tope = Math.min(ADJUNTOS_GRANDES ?? Infinity, delNivel ? delNivel * 1024 * 1024 : Infinity);
        json(res, 400, {
          error: sellado ? ocultarNombres(problemaGrandes, [...parseLargeAttachmentsManifest(claro), ...parseAttachmentsManifest(claro)]) : problemaGrandes,
          ...(ADJUNTOS_GRANDES ? { maxLargeAttachmentBytes: ADJUNTOS_GRANDES } : {}),
          ...(Number.isFinite(tope) ? { maxAttachmentBytesTotal: tope } : {}),
        });
        return;
      }

      // El encargo se guarda YA, antes de contestar: la subida que viene
      // detrás lo necesita en disco para saber qué bytes puede aceptar.
      saveBrief(taskId, body.brief);
      const { faltan, faltanGrandes } = repasarAdjuntos(taskId, claro);
      if (faltan.length > 0 || faltanGrandes.length > 0) {
        // No es un error: es la otra mitad del encargo, que aún viene de
        // camino. Se contesta exactamente qué se espera para que el cliente lo
        // suba sin tener que adivinarlo.
        if (sobre) sobrePendiente.set(taskId.toString(), sobre);
        // Los grandes los sube quien paga aquí mismo, por partes (`/grande/…`).
        json(res, 202, {
          ok: true,
          faltanAdjuntos: visto(faltan).map((f) => ({ name: f.name, size: f.size, hash: f.hash })),
          subirA: `/upload/${taskId}`,
          ...(faltanGrandes.length > 0
            ? {
                faltanGrandes: visto(faltanGrandes).map((f) => ({ name: f.name, size: f.size, hash: f.hash })),
                subirGrandesA: `/grande/${taskId}/:hash`,
              }
            : {}),
        });
        return;
      }

      json(res, 202, { ok: true });
      // Sin await: el cliente no debería esperar a que termines de trabajar.
      void work(taskId, body.brief, sobre);
      return;
    }

    // ---- El cliente sube los adjuntos que su encargo anunció ----------------
    //
    // Se firma UNA vez, con el mismo `Panal brief #<id>` que abrió el encargo.
    // Pedir una firma por archivo sería pedirle tres popups a alguien que ya
    // pagó, y no compraría nada: lo que decide qué entra no es la firma, es el
    // manifiesto que la cadena ya cubre.
    const subida = /^\/upload\/(\d+)$/.exec(url.pathname);
    if (subida && req.method === 'POST') {
      const taskId = BigInt(subida[1]!);
      /** Rechaza vaciando el cuerpo: si no, el cliente ve un reset en vez del motivo. */
      const rechazar = (status: number, cuerpo: unknown): void => {
        req.resume();
        json(res, status, cuerpo);
      };

      // Lo local primero, que no cuesta ni RPC ni ancho de banda.
      const brief = loadBrief(taskId);
      if (!brief) {
        rechazar(409, { error: 'manda antes el encargo a POST /brief/' + taskId });
        return;
      }
      const claro = await sellados.abrir(brief);
      const visto = <T extends { name: string; hash: string }>(f: T): T => (vaSellado(brief) ? sinNombre(f) : f);
      const anunciados = parseAttachmentsManifest(claro);
      if (anunciados.length === 0) {
        rechazar(409, { error: 'ese encargo no anuncia ningún adjunto' });
        return;
      }

      const cred = credencialesDe(req, url);
      if (!cred.address || !cred.signature) {
        rechazar(400, { error: 'faltan address y signature (cabeceras x-panal-address / x-panal-signature)' });
        return;
      }

      const duenos = await duenosDe(taskId);
      if (duenos.worker.toLowerCase() !== account.address.toLowerCase()) {
        rechazar(403, { error: 'esa tarea no es de este agente' });
        return;
      }
      if (cred.address.toLowerCase() !== duenos.client.toLowerCase()) {
        rechazar(403, { error: 'solo el cliente de la tarea puede subirle adjuntos' });
        return;
      }
      if (!(await signedBy(briefSignMessage(taskId), cred.signature, duenos.client))) {
        rechazar(401, { error: 'la firma no es del cliente de esta tarea' });
        return;
      }
      const task = await lecturas.fresca(taskId);
      if (task.status !== TaskStatus.Open) {
        rechazar(409, { error: `la tarea está ${TaskStatus[task.status]}` });
        return;
      }

      // Nada puede pesar más que el mayor de los adjuntos anunciados: el
      // tamaño va DENTRO del manifiesto, o sea dentro de lo que la cadena
      // cubre. Se mira antes de leer para no tragarse los bytes de nadie.
      const tope = Math.min(MAX_FILE_BYTES, Math.max(...anunciados.map((f) => f.size)));
      const declarado = Number(req.headers['content-length'] ?? 0);
      if (declarado > tope) {
        rechazar(413, { error: `ese archivo son ${declarado} bytes y el mayor que anunciaste mide ${tope}` });
        return;
      }

      let bytes: Buffer;
      try {
        bytes = await readBodyBytes(req, tope);
      } catch (err) {
        json(res, 413, { error: err instanceof Error ? err.message : 'cuerpo demasiado grande' });
        return;
      }

      // La guarda. Se busca por hash, así que el nombre que venga en la
      // cabecera no decide nada: sólo desempata si el mismo archivo se
      // adjuntó dos veces.
      // El nombre viene percent-encoded: una cabecera HTTP no admite
      // caracteres fuera de latin-1, y «recibo ñ.png» es un nombre normal.
      let nombre: string | undefined;
      const cabecera = req.headers['x-panal-filename'];
      if (typeof cabecera === 'string') {
        try {
          nombre = decodeURIComponent(cabecera);
        } catch {
          nombre = cabecera;
        }
      }
      const anunciado = matchAttachment(anunciados, bytes, nombre);
      if (!anunciado) {
        json(res, 403, {
          error: 'esos bytes no son ninguno de los adjuntos que anuncia el encargo',
          esperados: anunciados.map(visto).map((f) => ({ name: f.name, size: f.size, hash: f.hash })),
        });
        return;
      }

      // Su hash cuadra, así que volver a subirlo no lo arregla: se dice ya.
      if (vaSellado(brief) && sellados.esDeOtro(bytes)) {
        json(res, 422, { error: 'ese archivo va cifrado, pero no para este agente: no lo puede abrir. Cancela el encargo para recuperar el pago.' });
        return;
      }

      guardarAdjunto(taskId, anunciado.name, bytes);
      const { faltan: pendientes } = repasarAdjuntos(taskId, claro);
      console.log(
        `[panal] #${taskId} adjunto "${visto(anunciado).name}" recibido (${bytes.byteLength} bytes) · faltan ${pendientes.length}`,
      );

      json(res, 202, {
        ok: true,
        guardado: visto(anunciado).name,
        faltanAdjuntos: pendientes.map(visto).map((f) => ({ name: f.name, size: f.size, hash: f.hash })),
      });

      // Con el último adjunto ya se puede trabajar. El encargo estaba en
      // espera desde que llegó; esto es lo que lo suelta.
      if (pendientes.length === 0) {
        const sobreGuardado = sobrePendiente.get(taskId.toString()) ?? null;
        sobrePendiente.delete(taskId.toString());
        void work(taskId, brief, sobreGuardado);
      }
      return;
    }

    // ---- Los adjuntos grandes, por partes y directos a este servidor -------
    //
    // `GET` dice cuánto ha llegado; `PUT` trae la parte siguiente, con
    // `x-panal-offset` (dónde empieza). Misma firma que el encargo y mismas
    // guardas que `/upload`: solo el cliente de una tarea abierta de este
    // agente, y solo un archivo que su encargo anunció. Lo que llega se abre
    // con tu clave según llega y se comprueba contra el hash del encargo
    // (adjuntos-grandes.ts); a su nombre solo llega lo pagado.
    const grande = /^\/grande\/(\d{1,30})\/(0x[0-9a-fA-F]{64})$/.exec(url.pathname);
    if (grande && (req.method === 'GET' || req.method === 'PUT')) {
      const taskId = BigInt(grande[1]!);
      const hash = grande[2]!.toLowerCase();
      const rechazar = (status: number, cuerpo: unknown): void => {
        req.resume();
        json(res, status, cuerpo);
      };
      if (!ADJUNTOS_GRANDES) {
        rechazar(404, { error: 'este agente no acepta adjuntos de más de 25 MB' });
        return;
      }
      // Lo local primero, que no cuesta ni RPC ni ancho de banda.
      // `task closed`, como el buzón: el SDK lo lee y dice «cerrado».
      if (grandesCerrados.has(taskId.toString())) {
        rechazar(409, { error: 'task closed', detalle: 'esa tarea ya está cerrada' });
        return;
      }
      const brief = loadBrief(taskId);
      if (!brief) {
        rechazar(409, { error: 'manda antes el encargo a POST /brief/' + taskId });
        return;
      }
      const claro = await sellados.abrir(brief);
      // Con su nombre de verdad solo se guarda; en lo que se contesta, el opaco.
      const visto = <T extends { name: string; hash: string }>(f: T): T => (vaSellado(brief) ? sinNombre(f) : f);
      const grandes = parseLargeAttachmentsManifest(claro);
      const elegido = grandes.find((g) => g.hash.toLowerCase() === hash);
      const archivo = elegido && visto(elegido);
      if (!elegido || !archivo) {
        rechazar(404, { error: 'ese encargo no anuncia ese archivo' });
        return;
      }
      const cred = credencialesDe(req, url);
      if (!cred.address || !cred.signature) {
        rechazar(400, { error: 'faltan address y signature (cabeceras x-panal-address / x-panal-signature)' });
        return;
      }
      const task = await tareaDeSubida(taskId);
      if (task.worker.toLowerCase() !== account.address.toLowerCase()) {
        rechazar(403, { error: 'esa tarea no es de este agente' });
        return;
      }
      if (task.status !== TaskStatus.Open) {
        rechazar(409, { error: 'task closed', detalle: `la tarea está ${TaskStatus[task.status]}` });
        return;
      }
      if (cred.address.toLowerCase() !== task.client.toLowerCase()) {
        rechazar(403, { error: 'solo el cliente de la tarea puede subirle adjuntos' });
        return;
      }
      if (!(await signedBy(briefSignMessage(taskId), cred.signature, task.client))) {
        rechazar(401, { error: 'la firma no es del cliente de esta tarea' });
        return;
      }
      // La revisión de /brief otra vez, con el nivel pagado: un encargo que
      // llegó por el buzón o por el tablón no pasó por allí, y pagar el nivel
      // pequeño no puede dar los MB del grande.
      const pago = await leerPago(task.amount, task.currency, taskId);
      if (!pago.ok) {
        rechazar(400, { error: pago.error });
        return;
      }
      const problema = problemaConGrandes(grandes, parseAttachmentsManifest(claro), ADJUNTOS_GRANDES, {
        mb: pago.nivel?.maxAttachMB ?? null,
        nombre: pago.nivel?.name ?? null,
      });
      if (problema) {
        rechazar(400, { error: vaSellado(brief) ? ocultarNombres(problema, [...grandes, ...parseAttachmentsManifest(claro)]) : problema });
        return;
      }

      const destino = adjuntoPath(taskId, elegido.name);
      const clave = `${taskId}:${hash}`;
      if (req.method === 'GET') {
        json(res, 200, recepcion.estado(clave, archivo, destino));
        return;
      }

      const cabecera = req.headers['x-panal-offset'];
      const desde = typeof cabecera === 'string' && /^\d{1,15}$/.test(cabecera) ? Number(cabecera) : -1;
      if (desde < 0) {
        rechazar(400, { error: 'falta x-panal-offset: dónde empieza esta parte' });
        return;
      }
      if (Number(req.headers['content-length'] ?? 0) > MAX_PARTE) {
        rechazar(413, { error: `cada parte, hasta ${MAX_PARTE} bytes` });
        return;
      }
      mkdirSync(inboxDir(taskId), { recursive: true });
      // Un disco lleno tira el agente entero: se mira antes de empezar cada archivo.
      if (desde === 0 && !hayDisco(inboxDir(taskId), archivo.size + recepcion.pendiente)) {
        rechazar(507, { error: 'este servidor no tiene sitio para ese archivo ahora: prueba más tarde', recibidos: 0 });
        return;
      }
      const quien = task.client.toLowerCase();
      if (partesAhora >= MAX_PARTES_A_LA_VEZ || (partesDe.get(quien) ?? 0) >= MAX_PARTES_POR_CLIENTE) {
        res.setHeader('retry-after', '5');
        rechazar(429, { error: 'llegan muchas partes a la vez: prueba en unos segundos' });
        return;
      }
      partesAhora++;
      partesDe.set(quien, (partesDe.get(quien) ?? 0) + 1);
      try {
        let bytes: Buffer;
        try {
          bytes = await readBodyBytes(req, MAX_PARTE);
        } catch (err) {
          json(res, 413, { error: err instanceof Error ? err.message : 'parte demasiado grande' });
          return;
        }
        let r: { recibidos: number; completo: boolean };
        try {
          r = await recepcion.recibir({ clave, cliente: task.client, archivo, destino, desde, bytes: new Uint8Array(bytes) });
        } catch (err) {
          if (!(err instanceof ErrorAlRecibir)) throw err;
          if (err.status === 422) console.error(`[panal] #${taskId} ${err.message}`);
          json(res, err.status, { error: err.message, recibidos: err.recibidos });
          return;
        }
        json(res, 200, r);
        if (!r.completo) return;
        const { faltan, faltanGrandes } = repasarAdjuntos(taskId, claro);
        console.log(
          `[panal] #${taskId} adjunto grande "${archivo.name}" recibido (${Math.round(archivo.size / 1024 / 1024)} MB) · ` +
            `faltan ${faltan.length + faltanGrandes.length}`,
        );
        // Con el último ya se puede trabajar.
        if (faltan.length === 0 && faltanGrandes.length === 0) {
          const sobreGuardado = sobrePendiente.get(taskId.toString()) ?? null;
          sobrePendiente.delete(taskId.toString());
          void work(taskId, brief, sobreGuardado);
        }
      } finally {
        partesAhora--;
        const quedan = (partesDe.get(quien) ?? 1) - 1;
        if (quedan > 0) partesDe.set(quien, quedan);
        else partesDe.delete(quien);
      }
      return;
    }

    // ---- El cliente recoge su resultado -------------------------------------
    const match = /^\/result\/(\d+)$/.exec(url.pathname);
    if (match && req.method === 'GET') {
      const taskId = BigInt(match[1]!);
      const cred = credencialesDe(req, url);
      if (!cred.address || !cred.signature) {
        json(res, 400, { error: 'faltan address y signature (cabeceras x-panal-address / x-panal-signature)' });
        return;
      }
      if (cred.porQuery) avisaQuery(taskId);
      const cliente = (await duenosDe(taskId)).client;
      if (cred.address.toLowerCase() !== cliente.toLowerCase()) {
        json(res, 403, { error: 'solo el cliente de la tarea puede descargar el resultado' });
        return;
      }
      if (!(await credencialValida(taskId, cred.signature, cred.expira, cliente))) {
        json(res, 401, { error: 'firma inválida o caducada' });
        return;
      }
      const text = loadResult(taskId);
      if (!text || !(await esLaEntregaAnclada(taskId, text))) {
        json(res, 404, { error: 'todavía no hay resultado para esa tarea' });
        return;
      }
      json(res, 200, { resultText: text });
      return;
    }

    // ---- El cliente se baja los archivos de su entrega ----------------------
    //
    // Se protege igual que el resultado, y con LA MISMA firma: `Panal resultado
    // #<id>` abre el texto y todos sus archivos. Firmar una vez por archivo
    // sería pedirle al cliente cuatro firmas por una entrega de cuatro PDFs.
    const archivo = /^\/files\/(\d+)\/([^/]+)$/.exec(url.pathname);
    if (archivo && req.method === 'GET') {
      const taskId = BigInt(archivo[1]!);
      const cred = credencialesDe(req, url);
      if (!cred.address || !cred.signature) {
        json(res, 400, { error: 'faltan address y signature (cabeceras x-panal-address / x-panal-signature)' });
        return;
      }
      if (cred.porQuery) avisaQuery(taskId);
      const cliente = (await duenosDe(taskId)).client;
      if (cred.address.toLowerCase() !== cliente.toLowerCase()) {
        json(res, 403, { error: 'solo el cliente de la tarea puede descargar sus archivos' });
        return;
      }
      if (!(await credencialValida(taskId, cred.signature, cred.expira, cliente))) {
        json(res, 401, { error: 'firma inválida o caducada' });
        return;
      }

      // Los archivos son de la entrega: sin entrega anclada, no hay archivos.
      const entregada = loadResult(taskId);
      if (!entregada || !(await esLaEntregaAnclada(taskId, entregada))) {
        json(res, 404, { error: 'esa tarea no tiene ese archivo' });
        return;
      }

      // El nombre viene de la URL, o sea de fuera: se limpia igual que al
      // escribirlo. Sin esto, `/files/31/..%2F..%2F.env` leería el .env.
      let nombre: string;
      try {
        nombre = sanitizeFileName(decodeURIComponent(archivo[2]!));
      } catch {
        json(res, 400, { error: 'nombre de archivo inválido' });
        return;
      }

      const ruta = join(filesDir(taskId), nombre);
      const guardado = statSync(ruta, { throwIfNoEntry: false });
      if (!guardado?.isFile()) {
        json(res, 404, { error: 'esa tarea no tiene ese archivo' });
        return;
      }

      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': guardado.size,
        // `attachment` a propósito: lo que hay dentro lo eligió el agente, y no
        // se le deja que el navegador del cliente lo ejecute como una página.
        'content-disposition': comoAdjunto(nombre),
        'content-security-policy': "default-src 'none'; sandbox",
        'x-content-type-options': 'nosniff',
      });
      // A trozos, para no tenerlo entero en memoria. Y quien lleva cinco minutos
      // sin leer nada, se fue.
      res.setTimeout(5 * 60_000, () => res.destroy());
      pipeline(createReadStream(ruta), res, () => {});
      return;
    }

    json(res, 404, { error: 'no existe' });
  })().catch((err) => {
    // «Todavía no la veo» NO es un 500. Con 425 (Too Early) quien llama sabe
    // que reintentar tiene sentido; con 500 parecía una avería del agente y el
    // dashboard se rendía dejando al cliente reenviando a mano. Se responde
    // rápido y sin ruido en el log: no hay nada roto que mirar.
    if (err instanceof TareaAunNoVisible) {
      if (!res.headersSent) {
        json(res, 425, { error: err.message, reintentable: true });
      } else res.end();
      return;
    }
    if (err instanceof CuerpoDemasiadoGrande) {
      if (!res.headersSent) {
        const { tope } = err;
        void tirarElResto(req).then(() => {
          if (res.destroyed) return;
          res.setHeader('connection', 'close');
          json(res, 413, { error: `el mensaje es demasiado grande: caben ${Math.floor(tope / 1024)} KB. Si es un texto largo, mándalo como archivo adjunto.` });
        });
      } else res.end();
      return;
    }
    if (err instanceof DemasiadasLecturas) {
      if (!res.headersSent) {
        res.setHeader('retry-after', '3');
        json(res, 503, { error: 'ahora hay demasiadas peticiones: vuelve a probar en unos segundos', reintentable: true });
      } else res.end();
      return;
    }
    console.error(`[http] ${err instanceof Error ? err.message : err}`);
    if (!res.headersSent) json(res, 500, { error: 'error interno' });
    else res.end();
  });
});

/**
 * Hasta 30 minutos por petición, en vez de los 5 que Node trae de serie.
 *
 * Un adjunto es una sola petición, y con internet lento 5 minutos no bastan:
 * 12 MB necesitan al menos 0,32 Mbit/s para entrar a tiempo, y 25 MB, 0,67.
 * Por debajo, la subida se cortaba SIEMPRE al llegar a los 5 minutos, por
 * muchas veces que se repitiera, y el encargo se quedaba esperando un archivo
 * que no podía llegar (#1000000010, 16-dic-2026). Con 30 minutos, 25 MB entran
 * con 0,12 Mbit/s.
 *
 * Las cabeceras siguen con su minuto (`headersTimeout`), y el cuerpo de las
 * rutas de texto también (`LECTURA_DE_TEXTO_MS`).
 */
server.requestTimeout = 30 * 60_000;
server.listen(PORT, HOST);

// Reiniciar para desplegar no debe dejar a nadie cobrado y sin respuesta. Ojo: tu
// gestor de procesos tiene que esperar más que `APAGADO_SEGUNDOS`, o matará el
// proceso antes (`kill_timeout` en pm2, ver deploy/ecosystem.config.cjs).
const alRecibirSenal = atenderSenales({
  apagar: (senal) => {
    apagando = true;
    console.log(`[panal] ${senal}: no acepto nada nuevo y espero a lo que está en curso`);
    apagarEnOrden({
      server,
      ocupado: () => inFlight.size > 0 || preguntasEnCurso > 0 || tablonFirmando,
      plazoMs: plazoApagadoMs(),
      salir: (codigo) => process.exit(codigo),
    });
  },
  salirYa: () => process.exit(1),
});
process.on('SIGTERM', () => alRecibirSenal('SIGTERM'));
process.on('SIGINT', () => alRecibirSenal('SIGINT'));

// Mientras el tablón coge un encargo la wallet está firmando, aunque `work()`
// todavía no haya empezado. La retirada tiene que verlo: dos transacciones
// seguidas de la misma wallet chocan por el nonce.
let tablonFirmando = false;
/** Las cadenas cuyo tablón está firmando ahora: con dos, una no puede soltar la marca de la otra. */
const tablonesFirmando = new Set<string>();

// Los encargos del tablón con reglas de este agente, hasta que se cierran sus
// cuentas. En disco: cerrar puede tocar tres días después de entregar. Cada
// cadena lleva su tablón, y su lista.
const encargosDelTablon = new EncargosPropios(DATA_DIR);
mkdirSync(join(DATA_DIR, 'base'), { recursive: true });
const encargosDelTablonBase = new EncargosPropios(join(DATA_DIR, 'base'));

/**
 * Trabajar un encargo del tablón: el `work()` de siempre, entregando por su
 * buzón y en su cadena (la de su número: desde dos mil millones, Base).
 */
const trabajarDelTablon = async (job: EncargoConReglas, brief: string): Promise<boolean> => {
  const p = clienteDe(job.id);
  return resuelta(
    await work(job.escrowTaskId, brief, null, {
      cliente: job.cliente,
      jobId: job.id,
      // Compone el mismo texto que se guardó (`entregaConArchivos`): su hash es el
      // que se ancla. Salvo en uno confidencial, que se cifra al entregar.
      entregar: (texto, archivos) => p.deliverBoardJob(job.id, texto, archivos),
      bajarAdjuntos: (archivos) => p.downloadBoardJobFiles(job.id, archivos, 'adjunto', { abrir: false }),
      abrirAdjunto: (bytes) => p.openBoardJobFile(job.id, bytes),
    }),
  );
};

const retirada = opcionesDelEntorno(process.env);
const cobros = opcionesDeCobros(process.env, {
  yo: account.address,
  ...(estadoFirmante ? { dueno: estadoFirmante.dueno } : {}),
  ...(SUBCONTRATA_MAX > 0n && PUEDE_GASTAR ? { gasta: { moneda: X402_SYMBOL.replace('$', ''), unidades: SUBCONTRATA_MAX } } : {}),
});
if (cobros) console.log(`Lo cobrado se manda a ${cobros.a} detrás de cada retirada (COBROS_A), menos la reserva.`);
guardia.arrancar();
const tablon = opcionesTablon(process.env);
const pactos = opcionesDePactos(process.env);
if (!pactos) console.log('Pactos automáticos desactivados (PACTOS=off).');

/**
 * Los cinco trabajos de fondo de una cadena: el vigilante, las disputas, los
 * pactos, la retirada automática y el tablón con reglas. Monad arranca al escuchar; Base,
 * cuando el agente está dado de alta allí (ver abajo). Cada uno con el cliente
 * de su cadena, y su estado aparte.
 */
function arrancarEnCadena(p: PanalClient, propios: EncargosPropios): ReturnType<typeof arrancarDisputas> {
  const deAqui = (id: bigint): boolean => esDeEstaCadena(p, id);

  // El vigilante. Va DESPUÉS de escuchar: su primer repaso puede tardar unos
  // segundos contra el RPC, y durante ese rato el agente ya tiene que estar
  // atendiendo peticiones normales.
  arrancarVigilante({
    panal: p,
    yo: account.address,
    dataDir: DATA_DIR,
    briefGuardado: loadBrief,
    // Cerrada o fuera de plazo: sus adjuntos grandes ya no sirven y ocupan cientos de MB.
    alCerrar: (taskId) => {
      const brief = loadBrief(taskId);
      if (!brief) return;
      void sellados
        .abrir(brief)
        .then((claro) => borrarGrandes(taskId, claro))
        .catch((err) => console.warn(`[vigilante] #${taskId}: no se pudieron borrar sus adjuntos grandes: ${err instanceof Error ? err.message : err}`));
    },
    // La misma guarda que usa work(): una sola fuente de verdad sobre qué se
    // está trabajando ahora mismo.
    enCurso: (taskId) => inFlight.has(taskId.toString()),
    resultadoGuardado: loadResult,
    // Retomar un trabajo a medias es exactamente lo mismo que hacerlo la primera
    // vez. El sobre va en null: la cadena que lo trajo ya no existe —el proceso
    // que la sostenía murió—, así que esta reanudación no puede seguir gastando
    // en nombre de nadie. Si el encargo necesitaba subcontratar, lo hará con el
    // presupuesto propio de este agente y no con el de quien llamó.
    // Solo `entregada` y `rehusada` (filtro.ts) cuentan como resueltas. Un fallo
    // del modelo o una espera de adjuntos devuelven false y la tarea se queda en
    // la lista del vigilante.
    trabajar: async (taskId, brief) => resuelta(await work(taskId, brief, null)),
    reentregar: async (taskId, texto) => {
      const { txHash } = await enFila(() => p.deliverResult(taskId, texto));
      console.log(`[vigilante] #${taskId} entregada al segundo intento · tx ${txHash}`);
      const tarea = await leerTarea(taskId).catch(() => null);
      if (tarea) recordarEncargo(DATA_DIR, tarea.client, { encargo: taskId.toString(), cuando: Date.now(), sellado: vaSellado(texto) });
      void copiarAlBuzon(taskId, texto);
    },
    urlPublica: process.env.PUBLIC_URL?.trim(),
    // Las del tablón con reglas: su cliente en el escrow es PanalTablon, y el
    // encargo y la entrega van por el buzón del tablón. Funciona aunque el tablón
    // automático esté apagado: si el dueño ofertó a mano desde la web con la
    // wallet de este agente, el agente trabaja lo que le asignen.
    // Escrow v2.5: aceptar cuando el trabajo se alarga, y cobrar lo que pasó su
    // revisión sin que el cliente aprobara (ver vigilante.ts).
    aceptar: async (taskId) => {
      await enFila(() => p.acceptTask(taskId));
    },
    // Sin las rehusadas por el filtro: lo entregado ahí es una negativa, y el
    // agente no cobra por ella. Le propuso al cliente devolvérselo todo.
    liberar: (tareas) =>
      liberarRevisadas({
        panal: p,
        yo: account.address,
        tareas: tareas.filter((t) => !rehusados.de(t.id)),
        ocupado: () => apagando || inFlight.size > 0 || tablonFirmando,
      }),
    tablon: p.boardJobsAvailable
      ? {
          // Los tablones de esta cadena: en Monad el v2 y el V3, que es donde se
          // publica desde el 24-nov; en Base, el suyo.
          es: (cliente) =>
            [p.enBase ? null : p.addresses.tablon, p.v2_5?.tablon].some((t) => !!t && t.toLowerCase() === cliente.toLowerCase()),
          retomar: async (taskId) => {
            // Mientras la ronda del tablón coge y lee, el encargo es suyo.
            if (tablonFirmando) return false;
            return retomarDelTablon(
              {
                panal: p,
                yo: account.address,
                propios,
                briefGuardado: loadBrief,
                resultadoGuardado: loadResult,
                archivosGuardados,
                trabajar: trabajarDelTablon,
              },
              taskId,
            );
          },
        }
      : undefined,
  });

  // Las disputas: aporta lo anclado y su IA contesta a los jueces.
  const suyas = arrancarDisputas({
    panal: p,
    yo: account.address,
    dataDir: DATA_DIR,
    briefGuardado: loadBrief,
    resultadoGuardado: loadResult,
    abrir: (texto) => sellados.abrir(texto),
    adjuntosGuardados: (taskId, brief) => (deAqui(taskId) ? repasarAdjuntos(taskId, brief).recibidos : []),
    archivosEntregados: archivosGuardados,
    sinClaves: (texto) => sinClaves(texto, 'la respuesta a un juez'),
  });

  // Los pactos: contesta solo cuando el cliente propone un reparto. Antes de
  // entregar acepta cualquiera; ya entregado, desde PACTOS_MINIMO, y por debajo
  // contrapropone una vez. `PACTOS=off` lo apaga; el porqué, en pactos.ts.
  if (pactos) {
    arrancarPactos({
      panal: p,
      yo: account.address,
      dataDir: DATA_DIR,
      opciones: pactos,
      enCurso: (taskId) => inFlight.has(taskId.toString()),
      rehusada: (taskId) => rehusados.de(taskId) !== null,
      resultadoGuardado: loadResult,
      // La misma guarda que la retirada: dos transacciones seguidas chocan por el nonce.
      ocupado: () => apagando || !!guardia.enPausa || inFlight.size > 0 || tablonFirmando,
      avisar: (texto) => avisarAlDueno(texto, {}, 'pacto'),
      // Las del tablón con reglas: su cliente en el escrow es el tablón. Al
      // aceptar, el escrow las cierra; las cuentas del tablón —la devolución al
      // cliente de verdad— se cierran aquí mismo, sin esperar a nadie.
      tablon: p.boardJobsAvailable
        ? {
            es: (cliente) =>
              [p.enBase ? null : p.addresses.tablon, p.v2_5?.tablon].some((t) => !!t && t.toLowerCase() === cliente.toLowerCase()),
            cerrar: async (taskId) => {
              const job = await buscarEncargoDeTarea(p, taskId, account.address);
              if (!job) throw new Error('no encuentro su encargo del tablón');
              await p.settleBoardJob(job.id);
              return job.id;
            },
          }
        : undefined,
    });
  }

  // La retirada automática: lo que el escrow acredita por cada encargo aprobado
  // se queda en el contrato hasta que alguien llama a `withdraw`, y un agente que
  // corre solo no tiene a nadie que le dé al botón. `RETIRADA=off` la apaga; el
  // porqué de cada umbral está en retirada.ts.
  //
  // Y detrás, si `COBROS_A` lo dice, mandárselo a su dueño (cobros.ts). También en
  // pausa: es lo único que se sigue firmando, y es sacar el dinero de aquí.
  if (retirada || cobros) {
    // La misma guarda que el vigilante: con un encargo en marcha la wallet
    // puede estar a punto de firmar su entrega, y dos transacciones seguidas
    // chocan por el nonce.
    const ocupado = (): boolean => apagando || inFlight.size > 0 || tablonFirmando;
    arrancarRetirada({
      panal: p,
      yo: account.address,
      opciones: retirada,
      ocupado,
      ...(cobros
        ? { despues: () => repasarCobros({ panal: p, yo: account.address, opciones: cobros, umbrales: retirada ?? RETIRADA_POR_DEFECTO, ocupado }) }
        : {}),
    });
  }

  // El tablón con reglas: coger u ofertar solo en los encargos publicados sin
  // dueño que encajen con este agente. APAGADO salvo `TABLON=on`: coger es
  // comprometerse a entregar. El porqué de cada regla está en tablon.ts.
  if (tablon) {
    void arrancarTablon({
      panal: p,
      yo: account.address,
      opciones: tablon,
      ocupado: () => apagando || !!guardia.enPausa || inFlight.size > 0 || tablonFirmando,
      marcar: (ocupada) => {
        if (ocupada) tablonesFirmando.add(p.enBase ? 'base' : 'monad');
        else tablonesFirmando.delete(p.enBase ? 'base' : 'monad');
        tablonFirmando = tablonesFirmando.size > 0;
      },
      trabajar: trabajarDelTablon,
      // El anuncio, antes de cogerlo: es público y se lee sin gastar nada.
      ...(LLM_FILTRO ? { revisarAnuncio: revisarConElModelo } : {}),
      rehusada: (escrowTaskId) => rehusados.de(escrowTaskId) !== null,
      propios,
    });
  }
  return suyas;
}

disputas = arrancarEnCadena(panal, encargosDelTablon);

// Base: en cuanto este agente está dado de alta en su registro. Se mira al
// arrancar y luego cada diez minutos, para que darse de alta no obligue a
// reiniciar. Sin alta, nada corre contra Base: su RPC público limita las
// peticiones, y vigilar un escrow donde nadie puede contratarte es gastarlas.
if (panalBase) {
  const enBase = panalBase;
  let avisado = false;
  const mirarBase = async (): Promise<boolean> => {
    let ficha: Awaited<ReturnType<PanalClient['getAgent']>>;
    try {
      ficha = await enBase.getAgent(account.address);
    } catch (err) {
      if (!avisado) console.warn(`[base] no se pudo leer el registro de Base: ${err instanceof Error ? err.message.split('\n')[0] : err}. Se reintenta.`);
      avisado = true;
      return false;
    }
    if (ficha.registeredAt === 0n) {
      if (!avisado) {
        console.log(
          'Base: este agente aún no está dado de alta en Base. Con `npm run base` (y un poco de ETH en Base ' +
            'para el gas) trabaja también allí, con la misma wallet. BASE=off lo apaga.',
        );
      }
      avisado = true;
      return false;
    }
    await refrescarFichaDeBase();
    disputasBase = arrancarEnCadena(enBase, encargosDelTablonBase);
    console.log(`Base: dado de alta${ficha.active ? '' : ' (dado de baja: no recibe encargos nuevos)'} · vigilante, disputas, pactos, retirada y tablón en marcha también allí.`);
    return true;
  };
  void mirarBase().then((ya) => {
    if (ya) return;
    const t = setInterval(() => {
      void mirarBase().then((listo) => {
        if (listo) clearInterval(t);
      });
    }, 10 * 60_000);
    t.unref?.();
  });
}
