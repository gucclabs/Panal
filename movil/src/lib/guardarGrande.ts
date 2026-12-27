/**
 * Panal — guardar en el teléfono un archivo GRANDE (de 25 MB a 300 MB).
 *
 * `guardarArchivo` (copia.ts) tiene el archivo entero en un Blob, lo pasa a
 * base64 de una vez y lo escribe con una sola llamada al puente de Capacitor.
 * Con 300 MB eso son 400 MB de texto en un mensaje: el WebView se queda sin
 * memoria mucho antes. Aquí el contenido nunca está entero en ningún sitio:
 *
 *   1. Se baja de R2 y se abre a trozos (`Bajador`, de `@/lib/archivosGrandes`),
 *      y cada 4 MB se AÑADEN al archivo de la caché.
 *   2. Si al final no cuadra con el hash anunciado, se borra lo escrito y el
 *      fallo sube tal cual (`ErrorDeArchivoGrande` con código `cambiado`).
 *   3. Se revisa en el teléfono leyendo del disco solo lo que hace falta
 *      (`revisarGrandeAntesDeGuardar`: el directorio de un ZIP, el principio y
 *      el final de un PDF), con `readFile` por rangos. Si la persona decide no
 *      guardarlo tras el aviso, se borra.
 *   4. Se ofrece al menú de compartir, como los pequeños.
 *
 * Cada archivo va en su carpeta de `grandes/` dentro de la caché, con su
 * nombre de verdad (es el que enseña el menú de compartir). Lo bajado hace más
 * de una hora se borra al bajar otro: 300 MB no se quedan en la caché por si
 * acaso, y una hora deja de sobra a la app de destino para copiarlo.
 *
 * El disco va por parámetro para poder probarlo en Node con uno de mentira
 * (`movil/test/guardarGrande.test.mjs`); en la app es siempre el de Capacitor.
 */

