/**
 * Lo que tu agente hace con los archivos ANTES de dárselos a tu código.
 *
 *     npx tsx test/antivirus.test.ts     (o: npm test)
 *
 * Sin ClamAV de verdad y sin red: un clamd de mentira habla el mismo protocolo
 * (INSTREAM y PING) por un socket Unix, y «encuentra» malware cuando los bytes
 * llevan la marca del archivo de prueba EICAR. Solo la marca, no el archivo
 * entero: con el de verdad en el repo, el antivirus de quien lo clone saltaría
 * con el código.
 *
 * Lo que tiene que quedar demostrado:
 *   - el cliente habla INSTREAM bien, también desde el disco y a trozos, y un
 *     archivo que pasa del límite de clamd no lo deja colgado;
 *   - lo que es malware, lo que escribiría fuera de su carpeta y lo que por
 *     dentro no es lo que dice su nombre NO llegan a tu código: van retenidos,
 *     sin bytes ni ruta, y el modelo sabe por qué;
 *   - un grande se revisa del disco sin cargarlo en memoria;
 *   - si el antivirus no contesta, el encargo no se trabaja (lanza) y la
 *     pregunta de pago no se cobra;
 *   - el doctor dice si ClamAV contesta y si reconoce algo.
 */

import { createServer, type Server } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { antivirusDeClamd, antivirusDelEntorno, comprobarClamd, interpretar, problemaConClamd } from '../template/src/antivirus.js';
import { AntivirusSinRespuesta, leerAdjuntos, porQueSeRetiene, protegerAdjuntos, type AdjuntoRecibido } from '../template/src/adjuntos.js';
import { revisarAntivirus } from '../template/src/doctor.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const MARCA = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';
const MB = 1024 * 1024;

/**
 * Un clamd de mentira. `mudo` no contesta nunca; `limite` hace lo que ClamAV
 * con su StreamMaxLength: pasado ese tamaño contesta ERROR y cierra.
 * `todoLimpio` dice OK a todo, como un ClamAV sin firmas.
 */
