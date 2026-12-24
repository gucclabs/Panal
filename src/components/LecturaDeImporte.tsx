/**
 * «= 1.000 USDC» debajo de una casilla de dinero: cómo se ha leído lo escrito.
 *
 * Sale solo si hay un punto o una coma, que es cuando puede haber duda: «1.000»
 * es mil en español y uno en inglés, y lo que se firma es lo que se lee aquí.
 */
import { lecturaDelImporte } from '@/lib/importeEscrito';
import { useIdiomaDelDocumento } from '@/lib/idiomaActual';

export default function LecturaDeImporte({ texto, simbolo, className = 'text-[0.8125rem] tabular-nums text-ink-3' }: { texto: string; simbolo: string; className?: string }) {
  const idioma = useIdiomaDelDocumento();
  const lectura = lecturaDelImporte(texto, idioma);
  return lectura === null ? null : (
    <p className={className} aria-live="polite">
      = {lectura} {simbolo}
    </p>
  );
}
