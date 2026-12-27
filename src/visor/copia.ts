/**
 * Panal — la copia limpia: un archivo nuevo hecho con lo que se ve.
 *
 * No se «limpia» el original, que es una carrera que siempre gana quien ataca:
 * se tira, y se escribe otro desde cero con lo que ha salido del cuarto, que son
 * píxeles y letras. Una foto vuelve a ser una foto; un PDF, sus páginas; un
 * documento, un Word con sus párrafos, tablas e imágenes; una hoja de cálculo,
 * sus valores sin fórmulas. Lo que llevara dentro además (macros, código, datos
 * escondidos, un exploit para su programa) no está, porque nadie lo ha copiado.
 */
import { crearZip } from '@/lib/zip';
import type { Bloque, HojaDeCalculo } from './tipos';

export interface Copia {
  nombre: string;
  archivo: Blob;
}

/** `informe.docm` → `informe-clean.docx`. */
function nombreLimpio(nombre: string, ext: string): string {
  const sin = nombre.replace(/\.[A-Za-z0-9]{1,10}$/, '').slice(0, 80) || 'panal';
  return `${sin}-clean.${ext}`;
}

const utf8 = new TextEncoder();
const xml = (s: string): string =>
  s
    // Lo que XML 1.0 no admite rompería el archivo entero.
    // eslint-disable-next-line no-control-regex -- son justo los que hay que quitar
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** Los «⟨U+202E⟩» con los que se enseña lo invisible: en la copia no van ni ellos ni lo que marcan. */
export const sinMarcas = (s: string): string => s.replace(/⟨U\+[0-9A-F]{4,6}⟩/g, '');

/** Unos píxeles, como archivo. JPEG si es una foto opaca y grande; si no, PNG. */
export async function aArchivo(mapa: ImageBitmap, tipo: 'image/png' | 'image/jpeg', calidad = 0.88): Promise<Blob> {
  const lienzo = document.createElement('canvas');
  lienzo.width = mapa.width;
  lienzo.height = mapa.height;
  const c = lienzo.getContext('2d');
  if (!c) throw new Error('sin lienzo');
  if (tipo === 'image/jpeg') {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, lienzo.width, lienzo.height);
  }
  c.drawImage(mapa, 0, 0);
  const b = await new Promise<Blob | null>((bien) => lienzo.toBlob(bien, tipo, calidad));
  lienzo.width = lienzo.height = 0;
  if (!b) throw new Error('sin lienzo');
  return b;
}

/** Si tiene algo transparente: entonces no puede ser JPEG. Se mira en pequeño. */
function esOpaca(mapa: ImageBitmap): boolean {
  const l = document.createElement('canvas');
  l.width = l.height = 64;
  const c = l.getContext('2d', { willReadFrequently: true });
  if (!c) return false;
  c.drawImage(mapa, 0, 0, 64, 64);
  const d = c.getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! < 250) return false;
  return true;
}

export async function copiaDeImagen(nombre: string, mapa: ImageBitmap): Promise<Copia> {
  const foto = /\.(?:jpe?g|jfif|heic|avif|webp)$/i.test(nombre) && esOpaca(mapa);
  return { nombre: nombreLimpio(nombre, foto ? 'jpg' : 'png'), archivo: await aArchivo(mapa, foto ? 'image/jpeg' : 'image/png', 0.92) };
}

export function copiaDeTexto(nombre: string, texto: string): Copia {
  return { nombre: nombreLimpio(nombre, 'txt'), archivo: new Blob([sinMarcas(texto)], { type: 'text/plain' }) };
}

/** Un PDF con una imagen por página, del tamaño de la original. */
export function pdfDeImagenes(paginas: { jpeg: Blob; ancho: number; alto: number; medida: [number, number] }[]): Blob {
  const trozos: BlobPart[] = [];
  const donde: number[] = [];
  let largo = 0;
  const pon = (x: string | Blob): void => {
    const b = typeof x === 'string' ? utf8.encode(x) : x;
    trozos.push(b as BlobPart);
    largo += typeof x === 'string' ? (b as Uint8Array).length : (b as Blob).size;
  };
  const objeto = (n: number, cuerpo: () => void): void => {
    donde[n] = largo;
    pon(`${n} 0 obj\n`);
    cuerpo();
    pon('\nendobj\n');
  };
  pon('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  objeto(1, () => pon('<</Type/Catalog/Pages 2 0 R>>'));
  objeto(2, () => pon(`<</Type/Pages/Count ${paginas.length}/Kids[${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  paginas.forEach((p, i) => {
    const n = 3 + i * 3;
    const [w, h] = p.medida.map((x) => Number(x.toFixed(2)));
    const dibujo = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    objeto(n, () => pon(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`));
    objeto(n + 1, () => pon(`<</Length ${dibujo.length}>>\nstream\n${dibujo}\nendstream`));
    objeto(n + 2, () => {
      pon(`<</Type/XObject/Subtype/Image/Width ${p.ancho}/Height ${p.alto}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.size}>>\nstream\n`);
      pon(p.jpeg);
      pon('\nendstream');
    });
  });
  const total = 3 + paginas.length * 3;
  const indice = largo;
  pon(`xref\n0 ${total}\n0000000000 65535 f \n${donde.slice(1).map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}`);
  pon(`trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${indice}\n%%EOF\n`);
  return new Blob(trozos, { type: 'application/pdf' });
}

