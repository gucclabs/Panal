/**
 * De lo que elige la persona a lo que se sube al tablón. Compartido por la web
 * y la app.
 *
 * Archivos sueltos tal cual; una CARPETA (lo que da un `<input webkitdirectory>`)
 * se convierte en un solo `.zip` con su estructura dentro, y viaja como
 * cualquier otro archivo: su hash anunciado en el texto que se ancla.
 */

import { fuenteDeBlob, type ArchivoParaSubir } from '@panal/sdk';
import { crearZip } from '@/lib/zip';
import { conUnDecimal } from '@/lib/numeros';
import { conSuClave, type Origen } from '@/lib/origen';
import { revisarAntesDeGuardar, revisarGrandeAntesDeGuardar } from '@/lib/revisionDeArchivos';
import { verArchivo } from '@/lib/visor';

/** Los archivos elegidos, con sus bytes. */
export async function archivosElegidos(lista: FileList | File[]): Promise<ArchivoParaSubir[]> {
  return Promise.all(
    [...lista].map(async (f) => ({
      name: f.name,
      bytes: new Uint8Array(await f.arrayBuffer()),
      ...(f.type ? { mime: f.type } : {}),
    })),
  );
}

/**
 * Una carpeta elegida, como un `.zip` con el nombre de la carpeta. `null` si
 * viene vacía. La ruta de cada archivo sale de `webkitRelativePath`, que
 * empieza por el nombre de la carpeta: se quita para que el ZIP no la repita.
 */
export async function carpetaComoZip(lista: FileList | File[]): Promise<ArchivoParaSubir | null> {
  const archivos = [...lista];
  if (archivos.length === 0) return null;
  const rutaDe = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const carpeta = rutaDe(archivos[0]!).split('/')[0] || 'carpeta';
  const entradas = await Promise.all(
    archivos.map(async (f) => ({
      nombre: rutaDe(f).split('/').slice(1).join('/') || f.name,
      bytes: new Uint8Array(await f.arrayBuffer()),
    })),
  );
  return { name: `${carpeta}.zip`, bytes: crearZip(entradas), mime: 'application/zip' };
}

/** «1,2 MB», «340 kB», «12 B», para la lista de lo elegido. */
export function tamano(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${conUnDecimal(bytes / 1024 / 1024)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}

/** Qué se hace con lo que se acaba de bajar. */
export interface AlBajar {
  /** Enseñarlo en «Ver sin abrir» en vez de guardarlo. */
  ver?: boolean;
  /** De qué encargo salió, si es de la otra parte: con eso se puede denunciar. */
  origen?: Origen;
}

/**
 * Guarda unos bytes como archivo en el navegador, después de revisarlos.
 *
 * Todo lo que se baja de otro pasa por aquí: si la revisión ve algo (un
 * programa, un PDF con JavaScript, un proyecto que se ejecuta al instalarlo…),
 * antes de guardar se pregunta. Devuelve false si no se ha guardado: porque quien
 * lo baja dice que no, o porque solo quería verlo.
 */
export async function guardarComoArchivo(nombre: string, bytes: Uint8Array, mime?: string, { ver, origen }: AlBajar = {}): Promise<boolean> {
  const suyo = conSuClave(origen, bytes);
  if (ver) {
    verArchivo({ nombre, archivo: new Blob([bytes as BlobPart]), mime, origen: suyo });
    return false;
  }
  if (!(await revisarAntesDeGuardar(nombre, bytes, mime, suyo))) return false;
  descargarBlob(nombre, new Blob([bytes as BlobPart]));
  return true;
}

/**
 * Lo mismo con un archivo grande que ya es un Blob (`bajarGrande`): se revisa
 * a pedazos y se guarda sin copiarlo a la memoria de la página.
 */
export async function guardarGrandeComoArchivo(nombre: string, blob: Blob, mime?: string, { ver, origen }: AlBajar = {}): Promise<boolean> {
  if (ver) {
    verArchivo({ nombre, archivo: blob, mime, origen });
    return false;
  }
  if (!(await revisarGrandeAntesDeGuardar(nombre, fuenteDeBlob(blob), mime, blob, origen))) return false;
  descargarBlob(nombre, blob);
  return true;
}

/**
 * El enlace va SIEMPRE como `application/octet-stream`, nunca con el tipo que
 * declaró quien mandó el archivo; ese tipo solo sirve para revisarlo. Un Blob
 * se abre en el origen de panal.lat: un navegador que ignora `download` (algunos
 * móviles, algunos WebViews) navegaría al Blob, y un HTML o un SVG con el tipo
 * que dijo el remitente se ejecutaría DENTRO del sitio, con su sesión y su
 * wallet conectada. Como binario, lo único que puede hacer es bajarse.
 * `slice` cambia el tipo sin copiar los bytes, que en uno grande son cientos de MB.
 */
function descargarBlob(nombre: string, blob: Blob): void {
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
