import { useEffect, useState } from 'react';
import { useTextos } from '~/i18n/idiomas';

/** A partir de cuánto se dice que la red va lenta. */
const MS_LENTA = 6000;

/**
 * La silueta de lo que viene mientras se carga una lista —la celda, dos
 * renglones y el pie—, con un brillo que la cruza, en vez de una frase suelta
 * en medio de la pantalla.
 *
 * Y si siguen ahí pasados 6 s, una línea que lo dice. El RPC de Monad corta
 * con 429 en cuanto hay prisa, y sin esa línea una carga lenta no se distingue
 * de una app colgada.
 */
export default function Esqueletos({
  cuantos = 4,
  alto = 120,
}: {
  cuantos?: number;
  alto?: number;
}): React.ReactElement {
  const T = useTextos();
  const [lenta, setLenta] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLenta(true), MS_LENTA);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      {lenta && (
        <p role="status" className="aparecer px-2 pb-1 text-center text-[12.5px] text-ink-2">
          {T.comun.redLenta}
        </p>
      )}
      <ul className="flex flex-col gap-3" aria-hidden>
        {Array.from({ length: cuantos }, (_, i) => (
          <li key={i} className="tarjeta flex flex-col justify-between overflow-hidden p-4" style={{ height: alto }}>
            <span className="flex items-center gap-3">
              <span
                className="esqueleto h-11 w-[38px] shrink-0"
                style={{ clipPath: 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)', animationDelay: `${i * 120}ms` }}
              />
              <span className="flex grow flex-col gap-2">
                <span className="esqueleto h-3.5 w-1/2 rounded-full" style={{ animationDelay: `${i * 120}ms` }} />
                <span className="esqueleto h-2.5 w-4/5 rounded-full" style={{ animationDelay: `${i * 120 + 60}ms` }} />
              </span>
            </span>
            {alto >= 100 && (
              <span className="flex justify-between">
                <span className="esqueleto h-3 w-20 rounded-full" style={{ animationDelay: `${i * 120 + 90}ms` }} />
                <span className="esqueleto h-3 w-14 rounded-full" style={{ animationDelay: `${i * 120 + 120}ms` }} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
