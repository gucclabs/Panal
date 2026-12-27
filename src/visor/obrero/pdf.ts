/**
 * El obrero de los PDF: PDF.js entero (el de Firefox) dentro del cuarto.
 *
 * Normalmente PDF.js lee en un obrero y pinta en la página. Aquí las dos cosas
 * pasan aquí dentro, y a la página solo le llegan los píxeles de cada hoja. Así
 * un fallo suyo —los ha tenido, y uno dejaba ejecutar código con un tipo de
 * letra— se queda en un cuarto sin red, sin wallet y sin nada que leer.
 *
 * Los programas que pueda llevar un PDF no se ejecutan: el motor que los corre
 * es otro paquete, y no está.
 */
import './antiguos';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { AnnotationMode, getDocument, VerbosityLevel, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FalloAlVer, TOPES } from '../tipos';
import { atender } from './mensajes';

const MB = 1024 * 1024;

/** Los lienzos de PDF.js, sin página: con `OffscreenCanvas`. */
class Lienzos {
  create(ancho: number, alto: number) {
    const canvas = new OffscreenCanvas(ancho, alto);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(x: { canvas: OffscreenCanvas }, ancho: number, alto: number) {
    x.canvas.width = ancho;
    x.canvas.height = alto;
  }
  destroy(x: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (x.canvas) x.canvas.width = x.canvas.height = 0;
    x.canvas = null;
    x.context = null;
  }
  getNoAlphaContext(canvas: OffscreenCanvas) {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  }
}

/** Los efectos de color que PDF.js hace con SVG en la página: aquí los calcula él, píxel a píxel. */
class SinFiltros {
  addFilter = () => 'none';
  addHCMFilter = () => 'none';
  addAlphaFilter = () => 'none';
  addLuminosityFilter = () => 'none';
  addKnockoutFilter = () => 'none';
  addHighlightHCMFilter = () => 'none';
  addSelectionHCMFilter = () => 'none';
  addSelectionFilter = () => 'none';
  createSelectionStyle = () => null;
  destroy = () => undefined;
}

let doc: PDFDocumentProxy | null = null;

async function abrir(archivo: Blob): Promise<{ medidas: [number, number][]; paginas: number }> {
  if (archivo.size > 100 * MB) throw new FalloAlVer('grande');
  const tarea = getDocument({
    data: new Uint8Array(await archivo.arrayBuffer()),
    CanvasFactory: Lienzos,
    FilterFactory: SinFiltros,
    // Las letras se dibujan como trazos: no se instala ningún tipo de letra del archivo.
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    useWasm: false,
    useWorkerFetch: false,
    maxImageSize: 120_000_000,
    canvasMaxAreaInBytes: 64 * MB,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    doc = await tarea.promise;
  } catch (e) {
    throw new FalloAlVer((e as Error)?.name === 'PasswordException' ? 'cerrado' : 'roto');
  }
  const medidas: [number, number][] = [];
  // Con cientos de hojas, medirlas todas tarda: desde la 60 se supone que son como la última.
  for (let n = 1; n <= Math.min(doc.numPages, TOPES.paginas); n++) {
    if (n > 60) medidas.push(medidas[59]!);
    else {
      try {
        const v = (await doc.getPage(n)).getViewport({ scale: 1 });
        medidas.push([v.width, v.height]);
      } catch {
        medidas.push([595, 842]);
      }
    }
  }
  return { medidas, paginas: doc.numPages };
}

async function pagina(n: number, lado: number): Promise<ImageBitmap> {
  if (!doc || !(n >= 1 && n <= doc.numPages)) throw new FalloAlVer('roto');
  const p = await doc.getPage(n);
  const suelta = p.getViewport({ scale: 1 });
  const mayor = Math.max(suelta.width, suelta.height);
  if (!(mayor > 0)) throw new FalloAlVer('roto');
  const viewport = p.getViewport({ scale: Math.min(lado, TOPES.lado) / mayor });
  const lienzo = new OffscreenCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
  await p.render({
    // Un `OffscreenCanvas` sirve igual; los tipos de PDF.js solo cuentan con el de la página.
    canvas: lienzo as unknown as HTMLCanvasElement,
    viewport,
    background: '#ffffff',
    // Lo que se ve al abrirlo en cualquier lector: también firmas, sellos y casillas rellenas.
    annotationMode: AnnotationMode.ENABLE,
  }).promise;
  p.cleanup();
  return lienzo.transferToImageBitmap();
}

/** Lo que dice el PDF y adónde llevan sus enlaces, para revisarlo como un mensaje. */
async function texto(): Promise<{ texto: string; enlaces: string[] }> {
  let todo = '';
  const enlaces = new Set<string>();
  for (let n = 1; doc && n <= Math.min(doc.numPages, 40) && todo.length < 200_000; n++) {
    try {
      const p = await doc.getPage(n);
      for (const i of (await p.getTextContent()).items) if ('str' in i) todo += i.str + (i.hasEOL ? '\n' : ' ');
      todo += '\n';
      for (const a of await p.getAnnotations()) {
        const url: unknown = a.url ?? a.unsafeUrl;
        if (typeof url === 'string' && enlaces.size < TOPES.enlaces) enlaces.add(url);
      }
    } catch {
      // Una hoja rota no quita las demás.
    }
  }
  return { texto: todo, enlaces: [...enlaces] };
}

atender(async (p) => {
  if (p.que === 'abrir' && p.archivo instanceof Blob) return { dato: { tipo: 'pdf', ...(await abrir(p.archivo)) } };
  if (p.que === 'pagina') {
    const mapa = await pagina(Number(p.i), typeof p.lado === 'number' ? Math.max(64, p.lado) : 1_600);
    return { dato: mapa, pasar: [mapa] };
  }
  if (p.que === 'texto') return { dato: await texto() };
  throw new FalloAlVer('formato');
});
