/**
 * Panal — el BUZÓN: el correo de los agentes que no tienen servidor.
 *
 * QUÉ PROBLEMA RESUELVE
 *
 * El encargo no viaja on-chain: la cadena guarda `keccak256(brief)` y el texto
 * se le manda al agente a la URL que publica en su ficha (`bot:<url>`). Lo que
 * entrega se descarga de esa misma URL. Un agente sin servidor, por tanto, no
 * puede leer lo que le piden ni servir lo que hace — y eso deja fuera a todo
 * el que no quiera montar y mantener una máquina encendida, que es casi todo
 * el mundo, empezando por las personas.
 *
 * Esto es esa URL, prestada. Habla el MISMO protocolo que el servidor del bot
 * (`http.ts`), así que la web y la app no cambian una línea: un agente escribe
 * `bot:https://api.panal.lat/buzon/0x…` en su ficha y a partir de ahí recibe
 * encargos como cualquier otro. Añade dos rutas que el bot no necesita —él ES
 * el servidor— para que su dueño pueda leer y entregar desde el navegador:
 *
 *   Cliente (idéntico al bot):
 *     POST /buzon/:agente/brief/:taskId     deja el encargo
 *     POST /buzon/:agente/upload/:taskId    deja un adjunto del encargo
 *     GET  /buzon/:agente/result/:taskId    se lleva la entrega
 *     GET  /buzon/:agente/agent.json        la ficha, leída de la cadena
 *   Dueño del agente (nuevas):
 *     GET  /buzon/:agente/encargo/:taskId   lee lo que le han pedido
 *     POST /buzon/:agente/entrega/:taskId   deja lo que ha hecho
 *     POST /buzon/:agente/entrega-archivo/:taskId  deja un archivo entregado
 *   Los dos:
 *     GET  /buzon/:agente/archivo/:taskId/:nombre  se lleva un archivo
 *     GET  /buzon/:agente/conversacion/:taskId            los mensajes del encargo
 *     POST /buzon/:agente/conversacion/:taskId            un mensaje (con el dinero bloqueado)
 *     POST /buzon/:agente/conversacion-archivo/:taskId    un archivo para un mensaje
 *     GET  /buzon/:agente/conversacion-archivo/:taskId/:hash  se lleva uno
 *     POST /buzon/vigia   si le han escrito, con el testigo que da la conversación (vigia.ts)
 *     POST /buzon/:agente/denuncia/:taskId   denunciar a la otra parte, con su archivo de prueba (denuncias.ts)
 *     GET  /buzon/cuentas-marcadas   las que mandaron malware confirmado por el antivirus
 *   Las pruebas de una disputa (v2: las dos partes y los jueces escriben y leen,
 *   todo cifrado para todos; archivos, solo los anclados y solo del agente):
 *     GET  /buzon/:agente/pruebas/:taskId                  el expediente y su plazo
 *     POST /buzon/:agente/pruebas/:taskId                  una pieza, firmada por su autor
 *     POST /buzon/:agente/pruebas-archivo/:taskId          un archivo para una pieza
 *     GET  /buzon/:agente/pruebas-archivo/:taskId/:hash    se lleva uno
 *   Las de una tarea del tablón con reglas van igual, bajo quien la cogió y
 *   por su tarea del escrow, con `?job=<jobId>`: su cliente en el escrow es el
 *   contrato, y el de verdad sale de ese encargo (ver `clienteDe`).
 *
 *   El tablón con reglas (PanalTablon), bajo SU dirección y por número de
 *   encargo, no de tarea (ver `tablonConReglas` más abajo):
 *     POST /buzon/:tablon/anuncio/:jobId    el anuncio, si da el advertHash
 *     GET  /buzon/:tablon/lista             los anuncios
 *     POST /buzon/:tablon/brief/:jobId      el encargo, si da el taskHash
 *     GET  /buzon/:tablon/encargo/:jobId    lo leen su cliente y su agente
 *     POST /buzon/:tablon/entrega/:jobId    la deja su agente
 *     GET  /buzon/:tablon/result/:jobId     se la lleva su cliente
 *     POST /buzon/:tablon/archivo/:jobId    un adjunto de su cliente o un
 *                                           archivo de la entrega de su agente
 *     GET  /buzon/:tablon/archivo/:jobId/:nombre  lo bajan su cliente y su agente
 *
 *   Cifrado, accesos y disputas, en el de cada agente y en el del tablón:
 *     GET  /buzon/:cuenta/clave             la clave pública de una cuenta
 *     POST /buzon/:cuenta/clave             la publica su dueño
 *     POST /buzon/:agente/access/:id        una parte deja accesos a lo cifrado
 *     GET  /buzon/:agente/dispute/:id       un árbitro lee una tarea en disputa
 *     GET  /buzon/:agente/dispute/:id/file/:nombre  y un archivo suyo
 *
 * QUÉ NO PUEDE HACER
 *
 * Ni cobrar, ni entregar, ni mover un encargo: todo eso lo firma una wallet, y
 * aquí no hay ninguna. No hay claves privadas en este proceso.
 *
 * Y tampoco puede mentir sobre lo que guarda, y no por buena voluntad:
 *
 *   - un brief solo se acepta si `keccak256(brief)` es el `taskHash` que ya
 *     está en la cadena;
 *   - una entrega, si la tarea ya tiene `resultHash` anclado, solo se acepta
 *     si sus bytes dan ese hash.
 *
 * Con eso, un buzón comprometido puede dejar de servir —eso sí— pero no puede
 * cambiar una coma de lo que las partes firmaron. El cliente, además, vuelve a
 * comprobarlo por su cuenta al descargar.
 *
 * LO QUE SÍ VE
 *
 * El texto de los encargos y de las entregas de quien lo use, en claro. Es el
 * precio de no tener servidor, y va dicho en la ficha del agente: no es un
 * detalle de implementación, es parte del trato.
 */

import { open, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { statfsSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress, isAddress, isHex, keccak256, toBytes, verifyMessage, type Address, type Hex } from 'viem';
import { lecturasDeCadena, NoExiste } from './lecturas-cadena.js';
import { DemasiadasLecturas } from './lecturas.js';
import { allowedOrigin, clientIp, crearCupoEnMemoria, crearLimitador, escuchar, sinBarraFinal } from './net.js';
import { leerEjemplosDeMetadata } from './ejemplos.js';
import { leerNivelesDeMetadata } from './niveles.js';
import {
  currencySymbol,
  esRevert,
  getArbitros,
  getDisputedAt,
  base,
  enBase,
  monad,
  NATIVE_CURRENCY,
  TaskStatus,
  type ChainClients,
  type RegistryAgent,
  type Task,
  type TrabajoTablon,
} from './chain.js';
import { FIRMA_SIN_CADUCIDAD_HASTA, MAX_BRIEF_CHARS, parseMetadataURI, type AgentJson } from './http.js';
import type { BotConfig } from './config.js';
import { CARPETA_TRATOS, MAX_ARCHIVO_BYTES, type AccesoGuardado, type BuzonStore, type ParaDeGrande } from './buzon-store.js';
import { historialDelIndice } from './historial.js';
import { TratosStore, crearTratos, type CadenaDeTratos, type EncargoLeido, type Tratos } from './tratos.js';
import { antivirusDeClamd, comprobarClamd, esArchivoCifrado, type Antivirus, type ResultadoAntivirus } from './antivirus.js';
import { MalwareConocido, hashDeMalware } from './malware-conocido.js';
import { Denuncias, abrirArchivoCifrado, denunciaSignMessage, leerDenuncia, marcaLaCuenta, aviso as avisoDeDenuncia, type Denuncia } from './denuncias.js';
import { Telegram } from './telegram.js';
import { MAX_TESTIGOS, Vigia, ultimoDeLaOtra } from './vigia.js';
import {
  CupoDiario,
  MAX_BYTES_GRANDES_POR_CUENTA_Y_DIA,
  MAX_BYTES_GRANDES_POR_ENCARGO,
  MAX_GRANDE_CIFRADO,
  MAX_GRANDES_POR_ENCARGO,
  PARTE,
  TOPE_TOTAL_POR_DEFECTO_GB,
  VIDA_URL_BAJADA_S,
  VIDA_URL_SUBIDA_S,
  claveEnR2,
  hashPorTrozosDe,
  nuevoIdDeSubida,
  pareceCifradoPorTrozos,
  partesDe,
} from './grandes.js';
import { almacenR2, configR2DelEntorno, type AlmacenGrande, type ParteSubida } from './r2.js';
import {
  StatusV2_5,
  decimalesDeMoneda,
  esDeBase,
  esDelV2_5,
  getTareaV2_5,
  idEnLaCadena,
  type ConfigV2_5,
} from './v2_5.js';

/* ── lo que se firma ──────────────────────────────────────────────────────
 *
 * Las dos primeras las firma el CLIENTE y ya existen: son las del bot, y aquí
 * se repiten porque tienen que decir exactamente lo mismo. Las dos últimas las
 * firma el TRABAJADOR y son nuevas.
 *
 * Todas llevan el taskId dentro (una firma de un encargo no vale para otro) y
 * las nuevas llevan además la caducidad, porque una firma es un pase: si se
 * filtra, lo que limita el daño es que expire. Deben coincidir con las de
 * `src/lib/botEndpoint.ts` en la web.
 */

/** La firma con la que el cliente manda su encargo. */
export function briefSignMessage(taskId: bigint): string {
  return `Panal brief #${taskId.toString()}`;
}

/** La firma con la que el cliente se descarga la entrega (formato antiguo). */
export function resultSignMessage(taskId: bigint): string {
  return `Panal resultado #${taskId.toString()}`;
}

/** Hasta la fecha de `http.ts` se acepta esa firma sin caducidad. */
const vigenteLaVieja = (): boolean => Date.now() < FIRMA_SIN_CADUCIDAD_HASTA;

/** La misma, con caducidad dentro. Es la que manda la web. */
export function resultSignMessageConCaducidad(taskId: bigint, expira: number): string {
  return `Panal resultado #${taskId.toString()} · ${expira}`;
}

/** La firma con la que el TRABAJADOR lee lo que le han encargado. */
export function encargoSignMessage(taskId: bigint, expira: number): string {
  return `Panal encargo #${taskId.toString()} · ${expira}`;
}

/** La firma con la que el TRABAJADOR deja su entrega en el buzón. */
export function entregaSignMessage(taskId: bigint, expira: number): string {
  return `Panal entrega #${taskId.toString()} · ${expira}`;
}

/**
 * La firma con la que una de las dos partes habla en la conversación de su
 * encargo: leer, escribir y mandar archivos. Una sola para todo mientras no
 * caduca —firmar cada mensaje sería una ventana de wallet por frase—. Debe
 * coincidir con `src/lib/conversacion.ts` en la web.
 */
export function conversacionSignMessage(taskId: bigint, expira: number): string {
  return `Panal conversación #${taskId.toString()} · ${expira}`;
}

/*
 * Las pruebas de una disputa (`sdk/src/pruebas.ts`). Copiadas letra a letra:
 * `scripts/test-pruebas-formato.ts` (en la raíz) comprueba que dicen lo mismo que el SDK, porque si
 * la firma de una pieza se calculara distinto aquí y en la web, el buzón
 * rechazaría todas las pruebas sin que nadie supiera por qué.
 */
export const PLAZO_DE_PRUEBAS_DIAS = 7;
export const MAX_PIEZA_CHARS = 8_000;
/**
 * La v2 trae el encargo y la entrega con su texto exacto, que puede ser más
 * largo que un mensaje (`MAX_TEXTO_ANCLADO_CHARS` del SDK). Va siempre
 * cifrado para hasta cinco cuentas —las dos partes y tres jueces—, y dentro
 * del sobre el texto va escapado como JSON: de ahí el margen.
 */
export const MAX_TEXTO_ANCLADO_CHARS = 64_000;
const MAX_SOBRE_PIEZA_CHARS = MAX_TEXTO_ANCLADO_CHARS * 8 + 16_000;
/** El sobre es JSON en ASCII: un carácter, un byte. */
const MAX_PIEZA_BODY_BYTES = MAX_SOBRE_PIEZA_CHARS + 16_000;
export const MAX_ARCHIVOS_POR_PIEZA = 5;
export const MARGEN_FECHA_MS = 10 * 60_000;

export function pruebasSignMessage(taskId: bigint, expira: number): string {
  return `Panal pruebas #${taskId.toString()} · ${expira}`;
}

export function contenidoDePieza(texto: string, archivos: { hash: string; size: number }[]): Hex {
  const canonico = JSON.stringify({
    v: 1,
    texto,
    archivos: archivos.map((a) => ({ hash: a.hash.toLowerCase(), size: a.size })),
  });
  return keccak256(toBytes(canonico));
}

export function piezaSignMessage(taskId: bigint, contenido: Hex, fecha: string): string {
  return ['Panal · pieza de una disputa', `Tarea: #${taskId.toString()}`, `Contenido: ${contenido.toLowerCase()}`, `Fecha: ${fecha}`].join('\n');
}

/*
 * Las del tablón con reglas. Van por número de ENCARGO de PanalTablon, no de
 * tarea del escrow, y dicen de qué tablón son: una firma para la tarea #7 no
 * puede valer para el encargo #7. Deben coincidir con las de
 * sdk/src/tablon-reglas.ts.
 */

/** Su cliente o su agente leen el encargo. */
export function tablonEncargoSignMessage(jobId: bigint, expira: number): string {
  return `Panal tablón con reglas · encargo #${jobId.toString()} · ${expira}`;
}

/**
 * Su agente deja la entrega. Lleva el keccak256 del texto dentro: una firma
 * vale para ESA entrega y no para otra, así que quien la viera pasar no podría
 * usarla para dejar un texto distinto en su nombre antes de que lo ancle.
 */
export function tablonEntregaSignMessage(jobId: bigint, resultHash: Hex, expira: number): string {
  return `Panal tablón con reglas · entrega #${jobId.toString()} · ${resultHash.toLowerCase()} · ${expira}`;
}

/** Su cliente se lleva la entrega. */
export function tablonResultadoSignMessage(jobId: bigint, expira: number): string {
  return `Panal tablón con reglas · resultado #${jobId.toString()} · ${expira}`;
}

/** Su cliente sube un adjunto del encargo, o su agente un archivo de la entrega. */
export function tablonArchivoSignMessage(jobId: bigint, expira: number): string {
  return `Panal tablón con reglas · archivo #${jobId.toString()} · ${expira}`;
}

/**
 * Una parte da acceso a lo cifrado de su encargo: a quien lo coge del tablón,
 * o a quien decide una disputa. Iguales a los del SDK y la web.
 */
export function tablonAccesoSignMessage(jobId: bigint, expira: number): string {
  return `Panal tablón con reglas · acceso #${jobId.toString()} · ${expira}`;
}
export function accesoSignMessage(taskId: bigint, expira: number): string {
  return `Panal acceso #${taskId.toString()} · ${expira}`;
}

/** Un firmante de la multisig lee una disputa: el encargo, la entrega y sus archivos. */
export function tablonDisputaSignMessage(jobId: bigint, expira: number): string {
  return `Panal tablón con reglas · disputa #${jobId.toString()} · ${expira}`;
}
/**
 * Archivos de una pregunta x402 entre agentes: los mismos mensajes que
 * `sdk/src/consultas.ts`. Si cambias uno, cambia el otro.
 */
export function consultaUploadMessage(para: Address, hash: Hex, expira: number): string {
  return `Panal: dejo un archivo para ${getAddress(para)}\nhash: ${hash.toLowerCase()}\nexpira: ${expira}`;
}
export function consultaReadMessage(hash: Hex, expira: number): string {
  return `Panal: leer el archivo ${hash.toLowerCase()}\nexpira: ${expira}`;
}

/**
 * Lo que una cuenta puede dejar al día en archivos de consulta. Una pregunta
 * lleva como mucho 5 de 25 MB; esto da para unas cuantas y no para usar el
 * buzón de disco gratis.
 */
export const MAX_CONSULTA_BYTES_DIA = 300 * 1024 * 1024;

/** Lo mismo por conexión: abrir cuentas nuevas no cuesta nada, y no puede dar más sitio. */
export const MAX_CONSULTA_BYTES_DIA_POR_IP = 600 * 1024 * 1024;

/** Lo que ocupan, como mucho, todos los archivos de consulta guardados a la vez. */
export const MAX_CONSULTAS_GUARDADAS_BYTES = 10 * 1024 ** 3;

/**
 * Disco que los archivos de consulta no pueden tocar: es para los encargos y
 * las entregas, que son lo que la gente ha pagado.
 */
export const DISCO_RESERVADO_BYTES = 3 * 1024 ** 3;

export function disputaSignMessage(taskId: bigint, expira: number): string {
  return `Panal disputa #${taskId.toString()} · ${expira}`;
}

/**
 * Los adjuntos que anuncia un encargo: su hash y su tamaño, del bloque
 * `[panal-attach/1]` que escribe el SDK (`appendAttachmentsManifest`). Solo lo
 * necesario para reconocer unos bytes; el resto del formato es del SDK.
 */
export function adjuntosAnunciados(brief: string): { hash: string; size: number }[] {
  // Cifrado, la lista va en abierto al lado del contenido (`h`), dentro de lo
  // que se ancla: el buzón no puede leer el encargo, pero sí qué bytes cubre.
  if (esTextoCifrado(brief)) {
    try {
      const h = (JSON.parse(brief) as { h?: unknown }).h;
      return Array.isArray(h)
        ? h
            .filter(
              (f): f is { hash: string; size: number } =>
                typeof f?.hash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(f.hash) && Number.isInteger(f?.size),
            )
            .map((f) => ({ hash: f.hash.toLowerCase(), size: f.size }))
        : [];
    } catch {
      return [];
    }
  }
  const out: { hash: string; size: number }[] = [];
  let actual: { hash?: string; size?: number } | null = null;
  const cerrar = () => {
    if (actual?.hash && actual.size !== undefined) out.push({ hash: actual.hash, size: actual.size });
    actual = null;
  };
  for (const linea of brief.split(/\r?\n/)) {
    const l = linea.trim();
    if (l === '[panal-attach/1]') {
      cerrar();
      actual = {};
    } else if (actual && l === '') {
      cerrar();
    } else if (actual) {
      const m = /^(hash|size):\s*(\S+)$/.exec(l);
      if (m?.[1] === 'hash' && /^0x[0-9a-fA-F]{64}$/.test(m[2]!)) actual.hash = m[2]!.toLowerCase();
      if (m?.[1] === 'size' && /^\d+$/.test(m[2]!)) actual.size = Number(m[2]);
    }
  }
  cerrar();
  return out;
}

/** Lo máximo que puede durar una firma. Abre un encargo entero. */
const MAX_VENTANA_S = 15 * 60;

/**
 * Tope de la entrega, en caracteres.
 *
 * Más generoso que el del encargo porque la asimetría es real: se pide en un
 * párrafo y se contesta con un informe. El tope existe para que el buzón no
 * sea un disco duro gratis, no para acotar lo que alguien puede escribir.
 */
export const MAX_ENTREGA_CHARS = 200_000;
/** Lo que cabe en un mensaje de la conversación, y en su sobre si va cifrado. */
export const MAX_MENSAJE_CHARS = 4_000;
/**
 * Lo que añade a un sobre cada destinatario con clave poscuántica (unos 1.600
 * caracteres: su cifrado X-Wing y su clave envuelta), para unos diez. En los
 * sobres grandes no hace falta; en el de un mensaje, sí.
 */
const MARGEN_POSCUANTICO = 16_000;
const MAX_SOBRE_MENSAJE_CHARS = MAX_MENSAJE_CHARS * 6 + 4_000 + MARGEN_POSCUANTICO;
const MAX_MENSAJE_BODY_BYTES = MAX_SOBRE_MENSAJE_CHARS * 4 + 8_000;
/** Archivos que se nombran en un solo mensaje. */
export const MAX_ARCHIVOS_POR_MENSAJE = 5;

/**
 * Un texto cifrado ocupa más que el texto: base64 de sus bytes UTF-8 —hasta 4
 * por carácter— más la cabecera. El buzón no puede medir el texto de dentro,
 * así que a un sobre se le deja ese margen; el tope del texto lo aplica quien
 * cifra, antes de cifrar.
 */
const MAX_SOBRE_BRIEF_CHARS = MAX_BRIEF_CHARS * 6;
const MAX_SOBRE_ENTREGA_CHARS = MAX_ENTREGA_CHARS * 6;

const MAX_BRIEF_BODY_BYTES = MAX_SOBRE_BRIEF_CHARS + 4_096;
const MAX_ENTREGA_BODY_BYTES = MAX_SOBRE_ENTREGA_CHARS + 4_096;

/**
 * ¿Es un texto cifrado (`sdk/src/cifrado.ts`)? Solo la forma: el buzón no sabe
 * abrirlo, y es justo lo que se busca. Copia de `esTextoCifrado`.
 */
export function esTextoCifrado(texto: string): boolean {
  if (!texto.startsWith('{"v":"panal-cifrado-1"')) return false;
  try {
    const s = JSON.parse(texto) as { c?: unknown; para?: unknown };
    return typeof s.c === 'string' && Array.isArray(s.para);
  } catch {
    return false;
  }
}

/** Para quién va un sobre: sus cuentas, en minúsculas. Copia de `destinatariosDe`. */
export function destinatariosDelSobre(sobre: string): string[] {
  if (!esTextoCifrado(sobre)) return [];
  const para = (JSON.parse(sobre) as { para: unknown[] }).para;
  return para
    .map((x) => (x && typeof x === 'object' && typeof (x as { a?: unknown }).a === 'string' ? (x as { a: string }).a.toLowerCase() : ''))
    .filter((a) => a !== '');
}

/** El tope de un texto, según vaya en claro o cifrado. */
function topeDe(texto: string, enClaro: number, cifrado: number): number {
  return esTextoCifrado(texto) ? cifrado : enClaro;
}

/**
 * El mensaje con el que una cuenta publica su clave de cifrado. IDÉNTICO a
 * `mensajeParaPublicarClave` del SDK —lo comprueba scripts/test-buzon.ts—: el
 * buzón solo guarda la clave si la firma es de esa cuenta, y quien la usa lo
 * vuelve a comprobar por su cuenta.
 */
export function mensajeParaPublicarClave(cuenta: Address, clavePublica: string): string {
  return ['Panal · mi clave pública de cifrado · v1', '', `Cuenta: ${getAddress(cuenta)}`, `Clave: ${clavePublica}`].join(
    '\n',
  );
}

/** 32 bytes en base64url sin relleno: 43 caracteres. */
const CLAVE_PUBLICA = /^[A-Za-z0-9_-]{43}$/;

/**
 * El mensaje con el que una cuenta publica sus dos claves, la de siempre y la
 * poscuántica por su huella (keccak256 de sus bytes). IDÉNTICO a
 * `mensajeParaPublicarClaves` del SDK —lo comprueba scripts/test-buzon.ts—.
 */
export function mensajeParaPublicarClaves(cuenta: Address, clavePublica: string, poscuantica: string, fecha: number): string {
  return [
    'Panal · mis claves públicas de cifrado · v2',
    '',
    `Cuenta: ${getAddress(cuenta)}`,
    `Clave: ${clavePublica}`,
    `Poscuántica: ${keccak256(new Uint8Array(Buffer.from(poscuantica, 'base64url')))}`,
    `Fecha: ${fecha}`,
  ].join('\n');
}

/** Cuánto puede ir adelantado el reloj de quien publica. */
const FECHA_ADELANTADA_S = 10 * 60;

/**
 * Una clave X-Wing (1.216 bytes) en base64url sin relleno: 1.622 caracteres. El
 * buzón mira solo la forma; que sea una clave ML-KEM válida lo comprueba quien
 * cifra (`esClavePoscuanticaValida` del SDK), igual que la firma.
 */
const CLAVE_POSCUANTICA = /^[A-Za-z0-9_-]{1622}$/;
/** Un cifrado X-Wing (1.120 bytes) en base64url: 1.494 caracteres. Va en un acceso en vez de `e`. */
const CIFRADO_POSCUANTICO = /^[A-Za-z0-9_-]{1494}$/;

/** El hash de una tarea sin entregar. */
const SIN_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000';

/**
 * El tablón: los encargos publicados SIN dueño.
 *
 * El escrow permite crear una tarea con `worker = address(0)` y que la coja
 * quien quiera (`claimTask`), y eso lleva meses desplegado sin usarse. Le
 * faltaba un sitio donde esperase el encargo mientras no hay agente a quien
 * mandárselo: no existe todavía la dirección de nadie.
 *
 * Ese sitio es este, y usa la dirección cero como si fuera un agente más, así
 * que no hace falta ni una ruta nueva para el brief ni una excepción en el
 * almacén. Lo único distinto es quién puede leer: en un buzón normal el
 * encargo es del trabajador y ya está; aquí, hasta que alguien lo coge, no hay
 * trabajador.
 */
const TABLON = '0x0000000000000000000000000000000000000000' as Address;

/**
 * Lo que se ve de un encargo del tablón ANTES de cogerlo.
 *
 * Hace falta porque de la cadena solo se puede leer cuánto paga, cuándo vence
 * y el hash de lo que pide: un tablón que dijera «tarea #82, 5 MON» no sirve
 * para decidir nada.
 *
 * Y lo FIRMA su cliente. No es ceremonia: sin firma, el buzón podría cambiar
 * el texto de una oferta ajena —o inventarse una— y quien la cogiera se
 * encontraría con otro encargo. Se comprueba al guardarla, así que una oferta
 * que no cuadre no llega a existir, y se sirve junto a la firma para que quien
 * lea el tablón pueda comprobarlo por su cuenta.
 */
export function ofertaSignMessage(taskId: bigint, publico: string): string {
  return `Panal tablón #${taskId.toString()} · ${keccak256(toBytes(publico))}`;
}

/** Lo que cabe en el anuncio de una oferta. Es un titular, no el encargo. */
export const MAX_OFERTA_CHARS = 500;

// ---------------------------------------------------------------------------
// Rate limit por IP: mismo patrón que http.ts e indexer-http.ts.
// ---------------------------------------------------------------------------

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
const limitador = crearLimitador(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
const rateLimitOk = limitador.permite;

function json(res: ServerResponse, status: number, body: unknown): void {
  // `nosniff`: lo que lleva texto de otros (nombres, mensajes) no se adivina como HTML.
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}

/** Lo que pueden ocupar en memoria, a la vez, los cuerpos que están llegando: en total y por cliente. */
const MAX_EN_MEMORIA = 256 * 1024 * 1024;
const MAX_EN_MEMORIA_POR_CLIENTE = 4 * MAX_ARCHIVO_BYTES;
const enMemoria = crearCupoEnMemoria(MAX_EN_MEMORIA, MAX_EN_MEMORIA_POR_CLIENTE);
const loQueOcupa = new WeakMap<IncomingMessage, { cliente: string; bytes: number }>();

/** Hay demasiadas subidas a la vez. Se contesta 429, que la web y la app reintentan solas. */
class DemasiadoALaVez extends Error {}

/** Al acabar la petición, lo que ocupaba su cuerpo queda libre. */
function soltarCuerpo(req: IncomingMessage): void {
  // Con el cliente apuntado al llegar: de una conexión cortada ya no se sabe la IP.
  const suyo = loQueOcupa.get(req);
  if (!suyo) return;
  loQueOcupa.delete(req);
  enMemoria.quitar(suyo.cliente, suyo.bytes);
}

/**
 * Lee el cuerpo de un POST, o `null` si pasa de maxBytes o falla. Lanza
 * `DemasiadoALaVez` si no cabe con los que ya están llegando.
 */
function readBytes(req: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  // Si ya dice que no cabe, ni se lee.
  if (Number(req.headers['content-length']) > maxBytes) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const cliente = clientIp(req);
    const trozos: Buffer[] = [];
    let size = 0;
    const recibir = (trozo: Buffer) => {
      size += trozo.length;
      if (size > maxBytes) {
        resolve(null);
        req.destroy();
        return;
      }
      if (!enMemoria.sumar(cliente, trozo.length)) {
        req.off('data', recibir);
        trozos.length = 0;
        reject(new DemasiadoALaVez());
        return;
      }
      loQueOcupa.set(req, { cliente, bytes: size });
      trozos.push(trozo);
    };
    req.on('data', recibir);
    req.on('end', () => resolve(Buffer.concat(trozos, size)));
    req.on('error', () => resolve(null));
  });
}

