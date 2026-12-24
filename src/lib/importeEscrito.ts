/**
 * Panal — lo que una persona escribe en una casilla de dinero, y lo que se le
 * pone escrito cuando la casilla sale rellena.
 *
 * Las dos cosas van juntas porque se deshacen la una a la otra: si la casilla
 * sale rellena con «1.234» (un formatUnits, con punto decimal) y al leerla se
 * mira el idioma, en español son mil doscientos treinta y cuatro. Así que lo
 * que se rellena se escribe como en el idioma de quien mira, y lo que se lee se
 * lee igual.
 *
 * El idioma es el del documento, que comparten la web y la app
 * (`lib/idiomaActual.ts`).
 */
import { formatUnits } from 'viem';
import { idiomaDelDocumento } from '@/lib/idiomaActual';

function separadores(idioma: string): { miles: string | undefined; decimal: string } {
  let partes: Intl.NumberFormatPart[];
  try {
    partes = new Intl.NumberFormat(idioma).formatToParts(1_000_000.5);
  } catch {
    partes = new Intl.NumberFormat('en').formatToParts(1_000_000.5);
  }
  return {
    miles: partes.find((p) => p.type === 'group')?.value,
    decimal: partes.find((p) => p.type === 'decimal')?.value ?? '.',
  };
}

/**
 * Quita los separadores de miles del idioma de quien escribe, SOLO cuando no
 * hay duda: el SDK lee una coma o un punto como decimal, y en español «5.50»
 * es cinco con cincuenta, no quinientos cincuenta.
 *
 * Se quitan si el texto lleva también el decimal del idioma («1.000,5») o si
 * tiene la forma exacta de unos miles («1.500» en español, «1,500» en inglés).
 * Unos miles no empiezan por cero: «0.005» en español es cinco milésimas, no
 * cinco. En cualquier otro caso se deja como está, y debajo del campo se ve el
 * importe tal como se va a firmar.
 */
export function sinMiles(texto: string, idioma: string): string {
  const { miles, decimal } = separadores(idioma);
  const t = texto.trim().replace(/\s/g, '');
  if (!miles || miles === decimal || /\s/.test(miles) || !t.includes(miles)) return t;
  const g = miles.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const soloMiles = new RegExp(`^[1-9]\\d{0,2}(${g}\\d{3})+$`).test(t);
  // «1.000,5»: los miles van antes del decimal. «1,000.5» en español no lo es.
  const conDecimal = t.includes(decimal) && t.lastIndexOf(miles) < t.indexOf(decimal);
  return soloMiles || conDecimal ? t.split(miles).join('') : t;
}

/** Lo escrito, con punto decimal y sin miles: «1.000,5» → «1000.5». No comprueba que sea un número. */
export function importeCanonico(texto: string, idioma: string = idiomaDelDocumento()): string {
  return sinMiles(texto, idioma).replace(',', '.');
}

/** Un importe canónico («1234.5») como se escribe en este idioma, sin miles y sin perder ni un decimal: «1234,5». */
export function importeParaEscribir(canonico: string, idioma: string = idiomaDelDocumento()): string {
  // Solo coma o punto, que es lo que saca un teclado: el árabe usa «٫».
  return separadores(idioma).decimal === ',' ? canonico.replace('.', ',') : canonico;
}

/** Unas unidades mínimas, listas para rellenar una casilla. */
export function unidadesParaEscribir(unidades: bigint, decimales: number, idioma?: string): string {
  return importeParaEscribir(formatUnits(unidades, decimales), idioma ?? idiomaDelDocumento());
}

/**
 * Cómo se ha leído lo escrito, si puede haber duda (lleva punto o coma):
 * «1.000» → «1000», «1.5» → «1,5». `null` si no hay nada que aclarar.
 */
export function lecturaDelImporte(texto: string, idioma: string = idiomaDelDocumento()): string | null {
  if (!/[.,]/.test(texto)) return null;
  const canon = importeCanonico(texto, idioma);
  if (!/^\d{1,15}(\.\d{1,18})?$/.test(canon)) return null;
  const [entero, decimales = ''] = canon.split('.');
  return new Intl.NumberFormat(idioma, { maximumFractionDigits: Math.min(18, decimales.length) }).format(`${entero}.${decimales || '0'}` as never);
}
