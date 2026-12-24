import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import Ambiente from '@/components/piezas/Ambiente';
import { Numero } from '@/components/piezas/Celda';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';
import Frase from '@/components/piezas/Frase';

export interface ApartadoLegal {
  /** También es su ancla: `/terms#disputas`. */
  id: string;
  titulo: string;
  /** Los párrafos, separados por una línea en blanco. */
  texto: string;
  /** Un enlace que el texto nombra. */
  enlace?: ReactNode;
}

/** El apartado que se está leyendo: el que cruza el tercio de arriba de la pantalla. */
function useApartadoALaVista(ids: string): string {
  const [actual, setActual] = useState(() => ids.split(' ')[0]);
  useEffect(() => {
    const orden = ids.split(' ');
    const llegados = new Set<string>();
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (e.isIntersecting) llegados.add(e.target.id);
          else llegados.delete(e.target.id);
        }
        const pasados = orden.filter((id) => llegados.has(id));
        setActual(pasados[pasados.length - 1] ?? orden[0]);
      },
      // De esa altura hacia arriba, sin fin: con una franja estrecha, al volver
      // al principio de un salto se quedaba marcado el apartado de abajo.
      { rootMargin: '100000px 0px -70% 0px' },
    );
    for (const id of orden) {
      const el = document.getElementById(id);
      if (el) observador.observe(el);
    }
    return () => observador.disconnect();
  }, [ids]);
  return actual;
}

function Indice({ apartados, actual }: { apartados: ApartadoLegal[]; actual?: string }) {
  return (
    <ol className="flex flex-col gap-0.5">
      {apartados.map((a, i) => (
        <li key={a.id}>
          <a
            href={`#${a.id}`}
            aria-current={a.id === actual ? 'true' : undefined}
            className={cn(
              'flex min-w-0 gap-2.5 rounded-xl py-1.5 pe-3 ps-4 text-[0.9375rem] font-medium leading-6 transition-colors',
              a.id === actual ? 'renglon-elegido' : 'text-ink-2 hover:bg-[#262238] hover:text-ink',
            )}
          >
            <span className={cn('w-5 shrink-0 text-end tabular-nums', a.id !== actual && 'text-ink-3')}>{i + 1}</span>
            <span className="min-w-0">{a.titulo}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * La forma de las dos páginas legales, la política de privacidad y los
 * términos: su índice siempre a la vista en pantalla ancha —son dieciséis y
 * veintidós apartados, y quien busca lo de las disputas no tiene por qué leer
 * los demás— y cada apartado en su bloque, con su número.
 */
export default function PaginaLegal({
  pieza,
  rotulo,
  titulo,
  actualizado,
  intro,
  indice,
  apartados,
  contacto,
}: {
  pieza: NombreDePieza;
  rotulo: string;
  titulo: string;
  actualizado: string;
  intro: string;
  /** El nombre del índice. */
  indice: string;
  apartados: ApartadoLegal[];
  contacto: { titulo: string; texto: string; correo: string };
}) {
  const actual = useApartadoALaVista(apartados.map((a) => a.id).join(' '));

  // Un índice largo no cabe entero: que el apartado que se lee no se salga de él.
  const indiceFijo = useRef<HTMLElement>(null);
  useEffect(() => {
    const caja = indiceFijo.current;
    const marcado = caja?.querySelector<HTMLElement>('[aria-current]');
    if (!caja || !marcado) return;
    const arriba = marcado.offsetTop;
    const abajo = arriba + marcado.offsetHeight;
    if (arriba < caja.scrollTop + 48 || abajo > caja.scrollTop + caja.clientHeight - 24) {
      caja.scrollTop = arriba - caja.clientHeight / 2;
    }
  }, [actual]);

  return (
    <article className="con-ambiente relative overflow-x-clip pb-20 md:pb-28">
      <Ambiente pieza={pieza} />
      <div className="container-hive relative">
        <div className="alto-de-la-pieza pb-10 pt-8 md:pb-16 md:pt-16">
          <p className="rotulo">{rotulo}</p>
          <h1 className="display-xl mt-5 max-w-[16ch]">
            <Frase texto={titulo} />
          </h1>
          <p className="bajada mt-4 max-w-xl">{intro}</p>
          <p className="mt-5 text-[0.9375rem] font-medium text-ink-3">{actualizado}</p>
        </div>

        <div className="grid gap-3 lg:grid-cols-[19.5rem_minmax(0,1fr)] lg:gap-5">
          {/* En el teléfono y la tableta, el índice se abre a petición. */}
          <details className="group tarjeta p-3 lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 pe-3 ps-4 [&::-webkit-details-marker]:hidden">
              <span className="titulo-ficha">{indice}</span>
              <ChevronDown size={20} className="shrink-0 text-honey transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <nav aria-label={indice} className="mt-2">
              <Indice apartados={apartados} />
            </nav>
          </details>
          <nav
            ref={indiceFijo}
            aria-label={indice}
            className="sticky top-24 hidden max-h-[calc(100dvh-7.5rem)] self-start overflow-y-auto tarjeta p-3 lg:block"
          >
            <p className="titulo-ficha pb-2 pe-3 ps-4 pt-2">{indice}</p>
            <Indice apartados={apartados} actual={actual} />
          </nav>

          <div className="flex min-w-0 flex-col gap-3">
            {apartados.map((a, i) => (
              <section key={a.id} id={a.id} className="scroll-mt-24 tarjeta p-6 md:p-9">
                <h2 className="flex items-center gap-3.5">
                  <Numero n={i + 1} tamano={44} />
                  <span className="titulo-seccion min-w-0">{a.titulo}</span>
                </h2>
                {a.texto.split('\n\n').map((parrafo, j) => (
                  <p key={j} className="mt-4 max-w-[44rem] text-[1rem] leading-[1.7] text-ink-2">
                    {parrafo}
                  </p>
                ))}
                {a.enlace && <p className="mt-5">{a.enlace}</p>}
              </section>
            ))}

            <section className="tarjeta flex flex-col gap-6 p-6 sm:flex-row sm:items-center md:p-9">
              <div className="min-w-0 flex-1">
                <h2 className="titulo-seccion">{contacto.titulo}</h2>
                <p className="mt-2.5 max-w-[40rem] text-[1rem] leading-[1.6] text-ink-2">{contacto.texto}</p>
                <a href={`mailto:${contacto.correo}`} className="btn btn-miel mt-6 max-w-full">
                  <span className="truncate">{contacto.correo}</span>
                </a>
              </div>
              <Pieza nombre="chat" ancho={176} anchoMovil={128} className="w-32 shrink-0 self-end sm:w-44 sm:self-center" />
            </section>
          </div>
        </div>
      </div>
    </article>
  );
}