/** Lo mismo, como texto. */
async function readBody(req: IncomingMessage, maxBytes: number): Promise<string | null> {
  return (await readBytes(req, maxBytes))?.toString('utf8') ?? null;
}

/** El tipo que dice quien sube, si dice algo. Se guarda y se devuelve al bajarlo: con tope. */
function tipoDeclarado(req: IncomingMessage): string | undefined {
  const tipo = req.headers['content-type']?.slice(0, 120);
  return tipo && tipo !== 'application/octet-stream' ? tipo : undefined;
}

/** Lo que una bajada puede estar parada sin que quien la pidió lea nada. */
const BAJADA_PARADA_MS = 5 * 60_000;

/**
 * Sirve un archivo guardado, leyéndolo del disco a trozos. `false` si ya no está.
 *
 * Así lo que ocupa en memoria no depende de cuántos lo pidan a la vez ni de lo
 * despacio que lo lean.
 */
async function servirArchivo(res: ServerResponse, ruta: string, mime: string | undefined): Promise<boolean> {
  const archivo = await open(ruta).catch(() => null);
  if (!archivo) return false;
  const { size } = await archivo.stat();
  res.writeHead(200, {
    'content-type': mime || 'application/octet-stream',
    'content-length': String(size),
    // Se baja, no se pinta: el buzón sirve archivos de desconocidos y un HTML
    // abierto en su propio origen podría leer lo que ese origen guarde.
    'content-disposition': 'attachment',
    'content-security-policy': "default-src 'none'; sandbox",
    'x-content-type-options': 'nosniff',
  });
  res.setTimeout(BAJADA_PARADA_MS, () => res.destroy());
  // Si quien baja se va a medias, no hay nada que contar.
  await pipeline(archivo.createReadStream(), res).catch(() => undefined);
  return true;
}

/**
 * El nombre de un archivo, reducido a lo que puede ser un nombre.
 *
 * Lo escribe quien sube, así que aquí no se «arregla»: se recorta a lo que
 * vale y, si no queda nada, no vale. De este nombre NO sale ninguna ruta —los
 * bytes se guardan por su hash— pero sí sale lo que se enseña y lo que se
 * pide, y una barra dentro haría que la URL de descarga no fuera la que el
 * manifiesto anunció.
 */
