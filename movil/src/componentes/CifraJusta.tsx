/** Lo que ocupa cada signo en `.cifra`, en veces el tamaño de la letra. */
const DIGITO = 0.62;
const SEPARADOR = 0.24;

/**
 * Una cifra que se encoge antes que cortarse: «1.250.3…» no es un saldo.
 *
 * `hueco` es el sitio que tiene, escrito en CSS («50vw - 80px»). Como en esta
 * letra todos los dígitos miden lo mismo, con eso basta para saber a qué tamaño
 * cabe, sin medir nada después de pintar.
 */
export default function CifraJusta({
  texto,
  tamano,
  hueco,
  className = '',
}: {
  texto: string;
  /** Lo que mide si cabe. */
  tamano: number;
  hueco: string;
  className?: string;
}): React.ReactElement {
  let ancho = 0;
  for (const signo of texto) ancho += /[\s.,]/.test(signo) ? SEPARADOR : signo === '—' ? 1 : DIGITO;
  return (
    <span
      className={`cifra whitespace-nowrap leading-tight ${className}`}
      style={{ fontSize: `min(${tamano}px, calc((${hueco}) / ${Math.max(DIGITO, ancho).toFixed(2)}))` }}
    >
      {texto}
    </span>
  );
}
