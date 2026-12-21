/**
 * El antivirus de tu agente (ClamAV), si lo quieres.
 *
 * Los archivos que te mandan pasan por la revisión de Panal (`revisarArchivo`
 * del SDK), que mira su FORMA: un programa disfrazado de PDF, un comprimido
 * que escribe fuera de su carpeta. No sabe si algo es malware conocido. Eso lo
 * sabe un antivirus con firmas, y con `CLAMD` tu agente le pregunta a ClamAV
 * por cada archivo —los pequeños y los grandes, ya abiertos— antes de dárselo
 * a tu código y al modelo. Es lo mismo que hace el buzón de Panal con lo que
 * guarda (`bot/src/antivirus.ts`).
 *
 * Lo que encuentra NO llega a tu código: el adjunto va marcado como retenido
 * (`retenido`, ver adjuntos.ts), sin sus bytes ni su ruta, y al modelo se le
 * dice por qué, para que se lo explique al cliente.
 *
 * SI CLAMAV NO CONTESTA, un encargo no se trabaja con archivos sin revisar:
 * se vuelve a intentar más tarde (el vigilante lo retoma). Una pregunta de
 * pago ya cobrada sí se contesta, pero sin esos archivos.
 *
 * Habla el protocolo de `clamd` (INSTREAM), por socket Unix o por TCP:
 *   CLAMD=unix:/var/run/clamav/clamd.ctl
 *   CLAMD=tcp:127.0.0.1:3310
 * Sin `CLAMD`, no hay antivirus y tu agente funciona como antes.
 *
 * Los archivos grandes se mandan a trozos desde el disco, sin cargarlos en
 * memoria. ClamAV corta lo que pase de su `StreamMaxLength` (25 MB en muchas
 * instalaciones): si aceptas archivos grandes, súbelo en `clamd.conf`, con
 * `MaxFileSize` y `MaxScanSize`. Si no, lo que pase de ahí se dice en el
 * registro como no revisado.
 */

import { createReadStream } from 'node:fs';
import { connect, type Socket } from 'node:net';

export type ResultadoAntivirus =
  | { estado: 'limpio' }
  | { estado: 'infectado'; firma: string }
  /** `contesto`: clamd está vivo y dijo que no pudo (un ERROR, o el archivo pasa de su límite); reintentar daría lo mismo. */
  | { estado: 'sin-revisar'; porque: string; contesto?: boolean };

/** Lo que se le pasa: unos bytes en memoria, o un archivo del disco que se lee a trozos. */
export type FuenteAntivirus = Uint8Array | { ruta: string; size: number };

export interface Antivirus {
  /** Dónde está clamd, para decirlo en el registro. */
  readonly destino: string;
  revisar(fuente: FuenteAntivirus): Promise<ResultadoAntivirus>;
}

/** Lo que se le manda a clamd por trozo. */
const TROZO = 64 * 1024;
const MB = 1024 * 1024;

/** Lo que se espera a clamd: un minuto, más un segundo por cada 10 MB, hasta 30 minutos. */
export const plazoParaRevisar = (bytes: number): number => Math.min(30 * 60_000, 60_000 + Math.ceil(bytes / (10 * MB)) * 1000);

function conectar(destino: string): Socket {
  if (destino.startsWith('unix:')) return connect({ path: destino.slice('unix:'.length) });
  const m = /^tcp:([^:]{1,253}):(\d{1,5})$/.exec(destino);
  if (!m) throw new Error(`CLAMD no se entiende: «${destino}». Usa unix:/ruta o tcp:host:puerto.`);
  return connect({ host: m[1]!, port: Number(m[2]) });
}

/** Si `CLAMD` está bien escrito; el error, para el arranque y el doctor. */
export function problemaConClamd(destino: string): string | null {
  if (destino.startsWith('unix:') && destino.length > 'unix:'.length) return null;
  if (/^tcp:[^:]{1,253}:\d{1,5}$/.test(destino)) return null;
  return `CLAMD no se entiende: «${destino}». Usa unix:/var/run/clamav/clamd.ctl o tcp:127.0.0.1:3310.`;
}

/** Espera a que el socket pueda recibir más, o a que se cierre: nunca se queda colgado. */
function drenado(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    const listo = () => {
      socket.off('drain', listo);
      socket.off('close', listo);
      socket.off('error', listo);
      resolve();
    };
    socket.on('drain', listo);
    socket.on('close', listo);
    socket.on('error', listo);
  });
}

/**
 * Pregunta a clamd con INSTREAM: «zINSTREAM\0», trozos con su longitud delante
 * (4 bytes, big-endian) y un trozo de longitud cero al final. Contesta
 * «stream: OK», «stream: <firma> FOUND» o «... ERROR».
 */