export async function copiaDePdf(
  nombre: string,
  medidas: [number, number][],
  pagina: (n: number, lado: number) => Promise<ImageBitmap>,
  alAvanzar: (n: number) => void,
): Promise<Copia> {
  const listas: Parameters<typeof pdfDeImagenes>[0] = [];
  for (const [i, medida] of medidas.entries()) {
    alAvanzar(i + 1);
    // Unos 170 puntos por pulgada: se lee e imprime bien, y una hoja pesa unos 300 KB.
    const mapa = await pagina(i + 1, Math.min(3_000, Math.max(1_200, Math.round(Math.max(...medida) * 2.36))));
    listas.push({ jpeg: await aArchivo(mapa, 'image/jpeg', 0.85), ancho: mapa.width, alto: mapa.height, medida });
    mapa.close();
  }
  return { nombre: nombreLimpio(nombre, 'pdf'), archivo: pdfDeImagenes(listas) };
}

const CABEZA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELACIONES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relaciones = (r: [id: string, tipo: string, destino: string][]): string =>
  `${CABEZA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r
    .map(([id, tipo, destino]) => `<Relationship Id="${id}" Type="${RELACIONES}/${tipo}" Target="${destino}"/>`)
    .join('')}</Relationships>`;
const tipos = (partes: [parte: string, tipo: string][]): string =>
  `${CABEZA}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>${partes
    .map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`)
    .join('')}</Types>`;

/** Un Word nuevo con los párrafos, las tablas y las imágenes que se han visto. */
export async function copiaDeDocumento(nombre: string, bloques: Bloque[], imagen: (i: number) => Promise<ImageBitmap | null>): Promise<Copia> {
  const archivos: { nombre: string; bytes: Uint8Array }[] = [];
  const rel: [string, string, string][] = [['e', 'styles', 'styles.xml']];
  const tramo = (x: string, estilo: number): string => {
    const forma = (estilo & 1 ? '<w:b/>' : '') + (estilo & 2 ? '<w:i/>' : '');
    const letras = sinMarcas(x)
      .split(/(\n|\t)/)
      .map((t) => (t === '\n' ? '<w:br/>' : t === '\t' ? '<w:tab/>' : t ? `<w:t xml:space="preserve">${xml(t)}</w:t>` : ''))
      .join('');
    return `<w:r>${forma ? `<w:rPr>${forma}</w:rPr>` : ''}${letras}</w:r>`;
  };
  let cuerpo = '';
  for (const b of bloques) {
    if (b.t === 'titulo') cuerpo += `<w:p><w:pPr><w:pStyle w:val="Heading${Math.min(3, b.nivel)}"/></w:pPr>${tramo(b.x, 0)}</w:p>`;
    else if (b.t === 'corte') cuerpo += b.n > 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '';
    else if (b.t === 'parrafo') {
      cuerpo += `<w:p>${b.lista ? '<w:pPr><w:ind w:left="360" w:hanging="220"/></w:pPr>' : ''}${b.lista ? tramo('• ', 0) : ''}${b.x.map(([x, e]) => tramo(x, e)).join('')}</w:p>`;
    } else if (b.t === 'tabla') {
      const columnas = Math.max(1, ...b.filas.map((f) => f.length));
      cuerpo += `<w:tbl><w:tblPr><w:tblStyle w:val="Tabla"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(columnas)}</w:tblGrid>${b.filas
        .map((f) => `<w:tr>${Array.from({ length: columnas }, (_, i) => `<w:tc><w:p>${tramo(f[i] ?? '', 0)}</w:p></w:tc>`).join('')}</w:tr>`)
        .join('')}</w:tbl><w:p/>`;
    } else {
      const mapa = await imagen(b.i).catch(() => null);
      if (!mapa) continue;
      const opaca = esOpaca(mapa);
      const n = archivos.length + 1;
      const ruta = `media/i${n}.${opaca ? 'jpg' : 'png'}`;
      archivos.push({ nombre: `word/${ruta}`, bytes: new Uint8Array(await (await aArchivo(mapa, opaca ? 'image/jpeg' : 'image/png')).arrayBuffer()) });
      rel.push([`i${n}`, 'image', ruta]);
      // A 96 puntos por pulgada, sin pasarse del ancho del folio (15,9 cm).
      const ancho = Math.min(5_731_510, mapa.width * 9_525);
      const alto = Math.round((ancho * mapa.height) / mapa.width);
      mapa.close();
      cuerpo +=
        `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${ancho}" cy="${alto}"/><wp:docPr id="${n}" name="${n}"/>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="i${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${ancho}" cy="${alto}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const titulo = (n: number, puntos: number): string =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="${puntos}"/></w:rPr></w:style>`;
  const borde = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((l) => `<w:${l} w:val="single" w:sz="4" w:space="0" w:color="A0A0A0"/>`).join('');
  archivos.unshift(
    { nombre: '[Content_Types].xml', bytes: utf8.encode(tipos([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles']])) },
    { nombre: '_rels/.rels', bytes: utf8.encode(relaciones([['d', 'officeDocument', 'word/document.xml']])) },
    { nombre: 'word/_rels/document.xml.rels', bytes: utf8.encode(relaciones(rel)) },
    {
      nombre: 'word/styles.xml',
      bytes: utf8.encode(
        `${CABEZA}<w:styles ${W}><w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${titulo(1, 34)}${titulo(2, 28)}${titulo(3, 24)}<w:style w:type="table" w:styleId="Tabla"><w:name w:val="Tabla"/><w:tblPr><w:tblBorders>${borde}</w:tblBorders></w:tblPr></w:style></w:styles>`,
      ),
    },
    {
      nombre: 'word/document.xml',
      bytes: utf8.encode(`${CABEZA}<w:document ${W} xmlns:r="${RELACIONES}"><w:body>${cuerpo || '<w:p/>'}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    },
  );
  return { nombre: nombreLimpio(nombre, 'docx'), archivo: new Blob([crearZip(archivos) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }) };
}

