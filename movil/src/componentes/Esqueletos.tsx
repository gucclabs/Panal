import { useEffect, useState } from 'react';
import { useTextos } from '~/i18n/idiomas';

/** A partir de cuánto se dice que la red va lenta. */
const MS_LENTA = 6000;

/**
 * Tarjetas grises que laten mientras se carga una lista: la forma de lo que
 * viene, en vez de una frase suelta en medio de la pantalla.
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
    <div className="flex flex-col gap-2">
      {lenta && (
        <p role="status" className="aparecer px-2 pb-1 text-center text-[12px] text-ink-3">
          {T.comun.redLenta}
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-hidden>
        {Array.from({ length: cuantos }, (_, i) => (
          <li
            key={i}
            className="animate-pulse rounded-2xl bg-cream"
            style={{ height: alto, animationDelay: `${i * 120}ms` }}
          />
        ))}
      </ul>
    </div>
  );
}