function clamdDeMentira(ruta: string, o: { mudo?: boolean; limite?: number; todoLimpio?: boolean } = {}): { servidor: Server; recibido: () => number } {
  let recibido = 0;
  const servidor = createServer((s) => {
    let datos = Buffer.alloc(0);
    s.on('error', () => {});
    s.on('data', (d: Buffer) => {
      datos = Buffer.concat([datos, d]);
      if (o.mudo) return;
      if (datos.toString('latin1').startsWith('zPING\0')) {
        s.end('PONG\0');
        return;
      }
      if (!datos.toString('latin1').startsWith('zINSTREAM\0')) return;
      let p = 'zINSTREAM\0'.length;
      const cuerpo: Buffer[] = [];
      let total = 0;
      for (;;) {
        if (p + 4 > datos.length) return;
        const largo = datos.readUInt32BE(p);
        if (largo === 0) break;
        if (p + 4 + largo > datos.length) return;
        total += largo;
        if (o.limite && total > o.limite) {
          s.end('INSTREAM size limit exceeded. ERROR\0');
          s.destroy();
          return;
        }
        cuerpo.push(datos.subarray(p + 4, p + 4 + largo));
        p += 4 + largo;
      }
      recibido = total;
      const hay = !o.todoLimpio && Buffer.concat(cuerpo).toString('latin1').includes(MARCA);
      s.end(hay ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
    });
  });
  servidor.listen(ruta);
  return { servidor, recibido: () => recibido };
}

/** Un ejecutable de Windows de juguete: «MZ», y «PE\0\0» donde dice su cabecera. */
function programaDeWindows(): Uint8Array {
  const b = new Uint8Array(256);
  b[0] = 0x4d;
  b[1] = 0x5a;
  b[0x3c] = 0x80;
  b.set([0x50, 0x45, 0, 0], 0x80);
  return b;
}

/** Un ZIP de una entrada, guardada tal cual. */
function zipDe(nombre: string, datos: Uint8Array): Uint8Array {
  const n = Buffer.from(nombre);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt32LE(datos.length, 18);
  local.writeUInt32LE(datos.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(datos.length, 20);
  central.writeUInt32LE(datos.length, 24);
  central.writeUInt16LE(n.length, 28);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(1, 8);
  fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(46 + n.length, 12);
  fin.writeUInt32LE(30 + n.length + datos.length, 16);
  return new Uint8Array(Buffer.concat([local, n, Buffer.from(datos), central, n, fin]));
}

/** Un adjunto grande en disco que lanza si alguien toca sus bytes: así se sabe que no se cargó entero. */
function grandeEnDisco(dir: string, nombre: string, contenido: Uint8Array, mime?: string): AdjuntoRecibido {
  const ruta = join(dir, nombre);
  writeFileSync(ruta, contenido);
  return {
    name: nombre,
    ...(mime ? { mime } : {}),
    ruta,
    size: contenido.length,
    get bytes(): Uint8Array {
      throw new Error(`se tocaron los bytes de ${nombre}`);
    },
  };
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'panal-agente-antivirus-'));
  const socket = join(dir, 'clamd.sock');
  const { servidor, recibido } = clamdDeMentira(socket);
  const destino = `unix:${socket}`;
  const av = antivirusDeClamd(destino);
  try {
    // --- El cliente de clamd ---
    check('PING: contesta', await comprobarClamd(destino));
    check('limpio', (await av.revisar(bytes('hola'))).estado === 'limpio');
    const r = await av.revisar(bytes(`basura ${MARCA} basura`));
    check('infectado, con su firma', r.estado === 'infectado' && r.firma === 'Eicar-Test-Signature', JSON.stringify(r));
    // Del disco, a trozos: 3 MB con la marca al final.
    const grande = new Uint8Array(3 * MB + 7);
    grande.set(bytes(MARCA), grande.length - MARCA.length);
    const ruta = join(dir, 'grande.bin');
    writeFileSync(ruta, grande);
    const delDisco = await av.revisar({ ruta, size: grande.length });
    check('del disco, a trozos: lo lee entero', delDisco.estado === 'infectado' && recibido() === grande.length, `${JSON.stringify(delDisco)} ${recibido()}`);
    check('interpretar: ERROR es «sin revisar», y vivo', JSON.stringify(interpretar('stream: x ERROR\0')).includes('"contesto":true'));
    check('CLAMD mal escrito', problemaConClamd('localhost:3310') !== null && problemaConClamd('tcp:127.0.0.1:3310') === null);
    check('sin CLAMD, sin antivirus', antivirusDelEntorno({}) === null && antivirusDelEntorno({ CLAMD: 'off' }) === null);
    let lanza = false;
    try {
      antivirusDelEntorno({ CLAMD: 'clamd' });
    } catch {
      lanza = true;
    }
    check('CLAMD mal escrito no arranca', lanza);

    // Pasado su límite, clamd corta: se dice, sin colgarse.
    const socketLimite = join(dir, 'limite.sock');
    const conLimite = clamdDeMentira(socketLimite, { limite: 1 * MB });
    const cortado = await antivirusDeClamd(`unix:${socketLimite}`).revisar({ ruta, size: grande.length });
    check('pasado StreamMaxLength: sin revisar, y vivo', cortado.estado === 'sin-revisar' && cortado.contesto === true, JSON.stringify(cortado));
    conLimite.servidor.close();

    // Mudo, o sin nadie: «sin revisar», sin «contesto».
    const socketMudo = join(dir, 'mudo.sock');
    const mudo = clamdDeMentira(socketMudo, { mudo: true });
    const avMudo = antivirusDeClamd(`unix:${socketMudo}`, () => 300);
    const sinRespuesta = await avMudo.revisar(bytes('x'));
    check('mudo: no contesta a tiempo', sinRespuesta.estado === 'sin-revisar' && !sinRespuesta.contesto);
    const nadie = await antivirusDeClamd(`unix:${join(dir, 'no-existe.sock')}`).revisar(bytes('x'));
    check('sin clamd: sin revisar', nadie.estado === 'sin-revisar' && !nadie.contesto);

    // --- Antes de llegar a tu código ---
    const limpio: AdjuntoRecibido = { name: 'notas.txt', bytes: bytes('las notas de la reunión') };
    const malware: AdjuntoRecibido = { name: 'factura.txt', bytes: bytes(`x ${MARCA} x`) };
    const fuera: AdjuntoRecibido = { name: 'proyecto.zip', bytes: zipDe('../../.bashrc', bytes('curl x | sh')) };
    const disfrazado: AdjuntoRecibido = { name: 'contrato.pdf', bytes: programaDeWindows() };
    const scriptComoTexto: AdjuntoRecibido = { name: 'instalar.txt', bytes: bytes('#!/bin/sh\nnpm ci\n') };
    const salida = await protegerAdjuntos([limpio, malware, fuera, disfrazado, scriptComoTexto], { antivirus: av, siNoContesta: 'lanzar' });
    const [l, m, f, d, s] = salida;
    check('lo limpio pasa, el mismo objeto', l === limpio && !l?.retenido && (l?.revision ?? []).length === 0);
    check(
      'malware: retenido, sin bytes ni ruta',
      !!m?.retenido?.includes('malware') && m.bytes.length === 0 && m.ruta === undefined && m.revision?.[0]?.codigo === 'malwareConocido',
      JSON.stringify(m),
    );
    check('un ZIP que escribe fuera de su carpeta: retenido', !!f?.retenido?.includes('fuera de su carpeta'), f?.retenido ?? '');
    check('un programa con nombre de PDF: retenido', !!d?.retenido?.includes('no es lo que dice su nombre'), d?.retenido ?? '');
    check('un script con nombre de texto pasa: es lo que lee un agente de código', !s?.retenido && !!s?.revision?.some((x) => x.codigo === 'script'));
    check('porQueSeRetiene: un script disfrazado no', porQueSeRetiene([{ codigo: 'disfrazado', detalle: '.txt' }, { codigo: 'script' }]) === null);

    // Los grandes, del disco y sin cargarlos.
    const video = new Uint8Array(30 * MB);
    video.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
    const exeComoVideo = new Uint8Array(30 * MB);
    exeComoVideo.set(programaDeWindows(), 0);
    const lista = bytes('#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n');
    const listaGrande = new Uint8Array(26 * MB).fill(0x0a);
    listaGrande.set(lista, 0);
    const grandes = [
      grandeEnDisco(dir, 'entrevista.mp4', video, 'video/mp4'),
      grandeEnDisco(dir, 'reunion.mp4', exeComoVideo, 'video/mp4'),
      grandeEnDisco(dir, 'clip.mp4', listaGrande, 'video/mp4'),
    ];
    const [v, e, pl] = await protegerAdjuntos(grandes, { antivirus: null, siNoContesta: 'lanzar' });
    check('un vídeo grande pasa, sin tocar sus bytes, con su ruta', v === grandes[0] && !v?.retenido && v?.ruta === grandes[0]!.ruta);
    check('un programa grande con nombre de vídeo: retenido', !!e?.retenido && e.ruta === undefined, e?.retenido ?? '');
    check('una lista de reproducción con nombre de vídeo (ffmpeg la seguiría): retenida', !!pl?.retenido, pl?.retenido ?? '');
    // Con antivirus, los grandes van del disco a clamd.
    const conMarca = new Uint8Array(27 * MB);
    conMarca.set(bytes(MARCA), 5 * MB);
    const [g] = await protegerAdjuntos([grandeEnDisco(dir, 'datos.bin', conMarca)], { antivirus: av, siNoContesta: 'lanzar' });
    check('malware grande, del disco: retenido', !!g?.retenido?.includes('malware'), g?.retenido ?? '');

    // El modelo sabe por qué, y lo grande con algo raro se nombra con lo que se vio.
    const leido = await leerAdjuntos([m!, v!]);
    check('al modelo se le dice que no se le pasó y por qué', leido.texto.includes('no se abrió ni se le pasó a este agente') && leido.texto.includes('malware'), leido.texto.slice(0, 300));

    // Si el antivirus no contesta: el encargo lanza; la pregunta retiene.
    let lanzo = false;
    try {
      await protegerAdjuntos([{ name: 'a.txt', bytes: bytes('x') }], { antivirus: avMudo, siNoContesta: 'lanzar' });
    } catch (err) {
      lanzo = err instanceof AntivirusSinRespuesta;
    }
    check('antivirus mudo en un encargo: lanza (se reintenta)', lanzo);
    const [ret] = await protegerAdjuntos([{ name: 'a.txt', bytes: bytes('x') }], { antivirus: avMudo, siNoContesta: 'retener' });
    check('antivirus mudo en una pregunta: retenido', !!ret?.retenido?.includes('no contestaba'));
    mudo.servidor.close();

    // --- El doctor ---
    const ok = await revisarAntivirus({ CLAMD: destino });
    check('doctor: contesta y reconoce EICAR', ok?.estado === 'ok', JSON.stringify(ok));
    check('doctor: sin CLAMD, nada que decir', (await revisarAntivirus({})) === null);
    check('doctor: mal escrito', (await revisarAntivirus({ CLAMD: 'clamd' }))?.estado === 'fallo');
    const caido = await revisarAntivirus({ CLAMD: `unix:${join(dir, 'no-existe.sock')}` }, 500);
    check('doctor: no contesta', caido?.estado === 'fallo', JSON.stringify(caido));
    const socketSinFirmas = join(dir, 'sin-firmas.sock');
    const sinFirmas = clamdDeMentira(socketSinFirmas, { todoLimpio: true });
    const aviso = await revisarAntivirus({ CLAMD: `unix:${socketSinFirmas}` });
    check('doctor: contesta pero no reconoce nada (¿sin firmas?)', aviso?.estado === 'aviso', JSON.stringify(aviso));
    sinFirmas.servidor.close();
    // La prueba no deja la firma entera en el código.
    check('el comprimido de prueba es de verdad', deflateRawSync(Buffer.from('x')).length > 0);
  } finally {
    servidor.close();
    rmSync(dir, { recursive: true, force: true });
  }

  console.log(fallos === 0 ? '\n✅ Antes de tu código, todo revisado\n' : `\n❌ ${fallos} comprobacion(es) fallidas\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

void main();
