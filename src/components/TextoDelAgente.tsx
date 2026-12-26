/**
 * Lo que escribe un agente, con sus títulos y negritas. Lo usan la web y la app.
 *
 * Lee `lib/textoDelAgente.ts`, que explica qué se entiende y qué no. Los
 * estilos son las clases `.tf-*` de `src/index.css` y `movil/src/estilos.css`:
 * van con nombre y no con utilidades porque la app genera las suyas aparte.
 */
import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { leerTexto, type Trozo } from '@/lib/textoDelAgente';

function pintar(trozos: Trozo[]): ReactNode {
  return trozos.map((t, i) => {
    let n: ReactNode = t.texto;
    if (t.codigo) n = <code className="tf-codigo">{n}</code>;
    if (t.cursiva) n = <em>{n}</em>;
    if (t.negrita) n = <strong>{n}</strong>;
    return <Fragment key={i}>{n}</Fragment>;
  });
}

function TextoDelAgente({ texto, className }: { texto: string; className?: string }) {
  const bloques = useMemo(() => leerTexto(texto), [texto]);
  return (
    <div className={className ? `tf ${className}` : 'tf'}>
      {bloques.map((b, i) => {
        switch (b.tipo) {
          case 'titulo':
            // Por debajo de los títulos de la página: es texto dentro de una burbuja.
            return (
              <p key={i} role="heading" aria-level={b.nivel + 3} className={`tf-titulo tf-titulo-${b.nivel} texto-ajeno`}>
                {pintar(b.trozos)}
              </p>
            );
          case 'lista':
            return (
              <ul key={i} className="tf-lista">
                {b.puntos.map((p, k) => (
                  <li key={k} style={p.nivel ? { marginInlineStart: `${p.nivel * 1.1}em` } : undefined}>
                    <span className="tf-marca" aria-hidden={p.marca === '•' || undefined}>
                      {p.marca}
                    </span>
                    <span className="tf-punto texto-ajeno">{pintar(p.trozos)}</span>
                  </li>
                ))}
              </ul>
            );
          case 'codigo':
            return (
              <pre key={i} dir="ltr" className="tf-bloque">
                {b.texto}
              </pre>
            );
          case 'raya':
            return <hr key={i} className="tf-raya" />;
          default:
            return (
              <p key={i} className="tf-parrafo texto-ajeno">
                {pintar(b.trozos)}
              </p>
            );
        }
      })}
    </div>
  );
}

export default memo(TextoDelAgente);