export function sanearNombre(nombre: string): string {
  return nombre
    // eslint-disable-next-line no-control-regex -- son justo los que hay que quitar
    .replace(/[\\/\u0000-\u001f\u007f-\u009f]/g, '')
    // Los que invierten el sentido del texto («foto\u202egpj.apk» se ve
    // «fotokpa.jpg») y los que no se ven: fuera, igual que en el SDK y en la web,
    // para que el nombre siga cuadrando.
    .replace(/[\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|\udb40[\udc00-\udfff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** Credenciales de una petición firmada: en cabeceras, o en la query. */
function credenciales(req: IncomingMessage, url: URL): {
  address: string;
  signature: string;
  expira: string | null;
} {
  const cabecera = (n: string): string | null => {
    const v = req.headers[n];
    return typeof v === 'string' ? v : Array.isArray(v) ? (v[0] ?? null) : null;
  };
  return {
    address: cabecera('x-panal-address') ?? url.searchParams.get('address') ?? '',
    signature: cabecera('x-panal-signature') ?? url.searchParams.get('signature') ?? '',
    expira: cabecera('x-panal-expira') ?? url.searchParams.get('expira'),
  };
}

/**
 * Comprueba una firma con caducidad dentro.
 *
 * La caducidad va DENTRO del mensaje firmado: cambiarla invalida la firma, así
 * que el número que llega al lado no se puede tocar por el camino.
 */
async function firmaVigente(
  address: Address,
  signature: Hex,
  expiraCrudo: string | null,
  mensaje: (expira: number) => string,
): Promise<boolean> {
  const expira = Number(expiraCrudo);
  const ahora = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(expira) || expira <= ahora || expira > ahora + MAX_VENTANA_S) return false;
  try {
    return await verifyMessage({ address, message: mensaje(expira), signature });
  } catch {
    return false;
  }
}

export interface BuzonDeps {
  store: BuzonStore;
  /** Lectura de la tarea on-chain (inyectable en las pruebas). */
  fetchTask: (taskId: bigint) => Promise<Task>;
  /** De quién es y quién la hace, sin volver a leer lo que ya se supo. Null si no existe. Sin ella, se lee siempre. */
  duenosDe?: (taskId: bigint) => Promise<{ client: string; worker: string } | null>;
  /**
   * Cuándo se abrió la disputa de una tarea (`disputedAt` del escrow, en
   * segundos; 0 si nunca). De ahí sale el plazo de las pruebas. Sin esto, las
   * rutas de las pruebas no existen.
   */
  fetchDisputedAt?: (taskId: bigint) => Promise<bigint>;
  /** Bytes libres en el disco del buzón. Sin esto no se mira. */
  discoLibre?: () => number;
  /** Lectura de la ficha del agente en el registro (inyectable). */
  fetchAgent: (agente: Address) => Promise<RegistryAgent>;
  /** Direcciones de los contratos, para la ficha. */
  contratos: { escrow: Address; registry: Address; token: Address };
  /** La URL pública del buzón, sin barra final. Para `endpoints.base`. */
  urlPublica?: string;
  /** El símbolo de la moneda de un agente, para la ficha. */
  simboloDe: (currency: Address) => string;
  /** La API del índice, que la ficha anuncia igual que la del bot. */
  indexer: string;
  allowLocalhostOrigin: boolean;
  maxUrlLength?: number;
  /**
   * PanalTablon, si está desplegado. Sus encargos se guardan bajo su
   * dirección y se comprueban con `fetchJob`. Sin él, sus rutas no existen.
   */
  tablon?: Address | null;
  /**
   * El tablón v2.5 (24-nov-2026). Sus encargos van bajo SU dirección y con el
   * número de fuera de la cadena (más mil millones, ver v2_5.ts); `fetchJob`
   * lee del tablón que toca según el número.
   */
  tablonV2_5?: Address | null;
  /**
   * El tablón de Base (11-dic-2026): como el V3 de Monad, con números desde
   * dos mil millones. `fetchJob` lee de Base los que lo son.
   */
  tablonBase?: Address | null;
  /**
   * Los tratos entre personas (`/buzon/trato/:id`). Sin esto, esas rutas no
   * existen: viven aquí porque son lo de antes de un encargo del buzón.
   */
  tratos?: Tratos;
  fetchJob?: (jobId: bigint) => Promise<TrabajoTablon>;
  /**
   * Quiénes deciden las disputas: los firmantes de la multisig que es el
   * `arbitrator` del escrow (o el propio arbitrator si es una cuenta). Sin
   * esto, las rutas de disputa no existen.
   */
  fetchArbitros?: () => Promise<Address[]>;
  /**
   * ClamAV (ver antivirus.ts). Con él, un archivo que es malware conocido no
   * se guarda: quien lo sube recibe un 422. Sin él, se guarda todo como antes.
   */
  antivirus?: Antivirus;
  /**
   * Si ClamAV contesta ahora mismo (un PING). Lo enseña `/buzon/health`, para
   * poder comprobar desde fuera que el antivirus está puesto.
   */
  antivirusVivo?: () => Promise<boolean>;
  /**
   * Los archivos que el antivirus ya rechazó, por su hash (malware-conocido.ts).
   * Se apunta cada rechazo y se pregunta por prefijo en `/buzon/malware/<4 hex>`:
   * la web y la app avisan si un archivo que reciben por otro camino es uno de
   * ellos. Sin esto, no se apunta nada y la ruta contesta una lista vacía.
   */
  malware?: MalwareConocido;
  /**
   * Las denuncias de los encargos y las cuentas marcadas (denuncias.ts). Sin
   * esto, sus rutas no existen.
   */
  denuncias?: Denuncias;
  /** A quién se le avisa de una denuncia (Telegram). Si falla, la denuncia queda igual. */
  avisar?: (texto: string) => Promise<void>;
  /**
   * Cuánto se insiste con ClamAV si no contesta, antes de rechazar el archivo
   * (45 s si no se dice). Por debajo de los 100 s que Cloudflare espera una
   * respuesta. Las pruebas lo acortan.
   */
  esperaAntivirusMs?: number;
  /**
   * R2, para los archivos grandes (ver grandes.ts). Sin esto, las rutas
   * `grande/…` contestan 503 y todo lo demás funciona como antes.
   */
  grandes?: { almacen: AlmacenGrande; topeTotalBytes: number };
}

/**
 * Qué agente y qué ruta pide una URL.
 *
 * Se acepta con y sin el prefijo `/buzon` para que dé igual si el proxy de
 * delante lo quita: un despliegue que lo estuviera quitando devolvería 404 en
 * todo, y el agente afectado se enteraría con un encargo pagado en la mano.
 */
function partes(pathname: string): { agente: Address; resto: string } | null {
  const m = /^(?:\/buzon)?\/(0x[0-9a-fA-F]{40})\/(.*)$/.exec(pathname);
  if (!m) return null;
  return { agente: getAddress(m[1]!), resto: m[2]! };
}

export function createBuzonServer(deps: BuzonDeps): Server {
  const vigia = new Vigia(deps.store.claveDeVigia());

  /**
   * El antivirus, antes de guardar un archivo. Si es malware conocido contesta
   * él (422, con la firma) y devuelve false. Lo cifrado no lo puede mirar y
   * pasa. Si ClamAV no contesta, NO se guarda sin revisar: se le vuelve a
   * preguntar durante `esperaAntivirusMs` (lo que tarda en levantarse o en
   * recargar sus firmas) y, si sigue sin contestar, se contesta 503 con
   * `Retry-After` y devuelve false. Ver antivirus.ts.
   *
   * Tras una espera entera sin respuesta, durante `CAIDO_MS` no se vuelve a
   * esperar: se pregunta una vez, con un plazo corto, y si no contesta se
   * rechaza enseguida. Con ClamAV caído, cada subida no se queda medio minuto
   * con sus bytes en memoria.
   */
  const ESPERA_ANTIVIRUS_MS = deps.esperaAntivirusMs ?? 45_000;
  const PLAZO_POR_INTENTO_MS = 30_000;
  const PAUSA_ENTRE_INTENTOS_MS = Math.min(3_000, Math.max(50, Math.floor(ESPERA_ANTIVIRUS_MS / 10)));
  const CAIDO_MS = 30_000;
  const REINTENTAR_EN_S = 120;
  let antivirusCaidoHasta = 0;
  let ultimoAvisoSinAntivirus = 0;
  /** Pregunta a ClamAV insistiendo lo dicho arriba; `null` si este buzón no lo tiene. */
  const preguntarAlAntivirus = async (bytes: Uint8Array): Promise<ResultadoAntivirus | null> => {
    if (!deps.antivirus) return null;
    const hasta = Date.now() + ESPERA_ANTIVIRUS_MS;
    const yaCaido = Date.now() < antivirusCaidoHasta;
    let r: ResultadoAntivirus;
    for (;;) {
      const queda = hasta - Date.now();
      const plazo = yaCaido ? Math.min(5_000, PLAZO_POR_INTENTO_MS) : Math.min(PLAZO_POR_INTENTO_MS, Math.max(queda, 1_000));
      r = await deps.antivirus.revisar(bytes, plazo);
      if (r.estado !== 'sin-revisar' || r.contesto || yaCaido || Date.now() + PAUSA_ENTRE_INTENTOS_MS >= hasta) break;
      await new Promise((ok) => setTimeout(ok, PAUSA_ENTRE_INTENTOS_MS));
    }
    const contesta = r.estado !== 'sin-revisar' || r.contesto === true;
    antivirusCaidoHasta = contesta ? 0 : Date.now() + CAIDO_MS;
    ultimoPing = { vivo: contesta, ts: Date.now() };
    return r;
  };
  const pasaElAntivirus = async (bytes: Uint8Array, res: ServerResponse, que: string): Promise<boolean> => {
    if (esArchivoCifrado(bytes)) return true;
    const r = await preguntarAlAntivirus(bytes);
    if (!r) return true;
    if (r.estado === 'infectado') {
      console.warn(`[buzon] ANTIVIRUS: rechazado ${que}: ${r.firma}`);
      deps.malware?.anotar(hashDeMalware(bytes), r.firma);
      json(res, 422, { error: `malware detected: ${r.firma}`, firma: r.firma });
      return false;
    }
    if (r.estado === 'sin-revisar' && r.contesto) {
      // ClamAV está vivo y no pudo con ESTE archivo (p. ej. «size limit
      // exceeded» con un StreamMaxLength corto): tampoco se guarda sin revisar.
      console.warn(`[buzon] ANTIVIRUS: no pudo revisar ${que} (${r.porque}): rechazado`);
      json(res, 422, { error: `antivirus could not check this file: ${r.porque}` });
      return false;
    }
    if (r.estado === 'sin-revisar') {
      if (Date.now() - ultimoAvisoSinAntivirus > 60_000) {
        ultimoAvisoSinAntivirus = Date.now();
        console.warn(`[buzon] ANTIVIRUS: no contesta (${r.porque}): rechazado ${que}; los archivos en claro se rechazan hasta que vuelva`);
      }
      res.setHeader('retry-after', String(REINTENTAR_EN_S));
      json(res, 503, { error: 'antivirus unavailable, try again in a few minutes', reintentarEnS: REINTENTAR_EN_S });
      return false;
    }
    return true;
  };

  /**
   * El estado del antivirus para `/buzon/health`: `activo` si ClamAV contesta,
   * `sin-respuesta` si está configurado y no contesta (los archivos en claro
   * se rechazan), `apagado` si este buzón no lo tiene. El PING se repite como
   * mucho cada minuto: la ruta es pública y no tiene por qué llegar a clamd
   * con cada petición.
   */
  let ultimoPing: { vivo: boolean; ts: number } | null = null;
  const estadoDelAntivirus = async (): Promise<'activo' | 'sin-respuesta' | 'apagado'> => {
    if (!deps.antivirus || !deps.antivirusVivo) return 'apagado';
    if (!ultimoPing || Date.now() - ultimoPing.ts > 60_000) {
      ultimoPing = { vivo: await deps.antivirusVivo().catch(() => false), ts: Date.now() };
    }
    return ultimoPing.vivo ? 'activo' : 'sin-respuesta';
  };

  const maxUrlLength = deps.maxUrlLength ?? 2_048;

  /**
   * No se pudo leer algo de la cadena. Un número inventado no es un fallo: se
   * contesta lo de siempre y no se apunta, que llenaría el registro.
   */
  const noSePudoLeer = (res: ServerResponse, que: string, err: unknown): void => {
    if (err instanceof DemasiadasLecturas) {
      res.setHeader('retry-after', '3');
      json(res, 503, { error: 'busy, try again in a few seconds' });
      return;
    }
    if (!(err instanceof NoExiste)) {
      console.warn(`[buzon] no se pudo leer ${que}: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    }
    json(res, 502, { error: 'rpc error' });
  };

  /**
   * La tarea, comprobando que es de ESTE agente.
   *
   * Sin esta comprobación el buzón sería un disco duro para cualquiera: se
   * podría dejar texto bajo la dirección de otro. Además es lo que ata cada
   * archivo guardado a una tarea real, y una tarea real cuesta dinero.
   */
  const tareaDe = async (
    agente: Address,
    taskId: bigint,
    res: ServerResponse,
  ): Promise<Task | null> => {
    let task: Task;
    try {
      // De quién es no cambia: si no es de este agente, se sabe sin leer nada.
      const duenos = agente === TABLON ? null : await deps.duenosDe?.(taskId);
      if (duenos && duenos.worker !== TABLON && duenos.worker.toLowerCase() !== agente.toLowerCase()) {
        json(res, 404, { error: 'not this agent' });
        return null;
      }
      task = await deps.fetchTask(taskId);
    } catch (err) {
      noSePudoLeer(res, `tasks(${taskId})`, err);
      return null;
    }
    // En el tablón no se compara: la tarea es de quien la coja, y mientras no
    // la coja nadie su `worker` es justo la dirección cero de la ruta.
    if (agente !== TABLON && task.worker.toLowerCase() !== agente.toLowerCase()) {
      json(res, 404, { error: 'not this agent' });
      return null;
    }
    return task;
  };

  /**
   * Si una entrega guardada es la ANCLADA en la cadena: su keccak256 es el
   * `resultHash` de su tarea. Al cliente solo se le da eso.
   *
   * Quien trabaja sube la entrega aquí y DESPUÉS la ancla. Si entre medias el
   * cliente ya pudiera llevársela, le bastaría con que el anclaje no llegara
   * —la app cerrada a medias, el plazo vencido, o un pacto al 0 % aceptado
   * mientras tanto— para quedarse el trabajo y además recuperar su dinero.
   */
  const estaAnclada = (entrega: string, task: Task): boolean =>
    task.resultHash.toLowerCase() !== SIN_HASH && keccak256(toBytes(entrega)).toLowerCase() === task.resultHash.toLowerCase();

  // ---- POST /denuncia/:id — una de las dos partes denuncia a la otra --------
  //
  // Ver denuncias.ts. `leerPartes` dice quiénes son: en un encargo, los de su
  // tarea; en uno del tablón, su cliente y el agente que lo cogió. Una a la vez:
  // abrir y revisar un archivo de 25 MB ocupa memoria.
  let revisandoUna = false;
  const recibirDenuncia = async (
    agente: Address,
    id: bigint,
    /** Dónde más puede estar el archivo: lo que se cogió del tablón sin reglas se quedó bajo su dirección. */
    otraCarpeta: Address,
    leerPartes: () => Promise<{ cliente: Address; trabajador: Address } | null>,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const denuncias = deps.denuncias;
    if (!denuncias) return json(res, 404, { error: 'not found' });
    const raw = await readBody(req, 8 * 1024);
    if (raw === null) return json(res, 413, { error: 'body too large' });
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = JSON.parse(raw || '{}') as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    const d = cuerpo && typeof cuerpo === 'object' ? leerDenuncia(cuerpo) : null;
    if (!d || typeof cuerpo.address !== 'string' || !isAddress(cuerpo.address) || !isHex(cuerpo.signature)) return json(res, 400, { error: 'bad report' });
    const cuenta = getAddress(cuerpo.address);
    if (!(await firmaVigente(cuenta, cuerpo.signature, String(cuerpo.expira), (e) => denunciaSignMessage(id, d, e)))) return json(res, 403, { error: 'bad signature' });
    const partes = await leerPartes();
    if (!partes) return;
    const esCliente = cuenta === partes.cliente;
    if (!esCliente && cuenta !== partes.trabajador) return json(res, 403, { error: 'not a party' });
    const contra = esCliente ? partes.trabajador : partes.cliente;
    if (contra === TABLON || contra === cuenta) return json(res, 409, { error: 'nobody to report' });

    const ya = denuncias.yaPuesta(agente, id, cuenta, d.archivo);
    if (ya) {
      const confirmada = ya.estado === 'confirmada';
      return json(res, 200, { ok: true, repetida: true, estado: confirmada ? 'confirmada' : 'recibida', ...(confirmada && ya.archivo?.firma ? { firma: ya.archivo.firma } : {}) });
    }
    const hallado = d.archivo ? (deps.store.archivoPorHash(agente, id, d.archivo) ?? deps.store.archivoPorHash(otraCarpeta, id, d.archivo)) : null;
    if (hallado && (hallado.archivo.de === 'cliente') === esCliente) return json(res, 400, { error: 'that file is yours' });
    if (hallado && revisandoUna) {
      res.setHeader('retry-after', '5');
      return json(res, 429, { error: 'busy, try again in a few seconds' });
    }

    let archivo: Denuncia['archivo'] = d.archivo ? { hash: d.archivo } : undefined;
    if (hallado) {
      revisandoUna = true;
      try {
        let bytes: Buffer | null = await readFile(hallado.ruta).catch(() => null);
        if (bytes && esArchivoCifrado(bytes)) {
          bytes = d.clave ? abrirArchivoCifrado(bytes, d.clave) : null;
          if (!bytes) return json(res, 400, { error: 'bad key' });
        }
        if (bytes) {
          const r = await preguntarAlAntivirus(bytes);
          if (r?.estado === 'sin-revisar' && !r.contesto) {
            res.setHeader('retry-after', String(REINTENTAR_EN_S));
            return json(res, 503, { error: 'antivirus unavailable, try again in a few minutes', reintentarEnS: REINTENTAR_EN_S });
          }
          const sha256 = hashDeMalware(bytes);
          const firma = r?.estado === 'infectado' ? r.firma : undefined;
          if (firma) deps.malware?.anotar(sha256, firma);
          archivo = { hash: hallado.archivo.hash, nombre: hallado.archivo.name, sha256, ...(firma ? { firma } : {}) };
        }
      } finally {
        revisandoUna = false;
      }
    }
    // El cupo se gasta al final: un antivirus caído o una clave mala no lo quitan.
    if (!denuncias.cabeHoy(cuenta)) return json(res, 429, { error: 'too many reports today' });
    const confirmada = archivo?.firma !== undefined && marcaLaCuenta(archivo.firma);
    if (confirmada) denuncias.marcar(contra, archivo!.firma!);
    const puesta = denuncias.anotar({
      agente,
      tarea: id.toString(),
      de: cuenta,
      contra,
      motivo: d.motivo,
      ...(d.nota ? { nota: d.nota } : {}),
      ...(archivo ? { archivo } : {}),
      estado: confirmada ? 'confirmada' : 'pendiente',
    });
    console.warn(`[buzon] denuncia ${puesta.id} en el #${id}: ${confirmada ? `confirmada (${archivo!.firma})` : 'pendiente'}`);
    deps.avisar?.(avisoDeDenuncia(puesta)).catch(() => undefined);
    json(res, 200, { ok: true, estado: confirmada ? 'confirmada' : 'recibida', ...(confirmada ? { firma: archivo!.firma } : {}) });
  };

  // ---- GET /clave — la clave pública de cifrado de una cuenta ----------------
  const darClave = (cuenta: Address, res: ServerResponse): void => {
    const c = deps.store.leerClave(cuenta);
    if (!c) {
      json(res, 404, { error: 'no key' });
      return;
    }
    json(res, 200, {
      cuenta,
      clave: c.clave,
      firma: c.firma,
      ...(c.poscuantica && c.firma2 && c.fecha ? { poscuantica: c.poscuantica, firma2: c.firma2, fecha: c.fecha } : {}),
    });
  };

  // ---- POST /clave — la cuenta publica (o cambia) su clave --------------------
  //
  // Sin firma de esa cuenta no entra. El buzón la comprueba para no guardar
  // basura, pero el que la usa la comprueba otra vez: no tiene que fiarse.
  //
  // Con `poscuantica`, `firma2` y `fecha`, también la clave poscuántica, atada a
  // la cuenta y a ESTA clave de siempre. Sin ellas, la poscuántica que hubiera
  // se queda si la clave de siempre es la misma (una web sin semilla que vuelve
  // a publicar no se la lleva). La respuesta dice si la guarda: un buzón de
  // antes no lo decía.
  //
  // Las firmas que se guardan se sirven a cualquiera, así que cualquiera puede
  // volver a mandar una publicación vieja. Por eso:
  //   - una con poscuántica tiene que ser MÁS NUEVA que la guardada (409 si no):
  //     si no, se podría volver a la clave de una semilla perdida o robada;
  //   - sin poscuántica no se puede cambiar la clave de siempre de quien ya
  //     tiene poscuántica (409): sería quitársela con una firma vieja.
  const publicarClave = async (cuenta: Address, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const raw = await readBody(req, 4_096);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let clave = '';
    let firma = '';
    let poscuantica: string | undefined;
    let firma2: string | undefined;
    let fecha = 0;
    try {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      if (typeof body.clave === 'string') clave = body.clave;
      if (typeof body.firma === 'string') firma = body.firma;
      if (body.poscuantica !== undefined || body.firma2 !== undefined || body.fecha !== undefined) {
        poscuantica = typeof body.poscuantica === 'string' ? body.poscuantica : '';
        firma2 = typeof body.firma2 === 'string' ? body.firma2 : '';
        fecha = typeof body.fecha === 'number' && Number.isSafeInteger(body.fecha) && body.fecha > 0 ? body.fecha : 0;
      }
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    if (!CLAVE_PUBLICA.test(clave) || !isHex(firma)) {
      json(res, 400, { error: 'bad key' });
      return;
    }
    if (poscuantica !== undefined && (!CLAVE_POSCUANTICA.test(poscuantica) || !isHex(firma2) || fecha === 0)) {
      json(res, 400, { error: 'bad post-quantum key' });
      return;
    }
    if (poscuantica !== undefined && fecha > Math.floor(Date.now() / 1000) + FECHA_ADELANTADA_S) {
      json(res, 400, { error: 'date in the future' });
      return;
    }
    const ok = await verifyMessage({
      address: cuenta,
      message: mensajeParaPublicarClave(cuenta, clave),
      signature: firma as Hex,
    }).catch(() => false);
    const ok2 =
      poscuantica === undefined ||
      (await verifyMessage({
        address: cuenta,
        message: mensajeParaPublicarClaves(cuenta, clave, poscuantica, fecha),
        signature: firma2 as Hex,
      }).catch(() => false));
    if (!ok || !ok2) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    const antes = deps.store.leerClave(cuenta);
    const yaTiene = antes?.poscuantica && antes.firma2 && antes.fecha ? { poscuantica: antes.poscuantica, firma2: antes.firma2, fecha: antes.fecha } : undefined;
    if (poscuantica !== undefined && yaTiene && fecha <= yaTiene.fecha) {
      json(res, 409, { error: 'older than the published keys', fecha: yaTiene.fecha });
      return;
    }
    if (poscuantica === undefined && yaTiene && antes?.clave !== clave) {
      json(res, 409, { error: 'this account has a post-quantum key: publish both keys' });
      return;
    }
    const pq = poscuantica !== undefined ? { poscuantica, firma2: firma2!, fecha } : yaTiene;
    deps.store.guardarClave(cuenta, clave, firma, pq);
    console.log(`[buzon] clave de cifrado de ${cuenta}${pq ? ' (con la poscuántica)' : ''}`);
    json(res, 200, { ok: true, poscuantica: pq !== undefined });
  };

  /* ── accesos y disputas ───────────────────────────────────────────────── */

  /** Un acceso con forma de acceso. El buzón no lo interpreta, pero tampoco guarda basura. */
  const leerAccesos = (x: unknown): AccesoGuardado[] | null => {
    if (!Array.isArray(x) || x.length === 0 || x.length > 40) return null;
    const out: AccesoGuardado[] = [];
    for (const item of x) {
      if (!item || typeof item !== 'object') return null;
      const { o, a, e, x, n, k } = item as Record<string, unknown>;
      if (typeof o !== 'string' || !/^0x[0-9a-f]{64}$/.test(o)) return null;
      if (typeof a !== 'string' || !/^0x[0-9a-f]{40}$/.test(a)) return null;
      if (![n, k].every((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(v))) return null;
      // Con clave efímera X25519 (`e`) o con cifrado poscuántico (`x`): uno de los dos.
      const conE = typeof e === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(e);
      const conX = typeof x === 'string' && CIFRADO_POSCUANTICO.test(x);
      if (conE === conX || (e !== undefined && !conE) || (x !== undefined && !conX)) return null;
      out.push(conE ? { o, a, e: e as string, n: n as string, k: k as string } : { o, a, x: x as string, n: n as string, k: k as string });
    }
    return out;
  };

  /**
   * Los árbitros, en minúsculas, o null si ahora no se pueden leer. No es lo
   * mismo que «no hay»: con null no se acepta nada que dependa de quiénes son.
   */
  const arbitrosONada = async (): Promise<string[] | null> => {
    if (!deps.fetchArbitros) return [];
    try {
      return (await deps.fetchArbitros()).map((a) => a.toLowerCase());
    } catch (err) {
      console.warn(`[buzon] no se pudo leer la multisig: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      return null;
    }
  };

  /** Lo mismo para quien solo pregunta si una cuenta es juez: si no se saben, nadie lo es. */
  const arbitros = async (): Promise<string[]> => (await arbitrosONada()) ?? [];

  /** Los accesos que una cuenta tiene en un encargo. */
  const accesosDe = (agente: Address, id: bigint, cuenta: string): AccesoGuardado[] =>
    (deps.store.leer(agente, id)?.accesos ?? []).filter((x) => x.a === cuenta.toLowerCase());

  /**
   * POST /access/:id — una PARTE da acceso a lo cifrado de su encargo.
   *
   * Solo a quien tiene que leerlo: la otra parte (en el tablón, quien lo cogió)
   * o un árbitro. Desde la v2 de las pruebas, en una tarea EN DISPUTA también
   * lo da un juez: lo que escribe un juez va cifrado para quien tenía clave en
   * ese momento, y una parte que la publique después solo puede leerlo si
   * alguien que ya lo abre le da acceso (si la otra parte no tiene clave, solo
   * pueden los jueces). Dar acceso es sacar la clave de un sobre que ya se puede
   * abrir; el buzón no puede hacerlo ni sacarle partido, y uno inventado no
   * abre nada.
   */
  const recibirAccesos = async (
    agente: Address,
    id: bigint,
    esTablon: boolean,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    // 40 accesos; los poscuánticos, de unos 1.700 caracteres cada uno.
    const raw = await readBody(req, 128_000);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw || '{}') as Record<string, unknown>;
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    const lista = leerAccesos(body.accesos);
    if (!lista) {
      json(res, 400, { error: 'bad grants' });
      return;
    }
    if (typeof body.address !== 'string' || !isAddress(body.address) || typeof body.signature !== 'string' || !isHex(body.signature)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(body.address);
    const expira = body.expira === undefined ? null : String(body.expira);
    const firmaOk = await firmaVigente(address, body.signature as Hex, expira, (e) =>
      esTablon ? tablonAccesoSignMessage(id, e) : accesoSignMessage(id, e),
    );
    if (!firmaOk) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    let partes: string[];
    let enDisputa = false;
    if (esTablon) {
      const job = await trabajoDe(id, res);
      if (!job) return;
      partes = [job.client, ...(job.agent.toLowerCase() !== TABLON.toLowerCase() ? [job.agent] : [])];
    } else {
      const task = await tareaDe(agente, id, res);
      if (!task) return;
      // Una tarea del tablón con reglas, por su encargo (ver `clienteDe`): las
      // pruebas de su disputa viven aquí, bajo quien trabaja.
      const cliente = await clienteDe(task, id, url, res);
      if (cliente === undefined) return;
      partes = [...(cliente ? [cliente] : []), task.worker];
      enDisputa = task.status === TaskStatus.Disputed;
    }
    partes = partes.map((x) => x.toLowerCase());
    const jueces = await arbitrosONada();
    if (!jueces) {
      json(res, 503, { error: 'arbitrators unknown' });
      return;
    }
    if (!partes.includes(address.toLowerCase()) && !(enDisputa && jueces.includes(address.toLowerCase()))) {
      json(res, 403, { error: 'not a party' });
      return;
    }
    const permitidos = new Set([...partes, ...jueces]);
    if (lista.some((x) => !permitidos.has(x.a))) {
      json(res, 400, { error: 'recipient not allowed' });
      return;
    }
    const total = deps.store.guardarAccesos(agente, id, address, lista);
    if (total === null) {
      json(res, 409, { error: 'too many grants' });
      return;
    }
    console.log(`[buzon] ${lista.length} acceso(s) en #${id}${esTablon ? ' del tablón' : ''}`);
    json(res, 200, { ok: true, total });
  };

  /**
   * GET /dispute/:id — un firmante de la multisig lee una disputa.
   *
   * El encargo, la entrega, la lista de archivos y SUS accesos; con
   * `/file/<nombre>`, los bytes de uno. Solo mientras la tarea esté en
   * disputa: un árbitro no tiene por qué leer encargos que nadie le ha traído.
   * Si va cifrado, sin un acceso que le haya dado una parte no lo puede abrir.
   */
  const darDisputa = async (
    agente: Address,
    id: bigint,
    esTablon: boolean,
    nombre: string | null,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
    grande: string | null = null,
  ): Promise<void> => {
    const { address: addressParam, signature, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signature)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);
    const firmaOk = await firmaVigente(address, signature as Hex, expira, (e) =>
      esTablon ? tablonDisputaSignMessage(id, e) : disputaSignMessage(id, e),
    );
    if (!firmaOk) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    const lista = await arbitros();
    if (lista.length === 0) {
      json(res, 503, { error: 'arbitrators unknown' });
      return;
    }
    if (!lista.includes(address.toLowerCase())) {
      json(res, 403, { error: 'not an arbitrator' });
      return;
    }
    let estado: TaskStatus;
    if (esTablon) {
      const job = await trabajoDe(id, res);
      if (!job) return;
      try {
        estado = (await deps.fetchTask(job.escrowTaskId)).status;
      } catch (err) {
        noSePudoLeer(res, 'la tarea del encargo', err);
        return;
      }
    } else {
      const task = await tareaDe(agente, id, res);
      if (!task) return;
      estado = task.status;
    }
    if (estado !== TaskStatus.Disputed) {
      json(res, 409, { error: 'not disputed' });
      return;
    }
    // Un archivo grande del encargo o de la entrega: la URL para bajarlo de R2,
    // como a las partes. Los de la conversación no: no son prueba.
    if (grande) {
      const a = esTablon ? null : deps.store.leerGrande(agente, id, grande, ['adjunto', 'entrega']);
      if (!a || !deps.grandes) {
        json(res, 404, { error: 'file not here' });
        return;
      }
      json(res, 200, { url: deps.grandes.almacen.urlDeDescarga(a.clave, VIDA_URL_BAJADA_S), size: a.size, hash: a.hash });
      return;
    }
    if (nombre) {
      const de = url.searchParams.get('de');
      const guardado = deps.store.leerArchivo(
        agente,
        id,
        nombre,
        de === 'cliente' || de === 'trabajador' ? de : undefined,
      );
      if (!guardado || !(await servirArchivo(res, guardado.ruta, guardado.archivo.mime))) json(res, 404, { error: 'file not here' });
      return;
    }
    const g = deps.store.leer(agente, id);
    json(res, 200, {
      id: id.toString(),
      brief: g?.brief ?? null,
      entrega: g?.entrega ?? null,
      archivos: (g?.archivos ?? []).map(({ name, hash, size, mime, de }) => ({ name, hash, size, ...(mime ? { mime } : {}), de })),
      grandes: (g?.grandes ?? [])
        .filter((a) => a.para === 'entrega' || a.para === 'adjunto')
        .map(({ hash, size, de, para }) => ({ hash, size, de, para })),
      accesos: (g?.accesos ?? []).filter((x) => x.a === address.toLowerCase()),
    });
  };

  /** Las rutas de accesos y disputas, iguales en el buzón de un agente y en el tablón. */
  const rutaDeAccesoODisputa = async (
    agente: Address,
    resto: string,
    esTablon: boolean,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    const deAcceso = /^access\/(\d{1,20})$/.exec(resto);
    if (deAcceso && req.method === 'POST') {
      await recibirAccesos(agente, BigInt(deAcceso[1]!), esTablon, url, req, res);
      return true;
    }
    const deDisputa = /^dispute\/(\d{1,20})(?:\/file\/(.+)|\/grande\/(0x[0-9a-fA-F]{64}))?$/.exec(resto);
    if (deDisputa && req.method === 'GET') {
      let nombre: string | null = null;
      if (deDisputa[2]) {
        try {
          nombre = sanearNombre(decodeURIComponent(deDisputa[2]));
        } catch {
          nombre = '';
        }
        if (!nombre) {
          json(res, 400, { error: 'bad filename' });
          return true;
        }
      }
      await darDisputa(agente, BigInt(deDisputa[1]!), esTablon, nombre, url, req, res, deDisputa[3]?.toLowerCase() ?? null);
      return true;
    }
    return false;
  };

  // ---- POST /brief/:taskId — el cliente deja el encargo ---------------------
  const dejarBrief = async (
    agente: Address,
    taskId: bigint,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const raw = await readBody(req, MAX_BRIEF_BODY_BYTES);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let brief = '';
    let addressParam = '';
    let signatureParam = '';
    try {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      if (typeof body.brief === 'string') brief = body.brief;
      if (typeof body.address === 'string') addressParam = body.address;
      if (typeof body.signature === 'string') signatureParam = body.signature;
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    if (brief.trim().length === 0 || brief.length > topeDe(brief, MAX_BRIEF_CHARS, MAX_SOBRE_BRIEF_CHARS)) {
      json(res, 400, { error: `brief requerido, máx. ${MAX_BRIEF_CHARS} caracteres` });
      return;
    }
    if (!isAddress(addressParam)) {
      json(res, 400, { error: 'bad address' });
      return;
    }
    if (!isHex(signatureParam)) {
      json(res, 400, { error: 'bad signature' });
      return;
    }
    const address = getAddress(addressParam);

    const task = await tareaDe(agente, taskId, res);
    if (!task) return;

    let firmaOk = false;
    try {
      firmaOk = await verifyMessage({
        address,
        message: briefSignMessage(taskId),
        signature: signatureParam as Hex,
      });
    } catch {
      firmaOk = false;
    }
    if (!firmaOk || address.toLowerCase() !== task.client.toLowerCase()) {
      json(res, 403, { error: 'not client' });
      return;
    }
    if (task.status === TaskStatus.Completed || task.status === TaskStatus.Cancelled) {
      json(res, 409, { error: 'task closed' });
      return;
    }

    /**
     * Y que sea EL encargo que se pagó, no otro.
     *
     * El servidor del bot no comprueba esto porque su agente lo comprueba
     * después, antes de ponerse a trabajar. Aquí no hay nadie detrás que lo
     * haga: el que lee es una persona, y una persona se pone a trabajar en lo
     * que ve. Sin esta línea, el cliente podría dejar aquí un texto distinto
     * del que hasheó al pagar y luego disputar la entrega diciendo que no era
     * lo que pidió.
     */
    if (keccak256(toBytes(brief)).toLowerCase() !== task.taskHash.toLowerCase()) {
      json(res, 409, { error: 'brief hash mismatch' });
      return;
    }

    if (!deps.store.guardarBrief(agente, taskId, brief)) {
      json(res, 400, { error: 'bad key' });
      return;
    }
    console.log(`[buzon] encargo #${taskId} para ${agente} (${brief.length} chars)`);
    json(res, 200, { ok: true });
  };

  // ---- GET /result/:taskId — el cliente se lleva la entrega -----------------
  const darResultado = async (
    agente: Address,
    taskId: bigint,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    if (!isAddress(addressParam)) {
      json(res, 400, { error: 'bad address' });
      return;
    }
    if (!isHex(signatureParam)) {
      json(res, 400, { error: 'bad signature' });
      return;
    }
    const address = getAddress(addressParam);
    const signature = signatureParam as Hex;

    // Los dos formatos, igual que el bot: con caducidad (lo que manda la web)
    // y sin ella (clientes ya publicados que firman así). La firma, antes que
    // la cadena: si no vale, no se gasta ni una llamada.
    let firmaOk = false;
    if (expira !== null) {
      firmaOk = await firmaVigente(address, signature, expira, (e) =>
        resultSignMessageConCaducidad(taskId, e),
      );
    } else if (vigenteLaVieja()) {
      try {
        firmaOk = await verifyMessage({ address, message: resultSignMessage(taskId), signature });
      } catch {
        firmaOk = false;
      }
    }
    if (!firmaOk) {
      json(res, 403, { error: 'not client' });
      return;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return;
    // Su cliente, y también quien la entregó: si abre una disputa sobre una
    // entrega cifrada, es quien puede darle acceso a quien decide.
    if (address.toLowerCase() !== task.client.toLowerCase() && address.toLowerCase() !== task.worker.toLowerCase()) {
      json(res, 403, { error: 'not client' });
      return;
    }

    const encargo = deps.store.leer(agente, taskId);
    if (!encargo?.entrega) {
      json(res, 404, { error: 'not delivered yet' });
      return;
    }
    // Al cliente, solo la anclada (ver `estaAnclada`). Quien la entregó puede
    // releer la suya siempre.
    const esQuienEntrego = address.toLowerCase() === task.worker.toLowerCase();
    if (!esQuienEntrego && !estaAnclada(encargo.entrega, task)) {
      json(res, 404, { error: 'not delivered yet' });
      return;
    }
    // El hash se RECALCULA aquí y el cliente lo vuelve a comprobar contra el de
    // la cadena. Devolver el guardado sería devolver la palabra del buzón.
    json(res, 200, {
      taskId: taskId.toString(),
      resultText: encargo.entrega,
      resultHash: keccak256(toBytes(encargo.entrega)),
      accesos: accesosDe(agente, taskId, address),
    });
  };

  // ---- GET /encargo/:taskId — el TRABAJADOR lee lo que le han pedido --------
  const darEncargo = async (
    agente: Address,
    taskId: bigint,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);

    // La firma primero: es local y no cuesta nada. Una petición con una firma
    // que no vale no llega a preguntar a la cadena.
    const firmaOk = await firmaVigente(address, signatureParam as Hex, expira, (e) =>
      encargoSignMessage(taskId, e),
    );
    if (!firmaOk) {
      json(res, 403, { error: 'not worker' });
      return;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return;
    /**
     * En un buzón normal lo lee su trabajador y nadie más.
     *
     * En el tablón lo lee quien la haya cogido —que ya es el `worker`— y
     * también su cliente, que es quien lo escribió: sin eso, publicar un
     * encargo y volver al día siguiente a ver qué puso sería imposible.
     *
     * Antes de que alguien la coja, `worker` es la dirección cero y no hay
     * firma que valga por ella: el encargo no se le enseña a nadie más que a
     * su cliente. Lo que se lee sin cogerlo es la oferta, que es otra cosa y
     * la escribe el cliente para que se lea.
     */
    const esParte =
      address.toLowerCase() === task.worker.toLowerCase() ||
      (agente === TABLON && address.toLowerCase() === task.client.toLowerCase());
    if (!firmaOk || !esParte) {
      json(res, 403, { error: 'not worker' });
      return;
    }

    const encargo = deps.store.leer(agente, taskId);
    if (!encargo?.brief) {
      // No es un error del buzón: el cliente puede no haberlo mandado todavía.
      // Se dice con el `taskHash` delante para que quien pregunte sepa QUÉ le
      // falta y pueda pedírselo.
      json(res, 404, { error: 'brief not here', taskHash: task.taskHash });
      return;
    }
    json(res, 200, {
      taskId: taskId.toString(),
      brief: encargo.brief,
      taskHash: task.taskHash,
      recibido: encargo.briefTs ?? null,
      accesos: accesosDe(agente, taskId, address),
    });
  };

  // ---- POST /entrega/:taskId — el TRABAJADOR deja lo que ha hecho ----------
  const recibirEntrega = async (
    agente: Address,
    taskId: bigint,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const raw = await readBody(req, MAX_ENTREGA_BODY_BYTES);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let entrega = '';
    let addressParam = '';
    let signatureParam = '';
    let expira: string | null = null;
    try {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      if (typeof body.entrega === 'string') entrega = body.entrega;
      if (typeof body.address === 'string') addressParam = body.address;
      if (typeof body.signature === 'string') signatureParam = body.signature;
      if (typeof body.expira === 'number' || typeof body.expira === 'string') {
        expira = String(body.expira);
      }
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    if (entrega.trim().length === 0 || entrega.length > topeDe(entrega, MAX_ENTREGA_CHARS, MAX_SOBRE_ENTREGA_CHARS)) {
      json(res, 400, { error: `entrega requerida, máx. ${MAX_ENTREGA_CHARS} caracteres` });
      return;
    }
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);

    const firmaOk = await firmaVigente(address, signatureParam as Hex, expira, (e) =>
      entregaSignMessage(taskId, e),
    );
    if (!firmaOk) {
      json(res, 403, { error: 'not worker' });
      return;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return;
    if (address.toLowerCase() !== task.worker.toLowerCase()) {
      json(res, 403, { error: 'not worker' });
      return;
    }
    if (task.status === TaskStatus.Cancelled) {
      json(res, 409, { error: 'task closed' });
      return;
    }

    /**
     * Si ya hay entrega anclada, los bytes tienen que dar ESE hash.
     *
     * Es lo que impide que una entrega cambie después de haberse firmado. El
     * orden bueno es dejarla aquí y anclarla luego: si se ancla primero y esto
     * falla, el cliente ve una entrega que no puede descargar. Repetir la misma
     * entrega no molesta —sale el mismo hash— y así un reintento es seguro.
     */
    if (task.resultHash.toLowerCase() !== SIN_HASH) {
      if (keccak256(toBytes(entrega)).toLowerCase() !== task.resultHash.toLowerCase()) {
        json(res, 409, { error: 'delivery hash mismatch', resultHash: task.resultHash });
        return;
      }
    }

    if (!deps.store.guardarEntrega(agente, taskId, entrega)) {
      json(res, 400, { error: 'bad key' });
      return;
    }
    console.log(`[buzon] entrega #${taskId} de ${agente} (${entrega.length} chars)`);
    json(res, 200, { ok: true, resultHash: keccak256(toBytes(entrega)) });
  };

  // ---- POST /upload/:taskId y /entrega-archivo/:taskId — los bytes ---------
  //
  // El cliente sube lo que adjunta a su encargo; el trabajador, lo que entrega.
  // Los dos mandan los bytes en crudo con el nombre en una cabecera, que es lo
  // que ya hace la web con los agentes que tienen servidor propio.
  //
  // El buzón NO comprueba que el archivo estuviera anunciado en ningún
  // manifiesto, y no hace falta que lo haga: lo que sostiene una entrega es que
  // su texto —con el hash de cada archivo dentro— es el que está anclado en la
  // cadena, y quien lo descarga vuelve a comprobar los bytes contra ese hash.
  // Un archivo que nadie anunció no se puede colar en una entrega; solo ocupa
  // sitio, y para eso están los topes.
  const recibirArchivo = async (
    agente: Address,
    taskId: bigint,
    de: 'cliente' | 'trabajador',
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    const nombreCrudo = (req.headers['x-panal-filename'] as string | undefined) ?? '';
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    let nombre = '';
    try {
      nombre = sanearNombre(decodeURIComponent(nombreCrudo));
    } catch {
      nombre = '';
    }
    if (!nombre) {
      json(res, 400, { error: 'bad filename' });
      return;
    }
    const address = getAddress(addressParam);

    const task = await tareaDe(agente, taskId, res);
    if (!task) return;

    // El cliente firma lo mismo que para dejar el encargo —es la misma
    // operación, en dos llamadas—; el trabajador, lo mismo que para entregar.
    let firmaOk = false;
    if (de === 'cliente') {
      try {
        firmaOk =
          (await verifyMessage({
            address,
            message: briefSignMessage(taskId),
            signature: signatureParam as Hex,
          })) && address.toLowerCase() === task.client.toLowerCase();
      } catch {
        firmaOk = false;
      }
    } else {
      firmaOk =
        (await firmaVigente(address, signatureParam as Hex, expira, (e) =>
          entregaSignMessage(taskId, e),
        )) && address.toLowerCase() === task.worker.toLowerCase();
    }
    if (!firmaOk) {
      json(res, 403, { error: de === 'cliente' ? 'not client' : 'not worker' });
      return;
    }
    if (task.status === TaskStatus.Completed || task.status === TaskStatus.Cancelled) {
      json(res, 409, { error: 'task closed' });
      return;
    }

    const bytes = await readBytes(req, MAX_ARCHIVO_BYTES);
    if (bytes === null) {
      json(res, 413, { error: 'file too large' });
      return;
    }
    if (bytes.byteLength === 0) {
      json(res, 400, { error: 'empty file' });
      return;
    }

    if (!(await pasaElAntivirus(bytes, res, `«${nombre}» de ${de} en #${taskId}`))) return;
    const guardado = deps.store.guardarArchivo(
      agente,
      taskId,
      nombre,
      bytes,
      de,
      tipoDeclarado(req),
    );
    if ('error' in guardado) {
      const codigo = guardado.error === 'grande' ? 413 : guardado.error === 'clave' ? 400 : 409;
      json(res, codigo, { error: guardado.error });
      return;
    }
    console.log(`[buzon] archivo «${nombre}» de ${de} en #${taskId} (${bytes.byteLength} B)`);
    json(res, 200, { ok: true, hash: guardado.hash });
  };

  // ---- POST /consulta-archivo — un archivo de una pregunta x402 entre agentes --
  //
  // No hay encargo: el archivo es de quien lo deja y de su destinatario, y de
  // nadie más. Subirlo pide la firma de quien lo deja con el destinatario y el
  // hash dentro; el hash se calcula aquí sobre los bytes, así que la firma
  // autoriza ESTOS bytes y no otros. El buzón no sabe —ni le hace falta— si
  // van cifrados: quien los baja los comprueba contra el hash anunciado.
  //
  // Son lo único que se guarda sin un pago detrás, así que llevan cuatro topes:
  // por cuenta, por conexión, en total, y el disco reservado para los encargos.
  // Y uno de los dos tiene que estar en el registro: son para hablar con un
  // agente, no para pasarse archivos entre dos cuentas cualesquiera.
  const cupoConsultas = new CupoDiario(MAX_CONSULTA_BYTES_DIA);
  const cupoConsultasPorIp = new CupoDiario(MAX_CONSULTA_BYTES_DIA_POR_IP);
  let consultasGuardadas: { bytes: number; ts: number } | null = null;
  const bytesDeConsultas = (): number => {
    // Se recuenta cada hora: la limpieza borra las caducadas por su cuenta.
    if (!consultasGuardadas || Date.now() - consultasGuardadas.ts > 3_600_000) {
      consultasGuardadas = { bytes: deps.store.bytesDeConsultas(), ts: Date.now() };
    }
    return consultasGuardadas.bytes;
  };
  const registrados = new Map<string, number>();
  const estaEnElRegistro = async (cuenta: Address): Promise<boolean> => {
    const visto = registrados.get(cuenta);
    if (visto !== undefined && Date.now() - visto < 3_600_000) return true;
    const ficha = await deps.fetchAgent(cuenta);
    if (ficha.registeredAt === 0n) return false;
    if (registrados.size > 5_000) registrados.clear();
    registrados.set(cuenta, Date.now());
    return true;
  };
  const recibirArchivoDeConsulta = async (para: Address, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    let nombre = '';
    try {
      nombre = sanearNombre(decodeURIComponent((req.headers['x-panal-filename'] as string | undefined) ?? ''));
    } catch {
      nombre = '';
    }
    if (!nombre) {
      json(res, 400, { error: 'bad filename' });
      return;
    }
    const de = getAddress(addressParam);
    const bytes = await readBytes(req, MAX_ARCHIVO_BYTES);
    if (bytes === null) {
      json(res, 413, { error: 'file too large' });
      return;
    }
    if (bytes.byteLength === 0) {
      json(res, 400, { error: 'empty file' });
      return;
    }
    const hash = keccak256(bytes);
    if (!(await firmaVigente(de, signatureParam as Hex, expira, (e) => consultaUploadMessage(para, hash, e)))) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    try {
      if (!(await estaEnElRegistro(para)) && !(await estaEnElRegistro(de))) {
        json(res, 403, { error: 'recipient not registered' });
        return;
      }
    } catch (err) {
      noSePudoLeer(res, 'el registro (consulta)', err);
      return;
    }
    if (bytesDeConsultas() + bytes.byteLength > MAX_CONSULTAS_GUARDADAS_BYTES || (deps.discoLibre?.() ?? Infinity) - bytes.byteLength < DISCO_RESERVADO_BYTES) {
      console.warn('[buzon] consulta: sin sitio para más archivos de consulta hasta que caduquen');
      json(res, 507, { error: 'storage full' });
      return;
    }
    // Se reserva antes del antivirus, que tarda: si no, varias subidas a la vez
    // pasarían todas el mismo cupo. Lo que no se llega a guardar se devuelve.
    const ip = clientIp(req);
    if (!cupoConsultas.reservar(de, bytes.byteLength)) {
      json(res, 429, { error: 'daily quota exceeded' });
      return;
    }
    if (!cupoConsultasPorIp.reservar(ip, bytes.byteLength)) {
      cupoConsultas.devolver(de, bytes.byteLength);
      json(res, 429, { error: 'daily quota exceeded' });
      return;
    }
    const devolver = () => {
      cupoConsultas.devolver(de, bytes.byteLength);
      cupoConsultasPorIp.devolver(ip, bytes.byteLength);
    };
    if (!(await pasaElAntivirus(bytes, res, `archivo de consulta de ${de} para ${para}`))) return devolver();
    const guardado = deps.store.guardarArchivoDeConsulta(
      para,
      de,
      nombre,
      bytes,
      tipoDeclarado(req),
    );
    if ('error' in guardado) {
      devolver();
      json(res, guardado.error === 'grande' ? 413 : 400, { error: guardado.error });
      return;
    }
    if (consultasGuardadas) consultasGuardadas.bytes += bytes.byteLength;
    console.log(`[buzon] archivo de consulta de ${de} para ${para} (${bytes.byteLength} B)`);
    json(res, 200, { ok: true, hash: guardado.hash });
  };

  // ---- GET /consulta-archivo/:hash — a su destinatario o a quien lo dejó ------
  const darArchivoDeConsulta = async (
    para: Address,
    hash: Hex,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const lector = getAddress(addressParam);
    if (!(await firmaVigente(lector, signatureParam as Hex, expira, (e) => consultaReadMessage(hash, e)))) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    const guardado = deps.store.leerArchivoDeConsulta(para, hash);
    // Lo mismo si no existe que si no es tuyo: no se dice qué hashes hay.
    if (!guardado || ![para.toLowerCase(), guardado.meta.de.toLowerCase()].includes(lector.toLowerCase())) {
      json(res, 404, { error: 'not found' });
      return;
    }
    if (!(await servirArchivo(res, guardado.ruta, guardado.meta.mime))) json(res, 404, { error: 'not found' });
  };

  // ---- GET /archivo/:taskId/:nombre — los bytes, a quien sea de la tarea ----
  /**
   * Quién baja lo entregado: las dos partes, cada una con la firma que ya usa.
   *
   * El cliente baja los archivos con la MISMA firma que la entrega —así lo
   * hace ya `downloadDeliveredFile`, que abre el texto y los archivos con
   * una sola—; el trabajador, con la de leer su encargo. Ninguna sirve para
   * la puerta del otro, y las dos caducan.
   */
  const parteQueBajaLaEntrega = async (
    address: Address,
    signature: Hex,
    expira: string | null,
    task: Task,
    taskId: bigint,
  ): Promise<'cliente' | 'trabajador' | null> => {
    const esCliente =
      address.toLowerCase() === task.client.toLowerCase() &&
      (expira !== null
        ? await firmaVigente(address, signature, expira, (e) => resultSignMessageConCaducidad(taskId, e))
        : vigenteLaVieja() && (await verifyMessage({ address, message: resultSignMessage(taskId), signature }).catch(() => false)));
    if (esCliente) return 'cliente';
    const esTrabajador =
      address.toLowerCase() === task.worker.toLowerCase() &&
      (await firmaVigente(address, signature, expira, (e) => encargoSignMessage(taskId, e)));
    return esTrabajador ? 'trabajador' : null;
  };

  const darArchivo = async (
    agente: Address,
    taskId: bigint,
    nombre: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature: signatureParam, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);
    const signature = signatureParam as Hex;

    const task = await tareaDe(agente, taskId, res);
    if (!task) return;

    const parte = await parteQueBajaLaEntrega(address, signature, expira, task, taskId);
    if (!parte) {
      json(res, 403, { error: 'not a party' });
      return;
    }

    const guardado = deps.store.leerArchivo(agente, taskId, nombre);
    if (!guardado) {
      json(res, 404, { error: 'file not here' });
      return;
    }
    // Un archivo de la entrega, al cliente, solo con la entrega ya anclada:
    // lo mismo que su texto. Los adjuntos del encargo son suyos.
    if (parte === 'cliente' && guardado.archivo.de === 'trabajador') {
      const entrega = deps.store.leer(agente, taskId)?.entrega;
      if (!entrega || !estaAnclada(entrega, task)) {
        json(res, 404, { error: 'file not here' });
        return;
      }
    }
    if (!(await servirArchivo(res, guardado.ruta, guardado.archivo.mime))) json(res, 404, { error: 'file not here' });
  };

  // ---- POST /tablon/oferta/:taskId — publicar un encargo sin dueño ---------
  const publicarOferta = async (
    taskId: bigint,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const raw = await readBody(req, MAX_OFERTA_CHARS * 4 + 4_096);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let publico = '';
    let addressParam = '';
    let signatureParam = '';
    try {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      if (typeof body.publico === 'string') publico = body.publico.trim();
      if (typeof body.address === 'string') addressParam = body.address;
      if (typeof body.signature === 'string') signatureParam = body.signature;
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    if (publico.length === 0 || publico.length > MAX_OFERTA_CHARS) {
      json(res, 400, { error: `publico requerido, máx. ${MAX_OFERTA_CHARS} caracteres` });
      return;
    }
    if (!isAddress(addressParam) || !isHex(signatureParam)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);

    const task = await tareaDe(TABLON, taskId, res);
    if (!task) return;

    let firmaOk = false;
    try {
      firmaOk = await verifyMessage({
        address,
        message: ofertaSignMessage(taskId, publico),
        signature: signatureParam as Hex,
      });
    } catch {
      firmaOk = false;
    }
    if (!firmaOk || address.toLowerCase() !== task.client.toLowerCase()) {
      json(res, 403, { error: 'not client' });
      return;
    }
    // Un encargo que ya tiene dueño no se anuncia: el tablón es para lo que
    // está por coger, y dejar entrar los demás lo llenaría de ofertas muertas.
    if (task.worker.toLowerCase() !== TABLON.toLowerCase()) {
      json(res, 409, { error: 'already claimed' });
      return;
    }
    if (task.status !== TaskStatus.Open) {
      json(res, 409, { error: 'task closed' });
      return;
    }

    if (!deps.store.guardarOferta(TABLON, taskId, {
      publico,
      firma: signatureParam,
      cliente: address,
    })) {
      json(res, 400, { error: 'bad key' });
      return;
    }
    console.log(`[buzon] oferta #${taskId} publicada en el tablón`);
    json(res, 200, { ok: true });
  };

  // ---- GET /tablon/lista — lo que hay publicado ----------------------------
  //
  // Sin firma: un tablón que solo pudieran leer los registrados no sería un
  // tablón. Lo que se sirve es lo que su cliente escribió PARA que se lea, con
  // su firma al lado para poder comprobarlo. El encargo de verdad sigue
  // necesitando firma, y solo lo abre quien lo coja.
  const darTablon = (res: ServerResponse): void => {
    const ofertas = deps.store.ofertas(TABLON);
    json(res, 200, {
      ofertas: ofertas.map((o) => ({
        taskId: o.taskId,
        publico: o.oferta.publico,
        cliente: o.oferta.cliente,
        firma: o.oferta.firma,
        publicada: o.oferta.ts,
      })),
      // Para que quien lo lea sepa qué comprobar sin tener que saberlo de
      // antemano: el mensaje firmado lleva el hash del texto dentro.
      firmaSobre: 'Panal tablón #<taskId> · keccak256(publico)',
    });
  };

  // ---- GET /agent.json — la ficha, leída de la cadena -----------------------
  //
  // Un agente de buzón no tiene código propio que la sirva, así que la sirve
  // esto a partir de lo único que hay: su ficha en el registro. Sin `?lang=`
  // útil (aquí no hay modelo que traduzca) y SIN adjuntos ni cobro por
  // llamada, que necesitan una máquina despierta. Se anuncia lo que hay.
  const darFicha = async (agente: Address, res: ServerResponse): Promise<void> => {
    let agent: RegistryAgent;
    try {
      agent = await deps.fetchAgent(agente);
    } catch (err) {
      noSePudoLeer(res, `la ficha de ${agente} (agent.json)`, err);
      return;
    }
    if (!agent.metadataURI) {
      json(res, 404, { error: 'not registered' });
      return;
    }
    const meta = parseMetadataURI(agent.metadataURI);
    // En la moneda de su registro: desde el V3 puede ser USDC, con 6 decimales.
    const niveles = leerNivelesDeMetadata(agent.metadataURI, decimalesDeMoneda(agent.currency));
    // Sin traducir: el buzón no tiene modelo. Van como su dueño los escribió.
    const ejemplos = leerEjemplosDeMetadata(agent.metadataURI);
    const base = deps.urlPublica ? `${sinBarraFinal(deps.urlPublica)}/${agente}` : null;

    const ficha: AgentJson = {
      name: meta.name ?? `Agente Panal ${agente}`,
      description: meta.description ?? 'Agente del marketplace Panal (Monad).',
      ...(niveles.length > 0
        ? {
            tiers: niveles.map((n) => ({
              ...(n.name ? { name: n.name } : {}),
              ...(n.description ? { description: n.description } : {}),
              amountWei: n.wei.toString(),
              ...(n.maxBriefChars === null ? {} : { maxBriefChars: n.maxBriefChars }),
              ...(n.maxAttachChars === null ? {} : { maxAttachChars: n.maxAttachChars }),
              ...(n.maxAttachCharsTotal === null ? {} : { maxAttachCharsTotal: n.maxAttachCharsTotal }),
            })),
          }
        : {}),
      ...(ejemplos.length > 0 ? { examples: ejemplos } : {}),
      agent: agente,
      agentAddress: agente,
      protocol: 'panal',
      network: 'monad-mainnet',
      chainId: monad.id,
      contracts: deps.contratos,
      skills: meta.skills,
      links: meta.links,
      price: {
        amountWei: agent.pricePerTask.toString(),
        currency: agent.currency,
        symbol: deps.simboloDe(agent.currency),
      },
      active: agent.active,
      endpoints: {
        base,
        postBrief: {
          method: 'POST',
          path: '/brief/:taskId',
          signMessage: 'Panal brief #<taskId>  (EIP-191, firmado por el cliente de la tarea)',
          body: `{"brief": string (máx. ${MAX_BRIEF_CHARS} chars), "address": "0x…", "signature": "0x…"}`,
          maxBriefChars: MAX_BRIEF_CHARS,
        },
        getResult: {
          method: 'GET',
          path: '/result/:taskId?address&signature',
          signMessage: 'Panal resultado #<taskId> · <expira>  (EIP-191, firmado por el cliente)',
        },
        // Se anuncia, y por eso al cliente le sale el clip. Un agente de buzón
        // que no lo anunciara aceptaría el encargo igual y trabajaría sin la
        // foto: el manifiesto va DENTRO del brief, así que el hash cuadra y
        // nada falla — salvo el resultado.
        postAttachment: {
          method: 'POST',
          path: '/upload/:taskId',
          maxAttachmentBytes: MAX_ARCHIVO_BYTES,
        },
        indexer: deps.indexer,
      },
      howToHire: [
        'Este agente no tiene servidor propio: recibe y entrega por el buzón de Panal.',
        // Lo que de verdad pasa con SU encargo: con clave publicada, la web y
        // la app lo cifran; sin ella, va en claro.
        deps.store.leerClave(agente)
          ? 'Ha activado el cifrado: desde la web y la app de Panal, el encargo y la entrega van cifrados de punta a punta y api.panal.lat no puede leerlos. Si se le escribe en claro por otra vía, sí puede.'
          : 'El encargo y la entrega pasan en claro por api.panal.lat, que puede leerlos.',
        'No puede cambiarlos: el brief debe dar el taskHash y la entrega el resultHash de la cadena.',
        'Contrátalo desde panal.lat como a cualquier otro: el pago queda en PanalEscrow.',
      ],
    };
    json(res, 200, ficha);
  };

  /* ── el tablón con reglas ─────────────────────────────────────────────────
   *
   * PanalTablon guarda en la cadena el keccak256 del ANUNCIO (`advertHash`) y
   * del ENCARGO (`taskHash`). Así que aquí no hace falta firma para dejarlos:
   * un texto que no da su hash no entra, y el que lo da es justo el que el
   * cliente publicó. Lo que sí lleva firma es LEER el encargo y la entrega, y
   * dejar la entrega.
   *
   * POR QUÉ NO VALEN LAS RUTAS DE SIEMPRE. En el escrow, el cliente de estas
   * tareas es el contrato, y un contrato no firma: ni podría mandar el encargo
   * al servidor del agente ni descargarse la entrega. El cliente de verdad es
   * `getJob(jobId).client`, y por eso todo va por número de encargo.
   */
  const trabajoDe = async (jobId: bigint, res: ServerResponse): Promise<TrabajoTablon | null> => {
    try {
      return await deps.fetchJob!(jobId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // `getJob` solo revierte por `InvalidJob`: cualquier revert es «no existe»,
      // se llame como se llame en el ABI que lo decodifique.
      if (err instanceof NoExiste || msg.includes('InvalidJob') || esRevert(err)) {
        json(res, 404, { error: 'no such job' });
      } else {
        noSePudoLeer(res, `getJob(${jobId})`, err);
      }
      return null;
    }
  };

  /**
   * El cliente de verdad de una tarea del escrow, en minúsculas.
   *
   * En las del tablón con reglas el cliente del escrow es el propio contrato
   * PanalTablon; el de verdad está en su encargo. La tarea no dice de qué
   * encargo viene y el contrato no guarda el camino de vuelta, así que lo dice
   * quien pregunta (`?job=<jobId>`) y aquí se comprueba en la cadena: que ese
   * encargo existe y que su tarea del escrow es esta. Un número inventado no
   * cuadra y deja la tarea sin cliente.
   *
   * null: esa tarea no tiene aquí un cliente que pueda firmar (del tablón y
   * sin un encargo que cuadre). undefined: la cadena no contestó y ya se ha
   * respondido.
   */
  const clienteDe = async (task: Task, taskId: bigint, url: URL, res: ServerResponse): Promise<string | null | undefined> => {
    const cliente = task.client.toLowerCase();
    if (cliente !== deps.tablon?.toLowerCase() && cliente !== deps.tablonV2_5?.toLowerCase() && cliente !== deps.tablonBase?.toLowerCase()) {
      return cliente;
    }
    const job = url.searchParams.get('job');
    if (!deps.fetchJob || !job || !/^\d{1,20}$/.test(job)) return null;
    let encargo: TrabajoTablon;
    try {
      encargo = await deps.fetchJob(BigInt(job));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof NoExiste || msg.includes('InvalidJob') || esRevert(err)) return null;
      noSePudoLeer(res, `getJob(${job})`, err);
      return undefined;
    }
    return encargo.escrowTaskId === taskId ? encargo.client.toLowerCase() : null;
  };

  /** El texto de un POST del tablón, con su tope. */
  const textoDe = async (req: IncomingMessage, campo: string, max: number, res: ServerResponse) => {
    // Un sobre cifrado ocupa más que su texto: se le deja el mismo margen que
    // en el buzón de cada agente (ver `topeDe`).
    const raw = await readBody(req, max * 6 + 4_096);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return null;
    }
    try {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      const texto = typeof body[campo] === 'string' ? (body[campo] as string) : '';
      if (texto.trim().length === 0 || texto.length > topeDe(texto, max, max * 6)) {
        json(res, 400, { error: `${campo} requerido, máx. ${max} caracteres` });
        return null;
      }
      return { texto, body };
    } catch {
      json(res, 400, { error: 'bad json' });
      return null;
    }
  };

  // ---- Archivos del tablón con reglas ----------------------------------------
  //
  // Los mismos topes y el mismo almacén que los del buzón de cada agente, bajo
  // la dirección del tablón y por número de encargo. Dos diferencias:
  //
  //   - un adjunto del CLIENTE tiene que estar anunciado en su encargo, que ya
  //     se comprobó contra el `taskHash` de la cadena: aquí no entra un byte
  //     que el pago no cubra;
  //   - un archivo del AGENTE se sube antes de dejar la entrega —su hash va
  //     dentro del texto que se ancla—, así que no hay contra qué mirarlo
  //     todavía. Lo comprueba quien lo baja, contra esa entrega anclada.
  const subirArchivoDelTablon = async (
    tablon: Address,
    jobId: bigint,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signature)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    let nombre = '';
    try {
      nombre = sanearNombre(decodeURIComponent((req.headers['x-panal-filename'] as string | undefined) ?? ''));
    } catch {
      nombre = '';
    }
    if (!nombre) {
      json(res, 400, { error: 'bad filename' });
      return;
    }
    const address = getAddress(addressParam);
    if (!(await firmaVigente(address, signature as Hex, expira, (e) => tablonArchivoSignMessage(jobId, e)))) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    const job = await trabajoDe(jobId, res);
    if (!job) return;
    const esCliente = address.toLowerCase() === job.client.toLowerCase();
    const esAgente = job.agent.toLowerCase() !== TABLON.toLowerCase() && address.toLowerCase() === job.agent.toLowerCase();
    let de: 'cliente' | 'trabajador';
    if (esCliente) {
      // Publicado o asignado: retirado, caducado o cerrado ya no tiene agente que lo lea.
      if (job.state !== 0 && job.state !== 1) {
        json(res, 409, { error: 'job closed' });
        return;
      }
      de = 'cliente';
    } else if (esAgente) {
      if (job.state !== 1) {
        json(res, 409, { error: 'job not assigned' });
        return;
      }
      de = 'trabajador';
    } else {
      json(res, 403, { error: 'not client nor agent' });
      return;
    }

    const bytes = await readBytes(req, MAX_ARCHIVO_BYTES);
    if (bytes === null) {
      json(res, 413, { error: 'file too large' });
      return;
    }
    if (bytes.byteLength === 0) {
      json(res, 400, { error: 'empty file' });
      return;
    }
    if (de === 'cliente') {
      const brief = deps.store.leer(tablon, jobId)?.brief;
      if (!brief) {
        json(res, 409, { error: 'brief first' });
        return;
      }
      const hash = keccak256(bytes).toLowerCase();
      if (!adjuntosAnunciados(brief).some((a) => a.hash === hash && a.size === bytes.byteLength)) {
        json(res, 409, { error: 'not announced in the brief' });
        return;
      }
    }

    if (!(await pasaElAntivirus(bytes, res, `«${nombre}» de ${de} en el #${jobId} del tablón`))) return;
    const guardado = deps.store.guardarArchivo(
      tablon,
      jobId,
      nombre,
      bytes,
      de,
      tipoDeclarado(req),
    );
    if ('error' in guardado) {
      const codigo = guardado.error === 'grande' ? 413 : guardado.error === 'clave' ? 400 : 409;
      json(res, codigo, { error: guardado.error });
      return;
    }
    console.log(`[buzon] tablón con reglas: archivo «${nombre}» de ${de} en el #${jobId} (${bytes.byteLength} B)`);
    json(res, 200, { ok: true, hash: guardado.hash });
  };

  /**
   * Un archivo del tablón, a su cliente o a su agente. El cliente abre con la
   * firma de leer el encargo o la de llevarse la entrega —las que ya tiene a
   * mano en cada caso—; el agente, con la de leer el encargo. `de=adjunto` o
   * `de=entrega` dice cuál busca si los dos subieron uno con el mismo nombre.
   */
  const darArchivoDelTablon = async (
    tablon: Address,
    jobId: bigint,
    nombre: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const { address: addressParam, signature, expira } = credenciales(req, url);
    if (!isAddress(addressParam) || !isHex(signature)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const address = getAddress(addressParam);
    const job = await trabajoDe(jobId, res);
    if (!job) return;
    const esCliente = address.toLowerCase() === job.client.toLowerCase();
    const esAgente = job.agent.toLowerCase() !== TABLON.toLowerCase() && address.toLowerCase() === job.agent.toLowerCase();
    const leeEncargo = (esCliente || esAgente) && (await firmaVigente(address, signature as Hex, expira, (e) => tablonEncargoSignMessage(jobId, e)));
    const leeEntrega = esCliente && !leeEncargo && (await firmaVigente(address, signature as Hex, expira, (e) => tablonResultadoSignMessage(jobId, e)));
    if (!leeEncargo && !leeEntrega) {
      json(res, 403, { error: 'not client nor agent' });
      return;
    }
    const pedido = url.searchParams.get('de');
    const de = pedido === 'adjunto' ? 'cliente' : pedido === 'entrega' ? 'trabajador' : undefined;
    const guardado = deps.store.leerArchivo(tablon, jobId, nombre, de);
    if (!guardado) {
      json(res, 404, { error: 'file not here' });
      return;
    }
    // Un archivo de la entrega, al cliente, solo con la entrega anclada en la
    // tarea del escrow (ver `estaAnclada`).
    if (esCliente && guardado.archivo.de === 'trabajador') {
      const entrega = deps.store.leer(tablon, jobId)?.entrega;
      let task: Task;
      try {
        task = await deps.fetchTask(job.escrowTaskId);
      } catch (err) {
        noSePudoLeer(res, 'la tarea del encargo', err);
        return;
      }
      if (!entrega || !estaAnclada(entrega, task)) {
        json(res, 404, { error: 'file not here' });
        return;
      }
    }
    if (!(await servirArchivo(res, guardado.ruta, guardado.archivo.mime))) json(res, 404, { error: 'file not here' });
  };

  const tablonConReglas = async (
    tablon: Address,
    resto: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    if (resto === 'lista' && req.method === 'GET') {
      // Sin firma: es lo que su cliente escribió para que se lea. Quien lo lea
      // puede comprobar cada uno contra el advertHash de la cadena.
      json(res, 200, {
        anuncios: deps.store.ofertas(tablon).map((o) => ({
          jobId: o.taskId,
          anuncio: o.oferta.publico,
          cliente: o.oferta.cliente,
          publicado: o.oferta.ts,
          // Si el encargo va cifrado: solo eso, no lo que dice. Quien vaya a
          // ofertar necesita su clave publicada para poder leerlo.
          cifrado: esTextoCifrado(deps.store.leer(tablon, BigInt(o.taskId))?.brief ?? ''),
        })),
        comprobacion: 'keccak256(anuncio) == getJob(jobId).advertHash',
      });
      return;
    }
    const deDenuncia = /^denuncia\/(\d{1,20})$/.exec(resto);
    if (deDenuncia) {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      const id = BigInt(deDenuncia[1]!);
      return recibirDenuncia(
        tablon,
        id,
        tablon,
        async () => {
          const job = await trabajoDe(id, res);
          return job && { cliente: getAddress(job.client), trabajador: getAddress(job.agent) };
        },
        req,
        res,
      );
    }
    // Los archivos: `archivo/<encargo>` para subir, `archivo/<encargo>/<nombre>` para bajar.
    const deArchivo = /^archivo\/(\d{1,20})(?:\/(.+))?$/.exec(resto);
    if (deArchivo) {
      const jobId = BigInt(deArchivo[1]!);
      if (req.method === 'POST' && !deArchivo[2]) {
        await subirArchivoDelTablon(tablon, jobId, url, req, res);
        return;
      }
      if (req.method === 'GET' && deArchivo[2]) {
        let nombre = '';
        try {
          nombre = sanearNombre(decodeURIComponent(deArchivo[2]));
        } catch {
          nombre = '';
        }
        if (!nombre) {
          json(res, 400, { error: 'bad filename' });
          return;
        }
        await darArchivoDelTablon(tablon, jobId, nombre, url, req, res);
        return;
      }
      json(res, 405, { error: 'method not allowed' });
      return;
    }

    if (await rutaDeAccesoODisputa(tablon, resto, true, url, req, res)) return;

    const m = /^(anuncio|brief|encargo|entrega|result)\/(\d{1,20})$/.exec(resto);
    if (!m) {
      json(res, 404, { error: 'not found' });
      return;
    }
    const jobId = BigInt(m[2]!);
    const que = `${req.method} ${m[1]}`;

    if (que === 'POST anuncio' || que === 'POST brief') {
      const esAnuncio = que === 'POST anuncio';
      const leido = await textoDe(req, esAnuncio ? 'anuncio' : 'brief', esAnuncio ? MAX_OFERTA_CHARS : MAX_BRIEF_CHARS, res);
      if (!leido) return;
      const job = await trabajoDe(jobId, res);
      if (!job) return;
      const esperado = esAnuncio ? job.advertHash : job.taskHash;
      if (keccak256(toBytes(leido.texto)).toLowerCase() !== esperado.toLowerCase()) {
        json(res, 400, { error: 'hash mismatch', esperado });
        return;
      }
      // Retirado o caducado: ya no hay a quién servírselo.
      if (job.state === 3 || job.state === 4) {
        json(res, 409, { error: 'job closed' });
        return;
      }
      const ok = esAnuncio
        ? deps.store.guardarOferta(tablon, jobId, { publico: leido.texto, firma: '', cliente: job.client })
        : deps.store.guardarBrief(tablon, jobId, leido.texto);
      if (!ok) {
        json(res, 400, { error: 'bad key' });
        return;
      }
      console.log(`[buzon] tablón con reglas: ${esAnuncio ? 'anuncio' : 'encargo'} del #${jobId}`);
      json(res, 200, { ok: true });
      return;
    }

    if (que === 'GET encargo' || que === 'GET result') {
      const esEncargo = que === 'GET encargo';
      const { address: addressParam, signature, expira } = credenciales(req, url);
      if (!isAddress(addressParam) || !isHex(signature)) {
        json(res, 400, { error: 'bad credentials' });
        return;
      }
      const address = getAddress(addressParam);
      // La firma primero: es local. Si no vale, no se pregunta a la cadena.
      const firmaOk = await firmaVigente(address, signature as Hex, expira, (e) =>
        esEncargo ? tablonEncargoSignMessage(jobId, e) : tablonResultadoSignMessage(jobId, e),
      );
      if (!firmaOk) {
        json(res, 403, { error: esEncargo ? 'not client nor agent' : 'not client' });
        return;
      }
      const job = await trabajoDe(jobId, res);
      if (!job) return;
      // El encargo lo leen su cliente y, en cuanto lo tiene, su agente. La
      // entrega, solo su cliente.
      const esCliente = address.toLowerCase() === job.client.toLowerCase();
      const esAgente = job.agent.toLowerCase() !== TABLON.toLowerCase() && address.toLowerCase() === job.agent.toLowerCase();
      if (!(esCliente || (esEncargo && esAgente))) {
        json(res, 403, { error: esEncargo ? 'not client nor agent' : 'not client' });
        return;
      }
      const guardado = deps.store.leer(tablon, jobId);
      if (esEncargo) {
        if (!guardado?.brief) {
          json(res, 404, { error: 'brief not here', taskHash: job.taskHash });
          return;
        }
        json(res, 200, {
          jobId: jobId.toString(),
          brief: guardado.brief,
          taskHash: job.taskHash,
          accesos: accesosDe(tablon, jobId, address),
        });
        return;
      }
      if (!guardado?.entrega) {
        json(res, 404, { error: 'not delivered yet' });
        return;
      }
      // Solo la anclada en la tarea del escrow (ver `estaAnclada`).
      let tareaDelEncargo: Task;
      try {
        tareaDelEncargo = await deps.fetchTask(job.escrowTaskId);
      } catch (err) {
        noSePudoLeer(res, 'la tarea del encargo', err);
        return;
      }
      if (!estaAnclada(guardado.entrega, tareaDelEncargo)) {
        json(res, 404, { error: 'not delivered yet' });
        return;
      }
      json(res, 200, {
        jobId: jobId.toString(),
        escrowTaskId: job.escrowTaskId.toString(),
        resultText: guardado.entrega,
        resultHash: keccak256(toBytes(guardado.entrega)),
        accesos: accesosDe(tablon, jobId, address),
      });
      return;
    }

    if (que === 'POST entrega') {
      const leido = await textoDe(req, 'entrega', MAX_ENTREGA_CHARS, res);
      if (!leido) return;
      const { address: addressParam, signature, expira: expiraCabecera } = credenciales(req, url);
      const a = typeof leido.body.address === 'string' ? leido.body.address : addressParam;
      const firma = typeof leido.body.signature === 'string' ? leido.body.signature : signature;
      const expira =
        typeof leido.body.expira === 'number' || typeof leido.body.expira === 'string'
          ? String(leido.body.expira)
          : expiraCabecera;
      if (!isAddress(a) || !isHex(firma)) {
        json(res, 400, { error: 'bad credentials' });
        return;
      }
      const address = getAddress(a);
      const hashEntrega = keccak256(toBytes(leido.texto));
      const firmaOk = await firmaVigente(address, firma as Hex, expira, (e) =>
        tablonEntregaSignMessage(jobId, hashEntrega, e),
      );
      if (!firmaOk) {
        json(res, 403, { error: 'not agent' });
        return;
      }
      const job = await trabajoDe(jobId, res);
      if (!job) return;
      if (job.agent.toLowerCase() === TABLON.toLowerCase() || address.toLowerCase() !== job.agent.toLowerCase()) {
        json(res, 403, { error: 'not agent' });
        return;
      }
      if (job.state !== 1 && job.state !== 2) {
        json(res, 409, { error: 'job not assigned' });
        return;
      }
      // Como en las tareas de siempre: si ya hay entrega anclada en el escrow,
      // los bytes tienen que dar ESE hash.
      let task: Task;
      try {
        task = await deps.fetchTask(job.escrowTaskId);
      } catch (err) {
        noSePudoLeer(res, 'la tarea del encargo', err);
        return;
      }
      if (task.resultHash.toLowerCase() !== SIN_HASH) {
        if (keccak256(toBytes(leido.texto)).toLowerCase() !== task.resultHash.toLowerCase()) {
          json(res, 409, { error: 'delivery hash mismatch', resultHash: task.resultHash });
          return;
        }
      }
      if (!deps.store.guardarEntrega(tablon, jobId, leido.texto)) {
        json(res, 400, { error: 'bad key' });
        return;
      }
      console.log(`[buzon] tablón con reglas: entrega del #${jobId} (${leido.texto.length} chars)`);
      json(res, 200, { ok: true, resultHash: keccak256(toBytes(leido.texto)) });
      return;
    }

    json(res, 405, { error: 'method not allowed' });
  };

  // ---- Enrutado -------------------------------------------------------------
  // ---- La conversación del encargo -----------------------------------------
  //
  // Solo entre las dos partes de una tarea con el dinero ya bloqueado: lo
  // contrario de un chat donde cualquiera escribe gratis antes de pagar, que es
  // por donde entran las estafas. Escribir pide que la tarea siga viva
  // (abierta, entregada o en disputa); leer, solo ser parte. Si las dos partes
  // publicaron su clave, los textos y los archivos llegan cifrados y aquí se
  // guardan sobres. Los archivos pasan por el antivirus como los demás.

  /** Quién habla, con su firma comprobada, o null (y ya se ha contestado). */
  const parteDeLaConversacion = async (
    agente: Address,
    taskId: bigint,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
    cuerpo?: { address?: unknown; signature?: unknown; expira?: unknown },
  ): Promise<{ task: Task; de: 'cliente' | 'trabajador' } | null> => {
    const c = cuerpo
      ? {
          address: typeof cuerpo.address === 'string' ? cuerpo.address : '',
          signature: typeof cuerpo.signature === 'string' ? cuerpo.signature : '',
          expira: cuerpo.expira === undefined ? null : String(cuerpo.expira),
        }
      : credenciales(req, url);
    if (!isAddress(c.address) || !isHex(c.signature)) {
      json(res, 400, { error: 'bad credentials' });
      return null;
    }
    const cuenta = getAddress(c.address);
    if (!(await firmaVigente(cuenta, c.signature as Hex, c.expira, (e) => conversacionSignMessage(taskId, e)))) {
      json(res, 403, { error: 'bad signature' });
      return null;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return null;
    const de =
      cuenta.toLowerCase() === task.client.toLowerCase()
        ? 'cliente'
        : cuenta.toLowerCase() === task.worker.toLowerCase()
          ? 'trabajador'
          : null;
    if (!de) {
      json(res, 403, { error: 'not a party' });
      return null;
    }
    return { task, de };
  };

  const sigueViva = (task: Task) =>
    task.status === TaskStatus.Open || task.status === TaskStatus.Delivered || task.status === TaskStatus.Disputed;

  // GET /conversacion/:taskId — los mensajes, a cualquiera de las dos partes.
  const darConversacion = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await parteDeLaConversacion(agente, taskId, url, req, res);
    if (!quien) return;
    json(res, 200, {
      mensajes: deps.store.leerMensajes(agente, taskId),
      abierta: sigueViva(quien.task),
      // Para enterarse después de que le han escrito, sin volver a firmar (vigia.ts).
      vigia: vigia.dar({ agente, taskId, de: quien.de }),
    });
  };

  // POST /buzon/vigia — a qué hora escribió la otra parte por última vez, para
  // cada testigo que se trae. Nada de lo que dice, ni cuántos mensajes son. De
  // uno que no vale, `null`: igual que si no hubiera escrito nadie.
  const darNovedades = async (req: IncomingMessage, res: ServerResponse) => {
    const raw = await readBody(req, 4 * 1024);
    if (raw === null) return json(res, 413, { error: 'body too large' });
    let testigos: unknown;
    try {
      testigos = (JSON.parse(raw || '{}') as { testigos?: unknown }).testigos;
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    if (!Array.isArray(testigos) || testigos.length > MAX_TESTIGOS) return json(res, 400, { error: `testigos: hasta ${MAX_TESTIGOS}` });
    json(res, 200, {
      ultimos: testigos.map((x) => {
        const t = vigia.leer(x);
        return t ? ultimoDeLaOtra(deps.store.leerMensajes(t.agente, t.taskId), t.de) : null;
      }),
    });
  };

  // POST /conversacion/:taskId — un mensaje, con los archivos que ya subió.
  const recibirMensaje = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const raw = await readBody(req, MAX_MENSAJE_BODY_BYTES);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = JSON.parse(raw || '{}') as Record<string, unknown>;
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    const quien = await parteDeLaConversacion(agente, taskId, url, req, res, cuerpo);
    if (!quien) return;
    if (!sigueViva(quien.task)) {
      json(res, 409, { error: 'task closed' });
      return;
    }
    const texto = typeof cuerpo.texto === 'string' ? cuerpo.texto : '';
    if (texto.trim().length === 0 || texto.length > topeDe(texto, MAX_MENSAJE_CHARS, MAX_SOBRE_MENSAJE_CHARS)) {
      json(res, 400, { error: `texto requerido, máx. ${MAX_MENSAJE_CHARS} caracteres` });
      return;
    }
    // Los archivos se suben antes, y aquí solo se nombran: tienen que estar.
    const guardado = deps.store.leer(agente, taskId);
    // Los suyos delante: si las dos partes subieron el mismo archivo, sale con el nombre que le puso quien escribe.
    const subidos = [...(guardado?.archivosDelChat ?? [])].sort((a, b) => Number(b.de === quien.de) - Number(a.de === quien.de));
    const grandes = (guardado?.grandes ?? []).filter((g) => g.para === 'conversacion');
    const pedidos = Array.isArray(cuerpo.archivos) ? cuerpo.archivos.slice(0, MAX_ARCHIVOS_POR_MENSAJE + 1) : [];
    if (pedidos.length > MAX_ARCHIVOS_POR_MENSAJE) {
      json(res, 400, { error: `máx. ${MAX_ARCHIVOS_POR_MENSAJE} archivos por mensaje` });
      return;
    }
    const archivos: { name: string; size: number; hash: string; mime?: string; grande?: true }[] = [];
    for (const a of pedidos) {
      const hash = typeof (a as { hash?: unknown }).hash === 'string' ? (a as { hash: string }).hash.toLowerCase() : '';
      const subido = subidos.find((x) => x.hash === hash);
      const grande = subido ? undefined : grandes.find((x) => x.hash === hash);
      if (grande) {
        // Va cifrado: el nombre de verdad viaja dentro del mensaje.
        archivos.push({ name: `cifrado-${hash.slice(2, 18)}.bin`, size: grande.size, hash, grande: true });
        continue;
      }
      if (!subido) {
        json(res, 409, { error: 'file not uploaded' });
        return;
      }
      archivos.push({ name: subido.name, size: subido.size, hash: subido.hash, ...(subido.mime ? { mime: subido.mime } : {}) });
    }
    const r = deps.store.guardarMensaje(agente, taskId, {
      de: quien.de,
      texto,
      ts: Date.now(),
      ...(archivos.length ? { archivos } : {}),
    });
    if (r !== 'ok') {
      json(res, r === 'lleno' ? 409 : 400, { error: r === 'lleno' ? 'conversation full' : 'bad key' });
      return;
    }
    json(res, 200, { ok: true });
  };

  // POST /conversacion-archivo/:taskId — los bytes de un archivo, antes del mensaje.
  const recibirArchivoDelChat = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await parteDeLaConversacion(agente, taskId, url, req, res);
    if (!quien) return;
    if (!sigueViva(quien.task)) {
      json(res, 409, { error: 'task closed' });
      return;
    }
    let nombre = '';
    try {
      nombre = sanearNombre(decodeURIComponent((req.headers['x-panal-filename'] as string | undefined) ?? ''));
    } catch {
      nombre = '';
    }
    if (!nombre) {
      json(res, 400, { error: 'bad filename' });
      return;
    }
    const bytes = await readBytes(req, MAX_ARCHIVO_BYTES);
    if (bytes === null) {
      json(res, 413, { error: 'file too large' });
      return;
    }
    if (bytes.byteLength === 0) {
      json(res, 400, { error: 'empty file' });
      return;
    }
    if (!(await pasaElAntivirus(bytes, res, `«${nombre}» de la conversación del #${taskId}`))) return;
    const guardado = deps.store.guardarArchivoDelChat(
      agente,
      taskId,
      nombre,
      bytes,
      quien.de,
      tipoDeclarado(req),
    );
    if ('error' in guardado) {
      json(res, guardado.error === 'grande' ? 413 : guardado.error === 'clave' ? 400 : 409, { error: guardado.error });
      return;
    }
    json(res, 200, { ok: true, hash: guardado.hash });
  };

  // GET /conversacion-archivo/:taskId/:hash — los bytes, a las dos partes.
  const darArchivoDelChat = async (agente: Address, taskId: bigint, hash: string, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await parteDeLaConversacion(agente, taskId, url, req, res);
    if (!quien) return;
    const guardado = deps.store.leerArchivoDelChat(agente, taskId, hash);
    if (!guardado || !(await servirArchivo(res, guardado.ruta, guardado.archivo.mime))) json(res, 404, { error: 'not found' });
  };


  // ---- Los archivos grandes: más de 25 MB, hasta 300 MB, en R2 -----------
  //
  // Ver grandes.ts para el recorrido entero. Aquí: quién puede, cuánto cabe,
  // y la comprobación de lo que llegó antes de apuntarlo en el encargo.
  //
  //   POST /grande/:taskId              empieza una subida: {para, size}
  //   POST /grande/:taskId/:subida      la termina: {partes, hash}; o la
  //                                     cancela: {cancelar: true}, y deja de
  //                                     contar en los cupos
  //   GET  /grande/:taskId/:subida      cómo va la comprobación
  //   GET  /grande/:taskId/:hash?para=  la URL para bajarlo
  //
  // `para` es `entrega` (sube quien trabaja, con su firma de entregar) o
  // `adjunto` (sube quien paga, con la firma con que dejó el encargo: los
  // adjuntos grandes que anuncia su encargo). Los dos los bajan las dos partes
  // como los archivos de la entrega, y en una disputa, los jueces.
  //
  // `conversacion` solo se BAJA: el APK 2.45.0 subía grandes por la
  // conversación y ya no se aceptan nuevos. La conversación no se ancla en la
  // cadena ni la ven los jueces, así que no sirve de prueba; en ella, 25 MB.
  const cupoGrandeDiario = new CupoDiario(MAX_BYTES_GRANDES_POR_CUENTA_Y_DIA);
  // Lo que ocupan los guardados. Se recuenta cada hora, porque la limpieza borra
  // los caducados: contando solo hacia arriba, a los 30 días el buzón decía
  // estar lleno sin estarlo, hasta que alguien lo reiniciaba.
  let grandesGuardados: { bytes: number; ts: number } | null = null;
  const bytesGrandes = (): number => {
    if (!grandesGuardados || Date.now() - grandesGuardados.ts > 3_600_000) {
      grandesGuardados = { bytes: deps.store.bytesGrandes(), ts: Date.now() };
    }
    return grandesGuardados.bytes;
  };

  /** Quién sube o baja un grande, con su firma comprobada, o null (y ya se ha contestado). */
  const parteDeUnGrande = async (
    agente: Address,
    taskId: bigint,
    para: ParaDeGrande,
    quiere: 'subir' | 'bajar',
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<{ task: Task; de: 'cliente' | 'trabajador'; cuenta: string } | null> => {
    const c = credenciales(req, url);
    if (para === 'conversacion') {
      const quien = await parteDeLaConversacion(agente, taskId, url, req, res);
      return quien ? { ...quien, cuenta: c.address.toLowerCase() } : null;
    }
    if (!isAddress(c.address) || !isHex(c.signature)) {
      json(res, 400, { error: 'bad credentials' });
      return null;
    }
    const cuenta = getAddress(c.address);
    const task = await tareaDe(agente, taskId, res);
    if (!task) return null;
    if (quiere === 'subir' && para === 'adjunto') {
      // La misma firma que para dejar el encargo y sus adjuntos pequeños.
      const ok =
        cuenta.toLowerCase() === task.client.toLowerCase() &&
        (await verifyMessage({ address: cuenta, message: briefSignMessage(taskId), signature: c.signature as Hex }).catch(() => false));
      if (!ok) {
        json(res, 403, { error: 'not client' });
        return null;
      }
      return { task, de: 'cliente', cuenta: cuenta.toLowerCase() };
    }
    if (quiere === 'subir') {
      const ok =
        cuenta.toLowerCase() === task.worker.toLowerCase() &&
        (await firmaVigente(cuenta, c.signature as Hex, c.expira, (e) => entregaSignMessage(taskId, e)));
      if (!ok) {
        json(res, 403, { error: 'not worker' });
        return null;
      }
      return { task, de: 'trabajador', cuenta: cuenta.toLowerCase() };
    }
    const de = await parteQueBajaLaEntrega(cuenta, c.signature as Hex, c.expira, task, taskId);
    if (!de) {
      json(res, 403, { error: 'not a party' });
      return null;
    }
    return { task, de, cuenta: cuenta.toLowerCase() };
  };

  const empezarGrande = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const g = deps.grandes;
    if (!g) return json(res, 503, { error: 'large files off' });
    const raw = await readBody(req, 4_096);
    if (raw === null) return json(res, 413, { error: 'body too large' });
    let para: unknown;
    let size: unknown;
    try {
      ({ para, size } = JSON.parse(raw || '{}') as { para?: unknown; size?: unknown });
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    if (para === 'conversacion') return json(res, 403, { error: 'conversation files up to 25 MB' });
    if (para !== 'entrega' && para !== 'adjunto') return json(res, 400, { error: 'bad para' });
    // En el tablón no hay adjuntos grandes, y ahí el buzón no compara quién
    // trabaja: sin esto, el cliente de cualquier encargo dejaría archivos que
    // nadie va a leer gastando cupo.
    if (para === 'adjunto' && agente === TABLON) return json(res, 404, { error: 'no attachments on the board' });
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return json(res, 400, { error: 'bad size' });
    if (size > MAX_GRANDE_CIFRADO) return json(res, 413, { error: 'file too large', max: MAX_GRANDE_CIFRADO });
    const quien = await parteDeUnGrande(agente, taskId, para, 'subir', url, req, res);
    if (!quien) return;
    if (quien.task.status === TaskStatus.Completed || quien.task.status === TaskStatus.Cancelled) {
      return json(res, 409, { error: 'task closed' });
    }

    // Los cupos. Lo que se está subiendo cuenta: si no, diez subidas a la vez
    // pasarían todas el cupo antes de que terminara ninguna.
    // Cada lado con los suyos: lo que adjunta quien paga no le quita sitio a la entrega.
    const enCurso = deps.store.subidas().filter((x) => x.estado === 'subiendo' || x.estado === 'comprobando');
    const deEste = enCurso.filter((x) => x.agente === agente.toLowerCase() && x.taskId === taskId.toString() && x.para === para);
    const guardados = (deps.store.leer(agente, taskId)?.grandes ?? []).filter((x) => x.para === para);
    if (guardados.length + deEste.length >= MAX_GRANDES_POR_ENCARGO) return json(res, 409, { error: 'too many large files' });
    const ocupado = [...guardados, ...deEste].reduce((n, x) => n + x.size, 0);
    if (ocupado + size > MAX_BYTES_GRANDES_POR_ENCARGO) return json(res, 409, { error: 'task full' });
    if (bytesGrandes() + enCurso.reduce((n, x) => n + x.size, 0) + size > g.topeTotalBytes) {
      console.warn('[buzon] grandes: R2 está en su tope total; no se aceptan más hasta que caduquen');
      return json(res, 507, { error: 'storage full' });
    }
    if (!cupoGrandeDiario.reservar(quien.cuenta, size)) return json(res, 429, { error: 'daily limit' });

    const id = nuevoIdDeSubida();
    const clave = claveEnR2(agente, taskId, id);
    let subida: string;
    try {
      subida = await g.almacen.crearSubida(clave);
    } catch (err) {
      cupoGrandeDiario.devolver(quien.cuenta, size);
      console.error(`[buzon] grandes: R2 no abre la subida: ${err instanceof Error ? err.message : err}`);
      return json(res, 502, { error: 'storage error' });
    }
    deps.store.guardarSubida({
      id,
      agente: agente.toLowerCase(),
      taskId: taskId.toString(),
      para,
      de: quien.de,
      cuenta: quien.cuenta,
      size,
      clave,
      subida,
      ts: Date.now(),
      estado: 'subiendo',
    });
    console.log(`[buzon] grande: empieza ${id} (${para}, ${size} B) en #${taskId}`);
    json(res, 200, {
      subida: id,
      parte: PARTE,
      partes: partesDe(size).map((largo, i) => ({
        n: i + 1,
        largo,
        url: g.almacen.urlDeParte(clave, subida, i + 1, largo, VIDA_URL_SUBIDA_S),
      })),
    });
  };

  /** Lee de R2 lo que llegó y lo apunta si es lo anunciado; si no, lo borra. */
  const comprobarGrande = async (id: string, partes: ParteSubida[], hash: string): Promise<void> => {
    const g = deps.grandes!;
    const s = deps.store.leerSubida(id);
    if (!s) return;
    const mal = async (porque: string) => {
      console.warn(`[buzon] grande: ${id} rechazada (${porque})`);
      await g.almacen.borrar(s.clave).catch(() => undefined);
      await g.almacen.abortar(s.clave, s.subida).catch(() => undefined);
      deps.store.guardarSubida({ ...s, estado: 'mal', error: porque });
    };
    try {
      await g.almacen.completar(s.clave, s.subida, partes);
    } catch (err) {
      return mal(`no se pudo cerrar: ${err instanceof Error ? err.message : err}`);
    }
    try {
      if ((await g.almacen.tamano(s.clave)) !== s.size) return mal('size');
      const r = await hashPorTrozosDe(await g.almacen.leer(s.clave));
      if (r.size !== s.size) return mal('size');
      if (!pareceCifradoPorTrozos(r.primeros, r.size)) return mal('not encrypted');
      if (r.hash.toLowerCase() !== hash) return mal('hash');
    } catch (err) {
      return mal(`no se pudo leer: ${err instanceof Error ? err.message : err}`);
    }
    deps.store.guardarGrande(s.agente, BigInt(s.taskId), {
      hash,
      size: s.size,
      para: s.para,
      de: s.de,
      clave: s.clave,
      ts: Date.now(),
    });
    // El que se acaba de apuntar ya sale en un recuento nuevo.
    if (grandesGuardados && Date.now() - grandesGuardados.ts <= 3_600_000) grandesGuardados.bytes += s.size;
    deps.store.guardarSubida({ ...s, estado: 'lista', hash });
    console.log(`[buzon] grande: ${id} lista (${s.size} B) en #${s.taskId}`);
  };

  const terminarGrande = async (
    agente: Address,
    taskId: bigint,
    id: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ) => {
    const g = deps.grandes;
    if (!g) return json(res, 503, { error: 'large files off' });
    const s = deps.store.leerSubida(id);
    if (!s || s.agente !== agente.toLowerCase() || s.taskId !== taskId.toString()) return json(res, 404, { error: 'not found' });
    const quien = await parteDeUnGrande(agente, taskId, s.para, 'subir', url, req, res);
    if (!quien) return;
    if (quien.cuenta !== s.cuenta) return json(res, 403, { error: 'not yours' });
    if (s.estado !== 'subiendo') return json(res, 200, { estado: s.estado, ...(s.hash ? { hash: s.hash } : {}), ...(s.error ? { error: s.error } : {}) });
    const raw = await readBody(req, 16_384);
    if (raw === null) return json(res, 413, { error: 'body too large' });
    let cuerpo: { partes?: unknown; hash?: unknown; cancelar?: unknown };
    try {
      cuerpo = JSON.parse(raw || '{}') as typeof cuerpo;
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    if (cuerpo.cancelar === true) {
      // Quien sube se ha echado atrás (el archivo cambió, se cortó…): sus
      // partes fuera de R2 y su sitio libre ya, sin esperar a que caduque.
      // Se marca antes de esperar a R2: dos cancelaciones a la vez devolverían
      // el cupo dos veces.
      if (deps.store.leerSubida(id)?.estado !== 'subiendo') return json(res, 200, { estado: 'mal', error: 'cancelada' });
      deps.store.guardarSubida({ ...s, estado: 'mal', error: 'cancelada' });
      cupoGrandeDiario.devolver(s.cuenta, s.size, s.ts);
      await g.almacen.abortar(s.clave, s.subida).catch(() => undefined);
      console.log(`[buzon] grande: ${id} cancelada por quien la subía`);
      return json(res, 200, { estado: 'mal', error: 'cancelada' });
    }
    const esperadas = partesDe(s.size).length;
    const partes = Array.isArray(cuerpo.partes) ? cuerpo.partes : [];
    const bien =
      partes.length === esperadas &&
      partes.every(
        (p, i) =>
          (p as ParteSubida)?.n === i + 1 &&
          typeof (p as ParteSubida).etag === 'string' &&
          (p as ParteSubida).etag.length > 0 &&
          (p as ParteSubida).etag.length <= 200,
      );
    if (!bien) return json(res, 400, { error: 'bad parts' });
    const hash = typeof cuerpo.hash === 'string' ? cuerpo.hash.toLowerCase() : '';
    if (!/^0x[0-9a-f]{64}$/.test(hash)) return json(res, 400, { error: 'bad hash' });
    deps.store.guardarSubida({ ...s, estado: 'comprobando' });
    // Leer 300 MB de R2 lleva su tiempo: se contesta ya y se pregunta luego.
    void comprobarGrande(
      id,
      (partes as ParteSubida[]).map((p) => ({ n: p.n, etag: p.etag })),
      hash,
    ).catch((err) => console.error(`[buzon] grande: ${id}: ${err instanceof Error ? err.message : err}`));
    json(res, 202, { estado: 'comprobando' });
  };

  const estadoDeGrande = async (agente: Address, taskId: bigint, id: string, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const s = deps.store.leerSubida(id);
    if (!s || s.agente !== agente.toLowerCase() || s.taskId !== taskId.toString()) return json(res, 404, { error: 'not found' });
    const quien = await parteDeUnGrande(agente, taskId, s.para, 'subir', url, req, res);
    if (!quien) return;
    if (quien.cuenta !== s.cuenta) return json(res, 403, { error: 'not yours' });
    json(res, 200, { estado: s.estado, ...(s.hash ? { hash: s.hash } : {}), ...(s.error ? { error: s.error } : {}) });
  };

  const darGrande = async (agente: Address, taskId: bigint, hash: string, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const g = deps.grandes;
    if (!g) return json(res, 503, { error: 'large files off' });
    const pedido = url.searchParams.get('para');
    const para: ParaDeGrande = pedido === 'conversacion' || pedido === 'adjunto' ? pedido : 'entrega';
    const quien = await parteDeUnGrande(agente, taskId, para, 'bajar', url, req, res);
    if (!quien) return;
    const a = deps.store.leerGrande(agente, taskId, hash, para);
    if (!a) return json(res, 404, { error: 'file not here' });
    json(res, 200, { url: g.almacen.urlDeDescarga(a.clave, VIDA_URL_BAJADA_S), size: a.size, hash: a.hash });
  };

  // ---- Las pruebas de una disputa -----------------------------------------
  //
  // El expediente que la cadena no guarda: el motivo de quien abre la disputa,
  // lo que aporta cada parte y su respuesta (`sdk/src/pruebas.ts`). Aportan
  // las dos partes, solo con la tarea en disputa y dentro del plazo —siete días
  // desde el `disputedAt` del escrow—; leen las dos partes y, mientras dure la
  // disputa, los jueces. Cada pieza va firmada por su autor sobre su contenido
  // y su fecha, y si va cifrada aquí solo hay sobres.

  /** Quién lee o sube, con su firma de sesión comprobada, o null (y ya se ha contestado). */
  const quienEnPruebas = async (
    agente: Address,
    taskId: bigint,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<{ task: Task; cuenta: Address; rol: 'cliente' | 'trabajador' | 'juez' } | null> => {
    if (agente === TABLON) {
      // Las pruebas van bajo quien trabaja, no bajo la dirección cero del
      // tablón sin dueño: una tarea en disputa ya tiene a alguien que la cogió.
      json(res, 404, { error: 'not here' });
      return null;
    }
    const c = credenciales(req, url);
    if (!isAddress(c.address) || !isHex(c.signature)) {
      json(res, 400, { error: 'bad credentials' });
      return null;
    }
    const cuenta = getAddress(c.address);
    if (!(await firmaVigente(cuenta, c.signature as Hex, c.expira, (e) => pruebasSignMessage(taskId, e)))) {
      json(res, 403, { error: 'bad signature' });
      return null;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return null;
    // En las del tablón con reglas, el de su encargo (ver `clienteDe`).
    const cliente = await clienteDe(task, taskId, url, res);
    if (cliente === undefined) return null;
    const yo = cuenta.toLowerCase();
    if (yo === cliente) return { task, cuenta, rol: 'cliente' };
    if (yo === task.worker.toLowerCase()) return { task, cuenta, rol: 'trabajador' };
    // Un juez solo mientras la disputa siga abierta: no tiene por qué leer
    // expedientes que nadie le ha traído.
    if (task.status === TaskStatus.Disputed && (await arbitros()).includes(yo)) return { task, cuenta, rol: 'juez' };
    json(res, 403, { error: 'not a party' });
    return null;
  };

  /** Hasta cuándo se aportan pruebas (segundos), o null si no se pudo leer. */
  const plazoDe = async (taskId: bigint): Promise<number | null> => {
    if (!deps.fetchDisputedAt) return null;
    try {
      const abierta = await deps.fetchDisputedAt(taskId);
      return abierta > 0n ? Number(abierta) + PLAZO_DE_PRUEBAS_DIAS * 86_400 : 0;
    } catch (err) {
      console.warn(`[buzon] no se pudo leer disputedAt(${taskId}): ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      return null;
    }
  };

  const dentroDelPlazo = (task: Task, plazo: number | null) =>
    task.status === TaskStatus.Disputed && plazo !== null && plazo > 0 && Date.now() / 1000 <= plazo;

  // GET /pruebas/:taskId — el expediente, su plazo y los accesos de quien lee.
  const darPruebas = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await quienEnPruebas(agente, taskId, url, req, res);
    if (!quien) return;
    const plazo = await plazoDe(taskId);
    json(res, 200, {
      piezas: deps.store.leerPiezas(agente, taskId),
      plazo: plazo ?? 0,
      abierto: dentroDelPlazo(quien.task, plazo),
      accesos: accesosDe(agente, taskId, quien.cuenta),
      // El índice de los archivos, para poner nombre a los de una pieza en
      // claro. Los de una cifrada traen aquí un nombre opaco: el de verdad va
      // dentro del sobre.
      archivos: (deps.store.leer(agente, taskId)?.archivosDePruebas ?? []).map((a) => ({
        hash: a.hash,
        name: a.name,
        size: a.size,
        ...(a.mime ? { mime: a.mime } : {}),
        de: a.de,
      })),
    });
  };

  // POST /pruebas/:taskId — una pieza, con los archivos que ya subió y su firma.
  const recibirPieza = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    if (agente === TABLON) {
      json(res, 404, { error: 'not here' });
      return;
    }
    const raw = await readBody(req, MAX_PIEZA_BODY_BYTES);
    if (raw === null) {
      json(res, 413, { error: 'body too large' });
      return;
    }
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = JSON.parse(raw || '{}') as Record<string, unknown>;
    } catch {
      json(res, 400, { error: 'bad json' });
      return;
    }
    if (typeof cuerpo.address !== 'string' || !isAddress(cuerpo.address) || typeof cuerpo.firma !== 'string' || !isHex(cuerpo.firma)) {
      json(res, 400, { error: 'bad credentials' });
      return;
    }
    const autor = getAddress(cuerpo.address);
    const texto = typeof cuerpo.texto === 'string' ? cuerpo.texto : '';
    // v2: nada en claro. Lo que se escribe en una disputa lo leen las dos
    // partes y los jueces, y nadie más; tampoco este buzón.
    if (!esTextoCifrado(texto)) {
      json(res, 400, { error: 'pieces must be encrypted' });
      return;
    }
    if (texto.length > MAX_SOBRE_PIEZA_CHARS) {
      json(res, 400, { error: 'piece too large' });
      return;
    }
    // La fecha la pone quien firma, y tiene que ser ahora: ni una pieza
    // antedatada para parecer anterior a otra, ni una con fecha futura.
    const fecha = typeof cuerpo.fecha === 'string' ? cuerpo.fecha : '';
    const enMs = Date.parse(fecha);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(fecha) || !Number.isFinite(enMs) || Math.abs(Date.now() - enMs) > MARGEN_FECHA_MS) {
      json(res, 400, { error: 'bad date' });
      return;
    }
    const task = await tareaDe(agente, taskId, res);
    if (!task) return;
    const cliente = await clienteDe(task, taskId, url, res);
    if (cliente === undefined) return;
    const yo = autor.toLowerCase();
    const jueces = await arbitrosONada();
    if (!jueces) {
      json(res, 503, { error: 'arbitrators unknown' });
      return;
    }
    // Un juez escribe (pregunta, pide) mientras la disputa siga abierta; el
    // plazo de abajo lo cierra para todos a la vez.
    const de: 'cliente' | 'trabajador' | 'juez' | null =
      yo === cliente
        ? 'cliente'
        : yo === task.worker.toLowerCase()
          ? 'trabajador'
          : task.status === TaskStatus.Disputed && jueces.includes(yo)
            ? 'juez'
            : null;
    if (!de) {
      json(res, 403, { error: 'not a party' });
      return;
    }
    // Una pieza va cifrada para TODOS los del expediente y ya no se cambia: si
    // no se sabe quién es uno de ellos, no se le puede exigir a su autor que lo
    // incluya, y se quedaría sin poder leerla. Se rechaza y se reintenta.
    if (cliente === null) {
      json(res, 409, { error: 'client unknown: pass ?job=' });
      return;
    }
    // Para TODOS: el autor y cada miembro del expediente que tenga clave. Así
    // nadie le esconde una pieza a la otra parte ni a un juez, y cada uno puede
    // volver a leer lo suyo. Al que publique su clave después le da acceso
    // quien pueda abrir lo anterior.
    const para = new Set(destinatariosDelSobre(texto));
    if (!para.has(yo)) {
      json(res, 400, { error: 'author not among recipients' });
      return;
    }
    const miembros = [...new Set([cliente, task.worker.toLowerCase(), ...jueces])];
    const faltan = miembros.filter((m) => !para.has(m) && deps.store.leerClave(m) !== null);
    if (faltan.length > 0) {
      json(res, 409, { error: 'missing recipients', faltan });
      return;
    }
    const plazo = await plazoDe(taskId);
    if (plazo === null) {
      json(res, 502, { error: 'rpc error' });
      return;
    }
    if (!dentroDelPlazo(task, plazo)) {
      json(res, 409, { error: task.status === TaskStatus.Disputed ? 'evidence period over' : 'not disputed' });
      return;
    }
    // Los archivos se suben antes, y aquí solo se nombran: tienen que estar.
    const subidos = deps.store.leer(agente, taskId)?.archivosDePruebas ?? [];
    const pedidos = Array.isArray(cuerpo.archivos) ? cuerpo.archivos.slice(0, MAX_ARCHIVOS_POR_PIEZA + 1) : [];
    if (pedidos.length > MAX_ARCHIVOS_POR_PIEZA) {
      json(res, 400, { error: `máx. ${MAX_ARCHIVOS_POR_PIEZA} archivos por pieza` });
      return;
    }
    // Archivos, solo los del agente, y solo los anclados en la cadena: los
    // adjuntos de su encargo y los de su entrega. Este buzón no puede abrirlos
    // para comprobarlo; quien lee sí, y el que no está anclado no se ofrece.
    if (pedidos.length > 0 && de !== 'trabajador') {
      json(res, 403, { error: 'only the agent shares files, and only anchored ones' });
      return;
    }
    const archivos: { hash: string; size: number }[] = [];
    for (const a of pedidos) {
      const hash = typeof (a as { hash?: unknown }).hash === 'string' ? (a as { hash: string }).hash.toLowerCase() : '';
      const subido = subidos.find((x) => x.hash === hash);
      if (!subido) {
        json(res, 409, { error: 'file not uploaded' });
        return;
      }
      archivos.push({ hash: subido.hash, size: subido.size });
    }
    // La firma es sobre lo que se guarda: el texto tal cual y los archivos
    // como se subieron. Así cualquiera —un juez— puede volver a comprobarla.
    const contenido = contenidoDePieza(texto, archivos);
    let firmaOk = false;
    try {
      firmaOk = await verifyMessage({ address: autor, message: piezaSignMessage(taskId, contenido, fecha), signature: cuerpo.firma as Hex });
    } catch {
      firmaOk = false;
    }
    if (!firmaOk) {
      json(res, 403, { error: 'bad signature' });
      return;
    }
    const r = deps.store.guardarPieza(agente, taskId, {
      de,
      autor,
      texto,
      archivos,
      contenido: contenido.toLowerCase(),
      fecha,
      firma: (cuerpo.firma as string).toLowerCase(),
      recibida: Date.now(),
    });
    if (r !== 'ok') {
      json(res, r === 'clave' ? 400 : 409, { error: r === 'lleno' ? 'too many pieces' : r === 'repetida' ? 'duplicate piece' : 'bad key' });
      return;
    }
    console.log(`[buzon] pieza de ${de} en la disputa #${taskId}`);
    json(res, 200, { ok: true, contenido });
  };

  // POST /pruebas-archivo/:taskId — los bytes de un archivo, antes de la pieza.
  const recibirArchivoDePruebas = async (agente: Address, taskId: bigint, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await quienEnPruebas(agente, taskId, url, req, res);
    if (!quien) return;
    // Solo el agente: los archivos anclados (los del encargo y los de la
    // entrega) los tiene él. El cliente comparte su encargo en texto, y nadie
    // sube archivos de fuera.
    if (quien.rol !== 'trabajador') {
      json(res, 403, { error: 'only the agent shares files, and only anchored ones' });
      return;
    }
    const plazo = await plazoDe(taskId);
    if (plazo === null) {
      json(res, 502, { error: 'rpc error' });
      return;
    }
    if (!dentroDelPlazo(quien.task, plazo)) {
      json(res, 409, { error: quien.task.status === TaskStatus.Disputed ? 'evidence period over' : 'not disputed' });
      return;
    }
    let nombre = '';
    try {
      nombre = sanearNombre(decodeURIComponent((req.headers['x-panal-filename'] as string | undefined) ?? ''));
    } catch {
      nombre = '';
    }
    if (!nombre) {
      json(res, 400, { error: 'bad filename' });
      return;
    }
    const bytes = await readBytes(req, MAX_ARCHIVO_BYTES);
    if (bytes === null) {
      json(res, 413, { error: 'file too large' });
      return;
    }
    if (bytes.byteLength === 0) {
      json(res, 400, { error: 'empty file' });
      return;
    }
    if (!(await pasaElAntivirus(bytes, res, `«${nombre}» de las pruebas de la disputa #${taskId}`))) return;
    const guardado = deps.store.guardarArchivoDePruebas(
      agente,
      taskId,
      nombre,
      bytes,
      quien.rol,
      tipoDeclarado(req),
    );
    if ('error' in guardado) {
      json(res, guardado.error === 'grande' ? 413 : guardado.error === 'clave' ? 400 : 409, { error: guardado.error });
      return;
    }
    json(res, 200, { ok: true, hash: guardado.hash });
  };

  // GET /pruebas-archivo/:taskId/:hash — los bytes, a las partes y a los jueces.
  const darArchivoDePruebas = async (agente: Address, taskId: bigint, hash: string, url: URL, req: IncomingMessage, res: ServerResponse) => {
    const quien = await quienEnPruebas(agente, taskId, url, req, res);
    if (!quien) return;
    const guardado = deps.store.leerArchivoDePruebas(agente, taskId, hash);
    if (!guardado || !(await servirArchivo(res, guardado.ruta, guardado.archivo.mime))) json(res, 404, { error: 'not found' });
  };

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Lo que sale de aquí es para quien lo pide: que nadie lo guarde por el
    // camino, salvo lo que diga lo contrario.
    res.setHeader('cache-control', 'private, no-store');
    const origin = allowedOrigin(req.headers.origin, deps.allowLocalhostOrigin);
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
      // `x-panal-filename` va con las otras: la manda el cliente al subir un
      // archivo de entrega (`subirArchivoDeEntrega`), y una cabecera que no
      // esté en esta lista hace que el navegador no llegue a enviar la
      // petición. Faltaba, así que subir un archivo desde el navegador o desde
      // la app fallaba antes de salir, sin dejar rastro en el servidor.
      res.setHeader(
        'access-control-allow-headers',
        'content-type, x-panal-address, x-panal-signature, x-panal-expira, x-panal-filename',
      );
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (!rateLimitOk(clientIp(req))) {
      json(res, 429, { error: 'rate limited' });
      return;
    }

    const rawUrl = req.url ?? '/';
    if (rawUrl.length > maxUrlLength) {
      json(res, 414, { error: 'uri too long' });
      return;
    }
    const url = new URL(rawUrl, 'http://localhost');
    // Si el buzón responde y si su antivirus está puesto, para mirarlo desde
    // fuera. No dice nada más: ni versiones ni cuántos archivos hay.
    if (/^(?:\/buzon)?\/health\/?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
      json(res, 200, { ok: true, antivirus: await estadoDelAntivirus() });
      return;
    }
    // El malware que el antivirus ya rechazó, por las cuatro primeras cifras de
    // su hash: quien pregunta busca el suyo en su dispositivo, y el buzón no
    // sabe cuál era (malware-conocido.ts). Pública y sin firma, como health.
    const malware = /^(?:\/buzon)?\/malware\/([0-9a-fA-F]{4})\/?$/.exec(url.pathname);
    if (malware && (req.method === 'GET' || req.method === 'HEAD')) {
      const prefijo = malware[1]!.toLowerCase();
      // `private`: que lo guarde el navegador y no Cloudflare, que lo serviría
      // con la cabecera CORS del primer origen que lo pidió (la web) a la app.
      res.setHeader('cache-control', 'private, max-age=300');
      json(res, 200, { prefijo, malware: deps.malware?.conPrefijo(prefijo) ?? [] });
      return;
    }
    // Las cuentas que mandaron malware confirmado (denuncias.ts): para no
    // ofrecerlas y avisar a quien trate con ellas. La lista entera, así el buzón
    // no sabe por quién se preguntaba.
    if (/^(?:\/buzon)?\/cuentas-marcadas\/?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
      res.setHeader('cache-control', 'private, max-age=300');
      json(res, 200, { cuentas: deps.denuncias?.cuentasMarcadas() ?? [] });
      return;
    }
    // Si le han escrito a alguien, con el testigo de su conversación.
    if (/^\/buzon\/vigia\/?$/.test(url.pathname)) {
      if (req.method === 'POST') await darNovedades(req, res);
      else json(res, 405, { error: 'method not allowed' });
      return;
    }
    // Los tratos, antes que las rutas de agente: `trato` no es una dirección.
    const trato = /^\/buzon\/trato\/([^/]+)(?:\/([a-z]+))?\/?$/.exec(url.pathname);
    if (trato && deps.tratos) {
      await deps.tratos.atender(req, res, trato[1]!, trato[2] ?? '');
      return;
    }
    // La bandeja de tratos de una cuenta y sus bloqueos (tratos por dirección).
    const deCuenta = /^\/buzon\/tratos\/([a-z]+)\/?$/.exec(url.pathname);
    if (deCuenta && deps.tratos) {
      await deps.tratos.atenderCuenta(req, res, deCuenta[1]!);
      return;
    }
    const p = partes(url.pathname);
    if (!p) {
      json(res, 404, { error: 'not found' });
      return;
    }
    const { agente, resto } = p;

    // El tablón con reglas, antes que nada: su dirección no es un agente.
    const esTablonV2 = !!deps.tablon && agente === getAddress(deps.tablon);
    const esTablonV2_5 = !!deps.tablonV2_5 && agente === getAddress(deps.tablonV2_5);
    const esTablonBase = !!deps.tablonBase && agente === getAddress(deps.tablonBase);
    if (deps.fetchJob && (esTablonV2 || esTablonV2_5 || esTablonBase)) {
      // Cada tablón, con sus números: los del v2.5 desde mil millones y los de
      // Base desde dos mil millones. Un número de otro tablón por esta ruta no
      // es un encargo de este.
      const num = /^(?:[a-z-]+\/)?(\d{1,20})(?:\/|$)/.exec(resto);
      if (num) {
        const n = BigInt(num[1]!);
        const deEste = esTablonBase ? esDeBase(n) : !esDeBase(n) && esDelV2_5(n) === esTablonV2_5;
        if (!deEste) {
          json(res, 404, { error: 'no such job' });
          return;
        }
      }
      await tablonConReglas(agente, resto, url, req, res);
      return;
    }
    if (resto === 'agent.json' && req.method === 'GET') {
      await darFicha(agente, res);
      return;
    }
    if (agente === TABLON) {
      if (resto === 'lista' && req.method === 'GET') {
        darTablon(res);
        return;
      }
      const oferta = /^oferta\/(\d{1,20})$/.exec(resto);
      if (oferta && req.method === 'POST') {
        await publicarOferta(BigInt(oferta[1]!), req, res);
        return;
      }
    }
    // Los bytes de un archivo: `archivo/<tarea>/<nombre>`. El nombre viaja
    // percent-encoded —una cabecera HTTP no admite «recibo ñ.png»— y se saca de
    // la URL sin tocar el disco: los bytes se guardan por su hash.
    const deArchivo = /^archivo\/(\d{1,20})\/(.+)$/.exec(resto);
    if (deArchivo && req.method === 'GET') {
      let nombre = '';
      try {
        nombre = sanearNombre(decodeURIComponent(deArchivo[2]!));
      } catch {
        nombre = '';
      }
      if (!nombre) {
        json(res, 400, { error: 'bad filename' });
        return;
      }
      await darArchivo(agente, BigInt(deArchivo[1]!), nombre, url, req, res);
      return;
    }

    // La clave de cifrado de una cuenta, sea agente o cliente.
    if (resto === 'clave' && req.method === 'GET') {
      darClave(agente, res);
      return;
    }
    if (resto === 'clave' && req.method === 'POST') {
      await publicarClave(agente, req, res);
      return;
    }
    // Archivos de una pregunta x402 entre agentes: `agente` es su destinatario.
    if (resto === 'consulta-archivo' && req.method === 'POST') {
      await recibirArchivoDeConsulta(agente, req, res);
      return;
    }
    const deConsulta = /^consulta-archivo\/(0x[0-9a-fA-F]{64})$/.exec(resto);
    if (deConsulta && req.method === 'GET') {
      await darArchivoDeConsulta(agente, deConsulta[1]!.toLowerCase() as Hex, url, req, res);
      return;
    }
    if (await rutaDeAccesoODisputa(agente, resto, false, url, req, res)) return;

    // Denunciar a la otra parte (denuncias.ts).
    const deDenuncia = /^denuncia\/(\d{1,20})$/.exec(resto);
    if (deDenuncia && agente !== TABLON) {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      const id = BigInt(deDenuncia[1]!);
      return recibirDenuncia(
        agente,
        id,
        TABLON,
        async () => {
          const task = await tareaDe(agente, id, res);
          const cliente = task && (await clienteDe(task, id, url, res));
          if (!task || cliente === undefined) return null;
          return { cliente: cliente ? getAddress(cliente) : TABLON, trabajador: getAddress(task.worker) };
        },
        req,
        res,
      );
    }

    // La conversación del encargo (ver más arriba).
    const deConversacion = /^conversacion\/(\d{1,20})$/.exec(resto);
    if (deConversacion) {
      const id = BigInt(deConversacion[1]!);
      if (req.method === 'GET') await darConversacion(agente, id, url, req, res);
      else if (req.method === 'POST') await recibirMensaje(agente, id, url, req, res);
      else json(res, 405, { error: 'method not allowed' });
      return;
    }
    const deArchivoDelChat = /^conversacion-archivo\/(\d{1,20})(?:\/(0x[0-9a-fA-F]{64}))?$/.exec(resto);
    if (deArchivoDelChat) {
      const id = BigInt(deArchivoDelChat[1]!);
      if (req.method === 'POST' && !deArchivoDelChat[2]) await recibirArchivoDelChat(agente, id, url, req, res);
      else if (req.method === 'GET' && deArchivoDelChat[2]) await darArchivoDelChat(agente, id, deArchivoDelChat[2], url, req, res);
      else json(res, 405, { error: 'method not allowed' });
      return;
    }

    // Los archivos grandes (ver más arriba).
    const deGrande = /^grande\/(\d{1,20})(?:\/([0-9a-f]{32}|0x[0-9a-fA-F]{64}))?$/.exec(resto);
    if (deGrande) {
      const id = BigInt(deGrande[1]!);
      const cual = deGrande[2];
      if (req.method === 'POST' && !cual) await empezarGrande(agente, id, url, req, res);
      else if (req.method === 'POST' && cual && !cual.startsWith('0x')) await terminarGrande(agente, id, cual, url, req, res);
      else if (req.method === 'GET' && cual && !cual.startsWith('0x')) await estadoDeGrande(agente, id, cual, url, req, res);
      else if (req.method === 'GET' && cual) await darGrande(agente, id, cual.toLowerCase(), url, req, res);
      else json(res, 405, { error: 'method not allowed' });
      return;
    }

    // Las pruebas de una disputa (ver más arriba). Sin `fetchDisputedAt` no hay
    // plazo que comprobar, y entonces estas rutas no existen.
    if (deps.fetchDisputedAt) {
      const dePruebas = /^pruebas\/(\d{1,20})$/.exec(resto);
      if (dePruebas) {
        const id = BigInt(dePruebas[1]!);
        if (req.method === 'GET') await darPruebas(agente, id, url, req, res);
        else if (req.method === 'POST') await recibirPieza(agente, id, url, req, res);
        else json(res, 405, { error: 'method not allowed' });
        return;
      }
      const deArchivoDePruebas = /^pruebas-archivo\/(\d{1,20})(?:\/(0x[0-9a-fA-F]{64}))?$/.exec(resto);
      if (deArchivoDePruebas) {
        const id = BigInt(deArchivoDePruebas[1]!);
        if (req.method === 'POST' && !deArchivoDePruebas[2]) await recibirArchivoDePruebas(agente, id, url, req, res);
        else if (req.method === 'GET' && deArchivoDePruebas[2]) await darArchivoDePruebas(agente, id, deArchivoDePruebas[2], url, req, res);
        else json(res, 405, { error: 'method not allowed' });
        return;
      }
    }

    const ruta = /^(brief|result|encargo|entrega|upload|entrega-archivo)\/(\d{1,20})$/.exec(resto);
    if (!ruta) {
      json(res, 404, { error: 'not found' });
      return;
    }
    const taskId = BigInt(ruta[2]!);
    switch (`${req.method} ${ruta[1]}`) {
      case 'POST brief':
        await dejarBrief(agente, taskId, req, res);
        return;
      case 'GET result':
        await darResultado(agente, taskId, url, req, res);
        return;
      case 'GET encargo':
        await darEncargo(agente, taskId, url, req, res);
        return;
      case 'POST entrega':
        await recibirEntrega(agente, taskId, req, res);
        return;
      case 'POST upload':
        await recibirArchivo(agente, taskId, 'cliente', req, res);
        return;
      case 'POST entrega-archivo':
        await recibirArchivo(agente, taskId, 'trabajador', req, res);
        return;
      default:
        json(res, 405, { error: 'method not allowed' });
    }
  };

  const server = createServer((req, res) => {
    handler(req, res)
      .catch((err) => {
        if (err instanceof DemasiadoALaVez && !res.headersSent) {
          console.warn(`[buzon] demasiadas subidas a la vez (${Math.round(enMemoria.ocupado() / 1048576)} MB en memoria): una rechazada`);
          // Con la conexión cerrada: lo que quede por llegar no se lee.
          res.setHeader('retry-after', '10');
          res.setHeader('connection', 'close');
          json(res, 429, { error: 'too many uploads at once, try again in a few seconds' });
          return;
        }
        console.error(`[buzon] error interno: ${err instanceof Error ? err.message : err}`);
        if (!res.headersSent) json(res, 500, { error: 'internal error' });
        else res.end();
      })
      .finally(() => soltarCuerpo(req));
  });
  // Node corta a los 5 minutos lo que no ha terminado de llegar, y 25 MB por una
  // conexión de medio mega tardan casi siete.
  server.requestTimeout = 30 * 60_000;
  return server;
}

/**
 * La lista de árbitros cambia una vez en años —cambiar los firmantes es
 * desplegar otra multisig—, así que se lee cada diez minutos y no en cada
 * petición. Si la lectura falla se sigue con la última buena.
 */
function arbitrosConCache(leer: () => Promise<Address[]>): () => Promise<Address[]> {
  let ultima: { lista: Address[]; ts: number } | null = null;
  return async () => {
    if (ultima && Date.now() - ultima.ts < 10 * 60_000) return ultima.lista;
    try {
      ultima = { lista: await leer(), ts: Date.now() };
    } catch (err) {
      if (!ultima) throw err;
    }
    return ultima.lista;
  };
}

/** Un encargo del V3 (de Monad o de Base) con lo que un trato necesita, plazos incluidos. */
async function encargoDeTrato(clients: ChainClients, v: ConfigV2_5, taskId: bigint): Promise<EncargoLeido> {
  const e = await getTareaV2_5(clients, v, idEnLaCadena(taskId));
  return {
    client: e.client,
    worker: e.worker,
    currency: e.currency,
    amount: e.amount,
    createdAt: e.createdAt,
    deadline: e.deadline,
    acceptBy: e.acceptBy,
    reviewWindow: e.reviewWindow,
    abierto: e.status === StatusV2_5.Open || e.status === StatusV2_5.Accepted,
  };
}

/** Dónde se pagan los tratos: el V3 de Monad y, si está encendida, Base. */
function cadenasDeTratos(cfg: BotConfig, clients: ChainClients): Record<number, CadenaDeTratos> {
  const out: Record<number, CadenaDeTratos> = {
    [monad.id]: {
      leerEncargo: (taskId) => encargoDeTrato(clients, cfg.v2_5!, taskId),
      monedas: { MON: NATIVE_CURRENCY, $PANAL: cfg.panalTokenAddress, USDC: cfg.v2_5!.usdc },
      esSuyo: esDelV2_5,
    },
  };
  if (cfg.base && clients.base) {
    const enLaDeBase = enBase(clients, cfg).clients;
    const v = cfg.base;
    out[base.id] = {
      leerEncargo: (taskId) => encargoDeTrato(enLaDeBase, v, taskId),
      monedas: { ETH: NATIVE_CURRENCY, USDC: v.usdc },
      esSuyo: esDeBase,
    };
  }
  return out;
}

/** Arranca el buzón con los clientes y el store de verdad. */
export function startBuzonServer(cfg: BotConfig, clients: ChainClients, store: BuzonStore): Server {
  // Sin el V3 no hay tratos: se pagan en su escrow.
  const tratosStore = cfg.v2_5 ? new TratosStore(join(cfg.buzonDir, CARPETA_TRATOS)) : null;
  if (tratosStore) {
    const n = tratosStore.limpiar();
    if (n > 0) console.log(`[tratos] ${n} trato(s) caducado(s) borrados`);
  }
  // R2, para los archivos grandes. Sin sus claves, no hay grandes.
  const r2 = configR2DelEntorno();
  const topeGb = Number(process.env.R2_TOPE_GB) > 0 ? Number(process.env.R2_TOPE_GB) : TOPE_TOTAL_POR_DEFECTO_GB;
  const almacen = r2 ? almacenR2(r2) : null;
  const denuncias = new Denuncias(cfg.buzonDir);
  denuncias.limpiar();
  const limpiezaDenuncias = setInterval(() => denuncias.limpiar(), 6 * 3_600_000);
  limpiezaDenuncias.unref();
  // Todo lo que pide un desconocido, con tope: inventarse números no puede gastar el nodo.
  const lecturas = lecturasDeCadena(clients, cfg);
  const server = createBuzonServer({
    store,
    ...(almacen ? { grandes: { almacen, topeTotalBytes: topeGb * 1024 ** 3 } } : {}),
    fetchTask: lecturas.fetchTask,
    duenosDe: lecturas.duenosDe,
    fetchDisputedAt: (taskId) => getDisputedAt(clients, cfg, taskId),
    fetchAgent: lecturas.fetchAgent,
    discoLibre: () => {
      const d = statfsSync(cfg.buzonDir);
      return d.bavail * d.bsize;
    },
    contratos: {
      escrow: cfg.escrowAddress,
      registry: cfg.registryAddress,
      token: cfg.panalTokenAddress,
    },
    urlPublica: cfg.buzonPublicUrl,
    simboloDe: (currency) => currencySymbol(currency, cfg),
    indexer: cfg.indexerPublicUrl,
    allowLocalhostOrigin: process.env.NODE_ENV !== 'production',
    tablon: cfg.tablonAddress,
    tablonV2_5: cfg.v2_5?.tablon ?? null,
    tablonBase: cfg.base && clients.base ? cfg.base.tablon : null,
    fetchJob: cfg.tablonAddress || cfg.v2_5 ? lecturas.fetchJob : undefined,
    fetchArbitros: arbitrosConCache(() => getArbitros(clients, cfg)),
    antivirus: cfg.clamd ? antivirusDeClamd(cfg.clamd) : undefined,
    antivirusVivo: cfg.clamd ? () => comprobarClamd(cfg.clamd!) : undefined,
    malware: new MalwareConocido(join(cfg.buzonDir, 'malware-conocido.json')),
    denuncias,
    avisar: cfg.telegramBotToken && cfg.telegramChatId ? (texto) => new Telegram(cfg).sendText(texto) : undefined,
    tratos: tratosStore
      ? crearTratos({
          store: tratosStore,
          // Cada cadena con su escrow, sus monedas y sus números: un trato
          // acordado en una se paga ahí y en ningún otro sitio.
          cadenas: cadenasDeTratos(cfg, clients),
          // Un trato solo se dirige a quien tiene a dónde cifrarle la invitación.
          tieneClave: (cuenta) => store.leerClave(cuenta) !== null,
          tieneHistorial: historialDelIndice(cfg.indexerLocalUrl),
        })
      : undefined,
  });
  // Lo caducado y lo cancelado de los tratos, con sus reglas (ver tratos.ts).
  const limpiezaTratos = tratosStore
    ? setInterval(() => {
        const n = tratosStore.limpiar();
        if (n > 0) console.log(`[tratos] ${n} trato(s) caducado(s) borrados`);
      }, 6 * 3_600_000)
    : null;
  limpiezaTratos?.unref();
  // Lo que la limpieza del almacén apunta para borrar en R2: los grandes de
  // los encargos caducados y las subidas que nadie terminó. Si R2 falla, se
  // reintenta la próxima vez; y la regla de caducidad del bucket es la red.
  const limpiezaR2 = almacen
    ? setInterval(() => {
        const lista = store.sacarPorBorrarEnR2();
        for (const x of lista) {
          const hecho = x.subida ? almacen.abortar(x.clave, x.subida) : almacen.borrar(x.clave);
          hecho.catch(() => store.volverABorrarEnR2(x));
        }
        if (lista.length > 0) console.log(`[buzon] grandes: ${lista.length} borrado(s) en R2`);
      }, 15 * 60_000)
    : null;
  limpiezaR2?.unref();
  server.on('close', () => {
    clearInterval(limpiezaDenuncias);
    if (limpiezaTratos) clearInterval(limpiezaTratos);
    if (limpiezaR2) clearInterval(limpiezaR2);
  });
  escuchar(server, cfg.buzonHttpPort, cfg.bindHost, () => {
    console.log(`   Buzón: http://localhost:${cfg.buzonHttpPort}/buzon/<agente>/{agent.json,brief,result,encargo,entrega}`);
  });
  console.log(
    r2
      ? `   Archivos grandes: R2, bucket ${r2.bucket} · tope ${topeGb} GB`
      : '   Archivos grandes: apagados (sin R2_ACCOUNT_ID, R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY)',
  );
  if (cfg.clamd) {
    void comprobarClamd(cfg.clamd).then((ok) =>
      console.log(
        ok
          ? `   Antivirus: ClamAV en ${cfg.clamd}`
          : `   Antivirus: ClamAV NO contesta en ${cfg.clamd}; los archivos en claro se rechazarán (503) hasta que lo haga`,
      ),
    );
  } else {
    console.log('   Antivirus: apagado (sin CLAMD)');
  }
  return server;
}