/** 0 → «A», 26 → «AA». */
export function letraDeColumna(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * Un Excel nuevo solo con valores. Cada celda va como texto o como número, nunca
 * como fórmula: un `=HYPERLINK(…)` o un `=cmd|…` se queda en letras.
 */
export function copiaDeHojas(nombre: string, hojas: HojaDeCalculo[]): Copia {
  const usados = new Set<string>();
  const nombres = hojas.map((h, i) => {
    // Excel no admite estos caracteres ni más de 31 letras, ni dos hojas iguales.
    const base = sinMarcas(h.nombre).replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) || `${i + 1}`;
    let n = base;
    for (let k = 2; usados.has(n.toLowerCase()); k++) n = `${base.slice(0, 26)} ${k}`;
    usados.add(n.toLowerCase());
    return n;
  });
  const celda = (x: string, f: number, c: number): string => {
    if (!x) return '';
    const ref = `${letraDeColumna(c)}${f + 1}`;
    // Un número normal, no «007» ni un IBAN: esos perderían cifras.
    if (/^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,12})?$/.test(x)) return `<c r="${ref}"><v>${x}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(sinMarcas(x))}</t></is></c>`;
  };
  const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const archivos = [
    { nombre: '[Content_Types].xml', bytes: utf8.encode(tipos([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ...hojas.map((_, i): [string, string] => [`/xl/worksheets/h${i + 1}.xml`, 'spreadsheetml.worksheet'])])) },
    { nombre: '_rels/.rels', bytes: utf8.encode(relaciones([['l', 'officeDocument', 'xl/workbook.xml']])) },
    { nombre: 'xl/_rels/workbook.xml.rels', bytes: utf8.encode(relaciones(hojas.map((_, i): [string, string, string] => [`h${i + 1}`, 'worksheet', `worksheets/h${i + 1}.xml`]))) },
    {
      nombre: 'xl/workbook.xml',
      bytes: utf8.encode(`${CABEZA}<workbook ${M} xmlns:r="${RELACIONES}"><sheets>${nombres.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="h${i + 1}"/>`).join('')}</sheets></workbook>`),
    },
    ...hojas.map((h, i) => ({
      nombre: `xl/worksheets/h${i + 1}.xml`,
      bytes: utf8.encode(`${CABEZA}<worksheet ${M}><sheetData>${h.filas.map((f, r) => (f.some(Boolean) ? `<row r="${r + 1}">${f.map((x, c) => celda(x, r, c)).join('')}</row>` : '')).join('')}</sheetData></worksheet>`),
    })),
  ];
  return { nombre: nombreLimpio(nombre, 'xlsx'), archivo: new Blob([crearZip(archivos) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) };
}