import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { fuenteDeBlob, type LectorDeBytes } from '@panal/sdk';
import { ErrorDeArchivoGrande, aBlob, claveDelFallo, esAntivirusCaido, type Bajador } from '@/lib/archivosGrandes';
import type { AlBajar } from '@/lib/archivosTablon';
import { revisarGrandeAntesDeGuardar } from '@/lib/revisionDeArchivos';
import { motivoPrincipal, type FalloDeArchivo } from '@/lib/subidaDeAdjuntos';
import { verArchivo } from '@/lib/visor';
import { textos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/es';
import { SOLO_VISTO, aBase64, nombreSeguro, type Resultado } from '~/lib/copia';

/**
 * Lo que se escribe de una vez. El puente pasa los bytes en base64 dentro de
 * un mensaje: 4 MB son 5,3 MB de texto, que pasan sin atascar el WebView.
 * 300 MB son 75 escrituras.
 */
export const AL_DISCO = 4 * 1024 * 1024;
/** Lo que se lee de una vez al revisarlo, por lo mismo. */
export const DEL_DISCO = 8 * 1024 * 1024;
/** Lo más grande que se puede ver sin abrir en el teléfono: para eso hay que tenerlo entero en memoria. */
export const MAX_PARA_VER = 100 * 1024 * 1024;
/** La carpeta de la caché donde caen. */
const CARPETA = 'grandes';
/** Lo bajado antes que esto se borra al bajar otro. */
const VIDA_MS = 60 * 60 * 1000;

/** Lo que hace falta del disco. En la app, `discoDeCapacitor`. */
export interface Disco {
  /** Crea el archivo con este base64 (y las carpetas que falten), o lo añade al final. */
  escribir(ruta: string, base64: string, primero: boolean): Promise<void>;
  /** `largo` bytes desde `desde`. */
  leer(ruta: string, desde: number, largo: number): Promise<Uint8Array>;
  /** Borra una carpeta con lo que tenga. No falla si no existe. */
  borrar(carpeta: string): Promise<void>;
  /** Los nombres de lo que hay en una carpeta; vacío si no existe. */
  listar(carpeta: string): Promise<string[]>;
  /** La URI que entiende el menú de compartir. */
  uri(ruta: string): Promise<string>;
  /** Abre el menú de compartir; lanza si la persona lo cierra. */
  compartir(nombre: string, uri: string): Promise<void>;
}

/** Base64 a bytes, sin `Buffer` (no existe en un WebView). */
function deBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function discoDeCapacitor(): Disco {
  const dir = Directory.Cache;
  return {
    async escribir(ruta, base64, primero) {
      if (primero) await Filesystem.writeFile({ path: ruta, data: base64, directory: dir, recursive: true });
      else await Filesystem.appendFile({ path: ruta, data: base64, directory: dir });
    },
    async leer(ruta, desde, largo) {
      // `offset` y `length` existen desde @capacitor/filesystem 8.1 (solo en nativo).
      const { data } = await Filesystem.readFile({ path: ruta, directory: dir, offset: desde, length: largo });
      return typeof data === 'string' ? deBase64(data) : new Uint8Array(await data.arrayBuffer());
    },
    async borrar(carpeta) {
      await Filesystem.rmdir({ path: carpeta, directory: dir, recursive: true }).catch(() => undefined);
    },
    async listar(carpeta) {
      try {
        return (await Filesystem.readdir({ path: carpeta, directory: dir })).files.map((f) => f.name);
      } catch {
        return [];
      }
    },
    async uri(ruta) {
      return (await Filesystem.getUri({ path: ruta, directory: dir })).uri;
    },
    async compartir(nombre, uri) {
      await Share.share({ title: nombre, url: uri, dialogTitle: textos().copia.guardarArchivo });
    },
  };
}

/** Un fallo al escribir en el teléfono (sin sitio, casi siempre), para no confundirlo con uno de red. */
export class NoSeEscribe extends Error {
  constructor(causa: unknown) {
    super(causa instanceof Error ? causa.message : String(causa));
    this.name = 'NoSeEscribe';
  }
}

/** Lee de un archivo del disco a pedazos de `DEL_DISCO`, para la revisión. */
export function lectorDelDisco(disco: Disco, ruta: string, size: number): LectorDeBytes {
  return {
    size,
    async leer(desde, hasta) {
      hasta = Math.min(hasta, size);
      if (hasta <= desde) return new Uint8Array(0);
      const out = new Uint8Array(hasta - desde);
      for (let i = desde; i < hasta; i += DEL_DISCO) {
        const trozo = await disco.leer(ruta, i, Math.min(DEL_DISCO, hasta - i));
        out.set(trozo.subarray(0, Math.min(trozo.length, hasta - i)), i - desde);
      }
      return out;
    },
  };
}

/**
 * Baja un archivo grande al teléfono, lo revisa y lo ofrece para guardarlo.
 *
 * Lanza lo que lance `bajar` (red, permiso, `cambiado`…), ya con lo escrito
 * borrado, y `NoSeEscribe` si el teléfono no deja escribir. Lo demás vuelve
 * como `Resultado`, igual que `guardarArchivo`: no guardarlo tras el aviso es
 * `cancelado`, y cerrar el menú de compartir no es un fallo.
 */
export async function guardarArchivoGrande(
  o: { nombre: string; mime?: string; bajar: Bajador } & AlBajar,
  entorno: { nativo: boolean; disco: Disco; ahora?: number } = {
    nativo: Capacitor.isNativePlatform(),
    disco: discoDeCapacitor(),
  },
): Promise<Resultado> {
  const nombre = nombreSeguro(o.nombre);
  if (o.ver) {
    verArchivo({ nombre, archivo: await aBlob(o.bajar, o.mime), mime: o.mime, origen: o.origen });
    return SOLO_VISTO;
  }
  if (!entorno.nativo) return enElNavegador(nombre, o);

  const { disco } = entorno;
  const ahora = entorno.ahora ?? Date.now();
  // Lo de hace más de una hora, fuera. Cada carpeta se llama con su hora.
  for (const c of await disco.listar(CARPETA)) {
    const cuando = Number(c);
    if (!Number.isFinite(cuando) || ahora - cuando > VIDA_MS) await disco.borrar(`${CARPETA}/${c}`);
  }

  const carpeta = `${CARPETA}/${ahora}`;
  const ruta = `${carpeta}/${nombre}`;
  let escritos = 0;
  let pendientes: Uint8Array[] = [];
  let enPendientes = 0;
  const volcar = async (): Promise<void> => {
    if (enPendientes === 0) return;
    const bytes = enPendientes;
    const base64 = await aBase64(new Blob(pendientes as BlobPart[]));
    pendientes = [];
    enPendientes = 0;
    try {
      await disco.escribir(ruta, base64, escritos === 0);
    } catch (err) {
      throw new NoSeEscribe(err);
    }
    escritos += bytes;
  };

  try {
    await o.bajar(async (p) => {
      // Una copia: el trozo puede ser una vista sobre un buffer que se reutiliza.
      pendientes.push(p.slice());
      enPendientes += p.length;
      if (enPendientes >= AL_DISCO) await volcar();
    });
    await volcar();
  } catch (err) {
    await disco.borrar(carpeta);
    throw err;
  }

  if (!(await revisarGrandeAntesDeGuardar(nombre, lectorDelDisco(disco, ruta, escritos), o.mime, undefined, o.origen))) {
    await disco.borrar(carpeta);
    return { ok: false, porque: textos().revision.noGuardado, cancelado: true };
  }

  try {
    await disco.compartir(nombre, await disco.uri(ruta));
    return { ok: true, donde: textos().copia.elTelefono };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Cerrar el menú de compartir tira un error, y no es un fallo.
    if (/cancel/i.test(msg)) return { ok: true, donde: textos().copia.elTelefono };
    return { ok: false, porque: msg };
  }
}

/** Fuera de Android —el `pnpm dev` de un portátil—, como en la web: un Blob y `<a download>`. */
async function enElNavegador(nombre: string, o: { mime?: string; bajar: Bajador } & AlBajar): Promise<Resultado> {
  const blob = await aBlob(o.bajar, o.mime);
  if (!(await revisarGrandeAntesDeGuardar(nombre, fuenteDeBlob(blob), o.mime, blob, o.origen))) {
    return { ok: false, porque: textos().revision.noGuardado, cancelado: true };
  }
  // Como binario, nunca con el tipo que dijo quien lo mandó (ese solo sirve
  // para revisarlo): un Blob se abre en el origen de la página, y un navegador
  // que ignora `download` abriría un HTML o un SVG dentro de ella, con su
  // código. `slice` cambia el tipo sin copiar los bytes.
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  // Un archivo grande tarda en pasar a Descargas: la URL no se suelta enseguida.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { ok: true, donde: textos().copia.descargas };
}

/**
 * Lo que se enseña de un fallo al subir o bajar un grande: por su código del
 * buzón (`claveDelFallo`), o que el teléfono no deja escribir.
 */
/** El de quien sube un adjunto que ya anunció: si cambió, cambió en su teléfono. */
export function textoDelFalloAlSubir(T: Textos, err: unknown): string {
  if (err instanceof ErrorDeArchivoGrande && err.codigo === 'cambiado') return T.grandes.error.cambiadoAlSubir;
  if (err instanceof ErrorDeArchivoGrande || err instanceof NoSeEscribe || esAntivirusCaido(err)) return textoDelFallo(T, err);
  return T.encargar.archivosFallaron(1);
}

export function textoDelFallo(T: Textos, err: unknown): string {
  if (err instanceof NoSeEscribe) return T.grandes.noSeEscribe;
  const clave = claveDelFallo(err).split('.').pop() as keyof Textos['grandes']['error'];
  return T.grandes.error[clave] ?? T.grandes.error.red;
}

/**
 * Por qué no subieron los archivos de siempre, en una frase que dice qué hacer.
 *
 * Distingue lo que se arregla reintentando con señal (`red`), lo que pide otra
 * conexión (`lento`: la misma volvería a pasarse del tiempo del agente) y lo
 * que el agente rechazó, con su motivo, que reintentar no cambia.
 */
export function textoDelFalloDeSubida(T: Textos, fallidos: readonly FalloDeArchivo[]): string {
  const cuantos = T.encargar.archivosFallaron(fallidos.length);
  const motivo = motivoPrincipal(fallidos);
  if (motivo === 'rechazado') {
    const f = fallidos.find((x) => x.motivo === 'rechazado')!;
    return `${cuantos} ${T.encargar.falloRechazado(f.detalle ?? T.encargar.agenteRespondio(f.status))}`;
  }
  if (motivo === 'lento') return `${cuantos} ${T.encargar.falloLento}`;
  return `${cuantos} ${T.encargar.falloRed}`;
}