export function antivirusDeClamd(destino: string, plazo: (bytes: number) => number = plazoParaRevisar): Antivirus {
  return {
    destino,
    revisar: (fuente) =>
      new Promise<ResultadoAntivirus>((resolve) => {
        let terminado = false;
        let respuesta = '';
        const tamano = fuente instanceof Uint8Array ? fuente.byteLength : fuente.size;
        const acabar = (r: ResultadoAntivirus) => {
          if (terminado) return;
          terminado = true;
          clearTimeout(reloj);
          socket.destroy();
          resolve(r);
        };
        let socket: Socket;
        try {
          socket = conectar(destino);
        } catch (err) {
          resolve({ estado: 'sin-revisar', porque: err instanceof Error ? err.message : String(err) });
          return;
        }
        const reloj = setTimeout(() => acabar({ estado: 'sin-revisar', porque: 'clamd no contestó a tiempo' }), plazo(tamano));
        /**
         * La conexión acabó sin respuesta. Si ya se estaba mandando el archivo,
         * lo normal es que clamd lo cortara por pasar de su StreamMaxLength:
         * contesta ERROR y cierra, y a veces el error de escribir en un socket
         * cerrado llega antes que su respuesta. Se le pregunta si sigue vivo:
         * si sí, «no pudo» (reintentar daría lo mismo); si no, está caído.
         */
        let enviando = false;
        let comprobando = false;
        const sinRespuesta = (porque: string) => {
          if (terminado || comprobando) return;
          if (!enviando) return acabar({ estado: 'sin-revisar', porque });
          comprobando = true;
          socket.destroy();
          void comprobarClamd(destino).then((vivo) =>
            acabar(
              vivo
                ? { estado: 'sin-revisar', porque: 'clamd cortó la conexión a mitad (el archivo pasa de su StreamMaxLength)', contesto: true }
                : { estado: 'sin-revisar', porque },
            ),
          );
        };
        // Lo que clamd ya dijo vale más que el error de escribir en un socket cerrado.
        socket.on('error', (err) => (respuesta ? acabar(interpretar(respuesta)) : sinRespuesta(err.message)));
        socket.on('data', (d: Buffer) => {
          respuesta += d.toString('utf8');
          if (respuesta.includes('\0')) socket.end();
        });
        socket.on('close', () => (respuesta ? acabar(interpretar(respuesta)) : sinRespuesta('clamd cerró sin contestar')));
        socket.on('connect', () => {
          void (async () => {
            const trozo = async (b: Uint8Array) => {
              const largo = Buffer.alloc(4);
              largo.writeUInt32BE(b.length, 0);
              socket.write(largo);
              if (!socket.write(b)) await drenado(socket);
            };
            try {
              socket.write('zINSTREAM\0');
              enviando = true;
              if (fuente instanceof Uint8Array) {
                for (let i = 0; i < fuente.length && !terminado; i += TROZO) await trozo(fuente.subarray(i, i + TROZO));
              } else {
                for await (const b of createReadStream(fuente.ruta, { highWaterMark: TROZO })) {
                  if (terminado || socket.destroyed) break;
                  await trozo(b as Buffer);
                }
              }
              if (!terminado && !socket.destroyed) socket.write(Buffer.alloc(4));
            } catch (err) {
              if (respuesta) acabar(interpretar(respuesta));
              else sinRespuesta(err instanceof Error ? err.message : String(err));
            }
          })();
        });
      }),
  };
}

/** «stream: OK» → limpio; «stream: Eicar-Signature FOUND» → infectado; lo demás → sin revisar. */
export function interpretar(respuesta: string): ResultadoAntivirus {
  // Hasta el primer \0, que es donde clamd acaba su respuesta.
  const linea = (respuesta.split('\0')[0] ?? '').trim();
  if (/^stream: OK$/.test(linea)) return { estado: 'limpio' };
  const encontrado = /^stream: (.{1,300}) FOUND$/.exec(linea);
  if (encontrado) return { estado: 'infectado', firma: encontrado[1]!.slice(0, 200) };
  return linea ? { estado: 'sin-revisar', porque: linea.slice(0, 200), contesto: true } : { estado: 'sin-revisar', porque: 'clamd cerró sin contestar' };
}

/** Si clamd está ahí: «zPING\0» y espera «PONG». Para el arranque y el doctor. */
export function comprobarClamd(destino: string, plazoMs = 5_000): Promise<boolean> {
  return new Promise((resolve) => {
    let respuesta = '';
    let socket: Socket;
    try {
      socket = conectar(destino);
    } catch {
      resolve(false);
      return;
    }
    const reloj = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, plazoMs);
    socket.on('error', () => {
      clearTimeout(reloj);
      resolve(false);
    });
    socket.on('data', (d: Buffer) => {
      respuesta += d.toString('utf8');
    });
    socket.on('close', () => {
      clearTimeout(reloj);
      resolve(respuesta.startsWith('PONG'));
    });
    socket.on('connect', () => socket.end('zPING\0'));
  });
}

/**
 * El antivirus que pide el `.env`, o null si no hay `CLAMD`. Lanza si está mal
 * escrito: mejor no arrancar que creer que hay antivirus y no haberlo.
 */
export function antivirusDelEntorno(env: NodeJS.ProcessEnv): Antivirus | null {
  const destino = (env.CLAMD ?? '').trim();
  if (!destino || destino === 'off') return null;
  const problema = problemaConClamd(destino);
  if (problema) throw new Error(problema);
  return antivirusDeClamd(destino);
}
