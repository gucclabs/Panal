/**
 * Los números, como los escribe quien lee: «1.284,5» en español, «1,284.5» en
 * inglés. Antes iban siempre a la española, y en inglés «1.284» se lee como uno
 * y pico.
 *
 * El idioma sale del documento y no de i18next: parte de esto lo usa también la
 * app, que no lo lleva (`idiomaActual.ts`).
 */
import { idiomaDelDocumento } from '@/lib/idiomaActual';

export function numero(n: number, opciones?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(idiomaDelDocumento(), opciones).format(n);
}

/** Con un decimal siempre: notas, días que quedan, megas. */
export function conUnDecimal(n: number): string {
  return numero(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Cantidades grandes en corto: «1,2 M» en español, «1.2M» en inglés. */
export function compacto(n: number): string {
  return numero(n, { notation: 'compact', maximumFractionDigits: 2 });
}

/**
 * Un importe con `decimales` como mucho, y al menos dos cifras que digan algo:
 * 0,0004 ETH no puede salir como «0,00».
 */
export function importe(n: number, minimo: number, decimales: number): string {
  const chico = n !== 0 && Math.abs(n) < 0.01 ? Math.min(8, 1 - Math.floor(Math.log10(Math.abs(n)))) : 0;
  return numero(n, { minimumFractionDigits: minimo, maximumFractionDigits: Math.max(decimales, chico) });
}
